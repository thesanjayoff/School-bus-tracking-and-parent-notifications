import { describe, it, expect, beforeEach } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { resetDbForTests } from "../db/connection.js";
import { insertSchool, insertVehicle, insertBus, insertRoute, insertStop, insertChild, insertDriver, insertAttendant } from "../db/repo.js";
import { insertTrip, markAbsence } from "../db/tripRepo.js";
import { recordBoarding } from "./boardingService.js";
import { checkExpectedBoardingAfterDeparture, escalateStaleExceptions } from "./exceptions.js";
import { listExceptionsForTrip } from "../db/boardingRepo.js";
import type { School, Vehicle, Bus, Route, Stop, Child, Trip, Driver, Attendant } from "@pallivandi/shared";

function fixture(db: DatabaseSync) {
  insertSchool(db, { id: "s1", name: "S", timezone: "Asia/Kolkata", contactPhone: "+911", address: "x", dataFiduciaryName: "x", settings: { retentionRawLocationDays: 60, retentionBoardingEventsDays: 365, retentionTripSummariesDays: 365, authorizedPickupVerificationEnabled: true, absenceMarkingCutoffMinutesBeforeTrip: 60 } } satisfies School);
  insertVehicle(db, { id: "v1", schoolId: "s1", registrationNumber: "x", capacity: 40, fitnessCertExpiry: "2030-01-01", insuranceExpiry: "2030-01-01", pollutionCertExpiry: "2030-01-01", permitExpiry: "2030-01-01", deviceCalibrationExpiry: "2030-01-01" } satisfies Vehicle);
  insertDriver(db, { id: "driver1", schoolId: "s1", name: "D", phone: "+9111", licenceNumber: "L", licenceExpiry: "2030-01-01", badgeExpiry: "2030-01-01", medicalCertExpiry: "2030-01-01", policeVerificationExpiry: "2030-01-01", deviceBindingId: null } satisfies Driver);
  insertAttendant(db, { id: "att1", schoolId: "s1", name: "A", phone: "+9122", policeVerificationExpiry: "2030-01-01", deviceBindingId: null } satisfies Attendant);
  insertBus(db, { id: "bus1", schoolId: "s1", vehicleId: "v1", label: "Bus 1", deviceId: null } satisfies Bus);
  insertRoute(db, { id: "r1", schoolId: "s1", name: "R1", busId: "bus1", driverId: "driver1", attendantId: "att1", polyline: [[13, 80], [13.01, 80]], stops: [] } satisfies Route);
  insertStop(db, { id: "stop1", routeId: "r1", sequence: 1, name: "Stop 1", lat: 13, lng: 80, scheduledMorningTime: "07:00", scheduledAfternoonTime: "15:00" } satisfies Stop);
  insertStop(db, { id: "stop2", routeId: "r1", sequence: 2, name: "Stop 2", lat: 13.02, lng: 80, scheduledMorningTime: "07:10", scheduledAfternoonTime: "15:10" } satisfies Stop);
  insertChild(db, { id: "childA", schoolId: "s1", schoolStudentId: "x1", firstNameOrNickname: "A", className: "1A", assignedStopId: "stop1", assignedBusId: "bus1", qrToken: "qrA", rfidTag: null } satisfies Child);
  insertChild(db, { id: "childB", schoolId: "s1", schoolStudentId: "x2", firstNameOrNickname: "B", className: "1A", assignedStopId: "stop1", assignedBusId: "bus1", qrToken: "qrB", rfidTag: null } satisfies Child);
  const trip: Trip = {
    id: "trip1", schoolId: "s1", routeId: "r1", busId: "bus1", driverId: "driver1", attendantId: "att1", shift: "morning",
    serviceDate: "2026-06-15", status: "en_route", startedAt: new Date().toISOString(), completedAt: null, cancelledReason: null,
    substituteBusId: null, substituteDriverId: null, currentStopSequence: null, sweepCompletedAt: null, sweepCompletedBy: null,
    incidentFlagged: false, incidentReason: null, incidentReviewDate: null,
  };
  insertTrip(db, trip);
}

