import { useState } from "react";
import { I18nProvider, useI18n } from "./i18n.js";
import { getToken, setSession } from "./api.js";
import Login from "./Login.js";
import HomeView from "./HomeView.js";
import AlertsView from "./AlertsView.js";
import HistoryView from "./HistoryView.js";
import ContactView from "./ContactView.js";
import PrivacyView from "./PrivacyView.js";

const TABS = [
  { key: "home", labelKey: "home.title", icon: "🏠", Component: HomeView },
  { key: "alerts", labelKey: "alerts.title", icon: "🔔", Component: AlertsView },
  { key: "history", labelKey: "history.title", icon: "🕐", Component: HistoryView },
  { key: "contact", labelKey: "contact.title", icon: "📞", Component: ContactView },
  { key: "privacy", labelKey: "privacy.title", icon: "🔒", Component: PrivacyView },
] as const;

function Shell({ onLogout }: { onLogout: () => void }) {
  const { t, locale, setLocale } = useI18n();
  const [tab, setTab] = useState<typeof TABS[number]["key"]>("home");
  const Active = TABS.find((x) => x.key === tab)!.Component;

  return (
    <div className="app-shell">
      <header className="top-bar">
        <span className="brand-title small-brand">Pallivandi</span>
        <div className="locale-toggle">
          <button className={locale === "ta" ? "locale-btn active" : "locale-btn"} onClick={() => setLocale("ta")}>தமிழ்</button>
          <button className={locale === "en" ? "locale-btn active" : "locale-btn"} onClick={() => setLocale("en")}>EN</button>
        </div>
        <button className="link-btn" onClick={() => { setSession(null); onLogout(); }}>⎋</button>
      </header>
      <main className="content">
        <Active />
      </main>
      <nav className="bottom-tabs">
        {TABS.map((tdef) => (
          <button key={tdef.key} className={tdef.key === tab ? "bottom-tab active" : "bottom-tab"} onClick={() => setTab(tdef.key)}>
            <span className="bottom-tab-icon">{tdef.icon}</span>
            <span className="bottom-tab-label">{t(tdef.labelKey)}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

export default function App() {
  const [loggedIn, setLoggedIn] = useState(!!getToken());
  return (
    <I18nProvider>
      {loggedIn ? <Shell onLogout={() => setLoggedIn(false)} /> : <Login onLoggedIn={() => setLoggedIn(true)} />}
    </I18nProvider>
  );
}
