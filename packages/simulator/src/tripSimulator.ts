import type { Route, TripShift } from "@pallivandi/shared";
import { haversineMeters, pointAtFraction, snapToPolyline, type LatLng } from "@pallivandi/shared";
import { Rng } from "./rng.js";

export interface SimPosition {
  timestampIso: string;
  lat: number;
  lng: number;
  speedKmh: number;
  headingDeg: number;
  satelliteCount: number;
  accuracyMeters: number;
  panic: boolean;
  mainPowerOn: boolean;
  tag?: "dwell" | "frozen_fault" | "flyover_dropout_edge";
}

export interface StopArrival {
  stopId: string;
  sequence: number;
  arrivedAtIso: string;
  departedAtIso: string;
}

export interface SimulatedTrip {
  routeId: string;
  shift: TripShift;
  serviceDate: string;
  departureIso: string;
  arrivalAtSchoolIso: string;
  weather: "clear" | "rain";
  positions: SimPosition[]; // may contain gaps (dropouts / offline) — timestamps are NOT evenly spaced across a gap
  stopArrivals: StopArrival[];
  faults: {
    flyoverDropout: boolean;
    frozenGpsFault: boolean;
    deviceOfflineFault: boolean;
    panicEvent: boolean;
  };
}

const TICK_SECONDS = 6; // within the required 5-10s device reporting cadence
const BASE_SPEED_KMH = 26;

function trafficMultiplier(date: Date): number {
  const h = date.getHours() + date.getMinutes() / 60;
  if (h >= 7.3 && h <= 8.4) return 0.45; // morning rush
  if (h >= 14.6 && h <= 15.6) return 0.5; // afternoon rush
  if (h >= 12 && h <= 13) return 0.75; // lunchtime traffic
  return 0.95;
}

export interface SimulateTripOptions {
  rng: Rng;
  departureIso: string;
  direction: "to_school" | "from_school";
}

