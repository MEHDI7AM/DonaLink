import { requireAdmin } from "@/lib/auth/session";
import { listAudit } from "@/lib/admin";
import { formatDateTime } from "@/lib/dates";
import { EmptyState, PageHeader, Pagination } from "@/components/ui";
import { pageHref, pageNum } from "@/components/admin/filters";

export const metadata = { title: "Audit log · Administration" };

export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const res = await listAudit(pageNum(sp.page));
  return (
    <>
      <PageHeader title="Audit log" subtitle="Every change made from the administration area, newest first." />
      {res.rows.length === 0 ? (
        <EmptyState icon="file" title="Nothing recorded yet">Moderation, verification and settings changes will appear here.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-sand-200 bg-white">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="border-b border-sand-200 bg-sand-50 text-sand-600">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">When</th>
                <th scope="col" className="px-4 py-3 font-semibold">Who</th>
                <th scope="col" className="px-4 py-3 font-semibold">What</th>
                <th scope="col" className="px-4 py-3 font-semibold">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand-100">
              {res.rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-sand-600">{formatDateTime(r.createdAt)}</td>
                  <td className="px-4 py-3">{r.actorName ?? "System"}</td>
                  <td className="px-4 py-3"><code className="rounded bg-sand-100 px-1.5 py-0.5">{r.action}</code></td>
                  <td className="px-4 py-3 text-sand-700">
                    {Object.entries(r.details).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => (
                      <span key={k} className="mr-3 inline-block"><span className="text-sand-500">{k}:</span> {typeof v === "object" ? JSON.stringify(v) : String(v)}</span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={res.page} pages={res.pages} hrefFor={(p) => pageHref("/admin/audit", sp, p)} />
    </>
  );
}
