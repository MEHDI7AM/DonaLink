/**
 * Read model for donations: marketplace search (filters, sorting, distance, matching) and map markers.
 *
 * Privacy rule enforced here: distance, radius and map queries ONLY use donations.public_lat/public_lng
 * (approximate for individuals) — never the exact coordinates.
 */
import { query } from "./db";
import { descendantIds, loadCategories, rootOf, type CategoryData } from "./categories";
import {
  CONDITION_INFO, CONDITIONS, FUNCTIONAL_STATUSES, SORTS, type Condition, type FunctionalStatus, type SortKey,
} from "./constants";
import { addDays, endOfMonth, endOfWeek, formatDateShort, todayISO } from "./dates";
import { departmentsOfRegion, REGIONS } from "./geo-data";
import { geocodeOffline, haversineSql, normalizeName } from "./geo";
import { matchDonation, type MatchContext, type MatchItem, type MatchResult } from "./matching";
import type { Window } from "./scheduling";
import type { Role, SessionUser } from "./auth/session";

export const PAGE_SIZE = 12;

export type Viewer = {
  userId: string | null;
  role: Role | null;
  orgId: string | null;
  orgKind: "donor" | "recipient" | null;
  lat: number | null;
  lng: number | null;
};

export function viewerFrom(user: SessionUser | null): Viewer {
  return {
    userId: user?.id ?? null,
    role: user?.role ?? null,
    orgId: user?.org?.id ?? null,
    orgKind: user?.org?.kind ?? null,
    lat: user?.org?.lat ?? null,
    lng: user?.org?.lng ?? null,
  };
}

// --------------------------------------------------------------------------- filters

export type SearchFilters = {
  q: string;
  category: string; // category id (descendants included)
  condition: Condition | ""; // minimum condition
  functional: FunctionalStatus | "working" | "";
  minQty: number | null;
  maxQty: number | null;
  city: string;
  postal: string;
  department: string;
  region: string;
  radius: number | null;
  from: string; // postal code used as origin for visitors / overrides
  availability: "now" | "week" | "month" | "flexible" | "";
  before: string;
  services: string[]; // transport | delivery | loading | free | other
  donor: string;
  sort: SortKey | "";
  page: number;
  view: "list" | "map" | "split";
  /** Internal (not read from the URL): restrict to these donation ids, e.g. for the "saved" page. */
  ids?: string[];
};

const SERVICE_FILTERS = ["transport", "delivery", "loading", "free", "other"] as const;

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const intOrNull = (v: string): number | null => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 && n < 1_000_000 ? n : null;
};

export function parseFilters(sp: SP): SearchFilters {
  const cond = first(sp.condition);
  const fn = first(sp.functional);
  const sort = first(sp.sort);
  const av = first(sp.availability);
  const view = first(sp.view);
  const services = (Array.isArray(sp.services) ? sp.services : sp.services ? [sp.services] : []).filter((s) => (SERVICE_FILTERS as readonly string[]).includes(s));
  const before = first(sp.before);
  return {
    q: first(sp.q).trim().slice(0, 100),
    category: /^[0-9a-f-]{36}$/i.test(first(sp.category)) ? first(sp.category) : "",
    condition: (CONDITIONS as readonly string[]).includes(cond) ? (cond as Condition) : "",
    functional: fn === "working" || (FUNCTIONAL_STATUSES as readonly string[]).includes(fn) ? (fn as SearchFilters["functional"]) : "",
    minQty: intOrNull(first(sp.minQty)),
    maxQty: intOrNull(first(sp.maxQty)),
    city: first(sp.city).trim().slice(0, 80),
    postal: /^\d{2,5}$/.test(first(sp.postal).trim()) ? first(sp.postal).trim() : "",
    department: /^(\d{2,3}|2A|2B)$/.test(first(sp.department)) ? first(sp.department) : "",
    region: REGIONS.includes(first(sp.region)) ? first(sp.region) : "",
    radius: intOrNull(first(sp.radius)) || null,
    from: /^\d{5}$/.test(first(sp.from).trim()) ? first(sp.from).trim() : "",
    availability: ["now", "week", "month", "flexible"].includes(av) ? (av as SearchFilters["availability"]) : "",
    before: /^\d{4}-\d{2}-\d{2}$/.test(before) ? before : "",
    services: [...new Set(services)],
    donor: /^[0-9a-f-]{36}$/i.test(first(sp.donor)) ? first(sp.donor) : "",
    sort: (SORTS as readonly string[]).includes(sort) ? (sort as SortKey) : "",
    page: Math.max(1, Math.min(500, Number.parseInt(first(sp.page), 10) || 1)),
    view: view === "map" || view === "split" ? view : "list",
  };
}

