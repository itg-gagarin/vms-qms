import Link from "next/link";
import { Shell } from "@/components/ui";
import { getT } from "@/platform/i18n-server";

// Shown when the NCF does not exist, or is at a stage your department does not work with.
export default async function NcfNotFound() {
  const t = await getT();
  return (
    <Shell>
      <div className="card flex flex-col gap-3 p-8">
        <h1 className="text-2xl font-bold">{t("This NCF is not open to you")}</h1>
        <p className="text-foreground/80">
          {t("Either the number does not exist, or the NCF is at a stage your department does not work with. QC sees drafts, pending and closed NCFs; approvers see pending, approved and closed; Purchasing sees them from approval to closure.")}
        </p>
        <p><Link href="/ncf" className="btn h-10 no-underline">{t("Back to the NCF list")}</Link></p>
      </div>
    </Shell>
  );
}
