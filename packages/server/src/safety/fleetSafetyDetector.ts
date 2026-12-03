import type { RawPositionPacket, ValidationFlag, FleetSafetyEventType } from "@pallivandi/shared";
import { ENGINE_DEFAULTS } from "@pallivandi/shared";

export interface PrevSample {
  speedKmh: number;
  timestampMs: number;
}

const OVER_SPEED_THRESHOLD_KMH = 60; // school-bus-appropriate ceiling, independent of the fraud "impossible speed" ceiling
const HARSH_ACCEL_MS2 = ENGINE_DEFAULTS.maxPlausibleAccelerationMs2;

export interface DetectedSafetyEvent {
  type: FleetSafetyEventType;
  detail: Record<string, number | string | boolean | null>;
}

export function detectFleetSafetyEvents(packet: RawPositionPacket, flags: ValidationFlag[], prev: PrevSample | null): DetectedSafetyEvent[] {
  const events: DetectedSafetyEvent[] = [];

  if (packet.panic) {
    events.push({ type: "panic", detail: { note: "Device-reported panic/SOS signal" } });
  }

  if ((packet.speedKmh ?? 0) > OVER_SPEED_THRESHOLD_KMH) {
    events.push({ type: "over_speeding", detail: { speedKmh: packet.speedKmh } });
  }

  if (prev && packet.speedKmh !== null) {
    const dtSeconds = Math.max(0.5, (Date.parse(packet.deviceTimestamp) - prev.timestampMs) / 1000);
    const dvMs = ((packet.speedKmh - prev.speedKmh) * 1000) / 3600;
    const accelMs2 = dvMs / dtSeconds;
    if (accelMs2 < -HARSH_ACCEL_MS2) {
      events.push({ type: "harsh_braking", detail: { accelerationMs2: Number(accelMs2.toFixed(2)) } });
    } else if (accelMs2 > HARSH_ACCEL_MS2) {
      events.push({ type: "harsh_acceleration", detail: { accelerationMs2: Number(accelMs2.toFixed(2)) } });
    }
  }

  if (flags.includes("road_network_inconsistent")) {
    events.push({ type: "route_deviation", detail: { lat: packet.lat, lng: packet.lng } });
  }

  return events;
}
