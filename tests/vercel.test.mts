import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { rebuildDb } from "./helpers.mts";

// What the Vercel set-up adds: browser uploads are only allowed where and to whom they should be, their references
// are checked, and background jobs only start with a scheduler's secret.
const { pool, one } = await import("../src/platform/db.ts");
const { loadActor } = await import("../src/platform/access.ts");
const { parseBlobRefs, saveFile } = await import("../src/platform/files.ts");
const { jobAllowed } = await import("../src/platform/job-auth.ts");
const { uploadGrant } = await import("../src/modules/ncf/uploads.ts");

type Actor = NonNullable<Awaited<ReturnType<typeof loadActor>>>;
const u: Record<string, Actor> = {};
before(async () => {
  rebuildDb();
  for (const l of ["qc", "pur", "qcm"]) {
    const id = (await one<{ id: number }>(pool, "select id from app_user where email = $1", [`${l}@demo.local`]))!.id;
    u[l] = (await loadActor(pool, id))!;
  }
});
after(async () => pool.end());

describe("browser uploads", () => {
  test("QC may upload evidence and Purchasing the supplier's reply, each in its own folder only", () => {
    const g = uploadGrant(u.qc, "evidence", "uploads/evidence/foto.jpg");
    assert.ok(g.allowedContentTypes.includes("image/jpeg") && g.addRandomSuffix && g.maximumSizeInBytes >= 50 * 1024 * 1024);
    assert.ok(uploadGrant(u.pur, "reply", "uploads/reply/balasan.pdf"));
    assert.throws(() => uploadGrant(u.qcm, "evidence", "uploads/evidence/x.jpg"), /role/);
    assert.throws(() => uploadGrant(u.qc, "reply", "uploads/reply/x.pdf"), /role/);
    assert.throws(() => uploadGrant(u.qc, "evidence", "uploads/reply/x.jpg"), /own folder/);
    assert.throws(() => uploadGrant(u.qc, "evidence", "uploads/evidence/../reply/x.jpg"), /own folder/);
    assert.throws(() => uploadGrant(u.qc, "anything", "uploads/anything/x"), /Unknown/);
  });

  test("the form's upload references are read strictly, and refused where files go through the server", async () => {
    assert.deepEqual(parseBlobRefs(JSON.stringify([{ pathname: "uploads/evidence/a-x1.jpg", name: "a.jpg" }])), [{ pathname: "uploads/evidence/a-x1.jpg", name: "a.jpg" }]);
    assert.deepEqual(parseBlobRefs(null), []);
    assert.throws(() => parseBlobRefs("not json"), /upload them again/);
    assert.throws(() => parseBlobRefs(JSON.stringify([{ pathname: "files/ab/secret", name: "x" }])), /not where uploads go/);
    delete process.env.BLOB_READ_WRITE_TOKEN;
    await assert.rejects(saveFile(pool, { pathname: "uploads/evidence/a.jpg", name: "a.jpg" }), /through the server/);
  });
});

describe("background jobs", () => {
  test("start only with the job secret or Vercel's cron secret", () => {
    process.env.JOB_SECRET = "job-s3cret";
    process.env.CRON_SECRET = "cron-s3cret";
    const req = (h: Record<string, string>) => new Request("http://test.local/api/jobs/sap-pull", { headers: h });
    assert.equal(jobAllowed(req({ "x-job-secret": "job-s3cret" })), true);
    assert.equal(jobAllowed(req({ authorization: "Bearer cron-s3cret" })), true);
    assert.equal(jobAllowed(req({ "x-job-secret": "wrong" })), false);
    assert.equal(jobAllowed(req({})), false);
    delete process.env.JOB_SECRET;
    delete process.env.CRON_SECRET;
    assert.equal(jobAllowed(req({ "x-job-secret": "" })), false, "no secret set: nobody may start a job");
  });
});
