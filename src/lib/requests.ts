/**
 * The request workflow — the heart of DonaLink.
 *
 *   pending ──accept──▶ accepted ──appointment confirmed──▶ collection_scheduled ──both confirm──▶ completed
 *      │  └─counter─▶ negotiation ──recipient accepts──▶ accepted
 *      └─reject / cancel (either side) ─▶ rejected / cancelled   (reservations are released)
 *
 * Rules enforced here AND in the database:
 *  - stock is only reserved when a request is ACCEPTED (not when it is made);
 *  - overbooking is impossible (CHECK on donation_items, deltas by trigger, rows locked in id order);
 *  - one open request per recipient and donation (partial unique index);
 *  - a collection is completed only once BOTH parties confirm it, and not before the agreed date.
 */
import type { PoolClient } from "pg";
import { maybeOne, pgCode, PG, tx } from "./db";
import { canTransition, type RequestStatus } from "./constants";
import { todayISO, formatDateShort, timeToMin, formatTimeRange } from "./dates";
import { defer } from "./defer";
import { notifyOrg } from "./notifications";
import type { SessionOrg } from "./auth/session";

export class RequestError extends Error {
  constructor(message: string, readonly code: "not_found" | "forbidden" | "invalid" | "conflict" | "stock" = "invalid") {
    super(message);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Line = { itemId: string; quantity: number };

type Locked = {
  id: string; status: RequestStatus; donation_id: string; recipient_org_id: string; donor_org_id: string; donation_title: string;
  donor_confirmed_at: Date | null; recipient_confirmed_at: Date | null; collection_deadline: string | null;
};

async function lock(c: PoolClient, id: string): Promise<Locked> {
  if (!UUID.test(id)) throw new RequestError("This request could not be found.", "not_found");
  const r = await c.query<Locked>(
    `SELECT r.id, r.status, r.donation_id, r.recipient_org_id, d.org_id AS donor_org_id, d.title AS donation_title,
            r.donor_confirmed_at, r.recipient_confirmed_at, d.collection_deadline
       FROM donation_requests r JOIN donations d ON d.id = r.donation_id WHERE r.id = $1 FOR UPDATE OF r`,
    [id],
  );
  if (!r.rows[0]) throw new RequestError("This request could not be found.", "not_found");
  return r.rows[0];
}

const sideOf = (r: Locked, orgId: string): "donor" | "recipient" | null => (r.donor_org_id === orgId ? "donor" : r.recipient_org_id === orgId ? "recipient" : null);
const otherOrg = (r: Locked, side: "donor" | "recipient") => (side === "donor" ? r.recipient_org_id : r.donor_org_id);

function requireSide(r: Locked, orgId: string, want?: "donor" | "recipient"): "donor" | "recipient" {
  const s = sideOf(r, orgId);
  if (!s) throw new RequestError("This request could not be found.", "not_found");
  if (want && s !== want) throw new RequestError(want === "donor" ? "Only the donor can do this." : "Only the recipient can do this.", "forbidden");
  return s;
}

function mustBe(r: Locked, ...allowed: RequestStatus[]) {
  if (!allowed.includes(r.status)) throw new RequestError(`This request is already ${r.status.replace("_", " ")}, so this is no longer possible.`, "conflict");
}

async function conversationFor(c: PoolClient, r: Pick<Locked, "donation_id" | "donor_org_id" | "recipient_org_id" | "id">, linkRequest = false): Promise<string> {
  const row = await c.query<{ id: string }>(
    `INSERT INTO conversations (donation_id, request_id, donor_org_id, recipient_org_id) VALUES ($1, $2, $3, $4)
     ON CONFLICT (donation_id, recipient_org_id) DO UPDATE SET last_message_at = now(), request_id = CASE WHEN $5 THEN EXCLUDED.request_id ELSE conversations.request_id END
     RETURNING id`,
    [r.donation_id, r.id, r.donor_org_id, r.recipient_org_id, linkRequest],
  );
  return row.rows[0].id;
}

async function post(c: PoolClient, r: Locked, body: string, by?: { userId: string; orgId: string }) {
  const conv = await conversationFor(c, r);
  await c.query("INSERT INTO messages (conversation_id, sender_user_id, sender_org_id, kind, body) VALUES ($1, $2, $3, $4, $5)", [
    conv, by?.userId ?? null, by?.orgId ?? null, by ? "user" : "system", body.slice(0, 4000),
  ]);
  await c.query("UPDATE conversations SET last_message_at = now() WHERE id = $1", [conv]);
}

/** Lock the stock rows (always in id order → no deadlocks) and reserve the given quantities. */
async function reserve(c: PoolClient, requestId: string, lines: Line[]) {
  const wanted = lines.filter((l) => l.quantity > 0);
  if (wanted.length === 0) throw new RequestError("There is nothing to reserve.", "invalid");
  const stock = await c.query<{ id: string; name: string; qa: number }>(
    "SELECT id, name, quantity_available AS qa FROM donation_items WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE",
    [wanted.map((l) => l.itemId)],
  );
  for (const l of wanted) {
    const s = stock.rows.find((x) => x.id === l.itemId);
    if (!s) throw new RequestError("A requested product no longer exists.", "invalid");
    if (s.qa < l.quantity) {
      throw new RequestError(
        s.qa === 0 ? `“${s.name}” is no longer available: everything is already reserved.` : `Only ${s.qa} × “${s.name}” are left, but ${l.quantity} were asked for. Propose a different quantity instead.`,
        "stock",
      );
    }
  }
  try {
    for (const l of wanted) {
      await c.query(
        `INSERT INTO reserved_quantities (request_id, item_id, quantity) VALUES ($1, $2, $3)
         ON CONFLICT (request_id, item_id) DO UPDATE SET quantity = EXCLUDED.quantity, status = 'active', released_at = NULL`,
        [requestId, l.itemId, l.quantity],
      );
    }
  } catch (err) {
    if (pgCode(err) === PG.checkViolation) throw new RequestError("Someone else just reserved some of these products. Please review the quantities.", "stock");
    throw err;
  }
}

async function release(c: PoolClient, requestId: string) {
  await c.query("UPDATE reserved_quantities SET status = 'released', released_at = now() WHERE request_id = $1 AND status = 'active'", [requestId]);
}

function notify(orgId: string, n: Parameters<typeof notifyOrg>[1], except?: string) {
  defer(() => notifyOrg(orgId, n, except));
}

const link = (id: string) => `/requests/${id}`;
const lines = (rows: { name: string; quantity: number; unit: string }[]) => rows.map((r) => `${r.quantity} × ${r.name}`).join(", ");

// ===================================================================================== create

export type CreateRequestInput = {
  donationId: string;
  items: Line[];
  message?: string;
  reason?: string;
  needsTransport?: boolean;
  preferredDate?: string | null;
  preferredNote?: string;
};

export async function createRequest(ctx: { userId: string; org: Pick<SessionOrg, "id" | "name" | "kind" | "verificationStatus"> }, input: CreateRequestInput): Promise<{ id: string }> {
  if (ctx.org.kind !== "recipient") throw new RequestError("Only recipient organizations can request donations.", "forbidden");
  if (!UUID.test(input.donationId)) throw new RequestError("This donation could not be found.", "not_found");
  const wanted = new Map<string, number>();
  for (const l of input.items) if (l.quantity > 0 && UUID.test(l.itemId)) wanted.set(l.itemId, Math.floor(l.quantity));
  if (wanted.size === 0) throw new RequestError("Choose how many of at least one product you would like.", "invalid");

  const setting = await maybeOne<{ value: unknown }>("SELECT value FROM platform_settings WHERE key = 'require_verified_recipients'");
  if (setting?.value === true && ctx.org.verificationStatus !== "verified") {
    throw new RequestError("Your organization must be verified before it can request donations. You can ask for verification in your organization profile.", "forbidden");
  }

  try {
    return await tx(async (c) => {
      const d = (
        await c.query<{ id: string; org_id: string; title: string; status: string; collection_deadline: string | null }>(
          "SELECT id, org_id, title, status, collection_deadline FROM donations WHERE id = $1",
          [input.donationId],
        )
      ).rows[0];
      if (!d || !["active", "paused", "expired", "completed"].includes(d.status)) throw new RequestError("This donation could not be found.", "not_found");
      if (d.status !== "active" || (d.collection_deadline && d.collection_deadline < todayISO())) throw new RequestError("This donation is no longer available.", "conflict");
      if (d.org_id === ctx.org.id) throw new RequestError("You cannot request your own donation.", "forbidden");

      const items = (
        await c.query<{ id: string; name: string; unit: string; qa: number }>(
          "SELECT id, name, unit, quantity_available AS qa FROM donation_items WHERE donation_id = $1 AND id = ANY($2::uuid[])",
          [d.id, [...wanted.keys()]],
        )
      ).rows;
      if (items.length !== wanted.size) throw new RequestError("A requested product is not part of this donation.", "invalid");
      for (const it of items) {
        const q = wanted.get(it.id)!;
        if (q > it.qa) throw new RequestError(it.qa === 0 ? `“${it.name}” has no units left.` : `Only ${it.qa} × “${it.name}” are available.`, "stock");
      }

      const preferred = input.preferredDate && /^\d{4}-\d{2}-\d{2}$/.test(input.preferredDate) && input.preferredDate >= todayISO() ? input.preferredDate : null;
      const req = (
        await c.query<{ id: string }>(
          `INSERT INTO donation_requests (donation_id, recipient_org_id, requested_by, reason, message, needs_transport, preferred_date, preferred_note)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          [d.id, ctx.org.id, ctx.userId, input.reason?.trim().slice(0, 500) || null, input.message?.trim().slice(0, 2000) || null, !!input.needsTransport, preferred, input.preferredNote?.trim().slice(0, 300) || null],
        )
      ).rows[0];
      for (const [itemId, quantity] of wanted) {
        await c.query("INSERT INTO donation_request_items (request_id, item_id, quantity) VALUES ($1,$2,$3)", [req.id, itemId, quantity]);
      }
      const locked: Locked = {
        id: req.id, status: "pending", donation_id: d.id, recipient_org_id: ctx.org.id, donor_org_id: d.org_id, donation_title: d.title,
        donor_confirmed_at: null, recipient_confirmed_at: null, collection_deadline: d.collection_deadline,
      };
      await conversationFor(c, locked, true);
      await post(c, locked, `${ctx.org.name} requested ${lines(items.map((i) => ({ name: i.name, unit: i.unit, quantity: wanted.get(i.id)! })))}.`);
      if (input.message?.trim()) await post(c, locked, input.message.trim(), { userId: ctx.userId, orgId: ctx.org.id });

      notify(d.org_id, {
        type: "request_received",
        title: `New request for “${d.title}”`,
        body: `${ctx.org.name} would like ${lines(items.map((i) => ({ name: i.name, unit: i.unit, quantity: wanted.get(i.id)! })))}.`,
        link: link(req.id),
      });
      return { id: req.id };
    });
  } catch (err) {
    if (pgCode(err) === PG.uniqueViolation) throw new RequestError("You already have an open request for this donation.", "conflict");
    throw err;
  }
}

// ===================================================================================== donor decisions

async function requestLines(c: PoolClient, requestId: string) {
  return (
    await c.query<{ item_id: string; name: string; unit: string; quantity: number; offered_quantity: number | null }>(
      `SELECT ri.item_id, i.name, i.unit, ri.quantity, ri.offered_quantity FROM donation_request_items ri JOIN donation_items i ON i.id = ri.item_id WHERE ri.request_id = $1 ORDER BY i.sort_order`,
      [requestId],
    )
  ).rows;
}

export async function acceptRequest(ctx: { userId: string; orgId: string }, requestId: string, donorMessage?: string): Promise<void> {
  await tx(async (c) => {
    const r = await lock(c, requestId);
    requireSide(r, ctx.orgId, "donor");
    mustBe(r, "pending");
    const rows = await requestLines(c, requestId);
    await reserve(c, requestId, rows.map((x) => ({ itemId: x.item_id, quantity: x.quantity })));
    await c.query("UPDATE donation_requests SET status = 'accepted', decided_at = now(), donor_message = $2 WHERE id = $1", [requestId, donorMessage?.trim().slice(0, 1000) || null]);
    await post(c, r, "The donor accepted the request. The products are reserved for you. Next, agree on a collection date.");
    if (donorMessage?.trim()) await post(c, r, donorMessage.trim(), { userId: ctx.userId, orgId: ctx.orgId });
    notify(r.recipient_org_id, { type: "request_accepted", title: `Your request was accepted`, body: `“${r.donation_title}” is reserved for you. Propose or confirm a collection date.`, link: link(r.id) });
  });
}

export async function rejectRequest(ctx: { userId: string; orgId: string }, requestId: string, donorMessage?: string): Promise<void> {
  await tx(async (c) => {
    const r = await lock(c, requestId);
    requireSide(r, ctx.orgId, "donor");
    mustBe(r, "pending", "negotiation");
    await c.query("UPDATE donation_requests SET status = 'rejected', decided_at = now(), donor_message = $2 WHERE id = $1", [requestId, donorMessage?.trim().slice(0, 1000) || null]);
    await post(c, r, "The donor declined the request.");
    if (donorMessage?.trim()) await post(c, r, donorMessage.trim(), { userId: ctx.userId, orgId: ctx.orgId });
    notify(r.recipient_org_id, { type: "request_rejected", title: "Your request was declined", body: `“${r.donation_title}”${donorMessage?.trim() ? `: ${donorMessage.trim().slice(0, 200)}` : ""}`, link: link(r.id) });
  });
}

/** Donor proposes different quantities (partial fulfilment). */
export async function counterOffer(ctx: { userId: string; orgId: string }, requestId: string, offers: Line[], donorMessage?: string): Promise<void> {
  await tx(async (c) => {
    const r = await lock(c, requestId);
    requireSide(r, ctx.orgId, "donor");
    mustBe(r, "pending");
    const rows = await requestLines(c, requestId);
    const offer = new Map(offers.map((o) => [o.itemId, Math.max(0, Math.floor(o.quantity))]));
    const stock = new Map(
      (await c.query<{ id: string; qa: number; name: string }>("SELECT id, quantity_available AS qa, name FROM donation_items WHERE id = ANY($1::uuid[])", [rows.map((x) => x.item_id)])).rows.map((s) => [s.id, s]),
    );
    let total = 0;
    let changed = false;
    for (const row of rows) {
      const q = offer.get(row.item_id) ?? row.quantity;
      const s = stock.get(row.item_id)!;
      if (q > row.quantity) throw new RequestError(`You cannot offer more “${row.name}” than were requested (${row.quantity}).`, "invalid");
      if (q > s.qa) throw new RequestError(`Only ${s.qa} × “${row.name}” are available.`, "stock");
      if (q !== row.quantity) changed = true;
      total += q;
      await c.query("UPDATE donation_request_items SET offered_quantity = $3 WHERE request_id = $1 AND item_id = $2", [requestId, row.item_id, q]);
    }
    if (total === 0) throw new RequestError("Offer at least one product, or decline the request instead.", "invalid");
    if (!changed) throw new RequestError("These are the quantities that were requested. Accept the request instead.", "invalid");
    await c.query("UPDATE donation_requests SET status = 'negotiation', decided_at = now(), donor_message = $2 WHERE id = $1", [requestId, donorMessage?.trim().slice(0, 1000) || null]);
    const summary = rows.map((x) => ({ name: x.name, unit: x.unit, quantity: offer.get(x.item_id) ?? x.quantity })).filter((x) => x.quantity > 0);
    await post(c, r, `The donor can offer ${lines(summary)} instead.`);
    if (donorMessage?.trim()) await post(c, r, donorMessage.trim(), { userId: ctx.userId, orgId: ctx.orgId });
    notify(r.recipient_org_id, { type: "request_negotiation", title: "The donor proposes different quantities", body: `“${r.donation_title}”: ${lines(summary)}`, link: link(r.id) });
  });
}

/** Recipient answers a counter-offer. */
export async function respondToCounter(ctx: { userId: string; orgId: string; orgName: string }, requestId: string, accept: boolean): Promise<void> {
  await tx(async (c) => {
    const r = await lock(c, requestId);
    requireSide(r, ctx.orgId, "recipient");
    mustBe(r, "negotiation");
    if (accept) {
      const rows = await requestLines(c, requestId);
      await reserve(c, requestId, rows.map((x) => ({ itemId: x.item_id, quantity: x.offered_quantity ?? x.quantity })));
      await c.query("UPDATE donation_requests SET status = 'accepted', decided_at = now() WHERE id = $1", [requestId]);
      await post(c, r, `${ctx.orgName} accepted the proposed quantities. The products are reserved.`);
      notify(r.donor_org_id, { type: "request_received", title: "Your proposal was accepted", body: `${ctx.orgName} accepted for “${r.donation_title}”. Agree on a collection date.`, link: link(r.id) });
    } else {
      await c.query("UPDATE donation_requests SET status = 'cancelled', cancelled_by_org_id = $2, cancel_reason = 'Proposed quantities declined' WHERE id = $1", [requestId, ctx.orgId]);
      await post(c, r, `${ctx.orgName} declined the proposed quantities.`);
      notify(r.donor_org_id, { type: "request_cancelled", title: "Your proposal was declined", body: `${ctx.orgName} declined for “${r.donation_title}”.`, link: link(r.id) });
    }
  });
}

// ===================================================================================== cancel

export async function cancelRequest(ctx: { userId: string; orgId: string; orgName: string }, requestId: string, reason?: string): Promise<void> {
  await tx(async (c) => {
    const r = await lock(c, requestId);
    const side = requireSide(r, ctx.orgId);
    if (!canTransition(r.status, "cancelled")) throw new RequestError(`This request is already ${r.status.replace("_", " ")} and cannot be cancelled.`, "conflict");
    await release(c, requestId);
    await c.query("UPDATE collection_appointments SET status = 'cancelled', responded_at = now() WHERE request_id = $1 AND status IN ('proposed', 'confirmed')", [requestId]);
    await c.query("UPDATE donation_requests SET status = 'cancelled', cancelled_by_org_id = $2, cancel_reason = $3 WHERE id = $1", [requestId, ctx.orgId, reason?.trim().slice(0, 500) || null]);
    await post(c, r, `${ctx.orgName} cancelled the request.${reason?.trim() ? ` Reason: ${reason.trim().slice(0, 300)}` : ""}`);
    notify(otherOrg(r, side), { type: "request_cancelled", title: "A request was cancelled", body: `${ctx.orgName} cancelled “${r.donation_title}”. Reserved products are available again.`, link: link(r.id) });
  });
}

/**
 * Cancel open requests of a donation inside the caller's transaction, for events that are nobody's choice:
 * a moderator removed the listing, or its collection deadline passed. Reservations are released, the
 * conversation gets a system note and both organizations are told why.
 */
export async function cancelOpenRequestsForDonation(
  c: PoolClient,
  donationId: string,
  reason: string,
  opts: { statuses?: RequestStatus[]; headline?: string } = {},
): Promise<number> {
  const statuses = opts.statuses ?? ["pending", "negotiation", "accepted", "collection_scheduled"];
  const headline = opts.headline ?? "This request was cancelled because the listing was removed by a moderator.";
  const open = await c.query<{ id: string }>(
    "SELECT id FROM donation_requests WHERE donation_id = $1 AND status = ANY($2::text[]) ORDER BY id FOR UPDATE",
    [donationId, statuses],
  );
  for (const { id } of open.rows) {
    const r = await lock(c, id);
    await release(c, id);
    await c.query("UPDATE collection_appointments SET status = 'cancelled', responded_at = now() WHERE request_id = $1 AND status IN ('proposed', 'confirmed')", [id]);
    await c.query("UPDATE donation_requests SET status = 'cancelled', cancelled_by_org_id = NULL, cancel_reason = $2 WHERE id = $1", [id, reason.slice(0, 500)]);
    await post(c, r, `${headline} ${reason}`.trim());
    notify(r.recipient_org_id, { type: "request_cancelled", title: "A request was cancelled", body: `“${r.donation_title}” is no longer available. ${reason}`.trim(), link: link(r.id) });
    notify(r.donor_org_id, { type: "request_cancelled", title: "A request was cancelled", body: `The request for “${r.donation_title}” was cancelled.`, link: link(r.id) });
  }
  return open.rows.length;
}

// ===================================================================================== appointments

export type AppointmentInput = { date: string; start: string; end: string; note?: string };

export async function proposeAppointment(ctx: { userId: string; orgId: string; orgName: string }, requestId: string, a: AppointmentInput): Promise<void> {
  const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date) || !timeRe.test(a.start) || !timeRe.test(a.end)) throw new RequestError("Enter a valid date and times.", "invalid");
  if (a.date < todayISO()) throw new RequestError("Choose a date that is not in the past.", "invalid");
  if (timeToMin(a.end) <= timeToMin(a.start)) throw new RequestError("The end time must be after the start time.", "invalid");
  await tx(async (c) => {
    const r = await lock(c, requestId);
    const side = requireSide(r, ctx.orgId);
    mustBe(r, "accepted", "collection_scheduled");
    if (r.collection_deadline && a.date > r.collection_deadline) throw new RequestError(`The donor needs this collected before ${formatDateShort(r.collection_deadline)}.`, "invalid");
    await c.query("UPDATE collection_appointments SET status = 'superseded', responded_at = now() WHERE request_id = $1 AND status = 'proposed'", [requestId]);
    await c.query("INSERT INTO collection_appointments (request_id, proposed_by_org_id, date, start_time, end_time, note) VALUES ($1,$2,$3,$4,$5,$6)", [
      requestId, ctx.orgId, a.date, a.start, a.end, a.note?.trim().slice(0, 300) || null,
    ]);
    const when = `${formatDateShort(a.date)}, ${formatTimeRange(a.start, a.end)}`;
    await post(c, r, `${ctx.orgName} proposed a collection on ${when}.`);
    notify(otherOrg(r, side), { type: "appointment_proposed", title: "A collection date is proposed", body: `${when} for “${r.donation_title}”. Please confirm or suggest another time.`, link: link(r.id) });
  });
}

export async function respondToAppointment(ctx: { userId: string; orgId: string; orgName: string }, appointmentId: string, accept: boolean): Promise<void> {
  if (!UUID.test(appointmentId)) throw new RequestError("This appointment could not be found.", "not_found");
  await tx(async (c) => {
    const ap = (
      await c.query<{ id: string; request_id: string; proposed_by_org_id: string; status: string; date: string; start_time: string; end_time: string }>(
        "SELECT id, request_id, proposed_by_org_id, status, date, start_time, end_time FROM collection_appointments WHERE id = $1",
        [appointmentId],
      )
    ).rows[0];
    if (!ap) throw new RequestError("This appointment could not be found.", "not_found");
    const r = await lock(c, ap.request_id);
    const side = requireSide(r, ctx.orgId);
    if (ap.proposed_by_org_id === ctx.orgId) throw new RequestError("The other party has to answer your proposal.", "forbidden");
    if (ap.status !== "proposed") throw new RequestError("This proposal is no longer open.", "conflict");
    mustBe(r, "accepted", "collection_scheduled");
    const when = `${formatDateShort(ap.date)}, ${formatTimeRange(ap.start_time, ap.end_time)}`;
    if (accept) {
      if (ap.date < todayISO()) throw new RequestError("This date has already passed. Please propose a new one.", "invalid");
      await c.query("UPDATE collection_appointments SET status = 'superseded', responded_at = now() WHERE request_id = $1 AND status = 'confirmed'", [r.id]);
      await c.query("UPDATE collection_appointments SET status = 'confirmed', responded_at = now() WHERE id = $1", [ap.id]);
      await c.query("UPDATE donation_requests SET status = 'collection_scheduled', donor_confirmed_at = NULL, recipient_confirmed_at = NULL WHERE id = $1", [r.id]);
      await post(c, r, `${ctx.orgName} confirmed the collection on ${when}.`);
      notify(otherOrg(r, side), { type: "appointment_confirmed", title: "Collection date confirmed", body: `${when} for “${r.donation_title}”.`, link: link(r.id) });
    } else {
      await c.query("UPDATE collection_appointments SET status = 'declined', responded_at = now() WHERE id = $1", [ap.id]);
      await post(c, r, `${ctx.orgName} could not make ${when}. Please propose another time.`);
      notify(otherOrg(r, side), { type: "appointment_proposed", title: "A collection date was declined", body: `${ctx.orgName} cannot make ${when}. Propose another time.`, link: link(r.id) });
    }
  });
}

// ===================================================================================== completion

/** Each party confirms that the collection took place. Completed once both did. */
export async function confirmCollection(ctx: { userId: string; orgId: string; orgName: string }, requestId: string): Promise<{ completed: boolean }> {
  return tx(async (c) => {
    const r = await lock(c, requestId);
    const side = requireSide(r, ctx.orgId);
    mustBe(r, "collection_scheduled");
    const ap = (await c.query<{ date: string }>("SELECT date FROM collection_appointments WHERE request_id = $1 AND status = 'confirmed'", [r.id])).rows[0];
    if (!ap) throw new RequestError("There is no confirmed collection date yet.", "conflict");
    if (ap.date > todayISO()) throw new RequestError(`You can confirm the collection from ${formatDateShort(ap.date)}.`, "invalid");
    const col = side === "donor" ? "donor_confirmed_at" : "recipient_confirmed_at";
    await c.query(`UPDATE donation_requests SET ${col} = coalesce(${col}, now()) WHERE id = $1`, [r.id]);
    const after = (await c.query<{ d: Date | null; rc: Date | null }>("SELECT donor_confirmed_at AS d, recipient_confirmed_at AS rc FROM donation_requests WHERE id = $1", [r.id])).rows[0];
    if (after.d && after.rc) {
      await c.query("UPDATE donation_requests SET status = 'completed', completed_at = now() WHERE id = $1", [r.id]);
      await c.query("UPDATE reserved_quantities SET status = 'fulfilled' WHERE request_id = $1 AND status = 'active'", [r.id]);
      // Nothing left to give and nobody waiting → the donation is done.
      await c.query(
        `UPDATE donations SET status = 'completed'
          WHERE id = $1 AND status = 'active'
            AND NOT EXISTS (SELECT 1 FROM donation_items WHERE donation_id = $1 AND quantity_available > 0)
            AND NOT EXISTS (SELECT 1 FROM donation_requests WHERE donation_id = $1 AND status IN ('pending', 'accepted', 'negotiation', 'collection_scheduled'))`,
        [r.donation_id],
      );
      await post(c, r, "Both parties confirmed the collection. Thank you for giving these products a second life!");
      for (const org of [r.donor_org_id, r.recipient_org_id]) {
        notify(org, { type: "collection_completed", title: "Collection completed", body: `“${r.donation_title}” was collected. Thank you!`, link: link(r.id) });
      }
      return { completed: true };
    }
    await post(c, r, `${ctx.orgName} confirmed that the collection took place. Waiting for the other party to confirm too.`);
    notify(otherOrg(r, side), { type: "collection_completed", title: "Please confirm the collection", body: `${ctx.orgName} says “${r.donation_title}” was collected. Please confirm.`, link: link(r.id) });
    return { completed: false };
  });
}
