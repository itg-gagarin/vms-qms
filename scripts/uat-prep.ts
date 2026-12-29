// Test data for SIT/UAT on staging (test script PCH-VM_NCF_TS): NCFs at every stage, made through the real business
// rules (signatures, versions, QR codes, audit trail), on staging's own open SAP receipts. Each NCF's Uraian masalah
// (Tindak lanjut on the incomplete drafts) starts with "[UAT TS-0xx]", the scenario it is for. Dates are in the past
// where a scenario needs them (an overdue reply, a send before a weekend, a closed NCF with its whole time trail).
//
// Runs only on staging (APP_ENV=staging) with UAT_PREP=1, in the staging build (package.json "vercel-build"); the
// accounts are the staging demo accounts (<role>@demo.local, password SEED_PASSWORD). The approvers in the chain may
// have their own passwords by now: for the length of the run their accounts take the QC account's password (so the
// script can sign as them, as the owner decided for this test data) and get their own back at the end, both written
// to audit_log. Runs once (audit_log UAT_PREP_DONE); afterwards it only prints the list. A run that stopped half-way
// leaves UAT NCFs without that mark: the next run voids them ("pembuatan terputus") and makes the set again.
// Never on production or real data.
import type { Actor } from "../src/platform/access.ts";
import { loadActor as loadById } from "../src/platform/access.ts";
import { one, pool, q } from "../src/platform/db.ts";
import * as ncf from "../src/modules/ncf/index.ts";
import * as pur from "../src/modules/ncf/purchasing.ts";
import { audit } from "../src/platform/audit.ts";
import { at, photo, PW, reply } from "./demo-lib.ts";

type Stage = "DRAFT_PART" | "DRAFT_FULL" | "RETURNED" | "STEP1" | "STEP2" | "STEP3" | "VOID" | "APPROVED" | "SENT" | "RESPONDED" | "CLOSED";
type Case = {
  ts: string; stage: Stage; n: number;
  /** WIB date of each step: created/inspected, submitted, step 1, step 2, step 3, sent, reply received, closed. */
  days: { create: string; submit?: string; s1?: string; s2?: string; s3?: string; sent?: string; reply?: string; close?: string };
  desc: string; cat: string; goods: "FAILED" | "HOLD" | "OTHER";
};

// Working days in December 2026: 24 (cuti bersama) and 25 (Natal) are holidays, as in the calendar.
const CASES: Case[] = [
  { ts: "TS-017, TS-020", stage: "CLOSED", n: 2, desc: "Karton penyok di sudut, tidak layak untuk ekspor.", cat: "Damaged", goods: "FAILED",
    days: { create: "2026-12-07", submit: "2026-12-07", s1: "2026-12-07", s2: "2026-12-08", s3: "2026-12-08", sent: "2026-12-09", reply: "2026-12-11", close: "2026-12-14" } },
  { ts: "TS-016", stage: "RESPONDED", n: 2, desc: "Warna tidak sesuai standar sampel yang disetujui.", cat: "Printing / finishing", goods: "FAILED",
    days: { create: "2026-12-10", submit: "2026-12-10", s1: "2026-12-10", s2: "2026-12-11", s3: "2026-12-11", sent: "2026-12-14", reply: "2026-12-22" } },
  { ts: "TS-015", stage: "SENT", n: 2, desc: "Ukuran lebih kecil dari gambar kerja, selisih 3 mm.", cat: "Dimension", goods: "FAILED",
    days: { create: "2026-12-14", submit: "2026-12-14", s1: "2026-12-14", s2: "2026-12-15", s3: "2026-12-15", sent: "2026-12-16" } },
  { ts: "TS-014", stage: "APPROVED", n: 2, desc: "Jumlah kurang dari surat jalan.", cat: "Quantity short", goods: "OTHER",
    days: { create: "2026-12-14", submit: "2026-12-14", s1: "2026-12-14", s2: "2026-12-15", s3: "2026-12-15" } },
  { ts: "TS-010", stage: "VOID", n: 1, desc: "Goresan halus pada permukaan.", cat: "Damaged", goods: "FAILED",
    days: { create: "2026-12-21", submit: "2026-12-21", s1: "2026-12-21" } },
  { ts: "TS-013", stage: "SENT", n: 3, desc: "Kemasan basah dan sobek saat diterima.", cat: "Damaged", goods: "FAILED",
    days: { create: "2026-12-22", submit: "2026-12-22", s1: "2026-12-22", s2: "2026-12-23", s3: "2026-12-23", sent: "2026-12-28" } },
  { ts: "TS-011, TS-012", stage: "APPROVED", n: 3, desc: "Barang tidak sesuai spesifikasi PO.", cat: "Wrong item", goods: "FAILED",
    days: { create: "2026-12-22", submit: "2026-12-22", s1: "2026-12-23", s2: "2026-12-28", s3: "2026-12-28" } },
  { ts: "TS-009", stage: "RETURNED", n: 1, desc: "Cacat jahitan pada sebagian barang.", cat: "Damaged", goods: "HOLD",
    days: { create: "2026-12-28", submit: "2026-12-28", s1: "2026-12-28" } },
  { ts: "TS-008", stage: "STEP2", n: 1, desc: "Retak pada sambungan, 2 dari 10 sampel.", cat: "Damaged", goods: "FAILED",
    days: { create: "2026-12-28", submit: "2026-12-28", s1: "2026-12-28" } },
  { ts: "TS-008", stage: "STEP3", n: 1, desc: "Finishing kasar dan tidak rata.", cat: "Printing / finishing", goods: "FAILED",
    days: { create: "2026-12-28", submit: "2026-12-28", s1: "2026-12-28", s2: "2026-12-29" } },
  { ts: "TS-008, TS-009, TS-010, TS-021", stage: "STEP1", n: 5, desc: "Barang cacat ditemukan saat pemeriksaan sampel.", cat: "Damaged", goods: "FAILED",
    days: { create: "2026-12-29", submit: "2026-12-29" } },
  { ts: "TS-007, TS-021", stage: "DRAFT_FULL", n: 3, desc: "Bau menyengat dan noda pada permukaan.", cat: "Other", goods: "FAILED",
    days: { create: "2026-12-29" } },
  { ts: "TS-005", stage: "DRAFT_PART", n: 2, desc: "", cat: "", goods: "FAILED", days: { create: "2026-12-29" } },
];

