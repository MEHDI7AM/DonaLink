import type { Metadata } from "next";
import {
  addUnavailablePeriodAction, addWeeklySlotAction, deleteAvailabilityAction, requestVerificationAction, updateOrganizationAction,
} from "@/actions/organization";
import { ActionForm, ConfirmSubmit, Field, SubmitButton } from "@/components/action-form";
import { Checkbox, FormSection, Input, Select, Textarea } from "@/components/controls";
import { Icon } from "@/components/icons";
import { Alert, Badge, PageHeader } from "@/components/ui";
import { requireOrgUser } from "@/lib/auth/session";
import { loadCategories, topLevel } from "@/lib/categories";
import {
  DONOR_TYPE_CONFIG, RADII, RECIPIENT_TYPE_INFO, VERIFICATION_INFO, WEEKDAYS, type DonorType, type RecipientType,
} from "@/lib/constants";
import { query } from "@/lib/db";
import { describeRule } from "@/lib/scheduling";

export const metadata: Metadata = { title: "Organization profile" };

type OrgRow = {
  name: string; contact_name: string | null; registration_number: string | null; phone: string | null; website: string | null;
  address_line: string | null; postal_code: string | null; city: string | null; description: string | null; email: string | null;
};
type DonorRow = { details: Record<string, unknown>; typical_items: string | null; is_recurring_donor: boolean };
type RecipRow = {
  activities: string | null; beneficiaries: string | null; preferred_category_ids: string[]; default_radius_km: number;
  max_collection_capacity: number | null; capacity_unit: string; can_receive_large_deliveries: boolean; has_loading_facilities: boolean;
  can_collect_themselves: boolean; collection_notes: string | null;
};
type AvailRow = { id: string; kind: "available" | "unavailable"; date_start: string | null; date_end: string | null; weekdays: number[] | null; time_start: string | null; time_end: string | null; note: string | null };

