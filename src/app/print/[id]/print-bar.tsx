"use client";

import { useEffect } from "react";
import { useT } from "@/components/i18n";
import type { PrintLang } from "@/components/ncf/print-text";

/**
 * Back link, the form's language and the print button. `fileName` becomes the document title right before printing,
 * because the browser offers the title as the PDF file name and the dialog may open before streamed metadata arrives.
 */
export function PrintBar({ back, autoPrint = false, label, fileName, lang, langHref }: {
  back: string; autoPrint?: boolean; label: string; fileName: string; lang: PrintLang; langHref: Record<PrintLang, string>;
}) {
  const t = useT();
  const print = () => {
    document.title = fileName;
    window.print();
  };
  useEffect(() => {
    document.title = fileName;
    if (autoPrint) window.print();
  }, [autoPrint, fileName]);
  return (
    <div className="no-print mx-auto mb-2 flex w-[794px] max-w-full flex-wrap items-center justify-between gap-2 px-2">
      <a href={back}>{t("← Back")}</a>
      <div className="flex items-center gap-2">
        <span className="text-sm">{t("Form language")}</span>
        <div role="group" aria-label={t("Form language")} className="inline-flex overflow-hidden rounded-md border border-border bg-background">
          {(["id", "en"] as const).map((l) => (
            <a
              key={l}
              href={langHref[l]}
              aria-current={lang === l ? "true" : undefined}
              className={`px-3 py-1.5 text-sm no-underline ${lang === l ? "bg-primary font-semibold text-primary-foreground" : "text-foreground hover:bg-muted"}`}
            >
              {l === "id" ? "Bahasa Indonesia" : "English"}
            </a>
          ))}
        </div>
        <button className="btn btn-advance" onClick={print}>{label}</button>
      </div>
    </div>
  );
}
