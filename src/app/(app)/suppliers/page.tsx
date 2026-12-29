import { Building, Plus, Search } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ClickableRow } from "@/components/ui/clickable-row";
import { Modal } from "@/components/ui/modal";
import { ModalForm } from "@/components/ui/modal-form";
import { Submit } from "@/components/ui/action-form";
import { EmptyState, PageHead, Pager, paging, Shell, TableCard } from "@/components/ui";
import { requireUser } from "@/platform/auth";
import { hasRole } from "@/platform/access";
import { listSuppliers, SUPPLIER_ROLES } from "@/modules/suppliers";
import { fmtDate } from "@/platform/util";
import { createSupplierAction } from "./actions";
import { getT } from "@/platform/i18n-server";

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; size?: string }> }) {
  const t = await getT();
  const user = await requireUser();
  if (!hasRole(user, SUPPLIER_ROLES)) redirect("/ncf");
  const sp = await searchParams;
  const q = sp.q ?? "";
  const { page, size } = paging(sp);
  const { rows, total } = await listSuppliers(user, q, page, size);

  return (
    <Shell>
      <PageHead title={t("Supplier Master")} crumbs={[{ label: t("Purchasing") }, { label: t("Supplier Master") }]}
        sub={t("Vendors from SAP, the people who receive NCFs, and how fast each supplier replies.")}>
        <Modal label={t("Add supplier")} title={t("Add supplier")} icon={<Plus size={16} aria-hidden="true" />} buttonClassName="btn btn-commit"
          description={t("For a vendor that is not in an SAP export yet. The vendor code must match SAP.")}>
          <ModalForm action={createSupplierAction} className="flex flex-col gap-4">
            <div>
              <label htmlFor="new-code" className="label">{t("SAP vendor code")}</label>
              <input id="new-code" name="code" required minLength={3} maxLength={20} className="input num uppercase" placeholder="VLP00412" autoComplete="off" />
            </div>
            <div>
              <label htmlFor="new-name" className="label">{t("Supplier name")}</label>
              <input id="new-name" name="name" required minLength={2} className="input" placeholder={t("Name, PT")} />
            </div>
            <div className="flex justify-end"><Submit className="btn btn-commit">{t("Add supplier")}</Submit></div>
          </ModalForm>
        </Modal>
      </PageHead>

      <TableCard
        toolbar={
          <form className="flex w-full flex-wrap items-center gap-2" role="search">
            <div className="relative min-w-0 flex-[1_1_260px] sm:max-w-md">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/70" aria-hidden="true" />
              <label htmlFor="q" className="sr-only">{t("Search suppliers")}</label>
              <input id="q" name="q" defaultValue={q} className="input h-9 pl-9 md:h-9" placeholder={t("Name, vendor code, contact or email")} enterKeyHint="search" />
            </div>
            <button className="btn h-9 md:h-9">{t("Search")}</button>
            <span className="ml-auto text-[13px] text-muted-foreground">{t(total === 1 ? "{n} supplier" : "{n} suppliers", { n: total.toLocaleString("id-ID") })}</span>
          </form>
        }
        footer={<Pager total={total} page={page} size={size} base={{ q: q || undefined }} />}>
        {rows.length === 0 && <EmptyState icon={Building} title={t("No supplier matches")}>{t("Vendors arrive with the SAP export; add one here only if it is not there yet.")}</EmptyState>}
        {rows.length > 0 && (
          <>
            <ul className="divide-y divide-border md:hidden">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link href={`/suppliers/${r.id}`} className="block px-4 py-3 text-foreground no-underline active:bg-muted/50 hover:no-underline">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate font-medium">{r.name}</span>
                      <span className="num shrink-0 text-[12px] text-muted-foreground">{r.code}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-[13px] text-foreground/80">{r.email ?? r.phone ?? <span className="text-status-amber">{t("No contact")}</span>}</span>
                    <span className="num mt-0.5 block text-[12px] text-muted-foreground">
                      {t(r.ncfs === 1 ? "{n} NCF" : "{n} NCFs", { n: r.ncfs })}{r.open_ncfs ? t(" · {open_ncfs} open", { open_ncfs: r.open_ncfs }) : ""}{r.avg_wd !== null ? t(" · {avg_wd} wd avg reply", { avg_wd: r.avg_wd }) : ""}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <table className="table w-full max-md:hidden">
              <thead>
                <tr>
                  <th scope="col">{t("Vendor code")}</th>
                  <th scope="col">{t("Supplier")}</th>
                  <th scope="col">{t("NCF contact")}</th>
                  <th scope="col" className="text-right">{t("Contacts")}</th>
                  <th scope="col" className="text-right">{t("NCFs")}</th>
                  <th scope="col" className="text-right">{t("Open")}</th>
                  <th scope="col" className="text-right">{t("Avg reply")}</th>
                  <th scope="col">{t("Last NCF")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <ClickableRow key={r.id} href={`/suppliers/${r.id}`}>
                    <td className="num">{r.code}</td>
                    <td><Link href={`/suppliers/${r.id}`} className="font-medium">{r.name}</Link></td>
                    <td className="max-w-[260px] truncate text-[13px]">
                      {r.email ? <a href={`mailto:${r.email}`}>{r.email}</a> : r.phone ? <span className="num">{r.phone}</span> : <span className="text-status-amber">{t("No contact")}</span>}
                    </td>
                    <td className="num text-right">{r.contacts}</td>
                    <td className="num text-right">{r.ncfs}</td>
                    <td className="num text-right">{r.open_ncfs || ""}</td>
                    <td className="num text-right">{r.avg_wd === null ? "–" : t("{avg_wd} wd", { avg_wd: r.avg_wd })}</td>
                    <td className="num">{r.last_ncf ? fmtDate(r.last_ncf) : "–"}</td>
                  </ClickableRow>
                ))}
              </tbody>
            </table>
          </>
        )}
      </TableCard>
    </Shell>
  );
}