export function simulateTrip(route: Route, shift: TripShift, serviceDate: string, opts: SimulateTripOptions): SimulatedTrip {
  const { rng } = opts;
  const path: LatLng[] = opts.direction === "to_school" ? route.polyline : [...route.polyline].reverse();
  const stopsInOrder = opts.direction === "to_school" ? route.stops : [...route.stops].reverse();
  const totalLength = path.reduce((acc, _p, i) => {
    if (i === 0) return 0;
    return acc + haversineMeters(path[i - 1]!, path[i]!);
  }, 0);

  const stopFractions = stopsInOrder.map((s) => ({
    stop: s,
    fraction: snapToPolyline([s.lat, s.lng], path).fraction,
  }));

  const weather: "clear" | "rain" = rng.chance(0.15) ? "rain" : "clear";
  const weatherMultiplier = weather === "rain" ? 0.7 : 1;

  const faults = {
    flyoverDropout: rng.chance(0.3),
    frozenGpsFault: rng.chance(0.1),
    deviceOfflineFault: rng.chance(0.08),
    panicEvent: rng.chance(0.02),
  };

  // pick fault trigger points as fractions strictly between stops, away from dwell zones
  const midFractions: number[] = [];
  for (let i = 0; i < stopFractions.length - 1; i++) {
    midFractions.push((stopFractions[i]!.fraction + stopFractions[i + 1]!.fraction) / 2);
  }
  const dropoutAtFraction = faults.flyoverDropout && midFractions.length > 0 ? rng.pick(midFractions) : null;
  const frozenAtFraction = faults.frozenGpsFault && midFractions.length > 0 ? rng.pick(midFractions) : null;
  let offlineAtFraction = faults.deviceOfflineFault && midFractions.length > 0 ? rng.pick(midFractions) : null;
  const panicAtFraction = faults.panicEvent ? rng.float(0.2, 0.8) : null;

  let cursorTime = new Date(opts.departureIso);
  let distanceCovered = 0;
  let nextStopIdx = 0;
  const positions: SimPosition[] = [];
  const stopArrivals: StopArrival[] = [];

  let skipUntilFraction: number | null = null;
  let frozenPosition: LatLng | null = null;
  let frozenRemainingTicks = 0;
  let frozenFaultTriggered = false;
  let mainPowerOn = true;

  while (distanceCovered < totalLength) {
    const fraction = Math.min(1, distanceCovered / totalLength);

    // dwell at upcoming stop
    if (nextStopIdx < stopFractions.length && fraction >= stopFractions[nextStopIdx]!.fraction) {
      const { stop } = stopFractions[nextStopIdx]!;
      const [lat, lng] = pointAtFraction(path, stopFractions[nextStopIdx]!.fraction);
      const dwellSeconds = rng.int(25, 70);
      const arrivedAt = new Date(cursorTime);
      for (let t = 0; t < dwellSeconds; t += TICK_SECONDS) {
        positions.push({
          timestampIso: new Date(cursorTime).toISOString(),
          lat: lat + rng.float(-0.00002, 0.00002),
          lng: lng + rng.float(-0.00002, 0.00002),
          speedKmh: 0,
          headingDeg: 0,
          satelliteCount: rng.int(6, 12),
          accuracyMeters: rng.float(3, 8),
          panic: false,
          mainPowerOn,
          tag: "dwell",
        });
        cursorTime = new Date(cursorTime.getTime() + TICK_SECONDS * 1000);
      }
      stopArrivals.push({ stopId: stop.id, sequence: stop.sequence, arrivedAtIso: arrivedAt.toISOString(), departedAtIso: cursorTime.toISOString() });
      nextStopIdx++;
      continue;
    }

    // offline fault: stop emitting entirely for 2-5 minutes (fires at most once per trip)
    if (offlineAtFraction !== null && skipUntilFraction === null && fraction >= offlineAtFraction) {
      mainPowerOn = false;
      const offlineSeconds = rng.int(120, 300);
      cursorTime = new Date(cursorTime.getTime() + offlineSeconds * 1000);
      const speedForGap = BASE_SPEED_KMH * weatherMultiplier * trafficMultiplier(cursorTime);
      distanceCovered += (speedForGap * 1000) / 3600 * offlineSeconds;
      mainPowerOn = true;
      offlineAtFraction = null;
      continue;
    }

    // flyover dropout: brief total signal loss, device still powered
    if (dropoutAtFraction !== null && skipUntilFraction === null && fraction >= dropoutAtFraction) {
      skipUntilFraction = Math.min(1, dropoutAtFraction + 0.02);
    }
    if (skipUntilFraction !== null) {
      if (fraction < skipUntilFraction) {
        const speed = BASE_SPEED_KMH * weatherMultiplier * trafficMultiplier(cursorTime);
        distanceCovered += (speed * 1000) / 3600 * TICK_SECONDS;
        cursorTime = new Date(cursorTime.getTime() + TICK_SECONDS * 1000);
        continue; // no packet emitted during the dropout
      }
      skipUntilFraction = null;
    }

    const speedKmh = BASE_SPEED_KMH * weatherMultiplier * trafficMultiplier(cursorTime) * rng.float(0.85, 1.15);
    let [lat, lng] = pointAtFraction(path, fraction);
    const nextPoint = pointAtFraction(path, Math.min(1, fraction + 0.001));
    const headingDeg = Math.atan2(nextPoint[1] - lng, nextPoint[0] - lat) * (180 / Math.PI);

    if (frozenAtFraction !== null && !frozenFaultTriggered && fraction >= frozenAtFraction) {
      frozenRemainingTicks = rng.int(8, 20); // frozen for ~1-2 min of ticks
      frozenPosition = [lat, lng];
      frozenFaultTriggered = true; // fires at most once per trip
    }
    let tag: SimPosition["tag"] | undefined;
    if (frozenRemainingTicks > 0 && frozenPosition) {
      [lat, lng] = frozenPosition;
      frozenRemainingTicks--;
      tag = "frozen_fault";
    }

    const isPanicTick = panicAtFraction !== null && Math.abs(fraction - panicAtFraction) < 0.002;

    positions.push({
      timestampIso: cursorTime.toISOString(),
      lat,
      lng,
      speedKmh: tag === "frozen_fault" ? 0 : speedKmh,
      headingDeg: (headingDeg + 360) % 360,
      satelliteCount: rng.int(5, 12),
      accuracyMeters: rng.float(4, 15),
      panic: isPanicTick,
      mainPowerOn,
      tag,
    });

    if (tag !== "frozen_fault") {
      distanceCovered += (speedKmh * 1000) / 3600 * TICK_SECONDS;
    } else {
      distanceCovered += 0.01; // nudge forward so the loop still terminates
    }
    cursorTime = new Date(cursorTime.getTime() + TICK_SECONDS * 1000);
  }

  return {
    routeId: route.id,
    shift,
    serviceDate,
    departureIso: opts.departureIso,
    arrivalAtSchoolIso: cursorTime.toISOString(),
    weather,
    positions,
    stopArrivals,
    faults,
  };
}
