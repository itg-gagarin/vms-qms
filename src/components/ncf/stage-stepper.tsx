import { Check, X } from "lucide-react";
import type { NcfDetail } from "@/modules/ncf";
import { fmtDate } from "@/platform/util";
import { getT } from "@/platform/i18n-server";

type Step = { label: string; sub?: string; date?: Date | null };

/** Where the NCF is in its life: Draft → Approval → Sent → Supplier replied → Closed. Void stops at the step that rejected it. */
export async function StageStepper({ d }: { d: NcfDetail }) {
  const t = await getT();
  const chain = d.approvals.filter((a) => a.step_no > 0);
  const signed = chain.filter((a) => a.decision === "APPROVED").length;
  const steps: Step[] = [
    { label: t("Draft"), sub: d.current_version > 1 ? t("version {n}", { n: d.current_version }) : undefined, date: d.created_at },
    { label: t("Approval"), sub: chain.length ? t("{signed} of {total} signed", { signed, total: chain.length }) : undefined, date: d.approved_at },
    { label: t("Sent to supplier"), date: d.request?.sent_at },
    {
      label: t("Supplier replied"),
      sub: d.request?.response_working_days != null ? t("{n} working days", { n: d.request.response_working_days }) : undefined,
      date: d.request?.responded_at,
    },
    { label: t("Closed"), date: d.closed_at },
  ];
  const current = { DRAFT: 0, WAITING_APPROVAL: 1, APPROVED: 2, SENT: 3, RESPONDED: 4, CLOSED: 5, VOID: 1 }[d.status];
  const voided = d.status === "VOID";

  return (
    <ol className="flex w-full flex-col md:flex-row md:items-start" aria-label={t("NCF stage")}>
      {steps.map((s, i) => {
        const done = !voided && i < current;
        const now = !voided && i === current;
        const stopped = voided && i === current;
        const last = i === steps.length - 1;
        return (
          <li key={s.label} aria-current={now ? "step" : undefined}
            className="relative flex items-start gap-3 pb-3 last:pb-0 md:flex-1 md:flex-col md:items-center md:gap-0 md:pb-0 md:text-center">
            {/* Phones: a vertical line down the left; wider screens: a line across */}
            {!last && <span aria-hidden="true" className={`absolute left-[13px] top-7 h-[calc(100%-28px)] w-[2px] md:left-1/2 md:top-[13px] md:h-[2px] md:w-full ${done ? "bg-primary" : "bg-border"}`} />}
            <span aria-hidden="true"
              className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 font-mono text-[12px] font-semibold ${
                done ? "border-primary bg-primary text-primary-foreground"
                  : stopped ? "border-status-red bg-status-red text-white"
                  : now ? "border-primary bg-background text-tint-foreground ring-4 ring-tint"
                  : "border-input bg-background text-muted-foreground/70"
              }`}>
              {done ? <Check size={14} strokeWidth={3} /> : stopped ? <X size={13} strokeWidth={3} /> : i + 1}
            </span>
            <span className="flex min-w-0 flex-col pt-1 md:items-center md:pt-0">
            <span className={`px-1 text-[13px] leading-tight md:mt-2 ${done || now ? "font-semibold text-foreground" : stopped ? "font-semibold text-status-red" : "text-muted-foreground"}`}>
              {s.label}
              <span className="sr-only">{done ? t("(done)") : now ? t("(current)") : stopped ? t("(stopped here)") : ""}</span>
            </span>
            {(s.sub || (done && s.date)) && (
              <span className="mt-0.5 px-1 font-mono text-[11px] leading-tight text-muted-foreground">
                {[s.sub, done && s.date ? fmtDate(s.date) : null].filter(Boolean).join(" · ")}
              </span>
            )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
