import { NeedCard } from "@/components/need-card";
import { Input, Select } from "@/components/controls";
import { EmptyState, PageHeader, Pagination } from "@/components/ui";
import type { SessionOrg, SessionUser } from "@/lib/auth/session";
import { loadCategories, topLevel } from "@/lib/categories";
import { listPublicNeeds } from "@/lib/needs-read";

const DISTANCES = [
  { value: "", label: "Any distance" },
  { value: "25", label: "Within 25 km" },
  { value: "50", label: "Within 50 km" },
  { value: "100", label: "Within 100 km" },
];

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** What recipients are looking for, for donors who want to offer matching products. */
export async function DonorNeedsView({ user, searchParams }: { user: SessionUser & { org: SessionOrg }; searchParams: Record<string, string | string[] | undefined> }) {
  const q = first(searchParams.q).trim().slice(0, 100);
  const categoryId = first(searchParams.category);
  const km = Number.parseInt(first(searchParams.km), 10);
  const maxKm = [25, 50, 100].includes(km) ? km : null;
  const page = Math.max(1, Number.parseInt(first(searchParams.page), 10) || 1);
  const hasOrigin = user.org.lat !== null && user.org.lng !== null;

  const cats = await loadCategories();
  const result = await listPublicNeeds({ q, categoryId, maxKm, page }, { lat: user.org.lat, lng: user.org.lng });
  const catOptions = topLevel(cats).flatMap((r) => [
    { value: r.id, label: `${r.name} (all)` },
    ...(cats.children.get(r.id) ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: `${r.name} › ${c.name}` })),
  ]);

  const hrefFor = (p: number) => {
    const u = new URLSearchParams();
    if (q) u.set("q", q);
    if (categoryId) u.set("category", categoryId);
    if (maxKm) u.set("km", String(maxKm));
    if (p > 1) u.set("page", String(p));
    const qs = u.toString();
    return qs ? `/needs?${qs}` : "/needs";
  };
  const filtered = !!(q || categoryId || maxKm);

  return (
    <>
      <PageHeader title="What recipients need" subtitle="Organizations tell us what they are looking for. If you have something that fits, offer it in a few clicks." />
      <form method="get" action="/needs" role="search" className="card mb-6 grid items-end gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_16rem_11rem_auto]">
        <div>
          <label className="label" htmlFor="q">Search</label>
          <Input id="q" name="q" type="search" defaultValue={q} placeholder="Chairs, beds, computers…" maxLength={100} />
        </div>
        <div>
          <label className="label" htmlFor="category">Category</label>
          <Select name="category" options={catOptions} placeholder="All categories" defaultValue={categoryId} />
        </div>
        <div>
          <label className="label" htmlFor="km">Distance</label>
          <Select name="km" options={DISTANCES.slice(1)} placeholder="Any distance" defaultValue={maxKm ? String(maxKm) : ""} disabled={!hasOrigin} />
        </div>
        <button className="btn-primary" type="submit">Search</button>
        {!hasOrigin && <p className="hint sm:col-span-2 lg:col-span-4">Add your address in your organization profile to sort by distance and filter by km.</p>}
      </form>

      {result.rows.length === 0 ? (
        <EmptyState icon="list-checks" title={filtered ? "No needs match your search" : "No open needs right now"}>
          {filtered ? "Try another category or a wider distance." : "When recipients add what they are looking for, it will appear here."}
        </EmptyState>
      ) : (
        <>
          <p className="mb-3 text-sm text-sand-600" aria-live="polite">{result.total} open {result.total === 1 ? "need" : "needs"}{hasOrigin ? ", nearest first" : ""}</p>
          <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {result.rows.map((n) => <li key={n.id} className="contents"><NeedCard n={n} /></li>)}
          </ul>
          <Pagination page={result.page} pages={result.pages} hrefFor={hrefFor} />
        </>
      )}
    </>
  );
}
