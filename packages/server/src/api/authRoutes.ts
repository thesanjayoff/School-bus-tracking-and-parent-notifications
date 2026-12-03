import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { getGuardianByPhone, getDriverByPhone, getAttendantByPhone, setDriverDeviceBinding, setAttendantDeviceBinding } from "../db/repo.js";
import { getStaffUserByUsername } from "../db/authRepo.js";
import { requestOtp, verifyOtp, OtpInvalidError, OtpExpiredError, OtpRateLimitedError, OtpTooManyAttemptsError } from "../auth/otp.js";
import { issueToken } from "../auth/session.js";
import { verifyPassword } from "../auth/password.js";
import { writeAudit } from "../db/auditRepo.js";
import { sendError } from "./context.js";

const DEMO_MODE = process.env.NODE_ENV !== "production";

export function createAuthRouter(db: DatabaseSync): Router {
  const router = Router();

  router.post("/otp/request", (req, res) => {
    const { phone, purpose } = req.body ?? {};
    if (!phone || !purpose) return sendError(res, 400, "bad_request", "phone and purpose are required");
    try {
      const code = requestOtp(db, phone, purpose);
      // No real SMS/WhatsApp credentials in this demo (see channels/sms.ts); log instead of sending,
      // and echo the code back ONLY outside production so the demo is usable end to end.
      console.log(`[otp] phone=${phone} purpose=${purpose} code=${code}`);
      res.json({ ok: true, devCode: DEMO_MODE ? code : undefined });
    } catch (err) {
      if (err instanceof OtpRateLimitedError) return sendError(res, 429, "rate_limited", err.message);
      throw err;
    }
  });

  router.post("/otp/verify", (req, res) => {
    const { phone, purpose, code, deviceBindingId } = req.body ?? {};
    if (!phone || !purpose || !code) return sendError(res, 400, "bad_request");
    try {
      verifyOtp(db, phone, purpose, code);
    } catch (err) {
      if (err instanceof OtpInvalidError) return sendError(res, 401, "invalid_code", err.message);
      if (err instanceof OtpExpiredError) return sendError(res, 401, "expired", err.message);
      if (err instanceof OtpTooManyAttemptsError) return sendError(res, 429, "too_many_attempts", err.message);
      throw err;
    }

    if (purpose === "parent_login") {
      const guardian = getGuardianByPhone(db, phone);
      if (!guardian) return sendError(res, 404, "not_found", "No guardian registered with this number. Contact your school.");
      const token = issueToken(db, "guardian", guardian.id, "parent", guardian.schoolId);
      writeAudit(db, { actorType: "guardian", actorId: guardian.id, action: "login", resourceType: "guardian", resourceId: guardian.id, schoolId: guardian.schoolId, detail: {} });
      return res.json({ token, role: "parent", subjectId: guardian.id, schoolId: guardian.schoolId, name: guardian.name, preferredLocale: guardian.preferredLocale });
    }

    if (purpose === "staff_login") {
      const driver = getDriverByPhone(db, phone);
      if (driver) {
        if (deviceBindingId) setDriverDeviceBinding(db, driver.id, deviceBindingId);
        const token = issueToken(db, "staff", driver.id, "driver", driver.schoolId, deviceBindingId ?? null);
        return res.json({ token, role: "driver", subjectId: driver.id, schoolId: driver.schoolId, name: driver.name });
      }
      const attendant = getAttendantByPhone(db, phone);
      if (attendant) {
        if (deviceBindingId) setAttendantDeviceBinding(db, attendant.id, deviceBindingId);
        const token = issueToken(db, "staff", attendant.id, "attendant", attendant.schoolId, deviceBindingId ?? null);
        return res.json({ token, role: "attendant", subjectId: attendant.id, schoolId: attendant.schoolId, name: attendant.name });
      }
      return sendError(res, 404, "not_found", "No driver or attendant registered with this number.");
    }

    return sendError(res, 400, "bad_request", "Unknown purpose");
  });

  router.post("/staff/login", (req, res) => {
    const { username, password } = req.body ?? {};
    if (!username || !password) return sendError(res, 400, "bad_request");
    const user = getStaffUserByUsername(db, username);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return sendError(res, 401, "invalid_credentials");
    }
    const token = issueToken(db, "staff", user.id, user.role, user.schoolId);
    writeAudit(db, { actorType: "staff", actorId: user.id, action: "login", resourceType: "staff_user", resourceId: user.id, schoolId: user.schoolId, detail: {} });
    res.json({ token, role: user.role, subjectId: user.id, schoolId: user.schoolId, name: user.name });
  });

  return router;
}
