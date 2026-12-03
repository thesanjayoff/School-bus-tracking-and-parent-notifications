import type { DatabaseSync } from "node:sqlite";
import type { ProcessedPosition, RawPositionPacket, ValidationFlag } from "@pallivandi/shared";
import { JitterSmoother, snapToPolyline } from "@pallivandi/shared";
import { getRouteByBus } from "../db/repo.js";
import { listActiveTripsForBus } from "../db/tripRepo.js";
import { insertProcessedPosition } from "../db/positionRepo.js";

const ROAD_NETWORK_INCONSISTENT_THRESHOLD_M = 300;

const smoothers = new Map<string, JitterSmoother>();
function smootherFor(busId: string): JitterSmoother {
  let s = smoothers.get(busId);
  if (!s) {
    s = new JitterSmoother(0.35);
    smoothers.set(busId, s);
  }
  return s;
}

export function processPosition(
  db: DatabaseSync,
  busId: string,
  deviceId: string,
  packet: RawPositionPacket,
  priorFlags: ValidationFlag[],
  spoofScore: number,
): ProcessedPosition {
  const [smoothedLat, smoothedLng] = smootherFor(busId).push(packet.lat, packet.lng);

  const route = getRouteByBus(db, busId);
  let matchedRouteDistanceMeters: number | null = null;
  const flags = [...priorFlags];
  if (route && route.polyline.length > 1) {
    const match = snapToPolyline([packet.lat, packet.lng], route.polyline);
    matchedRouteDistanceMeters = match.distanceMeters;
    if (match.distanceMeters > ROAD_NETWORK_INCONSISTENT_THRESHOLD_M && !flags.includes("road_network_inconsistent")) {
      flags.push("road_network_inconsistent");
    }
  }

  const activeTrip = listActiveTripsForBus(db, busId)[0] ?? null;

  const processed: ProcessedPosition = {
    busId,
    deviceId,
    tripId: activeTrip?.id ?? null,
    timestamp: packet.deviceTimestamp,
    receivedAt: packet.receivedAt,
    lat: packet.lat,
    lng: packet.lng,
    smoothedLat,
    smoothedLng,
    matchedRouteDistanceMeters,
    speedKmh: packet.speedKmh,
    headingDeg: packet.headingDeg,
    ageSeconds: Math.max(0, (Date.now() - Date.parse(packet.deviceTimestamp)) / 1000),
    flags: flags.length ? flags : ["ok"],
    spoofScore,
  };

  insertProcessedPosition(db, processed);
  return processed;
}

export function resetSmoothersForTests(): void {
  smoothers.clear();
}
