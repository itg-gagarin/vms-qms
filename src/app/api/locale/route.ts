import { NextResponse, type NextRequest } from "next/server";
import { setOwnLocale } from "@/modules/admin";
import { currentUser } from "@/platform/auth";
import { isLocale, LOCALE_COOKIE } from "@/platform/i18n";

// The language switch (account menu and sign-in page): saved on the account when signed in, and in a cookie for the
// sign-in page. A preference only; it changes no record.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const locale = (body as { locale?: unknown }).locale;
  if (!isLocale(locale)) return NextResponse.json({ error: "Unknown language." }, { status: 400 });
  const user = await currentUser();
  if (user) await setOwnLocale(user, locale);
  const res = NextResponse.json({ locale });
  res.cookies.set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  return res;
}
