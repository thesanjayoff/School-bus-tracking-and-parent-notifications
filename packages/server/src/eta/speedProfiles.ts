import type { DatabaseSync } from "node:sqlite";
import type { Route, TripShift } from "@pallivandi/shared";
import { haversineMeters, snapToPolyline, pathLengthMeters, type LatLng } from "@pallivandi/shared";

export interface LegBoundary {
  legIndex: number; // 1..stops.length, then stops.length+1 for the final approach to school (morning only)
  fraction: number; // cumulative fraction along the canonical (to_school-ordered) route polyline
}

/** Leg boundaries are defined on the canonical to_school-ordered polyline so
 * morning and afternoon trips share the same geometry; `shift` is stored
 * alongside each learned sample because real travel time still differs by
 * direction and time of day even on the same road. */
export function legBoundaries(route: Route): LegBoundary[] {
  const bounds: LegBoundary[] = [{ legIndex: 0, fraction: 0 }];
  for (const stop of route.stops) {
    const f = snapToPolyline([stop.lat, stop.lng], route.polyline).fraction;
    bounds.push({ legIndex: stop.sequence, fraction: f });
  }
  bounds.push({ legIndex: route.stops.length + 1, fraction: 1 });
  return bounds;
}

export function legDistanceMeters(route: Route, fromFraction: number, toFraction: number): number {
  const total = pathLengthMeters(route.polyline);
  return Math.abs(toFraction - fromFraction) * total;
}

function dayOfWeekOf(iso: string): number {
  return new Date(iso).getDay();
}

/** Parses the "HH:MM" schedule string into just the hour. Bucketing by the
 * route's own fixed schedule (rather than by each day's actual, variable
 * departure/arrival time) keeps a leg's samples in one bucket across many
 * training days even when real-world traffic shifts its actual timing by
 * a few minutes — bucketing by actual time fragments samples across hour
 * boundaries and starves getLearnedSpeed() of the >=2 samples it needs. */
function scheduledHourOf(hhmm: string): number {
  return Number(hhmm.split(":")[0]);
}

export function recordLegSample(db: DatabaseSync, routeId: string, shift: TripShift, legIndex: number, dow: number, hour: number, speedKmh: number): void {
  if (!Number.isFinite(speedKmh) || speedKmh <= 0 || speedKmh > 120) return;
  const existing = db.prepare(
    `SELECT * FROM learned_speed_profiles WHERE route_id = ? AND shift = ? AND leg_index = ? AND day_of_week = ? AND hour_bucket = ?`,
  ).get(routeId, shift, legIndex, dow, hour) as any;

  if (!existing) {
    db.prepare(
      `INSERT INTO learned_speed_profiles (route_id, shift, leg_index, day_of_week, hour_bucket, sample_count, avg_speed_kmh) VALUES (?, ?, ?, ?, ?, 1, ?)`,
    ).run(routeId, shift, legIndex, dow, hour, speedKmh);
    return;
  }
  const newCount = existing.sample_count + 1;
  const newAvg = existing.avg_speed_kmh + (speedKmh - existing.avg_speed_kmh) / newCount; // running mean
  db.prepare(
    `UPDATE learned_speed_profiles SET sample_count = ?, avg_speed_kmh = ? WHERE route_id = ? AND shift = ? AND leg_index = ? AND day_of_week = ? AND hour_bucket = ?`,
  ).run(newCount, newAvg, routeId, shift, legIndex, dow, hour);
}

export interface LearnedSpeed {
  avgSpeedKmh: number;
  sampleCount: number;
}

export function getLearnedSpeed(db: DatabaseSync, routeId: string, shift: TripShift, legIndex: number, dow: number, hour: number): LearnedSpeed | null {
  const row = db.prepare(
    `SELECT * FROM learned_speed_profiles WHERE route_id = ? AND shift = ? AND leg_index = ? AND day_of_week = ? AND hour_bucket = ?`,
  ).get(routeId, shift, legIndex, dow, hour) as any;
  if (!row || row.sample_count < 2) return null;
  return { avgSpeedKmh: row.avg_speed_kmh, sampleCount: row.sample_count };
}

/** Learns per-leg speed profiles from one completed trip's stop-arrival
 * timeline. Called by the seed script for historical trips and by the trip
 * engine when a trip completes, so the model improves with every service day. */
export function learnFromTrip(
  db: DatabaseSync,
  route: Route,
  shift: TripShift,
  departureIso: string,
  stopArrivals: { sequence: number; arrivedAtIso: string; departedAtIso: string }[],
  arrivalAtSchoolIso: string,
): void {
  const bounds = legBoundaries(route);
  const boundByLeg = new Map(bounds.map((b) => [b.legIndex, b.fraction]));
  const stopsInShiftOrder = shift === "morning" ? [...stopArrivals].sort((a, b) => a.sequence - b.sequence) : [...stopArrivals].sort((a, b) => b.sequence - a.sequence);

  let legStartIso = departureIso;
  let legStartFraction = shift === "morning" ? 0 : 1;
  const stopsBySequence = new Map(route.stops.map((s) => [s.sequence, s]));
  const dow = dayOfWeekOf(departureIso);

  for (const arrival of stopsInShiftOrder) {
    const legIndex = arrival.sequence;
    const legEndFraction = boundByLeg.get(legIndex) ?? legStartFraction;
    const distanceMeters = legDistanceMeters(route, legStartFraction, legEndFraction);
    const durationSeconds = Math.max(1, (new Date(arrival.arrivedAtIso).getTime() - new Date(legStartIso).getTime()) / 1000);
    const speedKmh = (distanceMeters / durationSeconds) * 3.6;
    const stop = stopsBySequence.get(legIndex);
    const scheduledHhmm = stop ? (shift === "morning" ? stop.scheduledMorningTime : stop.scheduledAfternoonTime) : undefined;
    if (scheduledHhmm) recordLegSample(db, route.id, shift, legIndex, dow, scheduledHourOf(scheduledHhmm), speedKmh);
    legStartIso = arrival.departedAtIso;
    legStartFraction = legEndFraction;
  }

  if (shift === "morning") {
    const finalLegIndex = route.stops.length + 1;
    const distanceMeters = legDistanceMeters(route, legStartFraction, 1);
    const durationSeconds = Math.max(1, (new Date(arrivalAtSchoolIso).getTime() - new Date(legStartIso).getTime()) / 1000);
    const speedKmh = (distanceMeters / durationSeconds) * 3.6;
    const lastStop = route.stops[route.stops.length - 1];
    if (lastStop) recordLegSample(db, route.id, shift, finalLegIndex, dow, scheduledHourOf(lastStop.scheduledMorningTime), speedKmh);
  }
}
