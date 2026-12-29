// The app's own text in Bahasa Indonesia or English. Screens are written in English; t() looks the English text up in
// the Indonesian dictionary (i18n-id.ts). A key may hold {name} placeholders, filled from vars. Messages built by the
// modules with values in them (an AppError naming an NCF or a count) are matched against those keys as templates, so
// modules keep English and every message still shows in the person's language. Missing text falls back to English.
// No server imports here: client components use it through components/i18n.tsx.
import { ID } from "./i18n-id";

export const LOCALES = ["id", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "id";
export const LOCALE_COOKIE = "lang";
export const LOCALE_NAMES: Record<Locale, string> = { id: "Bahasa Indonesia", en: "English" };
export const isLocale = (v: unknown): v is Locale => v === "id" || v === "en";

type Vars = Record<string, string | number | null | undefined>;
export type T = (text: string, vars?: Vars) => string;

const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m) + "") : s);

// Keys with placeholders, as patterns for messages that arrive already filled in.
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const templates: [RegExp, string[], string][] = Object.entries(ID)
  // a key needs words of its own around the placeholders, or it would match every message
  .filter(([k]) => /\{\w+\}/.test(k) && /[A-Za-z]{2}/.test(k.replace(/\{\w+\}/g, "")))
  .map(([k, v]) => {
    const names: string[] = [];
    const pattern = k.split(/(\{\w+\})/).map((part) => {
      const m = /^\{(\w+)\}$/.exec(part);
      if (!m) return escape(part);
      names.push(m[1]);
      return "([\\s\\S]+?)";
    }).join("");
    return [new RegExp(`^${pattern}$`), names, v] as [RegExp, string[], string];
  })
  // the most specific first: "at least {n} characters" before "at least {n}"
  .sort((a, b) => b[0].source.replace(/\(\[\\s\\S\]\+\?\)/g, "").length - a[0].source.replace(/\(\[\\s\\S\]\+\?\)/g, "").length);

export function translate(locale: Locale, text: string, vars?: Vars): string {
  if (locale === "en" || !text) return fill(text, vars);
  const hit = ID[text];
  if (hit !== undefined) return fill(hit, vars);
  for (const [re, names, target] of templates) {
    const m = re.exec(text);
    if (m) return fill(target, Object.fromEntries(names.map((n, i) => [n, translate(locale, m[i + 1])])));
  }
  return fill(text, vars);
}

export const makeT = (locale: Locale): T => (text, vars) => translate(locale, text, vars);
