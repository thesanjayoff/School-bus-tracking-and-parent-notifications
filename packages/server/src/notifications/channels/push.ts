import webpush from "web-push";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { listActivePushSubscriptions } from "../../db/notificationRepo.js";
import type { ChannelMessage, ChannelSendResult, NotificationChannel } from "./types.js";

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

export function loadOrCreateVapidKeys(dataDir: string): VapidKeys {
  const file = path.join(dataDir, "vapid-keys.json");
  if (existsSync(file)) {
    return JSON.parse(readFileSync(file, "utf-8"));
  }
  const keys = webpush.generateVAPIDKeys();
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(file, JSON.stringify(keys, null, 2));
  return keys;
}

export function createPushChannel(db: DatabaseSync, vapidKeys: VapidKeys, contactEmail: string): NotificationChannel {
  webpush.setVapidDetails(`mailto:${contactEmail}`, vapidKeys.publicKey, vapidKeys.privateKey);

  return {
    name: "push",
    async send(guardianId: string, message: ChannelMessage): Promise<ChannelSendResult> {
      const subs = listActivePushSubscriptions(db, guardianId);
      if (subs.length === 0) return { status: "failed", error: "no_push_subscription" };
      let anySent = false;
      let lastError: string | null = null;
      for (const sub of subs) {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: sub.keys },
            JSON.stringify({ title: message.titleText, body: message.bodyText, data: message.data }),
          );
          anySent = true;
        } catch (err: any) {
          lastError = String(err?.message ?? err);
        }
      }
      return anySent ? { status: "sent", error: null } : { status: "failed", error: lastError };
    },
  };
}
