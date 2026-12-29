# Handover runbook

## Environment variables

| Name | Needed | What |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL 15+ connection string. On Neon: the pooled endpoint (host with `-pooler`), `sslmode=require` |
| `DATABASE_URL_UNPOOLED` | on Neon | The direct endpoint; `scripts/migrate.ts` uses it so schema changes bypass the pooler |
| `SESSION_SECRET` | yes | Signs login cookies; 32+ characters (`openssl rand -base64 48`). Changing it signs everyone out |
| `APP_URL` | yes | Public base URL, printed in the QR codes. Changing it breaks QRs already printed |
| `BLOB_READ_WRITE_TOKEN` | on Vercel | Set by Vercel when a Blob store is connected: files go to private Vercel Blob, browsers upload directly |
| `CRON_SECRET` | on Vercel | Vercel Cron sends it as `Authorization: Bearer`; `/api/jobs/*` accept it or `JOB_SECRET` |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | on-prem, optional | Files go to an S3-compatible bucket (RustFS, MinIO) through the server. `S3_ENDPOINT` is the S3 API address, not the console; path-style; `S3_REGION` defaults to `us-east-1`. Ignored when Blob is set. Files saved earlier on disk or in Blob still open |
| `STORAGE_DIR` | without Blob or S3 | Evidence and reply files. The Docker image uses `/data/storage`; mount a persistent volume at `/data` |
| `JOB_SECRET` | for reminders | Header `x-job-secret` for `POST /api/jobs/reminders`; empty disables the endpoint |
| `DEFAULT_BU_CODE` | for imports | Business Unit that SAP receipts go to when no branch is mapped; the seed creates it (`INTEGRA` live) |
| `DEFAULT_BU_NAME` | with the above | Its name for the seed (`Integra Group` live) |
| `SAP_FEED_URL`, `SAP_FEED_API_KEY` | for the SAP feed | The n8n webhook the platform pulls receipts from, and its X-API-KEY ([integrations/n8n/README.md](../integrations/n8n/README.md)) |
| `SAP_FEED_BU_CODE` | optional | The unit SAP receipts belong to (SAP is Integra Group's ERP); default `DEFAULT_BU_CODE` |
| `SAP_FEED_SCHEDULE` | optional | `off` stops the 30-minute pull (Sync now still works) |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_NAME`, `SEED_PASSWORD` | first start of a real server | The seed's only account: a Super Admin with the temporary password `SEED_PASSWORD` (8+ characters), changed at first sign-in. No demo accounts outside the demo unit. Remove after the first sign-in |
| `SEED_PASSWORD` | demo unit only | Password for the `<role>@demo.local` demo accounts (default `demo1234`) |
| `DEMO_DATA` | test servers only | `1` loads demo NCFs once at start-up. Never on real data; remove after one deploy |
| `TEST_DATABASE_URL` | tests only | Dropped and rebuilt by every `npm test` run. Never point it at a database you care about |

Secrets go in the hosting platform's variables, never in the repository (`.env.local` is ignored by git).

## Local development

```bash
cp .env.example .env.local
npm install
npm run db:migrate && npm run db:seed
npm run dev
```

Demo logins: `qc`, `qcm`, `whs`, `gm`, `pur`, `pch`, `audit`, `admin` at `@demo.local`, password `demo1234`.
The login page shows this hint only outside production.

## Checks before every merge

```bash
npm run typecheck
npx eslint src scripts tests
npm test
npm run build
python3 tests/e2e_browser.py
```

The e2e script needs the app running on port 3000 against a freshly migrated and seeded database.

## Environments and releases

**Production is the office server** (owner's decision, 29 Dec 2026): https://vms-ncf.integragroup-indonesia.com,
deployed by the owner from GitLab `main` (`sayyid/vms-ncf`). What it needs:

- `APP_URL=https://vms-ncf.integragroup-indonesia.com`. QR codes are built from it; without it they point at
  `localhost:3000`. Check: the address under a printed QR starts with that URL.
- The name resolves only on the office network (no public DNS record, checked 29 Dec 2026), so suppliers cannot open
  its QR codes. To change that, IT publishes a public record and opens only `/v/` and `/_next/` to the internet.
- SAP receipts: the server pulls them itself every 30 minutes (`src/instrumentation-node.ts`, `SAP_FEED_*` set);
  no n8n trigger is needed. Reminders are not scheduled inside the app: call `POST /api/jobs/reminders` with
  `x-job-secret` once a day at 08:00 WIB (n8n Schedule node, or cron on the server), see "Daily reminders".
- Files in RustFS (`S3_ENDPOINT`, `S3_BUCKET`, keys); see the environment variables above.

The Vercel production below (`integra-qms.vercel.app`) is the previous host. It keeps the NCFs made there and the
QR codes it printed point to it, so keep it running until those are closed. Staging stays on Vercel.

### Vercel (staging, and the previous production)

The platform runs on **Vercel** (team `gagarin`, project `integra-qms`, Hobby plan), in Singapore (`sin1`), with the
databases on Neon (Singapore). Railway, the previous host, is stopped (all deployments removed, 12 Dec 2026).

| | Production | Staging (QA) |
| --- | --- | --- |
| URL | https://integra-qms.vercel.app | https://integra-qms-staging.vercel.app (alias of the latest staging preview) |
| Vercel environment | Production | Preview |
| Database (Neon `integra-qms`) | `qms_prod` | `qms_staging` |
| Files (Vercel Blob, private, sin1) | store `integra-qms-files` | store `integra-qms-staging-files` |
| Marked as | nothing | `APP_ENV=staging`: amber banner, amber logo, `[STAGING]` tab title, print watermark |
| SAP receipts | n8n triggers `/api/jobs/sap-pull` every 30 min; Vercel Cron once a day (06:00 WIB) as backup; Sync now | Sync now only |
| Reminders | Vercel Cron, daily 08:00 WIB | none |
| Logins | demo accounts until the real people are added | demo accounts (`@demo.local`, same password) |

Each environment has its own `SESSION_SECRET`, `JOB_SECRET` and `CRON_SECRET` (Vercel → integra-qms → Settings →
Environment Variables). Staging previews are behind Vercel Authentication (Deployment Protection) unless that is
turned off for previews in the project settings.

**Release flow:** staging first, QA checks it, then the same commit to production. Always name the target: on a
project without a Git connection a plain `vercel deploy` goes to **production**.

```bash
vercel deploy --target=preview --yes
```

```bash
vercel alias set <preview-url> integra-qms-staging.vercel.app
```

```bash
vercel deploy --prod --yes
```

The build (`npm run vercel-build`) runs `scripts/migrate.ts` and `scripts/seed.ts` against that environment's
database, then `next build`; a migration therefore reaches staging's database first. Files are uploaded from the
browser straight to the private Blob store (`/api/files/upload` grants it); the server checks each reference.

**SAP trigger in n8n** (Hobby runs Vercel Cron only once a day): a Schedule node every 30 minutes, Monday to Saturday
06:00–21:00 WIB, then an HTTP Request node: `POST https://integra-qms.vercel.app/api/jobs/sap-pull` with header
`x-job-secret: <production JOB_SECRET>`. The answer says what was new, changed or skipped. Until that is set,
production pulls SAP once a day (Vercel Cron, 06:00 WIB) and on Sync now.

**Reset staging** to a clean copy: create a new database on Neon (e.g. `qms_staging2`), point the Preview
`DATABASE_URL`/`DATABASE_URL_UNPOOLED` at it and deploy a preview; drop the old one afterwards.

**Railway (stopped):** the project `287a2df9…` still holds the `web` service config, its two file volumes and
variables, so it can be redeployed as a fallback; delete the project when no longer needed. The Docker image,
`PRUNE_ORPHAN_FILES` and `scripts/prune-files.ts` apply to that disk-based setup only.

For production, plan: Vercel Pro (Hobby is meant for non-commercial use; Pro also gives 30-minute crons, a real
staging environment and skew protection) and Neon's paid plan for backups/point-in-time restore, then a company
domain for QR codes.

## Database changes

Add `db/migrations/0NN_name.sql`. Files apply in name order, once each (tracked in `schema_migrations`). Do not edit or
rename a file that has run anywhere. Take a backup before deploying a migration to a server with real data.

## SAP MRReg import

The normal route is the SAP feed: n8n queries SAP Business One and posts the rows to `POST /api/import/sap/mrreg` with
an Import API key. Setup, the query and the workflow: [integrations/n8n/README.md](../integrations/n8n/README.md). Each
batch is listed in Master Settings → API keys → SAP feed. The xlsx importer below is the fallback:

```bash
npm run import:mrreg -- path/to/mrreg-export.xlsx
```

Running it again with the same file changes nothing. It upserts suppliers by vendor code, keeps 9-digit MRReg and PO
numbers, and reports rows it skipped or repaired (for example SJ numbers Excel turned into dates). SAP exports contain
real supplier data: never commit `*.xlsx` and never use real rows as demo data.

## Daily reminders

On Vercel, Vercel Cron runs it once a day (08:00 WIB, `vercel.json`). The office server has no built-in schedule for
it: call it once a day at 08:00 WIB from n8n or cron:

```bash
curl -X POST -H "x-job-secret: $JOB_SECRET" https://vms-ncf.integragroup-indonesia.com/api/jobs/reminders
```

It reminds Purchasing about NCFs whose supplier reply is overdue, following the window and maximum in Master
Settings. Nothing is sent to suppliers.

## API for the VMS

Create a key in Master Settings → API keys. It is shown once; only its SHA-256 is stored. Revoke it there.

```bash
curl -H "Authorization: Bearer <key>" "https://<app>/api/v1/ncfs?from=2026-01-01&to=2026-12-31&page=1&size=100"
```

```bash
curl -H "X-API-Key: <key>" "https://<app>/api/v1/responsiveness?from=2026-01-01&to=2026-12-31"
```

Filters: `from`, `to` (date raised, WIB), `status`, `supplier` (vendor code), `bu` (unit code), `page`, `size` (max
500). Drafts are never returned. The API is read-only.

## Accounts

Super Admin manages people in Master Settings → Accounts & roles: create, deactivate (records and signatures stay), reset
password, and give roles per Business Unit with an optional end date. Each approval step names one person; change it
in Master Settings → Approval chain. At least one active Super Admin always remains.
