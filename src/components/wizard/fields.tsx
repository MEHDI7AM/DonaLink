"use client";

import clsx from "clsx";
import type { FieldError } from "@/lib/donation-types";
import type { WizardQuestion } from "./types";

export const errFor = (errors: FieldError[], field: string) => errors.find((e) => e.field === field)?.message;

/** Label + control + inline error for the wizard (plain controlled inputs, no <form> context). */
export function WField({
  label, htmlFor, hint, required, error, children, className,
}: {
  label: string; htmlFor?: string; hint?: string; required?: boolean; error?: string; children: React.ReactNode; className?: string;
}) {
  return (
    <div className={className} data-field-error={error ? "" : undefined}>
      <label className="label" htmlFor={htmlFor}>
        {label}
        {required && <span className="text-danger-600"> *</span>}
      </label>
      {children}
      {hint && !error && <p className="hint">{hint}</p>}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function StepCard({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="text-lg font-bold text-sand-900">{title}</h2>
      {description && <p className="mb-4 mt-0.5 text-sm text-sand-600">{description}</p>}
      <div className={clsx("grid gap-5", !description && "mt-4")}>{children}</div>
    </section>
  );
}

/** One admin-configurable, category-specific question. */
export function QuestionInput({
  q, id, value, onChange, error,
}: {
  q: WizardQuestion; id: string; value: unknown; onChange: (v: unknown) => void; error?: string;
}) {
  const str = typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
  let control: React.ReactNode;
  switch (q.type) {
    case "textarea":
      control = <textarea id={id} rows={3} className="field" value={str} onChange={(e) => onChange(e.target.value)} />;
      break;
    case "number":
      control = (
        <input id={id} type="number" inputMode="decimal" className="field" value={str}
          onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))} />
      );
      break;
    case "boolean":
      control = (
        <div className="flex gap-3" role="radiogroup" aria-labelledby={`${id}-label`}>
          {[{ v: true, l: "Yes" }, { v: false, l: "No" }].map((o) => (
            <label key={o.l} className={clsx("flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-4 font-semibold",
              value === o.v ? "border-brand-600 bg-brand-50 text-brand-800" : "border-sand-300 bg-white text-sand-800 hover:bg-sand-50")}>
              <input type="radio" name={id} className="accent-brand-600" checked={value === o.v} onChange={() => onChange(o.v)} />
              {o.l}
            </label>
          ))}
        </div>
      );
      break;
    case "select":
      control = (
        <select id={id} className="field pr-10" value={str} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose…</option>
          {q.options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      );
      break;
    case "multiselect": {
      const sel = Array.isArray(value) ? (value as string[]) : [];
      control = (
        <div className="flex flex-wrap gap-2">
          {q.options.map((o) => {
            const on = sel.includes(o.value);
            return (
              <label key={o.value} className={clsx("flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-semibold",
                on ? "border-brand-600 bg-brand-50 text-brand-800" : "border-sand-300 bg-white text-sand-800 hover:bg-sand-50")}>
                <input type="checkbox" className="accent-brand-600" checked={on}
                  onChange={() => onChange(on ? sel.filter((x) => x !== o.value) : [...sel, o.value])} />
                {o.label}
              </label>
            );
          })}
        </div>
      );
      break;
    }
    default:
      control = <input id={id} type="text" className="field" value={str} onChange={(e) => onChange(e.target.value)} />;
  }
  return (
    <div data-field-error={error ? "" : undefined}>
      <label className="label" id={`${id}-label`} htmlFor={id}>
        {q.label}
        {q.required && <span className="text-danger-600"> *</span>}
      </label>
      {control}
      {q.helpText && !error && <p className="hint">{q.helpText}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
    </div>
  );
}
