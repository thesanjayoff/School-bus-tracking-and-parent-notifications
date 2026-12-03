import type { DatabaseSync } from "node:sqlite";
import type { AuditLogEntry } from "@pallivandi/shared";
import { newId } from "./connection.js";

export function writeAudit(
  db: DatabaseSync,
  entry: Omit<AuditLogEntry, "id" | "at"> & { at?: string },
): void {
  const id = newId("audit");
  const at = entry.at ?? new Date().toISOString();
  db.prepare(
    `INSERT INTO audit_log (id, at, actor_type, actor_id, action, resource_type, resource_id, school_id, detail_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, at, entry.actorType, entry.actorId, entry.action, entry.resourceType, entry.resourceId, entry.schoolId, JSON.stringify(entry.detail));
}

export function listAuditLog(db: DatabaseSync, schoolId: string, limit = 200): AuditLogEntry[] {
  const rows = db.prepare(`SELECT * FROM audit_log WHERE school_id = ? ORDER BY at DESC LIMIT ?`).all(schoolId, limit) as any[];
  return rows.map((r) => ({
    id: r.id, at: r.at, actorType: r.actor_type, actorId: r.actor_id, action: r.action, resourceType: r.resource_type,
    resourceId: r.resource_id, schoolId: r.school_id, detail: JSON.parse(r.detail_json),
  }));
}

export function insertRetentionRun(db: DatabaseSync, id: string, ranAtIso: string, category: string, rowsDeleted: number, cutoffIso: string): void {
  db.prepare(`INSERT INTO retention_runs (id, ran_at, category, rows_deleted, cutoff) VALUES (?, ?, ?, ?, ?)`).run(id, ranAtIso, category, rowsDeleted, cutoffIso);
}

export function listRetentionRuns(db: DatabaseSync, limit = 50) {
  const rows = db.prepare(`SELECT * FROM retention_runs ORDER BY ran_at DESC LIMIT ?`).all(limit) as any[];
  return rows.map((r) => ({ id: r.id, ranAt: r.ran_at, category: r.category, rowsDeleted: r.rows_deleted, cutoff: r.cutoff }));
}
