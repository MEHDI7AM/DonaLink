"use server";

import { revalidatePath } from "next/cache";
import { fail, str, strOrNull, succeed, bool, type ActionState } from "@/lib/action-types";
import { requireOrgUser } from "@/lib/auth/session";
import { DONOR_TYPE_CONFIG, RADII, type DonorType } from "@/lib/constants";
import { isISODate } from "@/lib/dates";
import { maybeOne, query } from "@/lib/db";
import { departmentFromPostal } from "@/lib/geo";
import { geocode } from "@/lib/geocode";
import { notifyUser } from "@/lib/notifications";
import { optionalText, parse, phone, postalCode, website, z } from "@/lib/validate";

const profileSchema = z.object({
  name: z.string().trim().min(2, "Please enter a name.").max(200),
  contactName: optionalText(120),
  registrationNumber: optionalText(40),
  phone,
  website,
  addressLine: optionalText(200),
  postalCode,
  city: z.string().trim().min(2, "Enter the town or city.").max(100),
  description: optionalText(1500),
});

export async function updateOrganizationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser();
  const org = user.org;
  const raw = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]));
  const p = parse(profileSchema, raw);
  if (!p.ok) return fail("Please check the highlighted fields.", p.fieldErrors);
  const d = p.data;
  if (!org.isIndividual && !d.addressLine) return fail("Please check the highlighted fields.", { addressLine: "Enter the street address." });

  // re-geocode only when the address changed
  const changedAddress = (d.addressLine ?? null) !== org.addressLine || d.postalCode !== org.postalCode || d.city !== org.city;
  let lat = org.lat;
  let lng = org.lng;
  if (changedAddress || lat === null) {
    const g = await geocode({ addressLine: d.addressLine, postalCode: d.postalCode, city: d.city });
    if (g) {
      lat = g.lat;
      lng = g.lng;
    }
  }

  await query(
    `UPDATE organizations SET name = $2, contact_name = $3, registration_number = $4, phone = $5, website = $6,
            address_line = $7, postal_code = $8, city = $9, department_code = $10, lat = $11, lng = $12, description = $13
      WHERE id = $1`,
    [org.id, d.name, d.contactName ?? null, d.registrationNumber ?? null, d.phone ?? null, d.website ?? null,
      d.addressLine ?? null, d.postalCode, d.city, departmentFromPostal(d.postalCode), lat, lng, d.description ?? null],
  );
  // for an individual the "organisation" is the person: keep the account name in step
  if (org.isIndividual) await query("UPDATE users SET full_name = $2 WHERE id = $1", [user.id, d.name]);

  if (org.kind === "donor") {
    const cfg = DONOR_TYPE_CONFIG[org.type as DonorType];
    const details: Record<string, unknown> = {};
    for (const f of cfg?.extraFields ?? []) {
      const v = str(fd, `extra_${f.key}`, 200);
      if (f.type === "boolean") details[f.key] = bool(fd, `extra_${f.key}`);
      else if (v !== "") {
        if (f.type === "number") {
          const n = Number(v);
          if (Number.isFinite(n) && n >= 0 && n < 1_000_000) details[f.key] = n;
        } else if (f.type === "select") {
          if (f.options?.some((o) => o.value === v)) details[f.key] = v;
        } else details[f.key] = v;
      }
    }
    await query(
      `INSERT INTO donor_profiles (org_id, details, typical_items, is_recurring_donor) VALUES ($1, $2, $3, $4)
       ON CONFLICT (org_id) DO UPDATE SET details = EXCLUDED.details, typical_items = EXCLUDED.typical_items, is_recurring_donor = EXCLUDED.is_recurring_donor`,
      [org.id, JSON.stringify(details), strOrNull(fd, "typicalItems", 500), bool(fd, "isRecurringDonor")],
    );
  } else {
    const radius = Number.parseInt(str(fd, "defaultRadiusKm", 5), 10);
    const capacity = Number.parseInt(str(fd, "maxCollectionCapacity", 7), 10);
    const prefs = fd.getAll("preferredCategoryIds").filter((v): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v));
    await query(
      `INSERT INTO recipient_profiles (org_id, activities, beneficiaries, preferred_category_ids, default_radius_km, max_collection_capacity,
                capacity_unit, can_receive_large_deliveries, has_loading_facilities, can_collect_themselves, collection_notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (org_id) DO UPDATE SET activities = EXCLUDED.activities, beneficiaries = EXCLUDED.beneficiaries,
         preferred_category_ids = EXCLUDED.preferred_category_ids, default_radius_km = EXCLUDED.default_radius_km,
         max_collection_capacity = EXCLUDED.max_collection_capacity, capacity_unit = EXCLUDED.capacity_unit,
         can_receive_large_deliveries = EXCLUDED.can_receive_large_deliveries, has_loading_facilities = EXCLUDED.has_loading_facilities,
         can_collect_themselves = EXCLUDED.can_collect_themselves, collection_notes = EXCLUDED.collection_notes`,
      [org.id, strOrNull(fd, "activities", 1500), strOrNull(fd, "beneficiaries", 800), prefs,
        (RADII as readonly number[]).includes(radius) ? radius : 50,
        Number.isFinite(capacity) && capacity > 0 && capacity < 100000 ? capacity : null,
        str(fd, "capacityUnit", 30) || "items",
        bool(fd, "canReceiveLargeDeliveries"), bool(fd, "hasLoadingFacilities"), bool(fd, "canCollectThemselves"),
        strOrNull(fd, "collectionNotes", 800)],
    );
  }
  revalidatePath("/organization");
  revalidatePath("/dashboard");
  return succeed("Your profile has been saved.");
}

