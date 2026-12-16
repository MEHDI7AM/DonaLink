import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { maybeOne, query } from "../db";
import { env } from "../env";

export const SESSION_COOKIE = "dl_session";

export type Role = "donor" | "recipient" | "admin";

export type SessionOrg = {
  id: string;
  kind: "donor" | "recipient";
  type: string;
  name: string;
  isIndividual: boolean;
  verificationStatus: "unverified" | "pending" | "verified" | "rejected";
  addressLine: string | null;
  postalCode: string | null;
  city: string | null;
  departmentCode: string | null;
  lat: number | null;
  lng: number | null;
};

export type SessionUser = {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  org: SessionOrg | null;
};

export const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const ua = ((await headers()).get("user-agent") ?? "").slice(0, 300);
  const expires = new Date(Date.now() + env.sessionDays * 86_400_000);
  await query("INSERT INTO sessions (user_id, token_hash, user_agent, expires_at) VALUES ($1, $2, $3, $4)", [
    userId,
    sha256(token),
    ua,
    expires,
  ]);
  await query("UPDATE users SET last_login_at = now() WHERE id = $1", [userId]);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.isProd,
    path: "/",
    expires,
  });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await query("DELETE FROM sessions WHERE token_hash = $1", [sha256(token)]);
  jar.delete(SESSION_COOKIE);
}

/** Kill every session of a user (password change / reset, suspension, deletion). */
export async function destroyAllSessions(userId: string): Promise<void> {
  await query("DELETE FROM sessions WHERE user_id = $1", [userId]);
}

type Row = {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  org_id: string | null;
  kind: "donor" | "recipient" | null;
  type: string | null;
  org_name: string | null;
  verification_status: SessionOrg["verificationStatus"] | null;
  address_line: string | null;
  postal_code: string | null;
  city: string | null;
  department_code: string | null;
  lat: number | null;
  lng: number | null;
};

/** Current user (or null). Memoised per request. */
export const getSession = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const row = await maybeOne<Row>(
    `SELECT u.id, u.email, u.full_name, u.role,
            o.id AS org_id, o.kind, o.type, o.name AS org_name, o.verification_status,
            o.address_line, o.postal_code, o.city, o.department_code, o.lat, o.lng
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN organization_members m ON m.user_id = u.id
       LEFT JOIN organizations o ON o.id = m.org_id AND o.deleted_at IS NULL
      WHERE s.token_hash = $1 AND s.expires_at > now() AND u.status = 'active'`,
    [sha256(token)],
  );
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    org: row.org_id
      ? {
          id: row.org_id,
          kind: row.kind!,
          type: row.type!,
          name: row.org_name!,
          isIndividual: row.type === "individual",
          verificationStatus: row.verification_status!,
          addressLine: row.address_line,
          postalCode: row.postal_code,
          city: row.city,
          departmentCode: row.department_code,
          lat: row.lat,
          lng: row.lng,
        }
      : null,
  };
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getSession();
  if (!user) redirect("/login");
  return user;
}

export function homeFor(role: Role): string {
  return role === "admin" ? "/admin" : "/dashboard";
}

/** Require a donor or recipient account that has an organisation. */
export async function requireOrgUser(kind?: "donor" | "recipient"): Promise<SessionUser & { org: SessionOrg }> {
  const user = await requireUser();
  if (user.role === "admin" || !user.org) redirect(homeFor(user.role));
  if (kind && user.org.kind !== kind) redirect("/dashboard");
  return user as SessionUser & { org: SessionOrg };
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/dashboard");
  return user;
}
