import type { DatabaseSync } from "node:sqlite";
import { getDeviceByIdentity } from "../db/repo.js";
import { buildRawPacket } from "./deviceAdapter.js";
import { ingestRawPacket } from "./pipeline.js";

interface TraccarPosition {
  deviceId: number;
  deviceTime: string;
  latitude: number;
  longitude: number;
  speed: number; // knots, per Traccar's API
  course: number;
  accuracy: number;
  attributes?: { sat?: number; batteryLevel?: number };
}
interface TraccarDevice {
  id: number;
  uniqueId: string;
}

/**
 * Optional adapter: polls a running Traccar server's REST API
 * (https://www.traccar.org/traccar-api/) for positions and feeds them
 * through the same ingestion pipeline as every other source. Disabled
 * unless TRACCAR_URL/TRACCAR_TOKEN are set (see server.ts) — there is no
 * Traccar instance bundled with this repo. Device matching is by Traccar's
 * device.uniqueId == our devices.imei_or_identity, for devices registered
 * with kind "traccar".
 */
export async function pollTraccarOnce(db: DatabaseSync, baseUrl: string, token: string): Promise<{ polled: number; ingested: number }> {
  const headers = { Authorization: `Bearer ${token}` };
  const [devicesRes, positionsRes] = await Promise.all([
    fetch(`${baseUrl}/api/devices`, { headers }),
    fetch(`${baseUrl}/api/positions`, { headers }),
  ]);
  if (!devicesRes.ok || !positionsRes.ok) {
    throw new Error(`Traccar poll failed: devices=${devicesRes.status} positions=${positionsRes.status}`);
  }
  const traccarDevices = (await devicesRes.json()) as TraccarDevice[];
  const positions = (await positionsRes.json()) as TraccarPosition[];
  const idToUniqueId = new Map(traccarDevices.map((d) => [d.id, d.uniqueId]));

  let ingested = 0;
  for (const pos of positions) {
    const uniqueId = idToUniqueId.get(pos.deviceId);
    if (!uniqueId) continue;
    const device = getDeviceByIdentity(db, uniqueId);
    if (!device || device.kind !== "traccar" || device.revokedAt) continue;

    const packet = buildRawPacket({
      deviceId: device.id,
      sequence: Date.parse(pos.deviceTime),
      deviceTimestampIso: pos.deviceTime,
      lat: pos.latitude,
      lng: pos.longitude,
      speedKmh: pos.speed * 1.852, // Traccar reports knots
      headingDeg: pos.course,
      accuracyMeters: pos.accuracy ?? null,
      satelliteCount: pos.attributes?.sat ?? null,
      panic: false,
      raw: JSON.stringify(pos),
    });
    ingestRawPacket(db, device.id, packet);
    ingested++;
  }
  return { polled: positions.length, ingested };
}