const MARK = "[UAT ";
const ABORTED = "Data uji: pembuatan terputus, dibatalkan.";
const tagged = "(n.problem_desc like $1 or (n.problem_desc is null and n.follow_up like $1))";

async function main() {
  if (process.env.APP_ENV !== "staging" || process.env.UAT_PREP !== "1") {
    throw new Error("uat-prep: runs only on staging (APP_ENV=staging) with UAT_PREP=1");
  }
  const done = await one(pool, "select 1 from audit_log where entity = 'uat_prep' and action = 'UAT_PREP_DONE'");
  if (done) {
    console.log("uat-prep: done before, nothing made");
  } else {
    await signingAsApprovers(async () => {
      await voidLeftovers();
      await make();
    });
    await audit(pool, { entity: "uat_prep", entityId: 0, action: "UAT_PREP_DONE", actorType: "SYSTEM" });
  }
  await report();
}

async function userByEmail(email: string) {
  const u = await one<{ id: number }>(pool, "select id from app_user where email = $1 and active", [email]);
  if (!u) throw new Error(`uat-prep: account ${email} is missing or inactive`);
  return (await loadById(pool, u.id))!;
}

/** The approver of the step that is open now, as the chain named them when the NCF was submitted. */
async function nextApprover(id: number): Promise<Actor> {
  const a = await one<{ approver_id: number }>(pool,
    `select a.approver_id from ncf_approval a join ncf_version v on v.id = a.ncf_version_id join ncf n on n.id = v.ncf_id
     where n.id = $1 and v.version_no = n.current_version and a.step_no > 0 and a.decision is null order by a.step_no limit 1`, [id]);
  if (!a) throw new Error(`uat-prep: NCF ${id} has no open approval step`);
  return (await loadById(pool, a.approver_id))!;
}

/** Runs fn while the chain's approvers sign with the QC account's password; their own come back afterwards, always. */
async function signingAsApprovers(fn: () => Promise<void>) {
  const qc = await userByEmail("qc@demo.local");
  const saved = await q<{ id: number; email: string; password_hash: string | null }>(pool,
    `select u.id::int as id, u.email, u.password_hash from app_user u
     where u.id in (select approver_id from approval_chain_step where approver_id is not null) and u.id <> $1`, [qc.id]);
  for (const u of saved) {
    await pool.query("update app_user set password_hash = (select password_hash from app_user where id = $2) where id = $1", [u.id, qc.id]);
    await audit(pool, { entity: "app_user", entityId: u.id, action: "UAT_PREP_SIGN_AS", newValue: "test data signed as this approver", actorType: "SYSTEM" });
  }
  console.log(`uat-prep: signing as ${saved.map((u) => u.email).join(", ")} for this run`);
  try {
    await fn();
  } finally {
    for (const u of saved) {
      await pool.query("update app_user set password_hash = $2 where id = $1", [u.id, u.password_hash]);
      await audit(pool, { entity: "app_user", entityId: u.id, action: "UAT_PREP_PASSWORD_BACK", actorType: "SYSTEM" });
    }
    console.log("uat-prep: approvers have their own passwords back");
  }
}

