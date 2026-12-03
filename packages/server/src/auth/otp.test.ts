import { describe, it, expect, beforeEach } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { resetDbForTests } from "../db/connection.js";
import { requestOtp, verifyOtp, OtpInvalidError, OtpRateLimitedError, OtpTooManyAttemptsError, OtpExpiredError } from "./otp.js";

describe("OTP flow", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = resetDbForTests();
  });

  it("verifies with the correct code", () => {
    const code = requestOtp(db, "+911234567890", "login");
    expect(() => verifyOtp(db, "+911234567890", "login", code)).not.toThrow();
  });

  it("rejects an incorrect code", () => {
    requestOtp(db, "+911234567890", "login");
    expect(() => verifyOtp(db, "+911234567890", "login", "000000")).toThrow(OtpInvalidError);
  });

  it("cannot be reused after a successful verification", () => {
    const code = requestOtp(db, "+911234567890", "login");
    verifyOtp(db, "+911234567890", "login", code);
    expect(() => verifyOtp(db, "+911234567890", "login", code)).toThrow(OtpInvalidError);
  });

  it("locks out after too many wrong attempts", () => {
    const code = requestOtp(db, "+911234567890", "login");
    for (let i = 0; i < 5; i++) {
      try { verifyOtp(db, "+911234567890", "login", "000000"); } catch { /* expected */ }
    }
    expect(() => verifyOtp(db, "+911234567890", "login", code)).toThrow(OtpTooManyAttemptsError);
  });

  it("expires after the TTL", () => {
    const now = new Date();
    const code = requestOtp(db, "+911234567890", "login", now);
    const later = new Date(now.getTime() + 6 * 60_000);
    expect(() => verifyOtp(db, "+911234567890", "login", code, later)).toThrow(OtpExpiredError);
  });

  it("rate-limits repeated requests for the same phone", () => {
    const now = new Date();
    for (let i = 0; i < 5; i++) requestOtp(db, "+911234567890", "login", now);
    expect(() => requestOtp(db, "+911234567890", "login", now)).toThrow(OtpRateLimitedError);
  });
});
