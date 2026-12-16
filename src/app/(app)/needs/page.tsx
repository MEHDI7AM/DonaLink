import type { Metadata } from "next";
import { saveNeedAction, setNeedStatusAction } from "@/actions/needs";
import { ActionForm, ConfirmSubmit, Field, SubmitButton } from "@/components/action-form";
import { Input, Select, Textarea } from "@/components/controls";
import { Icon } from "@/components/icons";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
import { requireOrgUser } from "@/lib/auth/session";
import { loadCategories, topLevel } from "@/lib/categories";
import { CONDITION_INFO, CONDITIONS, UNITS, type Condition } from "@/lib/constants";
import { formatDate, todayISO } from "@/lib/dates";
import { query } from "@/lib/db";
import { DonorNeedsView } from "./donor-view";

export const metadata: Metadata = { title: "Needs" };

type Need = { id: string; title: string; description: string | null; category_id: string; quantity: number; unit: string; min_condition: Condition; radius_km: number | null; deadline: string | null; transport: string; status: string };

function NeedForm({ need, cats }: { need?: Need; cats: { value: string; label: string }[] }) {
  return (
    <ActionForm action={saveNeedAction} className="grid gap-4" resetOnSuccess={!need}>
      {need && <input type="hidden" name="id" value={need.id} />}
      <Field label="What do you need?" name="title" required><Input name="title" defaultValue={need?.title} maxLength={200} placeholder="e.g. Chairs for our workshop" /></Field>
      <Field label="Category" name="categoryId" required><Select name="categoryId" options={cats} placeholder="Choose…" defaultValue={need?.category_id ?? ""} /></Field>
      <div className="grid grid-cols-[1fr_9rem] gap-3">
        <Field label="How many?" name="quantity" required><Input name="quantity" type="number" min={1} inputMode="numeric" defaultValue={need?.quantity} /></Field>
        <Field label="Unit" name="unit"><Select name="unit" options={UNITS.map((u) => ({ value: u, label: u }))} defaultValue={need?.unit ?? "piece(s)"} /></Field>
      </div>
      <Field label="Minimum condition" name="minCondition" hint="We will not suggest anything worse than this.">
        <Select name="minCondition" options={CONDITIONS.map((c) => ({ value: c, label: CONDITION_INFO[c].label }))} defaultValue={need?.min_condition ?? "fair"} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Maximum distance (km)" name="radiusKm" hint="Optional. Otherwise your default radius."><Input name="radiusKm" type="number" min={1} inputMode="numeric" defaultValue={need?.radius_km ?? ""} /></Field>
        <Field label="Needed before" name="deadline" hint="Optional"><Input name="deadline" type="date" min={todayISO()} defaultValue={need?.deadline ?? ""} /></Field>
      </div>
      <Field label="Do you need transport?" name="transport">
        <Select name="transport" defaultValue={need?.transport ?? "none"} options={[{ value: "none", label: "No, we can collect" }, { value: "preferred", label: "Preferred" }, { value: "required", label: "Required (we cannot collect)" }]} />
      </Field>
      <Field label="More details" name="description" hint="Optional"><Textarea name="description" rows={2} defaultValue={need?.description ?? ""} /></Field>
      <SubmitButton className="btn-primary justify-self-start" pendingText="Saving…">{need ? "Save changes" : "Add this need"}</SubmitButton>
    </ActionForm>
  );
}

export default async function NeedsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireOrgUser();
  // Donors browse what recipients are looking for (spec §12); recipients manage their own list.
  if (user.org.kind === "donor") return <DonorNeedsView user={user} searchParams={await searchParams} />;
  const [needs, cats] = await Promise.all([
    query<Need>("SELECT id, title, description, category_id, quantity, unit, min_condition, radius_km, deadline, transport, status FROM organization_needs WHERE org_id = $1 AND status <> 'archived' ORDER BY (status = 'active') DESC, created_at DESC", [user.org.id]),
    loadCategories(),
  ]);
  const catOptions = topLevel(cats).flatMap((r) => [
    { value: r.id, label: `${r.name} (any)` },
    ...(cats.children.get(r.id) ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: `${r.name} › ${c.name}` })),
  ]);
  return (
    <>
      <PageHeader title="My needs" subtitle="Tell us what your organization is looking for. We suggest matching donations and notify you when one appears." />
      <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
        <section aria-label="Your needs">
          {needs.length === 0 ? (
            <EmptyState icon="list-checks" title="No needs yet">Add what you are looking for, for example “20 chairs” or “2 hospital beds”.</EmptyState>
          ) : (
            <ul className="grid gap-3">
              {needs.map((n) => (
                <li key={n.id} className="card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-bold text-sand-900">{n.quantity} × {n.title}</h2>
                      <p className="text-sm text-sand-600">{cats.byId.get(n.category_id)?.name} · at least {CONDITION_INFO[n.min_condition].label.toLowerCase()}{n.radius_km ? ` · within ${n.radius_km} km` : ""}{n.deadline ? ` · before ${formatDate(n.deadline)}` : ""}</p>
                    </div>
                    <Badge tone={n.status === "active" ? "green" : "sand"}>{n.status === "active" ? "Active" : "Fulfilled"}</Badge>
                  </div>
                  <details className="mt-3">
                    <summary className="inline-flex min-h-10 cursor-pointer items-center gap-2 font-semibold text-brand-700"><Icon name="pencil" className="size-4" /> Edit</summary>
                    <div className="mt-3 border-t border-sand-100 pt-4"><NeedForm need={n} cats={catOptions} /></div>
                  </details>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <ActionForm action={setNeedStatusAction} hideMessages>
                      <input type="hidden" name="id" value={n.id} />
                      {n.status === "active" ? <SubmitButton name="status" value="fulfilled" className="btn-ghost btn-sm" icon="check">Mark as fulfilled</SubmitButton> : <SubmitButton name="status" value="active" className="btn-ghost btn-sm">Reactivate</SubmitButton>}
                    </ActionForm>
                    <ActionForm action={setNeedStatusAction} hideMessages>
                      <input type="hidden" name="id" value={n.id} />
                      <ConfirmSubmit name="status" value="delete" message="Delete this need?" className="btn-ghost btn-sm text-danger-700" icon="trash">Delete</ConfirmSubmit>
                    </ActionForm>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <aside className="card self-start p-5"><h2 className="mb-4 text-lg font-bold text-sand-900">Add a need</h2><NeedForm cats={catOptions} /></aside>
      </div>
    </>
  );
}
