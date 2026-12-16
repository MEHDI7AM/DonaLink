/**
 * Writing donations: create / update from the wizard payload, status changes, deletion.
 * Business rules enforced here AND by DB constraints:
 *  - rule 9: a donor can edit a listing, but never below what accepted requests already reserved;
 *  - images / items that are part of a request cannot be removed from under the recipient.
 */
import { randomUUID } from "node:crypto";
import { query, maybeOne, tx, pgCode, PG } from "./db";
import { loadCategories, rootOf, sanitizeAnswers } from "./categories";
import { todayISO } from "./dates";
import { departmentFromPostal } from "./geo";
import { geocode, publicCoordinates } from "./geocode";
import { searchTextFor } from "./donations";
import { storage } from "./storage";
import type { SessionOrg } from "./auth/session";
import type { DonationPayload } from "./donation-types";
import type { DonationStatus } from "./constants";

export class DonationError extends Error {
  constructor(message: string, readonly code: "not_found" | "locked" | "in_use" | "below_reserved" | "conflict" | "open_requests" | "expired" = "conflict") {
    super(message);
  }
}

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export type PersistResult = { donationId: string; status: DonationStatus; newlyPublished: boolean; deletedFileKeys: string[] };

async function moderationRequired(): Promise<boolean> {
  const row = await maybeOne<{ value: unknown }>("SELECT value FROM platform_settings WHERE key = 'require_moderation'");
  return row?.value === true;
}

