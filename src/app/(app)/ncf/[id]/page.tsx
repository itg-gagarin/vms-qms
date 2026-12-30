import { Check, Clock, CornerUpLeft, FileDown, Printer, X } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, Submit } from "@/components/ui/action-form";
import { Modal } from "@/components/ui/modal";
import { ModalForm } from "@/components/ui/modal-form";
import { ReasonChips } from "@/components/ncf/reason-chips";
import { AuditTimeline } from "@/components/ncf/audit-timeline";
import { EvidenceList, NcfPart1, NcfPart2 } from "@/components/ncf/ncf-document";
import { PhoneActionBar } from "@/components/ui/phone-action-bar";
import { StageStepper } from "@/components/ncf/stage-stepper";
import { Avatar, Banner, Section, Shell, StatusBadge } from "@/components/ui";
import { requireUser } from "@/platform/auth";
import { hasRole } from "@/platform/access";
import { workingDaysBetween } from "@/platform/calendar";
import { pool } from "@/platform/db";
import { STATUS_LABEL } from "@/modules/ncf/labels";
import { auditTrail, getNcf, type NcfDetail } from "@/modules/ncf";
import { nowWibLocal } from "@/modules/ncf/purchasing";
import { AppError, fmtDate, fmtDateTime } from "@/platform/util";
import { ReplyFiles } from "@/components/ncf/reply-files";
import { directUploads } from "@/platform/files";
import { cancelNcfAction, closeAction, decideAction, markReturnedAction, markSentAction, recordReceiptAction } from "../actions";
import { getT } from "@/platform/i18n-server";

const MESSAGES: Record<string, string> = {
  "approved-step": "Approved and signed. The next approver is notified. Nothing else waits for your signature.",
  "approved-final": "Approved and signed. The NCF is now with Purchasing to send.",
  returned: "Returned to QC with your comment.",
  rejected: "Rejected. The NCF is void.",
  closed: "NCF closed.",
  sent: "Marked as sent. The supplier's response clock is running.",
  "returned-reply": "Supplier's reply recorded and the clock stopped. Verify it and close the NCF.",
  cancelled: "NCF cancelled. It is void and is not sent; QC and the approvers are told your reason.",
  "receipt-recorded": "Supplier's receipt recorded now. It prints as stage 4, Diterima supplier.",
};

type Role = "qc" | "approver" | "purchasing" | null;

