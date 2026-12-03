import { useState } from "react";
import { api, setSession, ApiError } from "./api.js";
import { useI18n } from "./i18n.js";

export default function Login({ onLoggedIn }: { onLoggedIn: () => void }) {
  const { t, locale, setLocale } = useI18n();
  const [phone, setPhone] = useState("+919840000001");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function sendOtp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ ok: boolean; devCode?: string }>("/auth/otp/request", { method: "POST", body: JSON.stringify({ phone, purpose: "staff_login" }) });
      setDevCode(result.devCode ?? null);
      setStep("otp");
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "error");
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const deviceBindingId = `phone-${phone}`;
      const result = await api<{ token: string; role: string; name: string }>("/auth/otp/verify", { method: "POST", body: JSON.stringify({ phone, purpose: "staff_login", code, deviceBindingId }) });
      setSession(result.token, result.role, result.name);
      onLoggedIn();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="screen login-screen">
      <div className="locale-toggle">
        <button className={locale === "ta" ? "locale-btn active" : "locale-btn"} onClick={() => setLocale("ta")}>தமிழ்</button>
        <button className={locale === "en" ? "locale-btn active" : "locale-btn"} onClick={() => setLocale("en")}>English</button>
      </div>
      <h1 className="brand-title">Pallivandi Driver</h1>
      {step === "phone" ? (
        <form onSubmit={sendOtp} className="big-form">
          <label className="big-label">{t("auth.enterPhone")}</label>
          <input className="big-input" value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" autoFocus />
          {error && <div className="error">{error}</div>}
          <button className="big-button" disabled={busy} type="submit">{t("auth.sendOtp")}</button>
        </form>
      ) : (
        <form onSubmit={verify} className="big-form">
          <label className="big-label">{t("auth.enterOtp")}</label>
          <input className="big-input" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoFocus />
          {devCode && <div className="muted small">Demo mode — your code is {devCode}</div>}
          {error && <div className="error">{error}</div>}
          <button className="big-button" disabled={busy} type="submit">{t("auth.verify")}</button>
        </form>
      )}
    </div>
  );
}
