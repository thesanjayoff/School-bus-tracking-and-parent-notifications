import type { DatabaseSync } from "node:sqlite";
import { getChild, getGuardian, listLinksForChild, listLinksForGuardian, revokeLink } from "../db/repo.js";
import { listBoardingEventsForChild } from "../db/boardingRepo.js";
import { listNotificationsForGuardian, revokeAllPushSubscriptionsForGuardian } from "../db/notificationRepo.js";
import { revokeAllSessions } from "../auth/session.js";
import { writeAudit } from "../db/auditRepo.js";

export class NotFoundError extends Error {}

/** Per-child export: boarding/drop-off history and which guardians currently
 * have access. Deliberately contains no location history — children's data
 * never includes location at all (principle 1), so there is nothing to export there. */
export function exportChildData(db: DatabaseSync, childId: string, requestedBy: string) {
  const child = getChild(db, childId);
  if (!child) throw new NotFoundError("Child not found");
  const links = listLinksForChild(db, childId);
  const boardingEvents = listBoardingEventsForChild(db, childId, 1000);

  writeAudit(db, { actorType: "staff", actorId: requestedBy, action: "export_data", resourceType: "child", resourceId: childId, schoolId: child.schoolId, detail: {} });

  return {
    child,
    guardianLinks: links.map((l) => ({ guardianId: l.guardianId, status: l.status, isPrimary: l.isPrimary, custodyRestricted: l.custodyRestricted })),
    boardingEvents,
  };
}

export function exportGuardianData(db: DatabaseSync, guardianId: string, requestedBy: string) {
  const guardian = getGuardian(db, guardianId);
  if (!guardian) throw new NotFoundError("Guardian not found");
  const links = listLinksForGuardian(db, guardianId);
  const notifications = listNotificationsForGuardian(db, guardianId, 500);

  writeAudit(db, { actorType: "staff", actorId: requestedBy, action: "export_data", resourceType: "guardian", resourceId: guardianId, schoolId: guardian.schoolId, detail: {} });

  return { guardian, links, notifications };
}

/** Soft-deletes the child record (hidden from every listing immediately)
 * and revokes every guardian's access to it. Historical boarding events
 * are kept, unlinked from guardian view via the revoked links, until the
 * school's normal retention window purges them — a full hard delete of
 * operational trip history on request is a bigger irreversible step this
 * demo intentionally does not take; see README's known limitations. */
export function deleteChildData(db: DatabaseSync, childId: string, actorId: string): void {
  const child = getChild(db, childId);
  if (!child) throw new NotFoundError("Child not found");
  db.prepare(`UPDATE children SET deleted_at = ? WHERE id = ?`).run(new Date().toISOString(), childId);
  for (const link of listLinksForChild(db, childId)) {
    revokeLink(db, link.id, new Date().toISOString());
  }
  writeAudit(db, { actorType: "staff", actorId, action: "delete_data", resourceType: "child", resourceId: childId, schoolId: child.schoolId, detail: {} });
}

export function deleteGuardianData(db: DatabaseSync, guardianId: string, actorId: string): void {
  const guardian = getGuardian(db, guardianId);
  if (!guardian) throw new NotFoundError("Guardian not found");
  db.prepare(`UPDATE guardians SET deleted_at = ? WHERE id = ?`).run(new Date().toISOString(), guardianId);
  for (const link of listLinksForGuardian(db, guardianId)) {
    revokeLink(db, link.id, new Date().toISOString());
  }
  revokeAllSessions(db, guardianId);
  revokeAllPushSubscriptionsForGuardian(db, guardianId, new Date().toISOString());
  writeAudit(db, { actorType: "staff", actorId, action: "delete_data", resourceType: "guardian", resourceId: guardianId, schoolId: guardian.schoolId, detail: {} });
}