export async function persistDonation(
  ctx: { userId: string; org: Pick<SessionOrg, "id" | "name" | "isIndividual"> },
  p: DonationPayload,
  opts: { publish: boolean },
): Promise<PersistResult> {
  const cats = await loadCategories();
  const today = todayISO();

  const existing = p.id
    ? await maybeOne<{ id: string; status: DonationStatus; address_line: string | null; postal_code: string | null; city: string | null; lat: number | null; lng: number | null }>(
        "SELECT id, status, address_line, postal_code, city, lat, lng FROM donations WHERE id = $1 AND org_id = $2",
        [p.id, ctx.org.id],
      )
    : null;
  if (p.id && !existing) throw new DonationError("This donation could not be found.", "not_found");
  if (existing && ["removed", "completed", "deleted"].includes(existing.status)) {
    throw new DonationError("This donation can no longer be edited.", "locked");
  }

  const addressLine = p.addressLine.trim();
  const addressChanged =
    !existing || (existing.address_line ?? "") !== addressLine || existing.postal_code !== p.postalCode.trim() || existing.city !== p.city.trim() || existing.lat === null;
  let lat = existing?.lat ?? null;
  let lng = existing?.lng ?? null;
  if (addressChanged) {
    const g = await geocode({ addressLine, postalCode: p.postalCode.trim(), city: p.city.trim() });
    lat = g?.lat ?? null;
    lng = g?.lng ?? null;
  }
  const moderation = opts.publish ? await moderationRequired() : false;

  const deletedFileKeys: string[] = [];
  let result!: PersistResult;

  try {
    await tx(async (c) => {
      let id = existing?.id;
      if (!id) {
        const r = await c.query<{ id: string }>("INSERT INTO donations (org_id, created_by, status) VALUES ($1, $2, 'draft') RETURNING id", [ctx.org.id, ctx.userId]);
        id = r.rows[0].id;
      } else {
        await c.query("SELECT 1 FROM donations WHERE id = $1 FOR UPDATE", [id]);
      }

      const pub = lat !== null && lng !== null ? publicCoordinates(lat, lng, ctx.org.isIndividual, id) : { lat: null, lng: null };
      const firstRoot = p.items[0] ? rootOf(cats, p.items[0].categoryId)?.id : null;
      const search = searchTextFor([
        p.title, p.description, p.city, ctx.org.isIndividual ? "" : ctx.org.name,
        ...p.items.flatMap((i) => [i.name, i.brandModel, i.color, cats.byId.get(i.categoryId)?.name, rootOf(cats, i.categoryId)?.name]),
      ]);

      await c.query(
        `UPDATE donations SET title = $2, description = $3, kind = $4, recurring_note = $5, category_id = $6, address_line = $7,
                postal_code = $8, city = $9, department_code = $10, lat = $11, lng = $12, public_lat = $13, public_lng = $14,
                available_from = $15, collection_deadline = $16, flexible = $17, urgent = $18, services = $19, transport_fee = $20,
                transport_area_km = $21, transport_area_text = $22, services_note = $23, search_text = $24
          WHERE id = $1`,
        [
          id, p.title.trim(), p.description.trim() || null, p.kind, p.kind === "recurring" ? p.recurringNote.trim() || null : null,
          p.categoryId ?? firstRoot ?? null, addressLine || null, p.postalCode.trim(), p.city.trim(), departmentFromPostal(p.postalCode),
          lat, lng, pub.lat, pub.lng, p.availableFrom || null, p.deadline || null, p.flexible, p.urgent, p.services,
          p.transportFee || null, p.transportAreaKm, p.transportAreaText.trim() || null, p.servicesNote.trim() || null, search,
        ],
      );

      // ---- items: upsert, then remove the ones the donor deleted
      const keepIds: string[] = [];
      for (const [i, it] of p.items.entries()) {
        const itemId = isUuid(it.id) ? it.id : randomUUID();
        keepIds.push(itemId);
        const { answers } = sanitizeAnswers(cats, it.categoryId, it.answers);
        const r = await c.query(
          `INSERT INTO donation_items (id, donation_id, category_id, name, quantity_total, unit, description, brand_model, dimensions, color,
                  purchase_year, condition, functional_status, comments, answers, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
           ON CONFLICT (id) DO UPDATE SET category_id = EXCLUDED.category_id, name = EXCLUDED.name, quantity_total = EXCLUDED.quantity_total,
                  unit = EXCLUDED.unit, description = EXCLUDED.description, brand_model = EXCLUDED.brand_model, dimensions = EXCLUDED.dimensions,
                  color = EXCLUDED.color, purchase_year = EXCLUDED.purchase_year, condition = EXCLUDED.condition,
                  functional_status = EXCLUDED.functional_status, comments = EXCLUDED.comments, answers = EXCLUDED.answers, sort_order = EXCLUDED.sort_order
           WHERE donation_items.donation_id = EXCLUDED.donation_id`,
          [
            itemId, id, it.categoryId, it.name.trim(), it.quantity, it.unit, it.description.trim() || null, it.brandModel.trim() || null,
            it.dimensions.trim() || null, it.color.trim() || null, it.purchaseYear, it.condition, it.functionalStatus,
            it.comments.trim() || null, JSON.stringify(answers), i,
          ],
        );
        if (r.rowCount === 0) throw new DonationError("A product could not be saved. Please reload the page and try again.", "conflict");
      }
      const removed = await c.query<{ id: string }>(
        "SELECT id FROM donation_items WHERE donation_id = $1 AND NOT (id = ANY($2::uuid[]))",
        [id, keepIds],
      );
      if (removed.rows.length > 0) {
        const removedIds = removed.rows.map((r) => r.id);
        const imgs = await c.query<{ storage_key: string; thumb_key: string }>("SELECT storage_key, thumb_key FROM product_images WHERE item_id = ANY($1::uuid[])", [removedIds]);
        deletedFileKeys.push(...imgs.rows.flatMap((r) => [r.storage_key, r.thumb_key]));
        await c.query("DELETE FROM donation_items WHERE id = ANY($1::uuid[])", [removedIds]);
      }

      // ---- availability windows
      await c.query("DELETE FROM donation_availability WHERE donation_id = $1", [id]);
      for (const w of p.windows) {
        await c.query(
          "INSERT INTO donation_availability (donation_id, date_start, date_end, weekdays, time_start, time_end, note) VALUES ($1,$2,$3,$4,$5,$6,$7)",
          [id, w.dateStart, w.dateEnd || w.dateStart, w.weekdays.length > 0 && w.weekdays.length < 7 ? w.weekdays : null, w.timeStart || null, w.timeEnd || null, w.note.trim() || null],
        );
      }

      // ---- status
      let status: DonationStatus = existing?.status ?? "draft";
      let newlyPublished = false;
      if (opts.publish) {
        if (status === "draft") {
          status = moderation ? "pending_review" : "active";
          newlyPublished = !moderation;
        } else if (status === "expired" && (!p.deadline || p.deadline >= today)) {
          status = "active";
          newlyPublished = true;
        }
      }
      await c.query(
        `UPDATE donations SET status = $2, published_at = CASE WHEN $2 IN ('active', 'pending_review') THEN coalesce(published_at, now()) ELSE published_at END WHERE id = $1`,
        [id, status],
      );
      result = { donationId: id, status, newlyPublished, deletedFileKeys };
    });
  } catch (err) {
    if (pgCode(err) === PG.checkViolation && String((err as { constraint?: string }).constraint).includes("reserved_within_total")) {
      throw new DonationError("You cannot offer fewer items than are already reserved for accepted requests. Raise the quantity or cancel the request first.", "below_reserved");
    }
    if (pgCode(err) === PG.foreignKeyViolation) {
      throw new DonationError("A product that recipients have already requested cannot be removed. Lower its quantity instead, or reject the request first.", "in_use");
    }
    throw err;
  }
  await Promise.all(deletedFileKeys.map((k) => storage.delete(k).catch(() => {})));
  return result;
}

