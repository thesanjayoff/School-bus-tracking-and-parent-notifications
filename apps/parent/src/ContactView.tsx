import { useState } from "react";
import { EMERGENCY_CONTACTS } from "@pallivandi/shared";
import { useI18n } from "./i18n.js";

export default function ContactView() {
  const { t } = useI18n();
  const [sent, setSent] = useState(false);

  return (
    <div className="screen">
      <h1 className="page-title">{t("contact.title")}</h1>
      <button className="big-button">{t("contact.transportDesk")}</button>
      <button className="big-button">{t("contact.callDriver")}</button>
      <button className="big-button secondary" onClick={() => setSent(true)}>{t("contact.feedback")}</button>
      {sent && <p className="muted">{t("contact.feedbackSent")}</p>}

      <section className="emergency-box">
        <h2>{t("emergency.title")}</h2>
        <p className="small">{t("emergency.notice")}</p>
        {EMERGENCY_CONTACTS.map((c) => (
          <div key={c.number} className="emergency-row">
            <a className="big-button emergency-call" href={`tel:${c.number}`}>{t("emergency.call")}: {c.label} — {c.number}</a>
            <div className="small muted">{c.source}</div>
          </div>
        ))}
      </section>
    </div>
  );
}
