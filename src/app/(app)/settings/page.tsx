import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ActionForm, Submit } from "@/components/ui/action-form";
import { Plus, Search } from "lucide-react";
import { ClickableRow } from "@/components/ui/clickable-row";
import { Modal } from "@/components/ui/modal";
import { ModalForm } from "@/components/ui/modal-form";
import { Avatar, EmptyState, PageHead, Pager, paging, Section, Shell, StatePill, TableCard, Tabs } from "@/components/ui";
import * as adm from "@/modules/admin";
import * as numbering from "@/modules/ncf/numbering";
import { ROLES } from "@/platform/access";
import { API_SCOPES, listApiKeys } from "@/platform/api-keys";
import { sapFeedHistory, sapFeedSummary, sapPullConfigured } from "@/modules/ncf/sap-feed";
import { requireUser } from "@/platform/auth";
import { hasRole, type Actor } from "@/platform/access";
import { fmtDate, wib } from "@/platform/util";
import {
  createApiKeyAction, createUserAction, syncSapNowAction, extendCalendarAction, revokeApiKeyAction, saveCategoryAction, saveChainAction, saveNumberingAction, savePositionAction, saveUnitAction,
  saveWorkflowAction, setHolidayAction,
} from "./actions";
import { getT } from "@/platform/i18n-server";

const TABS = [
  { key: "accounts", label: "Accounts & roles" },
  { key: "positions", label: "Positions" },
  { key: "chain", label: "Approval chain" },
  { key: "numbering", label: "Numbering" },
  { key: "workflow", label: "Reminders" },
  { key: "categories", label: "Categories" },
  { key: "calendar", label: "Calendar" },
  { key: "units", label: "Business units" },
  { key: "feeds", label: "Data feeds" },
  { key: "api", label: "API keys" },
] as const;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const t = await getT();
  const user = await requireUser();
  if (!hasRole(user, "SUPER_ADMIN")) redirect("/ncf");
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? "accounts";
  return (
    <Shell>
      <PageHead title={t("Master Settings")} crumbs={[{ label: t("Administration") }, { label: t("Master Settings") }]} sub={t("Every change here is written to the audit log with who made it and the old and new value.")} />
      <Tabs label={t("Settings")} items={TABS.map((t) => ({ href: `/settings?tab=${t.key}`, label: t.label, active: t.key === tab }))} />
      {tab === "accounts" && <Accounts user={user} term={sp.q ?? ""} />}
      {tab === "positions" && <Positions />}
      {tab === "chain" && <Chain />}
      {tab === "numbering" && <Numbering />}
      {tab === "workflow" && <Workflow />}
      {tab === "categories" && <Categories />}
      {tab === "calendar" && <Calendar year={Number(sp.year) || Number(wib(new Date()).date.slice(0, 4))} />}
      {tab === "units" && <Units />}
      {tab === "feeds" && <DataFeeds user={user} sp={sp} />}
      {tab === "api" && <ApiKeys user={user} />}
    </Shell>
  );
}

function Hidden({ name, value }: { name: string; value: string | number }) {
  return <input type="hidden" name={name} value={value} />;
}

function Field({ id, label, children, className = "" }: { id: string; label: string; children: ReactNode; className?: string }) {
  return <div className={className}><label htmlFor={id} className="label">{label}</label>{children}</div>;
}

// ---------- Accounts ----------

