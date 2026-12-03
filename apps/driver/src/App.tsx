import { useEffect, useState } from "react";
import { I18nProvider, useI18n } from "./i18n.js";
import { getToken, getRole, setSession } from "./api.js";
import { startAutoSync } from "./syncEngine.js";
import Login from "./Login.js";
import TripsListView from "./TripsListView.js";
import TripDetailView from "./TripDetailView.js";

function Shell({ onLogout }: { onLogout: () => void }) {
  const { locale, setLocale } = useI18n();
  const [openTripId, setOpenTripId] = useState<string | null>(null);
  const [queueCount, setQueueCount] = useState(0);
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    const stop = startAutoSync(setQueueCount);
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { stop(); window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);

  return (
    <div className="app-shell">
      <header className="top-bar">
        <span className="brand-title small-brand">Pallivandi {getRole() ?? ""}</span>
        <div className="locale-toggle">
          <button className={locale === "ta" ? "locale-btn active" : "locale-btn"} onClick={() => setLocale("ta")}>தமிழ்</button>
          <button className={locale === "en" ? "locale-btn active" : "locale-btn"} onClick={() => setLocale("en")}>EN</button>
        </div>
        <button className="link-btn" onClick={() => { setSession(null); onLogout(); }}>⎋</button>
      </header>
      {(!online || queueCount > 0) && (
        <div className="offline-banner">
          {!online ? "Offline — " : ""}{queueCount} item(s) waiting to sync
        </div>
      )}
      <main className="content">
        {openTripId ? <TripDetailView tripId={openTripId} onBack={() => setOpenTripId(null)} /> : <TripsListView onOpen={setOpenTripId} />}
      </main>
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
