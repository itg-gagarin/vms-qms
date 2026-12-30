// The NCF workflow (FD sections 4 to 11): draft, items and evidence, sign and submit, approve in order, send,
// close. Every function checks the person's role and the NCF status itself, so screens cannot bypass a rule.
import type { PoolClient } from "pg";
import { requireRole, type Actor } from "@/platform/access";
import { audit } from "@/platform/audit";
import { one, q, tx } from "@/platform/db";
import { LIMITS, saveFile, type IncomingFile } from "@/platform/files";
import { enqueue, usersWithRole } from "@/platform/outbox";
import { checkPassword } from "@/platform/signature";
import { AppError, appUrl, canonicalJson, num, randomToken, sha256, wib } from "@/platform/util";
import { GOODS_STATUS } from "./labels";
import { nextNumber } from "./numbering";
import { expectStatus, loadDetails, lockNcf, type NcfDetail } from "./records";

// ---------- Draft (Part 1) ----------

/** A new draft for an MRReg. With a single PO it is chosen; with several, QC ticks one or more in the draft (setPos). */
export async function createDraft(actor: Actor, mrregId: number, now = new Date(), poId?: number) {
  return tx(async (c) => {
    const m = await one<{ id: number; bu_id: number; supplier_id: number; sj_no: string; sj_date: string; receipt_date: string; sap_status: string | null }>(
      c,
      "select id, bu_id, supplier_id, sj_no, sj_date, receipt_date, sap_status from mrreg where id = $1",
      [mrregId],
    );
    if (!m) throw new AppError("MRReg not found.", 404);
    if (m.sap_status === "CANCELED") throw new AppError("This MRReg is cancelled in SAP. An NCF cannot be created for it.", 409);
    requireRole(actor, "QC_INSPECTOR", m.bu_id);
    const pos = await q<{ id: number }>(
      c,
      "select distinct pl.po_id as id from mrreg_line l join po_line pl on pl.id = l.po_line_id where l.mrreg_id = $1",
      [m.id],
    );
    const po = poId ?? (pos.length === 1 ? pos[0].id : undefined);
    if (po !== undefined && !pos.some((p) => p.id === po)) throw new AppError("This PO is not on the MRReg.");
    const bu = await one<{ code: string }>(c, "select code from business_unit where id = $1", [m.bu_id]);
    const no = await nextNumber(c, now, bu!.code);
    const t = wib(now);
    const row = await one<{ id: number }>(
      c,
      `insert into ncf(ncf_no, bu_id, supplier_id, mrreg_id, sj_no, sj_date, receipt_date, inspect_date, inspect_time, created_by, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
      [no, m.bu_id, m.supplier_id, m.id, m.sj_no, m.sj_date, m.receipt_date, t.date, t.time, actor.id, now],
    );
    if (po !== undefined) await c.query("insert into ncf_po(ncf_id, po_id) values ($1,$2)", [row!.id, po]);
    await audit(c, { entity: "ncf", entityId: row!.id, action: "CREATE", newValue: no, actorType: "USER", actorId: actor.id });
    return row!.id;
  });
}

async function draftForEdit(c: PoolClient, actor: Actor, id: number) {
  const n = await lockNcf(c, id);
  expectStatus(n, "DRAFT");
  requireRole(actor, "QC_INSPECTOR", n.bu_id);
  return n;
}

// ---------- Manual NCF (owner's decision, 30 Dec 2026) ----------
// For goods with no MRReg or PO in SAP. The same flow (sign, approve, send, reply, close); QC types the supplier
// (or picks it), the PO and SJ numbers and the items. Only supplier, problem description, one item and one evidence
// file are needed to sign (missingParts).

export type ManualSupplier = { supplierId?: number; name?: string; code?: string };

/** The supplier of a manual NCF: one from Supplier Master, or one typed in (kept, marked MANUAL, reused by name or code). */
async function manualSupplier(c: PoolClient, s: ManualSupplier) {
  if (s.supplierId) {
    const found = await one<{ id: number }>(c, "select id from supplier where id = $1", [s.supplierId]);
    if (!found) throw new AppError("Supplier not found.", 404);
    return found.id;
  }
  const name = (s.name ?? "").trim().replace(/\s+/g, " ");
  const code = (s.code ?? "").trim().toUpperCase() || null;
  if (name.length < 2 || name.length > 200) throw new AppError("Supplier name is required.");
  if (code && !/^[A-Z0-9][A-Z0-9-]{2,19}$/.test(code)) throw new AppError("Vendor code: letters and digits as in SAP, e.g. VLP00412.");
  const same = await one<{ id: number }>(c,
    "select id from supplier where ($1::text is not null and sap_vendor_code = $1) or lower(name) = lower($2) order by (sap_vendor_code = $1) desc nulls last limit 1",
    [code, name]);
  if (same) return same.id;
  const r = await one<{ id: number }>(c, "insert into supplier(sap_vendor_code, name, source) values ($1,$2,'MANUAL') returning id", [code, name]);
  return r!.id;
}

/** A new manual draft in one of the QC's Business Units. */
export async function createManualDraft(actor: Actor, f: ManualSupplier & { buId: number }, now = new Date()) {
  if (!(f.buId > 0)) throw new AppError("Choose the Business Unit.");
  requireRole(actor, "QC_INSPECTOR", f.buId);
  return tx(async (c) => {
    const supplierId = await manualSupplier(c, f);
    const bu = await one<{ code: string }>(c, "select code from business_unit where id = $1", [f.buId]);
    if (!bu) throw new AppError("Business Unit not found.", 404);
    const no = await nextNumber(c, now, bu.code);
    const t = wib(now);
    const row = await one<{ id: number }>(
      c,
      `insert into ncf(ncf_no, bu_id, supplier_id, source, inspect_date, inspect_time, created_by, created_at)
       values ($1,$2,$3,'MANUAL',$4,$5,$6,$7) returning id`,
      [no, f.buId, supplierId, t.date, t.time, actor.id, now],
    );
    await audit(c, { entity: "ncf", entityId: row!.id, action: "CREATE_MANUAL", newValue: no, actorType: "USER", actorId: actor.id });
    return row!.id;
  });
}

async function manualDraft(c: PoolClient, actor: Actor, id: number) {
  const n = await draftForEdit(c, actor, id);
  if (n.source !== "MANUAL") throw new AppError("These fields come from SAP on this NCF.", 409);
  return n;
}

export type ManualHeaderInput = ManualSupplier & { po_no: string; sj_no: string; sj_date: string; receipt_date: string };

/** Section A of a manual draft: supplier, PO and SJ numbers, dates. Everything but the supplier may stay empty. */
export async function updateManualHeader(actor: Actor, id: number, f: ManualHeaderInput) {
  return tx(async (c) => {
    const n = await manualDraft(c, actor, id);
    const date = (v: string, label: string) => {
      const x = v.trim();
      if (!x) return null;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(x)) throw new AppError(`${label} is not a valid date.`);
      if (x > wib().date) throw new AppError(`${label} cannot be in the future.`);
      return x;
    };
    const sjDate = date(f.sj_date, "Tanggal SJ"), receiptDate = date(f.receipt_date, "Tanggal Masuk");
    if (receiptDate && n.inspect_date < receiptDate) throw new AppError("Tanggal Periksa cannot be before Tanggal Masuk.");
    const supplierId = f.supplierId || f.name?.trim() ? await manualSupplier(c, f) : n.supplier_id;
    const text = (v: string) => v.trim().slice(0, 200) || null;
    await c.query("update ncf set supplier_id=$2, manual_po_no=$3, sj_no=$4, sj_date=$5, receipt_date=$6 where id=$1",
      [id, supplierId, text(f.po_no), text(f.sj_no), sjDate, receiptDate]);
    await audit(c, { entity: "ncf", entityId: id, action: "EDIT_MANUAL_HEADER", actorType: "USER", actorId: actor.id });
  });
}

export type ManualItemInput = {
  /** An item of the item master, when QC found it there; its code, name and unit are then taken from it. */
  itemId?: number;
  code: string; name: string; uom: string; received: unknown; sample: unknown; defect: unknown; ret: unknown;
};

/** An item on a manual draft, picked from the item master or typed: name and defect quantity required, the rest optional. */
export async function addManualItem(actor: Actor, id: number, f: ManualItemInput) {
  return tx(async (c) => {
    await manualDraft(c, actor, id);
    if (f.itemId) {
      const it = await one<{ code: string; name: string; uom: string }>(c,
        "select sap_material_code as code, description as name, uom from item where id = $1", [f.itemId]);
      if (!it) throw new AppError("Item not found.", 404);
      f = { ...f, code: it.code, name: it.name, uom: it.uom === "-" ? "" : it.uom };
    }
    const name = f.name.trim();
    if (name.length < 2 || name.length > 200) throw new AppError("Nama Barang is required.");
    const opt = (v: unknown) => (v === "" || v === undefined || v === null ? null : num(v));
    const received = opt(f.received), sample = opt(f.sample), defect = num(f.defect), ret = opt(f.ret) ?? 0;
    if (received !== null && !(received > 0)) throw new AppError("Jumlah Datang must be more than 0.");
    if (!(defect >= 1)) throw new AppError("Jumlah Cacat must be at least 1.");
    if (sample !== null && !(sample >= defect)) throw new AppError("Jumlah Sample cannot be less than Jumlah Cacat.");
    if (sample !== null && received !== null && sample > received) throw new AppError("Jumlah Sample cannot be more than Jumlah Datang.");
    if (!(ret >= 0) || (received !== null && ret > received)) throw new AppError("Qty Retur cannot be more than Jumlah Datang.");
    await c.query(
      `insert into ncf_item(ncf_id, item_id, item_code, item_name, uom, qty_received, qty_sample, qty_defect, qty_return)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, f.itemId || null, f.code.trim().slice(0, 60) || null, name, f.uom.trim().slice(0, 20) || null, received, sample, defect, ret],
    );
    await audit(c, { entity: "ncf", entityId: id, action: "ADD_ITEM", newValue: name, actorType: "USER", actorId: actor.id });
  });
}