/** Accounts as a table; each row opens the person's own page. New accounts are created in a dialog. */
async function Accounts({ user, term }: { user: Actor; term: string }) {
  const [all, positions] = await Promise.all([adm.listUsers(user), adm.listPositions(true)]);
  const t = await getT();
  const roleLabel = Object.fromEntries(ROLES.map((r) => [r.role, t(r.label)]));
  const q = term.trim().toLowerCase();
  const users = q ? all.filter((u) => `${u.name} ${u.email} ${u.position ?? ""}`.toLowerCase().includes(q)) : all;
  return (
    <TableCard
      toolbar={
        <div className="flex w-full flex-wrap items-center gap-2">
          <form className="relative min-w-0 flex-[1_1_240px] sm:max-w-sm" role="search">
            <Hidden name="tab" value="accounts" />
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/70" aria-hidden="true" />
            <label htmlFor="uq" className="sr-only">{t("Search accounts")}</label>
            <input id="uq" name="q" defaultValue={term} placeholder={t("Name, email or position")} className="input h-9 pl-9 md:h-9" />
          </form>
          <span className="text-[12px] text-muted-foreground">{t("{active} active · {total} total", { active: all.filter((u) => u.active).length, total: all.length })}</span>
          <div className="ml-auto">
            <Modal label={t("New account")} title={t("New account")} icon={<Plus size={15} aria-hidden="true" />} buttonClassName="btn btn-commit"
              description={t("Roles and business units are given on the account page that opens next.")}>
              <ModalForm action={createUserAction} className="flex flex-col gap-4">
                <Field id="nu-name" label={t("Name")}><input id="nu-name" name="name" required className="input" /></Field>
                <Field id="nu-pos" label={t("Position (printed under signatures)")}>
                  <select id="nu-pos" name="position" defaultValue="" className="input">
                    <option value="">{t("No position")}</option>
                    {positions.map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
                  </select>
                </Field>
                <Field id="nu-email" label={t("Email (sign-in)")}><input id="nu-email" name="email" type="email" required className="input" autoComplete="off" /></Field>
                <Field id="nu-pw" label={t("Temporary password (8+ characters, they change it at first sign-in)")}><input id="nu-pw" name="password" type="text" minLength={8} required className="input font-mono" autoComplete="off" /></Field>
                <div className="flex justify-end"><Submit className="btn btn-commit">{t("Create account")}</Submit></div>
              </ModalForm>
            </Modal>
          </div>
        </div>
      }>
      {users.length === 0 && <EmptyState title={t("No account matches")} />}
      {users.length > 0 && (
        <table className="table w-full">
          <thead>
            <tr>
              <th scope="col">{t("Person")}</th>
              <th scope="col" className="max-md:hidden">{t("Position")}</th>
              <th scope="col">{t("Roles and business units")}</th>
              <th scope="col">{t("Status")}</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <ClickableRow key={u.id} href={`/settings/users/${u.id}`}>
                <td>
                  <div className="flex items-center gap-2.5">
                    <Avatar name={u.name} size={28} />
                    <div className="min-w-0">
                      <Link href={`/settings/users/${u.id}`} className="block font-medium">{u.name}</Link>
                      <div className="truncate text-[12px] text-muted-foreground">{u.email}</div>
                    </div>
                  </div>
                </td>
                <td className="max-md:hidden">{u.position ?? <span className="text-muted-foreground">–</span>}</td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    {u.roles.length === 0 && <span className="text-[12px] text-status-amber">{t("No role yet")}</span>}
                    {u.roles.map((r) => (
                      <span key={r.id} className="rounded-sm border border-border bg-muted/50 px-1.5 py-0.5 text-[11px] text-foreground/80">
                        {roleLabel[r.role]}{r.bu ? ` · ${r.bu}` : ""}
                      </span>
                    ))}
                  </div>
                </td>
                <td>{u.active ? <StatePill tone="emerald">{t("Active")}</StatePill> : <StatePill tone="slate">{t("Inactive")}</StatePill>}</td>
              </ClickableRow>
            ))}
          </tbody>
        </table>
      )}
    </TableCard>
  );
}

// ---------- Positions ----------

async function Positions() {
  const t = await getT();
  const list = await adm.listPositions();
  return (
    <Section flush title={t("Positions")} description={t("The list behind the Position field. The position is printed under each signature; renaming one updates the accounts, not signatures already given.")}>
      <ul className="divide-y divide-border">
        {list.map((p) => (
          <li key={p.id} className="px-4 py-2.5">
            <ActionForm action={savePositionAction} className="flex flex-wrap items-center gap-3">
              <Hidden name="id" value={p.id} />
              <input name="name" defaultValue={p.name} aria-label={t("Position name")} required className="input max-w-xs" />
              <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" name="active" defaultChecked={p.active} /> {t("In the list")}</label>
              <span className="text-[12px] text-muted-foreground">{t(p.users === 1 ? "{n} account" : "{n} accounts", { n: p.users })}</span>
              <Submit className="btn">{t("Save")}</Submit>
            </ActionForm>
          </li>
        ))}
      </ul>
      <ActionForm action={savePositionAction} resetOnOk className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-3">
        <input name="name" required placeholder={t("New position, e.g. QC Supervisor")} aria-label={t("New position")} className="input max-w-xs" />
        <Submit className="btn btn-commit">{t("Add position")}</Submit>
      </ActionForm>
    </Section>
  );
}

