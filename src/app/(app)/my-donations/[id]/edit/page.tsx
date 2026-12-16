import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Alert, PageHeader } from "@/components/ui";
import { DonationWizard } from "@/components/wizard/wizard";
import { requireOrgUser } from "@/lib/auth/session";
import { loadDonationForEdit } from "@/lib/donation-load";
import { buildWizardEnv } from "@/lib/wizard-env";

export const metadata: Metadata = { title: "Edit donation" };

export default async function EditDonationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireOrgUser("donor");
  const { id } = await params;
  const loaded = await loadDonationForEdit(user.org.id, id);
  if (!loaded) notFound();

  if (["removed", "completed"].includes(loaded.status)) {
    return (
      <>
        <PageHeader title={loaded.payload.title || "Donation"} back={{ href: "/my-donations", label: "My donations" }} />
        <Alert tone="warn">
          {loaded.status === "completed" ? "This donation is completed and can no longer be edited." : "This donation was removed by a moderator and cannot be edited."}
        </Alert>
      </>
    );
  }
  const env = await buildWizardEnv(user.org, loaded.reservedByItem);
  return <DonationWizard env={env} initial={loaded.payload} initialImages={loaded.images} initialStatus={loaded.status} />;
}
