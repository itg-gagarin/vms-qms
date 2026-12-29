import { AuthFrame } from "@/components/auth/auth-frame";
import { ActionForm, Submit } from "@/components/ui/action-form";
import { loginAction } from "./actions";
import { getT } from "@/platform/i18n-server";

// Sign-in only: who it is for, two fields, one button. No sign-up: accounts come from a Super Admin.
export default async function LoginPage() {
  const t = await getT();
  return (
    <AuthFrame title={t("Sign in")} description={t("Use your work email and password.")}>
      <ActionForm action={loginAction} className="flex flex-col gap-5">
        <div>
          <label htmlFor="email" className="label">{t("Email")}</label>
          <input id="email" name="email" type="email" autoComplete="username" required className="input" placeholder="name@integragroup.co.id" />
        </div>
        <div>
          <label htmlFor="password" className="label">{t("Password")}</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required className="input" />
        </div>
        <Submit className="btn btn-advance w-full">{t("Sign in")}</Submit>
      </ActionForm>
      {/* Only on a developer machine: a public server must not advertise who can sign in. */}
      {process.env.NODE_ENV !== "production" && (
        <p className="mt-6 text-center text-xs text-muted-foreground">{t("Demo: qc, qcm, whs, gm, pur, pch, audit, admin @demo.local · demo1234")}</p>
      )}
    </AuthFrame>
  );
}