// ---------- Approval chain ----------

async function Chain() {
  const t = await getT();
  const [units, chains] = await Promise.all([adm.listUnits(), adm.approvalChains()]);
  const options = Object.fromEntries(await Promise.all(units.map(async (b) => [b.id, await adm.approverOptions(b.id)] as const)));
  return (
    <>
      {units.map((b) => {
        const steps = chains.filter((c) => c.bu_id === b.id);
        return (
          <Section key={b.id} title={`${b.code} · ${b.name}`} aside="QC Inspector signs first (step 0), then steps 1 to 3 in order">
            <ActionForm action={saveChainAction} className="flex flex-col gap-3">
              <Hidden name="bu_id" value={b.id} />
              {[1, 2, 3].map((i) => {
                const st = steps.find((x) => x.step_no === i);
                return (
                  <div key={i} className="grid items-end gap-3 md:grid-cols-[60px_1fr_1fr]">
                    <div className="pb-2.5 text-sm font-semibold text-muted-foreground">{t("Step {n}", { n: i })}</div>
                    <Field id={`t${b.id}${i}`} label={t("Title on the form")}><input id={`t${b.id}${i}`} name={`title_${i}`} defaultValue={st?.approver_title ?? ""} className="input" placeholder={["QC Manager", "Material WHS Manager", "GM"][i - 1]} /></Field>
                    <Field id={`a${b.id}${i}`} label={t("Approver")}>
                      <select id={`a${b.id}${i}`} name={`approver_${i}`} defaultValue={st?.approver_id ?? ""} className="input">
                        <option value="">{i === 1 ? t("Choose…") : t("No step")}</option>
                        {options[b.id].map((u) => <option key={u.id} value={u.id}>{u.name}{u.position ? ` · ${u.position}` : ""}</option>)}
                      </select>
                    </Field>
                  </div>
                );
              })}
              <p className="text-xs text-muted-foreground">{t("Only people with the NCF Approver role for this unit are listed. Changes apply to NCFs submitted from now on.")}</p>
              <div><Submit>{t("Save chain")}</Submit></div>
            </ActionForm>
          </Section>
        );
      })}
    </>
  );
}

// ---------- Numbering ----------

async function Numbering() {
  const t = await getT();
  const st = await numbering.numberingState();
  return (
    <Section title={t("NCF number (No. Komplain)")} aside={t("Next: {preview}", { preview: st.preview })}>
      <ActionForm action={saveNumberingAction} className="flex flex-col gap-4">
        <div className="grid gap-3 md:grid-cols-3">
          <Field id="format" label={t("Format")}><input id="format" name="format" defaultValue={st.format} required className="input font-mono" /></Field>
          <Field id="reset" label={t("Counter restarts")}>
            <select id="reset" name="reset" defaultValue={st.reset} className="input">
              <option value="yearly">{t("Every year")}</option>
              <option value="monthly">{t("Every month")}</option>
              <option value="never">{t("Never")}</option>
            </select>
          </Field>
          <Field id="next" label={t("Set the next number (optional)")}>
            <input id="next" name="next" type="number" min={1} placeholder={t("next is {next}", { next: st.next })} className="input" />
          </Field>
        </div>
        <div className="rounded-lg bg-muted/50 p-3 text-sm text-foreground/80">
          {t("Parts:")} <code>{"{SEQ}"}</code> {t("running number,")} <code>{"{SEQ:3}"}</code>/<code>{"{SEQ:4}"}</code> {t("padded (007),")}{" "}
          <code>{"{ROMAN}"}</code> {t("month in Roman (XI),")} <code>{"{MM}"}</code> {t("month (11),")} <code>{"{YYYY}"}</code>/<code>{"{YY}"}</code> {t("year,")}{" "}
          <code>{"{BU}"}</code> {t("business-unit code. The paper register uses")} <code>{"{SEQ}/{ROMAN}/{YYYY}"}</code>{t(", restarting every year. Numbering starts at 1 in each period. You can set the next number to any value, also lower: a number already on an NCF is skipped, so no number is ever used twice.")}
        </div>
        <div><Submit>{t("Save numbering")}</Submit></div>
      </ActionForm>
    </Section>
  );
}

