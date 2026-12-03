import type { DatabaseSync } from "node:sqlite";
import type { BoardingEvent, BoardingEventType, BoardingRecordMethod } from "@pallivandi/shared";
import { newId } from "../db/connection.js";
import { getChild } from "../db/repo.js";
import { getTrip } from "../db/tripRepo.js";
import { insertBoardingEvent, insertSafetyException } from "../db/boardingRepo.js";
import { bus } from "../events.js";

export class TripNotActiveError extends Error {}
export class ChildNotFoundError extends Error {}

export interface RecordBoardingInput {
  tripId: string;
  childId: string;
  type: BoardingEventType;
  stopId: string | null;
  recordedBy: string;
  method: BoardingRecordMethod;
  occurredAtIso: string;
  clientEventId?: string;
  syncedFromOffline?: boolean;
  pickedUpByAuthorizedPersonId?: string | null;
}

export interface RecordBoardingResult {
  event: BoardingEvent;
  deduped: boolean;
  exceptionRaised: "dropped_at_wrong_stop" | "boarded_after_trip_ended" | null;
}

/**
 * Records one boarding/drop-off event. Idempotent on (tripId, clientEventId)
 * so the driver app's offline sync queue can safely retry a submission
 * without creating duplicate events. Immediately raises the two exceptions
 * that are detectable at write time (wrong-stop drop-off, boarding recorded
 * after the trip was already closed); the "expected but never boarded"
 * exception is detected separately once the bus leaves a stop (see
 * exceptions.ts), since it is about an event that did NOT happen.
 */
export function recordBoarding(db: DatabaseSync, input: RecordBoardingInput): RecordBoardingResult {
  const trip = getTrip(db, input.tripId);
  if (!trip) throw new TripNotActiveError(`Trip not found: ${input.tripId}`);
  const child = getChild(db, input.childId);
  if (!child) throw new ChildNotFoundError(`Child not found: ${input.childId}`);

  const event: BoardingEvent = {
    id: newId("board"),
    tripId: input.tripId,
    childId: input.childId,
    type: input.type,
    stopId: input.stopId,
    recordedAt: input.occurredAtIso,
    recordedBy: input.recordedBy,
    method: input.method,
    correctedFromEventId: null,
    correctionReason: null,
    pickedUpByAuthorizedPersonId: input.pickedUpByAuthorizedPersonId ?? null,
    syncedFromOffline: input.syncedFromOffline ?? false,
  };

  const { inserted } = insertBoardingEvent(db, event, input.clientEventId ?? null);
  if (!inserted) {
    return { event, deduped: true, exceptionRaised: null };
  }

  bus.emitTyped("boarding", event);

  let exceptionRaised: RecordBoardingResult["exceptionRaised"] = null;
  if (input.type === "dropped_off" && input.stopId !== null && input.stopId !== child.assignedStopId) {
    raiseException(db, input.tripId, input.childId, "dropped_at_wrong_stop", input.occurredAtIso);
    exceptionRaised = "dropped_at_wrong_stop";
  }
  if (input.type === "boarded" && trip.status === "completed") {
    raiseException(db, input.tripId, input.childId, "boarded_after_trip_ended", input.occurredAtIso);
    exceptionRaised = "boarded_after_trip_ended";
  }

  return { event, deduped: false, exceptionRaised };
}

export function recordCorrection(db: DatabaseSync, originalEvent: BoardingEvent, correctionReason: string, actorId: string, occurredAtIso: string) {
  const corrected: BoardingEvent = {
    ...originalEvent,
    id: newId("board"),
    recordedAt: occurredAtIso,
    recordedBy: actorId,
    correctedFromEventId: originalEvent.id,
    correctionReason,
  };
  insertBoardingEvent(db, corrected);
  bus.emitTyped("boarding", corrected);
  return corrected;
}

function raiseException(db: DatabaseSync, tripId: string, childId: string, type: "dropped_at_wrong_stop" | "boarded_after_trip_ended", detectedAtIso: string): void {
  const exception = {
    id: newId("exc"), tripId, childId, type,
    detectedAt: detectedAtIso, resolvedAt: null, resolvedBy: null, escalatedToAdminAt: null, notes: null,
  };
  insertSafetyException(db, exception);
  bus.emitTyped("exception", exception);
}
