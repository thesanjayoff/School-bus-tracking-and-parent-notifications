import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import type { NotificationChannels } from "../notifications/dispatcher.js";
import { assertGuardianCanAccessChild, ForbiddenError } from "../auth/rbac.js";
import { getChild, getGuardian, listLinksForGuardian, getRouteWithStops, getBus } from "../db/repo.js";
import { listTripsForChildOnDate, isMarkedAbsent, markAbsence, getTrip } from "../db/tripRepo.js";
import { listBoardingEventsForChild } from "../db/boardingRepo.js";
import { listNotificationsForGuardian, insertPushSubscription } from "../db/notificationRepo.js";
import { computeEta } from "../eta/etaEngine.js";
import { describeFieldPolicies } from "@pallivandi/shared";
import { newId } from "../db/connection.js";
import { writeAudit } from "../db/auditRepo.js";
import type { AuthedRequest } from "./context.js";
import { sendError } from "./context.js";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function createParentRouter(db: DatabaseSync, _channels: NotificationChannels): Router {
  const router = Router();

  router.get("/children", (req: AuthedRequest, res) => {
    const guardianId = req.session!.subjectId;
    const links = listLinksForGuardian(db, guardianId).filter((l) => l.status === "active" && !l.custodyRestricted);
    const serviceDate = todayIso();

    const result = links.map((link) => {
      const child = getChild(db, link.childId);
      if (!child) return null;
      const bus = getBus(db, child.assignedBusId);
      const trips = listTripsForChildOnDate(db, child.assignedBusId, serviceDate);
      const route = getRouteWithStops(db, trips[0]?.routeId ?? "");
      const stop = route?.stops.find((s) => s.id === child.assignedStopId) ?? null;

      const tripsOut = trips.map((trip) => {
        const absent = isMarkedAbsent(db, trip.id, child.id);
        let eta = null;
        if (!absent && stop && trip.status !== "completed" && trip.status !== "cancelled" && route) {
          eta = computeEta(db, route, trip, stop);
        }
        return { tripId: trip.id, shift: trip.shift, status: trip.status, absentMarked: absent, eta };
      });

      return {
        childId: child.id,
        firstNameOrNickname: child.firstNameOrNickname,
        className: child.className,
        busLabel: bus?.label ?? null,
        stopName: stop?.name ?? null,
        trips: tripsOut,
      };
    }).filter(Boolean);

    res.json({ children: result });
  });

  router.get("/children/:childId/history", (req: AuthedRequest, res) => {
    try {
      assertGuardianCanAccessChild(db, req.session!.subjectId, req.params.childId!);
    } catch (err) {
      if (err instanceof ForbiddenError) return sendError(res, 403, "forbidden");
      throw err;
    }
    const events = listBoardingEventsForChild(db, req.params.childId!, 100);
    res.json({ events });
  });

  router.post("/children/:childId/absence", (req: AuthedRequest, res) => {
    const childId = req.params.childId!;
    try {
      assertGuardianCanAccessChild(db, req.session!.subjectId, childId);
    } catch (err) {
      if (err instanceof ForbiddenError) return sendError(res, 403, "forbidden");
      throw err;
    }
    const { tripId } = req.body ?? {};
    const trip = getTrip(db, tripId);
    if (!trip) return sendError(res, 404, "trip_not_found");
    if (trip.status !== "not_started") return sendError(res, 409, "cutoff_passed", "The trip has already started.");
    markAbsence(db, tripId, childId, req.session!.subjectId, new Date().toISOString());
    res.json({ ok: true });
  });

  router.get("/notifications", (req: AuthedRequest, res) => {
    res.json({ notifications: listNotificationsForGuardian(db, req.session!.subjectId, 100) });
  });

  router.put("/notification-prefs", (req: AuthedRequest, res) => {
    const guardian = getGuardian(db, req.session!.subjectId);
    if (!guardian) return sendError(res, 404, "not_found");
    const prefs = { ...guardian.notificationPrefs, ...req.body };
    db.prepare(`UPDATE guardians SET notification_prefs_json = ? WHERE id = ?`).run(JSON.stringify(prefs), guardian.id);
    res.json({ ok: true, notificationPrefs: prefs });
  });

  router.post("/push-subscription", (req: AuthedRequest, res) => {
    const { endpoint, keys } = req.body ?? {};
    if (!endpoint || !keys) return sendError(res, 400, "bad_request");
    insertPushSubscription(db, newId("push"), req.session!.subjectId, endpoint, JSON.stringify(keys), new Date().toISOString());
    res.json({ ok: true });
  });

  router.get("/privacy", (_req, res) => {
    res.json({ fieldPolicies: describeFieldPolicies() });
  });

  router.post("/data-deletion-request", (req: AuthedRequest, res) => {
    // Logged for the school's data-protection officer to action under the
    // retention/dataExport.ts tooling, rather than an instant self-service
    // purge — a child's boarding/sweep history may still be load-bearing
    // for other children's safety record-keeping on the same trip.
    writeAudit(db, { actorType: "guardian", actorId: req.session!.subjectId, action: "request_deletion", resourceType: "guardian", resourceId: req.session!.subjectId, schoolId: req.session!.schoolId, detail: {} });
    res.json({ ok: true });
  });

  router.get("/data-export", (req: AuthedRequest, res) => {
    writeAudit(db, { actorType: "guardian", actorId: req.session!.subjectId, action: "export_data", resourceType: "guardian", resourceId: req.session!.subjectId, schoolId: req.session!.schoolId, detail: {} });
    const guardian = getGuardian(db, req.session!.subjectId);
    res.json({ guardian, links: listLinksForGuardian(db, req.session!.subjectId) });
  });

  return router;
}
