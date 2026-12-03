import { useEffect, useState } from "react";
import { api } from "./api.js";

interface Entry { id: string; actorType: string; actorId: string; action: string; resourceType: string; resourceId: string; createdAt: string; detail: unknown }

export default function AuditLogView() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [runResult, setRunResult] = useState<unknown>(null);
  useEffect(() => { api<{ entries: Entry[] }>("/admin/audit-log").then((d) => setEntries(d.entries)); }, []);

  async function runRetention() {
    const result = await api("/admin/retention/run", { method: "POST" });
    setRunResult(result);
  }

  return (
    <div>
      <div className="panel-header">
        <h2>Audit log</h2>
        <button onClick={runRetention}>Run retention job now</button>
      </div>
      {runResult != null && <pre className="json-box">{JSON.stringify(runResult, null, 2)}</pre>}
      <table className="data-table">
        <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Resource</th><th>Detail</th></tr></thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <td>{new Date(e.createdAt).toLocaleString()}</td>
              <td>{e.actorType}:{e.actorId}</td>
              <td>{e.action}</td>
              <td>{e.resourceType}:{e.resourceId}</td>
              <td className="small">{JSON.stringify(e.detail)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
