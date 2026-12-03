import { describe, it, expect } from "vitest";
import { validatePacket, isValidLatLng, RateLimiter } from "./validation.js";
import type { RawPositionPacket } from "@pallivandi/shared";

function packet(overrides: Partial<RawPositionPacket> = {}): RawPositionPacket {
  return {
    deviceId: "d1",
    sequence: 10,
    deviceTimestamp: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
    lat: 13.08,
    lng: 80.27,
    speedKmh: 25,
    headingDeg: 90,
    accuracyMeters: 8,
    satelliteCount: 9,
    health: null,
    panic: false,
    raw: "",
    ...overrides,
  };
}

describe("isValidLatLng", () => {
  it("rejects out-of-range and null-island coordinates", () => {
    expect(isValidLatLng(91, 0)).toBe(false);
    expect(isValidLatLng(0, 0)).toBe(false);
    expect(isValidLatLng(NaN, 10)).toBe(false);
    expect(isValidLatLng(13, 80)).toBe(true);
  });
});

describe("validatePacket", () => {
  const baseCtx = { lastSequence: 5, alreadySeenExactSequence: false, rateLimited: false, lastKnown: null };

  it("accepts a plausible first fix", () => {
    const r = validatePacket(packet(), baseCtx);
    expect(r.rejected).toBe(false);
    expect(r.flags).toEqual(["ok"]);
  });

  it("rejects malformed coordinates", () => {
    const r = validatePacket(packet({ lat: 999 }), baseCtx);
    expect(r.rejected).toBe(true);
    expect(r.flags).toContain("malformed");
  });

  it("flags and rejects an exact replay", () => {
    const r = validatePacket(packet(), { ...baseCtx, alreadySeenExactSequence: true });
    expect(r.rejected).toBe(true);
    expect(r.flags).toContain("replayed");
  });

  it("flags out-of-order sequence without rejecting outright", () => {
    const r = validatePacket(packet({ sequence: 2 }), baseCtx);
    expect(r.flags).toContain("sequence_out_of_order");
    expect(r.rejected).toBe(false);
  });

  it("detects an impossible jump between two fixes", () => {
    const lastKnown = { lat: 13.08, lng: 80.27, timestampMs: Date.now() - 5000, speedKmh: 20, consecutiveIdenticalCount: 0 };
    const jumped = packet({ lat: 13.5, lng: 80.8, deviceTimestamp: new Date().toISOString() }); // ~60km in 5s
    const r = validatePacket(jumped, { ...baseCtx, lastKnown });
    expect(r.flags).toContain("impossible_jump");
    expect(r.spoofScore).toBeGreaterThan(0.5);
  });

  it("flags a frozen position when identical fixes repeat while reportedly moving", () => {
    const lastKnown = { lat: 13.08, lng: 80.27, timestampMs: Date.now() - 6000, speedKmh: 20, consecutiveIdenticalCount: 5 };
    const r = validatePacket(packet({ lat: 13.08, lng: 80.27, speedKmh: 20 }), { ...baseCtx, lastKnown });
    expect(r.flags).toContain("frozen_position");
  });

  it("rejects when rate limited", () => {
    const r = validatePacket(packet(), { ...baseCtx, rateLimited: true });
    expect(r.rejected).toBe(true);
  });
});

describe("RateLimiter", () => {
  it("allows bursts under the limit and blocks over it", () => {
    const rl = new RateLimiter(4, 1000);
    const now = Date.now();
    expect(rl.check("d1", now)).toBe(false);
    expect(rl.check("d1", now + 10)).toBe(false);
    expect(rl.check("d1", now + 20)).toBe(false);
    expect(rl.check("d1", now + 30)).toBe(false);
    expect(rl.check("d1", now + 40)).toBe(true);
  });
});
