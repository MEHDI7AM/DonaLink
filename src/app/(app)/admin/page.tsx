import Link from "next/link";
import { requireAdmin } from "@/lib/auth/session";
import { adminOverview, getSettings, listAudit } from "@/lib/admin";
import { Alert, Card, PageHeader, Section, Stat } from "@/components/ui";
import { timeAgo } from "@/lib/dates";

export const metadata = { title: "Administration" };

export default async function AdminOverviewPage() {
  await requireAdmin();
  const [o, settings, audit] = await Promise.all([adminOverview(), getSettings(), listAudit(1)]);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const todo = [
    { n: o.donationsPendingReview, label: plural(o.donationsPendingReview, "donation waiting for review", "donations waiting for review"), href: "/admin/donations?status=pending_review" },
    { n: o.pendingVerification, label: plural(o.pendingVerification, "recipient waiting for verification", "recipients waiting for verification"), href: "/admin/organizations?kind=recipient&verification=pending" },
    { n: o.openReports, label: plural(o.openReports, "open report", "open reports"), href: "/admin/reports?status=open" },
  ].filter((t) => t.n > 0);

  return (
    <>
      <PageHeader title="Administration" subtitle="What needs your attention, and how the platform is doing." />

      {todo.length === 0 ? (
        <Alert tone="green" title="Nothing is waiting for you" className="mb-6">The moderation queue, verifications and reports are all clear.</Alert>
      ) : (
        <Card className="mb-6 p-5">
          <h2 className="mb-3 text-lg font-bold">To do</h2>
          <ul className="grid gap-2">
            {todo.map((t) => (
              <li key={t.href}>
                <Link href={t.href} className="flex items-center justify-between rounded-xl bg-warn-50 px-4 py-3 font-semibold text-warn-900 hover:bg-warn-100">
                  <span>{t.label}</span>
                  <span aria-hidden>→</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Section title="Platform">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Donor organizations" value={o.donors} icon="gift" href="/admin/organizations?kind=donor" />
          <Stat label="Recipient organizations" value={o.recipients} icon="heart-handshake" href="/admin/organizations?kind=recipient" />
          <Stat label="Live donations" value={o.donationsActive} icon="package" href="/admin/donations?status=active" />
          <Stat label="Open requests" value={o.requestsOpen} icon="message" />
          <Stat label="Collections completed" value={o.collectionsCompleted} icon="check-circle" />
          <Stat label="Items given away" value={o.itemsGivenAway} icon="recycle" />
          <Stat label="New accounts, 7 days" value={o.newUsers7d} icon="users" href="/admin/users" />
          <Stat label="New donations, 7 days" value={o.newDonations7d} icon="sparkles" href="/admin/donations" />
        </div>
      </Section>

      <Section title="Rules in force" actions={<Link href="/admin/settings" className="btn-secondary btn-sm">Change</Link>} className="mt-8">
        <ul className="grid gap-1 text-sand-700">
          <li>New donations are {settings.requireModeration ? <b>reviewed before going online</b> : <b>published immediately</b>}.</li>
          <li>{settings.requireVerifiedRecipients ? <b>Only verified recipients</b> : <b>Every recipient</b>} can send requests.</li>
        </ul>
      </Section>

      <Section title="Latest changes" actions={<Link href="/admin/audit" className="btn-ghost btn-sm">Full log</Link>} className="mt-8">
        {audit.rows.length === 0 ? (
          <p className="text-sand-600">Nothing has been changed by an administrator yet.</p>
        ) : (
          <ul className="divide-y divide-sand-200 rounded-2xl border border-sand-200 bg-white">
            {audit.rows.slice(0, 6).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span><b>{r.actorName ?? "System"}</b> · {r.action}</span>
                <time className="text-sand-500" dateTime={r.createdAt.toISOString()}>{timeAgo(r.createdAt)}</time>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
