import type { DatabaseSync } from "node:sqlite";
import { buildRawPacket } from "../ingestion/deviceAdapter.js";
import { ingestRawPacket } from "../ingestion/pipeline.js";
import { recordBoarding } from "../boarding/boardingService.js";
import { listOpenExceptions } from "../db/boardingRepo.js";
import { listFleetSafetyEventsForSchool } from "../db/boardingRepo.js";
import { getDevice } from "../db/repo.js";

export interface DataQualityReport {
  totalPackets: number;
  accepted: number;
  rejected: number;
  correctlyRejectedBad: number;
  totalBadInjected: number;
  correctlyAcceptedGood: number;
  totalGoodInjected: number;
}

/**
 * Feeds a known-good GPS trace plus a set of deliberately bad packets
 * (replayed sequence, out-of-range coordinates, physically impossible
 * speed, a GPS teleport) through the real ingestion pipeline on a fresh
 * device/bus, and checks the validator's accept/reject decision against
 * the known-correct answer for each one. This is a precision/recall check
 * on the validator, not a measurement of real-world device fault rates
 * (which this environment has no field data for — see README limitations).
 */
export function evaluateDataQuality(db: DatabaseSync, deviceId: string): DataQualityReport {
  const baseLat = 13.08, baseLng = 80.27;
  let seq = (getDevice(db, deviceId)?.lastSequence ?? 0) + 1;
  const replaySequence = seq; // the first "good" sequence number, reused below to test replay rejection
  let accepted = 0, rejected = 0;
  let correctlyAcceptedGood = 0, totalGoodInjected = 0;
  let correctlyRejectedBad = 0, totalBadInjected = 0;

  function send(lat: number, lng: number, speedKmh: number, sequence: number, timestampIso: string): boolean {
    const packet = buildRawPacket({ deviceId, sequence, deviceTimestampIso: timestampIso, lat, lng, speedKmh, headingDeg: 90, accuracyMeters: 8, satelliteCount: 9, panic: false, raw: "eval" });
    const result = ingestRawPacket(db, deviceId, packet);
    if (result.accepted) accepted++; else rejected++;
    return result.accepted;
  }

  // Good trace: 20 plausible points along a short straight line.
  const t0 = Date.now();
  for (let i = 0; i < 20; i++) {
    totalGoodInjected++;
    const ok = send(baseLat + i * 0.0003, baseLng, 24, seq++, new Date(t0 + i * 6000).toISOString());
    if (ok) correctlyAcceptedGood++;
  }

  // Bad: replayed sequence number (should be rejected as a duplicate/replay).
  totalBadInjected++;
  if (!send(baseLat, baseLng, 24, replaySequence, new Date(t0 + 5 * 6000).toISOString())) correctlyRejectedBad++;

  // Bad: out-of-range coordinates (malformed).
  totalBadInjected++;
  if (!send(999, 999, 24, seq++, new Date().toISOString())) correctlyRejectedBad++;

  // Bad: physically impossible speed (fraud/sensor-fault heuristic).
  totalBadInjected++;
  if (!send(baseLat + 0.01, baseLng, 400, seq++, new Date().toISOString())) correctlyRejectedBad++;

  // Bad: teleport — same timestamp cadence but ~5.5km jump, impossible at legal road speed.
  totalBadInjected++;
  if (!send(baseLat + 0.05, baseLng + 0.05, 24, seq++, new Date(t0 + 21 * 6000).toISOString())) correctlyRejectedBad++;

  return { totalPackets: accepted + rejected, accepted, rejected, correctlyRejectedBad, totalBadInjected, correctlyAcceptedGood, totalGoodInjected };
}

export interface SafetyDetectionReport {
  panicDetected: boolean;
  overSpeedDetected: boolean;
  wrongStopExceptionRaised: boolean;
  boardedAfterEndExceptionRaised: boolean;
}

/** Confirms the fleet-safety and boarding-exception detectors actually
 * fire for known trigger conditions, run through the real pipeline/service
 * functions rather than re-implementing the detection logic in the eval. */
export function evaluateSafetyDetection(db: DatabaseSync, deviceId: string, schoolId: string, tripId: string, childId: string, wrongStopId: string): SafetyDetectionReport {
  let seq = (getDevice(db, deviceId)?.lastSequence ?? 0) + 1;
  const t0 = Date.now();
  // Build up a plausible speed first so the panic/over-speed packets have a predecessor to compare against.
  for (let i = 0; i < 5; i++) {
    const packet = buildRawPacket({ deviceId, sequence: seq++, deviceTimestampIso: new Date(t0 + i * 6000).toISOString(), lat: 13.08 + i * 0.0002, lng: 80.27, speedKmh: 25, headingDeg: 90, accuracyMeters: 8, satelliteCount: 9, panic: false, raw: "eval" });
    ingestRawPacket(db, deviceId, packet);
  }
  const panicPacket = buildRawPacket({ deviceId, sequence: seq++, deviceTimestampIso: new Date(t0 + 5 * 6000).toISOString(), lat: 13.081, lng: 80.27, speedKmh: 25, headingDeg: 90, accuracyMeters: 8, satelliteCount: 9, panic: true, raw: "eval" });
  ingestRawPacket(db, deviceId, panicPacket);
  const overSpeedPacket = buildRawPacket({ deviceId, sequence: seq++, deviceTimestampIso: new Date(t0 + 6 * 6000).toISOString(), lat: 13.082, lng: 80.27, speedKmh: 72, headingDeg: 90, accuracyMeters: 8, satelliteCount: 9, panic: false, raw: "eval" });
  ingestRawPacket(db, deviceId, overSpeedPacket);

  const events = listFleetSafetyEventsForSchool(db, schoolId);
  const panicDetected = events.some((e) => e.type === "panic");
  const overSpeedDetected = events.some((e) => e.type === "over_speeding");

  const before = listOpenExceptions(db, schoolId).length;
  recordBoarding(db, { tripId, childId, type: "dropped_off", stopId: wrongStopId, recordedBy: "eval", method: "qr_scan", occurredAtIso: new Date().toISOString() });
  const afterWrongStop = listOpenExceptions(db, schoolId).length;

  db.prepare(`UPDATE trips SET status = 'completed' WHERE id = ?`).run(tripId);
  recordBoarding(db, { tripId, childId, type: "boarded", stopId: null, recordedBy: "eval", method: "qr_scan", occurredAtIso: new Date().toISOString() });
  const afterLateBoarding = listOpenExceptions(db, schoolId).length;

  return {
    panicDetected, overSpeedDetected,
    wrongStopExceptionRaised: afterWrongStop > before,
    boardedAfterEndExceptionRaised: afterLateBoarding > afterWrongStop,
  };
}
