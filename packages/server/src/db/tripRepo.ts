import type { DatabaseSync } from "node:sqlite";
import type { Trip, TripShift, TripStatus } from "@pallivandi/shared";

export function insertTrip(db: DatabaseSync, t: Trip): void {
  db.prepare(
    `INSERT OR REPLACE INTO trips (id, school_id, route_id, bus_id, driver_id, attendant_id, shift, service_date, status, started_at, completed_at, cancelled_reason, substitute_bus_id, substitute_driver_id, current_stop_sequence, sweep_completed_at, sweep_completed_by, incident_flagged, incident_reason, incident_review_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    t.id, t.schoolId, t.routeId, t.busId, t.driverId, t.attendantId, t.shift, t.serviceDate, t.status, t.startedAt, t.completedAt,
    t.cancelledReason, t.substituteBusId, t.substituteDriverId, t.currentStopSequence, t.sweepCompletedAt, t.sweepCompletedBy,
    t.incidentFlagged ? 1 : 0, t.incidentReason, t.incidentReviewDate,
  );
}

function rowToTrip(r: any): Trip {
  return {
    id: r.id, schoolId: r.school_id, routeId: r.route_id, busId: r.bus_id, driverId: r.driver_id, attendantId: r.attendant_id,
    shift: r.shift, serviceDate: r.service_date, status: r.status, startedAt: r.started_at, completedAt: r.completed_at,
    cancelledReason: r.cancelled_reason, substituteBusId: r.substitute_bus_id, substituteDriverId: r.substitute_driver_id,
    currentStopSequence: r.current_stop_sequence, sweepCompletedAt: r.sweep_completed_at, sweepCompletedBy: r.sweep_completed_by,
    incidentFlagged: !!r.incident_flagged, incidentReason: r.incident_reason, incidentReviewDate: r.incident_review_date,
  };
}

export function getTrip(db: DatabaseSync, id: string): Trip | null {
  const r = db.prepare(`SELECT * FROM trips WHERE id = ?`).get(id) as any;
  return r ? rowToTrip(r) : null;
}

export function getTripByRouteShiftDate(db: DatabaseSync, routeId: string, shift: TripShift, serviceDate: string): Trip | null {
  const r = db.prepare(`SELECT * FROM trips WHERE route_id = ? AND shift = ? AND service_date = ?`).get(routeId, shift, serviceDate) as any;
  return r ? rowToTrip(r) : null;
}

export function listTripsForSchoolAndDate(db: DatabaseSync, schoolId: string, serviceDate: string): Trip[] {
  const rows = db.prepare(`SELECT * FROM trips WHERE school_id = ? AND service_date = ?`).all(schoolId, serviceDate) as any[];
  return rows.map(rowToTrip);
}

export function listActiveTripsForBus(db: DatabaseSync, busId: string): Trip[] {
  const rows = db.prepare(`SELECT * FROM trips WHERE bus_id = ? AND status IN ('en_route','at_stop')`).all(busId) as any[];
  return rows.map(rowToTrip);
}

export function listTripsForChildOnDate(db: DatabaseSync, busId: string, serviceDate: string): Trip[] {
  const rows = db.prepare(`SELECT * FROM trips WHERE bus_id = ? AND service_date = ?`).all(busId, serviceDate) as any[];
  return rows.map(rowToTrip);
}

export function updateTripStatus(db: DatabaseSync, tripId: string, status: TripStatus, patch: Partial<{ startedAt: string | null; completedAt: string | null; cancelledReason: string | null; currentStopSequence: number | null }> = {}): void {
  const existing = getTrip(db, tripId);
  if (!existing) throw new Error(`Trip not found: ${tripId}`);
  const merged: Trip = { ...existing, status, ...patch } as Trip;
  insertTrip(db, merged);
}

export function setTripSubstitute(db: DatabaseSync, tripId: string, substituteBusId: string | null, substituteDriverId: string | null): void {
  db.prepare(`UPDATE trips SET substitute_bus_id = ?, substitute_driver_id = ? WHERE id = ?`).run(substituteBusId, substituteDriverId, tripId);
}

export function setTripSweepCompleted(db: DatabaseSync, tripId: string, byId: string, atIso: string): void {
  db.prepare(`UPDATE trips SET sweep_completed_at = ?, sweep_completed_by = ? WHERE id = ?`).run(atIso, byId, tripId);
}

export function flagTripIncident(db: DatabaseSync, tripId: string, reason: string, reviewDateIso: string): void {
  db.prepare(`UPDATE trips SET incident_flagged = 1, incident_reason = ?, incident_review_date = ? WHERE id = ?`).run(reason, reviewDateIso, tripId);
}

export function markAbsence(db: DatabaseSync, tripId: string, childId: string, guardianId: string, atIso: string): void {
  db.prepare(`INSERT OR REPLACE INTO trip_absences (trip_id, child_id, marked_by_guardian_id, marked_at) VALUES (?, ?, ?, ?)`).run(tripId, childId, guardianId, atIso);
}

export function isMarkedAbsent(db: DatabaseSync, tripId: string, childId: string): boolean {
  return !!db.prepare(`SELECT 1 FROM trip_absences WHERE trip_id = ? AND child_id = ?`).get(tripId, childId);
}

export function listAbsencesForTrip(db: DatabaseSync, tripId: string): string[] {
  const rows = db.prepare(`SELECT child_id FROM trip_absences WHERE trip_id = ?`).all(tripId) as any[];
  return rows.map((r) => r.child_id);
}
