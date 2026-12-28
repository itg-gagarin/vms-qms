import { AuthFrame } from "@/components/auth/auth-frame";
import { ActionForm, Submit } from "@/components/ui/action-form";
import { loginAction } from "./actions";

// Sign-in only: who it is for, two fields, one button. No sign-up: accounts come from a Super Admin.
export default function LoginPage() {
  return (
    <AuthFrame title="Sign in" description="Use your work email and password.">
      <ActionForm action={loginAction} className="flex flex-col gap-5">
        <div>
          <label htmlFor="email" className="label">Email</label>
          <input id="email" name="email" type="email" autoComplete="username" required className="input" placeholder="name@integragroup.co.id" />
        </div>
        <div>
          <label htmlFor="password" className="label">Password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required className="input" />
        </div>
        <Submit className="btn btn-advance w-full">Sign in</Submit>
      </ActionForm>
      {/* Only on a developer machine: a public server must not advertise who can sign in. */}
      {process.env.NODE_ENV !== "production" && (
        <p className="mt-6 text-center text-xs text-muted-foreground">Demo: qc, qcm, whs, gm, pur, pch, audit, admin @demo.local · demo1234</p>
      )}
    </AuthFrame>
  );
}
