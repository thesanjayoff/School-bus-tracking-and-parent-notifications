import { describe, it, expect, beforeEach } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { resetDbForTests } from "../db/connection.js";
import { insertGuardian, insertChild, insertGuardianChildLink, insertStop, insertBus, insertSchool, insertVehicle, insertRoute } from "../db/repo.js";
import { assertGuardianCanAccessChild, ForbiddenError } from "./rbac.js";
import { revokeLink } from "../db/repo.js";

describe("assertGuardianCanAccessChild (IDOR protection)", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = resetDbForTests();
    insertSchool(db, { id: "s1", name: "S", timezone: "Asia/Kolkata", contactPhone: "+911", address: "x", dataFiduciaryName: "x", settings: { retentionRawLocationDays: 60, retentionBoardingEventsDays: 365, retentionTripSummariesDays: 365, authorizedPickupVerificationEnabled: true, absenceMarkingCutoffMinutesBeforeTrip: 60 } });
    insertVehicle(db, { id: "v1", schoolId: "s1", registrationNumber: "x", capacity: 40, fitnessCertExpiry: "2030-01-01", insuranceExpiry: "2030-01-01", pollutionCertExpiry: "2030-01-01", permitExpiry: "2030-01-01", deviceCalibrationExpiry: "2030-01-01" });
    insertBus(db, { id: "bus1", schoolId: "s1", vehicleId: "v1", label: "Bus 1", deviceId: null });
    insertRoute(db, { id: "r1", schoolId: "s1", name: "R1", busId: "bus1", driverId: null, attendantId: null, polyline: [[13, 80], [13.01, 80]], stops: [] });
    insertStop(db, { id: "stop1", routeId: "r1", sequence: 1, name: "Stop", lat: 13, lng: 80, scheduledMorningTime: "07:00", scheduledAfternoonTime: "15:00" });

    insertGuardian(db, { id: "guardianA", schoolId: "s1", name: "A", phone: "+9111", preferredLocale: "en", notificationPrefs: { arrivalLeadMinutes: [10], delayAlerts: true, boardingAlerts: true, dropoffAlerts: true, channels: ["push"], quietHoursOverride: null } });
    insertGuardian(db, { id: "guardianB", schoolId: "s1", name: "B", phone: "+9122", preferredLocale: "en", notificationPrefs: { arrivalLeadMinutes: [10], delayAlerts: true, boardingAlerts: true, dropoffAlerts: true, channels: ["push"], quietHoursOverride: null } });

    insertChild(db, { id: "childA", schoolId: "s1", schoolStudentId: "x1", firstNameOrNickname: "A-kid", className: "1A", assignedStopId: "stop1", assignedBusId: "bus1", qrToken: "qrA", rfidTag: null });
    insertChild(db, { id: "childB", schoolId: "s1", schoolStudentId: "x2", firstNameOrNickname: "B-kid", className: "1A", assignedStopId: "stop1", assignedBusId: "bus1", qrToken: "qrB", rfidTag: null });

    insertGuardianChildLink(db, { id: "linkA", guardianId: "guardianA", childId: "childA", isPrimary: true, canReceiveNotifications: true, status: "active", custodyRestricted: false, grantedAt: new Date().toISOString(), revokedAt: null });
    insertGuardianChildLink(db, { id: "linkRestricted", guardianId: "guardianB", childId: "childA", isPrimary: false, canReceiveNotifications: false, status: "active", custodyRestricted: true, grantedAt: new Date().toISOString(), revokedAt: null });
    insertGuardianChildLink(db, { id: "linkB", guardianId: "guardianB", childId: "childB", isPrimary: true, canReceiveNotifications: true, status: "active", custodyRestricted: false, grantedAt: new Date().toISOString(), revokedAt: null });
  });

  it("allows a guardian to access their own linked child", () => {
    expect(() => assertGuardianCanAccessChild(db, "guardianA", "childA")).not.toThrow();
  });

  it("blocks guardian A from accessing guardian B's child by substituting the ID (IDOR)", () => {
    expect(() => assertGuardianCanAccessChild(db, "guardianA", "childB")).toThrow(ForbiddenError);
  });

  it("blocks a custody-restricted guardian even though a link row exists", () => {
    expect(() => assertGuardianCanAccessChild(db, "guardianB", "childA")).toThrow(ForbiddenError);
  });

  it("blocks access immediately after a link is revoked", () => {
    expect(() => assertGuardianCanAccessChild(db, "guardianB", "childB")).not.toThrow();
    revokeLink(db, "linkB", new Date().toISOString());
    expect(() => assertGuardianCanAccessChild(db, "guardianB", "childB")).toThrow(ForbiddenError);
  });

  it("blocks access to a child that was never linked at all", () => {
    expect(() => assertGuardianCanAccessChild(db, "guardianA", "nonexistent-child")).toThrow(ForbiddenError);
  });
});
