import type { Child, Route, TripShift, BoardingRecordMethod, SafetyExceptionType } from "@pallivandi/shared";
import type { SeedBundle } from "./seedData.js";
import { simulateTrip, type SimPosition, type SimulatedTrip, type StopArrival } from "./tripSimulator.js";
import { Rng } from "./rng.js";

export interface GeneratedBoardingEvent {
  childId: string;
  type: "boarded" | "dropped_off";
  stopId: string | null; // null = school gate
  atIso: string;
  method: BoardingRecordMethod;
}

export interface GeneratedException {
  childId: string;
  type: SafetyExceptionType;
  detectedAtIso: string;
}

export interface GeneratedTripResult {
  tripId: string;
  routeId: string;
  busId: string;
  driverId: string;
  attendantId: string | null;
  shift: TripShift;
  serviceDate: string;
  departureIso: string;
  arrivalIso: string;
  weather: SimulatedTrip["weather"];
  faults: SimulatedTrip["faults"];
  positions: SimPosition[];
  stopArrivals: StopArrival[];
  absentChildIds: string[];
  boardingEvents: GeneratedBoardingEvent[];
  exceptions: GeneratedException[];
  sweep: { atIso: string; boardedCount: number; droppedOffCount: number; countMismatch: boolean };
}

export interface ScenarioDayResult {
  serviceDate: string;
  trips: GeneratedTripResult[];
}

function childrenByStop(children: Child[], busId: string): Map<string, Child[]> {
  const map = new Map<string, Child[]>();
  for (const c of children) {
    if (c.assignedBusId !== busId) continue;
    const list = map.get(c.assignedStopId) ?? [];
    list.push(c);
    map.set(c.assignedStopId, list);
  }
  return map;
}

function generateTripForRoute(route: Route, shift: TripShift, serviceDate: string, children: Child[], rng: Rng): GeneratedTripResult {
  const direction = shift === "morning" ? "to_school" : "from_school";
  const firstStop = route.stops[0];
  const baseHour = shift === "morning" ? 7 : 15;
  const lateOffsetMin = rng.chance(0.2) ? rng.int(5, 20) : 0; // 20% of trips start late -> delay scenario
  const departure = new Date(`${serviceDate}T${String(baseHour).padStart(2, "0")}:00:00+05:30`);
  departure.setMinutes(departure.getMinutes() + lateOffsetMin);

  const sim = simulateTrip(route, shift, serviceDate, { rng, departureIso: departure.toISOString(), direction });
  const byStop = childrenByStop(children, route.busId!);

  const boardingEvents: GeneratedBoardingEvent[] = [];
  const exceptions: GeneratedException[] = [];
  const absentChildIds: string[] = [];
  const boardedSet = new Set<string>();

  if (shift === "morning") {
    for (const arrival of sim.stopArrivals) {
      const kids = byStop.get(arrival.stopId) ?? [];
      for (const child of kids) {
        if (rng.chance(0.04)) {
          absentChildIds.push(child.id); // parent marked "not riding today" — no alert expected
          continue;
        }
        if (rng.chance(0.02)) {
          // exception: expected but never boarded (attendant missed them / no-show without marking absence)
          exceptions.push({ childId: child.id, type: "expected_not_boarded", detectedAtIso: new Date(new Date(arrival.departedAtIso).getTime() + 5 * 60_000).toISOString() });
          continue;
        }
        const atIso = new Date(new Date(arrival.arrivedAtIso).getTime() + rng.int(5, 40) * 1000).toISOString();
        boardingEvents.push({ childId: child.id, type: "boarded", stopId: arrival.stopId, atIso, method: rng.pick<BoardingRecordMethod>(["qr_scan", "rfid_scan", "attendant_tap"]) });
        boardedSet.add(child.id);
      }
    }
    // drop-off at school for everyone who boarded
    for (const childId of boardedSet) {
      boardingEvents.push({ childId, type: "dropped_off", stopId: null, atIso: sim.arrivalAtSchoolIso, method: "stop_checklist" });
    }
  } else {
    // afternoon: assume same children who'd be riding were "boarded" at school gate at departure
    for (const kids of byStop.values()) {
      for (const child of kids) {
        if (rng.chance(0.04)) {
          absentChildIds.push(child.id);
          continue;
        }
        boardingEvents.push({ childId: child.id, type: "boarded", stopId: null, atIso: sim.departureIso, method: "stop_checklist" });
        boardedSet.add(child.id);
      }
    }
    for (const arrival of sim.stopArrivals) {
      const kids = (byStop.get(arrival.stopId) ?? []).filter((c) => boardedSet.has(c.id));
      for (const child of kids) {
        let targetStopId = arrival.stopId;
        if (rng.chance(0.015)) {
          // exception: dropped at a stop that is not theirs
          const otherStops = route.stops.filter((s) => s.id !== arrival.stopId);
          targetStopId = rng.pick(otherStops).id;
          exceptions.push({ childId: child.id, type: "dropped_at_wrong_stop", detectedAtIso: arrival.departedAtIso });
        }
        const atIso = new Date(new Date(arrival.arrivedAtIso).getTime() + rng.int(5, 40) * 1000).toISOString();
        boardingEvents.push({ childId: child.id, type: "dropped_off", stopId: targetStopId, atIso, method: rng.pick<BoardingRecordMethod>(["qr_scan", "rfid_scan", "attendant_tap"]) });
        boardedSet.delete(child.id);
      }
    }
    // extremely rare: a child still shows as boarded after the trip is marked complete
    if (rng.chance(0.01) && boardedSet.size > 0) {
      const strandedId = boardedSet.values().next().value!;
      exceptions.push({ childId: strandedId, type: "boarded_after_trip_ended", detectedAtIso: sim.arrivalAtSchoolIso });
    }
  }

  const boardedCount = boardingEvents.filter((e) => e.type === "boarded").length;
  const droppedOffCount = boardingEvents.filter((e) => e.type === "dropped_off").length;

  return {
    tripId: `trip-${route.id}-${shift}-${serviceDate}`,
    routeId: route.id,
    busId: route.busId!,
    driverId: route.driverId!,
    attendantId: route.attendantId,
    shift,
    serviceDate,
    departureIso: sim.departureIso,
    arrivalIso: sim.arrivalAtSchoolIso,
    weather: sim.weather,
    faults: sim.faults,
    positions: sim.positions,
    stopArrivals: sim.stopArrivals,
    absentChildIds,
    boardingEvents,
    exceptions,
    sweep: {
      atIso: sim.arrivalAtSchoolIso,
      boardedCount,
      droppedOffCount,
      countMismatch: boardedCount !== droppedOffCount,
    },
  };
}

export function generateScenarioDay(bundle: SeedBundle, serviceDate: string, seed = 7): ScenarioDayResult {
  const rng = new Rng(seed);
  const trips: GeneratedTripResult[] = [];
  for (const route of bundle.routes) {
    trips.push(generateTripForRoute(route, "morning", serviceDate, bundle.children, rng));
    trips.push(generateTripForRoute(route, "afternoon", serviceDate, bundle.children, rng));
  }
  return { serviceDate, trips };
}
