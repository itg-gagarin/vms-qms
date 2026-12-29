import Image from "next/image";
import type { ReactNode } from "react";
import logo from "./integra-group-logo.png";
import aisle from "./warehouse-aisle.webp";
import { getT } from "@/platform/i18n-server";
import { LanguageSwitch } from "@/components/i18n";

/**
 * Sign-in and password pages: the form on the left, a photo on the right (hidden on phones). The photo carries no text.
 * Photo: warehouse aisle by Unsplash (photo-1553413077-190dd305871c), Unsplash License, free for commercial use.
 */
export async function AuthFrame({ title, description, children, footer }: { title: string; description: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const t = await getT();
  return (
    <main className="flex min-h-[calc(100dvh-var(--stage-h,0px))] bg-muted p-3 md:p-6">
      <div className="mx-auto grid w-full max-w-6xl overflow-hidden rounded-2xl border bg-background p-2 shadow-sm md:grid-cols-2">
        <section className="flex flex-col px-5 py-6 md:px-12 md:py-10">
          <div className="flex items-center gap-3">
            <Image src={logo} alt={t("Integra Group")} className="h-7 w-auto" priority />
            <span className="border-l pl-3 text-sm font-medium leading-tight text-muted-foreground">{t("Digital NCF")}</span>
            <LanguageSwitch className="ml-auto" />
          </div>
          <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
            <h1 className="text-2xl font-semibold tracking-tight">{t(title)}</h1>
            <p className="mt-1.5 text-muted-foreground">{typeof description === "string" ? t(description) : description}</p>
            <div className="mt-8">{children}</div>
          </div>
          <p className="text-center text-xs text-muted-foreground">{footer ?? t("Accounts are created by your administrator. Ask them if you cannot sign in.")}</p>
        </section>
        <div className="relative hidden min-h-[560px] overflow-hidden rounded-xl md:block">
          <Image src={aisle} alt="" fill priority sizes="(min-width: 1152px) 560px, 50vw" placeholder="blur" className="object-cover" />
        </div>
      </div>
    </main>
  );
}
