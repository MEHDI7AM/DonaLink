import { query } from "./db";
import { env } from "./env";
import { NOTIFICATION_TYPES, type NotificationType } from "./constants";
import { sendMail } from "./mail";
import { defer } from "./defer";

export type NotifyInput = {
  type: NotificationType;
  title: string;
  body?: string;
  /** App-relative link, e.g. /requests/123 */
  link?: string;
  data?: Record<string, unknown>;
};

type PrefRow = { type: string; in_app: boolean; email: boolean };

/** In-app + e-mail preferences for one user. Everything defaults to ON until the user changes it. */
export async function getPreferences(userId: string): Promise<Record<NotificationType, { inApp: boolean; email: boolean }>> {
  const rows = await query<PrefRow>("SELECT type, in_app, email FROM notification_preferences WHERE user_id = $1", [userId]);
  const byType = new Map(rows.map((r) => [r.type, r]));
  const out = {} as Record<NotificationType, { inApp: boolean; email: boolean }>;
  for (const t of NOTIFICATION_TYPES) {
    const r = byType.get(t);
    out[t] = { inApp: r?.in_app ?? true, email: r?.email ?? true };
  }
  return out;
}

export async function setPreferences(userId: string, prefs: Partial<Record<NotificationType, { inApp: boolean; email: boolean }>>): Promise<void> {
  for (const [type, p] of Object.entries(prefs)) {
    if (!(NOTIFICATION_TYPES as readonly string[]).includes(type) || !p) continue;
    await query(
      `INSERT INTO notification_preferences (user_id, type, in_app, email) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, type) DO UPDATE SET in_app = EXCLUDED.in_app, email = EXCLUDED.email`,
      [userId, type, p.inApp, p.email],
    );
  }
}

function emailText(n: NotifyInput): string {
  const lines = [n.title, ""];
  if (n.body) lines.push(n.body, "");
  if (n.link) lines.push(`Open it here: ${env.appUrl}${n.link}`, "");
  lines.push(`— DonaLink`, `You can choose which e-mails you receive in your account settings: ${env.appUrl}/account`);
  return lines.join("\n");
}

/** Notify one user, honouring their preferences. Never throws. */
export async function notifyUser(userId: string, n: NotifyInput): Promise<void> {
  try {
    const rows = await query<{ email: string; status: string }>("SELECT email, status FROM users WHERE id = $1", [userId]);
    const user = rows[0];
    if (!user || user.status !== "active") return;
    const pref = (await getPreferences(userId))[n.type];
    if (pref.inApp) {
      await query("INSERT INTO notifications (user_id, type, title, body, link, data) VALUES ($1, $2, $3, $4, $5, $6)", [
        userId,
        n.type,
        n.title,
        n.body ?? null,
        n.link ?? null,
        JSON.stringify(n.data ?? {}),
      ]);
    }
    if (pref.email) {
      void defer(() => sendMail({ to: user.email, subject: n.title, text: emailText(n), userId }));
    }
  } catch (err) {
    console.error("[notify] failed", (err as Error).message);
  }
}

/** Notify every member of an organisation (optionally except the person who caused the event). */
export async function notifyOrg(orgId: string, n: NotifyInput, exceptUserId?: string): Promise<void> {
  const members = await query<{ user_id: string }>("SELECT user_id FROM organization_members WHERE org_id = $1", [orgId]);
  await Promise.all(members.filter((m) => m.user_id !== exceptUserId).map((m) => notifyUser(m.user_id, n)));
}

export async function unreadCount(userId: string): Promise<number> {
  const r = await query<{ n: number }>("SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL", [userId]);
  return r[0]?.n ?? 0;
}
