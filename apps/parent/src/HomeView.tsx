import { useEffect, useRef, useState } from "react";
import { api, wsUrl } from "./api.js";
import { useI18n } from "./i18n.js";
import VoiceButton from "./VoiceButton.js";

interface Eta { etaIso: string; uncertaintySeconds: number; basis: string; dataAgeSeconds: number; staleWarning: boolean }
interface Trip { tripId: string; shift: string; status: string; absentMarked: boolean; eta: Eta | null }
interface ChildCard { childId: string; firstNameOrNickname: string; className: string; busLabel: string | null; stopName: string | null; trips: Trip[] }

const STATUS_KEY: Record<string, string> = {
  not_started: "status.notStarted", en_route: "status.enRoute", at_stop: "status.atStop",
  completed: "status.completed", cancelled: "status.cancelled",
};

function EtaLine({ eta }: { eta: Eta | null }) {
  const { t } = useI18n();
  if (!eta) return null;
  const minutesLeft = Math.max(0, Math.round((new Date(eta.etaIso).getTime() - Date.now()) / 60000));
  const ageMinutes = Math.round(eta.dataAgeSeconds / 60);
  return (
    <div className={eta.staleWarning ? "eta-line eta-stale" : "eta-line"}>
      <div className="eta-minutes">{t("common.estimateLabel")}: ~{minutesLeft} min</div>
      <div className="small muted">
        ±{Math.round(eta.uncertaintySeconds / 60)} min · {eta.staleWarning ? t("status.noRecentSignal") : (ageMinutes <= 1 ? t("common.updatedSecondsAgo", { seconds: String(eta.dataAgeSeconds) }) : t("common.updatedMinutesAgo", { minutes: String(ageMinutes) }))}
      </div>
    </div>
  );
}

export default function HomeView() {
  const { t } = useI18n();
  const [children, setChildren] = useState<ChildCard[]>([]);
  const wsRef = useRef<WebSocket | null>(null);

  async function load() {
    const data = await api<{ children: ChildCard[] }>("/parent/children");
    setChildren(data.children);
  }

  useEffect(() => {
    load();
    const ws = new WebSocket(wsUrl());
    wsRef.current = ws;
    ws.onmessage = () => load(); // any live event affecting our buses -> just refresh (keeps ETA math server-authoritative)
    const poll = setInterval(load, 20000);
    return () => { ws.close(); clearInterval(poll); };
  }, []);

  useEffect(() => {
    const ws = wsRef.current;
    if (!ws) return;
    const subscribeAll = () => {
      for (const c of children) {
        c.trips.forEach((tr) => ws.send(JSON.stringify({ type: "subscribe", channel: `trip:${tr.tripId}` })));
      }
    };
    if (ws.readyState === WebSocket.OPEN) subscribeAll();
    else ws.addEventListener("open", subscribeAll, { once: true });
  }, [children.length]);

  async function markAbsent(childId: string, tripId: string) {
    if (!confirm(t("home.markNotRidingConfirm"))) return;
    await api(`/parent/children/${childId}/absence`, { method: "POST", body: JSON.stringify({ tripId }) });
    load();
  }

  if (children.length === 0) {
    return <div className="screen"><p className="muted">{t("home.noActiveTrip")}</p></div>;
  }

  return (
    <div className="screen">
      <h1 className="page-title">{t("home.title")}</h1>
      {children.map((c) => {
        const activeTrip = c.trips.find((tr) => tr.status === "en_route" || tr.status === "at_stop") ?? c.trips[0];
        const speakText = activeTrip
          ? `${c.firstNameOrNickname}. ${t(STATUS_KEY[activeTrip.status] ?? "status.notStarted")}.`
          : "";
        return (
          <section key={c.childId} className="child-card">
            <h2>{t("home.child")}: {c.firstNameOrNickname} ({c.className})</h2>
            <p className="muted">{c.busLabel} · {c.stopName}</p>
            {activeTrip && (
              <>
                <div className="status-badge">{t(STATUS_KEY[activeTrip.status] ?? "status.notStarted")}</div>
                {activeTrip.absentMarked
                  ? <p className="muted">{t("status.notRiding")}</p>
                  : <EtaLine eta={activeTrip.eta} />}
                <VoiceButton text={speakText} />
                {activeTrip.status === "not_started" && !activeTrip.absentMarked && (
                  <button className="big-button secondary" onClick={() => markAbsent(c.childId, activeTrip.tripId)}>{t("home.markNotRiding")}</button>
                )}
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
