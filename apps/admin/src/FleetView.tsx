import { useEffect, useRef, useState } from "react";
import { api, wsUrl } from "./api.js";

interface Trip { id: string; status: string; shift: string; currentStopSequence: number | null }
interface BusRow {
  bus: { id: string; label: string };
  device: { id: string; kind: string; lastSeenAt: string | null } | null;
  position: { lat: number; lng: number; speedKmh: number; recordedAt: string; mapMatchConfidence: number } | null;
  activeTrip: Trip | null;
  todayTrips: Trip[];
}

function SimplifiedMap({ rows }: { rows: BusRow[] }) {
  const points = rows.filter((r) => r.position).map((r) => ({ id: r.bus.id, label: r.bus.label, lat: r.position!.lat, lng: r.position!.lng }));
  if (points.length === 0) return <div className="map-empty">No live positions yet. Start a trip to see buses move.</div>;
  const lats = points.map((p) => p.lat), lngs = points.map((p) => p.lng);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  const pad = 0.002;
  const w = 640, h = 420;
  const sx = (lng: number) => ((lng - minLng + pad) / (maxLng - minLng + 2 * pad)) * w;
  const sy = (lat: number) => h - ((lat - minLat + pad) / (maxLat - minLat + 2 * pad)) * h;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="map-svg" role="img" aria-label="Simplified live bus positions (not to scale; a real deployment would use a slippy map)">
      {points.map((p) => (
        <g key={p.id} transform={`translate(${sx(p.lng)},${sy(p.lat)})`}>
          <circle r="7" fill="#1d6f42" />
          <text x="10" y="4" fontSize="11" fill="#222">{p.label}</text>
        </g>
      ))}
    </svg>
  );
}

export default function FleetView() {
  const [rows, setRows] = useState<BusRow[]>([]);
  const wsRef = useRef<WebSocket | null>(null);

  async function load() {
    const data = await api<{ buses: BusRow[] }>("/admin/fleet");
    setRows(data.buses);
  }

  useEffect(() => {
    load();
    const ws = new WebSocket(wsUrl());
    wsRef.current = ws;
    ws.onopen = () => {
      // subscribed once we know bus ids; re-subscribe after each load via effect below
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === "event" && msg.payload?.kind === "position") {
        const p = msg.payload.data;
        setRows((prev) => prev.map((r) => (r.bus.id === p.busId ? { ...r, position: p } : r)));
      }
      if (msg.type === "event" && msg.payload?.kind === "tripStatus") {
        const t = msg.payload.data;
        setRows((prev) => prev.map((r) => (r.bus.id === t.busId ? { ...r, activeTrip: t.status === "en_route" || t.status === "at_stop" ? t : null, todayTrips: r.todayTrips.map((x) => (x.id === t.id ? t : x)) } : r)));
      }
    };
    const interval = setInterval(load, 15000);
    return () => { ws.close(); clearInterval(interval); };
  }, []);

  useEffect(() => {
    const ws = wsRef.current;
    if (!ws) return;
    const subscribeAll = () => rows.forEach((r) => ws.send(JSON.stringify({ type: "subscribe", channel: `bus:${r.bus.id}` })));
    if (ws.readyState === WebSocket.OPEN) subscribeAll();
    else ws.addEventListener("open", subscribeAll, { once: true });
  }, [rows.length]);

  async function runToday() {
    await api("/admin/simulator/run-today", { method: "POST" });
  }
  async function runOne(tripId: string) {
    await api(`/admin/simulator/run-trip/${tripId}`, { method: "POST" });
  }

  return (
    <div>
      <div className="panel-header">
        <h2>Live fleet</h2>
        <button onClick={runToday}>Run today's trips (simulator)</button>
      </div>
      <SimplifiedMap rows={rows} />
      <table className="data-table">
        <thead><tr><th>Bus</th><th>Device</th><th>Trip</th><th>Speed</th><th>Last seen</th><th>Action</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const notStarted = r.todayTrips.find((t) => t.status === "not_started");
            return (
              <tr key={r.bus.id}>
                <td>{r.bus.label}</td>
                <td>{r.device?.kind ?? "—"}</td>
                <td>{r.activeTrip ? `${r.activeTrip.shift} · ${r.activeTrip.status}` : (r.todayTrips.every((t) => t.status === "completed") ? "day complete" : "not started")}</td>
                <td>{r.position ? `${Math.round(r.position.speedKmh)} km/h` : "—"}</td>
                <td>{r.position ? new Date(r.position.recordedAt).toLocaleTimeString() : "never"}</td>
                <td>{notStarted && <button onClick={() => runOne(notStarted.id)}>Run this trip</button>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
