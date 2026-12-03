import type { ChannelMessage, ChannelSendResult, NotificationChannel } from "./types.js";
import { getGuardian } from "../../db/repo.js";
import type { DatabaseSync } from "node:sqlite";

/**
 * SMS adapter. No real SMS gateway credentials are available in this demo,
 * so sending logs the (already minimal-content) message instead of calling
 * a provider. A real deployment plugs in an India-market provider (e.g. an
 * SMS gateway registered under TRAI/DLT rules) behind this same interface —
 * swap the body of send() for an HTTP call, keep the ChannelMessage shape.
 * Per principle 3/privacy, the body never contains coordinates (enforced
 * by dataUsePolicy.assertNotificationPayloadMinimal before this is called).
 */
export function createSmsChannel(db: DatabaseSync): NotificationChannel {
  return {
    name: "sms",
    async send(guardianId: string, message: ChannelMessage): Promise<ChannelSendResult> {
      const guardian = getGuardian(db, guardianId);
      if (!guardian) return { status: "failed", error: "guardian_not_found" };
      // eslint-disable-next-line no-console
      console.log(`[sms-adapter:mock] to=${guardian.phone.slice(0, 6)}*** text="${message.titleText}: ${message.bodyText}"`);
      return { status: "sent", error: null };
    },
  };
}