export default async function OrganizationPage({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const user = await requireOrgUser();
  const org = user.org;
  const sp = await searchParams;
  const [orgRow] = await query<OrgRow>(
    "SELECT name, contact_name, registration_number, phone, website, address_line, postal_code, city, description, email FROM organizations WHERE id = $1",
    [org.id],
  );
  const isDonor = org.kind === "donor";
  const cfg = isDonor ? DONOR_TYPE_CONFIG[org.type as DonorType] : null;
  const donor = isDonor ? (await query<DonorRow>("SELECT details, typical_items, is_recurring_donor FROM donor_profiles WHERE org_id = $1", [org.id]))[0] : null;
  const recip = !isDonor ? (await query<RecipRow>("SELECT * FROM recipient_profiles WHERE org_id = $1", [org.id]))[0] : null;
  const avail = !isDonor ? await query<AvailRow>("SELECT id, kind, date_start, date_end, weekdays, time_start, time_end, note FROM organization_availability WHERE org_id = $1 ORDER BY kind, date_start NULLS FIRST, created_at", [org.id]) : [];
  const cats = await loadCategories();
  const v = VERIFICATION_INFO[org.verificationStatus];
  const typeLabel = isDonor ? cfg?.label : RECIPIENT_TYPE_INFO[org.type as RecipientType]?.label;

  return (
    <>
      <PageHeader
        title={org.isIndividual ? "Your profile" : "Organization profile"}
        subtitle={`${typeLabel ?? ""} — keep your details up to date so ${isDonor ? "recipients know who they are dealing with" : "donors can trust your requests"}.`}
        actions={!org.isIndividual && <Badge tone={v.tone as "green" | "sand" | "warn" | "danger"} icon={org.verificationStatus === "verified" ? "shield-check" : undefined}>{v.label}</Badge>}
      />
      {sp.welcome && (
        <Alert tone="green" title="Welcome to DonaLink!" className="mb-6">
          Your account is ready. {isDonor ? "Add a few details below, then publish your first donation." : "Tell donors what you do and set when you can receive donations — it makes matching much better."}
        </Alert>
      )}

      {!org.isIndividual && org.verificationStatus !== "verified" && (
        <div className="card mb-6 flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <p className="font-bold">{org.verificationStatus === "pending" ? "Verification in progress" : "Get your organization verified"}</p>
            <p className="text-sm text-sand-600">
              {org.verificationStatus === "pending"
                ? "An administrator is checking your details. You will be notified."
                : org.verificationStatus === "rejected"
                  ? "Your last verification was declined. Update your details and ask again."
                  : "A verified badge tells other users you are a genuine organization."}
            </p>
          </div>
          {org.verificationStatus !== "pending" && (
            <ActionForm action={requestVerificationAction}>
              <SubmitButton className="btn-secondary" icon="shield-check">Ask for verification</SubmitButton>
            </ActionForm>
          )}
        </div>
      )}

      <ActionForm action={updateOrganizationAction}>
        <FormSection title={org.isIndividual ? "About you" : "Organization details"}>
          <Field label={org.isIndividual ? "Your name" : (cfg?.nameLabel ?? "Organization name")} name="name" required>
            <Input name="name" defaultValue={orgRow.name} />
          </Field>
          {!org.isIndividual && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Contact person" name="contactName">
                <Input name="contactName" defaultValue={orgRow.contact_name ?? ""} />
              </Field>
              <Field label={cfg?.registrationLabel ?? "SIRET or RNA/W number"} name="registrationNumber" hint="Optional.">
                <Input name="registrationNumber" defaultValue={orgRow.registration_number ?? ""} />
              </Field>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone" name="phone" hint="Never shown publicly.">
              <Input name="phone" type="tel" defaultValue={orgRow.phone ?? ""} />
            </Field>
            {!org.isIndividual && (
              <Field label="Website" name="website">
                <Input name="website" defaultValue={orgRow.website ?? ""} placeholder="www.example.org" />
              </Field>
            )}
          </div>
          <Field label={org.isIndividual ? "Description (optional)" : isDonor ? "Description" : "What does your organization do?"} name="description">
            <Textarea name="description" rows={4} maxLength={1500} defaultValue={orgRow.description ?? ""} />
          </Field>
        </FormSection>

        <FormSection title="Address" description={org.isIndividual ? "Other users only see an approximate area (1–2 km) until you accept a request." : "Used for distances and the map. Donors' exact addresses are only shown to people who need them."}>
          <Field label="Street address" name="addressLine" required={!org.isIndividual}>
            <Input name="addressLine" defaultValue={orgRow.address_line ?? ""} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
            <Field label="Postal code" name="postalCode" required>
              <Input name="postalCode" inputMode="numeric" maxLength={5} defaultValue={orgRow.postal_code ?? ""} />
            </Field>
            <Field label="Town or city" name="city" required>
              <Input name="city" defaultValue={orgRow.city ?? ""} />
            </Field>
          </div>
        </FormSection>

        {isDonor && cfg && (
          <FormSection title="A little more about you" description="Optional — helps recipients understand what to expect.">
            {cfg.extraFields.map((f) => {
              const val = donor?.details?.[f.key];
              return (
                <Field key={f.key} label={f.label} name={`extra_${f.key}`}>
                  {f.type === "select" ? (
                    <Select name={`extra_${f.key}`} placeholder="Choose…" options={f.options ?? []} defaultValue={typeof val === "string" ? val : ""} />
                  ) : f.type === "boolean" ? (
                    <Checkbox name={`extra_${f.key}`} label="Yes" defaultChecked={val === true} />
                  ) : (
                    <Input name={`extra_${f.key}`} type={f.type === "number" ? "number" : "text"} min={f.type === "number" ? 0 : undefined} defaultValue={val === undefined ? "" : String(val)} />
                  )}
                </Field>
              );
            })}
            <Field label="What do you usually have to give?" name="typicalItems" hint="For example: hospital beds, office chairs, IT equipment.">
              <Input name="typicalItems" defaultValue={donor?.typical_items ?? ""} maxLength={500} />
            </Field>
            <Checkbox name="isRecurringDonor" label="I regularly have items to give" defaultChecked={donor?.is_recurring_donor} />
          </FormSection>
        )}

        {recip && (
          <>
            <FormSection title="Your activities and needs">
              <Field label="Your activities" name="activities" hint="Donors read this before accepting a request.">
                <Textarea name="activities" rows={3} maxLength={1500} defaultValue={recip.activities ?? ""} />
              </Field>
              <Field label="Who do you help?" name="beneficiaries">
                <Textarea name="beneficiaries" rows={2} maxLength={800} defaultValue={recip.beneficiaries ?? ""} />
              </Field>
              <div>
                <p className="label">Categories you are interested in</p>
                <p className="hint mb-2 mt-0">We highlight matching donations on your dashboard. For precise wishes, add items to <strong>My needs</strong>.</p>
                <div className="grid gap-1 sm:grid-cols-2">
                  {topLevel(cats).map((c) => (
                    <Checkbox key={c.id} name="preferredCategoryIds" value={c.id} label={c.name} defaultChecked={recip.preferred_category_ids.includes(c.id)} />
                  ))}
                </div>
              </div>
              <Field label="Usual search radius" name="defaultRadiusKm" hint="Used for matching when a need has no radius of its own.">
                <Select name="defaultRadiusKm" defaultValue={String(recip.default_radius_km)} options={RADII.map((r) => ({ value: String(r), label: `${r} km` }))} />
              </Field>
            </FormSection>

            <FormSection title="Receiving donations" description="Donors see this before they agree to hand over a large donation.">
              <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
                <Field label="Maximum you can collect in one go" name="maxCollectionCapacity" hint="Leave empty if there is no real limit.">
                  <Input name="maxCollectionCapacity" type="number" min={1} defaultValue={recip.max_collection_capacity ?? ""} />
                </Field>
                <Field label="Unit" name="capacityUnit">
                  <Select name="capacityUnit" defaultValue={recip.capacity_unit} options={["items", "pallets", "m³", "vehicles"].map((u) => ({ value: u, label: u }))} />
                </Field>
              </div>
              <div className="grid gap-1">
                <Checkbox name="canCollectThemselves" label="We can collect the products ourselves" defaultChecked={recip.can_collect_themselves} />
                <Checkbox name="canReceiveLargeDeliveries" label="We can receive large deliveries" defaultChecked={recip.can_receive_large_deliveries} />
                <Checkbox name="hasLoadingFacilities" label="We have loading and unloading facilities" defaultChecked={recip.has_loading_facilities} />
              </div>
              <Field label="Notes for donors" name="collectionNotes" hint="Access, parking, who to ask for…">
                <Textarea name="collectionNotes" rows={2} maxLength={800} defaultValue={recip.collection_notes ?? ""} />
              </Field>
            </FormSection>
          </>
        )}

        <div className="sticky bottom-0 -mx-4 border-t border-sand-200 bg-sand-50/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
          <SubmitButton pendingText="Saving…" icon="check">Save my profile</SubmitButton>
        </div>
      </ActionForm>

      {recip && (
        <section className="mt-10" aria-labelledby="availability">
          <h2 id="availability" className="text-xl font-bold">When can you receive donations?</h2>
          <p className="mb-4 max-w-2xl text-sand-600">
            When you request a donation we show the donor&apos;s dates next to yours and suggest the days that suit both of you. Without any slots here, we assume weekdays 09:00–17:00.
          </p>
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="card p-5">
              <h3 className="mb-3 flex items-center gap-2 font-bold"><Icon name="calendar-check" className="size-5 text-brand-600" /> Usual availability</h3>
              <AvailabilityList rows={avail.filter((r) => r.kind === "available")} empty="No weekly slots yet." />
              <ActionForm action={addWeeklySlotAction} resetOnSuccess className="mt-4 grid gap-3 border-t border-sand-200 pt-4">
                <fieldset>
                  <legend className="label">Days</legend>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAYS.map((d) => (
                      <label key={d.value} className="cursor-pointer">
                        <input type="checkbox" name="weekday" value={d.value} className="peer sr-only" />
                        <span className="inline-flex min-h-10 min-w-12 items-center justify-center rounded-xl border border-sand-300 bg-white px-3 text-sm font-semibold peer-checked:border-brand-600 peer-checked:bg-brand-600 peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-brand-500">{d.short}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="From" name="timeStart"><Input name="timeStart" type="time" defaultValue="09:00" /></Field>
                  <Field label="Until" name="timeEnd"><Input name="timeEnd" type="time" defaultValue="12:00" /></Field>
                </div>
                <Field label="Note" name="note"><Input name="note" maxLength={200} placeholder="Optional" /></Field>
                <SubmitButton className="btn-secondary" icon="plus">Add this slot</SubmitButton>
              </ActionForm>
            </div>

            <div className="card p-5">
              <h3 className="mb-3 flex items-center gap-2 font-bold"><Icon name="ban" className="size-5 text-danger-600" /> Dates when you are unavailable</h3>
              <AvailabilityList rows={avail.filter((r) => r.kind === "unavailable")} empty="No unavailable dates." />
              <ActionForm action={addUnavailablePeriodAction} resetOnSuccess className="mt-4 grid gap-3 border-t border-sand-200 pt-4">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="First day" name="dateStart"><Input name="dateStart" type="date" required /></Field>
                  <Field label="Last day" name="dateEnd" hint="Empty = one day"><Input name="dateEnd" type="date" /></Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="From (optional)" name="timeStart"><Input name="timeStart" type="time" /></Field>
                  <Field label="Until (optional)" name="timeEnd"><Input name="timeEnd" type="time" /></Field>
                </div>
                <Field label="Reason" name="note"><Input name="note" maxLength={200} placeholder="Holidays, inventory…" /></Field>
                <SubmitButton className="btn-secondary" icon="plus">Add unavailable dates</SubmitButton>
              </ActionForm>
            </div>
          </div>
        </section>
      )}
    </>
  );
}

function AvailabilityList({ rows, empty }: { rows: AvailRow[]; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-sand-500">{empty}</p>;
  return (
    <ul className="divide-y divide-sand-200">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center justify-between gap-3 py-2">
          <span>
            <span className="font-semibold">
              {describeRule({ kind: r.kind, dateStart: r.date_start, dateEnd: r.date_end, weekdays: r.weekdays, timeStart: r.time_start, timeEnd: r.time_end })}
            </span>
            {r.note && <span className="block text-sm text-sand-500">{r.note}</span>}
          </span>
          <ActionForm action={deleteAvailabilityAction} hideMessages>
            <input type="hidden" name="id" value={r.id} />
            <ConfirmSubmit message="Remove this entry?" className="btn-ghost btn-sm text-danger-600" icon="trash">Remove</ConfirmSubmit>
          </ActionForm>
        </li>
      ))}
    </ul>
  );
}
