import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { uploadGrant } from "@/modules/ncf/uploads";
import { currentUser } from "@/platform/auth";
import { directUploads } from "@/platform/files";
import { AppError } from "@/platform/util";

/**
 * Browser uploads to the Blob store ask here for a short-lived permission. Only signed-in people with the right role,
 * allowed file types and the size limit; the file is attached to an NCF later, by the form, through the NCF rules.
 */
export async function POST(req: Request) {
  if (!directUploads()) return Response.json({ error: "Uploads go through the server here." }, { status: 404 });
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });
  try {
    const body = (await req.json()) as HandleUploadBody;
    const result = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const purpose = (JSON.parse(clientPayload ?? "{}") as { purpose?: unknown }).purpose;
        return { ...uploadGrant(user, purpose, pathname), tokenPayload: String(user.id) };
      },
    });
    return Response.json(result);
  } catch (e) {
    const status = e instanceof AppError ? e.status ?? 403 : 400;
    return Response.json({ error: e instanceof Error ? e.message : "Upload refused." }, { status });
  }
}
