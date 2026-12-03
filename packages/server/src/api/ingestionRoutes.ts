import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { getDevice } from "../db/repo.js";
import { verifyDeviceSecret } from "../auth/deviceAuth.js";
import { buildRawPacket } from "../ingestion/deviceAdapter.js";
import { ingestRawPacket } from "../ingestion/pipeline.js";
import { sendError } from "./context.js";

/**
 * HTTP ingestion for the "simulator" device kind (and, structurally, any
 * future push-style adapter): the device/simulator authenticates with a
 * per-device secret header rather than a user session, since no human is
 * behind this request. See deviceAuth.ts; see ais140TcpServer.ts for the
 * AIS140-style TCP transport used by the "ais140" device kind instead.
 */
export function createIngestionRouter(db: DatabaseSync): Router {
  const router = Router();

  router.post("/simulator/:deviceId", (req, res) => {
    const deviceId = req.params.deviceId!;
    const secret = req.header("x-device-secret");
    const device = getDevice(db, deviceId);
    if (!device || device.kind !== "simulator" || !secret || !verifyDeviceSecret(secret, device.secretHash)) {
      return sendError(res, 401, "device_auth_failed");
    }
    const body = req.body ?? {};
    const packet = buildRawPacket({
      deviceId, sequence: body.sequence, deviceTimestampIso: body.timestampIso, lat: body.lat, lng: body.lng,
      speedKmh: body.speedKmh ?? null, headingDeg: body.headingDeg ?? null, accuracyMeters: body.accuracyMeters ?? null,
      satelliteCount: body.satelliteCount ?? null, panic: !!body.panic, raw: JSON.stringify(body),
    });
    const result = ingestRawPacket(db, deviceId, packet);
    res.json(result);
  });

  return router;
}
