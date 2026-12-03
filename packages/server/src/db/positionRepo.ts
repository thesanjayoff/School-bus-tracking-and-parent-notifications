import type { DatabaseSync } from "node:sqlite";
import type { ProcessedPosition } from "@pallivandi/shared";

export function insertProcessedPosition(db: DatabaseSync, p: ProcessedPosition): void {
  db.prepare(
    `INSERT INTO processed_positions (bus_id, device_id, trip_id, timestamp, received_at, lat, lng, smoothed_lat, smoothed_lng, matched_route_distance_m, speed_kmh, heading_deg, flags_json, spoof_score)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    p.busId, p.deviceId, p.tripId, p.timestamp, p.receivedAt, p.lat, p.lng, p.smoothedLat, p.smoothedLng,
    p.matchedRouteDistanceMeters, p.speedKmh, p.headingDeg, JSON.stringify(p.flags), p.spoofScore,
  );
}

function rowToPosition(r: any): ProcessedPosition & { ageSeconds: number } {
  const ageSeconds = Math.max(0, (Date.now() - new Date(r.timestamp).getTime()) / 1000);
  return {
    busId: r.bus_id, deviceId: r.device_id, tripId: r.trip_id, timestamp: r.timestamp, receivedAt: r.received_at,
    lat: r.lat, lng: r.lng, smoothedLat: r.smoothed_lat, smoothedLng: r.smoothed_lng,
    matchedRouteDistanceMeters: r.matched_route_distance_m, speedKmh: r.speed_kmh, headingDeg: r.heading_deg,
    ageSeconds, flags: JSON.parse(r.flags_json), spoofScore: r.spoof_score,
  };
}

export function getLatestPositionForBus(db: DatabaseSync, busId: string): (ProcessedPosition & { ageSeconds: number }) | null {
  const r = db.prepare(`SELECT * FROM processed_positions WHERE bus_id = ? ORDER BY timestamp DESC LIMIT 1`).get(busId) as any;
  return r ? rowToPosition(r) : null;
}

export function listPositionsForTrip(db: DatabaseSync, tripId: string): (ProcessedPosition & { ageSeconds: number })[] {
  const rows = db.prepare(`SELECT * FROM processed_positions WHERE trip_id = ? ORDER BY timestamp ASC`).all(tripId) as any[];
  return rows.map(rowToPosition);
}

export function listPositionsForBusSince(db: DatabaseSync, busId: string, sinceIso: string): (ProcessedPosition & { ageSeconds: number })[] {
  const rows = db.prepare(`SELECT * FROM processed_positions WHERE bus_id = ? AND timestamp >= ? ORDER BY timestamp ASC`).all(busId, sinceIso) as any[];
  return rows.map(rowToPosition);
}

export function deletePositionsOlderThan(db: DatabaseSync, cutoffIso: string): number {
  const result = db.prepare(`DELETE FROM processed_positions WHERE timestamp < ?`).run(cutoffIso);
  return Number(result.changes);
}

export function deletePositionsOlderThanExceptIncidentTrips(db: DatabaseSync, cutoffIso: string): number {
  const result = db.prepare(
    `DELETE FROM processed_positions WHERE timestamp < ? AND (trip_id IS NULL OR trip_id NOT IN (SELECT id FROM trips WHERE incident_flagged = 1))`,
  ).run(cutoffIso);
  return Number(result.changes);
}
