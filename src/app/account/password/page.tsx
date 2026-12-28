import Link from "next/link";
import { AuthFrame } from "@/components/auth/auth-frame";
import { ActionForm, Submit } from "@/components/ui/action-form";
import { requireSignedIn } from "@/platform/auth";
import { changePasswordAction } from "./actions";

// Outside the (app) frame on purpose: with a temporary password, this is the only page a person can open.
export default async function ChangePasswordPage() {
  const user = await requireSignedIn();
  const forced = !!user.mustChangePassword;
  return (
    <AuthFrame
      title={forced ? "Choose your password" : "Change password"}
      description={forced ? `${user.email} has a temporary password from the administrator. Choose your own to continue.` : user.email}
      footer={forced ? undefined : <Link href="/home" className="underline-offset-4 hover:underline">Back to the app</Link>}>
      <ActionForm action={changePasswordAction} className="flex flex-col gap-5">
        <div>
          <label htmlFor="current" className="label">{forced ? "Temporary password" : "Current password"}</label>
          <input id="current" name="current" type="password" autoComplete="current-password" required className="input" />
        </div>
        <div>
          <label htmlFor="next" className="label">New password (8+ characters)</label>
          <input id="next" name="next" type="password" autoComplete="new-password" required minLength={8} className="input" />
        </div>
        <div>
          <label htmlFor="confirm" className="label">New password again</label>
          <input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={8} className="input" />
        </div>
        <Submit className="btn btn-advance w-full">Save password</Submit>
      </ActionForm>
    </AuthFrame>
  );
}