/** UAT NCFs left by a run that stopped half-way: voided, so the receipts are free and the list stays clean. */
async function voidLeftovers() {
  const qc = await userByEmail("qc@demo.local");
  const left = await q<{ id: number; status: string }>(pool,
    `select n.id::int as id, n.status from ncf n where ${tagged} and n.status not in ('VOID', 'CLOSED') order by n.id`, [`${MARK}%`]);
  for (const n of left) {
    try {
      if (n.status === "DRAFT") await ncf.submit(qc, n.id, PW);
      while ((await one<{ status: string }>(pool, "select status from ncf where id = $1", [n.id]))!.status === "WAITING_APPROVAL") {
        await ncf.decide(await nextApprover(n.id), n.id, "REJECTED", PW, ABORTED);
      }
    } catch (e) {
      console.log(`uat-prep: could not void leftover NCF ${n.id} (${(e as Error).message}); it stays as it is`);
    }
  }
  if (left.length) console.log(`uat-prep: voided ${left.length} leftover UAT NCF(s) from a run that stopped`);
}

async function make() {
  const qc = await userByEmail("qc@demo.local");
  const purch = await userByEmail("pur@demo.local");
  const total = CASES.reduce((s, c) => s + c.n, 0);

  // Open receipts with one PO, registered by 4 Dec, in the QC's units. Receipts with several POs stay free for TS-003.
  const receipts = await q<{ id: number; mrreg_no: string; po_id: number; receipt_date: string }>(pool,
    `select m.id, m.mrreg_no, min(pl.po_id)::int as po_id, m.receipt_date::text
     from mrreg m join mrreg_line l on l.mrreg_id = m.id join po_line pl on pl.id = l.po_line_id
     where not m.has_live_ncf and m.sap_status is distinct from 'CANCELED' and m.receipt_date <= '2026-12-04'
       and m.bu_id in (select bu_id from user_role where user_id = $1 and role = 'QC_INSPECTOR' and bu_id is not null)
     group by m.id having count(distinct pl.po_id) = 1 and max(l.qty_received) >= 5
     order by m.receipt_date desc, m.mrreg_no desc limit $2`, [qc.id, total]);
  if (receipts.length < total) throw new Error(`uat-prep: needs ${total} open one-PO receipts, found ${receipts.length}`);

  const cats = await q<{ id: number; name: string }>(pool, "select id::int as id, name from problem_category where active order by id");
  const catId = (name: string) => String((cats.find((c) => c.name === name) ?? cats[0])!.id);

  // Created oldest first, so the NCF numbers follow the dates.
  const jobs = CASES.flatMap((c) => Array.from({ length: c.n }, (_, i) => ({ c, i }))).sort((a, b) => a.c.days.create.localeCompare(b.c.days.create));
  let k = 0;
  for (const { c, i } of jobs) {
    const r = receipts[k++]!;
    const d = c.days;
    const t = (day: string, hm: string) => at(`${day} ${hm}`);
    const id = await ncf.createDraft(qc, r.id, t(d.create, `08:${String(10 + i * 7).padStart(2, "0")}`), r.po_id);
    const lines = await ncf.mrregLines(id);
    const line = lines.find((l) => l.qty_received >= 5) ?? lines[0]!;
    const sample = Math.min(10, Math.floor(line.qty_received));
    const defect = Math.max(1, Math.min(3, sample));
    await ncf.addItem(qc, id, line.id, sample, defect, defect);
    if (c.stage === "DRAFT_PART") {
      // No status, problem or evidence (that is the test); the tag goes in Tindak lanjut.
      await ncf.updateHeader(qc, id, { inspect_date: d.create, inspect_time: "08:00", goods_status: "", hold_note: "",
        problem_category_id: "", problem_desc: "", follow_up: `${MARK}${c.ts}] Data uji: status, masalah dan bukti diisi penguji.` });
      continue;
    }
    await ncf.updateHeader(qc, id, {
      inspect_date: d.create, inspect_time: "08:00", goods_status: c.goods,
      hold_note: c.goods === "HOLD" ? "Menunggu konfirmasi supplier dalam 24 jam." : "",
      problem_category_id: catId(c.cat), problem_desc: `${MARK}${c.ts}] ${c.desc}`, follow_up: c.goods === "FAILED" ? "Retur barang cacat." : "Klaim ke supplier.",
    });
    await ncf.addEvidence(qc, id, [photo(`uat-${r.mrreg_no}.png`, [140 + (k % 5) * 15, 120, 100])], "Foto saat pemeriksaan (data uji)");
    if (c.stage === "DRAFT_FULL") continue;

    await ncf.submit(qc, id, PW, t(d.submit!, "10:00"));
    if (c.stage === "STEP1") continue;
    if (c.stage === "VOID") {
      await ncf.decide(await nextApprover(id), id, "REJECTED", PW, "Bukan cacat, masih dalam toleransi. (data uji)", t(d.s1!, "14:00"));
      continue;
    }
    if (c.stage === "RETURNED") {
      await ncf.decide(await nextApprover(id), id, "RETURNED", PW, "Lengkapi foto bukti dari sisi lain. (data uji)", t(d.s1!, "14:00"));
      continue;
    }
    await ncf.decide(await nextApprover(id), id, "APPROVED", PW, "", t(d.s1!, "14:00"));
    if (c.stage === "STEP2") continue;
    await ncf.decide(await nextApprover(id), id, "APPROVED", PW, "", t(d.s2!, "09:00"));
    if (c.stage === "STEP3") continue;
    await ncf.decide(await nextApprover(id), id, "APPROVED", PW, "", t(d.s3!, "15:00"));
    if (c.stage === "APPROVED") continue;

    await ncf.markSent(purch, id, t(d.sent!, "10:00"), t(d.sent!, "10:05"));
    if (c.stage === "SENT") continue;
    await pur.markReturned(purch, id, {
      receivedAt: t(d.reply!, "15:30"), note: "Balasan supplier via email (data uji)",
      files: [reply(`balasan-uat-${r.mrreg_no}.txt`, `Data uji UAT. Balasan supplier untuk MRReg ${r.mrreg_no}: akar masalah dan tindakan perbaikan.`)],
    }, t(d.reply!, "15:45"));
    if (c.stage === "RESPONDED") continue;
    await ncf.close(purch, id, t(d.close!, "11:00"));
  }
  console.log(`uat-prep: made ${jobs.length} UAT NCFs`);
}

