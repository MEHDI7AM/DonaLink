import { maybeOne, query } from "./db";
import { OPEN_REQUEST_STATUSES, type RequestStatus } from "./constants";
import { todayISO } from "./dates";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
void UUID;

export type Side = "donor" | "recipient";

/** What, if anything, is this organisation expected to do next on a request? */
export function nextAction(r: {
  status: RequestStatus; side: Side; proposedByOther: boolean; hasProposal: boolean; confirmedDate: string | null; myConfirmed: boolean;
}): string | null {
  const today = todayISO();
  if (r.status === "pending") return r.side === "donor" ? "Answer this request" : null;
  if (r.status === "negotiation") return r.side === "recipient" ? "Answer the proposed quantities" : null;
  if (r.status === "accepted") {
    if (r.proposedByOther) return "Confirm the proposed collection date";
    if (!r.hasProposal) return "Agree on a collection date";
    return null;
  }
  if (r.status === "collection_scheduled") {
    if (r.proposedByOther) return "Confirm the new proposed date";
    if (r.confirmedDate && r.confirmedDate <= today && !r.myConfirmed) return "Confirm the collection took place";
  }
  return null;
}

export type RequestRow = {
  id: string; status: RequestStatus; side: Side; donationId: string; donationTitle: string; coverId: string | null; otherName: string; summary: string;
  createdAt: Date; updatedAt: Date; confirmedDate: string | null; confirmedStart: string | null; action: string | null;
};

export async function listRequests(orgId: string, opts: { donationId?: string; filter?: "open" | "closed" | "all" } = {}): Promise<RequestRow[]> {
  const donation = opts.donationId && isUuid(opts.donationId) ? opts.donationId : null;
  const rows = await query<{
    id: string; status: RequestStatus; donation_id: string; donation_title: string; cover_id: string | null; other_name: string; donor_org_id: string;
    created_at: Date; updated_at: Date; summary: string; confirmed_date: string | null; confirmed_start: string | null; proposed_by_other: boolean;
    has_proposal: boolean; my_confirmed: boolean;
  }>(
    `SELECT r.id, r.status, d.id AS donation_id, d.title AS donation_title, d.org_id AS donor_org_id,
            (SELECT id FROM product_images WHERE donation_id = d.id ORDER BY is_cover DESC, sort_order LIMIT 1) AS cover_id,
            CASE WHEN d.org_id = $1 THEN ro.name
                 WHEN o.is_individual AND r.status NOT IN ('accepted','collection_scheduled','completed') THEN 'Private individual' ELSE o.name END AS other_name,
            r.created_at, r.updated_at,
            (SELECT string_agg(coalesce(ri.offered_quantity, ri.quantity) || ' × ' || i.name, ', ' ORDER BY i.sort_order)
               FROM donation_request_items ri JOIN donation_items i ON i.id = ri.item_id WHERE ri.request_id = r.id) AS summary,
            (SELECT date FROM collection_appointments a WHERE a.request_id = r.id AND a.status = 'confirmed') AS confirmed_date,
            (SELECT start_time::text FROM collection_appointments a WHERE a.request_id = r.id AND a.status = 'confirmed') AS confirmed_start,
            EXISTS (SELECT 1 FROM collection_appointments a WHERE a.request_id = r.id AND a.status = 'proposed' AND a.proposed_by_org_id <> $1) AS proposed_by_other,
            EXISTS (SELECT 1 FROM collection_appointments a WHERE a.request_id = r.id AND a.status = 'proposed') AS has_proposal,
            (CASE WHEN d.org_id = $1 THEN r.donor_confirmed_at ELSE r.recipient_confirmed_at END) IS NOT NULL AS my_confirmed
       FROM donation_requests r
       JOIN donations d ON d.id = r.donation_id
       JOIN organizations o ON o.id = d.org_id
       JOIN organizations ro ON ro.id = r.recipient_org_id
      WHERE (d.org_id = $1 OR r.recipient_org_id = $1) AND ($2::uuid IS NULL OR d.id = $2::uuid)
      ORDER BY r.updated_at DESC LIMIT 300`,
    [orgId, donation],
  );
  const open = new Set<string>(OPEN_REQUEST_STATUSES);
  return rows
    .map<RequestRow>((r) => {
      const side: Side = r.donor_org_id === orgId ? "donor" : "recipient";
      return {
        id: r.id, status: r.status, side, donationId: r.donation_id, donationTitle: r.donation_title, coverId: r.cover_id, otherName: r.other_name, summary: r.summary ?? "",
        createdAt: r.created_at, updatedAt: r.updated_at, confirmedDate: r.confirmed_date, confirmedStart: r.confirmed_start?.slice(0, 5) ?? null,
        action: nextAction({ status: r.status, side, proposedByOther: r.proposed_by_other, hasProposal: r.has_proposal, confirmedDate: r.confirmed_date, myConfirmed: r.my_confirmed }),
      };
    })
    .filter((r) => (opts.filter === "open" ? open.has(r.status) : opts.filter === "closed" ? !open.has(r.status) : true));
}