/** Number of "advanced" filters currently applied (for the "Filters (3)" badge). */
export function activeFilterCount(f: SearchFilters): number {
  return [f.category, f.condition, f.functional, f.minQty !== null ? "x" : "", f.maxQty !== null ? "x" : "", f.city, f.postal, f.department, f.region, f.radius ? "x" : "", f.availability, f.before, f.donor, f.services.length ? "x" : ""].filter(Boolean).length;
}

// --------------------------------------------------------------------------- types

export type DonationCardData = {
  id: string;
  title: string;
  publishedAt: Date | null;
  orgId: string;
  orgName: string;
  orgType: string;
  orgIsIndividual: boolean;
  orgVerified: boolean;
  city: string | null;
  postalCode: string | null;
  distanceKm: number | null;
  approximate: boolean;
  coverImageId: string | null;
  categoryNames: string[];
  rootIcon: string | null;
  itemCount: number;
  mainItemName: string;
  totalAvailable: number;
  singleUnit: string | null;
  bestCondition: Condition;
  worstCondition: Condition;
  services: string[];
  transportFee: string | null;
  flexible: boolean;
  urgent: boolean;
  earliest: string;
  deadline: string | null;
  isSaved: boolean;
  items: MatchItem[];
  windows: Window[];
  match: MatchResult | null;
};

type Row = {
  id: string; title: string; published_at: Date | null; org_id: string; org_name: string; org_type: string;
  org_verified: boolean; city: string | null; postal_code: string | null; services: string[]; transport_fee: string | null;
  flexible: boolean; urgent: boolean; collection_deadline: string | null; distance_km: number | null; cover_id: string | null;
  item_count: number; total_available: number; best_rank: number; worst_rank: number; earliest: string; is_saved: boolean;
  total: number;
  items: { id: string; name: string; category_id: string; unit: string; qty: number; condition: Condition; functional: FunctionalStatus }[];
};

const RANK_TO_CONDITION: Condition[] = ["new", "new", "excellent", "good", "fair", "needs_repair", "for_parts"];

// --------------------------------------------------------------------------- SQL builder

export function searchTextFor(parts: (string | null | undefined)[]): string {
  return normalizeName(parts.filter(Boolean).join(" ")).slice(0, 4000);
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (m) => `\\${m}`);
}

type Built = { params: unknown[]; where: string; distance: string; earliest: string; todayP: string; viewerOrg: () => string; hasOrigin: boolean };

