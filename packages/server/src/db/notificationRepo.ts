import type { DatabaseSync } from "node:sqlite";
import type { NotificationRecord, NotificationKind } from "@pallivandi/shared";

export function insertNotification(db: DatabaseSync, n: Omit<NotificationRecord, "deliveries">): void {
  db.prepare(
    `INSERT INTO notifications (id, guardian_id, child_id, trip_id, kind, title_key, body_params_json, channels_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(n.id, n.guardianId, n.childId, n.tripId, n.kind, n.titleKey, JSON.stringify(n.bodyParams), JSON.stringify(n.channels), n.createdAt);
}

export function insertDelivery(db: DatabaseSync, notificationId: string, channel: string, status: string, attemptedAtIso: string, error: string | null): void {
  db.prepare(`INSERT INTO notification_deliveries (notification_id, channel, status, attempted_at, error) VALUES (?, ?, ?, ?, ?)`).run(
    notificationId, channel, status, attemptedAtIso, error,
  );
}

export function listNotificationsForGuardian(db: DatabaseSync, guardianId: string, limit = 100): NotificationRecord[] {
  const rows = db.prepare(`SELECT * FROM notifications WHERE guardian_id = ? ORDER BY created_at DESC LIMIT ?`).all(guardianId, limit) as any[];
  return rows.map((r) => ({
    id: r.id, guardianId: r.guardian_id, childId: r.child_id, tripId: r.trip_id, kind: r.kind as NotificationKind,
    titleKey: r.title_key, bodyParams: JSON.parse(r.body_params_json), channels: JSON.parse(r.channels_json), createdAt: r.created_at,
    deliveries: listDeliveries(db, r.id),
  }));
}

export function listDeliveries(db: DatabaseSync, notificationId: string) {
  const rows = db.prepare(`SELECT * FROM notification_deliveries WHERE notification_id = ?`).all(notificationId) as any[];
  return rows.map((r) => ({ channel: r.channel, status: r.status, attemptedAt: r.attempted_at, error: r.error }));
}

/** Used for notification-spam-prevention: has a notification of this kind
 * for this guardian+child been sent within the grouping window? */
export function hasRecentNotification(db: DatabaseSync, guardianId: string, childId: string | null, kind: string, sinceIso: string): boolean {
  const row = db.prepare(
    `SELECT 1 FROM notifications WHERE guardian_id = ? AND (child_id = ? OR (? IS NULL AND child_id IS NULL)) AND kind = ? AND created_at >= ? LIMIT 1`,
  ).get(guardianId, childId, childId, kind, sinceIso);
  return !!row;
}

export function insertPushSubscription(db: DatabaseSync, id: string, guardianId: string, endpoint: string, keysJson: string, createdAtIso: string): void {
  db.prepare(`INSERT OR REPLACE INTO push_subscriptions (id, guardian_id, endpoint, keys_json, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)`).run(
    id, guardianId, endpoint, keysJson, createdAtIso,
  );
}

export function listActivePushSubscriptions(db: DatabaseSync, guardianId: string) {
  const rows = db.prepare(`SELECT * FROM push_subscriptions WHERE guardian_id = ? AND revoked_at IS NULL`).all(guardianId) as any[];
  return rows.map((r) => ({ id: r.id, endpoint: r.endpoint, keys: JSON.parse(r.keys_json) }));
}

export function revokeAllPushSubscriptionsForGuardian(db: DatabaseSync, guardianId: string, atIso: string): void {
  db.prepare(`UPDATE push_subscriptions SET revoked_at = ? WHERE guardian_id = ? AND revoked_at IS NULL`).run(atIso, guardianId);
}
