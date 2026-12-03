import en from "./en.json" with { type: "json" };
import ta from "./ta.json" with { type: "json" };
import type { Locale } from "../config.js";

export const translations: Record<Locale, Record<string, string>> = { en, ta };

export function t(locale: Locale, key: string, params?: Record<string, string | number>): string {
  const dict = translations[locale] ?? translations.en;
  let str = dict[key] ?? translations.en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      str = str.replaceAll(`{${k}}`, String(v));
    }
  }
  return str;
}