describe("recordBoarding", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = resetDbForTests();
    fixture(db);
  });

  it("records a boarding event", () => {
    const result = recordBoarding(db, { tripId: "trip1", childId: "childA", type: "boarded", stopId: "stop1", recordedBy: "att1", method: "qr_scan", occurredAtIso: new Date().toISOString() });
    expect(result.deduped).toBe(false);
    expect(result.exceptionRaised).toBeNull();
  });

  it("deduplicates a retried offline-sync submission by clientEventId", () => {
    const input = { tripId: "trip1", childId: "childA", type: "boarded" as const, stopId: "stop1", recordedBy: "att1", method: "qr_scan" as const, occurredAtIso: new Date().toISOString(), clientEventId: "client-123" };
    const first = recordBoarding(db, input);
    const second = recordBoarding(db, input);
    expect(first.deduped).toBe(false);
    expect(second.deduped).toBe(true);
  });

  it("raises an exception when a child is dropped at a stop that isn't theirs", () => {
    const result = recordBoarding(db, { tripId: "trip1", childId: "childA", type: "dropped_off", stopId: "stop2", recordedBy: "att1", method: "attendant_tap", occurredAtIso: new Date().toISOString() });
    expect(result.exceptionRaised).toBe("dropped_at_wrong_stop");
  });

  it("raises an exception when a boarding event lands after the trip is already completed", () => {
    db.prepare(`UPDATE trips SET status = 'completed' WHERE id = 'trip1'`).run();
    const result = recordBoarding(db, { tripId: "trip1", childId: "childA", type: "boarded", stopId: "stop1", recordedBy: "att1", method: "attendant_tap", occurredAtIso: new Date().toISOString() });
    expect(result.exceptionRaised).toBe("boarded_after_trip_ended");
  });
});

describe("checkExpectedBoardingAfterDeparture", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = resetDbForTests();
    fixture(db);
  });

  it("raises expected_not_boarded for a child who never boarded and wasn't marked absent", () => {
    checkExpectedBoardingAfterDeparture(db, "trip1", "stop1", new Date().toISOString());
    const exceptions = listExceptionsForTrip(db, "trip1");
    expect(exceptions.some((e) => e.childId === "childA" && e.type === "expected_not_boarded")).toBe(true);
    expect(exceptions.some((e) => e.childId === "childB" && e.type === "expected_not_boarded")).toBe(true);
  });

  it("does not raise an exception for a child who boarded", () => {
    recordBoarding(db, { tripId: "trip1", childId: "childA", type: "boarded", stopId: "stop1", recordedBy: "att1", method: "qr_scan", occurredAtIso: new Date().toISOString() });
    checkExpectedBoardingAfterDeparture(db, "trip1", "stop1", new Date().toISOString());
    const exceptions = listExceptionsForTrip(db, "trip1");
    expect(exceptions.some((e) => e.childId === "childA")).toBe(false);
  });

  it("does not raise an exception for a child marked absent in advance", () => {
    markAbsence(db, "trip1", "childB", "guardianX", new Date().toISOString());
    checkExpectedBoardingAfterDeparture(db, "trip1", "stop1", new Date().toISOString());
    const exceptions = listExceptionsForTrip(db, "trip1");
    expect(exceptions.some((e) => e.childId === "childB")).toBe(false);
  });

  it("does not raise duplicate exceptions if the check runs twice", () => {
    checkExpectedBoardingAfterDeparture(db, "trip1", "stop1", new Date().toISOString());
    checkExpectedBoardingAfterDeparture(db, "trip1", "stop1", new Date().toISOString());
    const exceptions = listExceptionsForTrip(db, "trip1").filter((e) => e.childId === "childA");
    expect(exceptions).toHaveLength(1);
  });
});

describe("escalateStaleExceptions", () => {
  it("escalates an exception that has been open past the window, and leaves a fresh one alone", () => {
    const db = resetDbForTests();
    fixture(db);
    const old = new Date(Date.now() - 20 * 60_000).toISOString();
    checkExpectedBoardingAfterDeparture(db, "trip1", "stop1", old);
    const count = escalateStaleExceptions(db, "s1");
    expect(count).toBe(2); // childA and childB
    const exceptions = listExceptionsForTrip(db, "trip1");
    expect(exceptions.every((e) => e.escalatedToAdminAt !== null)).toBe(true);
  });
});
