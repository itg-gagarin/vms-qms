import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { at, photo, rebuildDb } from "./helpers.mts";

const { pool, one, q } = await import("../src/platform/db.ts");
const { loadActor } = await import("../src/platform/access.ts");
const ncf = await import("../src/modules/ncf/index.ts");
const pur = await import("../src/modules/ncf/purchasing.ts");

type Actor = NonNullable<Awaited<ReturnType<typeof loadActor>>>;
const users: Record<string, Actor> = {};
const PW = "demo1234";

before(async () => {
  rebuildDb();
  for (const l of ["qc", "qcm", "whs", "gm", "pur", "pch", "audit", "admin"]) {
    const u = await one<{ id: number }>(pool, "select id from app_user where email = $1", [`${l}@demo.local`]);
    users[l] = (await loadActor(pool, u!.id))!;
  }
});
after(async () => pool.end());

/** An NCF whose exported form Purchasing sent at `sentAt` (WIB). */
async function sentNcf(sentAt: string) {
  const mr = (await one<{ id: number }>(pool, "select id from mrreg where mrreg_no = '260012841'"))!.id;
  const id = await ncf.createDraft(users.qc, mr, at("2026-11-02 08:00"));
  await ncf.updateHeader(users.qc, id, {
    inspect_date: "2026-11-02", inspect_time: "08:00", goods_status: "FAILED", hold_note: "",
    problem_category_ids: ["1"], problem_desc: "Printing jelek di bagian belakang box.", follow_up: "Retur semua.",
  });
  const [l] = await ncf.mrregLines(id);
  await ncf.addItem(users.qc, id, l.id, 10, 2, 100);
  await ncf.addEvidence(users.qc, id, [photo("x.png", String(id))], "");
  await ncf.submit(users.qc, id, PW, at("2026-11-02 09:00"));
  for (const who of ["qcm", "whs", "gm"]) await ncf.decide(users[who], id, "APPROVED", PW, "", at("2026-11-02 10:00"));
  await ncf.markSent(users.pur, id, at(sentAt));
  return id;
}

const reply = () => new File([Buffer.from("Dear Integra, root cause: ink ran out on the night shift.")], "reply.eml", { type: "message/rfc822" });

describe("Purchasing records when the supplier received the NCF (stage 4)", () => {
  test("only Purchasing, only while waiting for the reply, never before sending or in the future; corrections are audited", async () => {
    const id = await sentNcf("2026-11-05 09:00");
    await assert.rejects(pur.recordSupplierReceipt(users.qc, id, at("2026-11-05 11:00")), /role/);
    await assert.rejects(pur.recordSupplierReceipt(users.pur, id, at("2026-11-05 08:00")), /before it was sent/);
    await assert.rejects(pur.recordSupplierReceipt(users.pur, id, new Date(Date.now() + 3_600_000)), /future/);

    await pur.recordSupplierReceipt(users.pur, id, at("2026-11-05 11:00"), at("2026-11-05 11:30"));
    await pur.recordSupplierReceipt(users.pch, id, at("2026-11-05 10:30"), at("2026-11-05 12:00"));
    const d = await ncf.getNcf(users.pur, id);
    assert.deepEqual(d.request!.supplier_received_at, at("2026-11-05 10:30"));
    assert.equal(d.request!.receipt_recorded_by_name, users.pch.name);
    assert.equal(d.request!.response_working_days, null, "the clock does not stop at receipt");
    const log = await q<{ old_value: string | null; new_value: string }>(pool,
      "select old_value, new_value from audit_log where entity = 'ncf' and entity_id = $1 and action = 'SUPPLIER_RECEIVED' order by id", [id]);
    assert.deepEqual(log.map((l) => [l.old_value, l.new_value]),
      [[null, at("2026-11-05 11:00").toISOString()], [at("2026-11-05 11:00").toISOString(), at("2026-11-05 10:30").toISOString()]]);

    await pur.markReturned(users.pur, id, { receivedAt: at("2026-11-10 14:00"), files: [reply()], note: "" }, at("2026-11-10 15:00"));
    assert.equal((await ncf.getNcf(users.pur, id)).request!.response_working_days, 3, "still counted from sending (stage 3 to 5)");
    await assert.rejects(pur.recordSupplierReceipt(users.pur, id, at("2026-11-06 09:00")), /waits for the supplier/);
  });
});

