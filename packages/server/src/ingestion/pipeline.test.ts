import { describe, it, expect, beforeEach } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { resetDbForTests, newId } from "../db/connection.js";
import { insertSchool, insertVehicle, insertDriver, insertAttendant, insertBus, insertRoute, insertDevice } from "../db/repo.js";
import { insertTrip } from "../db/tripRepo.js";
import { ingestRawPacket, resetIngestionStateForTests } from "./pipeline.js";
import { buildRawPacket } from "./deviceAdapter.js";
import { getLatestPositionForBus } from "../db/positionRepo.js";
import { getTrip } from "../db/tripRepo.js";
import type { School, Vehicle, Driver, Attendant, Bus, Route, DeviceRecord, Trip } from "@pallivandi/shared";

function setupFixture(db: DatabaseSync) {
  const school: School = { id: "s1", name: "Test School", timezone: "Asia/Kolkata", contactPhone: "+911234567890", address: "x", dataFiduciaryName: "Test School Trust", settings: { retentionRawLocationDays: 60, retentionBoardingEventsDays: 365, retentionTripSummariesDays: 365, authorizedPickupVerificationEnabled: true, absenceMarkingCutoffMinutesBeforeTrip: 60 } };
  insertSchool(db, school);
  const vehicle: Vehicle = { id: "v1", schoolId: "s1", registrationNumber: "TN01", capacity: 40, fitnessCertExpiry: "2030-01-01", insuranceExpiry: "2030-01-01", pollutionCertExpiry: "2030-01-01", permitExpiry: "2030-01-01", deviceCalibrationExpiry: "2030-01-01" };
  insertVehicle(db, vehicle);
  const driver: Driver = { id: "driver1", schoolId: "s1", name: "D", phone: "+911111111111", licenceNumber: "L1", licenceExpiry: "2030-01-01", badgeExpiry: "2030-01-01", medicalCertExpiry: "2030-01-01", policeVerificationExpiry: "2030-01-01", deviceBindingId: null };
  insertDriver(db, driver);
  const attendant: Attendant = { id: "att1", schoolId: "s1", name: "A", phone: "+912222222222", policeVerificationExpiry: "2030-01-01", deviceBindingId: null };
  insertAttendant(db, attendant);
  const bus: Bus = { id: "bus1", schoolId: "s1", vehicleId: "v1", label: "Bus 1", deviceId: "device1" };
  insertBus(db, bus);
  const route: Route = {
    id: "route1", schoolId: "s1", name: "Route 1", busId: "bus1", driverId: "driver1", attendantId: "att1",
    polyline: [[13.0, 80.0], [13.01, 80.0], [13.02, 80.0]],
    stops: [
      { id: "stop1", routeId: "route1", sequence: 1, name: "Stop 1", lat: 13.0, lng: 80.0, scheduledMorningTime: "07:00", scheduledAfternoonTime: "15:00" },
      { id: "stop2", routeId: "route1", sequence: 2, name: "Stop 2", lat: 13.02, lng: 80.0, scheduledMorningTime: "07:10", scheduledAfternoonTime: "15:10" },
    ],
  };
  insertRoute(db, route);
  const device: DeviceRecord = { id: "device1", schoolId: "s1", busId: "bus1", kind: "simulator", imeiOrIdentity: "sim-1", secretHash: "x", lastSeenAt: null, lastSequence: 0, lastHealth: null, registeredAt: new Date().toISOString(), revokedAt: null };
  insertDevice(db, device);
  const trip: Trip = {
    id: "trip1", schoolId: "s1", routeId: "route1", busId: "bus1", driverId: "driver1", attendantId: "att1", shift: "morning",
    serviceDate: "2026-06-15", status: "en_route", startedAt: new Date().toISOString(), completedAt: null, cancelledReason: null,
    substituteBusId: null, substituteDriverId: null, currentStopSequence: null, sweepCompletedAt: null, sweepCompletedBy: null,
    incidentFlagged: false, incidentReason: null, incidentReviewDate: null,
  };
  insertTrip(db, trip);
}

