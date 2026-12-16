import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
import { requireOrgUser } from "@/lib/auth/session";
import { addDays, formatDate, todayISO } from "@/lib/dates";
import { query } from "@/lib/db";

export const metadata: Metadata = { title: "Calendar" };

type Row = { id: string; request_id: string; status: "proposed" | "confirmed"; date: string; start_time: string; end_time: string; title: string; other: string; mine: boolean; note: string | null };

export default async function CalendarPage() {
  const user = await requireOrgUser();
  const today = todayISO();
  const rows = await query<Row>(
    `SELECT a.id, a.request_id, a.status, a.date, a.start_time::text, a.end_time::text, d.title,
            CASE WHEN d.org_id = $1 THEN ro.name WHEN o.is_individual AND r.status NOT IN ('accepted','collection_scheduled','completed') THEN 'Private individual' ELSE o.name END AS other,
            (a.proposed_by_org_id = $1) AS mine, a.note
       FROM collection_appointments a
       JOIN donation_requests r ON r.id = a.request_id AND r.status IN ('accepted', 'collection_scheduled')
       JOIN donations d ON d.id = r.donation_id
       JOIN organizations o ON o.id = d.org_id JOIN organizations ro ON ro.id = r.recipient_org_id
      WHERE (d.org_id = $1 OR r.recipient_org_id = $1) AND a.status IN ('proposed', 'confirmed') AND a.date >= $2::date - 7
      ORDER BY a.date, a.start_time`,
    [user.org.id, addDays(today, 0)],
  );
  const awaiting = rows.filter((r) => r.status === "proposed" && !r.mine);
  const upcoming = rows.filter((r) => r.status === "confirmed" && r.date >= today);
  const overdue = rows.filter((r) => r.status === "confirmed" && r.date < today);
  const byDate = new Map<string, Row[]>();
  for (const r of upcoming) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);

  return (
    <>
      <PageHeader title="Calendar" subtitle="Your confirmed collections and dates waiting for an answer."
        actions={user.org.kind === "recipient" ? <Link href="/organization#availability" className="btn-secondary"><Icon name="calendar-clock" className="size-5" /> My availability</Link> : undefined} />

      {awaiting.length > 0 && (
        <section className="mb-8" aria-labelledby="await">
          <h2 id="await" className="mb-3 text-lg font-bold text-sand-900">Waiting for your answer</h2>
          <ul className="grid gap-2">
            {awaiting.map((r) => (
              <li key={r.id}><Link href={`/requests/${r.request_id}`} className="card flex flex-wrap items-center justify-between gap-2 p-4 ring-1 ring-warn-600/30 hover:shadow-md">
                <span><strong>{formatDate(r.date)}</strong>, {r.start_time.slice(0, 5)}–{r.end_time.slice(0, 5)} · {r.title}<span className="block text-sm text-sand-600">Proposed by {r.other}</span></span>
                <Badge tone="warn" icon="bell">Confirm</Badge></Link></li>
            ))}
          </ul>
        </section>
      )}

      {overdue.length > 0 && (
        <section className="mb-8" aria-labelledby="overdue">
          <h2 id="overdue" className="mb-3 text-lg font-bold text-sand-900">Collection date has passed</h2>
          <ul className="grid gap-2">
            {overdue.map((r) => (
              <li key={r.id}><Link href={`/requests/${r.request_id}`} className="card flex flex-wrap items-center justify-between gap-2 p-4 hover:shadow-md">
                <span><strong>{formatDate(r.date)}</strong> · {r.title}<span className="block text-sm text-sand-600">With {r.other}</span></span><Badge tone="info">Confirm the collection</Badge></Link></li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="up">
        <h2 id="up" className="mb-3 text-lg font-bold text-sand-900">Upcoming collections</h2>
        {upcoming.length === 0 ? (
          <EmptyState icon="calendar" title="Nothing scheduled">Once you and the other party agree on a date, it appears here.</EmptyState>
        ) : (
          <div className="grid gap-5">
            {[...byDate.entries()].map(([date, list]) => (
              <div key={date}>
                <h3 className="mb-2 flex items-center gap-2 font-bold text-sand-900">{formatDate(date)}{date === today && <Badge tone="green">Today</Badge>}</h3>
                <ul className="grid gap-2">
                  {list.map((r) => (
                    <li key={r.id}><Link href={`/requests/${r.request_id}`} className="card flex items-center gap-4 p-4 hover:shadow-md">
                      <span className="w-24 shrink-0 font-bold text-brand-700">{r.start_time.slice(0, 5)}–{r.end_time.slice(0, 5)}</span>
                      <span className="min-w-0"><strong className="block truncate">{r.title}</strong><span className="text-sm text-sand-600">With {r.other}</span></span></Link></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
