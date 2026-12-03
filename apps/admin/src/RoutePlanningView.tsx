import { useState } from "react";
import { api } from "./api.js";

interface PlannedRoute { busId: string; stopIds: string[]; totalDistanceMeters: number; estimatedMinutes: number }
interface PlanComparison { proposed: PlannedRoute[]; proposedTotalMinutes: number; currentTotalMinutes: number; estimatedMinutesSaved: number }

export default function RoutePlanningView() {
  const [result, setResult] = useState<PlanComparison | null>(null);
  const [busy, setBusy] = useState(false);

  async function propose() {
    setBusy(true);
    try {
      setResult(await api<PlanComparison>("/admin/route-planning/propose", { method: "POST" }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h2>Route planning assistant</h2>
      <p className="muted small">
        A simplified capacitated clustering + 2-opt heuristic (a documented stand-in for Google OR-Tools — see README).
        Proposes an alternative stop-to-bus assignment and compares its estimated total minutes to the current routes.
        This is advisory only: review every stop before applying it.
      </p>
      <button onClick={propose} disabled={busy}>{busy ? "Computing..." : "Propose routes"}</button>
      {result && (
        <div>
          <p>
            Current total: <b>{result.currentTotalMinutes} min</b> · Proposed total: <b>{result.proposedTotalMinutes} min</b> ·{" "}
            {result.estimatedMinutesSaved > 0
              ? <span className="good">~{result.estimatedMinutesSaved} min saved</span>
              : <span className="muted">no improvement found</span>}
          </p>
          <table className="data-table">
            <thead><tr><th>Bus</th><th>Stops (in order)</th><th>Distance</th><th>Est. minutes</th></tr></thead>
            <tbody>
              {result.proposed.map((r) => (
                <tr key={r.busId}>
                  <td>{r.busId}</td>
                  <td>{r.stopIds.join(" → ") || "(no stops assigned)"}</td>
                  <td>{Math.round(r.totalDistanceMeters / 1000 * 10) / 10} km</td>
                  <td>{r.estimatedMinutes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
