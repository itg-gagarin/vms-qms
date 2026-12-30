# Decisions

Decisions the owner made, and design choices that follow from them. Change one only with the owner's agreement, and
record the change here with its date.

## Owner decisions

| Date | Decision | Where it shows |
| --- | --- | --- |
| Nov 2026 | **No supplier-facing page or link.** Purchasing exports the form, emails it from their own mailbox and marks it sent; the supplier replies by email and Purchasing attaches the reply. | `modules/ncf/purchasing.ts`, migration 007 |
| Nov 2026 | **The supplier's copy carries the same document and signature QR codes** as the internal print. They open only the read-only `/v` pages, which show nothing beyond what is printed. | `/print/[id]?export=1`, `src/app/v` |
| Nov 2026 | **Closing takes no verification note.** `ncf.closure_note` stays only for rows closed before migration 008. | `workflow.close`, migration 008 |
| Nov 2026 | **The supplier's reply is kept as received.** The system does not re-type or interpret the CAPA in it. | `capa_response`, Supplier Outbox |
| Nov 2026 | **NCF numbers start at 1** each period; numbers already used are skipped. Format and reset period are set in Master Settings. | `modules/ncf/numbering.ts` |
| Nov 2026 | **Indonesian national holidays and cuti bersama 2026–2027** are loaded as calendar defaults (SKB 3 Menteri); Super Admin can change them. | migration 012, Master Settings → Calendar |
| Nov 2026 | **SAP Goods Receipt lists open receipts only** (no NCF yet, not cancelled in SAP). | migration 011 |
| 28 Dec 2026 | **App font is Plus Jakarta Sans, with Helvetica as the fallback**; codes, quantities and dates stay in Geist Mono. | `src/app/layout.tsx`, `src/app/globals.css` |
| 26 Nov 2026 | **UI in shadcn/ui style with the INTEC colours**, replacing the INTEC component styles (green stays the advancing action; saving is near-black instead of indigo; Geist fonts). | `components.json`, `src/app/globals.css`, `src/components/ui` |
| 26 Nov 2026 | **Database on Neon (Singapore)**, with the app moved to Railway's Singapore region alongside it; a fresh database with the demo data, not a copy of the old one. | [HANDOVER.md](HANDOVER.md) |
| 26 Nov 2026 | **SAP receipts arrive through n8n**: n8n runs the MRReg + PO query in SAP B1 and posts the rows to a write-only endpoint with an Import key; `/api/v1` stays read-only. The feed's copy of the query drops the status and open-PO filters so cancellations and quickly-closed receipts are not lost. | `integrations/n8n/README.md` |
| 27 Nov 2026 | **Live goes clean with real SAP data**: a fresh production database (accounts, Integra Group unit, settings; no demo NCFs or receipts), receipts pulled from the n8n webhook every 30 minutes Mon–Sat 06:00–21:00 WIB plus Sync now. | `integrations/n8n/README.md` |
| 27 Nov 2026 | **A staging environment for QA**: same app, own database (`qms_staging`), volume, secrets and URL, real SAP receipts via Sync now only; releases go to staging before production. Demo databases and the first Railway Postgres removed. | [HANDOVER.md](HANDOVER.md) |
| 28 Dec 2026 | **On-prem file storage can be the office RustFS** (S3-compatible, 192.168.10.119): new files go to one private bucket through the server; disk and Blob files saved earlier still open. Reachable only from the office network, so not usable from Vercel. | `src/platform/files.ts`, [HANDOVER.md](HANDOVER.md) |
| 28 Dec 2026 | **The printed form follows FR/IG/ALL/QA/QUAC/001 Rev.01 (29/12/2026)**: logo header, version beside the QR, Arial, a verification and closing box on page 2, six time-trail stages with date and time apart. Stage 4 "Diterima supplier" is one Purchasing button, "Supplier confirmed receipt", that records the click time (downloading the form does not count; the clock still runs from stage 3 to 5). "Hasil verifikasi" stays empty: closing takes no note. | `src/components/ncf/print-form.tsx`, `FORM_CODE` in `src/modules/ncf/labels.ts` |
| 28 Dec 2026 | **Accounts only from a Super Admin; passwords they set are temporary.** No sign-up page. A new account or a reset carries `must_change_password`: `requireUser` sends the person to `/account/password` before any page or action. Anyone can change their own password (current one first, audited). A real server's seed makes one Super Admin (`SEED_ADMIN_EMAIL`), never demo accounts; production's demo accounts were deactivated. | `src/platform/auth.ts`, `changeOwnPassword` in `src/modules/admin/accounts.ts`, `scripts/seed.ts` |
| 29 Dec 2026 | **The app is called ITG Digital NCF** (tab title, sidebar, sign-in). Tab icon: "ITG" on INTEC green, amber on staging like the staging logo. | `src/app/layout.tsx`, `public/icons/`, `public/favicon.ico` |
| 29 Dec 2026 | **The whole app is in Bahasa Indonesia or English; Bahasa is the default.** Each person picks it in the account menu (kept on their account, audited) or on the sign-in page (kept in a cookie). Paper-form field names, the printed form and the public QR pages stay Indonesian in both. Status names in Bahasa: Draf, Menunggu persetujuan, Disetujui, Terkirim, Dibalas, Ditutup, Batal; "hk" = hari kerja. The terms need a check by QC and Purchasing. | `src/platform/i18n.ts`, `src/platform/i18n-id.ts`, `db/migrations/017_locale.sql` |
| 30 Dec 2026 | **No "Add supplier" in Supplier Master: suppliers come only from SAP.** Every MRReg brings its vendor (code and name) and an NCF starts only from an MRReg, so a supplier typed in by hand could never get an NCF; a mistyped code would stay as a stray row. Purchasing still keeps NCF contacts and may rename. Returns only with the Unmatched Draft (AC-04), if the owner decides on it. | `src/modules/suppliers`, `src/modules/ncf/sap-feed.ts` |
| 30 Dec 2026 | **Everyone with the Reports menu can download the Reports workbook** (before: QC, approvers and Auditor only), **with every stage in the detail sheets**, so they add up to the figures. One .xlsx with the dashboard figures (Summary, By Status, By Month, By Supplier, By Category) and the records behind them (NCFs, Items, Approvals: one row per signature on every version), same filters as the page. QC and approvers still get only their Business Units; drafts only for QC, Auditor and Super Admin. English only, for everyone (sheets, headers, statuses); the data stays as entered. | `exportXlsx` in `src/modules/ncf/reports.ts`, `/api/ncf/export` |
| 14 Dec 2026 | **Hosting moves from Railway to Vercel (Hobby, Singapore)**, side by side until Railway is switched off; files in private Vercel Blob; SAP pull triggered by n8n every 30 min (Hobby cron is daily); the Vercel address for now. | [HANDOVER.md](HANDOVER.md) |
| Nov 2026 | **The VMS is a separate platform.** It reads QMS data through the read-only API; the QMS is built to take more quality modules. | `src/app/api/v1`, [ARCHITECTURE.md](ARCHITECTURE.md) |

