import Link from "next/link";
import { requireAdmin } from "@/lib/auth/session";
import { listReports } from "@/lib/admin";
import { DONATION_STATUS_INFO, REPORT_REASON_LABEL, type DonationStatus } from "@/lib/constants";
import { timeAgo } from "@/lib/dates";
import { Badge, Card, EmptyState, PageHeader, Pagination } from "@/components/ui";
import { AdminFilters, pageHref, pageNum } from "@/components/admin/filters";
import { ReportForm } from "@/components/admin/admin-forms";

export const metadata = { title: "Reports · Administration" };

const TONE = { open: "danger", reviewing: "warn", resolved: "green", dismissed: "sand" } as const;

export default async function AdminReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const status = sp.status === "open" || sp.status === "closed" ? sp.status : undefined;
  const res = await listReports({ status, page: pageNum(sp.page) });
  return (
    <>
      <PageHeader title="Reports" subtitle="Concerns raised by members about a listing." />
      <AdminFilters resetHref="/admin/reports" selects={[{ name: "status", label: "Show", value: status, options: [{ value: "open", label: "Needs attention" }, { value: "closed", label: "Closed" }] }]} />
      {res.rows.length === 0 ? (
        <EmptyState icon="flag" title="No reports here">Members can report a listing from its page.</EmptyState>
      ) : (
        <ul className="grid gap-4">
          {res.rows.map((r) => (
            <li key={r.id}>
              <Card className="grid gap-4 p-5 lg:grid-cols-[1fr_20rem]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={TONE[r.status]}>{r.status === "open" ? "New" : r.status === "reviewing" ? "Under review" : r.status === "resolved" ? "Resolved" : "Dismissed"}</Badge>
                    <span className="font-bold">{REPORT_REASON_LABEL[r.reason as keyof typeof REPORT_REASON_LABEL] ?? r.reason}</span>
                    <span className="text-sm text-sand-500">· {timeAgo(r.createdAt)}{r.reporterName ? ` · by ${r.reporterName}` : ""}</span>
                  </div>
                  {r.details && <p className="mt-2 whitespace-pre-line text-sand-800">{r.details}</p>}
                  {r.donationId && (
                    <p className="mt-3 text-sm text-sand-700">
                      About{" "}
                      <Link href={`/donation/${r.donationId}`} className="font-semibold underline">{r.donationTitle ?? "this donation"}</Link>
                      {r.donorOrgName ? ` from ${r.donorOrgName}` : ""}
                      {r.donationStatus && <> · <Badge tone={DONATION_STATUS_INFO[r.donationStatus as DonationStatus]?.tone ?? "sand"}>{DONATION_STATUS_INFO[r.donationStatus as DonationStatus]?.label ?? r.donationStatus}</Badge></>}
                      {" · "}<Link href={`/admin/donations?q=${encodeURIComponent(r.donationTitle ?? "")}`} className="underline">Moderate</Link>
                    </p>
                  )}
                  {r.organizationName && !r.donationId && <p className="mt-3 text-sm text-sand-700">About {r.organizationName}</p>}
                  {r.resolutionNote && <p className="mt-3 rounded-xl bg-sand-100 px-3 py-2 text-sm text-sand-800">Note: {r.resolutionNote}</p>}
                </div>
                <ReportForm key={`${r.id}-${r.status}`} id={r.id} status={r.status} />
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={res.page} pages={res.pages} hrefFor={(p) => pageHref("/admin/reports", sp, p)} />
    </>
  );
}
