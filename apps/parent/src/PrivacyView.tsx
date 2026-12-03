import { useEffect, useState } from "react";
import { api } from "./api.js";
import { useI18n } from "./i18n.js";

interface FieldPolicy { entity: string; field: string; purpose: string[]; retentionCategory: string; notes?: string }

export default function PrivacyView() {
  const { t } = useI18n();
  const [policies, setPolicies] = useState<FieldPolicy[]>([]);
  const [requested, setRequested] = useState(false);

  useEffect(() => {
    api<{ fieldPolicies: FieldPolicy[] }>("/parent/privacy").then((d) => setPolicies(d.fieldPolicies));
  }, []);

  async function requestDeletion() {
    await api("/parent/data-deletion-request", { method: "POST" });
    setRequested(true);
  }

  return (
    <div className="screen">
      <h1 className="page-title">{t("privacy.title")}</h1>
      <p className="privacy-highlight">{t("privacy.trackBusNotChild")}</p>

      <h2>{t("privacy.whatWeCollect")}</h2>
      <table className="data-table small">
        <thead><tr><th>Field</th><th>Purpose</th><th>Category</th></tr></thead>
        <tbody>
          {policies.map((p) => (
            <tr key={`${p.entity}.${p.field}`}>
              <td>{p.entity}.{p.field}</td>
              <td>{p.purpose.join(", ")}{p.notes ? ` — ${p.notes}` : ""}</td>
              <td>{p.retentionCategory.replace(/_/g, " ")}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>{t("privacy.howLong")}</h2>
      <p className="small">{t("privacy.whoCanSee")}</p>

      <button className="big-button secondary" onClick={requestDeletion} disabled={requested}>
        {requested ? "✓" : t("privacy.requestDeletion")}
      </button>
      <p className="small muted">{t("privacy.grievance")}</p>
      <p className="small muted"><em>{t("privacy.notLegalAdvice")}</em></p>
    </div>
  );
}
