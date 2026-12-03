import type { DatabaseSync } from "node:sqlite";
import { newId } from "../db/connection.js";
import { listBoardingEventsForTrip, insertSweepRecord, listSweepRecordsForTrip } from "../db/boardingRepo.js";
import { writeAudit } from "../db/auditRepo.js";
import { getTrip } from "../db/tripRepo.js";

export interface SweepChecklist {
  aisleWalked: boolean;
  seatsChecked: boolean;
  luggageRackChecked: boolean;
  busEmptyConfirmed: boolean;
}

export class IncompleteSweepError extends Error {}

/**
 * Records one end-of-trip sweep attempt. An incomplete checklist is
 * rejected outright (not silently recorded as "done") so the driver/
 * attendant app cannot present a half-finished sweep as satisfying the
 * requirement — see stateMachine.completeTrip(), which additionally
 * refuses to close the trip if the last recorded sweep's counts mismatch.
 */
export function recordSweep(db: DatabaseSync, tripId: string, performedBy: string, checklist: SweepChecklist, performedAtIso = new Date().toISOString()) {
  if (!checklist.aisleWalked || !checklist.seatsChecked || !checklist.luggageRackChecked || !checklist.busEmptyConfirmed) {
    throw new IncompleteSweepError("All four sweep checklist items must be confirmed.");
  }
  const trip = getTrip(db, tripId);
  if (!trip) throw new Error(`Trip not found: ${tripId}`);

  const events = listBoardingEventsForTrip(db, tripId);
  const boardedCount = events.filter((e) => e.type === "boarded").length;
  const droppedOffCount = events.filter((e) => e.type === "dropped_off").length;
  const countMismatch = boardedCount !== droppedOffCount;

  const record = {
    id: newId("sweep"), tripId, performedBy, performedAt: performedAtIso,
    aisleWalked: true, seatsChecked: true, luggageRackChecked: true, busEmptyConfirmed: true,
    boardedCount, droppedOffCount, countMismatch,
  };
  insertSweepRecord(db, record);

  writeAudit(db, {
    actorType: "staff", actorId: performedBy, action: "record_sweep", resourceType: "trip", resourceId: tripId,
    schoolId: trip.schoolId, detail: { boardedCount, droppedOffCount, countMismatch },
  });

  return record;
}

export function getLatestSweep(db: DatabaseSync, tripId: string) {
  const sweeps = listSweepRecordsForTrip(db, tripId);
  return sweeps[sweeps.length - 1] ?? null;
}
