// Lightweight geo helpers shared by the simulator, the ingestion/ETA engine,
// and the map UIs. Deliberately dependency-free so it runs in the browser too.

export type LatLng = [number, number]; // [lat, lng]

const EARTH_RADIUS_M = 6_371_000;

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineMeters(a: LatLng, b: LatLng): number {
  const [lat1, lng1] = a;
  const [lat2, lng2] = b;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function bearingDeg(a: LatLng, b: LatLng): number {
  const [lat1, lng1] = a;
  const [lat2, lng2] = b;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return (deg + 360) % 360;
}

export function pathLengthMeters(path: LatLng[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const prev = path[i - 1];
    const cur = path[i];
    if (!prev || !cur) continue;
    total += haversineMeters(prev, cur);
  }
  return total;
}

/** Interpolate a point at `fraction` (0..1) of the way along a polyline. */
export function pointAtFraction(path: LatLng[], fraction: number): LatLng {
  if (path.length === 0) return [0, 0];
  if (path.length === 1) return path[0]!;
  const clamped = Math.max(0, Math.min(1, fraction));
  const total = pathLengthMeters(path);
  const target = total * clamped;
  let covered = 0;
  for (let i = 1; i < path.length; i++) {
    const prev = path[i - 1]!;
    const cur = path[i]!;
    const segLen = haversineMeters(prev, cur);
    if (covered + segLen >= target || i === path.length - 1) {
      const segFraction = segLen === 0 ? 0 : (target - covered) / segLen;
      return [
        prev[0] + (cur[0] - prev[0]) * segFraction,
        prev[1] + (cur[1] - prev[1]) * segFraction,
      ];
    }
    covered += segLen;
  }
  return path[path.length - 1]!;
}

/** Simplified map-matching: snap a raw GPS fix to the closest point on the
 * route polyline and report (a) the snapped point, (b) distance from the
 * route in meters, (c) progress fraction along the route. A real deployment
 * should use OSRM/Valhalla map matching against the full road graph; this
 * nearest-segment projection is a documented simplification (see README). */
export function snapToPolyline(point: LatLng, path: LatLng[]): { snapped: LatLng; distanceMeters: number; fraction: number } {
  if (path.length === 0) return { snapped: point, distanceMeters: 0, fraction: 0 };
  if (path.length === 1) return { snapped: path[0]!, distanceMeters: haversineMeters(point, path[0]!), fraction: 0 };

  let best = { distanceMeters: Infinity, snapped: path[0]!, coveredBefore: 0, segFraction: 0 };
  let coveredBefore = 0;
  const total = pathLengthMeters(path);

  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const segLen = haversineMeters(a, b);
    const proj = projectOntoSegment(point, a, b);
    const dist = haversineMeters(point, proj.point);
    if (dist < best.distanceMeters) {
      best = { distanceMeters: dist, snapped: proj.point, coveredBefore, segFraction: proj.t * segLen };
    }
    coveredBefore += segLen;
  }
  const fraction = total === 0 ? 0 : Math.min(1, (best.coveredBefore + best.segFraction) / total);
  return { snapped: best.snapped, distanceMeters: best.distanceMeters, fraction };
}

function projectOntoSegment(p: LatLng, a: LatLng, b: LatLng): { point: LatLng; t: number } {
  // Local equirectangular projection (fine at city scale) to do a cheap vector projection.
  const latRef = toRad(a[0]);
  const scaleLng = Math.cos(latRef);
  const ax = a[1] * scaleLng, ay = a[0];
  const bx = b[1] * scaleLng, by = b[0];
  const px = p[1] * scaleLng, py = p[0];
  const dx = bx - ax, dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const x = ax + t * dx;
  const y = ay + t * dy;
  return { point: [y, x / scaleLng], t };
}

/** Exponential smoothing filter for jittery GPS, simpler than a full Kalman
 * filter but tuned to behave similarly for the speeds buses travel at
 * (documented simplification, see README "Data quality"). */
export class JitterSmoother {
  private lat: number | null = null;
  private lng: number | null = null;
  constructor(private alpha = 0.35) {}

  push(lat: number, lng: number): LatLng {
    if (this.lat === null || this.lng === null) {
      this.lat = lat;
      this.lng = lng;
    } else {
      this.lat = this.lat + this.alpha * (lat - this.lat);
      this.lng = this.lng + this.alpha * (lng - this.lng);
    }
    return [this.lat, this.lng];
  }
}
