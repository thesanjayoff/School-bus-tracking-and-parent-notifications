import type { DatabaseSync } from "node:sqlite";
import { simulateTrip, Rng } from "@pallivandi/simulator";
import { getRouteWithStops, listChildrenForBus, getBus } from "./db/repo.js";
import { getTrip } from "./db/tripRepo.js";
import { startTrip, completeTrip } from "./trip/stateMachine.js";
import { buildRawPacket } from "./ingestion/deviceAdapter.js";
import { ingestRawPacket } from "./ingestion/pipeline.js";
import { recordBoarding } from "./boarding/boardingService.js";
import { recordSweep } from "./boarding/sweep.js";

const TICK_DELAY_MS = 180; // compresses a ~20-40 min trip into roughly a minute for the live demo

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const runningTrips = new Set<string>();

export function isSimulationRunning(tripId: string): boolean {
  return runningTrips.has(tripId);
}

/**
 * Drives one seeded "not_started" trip end to end inside this process: a
 * live GPS trace through the real ingestion pipeline (geofencing, ETA,
 * notifications all fire for real), boarding/drop-off events at each stop,
 * and a closing sweep. This is how the admin dashboard's "run today's
 * trips" demo button makes the whole stack visibly move without any real
 * device or real child's data.
 */
export async function runSimulatedTrip(db: DatabaseSync, tripId: string): Promise<void> {
  if (runningTrips.has(tripId)) return;
  runningTrips.add(tripId);
  try {
    const trip = getTrip(db, tripId);
    if (!trip || trip.status !== "not_started") return;
    const route = getRouteWithStops(db, trip.routeId);
    if (!route || !route.busId) return;

    startTrip(db, tripId);

    const rng = new Rng(Date.now() % 100000);
    const direction = trip.shift === "morning" ? "to_school" : "from_school";
    const sim = simulateTrip(route, trip.shift, trip.serviceDate, { rng, departureIso: new Date().toISOString(), direction });

    const childrenByStop = new Map<string, string[]>();
    for (const child of listChildrenForBus(db, route.busId)) {
      const list = childrenByStop.get(child.assignedStopId) ?? [];
      list.push(child.id);
      childrenByStop.set(child.assignedStopId, list);
    }

    const bus = getBus(db, route.busId);
    const deviceId = bus?.deviceId ?? null;
    if (!deviceId) return;

    let stopIdx = 0;
    const boardedChildren = new Set<string>();

    if (trip.shift === "afternoon") {
      // afternoon trips start with everyone already aboard, boarded at the school gate.
      for (const childIds of childrenByStop.values()) {
        for (const childId of childIds) {
          recordBoarding(db, { tripId, childId, type: "boarded", stopId: null, recordedBy: trip.attendantId ?? trip.driverId, method: "stop_checklist", occurredAtIso: new Date().toISOString() });
          boardedChildren.add(childId);
        }
      }
    }

    for (let i = 0; i < sim.positions.length; i++) {
      if (!runningTrips.has(tripId)) break; // cancelled mid-run
      const pos = sim.positions[i]!;
      const packet = buildRawPacket({
        deviceId, sequence: i + 1, deviceTimestampIso: new Date().toISOString(), lat: pos.lat, lng: pos.lng,
        speedKmh: pos.speedKmh, headingDeg: pos.headingDeg, accuracyMeters: pos.accuracyMeters, satelliteCount: pos.satelliteCount,
        panic: pos.panic, raw: "simulator-runner",
      });
      ingestRawPacket(db, deviceId, packet);

      if (pos.tag === "dwell" && stopIdx < sim.stopArrivals.length && sim.stopArrivals[stopIdx]!.stopId) {
        const stopId = sim.stopArrivals[stopIdx]!.stopId;
        const childIds = childrenByStop.get(stopId) ?? [];
        for (const childId of childIds) {
          if (trip.shift === "morning" && !boardedChildren.has(childId)) {
            recordBoarding(db, { tripId, childId, type: "boarded", stopId, recordedBy: trip.attendantId ?? trip.driverId, method: "qr_scan", occurredAtIso: new Date().toISOString() });
            boardedChildren.add(childId);
          } else if (trip.shift === "afternoon" && boardedChildren.has(childId)) {
            recordBoarding(db, { tripId, childId, type: "dropped_off", stopId, recordedBy: trip.attendantId ?? trip.driverId, method: "qr_scan", occurredAtIso: new Date().toISOString() });
            boardedChildren.delete(childId);
          }
        }
        stopIdx++;
      }
      await sleep(TICK_DELAY_MS);
    }

    // morning: remaining boarded children are dropped off at the school gate (stopId null).
    // afternoon: the per-stop loop above already dropped everyone off; nothing left boarded.
    for (const childId of boardedChildren) {
      recordBoarding(db, { tripId, childId, type: "dropped_off", stopId: null, recordedBy: trip.attendantId ?? trip.driverId, method: "stop_checklist", occurredAtIso: new Date().toISOString() });
    }

    recordSweep(db, tripId, trip.attendantId ?? trip.driverId, { aisleWalked: true, seatsChecked: true, luggageRackChecked: true, busEmptyConfirmed: true });
    completeTrip(db, tripId);
  } finally {
    runningTrips.delete(tripId);
  }
}
