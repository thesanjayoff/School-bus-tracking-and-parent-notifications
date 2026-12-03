import type { DatabaseSync } from "node:sqlite";
import { loadOrCreateVapidKeys, createPushChannel } from "./channels/push.js";
import { createSmsChannel } from "./channels/sms.js";
import { createWhatsappChannel } from "./channels/whatsapp.js";
import type { NotificationChannels } from "./dispatcher.js";

export function createChannelRegistry(db: DatabaseSync, dataDir: string): { channels: NotificationChannels; vapidPublicKey: string } {
  const vapidKeys = loadOrCreateVapidKeys(dataDir);
  const channels: NotificationChannels = {
    push: createPushChannel(db, vapidKeys, "demo@pallivandi.example"),
    sms: createSmsChannel(db),
    whatsapp: createWhatsappChannel(db),
  };
  return { channels, vapidPublicKey: vapidKeys.publicKey };
}
