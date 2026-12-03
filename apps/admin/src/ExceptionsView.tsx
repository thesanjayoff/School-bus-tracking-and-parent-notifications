import { useEffect, useState } from "react";
import { api } from "./api.js";

interface Exception { id: string; tripId: string; childId: string; type: string; detectedAt: string; escalatedToAdminAt: string | null }
interface SafetyEvent { id: string; tripId: string; busId: string; type: string; occurredAt: string; acknowledgedAt: string | null }

export default function ExceptionsView() {
  const [exceptions, setExceptions] = useState<Exception[]>([]);
  const [events, setEvents] = useState<SafetyEvent[]>([]);

  async function load() {
    const [e, s] = await Promise.all([
      api<{ exceptions: Exception[] }>("/admin/exceptions"),
      api<{ events: SafetyEvent[] }>("/admin/safety-events"),
    ]);
    setExceptions(e.exceptions);
    setEvents(s.events);
  }
  useEffect(() => {
    load();
    const id = setInterval(load, 10000);
    return () => clearInterval(id);
  }, []);

  async function resolve(id: string) {
    await api(`/admin/exceptions/${id}/resolve`, { method: "POST", body: JSON.stringify({ notes: "Reviewed by transport office." }) });
    load();
  }

  return (
    <div>
      <h2>Exception queue</h2>
      <table className="data-table">
        <thead><tr><th>Type</th><th>Child</th><th>Detected</th><th>Escalated</th><th>Action</th></tr></thead>
        <tbody>
          {exceptions.map((e) => (
            <tr key={e.id} className={e.escalatedToAdminAt ? "row-urgent" : ""}>
              <td>{e.type}</td><td>{e.childId}</td><td>{new Date(e.detectedAt).toLocaleString()}</td>
              <td>{e.escalatedToAdminAt ? "yes" : "—"}</td>
              <td><button onClick={() => resolve(e.id)}>Resolve</button></td>
            </tr>
          ))}
          {exceptions.length === 0 && <tr><td colSpan={5} className="muted">No open exceptions.</td></tr>}
        </tbody>
      </table>

      <h2>Fleet safety events</h2>
      <table className="data-table">
        <thead><tr><th>Type</th><th>Bus</th><th>Occurred</th></tr></thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.id} className={e.type === "panic" ? "row-urgent" : ""}>
              <td>{e.type}</td><td>{e.busId}</td><td>{new Date(e.occurredAt).toLocaleString()}</td>
            </tr>
          ))}
          {events.length === 0 && <tr><td colSpan={3} className="muted">No safety events recorded.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
