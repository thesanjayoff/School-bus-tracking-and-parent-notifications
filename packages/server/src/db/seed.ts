import path from "node:path";
import { writeFileSync, mkdirSync } from "node:fs";
import { generateSeedBundle, generateScenarioDay } from "@pallivandi/simulator";
import type { ProcessedPosition } from "@pallivandi/shared";
import { openDatabase, newId } from "./connection.js";
import {
  insertSchool, insertVehicle, insertDriver, insertAttendant, insertBus, insertRoute, insertChild,
  insertGuardian, insertGuardianChildLink, insertAuthorizedPickupPerson, insertDevice, getRouteWithStops,
} from "./repo.js";
import { insertTrip, markAbsence } from "./tripRepo.js";
import { insertProcessedPosition } from "./positionRepo.js";
import { insertBoardingEvent, insertSafetyException, insertSweepRecord } from "./boardingRepo.js";
import { learnFromTrip } from "../eta/speedProfiles.js";
import { hashDeviceSecret } from "../auth/deviceAuth.js";
import { hashPassword } from "../auth/password.js";
import { insertStaffUser } from "../db/authRepo.js";

function dateDaysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

function run() {
  const dbPath = process.env.PALLIVANDI_DB_PATH ?? path.join(process.cwd(), "data", "pallivandi.db");
  const dataDir = path.dirname(dbPath);
  mkdirSync(dataDir, { recursive: true });
  const db = openDatabase(dbPath);

  console.log(`Seeding demo data into ${dbPath} ...`);
  db.exec("BEGIN");

  const bundle = generateSeedBundle({ seed: 42, busCount: 10, childrenPerBus: 30 });

  insertSchool(db, bundle.school);
  for (const v of bundle.vehicles) insertVehicle(db, v);
  for (const d of bundle.drivers) insertDriver(db, d);
  for (const a of bundle.attendants) insertAttendant(db, a);
  for (const b of bundle.buses) insertBus(db, b);
  for (const r of bundle.routes) insertRoute(db, r);
  for (const c of bundle.children) insertChild(db, c);
  for (const g of bundle.guardians) insertGuardian(db, g);
  for (const l of bundle.guardianChildLinks) insertGuardianChildLink(db, l);
  for (const p of bundle.authorizedPickupPersons) insertAuthorizedPickupPerson(db, p);

  const deviceSecrets: Record<string, string> = {};
  for (const device of bundle.devices) {
    const plaintextSecret = `${device.imeiOrIdentity}-demo-secret`;
    deviceSecrets[device.id] = plaintextSecret;
    insertDevice(db, { ...device, secretHash: hashDeviceSecret(plaintextSecret) });
  }
  writeFileSync(path.join(dataDir, "device-secrets.json"), JSON.stringify(deviceSecrets, null, 2));
  console.log(`Wrote device secrets (demo only, never commit this) to ${path.join(dataDir, "device-secrets.json")}`);

  const demoStaff: Array<{ username: string; password: string; role: "admin" | "transport_manager" | "attendant_lead" | "read_only"; name: string }> = [
    { username: "admin", password: "admin123", role: "admin", name: "Demo Admin" },
    { username: "manager", password: "manager123", role: "transport_manager", name: "Demo Transport Manager" },
    { username: "lead", password: "lead123", role: "attendant_lead", name: "Demo Attendant Lead" },
    { username: "viewer", password: "viewer123", role: "read_only", name: "Demo Read-only Viewer" },
  ];
  for (const s of demoStaff) {
    insertStaffUser(db, { id: newId("staff"), schoolId: bundle.school.id, name: s.name, role: s.role, username: s.username, passwordHash: hashPassword(s.password) });
  }
  console.log("Demo admin dashboard logins: admin/admin123, manager/manager123, lead/lead123, viewer/viewer123 (DEMO ONLY)");

  // 5 historical weekdays of completed trips so reports/ETA learning have data from first run.
  let historicalDays = 0;
  let offset = 1;
  while (historicalDays < 5 && offset < 14) {
    const date = new Date();
    date.setDate(date.getDate() - offset);
    offset++;
    if (date.getDay() === 0 || date.getDay() === 6) continue; // skip weekends
    const serviceDate = date.toISOString().slice(0, 10);
    seedHistoricalDay(db, bundle, serviceDate, 1000 + historicalDays);
    historicalDays++;
  }

  // Today: both shifts, not_started, ready for the live demo / driver app / simulator feed.
  const today = new Date().toISOString().slice(0, 10);
  for (const route of bundle.routes) {
    for (const shift of ["morning", "afternoon"] as const) {
      insertTrip(db, {
        id: `trip-${route.id}-${shift}-${today}`, schoolId: bundle.school.id, routeId: route.id, busId: route.busId!,
        driverId: route.driverId!, attendantId: route.attendantId, shift, serviceDate: today, status: "not_started",
        startedAt: null, completedAt: null, cancelledReason: null, substituteBusId: null, substituteDriverId: null,
        currentStopSequence: null, sweepCompletedAt: null, sweepCompletedBy: null, incidentFlagged: false,
        incidentReason: null, incidentReviewDate: null,
      });
    }
  }

  db.exec("COMMIT");
  console.log(`Seed complete: ${bundle.buses.length} buses, ${bundle.children.length} children, ${historicalDays} historical service days.`);
}

