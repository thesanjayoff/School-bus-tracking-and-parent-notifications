import { useState } from "react";
import Login from "./Login.js";
import FleetView from "./FleetView.js";
import ChildrenView from "./ChildrenView.js";
import ExceptionsView from "./ExceptionsView.js";
import ComplianceView from "./ComplianceView.js";
import AuditLogView from "./AuditLogView.js";
import RoutePlanningView from "./RoutePlanningView.js";
import { getToken, setToken } from "./api.js";

const TABS = [
  { key: "fleet", label: "Live fleet", Component: FleetView },
  { key: "children", label: "Children & guardians", Component: ChildrenView },
  { key: "exceptions", label: "Exceptions & safety", Component: ExceptionsView },
  { key: "compliance", label: "Compliance", Component: ComplianceView },
  { key: "planning", label: "Route planning", Component: RoutePlanningView },
  { key: "audit", label: "Audit log", Component: AuditLogView },
] as const;

export default function App() {
  const [loggedIn, setLoggedIn] = useState(!!getToken());
  const [tab, setTab] = useState<typeof TABS[number]["key"]>("fleet");

  if (!loggedIn) return <Login onLoggedIn={() => setLoggedIn(true)} />;

  const Active = TABS.find((t) => t.key === tab)!.Component;

  return (
    <div className="app-shell">
      <header className="top-bar">
        <h1>Pallivandi Admin</h1>
        <button className="link-btn" onClick={() => { setToken(null); setLoggedIn(false); }}>Sign out</button>
      </header>
      <nav className="tab-bar">
        {TABS.map((t) => (
          <button key={t.key} className={t.key === tab ? "tab active" : "tab"} onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
      </nav>
      <main className="content">
        <Active />
      </main>
    </div>
  );
}
