"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useMemo, useTransition, type ReactNode } from "react";
import { DEFAULT_LOCALE, LOCALE_NAMES, LOCALES, makeT, type Locale, type T } from "@/platform/i18n";

const Ctx = createContext<Locale>(DEFAULT_LOCALE);

/** Set once in the root layout from the person's language; client components read it with useT(). */
export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <Ctx value={locale}>{children}</Ctx>;
}

export function useLocale() {
  return useContext(Ctx);
}

export function useT(): T {
  const locale = useContext(Ctx);
  return useMemo(() => makeT(locale), [locale]);
}

/** Saves the language and redraws the page in it. */
export function useSetLocale() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const set = (locale: Locale) =>
    start(async () => {
      await fetch("/api/locale", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ locale }) });
      router.refresh();
    });
  return { set, pending };
}

/** ID | EN: in the top bar of every page, and on the sign-in and password pages. */
export function LanguageSwitch({ className = "" }: { className?: string }) {
  const locale = useLocale();
  const { set, pending } = useSetLocale();
  return (
    <div role="group" aria-label="Language / Bahasa" className={`inline-flex rounded-md border p-0.5 text-xs ${className}`}>
      {LOCALES.map((l) => (
        <button key={l} type="button" disabled={pending} aria-pressed={l === locale} title={LOCALE_NAMES[l]} onClick={() => l !== locale && set(l)}
          className={`rounded px-2 py-1 font-medium ${l === locale ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