function seedHistoricalDay(db: ReturnType<typeof openDatabase>, bundle: ReturnType<typeof generateSeedBundle>, serviceDate: string, seed: number) {
  const day = generateScenarioDay(bundle, serviceDate, seed);
  for (const trip of day.trips) {
    insertTrip(db, {
      id: trip.tripId, schoolId: bundle.school.id, routeId: trip.routeId, busId: trip.busId, driverId: trip.driverId,
      attendantId: trip.attendantId, shift: trip.shift, serviceDate: trip.serviceDate, status: "completed",
      startedAt: trip.departureIso, completedAt: trip.arrivalIso, cancelledReason: null, substituteBusId: null,
      substituteDriverId: null, currentStopSequence: null, sweepCompletedAt: trip.arrivalIso, sweepCompletedBy: trip.attendantId,
      incidentFlagged: false, incidentReason: null, incidentReviewDate: null,
    });

    for (const childId of trip.absentChildIds) {
      markAbsence(db, trip.tripId, childId, "demo-guardian", trip.departureIso);
    }

    const route = getRouteWithStops(db, trip.routeId)!;
    const deviceId = bundle.buses.find((b) => b.id === trip.busId)?.deviceId ?? "";
    for (const pos of trip.positions) {
      const processed: ProcessedPosition = {
        busId: trip.busId, deviceId, tripId: trip.tripId, timestamp: pos.timestampIso,
        receivedAt: pos.timestampIso, lat: pos.lat, lng: pos.lng, smoothedLat: pos.lat, smoothedLng: pos.lng,
        matchedRouteDistanceMeters: 0, speedKmh: pos.speedKmh, headingDeg: pos.headingDeg, ageSeconds: 0,
        flags: ["ok"], spoofScore: 0,
      };
      insertProcessedPosition(db, processed);
    }

    for (const evt of trip.boardingEvents) {
      insertBoardingEvent(db, {
        id: newId("board"), tripId: trip.tripId, childId: evt.childId, type: evt.type, stopId: evt.stopId,
        recordedAt: evt.atIso, recordedBy: trip.attendantId ?? trip.driverId, method: evt.method,
        correctedFromEventId: null, correctionReason: null, pickedUpByAuthorizedPersonId: null, syncedFromOffline: false,
      });
    }
    for (const exc of trip.exceptions) {
      insertSafetyException(db, {
        id: newId("exc"), tripId: trip.tripId, childId: exc.childId, type: exc.type, detectedAt: exc.detectedAtIso,
        resolvedAt: exc.detectedAtIso, resolvedBy: trip.attendantId, escalatedToAdminAt: null, notes: "auto-resolved in historical seed data",
      });
    }
    insertSweepRecord(db, {
      id: newId("sweep"), tripId: trip.tripId, performedBy: trip.attendantId ?? trip.driverId, performedAt: trip.sweep.atIso,
      aisleWalked: true, seatsChecked: true, luggageRackChecked: true, busEmptyConfirmed: true,
      boardedCount: trip.sweep.boardedCount, droppedOffCount: trip.sweep.droppedOffCount, countMismatch: trip.sweep.countMismatch,
    });

    learnFromTrip(db, route, trip.shift, trip.departureIso, trip.stopArrivals, trip.arrivalIso);
  }
}

run();
