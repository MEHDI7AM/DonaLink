import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic gate: anonymous visitors asking for a private area are sent to the login page with a
 * ?next= return address. This only checks that a session cookie EXISTS — every page, action and API
 * route still validates the session and the user's role against the database. (See
 * src/lib/auth/session.ts: requireUser / requireOrgUser / requireAdmin.)
 */
const PRIVATE_PREFIXES = [
  "/dashboard", "/my-donations", "/requests", "/messages", "/calendar", "/organization",
  "/account", "/notifications", "/needs", "/saved", "/admin",
];

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isPrivate = PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (isPrivate && !req.cookies.get("dl_session")?.value) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
