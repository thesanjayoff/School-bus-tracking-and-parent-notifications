import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { resetDbForTests } from "../db/connection.js";
import {
  insertSchool, insertVehicle, insertBus, insertRoute, insertStop, insertChild, insertGuardian, insertGuardianChildLink, insertDriver,
} from "../db/repo.js";
import { insertTrip } from "../db/tripRepo.js";
import { recordBoarding } from "../boarding/boardingService.js";
import { wireNotificationEventBridge } from "./eventBridge.js";
import type { NotificationChannels } from "./dispatcher.js";
import type { NotificationChannel } from "./channels/types.js";
import { bus } from "../events.js";

function fakeChannel(name: "push" | "sms" | "whatsapp"): NotificationChannel {
  return { name, send: vi.fn().mockResolvedValue({ status: "sent", error: null }) };
}
function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe("notification event bridge", () => {
  let db: DatabaseSync;
  let channels: NotificationChannels;

  beforeEach(() => {
    db = resetDbForTests();
    channels = { push: fakeChannel("push"), sms: fakeChannel("sms"), whatsapp: fakeChannel("whatsapp") };
    insertSchool(db, { id: "s1", name: "S", timezone: "Asia/Kolkata", contactPhone: "+911", address: "x", dataFiduciaryName: "x", settings: { retentionRawLocationDays: 60, retentionBoardingEventsDays: 365, retentionTripSummariesDays: 365, authorizedPickupVerificationEnabled: true, absenceMarkingCutoffMinutesBeforeTrip: 60 } });
    insertVehicle(db, { id: "v1", schoolId: "s1", registrationNumber: "x", capacity: 40, fitnessCertExpiry: "2030-01-01", insuranceExpiry: "2030-01-01", pollutionCertExpiry: "2030-01-01", permitExpiry: "2030-01-01", deviceCalibrationExpiry: "2030-01-01" });
    insertDriver(db, { id: "driver1", schoolId: "s1", name: "D", phone: "+9111", licenceNumber: "L", licenceExpiry: "2030-01-01", badgeExpiry: "2030-01-01", medicalCertExpiry: "2030-01-01", policeVerificationExpiry: "2030-01-01", deviceBindingId: null });
    insertBus(db, { id: "bus1", schoolId: "s1", vehicleId: "v1", label: "Bus 1", deviceId: null });
    insertRoute(db, { id: "r1", schoolId: "s1", name: "R1", busId: "bus1", driverId: "driver1", attendantId: null, polyline: [[13, 80], [13.01, 80]], stops: [] });
    insertStop(db, { id: "stop1", routeId: "r1", sequence: 1, name: "Gandhi Nagar", lat: 13, lng: 80, scheduledMorningTime: "07:00", scheduledAfternoonTime: "15:00" });
    insertChild(db, { id: "child1", schoolId: "s1", schoolStudentId: "x1", firstNameOrNickname: "Kavin", className: "3A", assignedStopId: "stop1", assignedBusId: "bus1", qrToken: "qr1", rfidTag: null });
    insertGuardian(db, { id: "guardian1", schoolId: "s1", name: "G", phone: "+9122", preferredLocale: "en", notificationPrefs: { arrivalLeadMinutes: [10], delayAlerts: true, boardingAlerts: true, dropoffAlerts: true, channels: ["push"], quietHoursOverride: null } });
    insertGuardianChildLink(db, { id: "link1", guardianId: "guardian1", childId: "child1", isPrimary: true, canReceiveNotifications: true, status: "active", custodyRestricted: false, grantedAt: new Date().toISOString(), revokedAt: null });
    insertTrip(db, {
      id: "trip1", schoolId: "s1", routeId: "r1", busId: "bus1", driverId: "driver1", attendantId: null, shift: "morning",
      serviceDate: "2026-06-15", status: "en_route", startedAt: new Date().toISOString(), completedAt: null, cancelledReason: null,
      substituteBusId: null, substituteDriverId: null, currentStopSequence: null, sweepCompletedAt: null, sweepCompletedBy: null,
      incidentFlagged: false, incidentReason: null, incidentReviewDate: null,
    });
  });

  afterEach(() => {
    bus.removeAllListeners();
  });

  it("notifies the guardian when their child boards", async () => {
    wireNotificationEventBridge(db, channels);
    recordBoarding(db, { tripId: "trip1", childId: "child1", type: "boarded", stopId: "stop1", recordedBy: "driver1", method: "qr_scan", occurredAtIso: new Date().toISOString() });
    await flush();
    expect(channels.push.send).toHaveBeenCalledTimes(1);
    const [, payload] = (channels.push.send as any).mock.calls[0];
    expect(payload.data.childFirstNameOrNickname).toBe("Kavin");
  });

  it("notifies the guardian when their child is dropped off", async () => {
    wireNotificationEventBridge(db, channels);
    recordBoarding(db, { tripId: "trip1", childId: "child1", type: "dropped_off", stopId: "stop1", recordedBy: "driver1", method: "qr_scan", occurredAtIso: new Date().toISOString() });
    await flush();
    expect(channels.push.send).toHaveBeenCalledTimes(1);
  });

  it("does not notify a custody-restricted guardian", async () => {
    db.prepare(`UPDATE guardian_child_links SET custody_restricted = 1, can_receive_notifications = 0 WHERE id = 'link1'`).run();
    wireNotificationEventBridge(db, channels);
    recordBoarding(db, { tripId: "trip1", childId: "child1", type: "boarded", stopId: "stop1", recordedBy: "driver1", method: "qr_scan", occurredAtIso: new Date().toISOString() });
    await flush();
    expect(channels.push.send).not.toHaveBeenCalled();
  });

  it("notifies the guardian when a boarding exception is raised, bypassing quiet hours", async () => {
    db.prepare(`UPDATE guardians SET notification_prefs_json = ? WHERE id = 'guardian1'`).run(
      JSON.stringify({ arrivalLeadMinutes: [10], delayAlerts: true, boardingAlerts: true, dropoffAlerts: true, channels: ["push"], quietHoursOverride: { startHour: 0, endHour: 23 } }),
    );
    wireNotificationEventBridge(db, channels);
    recordBoarding(db, { tripId: "trip1", childId: "child1", type: "dropped_off", stopId: "stop2", recordedBy: "driver1", method: "qr_scan", occurredAtIso: new Date().toISOString() });
    await flush();
    expect(channels.push.send).toHaveBeenCalledTimes(1);
  });
});
