import path from "node:path";
import express from "express";
import cors from "cors";
import { createServer } from "node:http";
import { getDb } from "./db/connection.js";
import { createAuthRouter } from "./api/authRoutes.js";
import { createParentRouter } from "./api/parentRoutes.js";
import { createDriverRouter } from "./api/driverRoutes.js";
import { createAdminRouter } from "./api/adminRoutes.js";
import { createIngestionRouter } from "./api/ingestionRoutes.js";
import { requireAuth } from "./api/context.js";
import { createChannelRegistry } from "./notifications/channelRegistry.js";
import { wireNotificationEventBridge } from "./notifications/eventBridge.js";
import { startRealtimeGateway } from "./realtime/gateway.js";
import { startAis140TcpServer } from "./ingestion/ais140TcpServer.js";
import { runRetentionJobs } from "./retention/retentionJobs.js";
import { escalateStaleExceptions } from "./boarding/exceptions.js";
import { listSchools } from "./db/repo.js";
import { APP_NAME } from "@pallivandi/shared";

const PORT = Number(process.env.PORT ?? 4000);
const AIS140_TCP_PORT = Number(process.env.AIS140_TCP_PORT ?? 4140);
const dataDir = path.join(process.cwd(), "data");

const db = getDb();
const { channels, vapidPublicKey } = createChannelRegistry(db, dataDir);
wireNotificationEventBridge(db, channels);

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => res.json({ ok: true, app: APP_NAME }));
app.get("/api/public/vapid-key", (_req, res) => res.json({ publicKey: vapidPublicKey }));

app.use("/api/auth", createAuthRouter(db));
app.use("/api/parent", requireAuth(db), createParentRouter(db, channels));
app.use("/api/driver", requireAuth(db), createDriverRouter(db));
app.use("/api/admin", requireAuth(db), createAdminRouter(db));
app.use("/api/ingest", createIngestionRouter(db));

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "internal_error" });
});

const httpServer = createServer(app);
startRealtimeGateway(db, httpServer);
startAis140TcpServer(db, AIS140_TCP_PORT);

httpServer.listen(PORT, () => {
  console.log(`${APP_NAME} server listening on http://localhost:${PORT}`);
});

// Background jobs — in a multi-instance deployment these belong in a
// scheduler (e.g. a dedicated worker) rather than every API process.
setInterval(() => {
  try {
    for (const school of listSchools(db)) {
      escalateStaleExceptions(db, school.id);
    }
  } catch (err) {
    console.error("exception escalation job failed", err);
  }
}, 60_000);

setInterval(() => {
  try {
    const summary = runRetentionJobs(db);
    console.log("retention job ran:", summary.map((s) => `${s.category}=${s.rowsDeleted}`).join(" "));
  } catch (err) {
    console.error("retention job failed", err);
  }
}, 24 * 60 * 60_000);

process.on("SIGINT", () => {
  console.log("Shutting down...");
  httpServer.close(() => process.exit(0));
});
