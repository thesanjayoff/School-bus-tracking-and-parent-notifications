import type { DatabaseSync } from "node:sqlite";
import type { NotificationKind, Locale } from "@pallivandi/shared";
import { t, assertNotificationPayloadMinimal } from "@pallivandi/shared";
import { newId } from "../db/connection.js";
import { getGuardian, getLink } from "../db/repo.js";
import { insertNotification, insertDelivery } from "../db/notificationRepo.js";
import { decideNotification } from "./rules.js";
import type { NotificationChannel } from "./channels/types.js";
import { bus } from "../events.js";

export interface NotificationChannels {
  push: NotificationChannel;
  sms: NotificationChannel;
  whatsapp: NotificationChannel;
}

export interface SendNotificationInput {
  guardianId: string;
  childId: string | null;
  tripId: string | null;
  kind: NotificationKind;
  titleKey: string;
  bodyParams: Record<string, string>;
}

export class AuthorizationError extends Error {}

/** The single place every notification flows through: it enforces guardian
 * authorization (principle 3/4 — never notify a revoked or custody-restricted
 * guardian), the spam/quiet-hours rules, minimal-content payloads, and
 * channel fallback. */
export async function sendNotification(db: DatabaseSync, channels: NotificationChannels, input: SendNotificationInput): Promise<{ sent: boolean; reason: string }> {
  const guardian = getGuardian(db, input.guardianId);
  if (!guardian) return { sent: false, reason: "guardian_not_found" };

  if (input.childId) {
    const link = getLink(db, input.guardianId, input.childId);
    if (!link || link.status !== "active" || link.custodyRestricted || !link.canReceiveNotifications) {
      return { sent: false, reason: "not_authorized" };
    }
  }

  const decision = decideNotification(db, guardian, input.childId, input.kind);
  if (!decision.shouldSend) return { sent: false, reason: decision.reason };

  const locale: Locale = guardian.preferredLocale;
  const titleText = t(locale, input.titleKey, input.bodyParams);
  const bodyText = ""; // titleKey already renders the full sentence; kept separate for channels that want title+body

  const data: Record<string, string> = {};
  if (input.bodyParams.child) data.childFirstNameOrNickname = input.bodyParams.child;
  if (input.bodyParams.stop) data.stopName = input.bodyParams.stop;
  if (input.bodyParams.minutes) data.etaMinutes = input.bodyParams.minutes;
  data.statusText = titleText;
  assertNotificationPayloadMinimal(data, `dispatcher:${input.kind}`);

  const notificationId = newId("notif");
  const createdAt = new Date().toISOString();
  insertNotification(db, {
    id: notificationId, guardianId: input.guardianId, childId: input.childId, tripId: input.tripId,
    kind: input.kind, titleKey: input.titleKey, bodyParams: input.bodyParams, channels: guardian.notificationPrefs.channels, createdAt,
  });

  const preferredOrder = guardian.notificationPrefs.channels.length > 0 ? guardian.notificationPrefs.channels : (["push", "sms"] as const);
  let delivered = false;
  for (const channelName of preferredOrder) {
    const channel = channels[channelName];
    const result = await channel.send(input.guardianId, { titleText, bodyText, data });
    insertDelivery(db, notificationId, channelName, result.status, new Date().toISOString(), result.error);
    if (result.status === "sent") {
      delivered = true;
      break; // fallback: only try the next channel if this one failed
    }
  }

  bus.emitTyped("notification", {
    id: notificationId, guardianId: input.guardianId, childId: input.childId, tripId: input.tripId, kind: input.kind,
    titleKey: input.titleKey, bodyParams: input.bodyParams, channels: guardian.notificationPrefs.channels, createdAt, deliveries: [],
  });

  return { sent: delivered, reason: delivered ? "ok" : "all_channels_failed" };
}
