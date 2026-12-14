// Evidence and supplier-reply files. Two stores, chosen by the server's settings:
// - Vercel Blob (BLOB_READ_WRITE_TOKEN set): private blobs. Browsers upload straight to it (Vercel functions refuse
//   request bodies over 4.5 MB), then the form sends a reference (BlobRef) that is checked here against the stored blob.
// - Disk (STORAGE_DIR, default ./storage) for development, tests and container hosts: files come through the server.
// A file_object row records where the bytes are: a disk key "ab/<sha256>" or "blob:<pathname>".
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { get, head, put } from "@vercel/blob";
import type { Db } from "./db";
import { one } from "./db";
import { AppError, sha256 } from "./util";

/** A file the browser already put in the Blob store; the server checks it before recording it. */
export type BlobRef = { pathname: string; name: string };
export type IncomingFile = File | BlobRef;

/** Whether files go to Vercel Blob (browsers upload directly) or to the server's disk. */
export const directUploads = () => !!process.env.BLOB_READ_WRITE_TOKEN;
/** Browser uploads must land under this prefix, one folder per purpose. */
export const UPLOAD_PREFIX = "uploads/";
const BLOB = "blob:";

export const LIMITS = {
  filesPerNcf: 10,
  filesPerCapa: 5,
  bytesPhotoOrDoc: 10 * 1024 * 1024,
  bytesVideo: 50 * 1024 * 1024,
};

export const ALLOWED: Record<string, "PHOTO" | "VIDEO" | "DOC"> = {
  "image/jpeg": "PHOTO",
  "image/png": "PHOTO",
  "image/webp": "PHOTO",
  "image/heic": "PHOTO",
  "video/mp4": "VIDEO",
  "video/quicktime": "VIDEO",
  "application/pdf": "DOC",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "DOC",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOC",
  // Supplier replies saved from the mail client (.eml, .msg) or as plain text.
  "message/rfc822": "DOC",
  "application/vnd.ms-outlook": "DOC",
  "text/plain": "DOC",
};

export function kindOf(mime: string) {
  const k = ALLOWED[mime];
  if (!k) throw new AppError(`File type ${mime || "unknown"} is not allowed. Use photo, video, PDF, Word or Excel.`);
  return k;
}

const storageDir = () => resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DIR ?? "./storage");

/** Reads the "blobs" field a form sends after browser uploads: [{ pathname, name }, ...]. */
export function parseBlobRefs(raw: unknown): BlobRef[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  let list: unknown;
  try { list = JSON.parse(raw); } catch { throw new AppError("The uploaded files could not be read; upload them again."); }
  if (!Array.isArray(list)) throw new AppError("The uploaded files could not be read; upload them again.");
  return list.map((x) => {
    const r = x as Partial<BlobRef>;
    if (typeof r.pathname !== "string" || !r.pathname.startsWith(UPLOAD_PREFIX) || r.pathname.includes("..")) {
      throw new AppError("An uploaded file is not where uploads go; upload it again.");
    }
    return { pathname: r.pathname, name: String(r.name ?? r.pathname.split("/").pop()).slice(0, 200) };
  });
}

const sizeLimit = (kind: "PHOTO" | "VIDEO" | "DOC") => (kind === "VIDEO" ? LIMITS.bytesVideo : LIMITS.bytesPhotoOrDoc);

/** Records a file the browser uploaded to the Blob store, after checking its real type and size there. */
async function saveBlobRef(db: Db, ref: BlobRef): Promise<{ id: number; kind: "PHOTO" | "VIDEO" | "DOC" }> {
  if (!directUploads()) throw new AppError("Uploads go through the server here; choose the file again.");
  const key = BLOB + ref.pathname;
  const existing = await one<{ id: number; mime: string }>(db, "select id::int as id, mime from file_object where storage_key = $1", [key]);
  if (existing) return { id: existing.id, kind: kindOf(existing.mime) };
  const blob = await head(ref.pathname).catch(() => null);
  if (!blob) throw new AppError(`${ref.name} did not finish uploading; upload it again.`);
  const kind = kindOf(blob.contentType);
  if (blob.size === 0) throw new AppError("The file is empty.");
  if (blob.size > sizeLimit(kind)) throw new AppError(`${ref.name} is larger than ${Math.round(sizeLimit(kind) / 1024 / 1024)} MB.`);
  // The sha256 column must be unique: a blob path is unique (random suffix), so its hash stands in for the content's.
  const row = await one<{ id: number }>(db,
    "insert into file_object(file_name, mime, bytes, storage_key, sha256) values ($1,$2,$3,$4,$5) returning id::int as id",
    [ref.name, blob.contentType, blob.size, key, sha256(Buffer.from(key))]);
  return { id: row!.id, kind };
}

/** Stores the bytes once per content hash and returns the file_object id. */
export async function saveFile(db: Db, file: IncomingFile): Promise<{ id: number; kind: "PHOTO" | "VIDEO" | "DOC" }> {
  if (!(file instanceof File)) return saveBlobRef(db, file);
  const kind = kindOf(file.type);
  const max = kind === "VIDEO" ? LIMITS.bytesVideo : LIMITS.bytesPhotoOrDoc;
  if (file.size === 0) throw new AppError("The file is empty.");
  if (file.size > max) throw new AppError(`${file.name} is larger than ${Math.round(max / 1024 / 1024)} MB.`);
  const buf = Buffer.from(await file.arrayBuffer());
  const hash = sha256(buf);
  const existing = await one<{ id: number }>(db, "select id::int as id from file_object where sha256 = $1", [hash]);
  if (existing) return { id: existing.id, kind };
  let key = join(hash.slice(0, 2), hash);
  if (directUploads()) {
    const blob = await put(`files/${key}`, buf, { access: "private", contentType: file.type, addRandomSuffix: false, allowOverwrite: true });
    key = BLOB + blob.pathname;
  } else {
    await mkdir(join(/*turbopackIgnore: true*/ storageDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(/*turbopackIgnore: true*/ storageDir(), key), buf);
  }
  const row = await one<{ id: number }>(
    db,
    "insert into file_object(file_name, mime, bytes, storage_key, sha256) values ($1,$2,$3,$4,$5) returning id::int as id",
    [file.name.slice(0, 200), file.type, file.size, key, hash],
  );
  return { id: row!.id, kind };
}

export async function readStoredFile(db: Db, fileId: number) {
  const f = await one<{ file_name: string; mime: string; storage_key: string }>(
    db,
    "select file_name, mime, storage_key from file_object where id = $1",
    [fileId],
  );
  if (!f) throw new AppError("File not found.", 404);
  if (f.storage_key.startsWith(BLOB)) {
    const r = await get(f.storage_key.slice(BLOB.length), { access: "private" });
    if (!r || r.statusCode !== 200) throw new AppError("File not found.", 404);
    return { ...f, data: Buffer.from(await new Response(r.stream).arrayBuffer()) };
  }
  const data = await readFile(join(/*turbopackIgnore: true*/ storageDir(), f.storage_key));
  return { ...f, data };
}
