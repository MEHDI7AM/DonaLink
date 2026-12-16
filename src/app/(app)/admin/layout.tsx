import { requireAdmin } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/** The role is checked here and again inside every admin page and Server Action. Navigation lives in the sidebar. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return children;
}
