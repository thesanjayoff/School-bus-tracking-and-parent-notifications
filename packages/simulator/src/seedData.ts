import type {
  School, Bus, Vehicle, Driver, Attendant, Route, Stop, Child, Guardian,
  GuardianChildLink, AuthorizedPickupPerson, DeviceRecord, DeviceKind, ID,
} from "@pallivandi/shared";
import { Rng } from "./rng.js";
import type { LatLng } from "@pallivandi/shared";

export interface SeedBundle {
  school: School;
  vehicles: Vehicle[];
  buses: Bus[];
  drivers: Driver[];
  attendants: Attendant[];
  routes: Route[]; // includes embedded stops
  children: Child[];
  guardians: Guardian[];
  guardianChildLinks: GuardianChildLink[];
  authorizedPickupPersons: AuthorizedPickupPerson[];
  devices: DeviceRecord[];
}

const SCHOOL_LOCATION: LatLng = [13.0843, 80.2705]; // fictional point in Chennai, TN
const SCHOOL_ID = "school-demo-1";

const FIRST_NAMES = [
  "Aadhi", "Arun", "Bala", "Chitra", "Deepa", "Elango", "Gowri", "Hari", "Ilavarasi", "Jana",
  "Kalai", "Lakshmi", "Madhan", "Nila", "Oviya", "Pranav", "Ramya", "Sathya", "Tamil", "Uma",
  "Vignesh", "Yazhini", "Abi", "Charan", "Divya", "Esaki", "Farhan", "Geetha", "Harini", "Iniya",
  "Jeeva", "Kavin", "Lavanya", "Meena", "Nandhini", "Pooja", "Raghav", "Sanjay", "Tharun", "Vidya",
];
const CLASS_NAMES = ["1A", "1B", "2A", "2B", "3A", "3B", "4A", "4B", "5A", "5B", "6A", "6B", "7A", "7B", "8A"];
const RELATIONSHIPS = ["Mother", "Father", "Grandmother", "Grandfather", "Aunt", "Uncle"];

