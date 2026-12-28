import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { photo, rebuildDb } from "./helpers.mts";

// On-prem file storage in an S3-compatible bucket (RustFS, MinIO). The settings checks always run; the round trip runs
// when S3_TEST_ENDPOINT points at a throwaway S3 server (e.g. `moto_server -p 9199`, then S3_TEST_ENDPOINT=http://127.0.0.1:9199).
const { pool } = await import("../src/platform/db.ts");
const { readStoredFile, s3Config, saveFile } = await import("../src/platform/files.ts");
const { CreateBucketCommand, S3Client } = await import("@aws-sdk/client-s3");

const S3_VARS = ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_REGION", "BLOB_READ_WRITE_TOKEN"];
const clear = () => { for (const k of S3_VARS) delete process.env[k]; };

before(() => rebuildDb());
after(async () => { clear(); await pool.end(); });

describe("S3 settings", () => {
  test("files stay on disk unless S3_ENDPOINT is set, and a half-set S3 is refused rather than silently ignored", () => {
    clear();
    assert.equal(s3Config(), null);
    process.env.S3_ENDPOINT = "http://192.168.10.119:9101";
    assert.throws(() => s3Config(), /S3_BUCKET/);
    Object.assign(process.env, { S3_BUCKET: "qms-files", S3_ACCESS_KEY_ID: "a", S3_SECRET_ACCESS_KEY: "b" });
    assert.deepEqual(s3Config(), { endpoint: "http://192.168.10.119:9101", bucket: "qms-files", accessKeyId: "a", secretAccessKey: "b", region: "us-east-1" });
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_x";
    assert.equal(s3Config(), null, "Vercel Blob wins when both are set");
    clear();
  });
});

describe("S3 round trip", { skip: !process.env.S3_TEST_ENDPOINT && "S3_TEST_ENDPOINT not set" }, () => {
  test("a photo goes to the bucket under its content hash, opens again, and a disk file saved earlier still opens", async () => {
    clear();
    const disk = await saveFile(pool, photo("lama.png", "disk"));

    Object.assign(process.env, { S3_ENDPOINT: process.env.S3_TEST_ENDPOINT, S3_BUCKET: "qms-test", S3_ACCESS_KEY_ID: "test", S3_SECRET_ACCESS_KEY: "test" });
    const client = new S3Client({ endpoint: process.env.S3_ENDPOINT, region: "us-east-1", forcePathStyle: true, credentials: { accessKeyId: "test", secretAccessKey: "test" } });
    await client.send(new CreateBucketCommand({ Bucket: "qms-test" })).catch(() => undefined);

    const f = photo("cacat.png", "s3");
    const saved = await saveFile(pool, f);
    const row = (await pool.query("select storage_key, sha256 from file_object where id = $1", [saved.id])).rows[0];
    assert.match(row.storage_key, /^s3:files\/[0-9a-f]{2}\/[0-9a-f]{64}$/);
    assert.ok(row.storage_key.endsWith(row.sha256), "the object is named by the content hash the signature covers");

    const back = await readStoredFile(pool, saved.id);
    assert.deepEqual(back.data, Buffer.from(await f.arrayBuffer()));
    assert.equal((await saveFile(pool, photo("lagi.png", "s3"))).id, saved.id, "the same content is stored once");
    assert.equal((await readStoredFile(pool, disk.id)).mime, "image/png", "files saved on disk before the switch still open");

    await pool.query("update file_object set storage_key = 's3:files/00/missing' where id = $1", [saved.id]);
    await assert.rejects(readStoredFile(pool, saved.id), /not found/);
    clear();
  });
});