export type RequestDetail = {
  id: string; status: RequestStatus; side: Side | "admin"; donation: { id: string; title: string; city: string | null; addressLine: string | null; status: string; coverId: string | null };
  donor: { id: string; name: string }; recipient: { id: string; name: string; type: string; email: string | null; phone: string | null };
  reason: string | null; message: string | null; donorMessage: string | null; needsTransport: boolean; preferredDate: string | null; preferredNote: string | null;
  createdAt: Date; decidedAt: Date | null; completedAt: Date | null; cancelReason: string | null; cancelledByMe: boolean;
  items: { itemId: string; name: string; unit: string; requested: number; offered: number | null; reserved: number; available: number }[];
  appointments: { id: string; status: string; date: string; start: string; end: string; note: string | null; proposedByMe: boolean; proposedByName: string }[];
  confirmed: { date: string; start: string; end: string } | null;
  myConfirmed: boolean; otherConfirmed: boolean;
  conversationId: string | null;
  action: string | null;
  contact: { name: string; phone: string | null; email: string | null } | null;
};

export async function loadRequestDetail(viewer: { orgId: string | null; isAdmin: boolean }, id: string): Promise<RequestDetail | null> {
  if (!isUuid(id)) return null;
  const r = await maybeOne<{
    id: string; status: RequestStatus; donation_id: string; donation_title: string; donation_city: string | null; donation_address: string | null; donation_status: string;
    donor_id: string; donor_name: string; donor_ind: boolean; rec_id: string; rec_name: string; rec_type: string; reason: string | null; message: string | null;
    donor_message: string | null; needs_transport: boolean; preferred_date: string | null; preferred_note: string | null; created_at: Date; decided_at: Date | null;
    completed_at: Date | null; cancel_reason: string | null; cancelled_by: string | null; donor_confirmed_at: Date | null; recipient_confirmed_at: Date | null;
    cover_id: string | null; rec_email: string | null; rec_phone: string | null; donor_phone: string | null; donor_email: string | null;
  }>(
    `SELECT r.id, r.status, d.id AS donation_id, d.title AS donation_title, d.city AS donation_city, d.address_line AS donation_address, d.status AS donation_status,
            d.org_id AS donor_id, dorg.name AS donor_name, dorg.is_individual AS donor_ind, ro.id AS rec_id, ro.name AS rec_name, ro.type AS rec_type,
            r.reason, r.message, r.donor_message, r.needs_transport, r.preferred_date, r.preferred_note, r.created_at, r.decided_at, r.completed_at,
            r.cancel_reason, r.cancelled_by_org_id AS cancelled_by, r.donor_confirmed_at, r.recipient_confirmed_at,
            (SELECT id FROM product_images WHERE donation_id = d.id ORDER BY is_cover DESC, sort_order LIMIT 1) AS cover_id,
            ro.email AS rec_email, ro.phone AS rec_phone, dorg.phone AS donor_phone, dorg.email AS donor_email
       FROM donation_requests r JOIN donations d ON d.id = r.donation_id
       JOIN organizations dorg ON dorg.id = d.org_id JOIN organizations ro ON ro.id = r.recipient_org_id
      WHERE r.id = $1`,
    [id],
  );
  if (!r) return null;
  const side: Side | null = viewer.orgId === r.donor_id ? "donor" : viewer.orgId === r.rec_id ? "recipient" : null;
  if (!side && !viewer.isAdmin) return null;
  const revealed = ["accepted", "collection_scheduled", "completed"].includes(r.status);

  const [items, appts, conv] = await Promise.all([
    query<{ item_id: string; name: string; unit: string; quantity: number; offered_quantity: number | null; reserved: number | null; available: number }>(
      `SELECT ri.item_id, i.name, i.unit, ri.quantity, ri.offered_quantity, rq.quantity AS reserved, i.quantity_available AS available
         FROM donation_request_items ri JOIN donation_items i ON i.id = ri.item_id
         LEFT JOIN reserved_quantities rq ON rq.request_id = ri.request_id AND rq.item_id = ri.item_id AND rq.status <> 'released'
        WHERE ri.request_id = $1 ORDER BY i.sort_order`, [id]),
    query<{ id: string; status: string; date: string; start_time: string; end_time: string; note: string | null; proposed_by_org_id: string; proposer: string }>(
      `SELECT a.id, a.status, a.date, a.start_time::text, a.end_time::text, a.note, a.proposed_by_org_id, o.name AS proposer
         FROM collection_appointments a JOIN organizations o ON o.id = a.proposed_by_org_id WHERE a.request_id = $1 ORDER BY a.created_at DESC LIMIT 20`, [id]),
    maybeOne<{ id: string }>("SELECT id FROM conversations WHERE donation_id = $1 AND recipient_org_id = $2", [r.donation_id, r.rec_id]),
  ]);
  const confirmed = appts.find((a) => a.status === "confirmed");
  const myConfirmed = side === "donor" ? !!r.donor_confirmed_at : side === "recipient" ? !!r.recipient_confirmed_at : false;
  const proposedByOther = !!side && appts.some((a) => a.status === "proposed" && a.proposed_by_org_id !== viewer.orgId);
  const hasProposal = appts.some((a) => a.status === "proposed");
  const maskDonor = r.donor_ind && side === "recipient" && !revealed;

  return {
    id: r.id, status: r.status, side: side ?? "admin",
    donation: { id: r.donation_id, title: r.donation_title, city: r.donation_city, addressLine: side === "donor" || viewer.isAdmin || revealed ? r.donation_address : null, status: r.donation_status, coverId: r.cover_id },
    donor: { id: r.donor_id, name: maskDonor ? "Private individual" : r.donor_name },
    recipient: { id: r.rec_id, name: r.rec_name, type: r.rec_type, email: r.rec_email, phone: r.rec_phone },
    reason: r.reason, message: r.message, donorMessage: r.donor_message, needsTransport: r.needs_transport, preferredDate: r.preferred_date, preferredNote: r.preferred_note,
    createdAt: r.created_at, decidedAt: r.decided_at, completedAt: r.completed_at, cancelReason: r.cancel_reason, cancelledByMe: r.cancelled_by === viewer.orgId,
    items: items.map((i) => ({ itemId: i.item_id, name: i.name, unit: i.unit, requested: i.quantity, offered: i.offered_quantity, reserved: i.reserved ?? 0, available: i.available })),
    appointments: appts.map((a) => ({ id: a.id, status: a.status, date: a.date, start: a.start_time.slice(0, 5), end: a.end_time.slice(0, 5), note: a.note, proposedByMe: a.proposed_by_org_id === viewer.orgId, proposedByName: a.proposer })),
    confirmed: confirmed ? { date: confirmed.date, start: confirmed.start_time.slice(0, 5), end: confirmed.end_time.slice(0, 5) } : null,
    myConfirmed, otherConfirmed: side === "donor" ? !!r.recipient_confirmed_at : side === "recipient" ? !!r.donor_confirmed_at : false,
    conversationId: conv?.id ?? null,
    action: side ? nextAction({ status: r.status, side, proposedByOther, hasProposal, confirmedDate: confirmed?.date ?? null, myConfirmed }) : null,
    // Contact details are only exchanged once the donor accepted.
    contact: side && revealed ? (side === "donor" ? { name: r.rec_name, phone: r.rec_phone, email: r.rec_email } : { name: r.donor_name, phone: r.donor_phone, email: r.donor_email }) : null,
  };
}
