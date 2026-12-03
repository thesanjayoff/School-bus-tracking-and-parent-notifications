import { describe, it, expect } from "vitest";
import { planRoutes, compareToCurrent } from "./vrpHeuristic.js";

describe("planRoutes", () => {
  const school: [number, number] = [13.0, 80.0];
  const stops = Array.from({ length: 12 }, (_, i) => ({
    id: `stop${i}`,
    lat: 13.0 + Math.sin((i / 12) * Math.PI * 2) * 0.05,
    lng: 80.0 + Math.cos((i / 12) * Math.PI * 2) * 0.05,
    demand: 5,
  }));
  const buses = [{ id: "bus1", capacity: 30 }, { id: "bus2", capacity: 30 }];

  it("assigns every stop to exactly one bus, respecting capacity", () => {
    const plans = planRoutes(school, stops, buses);
    const allStopIds = plans.flatMap((p) => p.stopIds);
    expect(new Set(allStopIds).size).toBe(stops.length);
    for (const plan of plans) {
      const load = plan.stopIds.length * 5;
      expect(load).toBeLessThanOrEqual(30);
    }
  });

  it("produces a finite, positive time estimate per route", () => {
    const plans = planRoutes(school, stops, buses);
    for (const plan of plans) {
      expect(plan.estimatedMinutes).toBeGreaterThan(0);
      expect(Number.isFinite(plan.estimatedMinutes)).toBe(true);
    }
  });

  it("reports a comparison against a current total", () => {
    const plans = planRoutes(school, stops, buses);
    const cmp = compareToCurrent(plans, 200);
    expect(cmp.proposedTotalMinutes).toBeGreaterThan(0);
    expect(cmp.estimatedMinutesSaved).toBe(200 - cmp.proposedTotalMinutes);
  });
});
