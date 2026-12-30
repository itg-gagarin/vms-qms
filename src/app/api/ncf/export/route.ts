import { currentUser } from "@/platform/auth";
import { selectedBu } from "@/platform/business-units";
import { isNcfStatus } from "@/modules/ncf/labels";
import { exportXlsx } from "@/modules/ncf/reports";
import { AppError, wib } from "@/platform/util";

// The Reports workbook for every signed-in user: dashboard figures and the records behind them, same filters as Reports.
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  if (user.mustChangePassword) return new Response("Change your temporary password first.", { status: 403 });
  const p = new URL(req.url).searchParams;
  const today = wib(new Date()).date;
  const from = p.get("from") || `${today.slice(0, 4)}-01-01`;
  const to = p.get("to") || today;
  const status = p.get("status");
  try {
    const x = await exportXlsx(user, {
      from, to, status: isNcfStatus(status) ? status : undefined, supplierId: p.get("supplier") ? Number(p.get("supplier")) : undefined,
      buId: await selectedBu(user),
    });
    return new Response(new Uint8Array(x.buffer), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="NCF-${from}_${to}.xlsx"`,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof AppError) return new Response(e.message, { status: e.status ?? 400 });
    throw e;
  }
}
