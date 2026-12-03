import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { assertStaffAssignedToTrip, ForbiddenError } from "../auth/rbac.js";
import { listTripsForSchoolAndDate, getTrip } from "../db/tripRepo.js";
import { getRouteWithStops, getRouteByBus, listChildrenForBus, getChildByQrToken, getChildByRfid, getDevice, getBus } from "../db/repo.js";
import { recordBoarding, TripNotActiveError, ChildNotFoundError } from "../boarding/boardingService.js";
import { recordSweep, IncompleteSweepError } from "../boarding/sweep.js";
import { startTrip, completeTrip, SweepRequiredError, CountMismatchError, cancelTrip } from "../trip/stateMachine.js";
import { insertFleetSafetyEvent, listBoardingEventsForTrip } from "../db/boardingRepo.js";
import { newId } from "../db/connection.js";
import { writeAudit } from "../db/auditRepo.js";
import { ingestRawPacket } from "../ingestion/pipeline.js";
import { buildRawPacket } from "../ingestion/deviceAdapter.js";
import { EMERGENCY_CONTACTS } from "@pallivandi/shared";
import type { AuthedRequest } from "./context.js";
import { sendError } from "./context.js";

function guard<T>(res: any, fn: () => T): T | undefined {
  try {
    return fn();
  } catch (err) {
    if (err instanceof ForbiddenError) { sendError(res, 403, "forbidden", err.message); return undefined; }
    if (err instanceof TripNotActiveError || err instanceof ChildNotFoundError) { sendError(res, 404, "not_found", err.message); return undefined; }
    if (err instanceof IncompleteSweepError) { sendError(res, 422, "incomplete_sweep", err.message); return undefined; }
    if (err instanceof SweepRequiredError) { sendError(res, 422, "sweep_required", err.message); return undefined; }
    if (err instanceof CountMismatchError) { sendError(res, 422, "count_mismatch", err.message); return undefined; }
    throw err;
  }
}

