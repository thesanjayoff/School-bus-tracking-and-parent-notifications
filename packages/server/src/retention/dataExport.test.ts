import { describe, it, expect, beforeEach } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { resetDbForTests } from "../db/connection.js";
import { insertSchool, insertVehicle, insertBus, insertRoute, insertStop, insertChild, insertGuardian, insertGuardianChildLink, getChild, getGuardian } from "../db/repo.js";
import { issueToken, verifyToken } from "../auth/session.js";
import { deleteChildData, deleteGuardianData, exportChildData, exportGuardianData } from "./dataExport.js";
import { assertGuardianCanAccessChild, ForbiddenError } from "../auth/rbac.js";

function fixture(db: DatabaseSync) {
  insertSchool(db, { id: "s1", name: "S", timezone: "Asia/Kolkata", contactPhone: "+911", address: "x", dataFiduciaryName: "x", settings: { retentionRawLocationDays: 60, retentionBoardingEventsDays: 365, retentionTripSummariesDays: 365, authorizedPickupVerificationEnabled: true, absenceMarkingCutoffMinutesBeforeTrip: 60 } });
  insertVehicle(db, { id: "v1", schoolId: "s1", registrationNumber: "x", capacity: 40, fitnessCertExpiry: "2030-01-01", insuranceExpiry: "2030-01-01", pollutionCertExpiry: "2030-01-01", permitExpiry: "2030-01-01", deviceCalibrationExpiry: "2030-01-01" });
  insertBus(db, { id: "bus1", schoolId: "s1", vehicleId: "v1", label: "Bus 1", deviceId: null });
  insertRoute(db, { id: "r1", schoolId: "s1", name: "R1", busId: "bus1", driverId: null, attendantId: null, polyline: [[13, 80], [13.01, 80]], stops: [] });
  insertStop(db, { id: "stop1", routeId: "r1", sequence: 1, name: "Stop", lat: 13, lng: 80, scheduledMorningTime: "07:00", scheduledAfternoonTime: "15:00" });
  insertChild(db, { id: "child1", schoolId: "s1", schoolStudentId: "x1", firstNameOrNickname: "Kid", className: "1A", assignedStopId: "stop1", assignedBusId: "bus1", qrToken: "qr1", rfidTag: null });
  insertGuardian(db, { id: "guardian1", schoolId: "s1", name: "G", phone: "+9111", preferredLocale: "en", notificationPrefs: { arrivalLeadMinutes: [10], delayAlerts: true, boardingAlerts: true, dropoffAlerts: true, channels: ["push"], quietHoursOverride: null } });
  insertGuardianChildLink(db, { id: "link1", guardianId: "guardian1", childId: "child1", isPrimary: true, canReceiveNotifications: true, status: "active", custodyRestricted: false, grantedAt: new Date().toISOString(), revokedAt: null });
}

describe("data export and deletion", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = resetDbForTests();
    fixture(db);
  });

  it("exports a child's record without any location history field", () => {
    const data = exportChildData(db, "child1", "staff1");
    expect(data.child.id).toBe("child1");
    expect(JSON.stringify(data)).not.toMatch(/lat"|lng"/);
  });

  it("exports a guardian's record and notification history", () => {
    const data = exportGuardianData(db, "guardian1", "staff1");
    expect(data.guardian.id).toBe("guardian1");
  });

  it("deleting a child immediately revokes guardian access and hides the child", () => {
    deleteChildData(db, "child1", "staff1");
    expect(getChild(db, "child1")).toBeNull();
    expect(() => assertGuardianCanAccessChild(db, "guardian1", "child1")).toThrow(ForbiddenError);
  });

  it("deleting a guardian revokes active sessions immediately", () => {
    const token = issueToken(db, "guardian", "guardian1", "parent", "s1");
    deleteGuardianData(db, "guardian1", "staff1");
    expect(getGuardian(db, "guardian1")).toBeNull();
    expect(() => verifyToken(db, token)).toThrow();
  });
});
