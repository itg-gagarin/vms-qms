import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { currentUser } from "./auth";
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, makeT, type Locale } from "./i18n";

/** The person's language: their account setting when signed in, else the cookie from the sign-in page's switch. */
export const getLocale = cache(async (): Promise<Locale> => {
  const u = await currentUser();
  if (u?.locale && isLocale(u.locale)) return u.locale;
  const c = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(c) ? c : DEFAULT_LOCALE;
});

export const getT = async () => makeT(await getLocale());
