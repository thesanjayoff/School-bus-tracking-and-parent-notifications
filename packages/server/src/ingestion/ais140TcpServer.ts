import { createServer, type Socket } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { splitFrames, parsePv140Line } from "./ais140Parser.js";
import { verifyDeviceSecret } from "../auth/deviceAuth.js";
import { getDeviceByIdentity, updateDeviceSeen } from "../db/repo.js";
import { buildRawPacket } from "./deviceAdapter.js";
import { ingestRawPacket } from "./pipeline.js";
import { listActiveTripsForBus } from "../db/tripRepo.js";
import { insertFleetSafetyEvent } from "../db/boardingRepo.js";
import { newId } from "../db/connection.js";
import { bus } from "../events.js";

interface ConnState {
  buffer: string;
  deviceId: string | null;
  busId: string | null;
}

/**
 * TCP listener for AIS-140-style devices speaking the PV140 protocol (see
 * shared/ais140Protocol.ts). A production deployment would additionally
 * terminate TLS here (tls.createServer with real certificates) per the
 * "authenticated and encrypted transport" requirement — left as plain TCP
 * for local/dev use; see README for the production wrapping.
 */
export function startAis140TcpServer(db: DatabaseSync, port: number) {
  const server = createServer((socket: Socket) => {
    const state: ConnState = { buffer: "", deviceId: null, busId: null };

    socket.on("data", (chunk) => {
      const { lines, remainder } = splitFrames(state.buffer + chunk.toString("utf-8"));
      state.buffer = remainder;
      for (const line of lines) handleLine(db, socket, state, line);
    });

    socket.on("error", () => socket.destroy());
  });

  server.listen(port, () => {
    console.log(`AIS140-style (PV140) TCP ingestion listening on :${port}`);
  });
  return server;
}

function handleLine(db: DatabaseSync, socket: Socket, state: ConnState, line: string) {
  const result = parsePv140Line(line);
  if (!result.ok) {
    socket.write(`ERR,${result.failure.reason}\n`);
    return;
  }
  const { packet, raw } = result;

  if (packet.type === "LOGIN") {
    const device = getDeviceByIdentity(db, packet.imei);
    if (!device || device.revokedAt || !verifyDeviceSecret(packet.authToken, device.secretHash)) {
      socket.write("ERR,auth_failed\n");
      socket.destroy();
      return;
    }
    state.deviceId = device.id;
    state.busId = device.busId;
    socket.write("OK,LOGIN\n");
    return;
  }

  if (!state.deviceId) {
    socket.write("ERR,not_authenticated\n");
    return;
  }

  if (packet.type === "LOC") {
    const raw140 = buildRawPacket({
      deviceId: state.deviceId, sequence: packet.sequence, deviceTimestampIso: packet.timestampIso, lat: packet.lat, lng: packet.lng,
      speedKmh: packet.speedKmh, headingDeg: packet.headingDeg, accuracyMeters: packet.accuracyMeters, satelliteCount: packet.satelliteCount,
      panic: packet.panic, raw,
    });
    const outcome = ingestRawPacket(db, state.deviceId, raw140);
    socket.write(`${outcome.accepted ? "OK" : "REJECTED"},LOC,${outcome.flags.join("|")}\n`);
    return;
  }

  if (packet.type === "HLT") {
    updateDeviceSeen(db, state.deviceId, packet.timestampIso, packet.sequence, {
      batteryPercent: packet.batteryPercent, ignitionOn: packet.ignitionOn, mainPowerOn: packet.mainPowerOn,
      gsmSignal: packet.gsmSignal, satelliteCount: packet.satelliteCount, packetRatePerMin: null, tamperSuspected: !packet.mainPowerOn,
    });
    socket.write("OK,HLT\n");
    return;
  }

  if (packet.type === "EMG") {
    if (state.busId) {
      const activeTrip = listActiveTripsForBus(db, state.busId)[0] ?? null;
      if (activeTrip) {
        const event = {
          id: newId("fse"), tripId: activeTrip.id, busId: state.busId, type: "panic" as const, occurredAt: packet.timestampIso,
          lat: packet.lat, lng: packet.lng, detail: { note: "AIS140 EMG packet" }, acknowledgedBy: null, acknowledgedAt: null,
        };
        insertFleetSafetyEvent(db, event);
        bus.emitTyped("fleetSafety", event);
      }
    }
    socket.write("OK,EMG\n");
  }
}
