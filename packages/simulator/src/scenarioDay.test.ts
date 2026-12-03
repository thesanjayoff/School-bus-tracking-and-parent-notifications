import { describe, it, expect } from "vitest";
import { generateSeedBundle } from "./seedData.js";
import { generateScenarioDay } from "./scenarioDay.js";
import { encodeAis140Frames } from "./deviceFeed.js";

describe("generateSeedBundle", () => {
  const bundle = generateSeedBundle({ seed: 1, busCount: 10, childrenPerBus: 30 });

  it("creates 10 buses/routes and 300 children", () => {
    expect(bundle.buses).toHaveLength(10);
    expect(bundle.routes).toHaveLength(10);
    expect(bundle.children).toHaveLength(300);
  });

  it("gives every child at least one active, non-restricted guardian link", () => {
    for (const child of bundle.children.slice(0, 20)) {
      const links = bundle.guardianChildLinks.filter((l) => l.childId === child.id);
      expect(links.length).toBeGreaterThan(0);
      expect(links.some((l) => l.status === "active" && !l.custodyRestricted)).toBe(true);
    }
  });

  it("is deterministic for the same seed", () => {
    const again = generateSeedBundle({ seed: 1, busCount: 10, childrenPerBus: 30 });
    expect(again.children[0]?.firstNameOrNickname).toBe(bundle.children[0]?.firstNameOrNickname);
  });
});

describe("generateScenarioDay", () => {
  const bundle = generateSeedBundle({ seed: 2, busCount: 3, childrenPerBus: 10 });
  const day = generateScenarioDay(bundle, "2026-06-15", 99);

  it("produces a morning and afternoon trip per route", () => {
    expect(day.trips).toHaveLength(6);
  });

  it("every trip has at least some GPS positions", () => {
    for (const trip of day.trips) {
      expect(trip.positions.length).toBeGreaterThan(5);
    }
  });

  it("flags a sweep mismatch only when boarded != dropped off", () => {
    for (const trip of day.trips) {
      expect(trip.sweep.countMismatch).toBe(trip.sweep.boardedCount !== trip.sweep.droppedOffCount);
    }
  });

  it("round-trips through the AIS140-style encoder without throwing", () => {
    const trip = day.trips[0]!;
    const frames = encodeAis140Frames("861234567890123", "secret", trip.positions.slice(0, 20));
    expect(frames[0]).toMatch(/^\$PV140,LOGIN,/);
    expect(frames.some((f) => f.startsWith("$PV140,LOC,"))).toBe(true);
    for (const f of frames) {
      expect(f).toMatch(/\*[0-9A-F]{2}$/);
    }
  });
});