export async function requestVerificationAction(): Promise<ActionState> {
  const user = await requireOrgUser();
  if (user.org.isIndividual) return fail("Individuals do not need verification.");
  if (user.org.verificationStatus === "verified") return succeed("Your organization is already verified.");
  await query("UPDATE organizations SET verification_status = 'pending' WHERE id = $1", [user.org.id]);
  const admins = await query<{ id: string }>("SELECT id FROM users WHERE role = 'admin' AND status = 'active'");
  await Promise.all(
    admins.map((a) =>
      notifyUser(a.id, { type: "account", title: `Verification requested: ${user.org.name}`, body: user.org.city ?? undefined, link: `/admin/organizations?focus=${user.org.id}` }),
    ),
  );
  revalidatePath("/organization");
  return succeed("Thank you — our team will review your organization shortly.");
}

// ------------------------------------------------------------------ recipient availability

const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;

function readTimes(fd: FormData): { ok: true; start: string | null; end: string | null } | { ok: false; error: string } {
  const start = str(fd, "timeStart", 5);
  const end = str(fd, "timeEnd", 5);
  if (!start && !end) return { ok: true, start: null, end: null };
  if (!timeRe.test(start) || !timeRe.test(end)) return { ok: false, error: "Enter both times, for example 09:00 and 12:00." };
  if (end <= start) return { ok: false, error: "The end time must be after the start time." };
  return { ok: true, start, end };
}

export async function addWeeklySlotAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser("recipient");
  const days = fd.getAll("weekday").map((v) => Number.parseInt(String(v), 10)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  if (days.length === 0) return fail("Choose at least one day of the week.");
  const t = readTimes(fd);
  if (!t.ok) return fail(t.error);
  if (!t.start) return fail("Enter the hours when you can receive donations.");
  await query(
    "INSERT INTO organization_availability (org_id, kind, weekdays, time_start, time_end, note) VALUES ($1, 'available', $2, $3, $4, $5)",
    [user.org.id, [...new Set(days)].sort(), t.start, t.end, strOrNull(fd, "note", 200)],
  );
  revalidatePath("/organization");
  return succeed("Availability added.");
}

export async function addUnavailablePeriodAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser("recipient");
  const start = str(fd, "dateStart", 10);
  const end = str(fd, "dateEnd", 10) || start;
  if (!isISODate(start) || !isISODate(end)) return fail("Choose the first day you are unavailable.");
  if (end < start) return fail("The last day cannot be before the first day.");
  const t = readTimes(fd);
  if (!t.ok) return fail(t.error);
  await query(
    "INSERT INTO organization_availability (org_id, kind, date_start, date_end, time_start, time_end, note) VALUES ($1, 'unavailable', $2, $3, $4, $5, $6)",
    [user.org.id, start, end, t.start, t.end, strOrNull(fd, "note", 200)],
  );
  revalidatePath("/organization");
  return succeed("Unavailable period added.");
}

export async function deleteAvailabilityAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser("recipient");
  const id = str(fd, "id", 40);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail("Not found.");
  const done = await maybeOne("DELETE FROM organization_availability WHERE id = $1 AND org_id = $2 RETURNING id", [id, user.org.id]);
  if (!done) return fail("Not found.");
  revalidatePath("/organization");
  return succeed();
}