async function build(f: SearchFilters, v: Viewer, cats: CategoryData, today: string): Promise<Built> {
  const params: unknown[] = [];
  const add = (val: unknown) => {
    params.push(val);
    return `$${params.length}`;
  };
  const todayP = add(today);
  // Postgres cannot infer the type of a parameter that no SQL text references, so parameters are
  // only added when they are used: the viewer-org parameter lazily, the origin only if known.
  let viewerOrgP: string | null = null;
  const viewerOrg = () => (viewerOrgP ??= add(v.orgId));

  // origin for distance: explicit ?from=postal, else the signed-in organisation's position
  let lat = v.lat;
  let lng = v.lng;
  if (f.from) {
    const g = geocodeOffline(f.from, null);
    if (g) {
      lat = g.lat;
      lng = g.lng;
    }
  }
  const hasOrigin = lat !== null && lng !== null;
  const latP = hasOrigin ? add(lat) : "";
  const lngP = hasOrigin ? add(lng) : "";
  const distance = hasOrigin ? haversineSql("d.public_lat", "d.public_lng", latP, lngP) : "NULL::float8";

  const earliest = `GREATEST(
      coalesce(d.available_from, ${todayP}::date),
      coalesce((SELECT min(GREATEST(a.date_start, ${todayP}::date)) FROM donation_availability a
                 WHERE a.donation_id = d.id AND a.date_end >= ${todayP}::date), ${todayP}::date))`;

  const where: string[] = [
    "d.status = 'active'",
    `(d.collection_deadline IS NULL OR d.collection_deadline >= ${todayP}::date)`,
    "agg.item_count > 0",
  ];

  // --- item-level filters (all must hold for the SAME item)
  const itemConds: string[] = [];
  if (f.category) itemConds.push(`i2.category_id = ANY(${add(descendantIds(cats, f.category))}::uuid[])`);
  if (f.condition) itemConds.push(`i2.condition_rank <= ${add(CONDITION_INFO[f.condition].rank)}`);
  if (f.functional === "working") itemConds.push("i2.functional_status IN ('fully_functional', 'minor_defects')");
  else if (f.functional) itemConds.push(`i2.functional_status = ${add(f.functional)}`);
  if (f.minQty !== null) itemConds.push(`i2.quantity_available >= ${add(f.minQty)}`);
  if (f.maxQty !== null) itemConds.push(`i2.quantity_available <= ${add(f.maxQty)}`);
  if (itemConds.length) {
    where.push(`EXISTS (SELECT 1 FROM donation_items i2 WHERE i2.donation_id = d.id AND i2.quantity_available > 0 AND ${itemConds.join(" AND ")})`);
  }

  // --- free text: every word must appear somewhere in the donation's searchable text
  for (const word of normalizeName(f.q).split(" ").filter(Boolean).slice(0, 6)) {
    where.push(`d.search_text ILIKE ${add(`%${escapeLike(word)}%`)}`);
  }

  // --- location
  if (f.city) where.push(`d.city ILIKE ${add(`%${escapeLike(f.city)}%`)}`);
  if (f.postal) where.push(`d.postal_code LIKE ${add(`${escapeLike(f.postal)}%`)}`);
  if (f.department) where.push(`d.department_code = ${add(f.department)}`);
  if (f.region) where.push(`d.department_code = ANY(${add(departmentsOfRegion(f.region))}::text[])`);
  if (f.radius && hasOrigin) {
    const dLat = f.radius / 111;
    const dLng = f.radius / (111 * Math.max(0.2, Math.cos(((lat as number) * Math.PI) / 180)));
    where.push(`d.public_lat BETWEEN ${add((lat as number) - dLat)} AND ${add((lat as number) + dLat)}`);
    where.push(`d.public_lng BETWEEN ${add((lng as number) - dLng)} AND ${add((lng as number) + dLng)}`);
    where.push(`${distance} <= ${add(f.radius)}`);
  }

  // --- availability
  if (f.availability === "now") where.push(`${earliest} <= ${todayP}::date`);
  else if (f.availability === "week") where.push(`${earliest} <= ${add(endOfWeek(today))}::date`);
  else if (f.availability === "month") where.push(`${earliest} <= ${add(endOfMonth(today))}::date`);
  else if (f.availability === "flexible") where.push("d.flexible");
  if (f.before) where.push(`${earliest} <= ${add(f.before)}::date`);

  // --- services
  for (const s of f.services) {
    if (s === "transport") where.push(`d.services && ARRAY['transport_by_donor','delivery_to_recipient']::text[]`);
    if (s === "delivery") where.push(`'delivery_to_recipient' = ANY(d.services)`);
    if (s === "loading") where.push(`'loading_assistance' = ANY(d.services)`);
    if (s === "free") where.push(`d.transport_fee = 'free' AND d.services && ARRAY['transport_by_donor','delivery_to_recipient']::text[]`);
    if (s === "other") where.push(`d.services && ARRAY['disassembly','packaging','flexible_collection','other']::text[]`);
  }
  if (f.donor) where.push(`d.org_id = ${add(f.donor)}`);
  if (f.ids) where.push(`d.id = ANY(${add(f.ids)}::uuid[])`);

  return { params, where: where.join("\n AND "), distance, earliest, todayP, viewerOrg, hasOrigin };
}

const FROM_SQL = `
  FROM donations d
  JOIN organizations o ON o.id = d.org_id AND o.deleted_at IS NULL
  JOIN LATERAL (
    SELECT count(*)::int AS item_count,
           coalesce(sum(i.quantity_available), 0)::int AS total_available,
           coalesce(min(i.condition_rank), 6) AS best_rank,
           coalesce(max(i.condition_rank), 6) AS worst_rank,
           coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'category_id', i.category_id, 'unit', i.unit,
                    'qty', i.quantity_available, 'condition', i.condition, 'functional', i.functional_status)
                    ORDER BY i.sort_order, i.created_at), '[]'::jsonb) AS items
      FROM donation_items i WHERE i.donation_id = d.id AND i.quantity_available > 0
  ) agg ON true`;

async function loadWindows(ids: string[]): Promise<Map<string, Window[]>> {
  const out = new Map<string, Window[]>();
  if (ids.length === 0) return out;
  const rows = await query<{ donation_id: string; date_start: string; date_end: string; weekdays: number[] | null; time_start: string | null; time_end: string | null }>(
    "SELECT donation_id, date_start, date_end, weekdays, time_start, time_end FROM donation_availability WHERE donation_id = ANY($1::uuid[]) ORDER BY date_start",
    [ids],
  );
  for (const r of rows) {
    out.set(r.donation_id, [...(out.get(r.donation_id) ?? []), { dateStart: r.date_start, dateEnd: r.date_end, weekdays: r.weekdays, timeStart: r.time_start, timeEnd: r.time_end }]);
  }
  return out;
}

