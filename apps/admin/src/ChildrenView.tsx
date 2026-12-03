import { useEffect, useState } from "react";
import { api } from "./api.js";

interface Child { id: string; firstNameOrNickname: string; className: string; assignedBusId: string }
interface Link { id: string; guardianId: string; isPrimary: boolean; status: string; custodyRestricted: boolean; canReceiveNotifications: boolean }
interface Row { child: Child; guardianLinks: Link[] }

export default function ChildrenView() {
  const [rows, setRows] = useState<Row[]>([]);
  const [csv, setCsv] = useState("");
  const [importResult, setImportResult] = useState<{ imported: number; errors: { line: number; error: string }[] } | null>(null);

  async function load() {
    const data = await api<{ children: Row[] }>("/admin/children");
    setRows(data.children);
  }
  useEffect(() => { load(); }, []);

  async function revoke(childId: string, linkId: string) {
    await api(`/admin/children/${childId}/guardians/${linkId}/revoke`, { method: "POST" });
    load();
  }

  async function importCsv() {
    const result = await api<{ imported: number; errors: any[] }>("/admin/children/import", { method: "POST", body: JSON.stringify({ csv }) });
    setImportResult(result);
    load();
  }

  return (
    <div>
      <h2>Children & guardians</h2>
      <details className="import-box">
        <summary>Bulk import (CSV)</summary>
        <p className="muted small">Columns: schoolStudentId,firstNameOrNickname,className,assignedStopId,assignedBusId</p>
        <textarea rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder="schoolStudentId,firstNameOrNickname,className,assignedStopId,assignedBusId" />
        <button onClick={importCsv}>Import</button>
        {importResult && (
          <div className="small">
            Imported {importResult.imported}.{" "}
            {importResult.errors.length > 0 && `${importResult.errors.length} row(s) had errors: ${importResult.errors.map((e) => `line ${e.line}: ${e.error}`).join("; ")}`}
          </div>
        )}
      </details>
      <table className="data-table">
        <thead><tr><th>Name</th><th>Class</th><th>Bus</th><th>Guardians</th></tr></thead>
        <tbody>
          {rows.map(({ child, guardianLinks }) => (
            <tr key={child.id}>
              <td>{child.firstNameOrNickname}</td>
              <td>{child.className}</td>
              <td>{child.assignedBusId}</td>
              <td>
                {guardianLinks.map((l) => (
                  <span key={l.id} className={`chip ${l.status !== "active" ? "chip-muted" : l.custodyRestricted ? "chip-warn" : ""}`}>
                    {l.isPrimary ? "primary" : "guardian"}{l.custodyRestricted ? " · custody-restricted" : ""}{l.status !== "active" ? " · revoked" : ""}
                    {l.status === "active" && <button className="chip-btn" onClick={() => revoke(child.id, l.id)}>revoke</button>}
                  </span>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
