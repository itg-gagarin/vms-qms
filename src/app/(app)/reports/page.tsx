import { redirect } from "next/navigation";
import { BarList, ColumnChart, StatTile } from "@/components/ui/charts";
import { Download } from "lucide-react";
import { Banner, PageHead, Pager, paging, Section, Shell } from "@/components/ui";
import { requireUser } from "@/platform/auth";
import { selectedBu } from "@/platform/business-units";
import { hasRole } from "@/platform/access";
import { isNcfStatus, STATUS_LABEL, type NcfStatus } from "@/modules/ncf/labels";
import { dashboard, REPORT_ROLES, supplierOptions, type ReportFilter } from "@/modules/ncf/reports";
import { AppError, wib } from "@/platform/util";
import { getLocale, getT } from "@/platform/i18n-server";

const ORDER: NcfStatus[] = ["DRAFT", "WAITING_APPROVAL", "APPROVED", "SENT", "RESPONDED", "CLOSED", "VOID"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const t = await getT();
  const user = await requireUser();
  if (!hasRole(user, REPORT_ROLES)) redirect("/ncf");
  const sp = await searchParams;
  const today = wib(new Date()).date;
  const filter: ReportFilter = {
    from: sp.from || `${today.slice(0, 4)}-01-01`,
    to: sp.to || today,
    status: isNcfStatus(sp.status) ? sp.status : undefined,
    supplierId: sp.supplier ? Number(sp.supplier) : undefined,
    buId: await selectedBu(user),
  };
  const suppliers = await supplierOptions(user);
  let data: Awaited<ReturnType<typeof dashboard>> | null = null;
  let error = "";
  try {
    data = await dashboard(user, filter);
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    error = e.message;
  }
  const qs = new URLSearchParams(Object.entries({ from: filter.from, to: filter.to, status: filter.status ?? "", supplier: sp.supplier ?? "" }).filter(([, v]) => v));

  return (
    <Shell>
      <PageHead title={t("NCF Reports")} crumbs={[{ label: t("Analytics") }, { label: t("NCF Reports") }]} sub={t("How fast suppliers reply, and how fast we approve and send. Response times count working days.")}>
        <a href={`/api/ncf/export?${qs}`} className="btn"><Download size={16} aria-hidden="true" /> {t("Export Excel")}</a>
      </PageHead>

      {/* Filters in one row above the figures */}
      <form className="card flex flex-wrap items-end gap-3 p-4" role="search">
        <div><label htmlFor="from" className="label">{t("From")}</label><input id="from" name="from" type="date" defaultValue={filter.from} className="input h-10" /></div>
        <div><label htmlFor="to" className="label">{t("To")}</label><input id="to" name="to" type="date" defaultValue={filter.to} className="input h-10" /></div>
        <div className="min-w-[200px]">
          <label htmlFor="supplier" className="label">{t("Supplier")}</label>
          <select id="supplier" name="supplier" defaultValue={sp.supplier ?? ""} className="input h-10">
            <option value="">{t("All suppliers")}</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div className="min-w-[180px]">
          <label htmlFor="status" className="label">{t("Status")}</label>
          <select id="status" name="status" defaultValue={filter.status ?? ""} className="input h-10">
            <option value="">{t("All statuses")}</option>
            {ORDER.map((s) => <option key={s} value={s}>{t(STATUS_LABEL[s])}</option>)}
          </select>
        </div>
        <button className="btn h-10">{t("Apply")}</button>
        <p className="w-full text-xs text-muted-foreground">{t("Period is the date the NCF was raised. Export uses the same filters.")}</p>
      </form>

      {error && <Banner kind="error">{error}</Banner>}
      {data && <Figures data={data} {...paging(sp)} base={Object.fromEntries(qs)} />}
    </Shell>
  );
}

