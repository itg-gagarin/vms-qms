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
import { getNcf, missingParts, mrregLines, type DraftPart, mrregPos, problemCategories } from "@/modules/ncf";
import { AppError, fmtDate } from "@/platform/util";
import { directUploads } from "@/platform/files";
import {
  addEvidenceAction,
  addItemAction,
  removeEvidenceAction,
  removeItemAction,
  saveHeaderAction,
  setPoAction,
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
        <ActionForm action={setPoAction} className="mt-4 flex flex-wrap items-end gap-3 border-t border-border pt-4">
          <input type="hidden" name="id" value={d.id} />
          <div className="min-w-[260px]">
            <label htmlFor="po_id" className="label">{t("No. PO")} {pos.length > 1 && t("({n} POs on this MRReg)", { n: pos.length })}</label>
            <select id="po_id" name="po_id" required defaultValue={d.po_id ?? ""} className="input">
              <option value="" disabled>{t("Choose the PO…")}</option>
              {pos.map((p) => <option key={p.id} value={p.id}>{p.po_no} · {t(p.lines === 1 ? "{n} line" : "{n} lines", { n: p.lines })}</option>)}
            </select>
          </div>
          <Submit className="btn btn-commit">{d.po_id ? t("Change PO") : t("Set PO")}</Submit>
          <p className="w-full text-xs text-muted-foreground">
            {t("One MRReg can hold several POs of the same supplier. The items in section B come from this PO.")}
            {d.items.length > 0 && t("To change it, remove the items first.")}
          </p>
        </ActionForm>
      </Section>

      <Section {...mark("B")} title={t("B. Penyimpangan yang terjadi")} aside="Nama, kode barang dan Jumlah Datang dari SAP">
        <ItemTable d={d}>
          {(itemId) => (
            <ActionForm action={removeItemAction}>
              <input type="hidden" name="id" value={d.id} />
              <input type="hidden" name="item_id" value={itemId} />
              <Submit className="h-10 px-2 text-sm font-semibold text-red-700 hover:underline">{t("Remove")}</Submit>
            </ActionForm>
          )}
        </ItemTable>
        {free.length > 0 ? (
          <ActionForm action={addItemAction} resetOnOk className="mt-4 flex flex-wrap items-end gap-3 rounded-md border border-border p-3">
            <input type="hidden" name="id" value={d.id} />
            <div className="min-w-[260px] flex-[3_1_260px]">
              <label htmlFor="line_id" className="label">{t("Barang (dari MRReg)")}</label>
              <select id="line_id" name="line_id" className="input" required>
                {free.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.item_code} · {l.item_name}{l.item_group ? ` · ${l.item_group}` : ""} · datang {l.qty_received} {l.uom === "-" ? "" : l.uom}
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
            {d.po_id ? t("All items of PO {po_no} are on the NCF.", { po_no: d.po_no }) : t("Choose the PO in section A to list its items.")}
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
          <div className="flex flex-wrap gap-4">
            <div className="min-w-[220px] flex-1">
              <label htmlFor="problem_category_id" className="label">{t("Kategori masalah")}</label>
              <select id="problem_category_id" name="problem_category_id" defaultValue={d.problem_category_id ?? ""} className="input">
                <option value="">{t("Pilih kategori")}</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="min-w-[320px] flex-[3_1_320px]">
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
