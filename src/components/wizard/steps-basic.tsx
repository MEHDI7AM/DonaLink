"use client";

import clsx from "clsx";
import { Icon } from "@/components/icons";
import { Alert } from "@/components/ui";
import { SERVICE_INFO, SERVICES, TRANSPORT_FEE_LABEL, TRANSPORT_FEES, WEEKDAYS, type Service } from "@/lib/constants";
import { addDays, endOfMonth } from "@/lib/dates";
import { blankItem, type WindowPayload } from "@/lib/donation-types";
import { errFor, StepCard, WField } from "./fields";
import type { StepProps } from "./types";

// ------------------------------------------------------------------------------------ step 1
export function StepGeneral({ p, set, errors, env }: StepProps) {
  const e = (f: string) => errFor(errors, f);
  const differsFromOrg =
    p.addressLine !== env.orgAddress.addressLine || p.postalCode !== env.orgAddress.postalCode || p.city !== env.orgAddress.city;
  return (
    <div className="grid gap-5">
      <StepCard title="What are you donating?" description="A short, clear title helps recipients find your donation.">
        <WField label="Title" htmlFor="title" required error={e("title")} hint="For example: “25 office chairs”, “Hospital beds from a closing ward”.">
          <input id="title" className="field" value={p.title} maxLength={200} onChange={(ev) => set({ title: ev.target.value })} autoFocus />
        </WField>
        <WField label="Description" htmlFor="description" error={e("description")} hint="Optional. Where do the items come from, anything recipients should know?">
          <textarea id="description" rows={4} className="field" value={p.description} onChange={(ev) => set({ description: ev.target.value })} />
        </WField>
        <fieldset>
          <legend className="label">Is this a one-time donation or a recurring one?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {([["one_time", "One-time donation", "A single batch of items."], ["recurring", "Recurring donation", "Items become available regularly (for example every month)."]] as const).map(([v, l, h]) => (
              <label key={v} className={clsx("flex cursor-pointer gap-3 rounded-xl border p-3", p.kind === v ? "border-brand-600 bg-brand-50" : "border-sand-300 bg-white hover:bg-sand-50")}>
                <input type="radio" name="kind" className="mt-1 accent-brand-600" checked={p.kind === v} onChange={() => set({ kind: v })} />
                <span><span className="block font-semibold text-sand-900">{l}</span><span className="hint">{h}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        {p.kind === "recurring" && (
          <WField label="How often?" htmlFor="recurringNote" error={e("recurringNote")} hint="For example: “About 10 chairs every quarter”.">
            <input id="recurringNote" className="field" value={p.recurringNote} maxLength={500} onChange={(ev) => set({ recurringNote: ev.target.value })} />
          </WField>
        )}
      </StepCard>

      <StepCard title="Where are the items?" description="Recipients near you will see your donation first.">
        {env.isIndividual && (
          <Alert tone="info" title="Your privacy is protected">
            Your exact address is never shown. Recipients only see your town and an approximate area on the map. The full address is shared only after you accept a request.
          </Alert>
        )}
        <WField label="Street address" htmlFor="addressLine" hint="Used to place your donation on the map and to organise collection.">
          <input id="addressLine" className="field" autoComplete="street-address" value={p.addressLine} onChange={(ev) => set({ addressLine: ev.target.value })} />
        </WField>
        <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
          <WField label="Postal code" htmlFor="postalCode" required error={e("postalCode")}>
            <input id="postalCode" className="field" inputMode="numeric" autoComplete="postal-code" maxLength={5} value={p.postalCode} onChange={(ev) => set({ postalCode: ev.target.value.replace(/\D/g, "") })} />
          </WField>
          <WField label="Town / city" htmlFor="city" required error={e("city")}>
            <input id="city" className="field" autoComplete="address-level2" value={p.city} onChange={(ev) => set({ city: ev.target.value })} />
          </WField>
        </div>
        {differsFromOrg && env.orgAddress.postalCode && (
          <button type="button" className="btn-ghost btn-sm justify-self-start" onClick={() => set({ ...env.orgAddress })}>
            <Icon name="map-pin" className="size-4" /> Use my {env.isIndividual ? "home" : "organization"} address ({env.orgAddress.city})
          </button>
        )}
      </StepCard>

      <StepCard title="When can it be collected?" description="You can add precise time slots later, at the “Dates” step.">
        <div className="grid gap-4 sm:grid-cols-2">
          <WField label="Available from" htmlFor="availableFrom" error={e("availableFrom")} hint="Leave empty if it is available now.">
            <input id="availableFrom" type="date" className="field" value={p.availableFrom} onChange={(ev) => set({ availableFrom: ev.target.value })} />
          </WField>
          <WField label="Must be collected before" htmlFor="deadline" error={e("deadline")} hint="Optional. The donation closes automatically after this day.">
            <input id="deadline" type="date" min={env.today} className="field" value={p.deadline} onChange={(ev) => set({ deadline: ev.target.value })} />
          </WField>
        </div>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl p-2 hover:bg-sand-100">
          <input type="checkbox" className="mt-1 size-5 accent-brand-600" checked={p.urgent} onChange={(ev) => set({ urgent: ev.target.checked })} />
          <span><span className="font-semibold text-sand-900">This is urgent</span><span className="hint block">We show an “Urgent” label so recipients react quickly.</span></span>
        </label>
      </StepCard>
    </div>
  );
}

// ------------------------------------------------------------------------------------ step 2
export function StepCategories({ p, set, errors, env }: StepProps) {
  const children = new Map<string | null, typeof env.categories>();
  for (const c of env.categories) children.set(c.parentId, [...(children.get(c.parentId) ?? []), c]);
  const roots = children.get(null) ?? [];
  const rootOf = (id: string) => {
    let cur = env.categories.find((c) => c.id === id);
    while (cur?.parentId) cur = env.categories.find((c) => c.id === cur!.parentId);
    return cur?.id;
  };
  const selectedByCat = new Map<string, number>();
  for (const it of p.items) selectedByCat.set(it.categoryId, (selectedByCat.get(it.categoryId) ?? 0) + 1);
  const openRoots = new Set(p.items.map((i) => rootOf(i.categoryId)).filter(Boolean) as string[]);

  const toggle = (catId: string, name: string) => {
    const existing = p.items.filter((i) => i.categoryId === catId);
    if (existing.length > 0) {
      if (existing.some((i) => env.reservedByItem[i.id])) return; // cannot drop products that have reservations
      set({ items: p.items.filter((i) => i.categoryId !== catId) });
    } else {
      if (p.items.length >= env.maxItems) return;
      set({ items: [...p.items, blankItem(crypto.randomUUID(), catId, name)] });
    }
  };

  return (
    <StepCard title="Which kinds of products are you donating?" description="Choose a category, then the specific types. You can pick several. You will describe each one in the next step.">
      {errFor(errors, "items") && <Alert tone="danger">{errFor(errors, "items")}</Alert>}
      <div className="grid gap-3">
        {roots.map((root) => {
          const subs = children.get(root.id) ?? [];
          const direct = selectedByCat.get(root.id) ?? 0;
          const count = direct + subs.reduce((n, s) => n + (selectedByCat.get(s.id) ?? 0), 0);
          const isOpen = openRoots.has(root.id) || count > 0;
          return (
            <details key={root.id} open={isOpen} className="group rounded-2xl border border-sand-200 bg-white open:border-brand-300 open:shadow-sm">
              <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3 hover:bg-sand-50">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon name={root.icon ?? "package"} className="size-5" /></span>
                <span className="grow">
                  <span className="block font-bold text-sand-900">{root.name}</span>
                  {root.description && <span className="hint block">{root.description}</span>}
                </span>
                {count > 0 && <span className="badge-green">{count} selected</span>}
                <Icon name="chevron-down" className="size-5 shrink-0 text-sand-500 transition-transform group-open:rotate-180" />
              </summary>
              <div className="flex flex-wrap gap-2 border-t border-sand-100 p-4">
                {(subs.length > 0 ? subs : [root]).map((c) => {
                  const on = (selectedByCat.get(c.id) ?? 0) > 0;
                  const locked = p.items.some((i) => i.categoryId === c.id && env.reservedByItem[i.id]);
                  return (
                    <button
                      key={c.id} type="button" aria-pressed={on} disabled={locked}
                      title={locked ? "Already reserved by an accepted request" : undefined}
                      onClick={() => toggle(c.id, c.name)}
                      className={clsx("inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed",
                        on ? "border-brand-600 bg-brand-600 text-white" : "border-sand-300 bg-white text-sand-800 hover:border-brand-400 hover:bg-brand-50")}
                    >
                      {on && <Icon name="check" className="size-4" />}
                      {c.name}
                      {(selectedByCat.get(c.id) ?? 0) > 1 && <span className="rounded-full bg-white/25 px-1.5 text-xs">×{selectedByCat.get(c.id)}</span>}
                    </button>
                  );
                })}
              </div>
            </details>
          );
        })}
      </div>
      <p className="text-sm text-sand-600" aria-live="polite">
        {p.items.length === 0 ? "Nothing selected yet." : `${p.items.length} product${p.items.length > 1 ? "s" : ""} selected.`}
      </p>
    </StepCard>
  );
}

// ------------------------------------------------------------------------------------ step 5
export function StepServices({ p, set, errors }: StepProps) {
  const e = (f: string) => errFor(errors, f);
  const has = (s: Service) => p.services.includes(s);
  const toggle = (s: Service) => set({ services: has(s) ? p.services.filter((x) => x !== s) : [...p.services, s] });
  const transport = has("transport_by_donor") || has("delivery_to_recipient");
  const noteRequired = has("other") || has("specific_requirements");
  return (
    <div className="grid gap-5">
      <StepCard title="What can you offer to make collection easier?" description="Everything here is optional. Recipients without a vehicle will especially appreciate transport.">
        {e("services") && <Alert tone="danger">{e("services")}</Alert>}
        <div className="grid gap-1 sm:grid-cols-2">
          {SERVICES.map((s) => (
            <label key={s} className={clsx("flex cursor-pointer items-start gap-3 rounded-xl border p-3", has(s) ? "border-brand-600 bg-brand-50" : "border-sand-200 bg-white hover:bg-sand-50")}>
              <input type="checkbox" className="mt-1 size-5 shrink-0 accent-brand-600" checked={has(s)} onChange={() => toggle(s)} />
              <span className="font-semibold text-sand-900">{SERVICE_INFO[s].label}</span>
            </label>
          ))}
        </div>
      </StepCard>
      {transport && (
        <StepCard title="Transport details">
          <fieldset>
            <legend className="label">Is transport free?</legend>
            <div className="flex flex-wrap gap-2">
              {TRANSPORT_FEES.map((f) => (
                <label key={f} className={clsx("flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-4 font-semibold", p.transportFee === f ? "border-brand-600 bg-brand-50 text-brand-800" : "border-sand-300 bg-white text-sand-800 hover:bg-sand-50")}>
                  <input type="radio" name="transportFee" className="accent-brand-600" checked={p.transportFee === f} onChange={() => set({ transportFee: f })} />
                  {TRANSPORT_FEE_LABEL[f]}
                </label>
              ))}
            </div>
            {e("transportFee") && <p className="error-text">{e("transportFee")}</p>}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <WField label="Maximum distance (km)" htmlFor="transportAreaKm" error={e("transportAreaKm")} hint="How far are you willing to go?">
              <input id="transportAreaKm" type="number" min={1} inputMode="numeric" className="field" value={p.transportAreaKm ?? ""}
                onChange={(ev) => set({ transportAreaKm: ev.target.value === "" ? null : Math.round(Number(ev.target.value)) })} />
            </WField>
            <WField label="Area covered" htmlFor="transportAreaText" hint="For example: “Loire-Atlantique and Morbihan”.">
              <input id="transportAreaText" className="field" value={p.transportAreaText} onChange={(ev) => set({ transportAreaText: ev.target.value })} />
            </WField>
          </div>
        </StepCard>
      )}
      <StepCard title={noteRequired ? "Tell us more" : "Anything else recipients should know?"}>
        <WField label={has("specific_requirements") ? "Collection requirements" : has("other") ? "Other service" : "Notes"} htmlFor="servicesNote" required={noteRequired} error={e("servicesNote")}
          hint="For example: “Heavy items, a van and two people are needed”, “Access by the loading dock only”.">
          <textarea id="servicesNote" rows={3} className="field" value={p.servicesNote} onChange={(ev) => set({ servicesNote: ev.target.value })} />
        </WField>
      </StepCard>
    </div>
  );
}

// ------------------------------------------------------------------------------------ step 6
const emptyWindow = (start: string, end = start): WindowPayload => ({ dateStart: start, dateEnd: end, weekdays: [], timeStart: "", timeEnd: "", note: "" });

export function StepDates({ p, set, errors, env }: StepProps) {
  const e = (f: string) => errFor(errors, f);
  const setWindow = (i: number, patch: Partial<WindowPayload>) => set({ windows: p.windows.map((w, k) => (k === i ? { ...w, ...patch } : w)) });
  const presets: { label: string; make: () => WindowPayload }[] = [
    { label: "Weekdays 9:00–17:00, next 2 weeks", make: () => ({ ...emptyWindow(env.today, addDays(env.today, 13)), weekdays: [1, 2, 3, 4, 5], timeStart: "09:00", timeEnd: "17:00" }) },
    { label: "Any day, next month", make: () => emptyWindow(env.today, endOfMonth(env.today)) },
    { label: "Saturday mornings, next 4 weeks", make: () => ({ ...emptyWindow(env.today, addDays(env.today, 27)), weekdays: [6], timeStart: "09:00", timeEnd: "12:00" }) },
  ];
  return (
    <div className="grid gap-5">
      <StepCard title="When can recipients collect?" description="Recipients will only be offered slots that suit both of you. Add one or more periods.">
        {e("windows") && <Alert tone="danger">{e("windows")}</Alert>}
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-sand-200 p-3 hover:bg-sand-50">
          <input type="checkbox" className="mt-1 size-5 accent-brand-600" checked={p.flexible} onChange={(ev) => set({ flexible: ev.target.checked })} />
          <span><span className="font-semibold text-sand-900">I am flexible</span><span className="hint block">Recipients can propose any date and we will agree together.</span></span>
        </label>

        <div className="flex flex-wrap gap-2" aria-label="Quick suggestions">
          {presets.map((pr) => (
            <button key={pr.label} type="button" className="btn-secondary btn-sm" onClick={() => set({ windows: [...p.windows, pr.make()] })}>
              <Icon name="plus" className="size-4" /> {pr.label}
            </button>
          ))}
        </div>

        <ul className="grid gap-4">
          {p.windows.map((w, i) => (
            <li key={i} className="rounded-2xl border border-sand-200 bg-sand-50 p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-bold text-sand-900">Collection period {i + 1}</h3>
                <button type="button" className="btn-ghost btn-sm text-danger-700" onClick={() => set({ windows: p.windows.filter((_, k) => k !== i) })}>
                  <Icon name="trash" className="size-4" /> Remove
                </button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <WField label="From" htmlFor={`w${i}s`} required error={e(`windows.${i}.dateStart`)}>
                  <input id={`w${i}s`} type="date" min={env.today} className="field" value={w.dateStart} onChange={(ev) => setWindow(i, { dateStart: ev.target.value, dateEnd: w.dateEnd && w.dateEnd >= ev.target.value ? w.dateEnd : ev.target.value })} />
                </WField>
                <WField label="Until" htmlFor={`w${i}e`} required error={e(`windows.${i}.dateEnd`)}>
                  <input id={`w${i}e`} type="date" min={w.dateStart || env.today} className="field" value={w.dateEnd} onChange={(ev) => setWindow(i, { dateEnd: ev.target.value })} />
                </WField>
              </div>
              <fieldset className="mt-4">
                <legend className="label">On which days? <span className="font-normal text-sand-500">(none selected = every day)</span></legend>
                <div className="flex flex-wrap gap-2">
                  {WEEKDAYS.map((d) => {
                    const on = w.weekdays.includes(d.value);
                    return (
                      <button key={d.value} type="button" aria-pressed={on} aria-label={d.long}
                        onClick={() => setWindow(i, { weekdays: on ? w.weekdays.filter((x) => x !== d.value) : [...w.weekdays, d.value] })}
                        className={clsx("min-h-11 min-w-12 rounded-xl border px-3 text-sm font-semibold", on ? "border-brand-600 bg-brand-600 text-white" : "border-sand-300 bg-white text-sand-800 hover:bg-brand-50")}>
                        {d.short}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <WField label="From time" htmlFor={`w${i}ts`} error={e(`windows.${i}.timeStart`)} hint="Optional">
                  <input id={`w${i}ts`} type="time" className="field" value={w.timeStart} onChange={(ev) => setWindow(i, { timeStart: ev.target.value })} />
                </WField>
                <WField label="Until time" htmlFor={`w${i}te`} error={e(`windows.${i}.timeEnd`)} hint="Optional">
                  <input id={`w${i}te`} type="time" className="field" value={w.timeEnd} onChange={(ev) => setWindow(i, { timeEnd: ev.target.value })} />
                </WField>
              </div>
              <WField className="mt-4" label="Note" htmlFor={`w${i}n`} hint="Optional, for example “Ring the bell at the loading dock”.">
                <input id={`w${i}n`} className="field" value={w.note} maxLength={300} onChange={(ev) => setWindow(i, { note: ev.target.value })} />
              </WField>
            </li>
          ))}
        </ul>
        <button type="button" className="btn-secondary justify-self-start" onClick={() => set({ windows: [...p.windows, emptyWindow(env.today)] })}>
          <Icon name="plus-circle" className="size-5" /> Add a collection period
        </button>
      </StepCard>

      <StepCard title="Deadline" description="Optional. These are the same dates as in step 1.">
        <div className="grid gap-4 sm:grid-cols-2">
          <WField label="Available from" htmlFor="availableFrom6" error={e("availableFrom")}>
            <input id="availableFrom6" type="date" className="field" value={p.availableFrom} onChange={(ev) => set({ availableFrom: ev.target.value })} />
          </WField>
          <WField label="Must be collected before" htmlFor="deadline6" error={e("deadline")}>
            <input id="deadline6" type="date" min={env.today} className="field" value={p.deadline} onChange={(ev) => set({ deadline: ev.target.value })} />
          </WField>
        </div>
      </StepCard>
    </div>
  );
}
