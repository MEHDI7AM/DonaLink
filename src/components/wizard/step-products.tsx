"use client";

import clsx from "clsx";
import { useState } from "react";
import { Icon } from "@/components/icons";
import { Alert } from "@/components/ui";
import { CONDITION_INFO, CONDITIONS, FUNCTIONAL_INFO, FUNCTIONAL_STATUSES, UNITS } from "@/lib/constants";
import type { ItemPayload } from "@/lib/donation-types";
import { errFor, QuestionInput, WField } from "./fields";
import type { StepProps, WizardCategory } from "./types";

function pathOf(cats: WizardCategory[], id: string): string {
  const out: string[] = [];
  let cur = cats.find((c) => c.id === id);
  while (cur) {
    out.unshift(cur.name);
    cur = cur.parentId ? cats.find((c) => c.id === cur!.parentId) : undefined;
  }
  return out.join(" › ");
}

export function StepProducts({ p, set, errors, env }: StepProps) {
  const update = (id: string, patch: Partial<ItemPayload>) => set({ items: p.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
  const duplicate = (it: ItemPayload) => {
    if (p.items.length >= env.maxItems) return;
    const idx = p.items.findIndex((i) => i.id === it.id);
    const copy: ItemPayload = { ...it, id: crypto.randomUUID(), answers: { ...it.answers } };
    set({ items: [...p.items.slice(0, idx + 1), copy, ...p.items.slice(idx + 1)] });
  };
  const remove = (it: ItemPayload) => {
    if (env.reservedByItem[it.id]) return;
    if (p.items.length === 1) return;
    set({ items: p.items.filter((i) => i.id !== it.id) });
  };

  return (
    <div className="grid gap-5">
      <Alert tone="info">
        Describe each product honestly. Clear details, the real condition and whether it works save everyone a phone call.
      </Alert>
      {p.items.map((it, i) => (
        <ItemEditor
          key={it.id} index={i} it={it} p={p} errors={errors} env={env}
          onChange={(patch) => update(it.id, patch)} onDuplicate={() => duplicate(it)} onRemove={() => remove(it)}
          canRemove={p.items.length > 1 && !env.reservedByItem[it.id]}
        />
      ))}
    </div>
  );
}

function ItemEditor({
  index, it, errors, env, onChange, onDuplicate, onRemove, canRemove,
}: {
  index: number; it: ItemPayload; p: StepProps["p"]; errors: StepProps["errors"]; env: StepProps["env"];
  onChange: (patch: Partial<ItemPayload>) => void; onDuplicate: () => void; onRemove: () => void; canRemove: boolean;
}) {
  const f = (name: string) => `items.${index}.${name}`;
  const e = (name: string) => errFor(errors, f(name));
  const questions = env.questionsByCategory[it.categoryId] ?? [];
  const reserved = env.reservedByItem[it.id] ?? 0;
  const hasExtraErrors = errors.some((x) => ["description", "brandModel", "dimensions", "color", "purchaseYear", "comments"].some((k) => x.field === f(k)));
  const [more, setMore] = useState(hasExtraErrors || !!(it.description || it.brandModel || it.dimensions || it.color || it.purchaseYear || it.comments));
  const id = (n: string) => `item${index}-${n}`;

  return (
    <section className="card p-5 sm:p-6" aria-labelledby={id("title")}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id={id("title")} className="text-lg font-bold text-sand-900">Product {index + 1}</h2>
          <p className="text-sm text-sand-600">{pathOf(env.categories, it.categoryId)}</p>
        </div>
        <div className="flex gap-1">
          <button type="button" className="btn-ghost btn-sm" onClick={onDuplicate} disabled={env.maxItems <= 1}>
            <Icon name="plus" className="size-4" /> Duplicate
          </button>
          {canRemove && (
            <button type="button" className="btn-ghost btn-sm text-danger-700" onClick={onRemove}>
              <Icon name="trash" className="size-4" /> Remove
            </button>
          )}
        </div>
      </div>

      {reserved > 0 && (
        <Alert tone="warn" className="mb-4">
          {reserved} of these are reserved for accepted requests, so the quantity cannot go below {reserved}.
        </Alert>
      )}

      <div className="grid gap-5">
        <div className="grid gap-4 sm:grid-cols-[1fr_10rem_9rem]">
          <WField label="Product name" htmlFor={id("name")} required error={e("name")}>
            <input id={id("name")} className="field" value={it.name} maxLength={200} onChange={(ev) => onChange({ name: ev.target.value })} />
          </WField>
          <WField label="Quantity" htmlFor={id("quantity")} required error={e("quantity")}>
            <input id={id("quantity")} type="number" min={Math.max(1, reserved)} inputMode="numeric" className="field" value={Number.isFinite(it.quantity) ? it.quantity : ""}
              onChange={(ev) => onChange({ quantity: ev.target.value === "" ? NaN : Math.round(Number(ev.target.value)) })} />
          </WField>
          <WField label="Unit" htmlFor={id("unit")} error={e("unit")}>
            <select id={id("unit")} className="field pr-10" value={it.unit} onChange={(ev) => onChange({ unit: ev.target.value })}>
              {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </WField>
        </div>

        <fieldset data-field-error={e("condition") ? "" : undefined}>
          <legend className="label">Condition <span className="text-danger-600">*</span></legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {CONDITIONS.map((c) => (
              <label key={c} className={clsx("flex cursor-pointer gap-3 rounded-xl border p-3", it.condition === c ? "border-brand-600 bg-brand-50" : "border-sand-300 bg-white hover:bg-sand-50")}>
                <input type="radio" name={id("condition")} className="mt-1 accent-brand-600" checked={it.condition === c} onChange={() => onChange({ condition: c })} />
                <span><span className="block font-semibold text-sand-900">{CONDITION_INFO[c].label}</span><span className="hint">{CONDITION_INFO[c].help}</span></span>
              </label>
            ))}
          </div>
          {e("condition") && <p className="error-text" role="alert">{e("condition")}</p>}
        </fieldset>

        <WField label="Does it work?" htmlFor={id("functional")} required error={e("functionalStatus")} hint="Condition is how it looks; this is whether it works.">
          <select id={id("functional")} className="field pr-10" value={it.functionalStatus} onChange={(ev) => onChange({ functionalStatus: ev.target.value as ItemPayload["functionalStatus"] })}>
            {FUNCTIONAL_STATUSES.map((s) => <option key={s} value={s}>{FUNCTIONAL_INFO[s].label}</option>)}
          </select>
        </WField>

        {questions.length > 0 && (
          <div className="grid gap-4 rounded-2xl bg-sand-50 p-4">
            <h3 className="text-sm font-bold uppercase tracking-wide text-sand-600">Details for this kind of product</h3>
            {questions.map((q) => (
              <QuestionInput key={q.key} q={q} id={id(`q-${q.key}`)} value={it.answers[q.key]} error={e(`answers.${q.key}`)}
                onChange={(v) => onChange({ answers: { ...it.answers, [q.key]: v } })} />
            ))}
          </div>
        )}

        <div>
          <button type="button" className="btn-ghost btn-sm" aria-expanded={more} onClick={() => setMore(!more)}>
            <Icon name={more ? "minus" : "plus"} className="size-4" /> {more ? "Hide extra details" : "Add more details (brand, size, year…)"}
          </button>
          {more && (
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <WField label="Brand / model" htmlFor={id("brand")} error={e("brandModel")}>
                <input id={id("brand")} className="field" value={it.brandModel} onChange={(ev) => onChange({ brandModel: ev.target.value })} />
              </WField>
              <WField label="Dimensions" htmlFor={id("dims")} error={e("dimensions")} hint="For example 80 × 60 × 45 cm">
                <input id={id("dims")} className="field" value={it.dimensions} onChange={(ev) => onChange({ dimensions: ev.target.value })} />
              </WField>
              <WField label="Colour" htmlFor={id("color")} error={e("color")}>
                <input id={id("color")} className="field" value={it.color} onChange={(ev) => onChange({ color: ev.target.value })} />
              </WField>
              <WField label="Year of purchase" htmlFor={id("year")} error={e("purchaseYear")}>
                <input id={id("year")} type="number" inputMode="numeric" className="field" value={it.purchaseYear ?? ""}
                  onChange={(ev) => onChange({ purchaseYear: ev.target.value === "" ? null : Math.round(Number(ev.target.value)) })} />
              </WField>
              <WField className="sm:col-span-2" label="Description" htmlFor={id("desc")} error={e("description")}>
                <textarea id={id("desc")} rows={2} className="field" value={it.description} onChange={(ev) => onChange({ description: ev.target.value })} />
              </WField>
              <WField className="sm:col-span-2" label="Comments" htmlFor={id("comments")} error={e("comments")} hint="Defects, missing parts, history…">
                <textarea id={id("comments")} rows={2} className="field" value={it.comments} onChange={(ev) => onChange({ comments: ev.target.value })} />
              </WField>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
