import { useEffect, useState } from "react";
import { api, postOrQueue, ApiError } from "./api.js";
import { useI18n } from "./i18n.js";

interface Trip { id: string; shift: "morning" | "afternoon"; status: string; busId: string; routeId: string }
interface Route { id: string; name: string; stops: { id: string; name: string; sequence: number }[] }
interface TodayRow { trip: Trip; route: Route | null; deviceId: string | null }
interface Child { id: string; firstNameOrNickname: string; className: string; assignedStopId: string }
interface BoardingEvent { id: string; childId: string; type: "boarded" | "dropped_off"; recordedAt: string }

const REASON_KEYS = ["reasons.traffic", "reasons.breakdown", "reasons.weather", "reasons.roadBlock", "reasons.other"];

export default function TripDetailView({ tripId, onBack }: { tripId: string; onBack: () => void }) {
  const { t } = useI18n();
  const [trip, setTrip] = useState<Trip | null>(null);
  const [route, setRoute] = useState<Route | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [children, setChildren] = useState<Child[]>([]);
  const [events, setEvents] = useState<BoardingEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sweepOpen, setSweepOpen] = useState(false);
  const [sweep, setSweep] = useState({ aisleWalked: false, seatsChecked: false, luggageRackChecked: false, busEmptyConfirmed: false });
  const [gpsOn, setGpsOn] = useState(false);
  const [gpsNote, setGpsNote] = useState<string | null>(null);

  async function load() {
    const today = await api<{ trips: TodayRow[] }>("/driver/trips/today");
    const found = today.trips.find((r) => r.trip.id === tripId);
    if (found) { setTrip(found.trip); setRoute(found.route); setDeviceId(found.deviceId); }
    const roster = await api<{ children: Child[]; events: BoardingEvent[] }>(`/driver/trips/${tripId}/roster`);
    setChildren(roster.children);
    setEvents(roster.events);
  }
  useEffect(() => { load(); }, [tripId]);

  function latestEventFor(childId: string): BoardingEvent | null {
    const forChild = events.filter((e) => e.childId === childId).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
    return forChild[forChild.length - 1] ?? null;
  }

  async function act(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "error");
    }
  }

  async function markChild(child: Child) {
    if (!trip) return;
    const last = latestEventFor(child.id);
    const isMorning = trip.shift === "morning";
    const type = last === null ? "boarded" : "dropped_off";
    if (last?.type === "dropped_off") return; // already finished for this child this trip
    const stopId = type === "boarded" ? (isMorning ? child.assignedStopId : null) : (isMorning ? null : child.assignedStopId);
    const clientEventId = crypto.randomUUID();
    const optimistic: BoardingEvent = { id: clientEventId, childId: child.id, type, recordedAt: new Date().toISOString() };
    setEvents((prev) => [...prev, optimistic]);
    const result = await postOrQueue("boarding", `/driver/trips/${tripId}/boarding`, {
      childId: child.id, type, stopId, method: "qr_scan", occurredAtIso: optimistic.recordedAt,
    }, clientEventId);
    if (result.queued) setGpsNote(null);
  }

  async function startTrip() { await act(() => api(`/driver/trips/${tripId}/start`, { method: "POST" })); }

  function toggleGps() {
    if (gpsOn) { setGpsOn(false); return; }
    if (!deviceId) { setGpsNote("This bus does not use this phone as its GPS device."); return; }
    if (!("geolocation" in navigator)) { setGpsNote("GPS not available on this device."); return; }
    setGpsOn(true);
    navigator.geolocation.watchPosition(
      async (pos) => {
        try {
          await api("/driver/location", {
            method: "POST",
            body: JSON.stringify({
              deviceId, sequence: Date.now(), timestampIso: new Date().toISOString(),
              lat: pos.coords.latitude, lng: pos.coords.longitude, speedKmh: (pos.coords.speed ?? 0) * 3.6,
              headingDeg: pos.coords.heading ?? 0, accuracyMeters: pos.coords.accuracy, satelliteCount: null, panic: false,
            }),
          });
        } catch (err) {
          if (err instanceof ApiError) { setGpsOn(false); setGpsNote("This bus does not use this phone as its GPS device."); }
        }
      },
      () => setGpsNote("Could not read GPS."),
      { enableHighAccuracy: true, maximumAge: 5000 },
    );
  }

  async function submitSweep() {
    setError(null);
    try {
      await api(`/driver/trips/${tripId}/sweep`, { method: "POST", body: JSON.stringify(sweep) });
      await api(`/driver/trips/${tripId}/complete`, { method: "POST" });
      setSweepOpen(false);
      onBack();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "error");
    }
  }

  if (!trip || !route) return <div className="screen"><p className="muted">Loading…</p></div>;

  const stopsById = new Map(route.stops.map((s) => [s.id, s]));

  return (
    <div className="screen">
      <button className="link-btn-row" onClick={onBack}>← Back</button>
      <h1 className="page-title">{route.name} — {trip.shift}</h1>
      <div className="status-badge">{trip.status.replace("_", " ")}</div>
      {error && <div className="error">{error}</div>}

      {trip.status === "not_started" && <button className="big-button" onClick={startTrip}>{t("driver.startTrip")}</button>}

      {(trip.status === "en_route" || trip.status === "at_stop") && (
        <>
          <button className="big-button secondary" onClick={toggleGps}>{gpsOn ? "📡 GPS sharing on" : "📡 Use this phone as bus GPS"}</button>
          {gpsNote && <p className="small muted">{gpsNote}</p>}

          <h2>Roster — {t("driver.scanQr")} / {t("driver.scanRfid")}</h2>
          <p className="small muted">{t("driver.whatIsRecorded")}</p>
          {children.map((c) => {
            const last = latestEventFor(c.id);
            const done = last?.type === "dropped_off";
            return (
              <button key={c.id} className={done ? "roster-row done" : "roster-row"} onClick={() => markChild(c)} disabled={done}>
                <span>{c.firstNameOrNickname} ({c.className})</span>
                <span className="small">{stopsById.get(c.assignedStopId)?.name ?? ""} · {last ? (last.type === "boarded" ? t("driver.markBoarded") : t("driver.markDroppedOff")) : "—"}</span>
              </button>
            );
          })}

          <div className="action-row">
            <button className="big-button secondary" onClick={() => act(() => api(`/driver/trips/${tripId}/delay`, { method: "POST", body: JSON.stringify({ reasonKey: REASON_KEYS[0] }) }))}>{t("driver.reportDelay")}</button>
            <button className="big-button secondary" onClick={() => act(() => api(`/driver/trips/${tripId}/breakdown`, { method: "POST" }))}>{t("driver.reportBreakdown")}</button>
          </div>
          <button className="big-button sos" onClick={() => act(() => api(`/driver/trips/${tripId}/sos`, { method: "POST", body: JSON.stringify({}) }))}>{t("driver.sosButton")}</button>

          <button className="big-button" onClick={() => setSweepOpen(true)}>{t("driver.endTrip")}</button>
        </>
      )}

      {sweepOpen && (
        <div className="sweep-overlay">
          <div className="sweep-card">
            <h2>{t("driver.sweepTitle")}</h2>
            {([
              ["aisleWalked", "driver.sweepAisle"],
              ["seatsChecked", "driver.sweepSeats"],
              ["luggageRackChecked", "driver.sweepLuggage"],
              ["busEmptyConfirmed", "driver.sweepConfirmEmpty"],
            ] as const).map(([key, label]) => (
              <label key={key} className="sweep-check">
                <input type="checkbox" checked={sweep[key]} onChange={(e) => setSweep((s) => ({ ...s, [key]: e.target.checked }))} />
                {t(label)}
              </label>
            ))}
            {error && <div className="error">{t("driver.sweepBlockedMismatch")}: {error}</div>}
            <button className="big-button" disabled={!Object.values(sweep).every(Boolean)} onClick={submitSweep}>{t("common.confirm")}</button>
            <button className="big-button secondary" onClick={() => setSweepOpen(false)}>{t("common.cancel")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
