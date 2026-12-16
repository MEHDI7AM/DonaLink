import { query, maybeOne } from "./db";
import { ancestorsMap, describeAnswers, loadCategories } from "./categories";
import type { Condition, DonationStatus, FunctionalStatus } from "./constants";
import { haversineKm } from "./geo";
import type { Viewer } from "./donations";
import type { Window } from "./scheduling";

const PUBLIC_STATUSES: DonationStatus[] = ["active", "paused", "completed", "expired"];

export type DetailItem = {
  id: string; name: string; categoryId: string; categoryPath: string; unit: string; total: number; reserved: number; available: number;
  condition: Condition; functionalStatus: FunctionalStatus; description: string | null; brandModel: string | null; dimensions: string | null;
  color: string | null; purchaseYear: number | null; comments: string | null; details: { label: string; value: string }[];
};

export type DonationDetail = {
  id: string; title: string; description: string | null; kind: "one_time" | "recurring"; recurringNote: string | null; status: DonationStatus;
  publishedAt: Date | null; city: string | null; postalCode: string | null; departmentCode: string | null; addressLine: string | null;
  publicLat: number | null; publicLng: number | null; approximate: boolean; distanceKm: number | null;
  services: string[]; transportFee: string | null; transportAreaKm: number | null; transportAreaText: string | null; servicesNote: string | null;
  flexible: boolean; urgent: boolean; availableFrom: string | null; deadline: string | null;
  org: { id: string; name: string; type: string; isIndividual: boolean; verified: boolean; description: string | null };
  isOwner: boolean; canSeeAddress: boolean;
  items: DetailItem[]; images: { id: string; itemId: string | null; isCover: boolean }[]; windows: Window[];
  /** The viewing organisation's open request for this donation, if any. */
  myRequest: { id: string; status: string } | null;
  isSaved: boolean;
  requestCount: number;
};

