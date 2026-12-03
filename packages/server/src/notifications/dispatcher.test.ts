import { describe, it, expect, beforeEach, vi } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { resetDbForTests } from "../db/connection.js";
import { insertGuardian, insertChild, insertGuardianChildLink, insertStop, insertBus, insertSchool, insertVehicle, insertRoute } from "../db/repo.js";
import { sendNotification, type NotificationChannels } from "./dispatcher.js";
import type { NotificationChannel } from "./channels/types.js";
import type { Guardian, Child, GuardianChildLink } from "@pallivandi/shared";

function fakeChannel(name: "push" | "sms" | "whatsapp", succeed: boolean): NotificationChannel {
  return { name, send: vi.fn().mockResolvedValue(succeed ? { status: "sent", error: null } : { status: "failed", error: "down" }) };
}

function baseGuardian(id: string, overrides: Partial<Guardian> = {}): Guardian {
  return {
    id, schoolId: "s1", name: "G", phone: "+911234567890", preferredLocale: "en",
    notificationPrefs: { arrivalLeadMinutes: [10], delayAlerts: true, boardingAlerts: true, dropoffAlerts: true, channels: ["push", "sms"], quietHoursOverride: null },
    ...overrides,
  };
}

describe("sendNotification", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = resetDbForTests();
    insertSchool(db, { id: "s1", name: "S", timezone: "Asia/Kolkata", contactPhone: "+911", address: "x", dataFiduciaryName: "x", settings: { retentionRawLocationDays: 60, retentionBoardingEventsDays: 365, retentionTripSummariesDays: 365, authorizedPickupVerificationEnabled: true, absenceMarkingCutoffMinutesBeforeTrip: 60 } });
    insertVehicle(db, { id: "v1", schoolId: "s1", registrationNumber: "x", capacity: 40, fitnessCertExpiry: "2030-01-01", insuranceExpiry: "2030-01-01", pollutionCertExpiry: "2030-01-01", permitExpiry: "2030-01-01", deviceCalibrationExpiry: "2030-01-01" });
    insertBus(db, { id: "bus1", schoolId: "s1", vehicleId: "v1", label: "Bus 1", deviceId: null });
    insertRoute(db, { id: "r1", schoolId: "s1", name: "R1", busId: "bus1", driverId: null, attendantId: null, polyline: [[13, 80], [13.01, 80]], stops: [] });
    insertStop(db, { id: "stop1", routeId: "r1", sequence: 1, name: "Stop", lat: 13, lng: 80, scheduledMorningTime: "07:00", scheduledAfternoonTime: "15:00" });
  });

  function setupChildAndGuardian(link: Partial<GuardianChildLink> = {}): { guardianId: string; childId: string } {
    const guardian = baseGuardian("g1");
    insertGuardian(db, guardian);
    const child: Child = { id: "c1", schoolId: "s1", schoolStudentId: "x", firstNameOrNickname: "Kavin", className: "3A", assignedStopId: "stop1", assignedBusId: "bus1", qrToken: "qr1", rfidTag: null };
    insertChild(db, child);
    insertGuardianChildLink(db, {
      id: "link1", guardianId: "g1", childId: "c1", isPrimary: true, canReceiveNotifications: true, status: "active",
      custodyRestricted: false, grantedAt: new Date().toISOString(), revokedAt: null, ...link,
    });
    return { guardianId: "g1", childId: "c1" };
  }

  it("delivers via the first working channel", async () => {
    const { guardianId, childId } = setupChildAndGuardian();
    const channels: NotificationChannels = { push: fakeChannel("push", true), sms: fakeChannel("sms", true), whatsapp: fakeChannel("whatsapp", true) };
    const result = await sendNotification(db, channels, { guardianId, childId, tripId: null, kind: "boarded", titleKey: "alerts.boarded", bodyParams: { child: "Kavin", time: "07:10" } });
    expect(result.sent).toBe(true);
    expect(channels.push.send).toHaveBeenCalledTimes(1);
    expect(channels.sms.send).not.toHaveBeenCalled();
  });

  it("falls back to the next channel when the first one fails", async () => {
    const { guardianId, childId } = setupChildAndGuardian();
    const channels: NotificationChannels = { push: fakeChannel("push", false), sms: fakeChannel("sms", true), whatsapp: fakeChannel("whatsapp", true) };
    const result = await sendNotification(db, channels, { guardianId, childId, tripId: null, kind: "boarded", titleKey: "alerts.boarded", bodyParams: { child: "Kavin", time: "07:10" } });
    expect(result.sent).toBe(true);
    expect(channels.sms.send).toHaveBeenCalledTimes(1);
  });

  it("blocks a custody-restricted guardian entirely", async () => {
    const { guardianId, childId } = setupChildAndGuardian({ custodyRestricted: true, canReceiveNotifications: false });
    const channels: NotificationChannels = { push: fakeChannel("push", true), sms: fakeChannel("sms", true), whatsapp: fakeChannel("whatsapp", true) };
    const result = await sendNotification(db, channels, { guardianId, childId, tripId: null, kind: "boarded", titleKey: "alerts.boarded", bodyParams: { child: "Kavin", time: "07:10" } });
    expect(result.sent).toBe(false);
    expect(result.reason).toBe("not_authorized");
    expect(channels.push.send).not.toHaveBeenCalled();
  });

  it("blocks a revoked guardian link", async () => {
    const { guardianId, childId } = setupChildAndGuardian({ status: "revoked", revokedAt: new Date().toISOString() });
    const channels: NotificationChannels = { push: fakeChannel("push", true), sms: fakeChannel("sms", true), whatsapp: fakeChannel("whatsapp", true) };
    const result = await sendNotification(db, channels, { guardianId, childId, tripId: null, kind: "boarded", titleKey: "alerts.boarded", bodyParams: { child: "Kavin", time: "07:10" } });
    expect(result.sent).toBe(false);
    expect(result.reason).toBe("not_authorized");
  });

  it("suppresses a non-critical kind during quiet hours but still sends an exception", async () => {
    const guardian = baseGuardian("g2", { notificationPrefs: { arrivalLeadMinutes: [10], delayAlerts: true, boardingAlerts: true, dropoffAlerts: true, channels: ["push"], quietHoursOverride: { startHour: 0, endHour: 23 } } });
    insertGuardian(db, guardian);
    const child: Child = { id: "c2", schoolId: "s1", schoolStudentId: "x", firstNameOrNickname: "Divya", className: "3A", assignedStopId: "stop1", assignedBusId: "bus1", qrToken: "qr2", rfidTag: null };
    insertChild(db, child);
    insertGuardianChildLink(db, { id: "link2", guardianId: "g2", childId: "c2", isPrimary: true, canReceiveNotifications: true, status: "active", custodyRestricted: false, grantedAt: new Date().toISOString(), revokedAt: null });
    const channels: NotificationChannels = { push: fakeChannel("push", true), sms: fakeChannel("sms", true), whatsapp: fakeChannel("whatsapp", true) };

    const quiet = await sendNotification(db, channels, { guardianId: "g2", childId: "c2", tripId: null, kind: "delay", titleKey: "alerts.delay", bodyParams: { minutes: "5" } });
    expect(quiet.sent).toBe(false);
    expect(quiet.reason).toBe("quiet_hours");

    const critical = await sendNotification(db, channels, { guardianId: "g2", childId: "c2", tripId: null, kind: "exception", titleKey: "alerts.exception", bodyParams: { child: "Divya" } });
    expect(critical.sent).toBe(true);
  });

  it("groups repeated arrival-lead alerts within the window", async () => {
    const { guardianId, childId } = setupChildAndGuardian();
    const channels: NotificationChannels = { push: fakeChannel("push", true), sms: fakeChannel("sms", true), whatsapp: fakeChannel("whatsapp", true) };
    const first = await sendNotification(db, channels, { guardianId, childId, tripId: "trip1", kind: "arrival_lead", titleKey: "alerts.arrivalLead", bodyParams: { minutes: "10", stop: "Stop" } });
    const second = await sendNotification(db, channels, { guardianId, childId, tripId: "trip1", kind: "arrival_lead", titleKey: "alerts.arrivalLead", bodyParams: { minutes: "9", stop: "Stop" } });
    expect(first.sent).toBe(true);
    expect(second.sent).toBe(false);
    expect(second.reason).toBe("duplicate_grouping");
  });
});
