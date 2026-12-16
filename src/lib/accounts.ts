/**
 * Account + organisation creation. One code path for registration, the seed script and tests.
 */
import { tx, pgCode, PG } from "./db";
import { hashPassword } from "./auth/password";
import { departmentFromPostal } from "./geo";
import { geocode } from "./geocode";

export class EmailTakenError extends Error {
  constructor() {
    super("An account with this e-mail address already exists.");
  }
}

export type NewAccount = {
  role: "donor" | "recipient";
  type: string;
  fullName: string;
  email: string;
  password?: string;
  passwordHash?: string;
  verification?: "unverified" | "pending" | "verified";
  org: {
    name: string;
    registrationNumber?: string | null;
    contactName?: string | null;
    phone?: string | null;
    website?: string | null;
    addressLine?: string | null;
    postalCode?: string | null;
    city?: string | null;
    description?: string | null;
    /** Provide to skip geocoding (seed data, tests). */
    lat?: number | null;
    lng?: number | null;
  };
  /** donor_profiles.details (type-specific registration answers) */
  details?: Record<string, unknown>;
  /** recipient_profiles extras */
  recipient?: { activities?: string | null; defaultRadiusKm?: number };
};

export async function createAccount(a: NewAccount): Promise<{ userId: string; orgId: string }> {
  const hash = a.passwordHash ?? (await hashPassword(a.password ?? ""));
  let lat = a.org.lat ?? null;
  let lng = a.org.lng ?? null;
  if (lat === null || lng === null) {
    const g = await geocode({ addressLine: a.org.addressLine, postalCode: a.org.postalCode, city: a.org.city });
    lat = g?.lat ?? null;
    lng = g?.lng ?? null;
  }
  const dept = departmentFromPostal(a.org.postalCode);
  const individual = a.role === "donor" && a.type === "individual";
  const verification = a.verification ?? (individual ? "unverified" : "pending");

  try {
    return await tx(async (c) => {
      const u = await c.query<{ id: string }>(
        "INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, $2, $3, $4) RETURNING id",
        [a.email.toLowerCase(), hash, a.fullName, a.role],
      );
      const userId = u.rows[0].id;
      const o = await c.query<{ id: string }>(
        `INSERT INTO organizations
           (kind, type, name, registration_number, contact_name, email, phone, website, address_line,
            postal_code, city, department_code, country, lat, lng, description, verification_status, verified_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'FR',$13,$14,$15,$16, CASE WHEN $16 = 'verified' THEN now() END)
         RETURNING id`,
        [
          a.role, a.type, a.org.name, a.org.registrationNumber ?? null, a.org.contactName ?? a.fullName, a.email.toLowerCase(),
          a.org.phone ?? null, a.org.website ?? null, a.org.addressLine ?? null, a.org.postalCode ?? null, a.org.city ?? null,
          dept, lat, lng, a.org.description ?? null, verification,
        ],
      );
      const orgId = o.rows[0].id;
      await c.query("INSERT INTO organization_members (org_id, user_id, role) VALUES ($1, $2, 'owner')", [orgId, userId]);
      if (a.role === "donor") {
        await c.query("INSERT INTO donor_profiles (org_id, details) VALUES ($1, $2)", [orgId, JSON.stringify(a.details ?? {})]);
      } else {
        await c.query("INSERT INTO recipient_profiles (org_id, activities, default_radius_km) VALUES ($1, $2, $3)", [
          orgId, a.recipient?.activities ?? null, a.recipient?.defaultRadiusKm ?? 50,
        ]);
      }
      return { userId, orgId };
    });
  } catch (err) {
    if (pgCode(err) === PG.uniqueViolation) throw new EmailTakenError();
    throw err;
  }
}
