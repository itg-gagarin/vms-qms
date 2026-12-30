import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ActionForm, Submit } from "@/components/ui/action-form";
import { EvidenceList, ItemTable } from "@/components/ncf/ncf-document";
import { EvidencePicker } from "@/components/ncf/evidence-picker";
import { Modal } from "@/components/ui/modal";
import { ModalForm } from "@/components/ui/modal-form";
import { PhoneActionBar } from "@/components/ui/phone-action-bar";
import { ScrollToFlag } from "@/components/ui/scroll-to-flag";
import { Banner, Field, FieldGrid, PageHead, Section, Shell } from "@/components/ui";
import { requireUser } from "@/platform/auth";
import { hasRole } from "@/platform/access";
import { LIMITS } from "@/platform/files";
import { GOODS_STATUS } from "@/modules/ncf/labels";
import { getNcf, missingParts, mrregLines, type DraftPart, mrregPos, problemCategories, supplierChoices } from "@/modules/ncf";
import { getLocale } from "@/platform/i18n-server";
import { AppError, fmtDate } from "@/platform/util";
import { directUploads } from "@/platform/files";
import {
  addEvidenceAction,
  addItemAction,
  addManualItemAction,
  removeEvidenceAction,
  removeItemAction,
  saveHeaderAction,
  saveManualHeaderAction,
  setPosAction,
  submitAction,
} from "../../actions";
import { getT } from "@/platform/i18n-server";

