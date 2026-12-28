import Link from "next/link";
import { ActionForm, Submit } from "@/components/ui/action-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireSignedIn } from "@/platform/auth";
import { changePasswordAction } from "./actions";

// Outside the (app) frame on purpose: with a temporary password, this is the only page a person can open.
export default async function ChangePasswordPage() {
  const user = await requireSignedIn();
  const forced = !!user.mustChangePassword;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted px-4 py-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <Card>
          <CardHeader className="text-center">
            <CardTitle className="text-xl">{forced ? "Choose your password" : "Change password"}</CardTitle>
            <CardDescription>
              {forced
                ? `${user.email} has a temporary password from the administrator. Choose your own to continue.`
                : user.email}
            </CardDescription>
          </CardHeader>
          <CardContent>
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
          </CardContent>
        </Card>
        {!forced && <Link href="/home" className="text-center text-sm text-muted-foreground underline-offset-4 hover:underline">Back</Link>}
      </div>
    </main>
  );
}
