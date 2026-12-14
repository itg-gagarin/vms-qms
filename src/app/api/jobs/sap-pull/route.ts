import { pullSapMrreg, SAP_PULL_JOB } from "@/modules/ncf/sap-feed";
import { jobAllowed } from "@/platform/job-auth";
import { withLease } from "@/platform/jobs";
import { AppError } from "@/platform/util";

// The SAP pull, started by a scheduler: n8n every 30 minutes (x-job-secret) and Vercel Cron once a day as a backup.
// The lease keeps it to one run at a time, together with Sync now.
export const maxDuration = 300;

async function run(req: Request) {
  if (!jobAllowed(req)) return Response.json({ error: "forbidden" }, { status: 403 });
  try {
    let result: Awaited<ReturnType<typeof pullSapMrreg>> | undefined;
    const ran = await withLease(SAP_PULL_JOB, 15, async () => { result = await pullSapMrreg(null); });
    return Response.json(ran ? { ran: true, ...result } : { ran: false, reason: "a pull is already running" });
  } catch (e) {
    if (e instanceof AppError) return Response.json({ ran: true, error: e.message }, { status: e.status ?? 502 });
    throw e;
  }
}
export const GET = run;
export const POST = run;
