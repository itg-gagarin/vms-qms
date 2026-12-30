"use client";

import { Check, ChevronsUpDown } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./command";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

export type ComboOption = { value: string; label: string; hint?: string; keywords?: string[] };

/**
 * A searchable pick list (shadcn Popover + Command). The list is as wide as the field and wraps long text, so it
 * reads on a phone. `name` posts the chosen value; `required` is checked by ActionForm through a hidden twin input.
 * With `onQuery` the caller searches (e.g. on the server) and passes the results as `options`; otherwise the list
 * filters itself. `extra` is a last row that is always shown (e.g. "Not in the list"), `onExtra` runs when chosen.
 */
export function Combobox({
  id, name, label, options, value, onChange, placeholder, searchPlaceholder, emptyText, required, onQuery, loading, extra, onExtra,
}: {
  id: string;
  name?: string;
  /** The field's label, for the error list and screen readers. */
  label: string;
  options: ComboOption[];
  value: string;
  onChange: (value: string, option?: ComboOption) => void;
  placeholder: string;
  searchPlaceholder: string;
  emptyText: string;
  required?: boolean;
  onQuery?: (q: string) => void;
  loading?: boolean;
  extra?: ReactNode;
  onExtra?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const twin = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const chosen = options.find((o) => o.value === value);
  // The label of the chosen option, kept when a new search no longer lists it.
  const [shown, setShown] = useState<ComboOption | undefined>(chosen);
  const current = chosen ?? (value ? shown : undefined);

  // The form's reset (after a successful save) clears the choice too.
  useEffect(() => {
    const form = twin.current?.form;
    if (!form) return;
    const clear = () => { onChange(""); setShown(undefined); setQuery(""); };
    form.addEventListener("reset", clear);
    return () => form.removeEventListener("reset", clear);
  }, [onChange]);

  // The red mark from ActionForm sits on the twin input; show it on the visible button.
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    const el = twin.current;
    if (!el) return;
    const o = new MutationObserver(() => setInvalid(el.getAttribute("aria-invalid") === "true"));
    o.observe(el, { attributes: true, attributeFilter: ["aria-invalid"] });
    return () => o.disconnect();
  }, []);

  return (
    <>
      <input
        ref={twin}
        name={name}
        value={value}
        required={required}
        onChange={() => {}}
        onFocus={() => { trigger.current?.focus(); setOpen(true); }}
        aria-label={label}
        tabIndex={-1}
        className="sr-only"
      />
      <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQuery(""); }}>
        <PopoverTrigger asChild>
          <button
            ref={trigger}
            id={id}
            type="button"
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-invalid={invalid || undefined}
            className="input flex min-h-11 items-center justify-between gap-2 text-left"
          >
            <span className={`min-w-0 flex-1 ${current ? "" : "text-muted-foreground"}`}>
              <span className="block truncate">{current?.label ?? placeholder}</span>
              {current?.hint && <span className="num block truncate text-xs text-muted-foreground">{current.hint}</span>}
            </span>
            <ChevronsUpDown size={16} aria-hidden="true" className="shrink-0 text-muted-foreground" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-[260px] p-0">
          <Command shouldFilter={!onQuery}>
            <CommandInput
              placeholder={searchPlaceholder}
              value={query}
              onValueChange={(q) => { setQuery(q); onQuery?.(q); }}
            />
            <CommandList id={`${id}-list`} className="max-h-[min(320px,50vh)]">
              <CommandEmpty>{loading ? "…" : emptyText}</CommandEmpty>
              {options.length > 0 && (
                <CommandGroup>
                  {options.map((o) => (
                    <CommandItem
                      key={o.value}
                      value={`${o.value} ${o.label} ${o.hint ?? ""} ${(o.keywords ?? []).join(" ")}`}
                      onSelect={() => { onChange(o.value, o); setShown(o); setOpen(false); setQuery(""); twin.current?.removeAttribute("aria-invalid"); }}
                      className="items-start gap-2 py-2"
                    >
                      <Check size={16} aria-hidden="true" className={`mt-0.5 shrink-0 ${o.value === value ? "opacity-100" : "opacity-0"}`} />
                      <span className="min-w-0 flex-1 whitespace-normal">
                        <span className="block leading-snug">{o.label}</span>
                        {o.hint && <span className="num block text-xs leading-snug text-muted-foreground">{o.hint}</span>}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {extra && (
                <CommandGroup forceMount className="border-t">
                  <CommandItem forceMount value="__extra__" onSelect={() => { setOpen(false); setQuery(""); onExtra?.(); }} className="py-2 font-medium">
                    {extra}
                  </CommandItem>
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </>
  );
}
