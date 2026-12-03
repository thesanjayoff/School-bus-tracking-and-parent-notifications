import { describe, it, expect, beforeEach } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { resetDbForTests } from "../db/connection.js";
import { insertSchool, insertVehicle, insertBus, insertRoute, insertStop, insertChild, insertDriver, insertAttendant } from "../db/repo.js";
import { insertTrip } from "../db/tripRepo.js";
import { recordBoarding } from "./boardingService.js";
import { recordSweep, IncompleteSweepError } from "./sweep.js";
import { completeTrip, SweepRequiredError, CountMismatchError } from "../trip/stateMachine.js";
import { getTrip } from "../db/tripRepo.js";
import type { School, Vehicle, Bus, Route, Stop, Child, Trip, Driver, Attendant } from "@pallivandi/shared";

function fixture(db: DatabaseSync) {
  insertSchool(db, { id: "s1", name: "S", timezone: "Asia/Kolkata", contactPhone: "+911", address: "x", dataFiduciaryName: "x", settings: { retentionRawLocationDays: 60, retentionBoardingEventsDays: 365, retentionTripSummariesDays: 365, authorizedPickupVerificationEnabled: true, absenceMarkingCutoffMinutesBeforeTrip: 60 } } satisfies School);
  insertVehicle(db, { id: "v1", schoolId: "s1", registrationNumber: "x", capacity: 40, fitnessCertExpiry: "2030-01-01", insuranceExpiry: "2030-01-01", pollutionCertExpiry: "2030-01-01", permitExpiry: "2030-01-01", deviceCalibrationExpiry: "2030-01-01" } satisfies Vehicle);
  insertDriver(db, { id: "driver1", schoolId: "s1", name: "D", phone: "+9111", licenceNumber: "L", licenceExpiry: "2030-01-01", badgeExpiry: "2030-01-01", medicalCertExpiry: "2030-01-01", policeVerificationExpiry: "2030-01-01", deviceBindingId: null } satisfies Driver);
  insertAttendant(db, { id: "att1", schoolId: "s1", name: "A", phone: "+9122", policeVerificationExpiry: "2030-01-01", deviceBindingId: null } satisfies Attendant);
  insertBus(db, { id: "bus1", schoolId: "s1", vehicleId: "v1", label: "Bus 1", deviceId: null } satisfies Bus);
  insertRoute(db, { id: "r1", schoolId: "s1", name: "R1", busId: "bus1", driverId: "driver1", attendantId: "att1", polyline: [[13, 80], [13.01, 80]], stops: [] } satisfies Route);
  insertStop(db, { id: "stop1", routeId: "r1", sequence: 1, name: "Stop 1", lat: 13, lng: 80, scheduledMorningTime: "07:00", scheduledAfternoonTime: "15:00" } satisfies Stop);
  insertChild(db, { id: "childA", schoolId: "s1", schoolStudentId: "x1", firstNameOrNickname: "A", className: "1A", assignedStopId: "stop1", assignedBusId: "bus1", qrToken: "qrA", rfidTag: null } satisfies Child);
  const trip: Trip = {
    id: "trip1", schoolId: "s1", routeId: "r1", busId: "bus1", driverId: "driver1", attendantId: "att1", shift: "morning",
    serviceDate: "2026-06-15", status: "en_route", startedAt: new Date().toISOString(), completedAt: null, cancelledReason: null,
    substituteBusId: null, substituteDriverId: null, currentStopSequence: null, sweepCompletedAt: null, sweepCompletedBy: null,
    incidentFlagged: false, incidentReason: null, incidentReviewDate: null,
  };
  insertTrip(db, trip);
}

describe("end-of-trip sweep gate", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = resetDbForTests();
    fixture(db);
  });

  it("rejects an incomplete checklist outright", () => {
    expect(() => recordSweep(db, "trip1", "att1", { aisleWalked: true, seatsChecked: false, luggageRackChecked: true, busEmptyConfirmed: true })).toThrow(IncompleteSweepError);
  });

  it("refuses to complete a trip with no sweep recorded at all", () => {
    expect(() => completeTrip(db, "trip1")).toThrow(SweepRequiredError);
  });

  it("refuses to complete a trip when boarded/dropped-off counts mismatch", () => {
    recordBoarding(db, { tripId: "trip1", childId: "childA", type: "boarded", stopId: "stop1", recordedBy: "att1", method: "qr_scan", occurredAtIso: new Date().toISOString() });
    // no dropped_off event recorded -> mismatch
    recordSweep(db, "trip1", "att1", { aisleWalked: true, seatsChecked: true, luggageRackChecked: true, busEmptyConfirmed: true });
    expect(() => completeTrip(db, "trip1")).toThrow(CountMismatchError);
  });

  it("completes the trip once a full sweep with matching counts is recorded", () => {
    recordBoarding(db, { tripId: "trip1", childId: "childA", type: "boarded", stopId: "stop1", recordedBy: "att1", method: "qr_scan", occurredAtIso: new Date().toISOString() });
    recordBoarding(db, { tripId: "trip1", childId: "childA", type: "dropped_off", stopId: null, recordedBy: "att1", method: "stop_checklist", occurredAtIso: new Date().toISOString() });
    recordSweep(db, "trip1", "att1", { aisleWalked: true, seatsChecked: true, luggageRackChecked: true, busEmptyConfirmed: true });
    completeTrip(db, "trip1");
    expect(getTrip(db, "trip1")!.status).toBe("completed");
  });
});