async function Figures({ data, page, size, base }: { data: Awaited<ReturnType<typeof dashboard>>; page: number; size: number; base: Record<string, string> }) {
  const t = await getT();
  const en = (await getLocale()) === "en";
  const { kpi, target } = data;
  const onTimePct = kpi.responded ? Math.round((100 * kpi.on_time) / kpi.responded) : null;
  const month = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(2, 4)}`;
  const statusCount = new Map(data.byStatus.map((s) => [s.status, s.n]));
  return (
    <>
      <section className="grid gap-4 md:grid-cols-[1.2fr_2fr]" aria-label={t("Supplier responsiveness")}>
        <div className="flex flex-col justify-between gap-3 rounded-xl border bg-card shadow-sm p-5">
          <div className="text-xs font-medium text-muted-foreground">{t("Median supplier response")}</div>
          <div className="text-4xl leading-none font-semibold tabular-nums">
            {kpi.median_wd ?? "–"}<span className="ml-1 text-[18px] font-medium text-muted-foreground">{t("working days")}</span>
          </div>
          <div className="text-[13px] text-muted-foreground">
            {t(kpi.responded === 1 ? "{n} reply · average {avg} wd" : "{n} replies · average {avg} wd", { n: kpi.responded, avg: kpi.avg_wd ?? "–" })}
            {onTimePct !== null && <> · {t("{pct}% within the {target}-day target", { pct: onTimePct, target })}</>}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <StatTile label={t("NCFs raised")} value={kpi.raised} sub={t("{closed} closed · {void} void", { closed: kpi.closed, void: kpi.void })} />
          <StatTile label={t("Open now")} value={kpi.open} sub={t("not closed or void")} />
          <StatTile label={t("Waiting on supplier")} value={kpi.waiting} tone={kpi.waiting_late ? "warn" : "default"}
            sub={kpi.waiting ? t("{waiting_late} over {target} wd · oldest {oldest_wd} wd", { waiting_late: kpi.waiting_late, target, oldest_wd: kpi.oldest_wd }) : "none"} />
          <StatTile label={t("Approval time")} value={kpi.approval_wd ?? "–"} sub={t("avg working days, submit → GM signed")} />
          <StatTile label={t("Time to send")} value={kpi.send_wd ?? "–"} sub={t("avg working days, approved → sent")} />
          <StatTile label={t("Defect rate")} value={kpi.defect_rate === null ? "–" : `${kpi.defect_rate}%`} sub={t("defects ÷ samples inspected")} />
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title={t("NCFs raised per month")}>
          <ColumnChart label={t("NCFs raised per month")} unit=""
            data={data.monthly.map((m) => ({ label: month(m.month), value: m.raised, title: t(m.raised === 1 ? "{month}: {n} NCF" : "{month}: {n} NCFs", { month: month(m.month), n: m.raised }) }))} />
        </Section>
        <Section title={t("Average supplier response per month")} aside="working days, by month raised">
          <ColumnChart label={t("Average supplier response per month, working days")} unit={` ${t("wd")}`}
            data={data.monthly.map((m) => ({
              label: month(m.month), value: m.avg_wd,
              title: m.avg_wd === null ? `${month(m.month)}: no replies yet` : `${month(m.month)}: ${m.avg_wd} wd average over ${m.responded} repl${m.responded === 1 ? "y" : "ies"}`,
            }))} />
        </Section>
      </div>

      <Section flush title={t("Supplier responsiveness")} aside={t("longest delay first, unanswered included · target {target} working days", { target })}>
        <ul className="divide-y divide-border md:hidden">
          {data.suppliers.length === 0 && <li className="px-4 py-6 text-center text-muted-foreground">{t("No NCFs in this period.")}</li>}
          {data.suppliers.slice((page - 1) * size, page * size).map((s) => (
            <li key={s.id} className="px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-medium">{s.name}</span>
                <span className={`num shrink-0 font-semibold ${s.avg_wd !== null && s.avg_wd > target ? "text-red-700" : ""}`}>{s.avg_wd === null ? "–" : t("{avg_wd} wd avg", { avg_wd: s.avg_wd })}</span>
              </div>
              <div className="num mt-0.5 text-[12px] text-muted-foreground">
                {t("{ncfs} NCF · {replied} replied · slowest {slowest}", { ncfs: s.ncfs, replied: s.responded, slowest: s.max_wd === null ? "–" : t("{n} wd", { n: s.max_wd }) })}
                {s.responded ? t(" · {n}% on target", { n: Math.round((100 * s.on_time) / s.responded) }) : ""}
              </div>
              {s.waiting > 0 && (
                <div className={`num text-[12px] ${s.oldest_wait !== null && s.oldest_wait > target ? "font-semibold text-red-700" : "text-muted-foreground"}`}>
                  {t("Waiting now: {n} · oldest {oldest} wd", { n: s.waiting, oldest: s.oldest_wait })}
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="max-h-[70vh] overflow-auto max-md:hidden">
          <table className="table w-full text-[13px]">
            <thead>
              <tr>
                <th scope="col">{t("Supplier")}</th>
                <th scope="col" className="text-right">{t("NCFs")}</th>
                <th scope="col" className="text-right">{t("Replied")}</th>
                <th scope="col" className="text-right">{t("Avg response")}</th>
                <th scope="col" className="text-right">{t("Slowest")}</th>
                <th scope="col" className="text-right">{t("Within target")}</th>
                <th scope="col" className="text-right">{t("Waiting now")}</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {data.suppliers.length === 0 && <tr><td colSpan={7} className="py-6 text-center text-muted-foreground">{t("No NCFs in this period.")}</td></tr>}
              {data.suppliers.slice((page - 1) * size, page * size).map((s) => (
                <tr key={s.id}>
                  <td className="font-medium">{s.name}</td>
                  <td className="text-right">{s.ncfs}</td>
                  <td className="text-right">{s.responded}</td>
                  <td className={`text-right font-semibold ${s.avg_wd !== null && s.avg_wd > target ? "text-red-700" : ""}`}>{s.avg_wd === null ? "–" : t("{avg_wd} wd", { avg_wd: s.avg_wd })}</td>
                  <td className="text-right">{s.max_wd === null ? "–" : t("{max_wd} wd", { max_wd: s.max_wd })}</td>
                  <td className="text-right">{s.responded ? `${Math.round((100 * s.on_time) / s.responded)}%` : "–"}</td>
                  <td className={`text-right ${s.oldest_wait !== null && s.oldest_wait > target ? "font-semibold text-red-700" : ""}`}>
                    {s.waiting ? t("{waiting} · oldest {oldest_wait} wd", { waiting: s.waiting, oldest_wait: s.oldest_wait }) : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div><Pager total={data.suppliers.length} page={page} size={size} base={base} /></div>
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title={t("By status")}>
          <BarList rows={ORDER.filter((s) => statusCount.has(s)).map((s) => ({ key: STATUS_LABEL[s], label: t(STATUS_LABEL[s]), value: statusCount.get(s)! }))} />
        </Section>
        <Section title={t("By reason")} aside={t("An NCF with several reasons counts under each.")}>
          <BarList rows={data.categories.map((c) => ({ key: c.name, label: c.name === "Not set" ? t("Not set") : en ? c.name_en : c.name, value: c.n }))} />
        </Section>
      </div>
    </>
  );
}
