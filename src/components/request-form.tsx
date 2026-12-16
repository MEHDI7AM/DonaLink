"use client";

import { useState } from "react";
import { createRequestAction } from "@/actions/requests";
import { ActionForm, Field, SubmitButton } from "./action-form";
import { Icon } from "./icons";

export type RequestableItem = { id: string; name: string; unit: string; available: number; conditionLabel: string };

export function RequestForm({
  donationId, items, offersTransport, deadline, today, matchHint,
}: {
  donationId: string; items: RequestableItem[]; offersTransport: boolean; deadline: string | null; today: string; matchHint?: Record<string, number>;
}) {
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(items.map((i) => [i.id, Math.min(i.available, matchHint?.[i.id] ?? 0)])));
  const set = (id: string, n: number, max: number) => setQty((q) => ({ ...q, [id]: Math.max(0, Math.min(max, Number.isFinite(n) ? Math.round(n) : 0)) }));
  const total = Object.values(qty).reduce((a, b) => a + b, 0);
  const available = items.filter((i) => i.available > 0);

  return (
    <ActionForm action={createRequestAction} className="grid gap-5">
      <input type="hidden" name="donationId" value={donationId} />
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-base font-bold text-sand-900">How many do you need?</legend>
        <p className="-mt-1 text-sm text-sand-600">You can ask for part of the donation. The donor may adjust the quantities.</p>
        {items.map((it) => (
          <div key={it.id} className="flex items-center justify-between gap-3 rounded-xl border border-sand-200 bg-white p-3">
            <div className="min-w-0">
              <label htmlFor={`qty-${it.id}`} className="block truncate font-semibold text-sand-900">{it.name}</label>
              <p className="text-sm text-sand-600">{it.available > 0 ? `${it.available} ${it.unit} available · ${it.conditionLabel}` : "None left"}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button type="button" className="btn-secondary btn-sm size-10 !min-h-10 !p-0" aria-label={`Fewer ${it.name}`} disabled={it.available === 0 || qty[it.id] <= 0} onClick={() => set(it.id, qty[it.id] - 1, it.available)}>
                <Icon name="minus" className="size-4" />
              </button>
              <input id={`qty-${it.id}`} name={`qty-${it.id}`} type="number" inputMode="numeric" min={0} max={it.available} disabled={it.available === 0}
                value={qty[it.id]} onChange={(e) => set(it.id, Number(e.target.value), it.available)} className="field !min-h-10 w-16 px-2 text-center" />
              <button type="button" className="btn-secondary btn-sm size-10 !min-h-10 !p-0" aria-label={`More ${it.name}`} disabled={it.available === 0 || qty[it.id] >= it.available} onClick={() => set(it.id, qty[it.id] + 1, it.available)}>
                <Icon name="plus" className="size-4" />
              </button>
            </div>
          </div>
        ))}
        {available.length > 1 && (
          <button type="button" className="btn-ghost btn-sm justify-self-start" onClick={() => setQty(Object.fromEntries(items.map((i) => [i.id, i.available])))}>
            Ask for everything that is available
          </button>
        )}
      </fieldset>

      <Field label="Message to the donor" name="message" hint="Optional. Tell them who you are and how you will use the items.">
        <textarea id="message" name="message" rows={3} maxLength={2000} className="field" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Preferred collection date" name="preferredDate" hint="Optional">
          <input id="preferredDate" name="preferredDate" type="date" min={today} max={deadline ?? undefined} className="field" />
        </Field>
        <Field label="Time or constraints" name="preferredNote" hint="Optional, e.g. mornings only">
          <input id="preferredNote" name="preferredNote" maxLength={300} className="field" />
        </Field>
      </div>
      {offersTransport && (
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-sand-200 p-3 hover:bg-sand-50">
          <input type="checkbox" name="needsTransport" className="mt-1 size-5 accent-brand-600" />
          <span><span className="font-semibold text-sand-900">I would like the donor to bring it</span><span className="hint block">This donor offers transport or delivery.</span></span>
        </label>
      )}
      <SubmitButton className="btn-primary w-full py-3 text-base" pendingText="Sending…" disabled={total === 0} icon="send">
        {total === 0 ? "Choose a quantity to continue" : `Send request for ${total} item${total > 1 ? "s" : ""}`}
      </SubmitButton>
      <p className="text-center text-xs text-sand-600">The products are only reserved once the donor accepts. You can cancel at any time.</p>
    </ActionForm>
  );
}
