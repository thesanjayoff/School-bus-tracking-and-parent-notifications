import type { DatabaseSync } from "node:sqlite";
import { createHash, randomInt } from "node:crypto";
import { newId } from "../db/connection.js";
import { insertOtp, getLatestOtp, incrementOtpAttempt, consumeOtp, getOtpRateLimit, upsertOtpRateLimit } from "../db/authRepo.js";

const OTP_TTL_MS = 5 * 60_000;
const MAX_ATTEMPTS = 5;
const MAX_REQUESTS_PER_WINDOW = 5;
const RATE_WINDOW_MS = 60 * 60_000; // 1 hour

function hashCode(code: string, phone: string): string {
  return createHash("sha256").update(`${phone}:${code}`).digest("hex");
}

export class OtpRateLimitedError extends Error {}
export class OtpInvalidError extends Error {}
export class OtpExpiredError extends Error {}
export class OtpTooManyAttemptsError extends Error {}

/** Returns the plaintext code so the caller can hand it to an SMS/WhatsApp
 * channel adapter — this function itself never logs or stores it in the clear. */
export function requestOtp(db: DatabaseSync, phone: string, purpose: string, now = new Date()): string {
  const rl = getOtpRateLimit(db, phone);
  if (rl) {
    const windowStart = new Date(rl.window_start).getTime();
    if (now.getTime() - windowStart < RATE_WINDOW_MS) {
      if (rl.request_count >= MAX_REQUESTS_PER_WINDOW) {
        throw new OtpRateLimitedError("Too many OTP requests. Please wait before trying again.");
      }
      upsertOtpRateLimit(db, phone, rl.window_start, rl.request_count + 1);
    } else {
      upsertOtpRateLimit(db, phone, now.toISOString(), 1);
    }
  } else {
    upsertOtpRateLimit(db, phone, now.toISOString(), 1);
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  insertOtp(db, newId("otp"), phone, hashCode(code, phone), purpose, now.toISOString(), new Date(now.getTime() + OTP_TTL_MS).toISOString());
  return code;
}

export function verifyOtp(db: DatabaseSync, phone: string, purpose: string, code: string, now = new Date()): void {
  const otp = getLatestOtp(db, phone, purpose);
  if (!otp) throw new OtpInvalidError("No pending verification for this number.");
  if (otp.attempt_count >= MAX_ATTEMPTS) throw new OtpTooManyAttemptsError("Too many incorrect attempts. Request a new code.");
  if (new Date(otp.expires_at).getTime() < now.getTime()) throw new OtpExpiredError("Code expired.");

  incrementOtpAttempt(db, otp.id);
  if (otp.code_hash !== hashCode(code, phone)) {
    throw new OtpInvalidError("Incorrect code.");
  }
  consumeOtp(db, otp.id, now.toISOString());
}
