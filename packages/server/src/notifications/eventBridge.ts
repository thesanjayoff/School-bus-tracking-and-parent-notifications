import type { DatabaseSync } from "node:sqlite";
import { bus } from "../events.js";
import { getChild, listLinksForChild, getStop } from "../db/repo.js";
import { getTrip } from "../db/tripRepo.js";
import { sendNotification, type NotificationChannels } from "./dispatcher.js";

function notifiableGuardianIds(db: DatabaseSync, childId: string): string[] {
  return listLinksForChild(db, childId)
    .filter((l) => l.status === "active" && !l.custodyRestricted && l.canReceiveNotifications)
    .map((l) => l.guardianId);
}

/**
 * Translates internal domain events (boarding, exceptions) into guardian
 * notifications. Kept as a separate listener on the same `events.ts` bus
 * that drives the WebSocket gateway, rather than having boardingService or
 * exceptions.ts call the dispatcher directly, so those modules stay
 * ignorant of notification mechanics (same reasoning as the realtime
 * gateway). Call once at process startup (see server.ts).
 */
export function wireNotificationEventBridge(db: DatabaseSync, channels: NotificationChannels): void {
  bus.onTyped("boarding", (event) => {
    if (event.type !== "boarded" && event.type !== "dropped_off") return;
    const child = getChild(db, event.childId);
    if (!child) return;
    const time = new Date(event.recordedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    const stop = event.stopId ? getStop(db, event.stopId)?.name ?? "" : "school";

    for (const guardianId of notifiableGuardianIds(db, event.childId)) {
      sendNotification(db, channels, {
        guardianId, childId: event.childId, tripId: event.tripId,
        kind: event.type,
        titleKey: event.type === "boarded" ? "alerts.boarded" : "alerts.droppedOff",
        bodyParams: { child: child.firstNameOrNickname, stop, time },
      }).catch((err) => console.error("notification send failed", err));
    }
  });

  bus.onTyped("exception", (exc) => {
    const trip = getTrip(db, exc.tripId);
    const child = getChild(db, exc.childId);
    if (!trip || !child) return;
    for (const guardianId of notifiableGuardianIds(db, exc.childId)) {
      sendNotification(db, channels, {
        guardianId, childId: exc.childId, tripId: exc.tripId, kind: "exception",
        titleKey: "alerts.exception", bodyParams: { child: child.firstNameOrNickname },
      }).catch((err) => console.error("notification send failed", err));
    }
  });
}