/** QC ticks the draft's POs: one or more of its MRReg. A PO with items on the NCF cannot be unticked. */
export async function setPos(actor: Actor, id: number, poIds: number[]) {
  return tx(async (c) => {
    const n = await draftForEdit(c, actor, id);
    if (n.source !== "SAP") throw new AppError("A manual NCF has no PO from SAP; type the PO number in section A.", 409);
    const want = [...new Set(poIds.filter((x) => Number.isInteger(x) && x > 0))];
    if (want.length === 0) throw new AppError("Choose at least one PO.");
    const onMrreg = await q<{ id: number; po_no: string }>(c,
      `select distinct po.id, po.po_no from mrreg_line l join po_line pl on pl.id = l.po_line_id join purchase_order po on po.id = pl.po_id
       where l.mrreg_id = $1`, [n.mrreg_id]);
    if (want.some((x) => !onMrreg.some((p) => p.id === x))) throw new AppError("This PO is not on the MRReg.");
    const dropped = n.po_ids.filter((x) => !want.includes(x));
    const busy = await q<{ po_no: string; n: number }>(c,
      `select po.po_no, count(*)::int as n from ncf_item ni join mrreg_line ml on ml.id = ni.mrreg_line_id join po_line pl on pl.id = ml.po_line_id
       join purchase_order po on po.id = pl.po_id where ni.ncf_id = $1 and pl.po_id = any($2) group by po.po_no`, [id, dropped]);
    if (busy.length) throw new AppError(`Remove the ${busy[0].n} item(s) of PO ${busy[0].po_no} first, then untick the PO.`);
    await c.query("delete from ncf_po where ncf_id = $1 and po_id = any($2)", [id, dropped]);
    for (const x of want) await c.query("insert into ncf_po(ncf_id, po_id) values ($1,$2) on conflict do nothing", [id, x]);
    const names = (ids: number[]) => onMrreg.filter((p) => ids.includes(p.id)).map((p) => p.po_no).sort().join(", ") || null;
    await audit(c, { entity: "ncf", entityId: id, action: "SET_PO", field: "po", oldValue: names(n.po_ids), newValue: names(want), actorType: "USER", actorId: actor.id });
  });
}

