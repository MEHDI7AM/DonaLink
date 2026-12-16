import Link from "next/link";
import { Icon } from "@/components/icons";
import { loadCategories, topLevel, type CategoryData } from "@/lib/categories";
import { CONDITION_INFO, CONDITIONS, FUNCTIONAL_INFO, FUNCTIONAL_STATUSES, RADII } from "@/lib/constants";
import { DEPARTMENTS, REGIONS } from "@/lib/geo-data";
import type { SearchFilters } from "@/lib/donations";

export const AVAILABILITY_LABEL: Record<string, string> = {
  now: "Available now", week: "This week", month: "This month", flexible: "Flexible dates",
};
export const SERVICE_FILTER_LABEL: Record<string, string> = {
  transport: "Transport offered", delivery: "Delivery to my premises", loading: "Loading help", free: "Free collection", other: "Other services",
};

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="border-t border-sand-200 pt-4">
      <legend className="mb-2 text-sm font-bold uppercase tracking-wide text-sand-600">{title}</legend>
      <div className="grid gap-3">{children}</div>
    </fieldset>
  );
}

function Lbl({ htmlFor, children }: { htmlFor: string; children: React.ReactNode }) {
  return <label htmlFor={htmlFor} className="mb-1 block text-sm font-semibold text-sand-800">{children}</label>;
}

/** All filters live in one plain GET form: it works without JavaScript and every search is a shareable URL. */
export async function FilterPanel({ f, hasOrgOrigin }: { f: SearchFilters; hasOrgOrigin: boolean }) {
  const cats: CategoryData = await loadCategories();
  const roots = topLevel(cats);
  return (
    <div className="grid gap-4">
      <div>
        <Lbl htmlFor="f-category">Category</Lbl>
        <select id="f-category" name="category" defaultValue={f.category} className="field pr-10">
          <option value="">All categories</option>
          {roots.map((r) => (
            <optgroup key={r.id} label={r.name}>
              <option value={r.id}>All in {r.name}</option>
              {(cats.children.get(r.id) ?? []).filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </optgroup>
          ))}
        </select>
      </div>

      <Group title="Condition">
        <div>
          <Lbl htmlFor="f-condition">At least this condition</Lbl>
          <select id="f-condition" name="condition" defaultValue={f.condition} className="field pr-10">
            <option value="">Any condition</option>
            {CONDITIONS.map((c) => <option key={c} value={c}>{CONDITION_INFO[c].label}</option>)}
          </select>
        </div>
        <div>
          <Lbl htmlFor="f-functional">Working order</Lbl>
          <select id="f-functional" name="functional" defaultValue={f.functional} className="field pr-10">
            <option value="">Any</option>
            <option value="working">Working (with or without minor defects)</option>
            {FUNCTIONAL_STATUSES.map((s) => <option key={s} value={s}>{FUNCTIONAL_INFO[s].label}</option>)}
          </select>
        </div>
      </Group>

      <Group title="Quantity">
        <div className="grid grid-cols-2 gap-3">
          <div><Lbl htmlFor="f-minQty">At least</Lbl><input id="f-minQty" name="minQty" type="number" min={0} inputMode="numeric" defaultValue={f.minQty ?? ""} className="field" /></div>
          <div><Lbl htmlFor="f-maxQty">At most</Lbl><input id="f-maxQty" name="maxQty" type="number" min={0} inputMode="numeric" defaultValue={f.maxQty ?? ""} className="field" /></div>
        </div>
      </Group>

      <Group title="Location">
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <div>
            <Lbl htmlFor="f-radius">Within</Lbl>
            <select id="f-radius" name="radius" defaultValue={f.radius ?? ""} className="field pr-10">
              <option value="">Any distance</option>
              {RADII.map((r) => <option key={r} value={r}>{r} km</option>)}
            </select>
          </div>
          <div>
            <Lbl htmlFor="f-from">of postal code</Lbl>
            <input id="f-from" name="from" inputMode="numeric" maxLength={5} placeholder={hasOrgOrigin ? "Mine" : "44000"} defaultValue={f.from} className="field" />
          </div>
        </div>
        {hasOrgOrigin && <p className="hint -mt-1">Distances are from your organization unless you enter another postal code.</p>}
        <div>
          <Lbl htmlFor="f-region">Region</Lbl>
          <select id="f-region" name="region" defaultValue={f.region} className="field pr-10">
            <option value="">Anywhere in France</option>
            {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
        <div>
          <Lbl htmlFor="f-department">Département</Lbl>
          <select id="f-department" name="department" defaultValue={f.department} className="field pr-10">
            <option value="">Any</option>
            {DEPARTMENTS.map((d) => <option key={d.code} value={d.code}>{d.code} · {d.name}</option>)}
          </select>
        </div>
        <div><Lbl htmlFor="f-city">Town or city</Lbl><input id="f-city" name="city" defaultValue={f.city} className="field" /></div>
      </Group>

      <Group title="When">
        <div>
          <Lbl htmlFor="f-availability">Availability</Lbl>
          <select id="f-availability" name="availability" defaultValue={f.availability} className="field pr-10">
            <option value="">Any time</option>
            {Object.entries(AVAILABILITY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div><Lbl htmlFor="f-before">Can be collected before</Lbl><input id="f-before" type="date" name="before" defaultValue={f.before} className="field" /></div>
      </Group>

      <Group title="Transport and services">
        {Object.entries(SERVICE_FILTER_LABEL).map(([v, l]) => (
          <label key={v} className="flex min-h-9 cursor-pointer items-center gap-3 text-sand-900">
            <input type="checkbox" name="services" value={v} defaultChecked={f.services.includes(v)} className="size-5 accent-brand-600" /> {l}
          </label>
        ))}
      </Group>

      <div className="sticky bottom-0 -mx-1 flex gap-2 bg-gradient-to-t from-sand-50 via-sand-50 to-transparent px-1 pb-1 pt-3">
        <button type="submit" className="btn-primary grow"><Icon name="search" className="size-5" /> Show results</button>
        <Link href={f.view !== "list" ? `/discover?view=${f.view}` : "/discover"} className="btn-ghost">Clear</Link>
      </div>
    </div>
  );
}
