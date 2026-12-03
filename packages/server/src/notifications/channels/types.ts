export interface ChannelMessage {
  titleText: string;
  bodyText: string;
  /** Only fields from dataUsePolicy's NOTIFICATION_MINIMAL_FIELDS allowlist. */
  data: Record<string, string>;
}

export interface ChannelSendResult {
  status: "sent" | "failed";
  error: string | null;
}

export interface NotificationChannel {
  name: "push" | "sms" | "whatsapp";
  send(guardianId: string, message: ChannelMessage): Promise<ChannelSendResult>;
}
