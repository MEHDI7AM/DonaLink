import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DonationCard } from "@/components/donation-card";
import { Icon } from "@/components/icons";
import { NeedCard } from "@/components/need-card";
import { Alert, Badge, Card, EmptyState, PageHeader, Stat } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { todayISO } from "@/lib/dates";
import { query } from "@/lib/db";
import { parseFilters, searchDonations, viewerFrom } from "@/lib/donations";
import { loadMatchContext } from "@/lib/matching-context";
import { listPublicNeeds } from "@/lib/needs-read";
import { listRequests } from "@/lib/request-read";
import { REQUEST_STATUS_INFO } from "@/lib/constants";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const user = await requireUser();
  if (user.role === "admin") redirect("/admin");
  const org = user.org!;
  const today = todayISO();
  const isDonor = org.kind === "donor";

  const requests = await listRequests(org.id, { filter: "open" });
  const waiting = requests.filter((r) => r.action);
  const [upcoming] = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM collection_appointments a JOIN donation_requests r ON r.id = a.request_id JOIN donations d ON d.id = r.donation_id
      WHERE a.status = 'confirmed' AND a.date >= $2::date AND r.status = 'collection_scheduled' AND (d.org_id = $1 OR r.recipient_org_id = $1)`, [org.id, today]);

  if (isDonor) {
    const [s] = await query<{ active: number; items: number; given: number; drafts: number }>(
      `SELECT (SELECT count(*)::int FROM donations WHERE org_id = $1 AND status = 'active') AS active,
              (SELECT coalesce(sum(i.quantity_available), 0)::int FROM donation_items i JOIN donations d ON d.id = i.donation_id WHERE d.org_id = $1 AND d.status = 'active') AS items,
              (SELECT coalesce(sum(q.quantity), 0)::int FROM reserved_quantities q JOIN donation_items i ON i.id = q.item_id JOIN donations d ON d.id = i.donation_id WHERE d.org_id = $1 AND q.status = 'fulfilled') AS given,
              (SELECT count(*)::int FROM donations WHERE org_id = $1 AND status = 'draft') AS drafts`, [org.id]);
    const mine = await query<{ id: string; title: string; status: string; available: number }>(
      `SELECT d.id, d.title, d.status, coalesce((SELECT sum(quantity_available) FROM donation_items WHERE donation_id = d.id), 0)::int AS available
         FROM donations d WHERE d.org_id = $1 AND d.status IN ('active', 'draft', 'paused', 'pending_review') ORDER BY d.updated_at DESC LIMIT 4`, [org.id]);
    const wanted = await listPublicNeeds({ pageSize: 3 }, { lat: org.lat, lng: org.lng });
    return (
      <>
        <PageHeader title={`Hello, ${user.fullName.split(" ")[0]}`} subtitle={org.name}
          actions={<Link href="/my-donations/new" className="btn-primary"><Icon name="plus-circle" className="size-5" /> Publish a donation</Link>} />
        <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Donations online" value={s.active} icon="gift" href="/my-donations?filter=active" />
          <Stat label="Items available" value={s.items} icon="package" />
          <Stat label="Collections coming up" value={upcoming.n} icon="calendar-check" href="/calendar" />
          <Stat label="Items given away" value={s.given} icon="heart" hint="Thank you!" />
        </div>
        <WaitingList waiting={waiting} />
        <section aria-labelledby="mine">
          <div className="mb-3 flex items-end justify-between"><h2 id="mine" className="text-lg font-bold text-sand-900">Your donations</h2><Link href="/my-donations" className="text-sm font-semibold text-brand-700 hover:underline">See all</Link></div>
          {mine.length === 0 ? (
            <EmptyState icon="gift" title="Publish your first donation" action={<Link href="/my-donations/new" className="btn-primary">Get started</Link>}>It takes about five minutes.</EmptyState>
          ) : (
            <ul className="grid gap-2">
              {mine.map((d) => (
                <li key={d.id}><Link href={d.status === "draft" ? `/my-donations/${d.id}/edit` : `/donation/${d.id}`} className="card flex items-center justify-between gap-3 p-4 hover:shadow-md">
                  <span className="min-w-0"><strong className="block truncate">{d.title || "Untitled draft"}</strong><span className="text-sm text-sand-600">{d.available} available</span></span>
                  <Badge tone={d.status === "active" ? "green" : d.status === "draft" ? "sand" : "warn"}>{d.status === "pending_review" ? "In review" : d.status}</Badge></Link></li>
              ))}
            </ul>
          )}
        </section>
        {wanted.rows.length > 0 && (
          <section aria-labelledby="wanted" className="mt-8">
            <div className="mb-3 flex items-end justify-between">
              <div>
                <h2 id="wanted" className="text-lg font-bold text-sand-900">{org.lat !== null ? "Needed near you" : "What recipients need"}</h2>
                <p className="text-sm text-sand-600">Organizations are looking for these. Got something that fits?</p>
              </div>
              <Link href="/needs" className="text-sm font-semibold text-brand-700 hover:underline">See all {wanted.total}</Link>
            </div>
            <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{wanted.rows.map((n) => <li key={n.id} className="contents"><NeedCard n={n} compact /></li>)}</ul>
          </section>
        )}
      </>
    );
  }

  // ------------------------------------------------------------------------ recipient
  const ctx = await loadMatchContext(org.id);
  const [s] = await query<{ needs: number; saved: number; slots: number }>(
    `SELECT (SELECT count(*)::int FROM organization_needs WHERE org_id = $1 AND status = 'active') AS needs,
            (SELECT count(*)::int FROM saved_donations WHERE org_id = $1) AS saved,
            (SELECT count(*)::int FROM organization_availability WHERE org_id = $1) AS slots`, [org.id]);
  const recs = await searchDonations({ ...parseFilters({}), sort: ctx.needs.length > 0 ? "relevance" : "closest" }, viewerFrom(user), ctx);
  const picks = (ctx.needs.length > 0 ? recs.items.filter((c) => c.match) : recs.items).slice(0, 3);
  // "Recently published" and "Nearby" (spec §6), without repeating what is already shown above.
  const hasOrigin = org.lat !== null && org.lng !== null;
  const [recentAll, nearAll] = await Promise.all([
    searchDonations({ ...parseFilters({}), sort: "recent" }, viewerFrom(user), ctx),
    hasOrigin ? searchDonations({ ...parseFilters({}), sort: "closest", radius: 50 }, viewerFrom(user), ctx) : Promise.resolve(null),
  ]);
  const seen = new Set(picks.map((c) => c.id));
  const recent = recentAll.items.filter((c) => !seen.has(c.id)).slice(0, 3);
  recent.forEach((c) => seen.add(c.id));
  const nearby = (nearAll?.items ?? []).filter((c) => !seen.has(c.id)).slice(0, 3);
  const todo = [
    { done: org.verificationStatus === "verified" || org.verificationStatus === "pending", label: "Ask for your organization to be verified", href: "/organization#verification" },
    { done: s.slots > 0, label: "Tell us when you can collect", href: "/organization#availability" },
    { done: s.needs > 0, label: "Add what you are looking for", href: "/needs" },
  ];
  return (
    <>
      <PageHeader title={`Hello, ${user.fullName.split(" ")[0]}`} subtitle={org.name}
        actions={<Link href="/discover" className="btn-primary"><Icon name="search" className="size-5" /> Find donations</Link>} />
      {todo.some((t) => !t.done) && (
        <Card className="mb-8 p-5">
          <h2 className="mb-3 text-lg font-bold text-sand-900">Get the most out of DonaLink</h2>
          <ul className="grid gap-2">
            {todo.map((t) => (
              <li key={t.label}><Link href={t.href} className="flex min-h-11 items-center gap-3 rounded-xl px-2 hover:bg-sand-50">
                <span className={`grid size-6 place-items-center rounded-full ${t.done ? "bg-brand-600 text-white" : "border-2 border-sand-300"}`}>{t.done && <Icon name="check" className="size-4" />}</span>
                <span className={t.done ? "text-sand-500 line-through" : "font-semibold text-sand-900"}>{t.label}</span></Link></li>
            ))}
          </ul>
        </Card>
      )}
      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Requests in progress" value={requests.length} icon="inbox" href="/requests" />
        <Stat label="Collections coming up" value={upcoming.n} icon="calendar-check" href="/calendar" />
        <Stat label="Active needs" value={s.needs} icon="list-checks" href="/needs" />
        <Stat label="Saved donations" value={s.saved} icon="bookmark" href="/saved" />
      </div>
      <WaitingList waiting={waiting} />
      <section aria-labelledby="recs">
        <div className="mb-3 flex items-end justify-between">
          <div><h2 id="recs" className="text-lg font-bold text-sand-900">{ctx.needs.length > 0 ? "Matches for your needs" : "Donations near you"}</h2>
            {ctx.needs.length === 0 && <p className="text-sm text-sand-600">Add your needs and we will highlight the donations that fit.</p>}</div>
          <Link href="/discover" className="text-sm font-semibold text-brand-700 hover:underline">Browse all</Link>
        </div>
        {picks.length === 0 ? (
          <Alert tone="info">No matching donation right now. We will notify you as soon as one appears.</Alert>
        ) : (
          <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{picks.map((c) => <li key={c.id} className="contents"><DonationCard c={c} today={today} canSave /></li>)}</ul>
        )}
      </section>
      <DonationRow id="recent" title="Recently published" subtitle="The newest donations on the platform." href="/discover?sort=recent" items={recent} today={today} />
      {hasOrigin && <DonationRow id="nearby" title="Nearby" subtitle="Donations within 50 km of your organization." href="/discover?sort=closest&radius=50" items={nearby} today={today} />}
    </>
  );
}

function DonationRow({ id, title, subtitle, href, items, today }: { id: string; title: string; subtitle: string; href: string; items: Awaited<ReturnType<typeof searchDonations>>["items"]; today: string }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={id} className="mt-8">
      <div className="mb-3 flex items-end justify-between">
        <div><h2 id={id} className="text-lg font-bold text-sand-900">{title}</h2><p className="text-sm text-sand-600">{subtitle}</p></div>
        <Link href={href} className="text-sm font-semibold text-brand-700 hover:underline">See more</Link>
      </div>
      <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{items.map((c) => <li key={c.id} className="contents"><DonationCard c={c} today={today} canSave /></li>)}</ul>
    </section>
  );
}

function WaitingList({ waiting }: { waiting: Awaited<ReturnType<typeof listRequests>> }) {
  if (waiting.length === 0) return null;
  return (
    <section aria-labelledby="wait" className="mb-8 rounded-2xl bg-warn-50 p-5 ring-1 ring-warn-600/25">
      <h2 id="wait" className="mb-3 flex items-center gap-2 text-lg font-bold text-sand-900"><Icon name="bell" className="size-5 text-warn-600" /> Waiting for you</h2>
      <ul className="grid gap-2">
        {waiting.slice(0, 5).map((r) => (
          <li key={r.id}><Link href={`/requests/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 hover:shadow-md">
            <span><strong>{r.action}</strong><span className="block text-sm text-sand-600">{r.donationTitle} · {r.otherName}</span></span>
            <Badge tone={REQUEST_STATUS_INFO[r.status].tone}>{REQUEST_STATUS_INFO[r.status].label}</Badge></Link></li>
        ))}
      </ul>
    </section>
  );
}
