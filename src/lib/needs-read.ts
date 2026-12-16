/** What recipients are looking for, as seen by donors (spec §12: "Donors should be able to discover these needs"). */
import { descendantIds, loadCategories } from "./categories";
import type { Condition } from "./constants";
import { todayISO } from "./dates";
import { query } from "./db";
import { haversineSql } from "./geo";

export const NEEDS_PAGE_SIZE = 12;

export type PublicNeed = {
  id: string;
  title: string;
  description: string | null;
  categoryId: string;
  categoryName: string;
  parentName: string | null;
  quantity: number;
  unit: string;
  minCondition: Condition;
  radiusKm: number | null;
  deadline: string | null;
  transport: "none" | "preferred" | "required";
  orgId: string;
  orgName: string;
  orgCity: string | null;
  verified: boolean;
  distanceKm: number | null;
};

export type NeedFilters = { categoryId?: string; q?: string; maxKm?: number | null; page?: number; pageSize?: number };

/** Active needs of recipient organizations that still have a member able to answer, nearest first when the viewer has a position. */
export async function listPublicNeeds(
  f: NeedFilters,
  from: { lat: number | null; lng: number | null },
): Promise<{ rows: PublicNeed[]; total: number; page: number; pages: number }> {
  const size = f.pageSize ?? NEEDS_PAGE_SIZE;
  const page = Math.max(1, f.page ?? 1);
  const params: unknown[] = [todayISO()];
  const hasOrigin = from.lat !== null && from.lng !== null;
  let distance = "NULL::float8";
  if (hasOrigin) {
    params.push(from.lat, from.lng);
    distance = haversineSql("o.lat", "o.lng", "$2", "$3");
  }
  const where = [
    "n.status = 'active'",
    "(n.deadline IS NULL OR n.deadline >= $1::date)",
    "EXISTS (SELECT 1 FROM organization_members m JOIN users u ON u.id = m.user_id WHERE m.org_id = o.id AND u.status = 'active')",
  ];
  if (f.categoryId) {
    const data = await loadCategories();
    if (data.byId.has(f.categoryId)) {
      params.push(descendantIds(data, f.categoryId));
      where.push(`n.category_id = ANY($${params.length}::uuid[])`);
    }
  }
  if (f.q) {
    params.push(`%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    where.push(`(n.title ILIKE $${params.length} OR n.description ILIKE $${params.length} OR o.name ILIKE $${params.length})`);
  }
  if (hasOrigin) {
    // Always reference the origin (even without a km limit) so every parameter is used by the count query too.
    params.push(f.maxKm ?? null);
    where.push(`($${params.length}::int IS NULL OR (${distance}) <= $${params.length}::int)`);
  }
  const base = `FROM organization_needs n
     JOIN organizations o ON o.id = n.org_id AND o.kind = 'recipient' AND o.deleted_at IS NULL
     JOIN categories c ON c.id = n.category_id
     LEFT JOIN categories p ON p.id = c.parent_id
    WHERE ${where.join(" AND ")}`;
  const [{ n: total }] = await query<{ n: number }>(`SELECT count(*)::int AS n ${base}`, params);
  const rows = await query<{
    id: string; title: string; description: string | null; category_id: string; category_name: string; parent_name: string | null;
    quantity: number; unit: string; min_condition: Condition; radius_km: number | null; deadline: string | null;
    transport: PublicNeed["transport"]; org_id: string; org_name: string; org_city: string | null; verified: boolean; distance_km: number | null;
  }>(
    `SELECT n.id, n.title, n.description, n.category_id, c.name AS category_name, p.name AS parent_name, n.quantity, n.unit, n.min_condition,
            n.radius_km, to_char(n.deadline, 'YYYY-MM-DD') AS deadline, n.transport, o.id AS org_id, o.name AS org_name, o.city AS org_city,
            (o.verification_status = 'verified') AS verified, ${distance} AS distance_km
       ${base}
      ORDER BY ${hasOrigin ? "distance_km ASC NULLS LAST," : ""} n.created_at DESC, n.id
      LIMIT ${size} OFFSET ${(page - 1) * size}`,
    params,
  );
  return {
    total, page, pages: Math.max(1, Math.ceil(total / size)),
    rows: rows.map((r) => ({
      id: r.id, title: r.title, description: r.description, categoryId: r.category_id, categoryName: r.category_name, parentName: r.parent_name,
      quantity: r.quantity, unit: r.unit, minCondition: r.min_condition, radiusKm: r.radius_km, deadline: r.deadline, transport: r.transport,
      orgId: r.org_id, orgName: r.org_name, orgCity: r.org_city, verified: r.verified, distanceKm: r.distance_km === null ? null : Math.round(r.distance_km),
    })),
  };
}

/** One need, only if it is still open to donors (used to pre-fill the donation form). */
export async function getOpenNeed(id: string): Promise<{ id: string; title: string; categoryId: string; quantity: number; unit: string; minCondition: Condition } | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const [r] = await query<{ id: string; title: string; category_id: string; quantity: number; unit: string; min_condition: Condition }>(
    `SELECT n.id, n.title, n.category_id, n.quantity, n.unit, n.min_condition FROM organization_needs n
       JOIN organizations o ON o.id = n.org_id AND o.deleted_at IS NULL
      WHERE n.id = $1 AND n.status = 'active'`,
    [id],
  );
  return r ? { id: r.id, title: r.title, categoryId: r.category_id, quantity: r.quantity, unit: r.unit, minCondition: r.min_condition } : null;
}
