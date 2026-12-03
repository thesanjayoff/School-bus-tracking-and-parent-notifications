import { describe, it, expect, beforeEach } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { resetDbForTests } from "../db/connection.js";
import { insertSchool, insertVehicle, insertBus, insertRoute, insertDriver } from "../db/repo.js";
import { insertProcessedPosition } from "../db/positionRepo.js";
import { runRetentionJobs } from "./retentionJobs.js";
import type { School, ProcessedPosition } from "@pallivandi/shared";
import { insertTrip } from "../db/tripRepo.js";

function position(overrides: Partial<ProcessedPosition>): ProcessedPosition {
  return {
    busId: "bus1", deviceId: "dev1", tripId: null, timestamp: new Date().toISOString(), receivedAt: new Date().toISOString(),
    lat: 13, lng: 80, smoothedLat: 13, smoothedLng: 80, matchedRouteDistanceMeters: null, speedKmh: 20, headingDeg: 0,
    ageSeconds: 0, flags: ["ok"], spoofScore: 0, ...overrides,
  };
}

describe("runRetentionJobs", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = resetDbForTests();
    insertSchool(db, {
      id: "s1", name: "S", timezone: "Asia/Kolkata", contactPhone: "+911", address: "x", dataFiduciaryName: "x",
      settings: { retentionRawLocationDays: 60, retentionBoardingEventsDays: 365, retentionTripSummariesDays: 365, authorizedPickupVerificationEnabled: true, absenceMarkingCutoffMinutesBeforeTrip: 60 },
    } satisfies School);
  });

  it("deletes raw positions older than the retention window", () => {
    const old = new Date(Date.now() - 70 * 86_400_000).toISOString();
    insertProcessedPosition(db, position({ timestamp: old, receivedAt: old }));
    insertProcessedPosition(db, position({ timestamp: new Date().toISOString() }));
    const summary = runRetentionJobs(db);
    const remaining = db.prepare(`SELECT COUNT(*) as c FROM processed_positions`).get() as any;
    expect(remaining.c).toBe(1);
    expect(summary.find((s) => s.category === "raw_location")?.rowsDeleted).toBe(1);
  });

  it("spares positions belonging to an incident-flagged trip even past the retention window", () => {
    insertVehicle(db, { id: "v1", schoolId: "s1", registrationNumber: "x", capacity: 40, fitnessCertExpiry: "2030-01-01", insuranceExpiry: "2030-01-01", pollutionCertExpiry: "2030-01-01", permitExpiry: "2030-01-01", deviceCalibrationExpiry: "2030-01-01" });
    insertBus(db, { id: "bus1", schoolId: "s1", vehicleId: "v1", label: "Bus 1", deviceId: null });
    insertDriver(db, { id: "d1", schoolId: "s1", name: "D", phone: "+9111", licenceNumber: "L", licenceExpiry: "2030-01-01", badgeExpiry: "2030-01-01", medicalCertExpiry: "2030-01-01", policeVerificationExpiry: "2030-01-01", deviceBindingId: null });
    insertRoute(db, { id: "r1", schoolId: "s1", name: "R1", busId: "bus1", driverId: "d1", attendantId: null, polyline: [[13, 80], [13.01, 80]], stops: [] });
    insertTrip(db, {
      id: "trip1", schoolId: "s1", routeId: "r1", busId: "bus1", driverId: "d1", attendantId: null, shift: "morning",
      serviceDate: "2020-01-01", status: "completed", startedAt: null, completedAt: null, cancelledReason: null,
      substituteBusId: null, substituteDriverId: null, currentStopSequence: null, sweepCompletedAt: null, sweepCompletedBy: null,
      incidentFlagged: true, incidentReason: "near miss", incidentReviewDate: "2030-01-01",
    });
    const old = new Date(Date.now() - 70 * 86_400_000).toISOString();
    insertProcessedPosition(db, position({ timestamp: old, receivedAt: old, tripId: "trip1" }));
    runRetentionJobs(db);
    const remaining = db.prepare(`SELECT COUNT(*) as c FROM processed_positions`).get() as any;
    expect(remaining.c).toBe(1);
  });

  it("records a retention_runs row and an audit log entry for every category", () => {
    runRetentionJobs(db);
    const runs = db.prepare(`SELECT COUNT(*) as c FROM retention_runs`).get() as any;
    expect(runs.c).toBeGreaterThan(0);
    const audits = db.prepare(`SELECT COUNT(*) as c FROM audit_log WHERE action = 'retention_delete'`).get() as any;
    expect(audits.c).toBeGreaterThan(0);
  });
});