export function createDriverRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get("/trips/today", (req: AuthedRequest, res) => {
    const session = req.session!;
    const today = new Date().toISOString().slice(0, 10);
    const trips = listTripsForSchoolAndDate(db, session.schoolId, today).filter(
      (t) => t.driverId === session.subjectId || t.attendantId === session.subjectId || t.substituteDriverId === session.subjectId,
    );
    const withRoutes = trips.map((t) => {
      const bus = getBus(db, t.busId);
      return { trip: t, route: getRouteWithStops(db, t.routeId), deviceId: bus?.deviceId ?? null };
    });
    res.json({ trips: withRoutes });
  });

  router.post("/trips/:tripId/start", (req: AuthedRequest, res) => {
    const tripId = req.params.tripId!;
    guard(res, () => {
      assertStaffAssignedToTrip(db, req.session!, tripId);
      startTrip(db, tripId);
    });
    if (!res.headersSent) res.json({ ok: true });
  });

  router.post("/trips/:tripId/cancel", (req: AuthedRequest, res) => {
    const tripId = req.params.tripId!;
    const { reason } = req.body ?? {};
    guard(res, () => {
      assertStaffAssignedToTrip(db, req.session!, tripId);
      cancelTrip(db, tripId, reason ?? "unspecified");
    });
    if (!res.headersSent) res.json({ ok: true });
  });

  router.post("/trips/:tripId/boarding", (req: AuthedRequest, res) => {
    const tripId = req.params.tripId!;
    const { childId, type, stopId, method, clientEventId, occurredAtIso } = req.body ?? {};
    const result = guard(res, () => {
      assertStaffAssignedToTrip(db, req.session!, tripId);
      return recordBoarding(db, {
        tripId, childId, type, stopId: stopId ?? null, recordedBy: req.session!.subjectId, method,
        occurredAtIso: occurredAtIso ?? new Date().toISOString(), clientEventId, syncedFromOffline: !!req.body?.syncedFromOffline,
      });
    });
    if (result) res.json(result);
  });

  router.get("/qr/:qrToken", (req: AuthedRequest, res) => {
    const child = getChildByQrToken(db, req.params.qrToken!);
    if (!child) return sendError(res, 404, "not_found");
    res.json({ child: { id: child.id, firstNameOrNickname: child.firstNameOrNickname, className: child.className, assignedStopId: child.assignedStopId } });
  });

  router.get("/rfid/:tag", (req: AuthedRequest, res) => {
    const child = getChildByRfid(db, req.params.tag!);
    if (!child) return sendError(res, 404, "not_found");
    res.json({ child: { id: child.id, firstNameOrNickname: child.firstNameOrNickname, className: child.className, assignedStopId: child.assignedStopId } });
  });

  router.get("/trips/:tripId/roster", (req: AuthedRequest, res) => {
    const trip = getTrip(db, req.params.tripId!);
    if (!trip) return sendError(res, 404, "not_found");
    const children = listChildrenForBus(db, trip.busId);
    const events = listBoardingEventsForTrip(db, trip.id);
    res.json({ children, events });
  });

  router.post("/trips/:tripId/sweep", (req: AuthedRequest, res) => {
    const tripId = req.params.tripId!;
    const checklist = req.body ?? {};
    const result = guard(res, () => {
      assertStaffAssignedToTrip(db, req.session!, tripId);
      return recordSweep(db, tripId, req.session!.subjectId, checklist);
    });
    if (result) res.json(result);
  });

  router.post("/trips/:tripId/complete", (req: AuthedRequest, res) => {
    const tripId = req.params.tripId!;
    guard(res, () => {
      assertStaffAssignedToTrip(db, req.session!, tripId);
      completeTrip(db, tripId);
    });
    if (!res.headersSent) res.json({ ok: true });
  });

  router.post("/trips/:tripId/delay", (req: AuthedRequest, res) => {
    const tripId = req.params.tripId!;
    const { reasonKey } = req.body ?? {};
    guard(res, () => {
      assertStaffAssignedToTrip(db, req.session!, tripId);
      writeAudit(db, { actorType: "staff", actorId: req.session!.subjectId, action: "report_delay", resourceType: "trip", resourceId: tripId, schoolId: req.session!.schoolId, detail: { reasonKey } });
    });
    if (!res.headersSent) res.json({ ok: true });
  });

  router.post("/trips/:tripId/breakdown", (req: AuthedRequest, res) => {
    const tripId = req.params.tripId!;
    guard(res, () => {
      assertStaffAssignedToTrip(db, req.session!, tripId);
      const trip = getTrip(db, tripId)!;
      insertFleetSafetyEvent(db, { id: newId("fse"), tripId, busId: trip.busId, type: "device_offline_during_trip", occurredAt: new Date().toISOString(), lat: null, lng: null, detail: { note: "breakdown reported by crew" }, acknowledgedBy: null, acknowledgedAt: null });
      writeAudit(db, { actorType: "staff", actorId: req.session!.subjectId, action: "report_breakdown", resourceType: "trip", resourceId: tripId, schoolId: req.session!.schoolId, detail: {} });
    });
    if (!res.headersSent) res.json({ ok: true, emergencyContacts: EMERGENCY_CONTACTS });
  });

  router.post("/trips/:tripId/sos", (req: AuthedRequest, res) => {
    const tripId = req.params.tripId!;
    guard(res, () => {
      assertStaffAssignedToTrip(db, req.session!, tripId);
      const trip = getTrip(db, tripId)!;
      insertFleetSafetyEvent(db, { id: newId("fse"), tripId, busId: trip.busId, type: "panic", occurredAt: new Date().toISOString(), lat: req.body?.lat ?? null, lng: req.body?.lng ?? null, detail: { note: "attendant/driver SOS button" }, acknowledgedBy: null, acknowledgedAt: null });
    });
    if (!res.headersSent) res.json({ ok: true, emergencyContacts: EMERGENCY_CONTACTS, notice: "This app is not an emergency service. Call the official number for real emergencies." });
  });

  router.post("/location", (req: AuthedRequest, res) => {
    const { deviceId, sequence, timestampIso, lat, lng, speedKmh, headingDeg, accuracyMeters, satelliteCount, panic } = req.body ?? {};
    const device = getDevice(db, deviceId);
    if (!device) return sendError(res, 404, "device_not_found");
    if (device.kind !== "phone_gps") return sendError(res, 400, "wrong_adapter");
    if (device.schoolId !== req.session!.schoolId) return sendError(res, 403, "forbidden");
    const route = device.busId ? getRouteByBus(db, device.busId) : null;
    if (!route || (route.driverId !== req.session!.subjectId && route.attendantId !== req.session!.subjectId)) {
      return sendError(res, 403, "forbidden", "This phone is not bound to a route you are assigned to.");
    }
    const packet = buildRawPacket({ deviceId, sequence, deviceTimestampIso: timestampIso, lat, lng, speedKmh, headingDeg, accuracyMeters, satelliteCount, panic: !!panic, raw: "phone_gps" });
    const result = ingestRawPacket(db, deviceId, packet);
    res.json(result);
  });

  return router;
}