export default async function NcfPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; prev?: string }> }) {
  const t = await getT();
  const user = await requireUser();
  const { id } = await params;
  const { msg, prev } = await searchParams;
  // The trail starts loading with the NCF; it is only shown once getNcf has checked the viewer may read it.
  const trailP = auditTrail(Number(id));
  trailP.catch(() => {});
  let d: NcfDetail;
  try {
    d = await getNcf(user, Number(id));
  } catch (e) {
    if (e instanceof AppError && (e.status === 404 || e.status === 403)) notFound();
    throw e;
  }
  const trail = await trailP;
  const pending = d.status === "WAITING_APPROVAL" ? d.approvals.find((a) => a.decision === null) : undefined;
  const purchasing = hasRole(user, ["PURCHASING", "PCH_DIV_HEAD"]);
  const qc = hasRole(user, "QC_INSPECTOR", d.bu_id);
  const runningDays = d.status === "SENT" && d.request?.sent_at ? await workingDaysBetween(pool, d.request.sent_at, new Date()) : null;
  const fileHref = (f: number) => `/api/files/${f}`;

  // Who acts now, and whether that is the person looking at the page.
  const actor: Role =
    d.status === "DRAFT" && qc ? "qc"
      : pending && pending.approver_id === user.id ? "approver"
      : ["APPROVED", "SENT", "RESPONDED"].includes(d.status) && purchasing ? "purchasing"
      : null;
  // The one green (advance) action on the screen.
  const primary =
    actor === "qc" ? { href: `/ncf/${d.id}/edit`, label: t("Edit and submit") }
      : actor === "approver" ? { href: "#action", label: t("Approve as {title}", { title: pending!.title }) }
      : actor === "purchasing" ? { href: "#action", label: t(d.status === "APPROVED" ? "Mark as sent" : d.status === "SENT" ? "Mark returned" : "Verify and close") }
      : null;

  return (
    <Shell>
      <section className="card overflow-hidden p-0" aria-label={t("NCF summary")}>
        <div className="flex flex-col gap-4 px-4 pb-4 pt-4 sm:px-5 sm:pt-5">
          <nav aria-label={t("Breadcrumb")} className="flex flex-wrap items-center gap-1 text-[13px] text-muted-foreground">
            <Link href="/ncf" className="text-muted-foreground no-underline hover:text-foreground">{t("NCF Management")}</Link>
            <span aria-hidden="true" className="text-zinc-300">/</span>
            <Link href={`/ncf?status=${d.status}`} className="text-muted-foreground no-underline hover:text-foreground">{t(STATUS_LABEL[d.status])}</Link>
          </nav>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-mono text-[20px] font-semibold leading-tight tracking-tight">{t("NCF")} {d.ncf_no}</h1>
                <StatusBadge status={d.status} />
              </div>
              <p className="mt-1 text-[13px] text-muted-foreground">
                <span className="font-semibold text-foreground">{d.supplier_name}</span> <span className="num text-[12px]">{d.supplier_code}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/print/${d.id}`} className="btn" target="_blank"><Printer size={16} aria-hidden="true" /> {t("Print form")}</Link>
              {/* A jump to the action panel; when the panel is on this page, its button is the one green action. */}
              {primary && <Link href={primary.href} className={`max-md:hidden ${actor === "qc" ? "btn btn-advance" : "btn"}`}>{primary.label}</Link>}
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-border pt-4 sm:grid-cols-3 lg:grid-cols-6">
            {([
              ["No. MRReg", d.source === "MANUAL" ? t("Manual (no MRReg)") : d.mrreg_no ?? "–", d.source !== "MANUAL"],
              ["No. PO", d.po_no ?? "–", true],
              [t("Business Unit"), d.bu_name, false],
              ["Tanggal Masuk", fmtDate(d.receipt_date), true],
              ["Dibuat oleh", `${d.created_by_name}`, false],
              ["Dibuat", fmtDate(d.created_at), true],
            ] as [string, string, boolean][]).map(([k, v, mono]) => (
              <div key={k} className="min-w-0">
                <dt className="text-xs font-medium text-muted-foreground">{k}</dt>
                <dd className={`mt-0.5 truncate text-[13px] text-foreground ${mono ? "num" : ""}`} title={v}>{v}</dd>
              </div>
            ))}
          </dl>
          <StatusStrip d={d} pending={pending} runningDays={runningDays} />
        </div>
        <div className="border-t border-border bg-muted/50/60 px-3 pb-4 pt-5 sm:px-5">
          <StageStepper d={d} />
        </div>
      </section>

      {msg && MESSAGES[msg] && <Banner kind="ok">{MESSAGES[msg]}</Banner>}
      {msg === "signed-next" && prev && <Banner kind="ok">{t("Signed NCF {prev}. This is the next NCF waiting for your signature.", { prev })}</Banner>}

      {actor && actor !== "qc" && (
        <div id="action" className="scroll-mt-20">
          {actor === "approver" && pending && <ApprovalPanel d={d} pending={pending} />}
          {actor === "purchasing" && d.status === "APPROVED" && <SendPanel d={d} />}
          {actor === "purchasing" && d.status === "SENT" && <ReturnPanel d={d} runningDays={runningDays} />}
          {actor === "purchasing" && d.status === "RESPONDED" && <ClosePanel d={d} fileHref={fileHref} />}
        </div>
      )}

      {/* From 1280px wide the signatures and audit trail sit on the right; below that they follow the document. */}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-6">
          <NcfPart1 d={d} fileHref={fileHref} />
          {["SENT", "RESPONDED", "CLOSED"].includes(d.status) && <NcfPart2 d={d} fileHref={fileHref} />}
        </div>

        <aside className="flex min-w-0 flex-col gap-6 xl:sticky xl:top-4" aria-label={t("Signatures and audit trail")}>
          <Section title={t("Signatures")} aside={d.version && d.version.version_no > 1 ? `Versi ${d.version.version_no}` : undefined}>
            {d.approvals.length === 0 ? (
              <p className="text-muted-foreground">{t("Signatures start when QC submits.")}</p>
            ) : (
              <ol className="flex flex-col">
                {d.approvals.map((a) => (
                  <li key={a.id} className="flex gap-3 border-t border-border py-2.5 first:border-t-0 first:pt-0 last:pb-0">
                    <Avatar name={a.signer_name} size={30} />
                    <div className="min-w-0 flex-1">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold">{a.title}</span>
                      <span className={`text-[13px] font-medium ${a.decision === "APPROVED" ? "text-status-emerald" : a.decision ? "text-status-red" : "text-muted-foreground"}`}>
                        {a.decision === "APPROVED" ? t("Signed") : a.decision === "RETURNED" ? t("Returned") : a.decision === "REJECTED" ? t("Rejected")
                          : d.status !== "WAITING_APPROVAL" ? t("Not reached") : a.id === pending?.id ? t("Waiting") : t("Queued")}
                      </span>
                    </div>
                    <div className="text-[13px] text-foreground/80">
                      {a.signer_name}{a.decided_at && <> · <span className="font-mono text-[12px]">{fmtDateTime(a.decided_at)}</span></>}
                    </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Section>

          <Section title={t("Audit trail")} aside={t("{trail} events", { trail: trail.length })}>
            <div className="max-h-[70vh] overflow-y-auto pr-1">
              <AuditTimeline events={trail} />
            </div>
          </Section>
        </aside>
      </div>
      {primary && <PhoneActionBar href={primary.href} label={primary.label} />}
    </Shell>
  );
}

/** One line under the title: where the NCF stands, in words. */
async function StatusStrip({ d, pending, runningDays }: { d: NcfDetail; pending?: NcfDetail["approvals"][number]; runningDays: number | null }) {
  const t = await getT();
  const chain = d.approvals.filter((a) => a.step_no > 0);
  const lastReturn = d.history.filter((h) => h.decision === "RETURNED").at(-1);
  const [title, rest, tone] = ((): [string, string, "slate" | "amber" | "red" | "emerald"] => {
    switch (d.status) {
      case "DRAFT":
        return lastReturn ? [t("Returned to QC"), `${lastReturn.signer_name}: ${lastReturn.comment}`, "amber"] : [t("Draft"), t("QC is filling it in"), "slate"];
      case "WAITING_APPROVAL":
        return [t("Pending approval"), t("step {step} of {steps}, waiting for {name} ({title})", { step: pending?.step_no, steps: chain.length, name: pending?.signer_name, title: pending?.title }), "amber"];
      case "APPROVED":
        return [t("Approved"), t("waiting for Purchasing to send the form to the supplier"), "slate"];
      case "SENT":
        return [t("Sent to supplier"), t(runningDays === 1 ? "{at} · {n} working day so far, no reply yet" : "{at} · {n} working days so far, no reply yet", { at: fmtDateTime(d.request?.sent_at), n: runningDays }), "amber"];
      case "RESPONDED":
        return [t("Supplier replied"), t("{at} after {n} working days · to verify", { at: fmtDateTime(d.request?.responded_at), n: d.request?.response_working_days }), "slate"];
      case "CLOSED":
        return [t("Closed"), t("{at} by {name} · supplier replied in {n} working days", { at: fmtDate(d.closed_at), name: d.closed_by_name, n: d.request?.response_working_days }), "emerald"];
      case "VOID":
        return [t("Void"), d.void_reason ?? "", "red"];
    }
  })();
  const color = {
    slate: "border-border text-foreground/80", amber: "border-amber-200 bg-amber-50 text-amber-900",
    red: "border-red-200 bg-red-50 text-red-800", emerald: "border-emerald-200 bg-emerald-50 text-emerald-900",
  }[tone];
  return (
    <div className={`flex items-start gap-2 rounded-md border px-3 py-2 ${color}`}>
      <Clock size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <p><span className="font-semibold">{title}</span>{rest && <> · {rest}</>}</p>
    </div>
  );
}

/**
 * The approver's decision. Each choice opens a signing dialog that shows what is being signed and what the signature
 * means; the password confirms it (electronic signature, CLAUDE.md). Returning or rejecting needs a reason.
 */
async function ApprovalPanel({ d, pending }: { d: NcfDetail; pending: NcfDetail["approvals"][number] }) {
  const t = await getT();
  const steps = d.approvals.filter((a) => a.step_no > 0).length;
  const defects = d.items.reduce((t, i) => t + i.qty_defect, 0);
  const what = (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md border border-border bg-muted/50 p-3 text-[13px]">
      <div><dt className="text-xs font-medium text-muted-foreground">{t("NCF")}</dt><dd className="num">{d.ncf_no} · versi {d.version?.version_no}</dd></div>
      <div><dt className="text-xs font-medium text-muted-foreground">{t("Supplier")}</dt><dd className="truncate">{d.supplier_name}</dd></div>
      <div><dt className="text-xs font-medium text-muted-foreground">{t("Barang")}</dt><dd className="num">{d.items.length} item · {defects} cacat</dd></div>
      <div><dt className="text-xs font-medium text-muted-foreground">{t("Step")}</dt><dd>{t("{step} of {steps}", { step: pending.step_no, steps })} · {pending.title}</dd></div>
    </dl>
  );
  const sign = (decision: "APPROVED" | "RETURNED" | "REJECTED") => {
    const key = decision.toLowerCase();
    const needsReason = decision !== "APPROVED";
    const meaning = {
      APPROVED: `Saya menyetujui isi NCF ini (versi ${d.version?.version_no}) sebagai ${pending.title}.`,
      RETURNED: "Saya mengembalikan NCF ini ke QC untuk diperbaiki. QC akan menandatangani versi baru.",
      REJECTED: "Saya menolak NCF ini. NCF menjadi Void dan alasannya disimpan.",
    }[decision];
    return (
      <ModalForm action={decideAction} className="flex flex-col gap-4">
        <input type="hidden" name="id" value={d.id} />
        <input type="hidden" name="decision" value={decision} />
        <input type="hidden" name="ncf_no" value={d.ncf_no} />
        {what}
        {needsReason && (
          <div className="flex flex-col gap-2">
            <label htmlFor={`comment-${key}`} className="label">{t("Reason (QC sees this)")}</label>
            <ReasonChips target={`comment-${key}`} reasons={decision === "RETURNED"
              ? ["Lengkapi foto bukti.", "Periksa kembali jumlah sample dan cacat.", "Perjelas uraian masalah.", "PO atau barang tidak sesuai."]
              : ["Bukan cacat, masih dalam toleransi.", "Barang sesuai spesifikasi PO.", "NCF ganda untuk penerimaan yang sama."]} />
            <textarea id={`comment-${key}`} name="comment" rows={3} required minLength={5} className="input" autoFocus />
          </div>
        )}
        <p className="rounded-md border-l-2 border-primary bg-tint/50 px-3 py-2 text-[12.5px] text-foreground/80">
          {meaning} {t("Tanda tangan ini tercatat dengan nama, jabatan, tanggal dan jam.")}
        </p>
        <div>
          <label htmlFor={`pw-${key}`} className="label">{t("Your password, to sign")}</label>
          <input id={`pw-${key}`} name="password" type="password" required autoComplete="current-password" className="input" autoFocus={!needsReason} />
        </div>
        <div className="flex justify-end">
          <Submit className={decision === "APPROVED" ? "btn btn-advance" : decision === "REJECTED" ? "btn btn-danger" : "btn btn-commit"}>
            {decision === "APPROVED" ? t("Sign and approve") : decision === "RETURNED" ? t("Sign and return") : t("Sign and reject")}
          </Submit>
        </div>
      </ModalForm>
    );
  };
  return (
    <Section title={t("Your decision")} aside={t("Step {step_no} of {steps}: {title}", { step_no: pending.step_no, steps, title: pending.title })}>
      <p className="text-[13px] text-muted-foreground">{t("Read the NCF below, then decide. Each decision is your electronic signature, confirmed with your password.")}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Modal label={t("Approve")} icon={<Check size={16} aria-hidden="true" />} buttonClassName="btn btn-advance" title={t("Approve NCF {ncf_no}", { ncf_no: d.ncf_no })}
          description={t("Check what you are signing, then confirm with your password.")}>{sign("APPROVED")}</Modal>
        <Modal label={t("Return to QC")} icon={<CornerUpLeft size={16} aria-hidden="true" />} title={t("Return NCF {ncf_no} to QC", { ncf_no: d.ncf_no })}
          description={t("QC corrects the form and signs a new version; the approvals start again.")}>{sign("RETURNED")}</Modal>
        <Modal label={t("Reject")} icon={<X size={16} aria-hidden="true" />} buttonClassName="btn border-red-200 text-red-700 hover:bg-red-50" title={t("Reject NCF {ncf_no}", { ncf_no: d.ncf_no })}
          description={t("The NCF becomes void. Use this when it is not a supplier non-conformity.")}>{sign("REJECTED")}</Modal>
      </div>
    </Section>
  );
}

/** No link leaves Integra: Purchasing exports the form, emails it from their own mailbox, and records when. */
async function SendPanel({ d }: { d: NcfDetail }) {
  const t = await getT();
  return (
    <Section title={t("Send to supplier")}>
      <div className="grid gap-4 md:grid-cols-[1fr_320px]">
        <ol className="flex list-decimal flex-col gap-1 pl-5 text-foreground/80">
          <li>
            {t("Export the form as PDF")}{" "}
            <Link href={`/print/${d.id}?export=1`} target="_blank" className="btn ml-1 h-8 px-3"><FileDown size={15} aria-hidden="true" /> {t("Export form (PDF)")}</Link>
          </li>
          <li>{t("Email the PDF to the supplier from your own mailbox. Contacts are in the Supplier Outbox. The supplier fills in Part 2 and emails it back.")}</li>
          <li>{t("Record when it was sent.")} <span className="font-semibold">{t("The supplier's response clock starts then.")}</span></li>
        </ol>
        <ActionForm action={markSentAction} className="flex flex-col gap-2">
          <input type="hidden" name="id" value={d.id} />
          <div>
            <label htmlFor="sent_at" className="label">{t("Sent at (WIB)")}</label>
            <input id="sent_at" name="sent_at" type="datetime-local" required defaultValue={nowWibLocal()} className="input" />
          </div>
          <div><Submit className="btn btn-advance">{t("Mark as sent")}</Submit></div>
        </ActionForm>
      </div>
      {/* Purchasing checks the NCF before sending; one that does not hold up is cancelled here (owner's decision, 30 Dec 2026). */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-4">
        <p className="text-foreground/80">{t("Checked it and it does not hold up? Cancel it instead of sending it.")}</p>
        <Modal label={t("Cancel NCF")} icon={<X size={16} aria-hidden="true" />} buttonClassName="btn border-red-200 text-red-700 hover:bg-red-50"
          title={t("Cancel NCF {ncf_no}", { ncf_no: d.ncf_no })}
          description={t("The NCF becomes void and is not sent to the supplier. QC and the approvers are told your reason.")}>
          <ModalForm action={cancelNcfAction} className="flex flex-col gap-4">
            <input type="hidden" name="id" value={d.id} />
            <div className="flex flex-col gap-2">
              <label htmlFor="cancel-reason" className="label">{t("Reason for cancelling")}</label>
              <ReasonChips target="cancel-reason" reasons={["Barang sudah sesuai spesifikasi PO.", "Masalah sudah diselesaikan langsung dengan supplier.", "NCF ganda untuk penerimaan yang sama.", "Data NCF tidak sesuai dengan penerimaan."]} />
              <textarea id="cancel-reason" name="reason" rows={3} required minLength={10} maxLength={1000} className="input" autoFocus />
            </div>
            <div><Submit className="btn border-red-200 text-red-700 hover:bg-red-50">{t("Cancel NCF")}</Submit></div>
          </ModalForm>
        </Modal>
      </div>
    </Section>
  );
}

async function ReturnPanel({ d, runningDays }: { d: NcfDetail; runningDays: number | null }) {
  const t = await getT();
  const received = d.request?.supplier_received_at;
  return (
    <Section title={t("Supplier reply")} aside={<>{t("Sent")} <span className="font-mono">{fmtDateTime(d.request?.sent_at)}</span> · {t("{n} wd so far", { n: runningDays })}</>}>
      {/* Stage 4 on the form. One click when the supplier confirms they got the form; the clock does not change. */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-4">
        {received ? (
          <p className="text-foreground/80">
            {t("Supplier confirmed receipt")} <span className="font-mono">{fmtDateTime(received)}</span>
            {d.request?.receipt_recorded_by_name && <> · {d.request.receipt_recorded_by_name}</>}
          </p>
        ) : (
          <>
            <p className="text-foreground/80">{t("Has the supplier confirmed they received the form?")}</p>
            <ActionForm action={recordReceiptAction}>
              <input type="hidden" name="id" value={d.id} />
              <Submit className="btn">{t("Supplier confirmed receipt")}</Submit>
            </ActionForm>
          </>
        )}
      </div>
      <ActionForm action={markReturnedAction} className="flex flex-col gap-3">
        <input type="hidden" name="id" value={d.id} />
        <p className="text-foreground/80">
          {t("When the supplier's reply arrives by email, attach it (the email saved as PDF or .eml, or the filled-in form) and mark it returned. The clock stops at the time you enter. The system keeps the reply as received; it does not re-type the CAPA.")}
        </p>
        <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
          <div>
            <label htmlFor="received_at" className="label">{t("Received at (WIB)")}</label>
            <input id="received_at" name="received_at" type="datetime-local" required defaultValue={nowWibLocal()} className="input" />
          </div>
          <div>
            <label htmlFor="files" className="label">{t("Supplier's reply")}</label>
            <ReplyFiles direct={directUploads()} />
          </div>
        </div>
        <div>
          <label htmlFor="note" className="label">{t("Note (optional)")}</label>
          <input id="note" name="note" className="input" placeholder={t("e.g. replied by Hendra to purchasing@")} />
        </div>
        <div><Submit className="btn btn-advance">{t("Mark returned")}</Submit></div>
      </ActionForm>
    </Section>
  );
}

async function ClosePanel({ d, fileHref }: { d: NcfDetail; fileHref: (f: number) => string }) {
  const t = await getT();
  const reply = d.evidence.filter((e) => e.capa_response_id !== null);
  return (
    <Section title={t("Verify and close")} aside={<>{t("Reply received")} <span className="font-mono">{fmtDateTime(d.request?.responded_at)}</span></>}>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <div className="label">{t("Supplier's reply")}</div>
          {reply.length ? <EvidenceList items={reply} fileHref={fileHref} /> : <p className="text-muted-foreground">{t("No file.")}</p>}
        </div>
        <ActionForm action={closeAction} className="flex flex-col gap-2">
          <input type="hidden" name="id" value={d.id} />
          <p className="text-[13px] text-muted-foreground">{t("Close once you have checked the supplier's reply. The NCF then becomes read-only.")}</p>
          <div><Submit className="btn btn-advance">{t("Close NCF")}</Submit></div>
        </ActionForm>
      </div>
    </Section>
  );
}
