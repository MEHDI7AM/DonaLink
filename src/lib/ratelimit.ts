/**
 * Small in-memory sliding-window limiter for login, registration and password-reset endpoints.
 * It is per server instance: fine for one container, and still a useful brake behind a load
 * balancer. For many instances put a shared limiter (Redis, or the CDN/WAF) in front.
 */
import { headers } from "next/headers";

const buckets = new Map<string, number[]>();

export function hit(key: string, max: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const recent = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    buckets.set(key, recent);
    return { allowed: false, retryAfterSec: Math.ceil((windowMs - (now - recent[0])) / 1000) };
  }
  recent.push(now);
  buckets.set(key, recent);
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (v.every((t) => now - t >= windowMs)) buckets.delete(k);
  }
  return { allowed: true, retryAfterSec: 0 };
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
}

export function resetLimiter(): void {
  buckets.clear();
}
