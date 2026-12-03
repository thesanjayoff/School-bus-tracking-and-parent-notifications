import { useEffect, useState } from "react";
import { api } from "./api.js";
import { useI18n } from "./i18n.js";

interface Notification { id: string; kind: string; createdAt: string; bodyParams: Record<string, string> }

const ALERT_KEY: Record<string, string> = {
  boarded: "alerts.boarded", dropped_off: "alerts.droppedOff", arrival_lead: "alerts.arrivalLead",
  arriving_now: "alerts.arrivingNow", bus_left_stop: "alerts.busLeftStop", delay: "alerts.delay",
  route_change: "alerts.routeChange", breakdown: "alerts.breakdown", early_arrival: "alerts.earlyArrival",
  exception: "alerts.exception",
};

export default function AlertsView() {
  const { t } = useI18n();
  const [items, setItems] = useState<Notification[]>([]);
  useEffect(() => {
    api<{ notifications: Notification[] }>("/parent/notifications").then((d) => setItems(d.notifications));
  }, []);

  return (
    <div className="screen">
      <h1 className="page-title">{t("alerts.title")}</h1>
      {items.length === 0 && <p className="muted">—</p>}
      {items.map((n) => (
        <div key={n.id} className="alert-row">
          <div>{t(ALERT_KEY[n.kind] ?? n.kind, n.bodyParams)}</div>
          <div className="small muted">{new Date(n.createdAt).toLocaleString()}</div>
        </div>
      ))}
    </div>
  );
}
