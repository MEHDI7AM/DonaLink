import type { Metadata } from "next";
import Link from "next/link";
import { DonationCard } from "@/components/donation-card";
import { EmptyState, PageHeader } from "@/components/ui";
import { requireOrgUser } from "@/lib/auth/session";
import { todayISO } from "@/lib/dates";
import { parseFilters, searchDonations, viewerFrom } from "@/lib/donations";
import { loadMatchContext } from "@/lib/matching-context";
import { query } from "@/lib/db";

export const metadata: Metadata = { title: "Saved donations" };

export default async function SavedPage() {
  const user = await requireOrgUser("recipient");
  const ctx = await loadMatchContext(user.org.id);
  const saved = await query<{ donation_id: string }>("SELECT donation_id FROM saved_donations WHERE org_id = $1", [user.org.id]);
  const ids = new Set(saved.map((s) => s.donation_id));
  const items = ids.size > 0 ? (await searchDonations({ ...parseFilters({}), sort: "recent", ids: [...ids] }, viewerFrom(user), ctx)).items : [];
  const today = todayISO();
  return (
    <>
      <PageHeader title="Saved donations" subtitle="Donations you bookmarked to come back to." />
      {items.length === 0 ? (
        <EmptyState icon="bookmark" title="Nothing saved yet" action={<Link href="/discover" className="btn-primary">Browse donations</Link>}>
          Use the bookmark on a donation to keep it here.
        </EmptyState>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((c) => <li key={c.id} className="contents"><DonationCard c={c} today={today} canSave /></li>)}
        </ul>
      )}
    </>
  );
}
