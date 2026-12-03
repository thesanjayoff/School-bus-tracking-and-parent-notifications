import { useEffect, useState } from "react";
import { api } from "./api.js";
import { useI18n } from "./i18n.js";

interface ChildCard { childId: string; firstNameOrNickname: string }
interface BoardingEvent { id: string; type: string; recordedAt: string; stopId: string | null }

export default function HistoryView() {
  const { t } = useI18n();
  const [children, setChildren] = useState<ChildCard[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [events, setEvents] = useState<BoardingEvent[]>([]);

  useEffect(() => {
    api<{ children: ChildCard[] }>("/parent/children").then((d) => {
      setChildren(d.children);
      setSelected(d.children[0]?.childId ?? null);
    });
  }, []);

  useEffect(() => {
    if (!selected) return;
    api<{ events: BoardingEvent[] }>(`/parent/children/${selected}/history`).then((d) => setEvents(d.events));
  }, [selected]);

  return (
    <div className="screen">
      <h1 className="page-title">{t("history.title")}</h1>
      {children.length > 1 && (
        <select className="big-select" value={selected ?? ""} onChange={(e) => setSelected(e.target.value)}>
          {children.map((c) => <option key={c.childId} value={c.childId}>{c.firstNameOrNickname}</option>)}
        </select>
      )}
      {events.length === 0 && <p className="muted">{t("history.noEvents")}</p>}
      {events.map((e) => (
        <div key={e.id} className="alert-row">
          <div>{e.type === "boarded" ? "🚌↑" : e.type === "dropped_off" ? "🚌↓" : e.type}</div>
          <div className="small muted">{new Date(e.recordedAt).toLocaleString()}</div>
        </div>
      ))}
    </div>
  );
}
