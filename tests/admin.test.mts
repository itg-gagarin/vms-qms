import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { at, rebuildDb } from "./helpers.mts";

const { pool, one } = await import("../src/platform/db.ts");
const { loadActor } = await import("../src/platform/access.ts");
const { workingDaysBetween } = await import("../src/platform/calendar.ts");
const numbering = await import("../src/modules/ncf/numbering.ts");
const adm = await import("../src/modules/admin/index.ts");
const ncf = await import("../src/modules/ncf/index.ts");

type Actor = NonNullable<Awaited<ReturnType<typeof loadActor>>>;
const users: Record<string, Actor> = {};
const id = async (email: string) => (await one<{ id: number }>(pool, "select id from app_user where email = $1", [email]))!.id;

before(async () => {
  rebuildDb();
  for (const l of ["qc", "qcm", "whs", "gm", "admin"]) users[l] = (await loadActor(pool, await id(`${l}@demo.local`)))!;
});
after(async () => pool.end());

describe("Super Admin settings", () => {
  test("only Super Admin manages accounts; emails are unique; passwords need 8 characters", async () => {
    await assert.rejects(adm.createUser(users.qcm, { name: "X", position: "", email: "x@demo.local", password: "longenough" }), /role/);
    await assert.rejects(adm.createUser(users.admin, { name: "X", position: "", email: "qc@demo.local", password: "longenough" }), /exists/);
    await assert.rejects(adm.createUser(users.admin, { name: "X", position: "", email: "new@demo.local", password: "short" }), /8 characters/);
    const nu = await adm.createUser(users.admin, { name: "Nadia", position: "QC Incoming", email: "Nadia@Demo.local", password: "firstpass1" });
    const bu = (await one<{ id: number }>(pool, "select id from business_unit where code = 'BU-DEMO'"))!.id;
    await adm.addRole(users.admin, nu, "QC_INSPECTOR", bu, null);
    await assert.rejects(adm.addRole(users.admin, nu, "QC_INSPECTOR", bu, null), /already/);
    const nadia = (await loadActor(pool, nu))!;
    assert.equal(nadia.email, "nadia@demo.local");
    assert.deepEqual(nadia.roles, [{ role: "QC_INSPECTOR", bu_id: bu }]);
  });

  test("an administrator's password is temporary: the person must choose their own, which is audited", async () => {
    const nu = await adm.createUser(users.admin, { name: "Temp", position: "", email: "temp@demo.local", password: "fromadmin1" });
    let temp = (await loadActor(pool, nu))!;
    assert.equal(temp.mustChangePassword, true);
    assert.equal(users.qc.mustChangePassword, false, "seeded demo accounts are not forced");
    await assert.rejects(adm.changeOwnPassword(temp, "wrongpass1", "mychoice1", "mychoice1"), /current password/);
    await assert.rejects(adm.changeOwnPassword(temp, "fromadmin1", "short", "short"), /8 characters/);
    await assert.rejects(adm.changeOwnPassword(temp, "fromadmin1", "mychoice1", "mychoice2"), /do not match/);
    await assert.rejects(adm.changeOwnPassword(temp, "fromadmin1", "fromadmin1", "fromadmin1"), /different/);
    await adm.changeOwnPassword(temp, "fromadmin1", "mychoice1", "mychoice1");
    temp = (await loadActor(pool, nu))!;
    assert.equal(temp.mustChangePassword, false);
    const bcrypt = (await import("bcryptjs")).default;
    const h = (await one<{ password_hash: string }>(pool, "select password_hash from app_user where id = $1", [nu]))!.password_hash;
    assert.ok(await bcrypt.compare("mychoice1", h));
    assert.ok(await one(pool, "select 1 from audit_log where entity = 'app_user' and entity_id = $1 and action = 'PASSWORD_CHANGED' and actor_id = $1", [nu]));
    // A reset by the administrator makes it temporary again
    await adm.resetPassword(users.admin, nu, "fromadmin2");
    assert.equal((await loadActor(pool, nu))!.mustChangePassword, true);
  });

  test("guardrails: no self-deactivation, at least one Super Admin, chain approvers stay until replaced", async () => {
    await assert.rejects(adm.setActive(users.admin, users.admin.id, false), /your own/);
    const adminRole = (await one<{ id: number }>(pool, "select id from user_role where user_id = $1 and role = 'SUPER_ADMIN'", [users.admin.id]))!.id;
    await assert.rejects(adm.removeRole(users.admin, adminRole), /at least one active Super Admin/);
    await assert.rejects(adm.setActive(users.admin, users.whs.id, false), /approval chain/);
    const log = await one<{ n: number }>(pool, "select count(*)::int as n from audit_log where entity = 'app_user'");
    assert.ok(log!.n >= 2, "account changes are audited");
  });

  test("approval chain: titled steps with named approvers who hold the approver role, no one twice", async () => {
    const bu = (await one<{ id: number }>(pool, "select id from business_unit where code = 'BU-DEMO'"))!.id;
    const step = (title: string, who: Actor | null) => ({ title, approverId: who?.id ?? null });
    await assert.rejects(adm.saveChain(users.admin, bu, [step("QC Manager", users.qcm), step("GM", users.qcm), step("", null)]), /two steps/);
    await assert.rejects(adm.saveChain(users.admin, bu, [step("QC Manager", users.qc), step("", null), step("", null)]), /Approver role/);
    await adm.saveChain(users.admin, bu, [step("QC Manager", users.qcm), step("GM", users.gm), step("", null)]);
    const steps = await adm.approvalChains();
    assert.deepEqual(steps.filter((s) => s.bu_id === bu).map((s) => s.approver_title), ["QC Manager", "GM"]);
    await adm.setActive(users.admin, users.whs.id, false); // no longer on the chain
  });

  test("numbering: format is checked; the counter can be set back, and numbers already used are skipped", async () => {
    await assert.rejects(numbering.saveNumbering(users.admin, { format: "NCF-{ROMAN}", reset: "yearly" }, null), /\{SEQ\}/);
    await assert.rejects(numbering.saveNumbering(users.admin, { format: "NCF-{SEQ:4}", reset: "yearly" }, null), /year/);
    await assert.rejects(numbering.saveNumbering(users.admin, { format: "{SEQ}/{FOO}/{YYYY}", reset: "yearly" }, null), /Unknown part/);
    await numbering.saveNumbering(users.admin, { format: "NCF/{BU}/{YY}{MM}/{SEQ:4}", reset: "yearly" }, null, at("2026-11-13 09:00"));
    await assert.rejects(numbering.saveNumbering(users.admin, { format: "NCF/{BU}/{YY}{MM}/{SEQ:4}", reset: "yearly" }, 0, at("2026-11-13 09:00")), /from 1/);
    await numbering.saveNumbering(users.admin, { format: "NCF/{BU}/{YY}{MM}/{SEQ:4}", reset: "yearly" }, 500, at("2026-11-13 09:00"));
    const mr = (await one<{ id: number }>(pool, "select id from mrreg where mrreg_no = '260014212'"))!.id;
    const n = await ncf.createDraft(users.qc, mr, at("2026-11-13 09:30"));
    assert.equal((await ncf.getNcf(users.qc, n)).ncf_no, "NCF/BU-DEMO/2611/0500");
    // Back to 500: it is taken, so the next NCF gets 0501 instead of a duplicate.
    await numbering.saveNumbering(users.admin, { format: "NCF/{BU}/{YY}{MM}/{SEQ:4}", reset: "yearly" }, 500, at("2026-11-13 10:00"));
    const n2 = await ncf.createDraft(users.qc, mr, at("2026-11-13 10:30"));
    assert.equal((await ncf.getNcf(users.qc, n2)).ncf_no, "NCF/BU-DEMO/2611/0501");
  });

  test("a role can be given in several business units at once; positions come from the list", async () => {
    const u2 = (await one<{ id: number }>(pool, "insert into business_unit(code, name) values ('BU-TWO', 'Second Unit') returning id"))!.id;
    const nu = await adm.createUser(users.admin, { name: "Sari", position: "QC Incoming", email: "sari@demo.local", password: "firstpass1" });
    await assert.rejects(adm.createUser(users.admin, { name: "X", position: "Astronaut", email: "x2@demo.local", password: "firstpass1" }), /from the list/);
    const demo = (await one<{ id: number }>(pool, "select id from business_unit where code = 'BU-DEMO'"))!.id;
    assert.equal(await adm.addRoles(users.admin, nu, "QC_INSPECTOR", [demo, u2], null), 2);
    await assert.rejects(adm.addRoles(users.admin, nu, "QC_INSPECTOR", [demo], null), /already has/);
    await assert.rejects(adm.addRoles(users.admin, nu, "QC_INSPECTOR", [], null), /at least one/);
    assert.equal(await adm.addRoles(users.admin, nu, "AUDITOR", [demo, u2], null), 1, "unscoped roles cover all units once");
    const got = await adm.getUser(users.admin, nu);
    assert.deepEqual(got.roles.filter((r) => r.role === "QC_INSPECTOR").map((r) => r.bu).sort(), ["BU-DEMO", "BU-TWO"]);
    // Editing a role: move it to all units with an end date; a second identical role is refused.
    const two = got.roles.find((r) => r.role === "QC_INSPECTOR" && r.bu === "BU-TWO")!;
    const demoRole = got.roles.find((r) => r.role === "QC_INSPECTOR" && r.bu === "BU-DEMO")!;
    await assert.rejects(adm.updateRole(users.admin, two.id, demo, null), /already has/);
    await adm.updateRole(users.admin, demoRole.id, null, "2027-06-30");
    const edited = (await adm.getUser(users.admin, nu)).roles.find((r) => r.id === demoRole.id)!;
    assert.equal(edited.bu, null);
    assert.match(String(edited.valid_to), /^2027-06-30/);
    // The role itself can change too; a role that covers all units drops the unit
    await assert.rejects(adm.updateRole(users.admin, two.id, demo, null, "AUDITOR"), /already has/);
    await adm.updateRole(users.admin, two.id, demo, null, "PURCHASING");
    const changed = (await adm.getUser(users.admin, nu)).roles.find((r) => r.id === two.id)!;
    assert.equal(changed.role, "PURCHASING");
    assert.equal(changed.bu, null);
    const adminRole = (await adm.getUser(users.admin, users.admin.id)).roles.find((r) => r.role === "SUPER_ADMIN")!;
    await assert.rejects(adm.updateRole(users.admin, adminRole.id, null, null, "AUDITOR"), /at least one active Super Admin/);
    const pid = await adm.savePosition(users.admin, null, "QC Supervisor", true);
    await adm.updateUser(users.admin, nu, { name: "Sari", position: "QC Supervisor", email: "sari@demo.local" });
    await adm.savePosition(users.admin, pid, "QC Lead", true);
    assert.equal((await adm.getUser(users.admin, nu)).position, "QC Lead", "renaming a position updates its accounts");
  });

  test("Indonesian holidays are loaded by default; a company holiday stops counting as a working day", async () => {
    // SKB 3 Menteri 2026: 24 Dec cuti bersama, 25 Dec Natal. Wed 23 Dec 09:00 to Mon 28 Dec 09:00 is 1 working day.
    assert.equal(await workingDaysBetween(pool, at("2026-12-23 09:00"), at("2026-12-28 09:00")), 1);
    const y = await adm.calendarYear(2026);
    assert.ok(y.holidays.some((h) => String(h.day).includes("2026-08-17") || h.name === "Proklamasi Kemerdekaan"));
    const before = await workingDaysBetween(pool, at("2026-11-17 09:00"), at("2026-11-20 09:00"));
    await adm.setHoliday(users.admin, "2026-11-18", "Ulang tahun perusahaan", true);
    assert.equal(await workingDaysBetween(pool, at("2026-11-17 09:00"), at("2026-11-20 09:00")), before - 1);
    await assert.rejects(adm.setHoliday(users.admin, "2026-12-26", "Sabtu", true), /Weekends/);
    await adm.setHoliday(users.admin, "2026-11-18", "", false);
    assert.equal(await workingDaysBetween(pool, at("2026-11-17 09:00"), at("2026-11-20 09:00")), before);
  });
});
