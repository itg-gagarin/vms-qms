import Link from "next/link";
import { AuthFrame } from "@/components/auth/auth-frame";
import { ActionForm, Submit } from "@/components/ui/action-form";
import { requireSignedIn } from "@/platform/auth";
import { changePasswordAction } from "./actions";
import { getT } from "@/platform/i18n-server";

// Outside the (app) frame on purpose: with a temporary password, this is the only page a person can open.
export default async function ChangePasswordPage() {
  const t = await getT();
  const user = await requireSignedIn();
  const forced = !!user.mustChangePassword;
  return (
    <AuthFrame
      title={forced ? t("Choose your password") : t("Change password")}
      description={forced ? t("{email} has a temporary password from the administrator. Choose your own to continue.", { email: user.email }) : user.email}
      footer={forced ? undefined : <Link href="/home" className="underline-offset-4 hover:underline">{t("Back to the app")}</Link>}>
      <ActionForm action={changePasswordAction} className="flex flex-col gap-5">
        <div>
          <label htmlFor="current" className="label">{forced ? t("Temporary password") : t("Current password")}</label>
          <input id="current" name="current" type="password" autoComplete="current-password" required className="input" />
        </div>
        <div>
          <label htmlFor="next" className="label">{t("New password (8+ characters)")}</label>
          <input id="next" name="next" type="password" autoComplete="new-password" required minLength={8} className="input" />
        </div>
        <div>
          <label htmlFor="confirm" className="label">{t("New password again")}</label>
          <input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={8} className="input" />
        </div>
        <Submit className="btn btn-advance w-full">{t("Save password")}</Submit>
      </ActionForm>
    </AuthFrame>
  );
}
