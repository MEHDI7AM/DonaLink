import { Icon } from "../icons";

type Option = { value: string; label: string };

/** Plain GET form: filters live in the URL, so they survive reloads and can be shared. */
export function AdminFilters({
  q, searchLabel = "Search", selects = [], resetHref,
}: {
  q?: string;
  searchLabel?: string;
  selects?: { name: string; label: string; value?: string; options: Option[] }[];
  resetHref: string;
}) {
  const active = !!q || selects.some((s) => !!s.value);
  return (
    <form method="get" role="search" className="card mb-5 flex flex-wrap items-end gap-3 p-4">
      {q !== undefined && (
        <div className="min-w-56 flex-1">
          <label className="label" htmlFor="q">{searchLabel}</label>
          <input id="q" name="q" type="search" defaultValue={q} className="field" maxLength={80} />
        </div>
      )}
      {selects.map((s) => (
        <div key={s.name}>
          <label className="label" htmlFor={s.name}>{s.label}</label>
          <select id={s.name} name={s.name} defaultValue={s.value ?? ""} className="field min-w-40 pr-10">
            <option value="">All</option>
            {s.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      ))}
      <button type="submit" className="btn-secondary"><Icon name="search" className="size-4" /> Apply</button>
      {active && <a href={resetHref} className="btn-ghost">Clear</a>}
    </form>
  );
}

export function pageHref(base: string, sp: Record<string, string | undefined>, page: number): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (v && k !== "page") p.set(k, v);
  if (page > 1) p.set("page", String(page));
  const qs = p.toString();
  return qs ? `${base}?${qs}` : base;
}

export const pageNum = (v: string | undefined) => Math.max(1, Math.min(10_000, Number.parseInt(v ?? "1", 10) || 1));
