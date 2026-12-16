import { getSession } from "@/lib/auth/session";
import { AppShell, PublicFooter, PublicHeader } from "@/components/shell";

/**
 * Signed-in users get the sidebar shell; visitors browsing public pages inside this group
 * (/discover, /donation/…) get the public header. Pages that need an account call requireUser().
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSession();
  if (user) return <AppShell user={user}>{children}</AppShell>;
  return (
    <>
      <PublicHeader user={null} />
      <main id="main" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
        {children}
      </main>
      <PublicFooter />
    </>
  );
}
