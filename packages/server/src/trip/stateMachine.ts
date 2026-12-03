import type { DatabaseSync } from "node:sqlite";
import type { TripStatus } from "@pallivandi/shared";
import { getTrip, updateTripStatus, setTripSubstitute } from "../db/tripRepo.js";
import { listSweepRecordsForTrip } from "../db/boardingRepo.js";
import { bus } from "../events.js";

export class TripTransitionError extends Error {}

const ALLOWED: Record<TripStatus, TripStatus[]> = {
  not_started: ["en_route", "cancelled"],
  en_route: ["at_stop", "completed", "cancelled"],
  at_stop: ["en_route", "completed", "cancelled"],
  completed: [],
  cancelled: [],
};

function transition(db: DatabaseSync, tripId: string, next: TripStatus, patch: Record<string, unknown> = {}): void {
  const trip = getTrip(db, tripId);
  if (!trip) throw new TripTransitionError(`Trip not found: ${tripId}`);
  if (!ALLOWED[trip.status].includes(next)) {
    throw new TripTransitionError(`Cannot move trip ${tripId} from ${trip.status} to ${next}`);
  }
  updateTripStatus(db, tripId, next, patch as any);
  const updated = getTrip(db, tripId)!;
  bus.emitTyped("tripStatus", updated);
}

export function startTrip(db: DatabaseSync, tripId: string): void {
  transition(db, tripId, "en_route", { startedAt: new Date().toISOString() });
}

export function setAtStop(db: DatabaseSync, tripId: string, stopSequence: number): void {
  const trip = getTrip(db, tripId)!;
  updateTripStatus(db, tripId, "at_stop", { currentStopSequence: stopSequence });
  bus.emitTyped("tripStatus", getTrip(db, tripId)!);
}

export function setEnRoute(db: DatabaseSync, tripId: string): void {
  updateTripStatus(db, tripId, "en_route", {});
  bus.emitTyped("tripStatus", getTrip(db, tripId)!);
}

export class SweepRequiredError extends Error {}
export class CountMismatchError extends Error {}

/** Enforces the end-of-trip sweep rule: a trip cannot be marked completed
 * unless a sweep has been recorded and its counts matched. This is the one
 * rule in the state machine the driver app cannot bypass client-side,
 * because the server, not the app, holds this gate. */
export function completeTrip(db: DatabaseSync, tripId: string): void {
  const sweeps = listSweepRecordsForTrip(db, tripId);
  const last = sweeps[sweeps.length - 1];
  if (!last) throw new SweepRequiredError("End-of-trip sweep has not been recorded for this trip.");
  if (last.countMismatch) throw new CountMismatchError("Boarded and dropped-off counts do not match. Resolve before closing the trip.");
  transition(db, tripId, "completed", { completedAt: new Date().toISOString() });
}

export function cancelTrip(db: DatabaseSync, tripId: string, reason: string): void {
  transition(db, tripId, "cancelled", { cancelledReason: reason });
}

export function assignSubstitute(db: DatabaseSync, tripId: string, substituteBusId: string | null, substituteDriverId: string | null): void {
  setTripSubstitute(db, tripId, substituteBusId, substituteDriverId);
  bus.emitTyped("tripStatus", getTrip(db, tripId)!);
}
