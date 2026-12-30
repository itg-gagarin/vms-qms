import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { at, photo, rebuildDb } from "./helpers.mts";

// Imported after helpers so DATABASE_URL points at the test database.
const { pool, one, q } = await import("../src/platform/db.ts");
const { loadActor } = await import("../src/platform/access.ts");
const ncf = await import("../src/modules/ncf/index.ts");

type Actor = NonNullable<Awaited<ReturnType<typeof loadActor>>>;
const users: Record<string, Actor> = {};
const PW = "demo1234";
let bu = 0;

before(async () => {
  rebuildDb();
  for (const l of ["qc", "qcm", "whs", "gm", "pur", "pch", "audit"]) {
    const u = await one<{ id: number }>(pool, "select id from app_user where email = $1", [`${l}@demo.local`]);
    users[l] = (await loadActor(pool, u!.id))!;
  }
  bu = (await one<{ id: number }>(pool, "select id from business_unit order by id limit 1"))!.id;
});
after(async () => pool.end());

const header = { inspect_date: "2026-11-20", inspect_time: "09:00", goods_status: "", hold_note: "", problem_category_ids: [], problem_desc: "", follow_up: "" };
const empty = { po_no: "", sj_no: "", sj_date: "", receipt_date: "" };
const signAll = async (id: number) => {
  for (const who of ["qcm", "whs", "gm"]) await ncf.decide(users[who], id, "APPROVED", PW, "");
};

