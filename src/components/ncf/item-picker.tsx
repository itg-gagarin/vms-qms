"use client";

import { useCallback, useRef, useState, useTransition } from "react";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { useT } from "@/components/i18n";

export type PickLine = { id: number; item_code: string; item_name: string; item_group: string | null; uom: string; qty_received: number; po_no: string };
export type MasterItem = { id: number; code: string; name: string; uom: string; item_group: string | null };

const qty = (n: number | null | undefined) => (n === null || n === undefined ? "" : n.toLocaleString("id-ID", { maximumFractionDigits: 3 }));
const unit = (u: string | null | undefined) => (u && u !== "-" ? u : "");

/** A filled-in detail: read-only, with its own label, "–" until an item is chosen. */
function Shown({ label, value, mono = true }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="label">{label}</div>
      <div className={`flex min-h-11 items-center rounded-md border border-dashed border-input bg-muted/40 px-3 text-[13px] ${mono ? "num" : ""} ${value ? "" : "text-muted-foreground"}`}>
        <span className="truncate" title={value}>{value || "–"}</span>
      </div>
    </div>
  );
}

function Quantities({ received }: { received?: boolean }) {
  const t = useT();
  return (
    <div className={`grid gap-3 ${received ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
      {received && (
        <div>
          <label htmlFor="qty_received" className="label">{t("Jml Datang")}</label>
          <input id="qty_received" name="qty_received" inputMode="decimal" className="input text-right" />
        </div>
      )}
      <div>
        <label htmlFor="qty_sample" className="label">{t("Jml Sample")}</label>
        <input id="qty_sample" name="qty_sample" inputMode="decimal" required={!received} className="input text-right" />
      </div>
      <div>
        <label htmlFor="qty_defect" className="label">{t("Jml Cacat")}</label>
        <input id="qty_defect" name="qty_defect" inputMode="decimal" required className="input text-right" />
      </div>
      <div>
        <label htmlFor="qty_return" className="label">{t("Qty Retur")}</label>
        <input id="qty_return" name="qty_return" inputMode="decimal" defaultValue="0" className="input text-right" />
      </div>
    </div>
  );
}

/**
 * SAP NCF: the item is chosen from the MRReg lines of the ticked POs; its code, name, PO, unit and Jumlah Datang then
 * fill their own fields (read-only, from SAP), and QC types the quantities. Posts `line_id`.
 */
export function SapItemPicker({ lines, showPo }: { lines: PickLine[]; showPo: boolean }) {
  const t = useT();
  const [id, setId] = useState("");
  const pick = useCallback((v: string) => setId(v), []);
  const l = lines.find((x) => String(x.id) === id);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <label htmlFor="line_pick" className="label">{t("Barang (dari MRReg)")}</label>
        <Combobox
          id="line_pick"
          name="line_id"
          label={t("Barang (dari MRReg)")}
          required
          value={id}
          onChange={pick}
          options={lines.map((x): ComboOption => ({
            value: String(x.id),
            label: x.item_name,
            hint: [x.item_code, showPo ? `PO ${x.po_no}` : null].filter(Boolean).join(" · "),
            keywords: [x.item_code, x.po_no, x.item_group ?? ""],
          }))}
          placeholder={t("Choose the item…")}
          searchPlaceholder={t("Search item name, code or PO")}
          emptyText={t("No item matches.")}
        />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="col-span-2 sm:col-span-2"><Shown label={t("Kode Barang")} value={l?.item_code ?? ""} /></div>
        <Shown label={t("No. PO")} value={l?.po_no ?? ""} />
        <Shown label={t("Satuan")} value={unit(l?.uom)} />
        <Shown label={t("Jml Datang")} value={qty(l?.qty_received)} />
      </div>
      <Quantities />
    </div>
  );
}

/**
 * Manual NCF: the item is searched in the item master first. Found, its code, name and unit fill their fields
 * (read-only) and the NCF links to it (`item_id`); not found, QC types them in the same fields.
 */
export function ManualItemPicker({ search }: { search: (term: string) => Promise<MasterItem[]> }) {
  const t = useT();
  const [found, setFound] = useState<MasterItem[]>([]);
  const [chosen, setChosen] = useState<MasterItem | null>(null);
  const [typing, setTyping] = useState(false);
  const [loading, start] = useTransition();
  const last = useRef("");
  const nameRef = useRef<HTMLInputElement>(null);

  const query = (q: string) => {
    last.current = q;
    if (q.trim().length < 2) { setFound([]); return; }
    start(async () => {
      const rows = await search(q);
      if (last.current === q) setFound(rows);
    });
  };
  const pick = useCallback((v: string) => {
    if (!v) { setChosen(null); setTyping(false); return; }
    setTyping(false);
    setChosen((prev) => found.find((x) => String(x.id) === v) ?? prev);
  }, [found]);

  return (
    <div className="flex flex-col gap-3">
      <div>
        <label htmlFor="item_pick" className="label">{t("Barang")}</label>
        <Combobox
          id="item_pick"
          name="item_id"
          label={t("Barang")}
          required={!typing}
          value={chosen ? String(chosen.id) : ""}
          onChange={pick}
          onQuery={query}
          loading={loading}
          options={found.map((x) => ({ value: String(x.id), label: x.name, hint: [x.code, x.item_group].filter(Boolean).join(" · ") }))}
          placeholder={typing ? t("Typed below (not in the item list)") : t("Search the item list…")}
          searchPlaceholder={t("Type at least 2 letters of the name or code")}
          emptyText={t("No item matches.")}
          extra={t("Not in the list: type it")}
          onExtra={() => { setChosen(null); setTyping(true); setTimeout(() => nameRef.current?.focus(), 0); }}
        />
      </div>
      {chosen ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="col-span-2"><Shown label={t("Nama Barang")} value={chosen.name} mono={false} /></div>
          <Shown label={t("Kode Barang")} value={chosen.code} />
          <Shown label={t("Satuan")} value={unit(chosen.uom)} />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="col-span-2">
            <label htmlFor="item_name" className="label">{t("Nama Barang")}</label>
            <input ref={nameRef} id="item_name" name="item_name" required minLength={2} maxLength={200} disabled={!typing}
              placeholder={typing ? "" : t("Choose from the list, or “Not in the list”")} className="input" />
          </div>
          <div>
            <label htmlFor="item_code" className="label">{t("Kode Barang (optional)")}</label>
            <input id="item_code" name="item_code" maxLength={60} disabled={!typing} className="input num" />
          </div>
          <div>
            <label htmlFor="uom" className="label">{t("Satuan")}</label>
            <input id="uom" name="uom" maxLength={20} disabled={!typing} className="input" placeholder={typing ? "PCS" : ""} />
          </div>
        </div>
      )}
      <Quantities received />
    </div>
  );
}
