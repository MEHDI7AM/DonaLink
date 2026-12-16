import type { Metadata } from "next";
import Link from "next/link";
import { deleteDonationAction, pauseDonationAction, resumeDonationAction } from "@/actions/donations";
import { ActionForm, ConfirmSubmit, SubmitButton } from "@/components/action-form";
import { Icon } from "@/components/icons";
import { Alert, Badge, EmptyState, PageHeader } from "@/components/ui";
import { requireOrgUser } from "@/lib/auth/session";
import { DONATION_STATUS_INFO, type DonationStatus } from "@/lib/constants";
import { formatDateShort, timeAgo } from "@/lib/dates";
import { query } from "@/lib/db";

export const metadata: Metadata = { title: "My donations" };

type Row = {
  id: string; title: string | null; status: DonationStatus; city: string | null; created_at: Date; updated_at: Date; collection_deadline: string | null;
  cover_id: string | null; items: number; total: number; available: number; open_requests: number; pending_requests: number;
};

const FILTERS: { key: string; label: string; statuses: DonationStatus[] | null }[] = [
  { key: "all", label: "All", statuses: null },
  { key: "active", label: "Online", statuses: ["active", "pending_review"] },
  { key: "draft", label: "Drafts", statuses: ["draft"] },
  { key: "paused", label: "Deactivated", statuses: ["paused"] },
  { key: "closed", label: "Closed", statuses: ["completed", "expired", "removed"] },
];

