import type { Metadata } from "next";
import Link from "next/link";
import { AutoSubmitSelect, FilterShell } from "@/components/discover/auto-submit";
import { DonationMap } from "@/components/discover/donation-map";
import { AVAILABILITY_LABEL, FilterPanel, SERVICE_FILTER_LABEL } from "@/components/discover/filter-panel";
import { DonationCard } from "@/components/donation-card";
import { Icon } from "@/components/icons";
import { EmptyState, Pagination } from "@/components/ui";
import { getSession } from "@/lib/auth/session";
import { loadCategories } from "@/lib/categories";
import { CONDITION_INFO, FUNCTIONAL_INFO, SORT_LABEL, SORTS, type FunctionalStatus } from "@/lib/constants";
import { todayISO } from "@/lib/dates";
import { discoverHref } from "@/lib/discover-url";
import { activeFilterCount, parseFilters, searchDonations, searchMarkers, viewerFrom, type SearchFilters } from "@/lib/donations";
import { DEPARTMENT_BY_CODE } from "@/lib/geo-data";
import { loadMatchContext } from "@/lib/matching-context";

export const metadata: Metadata = { title: "Find donations", description: "Search donated furniture, equipment and supplies near you." };

export default async function DiscoverPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getSession();
  const f = parseFilters(await searchParams);
  const viewer = viewerFrom(user);
  const isRecipient = user?.org?.kind === "recipient";
  const ctx = isRecipient && user?.org ? await loadMatchContext(user.org.id) : null;
  const cats = await loadCategories();
  const today = todayISO();

  const wantsMap = f.view === "map" || f.view === "split";
  const [result, markers] = await Promise.all([searchDonations(f, viewer, ctx), wantsMap ? searchMarkers(f, viewer) : Promise.resolve([])]);
  const origin = viewer.lat !== null && viewer.lng !== null && !f.from ? { lat: viewer.lat, lng: viewer.lng } : null;

  const chips = chipsFor(f, cats.byId.get(f.category)?.name);
  const sortOptions = SORTS.filter((s) => s !== "relevance" || ctx).map((s) => ({ value: s, label: SORT_LABEL[s] }));
  const sortValue = f.sort || (ctx ? "relevance" : "recent");
  const cards = (
    <ul className={`grid gap-5 ${f.view === "split" ? "sm:grid-cols-2" : "sm:grid-cols-2 xl:grid-cols-3"}`}>
      {result.items.map((c) => (
        <li key={c.id} className="contents"><DonationCard c={c} today={today} canSave={isRecipient} /></li>
      ))}
    </ul>
  );

  return (
    <div className="mx-auto max-w-[88rem] px-4 py-6 sm:px-6">
      <h1 className="text-2xl font-bold tracking-tight text-sand-900 sm:text-3xl">Find donations</h1>
      <p className="mb-5 mt-1 text-sand-600">Furniture, equipment and supplies that donors are giving away, near you.</p>

      <form id="discover-form" method="get" action="/discover" role="search" className="grid items-start gap-6 lg:grid-cols-[19rem_1fr]">
        <aside aria-label="Search and filters" className="grid gap-3 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:pr-2">
          <div className="relative">
            <label htmlFor="q" className="sr-only">Search donations</label>
            <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-sand-500" />
            <input id="q" name="q" type="search" defaultValue={f.q} placeholder="Chairs, hospital beds, computers…" className="field pl-12" />
          </div>
          <input type="hidden" name="view" value={f.view === "list" ? "" : f.view} disabled={f.view === "list"} />
          {f.donor && <input type="hidden" name="donor" value={f.donor} />}
          <FilterShell count={activeFilterCount(f)}>
            <FilterPanel f={f} hasOrgOrigin={!!origin} />
          </FilterShell>
        </aside>

        <section aria-label="Results" className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="font-semibold text-sand-900" aria-live="polite">
              {result.total === 0 ? "No donations found" : `${result.total} donation${result.total > 1 ? "s" : ""}`}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <AutoSubmitSelect name="sort" form="discover-form" label="Sort by" defaultValue={sortValue} options={sortOptions} className="w-auto min-w-52" />
              <div role="group" aria-label="View" className="flex overflow-hidden rounded-xl border border-sand-300 bg-white">
                {([["list", "list", "List"], ["split", "columns", "Split"], ["map", "map", "Map"]] as const).map(([v, icon, label]) => (
                  <Link key={v} href={discoverHref(f, { view: v, page: 1 })} aria-current={f.view === v ? "true" : undefined}
                    className={`inline-flex min-h-10 items-center gap-1.5 px-3 text-sm font-semibold ${f.view === v ? "bg-brand-600 text-white" : "text-sand-800 hover:bg-brand-50"} ${v === "split" ? "hidden lg:inline-flex" : ""}`}>
                    <Icon name={icon} className="size-4" /> {label}
                  </Link>
                ))}
              </div>
            </div>
          </div>

          {chips.length > 0 && (
            <ul className="mb-4 flex flex-wrap gap-2" aria-label="Active filters">
              {chips.map((c) => (
                <li key={c.label}>
                  <Link href={discoverHref(f, { ...c.remove, page: 1 })} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-brand-50 px-3 text-sm font-semibold text-brand-800 ring-1 ring-brand-200 hover:bg-brand-100" aria-label={`Remove filter: ${c.label}`}>
                    {c.label} <Icon name="x" className="size-3.5" />
                  </Link>
                </li>
              ))}
              <li><Link href="/discover" className="inline-flex min-h-9 items-center px-2 text-sm font-semibold text-sand-700 underline">Clear all</Link></li>
            </ul>
          )}

          {!result.hasOrigin && f.sort === "closest" && (
            <p className="mb-4 rounded-xl bg-info-50 p-3 text-sm text-info-800">Enter a postal code in the filters to sort by distance.</p>
          )}

          {result.total === 0 ? (
            <EmptyState icon="search" title="No donations match your search"
              action={<Link href="/discover" className="btn-secondary">Clear all filters</Link>}>
              Try fewer filters or a wider distance.{isRecipient ? " You can also add a need, and we will tell you as soon as a matching donation appears." : ""}
              {isRecipient && <> <Link href="/needs" className="font-semibold text-brand-700 underline">Manage my needs</Link></>}
            </EmptyState>
          ) : f.view === "map" ? (
            <>
              <DonationMap markers={markers} origin={origin} className="h-[70vh] min-h-96" />
              <p className="mt-2 text-sm text-sand-600">{markers.length} donor{markers.length === 1 ? "" : "s"} on the map. Private individuals are shown as an approximate area.</p>
            </>
          ) : f.view === "split" ? (
            <div className="grid gap-5 xl:grid-cols-[1fr_28rem]">
              <div>{cards}<div className="mt-6"><Pagination page={result.page} pages={result.pages} hrefFor={(p) => discoverHref(f, { page: p })} /></div></div>
              <div className="hidden xl:block"><div className="sticky top-4"><DonationMap markers={markers} origin={origin} className="h-[calc(100vh-2rem)]" /></div></div>
            </div>
          ) : (
            <>
              {cards}
              <div className="mt-6"><Pagination page={result.page} pages={result.pages} hrefFor={(p) => discoverHref(f, { page: p })} /></div>
            </>
          )}
        </section>
      </form>
    </div>
  );
}

