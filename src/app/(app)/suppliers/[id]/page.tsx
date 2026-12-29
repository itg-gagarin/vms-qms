import { Pencil, Plus, UserRound } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Submit } from "@/components/ui/action-form";
import { ClickableRow } from "@/components/ui/clickable-row";
import { Modal } from "@/components/ui/modal";
import { ModalForm } from "@/components/ui/modal-form";
import { EmptyState, PageHead, Section, Shell, StatePill, StatusBadge } from "@/components/ui";
import { requireUser } from "@/platform/auth";
import { hasRole } from "@/platform/access";
import { getSupplier, SUPPLIER_ROLES } from "@/modules/suppliers";
import { AppError, fmtDate } from "@/platform/util";
import { renameSupplierAction, saveContactAction } from "../actions";
import { getT } from "@/platform/i18n-server";

type Contact = Awaited<ReturnType<typeof getSupplier>>["contacts"][number];

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const user = await requireUser();
  if (!hasRole(user, SUPPLIER_ROLES)) redirect("/ncf");
  const { id } = await params;
  let s;
  try {
    s = await getSupplier(user, Number(id));
  } catch (e) {
    if (e instanceof AppError) notFound();
    throw e;
  }
  const st = s.stats;
  const tiles: [string, string, string?][] = [
    [t("NCFs"), String(st.ncfs), t("submitted, not void")],
    [t("Replied"), String(st.replied)],
    [t("Waiting now"), String(st.waiting), st.waiting ? t("sent, no reply yet") : undefined],
    [t("Average reply"), st.avg_wd === null ? "–" : t("{n} wd", { n: st.avg_wd }), t("working days")],
    [t("Slowest reply"), st.max_wd === null ? "–" : t("{n} wd", { n: st.max_wd })],
    [t("Goods receipts"), st.receipts.toLocaleString("id-ID"), t("from SAP")],
  ];

  return (
    <Shell>
      <PageHead title={s.name} crumbs={[{ label: t("Purchasing") }, { label: t("Supplier Master"), href: "/suppliers" }, { label: s.code }]}
        sub={<><span className="num">{s.code}</span> {t("· SAP vendor")}</>}>
        <StatePill tone={s.status === "BLOCKED" || s.status === "REMOVED" ? "red" : s.status === "WARNED" ? "amber" : "emerald"}>
          {s.status.charAt(0) + s.status.slice(1).toLowerCase()}
        </StatePill>
        <Modal label={t("Rename")} title={t("Rename supplier")} icon={<Pencil size={15} aria-hidden="true" />}
          description={t("The vendor code stays: it is the key SAP uses.")}>
          <ModalForm action={renameSupplierAction} className="flex flex-col gap-4">
            <input type="hidden" name="id" value={s.id} />
            <div>
              <label htmlFor="rename" className="label">{t("Supplier name")}</label>
              <input id="rename" name="name" required minLength={2} defaultValue={s.name} className="input" />
            </div>
            <div className="flex justify-end"><Submit className="btn btn-commit">{t("Save name")}</Submit></div>
          </ModalForm>
        </Modal>
      </PageHead>

      <section aria-label={t("Responsiveness")} className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {tiles.map(([k, v, sub]) => (
          <div key={k} className="rounded-xl border bg-card shadow-sm p-4">
            <div className="text-sm text-muted-foreground">{k}</div>
            <div className="mt-1.5 text-2xl leading-none font-semibold tabular-nums">{v}</div>
            {sub && <div className="mt-1 text-[12px] text-muted-foreground">{sub}</div>}
          </div>
        ))}
      </section>

      <Section flush title={t("Contacts")} description={t("NCF recipients are the people Purchasing emails the exported form to.")}
        actions={
          <Modal label={t("Add contact")} title={t("Add contact")} icon={<Plus size={16} aria-hidden="true" />} buttonClassName="btn btn-commit h-9 md:h-9"
            description={t("For {name}. Give an email, a phone number, or both.", { name: s.name })}>
            <ContactForm supplierId={s.id} />
          </Modal>
        }>
        {s.contacts.length === 0 ? (
          <EmptyState icon={UserRound} title={t("No contact yet")}>{t("Add the person who should receive NCFs, so Purchasing knows where to send the form.")}</EmptyState>
        ) : (
          <table className="table w-full">
            <thead>
              <tr>
                <th scope="col">{t("Name")}</th>
                <th scope="col">{t("Email")}</th>
                <th scope="col" className="max-sm:hidden">{t("Phone / WhatsApp")}</th>
                <th scope="col" className="max-sm:hidden">{t("Receives NCFs")}</th>
                <th scope="col"><span className="sr-only">{t("Edit")}</span></th>
              </tr>
            </thead>
            <tbody>
              {s.contacts.map((c) => (
                <tr key={c.id} className={c.active ? "" : "text-muted-foreground"}>
                  <td className="font-medium">{c.name}{!c.active && <span className="ml-2 text-[12px] font-normal">{t("(inactive)")}</span>}</td>
                  <td className="max-w-[240px] truncate">{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : "–"}</td>
                  <td className="num max-sm:hidden">{c.phone ?? "–"}</td>
                  <td className="max-sm:hidden">{c.ncf ? t("Yes") : t("No")}</td>
                  <td className="text-right">
                    <Modal label={<span className="sr-only">{t("Edit")} {c.name}</span>} title={t("Edit contact")} icon={<Pencil size={15} aria-hidden="true" />}
                      buttonClassName="btn h-8 px-2.5 md:h-8">
                      <ContactForm supplierId={s.id} contact={c} />
                    </Modal>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section flush title={t("NCF history")} description={t("NCFs raised on this supplier, newest first (the stages your department works with).")}>
        {s.ncfs.length === 0 ? (
          <EmptyState title={t("No NCF yet")} />
        ) : (
          <table className="table w-full">
            <thead>
              <tr>
                <th scope="col">{t("No. Komplain")}</th>
                <th scope="col">{t("Status")}</th>
                <th scope="col" className="max-sm:hidden">{t("No. PO")}</th>
                <th scope="col" className="max-sm:hidden">{t("Raised")}</th>
                <th scope="col" className="max-sm:hidden">{t("Sent")}</th>
                <th scope="col" className="text-right">{t("Reply")}</th>
              </tr>
            </thead>
            <tbody>
              {s.ncfs.map((n) => (
                <ClickableRow key={n.id} href={`/ncf/${n.id}`}>
                  <td><Link href={`/ncf/${n.id}`} className="num font-semibold">{n.ncf_no}</Link></td>
                  <td><StatusBadge status={n.status} /></td>
                  <td className="num max-sm:hidden">{n.po_no ?? "–"}</td>
                  <td className="num max-sm:hidden">{fmtDate(n.created_at)}</td>
                  <td className="num max-sm:hidden">{n.sent_at ? fmtDate(n.sent_at) : "–"}</td>
                  <td className="num text-right">{n.response_working_days === null ? "–" : t("{response_working_days} wd", { response_working_days: n.response_working_days })}</td>
                </ClickableRow>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </Shell>
  );
}

/** Add a contact, or edit one (with its Active switch). */
async function ContactForm({ supplierId, contact }: { supplierId: number; contact?: Contact }) {
  const t = await getT();
  const k = contact ? `c${contact.id}` : "new";
  return (
    <ModalForm action={saveContactAction} className="flex flex-col gap-4">
      <input type="hidden" name="supplier_id" value={supplierId} />
      {contact && <input type="hidden" name="contact_id" value={contact.id} />}
      {contact && <input type="hidden" name="has_active" value="1" />}
      <div>
        <label htmlFor={`${k}-name`} className="label">{t("Name")}</label>
        <input id={`${k}-name`} name="name" required defaultValue={contact?.name} className="input" placeholder={t("e.g. Hendra (QA Manager)")} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${k}-email`} className="label">{t("Email")}</label>
          <input id={`${k}-email`} name="email" type="email" defaultValue={contact?.email ?? ""} className="input" />
        </div>
        <div>
          <label htmlFor={`${k}-phone`} className="label">{t("Phone / WhatsApp")}</label>
          <input id={`${k}-phone`} name="phone" defaultValue={contact?.phone ?? ""} className="input num" inputMode="tel" />
        </div>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
        <label className="flex items-center gap-2"><input type="checkbox" name="ncf" defaultChecked={contact ? contact.ncf : true} className="size-4" /> {t("Receives NCFs")}</label>
        {contact && <label className="flex items-center gap-2"><input type="checkbox" name="active" defaultChecked={contact.active} className="size-4" /> {t("Active")}</label>}
      </div>
      <div className="flex justify-end"><Submit className="btn btn-commit">{contact ? t("Save contact") : t("Add contact")}</Submit></div>
    </ModalForm>
  );
}
