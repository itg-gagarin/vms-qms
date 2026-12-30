// Dashboard figures and the bulk Excel export. The main aim besides digitizing the NCF is to measure responsiveness:
// how fast suppliers answer, and how fast Integra approves and sends.
import ExcelJS from "exceljs";
import type { Actor, Role } from "@/platform/access";
import { hasRole, requireRole } from "@/platform/access";
import { one, pool, q } from "@/platform/db";
import { STATUS_LABEL, type NcfStatus } from "./labels";
import { AppError } from "@/platform/util";

/** Who has the Reports menu, and so the Excel workbook (owner's decision, 30 Dec 2026). Super Admin counts as each of them. */
export const REPORT_ROLES: Role[] = ["QC_INSPECTOR", "NCF_APPROVER", "PURCHASING", "PCH_DIV_HEAD", "AUDITOR"];

export type ReportFilter = { from: string; to: string; status?: NcfStatus; supplierId?: number; buId?: number };

/** QC and approvers see their own Business Units; everyone else every unit. */
function scope(actor: Actor) {
  if (hasRole(actor, ["PURCHASING", "PCH_DIV_HEAD", "AUDITOR", "SUPER_ADMIN"])) return null;
  return actor.roles.filter((r) => r.bu_id !== null).map((r) => r.bu_id as number);
}

/** The shared WHERE clause: period on the date the NCF was raised (WIB), scope, optional status and supplier. */
function where(actor: Actor, f: ReportFilter, opts: { drafts: boolean }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.from) || !/^\d{4}-\d{2}-\d{2}$/.test(f.to)) throw new AppError("Choose a valid period.");
  if (f.from > f.to) throw new AppError("The period starts after it ends.");
  const params: unknown[] = [f.from, f.to];
  const conds = ["(n.created_at at time zone 'Asia/Jakarta')::date between $1 and $2"];
  const bus = scope(actor);
  if (bus) { params.push(bus); conds.push(`n.bu_id = any($${params.length})`); }
  // Unsubmitted drafts are working copies: only QC (and Auditor/Admin) count them.
  if (!opts.drafts || !hasRole(actor, ["QC_INSPECTOR", "AUDITOR"])) conds.push("n.status <> 'DRAFT'");
  if (f.status) { params.push(f.status); conds.push(`n.status = $${params.length}`); }
  if (f.supplierId) { params.push(f.supplierId); conds.push(`n.supplier_id = $${params.length}`); }
  if (f.buId) { params.push(f.buId); conds.push(`n.bu_id = $${params.length}`); }
  return { sql: conds.join(" and "), params };
}

export async function responseTarget() {
  const row = await one<{ value: unknown }>(
    pool, "select value from setting where key = 'response_target_wd' and valid_from <= now() order by valid_from desc limit 1",
  );
  return Number(row?.value ?? 3);
}

