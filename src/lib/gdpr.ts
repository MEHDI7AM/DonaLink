/**
 * GDPR tooling: data export (right of access / portability) and account erasure (right to erasure).
 *
 * Erasure design:
 *  - personal data is removed or anonymised (name, e-mail, phone, address, coordinates, free text, photos, message bodies);
 *  - rows other people rely on for THEIR history (requests, conversations) are kept, but no longer point to a person;
 *  - it is refused while accepted / scheduled requests exist, so nobody is left waiting for a donor who vanished.
 */
import { randomBytes } from "node:crypto";
import { query, tx } from "./db";
import { storage } from "./storage";

export async function exportUserData(userId: string): Promise<Record<string, unknown>> {
  const [user] = await query("SELECT id, email, full_name, role, status, created_at, last_login_at FROM users WHERE id = $1", [userId]);
  const [member] = await query<{ org_id: string }>("SELECT org_id FROM organization_members WHERE user_id = $1", [userId]);
  const orgId = member?.org_id ?? null;
  const out: Record<string, unknown> = { exportedAt: new Date().toISOString(), user };
  if (orgId) {
    out.organization = (await query("SELECT * FROM organizations WHERE id = $1", [orgId]))[0];
    out.donorProfile = (await query("SELECT * FROM donor_profiles WHERE org_id = $1", [orgId]))[0] ?? null;
    out.recipientProfile = (await query("SELECT * FROM recipient_profiles WHERE org_id = $1", [orgId]))[0] ?? null;
    out.availability = await query("SELECT * FROM organization_availability WHERE org_id = $1", [orgId]);
    out.needs = await query("SELECT * FROM organization_needs WHERE org_id = $1", [orgId]);
    out.savedDonations = await query("SELECT donation_id, created_at FROM saved_donations WHERE org_id = $1", [orgId]);
    out.donations = await query(
      `SELECT d.*, (SELECT coalesce(jsonb_agg(to_jsonb(i)), '[]'::jsonb) FROM donation_items i WHERE i.donation_id = d.id) AS items,
              (SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) FROM donation_availability a WHERE a.donation_id = d.id) AS availability
         FROM donations d WHERE d.org_id = $1`,
      [orgId],
    );
    out.requests = await query(
      `SELECT r.*, (SELECT coalesce(jsonb_agg(to_jsonb(ri)), '[]'::jsonb) FROM donation_request_items ri WHERE ri.request_id = r.id) AS items
         FROM donation_requests r JOIN donations d ON d.id = r.donation_id
        WHERE r.recipient_org_id = $1 OR d.org_id = $1`,
      [orgId],
    );
    out.appointments = await query(
      `SELECT a.* FROM collection_appointments a JOIN donation_requests r ON r.id = a.request_id JOIN donations d ON d.id = r.donation_id
        WHERE r.recipient_org_id = $1 OR d.org_id = $1`,
      [orgId],
    );
    out.messages = await query("SELECT id, conversation_id, kind, body, created_at FROM messages WHERE sender_org_id = $1 ORDER BY created_at", [orgId]);
  }
  out.notifications = await query("SELECT type, title, body, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at", [userId]);
  out.notificationPreferences = await query("SELECT type, in_app, email FROM notification_preferences WHERE user_id = $1", [userId]);
  return out;
}

export type EraseResult = { ok: true } | { ok: false; reason: string };

