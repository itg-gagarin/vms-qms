@AGENTS.md

# VMS · NCF (QMS 1)

Digital Non Conformity Form for Integra Group: QC raises an NCF from an MRReg, managers approve in order, Purchasing
exports the form and emails it to the supplier themselves, records the supplier's emailed reply, and verifies and closes.
The main aims are a digital record and measuring responsiveness (supplier reply time and our approval/send times).
See README.md for the full flow, stack and known gaps.

## Commands

```bash
npm run db:migrate && npm run db:seed   # dev DB from .env.local (copy .env.example first)
npm run db:demo && npm run db:demo-sap  # optional demo NCFs: one per status, then 30 SAP-shaped cases (never on real data)
npm run dev                             # http://localhost:3000, demo logins <role>@demo.local / demo1234
npm test                                # node:test suites; DROPS and rebuilds TEST_DATABASE_URL every run
npm run typecheck                       # runs `next typegen` first: LayoutProps/PageProps are generated globals
npx eslint src scripts tests
npm run build
python3 tests/e2e_browser.py            # full flow in Chrome against a running, freshly seeded app (CHROME_PATH to override)
```

`TEST_DATABASE_URL` defaults to `postgres://vms:vms@localhost:55432/vms_test`. Never point it at a database you care
about. `scripts/reset.ts` drops the `public` schema.

## Where things go

- Layers (docs/ARCHITECTURE.md, enforced by ESLint): `src/app` → `src/components` → `src/modules` → `src/platform`.
  A layer never imports one above it; a module uses another module only through its `index.ts`.
- Business rules live in `src/modules/<module>` (`ncf/`, `suppliers/`, `admin/`). Each function checks the caller's role
  and the NCF status itself, so screens and Server Actions stay thin. Put new rules there, not in `src/app`.
  Anything two modules need (roles, audit, signature, calendar, settings, notifications) belongs in `src/platform`.
- A new QMS module follows docs/MODULES.md (folder, index, migration, menu group, roles, lint entry).
  The VMS is a separate platform: it reads QMS data through `/api/v1` only, never the database.
- Schema changes are new numbered files in `db/migrations/` (plain SQL, applied in order by `scripts/migrate.ts`).
  Do not edit applied migrations; `001_schema.sql` mirrors the ERD and stays unchanged.
- `src/app/(app)` is internal and needs a login; `src/app/v` (QR verification) is public and read-only, so treat what it
  receives as untrusted. `src/app/api/v1` is read-only and needs a Read API key (`src/platform/api-keys.ts`, data in `src/modules/ncf/api.ts`); it never writes.
  `src/app/api/import` is the only write API: the SAP feed from n8n, Import keys only (`src/modules/ncf/sap-feed.ts`,
  `integrations/n8n/README.md`). A key has one scope; never let a Read key write or an Import key read.
- Form fields and the printed form are Indonesian, matching the paper form (FR/IG/ALL/QA/QUAC/001 Rev.01, `FORM_CODE` in `labels.ts`), in both
  languages. Shared labels live in `src/modules/ncf/labels.ts` (no database imports there; client code uses it).
- The rest of the app is in Bahasa Indonesia (default) or English, chosen per person (`app_user.locale`, the account menu or the
  sign-in page). Write app text in English inside `t()` (`getT()` on the server, `useT()` in client code) and add its Bahasa to
  `src/platform/i18n-id.ts`; `npx tsx scripts/i18n-keys.mts --missing` lists what is missing and `tests/i18n.test.mts` fails on it.
  Modules keep English messages (AppError, notification titles); `t()` matches them against `{placeholder}` keys. Write whole
  sentences with placeholders, never fragments glued around values. The printed form and the public `/v` pages stay Indonesian only.
- Times are shown in WIB (UTC+7); supplier response time is counted in working days from `calendar_day`.
- Receipts follow the SAP MRReg export (`scripts/import-mrreg.ts`): 9-digit MRReg and PO, vendor codes, item groups,
  SAP status and its dates. Demo data uses the same shapes with made-up suppliers; never real export rows.
- The public `/v` pages show only what is printed on the form: no hashes, versions, workflow status or signing method.

## Rules

- Submitting and approving is an electronic signature (password re-entry, versioned, hashed). Do not weaken it.
- Accounts are made only by a Super Admin. A password an administrator sets is temporary (`must_change_password`):
  `requireUser` sends the person to `/account/password` first, so new pages and actions use `requireUser`, never
  `currentUser`, unless they are public. No demo accounts on real data: a real server's seed makes one Super Admin.
