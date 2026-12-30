"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/ui/action-form";
import { requireUser } from "@/platform/auth";
import * as ncf from "@/modules/ncf";
import * as pur from "@/modules/ncf/purchasing";
import { parseBlobRefs } from "@/platform/files";
import { AppError } from "@/platform/util";

const id = (d: FormData) => Number(d.get("id"));
const s = (d: FormData, k: string) => String(d.get(k) ?? "");

/** Runs a rule from lib/ncf; turns rule errors into a message on the form. */
async function run(fn: () => Promise<ActionState | void>): Promise<ActionState> {
  try {
    const out = (await fn()) ?? {};
    refresh();
    return out;
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
}

export async function createDraftAction(_: ActionState, d: FormData): Promise<ActionState> {
  const user = await requireUser();
  let newId = 0;
  try {
    newId = await ncf.createDraft(user, Number(d.get("mrreg_id")));
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  redirect(`/ncf/${newId}/edit`);
}

export async function saveHeaderAction(_: ActionState, d: FormData) {
  const user = await requireUser();
  return run(async () => {
    await ncf.updateHeader(user, id(d), {
      inspect_date: s(d, "inspect_date"),
      inspect_time: s(d, "inspect_time"),
      goods_status: s(d, "goods_status"),
      hold_note: s(d, "hold_note"),
      problem_category_ids: d.getAll("problem_category_id").map(String),
      problem_desc: s(d, "problem_desc"),
      follow_up: s(d, "follow_up"),
    });
    return { ok: "Saved." };
  });
}

export async function addItemAction(_: ActionState, d: FormData) {
  const user = await requireUser();
  return run(async () => {
    await ncf.addItem(user, id(d), Number(d.get("line_id")), d.get("qty_sample"), d.get("qty_defect"), d.get("qty_return"));
    return { ok: "Item added." };
  });
}

export async function removeItemAction(_: ActionState, d: FormData) {
  const user = await requireUser();
  return run(() => ncf.removeItem(user, id(d), Number(d.get("item_id"))));
}

export async function addEvidenceAction(_: ActionState, d: FormData) {
  const user = await requireUser();
  const note = s(d, "note");
  return run(async () => {
    const files = [...d.getAll("files").filter((f): f is File => f instanceof File && f.size > 0), ...parseBlobRefs(d.get("blobs"))];
    if (!files.length && !note.trim()) return { error: "Choose a file or write a note." };
    await ncf.addEvidence(user, id(d), files, note);
    return { ok: "Evidence added." };
  });
}

export async function removeEvidenceAction(_: ActionState, d: FormData) {
  const user = await requireUser();
  return run(() => ncf.removeEvidence(user, id(d), Number(d.get("evidence_id"))));
}

export async function submitAction(_: ActionState, d: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await ncf.submit(user, id(d), s(d, "password"));
  } catch (e) {
    // Incomplete: reload the form with the unfinished cards highlighted and scroll to the first one.
    if (e instanceof ncf.IncompleteError) redirect(`/ncf/${id(d)}/edit?check=1`);
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  redirect(`/ncf/${id(d)}`);
}

export async function decideAction(_: ActionState, d: FormData): Promise<ActionState> {
  const user = await requireUser();
  const decision = s(d, "decision") as ncf.Decision;
  if (!["APPROVED", "RETURNED", "REJECTED"].includes(decision)) return { error: "Unknown decision." };
  let st = "";
  try {
    st = await ncf.decide(user, id(d), decision, s(d, "password"), s(d, "comment"));
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  // After an approval, go straight to the next NCF waiting for this approver, if any.
  if (decision === "APPROVED") {
    const [next] = (await ncf.listNcf(user, "approve", undefined, 1, 2)).filter((n) => n.id !== id(d));
    if (next) redirect(`/ncf/${next.id}?msg=signed-next&prev=${encodeURIComponent(s(d, "ncf_no"))}#action`);
  }
  const msg = decision === "APPROVED" ? (st === "APPROVED" ? "approved-final" : "approved-step") : decision === "RETURNED" ? "returned" : "rejected";
  redirect(`/ncf/${id(d)}?msg=${msg}`);
}

/** Purchasing emailed the exported form to the supplier: record when, which starts the response clock. */
export async function markSentAction(_: ActionState, d: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await ncf.markSent(user, id(d), pur.parseWib(s(d, "sent_at")));
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  redirect(`/ncf/${id(d)}?msg=sent`);
}

/** The supplier confirmed receipt of the NCF: one click records the time of the click (stage 4 on the form). */
export async function recordReceiptAction(_: ActionState, d: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await pur.recordSupplierReceipt(user, id(d), new Date());
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  redirect(`/ncf/${id(d)}?msg=receipt-recorded`);
}

/** The supplier's reply came back by email: stop the clock and keep the reply files. */
export async function markReturnedAction(_: ActionState, d: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await pur.markReturned(user, id(d), {
      receivedAt: pur.parseWib(s(d, "received_at")),
      files: [...d.getAll("files").filter((f): f is File => f instanceof File && f.size > 0), ...parseBlobRefs(d.get("blobs"))],
      note: s(d, "note"),
    });
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  redirect(`/ncf/${id(d)}?msg=returned-reply`);
}

/** QC ticks the draft's POs (one MRReg can hold several POs of the same supplier). */
export async function setPosAction(_: ActionState, d: FormData) {
  const user = await requireUser();
  return run(async () => {
    await ncf.setPos(user, id(d), d.getAll("po_id").map(Number));
    return { ok: "POs saved. Items now come from these POs." };
  });
}

const supplierOf = (d: FormData): ncf.ManualSupplier => {
  const picked = Number(d.get("supplier_id"));
  return picked > 0 ? { supplierId: picked } : { name: s(d, "supplier_name"), code: s(d, "supplier_code") };
};

/** A manual NCF, for goods with no MRReg or PO in SAP. */
export async function createManualDraftAction(_: ActionState, d: FormData): Promise<ActionState> {
  const user = await requireUser();
  let newId = 0;
  try {
    newId = await ncf.createManualDraft(user, { ...supplierOf(d), buId: Number(d.get("bu_id")) });
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  redirect(`/ncf/${newId}/edit`);
}

export async function saveManualHeaderAction(_: ActionState, d: FormData) {
  const user = await requireUser();
  return run(async () => {
    await ncf.updateManualHeader(user, id(d), {
      ...supplierOf(d),
      po_no: s(d, "po_no"),
      sj_no: s(d, "sj_no"),
      sj_date: s(d, "sj_date"),
      receipt_date: s(d, "receipt_date"),
    });
    return { ok: "Saved." };
  });
}

export async function addManualItemAction(_: ActionState, d: FormData) {
  const user = await requireUser();
  return run(async () => {
    await ncf.addManualItem(user, id(d), {
      itemId: Number(d.get("item_id")) || undefined,
      code: s(d, "item_code"),
      name: s(d, "item_name"),
      uom: s(d, "uom"),
      received: s(d, "qty_received"),
      sample: s(d, "qty_sample"),
      defect: s(d, "qty_defect"),
      ret: s(d, "qty_return"),
    });
    return { ok: "Item added." };
  });
}

/** Purchasing cancels an approved NCF that does not hold up, with the reason. */
export async function cancelNcfAction(_: ActionState, d: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await ncf.cancelNcf(user, id(d), s(d, "reason"));
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  redirect(`/ncf/${id(d)}?msg=cancelled`);
}

export async function closeAction(_: ActionState, d: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await ncf.close(user, id(d));
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  redirect(`/ncf/${id(d)}?msg=closed`);
}

/** The item master search behind the manual NCF's item picker. */
export async function searchItemsAction(term: string) {
  const user = await requireUser();
  try {
    return await ncf.searchItems(user, term);
  } catch (e) {
    if (e instanceof AppError) return [];
    throw e;
  }
}