// ---------------------------------------------------------------------------- status changes

async function ownDonation(orgId: string, id: string) {
  if (!isUuid(id)) throw new DonationError("This donation could not be found.", "not_found");
  const d = await maybeOne<{ id: string; status: DonationStatus; collection_deadline: string | null }>(
    "SELECT id, status, collection_deadline FROM donations WHERE id = $1 AND org_id = $2",
    [id, orgId],
  );
  if (!d) throw new DonationError("This donation could not be found.", "not_found");
  return d;
}

export async function pauseDonation(orgId: string, id: string): Promise<void> {
  const d = await ownDonation(orgId, id);
  if (d.status !== "active") throw new DonationError("Only an active donation can be deactivated.", "locked");
  await query("UPDATE donations SET status = 'paused' WHERE id = $1", [id]);
}

export async function resumeDonation(orgId: string, id: string): Promise<DonationStatus> {
  const d = await ownDonation(orgId, id);
  if (d.status !== "paused" && d.status !== "expired") throw new DonationError("This donation is not deactivated.", "locked");
  if (d.collection_deadline && d.collection_deadline < todayISO()) {
    throw new DonationError("The collection deadline has passed. Edit the donation and choose new dates first.", "expired");
  }
  const moderation = await moderationRequired();
  const status: DonationStatus = moderation ? "pending_review" : "active";
  await query("UPDATE donations SET status = $2 WHERE id = $1", [id, status]);
  return status;
}

/** Hard-delete when nothing depends on it, otherwise hide it ("deleted") so request history stays intact. */
export async function deleteDonation(orgId: string, id: string): Promise<{ hard: boolean }> {
  const d = await ownDonation(orgId, id);
  const [open] = await query<{ n: number }>("SELECT count(*)::int AS n FROM donation_requests WHERE donation_id = $1 AND status IN ('pending', 'accepted', 'negotiation', 'collection_scheduled')", [id]);
  if (open.n > 0) throw new DonationError("This donation has open requests. Answer or cancel them first.", "open_requests");
  const [any] = await query<{ n: number }>("SELECT count(*)::int AS n FROM donation_requests WHERE donation_id = $1", [id]);
  const imgs = await query<{ storage_key: string; thumb_key: string }>("SELECT storage_key, thumb_key FROM product_images WHERE donation_id = $1", [id]);
  if (any.n === 0) {
    await query("DELETE FROM donations WHERE id = $1", [id]);
  } else {
    await query("DELETE FROM product_images WHERE donation_id = $1", [id]);
    await query("UPDATE donations SET status = 'deleted' WHERE id = $1", [id]);
  }
  await Promise.all(imgs.flatMap((r) => [r.storage_key, r.thumb_key]).map((k) => storage.delete(k).catch(() => {})));
  void d;
  return { hard: any.n === 0 };
}
