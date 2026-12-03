import { useState } from "react";
import { useI18n } from "./i18n.js";

/** Reads the given text aloud via the Web Speech API — for a parent who
 * can't easily read the screen (low literacy, bright sunlight, driving).
 * Silently does nothing if the browser has no speech synthesis support. */
export default function VoiceButton({ text }: { text: string }) {
  const { t, locale } = useI18n();
  const [speaking, setSpeaking] = useState(false);
  const supported = typeof window !== "undefined" && "speechSynthesis" in window;

  function listen() {
    if (!supported) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = locale === "ta" ? "ta-IN" : "en-IN";
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  }
  function stop() {
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  }

  if (!supported) return null;
  return (
    <button className="voice-btn" onClick={speaking ? stop : listen} aria-label={speaking ? t("voice.stop") : t("voice.listen")}>
      {speaking ? "⏹ " + t("voice.stop") : "🔊 " + t("voice.listen")}
    </button>
  );
}
