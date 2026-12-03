import type { DatabaseSync } from "node:sqlite";
import type { Guardian, NotificationKind } from "@pallivandi/shared";
import { DEFAULT_QUIET_HOURS } from "@pallivandi/shared";
import { hasRecentNotification } from "../db/notificationRepo.js";

/** Kinds that are safety/exception-critical and must never be suppressed by
 * quiet hours or grouping — everything else can wait. */
const CRITICAL_KINDS: NotificationKind[] = ["exception", "breakdown"];

const GROUPING_WINDOW_MS: Record<NotificationKind, number> = {
  arrival_lead: 5 * 60_000,
  arriving_now: 2 * 60_000,
  delay: 15 * 60_000,
  route_change: 0,
  breakdown: 0,
  early_arrival: 10 * 60_000,
  bus_left_stop: 5 * 60_000,
  boarded: 0,
  dropped_off: 0,
  exception: 0,
};

export function isWithinQuietHours(guardian: Guardian, at: Date): boolean {
  const hours = guardian.notificationPrefs.quietHoursOverride ?? DEFAULT_QUIET_HOURS;
  const h = at.getHours();
  if (hours.startHour > hours.endHour) {
    // wraps midnight, e.g. 21 -> 6
    return h >= hours.startHour || h < hours.endHour;
  }
  return h >= hours.startHour && h < hours.endHour;
}

export interface NotificationDecision {
  shouldSend: boolean;
  reason: "ok" | "quiet_hours" | "duplicate_grouping" | "guardian_disabled" | "custody_restricted";
}

/**
 * Centralizes the anti-spam and quiet-hours rules so every call site (ETA
 * triggers, boarding events, exceptions) gets the same behavior. Critical
 * kinds (exceptions, breakdowns) always bypass quiet hours and grouping —
 * a sleeping parent still needs to know their child wasn't seen boarding.
 */
export function decideNotification(db: DatabaseSync, guardian: Guardian, childId: string | null, kind: NotificationKind, now = new Date()): NotificationDecision {
  if (kind === "delay" && !guardian.notificationPrefs.delayAlerts) return { shouldSend: false, reason: "guardian_disabled" };
  if (kind === "boarded" && !guardian.notificationPrefs.boardingAlerts) return { shouldSend: false, reason: "guardian_disabled" };
  if (kind === "dropped_off" && !guardian.notificationPrefs.dropoffAlerts) return { shouldSend: false, reason: "guardian_disabled" };

  const isCritical = CRITICAL_KINDS.includes(kind);
  if (!isCritical && isWithinQuietHours(guardian, now)) {
    return { shouldSend: false, reason: "quiet_hours" };
  }

  const window = GROUPING_WINDOW_MS[kind] ?? 0;
  if (window > 0) {
    const sinceIso = new Date(now.getTime() - window).toISOString();
    if (hasRecentNotification(db, guardian.id, childId, kind, sinceIso)) {
      return { shouldSend: false, reason: "duplicate_grouping" };
    }
  }

  return { shouldSend: true, reason: "ok" };
}