describe("Manual NCF: no MRReg or PO", () => {
  let id = 0;

  test("QC types a supplier SAP does not have; it is kept and marked MANUAL, and reused by name", async () => {
    await assert.rejects(ncf.createManualDraft(users.pur, { buId: bu, name: "CV Maju Jaya" }), /role/);
    await assert.rejects(ncf.createManualDraft(users.qc, { buId: bu, name: " " }), /Supplier name/);
    await assert.rejects(ncf.createManualDraft(users.qc, { buId: bu, name: "CV Maju Jaya", code: "x y" }), /Vendor code/);
    id = await ncf.createManualDraft(users.qc, { buId: bu, name: "CV  Maju Jaya" }, at("2026-11-20 08:30"));
    const d = await ncf.getNcf(users.qc, id);
    assert.equal(d.source, "MANUAL");
    assert.equal(d.mrreg_id, null);
    assert.equal(d.supplier_name, "CV Maju Jaya");
    assert.equal(d.supplier_code, null);
    assert.equal(d.status, "DRAFT");
    const s = await one<{ source: string }>(pool, "select source from supplier where id = $1", [d.supplier_id]);
    assert.equal(s!.source, "MANUAL");
    // Same name again (any case): the same supplier, no duplicate.
    const again = await ncf.createManualDraft(users.qc, { buId: bu, name: "cv maju jaya" }, at("2026-11-20 08:31"));
    assert.equal((await ncf.getNcf(users.qc, again)).supplier_id, d.supplier_id);
    // An SAP supplier picked by its vendor code.
    const sap = await ncf.createManualDraft(users.qc, { buId: bu, name: "whatever", code: "vlp00412" }, at("2026-11-20 08:32"));
    assert.equal((await ncf.getNcf(users.qc, sap)).supplier_name, "Premier");
  });

  test("only four things are needed to sign: problem, one item, one evidence file (the supplier is there already)", async () => {
    const miss = ncf.missingParts(await ncf.getNcf(users.qc, id)).map((m) => m.part);
    assert.deepEqual(miss, ["B", "D", "E"]);
    await assert.rejects(ncf.submit(users.qc, id, PW), /At least one item.*Uraian masalah.*evidence/s);
  });

  test("manual header and items: optional fields stay empty; quantity rules still hold when given", async () => {
    await assert.rejects(ncf.updateManualHeader(users.qc, id, { ...empty, receipt_date: "2026-11-25" }), /before Tanggal Masuk|future/);
    await ncf.updateManualHeader(users.qc, id, { ...empty, po_no: "PO-LOKAL-17, PO-LOKAL-18", sj_no: "SJ 0091", receipt_date: "2026-11-19" });
    await assert.rejects(ncf.addManualItem(users.qc, id, { code: "", name: "", uom: "", received: "", sample: "", defect: "2", ret: "" }), /Nama Barang/);
    await assert.rejects(ncf.addManualItem(users.qc, id, { code: "", name: "Kain", uom: "", received: "", sample: "", defect: "0", ret: "" }), /at least 1/);
    await assert.rejects(ncf.addManualItem(users.qc, id, { code: "", name: "Kain", uom: "", received: "", sample: "3", defect: "5", ret: "" }), /less than Jumlah Cacat/);
    await assert.rejects(ncf.addManualItem(users.qc, id, { code: "", name: "Kain", uom: "", received: "10", sample: "", defect: "2", ret: "11" }), /Qty Retur/);
    await ncf.addManualItem(users.qc, id, { code: "", name: "Kain jok abu", uom: "M", received: "", sample: "", defect: "4", ret: "" });
    await ncf.addManualItem(users.qc, id, { code: "KJ-02", name: "Kain jok hitam", uom: "M", received: "120", sample: "20", defect: "5", ret: "5" });
    // Found in the item master: picked, linked, its code and name taken from there (what was typed is ignored).
    await assert.rejects(ncf.searchItems(users.pur, "tombu"), /role/);
    assert.deepEqual(await ncf.searchItems(users.qc, "t"), [], "at least 2 characters");
    const [master] = await ncf.searchItems(users.qc, "tombu spindle");
    assert.ok(master, "the item master is searched by name");
    assert.equal((await ncf.searchItems(users.qc, master.code))[0]?.id, master.id, "and by code");
    await ncf.addManualItem(users.qc, id, { itemId: master.id, code: "x", name: "x", uom: "x", received: "", sample: "", defect: "1", ret: "" });
    // SAP-only actions are refused on a manual NCF, and the other way round.
    await assert.rejects(ncf.setPos(users.qc, id, [1]), /manual NCF/);
    await assert.rejects(ncf.addItem(users.qc, id, 1, 1, 1, 0), /manual NCF/);
    const d = await ncf.getNcf(users.qc, id);
    assert.equal(d.po_no, "PO-LOKAL-17, PO-LOKAL-18");
    assert.equal(d.receipt_date, "2026-11-19");
    assert.deepEqual(d.items.map((i) => [i.item_name, i.item_code, i.qty_received, i.qty_sample, i.qty_defect]), [
      ["Kain jok abu", null, null, null, 4],
      ["Kain jok hitam", "KJ-02", 120, 20, 5],
      [master.name, master.code, null, null, 1],
    ]);
    const linked = await one<{ item_id: number }>(pool, "select item_id::int from ncf_item where ncf_id = $1 and item_id is not null", [id]);
    assert.equal(linked!.item_id, master.id);
  });

  test("signed, approved and on the API with its typed data; the snapshot says MANUAL", async () => {
    await ncf.updateHeader(users.qc, id, { ...header, problem_desc: "Kain jok belang setelah dicuci, warna tidak rata." });
    await ncf.addEvidence(users.qc, id, [photo("kain.png", "manual")], "");
    assert.deepEqual(ncf.missingParts(await ncf.getNcf(users.qc, id)), []);
    await ncf.submit(users.qc, id, PW, at("2026-11-20 10:00"));
    const snap = await one<{ s: Record<string, unknown> }>(pool,
      "select v.snapshot as s from ncf_version v where v.ncf_id = $1 and v.version_no = 1", [id]);
    assert.equal(snap!.s.source, "MANUAL");
    assert.equal(snap!.s.po_no, "PO-LOKAL-17, PO-LOKAL-18");
    assert.equal(snap!.s.sj_no, "SJ 0091", "typed SJ is kept, not overwritten from an MRReg");
    await signAll(id);
    const d = await ncf.getNcf(users.pur, id);
    assert.equal(d.status, "APPROVED");
    assert.equal(d.sj_no, "SJ 0091");
  });

  test("the workbook marks it Manual and lists the typed items", async () => {
    const { buffer } = await ncf.exportXlsx(users.audit, { from: "2026-01-01", to: "2026-12-31" });
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(new Uint8Array(buffer).buffer);
    const rows = wb.getWorksheet("NCFs")!.getSheetValues().filter(Boolean) as unknown[][];
    const head = rows[0];
    const no = (await ncf.getNcf(users.pur, id)).ncf_no;
    const row = rows.find((r) => r.includes(no))!;
    assert.equal(row[head.indexOf("Source")], "Manual");
    const items = wb.getWorksheet("Items")!.getSheetValues().filter(Boolean) as unknown[][];
    assert.ok(items.some((r) => r.includes("Kain jok abu")));
  });
});

