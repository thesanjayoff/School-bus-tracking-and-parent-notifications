import { WebSocketServer, type WebSocket } from "ws";
import type { Server } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import type { Session } from "@pallivandi/shared";
import { verifyToken } from "../auth/session.js";
import { getChild, listLinksForGuardian, getBus } from "../db/repo.js";
import { getTrip, listActiveTripsForBus } from "../db/tripRepo.js";
import { bus } from "../events.js";

interface ClientState {
  socket: WebSocket;
  session: Session;
  channels: Set<string>;
}

/**
 * Every subscription is authorization-checked at subscribe time AND again
 * on every broadcast (cheap at this scale) — the second check is what
 * stops a parent's subscription from outliving their own child's trip, or
 * surviving a revoked guardian link, without requiring the client to
 * proactively unsubscribe. This is the control the "subscription hijacking"
 * test suite exercises.
 */
function parentCanSeeBus(db: DatabaseSync, guardianId: string, busId: string): boolean {
  const links = listLinksForGuardian(db, guardianId).filter((l) => l.status === "active" && !l.custodyRestricted);
  for (const link of links) {
    const child = getChild(db, link.childId);
    if (!child || child.assignedBusId !== busId) continue;
    const activeTrip = listActiveTripsForBus(db, busId)[0];
    if (activeTrip) return true; // only while a trip with their child is active
  }
  return false;
}

function parentCanSeeTrip(db: DatabaseSync, guardianId: string, tripId: string): boolean {
  const trip = getTrip(db, tripId);
  if (!trip) return false;
  return parentCanSeeBus(db, guardianId, trip.busId);
}

function staffCanSeeSchoolChannel(session: Session, schoolId: string): boolean {
  return session.subjectType === "staff" && session.schoolId === schoolId && ["admin", "transport_manager", "attendant_lead", "read_only"].includes(session.role);
}

export function isAuthorized(db: DatabaseSync, session: Session, channel: string): boolean {
  const [kind, id] = channel.split(":");
  if (kind === "bus") {
    if (session.subjectType === "staff") {
      const b = getBus(db, id!);
      return !!b && b.schoolId === session.schoolId;
    }
    return parentCanSeeBus(db, session.subjectId, id!);
  }
  if (kind === "trip") {
    if (session.subjectType === "staff") {
      const trip = getTrip(db, id!);
      return !!trip && trip.schoolId === session.schoolId;
    }
    return parentCanSeeTrip(db, session.subjectId, id!);
  }
  if (kind === "exceptions" || kind === "safety" || kind === "notifications-admin") {
    return staffCanSeeSchoolChannel(session, id!);
  }
  return false;
}

export function startRealtimeGateway(db: DatabaseSync, httpServer: Server): WebSocketServer {
  const wss = new WebSocketServer({ server: httpServer, path: "/ws" });
  const clients = new Set<ClientState>();

  wss.on("connection", (socket, req) => {
    const url = new URL(req.url ?? "", "http://localhost");
    const token = url.searchParams.get("token");
    let session: Session;
    try {
      session = verifyToken(db, token ?? "");
    } catch {
      socket.close(4001, "unauthorized");
      return;
    }

    const state: ClientState = { socket, session, channels: new Set() };
    clients.add(state);

    socket.on("message", (raw) => {
      let msg: any;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg.type === "subscribe" && typeof msg.channel === "string") {
        if (isAuthorized(db, state.session, msg.channel)) {
          state.channels.add(msg.channel);
          socket.send(JSON.stringify({ type: "subscribed", channel: msg.channel }));
        } else {
          socket.send(JSON.stringify({ type: "forbidden", channel: msg.channel }));
        }
      } else if (msg.type === "unsubscribe" && typeof msg.channel === "string") {
        state.channels.delete(msg.channel);
      }
    });

    socket.on("close", () => clients.delete(state));
  });

  function broadcast(channel: string, payload: unknown) {
    for (const client of clients) {
      if (!client.channels.has(channel)) continue;
      if (!isAuthorized(db, client.session, channel)) {
        client.channels.delete(channel); // access lapsed (trip ended, link revoked) — drop silently
        continue;
      }
      client.socket.send(JSON.stringify({ type: "event", channel, payload }));
    }
  }

  bus.onTyped("position", (p) => broadcast(`bus:${p.busId}`, { kind: "position", data: p }));
  bus.onTyped("tripStatus", (t) => {
    broadcast(`trip:${t.id}`, { kind: "tripStatus", data: t });
    broadcast(`bus:${t.busId}`, { kind: "tripStatus", data: t });
  });
  bus.onTyped("boarding", (e) => broadcast(`trip:${e.tripId}`, { kind: "boarding", data: e }));
  bus.onTyped("exception", (e) => {
    const trip = getTrip(db, e.tripId);
    if (trip) broadcast(`exceptions:${trip.schoolId}`, { kind: "exception", data: e });
  });
  bus.onTyped("fleetSafety", (e) => {
    const trip = getTrip(db, e.tripId);
    if (trip) broadcast(`safety:${trip.schoolId}`, { kind: "fleetSafety", data: e });
  });

  return wss;
}