export type HeaderInput = {
  inspect_date: string;
  inspect_time: string;
  goods_status: string;
  hold_note: string;
  /** The reasons ticked (ids of problem_category); several allowed. */
  problem_category_ids: string[];
  problem_desc: string;
  follow_up: string;
};

export async function updateHeader(actor: Actor, id: number, f: HeaderInput) {
  return tx(async (c) => {
    const n = await draftForEdit(c, actor, id);
    const desc = f.problem_desc.trim();
    if (desc && (desc.length < 10 || desc.length > 2000)) throw new AppError("Uraian masalah needs 10 to 2,000 characters.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.inspect_date)) throw new AppError("Tanggal Periksa is not a valid date.");
    if (!/^\d{2}:\d{2}$/.test(f.inspect_time)) throw new AppError("Jam Periksa must be HH:MM.");
    if (n.receipt_date && f.inspect_date < n.receipt_date) throw new AppError("Tanggal Periksa cannot be before Tanggal Masuk.");
    if (f.inspect_date > wib().date) throw new AppError("Tanggal Periksa cannot be in the future.");
    const gs = f.goods_status || null;
    if (gs && !GOODS_STATUS[gs]) throw new AppError("Unknown status.");
    const reasons = [...new Set(f.problem_category_ids.map(Number).filter((x) => Number.isInteger(x) && x > 0))];
    if (reasons.length) {
      const ok = await one<{ n: number }>(c, "select count(*)::int as n from problem_category where id = any($1) and active", [reasons]);
      if (ok!.n !== reasons.length) throw new AppError("Unknown reason.");
    }
    await c.query(
      `update ncf set inspect_date=$2, inspect_time=$3, goods_status=$4, hold_note=$5, problem_desc=$6, follow_up=$7 where id=$1`,
      [
        id,
        f.inspect_date,
        f.inspect_time,
        gs,
        gs === "HOLD" ? f.hold_note.trim() || null : null,
        desc || null,
        f.follow_up.trim() || null,
      ],
    );
    await c.query("delete from ncf_problem_category where ncf_id = $1 and not (problem_category_id = any($2))", [id, reasons]);
    for (const r of reasons) await c.query("insert into ncf_problem_category(ncf_id, problem_category_id) values ($1,$2) on conflict do nothing", [id, r]);
    await audit(c, { entity: "ncf", entityId: id, action: "EDIT_HEADER", actorType: "USER", actorId: actor.id });
  });
}

export async function addItem(actor: Actor, id: number, lineId: number, sample: unknown, defect: unknown, ret: unknown) {
  return tx(async (c) => {
    const n = await draftForEdit(c, actor, id);
    if (n.source !== "SAP") throw new AppError("Type the item on a manual NCF.", 409);
    if (n.po_ids.length === 0) throw new AppError("Choose the PO first (section A).");
    const line = await one<{ id: number; item_id: number; qty_received: number }>(
      c,
      `select l.id, l.item_id, l.qty_received from mrreg_line l join po_line pl on pl.id = l.po_line_id
       where l.id = $1 and l.mrreg_id = $2 and pl.po_id = any($3)`,
      [lineId, n.mrreg_id, n.po_ids],
    );
    if (!line) throw new AppError("Choose an item from this MRReg and PO.");
    const s = num(sample), d = num(defect), r = ret === "" || ret === undefined ? 0 : num(ret);
    if (!(s > 0 && s <= line.qty_received)) throw new AppError(`Jumlah Sample must be between 1 and ${line.qty_received}.`);
    if (!(d >= 1 && d <= s)) throw new AppError("Jumlah Cacat must be at least 1 and not more than Jumlah Sample.");
    if (!(r >= 0 && r <= line.qty_received)) throw new AppError(`Qty Retur must be between 0 and ${line.qty_received}.`);
    const dup = await one(c, "select 1 from ncf_item where ncf_id = $1 and mrreg_line_id = $2", [id, lineId]);
    if (dup) throw new AppError("This item is already on the NCF.");
    await c.query(
      `insert into ncf_item(ncf_id, mrreg_line_id, item_id, qty_received, qty_sample, qty_defect, qty_return)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [id, lineId, line.item_id, line.qty_received, s, d, r],
    );
    await audit(c, { entity: "ncf", entityId: id, action: "ADD_ITEM", newValue: String(lineId), actorType: "USER", actorId: actor.id });
  });
}

export async function removeItem(actor: Actor, id: number, itemId: number) {
  return tx(async (c) => {
    await draftForEdit(c, actor, id);
    await c.query("delete from ncf_item where id = $1 and ncf_id = $2", [itemId, id]);
    await audit(c, { entity: "ncf", entityId: id, action: "REMOVE_ITEM", oldValue: String(itemId), actorType: "USER", actorId: actor.id });
  });
}

export async function addEvidence(actor: Actor, id: number, files: IncomingFile[], note: string) {
  return tx(async (c) => {
    await draftForEdit(c, actor, id);
    const count = await one<{ n: number }>(c, "select count(*)::int as n from evidence where ncf_id = $1 and kind <> 'NOTE'", [id]);
    if ((count?.n ?? 0) + files.length > LIMITS.filesPerNcf) throw new AppError(`At most ${LIMITS.filesPerNcf} files per NCF.`);
    for (const f of files) {
      const saved = await saveFile(c, f);
      await c.query("insert into evidence(ncf_id, file_id, kind, uploaded_by) values ($1,$2,$3,$4)", [id, saved.id, saved.kind, actor.id]);
    }
    if (note.trim()) {
      await c.query("insert into evidence(ncf_id, kind, caption, uploaded_by) values ($1,'NOTE',$2,$3)", [id, note.trim(), actor.id]);
    }
    await audit(c, { entity: "ncf", entityId: id, action: "ADD_EVIDENCE", newValue: String(files.length), actorType: "USER", actorId: actor.id });
  });
}

export async function removeEvidence(actor: Actor, id: number, evidenceId: number) {
  return tx(async (c) => {
    await draftForEdit(c, actor, id);
    await c.query("delete from evidence where id = $1 and ncf_id = $2", [evidenceId, id]);
    await audit(c, { entity: "ncf", entityId: id, action: "REMOVE_EVIDENCE", oldValue: String(evidenceId), actorType: "USER", actorId: actor.id });
  });
}

// ---------- Submit and sign (FD section 8) ----------

/** The draft form's cards: A identification, B items, C status, D problem, E evidence, F follow-up. */
export type DraftPart = "A" | "B" | "C" | "D" | "E" | "F";
export type Missing = { part: DraftPart; text: string };

/** What still blocks submitting, with the card it belongs to so the form can point at it. */
export function missingParts(d: NcfDetail): Missing[] {
  const miss: Missing[] = [];
  if (d.source === "MANUAL") {
    // Manual NCF: only these four (owner's decision); everything else may stay empty.
    if (d.items.length === 0) miss.push({ part: "B", text: "At least one item row." });
    if (!d.problem_desc) miss.push({ part: "D", text: "Uraian masalah." });
    if (!d.evidence.some((e) => e.file_id && e.capa_response_id === null)) miss.push({ part: "E", text: "At least one evidence file." });
    return miss;
  }
  if (!d.mrreg_id) miss.push({ part: "A", text: "No. MRReg is not matched to SAP yet (Unmatched NCFs cannot be approved)." });
  if (d.po_ids.length === 0) miss.push({ part: "A", text: "No. PO." });
  if (d.items.length === 0) miss.push({ part: "B", text: "At least one item row." });
  if (d.goods_status === "FAILED" && d.items.length > 0 && d.items.reduce((t, i) => t + i.qty_return, 0) <= 0) {
    miss.push({ part: "B", text: "Qty Retur, because the status is Gagal / Failed." });
  }
  if (!d.goods_status) miss.push({ part: "C", text: "Status barang." });
  if (d.problem_category_ids.length === 0) miss.push({ part: "D", text: "Kategori masalah." });
  if (!d.problem_desc) miss.push({ part: "D", text: "Uraian masalah." });
  if (!d.evidence.some((e) => e.file_id && e.capa_response_id === null)) miss.push({ part: "E", text: "At least one evidence file." });
  if (!d.follow_up) miss.push({ part: "F", text: "Tindak lanjut dari Integra." });
  return miss;
}

export function missingForSubmit(d: NcfDetail): string[] {
  return missingParts(d).map((m) => m.text);
}

/** Submitting an incomplete draft. Carries the cards to highlight. */
export class IncompleteError extends AppError {
  constructor(public missing: Missing[]) {
    super("Not complete: " + missing.map((m) => m.text).join(" "));
  }
}

export async function submit(actor: Actor, id: number, password: string, now = new Date()) {
  return tx(async (c) => {
    const n = await draftForEdit(c, actor, id);
    const d = await loadDetails(c, n);
    const miss = missingParts(d);
    if (miss.length) throw new IncompleteError(miss);
    await checkPassword(c, actor, password);
    const chain = await q<{ step_no: number; approver_id: number | null; approver_title: string }>(
      c,
      "select step_no, approver_id, approver_title from approval_chain_step where bu_id = $1 order by step_no",
      [n.bu_id],
    );
    if (chain.length === 0 || chain.some((s) => !s.approver_id)) {
      throw new AppError("The approval chain for this Business Unit is not set up. Ask the Super Admin.", 409);
    }
    // Freeze SJ data from SAP at submit (FD section 6). A manual NCF keeps what QC typed.
    let m: { sj_no: string | null; sj_date: string | null; receipt_date: string | null } = { sj_no: n.sj_no, sj_date: n.sj_date, receipt_date: n.receipt_date };
    if (n.mrreg_id) {
      m = (await one<{ sj_no: string; sj_date: string; receipt_date: string }>(
        c,
        "select sj_no, sj_date, receipt_date from mrreg where id = $1",
        [n.mrreg_id],
      ))!;
      await c.query("update ncf set sj_no=$2, sj_date=$3, receipt_date=$4 where id=$1", [id, m.sj_no, m.sj_date, m.receipt_date]);
    }
    const snapshot = {
      ncf_no: n.ncf_no,
      bu: n.bu_name,
      supplier: { code: n.supplier_code, name: n.supplier_name },
      ...(n.source === "MANUAL" ? { source: "MANUAL" } : {}),
      mrreg_no: n.mrreg_no,
      po_no: n.po_no,
      sj_no: m.sj_no,
      sj_date: m.sj_date,
      receipt_date: m.receipt_date,
      inspect_date: n.inspect_date,
      inspect_time: n.inspect_time,
      goods_status: n.goods_status,
      hold_note: n.hold_note,
      problem_category: n.problem_category,
      problem_desc: n.problem_desc,
      follow_up: n.follow_up,
      items: d.items.map((i) => ({
        code: i.item_code, name: i.item_name, po: i.po_no, received: i.qty_received, sample: i.qty_sample, defect: i.qty_defect, ret: i.qty_return,
      })),
      evidence: d.evidence.filter((e) => e.capa_response_id === null).map((e) => ({ kind: e.kind, sha256: e.sha256, caption: e.caption })),
    };
    const versionNo = n.current_version + 1;
    const hash = sha256(canonicalJson(snapshot));
    const v = await one<{ id: number }>(
      c,
      `insert into ncf_version(ncf_id, version_no, content_hash, snapshot, submitted_by, submitted_at, verify_code)
       values ($1,$2,$3,$4,$5,$6,$7) returning id`,
      [id, versionNo, hash, JSON.stringify(snapshot), actor.id, now, randomToken(12)],
    );
    // Step 0: the QC Inspector signs the content.
    await c.query(
      `insert into ncf_approval(ncf_version_id, step_no, approver_id, signer_name, signer_position, decision, decided_at, auth_method, verify_code)
       values ($1,0,$2,$3,$4,'APPROVED',$5,'PASSWORD',$6)`,
      [v!.id, actor.id, actor.name, actor.position ?? "QC Incoming", now, randomToken(12)],
    );
    for (const s of chain) {
      const u = await one<{ name: string; position: string | null }>(c, "select name, position from app_user where id = $1", [s.approver_id]);
      await c.query(
        `insert into ncf_approval(ncf_version_id, step_no, approver_id, signer_name, signer_position) values ($1,$2,$3,$4,$5)`,
        [v!.id, s.step_no, s.approver_id, u!.name, u!.position ?? s.approver_title],
      );
    }
    await c.query("update ncf set status='WAITING_APPROVAL', current_version=$2 where id=$1", [id, versionNo]);
    await audit(c, { entity: "ncf", entityId: id, action: "SUBMIT", field: "version", newValue: `${versionNo} ${hash}`, actorType: "USER", actorId: actor.id });
    const first = chain[0];
    await enqueue(c, {
      event: "NCF_SUBMITTED", refTable: "ncf", refId: id, toUserId: first.approver_id,
      subject: `NCF ${n.ncf_no} waits for your approval`,
      body: `${actor.name} submitted NCF ${n.ncf_no} (${n.supplier_name}). Open: ${appUrl()}/ncf/${id}`,
    });
    return versionNo;
  });
}

export type Decision = "APPROVED" | "RETURNED" | "REJECTED";

export async function decide(actor: Actor, id: number, decision: Decision, password: string, comment: string, now = new Date()) {
  return tx(async (c) => {
    const n = await lockNcf(c, id);
    expectStatus(n, "WAITING_APPROVAL");
    const pending = await one<{ id: number; step_no: number; approver_id: number; version_id: number }>(
      c,
      `select a.id, a.step_no, a.approver_id, v.id as version_id from ncf_approval a join ncf_version v on v.id = a.ncf_version_id
       where v.ncf_id = $1 and v.version_no = $2 and a.decision is null order by a.step_no limit 1`,
      [id, n.current_version],
    );
    if (!pending) throw new AppError("No approval step is open.", 409);
    if (pending.approver_id !== actor.id) throw new AppError("This step is assigned to another approver.", 403);
    if ((decision === "RETURNED" || decision === "REJECTED") && !comment.trim()) {
      throw new AppError("Write a comment to return or reject.");
    }
    await checkPassword(c, actor, password);
    await c.query(
      `update ncf_approval set decision=$2, comment=$3, decided_at=$4, auth_method='PASSWORD', signer_name=$5, signer_position=$6,
              verify_code = case when $2 = 'APPROVED' then $7 else null end
       where id=$1`,
      [pending.id, decision, comment.trim() || null, now, actor.name, actor.position ?? "Approver", randomToken(12)],
    );
    await audit(c, { entity: "ncf", entityId: id, action: `APPROVAL_${decision}`, field: `step ${pending.step_no}`, newValue: comment || null, actorType: "USER", actorId: actor.id });
    if (decision === "RETURNED") {
      await c.query("update ncf set status='DRAFT' where id=$1", [id]);
      await enqueue(c, {
        event: "NCF_RETURNED", refTable: "ncf", refId: id, toUserId: n.created_by,
        subject: `NCF ${n.ncf_no} was returned`, body: `${actor.name}: ${comment}\n${appUrl()}/ncf/${id}`,
      });
      return "DRAFT";
    }
    if (decision === "REJECTED") {
      await c.query("update ncf set status='VOID', void_reason=$2 where id=$1", [id, `Rejected by ${actor.name}: ${comment}`]);
      await enqueue(c, {
        event: "NCF_REJECTED", refTable: "ncf", refId: id, toUserId: n.created_by,
        subject: `NCF ${n.ncf_no} was rejected`, body: `${actor.name}: ${comment}`,
      });
      return "VOID";
    }
    const next = await one<{ approver_id: number }>(
      c,
      "select approver_id from ncf_approval where ncf_version_id = $1 and decision is null order by step_no limit 1",
      [pending.version_id],
    );
    if (next) {
      await enqueue(c, {
        event: "NCF_STEP_APPROVED", refTable: "ncf", refId: id, toUserId: next.approver_id,
        subject: `NCF ${n.ncf_no} waits for your approval`, body: `${appUrl()}/ncf/${id}`,
      });
      return "WAITING_APPROVAL";
    }
    await c.query("update ncf set status='APPROVED', approved_at=$2 where id=$1", [id, now]);
    for (const u of await usersWithRole(c, ["PURCHASING"])) {
      await enqueue(c, {
        event: "NCF_APPROVED", refTable: "ncf", refId: id, toUserId: u.id,
        subject: `NCF ${n.ncf_no} is approved and ready to send to ${n.supplier_name}`, body: `${appUrl()}/ncf/${id}`,
      });
    }
    // Read-only copies to PPIC and the QC Incoming archive (FD section 3) need their recipients named first.
    return "APPROVED";
  });
}

// ---------- Purchasing sends (FD section 10) ----------
// No link to the system leaves Integra: Purchasing exports the form as PDF, emails it from their own mailbox,
// and records when it went out. That time starts the supplier's response clock.

/** Purchasing sent the exported form to the supplier at `sentAt`. Starts the response clock. */
export async function markSent(actor: Actor, id: number, sentAt: Date, now = new Date()) {
  return tx(async (c) => {
    const n = await lockNcf(c, id);
    requireRole(actor, ["PURCHASING", "PCH_DIV_HEAD"]);
    expectStatus(n, "APPROVED");
    if (sentAt.getTime() > now.getTime() + 60_000) throw new AppError("Sent at cannot be in the future.");
    if (n.approved_at && sentAt.getTime() < Math.floor(n.approved_at.getTime() / 60_000) * 60_000) {
      throw new AppError("The form cannot be sent before the NCF was approved.");
    }
    const req = await one<{ id: number }>(
      c,
      `insert into supplier_request(ref_no, type, supplier_id, ncf_id, status, send_method, sent_by, sent_at)
       values ($1,'NCF',$2,$3,'SENT','EMAIL',$4,$5) returning id`,
      [`RQ-${n.ncf_no}`, n.supplier_id, id, actor.id, sentAt],
    );
    await c.query("update ncf set status='SENT' where id=$1", [id]);
    await audit(c, { entity: "ncf", entityId: id, action: "SENT", field: "sent_at", newValue: sentAt.toISOString(), actorType: "USER", actorId: actor.id });
    return { requestId: req!.id };
  });
}

// ---------- Verify and close (FD section 11) ----------

/** Closing records that Purchasing checked the supplier's reply. No verification note: the reply is kept as received. */
export async function close(actor: Actor, id: number, now = new Date()) {
  return tx(async (c) => {
    const n = await lockNcf(c, id);
    requireRole(actor, ["PURCHASING", "PCH_DIV_HEAD"]);
    expectStatus(n, "RESPONDED");
    await c.query("update ncf set status='CLOSED', closed_at=$2, closed_by=$3 where id=$1", [id, now, actor.id]);
    await c.query("update supplier_request set status='CLOSED', closed_at=$2 where ncf_id=$1", [id, now]);
    await audit(c, { entity: "ncf", entityId: id, action: "CLOSE", actorType: "USER", actorId: actor.id });
    await enqueue(c, {
      event: "NCF_CLOSED", refTable: "ncf", refId: id, toUserId: n.created_by,
      subject: `NCF ${n.ncf_no} is closed`, body: `NCF ${n.ncf_no} was verified and closed.`,
    });
  });
}

// ---------- Purchasing cancels (owner's decision, 30 Dec 2026) ----------

/**
 * Purchasing checks an approved NCF before sending it; when it does not hold up, they cancel it with a reason instead.
 * Only at Approved (nothing has gone to the supplier yet). The NCF becomes Void, its receipt is free for a new NCF,
 * and QC and the approvers who signed it are told why. No signature: Purchasing is not in the approval chain.
 */
export async function cancelNcf(actor: Actor, id: number, reason: string) {
  return tx(async (c) => {
    const n = await lockNcf(c, id);
    requireRole(actor, ["PURCHASING", "PCH_DIV_HEAD"]);
    expectStatus(n, "APPROVED");
    const why = reason.trim();
    if (why.length < 10 || why.length > 1000) throw new AppError("Write why the NCF is cancelled (10 to 1,000 characters).");
    await c.query("update ncf set status='VOID', void_reason=$2 where id=$1", [id, `Cancelled by ${actor.name}: ${why}`]);
    await audit(c, { entity: "ncf", entityId: id, action: "CANCEL", field: "status", oldValue: "APPROVED", newValue: why, actorType: "USER", actorId: actor.id });
    const signers = await q<{ approver_id: number }>(c,
      `select distinct a.approver_id from ncf_approval a join ncf_version v on v.id = a.ncf_version_id
       where v.ncf_id = $1 and v.version_no = $2`, [id, n.current_version]);
    for (const to of new Set([n.created_by, ...signers.map((x) => x.approver_id)])) {
      await enqueue(c, {
        event: "NCF_CANCELLED", refTable: "ncf", refId: id, toUserId: to,
        subject: `NCF ${n.ncf_no} was cancelled by Purchasing`, body: `${actor.name}: ${why}`,
      });
    }
  });
}
