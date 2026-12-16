import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { runMaintenance } from "@/lib/maintenance";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const digest = (s: string) => createHash("sha256").update(s).digest();

/**
 * Called by a scheduler (system cron, Vercel/Supabase cron, GitHub Actions…):
 *   curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://your-site/api/cron/maintenance
 * Disabled until CRON_SECRET is set, so a fresh install never exposes it by accident.
 */
async function handle(req: Request): Promise<Response> {
  const secret = env.cronSecret;
  if (!secret) return Response.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!timingSafeEqual(digest(given), digest(secret))) return Response.json({ error: "Unauthorized." }, { status: 401 });
  const report = await runMaintenance();
  return Response.json(report, { status: report.errors.length ? 500 : 200 });
}

export const GET = handle;
export const POST = handle;
