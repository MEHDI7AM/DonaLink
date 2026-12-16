import { requireAdmin } from "@/lib/auth/session";
import { listUsers } from "@/lib/admin";
import { formatDateShort, timeAgo } from "@/lib/dates";
import { Badge, EmptyState, PageHeader, Pagination } from "@/components/ui";
import { AdminFilters, pageHref, pageNum } from "@/components/admin/filters";
import { UserStatusForm } from "@/components/admin/admin-forms";

export const metadata = { title: "Users · Administration" };

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const res = await listUsers({ q: sp.q?.slice(0, 80), role: sp.role, status: sp.status, page: pageNum(sp.page) });
  return (
    <>
      <PageHeader title="Users" subtitle={`${res.total} account${res.total === 1 ? "" : "s"}. Suspending an account signs the person out everywhere.`} />
      <AdminFilters
        q={sp.q ?? ""} searchLabel="Name, e-mail or organization" resetHref="/admin/users"
        selects={[
          { name: "role", label: "Role", value: sp.role, options: [{ value: "donor", label: "Donors" }, { value: "recipient", label: "Recipients" }, { value: "admin", label: "Administrators" }] },
          { name: "status", label: "Status", value: sp.status, options: [{ value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }] },
        ]}
      />
      {res.rows.length === 0 ? (
        <EmptyState icon="users" title="No user matches">Try removing a filter.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-sand-200 bg-white">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="border-b border-sand-200 bg-sand-50 text-sand-600">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Person</th>
                <th scope="col" className="px-4 py-3 font-semibold">Organization</th>
                <th scope="col" className="px-4 py-3 font-semibold">Last sign-in</th>
                <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand-100">
              {res.rows.map((u) => (
                <tr key={u.id} className="align-top">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-sand-900">{u.fullName}</div>
                    <div className="break-all text-sand-600">{u.email}</div>
                    <div className="text-xs text-sand-500">Joined {formatDateShort(u.createdAt.toISOString().slice(0, 10))}</div>
                  </td>
                  <td className="px-4 py-3">
                    {u.orgName ?? "—"}
                    <div className="mt-1"><Badge tone={u.role === "admin" ? "warn" : u.role === "donor" ? "info" : "green"}>{u.role}</Badge></div>
                  </td>
                  <td className="px-4 py-3 text-sand-600">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : "Never"}</td>
                  <td className="px-4 py-3">
                    <Badge tone={u.status === "active" ? "green" : "danger"}>{u.status === "active" ? "Active" : "Suspended"}</Badge>
                    {u.deletionRequestedAt && <div className="mt-1 text-xs text-warn-800">Asked to delete the account</div>}
                  </td>
                  <td className="px-4 py-3">
                    {u.role === "admin" || u.id === admin.id ? <span className="text-xs text-sand-500">—</span> : <UserStatusForm id={u.id} status={u.status} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={res.page} pages={res.pages} hrefFor={(p) => pageHref("/admin/users", sp, p)} />
    </>
  );
}
