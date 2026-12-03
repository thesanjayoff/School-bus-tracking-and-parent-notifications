import { describe, it, expect } from "vitest";
import { haversineMeters, snapToPolyline, pointAtFraction, JitterSmoother } from "./geo.js";

describe("haversineMeters", () => {
  it("is zero for the same point", () => {
    expect(haversineMeters([13.08, 80.27], [13.08, 80.27])).toBeCloseTo(0, 3);
  });
  it("matches a known short distance roughly", () => {
    // ~111m per 0.001 deg latitude near the equator-ish latitudes used here
    const d = haversineMeters([13.0, 80.0], [13.001, 80.0]);
    expect(d).toBeGreaterThan(100);
    expect(d).toBeLessThan(120);
  });
});

describe("snapToPolyline", () => {
  const path: [number, number][] = [
    [13.0, 80.0],
    [13.01, 80.0],
    [13.02, 80.0],
  ];
  it("snaps a point near the line to the line", () => {
    const res = snapToPolyline([13.005, 80.0005], path);
    expect(res.distanceMeters).toBeLessThan(100);
    expect(res.fraction).toBeGreaterThan(0.1);
    expect(res.fraction).toBeLessThan(0.9);
  });
  it("gives fraction 0 at the start and ~1 at the end", () => {
    expect(snapToPolyline(path[0]!, path).fraction).toBeCloseTo(0, 1);
    expect(snapToPolyline(path[2]!, path).fraction).toBeCloseTo(1, 1);
  });
});

describe("pointAtFraction", () => {
  it("returns the start and end for fraction 0 and 1", () => {
    const path: [number, number][] = [[0, 0], [0, 1]];
    expect(pointAtFraction(path, 0)).toEqual([0, 0]);
    const end = pointAtFraction(path, 1);
    expect(end[1]).toBeCloseTo(1, 5);
  });
});

describe("JitterSmoother", () => {
  it("dampens a sudden jump", () => {
    const s = new JitterSmoother(0.3);
    s.push(13.0, 80.0);
    const [lat] = s.push(13.01, 80.0);
    expect(lat).toBeGreaterThan(13.0);
    expect(lat).toBeLessThan(13.01);
  });
});
