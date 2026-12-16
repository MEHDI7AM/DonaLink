import { query, maybeOne, type Tx } from "./db";
import { todayISO } from "./dates";

export const ADMIN_PAGE_SIZE = 20;

type Runner = Pick<Tx, "query">;

/** Append one line to the audit log. Pass the transaction client when the change itself is transactional. */
export async function audit(
  actorId: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  details: Record<string, unknown> = {},
  runner?: Runner,
): Promise<void> {
  const sql = "INSERT INTO audit_log (actor_user_id, action, entity_type, entity_id, details) VALUES ($1, $2, $3, $4, $5::jsonb)";
  const params = [actorId, action, entityType, entityId, JSON.stringify(details)];
  if (runner) await runner.query(sql, params);
  else await query(sql, params);
}

// ------------------------------------------------------------------ settings
export type PlatformSettings = {
  requireModeration: boolean;
  requireVerifiedRecipients: boolean;
  siteName: string;
};

export async function getSettings(): Promise<PlatformSettings> {
  const rows = await query<{ key: string; value: unknown }>("SELECT key, value FROM platform_settings");
  const m = new Map(rows.map((r) => [r.key, r.value]));
  return {
    requireModeration: m.get("require_moderation") === true,
    requireVerifiedRecipients: m.get("require_verified_recipients") === true,
    siteName: typeof m.get("site_name") === "string" ? (m.get("site_name") as string) : "DonaLink",
  };
}

