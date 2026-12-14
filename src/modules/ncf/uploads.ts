// Who may upload which files straight to the Blob store (browser uploads, see platform/files.ts). The NCF rules still
// decide when the files are attached: addEvidence and markReturned check the NCF's status and the person again.
import { requireRole, type Actor, type Role } from "@/platform/access";
import { ALLOWED, LIMITS, UPLOAD_PREFIX } from "@/platform/files";
import { AppError } from "@/platform/util";

export type UploadPurpose = "evidence" | "reply";
const WHO: Record<UploadPurpose, Role[]> = { evidence: ["QC_INSPECTOR"], reply: ["PURCHASING", "PCH_DIV_HEAD"] };

/** The upload grant for a signed-in person: where the file may go, which types, how large. Throws when not allowed. */
export function uploadGrant(actor: Actor, purpose: unknown, pathname: string) {
  if (purpose !== "evidence" && purpose !== "reply") throw new AppError("Unknown upload.");
  requireRole(actor, WHO[purpose]);
  if (!pathname.startsWith(`${UPLOAD_PREFIX}${purpose}/`) || pathname.includes("..")) throw new AppError("Uploads go to their own folder.");
  return { allowedContentTypes: Object.keys(ALLOWED), maximumSizeInBytes: LIMITS.bytesVideo, addRandomSuffix: true };
}