function toCard(r: Row, windows: Window[], cats: CategoryData, ctx: MatchContext | null): DonationCardData {
  const names = new Map<string, string>();
  let rootIcon: string | null = null;
  const items: MatchItem[] = r.items.map((i) => {
    const c = cats.byId.get(i.category_id);
    const root = rootOf(cats, i.category_id);
    if (root) {
      names.set(root.id, root.name);
      rootIcon ??= root.icon;
    }
    return {
      id: i.id, name: i.name, categoryId: i.category_id, categoryName: c?.name ?? "", unit: i.unit, qtyAvailable: i.qty,
      condition: i.condition, functionalStatus: i.functional,
    };
  });
  const units = new Set(items.map((i) => i.unit));
  const card: DonationCardData = {
    id: r.id, title: r.title, publishedAt: r.published_at, orgId: r.org_id, orgName: r.org_name, orgType: r.org_type,
    orgIsIndividual: r.org_type === "individual", orgVerified: r.org_verified, city: r.city, postalCode: r.postal_code,
    distanceKm: r.distance_km, approximate: r.org_type === "individual", coverImageId: r.cover_id,
    categoryNames: [...names.values()], rootIcon, itemCount: r.item_count,
    mainItemName: items[0]?.name ?? r.title, totalAvailable: r.total_available, singleUnit: units.size === 1 ? [...units][0] : null,
    bestCondition: RANK_TO_CONDITION[r.best_rank] ?? "good", worstCondition: RANK_TO_CONDITION[r.worst_rank] ?? "good",
    services: r.services, transportFee: r.transport_fee, flexible: r.flexible, urgent: r.urgent, earliest: r.earliest,
    deadline: r.collection_deadline, isSaved: r.is_saved, items, windows, match: null,
  };
  if (ctx) {
    card.match = matchDonation(
      { items, distanceKm: r.distance_km, services: r.services, availability: { windows, flexible: r.flexible, availableFrom: null, deadline: r.collection_deadline } },
      ctx,
    );
  }
  return card;
}

export type SearchResult = { items: DonationCardData[]; total: number; page: number; pages: number; hasOrigin: boolean };

const ORDER: Record<Exclude<SortKey, "relevance">, string> = {
  closest: "distance_km ASC NULLS LAST, d.published_at DESC",
  quantity: "agg.total_available DESC, d.published_at DESC",
  recent: "d.published_at DESC NULLS LAST",
  condition: "agg.best_rank ASC, d.published_at DESC",
  availability: "earliest ASC, d.urgent DESC, d.published_at DESC",
};

export async function searchDonations(f: SearchFilters, v: Viewer, ctx: MatchContext | null = null): Promise<SearchResult> {
  const cats = await loadCategories();
  const today = todayISO();
  const b = await build(f, v, cats, today);
  const requested: SortKey = f.sort || (ctx ? "relevance" : "recent");
  const relevance = requested === "relevance" && !!ctx;
  const sort: Exclude<SortKey, "relevance"> = requested === "relevance" ? "recent" : requested;

  const select = `
    SELECT d.id, d.title, d.published_at, d.org_id, o.name AS org_name, o.type AS org_type,
           (o.verification_status = 'verified') AS org_verified, d.city, d.postal_code, d.services, d.transport_fee,
           d.flexible, d.urgent, d.collection_deadline, ${b.distance} AS distance_km,
           (SELECT pi.id FROM product_images pi WHERE pi.donation_id = d.id ORDER BY pi.is_cover DESC, pi.sort_order, pi.created_at LIMIT 1) AS cover_id,
           agg.item_count, agg.total_available, agg.best_rank, agg.worst_rank, agg.items,
           ${b.earliest} AS earliest,
           EXISTS (SELECT 1 FROM saved_donations s WHERE s.org_id = ${b.viewerOrg()}::uuid AND s.donation_id = d.id) AS is_saved,
           count(*) OVER()::int AS total
    ${FROM_SQL}
    WHERE ${b.where}`;

  let rows: Row[];
  let total: number;
  if (relevance) {
    rows = await query<Row>(`${select} ORDER BY d.published_at DESC NULLS LAST LIMIT 300`, b.params);
    total = rows[0]?.total ?? 0;
    const windows = await loadWindows(rows.map((r) => r.id));
    const cards = rows.map((r) => toCard(r, windows.get(r.id) ?? [], cats, ctx));
    cards.sort((a, z) => (z.match?.score ?? -1) - (a.match?.score ?? -1) || (z.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0));
    const pages = Math.max(1, Math.ceil(cards.length / PAGE_SIZE));
    const page = Math.min(f.page, pages);
    return { items: cards.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total, page, pages, hasOrigin: b.hasOrigin };
  }

  const limitP = b.params.length + 1;
  const offsetP = b.params.length + 2;
  rows = await query<Row>(`${select} ORDER BY ${ORDER[sort]} LIMIT $${limitP} OFFSET $${offsetP}`, [...b.params, PAGE_SIZE, (f.page - 1) * PAGE_SIZE]);
  total = rows[0]?.total ?? 0;
  if (rows.length === 0 && f.page > 1) {
    // asked for a page beyond the end: count separately so we can still show "N results"
    const cb = await build(f, v, cats, today);
    const count = await query<{ n: number }>(`SELECT count(*)::int AS n ${FROM_SQL} WHERE ${cb.where}`, cb.params);
    total = count[0]?.n ?? 0;
  }
  const windows = await loadWindows(rows.map((r) => r.id));
  const items = rows.map((r) => toCard(r, windows.get(r.id) ?? [], cats, ctx));
  return { items, total, page: f.page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)), hasOrigin: b.hasOrigin };
}

