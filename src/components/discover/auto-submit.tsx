"use client";

import { useState } from "react";
import clsx from "clsx";
import { Icon } from "@/components/icons";

/** <select> that submits the surrounding (or `form`-attached) form as soon as the value changes. */
export function AutoSubmitSelect({
  name, form, defaultValue, options, label, className,
}: {
  name: string; form: string; defaultValue: string; options: { value: string; label: string }[]; label: string; className?: string;
}) {
  return (
    <select
      name={name} form={form} defaultValue={defaultValue} aria-label={label}
      className={clsx("field min-h-10 py-1.5 pr-9 text-sm", className)}
      onChange={() => (document.getElementById(form) as HTMLFormElement | null)?.requestSubmit()}
    >
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/** Collapsible filter panel on phones; always visible from the `lg` breakpoint up. */
export function FilterShell({ count, children }: { count: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-secondary w-full justify-between lg:hidden" aria-expanded={open} aria-controls="filter-panel" onClick={() => setOpen(!open)}>
        <span className="inline-flex items-center gap-2"><Icon name="sliders" className="size-5" /> Filters{count > 0 ? ` (${count})` : ""}</span>
        <Icon name="chevron-down" className={clsx("size-5 transition-transform", open && "rotate-180")} />
      </button>
      <div id="filter-panel" className={clsx("mt-3 lg:mt-0 lg:block", open ? "block" : "hidden")}>{children}</div>
    </>
  );
}
