// Who may start a background job over HTTP: a scheduler holding the job secret. Vercel Cron sends
// "Authorization: Bearer <CRON_SECRET>"; n8n, cron or Windows Task Scheduler send "x-job-secret: <JOB_SECRET>".
export function jobAllowed(req: Request) {
  const job = process.env.JOB_SECRET;
  const cron = process.env.CRON_SECRET;
  if (job && req.headers.get("x-job-secret") === job) return true;
  return !!cron && req.headers.get("authorization") === `Bearer ${cron}`;
}
