import type { DatabaseSync } from "node:sqlite";
import type { BoardingEvent, SafetyException, SweepRecord, FleetSafetyEvent } from "@pallivandi/shared";

export function insertBoardingEvent(db: DatabaseSync, e: BoardingEvent, clientEventId: string | null = null): { inserted: boolean } {
  try {
    db.prepare(
      `INSERT INTO boarding_events (id, trip_id, child_id, type, stop_id, recorded_at, recorded_by, method, corrected_from_event_id, correction_reason, picked_up_by_authorized_person_id, synced_from_offline, client_event_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      e.id, e.tripId, e.childId, e.type, e.stopId, e.recordedAt, e.recordedBy, e.method, e.correctedFromEventId,
      e.correctionReason, e.pickedUpByAuthorizedPersonId, e.syncedFromOffline ? 1 : 0, clientEventId,
    );
    return { inserted: true };
  } catch (err: any) {
    if (String(err?.message ?? "").includes("UNIQUE")) return { inserted: false }; // de-duped offline-sync retry
    throw err;
  }
}

function rowToBoardingEvent(r: any): BoardingEvent {
  return {
    id: r.id, tripId: r.trip_id, childId: r.child_id, type: r.type, stopId: r.stop_id, recordedAt: r.recorded_at,
    recordedBy: r.recorded_by, method: r.method, correctedFromEventId: r.corrected_from_event_id,
    correctionReason: r.correction_reason, pickedUpByAuthorizedPersonId: r.picked_up_by_authorized_person_id,
    syncedFromOffline: !!r.synced_from_offline,
  };
}

export function listBoardingEventsForTrip(db: DatabaseSync, tripId: string): BoardingEvent[] {
  const rows = db.prepare(`SELECT * FROM boarding_events WHERE trip_id = ? ORDER BY recorded_at ASC`).all(tripId) as any[];
  return rows.map(rowToBoardingEvent);
}

export function listBoardingEventsForChild(db: DatabaseSync, childId: string, limit = 200): BoardingEvent[] {
  const rows = db.prepare(`SELECT * FROM boarding_events WHERE child_id = ? ORDER BY recorded_at DESC LIMIT ?`).all(childId, limit) as any[];
  return rows.map(rowToBoardingEvent);
}

export function insertCorrection(db: DatabaseSync, original: BoardingEvent, correctedEvent: BoardingEvent): void {
  insertBoardingEvent(db, correctedEvent);
}

export function insertSafetyException(db: DatabaseSync, e: SafetyException): void {
  db.prepare(
    `INSERT INTO safety_exceptions (id, trip_id, child_id, type, detected_at, resolved_at, resolved_by, escalated_to_admin_at, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(e.id, e.tripId, e.childId, e.type, e.detectedAt, e.resolvedAt, e.resolvedBy, e.escalatedToAdminAt, e.notes);
}

function rowToException(r: any): SafetyException {
  return {
    id: r.id, tripId: r.trip_id, childId: r.child_id, type: r.type, detectedAt: r.detected_at, resolvedAt: r.resolved_at,
    resolvedBy: r.resolved_by, escalatedToAdminAt: r.escalated_to_admin_at, notes: r.notes,
  };
}

export function listOpenExceptions(db: DatabaseSync, schoolId: string): (SafetyException & { tripId: string })[] {
  const rows = db.prepare(
    `SELECT se.* FROM safety_exceptions se JOIN trips t ON t.id = se.trip_id WHERE t.school_id = ? AND se.resolved_at IS NULL ORDER BY se.detected_at ASC`,
  ).all(schoolId) as any[];
  return rows.map(rowToException);
}

export function listExceptionsForTrip(db: DatabaseSync, tripId: string): SafetyException[] {
  const rows = db.prepare(`SELECT * FROM safety_exceptions WHERE trip_id = ?`).all(tripId) as any[];
  return rows.map(rowToException);
}

export function resolveException(db: DatabaseSync, id: string, resolvedBy: string, atIso: string, notes: string | null): void {
  db.prepare(`UPDATE safety_exceptions SET resolved_at = ?, resolved_by = ?, notes = ? WHERE id = ?`).run(atIso, resolvedBy, notes, id);
}

export function escalateException(db: DatabaseSync, id: string, atIso: string): void {
  db.prepare(`UPDATE safety_exceptions SET escalated_to_admin_at = ? WHERE id = ?`).run(atIso, id);
}

export function insertSweepRecord(db: DatabaseSync, s: SweepRecord): void {
  db.prepare(
    `INSERT INTO sweep_records (id, trip_id, performed_by, performed_at, aisle_walked, seats_checked, luggage_rack_checked, bus_empty_confirmed, boarded_count, dropped_off_count, count_mismatch)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    s.id, s.tripId, s.performedBy, s.performedAt, s.aisleWalked ? 1 : 0, s.seatsChecked ? 1 : 0, s.luggageRackChecked ? 1 : 0,
    s.busEmptyConfirmed ? 1 : 0, s.boardedCount, s.droppedOffCount, s.countMismatch ? 1 : 0,
  );
}

export function listSweepRecordsForTrip(db: DatabaseSync, tripId: string): SweepRecord[] {
  const rows = db.prepare(`SELECT * FROM sweep_records WHERE trip_id = ?`).all(tripId) as any[];
  return rows.map((r) => ({
    id: r.id, tripId: r.trip_id, performedBy: r.performed_by, performedAt: r.performed_at, aisleWalked: !!r.aisle_walked,
    seatsChecked: !!r.seats_checked, luggageRackChecked: !!r.luggage_rack_checked, busEmptyConfirmed: !!r.bus_empty_confirmed,
    boardedCount: r.boarded_count, droppedOffCount: r.dropped_off_count, countMismatch: !!r.count_mismatch,
  }));
}

export function insertFleetSafetyEvent(db: DatabaseSync, e: FleetSafetyEvent): void {
  db.prepare(
    `INSERT INTO fleet_safety_events (id, trip_id, bus_id, type, occurred_at, lat, lng, detail_json, acknowledged_by, acknowledged_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(e.id, e.tripId, e.busId, e.type, e.occurredAt, e.lat, e.lng, JSON.stringify(e.detail), e.acknowledgedBy, e.acknowledgedAt);
}

export function listFleetSafetyEventsForSchool(db: DatabaseSync, schoolId: string, limit = 500): FleetSafetyEvent[] {
  const rows = db.prepare(
    `SELECT fse.* FROM fleet_safety_events fse JOIN trips t ON t.id = fse.trip_id WHERE t.school_id = ? ORDER BY fse.occurred_at DESC LIMIT ?`,
  ).all(schoolId, limit) as any[];
  return rows.map((r) => ({
    id: r.id, tripId: r.trip_id, busId: r.bus_id, type: r.type, occurredAt: r.occurred_at, lat: r.lat, lng: r.lng,
    detail: JSON.parse(r.detail_json), acknowledgedBy: r.acknowledged_by, acknowledgedAt: r.acknowledged_at,
  }));
}
