import Link from "next/link";
import { query } from "@/lib/db";
import { logoutAction } from "@/actions/auth";
import type { SessionUser } from "@/lib/auth/session";
import { unreadCount } from "@/lib/notifications";
import { Dropdown, MobileNav, SideNav, type NavItem } from "./nav-client";
import { Icon } from "./icons";
import { Logo } from "./ui";
import { adminQueueCounts } from "@/lib/admin";

export async function unreadMessageCount(orgId: string): Promise<number> {
  const rows = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM conversations c
      LEFT JOIN conversation_reads r ON r.conversation_id = c.id AND r.org_id = $1
      WHERE (c.donor_org_id = $1 OR c.recipient_org_id = $1)
        AND EXISTS (SELECT 1 FROM messages m
                     WHERE m.conversation_id = c.id AND m.kind = 'user' AND m.sender_org_id IS DISTINCT FROM $1
                       AND m.created_at > coalesce(r.last_read_at, '-infinity'))`,
    [orgId],
  );
  return rows[0]?.n ?? 0;
}

export function navFor(user: SessionUser, badges: { messages: number; requests: number; admin?: { organizations: number; donations: number; reports: number } }): NavItem[] {
  if (user.role === "admin") {
    const a = badges.admin;
    return [
      { href: "/admin", label: "Overview", icon: "chart" },
      { href: "/admin/organizations", label: "Organizations", icon: "building-2", badge: a?.organizations },
      { href: "/admin/users", label: "Users", icon: "users" },
      { href: "/admin/donations", label: "Donations", icon: "gift", badge: a?.donations },
      { href: "/admin/reports", label: "Reports", icon: "flag", badge: a?.reports },
      { href: "/admin/categories", label: "Categories", icon: "tag" },
      { href: "/admin/settings", label: "Settings", icon: "settings" },
      { href: "/admin/audit", label: "Audit log", icon: "file" },
    ];
  }
  const common: NavItem[] = [
    { href: "/requests", label: "Requests", icon: "inbox", badge: badges.requests },
    { href: "/messages", label: "Messages", icon: "message", badge: badges.messages },
    { href: "/calendar", label: "Calendar", icon: "calendar" },
    { href: "/organization", label: "Organization profile", icon: "building-2" },
  ];
  if (user.org?.kind === "donor") {
    return [
      { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
      { href: "/my-donations", label: "My donations", icon: "gift" },
      { href: "/my-donations/new", label: "Publish a donation", icon: "plus-circle" },
      { href: "/needs", label: "Needs nearby", icon: "list-checks" },
      ...common,
    ];
  }
  return [
    { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
    { href: "/discover", label: "Discover donations", icon: "search" },
    { href: "/discover?view=map", label: "Interactive map", icon: "map" },
    { href: "/needs", label: "My needs", icon: "list-checks" },
    { href: "/saved", label: "Saved donations", icon: "bookmark" },
    ...common,
  ];
}

async function pendingRequestCount(user: SessionUser): Promise<number> {
  if (!user.org) return 0;
  if (user.org.kind === "donor") {
    const r = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM donation_requests r JOIN donations d ON d.id = r.donation_id
        WHERE d.org_id = $1 AND r.status = 'pending'`,
      [user.org.id],
    );
    return r[0]?.n ?? 0;
  }
  const r = await query<{ n: number }>(
    "SELECT count(*)::int AS n FROM donation_requests WHERE recipient_org_id = $1 AND status = 'negotiation'",
    [user.org.id],
  );
  return r[0]?.n ?? 0;
}

