import { requireAdmin } from "@/lib/auth/session";
import { listOrganizations } from "@/lib/admin";
import { DONOR_TYPE_CONFIG, RECIPIENT_TYPE_INFO, VERIFICATION_INFO, type DonorType, type RecipientType } from "@/lib/constants";
import { formatDateShort } from "@/lib/dates";
import { Badge, Card, EmptyState, PageHeader, Pagination } from "@/components/ui";
import { AdminFilters, pageHref, pageNum } from "@/components/admin/filters";
import { VerificationForm } from "@/components/admin/admin-forms";

export const metadata = { title: "Organizations · Administration" };

export default async function AdminOrganizationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const page = pageNum(sp.page);
  const res = await listOrganizations({ q: sp.q?.slice(0, 80), kind: sp.kind, verification: sp.verification, page });
  const typeLabel = (kind: string, type: string) =>
    kind === "donor" ? DONOR_TYPE_CONFIG[type as DonorType]?.label ?? type : RECIPIENT_TYPE_INFO[type as RecipientType]?.label ?? type;

  return (
    <>
      <PageHeader title="Organizations" subtitle={`${res.total} organization${res.total === 1 ? "" : "s"}. Recipients waiting for verification come first.`} />
      <AdminFilters
        q={sp.q ?? ""} searchLabel="Name, e-mail, city or registration number" resetHref="/admin/organizations"
        selects={[
          { name: "kind", label: "Role", value: sp.kind, options: [{ value: "donor", label: "Donors" }, { value: "recipient", label: "Recipients" }] },
          { name: "verification", label: "Verification", value: sp.verification, options: Object.entries(VERIFICATION_INFO).map(([value, v]) => ({ value, label: v.label })) },
        ]}
      />
      {res.rows.length === 0 ? (
        <EmptyState icon="building-2" title="No organization matches">Try removing a filter.</EmptyState>
      ) : (
        <ul className="grid gap-4">
          {res.rows.map((o) => {
            const v = VERIFICATION_INFO[o.verification];
            return (
              <li key={o.id}>
                <Card className="grid gap-4 p-5 lg:grid-cols-[1fr_20rem]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold">{o.name}</h2>
                      <Badge tone={o.kind === "donor" ? "info" : "green"}>{o.kind === "donor" ? "Donor" : "Recipient"} · {typeLabel(o.kind, o.type)}</Badge>
                      {o.kind === "recipient" && <Badge tone={v.tone}>{v.label}</Badge>}
                    </div>
                    <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm text-sand-700 sm:grid-cols-2">
                      <div><dt className="inline text-sand-500">E-mail: </dt><dd className="inline break-all">{o.email ?? "—"}</dd></div>
                      <div><dt className="inline text-sand-500">Phone: </dt><dd className="inline">{o.phone ?? "—"}</dd></div>
                      <div><dt className="inline text-sand-500">City: </dt><dd className="inline">{[o.postalCode, o.city].filter(Boolean).join(" ") || "—"}</dd></div>
                      <div><dt className="inline text-sand-500">Registration no.: </dt><dd className="inline">{o.registrationNumber ?? "—"}</dd></div>
                      <div><dt className="inline text-sand-500">Website: </dt><dd className="inline break-all">{o.website ?? "—"}</dd></div>
                      <div><dt className="inline text-sand-500">Joined: </dt><dd className="inline">{formatDateShort(o.createdAt.toISOString().slice(0, 10))}</dd></div>
                    </dl>
                    {o.description && <p className="mt-3 line-clamp-3 text-sm text-sand-700">{o.description}</p>}
                    <p className="mt-3 text-sm text-sand-500">{o.members} member{o.members === 1 ? "" : "s"} · {o.donations} donation{o.donations === 1 ? "" : "s"} · {o.requests} request{o.requests === 1 ? "" : "s"}</p>
                  </div>
                  <div>
                    {o.kind === "recipient" ? (
                      <VerificationForm key={`${o.id}-${o.verification}`} orgId={o.id} status={o.verification} />
                    ) : (
                      <p className="text-sm text-sand-500">Donors do not need verification.</p>
                    )}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      <Pagination page={res.page} pages={res.pages} hrefFor={(p) => pageHref("/admin/organizations", sp, p)} />
    </>
  );
}
