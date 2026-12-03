import type { ChannelMessage, ChannelSendResult, NotificationChannel } from "./types.js";
import { getGuardian } from "../../db/repo.js";
import type { DatabaseSync } from "node:sqlite";

/**
 * WhatsApp adapter. Same situation as sms.ts: no WhatsApp Business API
 * credentials are available here, so this logs instead of calling Meta's
 * API. A real deployment needs an approved message template and a
 * registered WhatsApp Business number; plug that call in behind send().
 */
export function createWhatsappChannel(db: DatabaseSync): NotificationChannel {
  return {
    name: "whatsapp",
    async send(guardianId: string, message: ChannelMessage): Promise<ChannelSendResult> {
      const guardian = getGuardian(db, guardianId);
      if (!guardian) return { status: "failed", error: "guardian_not_found" };
      // eslint-disable-next-line no-console
      console.log(`[whatsapp-adapter:mock] to=${guardian.phone.slice(0, 6)}*** text="${message.titleText}: ${message.bodyText}"`);
      return { status: "sent", error: null };
    },
  };
}
