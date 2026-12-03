import path from "node:path";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { generateSeedBundle, generateScenarioDay } from "@pallivandi/simulator";
import type { ProcessedPosition } from "@pallivandi/shared";
import { openDatabase, newId } from "../db/connection.js";
import {
  insertSchool, insertVehicle, insertDriver, insertAttendant, insertBus, insertRoute, insertChild,
  insertGuardian, insertGuardianChildLink, insertDevice, getRouteWithStops,
} from "../db/repo.js";
import { insertTrip, markAbsence } from "../db/tripRepo.js";
import { insertProcessedPosition } from "../db/positionRepo.js";
import { insertBoardingEvent, insertSafetyException, insertSweepRecord } from "../db/boardingRepo.js";
import { learnFromTrip } from "../eta/speedProfiles.js";
import { hashDeviceSecret } from "../auth/deviceAuth.js";
import { backtestEtaAccuracy, summarizeEtaSamples } from "./etaAccuracy.js";
import { evaluateDataQuality, evaluateSafetyDetection } from "./pipelineQuality.js";
import { runIngestionLoadTest } from "./loadTest.js";

function seedTrainingDay(db: ReturnType<typeof openDatabase>, bundle: ReturnType<typeof generateSeedBundle>, serviceDate: string, seed: number) {
  const day = generateScenarioDay(bundle, serviceDate, seed);
  for (const trip of day.trips) {
    insertTrip(db, {
      id: trip.tripId, schoolId: bundle.school.id, routeId: trip.routeId, busId: trip.busId, driverId: trip.driverId,
      attendantId: trip.attendantId, shift: trip.shift, serviceDate: trip.serviceDate, status: "completed",
      startedAt: trip.departureIso, completedAt: trip.arrivalIso, cancelledReason: null, substituteBusId: null,
      substituteDriverId: null, currentStopSequence: null, sweepCompletedAt: trip.arrivalIso, sweepCompletedBy: trip.attendantId,
      incidentFlagged: false, incidentReason: null, incidentReviewDate: null,
    });
    for (const childId of trip.absentChildIds) markAbsence(db, trip.tripId, childId, "eval-guardian", trip.departureIso);
    const route = getRouteWithStops(db, trip.routeId)!;
    const deviceId = bundle.buses.find((b) => b.id === trip.busId)?.deviceId ?? "";
    for (const pos of trip.positions) {
      const processed: ProcessedPosition = {
        busId: trip.busId, deviceId, tripId: trip.tripId, timestamp: pos.timestampIso, receivedAt: pos.timestampIso,
        lat: pos.lat, lng: pos.lng, smoothedLat: pos.lat, smoothedLng: pos.lng, matchedRouteDistanceMeters: 0,
        speedKmh: pos.speedKmh, headingDeg: pos.headingDeg, ageSeconds: 0, flags: ["ok"], spoofScore: 0,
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
        resolvedAt: exc.detectedAtIso, resolvedBy: trip.attendantId, escalatedToAdminAt: null, notes: "eval training day",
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

function runUnitAndIntegrationTests(): { numTotalTests: number; numPassedTests: number; numFailedTests: number } {
  try {
    const out = execFileSync("npx", ["vitest", "run", "--reporter=json"], { cwd: process.cwd(), encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"], shell: true });
    const json = JSON.parse(out);
    return { numTotalTests: json.numTotalTests, numPassedTests: json.numPassedTests, numFailedTests: json.numFailedTests };
  } catch (err: any) {
    // vitest exits non-zero on any failure but still prints the JSON report to stdout.
    try {
      const json = JSON.parse(err.stdout?.toString() ?? "{}");
      return { numTotalTests: json.numTotalTests ?? 0, numPassedTests: json.numPassedTests ?? 0, numFailedTests: json.numFailedTests ?? 0 };
    } catch {
      return { numTotalTests: 0, numPassedTests: 0, numFailedTests: -1 };
    }
  }
}

function main() {
  const dbPath = path.join(process.cwd(), "data", "eval.db");
  rmSync(dbPath, { force: true });
  rmSync(`${dbPath}-shm`, { force: true });
  rmSync(`${dbPath}-wal`, { force: true });
  mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = openDatabase(dbPath);

  console.log("=== Pallivandi evaluation suite ===\n");

  const bundle = generateSeedBundle({ seed: 7, busCount: 4, childrenPerBus: 18 });
  db.exec("BEGIN");
  insertSchool(db, bundle.school);
  for (const v of bundle.vehicles) insertVehicle(db, v);
  for (const d of bundle.drivers) insertDriver(db, d);
  for (const a of bundle.attendants) insertAttendant(db, a);
  for (const b of bundle.buses) insertBus(db, b);
  for (const r of bundle.routes) insertRoute(db, r);
  for (const c of bundle.children) insertChild(db, c);
  for (const g of bundle.guardians) insertGuardian(db, g);
  for (const l of bundle.guardianChildLinks) insertGuardianChildLink(db, l);
  for (const device of bundle.devices) insertDevice(db, { ...device, secretHash: hashDeviceSecret(`${device.imeiOrIdentity}-eval-secret`) });

  // 15 weekdays (3 full weeks) so each weekday-of-week bucket recurs 3 times — the learned
  // model requires >=2 samples per (route, shift, leg, day-of-week, hour) cell, which a single
  // calendar week could never satisfy on its own. The held-out day below falls on the same
  // weekday as some of these but on a date never seeded here.
  let trainingDate = new Date("2026-01-05T00:00:00+05:30"); // a Monday
  let trainingSeed = 3000;
  let trainingDaysSeeded = 0;
  while (trainingDaysSeeded < 15) {
    if (trainingDate.getDay() !== 0 && trainingDate.getDay() !== 6) {
      seedTrainingDay(db, bundle, trainingDate.toISOString().slice(0, 10), trainingSeed++);
      trainingDaysSeeded++;
    }
    trainingDate.setDate(trainingDate.getDate() + 1);
  }
  db.exec("COMMIT");

  console.log("1) ETA accuracy (backtest on a held-out day never used to train the speed model)");
  const samples = backtestEtaAccuracy(db, bundle, "2026-02-10", 9999); // same weekday (Tuesday) as several training days, but never itself seeded above
  const etaSummary = summarizeEtaSamples(samples);
  for (const row of etaSummary) {
    console.log(`   lead ${row.leadMinutes} min: n=${row.sampleCount}  MAE=${row.maeMinutes} min  bias=${row.biasMinutes} min  basis=${JSON.stringify(row.basisCounts)}`);
  }

  console.log("\n2) Data quality — ingestion validator precision/recall on injected bad packets");
  const dq = evaluateDataQuality(db, bundle.devices[0]!.id);
  console.log(`   accepted ${dq.correctlyAcceptedGood}/${dq.totalGoodInjected} good packets, correctly rejected ${dq.correctlyRejectedBad}/${dq.totalBadInjected} bad packets`);

  console.log("\n3) Safety & exception detection");
  const firstBus = bundle.buses[1]!;
  const firstRoute = bundle.routes.find((r) => r.busId === firstBus.id)!;
  const firstChild = bundle.children.find((c) => c.assignedBusId === firstBus.id)!;
  const otherStop = firstRoute.stops.find((s) => s.id !== firstChild.assignedStopId)!;
  const evalTripId = newId("trip-eval");
  insertTrip(db, {
    id: evalTripId, schoolId: bundle.school.id, routeId: firstRoute.id, busId: firstBus.id, driverId: firstRoute.driverId!,
    attendantId: firstRoute.attendantId, shift: "morning", serviceDate: "2026-03-01", status: "en_route",
    startedAt: new Date().toISOString(), completedAt: null, cancelledReason: null, substituteBusId: null,
    substituteDriverId: null, currentStopSequence: null, sweepCompletedAt: null, sweepCompletedBy: null,
    incidentFlagged: false, incidentReason: null, incidentReviewDate: null,
  });
  const safety = evaluateSafetyDetection(db, firstBus.deviceId!, bundle.school.id, evalTripId, firstChild.id, otherStop.id);
  console.log(`   panic detected: ${safety.panicDetected}  over-speed detected: ${safety.overSpeedDetected}`);
  console.log(`   wrong-stop exception raised: ${safety.wrongStopExceptionRaised}  boarded-after-trip-ended exception raised: ${safety.boardedAfterEndExceptionRaised}`);

  console.log("\n4) Ingestion load test (this machine, single process)");
  const deviceIds = bundle.devices.map((d) => d.id);
  const load = runIngestionLoadTest(db, deviceIds, 50);
  console.log(`   ${load.totalPackets} packets across ${load.deviceCount} devices in ${load.wallClockMs} ms => ${load.packetsPerSecond} packets/sec`);
  console.log(`   latency p50=${load.p50Ms}ms p95=${load.p95Ms}ms p99=${load.p99Ms}ms`);
  console.log(`   implied max buses sustainable at a 7.5s report interval on this machine: ~${load.impliedMaxBusesAt7_5sInterval}`);

  console.log("\n5) Automated test suite (privacy/authorization/IDOR/WS-hijacking coverage lives here, not re-implemented in this script)");
  const tests = runUnitAndIntegrationTests();
  console.log(`   ${tests.numPassedTests}/${tests.numTotalTests} tests passing${tests.numFailedTests > 0 ? ` (${tests.numFailedTests} FAILING)` : ""}`);

  const report = { generatedAt: new Date().toISOString(), etaSummary, dataQuality: dq, safetyDetection: safety, loadTest: load, testSuite: tests };
  writeFileSync(path.join(process.cwd(), "eval-report.json"), JSON.stringify(report, null, 2));
  console.log("\nWrote packages/server/eval-report.json");
}

main();
