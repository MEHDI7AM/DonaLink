/**
 * "Tell me when something I need becomes available": when a donation is published, run the
 * transparent matching rules against every recipient that has active needs, and notify those
 * for whom it is a good or excellent match.
 */
import { query } from "./db";
import { loadCategories } from "./categories";
import type { Condition, FunctionalStatus } from "./constants";
import { todayISO } from "./dates";
import { haversineKm } from "./geo";
import { MATCH_LABEL, matchDonation, worthNotifying, type MatchItem } from "./matching";
import { loadMatchContext } from "./matching-context";
import { notifyOrg } from "./notifications";
import type { Window } from "./scheduling";

export async function notifyMatchingRecipients(donationId: string): Promise<number> {
  const today = todayISO();
  const [d] = await query<{
    id: string; title: string; org_id: string; city: string | null; public_lat: number | null; public_lng: number | null;
    services: string[]; flexible: boolean; available_from: string | null; collection_deadline: string | null; status: string;
  }>(
    `SELECT id, title, org_id, city, public_lat, public_lng, services, flexible, available_from, collection_deadline, status
       FROM donations WHERE id = $1`,
    [donationId],
  );
  if (!d || d.status !== "active") return 0;

  const cats = await loadCategories();
  const items = (
    await query<{ id: string; name: string; category_id: string; unit: string; quantity_available: number; condition: Condition; functional_status: FunctionalStatus }>(
      "SELECT id, name, category_id, unit, quantity_available, condition, functional_status FROM donation_items WHERE donation_id = $1 AND quantity_available > 0 ORDER BY sort_order",
      [donationId],
    )
  ).map<MatchItem>((i) => ({
    id: i.id, name: i.name, categoryId: i.category_id, categoryName: cats.byId.get(i.category_id)?.name ?? "", unit: i.unit,
    qtyAvailable: i.quantity_available, condition: i.condition, functionalStatus: i.functional_status,
  }));
  if (items.length === 0) return 0;

  const windows: Window[] = (
    await query<{ date_start: string; date_end: string; weekdays: number[] | null; time_start: string | null; time_end: string | null }>(
      "SELECT date_start, date_end, weekdays, time_start, time_end FROM donation_availability WHERE donation_id = $1",
      [donationId],
    )
  ).map((w) => ({ dateStart: w.date_start, dateEnd: w.date_end, weekdays: w.weekdays, timeStart: w.time_start, timeEnd: w.time_end }));

  const recipients = await query<{ id: string; lat: number | null; lng: number | null }>(
    `SELECT DISTINCT o.id, o.lat, o.lng FROM organizations o JOIN organization_needs n ON n.org_id = o.id
      WHERE o.kind = 'recipient' AND o.deleted_at IS NULL AND n.status = 'active' AND (n.deadline IS NULL OR n.deadline >= $1::date)
      LIMIT 1000`,
    [today],
  );

  let notified = 0;
  for (const r of recipients) {
    if (r.id === d.org_id) continue;
    const ctx = await loadMatchContext(r.id);
    const distanceKm = r.lat !== null && r.lng !== null && d.public_lat !== null && d.public_lng !== null ? haversineKm(r.lat, r.lng, d.public_lat, d.public_lng) : null;
    const m = matchDonation(
      { items, distanceKm, services: d.services, availability: { windows, flexible: d.flexible, availableFrom: d.available_from, deadline: d.collection_deadline } },
      ctx,
    );
    if (!worthNotifying(m)) continue;
    await notifyOrg(r.id, {
      type: "donation_match",
      title: `New donation for your need “${m.needTitle}”`,
      body: `${d.title}${d.city ? ` — ${d.city}` : ""} · ${MATCH_LABEL[m.level]}`,
      link: `/donation/${d.id}`,
      data: { donationId: d.id, needId: m.needId, level: m.level },
    });
    notified++;
  }
  return notified;
}
