import { maybeOne, query } from "./db";
import type { Condition, DonationStatus, FunctionalStatus, Service } from "./constants";
import type { DonationPayload, ItemPayload, WindowPayload, WizardImage } from "./donation-types";
import { listImages } from "./product-images";

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : "");

export type LoadedDonation = {
  payload: DonationPayload;
  status: DonationStatus;
  images: WizardImage[];
  /** item id → quantity already reserved by accepted requests (the wizard won't let it go below). */
  reservedByItem: Record<string, number>;
  requestCount: number;
};

/** Load one of the organisation's own donations in the shape the wizard edits. */
export async function loadDonationForEdit(orgId: string, id: string): Promise<LoadedDonation | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const d = await maybeOne<{
    id: string; title: string | null; description: string | null; kind: "one_time" | "recurring"; recurring_note: string | null; category_id: string | null;
    address_line: string | null; postal_code: string | null; city: string | null; available_from: string | null; collection_deadline: string | null;
    flexible: boolean; urgent: boolean; services: string[]; transport_fee: string | null; transport_area_km: number | null;
    transport_area_text: string | null; services_note: string | null; status: DonationStatus;
  }>(
    `SELECT id, title, description, kind, recurring_note, category_id, address_line, postal_code, city, available_from, collection_deadline,
            flexible, urgent, services, transport_fee, transport_area_km, transport_area_text, services_note, status
       FROM donations WHERE id = $1 AND org_id = $2 AND status <> 'deleted'`,
    [id, orgId],
  );
  if (!d) return null;

  const [items, windows, images, reqs] = await Promise.all([
    query<{
      id: string; category_id: string; name: string; quantity_total: number; quantity_reserved: number; unit: string; description: string | null;
      brand_model: string | null; dimensions: string | null; color: string | null; purchase_year: number | null; condition: Condition;
      functional_status: FunctionalStatus; comments: string | null; answers: Record<string, unknown> | null;
    }>("SELECT * FROM donation_items WHERE donation_id = $1 ORDER BY sort_order, created_at", [id]),
    query<{ date_start: string; date_end: string; weekdays: number[] | null; time_start: string | null; time_end: string | null; note: string | null }>(
      "SELECT date_start, date_end, weekdays, time_start, time_end, note FROM donation_availability WHERE donation_id = $1 ORDER BY date_start",
      [id],
    ),
    listImages(id),
    query<{ n: number }>("SELECT count(*)::int AS n FROM donation_requests WHERE donation_id = $1", [id]),
  ]);

  const payload: DonationPayload = {
    id: d.id,
    title: d.title ?? "",
    description: d.description ?? "",
    kind: d.kind,
    recurringNote: d.recurring_note ?? "",
    categoryId: d.category_id,
    addressLine: d.address_line ?? "",
    postalCode: d.postal_code ?? "",
    city: d.city ?? "",
    availableFrom: d.available_from ?? "",
    deadline: d.collection_deadline ?? "",
    flexible: d.flexible,
    urgent: d.urgent,
    items: items.map<ItemPayload>((i) => ({
      id: i.id, categoryId: i.category_id, name: i.name, quantity: i.quantity_total, unit: i.unit, description: i.description ?? "",
      brandModel: i.brand_model ?? "", dimensions: i.dimensions ?? "", color: i.color ?? "", purchaseYear: i.purchase_year, condition: i.condition,
      functionalStatus: i.functional_status, comments: i.comments ?? "", answers: i.answers ?? {},
    })),
    services: d.services as Service[],
    transportFee: (d.transport_fee ?? "") as DonationPayload["transportFee"],
    transportAreaKm: d.transport_area_km,
    transportAreaText: d.transport_area_text ?? "",
    servicesNote: d.services_note ?? "",
    windows: windows.map<WindowPayload>((w) => ({
      dateStart: w.date_start, dateEnd: w.date_end, weekdays: w.weekdays ?? [], timeStart: hhmm(w.time_start), timeEnd: hhmm(w.time_end), note: w.note ?? "",
    })),
  };
  return {
    payload,
    status: d.status,
    images,
    reservedByItem: Object.fromEntries(items.filter((i) => i.quantity_reserved > 0).map((i) => [i.id, i.quantity_reserved])),
    requestCount: reqs[0]?.n ?? 0,
  };
}
