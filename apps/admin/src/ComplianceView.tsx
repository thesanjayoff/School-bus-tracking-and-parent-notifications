import { useEffect, useState } from "react";
import { api } from "./api.js";

interface Item { entityType: string; entityId: string; entityLabel: string; field: string; expiry: string; status: "ok" | "expiring_soon" | "expired"; daysRemaining: number }

export default function ComplianceView() {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => { api<{ items: Item[] }>("/admin/compliance").then((d) => setItems(d.items)); }, []);

  return (
    <div>
      <h2>Driver, attendant & vehicle compliance</h2>
      <table className="data-table">
        <thead><tr><th>Entity</th><th>Type</th><th>Document</th><th>Expiry</th><th>Status</th></tr></thead>
        <tbody>
          {items.map((i, idx) => (
            <tr key={idx} className={i.status === "expired" ? "row-urgent" : i.status === "expiring_soon" ? "row-warn" : ""}>
              <td>{i.entityLabel}</td><td>{i.entityType}</td><td>{i.field}</td>
              <td>{i.expiry}</td><td>{i.daysRemaining} days ({i.status.replace("_", " ")})</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={5} className="muted">Loading or nothing to show.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
