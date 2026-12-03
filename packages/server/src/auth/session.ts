import type { DatabaseSync } from "node:sqlite";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Role } from "@pallivandi/shared";
import { newId } from "../db/connection.js";
import { insertSession, getSession, revokeSession as revokeSessionRow, revokeAllSessionsForSubject } from "../db/authRepo.js";

const SESSION_SECRET = process.env.SESSION_SECRET ?? "dev-only-insecure-secret-change-in-production";
const GUARDIAN_SESSION_TTL_MS = 12 * 60 * 60_000; // short-lived: 12h
const STAFF_SESSION_TTL_MS = 8 * 60 * 60_000;

function sign(sessionId: string): string {
  return createHmac("sha256", SESSION_SECRET).update(sessionId).digest("hex");
}

export function issueToken(db: DatabaseSync, subjectType: "guardian" | "staff", subjectId: string, role: Role, schoolId: string, deviceBindingId: string | null = null): string {
  const id = newId("sess");
  const now = new Date();
  const ttl = subjectType === "guardian" ? GUARDIAN_SESSION_TTL_MS : STAFF_SESSION_TTL_MS;
  insertSession(db, {
    id, subjectType, subjectId, role, schoolId, createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ttl).toISOString(), revokedAt: null, deviceBindingId,
  });
  return `${id}.${sign(id)}`;
}

export class InvalidTokenError extends Error {}

export function verifyToken(db: DatabaseSync, token: string) {
  const [id, signature] = token.split(".");
  if (!id || !signature) throw new InvalidTokenError("Malformed token");
  const expected = sign(id);
  const sigBuf = Buffer.from(signature, "hex");
  const expBuf = Buffer.from(expected, "hex");
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    throw new InvalidTokenError("Bad signature");
  }
  const session = getSession(db, id);
  if (!session) throw new InvalidTokenError("Unknown session");
  if (session.revokedAt) throw new InvalidTokenError("Session revoked");
  if (new Date(session.expiresAt).getTime() < Date.now()) throw new InvalidTokenError("Session expired");
  return session;
}

export function revokeSession(db: DatabaseSync, sessionId: string): void {
  revokeSessionRow(db, sessionId, new Date().toISOString());
}

/** Called the instant a guardian's access to a child is revoked, so an
 * already-logged-in device loses access immediately rather than at next
 * token expiry. */
export function revokeAllSessions(db: DatabaseSync, subjectId: string): void {
  revokeAllSessionsForSubject(db, subjectId, new Date().toISOString());
}
