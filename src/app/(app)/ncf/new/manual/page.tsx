import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, Submit } from "@/components/ui/action-form";
import { PageHead, Section, Shell } from "@/components/ui";
import { requireUser } from "@/platform/auth";
import { hasRole, roleScopes } from "@/platform/access";
import { selectedBu, unitsFor } from "@/platform/business-units";
import { supplierChoices } from "@/modules/ncf";
import { createManualDraftAction } from "../../actions";
import { getT } from "@/platform/i18n-server";

/**
 * A manual NCF, for goods that have no MRReg or PO in SAP (owner's decision, 30 Dec 2026). QC names the supplier here;
 * the rest is typed in the draft. Same flow afterwards: sign, approvals, Purchasing, supplier reply, close.
 */
export default async function NewManualNcf() {
  const t = await getT();
  const user = await requireUser();
  if (!hasRole(user, "QC_INSPECTOR")) redirect("/ncf");
  const scopes = roleScopes(user, "QC_INSPECTOR");
  const all = await unitsFor(user);
  // A QC role without a unit (or Super Admin) may raise in any unit; otherwise only in the units of the QC role.
  const units = scopes.includes(null) ? all : all.filter((u) => scopes.includes(u.id));
  const preferred = await selectedBu(user, all);
  const suppliers = await supplierChoices();

  return (
    <Shell>
      <PageHead title={t("Manual NCF")} crumbs={[{ label: t("NCF Management"), href: "/ncf" }, { label: t("Manual NCF") }]}
        sub={t("For goods with no MRReg or PO in SAP. Type what you know; only the supplier, the problem, one item and one evidence file are needed to sign.")}>
        <Link href="/ncf/new" className="btn">{t("SAP MRReg")}</Link>
      </PageHead>
      <Section title={t("Supplier")}>
        <ActionForm action={createManualDraftAction} className="flex max-w-2xl flex-col gap-4">
          {units.length > 1 ? (
            <div>
              <label htmlFor="bu_id" className="label">{t("Business Unit")}</label>
              <select id="bu_id" name="bu_id" required defaultValue={preferred ?? ""} className="input">
                <option value="" disabled>{t("Choose the Business Unit…")}</option>
                {units.map((u) => <option key={u.id} value={u.id}>{u.code} · {u.name}</option>)}
              </select>
            </div>
          ) : (
            <input type="hidden" name="bu_id" value={units[0]?.id ?? ""} />
          )}
          <div className="flex flex-wrap gap-4">
            <div className="min-w-[260px] flex-[3_1_260px]">
              <label htmlFor="supplier_name" className="label">{t("Nama Supplier")}</label>
              <input id="supplier_name" name="supplier_name" list="supplier-list" required minLength={2} maxLength={200} autoComplete="off" className="input" autoFocus />
              <datalist id="supplier-list">
                {suppliers.map((s) => <option key={s.id} value={s.name}>{s.code ?? t("Not in SAP")}</option>)}
              </datalist>
            </div>
            <div className="min-w-[160px] flex-1">
              <label htmlFor="supplier_code" className="label">{t("Kode Vendor (if known)")}</label>
              <input id="supplier_code" name="supplier_code" maxLength={20} autoComplete="off" className="input num uppercase" />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("Pick a supplier from the list or type a new one. A new one is kept in Supplier Master, marked as not from SAP.")}
          </p>
          <div><Submit className="btn btn-advance">{t("Create manual NCF")}</Submit></div>
        </ActionForm>
      </Section>
    </Shell>
  );
}