// ---------- Reminders and targets ----------

async function Workflow() {
  const t = await getT();
  const values = await adm.workflowSettings();
  return (
    <Section title={t("Supplier reminders, links and targets")}>
      <ActionForm action={saveWorkflowAction} className="flex flex-col gap-4">
        <div className="grid gap-4 md:grid-cols-2">
          {adm.WORKFLOW_KEYS.map((k) => (
            <Field key={k.key} id={k.key} label={t(k.label)}>
              <input id={k.key} name={k.key} type="number" min={k.min} max={k.max} defaultValue={values[k.key]} required className="input max-w-[200px]" />
              <p className="mt-1 text-xs text-muted-foreground">{t(k.help)}</p>
            </Field>
          ))}
        </div>
        <div><Submit>{t("Save")}</Submit></div>
      </ActionForm>
    </Section>
  );
}

// ---------- Problem categories ----------

async function Categories() {
  const t = await getT();
  const cats = await adm.listCategories();
  return (
    <Section title={t("Problem categories")} aside={t("Name in Bahasa, as QC ticks it; the English name prints on English forms and the Excel workbook. Inactive ones stay on old NCFs but cannot be chosen.")}>
      <div className="flex flex-col gap-2">
        {cats.map((c) => (
          <ActionForm key={c.id} action={saveCategoryAction} className="flex flex-wrap items-center gap-3">
            <Hidden name="id" value={c.id} />
            <input name="name" defaultValue={c.name} aria-label={t("Category name")} className="input h-10 max-w-xs" />
            <input name="name_en" defaultValue={c.name_en} aria-label={t("English name")} className="input h-10 max-w-xs" />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={c.active} /> {t("Active")}</label>
            <span className="text-xs text-muted-foreground">{t(c.used === 1 ? "{n} NCF" : "{n} NCFs", { n: c.used })}</span>
            <Submit className="btn btn-commit">{t("Save")}</Submit>
          </ActionForm>
        ))}
        <ActionForm action={saveCategoryAction} resetOnOk className="mt-3 flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <input name="name" required placeholder={t("New category")} aria-label={t("New category")} className="input h-10 max-w-xs" />
          <input name="name_en" placeholder={t("English name")} aria-label={t("English name")} className="input h-10 max-w-xs" />
          <Submit className="btn btn-commit">{t("Add category")}</Submit>
        </ActionForm>
      </div>
    </Section>
  );
}

// ---------- Working calendar ----------