export async function loadDonationDetail(id: string, v: Viewer): Promise<DonationDetail | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const d = await maybeOne<{
    id: string; org_id: string; title: string; description: string | null; kind: "one_time" | "recurring"; recurring_note: string | null; status: DonationStatus;
    published_at: Date | null; city: string | null; postal_code: string | null; department_code: string | null; address_line: string | null;
    public_lat: number | null; public_lng: number | null; services: string[]; transport_fee: string | null; transport_area_km: number | null;
    transport_area_text: string | null; services_note: string | null; flexible: boolean; urgent: boolean; available_from: string | null;
    collection_deadline: string | null; org_name: string; org_type: string; org_is_individual: boolean; org_verified: boolean; org_description: string | null;
  }>(
    `SELECT d.id, d.org_id, d.title, d.description, d.kind, d.recurring_note, d.status, d.published_at, d.city, d.postal_code, d.department_code,
            d.address_line, d.public_lat, d.public_lng, d.services, d.transport_fee, d.transport_area_km, d.transport_area_text, d.services_note,
            d.flexible, d.urgent, d.available_from, d.collection_deadline,
            o.name AS org_name, o.type AS org_type, o.is_individual AS org_is_individual, (o.verification_status = 'verified') AS org_verified, o.description AS org_description
       FROM donations d JOIN organizations o ON o.id = d.org_id WHERE d.id = $1 AND d.status <> 'deleted'`,
    [id],
  );
  if (!d) return null;
  const isOwner = !!v.orgId && v.orgId === d.org_id;
  const isAdmin = v.role === "admin";
  if (!PUBLIC_STATUSES.includes(d.status) && !isOwner && !isAdmin) return null;

  const cats = await loadCategories();
  const chains = ancestorsMap(cats);
  const pathOf = (cid: string) => [...(chains.get(cid) ?? [cid])].reverse().map((x) => cats.byId.get(x)?.name ?? "").filter(Boolean).join(" › ");

  const [items, images, windows, mine, saved, reqCount] = await Promise.all([
    query<{
      id: string; name: string; category_id: string; unit: string; quantity_total: number; quantity_reserved: number; quantity_available: number;
      condition: Condition; functional_status: FunctionalStatus; description: string | null; brand_model: string | null; dimensions: string | null;
      color: string | null; purchase_year: number | null; comments: string | null; answers: Record<string, unknown> | null;
    }>("SELECT * FROM donation_items WHERE donation_id = $1 ORDER BY sort_order, created_at", [id]),
    query<{ id: string; item_id: string | null; is_cover: boolean }>("SELECT id, item_id, is_cover FROM product_images WHERE donation_id = $1 ORDER BY is_cover DESC, sort_order, created_at", [id]),
    query<{ date_start: string; date_end: string; weekdays: number[] | null; time_start: string | null; time_end: string | null }>(
      "SELECT date_start, date_end, weekdays, time_start, time_end FROM donation_availability WHERE donation_id = $1 ORDER BY date_start", [id]),
    v.orgId && !isOwner
      ? query<{ id: string; status: string }>(
          "SELECT id, status FROM donation_requests WHERE donation_id = $1 AND recipient_org_id = $2 ORDER BY (status IN ('pending','accepted','negotiation','collection_scheduled')) DESC, created_at DESC LIMIT 1",
          [id, v.orgId])
      : Promise.resolve([]),
    v.orgId ? query("SELECT 1 FROM saved_donations WHERE org_id = $1 AND donation_id = $2", [v.orgId, id]) : Promise.resolve([]),
    isOwner ? query<{ n: number }>("SELECT count(*)::int AS n FROM donation_requests WHERE donation_id = $1", [id]) : Promise.resolve([{ n: 0 }]),
  ]);

  const myRequest = mine[0] ?? null;
  // The exact address is only shared with the owner and with an organisation whose request was accepted.
  const canSeeAddress = isOwner || isAdmin || (!!myRequest && ["accepted", "collection_scheduled", "completed"].includes(myRequest.status));
  const distanceKm = v.lat !== null && v.lng !== null && d.public_lat !== null && d.public_lng !== null ? haversineKm(v.lat, v.lng, d.public_lat, d.public_lng) : null;

  return {
    id: d.id, title: d.title, description: d.description, kind: d.kind, recurringNote: d.recurring_note, status: d.status, publishedAt: d.published_at,
    city: d.city, postalCode: d.postal_code, departmentCode: d.department_code,
    addressLine: canSeeAddress ? d.address_line : null,
    publicLat: d.public_lat, publicLng: d.public_lng, approximate: d.org_is_individual, distanceKm,
    services: d.services, transportFee: d.transport_fee, transportAreaKm: d.transport_area_km, transportAreaText: d.transport_area_text, servicesNote: d.services_note,
    flexible: d.flexible, urgent: d.urgent, availableFrom: d.available_from, deadline: d.collection_deadline,
    org: { id: d.org_id, name: d.org_is_individual && !isOwner && !isAdmin ? "Private individual" : d.org_name, type: d.org_type, isIndividual: d.org_is_individual, verified: d.org_verified, description: d.org_is_individual ? null : d.org_description },
    isOwner, canSeeAddress,
    items: items.map((i) => ({
      id: i.id, name: i.name, categoryId: i.category_id, categoryPath: pathOf(i.category_id), unit: i.unit, total: i.quantity_total, reserved: i.quantity_reserved,
      available: i.quantity_available, condition: i.condition, functionalStatus: i.functional_status, description: i.description, brandModel: i.brand_model,
      dimensions: i.dimensions, color: i.color, purchaseYear: i.purchase_year, comments: i.comments, details: describeAnswers(cats, i.category_id, i.answers),
    })),
    images: images.map((i) => ({ id: i.id, itemId: i.item_id, isCover: i.is_cover })),
    windows: windows.map((w) => ({ dateStart: w.date_start, dateEnd: w.date_end, weekdays: w.weekdays, timeStart: w.time_start, timeEnd: w.time_end })),
    myRequest, isSaved: saved.length > 0, requestCount: reqCount[0]?.n ?? 0,
  };
}
