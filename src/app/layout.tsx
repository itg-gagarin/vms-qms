import type { Metadata, Viewport } from "next";
import { Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { connection } from "next/server";
import { I18nProvider } from "@/components/i18n";
import { StageBanner } from "@/components/shell/stage-banner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { isStaging, STAGE_BANNER_PX } from "@/platform/environment";
import { getLocale } from "@/platform/i18n-server";
import "./globals.css";

// Typography: Plus Jakarta Sans for text and headings (Helvetica, then Arial, while it loads or if it cannot),
// Geist Mono for codes, quantities and dates. next/font serves the font files from the app itself.
const sans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta-sans",
  fallback: ["Helvetica Neue", "Helvetica", "Arial", "sans-serif"],
});
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });

const TITLE = "ITG Digital NCF";

/** On staging every tab title starts with [STAGING]; page titles use the template too. */
export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const prefix = isStaging() ? "[STAGING] " : "";
  // Tab icon: ITG in INTEC green; amber on staging, like the staging logo (public/icons).
  const icon = isStaging() ? "staging" : "prod";
  return {
    title: { default: prefix + TITLE, template: `${prefix}%s` },
    description: "ITG Digital NCF: Non Conformity Forms for Integra Group",
    icons: {
      icon: [{ url: `/icons/itg-${icon}-32.png`, sizes: "32x32", type: "image/png" }, { url: `/icons/itg-${icon}-512.png`, sizes: "512x512", type: "image/png" }],
      apple: `/icons/itg-${icon}-180.png`,
    },
  };
}

// viewport-fit=cover lets the phone action bar sit above the iPhone home indicator (env(safe-area-inset-bottom)).
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#ffffff" };

export default async function RootLayout({ children }: LayoutProps<"/">) {
  await connection();
  // Staging: the banner is fixed at the top, and --stage-h moves the page and the app's sticky bars below it.
  const locale = await getLocale();
  const stage = isStaging() ? ({ "--stage-h": `${STAGE_BANNER_PX}px` } as React.CSSProperties) : undefined;
  return (
    <html lang={locale} className={`h-full antialiased ${sans.variable} ${mono.variable}`} style={stage}>
      <body className="min-h-full bg-background pt-[var(--stage-h,0px)] text-sm text-foreground print:pt-0">
        <StageBanner />
        <I18nProvider locale={locale}><TooltipProvider delayDuration={200}>{children}</TooltipProvider></I18nProvider>
      </body>
    </html>
  );
}
