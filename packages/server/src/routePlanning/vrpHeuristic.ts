import { haversineMeters, type LatLng } from "@pallivandi/shared";

/**
 * A simplified capacitated-VRP heuristic (sweep clustering + nearest-
 * neighbor ordering + 2-opt local search). This is a deliberate
 * simplification of what Google OR-Tools' CP-SAT/routing solver would do —
 * no native OR-Tools binding is wired up here (see README) — but it is
 * original code solving the same assignment problem well enough to
 * demonstrate "propose stops/order, compare against current, estimate time
 * saved." Swap in a real OR-Tools call behind this same function signature
 * for production-quality optimization.
 */
export interface PlanningStop {
  id: string;
  lat: number;
  lng: number;
  demand: number; // number of children at this stop
}

export interface PlanningBus {
  id: string;
  capacity: number;
}

export interface PlannedRoute {
  busId: string;
  stopIds: string[];
  totalDistanceMeters: number;
  estimatedMinutes: number;
}

const AVG_SPEED_KMH = 22;
const DWELL_MINUTES_PER_STOP = 1;

function routeDistance(school: LatLng, stops: PlanningStop[]): number {
  if (stops.length === 0) return 0;
  let total = haversineMeters(school, [stops[0]!.lat, stops[0]!.lng]);
  for (let i = 1; i < stops.length; i++) {
    total += haversineMeters([stops[i - 1]!.lat, stops[i - 1]!.lng], [stops[i]!.lat, stops[i]!.lng]);
  }
  return total;
}

function twoOpt(school: LatLng, stops: PlanningStop[]): PlanningStop[] {
  let improved = true;
  let route = [...stops];
  let guard = 0;
  while (improved && guard < 200) {
    improved = false;
    guard++;
    for (let i = 0; i < route.length - 1; i++) {
      for (let j = i + 1; j < route.length; j++) {
        const candidate = [...route.slice(0, i), ...route.slice(i, j + 1).reverse(), ...route.slice(j + 1)];
        if (routeDistance(school, candidate) < routeDistance(school, route) - 1) {
          route = candidate;
          improved = true;
        }
      }
    }
  }
  return route;
}

/** Sweep-clusters stops by bearing from the school into `busCount` wedges,
 * respecting capacity by spilling overflow into the next wedge. */
function sweepCluster(school: LatLng, stops: PlanningStop[], buses: PlanningBus[]): Map<string, PlanningStop[]> {
  const withBearing = stops.map((s) => ({
    stop: s,
    bearing: (Math.atan2(s.lng - school[1], s.lat - school[0]) * 180) / Math.PI,
  }));
  withBearing.sort((a, b) => a.bearing - b.bearing);

  const clusters = new Map<string, PlanningStop[]>(buses.map((b) => [b.id, []]));
  let busIdx = 0;
  let currentLoad = 0;
  for (const { stop } of withBearing) {
    let bus = buses[busIdx]!;
    if (currentLoad + stop.demand > bus.capacity && busIdx < buses.length - 1) {
      busIdx++;
      currentLoad = 0;
      bus = buses[busIdx]!;
    }
    clusters.get(bus.id)!.push(stop);
    currentLoad += stop.demand;
  }
  return clusters;
}

export function planRoutes(school: LatLng, stops: PlanningStop[], buses: PlanningBus[]): PlannedRoute[] {
  const clusters = sweepCluster(school, stops, buses);
  const plans: PlannedRoute[] = [];
  for (const bus of buses) {
    const clusterStops = clusters.get(bus.id) ?? [];
    // order farthest-from-school first (typical pickup order), then local-search improve
    const byDistanceDesc = [...clusterStops].sort((a, b) => haversineMeters(school, [b.lat, b.lng]) - haversineMeters(school, [a.lat, a.lng]));
    const optimized = twoOpt(school, byDistanceDesc);
    const distanceMeters = routeDistance(school, optimized);
    const estimatedMinutes = (distanceMeters / 1000 / AVG_SPEED_KMH) * 60 + optimized.length * DWELL_MINUTES_PER_STOP;
    plans.push({ busId: bus.id, stopIds: optimized.map((s) => s.id), totalDistanceMeters: distanceMeters, estimatedMinutes });
  }
  return plans;
}

export interface PlanComparison {
  proposed: PlannedRoute[];
  proposedTotalMinutes: number;
  currentTotalMinutes: number;
  estimatedMinutesSaved: number;
}

export function compareToCurrent(proposed: PlannedRoute[], currentTotalMinutes: number): PlanComparison {
  const proposedTotalMinutes = proposed.reduce((sum, r) => sum + r.estimatedMinutes, 0);
  return {
    proposed,
    proposedTotalMinutes,
    currentTotalMinutes,
    estimatedMinutesSaved: currentTotalMinutes - proposedTotalMinutes,
  };
}
