"use client";

import { CircleAlert } from "lucide-react";
import { createContext, startTransition, useActionState, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "@/components/i18n";
import type { T } from "@/platform/i18n";

export type ActionState = {
  error?: string;
  ok?: string;
  /** A value shown once with a copy button (a new API key). */
  secret?: string;
  n?: number;
};
type Action = (prev: ActionState, data: FormData) => Promise<ActionState>;

const Pending = createContext(false);

/**
 * A field that must do work before the form is sent (e.g. upload files straight to storage and replace them with
 * references) registers a step here; the form waits for every step, then runs the action.
 */
type Prepare = (data: FormData) => Promise<void>;
const Prepares = createContext<((fn: Prepare) => () => void) | null>(null);
export function usePrepare(fn: Prepare) {
  const register = useContext(Prepares);
  const latest = useRef(fn);
  useEffect(() => { latest.current = fn; });
  useEffect(() => register?.((d) => latest.current(d)), [register]);
}

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** The field's name as the user sees it: its label, else its aria-label or placeholder. */
function fieldName(el: Field) {
  const label = el.labels?.[0]?.textContent ?? el.getAttribute("aria-label") ?? el.getAttribute("placeholder") ?? el.name;
  return label.replace(/\s*\(.*?\)\s*/g, " ").replace(/\s+/g, " ").trim();
}

/** Our own wording for what is wrong with a field (the browser's bubbles are not shown). */
function problem(el: Field, t: T) {
  const v = el.validity;
  if (v.valueMissing) return t(el instanceof HTMLSelectElement ? "choose one" : "required");
  if (v.typeMismatch) return t(el.type === "email" ? "enter a valid email address" : "check the format");
  if (v.tooShort) return t("at least {n} characters", { n: (el as HTMLInputElement).minLength });
  if (v.tooLong) return t("at most {n} characters", { n: (el as HTMLInputElement).maxLength });
  if (v.rangeUnderflow) return t("at least {n}", { n: (el as HTMLInputElement).min });
  if (v.rangeOverflow) return t("at most {n}", { n: (el as HTMLInputElement).max });
  if (v.stepMismatch || v.badInput) return t("enter a valid number");
  if (v.patternMismatch) return t("check the format");
  return t("check this value");
}

/**
 * A form that runs a Server Action and shows its error, message or generated link in place.
 * It submits through onSubmit, so what the user typed stays in the fields when the action fails.
 * Field checks (required, email, length, range) are done here, not by the browser: invalid fields turn red,
 * a message lists them by name, and the first one gets the focus.
 */
export function ActionForm({
  action,
  children,
  className,
  resetOnOk,
  onOk,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  resetOnOk?: boolean;
  /** Called once each time the action succeeds (e.g. a modal closes itself). */
  onOk?: () => void;
}) {
  const t = useT();
  const [state, formAction, acting] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);
  const prepares = useRef(new Set<Prepare>());
  const [register] = useState(() => (fn: Prepare) => { prepares.current.add(fn); return () => void prepares.current.delete(fn); });
  const [preparing, setPreparing] = useState(false);
  const [prepError, setPrepError] = useState<string | null>(null);
  const pending = acting || preparing;
  const [invalid, setInvalid] = useState<{ name: string; why: string }[]>([]);
  const shown = useRef<ActionState>(state);

  useEffect(() => {
    if (state !== shown.current && state.ok) {
      if (resetOnOk) ref.current?.reset();
      onOk?.();
    }
    shown.current = state;
  }, [state, resetOnOk, onOk]);

  return (
    <form
      ref={ref}
      noValidate
      className={className}
      onInput={(e) => {
        // A corrected field loses its red mark and leaves the list at once.
        const el = e.target as Field;
        if (el.getAttribute?.("aria-invalid") === "true" && el.validity.valid) {
          el.removeAttribute("aria-invalid");
          setInvalid((list) => list.filter((x) => x.name !== fieldName(el)));
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        // A button marked formNoValidate (e.g. Return or Reject) skips the field checks; the server still checks.
        if (!submitter?.formNoValidate) {
          const fields = [...form.elements].filter(
            (el): el is Field => (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)
              && el.type !== "hidden" && !el.disabled,
          );
          fields.forEach((el) => el.removeAttribute("aria-invalid"));
          const bad = fields.filter((el) => !el.validity.valid);
          if (bad.length) {
            bad.forEach((el) => el.setAttribute("aria-invalid", "true"));
            const seen = new Set<string>();
            setInvalid(bad.map((el) => ({ name: fieldName(el), why: problem(el, t) })).filter((x) => !seen.has(x.name) && seen.add(x.name)));
            bad[0].focus();
            return;
          }
        }
        setInvalid([]);
        setPrepError(null);
        const data = new FormData(form, submitter);
        if (prepares.current.size === 0) { startTransition(() => formAction(data)); return; }
        setPreparing(true);
        void (async () => {
          try {
            for (const fn of prepares.current) await fn(data);
            startTransition(() => formAction(data));
          } catch (err) {
            setPrepError(err instanceof Error ? err.message : "The upload failed; try again.");
          } finally {
            setPreparing(false);
          }
        })();
      }}
    >
      <Prepares value={register}><Pending value={pending}>{children}</Pending></Prepares>
      {prepError && (
        <p role="alert" className="mt-3 flex gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">
          <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{t(prepError)}</span>
        </p>
      )}
      {invalid.length > 0 && (
        <div role="alert" className="mt-3 flex gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">
          <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <b className="font-semibold">{t(invalid.length === 1 ? "Please complete this field:" : "Please complete these fields:")}</b>
            <ul className="mt-0.5">
              {invalid.map((x) => <li key={x.name}>{x.name}: {x.why}</li>)}
            </ul>
          </div>
        </div>
      )}
      {state.error && !invalid.length && (
        <p role="alert" className="mt-3 flex gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">
          <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{t(state.error)}</span>
        </p>
      )}
      {state.ok && <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{t(state.ok)}</p>}
      {state.secret && <SecretBox value={state.secret} />}
    </form>
  );
}

export function Submit({ children, className = "btn btn-commit", name, value }: { children: ReactNode; className?: string; name?: string; value?: string }) {
  const t = useT();
  const pending = useContext(Pending);
  return (
    <button type="submit" className={className} disabled={pending} name={name} value={value}>
      {pending ? t("Working…") : children}
    </button>
  );
}

function SecretBox({ value }: { value: string }) {
  const t = useT();
  return (
    <div className="mt-3 rounded-lg border border-primary/40 bg-tint p-3">
      <p className="text-sm font-semibold text-foreground">{t("Copy it now: it is shown only once and cannot be read back.")}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <input readOnly value={value} className="input font-mono text-sm" aria-label={t("Value to copy")} onFocus={(e) => e.target.select()} />
        <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(value)}>
          {t("Copy")}
        </button>
      </div>
    </div>
  );
}
