import type { DatabaseSync } from "node:sqlite";
import { buildRawPacket } from "../ingestion/deviceAdapter.js";
import { ingestRawPacket } from "../ingestion/pipeline.js";

export interface LoadTestReport {
  totalPackets: number;
  deviceCount: number;
  wallClockMs: number;
  packetsPerSecond: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  impliedMaxBusesAt7_5sInterval: number;
}

/**
 * Measures this machine's single-process synchronous ingestion throughput
 * by cycling packets across a fixed set of already-registered devices —
 * a measurement of this environment's SQLite/Node ingestion path, not a
 * claim about production hardware, network conditions, or a horizontally
 * scaled deployment (the pipeline has no shared mutable state beyond the
 * DB, so it scales out across processes/instances in the normal way; see
 * README limitations for what this does and doesn't demonstrate).
 */
export function runIngestionLoadTest(db: DatabaseSync, deviceIds: string[], packetsPerDevice: number): LoadTestReport {
  const latenciesMs: number[] = [];
  let seq = 1;
  const start = process.hrtime.bigint();

  for (let i = 0; i < packetsPerDevice; i++) {
    for (const deviceId of deviceIds) {
      const packet = buildRawPacket({
        deviceId, sequence: seq++, deviceTimestampIso: new Date().toISOString(),
        lat: 13.08 + i * 0.0001, lng: 80.27 + i * 0.0001, speedKmh: 22, headingDeg: 90,
        accuracyMeters: 8, satelliteCount: 9, panic: false, raw: "eval-load",
      });
      const callStart = process.hrtime.bigint();
      ingestRawPacket(db, deviceId, packet);
      latenciesMs.push(Number(process.hrtime.bigint() - callStart) / 1e6);
    }
  }

  const wallClockMs = Number(process.hrtime.bigint() - start) / 1e6;
  const totalPackets = deviceIds.length * packetsPerDevice;
  latenciesMs.sort((a, b) => a - b);
  const pct = (p: number) => latenciesMs[Math.min(latenciesMs.length - 1, Math.floor(latenciesMs.length * p))] ?? 0;
  const packetsPerSecond = totalPackets / (wallClockMs / 1000);

  return {
    totalPackets, deviceCount: deviceIds.length, wallClockMs: Math.round(wallClockMs),
    packetsPerSecond: Math.round(packetsPerSecond), p50Ms: Math.round(pct(0.5) * 100) / 100,
    p95Ms: Math.round(pct(0.95) * 100) / 100, p99Ms: Math.round(pct(0.99) * 100) / 100,
    impliedMaxBusesAt7_5sInterval: Math.floor(packetsPerSecond * 7.5),
  };
}
