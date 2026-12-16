/**
 * The periodic housekeeping job (run it every hour, or at least once a day):
 *  - listings past their collection deadline expire; requests nobody has accepted yet are cancelled;
 *  - donors are warned once, three days before a listing expires;
 *  - both sides get one reminder the day before a confirmed collection;
 *  - expired sessions, old read notifications, used reset links and stored e-mail bodies are purged.
 * Every step is idempotent, so running it twice (or two instances at once) never sends duplicates.
 */
import { query, tx } from "./db";
import { addDays, formatDateShort, formatTimeRange, todayISO } from "./dates";
import { notifyOrg } from "./notifications";
import { cancelOpenRequestsForDonation } from "./requests";

export type MaintenanceReport = {
  expired: number;
  requestsCancelled: number;
  expiryWarnings: number;
  collectionReminders: number;
  purged: { sessions: number; notifications: number; resetLinks: number; emails: number };
  errors: string[];
};

export const EXPIRY_WARNING_DAYS = 3;
export const NOTIFICATION_RETENTION_DAYS = 90;
export const EMAIL_RETENTION_DAYS = 30;

async function expireListings(today: string, report: MaintenanceReport) {
  const expired = await query<{ id: string; org_id: string; title: string }>(
    `UPDATE donations SET status = 'expired'
      WHERE status IN ('active', 'paused') AND collection_deadline IS NOT NULL AND collection_deadline < $1
      RETURNING id, org_id, title`,
    [today],
  );
  for (const d of expired) {
    report.expired++;
    // requests that were never accepted cannot be fulfilled in time; accepted ones keep their reservation
    report.requestsCancelled += await tx((c) =>
      cancelOpenRequestsForDonation(c, d.id, "The collection deadline has passed.", {
        statuses: ["pending", "negotiation"],
        headline: "This request was cancelled because the collection deadline has passed.",
      }),
    );
    await notifyOrg(d.org_id, {
      type: "donation_expiring",
      title: "Your donation has expired",
      body: `“${d.title || "Your donation"}” reached its collection deadline and is no longer visible. Edit its dates to publish it again.`,
      link: "/my-donations",
    });
  }
}

async function warnAboutExpiry(today: string, report: MaintenanceReport) {
  // re-arms itself when the donor extends the deadline: the stored warning time is then older than (new deadline − 3 days)
  const rows = await query<{ id: string; org_id: string; title: string; deadline: string }>(
    `UPDATE donations d SET expiry_warned_at = now()
      WHERE d.status = 'active' AND d.collection_deadline BETWEEN $1::date AND $2::date
        AND (d.expiry_warned_at IS NULL OR d.expiry_warned_at < (d.collection_deadline - $3::int)::timestamptz)
        AND EXISTS (SELECT 1 FROM donation_items i WHERE i.donation_id = d.id AND i.quantity_available > 0)
      RETURNING d.id, d.org_id, d.title, to_char(d.collection_deadline, 'YYYY-MM-DD') AS deadline`,
    [today, addDays(today, EXPIRY_WARNING_DAYS), EXPIRY_WARNING_DAYS],
  );
  for (const d of rows) {
    report.expiryWarnings++;
    await notifyOrg(d.org_id, {
      type: "donation_expiring",
      title: "Your donation expires soon",
      body: `“${d.title || "Your donation"}” can be requested until ${formatDateShort(d.deadline)}. Extend the dates if you still have it.`,
      link: `/my-donations/${d.id}/edit`,
    });
  }
}

async function remindCollections(today: string, report: MaintenanceReport) {
  const tomorrow = addDays(today, 1);
  const rows = await query<{
    request_id: string; start_time: string; end_time: string; recipient_org_id: string; donor_org_id: string; title: string;
  }>(
    `UPDATE collection_appointments a SET reminder_sent_at = now()
       FROM donation_requests r JOIN donations d ON d.id = r.donation_id
      WHERE a.request_id = r.id AND a.status = 'confirmed' AND r.status = 'collection_scheduled'
        AND a.date = $1::date AND a.reminder_sent_at IS NULL
      RETURNING a.request_id, a.start_time, a.end_time, r.recipient_org_id, d.org_id AS donor_org_id, d.title`,
    [tomorrow],
  );
  for (const r of rows) {
    report.collectionReminders++;
    const n = {
      type: "collection_reminder" as const,
      title: "Collection tomorrow",
      body: `Tomorrow, ${formatTimeRange(r.start_time, r.end_time)}: collection of “${r.title || "the donation"}”.`,
      link: `/requests/${r.request_id}`,
    };
    await Promise.all([notifyOrg(r.recipient_org_id, n), notifyOrg(r.donor_org_id, n)]);
  }
}

async function purge(report: MaintenanceReport) {
  report.purged.sessions = (await query("DELETE FROM sessions WHERE expires_at < now() RETURNING 1")).length;
  report.purged.notifications = (await query(
    "DELETE FROM notifications WHERE read_at IS NOT NULL AND created_at < now() - make_interval(days => $1) RETURNING 1",
    [NOTIFICATION_RETENTION_DAYS],
  )).length;
  report.purged.resetLinks = (await query(
    "DELETE FROM password_resets WHERE expires_at < now() - interval '1 day' OR used_at < now() - interval '1 day' RETURNING 1",
  )).length;
  report.purged.emails = (await query(
    "DELETE FROM email_outbox WHERE created_at < now() - make_interval(days => $1) RETURNING 1",
    [EMAIL_RETENTION_DAYS],
  )).length;
}

export async function runMaintenance(today: string = todayISO()): Promise<MaintenanceReport> {
  const report: MaintenanceReport = {
    expired: 0, requestsCancelled: 0, expiryWarnings: 0, collectionReminders: 0,
    purged: { sessions: 0, notifications: 0, resetLinks: 0, emails: 0 }, errors: [],
  };
  // one failing step must not stop the others
  for (const [name, step] of [
    ["expire", () => expireListings(today, report)],
    ["warn", () => warnAboutExpiry(today, report)],
    ["remind", () => remindCollections(today, report)],
    ["purge", () => purge(report)],
  ] as const) {
    try {
      await step();
    } catch (err) {
      report.errors.push(`${name}: ${(err as Error).message}`);
      console.error(`[maintenance] ${name} failed`, err);
    }
  }
  return report;
}
