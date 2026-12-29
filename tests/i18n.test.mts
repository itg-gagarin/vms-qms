import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { collectKeys } = await import("../scripts/i18n-keys.mts");
const { ID } = await import("../src/platform/i18n-id.ts");
const { translate } = await import("../src/platform/i18n.ts");

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

describe("Bahasa dictionary", () => {
  test("every text the app shows has Bahasa", () => {
    const missing = [...collectKeys()].filter(([k]) => !(k in ID)).map(([k, where]) => `${where}  ${JSON.stringify(k)}`);
    assert.deepEqual(missing, [], `add these to src/platform/i18n-id.ts:\n${missing.join("\n")}`);
  });

  test("each entry keeps the placeholders of its English text", () => {
    const wrong = Object.entries(ID).filter(([k, v]) => placeholders(k) !== placeholders(v)).map(([k]) => k);
    assert.deepEqual(wrong, []);
  });
});

describe("translate", () => {
  test("English stays as written, with values filled in", () => {
    assert.equal(translate("en", "Approve NCF {ncf_no}", { ncf_no: "001/XII/2026" }), "Approve NCF 001/XII/2026");
  });

  test("Bahasa fills the values into the translation", () => {
    assert.equal(translate("id", "Approve NCF {ncf_no}", { ncf_no: "001/XII/2026" }), "Setujui NCF 001/XII/2026");
  });

  test("a message the modules already filled in is matched as a template", () => {
    assert.equal(translate("id", "NCF 004/XII/2026 waits for your approval"), "NCF 004/XII/2026 menunggu persetujuan Anda");
    // the value inside is translated too
    assert.equal(translate("id", "This NCF is Closed. The action is not allowed in this status."),
      "NCF ini berstatus Ditutup. Tindakan ini tidak diizinkan pada status tersebut.");
  });

  test("the more specific template wins", () => {
    assert.equal(translate("id", "at least 8 characters"), "minimal 8 karakter");
    assert.equal(translate("id", "at least 3"), "minimal 3");
  });

  test("unknown text falls back to English, and Indonesian labels pass through", () => {
    assert.equal(translate("id", "Something new"), "Something new");
    assert.equal(translate("id", "Tanggal Periksa"), "Tanggal Periksa");
  });
});