export async function eraseAccount(userId: string): Promise<EraseResult> {
  const [u] = await query<{ role: string }>("SELECT role FROM users WHERE id = $1 AND status <> 'deleted'", [userId]);
  if (!u) return { ok: false, reason: "This account no longer exists." };
  if (u.role === "admin") return { ok: false, reason: "Administrator accounts cannot be deleted here." };

  const [member] = await query<{ org_id: string; members: number }>(
    "SELECT m.org_id, (SELECT count(*)::int FROM organization_members x WHERE x.org_id = m.org_id) AS members FROM organization_members m WHERE m.user_id = $1",
    [userId],
  );
  const orgId = member?.org_id ?? null;
  const soleMember = !member || member.members <= 1;

  if (orgId && soleMember) {
    const [blocking] = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM donation_requests r JOIN donations d ON d.id = r.donation_id
        WHERE r.status IN ('accepted', 'collection_scheduled') AND (r.recipient_org_id = $1 OR d.org_id = $1)`,
      [orgId],
    );
    if (blocking.n > 0) {
      return { ok: false, reason: "You still have accepted requests or scheduled collections. Please complete or cancel them first, so the other party is not left waiting." };
    }
  }

  let keys: string[] = [];
  await tx(async (c) => {
    if (orgId && soleMember) {
      // close everything still open
      await c.query(
        `UPDATE donation_requests r SET status = 'cancelled', cancel_reason = 'The account was deleted', cancelled_by_org_id = $1
           FROM donations d WHERE d.id = r.donation_id AND r.status IN ('pending', 'negotiation') AND (r.recipient_org_id = $1 OR d.org_id = $1)`,
        [orgId],
      );
      // photos: remove rows, remember files to delete after commit
      const imgs = await c.query<{ storage_key: string; thumb_key: string }>(
        "SELECT storage_key, thumb_key FROM product_images WHERE donation_id IN (SELECT id FROM donations WHERE org_id = $1)",
        [orgId],
      );
      keys = imgs.rows.flatMap((r) => [r.storage_key, r.thumb_key]);
      await c.query("DELETE FROM product_images WHERE donation_id IN (SELECT id FROM donations WHERE org_id = $1)", [orgId]);
      // donations: off the market, stripped of personal / free-text data (rows stay for the other party's history)
      await c.query(
        `UPDATE donations SET status = 'removed', title = 'Deleted donation', description = NULL, address_line = NULL, lat = NULL, lng = NULL,
                public_lat = NULL, public_lng = NULL, recurring_note = NULL, services_note = NULL, transport_area_text = NULL, search_text = '', created_by = NULL
          WHERE org_id = $1`,
        [orgId],
      );
      await c.query("UPDATE donation_items SET description = NULL, comments = NULL, answers = '{}'::jsonb WHERE donation_id IN (SELECT id FROM donations WHERE org_id = $1)", [orgId]);
      await c.query("DELETE FROM organization_needs WHERE org_id = $1", [orgId]);
      await c.query("DELETE FROM organization_availability WHERE org_id = $1", [orgId]);
      await c.query("DELETE FROM saved_donations WHERE org_id = $1", [orgId]);
      await c.query("UPDATE donor_profiles SET details = '{}'::jsonb, typical_items = NULL WHERE org_id = $1", [orgId]);
      await c.query("UPDATE recipient_profiles SET activities = NULL, beneficiaries = NULL, collection_notes = NULL, preferred_category_ids = '{}' WHERE org_id = $1", [orgId]);
      await c.query(
        `UPDATE organizations SET name = 'Deleted organization', contact_name = NULL, email = NULL, phone = NULL, website = NULL,
                address_line = NULL, postal_code = NULL, city = NULL, department_code = NULL, lat = NULL, lng = NULL,
                description = NULL, registration_number = NULL, verification_status = 'unverified', deleted_at = now()
          WHERE id = $1`,
        [orgId],
      );
    }
    // messages: the words of the person are erased, the thread remains for the counterpart
    await c.query("UPDATE messages SET body = '[message deleted]', sender_user_id = NULL WHERE sender_user_id = $1", [userId]);
    await c.query("DELETE FROM organization_members WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM sessions WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM notifications WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM notification_preferences WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM password_resets WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM email_outbox WHERE user_id = $1", [userId]);
    await c.query(
      `UPDATE users SET email = $2, full_name = 'Deleted user', password_hash = $3, status = 'deleted', deletion_requested_at = now() WHERE id = $1`,
      [userId, `deleted-${userId}@deleted.invalid`, `deleted$${randomBytes(12).toString("hex")}`],
    );
  });
  await Promise.all(keys.map((k) => storage.delete(k).catch(() => {})));
  return { ok: true };
}