## Design choices

**Electronic signature by password re-entry.** Submitting and every approval re-check the signer's password at the
moment of signing; the signature stores the person, position, time and a hash of the NCF version. This is the
agreed control and is still pending compliance sign-off (UU ITE Pasal 11).

**Signing dialog.** Approve, Return and Reject each open a dialog that shows what is being signed (NCF, version,
supplier, items and defects, step), states what the signature means in Indonesian, and asks for the password. Return
and Reject need a reason; common reasons are one tap away. After approving, the approver goes straight to the next NCF
waiting for their signature. QC's submit uses the same dialog; if the form is incomplete, the missing sections are
highlighted first and no password is asked.

Alternatives considered:

- *Batch approval* (select several, one password): faster, but the approver signs NCFs they did not open. Not adopted.
- *Remember the password for a few minutes:* weakens the signature (anyone at the unlocked screen could sign). Not
  adopted.
- *Passkey or fingerprint (WebAuthn) instead of the password:* faster on phones and at least as strong. A good next
  step, but it changes the signature method and needs the owner's and compliance's agreement.

**Landing page.** Everyone lands on Home after login. It shows the work waiting for that person (drafts, NCFs to sign,
NCFs to send, overdue supplier replies, replies to verify) and one main action for their role.

**Phone navigation.** A floating bottom bar: Home, NCFs, a centre action, Alerts, Menu. The centre action follows the
person's main role:

