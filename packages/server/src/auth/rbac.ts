import type { DatabaseSync } from "node:sqlite";
import type { Role, Session } from "@pallivandi/shared";
import { getLink } from "../db/repo.js";
import { getTrip } from "../db/tripRepo.js";

export class ForbiddenError extends Error {}

/**
 * Every data-access path for a specific child MUST go through this check.
 * It is the one function that stands between "I know a child's ID" and
 * "I can see their data" — the IDOR test suite calls this directly and via
 * the API with other guardians' IDs substituted in.
 */
export function assertGuardianCanAccessChild(db: DatabaseSync, guardianId: string, childId: string): void {
  const link = getLink(db, guardianId, childId);
  if (!link || link.status !== "active" || link.custodyRestricted) {
    // Deliberately the same error for "no link", "revoked" and "custody restricted" —
    // a restricted guardian must see no distinguishing signal (principle 4).
    throw new ForbiddenError("Not authorized for this child.");
  }
}

export function assertRole(session: Session, allowed: Role[]): void {
  if (!allowed.includes(session.role)) {
    throw new ForbiddenError(`Role ${session.role} is not permitted for this action.`);
  }
}

export function assertSameSchool(session: Session, schoolId: string): void {
  if (session.schoolId !== schoolId) {
    throw new ForbiddenError("Resource belongs to a different school.");
  }
}

/** Prevents a driver/attendant from acting on a trip that isn't theirs
 * (including a trip at a different school) just by guessing a trip ID. */
export function assertStaffAssignedToTrip(db: DatabaseSync, session: Session, tripId: string): void {
  const trip = getTrip(db, tripId);
  if (!trip) throw new ForbiddenError("Trip not found.");
  if (trip.schoolId !== session.schoolId) throw new ForbiddenError("Trip belongs to a different school.");
  if (session.role === "driver" && trip.driverId !== session.subjectId && trip.substituteDriverId !== session.subjectId) {
    throw new ForbiddenError("Not the assigned driver for this trip.");
  }
  if (session.role === "attendant" && trip.attendantId !== session.subjectId) {
    throw new ForbiddenError("Not the assigned attendant for this trip.");
  }
}

const STAFF_ROLES: Role[] = ["admin", "transport_manager", "attendant_lead", "read_only"];
const WRITE_ROLES: Role[] = ["admin", "transport_manager", "attendant_lead"];

export function assertStaffRead(session: Session): void {
  assertRole(session, STAFF_ROLES);
}

export function assertStaffWrite(session: Session): void {
  assertRole(session, WRITE_ROLES);
}
