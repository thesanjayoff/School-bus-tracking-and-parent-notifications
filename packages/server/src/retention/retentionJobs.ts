import type { DatabaseSync } from "node:sqlite";
import { RETENTION_DEFAULTS } from "@pallivandi/shared";
import { newId } from "../db/connection.js";
import { listSchools } from "../db/repo.js";
import { deletePositionsOlderThanExceptIncidentTrips } from "../db/positionRepo.js";
import { insertRetentionRun, writeAudit } from "../db/auditRepo.js";

function daysAgoIso(days: number, now: Date): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

export interface RetentionRunSummary {
  category: string;
  rowsDeleted: number;
  cutoff: string;
}

/**
 * Deletes data past its configured retention window, school by school
 * (each school can configure its own windows — see SchoolSettings), while
 * always sparing trips flagged for an incident (principle 5). Every run is
 * recorded in retention_runs and the audit log, satisfying "automated
 * deletion with audit logs."
 */
export function runRetentionJobs(db: DatabaseSync, now = new Date()): RetentionRunSummary[] {
  const summaries: RetentionRunSummary[] = [];

  for (const school of listSchools(db)) {
    const rawCutoff = daysAgoIso(school.settings.retentionRawLocationDays, now);
    const positionsDeleted = deletePositionsOlderThanExceptIncidentTrips(db, rawCutoff);
    summaries.push(recordRun(db, "raw_location", positionsDeleted, rawCutoff, school.id, now));

    const boardingCutoff = daysAgoIso(school.settings.retentionBoardingEventsDays, now);
    const boardingDeleted = db.prepare(
      `DELETE FROM boarding_events WHERE trip_id IN (
         SELECT id FROM trips WHERE school_id = ? AND service_date < ? AND incident_flagged = 0
       )`,
    ).run(school.id, boardingCutoff.slice(0, 10));
    summaries.push(recordRun(db, "boarding_events", Number(boardingDeleted.changes), boardingCutoff, school.id, now));

    const tripCutoff = daysAgoIso(school.settings.retentionTripSummariesDays, now);
    const sweepsDeleted = db.prepare(
      `DELETE FROM sweep_records WHERE trip_id IN (SELECT id FROM trips WHERE school_id = ? AND service_date < ? AND incident_flagged = 0)`,
    ).run(school.id, tripCutoff.slice(0, 10));
    const fseDeleted = db.prepare(
      `DELETE FROM fleet_safety_events WHERE trip_id IN (SELECT id FROM trips WHERE school_id = ? AND service_date < ? AND incident_flagged = 0)`,
    ).run(school.id, tripCutoff.slice(0, 10));
    const tripsDeleted = db.prepare(`DELETE FROM trips WHERE school_id = ? AND service_date < ? AND incident_flagged = 0`).run(school.id, tripCutoff.slice(0, 10));
    summaries.push(recordRun(db, "trip_summaries", Number(tripsDeleted.changes) + Number(sweepsDeleted.changes) + Number(fseDeleted.changes), tripCutoff, school.id, now));
  }

  const auditCutoff = daysAgoIso(RETENTION_DEFAULTS.auditLogDays, now);
  const auditDeleted = db.prepare(`DELETE FROM audit_log WHERE at < ?`).run(auditCutoff);
  summaries.push(recordRun(db, "audit_log", Number(auditDeleted.changes), auditCutoff, null, now));

  return summaries;
}

function recordRun(db: DatabaseSync, category: string, rowsDeleted: number, cutoff: string, schoolId: string | null, now: Date): RetentionRunSummary {
  const id = newId("retention");
  insertRetentionRun(db, id, now.toISOString(), category, rowsDeleted, cutoff);
  writeAudit(db, { actorType: "system", actorId: null, action: "retention_delete", resourceType: category, resourceId: null, schoolId, detail: { rowsDeleted, cutoff } });
  return { category, rowsDeleted, cutoff };
}
