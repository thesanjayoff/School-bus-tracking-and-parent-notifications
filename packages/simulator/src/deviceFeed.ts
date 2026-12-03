import { pv140Encode } from "@pallivandi/shared";
import type { SimPosition } from "./tripSimulator.js";

/** Encode a trip's simulated positions as PV140 (AIS140-style) wire frames:
 * one LOGIN, then LOC per fix, HLT every 10th fix, and an EMG frame for any
 * panic tick. Used both by unit/fuzz tests and by the live TCP replay runner. */
export function encodeAis140Frames(imei: string, authToken: string, positions: SimPosition[]): string[] {
  const frames: string[] = [];
  let seq = 1;
  frames.push(pv140Encode(["LOGIN", imei, String(seq++), new Date().toISOString(), authToken]));

  positions.forEach((p, i) => {
    frames.push(
      pv140Encode([
        "LOC",
        imei,
        String(seq++),
        p.timestampIso,
        p.lat.toFixed(6),
        p.lng.toFixed(6),
        p.speedKmh.toFixed(1),
        p.headingDeg.toFixed(1),
        String(p.satelliteCount),
        p.accuracyMeters.toFixed(1),
        p.panic ? "1" : "0",
        p.mainPowerOn ? "1" : "0",
      ]),
    );
    if (p.panic) {
      frames.push(pv140Encode(["EMG", imei, String(seq++), p.timestampIso, p.lat.toFixed(6), p.lng.toFixed(6)]));
    }
    if (i % 10 === 0) {
      frames.push(
        pv140Encode([
          "HLT",
          imei,
          String(seq++),
          p.timestampIso,
          String(Math.max(5, 100 - Math.floor(i / 20))),
          "1",
          p.mainPowerOn ? "1" : "0",
          String(Math.max(0, 31 - (p.tag === "flyover_dropout_edge" ? 20 : 0))),
          String(p.satelliteCount),
        ]),
      );
    }
  });
  return frames;
}

export interface SimulatorJsonEvent {
  deviceId: string;
  sequence: number;
  timestampIso: string;
  lat: number;
  lng: number;
  speedKmh: number;
  headingDeg: number;
  satelliteCount: number;
  accuracyMeters: number;
  panic: boolean;
}

/** Plain-JSON feed used for "simulator" and "phone_gps" kind devices, which
 * skip the AIS140 wire format and post structured events directly. */
export function toSimulatorJsonEvents(deviceId: string, positions: SimPosition[]): SimulatorJsonEvent[] {
  return positions.map((p, i) => ({
    deviceId,
    sequence: i + 1,
    timestampIso: p.timestampIso,
    lat: p.lat,
    lng: p.lng,
    speedKmh: p.speedKmh,
    headingDeg: p.headingDeg,
    satelliteCount: p.satelliteCount,
    accuracyMeters: p.accuracyMeters,
    panic: p.panic,
  }));
}
