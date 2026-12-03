import { createContext, useContext, useState, type ReactNode } from "react";
import { t as translate, SUPPORTED_LOCALES, DEFAULT_LOCALE, type Locale } from "@pallivandi/shared";

const LOCALE_KEY = "pallivandi_driver_locale";

interface I18nValue {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: string, params?: Record<string, string>) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

function loadLocale(): Locale {
  const saved = localStorage.getItem(LOCALE_KEY) as Locale | null;
  return saved && SUPPORTED_LOCALES.includes(saved) ? saved : DEFAULT_LOCALE;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(loadLocale());
  const setLocale = (l: Locale) => {
    localStorage.setItem(LOCALE_KEY, l);
    setLocaleState(l);
  };
  const value: I18nValue = { locale, setLocale, t: (key, params) => translate(locale, key, params) };
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}