async function Calendar({ year }: { year: number }) {
  const t = await getT();
  const cal = await adm.calendarYear(year);
  return (
    <>
      <Section title={t("Working calendar {year}", { year })} aside={t("{days} days loaded · weekends never count", { days: cal.days })}>
        <div className="mb-4 flex gap-3 text-sm">
          <Link href={`/settings?tab=calendar&year=${year - 1}`}>← {year - 1}</Link>
          <Link href={`/settings?tab=calendar&year=${year + 1}`}>{year + 1} →</Link>
        </div>
        {cal.days === 0 ? (
          <ActionForm action={extendCalendarAction} className="flex items-center gap-3">
            <Hidden name="year" value={year} />
            <p className="text-sm text-foreground/80">{t("{year} is not in the calendar yet, so working days cannot be counted in it.", { year })}</p>
            <Submit className="btn h-10">{t("Add {year}", { year })}</Submit>
          </ActionForm>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
            <div className="min-w-0">
              <div className="label">{t("Days off in {year}", { year })}</div>
              {cal.holidays.length === 0 && <p className="text-sm text-amber-800">{t("No public holidays entered for {year}: response times count them as working days.", { year })}</p>}
              <ul className="flex flex-col">
                {cal.holidays.map((h) => (
                  <li key={h.day}>
                    <ActionForm action={setHolidayAction} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-1.5 text-[13px] first:border-t-0">
                      <Hidden name="day" value={h.day} /><Hidden name="name" value={h.name ?? ""} /><Hidden name="holiday" value="0" />
                      <span className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="num w-[82px] shrink-0">{fmtDate(h.day)}</span>
                        <span className="min-w-0">{(h.name ?? "").replace(/^Cuti bersama · /, "")}</span>
                        {h.kind === "NATIONAL" && <StatePill tone="red">{t("Libur nasional")}</StatePill>}
                        {h.kind === "CUTI_BERSAMA" && <StatePill tone="amber">{t("Cuti bersama")}</StatePill>}
                        {h.kind === "COMPANY" && <StatePill tone="indigo">{t("Company")}</StatePill>}
                        {h.weekend && <span className="text-[12px] text-muted-foreground">{t("weekend")}</span>}
                      </span>
                      {!h.weekend && <Submit className="btn h-7 px-2 text-xs md:h-7">{t("Make working day")}</Submit>}
                    </ActionForm>
                  </li>
                ))}
              </ul>
            </div>
            <ActionForm action={setHolidayAction} resetOnOk className="flex flex-col gap-3 self-start rounded-lg border border-border p-4">
              <div className="h2">{t("Add a holiday")}</div>
              <p className="text-[12px] text-muted-foreground">{t("Indonesian national holidays and cuti bersama for 2026 and 2027 are loaded from the SKB 3 Menteri. Add company days off here.")}</p>
              <Hidden name="holiday" value="1" />
              <Field id="hday" label={t("Date")}><input id="hday" name="day" type="date" min={`${year}-01-01`} max={`${year}-12-31`} required className="input" /></Field>
              <Field id="hname" label={t("Holiday name")}><input id="hname" name="name" required className="input" placeholder={t("e.g. Ulang tahun perusahaan")} /></Field>
              <div><Submit>{t("Add holiday")}</Submit></div>
            </ActionForm>
          </div>
        )}
      </Section>
    </>
  );
}

// ---------- Business units ----------

async function Units() {
  const t = await getT();
  const units = await adm.listUnits();
  return (
    <Section title={t("Business units")} description={t("Each unit has its own QC, approvers and approval chain. The SAP branch (BPLId) routes receipts from the SAP feed to the unit; receipts of an unmapped branch go to the default unit.")}>
      <div className="flex flex-col gap-2">
        {units.map((b) => (
          <ActionForm key={b.id} action={saveUnitAction} className="flex flex-wrap items-center gap-3">
            <Hidden name="id" value={b.id} />
            <input name="code" defaultValue={b.code} aria-label={t("Code")} className="input h-10 w-40 font-mono" />
            <input name="name" defaultValue={b.name} aria-label={t("Name")} className="input h-10 max-w-sm" />
            <input name="sap_branch" type="number" min={0} defaultValue={b.sap_branch_id ?? ""} placeholder={t("SAP branch")} aria-label={t("SAP branch (BPLId)")} title={t("SAP branch (BPLId) whose receipts belong to this unit")} className="input h-10 w-32 font-mono" />
            <span className="text-xs text-muted-foreground">{t(b.ncfs === 1 ? "{n} NCF" : "{n} NCFs", { n: b.ncfs })}</span>
            <Submit className="btn btn-commit">{t("Save")}</Submit>
          </ActionForm>
        ))}
        <ActionForm action={saveUnitAction} resetOnOk className="mt-3 flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <input name="code" required placeholder="CODE" aria-label={t("New unit code")} className="input h-10 w-40 font-mono" />
          <input name="name" required placeholder={t("Name")} aria-label={t("New unit name")} className="input h-10 max-w-sm" />
          <input name="sap_branch" type="number" min={0} placeholder={t("SAP branch")} aria-label={t("New unit SAP branch (BPLId)")} className="input h-10 w-32 font-mono" />
          <Submit className="btn btn-commit">{t("Add unit")}</Submit>
        </ActionForm>
      </div>
    </Section>
  );
}

// ---------- Data feeds ----------

