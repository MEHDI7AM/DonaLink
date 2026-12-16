import { requireAdmin } from "@/lib/auth/session";
import { getSettings } from "@/lib/admin";
import { Card, PageHeader } from "@/components/ui";
import { SettingsForm } from "@/components/admin/admin-forms";

export const metadata = { title: "Settings · Administration" };
export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  await requireAdmin();
  const settings = await getSettings();
  return (
    <>
      <PageHeader title="Platform settings" subtitle="Rules that apply to every member." />
      <Card className="p-6"><SettingsForm initial={settings} /></Card>
    </>
  );
}
