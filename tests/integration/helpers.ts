import { randomUUID } from "node:crypto";
import { createAccount } from "@/lib/accounts";
import { query } from "@/lib/db";
import { blankItem, blankPayload, type DonationPayload } from "@/lib/donation-types";
import { persistDonation } from "@/lib/donation-write";
import { todayISO, addDays } from "@/lib/dates";

export const uniq = () => randomUUID().slice(0, 8);

export async function categoryId(slug: string): Promise<string> {
  const [r] = await query<{ id: string }>("SELECT id FROM categories WHERE slug = $1", [slug]);
  if (!r) throw new Error(`unknown category slug ${slug}`);
  return r.id;
}

export async function makeDonor(opts: { type?: string; name?: string; lat?: number; lng?: number } = {}) {
  const email = `donor-${uniq()}@example.org`;
  const { userId, orgId } = await createAccount({
    role: "donor", type: opts.type ?? "company", fullName: "Test Donor", email, password: "correct-horse-battery",
    org: { name: opts.name ?? `Donor ${uniq()}`, addressLine: "1 rue Test", postalCode: "44000", city: "Nantes", lat: opts.lat ?? 47.2184, lng: opts.lng ?? -1.5536 },
  });
  return { userId, orgId, email, org: { id: orgId, name: opts.name ?? "Donor", isIndividual: (opts.type ?? "company") === "individual" } };
}

export async function makeRecipient(opts: { name?: string; lat?: number; lng?: number } = {}) {
  const email = `recipient-${uniq()}@example.org`;
  const name = opts.name ?? `Recipient ${uniq()}`;
  const { userId, orgId } = await createAccount({
    role: "recipient", type: "association", fullName: "Test Recipient", email, password: "correct-horse-battery", verification: "verified",
    org: { name, addressLine: "2 rue Test", postalCode: "44100", city: "Nantes", lat: opts.lat ?? 47.2, lng: opts.lng ?? -1.58 },
  });
  return { userId, orgId, name, email, org: { id: orgId, name, kind: "recipient" as const, verificationStatus: "verified" as const } };
}

export type Donor = Awaited<ReturnType<typeof makeDonor>>;

/** Publish a donation with one product line (default: 25 chairs) through the real write path. */
export async function makeDonation(donor: Donor, over: Partial<DonationPayload> = {}, qty = 25, slug = "furniture-chairs") {
  const p: DonationPayload = {
    ...blankPayload({ addressLine: "1 rue Test", postalCode: "44000", city: "Nantes" }),
    title: `${qty} test items`,
    flexible: true,
    ...over,
    items: over.items ?? [{ ...blankItem(randomUUID(), await categoryId(slug), "Chairs"), quantity: qty, condition: "good", functionalStatus: "fully_functional" }],
  };
  const r = await persistDonation({ userId: donor.userId, org: donor.org }, p, { publish: true });
  const [item] = await query<{ id: string }>("SELECT id FROM donation_items WHERE donation_id = $1 ORDER BY sort_order LIMIT 1", [r.donationId]);
  return { id: r.donationId, itemId: item.id, payload: p };
}

export async function stock(itemId: string) {
  const [r] = await query<{ quantity_total: number; quantity_reserved: number; quantity_available: number }>(
    "SELECT quantity_total, quantity_reserved, quantity_available FROM donation_items WHERE id = $1", [itemId],
  );
  return r;
}

export const today = todayISO;
export const inDays = (n: number) => addDays(todayISO(), n);