describe("Purchasing records the supplier's emailed reply (Returned)", () => {
  let id = 0;

  test("only Purchasing can mark returned; the reply must be attached and not predate sending", async () => {
    id = await sentNcf("2026-11-05 09:00"); // Thursday
    const input = { receivedAt: at("2026-11-10 14:00"), files: [reply()], note: "" };
    await assert.rejects(pur.markReturned(users.qc, id, input), /role/);
    await assert.rejects(pur.markReturned(users.pur, id, { ...input, files: [] }), /Attach/);
    await assert.rejects(pur.markReturned(users.pur, id, { ...input, receivedAt: at("2026-11-04 09:00") }), /before the form was sent/);
    await assert.rejects(pur.markReturned(users.pur, id, { ...input, receivedAt: new Date(Date.now() + 3_600_000) }), /future/);
  });

  test("the clock stops at the received time, not when Purchasing clicks; the reply is kept as received", async () => {
    const r = await pur.markReturned(users.pur, id, { receivedAt: at("2026-11-10 14:00"), files: [reply()], note: "Balasan email Hendra" }, at("2026-11-13 09:00"));
    // Thu 05/11 → Tue 10/11: Fri, Mon, Tue = 3 working days (the later click on Friday 13/11 does not count).
    assert.equal(r.workingDays, 3);
    const d = await ncf.getNcf(users.pur, id);
    assert.equal(d.status, "RESPONDED");
    assert.equal(d.request!.response_working_days, 3);
    assert.equal(d.capa!.received_via, "PURCHASING");
    assert.equal(d.capa!.root_cause, null, "no CAPA is re-typed or read automatically");
    assert.ok(d.evidence.some((e) => e.file_name === "reply.eml" && e.capa_response_id), "reply file kept");
    assert.ok(d.evidence.some((e) => e.caption === "Balasan email Hendra"), "note kept");
    await assert.rejects(pur.markReturned(users.pur, id, { receivedAt: at("2026-11-11 09:00"), files: [reply()], note: "" }), /waiting for the supplier/);
  });

  test("closing takes no verification note", async () => {
    await ncf.close(users.pur, id);
    assert.equal((await ncf.getNcf(users.pur, id)).status, "CLOSED");
  });

  test("the Supplier Outbox lists contacts and the running clock, one page at a time", async () => {
    const a = await sentNcf("2026-11-11 09:00");
    const b = await sentNcf("2026-11-11 10:00");
    const { rows, total } = await pur.listDispatch(users.pur, "waiting", 1, 1);
    assert.equal(total, 2);
    assert.equal(rows.length, 1, "page size is respected");
    assert.equal(rows[0].id, a, "oldest sent first");
    assert.equal(rows[0].running, true);
    assert.ok(rows[0].contacts.some((c) => c.email === "qa@premier.demo"));
    assert.equal((await pur.listDispatch(users.pur, "waiting", 2, 1)).rows[0].id, b);
    await assert.rejects(pur.listDispatch(users.qc, "waiting"), /role/);
  });
});

