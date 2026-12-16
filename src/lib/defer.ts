import { after } from "next/server";

/**
 * Run best-effort work (e-mails, matching notifications) after the response is sent.
 * Outside a request (seed scripts, tests) it simply runs immediately and is awaited.
 */
export function defer(fn: () => Promise<unknown>): Promise<void> | void {
  const safe = async () => {
    try {
      await fn();
    } catch (err) {
      console.error("[defer]", (err as Error).message);
    }
  };
  try {
    after(safe);
  } catch {
    return safe();
  }
}