export default async function MyDonationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireOrgUser("donor");
  const sp = await searchParams;
  const rows = await query<Row>(
    `SELECT d.id, d.title, d.status, d.city, d.created_at, d.updated_at, d.collection_deadline,
            (SELECT id FROM product_images WHERE donation_id = d.id ORDER BY is_cover DESC, sort_order LIMIT 1) AS cover_id,
            (SELECT count(*)::int FROM donation_items WHERE donation_id = d.id) AS items,
            (SELECT coalesce(sum(quantity_total), 0)::int FROM donation_items WHERE donation_id = d.id) AS total,
            (SELECT coalesce(sum(quantity_available), 0)::int FROM donation_items WHERE donation_id = d.id) AS available,
            (SELECT count(*)::int FROM donation_requests WHERE donation_id = d.id AND status IN ('pending','accepted','negotiation','collection_scheduled')) AS open_requests,
            (SELECT count(*)::int FROM donation_requests WHERE donation_id = d.id AND status = 'pending') AS pending_requests
       FROM donations d WHERE d.org_id = $1 AND d.status <> 'deleted' ORDER BY d.updated_at DESC`,
    [user.org.id],
  );
  const filter = FILTERS.find((f) => f.key === sp.filter) ?? FILTERS[0];
  const shown = filter.statuses ? rows.filter((r) => filter.statuses!.includes(r.status)) : rows;
  const countFor = (f: (typeof FILTERS)[number]) => (f.statuses ? rows.filter((r) => f.statuses!.includes(r.status)).length : rows.length);

  return (
    <>
      <PageHeader
        title="My donations"
        subtitle="Everything you have published, and who has asked for it."
        actions={<Link href="/my-donations/new" className="btn-primary"><Icon name="plus-circle" className="size-5" /> Publish a donation</Link>}
      />

      {sp.published && <Alert tone="green" title="Your donation is online!" className="mb-4">Recipients nearby can now see it. We will notify you as soon as someone requests it.</Alert>}
      {sp.review && <Alert tone="info" title="Sent for review" className="mb-4">Our team checks new donations before they appear. You will be notified once it is online.</Alert>}
      {sp.saved && <Alert tone="green" className="mb-4">Your changes are saved.</Alert>}
      {sp.draft && <Alert tone="green" className="mb-4">Draft saved. Continue it any time from the list below.</Alert>}

      {rows.length === 0 ? (
        <EmptyState icon="gift" title="You have not published anything yet" action={<Link href="/my-donations/new" className="btn-primary">Publish your first donation</Link>}>
          Unused furniture, equipment or supplies can help a local association. It takes about five minutes.
        </EmptyState>
      ) : (
        <>
          <nav aria-label="Filter donations" className="mb-5 flex flex-wrap gap-2">
            {FILTERS.map((f) => {
              const n = countFor(f);
              const on = f.key === filter.key;
              if (n === 0 && !on && f.key !== "all") return null;
              return (
                <Link key={f.key} href={f.key === "all" ? "/my-donations" : `/my-donations?filter=${f.key}`} aria-current={on ? "page" : undefined}
                  className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-semibold ${on ? "border-brand-600 bg-brand-600 text-white" : "border-sand-300 bg-white text-sand-800 hover:bg-brand-50"}`}>
                  {f.label} <span className={on ? "text-white/80" : "text-sand-500"}>{n}</span>
                </Link>
              );
            })}
          </nav>
          {shown.length === 0 ? (
            <p className="rounded-xl bg-white p-6 text-center text-sand-600">Nothing here.</p>
          ) : (
            <ul className="grid gap-4">
              {shown.map((d) => {
                const info = DONATION_STATUS_INFO[d.status];
                const editable = !["removed", "completed"].includes(d.status);
                const href = d.status === "draft" ? `/my-donations/${d.id}/edit` : `/donation/${d.id}`;
                return (
                  <li key={d.id} className="card flex flex-col gap-4 p-4 sm:flex-row">
                    <Link href={href} className="block aspect-[4/3] w-full shrink-0 overflow-hidden rounded-xl bg-sand-100 sm:w-44" tabIndex={-1} aria-hidden="true">
                      {d.cover_id ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`/api/images/${d.cover_id}?size=thumb`} alt="" className="size-full object-cover" />
                      ) : (
                        <span className="grid size-full place-items-center text-brand-300"><Icon name="package" className="size-10" /></span>
                      )}
                    </Link>
                    <div className="flex min-w-0 grow flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={info.tone}>{info.label}</Badge>
                        {d.pending_requests > 0 && <Badge tone="warn" icon="inbox">{d.pending_requests} new request{d.pending_requests > 1 ? "s" : ""}</Badge>}
                        {d.status === "active" && d.collection_deadline && <Badge icon="clock">Until {formatDateShort(d.collection_deadline)}</Badge>}
                      </div>
                      <h2 className="text-lg font-bold text-sand-900">
                        <Link href={href} className="hover:underline">{d.title || "Untitled draft"}</Link>
                      </h2>
                      <p className="text-sm text-sand-600">
                        {d.items} product{d.items === 1 ? "" : "s"} · {d.available} of {d.total} still available{d.city ? ` · ${d.city}` : ""} · updated {timeAgo(d.updated_at)}
                      </p>
                      {d.open_requests > 0 && (
                        <Link href={`/requests?donation=${d.id}`} className="text-sm font-semibold text-brand-700 hover:underline">
                          {d.open_requests} open request{d.open_requests > 1 ? "s" : ""} →
                        </Link>
                      )}
                      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                        {editable && (
                          <Link href={`/my-donations/${d.id}/edit`} className="btn-secondary btn-sm"><Icon name="pencil" className="size-4" /> {d.status === "draft" ? "Continue" : "Edit"}</Link>
                        )}
                        {d.status === "active" && (
                          <ActionForm action={pauseDonationAction}>
                            <input type="hidden" name="id" value={d.id} />
                            <SubmitButton className="btn-ghost btn-sm" icon="eye-off">Deactivate</SubmitButton>
                          </ActionForm>
                        )}
                        {(d.status === "paused" || d.status === "expired") && (
                          <ActionForm action={resumeDonationAction}>
                            <input type="hidden" name="id" value={d.id} />
                            <SubmitButton className="btn-ghost btn-sm" icon="eye">Put back online</SubmitButton>
                          </ActionForm>
                        )}
                        {d.status !== "removed" && (
                          <ActionForm action={deleteDonationAction}>
                            <input type="hidden" name="id" value={d.id} />
                            <ConfirmSubmit className="btn-ghost btn-sm text-danger-700" icon="trash" message="Delete this donation? This cannot be undone.">Delete</ConfirmSubmit>
                          </ActionForm>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </>
  );
}