describe("Reports and export", () => {
  test("dashboard counts replies and waits; export has an NCF sheet and an Items sheet; roles are enforced", async () => {
    const rep = await import("../src/modules/ncf/reports.ts");
    const period = { from: "2026-01-01", to: "2026-12-31" };
    const d = await rep.dashboard(users.qcm, period);
    const sent = await q<{ n: number }>(pool, "select count(*)::int as n from ncf where status = 'SENT'");
    const replied = await q<{ n: number }>(pool, "select count(*)::int as n from supplier_request where responded_at is not null");
    assert.equal(d.kpi.waiting, sent[0].n);
    assert.equal(d.kpi.responded, replied[0].n);
    assert.ok(d.suppliers.length > 0 && d.monthly.length > 0);

    // Whoever has the Reports menu downloads the workbook (owner's decision, 30 Dec 2026), with the same scope as its dashboard.
    for (const u of [users.qc, users.pur, users.pch, users.audit, users.admin]) assert.ok((await rep.exportXlsx(u, period)).ncfs > 0);
    const x = await rep.exportXlsx(users.qcm, period);
    const submitted = await q<{ n: number }>(pool, "select count(*)::int as n from ncf where status <> 'DRAFT'");
    assert.equal(x.ncfs, submitted[0].n, "approvers export every submitted NCF, not drafts");
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(new Uint8Array(x.buffer).buffer);
    assert.deepEqual(wb.worksheets.map((w) => w.name),
      ["Summary", "By Status", "By Month", "By Supplier", "By Category", "NCFs", "Items", "Approvals"]);
    assert.equal(wb.getWorksheet("NCFs")!.rowCount - 1, x.ncfs);
    assert.equal(wb.getWorksheet("Items")!.rowCount - 1, x.items);
    assert.equal(wb.getWorksheet("Approvals")!.rowCount - 1, x.approvals);
    const signed = await q<{ n: number }>(pool, "select count(*)::int as n from ncf_approval where decision is not null");
    assert.equal(x.approvals, signed[0].n, "one row per signature, every version");
    // The figures match the dashboard: status counts add up to the NCFs, the summary carries the KPIs.
    const perStatus = wb.getWorksheet("By Status")!.getSheetValues().slice(2).reduce((t, r) => t + Number((r as unknown[])[2] ?? 0), 0);
    assert.equal(perStatus, x.ncfs, "status rows add up to the NCF sheet");
    const sum = wb.getWorksheet("Summary")!.getSheetValues().map((r) => (r as unknown[] | undefined)?.slice(1, 3)).filter(Boolean) as unknown[][];
    assert.ok(sum.some(([l, v]) => l === "Raised" && v === x.ncfs));
    assert.ok(sum.some(([l, v]) => l === "Waiting for reply" && v === d.kpi.waiting));
    assert.equal(wb.getWorksheet("NCFs")!.getRow(1).getCell(1).value, "NCF No.", "English headers");
    const english = Object.values((await import("../src/modules/ncf/labels.ts")).STATUS_LABEL);
    const statuses = (wb.getWorksheet("NCFs")!.getColumn(2).values as unknown[]).slice(2);
    assert.ok(statuses.length > 0 && statuses.every((v) => english.includes(String(v))), "English status names");
    await assert.rejects(rep.dashboard(users.qc, { from: "2026-12-31", to: "2026-01-01" }), /starts after it ends/);
  });
});