describe("Purchasing cancels an approved NCF after checking it", () => {
  test("only Purchasing, only at Approved, with a reason; it becomes Void and QC and the approvers are told", async () => {
    const id = await ncf.createManualDraft(users.qc, { buId: bu, name: "UD Sumber Rejeki" }, at("2026-11-21 08:00"));
    await ncf.addManualItem(users.qc, id, { code: "", name: "Busa D23", uom: "LBR", received: "", sample: "", defect: "3", ret: "" });
    await ncf.updateHeader(users.qc, id, { ...header, inspect_date: "2026-11-21", problem_desc: "Busa sobek di tepi potongan, 3 lembar." });
    await ncf.addEvidence(users.qc, id, [photo("busa.png", "cancel")], "");
    await assert.rejects(ncf.cancelNcf(users.pur, id, "Barang sudah sesuai spesifikasi."), /status|Draft/i, "not before approval");
    await ncf.submit(users.qc, id, PW, at("2026-11-21 09:00"));
    await signAll(id);

    await assert.rejects(ncf.cancelNcf(users.qc, id, "Barang sudah sesuai spesifikasi."), /role/);
    await assert.rejects(ncf.cancelNcf(users.qcm, id, "Barang sudah sesuai spesifikasi."), /role/);
    await assert.rejects(ncf.cancelNcf(users.pur, id, "salah"), /10 to 1,000/);
    await ncf.cancelNcf(users.pch, id, "Barang sudah sesuai spesifikasi PO, dicek ulang bersama PPIC.");

    const d = await ncf.getNcf(users.pur, id);
    assert.equal(d.status, "VOID", "Purchasing still sees the NCF it cancelled");
    assert.ok((await ncf.listNcf(users.pur, "all", "VOID")).some((r) => r.id === id));
    assert.match(d.void_reason!, /^Cancelled by .+: Barang sudah sesuai spesifikasi PO/);
    const trail = await ncf.auditTrail(id);
    assert.ok(trail.some((a) => a.action === "CANCEL"));
    const told = await q<{ recipient_user_id: number }>(pool,
      "select recipient_user_id::int from notification_outbox where event = 'NCF_CANCELLED' and ref_id = $1 order by 1", [id]);
    assert.deepEqual(told.map((r) => r.recipient_user_id).sort(), [users.qc.id, users.qcm.id, users.whs.id, users.gm.id].sort());
    // The workbook says how it ended: cancelled by Purchasing, with the reason.
    const { buffer } = await ncf.exportXlsx(users.pur, { from: "2026-01-01", to: "2026-12-31" });
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(new Uint8Array(buffer).buffer);
    const rows = wb.getWorksheet("NCFs")!.getSheetValues().filter(Boolean) as unknown[][];
    const head = rows[0];
    const row = rows.find((r) => r.includes(d.ncf_no))!;
    assert.equal(row[head.indexOf("Status")], "Cancelled (Purchasing)");
    assert.match(String(row[head.indexOf("Cancel / Reject Reason")]), /Barang sudah sesuai spesifikasi PO/);
    assert.equal(ncf.voidLabel("Rejected by GM: bukan cacat"), "Rejected (approver)");
    // Once void it cannot be cancelled again or sent.
    await assert.rejects(ncf.cancelNcf(users.pur, id, "Barang sudah sesuai spesifikasi."), /status|Void/i);
    await assert.rejects(ncf.markSent(users.pur, id, new Date()), /status|Void/i);
  });

  test("an SAP NCF cancelled by Purchasing frees its MRReg for a new NCF", async () => {
    const mr = (await one<{ id: number; mrreg_no: string }>(pool, "select id, mrreg_no from mrreg where mrreg_no = '260012841'"))!;
    const id = await ncf.createDraft(users.qc, mr.id, at("2026-11-22 08:00"));
    const [l] = await ncf.mrregLines(id);
    await ncf.addItem(users.qc, id, l.id, 10, 2, 2);
    const cat = String((await ncf.problemCategories())[0].id);
    await ncf.updateHeader(users.qc, id, { ...header, inspect_date: "2026-11-22", goods_status: "FAILED", problem_category_ids: [cat],
      problem_desc: "Printing jelek di bagian belakang box.", follow_up: "Retur." });
    await ncf.addEvidence(users.qc, id, [photo("box.png", "sap-cancel")], "");
    await ncf.submit(users.qc, id, PW, at("2026-11-22 09:00"));
    await signAll(id);
    assert.equal((await ncf.searchMrreg(users.qc, mr.mrreg_no)).length, 0);
    await ncf.cancelNcf(users.pur, id, "Data NCF tidak sesuai dengan penerimaan.");
    assert.equal((await ncf.searchMrreg(users.qc, mr.mrreg_no)).length, 1, "the receipt is open again");
  });
});
