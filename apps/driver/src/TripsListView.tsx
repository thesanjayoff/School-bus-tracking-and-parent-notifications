import { useEffect, useState } from "react";
import { api } from "./api.js";
import { useI18n } from "./i18n.js";

interface Trip { id: string; shift: string; status: string; busId: string; routeId: string }
interface Route { id: string; name: string; stops: { id: string; name: string }[] }
interface Row { trip: Trip; route: Route | null }

export default function TripsListView({ onOpen }: { onOpen: (tripId: string) => void }) {
  const { t } = useI18n();
  const [rows, setRows] = useState<Row[]>([]);

  useEffect(() => {
    api<{ trips: Row[] }>("/driver/trips/today").then((d) => setRows(d.trips));
  }, []);

  return (
    <div className="screen">
      <h1 className="page-title">Today's trips</h1>
      {rows.length === 0 && <p className="muted">No trips assigned to you today.</p>}
      {rows.map(({ trip, route }) => (
        <button key={trip.id} className="trip-card" onClick={() => onOpen(trip.id)}>
          <div className="trip-card-title">{route?.name ?? trip.routeId} — {trip.shift}</div>
          <div className="status-badge">{trip.status.replace("_", " ")}</div>
        </button>
      ))}
    </div>
  );
}