export async function AppShell({ user, children }: { user: SessionUser; children: React.ReactNode }) {
  const [unread, messages, requests, admin] = await Promise.all([
    unreadCount(user.id),
    user.org ? unreadMessageCount(user.org.id) : Promise.resolve(0),
    pendingRequestCount(user),
    user.role === "admin" ? adminQueueCounts() : Promise.resolve(undefined),
  ]);
  const items = navFor(user, { messages, requests, admin });
  const subtitle = user.role === "admin" ? "Administrator" : user.org?.name;

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[17rem_1fr]">
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-sand-200 bg-white py-5 lg:flex">
        <Link href={user.role === "admin" ? "/admin" : "/dashboard"} className="mb-6 px-5" aria-label="DonaLink home">
          <Logo />
        </Link>
        <div className="flex-1 overflow-y-auto">
          <SideNav items={items} />
        </div>
        <p className="mx-5 mt-4 rounded-xl bg-brand-50 p-3 text-xs leading-relaxed text-brand-900">
          <Icon name="leaf" className="mb-1 size-4 text-brand-600" />
          Every item reused is one less in the bin.
        </p>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-sand-200 bg-white/95 px-4 py-2.5 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3 lg:hidden">
            <MobileNav items={items}>
              <Logo />
            </MobileNav>
          </div>
          <div className="hidden min-w-0 lg:block">
            <p className="truncate text-sm font-semibold text-sand-700">{subtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/notifications" className="btn-secondary btn-sm relative" aria-label={unread ? `${unread} unread notifications` : "Notifications"}>
              <Icon name="bell" className="size-5" />
              {unread > 0 && (
                <span className="absolute -right-1.5 -top-1.5 grid min-w-5 place-items-center rounded-full bg-danger-600 px-1 text-[11px] font-bold text-white">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </Link>
            <Dropdown label={<span className="max-w-32 truncate">{user.fullName}</span>} icon="user-round">
              <div className="px-3 py-2">
                <p className="truncate font-bold text-sand-900">{user.fullName}</p>
                <p className="truncate text-sm text-sand-500">{user.email}</p>
              </div>
              <hr className="my-1 border-sand-200" />
              <Link role="menuitem" href="/account" className="flex min-h-10 items-center gap-2 rounded-lg px-3 hover:bg-sand-100">
                <Icon name="settings" className="size-4" /> Account &amp; notifications
              </Link>
              {user.role !== "admin" && (
                <Link role="menuitem" href="/organization" className="flex min-h-10 items-center gap-2 rounded-lg px-3 hover:bg-sand-100">
                  <Icon name="building-2" className="size-4" /> Organization profile
                </Link>
              )}
              <form action={logoutAction}>
                <button role="menuitem" type="submit" className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left hover:bg-sand-100">
                  <Icon name="logout" className="size-4" /> Log out
                </button>
              </form>
            </Dropdown>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
          {user.org && user.org.verificationStatus !== "verified" && user.org.kind === "recipient" && user.role !== "admin" && (
            <p className="mb-5 rounded-xl border border-warn-600/25 bg-warn-50 px-4 py-2.5 text-sm text-sand-800">
              Your organization is <strong>not verified yet</strong>. An administrator will check your details soon — you can already explore.{" "}
              <Link href="/organization" className="font-semibold text-brand-700 underline">Complete your profile</Link> to speed this up.
            </p>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}

export function PublicHeader({ user }: { user: SessionUser | null }) {
  return (
    <header className="sticky top-0 z-30 border-b border-sand-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link href="/" aria-label="DonaLink home">
          <Logo />
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-6 text-[0.97rem] font-semibold text-sand-700 md:flex">
          <Link href="/discover" className="hover:text-brand-700">Browse donations</Link>
          <Link href="/#how-it-works" className="hover:text-brand-700">How it works</Link>
          <Link href="/#for-donors" className="hover:text-brand-700">For donors</Link>
          <Link href="/#for-associations" className="hover:text-brand-700">For associations</Link>
        </nav>
        <div className="flex items-center gap-2">
          {user ? (
            <Link href={user.role === "admin" ? "/admin" : "/dashboard"} className="btn-primary btn-sm">
              <Icon name="dashboard" className="size-4" /> My dashboard
            </Link>
          ) : (
            <>
              <Link href="/login" className="btn-ghost btn-sm">Log in</Link>
              <Link href="/register" className="btn-primary btn-sm">Sign up</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="mt-16 border-t border-sand-200 bg-white">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-3">
        <div>
          <Logo />
          <p className="mt-3 max-w-xs text-sm text-sand-600">
            DonaLink connects people and organizations who have unused equipment with associations that can give it a second life.
          </p>
        </div>
        <div>
          <p className="mb-2 text-sm font-bold text-sand-900">Platform</p>
          <ul className="space-y-1.5 text-sm text-sand-600">
            <li><Link className="hover:text-brand-700" href="/discover">Browse donations</Link></li>
            <li><Link className="hover:text-brand-700" href="/register?role=donor">Become a donor</Link></li>
            <li><Link className="hover:text-brand-700" href="/register?role=recipient">Register an association</Link></li>
          </ul>
        </div>
        <div>
          <p className="mb-2 text-sm font-bold text-sand-900">Information</p>
          <ul className="space-y-1.5 text-sm text-sand-600">
            <li><Link className="hover:text-brand-700" href="/privacy">Privacy &amp; your data</Link></li>
            <li><Link className="hover:text-brand-700" href="/login">Log in</Link></li>
          </ul>
        </div>
      </div>
      <p className="border-t border-sand-200 py-4 text-center text-xs text-sand-500">© {new Date().getFullYear()} DonaLink — give unused products a second life.</p>
    </footer>
  );
}
