import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { assertStaffRead, assertStaffWrite } from "../auth/rbac.js";
import {
  listBuses, listRoutes, getBus, getDevice, listChildrenForSchool, listLinksForChild, insertGuardianChildLink,
  revokeLink, insertChild, getSchool,
} from "../db/repo.js";
import { listTripsForSchoolAndDate, getTrip } from "../db/tripRepo.js";
import { getLatestPositionForBus } from "../db/positionRepo.js";
import { listOpenExceptions, resolveException, listFleetSafetyEventsForSchool } from "../db/boardingRepo.js";
import { listAuditLog } from "../db/auditRepo.js";
import { listRetentionRuns } from "../db/auditRepo.js";
import { runRetentionJobs } from "../retention/retentionJobs.js";
import { computeSchoolCompliance } from "../safety/compliance.js";
import { planRoutes, compareToCurrent, type PlanningStop, type PlanningBus } from "../routePlanning/vrpHeuristic.js";
import { newId } from "../db/connection.js";
import { writeAudit } from "../db/auditRepo.js";
import { runSimulatedTrip, isSimulationRunning } from "../simulatorRunner.js";
import type { AuthedRequest } from "./context.js";
import { sendError } from "./context.js";

function requireStaffRead(req: AuthedRequest, res: any): boolean {
  try {
    assertStaffRead(req.session!);
    return true;
  } catch {
    sendError(res, 403, "forbidden");
    return false;
  }
}
function requireStaffWrite(req: AuthedRequest, res: any): boolean {
  try {
    assertStaffWrite(req.session!);
    return true;
  } catch {
    sendError(res, 403, "forbidden");
    return false;
  }
}

