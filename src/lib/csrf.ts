/**
 * Same-origin check for state-changing route handlers (Server Actions already get Next's own
 * Origin check; plain route handlers do not). Browsers always send Origin or Sec-Fetch-Site on
 * cross-site requests, so a request that is clearly same-origin passes and anything else fails.
 */
export function isSameOrigin(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none";
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function forbidden(): Response {
  return Response.json({ error: "Cross-site request refused." }, { status: 403 });
}
