import { fmtDateTime } from "@/platform/util";
import { getT } from "@/platform/i18n-server";
import type { T } from "@/platform/i18n";

type Event = { at: Date; action: string; field: string | null; new_value: string | null; actor_type: string; actor_name: string | null };

const LABEL: Record<string, string> = {
  CREATE: "Created the draft",
  EDIT_HEADER: "Edited the details",
  ADD_ITEM: "Added an item",
  REMOVE_ITEM: "Removed an item",
  ADD_EVIDENCE: "Added evidence",
  REMOVE_EVIDENCE: "Removed evidence",
  SUBMIT: "Signed and submitted",
  APPROVAL_APPROVED: "Approved and signed",
  APPROVAL_RETURNED: "Returned to QC",
  APPROVAL_REJECTED: "Rejected",
  SET_PO: "Set the PO",
  SENT: "Sent the form to the supplier",
  // Legacy actions from before the supplier link was removed (migration 008); kept so old trails still read.
  SEND: "Generated the supplier link",
  REISSUE_LINK: "Issued a new supplier link",
  SUPPLIER_OPENED: "Supplier opened the link",
  SUPPLIER_RESPONDED: "Supplier answered through the link",
  SUPPLIER_RETURNED: "Recorded the supplier's emailed reply",
  CLOSE: "Verified and closed",
  REMINDER: "Reminder sent",
};

/** What to show under the event, in plain words. Long hashes are shortened; the full value is in the title. */
function detail(e: Event, t: T) {
  const v = e.new_value;
  if (!v) return null;
  switch (e.action) {
    case "SUBMIT": {
      const [version, hash] = v.split(" ");
      return { text: t("Version {version} · content hash {hash}…", { version, hash: hash?.slice(0, 12) }), full: v };
    }
    case "ADD_ITEM": case "ADD_EVIDENCE": case "REMOVE_ITEM": case "REMOVE_EVIDENCE": case "CREATE":
      return e.action === "ADD_EVIDENCE" ? { text: t(v === "1" ? "{n} file" : "{n} files", { n: v }) } : null;
    case "SUPPLIER_RETURNED": case "SUPPLIER_RESPONDED":
      return { text: t(v === "1" ? "{n} working day after sending" : "{n} working days after sending", { n: v }) };
    case "CAPA_EDIT":
      return { text: `${(e.field ?? "").replace(/_/g, " ")}: ${v}` };
    case "SEND": case "SENT":
      return null;
    case "SET_PO":
      return { text: `PO ${v}` };
    default:
      return { text: v };
  }
}

const tone = (a: string) =>
  a.includes("REJECTED") ? "bg-status-red ring-red-100"
    : a.includes("RETURNED") && a.startsWith("APPROVAL") ? "bg-status-amber ring-amber-100"
    : ["SUBMIT", "APPROVAL_APPROVED", "CLOSE", "SENT", "SUPPLIER_RESPONDED", "SUPPLIER_RETURNED"].includes(a) ? "bg-primary ring-tint"
    : "bg-zinc-300 ring-zinc-100";

/**
 * The audit trail, newest first, always open. Each event has its own marker column, so the dots and the line
 * between them are drawn inside the box (never clipped by a scrolling parent).
 */
export async function AuditTimeline({ events }: { events: Event[] }) {
  const t = await getT();
  const list = [...events].reverse();
  return (
    <ol className="flex flex-col">
      {list.map((e, i) => {
        const more = detail(e, t);
        const last = i === list.length - 1;
        return (
          <li key={i} className="grid grid-cols-[20px_minmax(0,1fr)] gap-x-3">
            <div className="relative flex justify-center" aria-hidden="true">
              {!last && <span className="absolute bottom-0 top-4 w-px bg-border" />}
              <span className={`relative mt-1.5 size-2.5 rounded-full ring-4 ${tone(e.action)}`} />
            </div>
            <div className={last ? "" : "pb-4"}>
              <div className="text-[13px] font-semibold leading-snug text-foreground">{LABEL[e.action] ? t(LABEL[e.action]) : e.action.replace(/_/g, " ").toLowerCase()}</div>
              <div className="num mt-0.5 text-[11px] text-muted-foreground">
                {fmtDateTime(e.at)} · <span className="font-sans">{e.actor_name ?? (e.actor_type === "SUPPLIER" ? t("Supplier") : t("System"))}</span>
              </div>
              {more && <div className="mt-1 break-words text-[12px] text-foreground/80" title={more.full}>{more.text}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
