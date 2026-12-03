import type { DatabaseSync } from "node:sqlite";
import type { RawPositionPacket, ValidationFlag } from "@pallivandi/shared";
import { newId } from "../db/connection.js";
import { getDevice, updateDeviceSeen, hasSeenSequence, recordSeenSequence } from "../db/repo.js";
import { listActiveTripsForBus } from "../db/tripRepo.js";
import { insertFleetSafetyEvent } from "../db/boardingRepo.js";
import { validatePacket, RateLimiter, type KnownPositionState } from "./validation.js";
import { processPosition } from "./processPosition.js";
import { detectFleetSafetyEvents, type PrevSample } from "../safety/fleetSafetyDetector.js";
import { evaluateGeofence } from "../trip/geofencing.js";
import { setAtStop, setEnRoute } from "../trip/stateMachine.js";
import { checkExpectedBoardingAfterDeparture } from "../boarding/exceptions.js";
import { getRouteByBus } from "../db/repo.js";
import { bus } from "../events.js";

const rateLimiter = new RateLimiter(20, 10_000); // >20 packets / 10s per device is abnormal
const lastKnownByDevice = new Map<string, KnownPositionState>();
const lastSafetyEventAt = new Map<string, number>(); // key: `${tripId}:${type}`
const SAFETY_EVENT_COOLDOWN_MS = 5 * 60_000;

export interface IngestResult {
  accepted: boolean;
  flags: ValidationFlag[];
  spoofScore: number;
}

export function ingestRawPacket(db: DatabaseSync, deviceId: string, packet: RawPositionPacket): IngestResult {
  const device = getDevice(db, deviceId);
  if (!device || device.revokedAt) {
    return { accepted: false, flags: ["bad_signature"], spoofScore: 1 };
  }

  const alreadySeenExactSequence = hasSeenSequence(db, deviceId, packet.sequence);
  const rateLimited = rateLimiter.check(deviceId);
  const lastKnown = lastKnownByDevice.get(deviceId) ?? null;

  const result = validatePacket(packet, {
    lastSequence: device.lastSequence,
    alreadySeenExactSequence,
    rateLimited,
    lastKnown,
  });

  if (packet.sequence > device.lastSequence) {
    updateDeviceSeen(db, deviceId, packet.receivedAt, packet.sequence, packet.health ?? device.lastHealth);
  }
  recordSeenSequence(db, deviceId, packet.sequence, packet.receivedAt);

  if (result.rejected) {
    return { accepted: false, flags: result.flags, spoofScore: result.spoofScore };
  }

  const prevConsecutive = lastKnown && lastKnown.lat === packet.lat && lastKnown.lng === packet.lng ? lastKnown.consecutiveIdenticalCount + 1 : 0;
  lastKnownByDevice.set(deviceId, {
    lat: packet.lat,
    lng: packet.lng,
    timestampMs: Date.parse(packet.deviceTimestamp),
    speedKmh: packet.speedKmh,
    consecutiveIdenticalCount: prevConsecutive,
  });

  if (!device.busId) {
    return { accepted: true, flags: result.flags, spoofScore: result.spoofScore };
  }

  const processed = processPosition(db, device.busId, deviceId, packet, result.flags, result.spoofScore);
  bus.emitTyped("position", processed);

  const activeTrip = listActiveTripsForBus(db, device.busId)[0] ?? null;
  if (activeTrip) {
    const route = getRouteByBus(db, device.busId);
    if (route) {
      const geofenceEvent = evaluateGeofence(route, activeTrip, { lat: packet.lat, lng: packet.lng });
      if (geofenceEvent?.type === "arrived") setAtStop(db, activeTrip.id, geofenceEvent.stop.sequence);
      else if (geofenceEvent?.type === "departed") {
        setEnRoute(db, activeTrip.id);
        checkExpectedBoardingAfterDeparture(db, activeTrip.id, geofenceEvent.stop.id, packet.deviceTimestamp);
      }
    }

    const prevSample: PrevSample | null = lastKnown ? { speedKmh: lastKnown.speedKmh ?? 0, timestampMs: lastKnown.timestampMs } : null;
    const safetyEvents = detectFleetSafetyEvents(packet, result.flags, prevSample);
    for (const ev of safetyEvents) {
      const key = `${activeTrip.id}:${ev.type}`;
      const last = lastSafetyEventAt.get(key) ?? 0;
      const now = Date.now();
      if (ev.type === "panic" || now - last > SAFETY_EVENT_COOLDOWN_MS) {
        lastSafetyEventAt.set(key, now);
        const record = {
          id: newId("fse"),
          tripId: activeTrip.id,
          busId: device.busId,
          type: ev.type,
          occurredAt: packet.deviceTimestamp,
          lat: packet.lat,
          lng: packet.lng,
          detail: ev.detail,
          acknowledgedBy: null,
          acknowledgedAt: null,
        };
        insertFleetSafetyEvent(db, record);
        bus.emitTyped("fleetSafety", record);
      }
    }
  }

  return { accepted: true, flags: result.flags, spoofScore: result.spoofScore };
}

export function resetIngestionStateForTests(): void {
  lastKnownByDevice.clear();
  lastSafetyEventAt.clear();
}