| Role | Centre action |
| --- | --- |
| QC Inspector | New NCF (+) |
| NCF Approver (QC Manager, WHS Manager, GM) | To sign, with the count |
| Purchasing, PCH Div. Head | Supplier Outbox, with the count to send |
| Auditor, Super Admin | Reports |

A person with several roles gets the first in that order (`primaryRole`, `platform/access.ts`).
| 30 Dec 2026 | **Manual NCF for goods with no MRReg or PO.** Same flow (sign, approvals, Purchasing, reply, close); QC picks or types the supplier (a typed one is kept in Supplier Master with `source = MANUAL`, reused by vendor code or name; the SAP feed takes it over when it sends the same code). Only supplier, problem description, one item and one evidence file are needed to sign; PO/SJ numbers, dates, item codes, quantities other than the defect, goods status, reasons and follow-up are optional. Supersedes the 30 Dec "no Add supplier" reasoning for this path; Supplier Master still has no Add button. | `createManualDraft`, `updateManualHeader`, `addManualItem` in `src/modules/ncf/workflow.ts`, `/ncf/new/manual` |
| 30 Dec 2026 | **An SAP NCF may cover several POs of its MRReg, and carry several reasons.** Reasons are a Bahasa list of 7 (Rusak / cacat, Dimensi tidak sesuai, Warna / finishing tidak sesuai, Salah barang / spesifikasi, Jumlah kurang, Kemasan rusak, Lainnya), each with an English name for English prints and the workbook; the old categories were renamed in place. In Reports an NCF counts once under each of its reasons. | migration 018, `setPos`, `updateHeader` |
| 30 Dec 2026 | **Purchasing (or PCH Div. Head) may cancel an Approved NCF with a reason**, after checking it and before sending: it becomes Void (`Cancelled by …: reason`), the MRReg is open again, QC and the version's approvers are notified. No signature (Purchasing is not in the chain). Not after sending. | `cancelNcf` in `src/modules/ncf/workflow.ts` |
| 30 Dec 2026 | **The printed form and the supplier copy can be printed in English** (switch on the print page, `?lang=en`); Bahasa stays the default and matches the paper form. Same layout and QR codes; only the words change. The `/v` pages stay Indonesian. | `src/components/ncf/print-text.ts`, `/print/[id]` |
| 30 Dec 2026 | **Purchasing and PCH Div. Head also see Void NCFs** (they cancel some), and land on the NCF after cancelling. In the workbook a Void NCF reads **"Cancelled (Purchasing)"** or **"Rejected (approver)"**, with the reason in "Cancel / Reject Reason". | `STATUSES_BY_ROLE`, `voidLabel` in `src/modules/ncf/reports.ts` |
| 30 Dec 2026 | **Pick first, type only when missing.** On a manual NCF the supplier is chosen from Supplier Master (search by name or vendor code) and only "Not in the list" opens the typed fields; items are searched in the item master, and a found item links to it (`ncf_item.item_id`) with its code, name and unit. On an SAP NCF the item is chosen from the MRReg lines and its code, PO, unit and Jumlah Datang fill read-only fields. Pick lists are the shadcn Combobox (Popover + Command), readable on phones. | `src/components/ui/combobox.tsx`, `src/components/ncf/{supplier,item}-picker.tsx` |
