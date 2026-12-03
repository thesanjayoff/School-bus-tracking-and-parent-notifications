import type { DatabaseSync } from "node:sqlite";
import type { EtaEstimate, Route, Stop, Trip } from "@pallivandi/shared";
import { snapToPolyline, pathLengthMeters, ENGINE_DEFAULTS } from "@pallivandi/shared";
import { getLatestPositionForBus, listPositionsForBusSince } from "../db/positionRepo.js";
import { legBoundaries, legDistanceMeters, getLearnedSpeed } from "./speedProfiles.js";

const DEFAULT_ROAD_SPEED_KMH = 24;

function trafficMultiplier(date: Date): number {
  const h = date.getHours() + date.getMinutes() / 60;
  if (h >= 7.3 && h <= 8.4) return 0.45;
  if (h >= 14.6 && h <= 15.6) return 0.5;
  if (h >= 12 && h <= 13) return 0.75;
  return 0.95;
}

function scheduledTimeToIso(serviceDate: string, hhmm: string): string {
  return new Date(`${serviceDate}T${hhmm}:00+05:30`).toISOString();
}

/** Looks at other buses on the same route/shift/service-date to adapt for
 * today's rain or incident slowdowns, which a long-run learned profile
 * (bucketed only by day-of-week/hour) would not otherwise capture. Returns
 * a bounded multiplier applied on top of the chosen speed estimate. */
function computeTodayAdaptationFactor(db: DatabaseSync, otherBusIds: string[]): number {
  if (otherBusIds.length === 0) return 1;
  const sinceIso = new Date(Date.now() - 15 * 60_000).toISOString();
  const speeds: number[] = [];
  for (const busId of otherBusIds) {
    const positions = listPositionsForBusSince(db, busId, sinceIso).filter((p) => (p.speedKmh ?? 0) > 3);
    for (const p of positions) if (p.speedKmh) speeds.push(p.speedKmh);
  }
  if (speeds.length < 3) return 1;
  const avg = speeds.reduce((a, b) => a + b, 0) / speeds.length;
  const ratio = avg / DEFAULT_ROAD_SPEED_KMH;
  return Math.max(0.4, Math.min(1.6, ratio));
}

export function computeEta(db: DatabaseSync, route: Route, trip: Trip, targetStop: Stop, otherBusIdsOnRouteToday: string[] = []): EtaEstimate {
  const now = new Date();
  const latest = getLatestPositionForBus(db, trip.busId);
  const scheduledHhmm = trip.shift === "morning" ? targetStop.scheduledMorningTime : targetStop.scheduledAfternoonTime;
  const scheduledIso = scheduledTimeToIso(trip.serviceDate, scheduledHhmm);

  const noUsablePosition = !latest || latest.ageSeconds > ENGINE_DEFAULTS.gpsStaleCriticalSeconds || trip.status === "not_started";

  if (noUsablePosition) {
    let etaIso = scheduledIso;
    if (trip.startedAt) {
      const firstStopScheduled = scheduledTimeToIso(trip.serviceDate, trip.shift === "morning" ? route.stops[0]!.scheduledMorningTime : route.stops[0]!.scheduledAfternoonTime);
      const latenessMs = new Date(trip.startedAt).getTime() - new Date(firstStopScheduled).getTime();
      if (latenessMs > 0) etaIso = new Date(new Date(scheduledIso).getTime() + latenessMs).toISOString();
    }
    return {
      stopId: targetStop.id, tripId: trip.id, etaIso, uncertaintySeconds: 600, basis: "scheduled_fallback",
      computedAt: now.toISOString(), dataAgeSeconds: latest ? latest.ageSeconds : Number.POSITIVE_INFINITY,
      staleWarning: true,
    };
  }

  const currentFraction = snapToPolyline([latest.smoothedLat, latest.smoothedLng], route.polyline).fraction;
  const bounds = legBoundaries(route);
  const targetBound = bounds.find((b) => b.legIndex === targetStop.sequence)!;
  const totalLength = pathLengthMeters(route.polyline);
  const remainingMeters = Math.max(0, Math.abs(targetBound.fraction - currentFraction) * totalLength);

  if (remainingMeters < 30) {
    return {
      stopId: targetStop.id, tripId: trip.id, etaIso: now.toISOString(), uncertaintySeconds: 60, basis: "road_network",
      computedAt: now.toISOString(), dataAgeSeconds: latest.ageSeconds, staleWarning: latest.ageSeconds > ENGINE_DEFAULTS.gpsStaleWarningSeconds,
    };
  }

  const scheduledHour = Number(scheduledHhmm.split(":")[0]);
  const learned = getLearnedSpeed(db, route.id, trip.shift, targetStop.sequence, now.getDay(), scheduledHour);
  const adaptation = computeTodayAdaptationFactor(db, otherBusIdsOnRouteToday);

  let speedKmh: number;
  let basis: EtaEstimate["basis"];
  let uncertaintyFraction: number;
  if (learned) {
    speedKmh = learned.avgSpeedKmh * adaptation;
    basis = "learned_model";
    uncertaintyFraction = learned.sampleCount >= 8 ? 0.2 : 0.3;
  } else {
    speedKmh = DEFAULT_ROAD_SPEED_KMH * trafficMultiplier(now) * adaptation;
    basis = "road_network";
    uncertaintyFraction = 0.35;
  }
  speedKmh = Math.max(4, speedKmh); // avoid division blow-up when nearly stationary in traffic

  const remainingSeconds = (remainingMeters / (speedKmh * 1000)) * 3600;
  const etaIso = new Date(now.getTime() + remainingSeconds * 1000).toISOString();
  const uncertaintySeconds = Math.max(60, remainingSeconds * uncertaintyFraction);

  return {
    stopId: targetStop.id, tripId: trip.id, etaIso, uncertaintySeconds, basis,
    computedAt: now.toISOString(), dataAgeSeconds: latest.ageSeconds, staleWarning: latest.ageSeconds > ENGINE_DEFAULTS.gpsStaleWarningSeconds,
  };
}
