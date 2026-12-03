import type { DatabaseSync } from "node:sqlite";
import { ENGINE_DEFAULTS } from "@pallivandi/shared";
import { newId } from "../db/connection.js";
import { listChildrenForBus } from "../db/repo.js";
import { listAbsencesForTrip, getTrip } from "../db/tripRepo.js";
import { listBoardingEventsForTrip, insertSafetyException, listOpenExceptions, escalateException, listExceptionsForTrip } from "../db/boardingRepo.js";
import { bus } from "../events.js";

/**
 * Called when the trip engine reports the bus has departed a stop (see
 * pipeline.ts's geofence handling). Any child assigned to that stop who is
 * neither marked absent nor recorded as boarded is a safety exception: the
 * attendant needs to know right away, before the bus is further down the road.
 */
export function checkExpectedBoardingAfterDeparture(db: DatabaseSync, tripId: string, stopId: string, departedAtIso: string): void {
  const trip = getTrip(db, tripId);
  if (!trip || trip.shift !== "morning") return; // afternoon drop-offs use the wrong-stop check instead
  const assignedChildren = listChildrenForBus(db, trip.busId).filter((c) => c.assignedStopId === stopId);
  if (assignedChildren.length === 0) return;

  const absentIds = new Set(listAbsencesForTrip(db, tripId));
  const boardedIds = new Set(listBoardingEventsForTrip(db, tripId).filter((e) => e.type === "boarded" && e.stopId === stopId).map((e) => e.childId));
  const alreadyRaised = new Set(listExceptionsForTrip(db, tripId).filter((e) => e.type === "expected_not_boarded").map((e) => e.childId));

  for (const child of assignedChildren) {
    if (absentIds.has(child.id) || boardedIds.has(child.id) || alreadyRaised.has(child.id)) continue;
    const exception = {
      id: newId("exc"), tripId, childId: child.id, type: "expected_not_boarded" as const,
      detectedAt: departedAtIso, resolvedAt: null, resolvedBy: null, escalatedToAdminAt: null, notes: null,
    };
    insertSafetyException(db, exception);
    bus.emitTyped("exception", exception);
  }
}

/** Run periodically (see server.ts) and by the evaluation harness: escalates
 * any exception left unresolved past the configured window so an admin, not
 * just the attendant, gets alerted. */
export function escalateStaleExceptions(db: DatabaseSync, schoolId: string, now = new Date()): number {
  const open = listOpenExceptions(db, schoolId);
  let escalatedCount = 0;
  for (const exception of open) {
    if (exception.escalatedToAdminAt) continue;
    const ageMinutes = (now.getTime() - new Date(exception.detectedAt).getTime()) / 60_000;
    if (ageMinutes >= ENGINE_DEFAULTS.exceptionEscalationMinutes) {
      escalateException(db, exception.id, now.toISOString());
      escalatedCount++;
    }
  }
  return escalatedCount;
}