/**
 * Where receipts come from: SAP (Integra Group) today, MIS (the other units) next. Each pull is listed; by default only
 * the ones that added or changed something, so the list says when data arrived and what it was.
 */
async function DataFeeds({ user, sp }: { user: Actor; sp: Record<string, string | undefined> }) {
  const t = await getT();
  const all = sp.show === "all";
  const { page, size } = paging(sp);
  const [summary, history] = await Promise.all([sapFeedSummary(user), sapFeedHistory(user, { page, size, changesOnly: !all })]);
  const pull = sapPullConfigured();
  const scheduleOff = process.env.SAP_FEED_SCHEDULE === "off";
  const base = process.env.APP_URL ?? "";
  const at = (d: Date | null) => (d ? `${fmtDate(d)} ${wib(d).time} WIB` : "–");
  const receiptLinks = (list: string[]) => (
    <div className="flex flex-wrap gap-1.5">
      {list.map((m) => <Link key={m} href={`/ncf/new?q=${m}`} className="num rounded-md border px-1.5 py-0.5 no-underline hover:bg-accent hover:no-underline">{m}</Link>)}
    </div>
  );
  return (
    <>
      <Section title={t("Sources")} description={t("Each source brings MRReg and their POs into the platform, for one or more business units. The platform keeps its own copy, so a source being offline never removes data.")}>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold">{t("SAP Business One")}</div>
                <div className="text-sm text-muted-foreground">{summary.unit ? t("for {unit}", { unit: summary.unit }) : t("for the default unit")}</div>
              </div>
              {pull ? <StatePill tone="emerald">{t("Connected")}</StatePill> : <StatePill tone="slate">{t("Not set")}</StatePill>}
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <div><dt className="text-muted-foreground">{t("How")}</dt><dd>{t("The platform asks the n8n webhook")}</dd></div>
              <div><dt className="text-muted-foreground">{t("When")}</dt><dd>{scheduleOff ? t("Only on Sync now") : t("Every 30 min, Mon–Sat 06:00–21:00 WIB")}</dd></div>
              <div><dt className="text-muted-foreground">{t("Last pull")}</dt><dd className="num">{at(summary.last_pull)}</dd></div>
              <div><dt className="text-muted-foreground">{t("Last new or changed data")}</dt><dd className="num">{at(summary.last_change)}</dd></div>
              <div><dt className="text-muted-foreground">{t("Receipts from SAP")}</dt><dd className="num">{summary.receipts}</dd></div>
            </dl>
            {pull
              ? <ActionForm action={syncSapNowAction}><Submit className="btn btn-commit">{t("Sync now")}</Submit></ActionForm>
              : <p className="text-sm text-muted-foreground">{t("Set SAP_FEED_URL and SAP_FEED_API_KEY on the server to connect it.")}</p>}
          </div>
          <div className="flex flex-col gap-2 rounded-lg border border-dashed p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold">{t("MIS")}</div>
                <div className="text-sm text-muted-foreground">{t("for the other business units")}</div>
              </div>
              <StatePill tone="slate">{t("Planned")}</StatePill>
            </div>
            <p className="text-sm text-muted-foreground">{t("Integra's own ERP. It will appear here, with its own history, once it is connected.")}</p>
          </div>
        </div>
      </Section>

      <Section flush title={t("SAP history")} description={t("Each pull from SAP: what it added, what changed since the last pull, and what it could not use. Open Details for the receipts.")}>
        <div className="px-4 pt-3 sm:px-5">
          <Tabs label={t("History filter")} items={[
            { href: "/settings?tab=feeds", label: t("With changes"), active: !all },
            { href: "/settings?tab=feeds&show=all", label: t("All pulls"), active: all },
          ]} />
        </div>
        {history.rows.length === 0 ? (
          <EmptyState title={all ? t("No pull yet") : t("No changes yet")}>{all ? t("Pulls show here once the source is connected.") : t("Pulls that added or changed receipts show here. See All pulls for every run.")}</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="table w-full">
              <thead><tr>
                <th scope="col">{t("When")}</th><th scope="col">{t("Started by")}</th><th scope="col" className="text-right">{t("Rows")}</th>
                <th scope="col" className="text-right">{t("New")}</th><th scope="col" className="text-right">{t("Changed")}</th><th scope="col" className="text-right">{t("Unchanged")}</th>
                <th scope="col" className="text-right">{t("Skipped")}</th><th scope="col"><span className="sr-only">{t("Details")}</span></th>
              </tr></thead>
              <tbody>
                {history.rows.map((b) => {
                  const has = b.new_receipts.length + b.changed_receipts.length + b.skipped_rows.length > 0 || !!b.error;
                  return (
                    <tr key={b.id}>
                      <td className="num whitespace-nowrap">{at(b.received_at)}</td>
                      <td>{b.origin === "pull" ? (b.by ? t("Sync now · {by}", { by: b.by }) : t("Schedule")) : t("n8n push")}</td>
                      <td className="num text-right">{b.rows}</td>
                      <td className="num text-right">{b.inserted ? <span className="font-semibold text-tint-foreground">{b.inserted}</span> : 0}</td>
                      <td className="num text-right">{b.changed}</td>
                      <td className="num text-right text-muted-foreground">{b.unchanged ?? "–"}</td>
                      <td className="num text-right">{b.error ? <span className="font-sans text-status-red">{t("Failed")}</span> : b.skipped ? <span className="text-status-red">{b.skipped}</span> : 0}</td>
                      <td className="text-right">
                        {has && (
                          <Modal label={t("Details")} buttonClassName="btn h-7 px-2.5 md:h-7" title={t("SAP pull · {received_at}", { received_at: at(b.received_at) })}
                            description={`${b.rows} rows${b.window_from ? `, receipts registered ${b.window_from} to ${b.window_to}` : ""}.`}>
                            <div className="flex flex-col gap-4 text-sm">
                              {b.error && <p className="text-status-red">{b.error}</p>}
                              {b.new_receipts.length > 0 && <div><div className="mb-1.5 font-medium">{t("New receipts ({n})", { n: b.new_receipts.length })}</div>{receiptLinks(b.new_receipts)}</div>}
                              {b.changed_receipts.length > 0 && <div><div className="mb-1.5 font-medium">{t("Changed in SAP ({n})", { n: b.changed_receipts.length })}</div>{receiptLinks(b.changed_receipts)}</div>}
                              {b.skipped_rows.length > 0 && (
                                <div><div className="mb-1.5 font-medium">{t("Skipped rows ({n})", { n: b.skipped_rows.length })}</div>
                                  <ul className="flex flex-col gap-1">{b.skipped_rows.map((x, i) => <li key={i}><span className="num">{x.mrreg || `row ${x.row + 1}`}</span> · {x.reason}</li>)}</ul>
                                </div>
                              )}
                              {b.unmapped && <p className="text-muted-foreground">{t("SAP branches with no unit:")} <span className="num">{b.unmapped}</span></p>}
                            </div>
                          </Modal>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager total={history.total} page={history.page} size={history.size} base={{ tab: "feeds", show: all ? "all" : undefined }} />
      </Section>

      <details className="rounded-xl border bg-card p-4 text-sm shadow-sm">
        <summary className="cursor-pointer font-medium">{t("Push instead of pull (optional, for n8n or another system)")}</summary>
        <div className="mt-3 flex flex-col gap-2">
          <p className="text-muted-foreground">{t("Not needed today: the platform pulls from n8n. If a system should send receipts to the platform instead, make an")} <b>{t("Import")}</b> {t("key in API keys and post the rows here.")}</p>
          <pre className="overflow-x-auto rounded-md bg-muted/50 p-3 font-mono text-[12px] leading-relaxed">{`POST ${base}/api/import/sap/mrreg
X-API-Key: vms_xxxxxxxx_…   (Import key)
{ "rows": [ { "No. MRReg": 260014520, "MRReg Line": 1, … } ] }`}</pre>
        </div>
      </details>
    </>
  );
}

// ---------- API keys ----------

/** Keys for other systems that call the platform: the VMS reads (Read), a system that pushes receipts (Import). */
async function ApiKeys({ user }: { user: Actor }) {
  const t = await getT();
  const keys = await listApiKeys(user);
  const base = process.env.APP_URL ?? "";
  return (
    <>
      <Section title={t("Who needs a key")}>
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
          <li>{t("A key lets")} <b>{t("another system call this platform")}</b>{t(". People never need one, and the SAP feed does not either: the platform calls n8n with n8n's own key, kept on the server (see Data feeds).")}</li>
          <li><b>{t("Read")}</b>{t(": the VMS, to read NCF rows and supplier responsiveness (")}<code>{"/api/v1"}</code>).</li>
          <li><b>{t("Import")}</b>{t(": only if a system should")} <i>{t("push")}</i> {t("receipts to the platform instead of being pulled. Not used today.")}</li>
          <li>{t("Make one key per system, so each can be revoked on its own. The key is shown once; copy it into that system.")}</li>
        </ul>
      </Section>
      <Section flush title={t("API keys")}>
        {keys.length === 0 ? <EmptyState title={t("No key yet")}>{t("Make one when the VMS (or another system) is ready to connect.")}</EmptyState> : (
          <table className="table w-full">
            <thead><tr><th scope="col">{t("Name")}</th><th scope="col">{t("Scope")}</th><th scope="col">{t("Key starts")}</th><th scope="col">{t("Made")}</th><th scope="col">{t("Last used")}</th><th scope="col">{t("Status")}</th><th scope="col"><span className="sr-only">{t("Revoke")}</span></th></tr></thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id}>
                  <td className="font-medium">{k.name}</td>
                  <td>{k.scope === "import" ? <StatePill tone="indigo">{t("Import")}</StatePill> : <StatePill tone="slate">{t("Read")}</StatePill>}</td>
                  <td className="num">vms_{k.prefix}_…</td>
                  <td className="num">{fmtDate(k.created_at)} <span className="font-sans text-muted-foreground">· {k.created_by}</span></td>
                  <td className="num">{k.last_used_at ? fmtDate(k.last_used_at) : <span className="font-sans text-muted-foreground">{t("never")}</span>}</td>
                  <td>{k.revoked_at ? <StatePill tone="slate">{t("Revoked")}</StatePill> : <StatePill tone="emerald">{t("Active")}</StatePill>}</td>
                  <td className="text-right">
                    {!k.revoked_at && (
                      <ActionForm action={revokeApiKeyAction}>
                        <Hidden name="id" value={k.id} />
                        <Submit className="btn h-7 px-2.5 text-red-700 hover:bg-red-50 md:h-7">{t("Revoke")}</Submit>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <ActionForm action={createApiKeyAction} className="border-t border-border px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <input name="name" required minLength={2} placeholder={t("Which system, e.g. VMS reports")} aria-label={t("Key name")} className="input max-w-xs" />
            <select name="scope" defaultValue="read" aria-label={t("What the key may do")} className="input w-auto">
              {API_SCOPES.map((x) => <option key={x.scope} value={x.scope}>{t(x.label)}: {t(x.hint)}</option>)}
            </select>
            <Submit className="btn btn-commit">{t("Make key")}</Submit>
          </div>
        </ActionForm>
      </Section>
      <Section title={t("How the VMS reads the data")}>
        <div className="flex flex-col gap-3 text-[13px]">
          <p>{t("Send the key in the")} <code>{"Authorization: Bearer"}</code> {t("header (or")} <code>{"X-API-Key"}</code>{t("). Dates are the day the NCF was raised (WIB). Drafts are not included.")}</p>
          <pre className="overflow-x-auto rounded-md bg-muted/50 p-3 font-mono text-[12px] leading-relaxed">{`GET ${base}/api/v1/ncfs?from=2026-01-01&to=2026-12-31&status=CLOSED&supplier=VLP00412&bu=INTEGRA&page=1&size=100
GET ${base}/api/v1/responsiveness?from=2026-01-01&to=2026-12-31&bu=INTEGRA`}</pre>
          <p className="text-muted-foreground"><code>{"/ncfs"}</code> {t("returns rows with items and every timestamp (raised, submitted, approved, sent, reply received, closed) and the working-day figures.")} <code>{"/responsiveness"}</code> {t("returns the Reports page figures: summary, per supplier, per month, per status and per category.")}</p>
        </div>
      </Section>
    </>
  );
}