function isoFuture(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

function offsetLatLng(base: LatLng, rng: Rng, maxKm: number): LatLng {
  const dLat = rng.float(-maxKm, maxKm) / 111;
  const dLng = rng.float(-maxKm, maxKm) / (111 * Math.cos((base[0] * Math.PI) / 180));
  return [base[0] + dLat, base[1] + dLng];
}

function buildRoutePolyline(stops: LatLng[], school: LatLng, rng: Rng): LatLng[] {
  const points: LatLng[] = [];
  const ordered = [...stops, school];
  for (let i = 0; i < ordered.length; i++) {
    const cur = ordered[i]!;
    points.push(cur);
    const next = ordered[i + 1];
    if (next) {
      // one jittered waypoint between stops so the polyline looks like a road, not a straight ruler line
      const mid: LatLng = [
        (cur[0] + next[0]) / 2 + rng.float(-0.0015, 0.0015),
        (cur[1] + next[1]) / 2 + rng.float(-0.0015, 0.0015),
      ];
      points.push(mid);
    }
  }
  return points;
}

const DEVICE_KIND_PLAN: DeviceKind[] = [
  "ais140", "ais140", "ais140", "ais140", "ais140", "ais140", "traccar", "traccar", "phone_gps", "phone_gps",
];

export interface SeedOptions {
  seed?: number;
  busCount?: number;
  childrenPerBus?: number;
}

export function generateSeedBundle(opts: SeedOptions = {}): SeedBundle {
  const rng = new Rng(opts.seed ?? 42);
  const busCount = opts.busCount ?? 10;
  const childrenPerBus = opts.childrenPerBus ?? 30;

  const school: School = {
    id: SCHOOL_ID,
    name: "Anna Nagar Public School (demo)",
    timezone: "Asia/Kolkata",
    contactPhone: "+9144000000" + rng.int(10, 99),
    address: "Fictional demo address, Anna Nagar, Chennai, Tamil Nadu",
    dataFiduciaryName: "Anna Nagar Public School Trust (demo data fiduciary)",
    settings: {
      retentionRawLocationDays: 60,
      retentionBoardingEventsDays: 365,
      retentionTripSummariesDays: 365,
      authorizedPickupVerificationEnabled: true,
      absenceMarkingCutoffMinutesBeforeTrip: 60,
    },
  };

  const vehicles: Vehicle[] = [];
  const buses: Bus[] = [];
  const drivers: Driver[] = [];
  const attendants: Attendant[] = [];
  const routes: Route[] = [];
  const children: Child[] = [];
  const guardians: Guardian[] = [];
  const guardianChildLinks: GuardianChildLink[] = [];
  const authorizedPickupPersons: AuthorizedPickupPerson[] = [];
  const devices: DeviceRecord[] = [];

  for (let b = 0; b < busCount; b++) {
    const busId = `bus-${b + 1}`;
    const vehicleId = `vehicle-${b + 1}`;
    const driverId = `driver-${b + 1}`;
    const attendantId = `attendant-${b + 1}`;
    const routeId = `route-${b + 1}`;
    const deviceId = `device-${b + 1}`;
    const deviceKind = DEVICE_KIND_PLAN[b % DEVICE_KIND_PLAN.length]!;

    vehicles.push({
      id: vehicleId,
      schoolId: SCHOOL_ID,
      registrationNumber: `TN09 AB ${1000 + b}`,
      capacity: 40,
      fitnessCertExpiry: isoFuture(rng.int(-10, 400)),
      insuranceExpiry: isoFuture(rng.int(5, 400)),
      pollutionCertExpiry: isoFuture(rng.int(-5, 200)),
      permitExpiry: isoFuture(rng.int(20, 500)),
      deviceCalibrationExpiry: isoFuture(rng.int(10, 300)),
    });

    drivers.push({
      id: driverId,
      schoolId: SCHOOL_ID,
      name: `Driver ${rng.pick(FIRST_NAMES)} ${b + 1}`,
      phone: `+9198${String(1000000 + b).padStart(7, "0")}`,
      licenceNumber: `TN-LIC-${10000 + b}`,
      licenceExpiry: isoFuture(rng.int(30, 600)),
      badgeExpiry: isoFuture(rng.int(30, 600)),
      medicalCertExpiry: isoFuture(rng.int(-15, 300)),
      policeVerificationExpiry: isoFuture(rng.int(30, 700)),
      deviceBindingId: null,
    });

    attendants.push({
      id: attendantId,
      schoolId: SCHOOL_ID,
      name: `Attendant ${rng.pick(FIRST_NAMES)} ${b + 1}`,
      phone: `+9197${String(2000000 + b).padStart(7, "0")}`,
      policeVerificationExpiry: isoFuture(rng.int(30, 700)),
      deviceBindingId: null,
    });

    buses.push({ id: busId, schoolId: SCHOOL_ID, vehicleId, label: `Bus ${b + 1}`, deviceId });

    devices.push({
      id: deviceId,
      schoolId: SCHOOL_ID,
      busId,
      kind: deviceKind,
      imeiOrIdentity: deviceKind === "ais140" ? `86${String(1000000000000 + b).slice(0, 13)}` : `${deviceKind}-${busId}`,
      secretHash: `demo-secret-hash-${busId}`,
      lastSeenAt: null,
      lastSequence: 0,
      lastHealth: null,
      registeredAt: new Date().toISOString(),
      revokedAt: null,
    });

    const stopCount = rng.int(6, 9);
    const base = offsetLatLng(SCHOOL_LOCATION, rng, rng.float(3, 9));
    const stopLatLngs: LatLng[] = [];
    let cursor = base;
    for (let s = 0; s < stopCount; s++) {
      stopLatLngs.push(cursor);
      cursor = offsetLatLng(cursor, rng, 1.2);
      // walk roughly back toward the school as sequence progresses
      cursor = [
        cursor[0] + (SCHOOL_LOCATION[0] - cursor[0]) * 0.15,
        cursor[1] + (SCHOOL_LOCATION[1] - cursor[1]) * 0.15,
      ];
    }

    const stops: Stop[] = stopLatLngs.map((ll, i) => {
      const morningMinute = 7 * 60 + i * 4; // 07:00 + 4 min per stop
      return {
        id: `${routeId}-stop-${i + 1}`,
        routeId,
        sequence: i + 1,
        name: `Stop ${i + 1} - ${["Main Road", "Temple St", "Market", "Cross Cut Rd", "Park Ave", "North St", "Lake View", "Hill Rd", "Bazaar"][i % 9]}`,
        lat: ll[0],
        lng: ll[1],
        scheduledMorningTime: `${String(Math.floor(morningMinute / 60)).padStart(2, "0")}:${String(morningMinute % 60).padStart(2, "0")}`,
        scheduledAfternoonTime: `${String(15 + Math.floor(i / 15)).padStart(2, "0")}:${String((i * 4) % 60).padStart(2, "0")}`,
      };
    });

    const polyline = buildRoutePolyline(stopLatLngs, SCHOOL_LOCATION, rng);

    routes.push({
      id: routeId,
      schoolId: SCHOOL_ID,
      name: `Route ${b + 1}`,
      busId,
      driverId,
      attendantId,
      polyline,
      stops,
    });

    for (let c = 0; c < childrenPerBus; c++) {
      const childId = `child-${busId}-${c + 1}`;
      const stop = stops[c % stops.length]!;
      children.push({
        id: childId,
        schoolId: SCHOOL_ID,
        schoolStudentId: `ANPS-${b + 1}-${String(c + 1).padStart(3, "0")}`,
        firstNameOrNickname: rng.pick(FIRST_NAMES),
        className: rng.pick(CLASS_NAMES),
        assignedStopId: stop.id,
        assignedBusId: busId,
        qrToken: `qr-${childId}-${rng.int(100000, 999999)}`,
        rfidTag: rng.chance(0.7) ? `rfid-${childId}` : null,
      });

      const primaryGuardianId = `guardian-${childId}-1`;
      guardians.push({
        id: primaryGuardianId,
        schoolId: SCHOOL_ID,
        name: `${rng.pick(RELATIONSHIPS)} of ${rng.pick(FIRST_NAMES)}`,
        phone: `+9196${String(3000000 + guardians.length).padStart(7, "0")}`,
        preferredLocale: rng.chance(0.6) ? "ta" : "en",
        notificationPrefs: {
          arrivalLeadMinutes: [10],
          delayAlerts: true,
          boardingAlerts: true,
          dropoffAlerts: true,
          channels: ["push", "sms"],
          quietHoursOverride: null,
        },
      });
      guardianChildLinks.push({
        id: `link-${childId}-1`,
        guardianId: primaryGuardianId,
        childId,
        isPrimary: true,
        canReceiveNotifications: true,
        status: "active",
        custodyRestricted: false,
        grantedAt: new Date().toISOString(),
        revokedAt: null,
      });

      if (rng.chance(0.3)) {
        const secondGuardianId = `guardian-${childId}-2`;
        const restricted = rng.chance(0.1);
        guardians.push({
          id: secondGuardianId,
          schoolId: SCHOOL_ID,
          name: `${rng.pick(RELATIONSHIPS)} of ${rng.pick(FIRST_NAMES)}`,
          phone: `+9195${String(4000000 + guardians.length).padStart(7, "0")}`,
          preferredLocale: rng.chance(0.6) ? "ta" : "en",
          notificationPrefs: {
            arrivalLeadMinutes: [10],
            delayAlerts: true,
            boardingAlerts: true,
            dropoffAlerts: true,
            channels: ["push"],
            quietHoursOverride: null,
          },
        });
        guardianChildLinks.push({
          id: `link-${childId}-2`,
          guardianId: secondGuardianId,
          childId,
          isPrimary: false,
          canReceiveNotifications: !restricted,
          status: "active",
          custodyRestricted: restricted,
          grantedAt: new Date().toISOString(),
          revokedAt: null,
        });
      }

      if (rng.chance(0.4)) {
        authorizedPickupPersons.push({
          id: `pickup-${childId}-1`,
          childId,
          name: `${rng.pick(FIRST_NAMES)} (authorized pickup)`,
          relationship: rng.pick(RELATIONSHIPS),
          phone: null,
        });
      }
    }
  }

  return { school, vehicles, buses, drivers, attendants, routes, children, guardians, guardianChildLinks, authorizedPickupPersons, devices };
}