export async function saveSettings(s: PlatformSettings): Promise<void> {
  const entries: [string, unknown][] = [
    ["require_moderation", s.requireModeration],
    ["require_verified_recipients", s.requireVerifiedRecipients],
    ["site_name", s.siteName],
  ];
  for (const [key, value] of entries) {
    await query(
      `INSERT INTO platform_settings (key, value) VALUES ($1, $2::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [key, JSON.stringify(value)],
    );
  }
}

// ------------------------------------------------------------------ overview
export type AdminOverview = {
  usersTotal: number;
  donors: number;
  recipients: number;
  pendingVerification: number;
  donationsActive: number;
  donationsPendingReview: number;
  requestsOpen: number;
  collectionsCompleted: number;
  itemsGivenAway: number;
  openReports: number;
  newUsers7d: number;
  newDonations7d: number;
};

export async function adminOverview(): Promise<AdminOverview> {
  const [r] = await query<Record<keyof AdminOverview, number>>(
    `SELECT
       (SELECT count(*)::int FROM users WHERE status <> 'deleted' AND role <> 'admin') AS "usersTotal",
       (SELECT count(*)::int FROM organizations WHERE kind = 'donor' AND deleted_at IS NULL) AS donors,
       (SELECT count(*)::int FROM organizations WHERE kind = 'recipient' AND deleted_at IS NULL) AS recipients,
       (SELECT count(*)::int FROM organizations WHERE kind = 'recipient' AND deleted_at IS NULL
          AND verification_status IN ('unverified', 'pending')) AS "pendingVerification",
       (SELECT count(*)::int FROM donations WHERE status = 'active') AS "donationsActive",
       (SELECT count(*)::int FROM donations WHERE status = 'pending_review') AS "donationsPendingReview",
       (SELECT count(*)::int FROM donation_requests WHERE status IN ('pending', 'negotiation', 'accepted', 'collection_scheduled')) AS "requestsOpen",
       (SELECT count(*)::int FROM donation_requests WHERE status = 'completed') AS "collectionsCompleted",
       (SELECT coalesce(sum(quantity), 0)::int FROM reserved_quantities WHERE status = 'fulfilled') AS "itemsGivenAway",
       (SELECT count(*)::int FROM reports WHERE status IN ('open', 'reviewing')) AS "openReports",
       (SELECT count(*)::int FROM users WHERE role <> 'admin' AND created_at > now() - interval '7 days') AS "newUsers7d",
       (SELECT count(*)::int FROM donations WHERE status NOT IN ('draft', 'deleted') AND created_at > now() - interval '7 days') AS "newDonations7d"`,
  );
  return r;
}

// ------------------------------------------------------------------ lists
export type Paged<T> = { rows: T[]; total: number; page: number; pages: number };

function paged<T>(rows: T[], total: number, page: number): Paged<T> {
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE)) };
}

const likeTerm = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export type AdminOrg = {
  id: string; kind: "donor" | "recipient"; type: string; name: string; registrationNumber: string | null;
  email: string | null; phone: string | null; website: string | null; city: string | null; postalCode: string | null;
  description: string | null; verification: "unverified" | "pending" | "verified" | "rejected"; createdAt: Date;
  members: number; donations: number; requests: number;
};

export async function listOrganizations(f: { q?: string; kind?: string; verification?: string; page: number }): Promise<Paged<AdminOrg>> {
  const where: string[] = ["o.deleted_at IS NULL"];
  const params: unknown[] = [];
  if (f.q) { params.push(likeTerm(f.q)); where.push(`(o.name ILIKE $${params.length} OR o.email ILIKE $${params.length} OR o.city ILIKE $${params.length} OR o.registration_number ILIKE $${params.length})`); }
  if (f.kind === "donor" || f.kind === "recipient") { params.push(f.kind); where.push(`o.kind = $${params.length}`); }
  if (f.verification && ["unverified", "pending", "verified", "rejected"].includes(f.verification)) { params.push(f.verification); where.push(`o.verification_status = $${params.length}`); }
  const w = where.join(" AND ");
  const [{ n }] = await query<{ n: number }>(`SELECT count(*)::int AS n FROM organizations o WHERE ${w}`, params);
  const rows = await query<{
    id: string; kind: "donor" | "recipient"; type: string; name: string; registration_number: string | null; email: string | null;
    phone: string | null; website: string | null; city: string | null; postal_code: string | null; description: string | null;
    verification_status: AdminOrg["verification"]; created_at: Date; members: number; donations: number; requests: number;
  }>(
    `SELECT o.id, o.kind, o.type, o.name, o.registration_number, o.email, o.phone, o.website, o.city, o.postal_code, o.description,
            o.verification_status, o.created_at,
            (SELECT count(*)::int FROM organization_members m WHERE m.org_id = o.id) AS members,
            (SELECT count(*)::int FROM donations d WHERE d.org_id = o.id AND d.status NOT IN ('draft', 'deleted')) AS donations,
            (SELECT count(*)::int FROM donation_requests r WHERE r.recipient_org_id = o.id) AS requests
       FROM organizations o
      WHERE ${w}
      ORDER BY (o.verification_status IN ('pending', 'unverified') AND o.kind = 'recipient') DESC, o.created_at DESC
      LIMIT ${ADMIN_PAGE_SIZE} OFFSET ${(f.page - 1) * ADMIN_PAGE_SIZE}`,
    params,
  );
  return paged(rows.map((r) => ({
    id: r.id, kind: r.kind, type: r.type, name: r.name, registrationNumber: r.registration_number, email: r.email, phone: r.phone,
    website: r.website, city: r.city, postalCode: r.postal_code, description: r.description, verification: r.verification_status,
    createdAt: r.created_at, members: r.members, donations: r.donations, requests: r.requests,
  })), n, f.page);
}

export type AdminUser = {
  id: string; email: string; fullName: string; role: "donor" | "recipient" | "admin"; status: "active" | "suspended" | "deleted";
  orgName: string | null; orgId: string | null; lastLoginAt: Date | null; createdAt: Date; deletionRequestedAt: Date | null;
};

export async function listUsers(f: { q?: string; role?: string; status?: string; page: number }): Promise<Paged<AdminUser>> {
  const where: string[] = ["u.status <> 'deleted'"];
  const params: unknown[] = [];
  if (f.q) { params.push(likeTerm(f.q)); where.push(`(u.email ILIKE $${params.length} OR u.full_name ILIKE $${params.length} OR o.name ILIKE $${params.length})`); }
  if (f.role && ["donor", "recipient", "admin"].includes(f.role)) { params.push(f.role); where.push(`u.role = $${params.length}`); }
  if (f.status && ["active", "suspended"].includes(f.status)) { params.push(f.status); where.push(`u.status = $${params.length}`); }
  const w = where.join(" AND ");
  const from = `FROM users u LEFT JOIN organization_members m ON m.user_id = u.id LEFT JOIN organizations o ON o.id = m.org_id`;
  const [{ n }] = await query<{ n: number }>(`SELECT count(DISTINCT u.id)::int AS n ${from} WHERE ${w}`, params);
  const rows = await query<{
    id: string; email: string; full_name: string; role: AdminUser["role"]; status: AdminUser["status"]; org_name: string | null;
    org_id: string | null; last_login_at: Date | null; created_at: Date; deletion_requested_at: Date | null;
  }>(
    `SELECT DISTINCT ON (u.created_at, u.id) u.id, u.email, u.full_name, u.role, u.status, o.name AS org_name, o.id AS org_id,
            u.last_login_at, u.created_at, u.deletion_requested_at
       ${from} WHERE ${w}
      ORDER BY u.created_at DESC, u.id
      LIMIT ${ADMIN_PAGE_SIZE} OFFSET ${(f.page - 1) * ADMIN_PAGE_SIZE}`,
    params,
  );
  return paged(rows.map((r) => ({
    id: r.id, email: r.email, fullName: r.full_name, role: r.role, status: r.status, orgName: r.org_name, orgId: r.org_id,
    lastLoginAt: r.last_login_at, createdAt: r.created_at, deletionRequestedAt: r.deletion_requested_at,
  })), n, f.page);
}

export type AdminDonation = {
  id: string; title: string; status: string; orgId: string; orgName: string; isIndividual: boolean; city: string | null;
  itemsCount: number; unitsAvailable: number; requests: number; reports: number; moderationNote: string | null;
  createdAt: Date; publishedAt: Date | null; deadline: string | null;
};

export async function listAdminDonations(f: { q?: string; status?: string; page: number }): Promise<Paged<AdminDonation>> {
  const where: string[] = ["d.status <> 'draft'"];
  const params: unknown[] = [];
  if (f.q) { params.push(likeTerm(f.q)); where.push(`(d.title ILIKE $${params.length} OR o.name ILIKE $${params.length} OR d.city ILIKE $${params.length})`); }
  if (f.status) { params.push(f.status); where.push(`d.status = $${params.length}`); }
  const w = where.join(" AND ");
  const [{ n }] = await query<{ n: number }>(`SELECT count(*)::int AS n FROM donations d JOIN organizations o ON o.id = d.org_id WHERE ${w}`, params);
  const rows = await query<{
    id: string; title: string; status: string; org_id: string; org_name: string; is_individual: boolean; city: string | null;
    items: number; units: number; requests: number; reports: number; moderation_note: string | null; created_at: Date;
    published_at: Date | null; collection_deadline: string | null;
  }>(
    `SELECT d.id, d.title, d.status, o.id AS org_id, o.name AS org_name, o.is_individual, d.city, d.moderation_note, d.created_at,
            d.published_at, to_char(d.collection_deadline, 'YYYY-MM-DD') AS collection_deadline,
            (SELECT count(*)::int FROM donation_items i WHERE i.donation_id = d.id) AS items,
            (SELECT coalesce(sum(i.quantity_available), 0)::int FROM donation_items i WHERE i.donation_id = d.id) AS units,
            (SELECT count(*)::int FROM donation_requests r WHERE r.donation_id = d.id) AS requests,
            (SELECT count(*)::int FROM reports rp WHERE rp.donation_id = d.id AND rp.status IN ('open', 'reviewing')) AS reports
       FROM donations d JOIN organizations o ON o.id = d.org_id
      WHERE ${w}
      ORDER BY (d.status = 'pending_review') DESC, d.created_at DESC
      LIMIT ${ADMIN_PAGE_SIZE} OFFSET ${(f.page - 1) * ADMIN_PAGE_SIZE}`,
    params,
  );
  return paged(rows.map((r) => ({
    id: r.id, title: r.title || "Untitled donation", status: r.status, orgId: r.org_id, orgName: r.org_name, isIndividual: r.is_individual,
    city: r.city, itemsCount: r.items, unitsAvailable: r.units, requests: r.requests, reports: r.reports, moderationNote: r.moderation_note,
    createdAt: r.created_at, publishedAt: r.published_at, deadline: r.collection_deadline,
  })), n, f.page);
}

export type AdminReport = {
  id: string; reason: string; details: string | null; status: "open" | "reviewing" | "resolved" | "dismissed";
  createdAt: Date; resolvedAt: Date | null; resolutionNote: string | null; reporterName: string | null;
  donationId: string | null; donationTitle: string | null; donationStatus: string | null; donorOrgName: string | null;
  organizationId: string | null; organizationName: string | null;
};

export async function listReports(f: { status?: string; page: number }): Promise<Paged<AdminReport>> {
  const params: unknown[] = [];
  let w = "TRUE";
  if (f.status === "open") w = "rp.status IN ('open', 'reviewing')";
  else if (f.status === "closed") w = "rp.status IN ('resolved', 'dismissed')";
  const [{ n }] = await query<{ n: number }>(`SELECT count(*)::int AS n FROM reports rp WHERE ${w}`, params);
  const rows = await query<{
    id: string; reason: string; details: string | null; status: AdminReport["status"]; created_at: Date; resolved_at: Date | null;
    resolution_note: string | null; reporter_name: string | null; donation_id: string | null; donation_title: string | null;
    donation_status: string | null; donor_org_name: string | null; organization_id: string | null; organization_name: string | null;
  }>(
    `SELECT rp.id, rp.reason, rp.details, rp.status, rp.created_at, rp.resolved_at, rp.resolution_note,
            u.full_name AS reporter_name, d.id AS donation_id, d.title AS donation_title, d.status AS donation_status,
            dorg.name AS donor_org_name, o.id AS organization_id, o.name AS organization_name
       FROM reports rp
       LEFT JOIN users u ON u.id = rp.reporter_user_id
       LEFT JOIN donations d ON d.id = rp.donation_id
       LEFT JOIN organizations dorg ON dorg.id = d.org_id
       LEFT JOIN organizations o ON o.id = rp.organization_id
      WHERE ${w}
      ORDER BY (rp.status IN ('open', 'reviewing')) DESC, rp.created_at DESC
      LIMIT ${ADMIN_PAGE_SIZE} OFFSET ${(f.page - 1) * ADMIN_PAGE_SIZE}`,
    params,
  );
  return paged(rows.map((r) => ({
    id: r.id, reason: r.reason, details: r.details, status: r.status, createdAt: r.created_at, resolvedAt: r.resolved_at,
    resolutionNote: r.resolution_note, reporterName: r.reporter_name, donationId: r.donation_id, donationTitle: r.donation_title || null,
    donationStatus: r.donation_status, donorOrgName: r.donor_org_name, organizationId: r.organization_id, organizationName: r.organization_name,
  })), n, f.page);
}

export type AuditRow = {
  id: number; action: string; entityType: string; entityId: string | null; details: Record<string, unknown>;
  actorName: string | null; createdAt: Date;
};

export async function listAudit(page: number): Promise<Paged<AuditRow>> {
  const [{ n }] = await query<{ n: number }>("SELECT count(*)::int AS n FROM audit_log");
  const rows = await query<{
    id: string; action: string; entity_type: string; entity_id: string | null; details: Record<string, unknown>; actor: string | null; created_at: Date;
  }>(
    `SELECT a.id::text, a.action, a.entity_type, a.entity_id, a.details, u.full_name AS actor, a.created_at
       FROM audit_log a LEFT JOIN users u ON u.id = a.actor_user_id
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT ${ADMIN_PAGE_SIZE} OFFSET ${(page - 1) * ADMIN_PAGE_SIZE}`,
  );
  return paged(rows.map((r) => ({
    id: Number(r.id), action: r.action, entityType: r.entity_type, entityId: r.entity_id, details: r.details,
    actorName: r.actor, createdAt: r.created_at,
  })), n, page);
}

/** The three queues an administrator works through; cheap enough to run on every admin page view (sidebar badges). */
export async function adminQueueCounts(): Promise<{ organizations: number; donations: number; reports: number }> {
  const row = await maybeOne<{ organizations: number; donations: number; reports: number }>(
    `SELECT (SELECT count(*)::int FROM organizations WHERE kind = 'recipient' AND deleted_at IS NULL AND verification_status = 'pending') AS organizations,
            (SELECT count(*)::int FROM donations WHERE status = 'pending_review') AS donations,
            (SELECT count(*)::int FROM reports WHERE status IN ('open', 'reviewing')) AS reports`,
  );
  return row ?? { organizations: 0, donations: 0, reports: 0 };
}

export { todayISO };
