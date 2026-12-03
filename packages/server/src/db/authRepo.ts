import type { DatabaseSync } from "node:sqlite";
import type { Session, Role } from "@pallivandi/shared";

export function insertSession(db: DatabaseSync, s: Session): void {
  db.prepare(
    `INSERT INTO sessions (id, subject_type, subject_id, role, school_id, created_at, expires_at, revoked_at, device_binding_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(s.id, s.subjectType, s.subjectId, s.role, s.schoolId, s.createdAt, s.expiresAt, s.revokedAt, s.deviceBindingId);
}

export function getSession(db: DatabaseSync, id: string): Session | null {
  const r = db.prepare(`SELECT * FROM sessions WHERE id = ?`).get(id) as any;
  if (!r) return null;
  return {
    id: r.id, subjectType: r.subject_type, subjectId: r.subject_id, role: r.role as Role, schoolId: r.school_id,
    createdAt: r.created_at, expiresAt: r.expires_at, revokedAt: r.revoked_at, deviceBindingId: r.device_binding_id,
  };
}

export function revokeSession(db: DatabaseSync, id: string, atIso: string): void {
  db.prepare(`UPDATE sessions SET revoked_at = ? WHERE id = ?`).run(atIso, id);
}

export function revokeAllSessionsForSubject(db: DatabaseSync, subjectId: string, atIso: string): void {
  db.prepare(`UPDATE sessions SET revoked_at = ? WHERE subject_id = ? AND revoked_at IS NULL`).run(atIso, subjectId);
}

export function insertOtp(db: DatabaseSync, id: string, phone: string, codeHash: string, purpose: string, createdAtIso: string, expiresAtIso: string): void {
  db.prepare(`INSERT INTO otp_codes (id, phone, code_hash, purpose, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)`).run(
    id, phone, codeHash, purpose, createdAtIso, expiresAtIso,
  );
}

export function getLatestOtp(db: DatabaseSync, phone: string, purpose: string) {
  return db.prepare(
    `SELECT * FROM otp_codes WHERE phone = ? AND purpose = ? AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1`,
  ).get(phone, purpose) as any;
}

export function incrementOtpAttempt(db: DatabaseSync, id: string): void {
  db.prepare(`UPDATE otp_codes SET attempt_count = attempt_count + 1 WHERE id = ?`).run(id);
}

export function consumeOtp(db: DatabaseSync, id: string, atIso: string): void {
  db.prepare(`UPDATE otp_codes SET consumed_at = ? WHERE id = ?`).run(atIso, id);
}

export interface StaffUser {
  id: string;
  schoolId: string;
  name: string;
  role: Role;
  username: string;
  passwordHash: string;
}

export function insertStaffUser(db: DatabaseSync, u: StaffUser): void {
  db.prepare(`INSERT OR REPLACE INTO staff_users (id, school_id, name, role, username, password_hash) VALUES (?, ?, ?, ?, ?, ?)`).run(
    u.id, u.schoolId, u.name, u.role, u.username, u.passwordHash,
  );
}

export function getStaffUserByUsername(db: DatabaseSync, username: string): StaffUser | null {
  const r = db.prepare(`SELECT * FROM staff_users WHERE username = ?`).get(username) as any;
  if (!r) return null;
  return { id: r.id, schoolId: r.school_id, name: r.name, role: r.role, username: r.username, passwordHash: r.password_hash };
}

export function getOtpRateLimit(db: DatabaseSync, phone: string) {
  return db.prepare(`SELECT * FROM otp_rate_limits WHERE phone = ?`).get(phone) as any;
}

export function upsertOtpRateLimit(db: DatabaseSync, phone: string, windowStartIso: string, count: number): void {
  db.prepare(
    `INSERT INTO otp_rate_limits (phone, window_start, request_count) VALUES (?, ?, ?)
     ON CONFLICT(phone) DO UPDATE SET window_start = excluded.window_start, request_count = excluded.request_count`,
  ).run(phone, windowStartIso, count);
}