export function createAdminRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get("/fleet", (req: AuthedRequest, res) => {
    if (!requireStaffRead(req, res)) return;
    const schoolId = req.session!.schoolId;
    const today = new Date().toISOString().slice(0, 10);
    const trips = listTripsForSchoolAndDate(db, schoolId, today);
    const buses = listBuses(db, schoolId).map((bus) => {
      const device = bus.deviceId ? getDevice(db, bus.deviceId) : null;
      const position = getLatestPositionForBus(db, bus.id);
      const busTrips = trips.filter((t) => t.busId === bus.id);
      const activeTrip = busTrips.find((t) => t.status === "en_route" || t.status === "at_stop") ?? null;
      return { bus, device, position, activeTrip, todayTrips: busTrips };
    });
    res.json({ buses });
  });

  router.get("/routes", (req: AuthedRequest, res) => {
    if (!requireStaffRead(req, res)) return;
    res.json({ routes: listRoutes(db, req.session!.schoolId) });
  });

  router.get("/children", (req: AuthedRequest, res) => {
    if (!requireStaffRead(req, res)) return;
    const children = listChildrenForSchool(db, req.session!.schoolId);
    const withLinks = children.map((c) => ({ child: c, guardianLinks: listLinksForChild(db, c.id) }));
    writeAudit(db, { actorType: "staff", actorId: req.session!.subjectId, action: "view_children_list", resourceType: "school", resourceId: req.session!.schoolId, schoolId: req.session!.schoolId, detail: { count: children.length } });
    res.json({ children: withLinks });
  });

  router.post("/children/import", (req: AuthedRequest, res) => {
    if (!requireStaffWrite(req, res)) return;
    const csvText: string = req.body?.csv ?? "";
    const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return sendError(res, 400, "empty_csv");
    const header = lines[0]!.split(",").map((h) => h.trim());
    const required = ["schoolStudentId", "firstNameOrNickname", "className", "assignedStopId", "assignedBusId"];
    const missing = required.filter((r) => !header.includes(r));
    if (missing.length > 0) return sendError(res, 400, "missing_columns", missing.join(", "));

    const errors: { line: number; error: string }[] = [];
    let imported = 0;
    for (let i = 1; i < lines.length; i++) {
      const cells = lines[i]!.split(",").map((c) => c.trim());
      const row: Record<string, string> = {};
      header.forEach((h, idx) => (row[h] = cells[idx] ?? ""));
      if (!row.schoolStudentId || !row.firstNameOrNickname || !row.assignedStopId || !row.assignedBusId) {
        errors.push({ line: i + 1, error: "missing required field" });
        continue;
      }
      const bus = getBus(db, row.assignedBusId!);
      if (!bus) {
        errors.push({ line: i + 1, error: `unknown bus ${row.assignedBusId}` });
        continue;
      }
      insertChild(db, {
        id: newId("child"), schoolId: req.session!.schoolId, schoolStudentId: row.schoolStudentId!,
        firstNameOrNickname: row.firstNameOrNickname!, className: row.className ?? "", assignedStopId: row.assignedStopId!,
        assignedBusId: row.assignedBusId!, qrToken: newId("qr"), rfidTag: null,
      });
      imported++;
    }
    writeAudit(db, { actorType: "staff", actorId: req.session!.subjectId, action: "import_children", resourceType: "school", resourceId: req.session!.schoolId, schoolId: req.session!.schoolId, detail: { imported, errorCount: errors.length } });
    res.json({ imported, errors });
  });

  router.post("/children/:childId/guardians", (req: AuthedRequest, res) => {
    if (!requireStaffWrite(req, res)) return;
    const { guardianId, isPrimary, custodyRestricted, canReceiveNotifications } = req.body ?? {};
    insertGuardianChildLink(db, {
      id: newId("link"), guardianId, childId: req.params.childId!, isPrimary: !!isPrimary,
      canReceiveNotifications: canReceiveNotifications !== false && !custodyRestricted, status: "active",
      custodyRestricted: !!custodyRestricted, grantedAt: new Date().toISOString(), revokedAt: null,
    });
    writeAudit(db, { actorType: "staff", actorId: req.session!.subjectId, action: "permission_change", resourceType: "child", resourceId: req.params.childId!, schoolId: req.session!.schoolId, detail: { granted: guardianId } });
    res.json({ ok: true });
  });

  router.post("/children/:childId/guardians/:linkId/revoke", (req: AuthedRequest, res) => {
    if (!requireStaffWrite(req, res)) return;
    revokeLink(db, req.params.linkId!, new Date().toISOString());
    writeAudit(db, { actorType: "staff", actorId: req.session!.subjectId, action: "permission_change", resourceType: "child", resourceId: req.params.childId!, schoolId: req.session!.schoolId, detail: { revokedLink: req.params.linkId } });
    res.json({ ok: true });
  });

  router.get("/exceptions", (req: AuthedRequest, res) => {
    if (!requireStaffRead(req, res)) return;
    res.json({ exceptions: listOpenExceptions(db, req.session!.schoolId) });
  });

  router.post("/exceptions/:id/resolve", (req: AuthedRequest, res) => {
    if (!requireStaffWrite(req, res)) return;
    resolveException(db, req.params.id!, req.session!.subjectId, new Date().toISOString(), req.body?.notes ?? null);
    res.json({ ok: true });
  });

  router.get("/safety-events", (req: AuthedRequest, res) => {
    if (!requireStaffRead(req, res)) return;
    res.json({ events: listFleetSafetyEventsForSchool(db, req.session!.schoolId) });
  });

  router.get("/compliance", (req: AuthedRequest, res) => {
    if (!requireStaffRead(req, res)) return;
    res.json({ items: computeSchoolCompliance(db, req.session!.schoolId) });
  });

  router.get("/audit-log", (req: AuthedRequest, res) => {
    if (!requireStaffRead(req, res)) return;
    res.json({ entries: listAuditLog(db, req.session!.schoolId, 300) });
  });

  router.get("/retention-runs", (req: AuthedRequest, res) => {
    if (!requireStaffRead(req, res)) return;
    res.json({ runs: listRetentionRuns(db, 100) });
  });

  router.post("/retention/run", (req: AuthedRequest, res) => {
    if (!requireStaffWrite(req, res)) return;
    res.json({ summary: runRetentionJobs(db) });
  });

  router.post("/simulator/run-trip/:tripId", (req: AuthedRequest, res) => {
    if (!requireStaffWrite(req, res)) return;
    const tripId = req.params.tripId!;
    const trip = getTrip(db, tripId);
    if (!trip || trip.schoolId !== req.session!.schoolId) return sendError(res, 404, "not_found");
    if (isSimulationRunning(tripId)) return sendError(res, 409, "already_running");
    runSimulatedTrip(db, tripId).catch((err) => console.error("simulator run failed", err));
    res.json({ ok: true, started: tripId });
  });

  router.post("/simulator/run-today", (req: AuthedRequest, res) => {
    if (!requireStaffWrite(req, res)) return;
    const today = new Date().toISOString().slice(0, 10);
    const trips = listTripsForSchoolAndDate(db, req.session!.schoolId, today).filter((t) => t.status === "not_started");
    for (const trip of trips) {
      runSimulatedTrip(db, trip.id).catch((err) => console.error("simulator run failed", err));
    }
    res.json({ ok: true, started: trips.map((t) => t.id) });
  });

  router.post("/route-planning/propose", (req: AuthedRequest, res) => {
    if (!requireStaffRead(req, res)) return;
    const school = getSchool(db, req.session!.schoolId)!;
    const routes = listRoutes(db, req.session!.schoolId);
    const stops: PlanningStop[] = routes.flatMap((r) => r.stops.map((s) => ({ id: s.id, lat: s.lat, lng: s.lng, demand: listChildrenForSchool(db, req.session!.schoolId).filter((c) => c.assignedStopId === s.id).length })));
    const buses: PlanningBus[] = listBuses(db, req.session!.schoolId).map((b) => ({ id: b.id, capacity: 40 }));
    const schoolLatLng: [number, number] = routes[0]?.polyline[routes[0].polyline.length - 1] ?? [0, 0];
    const plans = planRoutes(schoolLatLng, stops, buses);
    const currentTotalMinutes = routes.length * 25; // rough baseline for comparison in the demo
    res.json(compareToCurrent(plans, currentTotalMinutes));
  });

  return router;
}