// --------------------------------------------------------------------------- map markers

export type MapMarker = {
  orgId: string;
  orgName: string;
  isIndividual: boolean;
  verified: boolean;
  lat: number;
  lng: number;
  city: string | null;
  count: number;
  categories: string[];
  distanceKm: number | null;
};

/** One marker per donor, positioned at their donations' PUBLIC location. Honours every search filter. */
export async function searchMarkers(f: SearchFilters, v: Viewer): Promise<MapMarker[]> {
  const cats = await loadCategories();
  const b = await build(f, v, cats, todayISO());
  const rows = await query<{
    org_id: string; org_name: string; org_type: string; verified: boolean; city: string | null; lat: number; lng: number;
    distance_km: number | null; items: Row["items"];
  }>(
    `SELECT d.org_id, o.name AS org_name, o.type AS org_type, (o.verification_status = 'verified') AS verified, d.city,
            d.public_lat AS lat, d.public_lng AS lng, ${b.distance} AS distance_km, agg.items
     ${FROM_SQL}
     WHERE ${b.where} AND d.public_lat IS NOT NULL AND d.public_lng IS NOT NULL
     ORDER BY d.published_at DESC NULLS LAST LIMIT 500`,
    b.params,
  );
  const byOrg = new Map<string, MapMarker & { cats: Map<string, number> }>();
  for (const r of rows) {
    let m = byOrg.get(r.org_id);
    if (!m) {
      m = {
        orgId: r.org_id, orgName: r.org_type === "individual" ? "Private individual" : r.org_name, isIndividual: r.org_type === "individual",
        verified: r.verified, lat: r.lat, lng: r.lng, city: r.city, count: 0, categories: [], distanceKm: r.distance_km, cats: new Map(),
      };
      byOrg.set(r.org_id, m);
    }
    m.count += 1;
    for (const i of r.items) {
      const root = rootOf(cats, i.category_id);
      if (root) m.cats.set(root.name, (m.cats.get(root.name) ?? 0) + 1);
    }
  }
  return [...byOrg.values()].map(({ cats: c, ...m }) => ({ ...m, categories: [...c.entries()].sort((a, z) => z[1] - a[1]).slice(0, 3).map(([n]) => n) }));
}

// --------------------------------------------------------------------------- helpers for pages

/** Compute the "available" label shown on cards. */
export function availabilityLabel(c: Pick<DonationCardData, "earliest" | "flexible" | "urgent" | "deadline">, today: string): { text: string; tone: "green" | "warn" | "sand" | "info" } {
  if (c.urgent) return { text: c.deadline ? `Urgent — before ${formatDateShort(c.deadline)}` : "Urgent", tone: "warn" };
  if (c.deadline && c.deadline <= addDays(today, 7)) return { text: `Collect before ${formatDateShort(c.deadline)}`, tone: "warn" };
  if (c.earliest <= today) return { text: c.flexible ? "Available now · flexible" : "Available now", tone: "green" };
  return { text: `From ${formatDateShort(c.earliest)}`, tone: "info" };
}
