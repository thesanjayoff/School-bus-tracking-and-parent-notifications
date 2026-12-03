import { useState } from "react";
import { api, setToken, ApiError } from "./api.js";

export default function Login({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("admin123");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ token: string }>("/auth/staff/login", { method: "POST", body: JSON.stringify({ username, password }) });
      setToken(result.token);
      onLoggedIn();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "Login failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-screen">
      <div className="login-card">
        <h1>Pallivandi Admin</h1>
        <p className="muted">Anna Nagar Public School (demo) — transport office</p>
        <form onSubmit={submit}>
          <label>
            Username
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
          </label>
          <label>
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <div className="error">{error}</div>}
          <button type="submit" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
        </form>
        <p className="muted small">
          Demo logins: admin/admin123 (admin), manager/manager123 (transport manager),
          lead/lead123 (attendant lead), viewer/viewer123 (read-only).
        </p>
      </div>
    </div>
  );
}
