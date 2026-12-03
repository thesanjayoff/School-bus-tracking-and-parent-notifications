import type { DatabaseSync } from "node:sqlite";
import type { Trip, Route } from "@pallivandi/shared";
import type { SeedBundle } from "@pallivandi/simulator";
import { generateScenarioDay } from "@pallivandi/simulator";
import { getRouteWithStops, getBus } from "../db/repo.js";
import { buildRawPacket } from "../ingestion/deviceAdapter.js";
import { ingestRawPacket } from "../ingestion/pipeline.js";
import { computeEta } from "../eta/etaEngine.js";
import { withFakeNow } from "./fakeClock.js";

const LEAD_MINUTES = [5, 10, 20] as const;

export interface EtaSample {
  routeId: string;
  shift: "morning" | "afternoon";
  stopSequence: number;
  leadMinutesRequested: number;
  basis: string;
  staleWarning: boolean;
  errorMinutes: number; // predicted - actual; sign kept so bias is visible, not just magnitude
}

/**
 * Backtests computeEta() against a held-out simulated day that was never
 * used to train the learned speed profiles (see runEval.ts — training
 * days call learnFromTrip, this one deliberately does not). The held-out
 * trip's own GPS trace and stop-arrival timestamps are ground truth by
 * construction: the simulator generated them together. Each sample pins
 * "now" to a specific historical instant via withFakeNow so computeEta
 * sees exactly what a real caller would have seen at that moment — not
 * the eval script's actual wall-clock time.
 */
export function backtestEtaAccuracy(db: DatabaseSync, bundle: SeedBundle, heldOutServiceDate: string, seed: number): EtaSample[] {
  const day = generateScenarioDay(bundle, heldOutServiceDate, seed);
  const samples: EtaSample[] = [];

  for (const genTrip of day.trips) {
    const route = getRouteWithStops(db, genTrip.routeId);
    const bus = getBus(db, genTrip.busId);
    if (!route || !bus?.deviceId) continue;

    const trip: Trip = {
      id: genTrip.tripId, schoolId: bundle.school.id, routeId: genTrip.routeId, busId: genTrip.busId,
      driverId: genTrip.driverId, attendantId: genTrip.attendantId, shift: genTrip.shift, serviceDate: genTrip.serviceDate,
      status: "en_route", startedAt: genTrip.departureIso, completedAt: null, cancelledReason: null,
      substituteBusId: null, substituteDriverId: null, currentStopSequence: null, sweepCompletedAt: null,
      sweepCompletedBy: null, incidentFlagged: false, incidentReason: null, incidentReviewDate: null,
    };

    // Replay the held-out trip's own GPS trace into processed_positions (needed because
    // computeEta reads the bus's latest position straight from the DB), each one with
    // "now" pinned to that sample's own device timestamp.
    let sequence = 1;
    for (const pos of genTrip.positions) {
      withFakeNow(pos.timestampIso, () => {
        const packet = buildRawPacket({
          deviceId: bus.deviceId!, sequence: sequence++, deviceTimestampIso: pos.timestampIso, lat: pos.lat, lng: pos.lng,
          speedKmh: pos.speedKmh, headingDeg: pos.headingDeg, accuracyMeters: pos.accuracyMeters, satelliteCount: pos.satelliteCount,
          panic: pos.panic, raw: "eval-backtest",
        });
        ingestRawPacket(db, bus.deviceId!, packet);
      });
    }

    for (const stop of route.stops) {
      const arrival = genTrip.stopArrivals.find((a) => a.stopId === stop.id);
      if (!arrival) continue;
      const actualMs = new Date(arrival.arrivedAtIso).getTime();

      for (const leadMinutes of LEAD_MINUTES) {
        const targetMs = actualMs - leadMinutes * 60_000;
        const probePosition = genTrip.positions.find((p) => new Date(p.timestampIso).getTime() >= targetMs);
        if (!probePosition || new Date(probePosition.timestampIso).getTime() >= actualMs) continue; // trip too short for this lead time

        withFakeNow(probePosition.timestampIso, () => {
          const estimate = computeEta(db, route as Route, trip, stop);
          const errorMinutes = (new Date(estimate.etaIso).getTime() - actualMs) / 60_000;
          samples.push({
            routeId: genTrip.routeId, shift: genTrip.shift, stopSequence: stop.sequence,
            leadMinutesRequested: leadMinutes, basis: estimate.basis, staleWarning: estimate.staleWarning, errorMinutes,
          });
        });
      }
    }
  }

  return samples;
}

export function summarizeEtaSamples(samples: EtaSample[]) {
  const byLead = new Map<number, EtaSample[]>();
  for (const s of samples) {
    const list = byLead.get(s.leadMinutesRequested) ?? [];
    list.push(s);
    byLead.set(s.leadMinutesRequested, list);
  }
  const summary = [...byLead.entries()].sort((a, b) => a[0] - b[0]).map(([leadMinutes, group]) => {
    const mae = group.reduce((sum, s) => sum + Math.abs(s.errorMinutes), 0) / group.length;
    const bias = group.reduce((sum, s) => sum + s.errorMinutes, 0) / group.length;
    const basisCounts: Record<string, number> = {};
    for (const s of group) basisCounts[s.basis] = (basisCounts[s.basis] ?? 0) + 1;
    return { leadMinutes, sampleCount: group.length, maeMinutes: Math.round(mae * 100) / 100, biasMinutes: Math.round(bias * 100) / 100, basisCounts };
  });
  return summary;
}
