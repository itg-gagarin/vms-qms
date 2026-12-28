"use server";

import { redirect } from "next/navigation";
import type { ActionState } from "@/components/ui/action-form";
import { changeOwnPassword } from "@/modules/admin";
import { requireSignedIn } from "@/platform/auth";
import { AppError } from "@/platform/util";

export async function changePasswordAction(_: ActionState, d: FormData): Promise<ActionState> {
  const user = await requireSignedIn();
  const s = (k: string) => String(d.get(k) ?? "");
  try {
    await changeOwnPassword(user, s("current"), s("next"), s("confirm"));
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  redirect("/home");
}