export default async function EditNcf({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ check?: string }> }) {
  const t = await getT();
  const user = await requireUser();
  const { id } = await params;
  // The pick lists load alongside the NCF; they are only used once getNcf has checked access.
  const listsP = Promise.all([mrregLines(Number(id)), problemCategories(), mrregPos(Number(id))]);
  listsP.catch(() => {});
  let d;
  try {
    d = await getNcf(user, Number(id));
  } catch (e) {
    if (e instanceof AppError) notFound();
    throw e;
  }
  if (d.status !== "DRAFT" || !hasRole(user, "QC_INSPECTOR", d.bu_id)) redirect(`/ncf/${d.id}`);
  const [lines, categories, pos] = await listsP;
  const manual = d.source === "MANUAL";
  const suppliers = manual ? await supplierChoices() : [];
  const en = (await getLocale()) === "en";
  const free = lines.filter((l) => !l.used);
  const missing = missingParts(d);
  const flag = (await searchParams).check === "1" && missing.length > 0;
  const mark = (part: DraftPart) => ({ id: `part-${part}`, flag, missing: missing.filter((m) => m.part === part).map((m) => m.text) });
  const ownFiles = d.evidence.filter((e) => e.capa_response_id === null);

  return (
    <Shell>
      {flag && <ScrollToFlag />}
      <PageHead title={<>{t("Non Conformity Form")} <span className="num ml-1 text-[18px] font-medium text-muted-foreground">{t("No.")} {d.ncf_no}</span></>}
        crumbs={[{ label: t("NCF Management"), href: "/ncf" }, { label: `NCF ${d.ncf_no}`, href: `/ncf/${d.id}` }, { label: t("Edit draft") }]}
        sub={t("Diisi QC Incoming saat pemeriksaan. Each section saves on its own; submitting signs the whole form.")}>
        <Link href={`/ncf/${d.id}`} className="btn">{t("View NCF")}</Link>
      </PageHead>

      {manual ? (
        <Section {...mark("A")} title={t("A. Identifikasi masalah")} aside={t("Manual NCF: no MRReg. Only the supplier is required here.")}>
          <ActionForm action={saveManualHeaderAction} className="flex flex-col gap-4">
            <input type="hidden" name="id" value={d.id} />
            <FieldGrid cols={4}>
              <Field label={t("No. Komplain")}><span className="num">{d.ncf_no}</span></Field>
              <Field label={t("Business Unit")}>{d.bu_name}</Field>
              <Field label={t("No. MRReg")}>{t("Manual (no MRReg)")}</Field>
              <Field label={t("Kode Vendor")}><span className="num">{d.supplier_code ?? "–"}</span></Field>
            </FieldGrid>
            <div className="flex flex-wrap gap-4">
              <div className="min-w-[260px] flex-[3_1_260px]">
                <label htmlFor="supplier_name" className="label">{t("Nama Supplier")}</label>
                <input id="supplier_name" name="supplier_name" list="supplier-list" required minLength={2} maxLength={200} defaultValue={d.supplier_name} autoComplete="off" className="input" />
                <datalist id="supplier-list">
                  {suppliers.map((x) => <option key={x.id} value={x.name}>{x.code ?? t("Not in SAP")}</option>)}
                </datalist>
              </div>
              <div className="min-w-[160px] flex-1">
                <label htmlFor="supplier_code" className="label">{t("Kode Vendor (if known)")}</label>
                <input id="supplier_code" name="supplier_code" maxLength={20} defaultValue={d.supplier_code ?? ""} autoComplete="off" className="input num uppercase" />
              </div>
            </div>
            <div className="flex flex-wrap gap-4">
              <div className="min-w-[200px] flex-1">
                <label htmlFor="po_no" className="label">{t("No. PO (optional, several allowed)")}</label>
                <input id="po_no" name="po_no" maxLength={200} defaultValue={d.manual_po_no ?? ""} placeholder={t("e.g. 260011234, 260011240")} className="input num" />
              </div>
              <div className="min-w-[200px] flex-1">
                <label htmlFor="sj_no" className="label">{t("No. SJ (optional)")}</label>
                <input id="sj_no" name="sj_no" maxLength={200} defaultValue={d.sj_no ?? ""} className="input num" />
              </div>
              <div className="min-w-[160px] flex-1">
                <label htmlFor="sj_date" className="label">{t("Tanggal SJ (optional)")}</label>
                <input id="sj_date" name="sj_date" type="date" defaultValue={d.sj_date ?? ""} className="input" />
              </div>
              <div className="min-w-[160px] flex-1">
                <label htmlFor="receipt_date" className="label">{t("Tanggal Masuk (optional)")}</label>
                <input id="receipt_date" name="receipt_date" type="date" defaultValue={d.receipt_date ?? ""} className="input" />
              </div>
            </div>
            <div className="flex justify-end"><Submit className="btn btn-commit">{t("Save section A")}</Submit></div>
          </ActionForm>
        </Section>
      ) : (
      <Section {...mark("A")} title={t("A. Identifikasi masalah")} aside="No. Komplain and SAP fields are filled automatically">
        <FieldGrid cols={4}>
          <Field label={t("No. Komplain")}><span className="num">{d.ncf_no}</span></Field>
          <Field label={t("Business Unit")}>{d.bu_name}</Field>
          <Field label={t("Nama Supplier")}>{d.supplier_name}</Field>
          <Field label={t("Kode Vendor")}><span className="num">{d.supplier_code}</span></Field>
          <Field label={t("No. MRReg")}><span className="num">{d.mrreg_no}</span></Field>
          <Field label={t("No. SJ (dari MRReg)")}><span className="num">{d.sj_no}</span></Field>
          <Field label={t("Tanggal SJ")}><span className="num">{fmtDate(d.sj_date)}</span></Field>
          <Field label={t("Tanggal Masuk")}><span className="num">{fmtDate(d.receipt_date)}</span></Field>
        </FieldGrid>
        <ActionForm action={setPosAction} className="mt-4 flex flex-col gap-3 border-t border-border pt-4">
          <input type="hidden" name="id" value={d.id} />
          <fieldset>
            <legend className="label">{t("No. PO")} {pos.length > 1 && t("({n} POs on this MRReg)", { n: pos.length })}</legend>
            <div className="flex flex-wrap gap-2">
              {pos.map((p) => (
                <label key={p.id} className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-input px-3 py-2 has-[:checked]:border-2 has-[:checked]:border-primary has-[:checked]:bg-tint">
                  <input type="checkbox" name="po_id" value={p.id} defaultChecked={p.chosen || pos.length === 1} className="size-4" />
                  <span className="num font-semibold">{p.po_no}</span>
                  <span className="text-xs text-muted-foreground">{t(p.lines === 1 ? "{n} line" : "{n} lines", { n: p.lines })}{p.items > 0 && ` · ${t("{n} on the NCF", { n: p.items })}`}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <Submit className="btn btn-commit">{d.po_ids.length ? t("Save POs") : t("Set PO")}</Submit>
            <p className="text-xs text-muted-foreground">
              {t("Tick one or more POs of this MRReg. The items in section B come from the ticked POs; untick a PO only after removing its items.")}
            </p>
          </div>
        </ActionForm>
      </Section>
      )}

      <Section {...mark("B")} title={t("B. Penyimpangan yang terjadi")} aside={manual ? t("Typed by QC: Nama Barang and Jumlah Cacat required") : "Nama, kode barang dan Jumlah Datang dari SAP"}>
        <ItemTable d={d}>
          {(itemId) => (
            <ActionForm action={removeItemAction}>
              <input type="hidden" name="id" value={d.id} />
              <input type="hidden" name="item_id" value={itemId} />
              <Submit className="h-10 px-2 text-sm font-semibold text-red-700 hover:underline">{t("Remove")}</Submit>
            </ActionForm>
          )}
        </ItemTable>
        {manual ? (
          <ActionForm action={addManualItemAction} resetOnOk className="mt-4 flex flex-wrap items-end gap-3 rounded-md border border-border p-3">
            <input type="hidden" name="id" value={d.id} />
            <div className="min-w-[220px] flex-[3_1_220px]">
              <label htmlFor="item_name" className="label">{t("Nama Barang")}</label>
              <input id="item_name" name="item_name" required minLength={2} maxLength={200} className="input" />
            </div>
            <div className="min-w-[140px] flex-1">
              <label htmlFor="item_code" className="label">{t("Kode Barang (optional)")}</label>
              <input id="item_code" name="item_code" maxLength={60} className="input num" />
            </div>
            <div className="w-24">
              <label htmlFor="uom" className="label">{t("Satuan")}</label>
              <input id="uom" name="uom" maxLength={20} className="input" placeholder="PCS" />
            </div>
            <div className="w-28">
              <label htmlFor="qty_received" className="label">{t("Jml Datang")}</label>
              <input id="qty_received" name="qty_received" inputMode="decimal" className="input text-right" />
            </div>
            <div className="w-28">
              <label htmlFor="qty_sample" className="label">{t("Jml Sample")}</label>
              <input id="qty_sample" name="qty_sample" inputMode="decimal" className="input text-right" />
            </div>
            <div className="w-28">
              <label htmlFor="qty_defect" className="label">{t("Jml Cacat")}</label>
              <input id="qty_defect" name="qty_defect" inputMode="decimal" required className="input text-right" />
            </div>
            <div className="w-28">
              <label htmlFor="qty_return" className="label">{t("Qty Retur")}</label>
              <input id="qty_return" name="qty_return" inputMode="decimal" defaultValue="0" className="input text-right" />
            </div>
            <Submit className="btn btn-commit">{t("+ Tambah barang")}</Submit>
          </ActionForm>
        ) : free.length > 0 ? (
          <ActionForm action={addItemAction} resetOnOk className="mt-4 flex flex-wrap items-end gap-3 rounded-md border border-border p-3">
            <input type="hidden" name="id" value={d.id} />
            <div className="min-w-[260px] flex-[3_1_260px]">
              <label htmlFor="line_id" className="label">{t("Barang (dari MRReg)")}</label>
              <select id="line_id" name="line_id" className="input" required>
                {free.map((l) => (
                  <option key={l.id} value={l.id}>
                    {d.po_ids.length > 1 ? `PO ${l.po_no} · ` : ""}{l.item_code} · {l.item_name}{l.item_group ? ` · ${l.item_group}` : ""} · datang {l.qty_received} {l.uom === "-" ? "" : l.uom}
                  </option>
                ))}
              </select>
            </div>
            <div className="w-28">
              <label htmlFor="qty_sample" className="label">{t("Jml Sample")}</label>
              <input id="qty_sample" name="qty_sample" inputMode="decimal" required className="input text-right" />
            </div>
            <div className="w-28">
              <label htmlFor="qty_defect" className="label">{t("Jml Cacat")}</label>
              <input id="qty_defect" name="qty_defect" inputMode="decimal" required className="input text-right" />
            </div>
            <div className="w-28">
              <label htmlFor="qty_return" className="label">{t("Qty Retur")}</label>
              <input id="qty_return" name="qty_return" inputMode="decimal" defaultValue="0" className="input text-right" />
            </div>
            <Submit className="btn btn-commit">{t("+ Tambah barang")}</Submit>
          </ActionForm>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            {d.po_ids.length ? t("All items of PO {po_no} are on the NCF.", { po_no: d.po_no }) : t("Choose the PO in section A to list its items.")}
          </p>
        )}
      </Section>

      <ActionForm action={saveHeaderAction} className="flex flex-col gap-5">
        <input type="hidden" name="id" value={d.id} />
        <Section {...mark("C")} title={t("C. Pemeriksaan dan status barang")}>
          <div className="flex flex-wrap gap-4">
            <div className="min-w-[200px] flex-1">
              <label htmlFor="inspect_date" className="label">{t("Tanggal Periksa")}</label>
              <input id="inspect_date" name="inspect_date" type="date" defaultValue={d.inspect_date} required className="input" />
            </div>
            <div className="min-w-[200px] flex-1">
              <label htmlFor="inspect_time" className="label">{t("Jam Periksa")}</label>
              <input id="inspect_time" name="inspect_time" type="time" defaultValue={d.inspect_time} required className="input" />
            </div>
          </div>
          <fieldset className="mt-5">
            <legend className="label">{t("Status barang")}</legend>
            <div className="flex flex-wrap gap-3">
              {Object.entries(GOODS_STATUS).map(([k, label]) => (
                <label key={k} className="flex min-h-11 flex-1 basis-56 cursor-pointer items-start gap-3 rounded-lg border border-input px-4 py-3 has-[:checked]:border-2 has-[:checked]:border-primary has-[:checked]:bg-tint">
                  <input type="radio" name="goods_status" value={k} defaultChecked={d.goods_status === k} className="mt-1 size-4" />
                  <span className="font-semibold">{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-4">
            <label htmlFor="hold_note" className="label">{t("Keterangan konfirmasi (setelah 24 jam), only for Hold")}</label>
            <input id="hold_note" name="hold_note" defaultValue={d.hold_note ?? ""} className="input" />
          </div>
        </Section>
        <Section {...mark("D")} title={t("D. Masalah yang ditemukan")}>
          <div className="flex flex-col gap-4">
            <fieldset>
              <legend className="label">{manual ? t("Kategori masalah (optional, one or more)") : t("Kategori masalah (one or more)")}</legend>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {categories.map((c) => (
                  <label key={c.id} className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-input px-3 py-2 has-[:checked]:border-2 has-[:checked]:border-primary has-[:checked]:bg-tint">
                    <input type="checkbox" name="problem_category_id" value={c.id} defaultChecked={d.problem_category_ids.includes(c.id)} className="size-4" />
                    <span className="font-medium">{c.name}</span>
                    {en && c.name_en !== c.name && <span className="text-xs text-muted-foreground">{c.name_en}</span>}
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              <label htmlFor="problem_desc" className="label">{t("Uraian masalah (10 to 2,000 characters)")}</label>
              <textarea id="problem_desc" name="problem_desc" rows={3} defaultValue={d.problem_desc ?? ""} className="input" />
            </div>
          </div>
        </Section>
        <Section {...mark("F")} title={t("F. Tindak lanjut dari Integra")}>
          <label htmlFor="follow_up" className="label">{t("Tindak lanjut")}</label>
          <textarea id="follow_up" name="follow_up" rows={3} defaultValue={d.follow_up ?? ""} className="input" />
        </Section>
        <div className="flex justify-end">
          <Submit className="btn btn-commit">{t("Save sections C, D and F")}</Submit>
        </div>
      </ActionForm>

      <Section {...mark("E")} title={t("E. Bukti")} aside={t("Foto, video, dokumen · max {filesPerNcf} files, video up to 50 MB", { filesPerNcf: LIMITS.filesPerNcf })}>
        <EvidenceList items={ownFiles} fileHref={(f) => `/api/files/${f}`}>
          {(evId) => (
            <ActionForm action={removeEvidenceAction}>
              <input type="hidden" name="id" value={d.id} />
              <input type="hidden" name="evidence_id" value={evId} />
              <Submit className="h-10 px-2 text-sm font-semibold text-red-700 hover:underline">{t("Remove")}</Submit>
            </ActionForm>
          )}
        </EvidenceList>
        <ActionForm action={addEvidenceAction} resetOnOk className="mt-4 flex flex-col gap-3 rounded-lg border border-dashed border-input bg-muted/50 p-4">
          <input type="hidden" name="id" value={d.id} />
          <div>
            <div className="label">{t("Add evidence")}</div>
            <EvidencePicker direct={directUploads()} />
          </div>
          <div>
            <label htmlFor="note" className="label">{t("Catatan bukti")}</label>
            <input id="note" name="note" className="input" />
          </div>
          <div><Submit className="btn btn-commit">{t("Upload")}</Submit></div>
        </ActionForm>
      </Section>

      <Section id="submit" title={t("Sign and submit for approval")}>
        {missing.length > 0 ? (
          <Banner kind={flag ? "error" : "info"}>
            {t("Still missing:")}
            <ul className="mt-1 list-disc pl-5">
              {missing.map((m) => <li key={m.text}><a href={`#part-${m.part}`}>{m.part}</a> · {m.text}</li>)}
            </ul>
          </Banner>
        ) : (
          <Banner kind="ok">{t("Complete. Submitting locks the content, creates a numbered version and signs it with your name.")}</Banner>
        )}
        {missing.length > 0 ? (
          // Not complete: this shows the cards still to fill (highlighted) without asking for the password.
          <ActionForm action={submitAction} className="mt-4">
            <input type="hidden" name="id" value={d.id} />
            <Submit className="btn btn-advance">{t("Sign and submit")}</Submit>
          </ActionForm>
        ) : (
          <div className="mt-4">
            <Modal label={t("Sign and submit")} buttonClassName="btn btn-advance" title={t("Sign NCF {ncf_no}", { ncf_no: d.ncf_no })}
              description={t("Check what you are signing, then confirm with your password.")}>
              <ModalForm action={submitAction} className="flex flex-col gap-4">
                <input type="hidden" name="id" value={d.id} />
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md border border-border bg-muted/50 p-3 text-[13px]">
                  <div><dt className="label mb-0">{t("Supplier")}</dt><dd className="truncate">{d.supplier_name}</dd></div>
                  <div><dt className="label mb-0">{t("No. PO")}</dt><dd className="num">{d.po_no}</dd></div>
                  <div><dt className="label mb-0">{t("Barang")}</dt><dd className="num">{d.items.length} item · {d.items.reduce((sum, i) => sum + i.qty_defect, 0)} cacat</dd></div>
                  <div><dt className="label mb-0">{t("Bukti")}</dt><dd className="num">{ownFiles.filter((e) => e.file_id).length} file</dd></div>
                </dl>
                <p className="rounded-md border-l-2 border-primary bg-tint/50 px-3 py-2 text-[12.5px] text-foreground/80">
                  {t("Saya menyatakan isi NCF ini benar. Setelah ditandatangani isinya terkunci sebagai versi baru dan dikirim ke approver pertama. Tanda tangan ini tercatat dengan nama, jabatan, tanggal dan jam.")}
                </p>
                <div>
                  <label htmlFor="password" className="label">{t("Your password, to sign")}</label>
                  <input id="password" name="password" type="password" required autoComplete="current-password" className="input" autoFocus />
                </div>
                <div className="flex justify-end"><Submit className="btn btn-advance">{t("Sign now")}</Submit></div>
              </ModalForm>
            </Modal>
          </div>
        )}
      </Section>
      <PhoneActionBar href="#submit" label={missing.length ? t("Sign and submit · {missing} to complete", { missing: missing.length }) : t("Sign and submit")} />
    </Shell>
  );
}
