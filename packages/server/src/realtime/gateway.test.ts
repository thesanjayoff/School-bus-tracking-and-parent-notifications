import { describe, it, expect, beforeEach } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { resetDbForTests } from "../db/connection.js";
import {
  insertSchool, insertVehicle, insertBus, insertRoute, insertStop, insertChild, insertGuardian, insertGuardianChildLink, insertDriver, revokeLink,
} from "../db/repo.js";
import { insertTrip } from "../db/tripRepo.js";
import { isAuthorized } from "./gateway.js";
import type { Session } from "@pallivandi/shared";

function staffSession(schoolId: string, role: Session["role"] = "admin"): Session {
  return { id: "sess1", subjectType: "staff", subjectId: "staff1", role, schoolId, createdAt: "", expiresAt: "", revokedAt: null, deviceBindingId: null };
}
function parentSession(guardianId: string, schoolId: string): Session {
  return { id: "sess2", subjectType: "guardian", subjectId: guardianId, role: "parent", schoolId, createdAt: "", expiresAt: "", revokedAt: null, deviceBindingId: null };
}

describe("isAuthorized (realtime subscription hijacking protection)", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = resetDbForTests();
    insertSchool(db, { id: "s1", name: "S", timezone: "Asia/Kolkata", contactPhone: "+911", address: "x", dataFiduciaryName: "x", settings: { retentionRawLocationDays: 60, retentionBoardingEventsDays: 365, retentionTripSummariesDays: 365, authorizedPickupVerificationEnabled: true, absenceMarkingCutoffMinutesBeforeTrip: 60 } });
    insertVehicle(db, { id: "v1", schoolId: "s1", registrationNumber: "x", capacity: 40, fitnessCertExpiry: "2030-01-01", insuranceExpiry: "2030-01-01", pollutionCertExpiry: "2030-01-01", permitExpiry: "2030-01-01", deviceCalibrationExpiry: "2030-01-01" });
    insertDriver(db, { id: "driver1", schoolId: "s1", name: "D", phone: "+9111", licenceNumber: "L", licenceExpiry: "2030-01-01", badgeExpiry: "2030-01-01", medicalCertExpiry: "2030-01-01", policeVerificationExpiry: "2030-01-01", deviceBindingId: null });
    insertBus(db, { id: "bus1", schoolId: "s1", vehicleId: "v1", label: "Bus 1", deviceId: null });
    insertBus(db, { id: "bus2", schoolId: "s1", vehicleId: "v1", label: "Bus 2", deviceId: null });
    insertRoute(db, { id: "r1", schoolId: "s1", name: "R1", busId: "bus1", driverId: "driver1", attendantId: null, polyline: [[13, 80], [13.01, 80]], stops: [] });
    insertStop(db, { id: "stop1", routeId: "r1", sequence: 1, name: "Stop", lat: 13, lng: 80, scheduledMorningTime: "07:00", scheduledAfternoonTime: "15:00" });
    insertChild(db, { id: "child1", schoolId: "s1", schoolStudentId: "x1", firstNameOrNickname: "Kid", className: "1A", assignedStopId: "stop1", assignedBusId: "bus1", qrToken: "qr1", rfidTag: null });
    insertGuardian(db, { id: "guardian1", schoolId: "s1", name: "G", phone: "+9122", preferredLocale: "en", notificationPrefs: { arrivalLeadMinutes: [10], delayAlerts: true, boardingAlerts: true, dropoffAlerts: true, channels: ["push"], quietHoursOverride: null } });
    insertGuardianChildLink(db, { id: "link1", guardianId: "guardian1", childId: "child1", isPrimary: true, canReceiveNotifications: true, status: "active", custodyRestricted: false, grantedAt: new Date().toISOString(), revokedAt: null });
  });

  it("lets staff subscribe to any bus in their own school", () => {
    expect(isAuthorized(db, staffSession("s1"), "bus:bus1")).toBe(true);
    expect(isAuthorized(db, staffSession("s1"), "bus:bus2")).toBe(true);
  });

  it("blocks staff from a bus in a different school", () => {
    expect(isAuthorized(db, staffSession("other-school"), "bus:bus1")).toBe(false);
  });

  it("blocks a parent from a bus their child isn't on", () => {
    expect(isAuthorized(db, parentSession("guardian1", "s1"), "bus:bus2")).toBe(false);
  });

  it("blocks a parent from their own child's bus when no trip is active", () => {
    expect(isAuthorized(db, parentSession("guardian1", "s1"), "bus:bus1")).toBe(false);
  });

  it("allows a parent to subscribe to their child's bus only while a trip is active", () => {
    insertTrip(db, {
      id: "trip1", schoolId: "s1", routeId: "r1", busId: "bus1", driverId: "driver1", attendantId: null, shift: "morning",
      serviceDate: "2026-06-15", status: "en_route", startedAt: new Date().toISOString(), completedAt: null, cancelledReason: null,
      substituteBusId: null, substituteDriverId: null, currentStopSequence: null, sweepCompletedAt: null, sweepCompletedBy: null,
      incidentFlagged: false, incidentReason: null, incidentReviewDate: null,
    });
    expect(isAuthorized(db, parentSession("guardian1", "s1"), "bus:bus1")).toBe(true);
  });

  it("drops authorization the instant the guardian's link is revoked, even mid-active-trip", () => {
    insertTrip(db, {
      id: "trip1", schoolId: "s1", routeId: "r1", busId: "bus1", driverId: "driver1", attendantId: null, shift: "morning",
      serviceDate: "2026-06-15", status: "en_route", startedAt: new Date().toISOString(), completedAt: null, cancelledReason: null,
      substituteBusId: null, substituteDriverId: null, currentStopSequence: null, sweepCompletedAt: null, sweepCompletedBy: null,
      incidentFlagged: false, incidentReason: null, incidentReviewDate: null,
    });
    expect(isAuthorized(db, parentSession("guardian1", "s1"), "bus:bus1")).toBe(true);
    revokeLink(db, "link1", new Date().toISOString());
    expect(isAuthorized(db, parentSession("guardian1", "s1"), "bus:bus1")).toBe(false);
  });

  it("blocks a read_only-adjacent parent role from exceptions/safety admin channels entirely", () => {
    expect(isAuthorized(db, parentSession("guardian1", "s1"), "exceptions:s1")).toBe(false);
    expect(isAuthorized(db, parentSession("guardian1", "s1"), "safety:s1")).toBe(false);
  });

  it("allows staff roles to subscribe to their own school's exceptions/safety channels", () => {
    expect(isAuthorized(db, staffSession("s1", "attendant_lead"), "exceptions:s1")).toBe(true);
    expect(isAuthorized(db, staffSession("s1", "transport_manager"), "safety:s1")).toBe(true);
  });
});
