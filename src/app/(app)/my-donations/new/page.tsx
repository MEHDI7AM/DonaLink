import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { DonationWizard } from "@/components/wizard/wizard";
import { requireOrgUser } from "@/lib/auth/session";
import { blankItem, blankPayload } from "@/lib/donation-types";
import { getOpenNeed } from "@/lib/needs-read";
import { buildWizardEnv } from "@/lib/wizard-env";

export const metadata: Metadata = { title: "Publish a donation" };

export default async function NewDonationPage({ searchParams }: { searchParams: Promise<{ welcome?: string; need?: string }> }) {
  const user = await requireOrgUser("donor");
  const sp = await searchParams;
  const env = await buildWizardEnv(user.org);
  const initial = blankPayload(env.orgAddress);

  // "I can donate this" on a recipient's need: start with the matching category, name and quantity.
  const need = sp.need ? await getOpenNeed(sp.need) : null;
  if (need) {
    initial.title = need.title;
    initial.items = [{ ...blankItem(randomUUID(), need.categoryId, need.title), quantity: need.quantity, unit: need.unit }];
  }
  return <DonationWizard env={env} initial={initial} initialImages={[]} initialStatus={null} welcome={sp.welcome === "1"} />;
}
