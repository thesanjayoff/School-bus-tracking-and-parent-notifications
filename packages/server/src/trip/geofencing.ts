import type { Route, Stop, Trip } from "@pallivandi/shared";
import { haversineMeters, ENGINE_DEFAULTS } from "@pallivandi/shared";

export interface GeofenceEvent {
  type: "arrived" | "departed";
  stop: Stop;
}

const RADIUS_M = ENGINE_DEFAULTS.geofenceRadiusMeters;
const DEPART_HYSTERESIS_M = RADIUS_M * 1.6;

/**
 * Given the bus's current position and the trip's last known "at stop"
 * state (trip.currentStopSequence, non-null while status is at_stop),
 * returns 0 or 1 geofence transitions. Hysteresis (depart radius > arrive
 * radius) avoids flapping when the bus idles right at the geofence edge.
 */
export function evaluateGeofence(route: Route, trip: Trip, position: { lat: number; lng: number }): GeofenceEvent | null {
  if (trip.currentStopSequence !== null) {
    const currentStop = route.stops.find((s) => s.sequence === trip.currentStopSequence);
    if (currentStop) {
      const d = haversineMeters([position.lat, position.lng], [currentStop.lat, currentStop.lng]);
      if (d > DEPART_HYSTERESIS_M) {
        return { type: "departed", stop: currentStop };
      }
      return null; // still at the same stop, no transition
    }
  }

  for (const stop of route.stops) {
    const d = haversineMeters([position.lat, position.lng], [stop.lat, stop.lng]);
    if (d <= RADIUS_M) {
      return { type: "arrived", stop };
    }
  }
  return null;
}

/** Detects a stop that was skipped entirely: the bus's map-matched progress
 * moved past a stop's position along the route without ever reporting an
 * "arrived" transition for it (e.g. a sparse-fix gap during a flyover
 * dropout). Compares against stops not yet visited. */
export function detectSkippedStop(route: Route, visitedStopIds: Set<string>, position: { lat: number; lng: number }, lookaheadMeters = 400): Stop | null {
  for (const stop of route.stops) {
    if (visitedStopIds.has(stop.id)) continue;
    const d = haversineMeters([position.lat, position.lng], [stop.lat, stop.lng]);
    if (d > lookaheadMeters) continue;
    // if we're within lookahead but moving away without having arrived, and a later stop was already visited, it was skipped
    const laterStopVisited = route.stops.some((s) => s.sequence > stop.sequence && visitedStopIds.has(s.id));
    if (laterStopVisited) return stop;
  }
  return null;
}