describe("Supplier Master", () => {
  test("Purchasing, PCH and Super Admin manage suppliers and contacts; QC cannot; every change is audited", async () => {
    const sup = await import("../src/modules/suppliers/index.ts");
    await assert.rejects(sup.listSuppliers(users.qc, ""), /role/);
    const { rows, total } = await sup.listSuppliers(users.pur, "VLP", 1, 10);
    assert.ok(total >= 2 && rows.every((r) => r.code.startsWith("VLP")));

    // Suppliers come only from SAP with their MRReg: the Supplier Master has no way to add one.
    assert.equal("createSupplier" in sup, false);
    const id = (await one<{ id: number }>(pool, "insert into supplier(sap_vendor_code, name) values ('VLP09999', 'Uji Coba, PT') returning id::int as id"))!.id;
    await assert.rejects(sup.saveContact(users.pur, { id: null, supplierId: id, name: "Tanpa Kontak", email: "", phone: "", active: true, ncf: true }), /email or a phone/);
    const c = await sup.saveContact(users.pur, { id: null, supplierId: id, name: "Rina (QA)", email: "QA@ujicoba.demo", phone: "", active: true, ncf: true });
    await sup.saveContact(users.pur, { id: c, supplierId: id, name: "Rina (QA)", email: "qa@ujicoba.demo", phone: "0812", active: false, ncf: true });
    await sup.renameSupplier(users.pur, id, "Uji Coba Sejahtera, PT");

    const s = await sup.getSupplier(users.pur, id);
    assert.equal(s.code, "VLP09999");
    assert.equal(s.name, "Uji Coba Sejahtera, PT");
    assert.deepEqual(s.contacts.map((x) => [x.email, x.active]), [["qa@ujicoba.demo", false]]);
    const log = await q<{ action: string }>(pool, "select action from audit_log where entity = 'supplier' and entity_id = $1 order by id", [id]);
    assert.deepEqual(log.map((l) => l.action), ["ADD_CONTACT", "EDIT_CONTACT", "RENAME_SUPPLIER"]);

    // The NCF history shows only the stages the department works with: Purchasing never sees drafts.
    const premier = (await one<{ id: number }>(pool, "select id from supplier where sap_vendor_code = 'VLP00412'"))!.id;
    const hist = await sup.getSupplier(users.pur, premier);
    assert.ok(hist.ncfs.length > 0 && hist.ncfs.every((n) => !["DRAFT", "WAITING_APPROVAL"].includes(n.status)));
  });
});

describe("API for the VMS", () => {
  test("only Super Admin makes keys; requests need a valid, unrevoked key; drafts are left out", async () => {
    const api = await import("../src/platform/api-keys.ts");
    const ncfsRoute = await import("../src/app/api/v1/ncfs/route.ts");
    const respRoute = await import("../src/app/api/v1/responsiveness/route.ts");
    await assert.rejects(api.createApiKey(users.pur, "VMS"), /role/);
    const key = await api.createApiKey(users.admin, "VMS reports");
    assert.match(key, /^vms_[0-9a-f]{8}_/);
    const call = (route: { GET: (r: Request) => Promise<Response> }, path: string, k?: string) =>
      route.GET(new Request(`http://local${path}`, { headers: k ? { authorization: `Bearer ${k}` } : {} }));

    assert.equal((await call(ncfsRoute, "/api/v1/ncfs")).status, 401);
    assert.equal((await call(ncfsRoute, "/api/v1/ncfs", key.slice(0, -2) + "xx")).status, 401);
    const res = await call(ncfsRoute, "/api/v1/ncfs?from=2026-01-01&to=2026-12-31&size=500", key);
    assert.equal(res.status, 200);
    const body = await res.json() as { data: { status: string; items: unknown[]; supplier_code: string }[]; total: number };
    assert.ok(body.total > 0 && body.data.every((r) => r.status !== "DRAFT"));
    assert.ok(body.data.some((r) => r.items.length > 0 && r.supplier_code));
    assert.equal((await call(ncfsRoute, "/api/v1/ncfs?status=NOPE", key)).status, 400);

    const rr = await call(respRoute, "/api/v1/responsiveness?from=2026-01-01&to=2026-12-31", key);
    const resp = await rr.json() as { summary: { responded: number }; suppliers: unknown[] };
    assert.equal(rr.status, 200);
    assert.ok(resp.suppliers.length > 0 && resp.summary.responded >= 1);

    const [k] = (await api.listApiKeys(users.admin)).filter((x) => x.name === "VMS reports");
    assert.ok(k.last_used_at, "use is recorded");
    await api.revokeApiKey(users.admin, k.id);
    assert.equal((await call(ncfsRoute, "/api/v1/ncfs", key)).status, 401);
  });
});