export async function dashboard(actor: Actor, f: ReportFilter) {
  requireRole(actor, REPORT_ROLES);
  const w = where(actor, f, { drafts: true });
  const target = await responseTarget();
  const tp = w.params.length + 1;
  const base = `from ncf n left join supplier_request r on r.ncf_id = n.id where ${w.sql}`;

  const [kpi, byStatus, monthly, suppliers, categories] = await Promise.all([
    one<{
      raised: number; open: number; closed: number; void: number; responded: number; median_wd: number | null; avg_wd: number | null;
      on_time: number; waiting: number; waiting_late: number; oldest_wd: number | null; approval_wd: number | null; send_wd: number | null;
      defect_rate: number | null;
    }>(
      pool,
      `select count(*)::int as raised,
              count(*) filter (where n.status not in ('CLOSED','VOID'))::int as open,
              count(*) filter (where n.status = 'CLOSED')::int as closed,
              count(*) filter (where n.status = 'VOID')::int as void,
              count(r.responded_at)::int as responded,
              percentile_cont(0.5) within group (order by r.response_working_days) as median_wd,
              round(avg(r.response_working_days), 1)::float as avg_wd,
              count(*) filter (where r.response_working_days <= $${tp})::int as on_time,
              count(*) filter (where n.status = 'SENT')::int as waiting,
              count(*) filter (where n.status = 'SENT' and working_days_between(r.sent_at, now()) > $${tp})::int as waiting_late,
              max(working_days_between(r.sent_at, now())) filter (where n.status = 'SENT') as oldest_wd,
              round(avg(working_days_between(
                (select min(v.submitted_at) from ncf_version v where v.ncf_id = n.id), n.approved_at)) filter (where n.approved_at is not null), 1)::float as approval_wd,
              round(avg(working_days_between(n.approved_at, r.sent_at)) filter (where r.sent_at is not null), 1)::float as send_wd,
              (select round(100.0 * sum(ni.qty_defect) / nullif(sum(ni.qty_sample), 0), 1)::float
                 from ncf_item ni where ni.ncf_id in (select n.id ${base})) as defect_rate
       ${base}`,
      [...w.params, target],
    ),
    q<{ status: NcfStatus; n: number }>(pool, `select n.status, count(*)::int as n ${base} group by n.status`, w.params),
    q<{ month: string; raised: number; avg_wd: number | null; responded: number }>(
      pool,
      `select to_char(date_trunc('month', n.created_at at time zone 'Asia/Jakarta'), 'YYYY-MM') as month, count(*)::int as raised,
              round(avg(r.response_working_days), 1)::float as avg_wd, count(r.responded_at)::int as responded
       ${base} group by 1 order by 1`,
      w.params,
    ),
    q<{ id: number; code: string; name: string; ncfs: number; responded: number; avg_wd: number | null; max_wd: number | null; waiting: number; oldest_wait: number | null; on_time: number }>(
      pool,
      `select s.id, s.sap_vendor_code as code, s.name, count(*)::int as ncfs, count(r.responded_at)::int as responded,
              round(avg(r.response_working_days), 1)::float as avg_wd, max(r.response_working_days) as max_wd,
              count(*) filter (where n.status = 'SENT')::int as waiting,
              max(working_days_between(r.sent_at, now())) filter (where n.status = 'SENT') as oldest_wait,
              count(*) filter (where r.response_working_days <= $${tp})::int as on_time
       from ncf n join supplier s on s.id = n.supplier_id left join supplier_request r on r.ncf_id = n.id
       where ${w.sql} group by s.id, s.sap_vendor_code, s.name
       -- Worst delay first, counting replies still outstanding: a supplier who never answers is the least responsive.
       order by greatest(coalesce(max(r.response_working_days), 0),
                         coalesce(max(working_days_between(r.sent_at, now())) filter (where n.status = 'SENT'), 0)) desc,
                avg(r.response_working_days) desc nulls last, count(*) desc`,
      [...w.params, target],
    ),
    // One NCF can carry several reasons: it counts once under each.
    q<{ name: string; name_en: string; n: number }>(
      pool,
      `select coalesce(pc.name, 'Not set') as name, coalesce(pc.name_en, 'Not set') as name_en, count(*)::int as n
       from ncf n left join ncf_problem_category x on x.ncf_id = n.id left join problem_category pc on pc.id = x.problem_category_id
       left join supplier_request r on r.ncf_id = n.id
       where ${w.sql} group by 1, 2 order by 3 desc`,
      w.params,
    ),
  ]);
  return { kpi: kpi!, byStatus, monthly, suppliers, categories, target };
}

export async function supplierOptions(actor: Actor) {
  requireRole(actor, REPORT_ROLES);
  return q<{ id: number; name: string }>(pool, "select id, name from supplier order by name");
}

const DECISION: Record<string, string> = { APPROVED: "Approved", RETURNED: "Returned", REJECTED: "Rejected" };
const GOODS: Record<string, string> = { HOLD: "Hold (wait for confirmation)", FAILED: "Failed – return", OTHER: "Other" };

/**
 * The Reports dashboard as one .xlsx, same filters and scope as the page: the figures first ("Summary", "By Status",
 * "By Month", "By Supplier", "By Category"), then the records behind them one row each ("NCFs", "Items", and
 * "Approvals", one row per signature on every version). English only, for everyone (owner's decision); the data
 * stays as entered (supplier names, problem descriptions, comments).
 */
/**
 * How a Void NCF ended, from its reason: cancelled by Purchasing after checking (cancelNcf), or rejected by an
 * approver (decide). The workbook shows this in place of plain "Void".
 */
export function voidLabel(reason: unknown) {
  const r = typeof reason === "string" ? reason : "";
  if (r.startsWith("Cancelled by ")) return "Cancelled (Purchasing)";
  if (r.startsWith("Rejected by ")) return "Rejected (approver)";
  return "Void";
}

