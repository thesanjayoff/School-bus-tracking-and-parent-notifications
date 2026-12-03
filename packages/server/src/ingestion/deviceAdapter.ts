import type { RawPositionPacket, DeviceKind } from "@pallivandi/shared";

/**
 * Every ingestion source — AIS140 TCP devices, a Traccar server, the driver
 * app's phone GPS, and the simulator — is normalized to this single shape
 * before it reaches validation/processing. Adding a new hardware vendor
 * means adding one adapter that produces RawPositionPacket; nothing else
 * in the ingestion pipeline needs to change.
 */
export interface DeviceAdapter {
  readonly kind: DeviceKind;
  /** Human-readable name shown in the admin device-health screen. */
  readonly label: string;
}

export const ADAPTERS: Record<DeviceKind, DeviceAdapter> = {
  ais140: { kind: "ais140", label: "AIS-140 tracking device (PV140 protocol)" },
  traccar: { kind: "traccar", label: "Traccar server (polled)" },
  phone_gps: { kind: "phone_gps", label: "Driver app phone GPS" },
  simulator: { kind: "simulator", label: "Simulator feed" },
};

export function buildRawPacket(input: {
  deviceId: string;
  sequence: number;
  deviceTimestampIso: string;
  lat: number;
  lng: number;
  speedKmh: number | null;
  headingDeg: number | null;
  accuracyMeters: number | null;
  satelliteCount: number | null;
  panic: boolean;
  raw: string;
  health?: RawPositionPacket["health"];
}): RawPositionPacket {
  return {
    deviceId: input.deviceId,
    sequence: input.sequence,
    deviceTimestamp: input.deviceTimestampIso,
    receivedAt: new Date().toISOString(),
    lat: input.lat,
    lng: input.lng,
    speedKmh: input.speedKmh,
    headingDeg: input.headingDeg,
    accuracyMeters: input.accuracyMeters,
    satelliteCount: input.satelliteCount,
    health: input.health ?? null,
    panic: input.panic,
    raw: input.raw,
  };
}
