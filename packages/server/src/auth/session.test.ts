import { describe, it, expect, beforeEach, vi } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { resetDbForTests } from "../db/connection.js";
import { issueToken, verifyToken, revokeSession, revokeAllSessions, InvalidTokenError } from "./session.js";

describe("session tokens", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = resetDbForTests();
  });

  it("issues a token that verifies back to the right subject", () => {
    const token = issueToken(db, "guardian", "g1", "parent", "s1");
    const session = verifyToken(db, token);
    expect(session.subjectId).toBe("g1");
    expect(session.role).toBe("parent");
  });

  it("rejects a tampered signature", () => {
    const token = issueToken(db, "guardian", "g1", "parent", "s1");
    const [id] = token.split(".");
    const tampered = `${id}.${"0".repeat(64)}`;
    expect(() => verifyToken(db, tampered)).toThrow(InvalidTokenError);
  });

  it("rejects a revoked session even with a valid signature", () => {
    const token = issueToken(db, "guardian", "g1", "parent", "s1");
    const [id] = token.split(".");
    revokeSession(db, id!);
    expect(() => verifyToken(db, token)).toThrow(InvalidTokenError);
  });

  it("revokeAllSessions invalidates every session for that subject immediately", () => {
    const t1 = issueToken(db, "guardian", "g1", "parent", "s1");
    const t2 = issueToken(db, "guardian", "g1", "parent", "s1");
    revokeAllSessions(db, "g1");
    expect(() => verifyToken(db, t1)).toThrow(InvalidTokenError);
    expect(() => verifyToken(db, t2)).toThrow(InvalidTokenError);
  });

  it("rejects an expired session", () => {
    vi.useFakeTimers();
    const token = issueToken(db, "guardian", "g1", "parent", "s1");
    vi.advanceTimersByTime(13 * 60 * 60_000); // past the 12h guardian TTL
    expect(() => verifyToken(db, token)).toThrow(InvalidTokenError);
    vi.useRealTimers();
  });
});