/** The list for the testers: each UAT NCF, its scenario and stage, and free receipts for TS-002 and TS-003. */
async function report() {
  const rows = await q<{ ncf_no: string; status: string; tag: string; mrreg_no: string; supplier: string; po_no: string | null; next: string | null }>(pool,
    `select n.ncf_no, n.status, substring(coalesce(n.problem_desc, n.follow_up) from '^\\[UAT ([^\\]]+)\\]') as tag, m.mrreg_no, s.name as supplier, po.po_no,
            case when n.status = 'WAITING_APPROVAL' then (
                   select 'step ' || a.step_no || ', ' || u.name from ncf_version v join ncf_approval a on a.ncf_version_id = v.id
                   join app_user u on u.id = a.approver_id
                   where v.ncf_id = n.id and v.version_no = n.current_version and a.step_no > 0 and a.decision is null
                   order by a.step_no limit 1)
                 when n.status = 'DRAFT' and n.current_version > 0 then 'returned to QC'
                 when n.status = 'DRAFT' then 'QC'
                 when n.status in ('APPROVED', 'SENT', 'RESPONDED') then 'Purchasing' end as next
     from ncf n join mrreg m on m.id = n.mrreg_id join supplier s on s.id = n.supplier_id left join purchase_order po on po.id = n.po_id
     where ${tagged} and coalesce(n.void_reason, '') not like '%' || $2 order by n.id`, [`${MARK}%`, ABORTED]);
  console.log("uat-prep: NCF | status | next | scenarios | MRReg | PO | supplier");
  for (const r of rows) console.log(`UAT ${r.ncf_no} | ${r.status} | ${r.next ?? "-"} | ${r.tag} | ${r.mrreg_no} | ${r.po_no ?? "-"} | ${r.supplier}`);
  const free = await q<{ mrreg_no: string; pos: number; supplier: string }>(pool,
    `select m.mrreg_no, count(distinct pl.po_id)::int as pos, s.name as supplier
     from mrreg m join mrreg_line l on l.mrreg_id = m.id join po_line pl on pl.id = l.po_line_id join supplier s on s.id = m.supplier_id
     where not m.has_live_ncf and m.sap_status is distinct from 'CANCELED'
     group by m.id, s.name order by m.receipt_date desc, m.mrreg_no desc`);
  console.log(`FREE one PO (TS-002, TS-004): ${free.filter((f) => f.pos === 1).slice(0, 8).map((f) => `${f.mrreg_no} (${f.supplier})`).join("; ")}`);
  console.log(`FREE several POs (TS-003): ${free.filter((f) => f.pos > 1).slice(0, 6).map((f) => `${f.mrreg_no} (${f.pos} POs, ${f.supplier})`).join("; ")}`);
}

main().then(() => pool.end(), async (e) => {
  console.error(e);
  await pool.end();
  process.exit(1);
});
