import { runReminders } from "@/modules/ncf/reminders";
import { jobAllowed } from "@/platform/job-auth";

// Once a day: Vercel Cron (GET, vercel.json) or another scheduler (POST with x-job-secret).
async function run(req: Request) {
  if (!jobAllowed(req)) return Response.json({ error: "forbidden" }, { status: 403 });
  return Response.json({ sent: await runReminders() });
}
export const GET = run;
export const POST = run;