type Chip = { label: string; remove: Partial<SearchFilters> };

function chipsFor(f: SearchFilters, categoryName: string | undefined): Chip[] {
  const c: Chip[] = [];
  if (f.q) c.push({ label: `“${f.q}”`, remove: { q: "" } });
  if (f.category) c.push({ label: categoryName ?? "Category", remove: { category: "" } });
  if (f.condition) c.push({ label: `Condition: ${CONDITION_INFO[f.condition].label} or better`, remove: { condition: "" } });
  if (f.functional) c.push({ label: f.functional === "working" ? "Working" : FUNCTIONAL_INFO[f.functional as FunctionalStatus].label, remove: { functional: "" } });
  if (f.minQty !== null) c.push({ label: `At least ${f.minQty}`, remove: { minQty: null } });
  if (f.maxQty !== null) c.push({ label: `At most ${f.maxQty}`, remove: { maxQty: null } });
  if (f.radius) c.push({ label: `Within ${f.radius} km${f.from ? ` of ${f.from}` : ""}`, remove: { radius: null, from: "" } });
  else if (f.from) c.push({ label: `From ${f.from}`, remove: { from: "" } });
  if (f.region) c.push({ label: f.region, remove: { region: "" } });
  if (f.department) c.push({ label: DEPARTMENT_BY_CODE.get(f.department)?.name ?? f.department, remove: { department: "" } });
  if (f.city) c.push({ label: f.city, remove: { city: "" } });
  if (f.postal) c.push({ label: `Postal ${f.postal}`, remove: { postal: "" } });
  if (f.availability) c.push({ label: AVAILABILITY_LABEL[f.availability], remove: { availability: "" } });
  if (f.before) c.push({ label: `Before ${f.before}`, remove: { before: "" } });
  for (const s of f.services) c.push({ label: SERVICE_FILTER_LABEL[s] ?? s, remove: { services: f.services.filter((x) => x !== s) } });
  if (f.donor) c.push({ label: "One donor only", remove: { donor: "" } });
  return c;
}
