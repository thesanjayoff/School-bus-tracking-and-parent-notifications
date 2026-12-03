import type { RawPositionPacket, ValidationFlag } from "@pallivandi/shared";
import { haversineMeters, ENGINE_DEFAULTS } from "@pallivandi/shared";

export interface KnownPositionState {
  lat: number;
  lng: number;
  timestampMs: number;
  speedKmh: number | null;
  consecutiveIdenticalCount: number;
}

export interface ValidationContext {
  lastSequence: number;
  alreadySeenExactSequence: boolean;
  rateLimited: boolean;
  lastKnown: KnownPositionState | null;
}

export interface ValidationResult {
  flags: ValidationFlag[];
  spoofScore: number;
  rejected: boolean; // rejected packets are logged but never written as a position
}

const FLAG_WEIGHT: Record<ValidationFlag, number> = {
  ok: 0,
  duplicate: 0.3,
  replayed: 0.9,
  bad_signature: 1,
  malformed: 1,
  rate_limited: 0.4,
  impossible_speed: 0.7,
  impossible_jump: 0.9,
  frozen_position: 0.6,
  accuracy_unrealistic: 0.4,
  road_network_inconsistent: 0.3,
  sequence_out_of_order: 0.3,
  clock_skew: 0.2,
};

const REJECTING_FLAGS: ValidationFlag[] = ["malformed", "bad_signature", "replayed", "rate_limited"];

export function isValidLatLng(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
}

/** Core fraud/quality checks. Pure function over packet + minimal per-device
 * state so it is easy to unit test and fuzz. */
export function validatePacket(packet: RawPositionPacket, ctx: ValidationContext): ValidationResult {
  const flags: ValidationFlag[] = [];

  if (!isValidLatLng(packet.lat, packet.lng)) flags.push("malformed");
  if (packet.accuracyMeters !== null && (packet.accuracyMeters < 0 || packet.accuracyMeters > 500)) flags.push("accuracy_unrealistic");

  if (ctx.alreadySeenExactSequence) flags.push("replayed");
  else if (packet.sequence <= ctx.lastSequence) flags.push("sequence_out_of_order");

  if (ctx.rateLimited) flags.push("rate_limited");

  const deviceTs = Date.parse(packet.deviceTimestamp);
  const receivedTs = Date.parse(packet.receivedAt);
  if (Number.isFinite(deviceTs) && Number.isFinite(receivedTs) && Math.abs(receivedTs - deviceTs) > 5 * 60_000) {
    flags.push("clock_skew");
  }

  if (ctx.lastKnown && isValidLatLng(packet.lat, packet.lng)) {
    const dtSeconds = Math.max(0.5, (deviceTs - ctx.lastKnown.timestampMs) / 1000);
    const distanceMeters = haversineMeters([ctx.lastKnown.lat, ctx.lastKnown.lng], [packet.lat, packet.lng]);
    const impliedSpeedKmh = (distanceMeters / dtSeconds) * 3.6;

    if (impliedSpeedKmh > ENGINE_DEFAULTS.maxPlausibleSpeedKmh * 1.5) {
      flags.push("impossible_jump");
    } else if (impliedSpeedKmh > ENGINE_DEFAULTS.maxPlausibleSpeedKmh) {
      flags.push("impossible_speed");
    }

    const isSamePoint = ctx.lastKnown.lat === packet.lat && ctx.lastKnown.lng === packet.lng;
    if (isSamePoint && (packet.speedKmh ?? 0) > 5 && ctx.lastKnown.consecutiveIdenticalCount >= 4) {
      flags.push("frozen_position");
    }
  }

  const spoofScore = Math.min(1, flags.reduce((acc, f) => Math.max(acc, FLAG_WEIGHT[f]), 0));
  const rejected = flags.some((f) => REJECTING_FLAGS.includes(f));

  return { flags: flags.length ? flags : ["ok"], spoofScore, rejected };
}

/** Simple sliding-window token bucket per device, in-memory. Fine for a
 * single-process demo deployment; a multi-instance deployment would back
 * this with Redis (noted in README). */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private maxPerWindow: number, private windowMs: number) {}

  check(key: string, nowMs = Date.now()): boolean {
    const arr = (this.hits.get(key) ?? []).filter((t) => nowMs - t < this.windowMs);
    arr.push(nowMs);
    this.hits.set(key, arr);
    return arr.length > this.maxPerWindow;
  }
}
