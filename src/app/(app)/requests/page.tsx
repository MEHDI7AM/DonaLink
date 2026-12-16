import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
import { requireOrgUser } from "@/lib/auth/session";
import { REQUEST_STATUS_INFO } from "@/lib/constants";
import { formatDateShort, timeAgo } from "@/lib/dates";
import { listRequests } from "@/lib/request-read";

export const metadata: Metadata = { title: "Requests" };

const FILTERS = [
  { key: "open", label: "In progress" },
  { key: "closed", label: "Closed" },
  { key: "all", label: "All" },
] as const;

export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ filter?: string; donation?: string }> }) {
  const user = await requireOrgUser();
  const sp = await searchParams;
  const filter = FILTERS.find((f) => f.key === sp.filter)?.key ?? "open";
  const rows = await listRequests(user.org.id, { filter, donationId: sp.donation });
  const isDonor = user.org.kind === "donor";
  const waiting = rows.filter((r) => r.action);

  return (
    <>
      <PageHeader
        title={isDonor ? "Requests for your donations" : "My requests"}
        subtitle={isDonor ? "Organizations that would like your donations." : "What you asked for, and where each request stands."}
        actions={!isDonor ? <Link href="/discover" className="btn-primary"><Icon name="search" className="size-5" /> Find donations</Link> : undefined}
      />

      {waiting.length > 0 && filter === "open" && (
        <section aria-label="Waiting for you" className="mb-6 rounded-2xl bg-warn-50 p-4 ring-1 ring-warn-600/25">
          <h2 className="mb-2 flex items-center gap-2 font-bold text-sand-900"><Icon name="bell" className="size-5 text-warn-600" /> {waiting.length} waiting for you</h2>
          <ul className="grid gap-1.5">
            {waiting.map((r) => (
              <li key={r.id}><Link href={`/requests/${r.id}`} className="font-semibold text-brand-800 hover:underline">{r.action}</Link> <span className="text-sand-700">· {r.donationTitle}</span></li>
            ))}
          </ul>
        </section>
      )}

      <nav aria-label="Filter requests" className="mb-5 flex gap-2">
        {FILTERS.map((f) => (
          <Link key={f.key} href={`/requests?filter=${f.key}${sp.donation ? `&donation=${sp.donation}` : ""}`} aria-current={f.key === filter ? "page" : undefined}
            className={`inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-semibold ${f.key === filter ? "border-brand-600 bg-brand-600 text-white" : "border-sand-300 bg-white text-sand-800 hover:bg-brand-50"}`}>
            {f.label}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <EmptyState icon="inbox" title={filter === "open" ? "No requests in progress" : "Nothing here yet"}
          action={!isDonor ? <Link href="/discover" className="btn-primary">Browse donations</Link> : <Link href="/my-donations/new" className="btn-primary">Publish a donation</Link>}>
          {isDonor ? "When an organization asks for one of your donations, it appears here." : "Find a donation that suits you and send your first request."}
        </EmptyState>
      ) : (
        <ul className="grid gap-3">
          {rows.map((r) => {
            const info = REQUEST_STATUS_INFO[r.status];
            return (
              <li key={r.id}>
                <Link href={`/requests/${r.id}`} className="card flex gap-4 p-4 transition-shadow hover:shadow-md">
                  {r.coverId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/images/${r.coverId}?size=thumb`} alt="" className="size-20 shrink-0 rounded-xl object-cover" />
                  ) : (
                    <span className="grid size-20 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-300"><Icon name="package" className="size-8" /></span>
                  )}
                  <div className="min-w-0 grow">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={info.tone}>{info.label}</Badge>
                      {r.action && <Badge tone="warn" icon="bell">{r.action}</Badge>}
                    </div>
                    <h2 className="mt-1 truncate text-lg font-bold text-sand-900">{r.donationTitle}</h2>
                    <p className="truncate text-sm text-sand-700">{r.summary}</p>
                    <p className="mt-1 text-sm text-sand-600">
                      {isDonor ? "From" : "Donor:"} <strong>{r.otherName}</strong>
                      {r.confirmedDate && <> · Collection {formatDateShort(r.confirmedDate)}{r.confirmedStart ? ` at ${r.confirmedStart}` : ""}</>} · updated {timeAgo(r.updatedAt)}
                    </p>
                  </div>
                  <Icon name="chevron-right" className="hidden size-5 shrink-0 self-center text-sand-400 sm:block" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