- Role checks go through `hasRole`/`requireRole`/`roleScopes` in `src/platform/access.ts`, never `actor.roles` directly:
  Super Admin counts as every role there, in every module. Signatures are not roles: an approval step names one
  person, and only that person signs it, Super Admin included.
- The sidebar (`src/app/(app)/layout.tsx`) and each page's guard must use the same role list.
- Every state change writes `audit_log`. Keep that when adding actions.
- No supplier-facing page or link besides the QR codes. The supplier's copy (`/print/[id]?export=1`) carries the same
  document and signature QRs as the internal print (owner's decision); they open only the read-only `/v` pages, which must
  show nothing beyond what is printed on the form. Do not add a supplier link or upload page without the owner's decision.
- Closing takes no verification note (owner's decision); `ncf.closure_note` stays only for rows closed before 008.
- The system keeps the supplier's reply as received and does not re-type or interpret the CAPA in it.
- Styling is shadcn/ui (new-york, `components.json`) themed with the INTEC colours (`src/app/globals.css`): primary is
  INTEC green with dark text. Add components with `npx shadcn@latest add <name>` into `src/components/ui`; use shadcn
  token names (`bg-background`, `text-muted-foreground`, `border`, ...), not raw colours. One advancing action per screen
  (`<Button>` or `btn btn-advance`), `btn-commit` (near-black) for saves, `btn` (outline) for everything else; plain
  classes mirror the shadcn variants for Server Action forms. Codes, quantities and dates in mono (`num`); badges only
  for states. The printed form (`print-form.tsx`) follows the paper form, not the app theme.
- Each department sees only its NCF stages (`STATUSES_BY_ROLE` in `src/modules/ncf/visibility.ts`); keep lists, pages and exports on it.
- Cache Components is off on purpose (`next.config.ts`); pages read the session and live data.
- Forms go through `ActionForm`, which checks fields itself (`noValidate`): no browser validation bubbles.
- `deploymentId` comes from `.deployment-id`, written by the Docker build, so open tabs reload after a deploy instead
  of failing with "Failed to find Server Action".
- Production is the office server, https://vms-ncf.integragroup-indonesia.com (owner's decision, 29 Dec 2026), run by
  the owner from GitLab `main`. Its DNS is internal only, so its QR codes open only on the office network until IT
  publishes `/v`. It needs `APP_URL` set to that address (QR codes are built from it); it pulls SAP itself every 30 min.
  Staging stays on Vercel (project `integra-qms`, Singapore): always `vercel deploy --target=preview`, since a plain
  `vercel deploy` goes to Vercel production. Vercel production (`integra-qms.vercel.app`) is the previous host and
  keeps the records made there; ask before deploying to it. On Vercel, files go to private Blob through browser uploads
  (`/api/files/upload`, `src/platform/files.ts`); on the office server, `S3_ENDPOINT` puts them in RustFS.
  Each `file_object.storage_key` says where its bytes are (`ab/<hash>`, `s3:…`, `blob:…`); never rewrite `sha256`
  when moving files: signed NCF snapshots include the evidence hashes.
- Releases go to the `staging` environment first; QA checks there before the same commit goes to production, the
  office server through GitLab (docs/HANDOVER.md, "Environments and releases"). Never point staging at `qms_prod`; staging carries
  `APP_ENV=staging` (banner, amber logo, tab title, print watermark: `src/platform/environment.ts`), production never does.
- GitLab (`gitlab.integragroup-indonesia.com/sayyid/vms-ncf`) mirrors `main` and is reachable only from the office
  network, so the owner pushes it from their PC. After every push to GitHub `main` (a merged PR), give them this
  PowerShell line, with the new `main` commit's short hash in `--is-ancestor`, in its own code block:
  `cd C:\Users\sayyid\vms-ncf-push; $gl = "https://gitlab.integragroup-indonesia.com/sayyid/vms-ncf.git"; git checkout main; if ($LASTEXITCODE -eq 0) { git pull --no-rebase --no-edit $gl main }; if ($LASTEXITCODE -eq 0) { git fetch origin main }; if ($LASTEXITCODE -eq 0) { git merge --no-edit origin/main }; if ($LASTEXITCODE -eq 0) { git merge-base --is-ancestor <hash> HEAD }; if ($LASTEXITCODE -eq 0) { git push $gl main:main }; if ($LASTEXITCODE -eq 0) { "DONE: update is on GitLab" } else { "STOPPED: copy everything above and send it to me" }`
- Never commit `.env.local`, `storage/`, `*.xlsx` (SAP exports hold real supplier data) or `tests/screens/`.
