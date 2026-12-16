"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "./icons";

export type NavItem = { href: string; label: string; icon: string; badge?: number };

function useActiveHref(items: NavItem[]): string | null {
  const pathname = usePathname();
  const params = useSearchParams();
  const view = params.get("view");
  let best: { href: string; len: number } | null = null;
  for (const item of items) {
    const [path, qs] = item.href.split("?");
    const wantsMap = qs?.includes("view=map");
    if (path === "/discover") {
      if (!pathname.startsWith("/discover")) continue;
      if (wantsMap !== (view === "map")) continue;
    } else if (!(pathname === path || pathname.startsWith(`${path}/`))) {
      continue;
    }
    if (!best || path.length > best.len) best = { href: item.href, len: path.length };
  }
  return best?.href ?? null;
}

function NavList({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const active = useActiveHref(items);
  return (
    <ul className="space-y-1">
      {items.map((item) => {
        const isActive = item.href === active;
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={isActive ? "page" : undefined}
              className={clsx(
                "flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-[0.97rem] font-semibold transition-colors",
                isActive ? "bg-brand-100 text-brand-900" : "text-sand-700 hover:bg-sand-100",
              )}
            >
              <Icon name={item.icon} className={clsx("size-5", isActive ? "text-brand-700" : "text-sand-500")} />
              <span className="flex-1">{item.label}</span>
              {!!item.badge && item.badge > 0 && (
                <span className="grid min-w-6 place-items-center rounded-full bg-brand-600 px-1.5 text-xs font-bold text-white" aria-label={`${item.badge} new`}>
                  {item.badge > 99 ? "99+" : item.badge}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function SideNav({ items }: { items: NavItem[] }) {
  return (
    <nav aria-label="Main" className="px-3">
      <NavList items={items} />
    </nav>
  );
}

/** Hamburger + slide-over drawer for small screens. */
export function MobileNav({ items, children }: { items: NavItem[]; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  // Close when the route changes (adjusting state during render avoids an extra effect pass).
  const [shownPath, setShownPath] = useState(pathname);
  if (shownPath !== pathname) {
    setShownPath(pathname);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <>
      <button type="button" className="btn-secondary btn-sm lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open}>
        <Icon name="menu" className="size-5" /> Menu
      </button>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-sand-900/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-[85%] max-w-xs flex-col overflow-y-auto bg-white py-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between px-4">
              {children}
              <button type="button" className="btn-ghost btn-sm" onClick={() => setOpen(false)} aria-label="Close menu">
                <Icon name="x" className="size-5" />
              </button>
            </div>
            <nav aria-label="Main" className="px-3">
              <NavList items={items} onNavigate={() => setOpen(false)} />
            </nav>
          </div>
        </div>
      )}
    </>
  );
}

/** Dropdown that closes when you navigate or press Escape. */
export function Dropdown({ label, icon, children, align = "right" }: { label: React.ReactNode; icon?: string; children: React.ReactNode; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  // Close when the route changes (adjusting state during render avoids an extra effect pass).
  const [shownPath, setShownPath] = useState(pathname);
  if (shownPath !== pathname) {
    setShownPath(pathname);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <div className="relative">
      <button type="button" className="btn-secondary btn-sm" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {icon && <Icon name={icon} className="size-4" />}
        {label}
        <Icon name="chevron-down" className="size-4" />
      </button>
      {open && (
        <>
          <button type="button" aria-label="Close" className="fixed inset-0 z-40 cursor-default" onClick={() => setOpen(false)} />
          <div role="menu" className={clsx("absolute z-50 mt-2 w-64 rounded-xl border border-sand-200 bg-white p-2 shadow-lg", align === "right" ? "right-0" : "left-0")}>
            {children}
          </div>
        </>
      )}
    </div>
  );
}
