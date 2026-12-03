import { describe, it, expect, beforeEach } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { resetDbForTests } from "../db/connection.js";
import { insertProcessedPosition } from "../db/positionRepo.js";
import { computeEta } from "./etaEngine.js";
import { learnFromTrip, getLearnedSpeed } from "./speedProfiles.js";
import type { Route, Trip, ProcessedPosition } from "@pallivandi/shared";

const route: Route = {
  id: "r1", schoolId: "s1", name: "R1", busId: "bus1", driverId: "d1", attendantId: "a1",
  polyline: [[13.0, 80.0], [13.01, 80.0], [13.02, 80.0]],
  stops: [
    { id: "stop1", routeId: "r1", sequence: 1, name: "Stop 1", lat: 13.0, lng: 80.0, scheduledMorningTime: "07:00", scheduledAfternoonTime: "15:00" },
    { id: "stop2", routeId: "r1", sequence: 2, name: "Stop 2", lat: 13.02, lng: 80.0, scheduledMorningTime: "07:10", scheduledAfternoonTime: "15:10" },
  ],
};

function trip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: "trip1", schoolId: "s1", routeId: "r1", busId: "bus1", driverId: "d1", attendantId: "a1", shift: "morning",
    serviceDate: "2026-06-15", status: "en_route", startedAt: new Date().toISOString(), completedAt: null, cancelledReason: null,
    substituteBusId: null, substituteDriverId: null, currentStopSequence: null, sweepCompletedAt: null, sweepCompletedBy: null,
    incidentFlagged: false, incidentReason: null, incidentReviewDate: null, ...overrides,
  };
}

describe("computeEta", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = resetDbForTests();
  });

  it("falls back to the schedule and marks it an estimate when there is no recent position", () => {
    const est = computeEta(db, route, trip({ status: "not_started", startedAt: null }), route.stops[1]!);
    expect(est.basis).toBe("scheduled_fallback");
    expect(est.staleWarning).toBe(true);
  });

  it("uses a road-network estimate when a recent position exists but nothing is learned yet", () => {
    const pos: ProcessedPosition = {
      busId: "bus1", deviceId: "dev1", tripId: "trip1", timestamp: new Date().toISOString(), receivedAt: new Date().toISOString(),
      lat: 13.005, lng: 80.0, smoothedLat: 13.005, smoothedLng: 80.0, matchedRouteDistanceMeters: 2, speedKmh: 20, headingDeg: 0,
      ageSeconds: 0, flags: ["ok"], spoofScore: 0,
    };
    insertProcessedPosition(db, pos);
    const est = computeEta(db, route, trip(), route.stops[1]!);
    expect(est.basis).toBe("road_network");
    expect(new Date(est.etaIso).getTime()).toBeGreaterThan(Date.now());
    expect(est.uncertaintySeconds).toBeGreaterThan(0);
  });

  it("every estimate carries a positive uncertainty range (never a falsely confident point estimate)", () => {
    const est = computeEta(db, route, trip({ status: "not_started", startedAt: null }), route.stops[0]!);
    expect(est.uncertaintySeconds).toBeGreaterThan(0);
  });
});

describe("learnFromTrip + getLearnedSpeed", () => {
  it("records a per-leg speed sample usable by later ETA calculations", () => {
    const db = resetDbForTests();
    const departureIso = "2026-06-15T07:00:00+05:30";
    const stopArrivals = [
      { sequence: 1, arrivedAtIso: "2026-06-15T07:08:00+05:30", departedAtIso: "2026-06-15T07:08:30+05:30" },
      { sequence: 2, arrivedAtIso: "2026-06-15T07:16:00+05:30", departedAtIso: "2026-06-15T07:16:30+05:30" },
    ];
    // leg 1 (route start -> stop1) is ~0m here because the route polyline begins at stop1;
    // leg 2 (stop1 -> stop2) covers real distance, so it's the meaningful one to check.
    learnFromTrip(db, route, "morning", departureIso, stopArrivals, "2026-06-15T07:20:00+05:30");
    learnFromTrip(db, route, "morning", departureIso, stopArrivals, "2026-06-15T07:20:00+05:30");
    const learned = getLearnedSpeed(db, "r1", "morning", 2, new Date("2026-06-15T07:08:30+05:30").getDay(), 7);
    expect(learned).not.toBeNull();
    expect(learned!.sampleCount).toBe(2);
  });
});