export async function exportXlsx(actor: Actor, f: ReportFilter) {
  requireRole(actor, REPORT_ROLES);
  const d = await dashboard(actor, f);
  const w = where(actor, f, { drafts: true });
  const rows = await q<Record<string, unknown>>(
    pool,
    `select n.id, n.ncf_no, n.status, b.name as bu, s.sap_vendor_code as supplier_code, s.name as supplier, n.source, m.mrreg_no, ncf_po_nos(n.id) as po_no,
            coalesce(n.sj_no, m.sj_no) as sj_no, coalesce(n.sj_date, m.sj_date) as sj_date, coalesce(n.receipt_date, m.receipt_date) as receipt_date,
            n.inspect_date, to_char(n.inspect_time, 'HH24:MI') as inspect_time, n.goods_status, ncf_reasons(n.id, true) as category, n.problem_desc, n.follow_up,
            (select count(*)::int from ncf_item ni where ni.ncf_id = n.id) as items,
            (select sum(qty_received) from ncf_item ni where ni.ncf_id = n.id) as qty_received,
            (select sum(qty_sample) from ncf_item ni where ni.ncf_id = n.id) as qty_sample,
            (select sum(qty_defect) from ncf_item ni where ni.ncf_id = n.id) as qty_defect,
            (select sum(qty_return) from ncf_item ni where ni.ncf_id = n.id) as qty_return,
            u.name as created_by, n.created_at, (select min(submitted_at) from ncf_version v where v.ncf_id = n.id) as submitted_at,
            n.current_version, n.approved_at,
            (select string_agg(a.signer_name || ' (' || coalesce(cs.approver_title, 'QC') || ') ' ||
                    to_char(a.decided_at at time zone 'Asia/Jakarta', 'DD/MM/YYYY HH24:MI'), '; ' order by a.step_no)
               from ncf_approval a join ncf_version v on v.id = a.ncf_version_id
               left join approval_chain_step cs on cs.bu_id = n.bu_id and cs.step_no = a.step_no
               where v.ncf_id = n.id and v.version_no = n.current_version and a.decision = 'APPROVED') as signatures,
            r.sent_at as link_generated_at, r.responded_at as returned_at, r.response_working_days,
            case when n.status = 'SENT' then working_days_between(r.sent_at, now()) end as waiting_working_days,
            (select count(*)::int from evidence e where e.capa_response_id = cr.id and e.file_id is not null) as reply_files, n.closed_at, cu.name as closed_by, n.void_reason
     from ncf n
     join business_unit b on b.id = n.bu_id join supplier s on s.id = n.supplier_id
     left join mrreg m on m.id = n.mrreg_id
     left join app_user u on u.id = n.created_by left join app_user cu on cu.id = n.closed_by
     left join supplier_request r on r.ncf_id = n.id
     left join capa_response cr on cr.request_id = r.id and not cr.is_addendum
     where ${w.sql} order by n.created_at`,
    w.params,
  );
  const items = await q<Record<string, unknown>>(
    pool,
    `select n.ncf_no, n.status, n.void_reason, s.name as supplier, coalesce(po.po_no, n.manual_po_no) as po_no, coalesce(i.sap_material_code, ni.item_code) as item_code,
            coalesce(i.description, ni.item_name) as item_name, coalesce(i.uom, ni.uom) as uom,
            ni.qty_received, ni.qty_sample, ni.qty_defect, round(100.0 * ni.qty_defect / nullif(ni.qty_sample, 0), 1)::float as defect_pct, ni.qty_return
     from ncf_item ni join ncf n on n.id = ni.ncf_id join supplier s on s.id = n.supplier_id left join item i on i.id = ni.item_id
     left join mrreg_line ml on ml.id = ni.mrreg_line_id left join po_line pl on pl.id = ml.po_line_id left join purchase_order po on po.id = pl.po_id
     left join supplier_request r on r.ncf_id = n.id
     where ${w.sql} order by n.created_at, ni.id`,
    w.params,
  );

  const approvals = await q<Record<string, unknown>>(
    pool,
    `select n.ncf_no, n.status, n.void_reason, s.name as supplier, v.version_no, a.step_no,
            case when a.step_no = 0 then 'QC' else coalesce(cs.approver_title, a.signer_position) end as step,
            a.signer_name, a.signer_position, a.decision, a.comment, v.submitted_at, a.decided_at,
            working_days_between(v.submitted_at, a.decided_at) as wd
     from ncf_approval a join ncf_version v on v.id = a.ncf_version_id join ncf n on n.id = v.ncf_id
     join supplier s on s.id = n.supplier_id
     left join approval_chain_step cs on cs.bu_id = n.bu_id and cs.step_no = a.step_no
     where a.decision is not null and ${w.sql} order by n.created_at, v.version_no, a.step_no`,
    w.params,
  );
  const named = async (sql: string, id?: number) => (id ? (await one<{ name: string }>(pool, sql, [id]))?.name : undefined);
  const supplierName = await named("select name from supplier where id = $1", f.supplierId);
  const buName = await named("select name from business_unit where id = $1", f.buId);

  const wb = new ExcelJS.Workbook();
  wb.creator = "ITG Digital NCF";
  const k = d.kpi;
  const pct = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : "");
  const summary = wb.addWorksheet("Summary");
  summary.columns = [{ key: "a", width: 44 }, { key: "b", width: 30 }];
  const head = (text: string) => { const r = summary.addRow([text]); r.font = { bold: true }; };
  head("NCF Report · ITG Digital NCF");
  summary.addRow(["Period (date the NCF was raised)", `${f.from.split("-").reverse().join("/")} – ${f.to.split("-").reverse().join("/")}`]);
  summary.addRow(["Status", f.status ? STATUS_LABEL[f.status] : "All statuses"]);
  summary.addRow(["Supplier", supplierName ?? "All suppliers"]);
  summary.addRow(["Business Unit", buName ?? "All units you may see"]);
  summary.addRow(["Downloaded by", actor.name]);
  summary.addRow(["Downloaded at (WIB)", new Date(Date.now() + 7 * 3600_000)]).getCell(2).numFmt = "dd/mm/yyyy hh:mm";
  summary.addRow([]);
  head("NCFs");
  for (const [label, v] of [["Raised", k.raised], ["Open", k.open], ["Closed", k.closed], ["Void", k.void]] as const) summary.addRow([label, v]);
  summary.addRow([]);
  head(`Supplier response (target ${d.target} working days)`);
  for (const [label, v] of [
    ["Replied", k.responded],
    ["Median response (working days)", k.median_wd ?? ""],
    ["Average response (working days)", k.avg_wd ?? ""],
    ["Replied on time", k.on_time],
    ["% on time (of those replied)", pct(k.on_time, k.responded)],
    ["Waiting for reply", k.waiting],
    [`Waiting more than ${d.target} working days`, k.waiting_late],
    ["Longest wait (working days)", k.oldest_wd ?? ""],
  ] as const) summary.addRow([label, v]);
  summary.addRow([]);
  head("Integra speed");
  summary.addRow(["Average approval, submitted → approved (working days)", k.approval_wd ?? ""]);
  summary.addRow(["Average send, approved → sent (working days)", k.send_wd ?? ""]);
  summary.addRow(["% defect (defects / samples)", k.defect_rate ?? ""]);
  summary.getColumn(2).alignment = { horizontal: "left" };

  const sheet = (name: string, cols: [string, string, number][], data: Record<string, unknown>[]) => {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = cols.map(([key, header, width]) => ({ key, header, width }));
    ws.getRow(1).font = { bold: true };
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
    for (const r of data) {
      ws.addRow(Object.fromEntries(cols.map(([k]) => {
        const v = r[k];
        if (k === "status") return [k, v === "VOID" ? voidLabel(r.void_reason) : STATUS_LABEL[v as NcfStatus] ?? v];
        if (k === "goods_status") return [k, GOODS[v as string] ?? v ?? ""];
        if (k === "source") return [k, v === "MANUAL" ? "Manual" : "SAP"];
        // Excel has no time zone: write WIB wall-clock time, and plain dates as dates.
        if (v instanceof Date) return [k, new Date(v.getTime() + 7 * 3600_000)];
        if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return [k, new Date(`${v}T00:00:00Z`)];
        return [k, v ?? ""];
      })));
    }
    for (const [i, [key]] of cols.entries()) {
      if (/_at$/.test(key)) ws.getColumn(i + 1).numFmt = "dd/mm/yyyy hh:mm";
      if (/date$/.test(key) || key === "effective_from") ws.getColumn(i + 1).numFmt = "dd/mm/yyyy";
    }
    return ws;
  };
  sheet("By Status", [["status", "Status", 24], ["n", "NCFs", 10]],
    ["DRAFT", "WAITING_APPROVAL", "APPROVED", "SENT", "RESPONDED", "CLOSED", "VOID"].map((st) => ({ status: st, n: d.byStatus.find((b) => b.status === st)?.n ?? 0 })));
  sheet("By Month", [["month", "Month", 10], ["raised", "NCFs raised", 12], ["responded", "Replied", 10], ["avg_wd", "Average response (working days)", 18]], d.monthly);
  sheet("By Supplier", [
    ["code", "Vendor Code", 12], ["name", "Supplier", 34], ["ncfs", "NCFs", 7], ["responded", "Replied", 9],
    ["avg_wd", "Average response (working days)", 18], ["max_wd", "Longest response (working days)", 18], ["on_time", "On time", 9],
    ["on_time_pct", "% on time", 10], ["waiting", "Waiting for reply", 12], ["oldest_wait", "Longest wait (working days)", 18],
  ], d.suppliers.map((x) => ({ ...x, on_time_pct: pct(x.on_time, x.responded) })));
  sheet("By Category", [["name_en", "Reason", 32], ["n", "NCFs", 10]], d.categories);
  sheet("NCFs", [
    ["ncf_no", "NCF No.", 14], ["status", "Status", 22], ["bu", "Business Unit", 18], ["supplier_code", "Vendor Code", 12],
    ["supplier", "Supplier", 26], ["source", "Source", 9], ["mrreg_no", "MRReg No.", 16], ["po_no", "PO No.", 14], ["sj_no", "Delivery Note No.", 16],
    ["sj_date", "Delivery Note Date", 14], ["receipt_date", "Receipt Date", 13], ["inspect_date", "Inspection Date", 14], ["inspect_time", "Inspection Time", 10],
    ["goods_status", "Goods Status", 18], ["category", "Reasons", 26], ["problem_desc", "Problem Description", 40], ["follow_up", "Follow-up", 30],
    ["items", "Items", 7], ["qty_received", "Qty Received", 12], ["qty_sample", "Qty Sampled", 12], ["qty_defect", "Qty Defective", 12],
    ["qty_return", "Qty Returned", 12], ["created_by", "Created By", 16], ["created_at", "Created At", 16], ["submitted_at", "Submitted At", 16],
    ["current_version", "Version", 8], ["approved_at", "Approved At", 16], ["signatures", "Signatures", 60],
    ["link_generated_at", "Sent to Supplier (clock starts)", 22], ["returned_at", "Reply Received (clock stops)", 22],
    ["response_working_days", "Response (working days)", 14], ["waiting_working_days", "Waiting (working days)", 14],
    ["reply_files", "Supplier Reply Files", 12], ["closed_at", "Closed At", 16], ["closed_by", "Closed By", 16],
    ["void_reason", "Cancel / Reject Reason", 40],
  ], rows);
  sheet("Items", [
    ["ncf_no", "NCF No.", 14], ["status", "Status", 22], ["supplier", "Supplier", 26], ["po_no", "PO No.", 14],
    ["item_code", "Item Code", 24], ["item_name", "Item Description", 36], ["uom", "UoM", 7], ["qty_received", "Qty Received", 12],
    ["qty_sample", "Qty Sampled", 12], ["qty_defect", "Qty Defective", 12], ["defect_pct", "% Defective", 10], ["qty_return", "Qty Returned", 12],
  ], items);
  sheet("Approvals", [
    ["ncf_no", "NCF No.", 14], ["status", "NCF Status", 22], ["supplier", "Supplier", 26], ["version_no", "Version", 8],
    ["step_no", "Step", 6], ["step", "Step Role", 22], ["signer_name", "Signer", 20], ["signer_position", "Position When Signed", 22],
    ["decision", "Decision", 11], ["comment", "Comment", 40], ["submitted_at", "Version Submitted At", 18], ["decided_at", "Decided At", 16],
    ["wd", "Submitted → Decided (working days)", 18],
  ], approvals.map((a) => ({ ...a, decision: DECISION[a.decision as string] ?? a.decision })));
  return { buffer: Buffer.from(await wb.xlsx.writeBuffer()), ncfs: rows.length, items: items.length, approvals: approvals.length };
}
