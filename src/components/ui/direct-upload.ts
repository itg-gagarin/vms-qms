"use client";

import { upload } from "@vercel/blob/client";
import { usePrepare } from "./action-form";

// Some browsers give .eml and .msg files no type; the server only accepts known types.
const BY_EXTENSION: Record<string, string> = { eml: "message/rfc822", msg: "application/vnd.ms-outlook", txt: "text/plain" };
const typeOf = (f: File) => f.type || BY_EXTENSION[f.name.split(".").pop()?.toLowerCase() ?? ""] || "";

/**
 * When `direct` is on (Vercel Blob), the form's `files` are uploaded from the browser before the form is sent and
 * replaced by `blobs` (references the server checks). Off, the files go with the form as before.
 */
export function useDirectUpload(direct: boolean, purpose: "evidence" | "reply") {
  usePrepare(async (data) => {
    if (!direct) return;
    const files = data.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length === 0) return;
    const refs = [];
    for (const f of files) {
      const safe = f.name.replace(/[^\w.-]+/g, "_").slice(-80) || "file";
      const blob = await upload(`uploads/${purpose}/${safe}`, f, {
        access: "private", handleUploadUrl: "/api/files/upload", clientPayload: JSON.stringify({ purpose }),
        contentType: typeOf(f), multipart: f.size > 8 * 1024 * 1024,
      });
      refs.push({ pathname: blob.pathname, name: f.name });
    }
    data.delete("files");
    data.set("blobs", JSON.stringify(refs));
  });
}