describe("ingestRawPacket", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = resetDbForTests();
    resetIngestionStateForTests();
    setupFixture(db);
  });

  it("accepts a valid packet and stores a processed position", () => {
    const packet = buildRawPacket({ deviceId: "device1", sequence: 1, deviceTimestampIso: new Date().toISOString(), lat: 13.005, lng: 80.0001, speedKmh: 20, headingDeg: 0, accuracyMeters: 8, satelliteCount: 9, panic: false, raw: "" });
    const result = ingestRawPacket(db, "device1", packet);
    expect(result.accepted).toBe(true);
    const pos = getLatestPositionForBus(db, "bus1");
    expect(pos).not.toBeNull();
    expect(pos!.busId).toBe("bus1");
  });

  it("transitions the trip to at_stop when the bus enters a stop's geofence", () => {
    const packet = buildRawPacket({ deviceId: "device1", sequence: 1, deviceTimestampIso: new Date().toISOString(), lat: 13.0, lng: 80.0, speedKmh: 0, headingDeg: 0, accuracyMeters: 5, satelliteCount: 9, panic: false, raw: "" });
    ingestRawPacket(db, "device1", packet);
    const trip = getTrip(db, "trip1")!;
    expect(trip.status).toBe("at_stop");
    expect(trip.currentStopSequence).toBe(1);
  });

  it("rejects a duplicate/replayed sequence", () => {
    const p1 = buildRawPacket({ deviceId: "device1", sequence: 1, deviceTimestampIso: new Date().toISOString(), lat: 13.005, lng: 80.0, speedKmh: 20, headingDeg: 0, accuracyMeters: 8, satelliteCount: 9, panic: false, raw: "" });
    ingestRawPacket(db, "device1", p1);
    const replay = ingestRawPacket(db, "device1", p1);
    expect(replay.accepted).toBe(false);
    expect(replay.flags).toContain("replayed");
  });

  it("rejects packets for a revoked device", () => {
    db.prepare(`UPDATE devices SET revoked_at = ? WHERE id = ?`).run(new Date().toISOString(), "device1");
    const packet = buildRawPacket({ deviceId: "device1", sequence: 1, deviceTimestampIso: new Date().toISOString(), lat: 13.005, lng: 80.0, speedKmh: 20, headingDeg: 0, accuracyMeters: 8, satelliteCount: 9, panic: false, raw: "" });
    const result = ingestRawPacket(db, "device1", packet);
    expect(result.accepted).toBe(false);
  });

  it("flags an impossible jump between consecutive fixes", () => {
    const t0 = Date.now();
    const p1 = buildRawPacket({ deviceId: "device1", sequence: 1, deviceTimestampIso: new Date(t0).toISOString(), lat: 13.0, lng: 80.0, speedKmh: 20, headingDeg: 0, accuracyMeters: 8, satelliteCount: 9, panic: false, raw: "" });
    ingestRawPacket(db, "device1", p1);
    const p2 = buildRawPacket({ deviceId: "device1", sequence: 2, deviceTimestampIso: new Date(t0 + 3000).toISOString(), lat: 14.5, lng: 81.5, speedKmh: 20, headingDeg: 0, accuracyMeters: 8, satelliteCount: 9, panic: false, raw: "" });
    const result = ingestRawPacket(db, "device1", p2);
    expect(result.flags).toContain("impossible_jump");
  });

  it("creates a fleet safety event for a panic packet", () => {
    const packet = buildRawPacket({ deviceId: "device1", sequence: 1, deviceTimestampIso: new Date().toISOString(), lat: 13.005, lng: 80.0, speedKmh: 20, headingDeg: 0, accuracyMeters: 8, satelliteCount: 9, panic: true, raw: "" });
    ingestRawPacket(db, "device1", packet);
    const rows = db.prepare(`SELECT * FROM fleet_safety_events WHERE trip_id = 'trip1'`).all() as any[];
    expect(rows.some((r) => r.type === "panic")).toBe(true);
  });
});
