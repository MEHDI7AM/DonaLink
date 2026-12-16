import Link from "next/link";
import { requireAdmin } from "@/lib/auth/session";
import { listAdminDonations } from "@/lib/admin";
import { DONATION_STATUS_INFO, type DonationStatus } from "@/lib/constants";
import { formatDateShort, timeAgo } from "@/lib/dates";
import { Badge, Card, EmptyState, PageHeader, Pagination } from "@/components/ui";
import { AdminFilters, pageHref, pageNum } from "@/components/admin/filters";
import { DonationModerationForm } from "@/components/admin/admin-forms";

export const metadata = { title: "Donations · Administration" };

export default async function AdminDonationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const status = sp.status && sp.status in DONATION_STATUS_INFO && sp.status !== "draft" ? sp.status : undefined;
  const res = await listAdminDonations({ q: sp.q?.slice(0, 80), status, page: pageNum(sp.page) });
  return (
    <>
      <PageHeader title="Donations" subtitle="Approve new listings, or take down anything that should not be online." />
      <AdminFilters
        q={sp.q ?? ""} searchLabel="Title, donor or city" resetHref="/admin/donations"
        selects={[{ name: "status", label: "Status", value: status, options: Object.entries(DONATION_STATUS_INFO).filter(([k]) => k !== "draft" && k !== "deleted").map(([value, v]) => ({ value, label: v.label })) }]}
      />
      {res.rows.length === 0 ? (
        <EmptyState icon="gift" title="No donation matches">Try removing a filter.</EmptyState>
      ) : (
        <ul className="grid gap-4">
          {res.rows.map((d) => {
            const st = DONATION_STATUS_INFO[d.status as DonationStatus] ?? { label: d.status, tone: "sand" as const };
            return (
              <li key={d.id}>
                <Card className="grid gap-4 p-5 lg:grid-cols-[1fr_20rem]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold"><Link href={`/donation/${d.id}`} className="hover:underline">{d.title}</Link></h2>
                      <Badge tone={st.tone}>{st.label}</Badge>
                      {d.reports > 0 && <Badge tone="danger" icon="flag">{d.reports} open report{d.reports === 1 ? "" : "s"}</Badge>}
                    </div>
                    <p className="mt-1 text-sm text-sand-700">
                      {d.orgName}{d.isIndividual ? " (private individual)" : ""}{d.city ? ` · ${d.city}` : ""}
                    </p>
                    <p className="mt-1 text-sm text-sand-500">
                      {d.itemsCount} product{d.itemsCount === 1 ? "" : "s"} · {d.unitsAvailable} unit{d.unitsAvailable === 1 ? "" : "s"} available · {d.requests} request{d.requests === 1 ? "" : "s"}
                      {d.deadline ? ` · collect before ${formatDateShort(d.deadline)}` : ""} · created {timeAgo(d.createdAt)}
                    </p>
                    {d.moderationNote && <p className="mt-2 rounded-xl bg-danger-50 px-3 py-2 text-sm text-danger-900">Moderator note: {d.moderationNote}</p>}
                  </div>
                  <DonationModerationForm key={`${d.id}-${d.status}`} id={d.id} status={d.status} />
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      <Pagination page={res.page} pages={res.pages} hrefFor={(p) => pageHref("/admin/donations", sp, p)} />
    </>
  );
}
