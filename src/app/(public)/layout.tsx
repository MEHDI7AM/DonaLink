import { getSession } from "@/lib/auth/session";
import { PublicFooter, PublicHeader } from "@/components/shell";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const user = await getSession();
  return (
    <>
      <PublicHeader user={user} />
      <main id="main">{children}</main>
      <PublicFooter />
    </>
  );
}
