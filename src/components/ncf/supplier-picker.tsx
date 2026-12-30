"use client";

import { useCallback, useState } from "react";
import { Combobox } from "@/components/ui/combobox";
import { useT } from "@/components/i18n";

type Supplier = { id: number; name: string; code: string | null };

/**
 * The supplier of a manual NCF: chosen from Supplier Master first; only when it is not there, typed by hand (name, and
 * vendor code if known). Posts `supplier_id`, or `supplier_name` and `supplier_code` (see createManualDraft).
 */
export function SupplierPicker({ suppliers, initialId }: { suppliers: Supplier[]; initialId?: number }) {
  const t = useT();
  const [id, setId] = useState(initialId ? String(initialId) : "");
  const [typing, setTyping] = useState(false);
  const pick = useCallback((v: string) => setId(v), []);

  if (typing) {
    return (
      <div className="flex flex-col gap-3 rounded-md border border-dashed border-input p-3">
        <div className="flex flex-wrap gap-4">
          <div className="min-w-[220px] flex-[3_1_220px]">
            <label htmlFor="supplier_name" className="label">{t("Nama Supplier")}</label>
            <input id="supplier_name" name="supplier_name" required minLength={2} maxLength={200} autoComplete="off" className="input" autoFocus />
          </div>
          <div className="min-w-[160px] flex-1">
            <label htmlFor="supplier_code" className="label">{t("Kode Vendor (if known)")}</label>
            <input id="supplier_code" name="supplier_code" maxLength={20} autoComplete="off" className="input num uppercase" />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{t("A new supplier is kept in Supplier Master, marked as not from SAP. If it has a vendor code, enter it, so SAP's data joins it later.")}</p>
        <div><button type="button" className="btn h-9" onClick={() => setTyping(false)}>{t("Back to the supplier list")}</button></div>
      </div>
    );
  }
  return (
    <div>
      <label htmlFor="supplier_pick" className="label">{t("Nama Supplier")}</label>
      <Combobox
        id="supplier_pick"
        name="supplier_id"
        label={t("Nama Supplier")}
        required
        value={id}
        onChange={pick}
        options={suppliers.map((s) => ({ value: String(s.id), label: s.name, hint: s.code ?? t("Not in SAP") }))}
        placeholder={t("Choose the supplier…")}
        searchPlaceholder={t("Search name or vendor code")}
        emptyText={t("No supplier matches.")}
        extra={t("Not in the list: fill in manually")}
        onExtra={() => { setId(""); setTyping(true); }}
      />
    </div>
  );
}
