"use server";

import { requireUser } from "@/lib/auth/session";
import { fail, str, succeed, type ActionState } from "@/lib/action-types";
import { REPORT_REASONS } from "@/lib/constants";
import { query } from "@/lib/db";
import { defer } from "@/lib/defer";
import { notifyUser } from "@/lib/notifications";
import { hit } from "@/lib/ratelimit";

/** Anyone signed in can flag a donation; moderators handle it in the admin area. */
export async function reportDonationAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  if (!hit(`report:${user.id}`, 10, 60 * 60_000).allowed) return fail("You have sent several reports already. Please try again later.");
  const donationId = str(fd, "donationId", 64);
  const reason = str(fd, "reason", 30);
  if (!(REPORT_REASONS as readonly string[]).includes(reason)) return fail("Please choose a reason.", { reason: "Please choose a reason." });
  if (!/^[0-9a-f-]{36}$/i.test(donationId)) return fail("This donation could not be found.");
  const rows = await query<{ id: string }>(
    "INSERT INTO reports (reporter_user_id, donation_id, reason, details) SELECT $1, d.id, $3, $4 FROM donations d WHERE d.id = $2 RETURNING id",
    [user.id, donationId, reason, str(fd, "details", 1500) || null],
  );
  if (rows.length === 0) return fail("This donation could not be found.");
  defer(async () => {
    const admins = await query<{ id: string }>("SELECT id FROM users WHERE role = 'admin' AND status = 'active'");
    await Promise.all(admins.map((a) => notifyUser(a.id, { type: "account", title: "A donation was reported", body: reason, link: "/admin/reports" })));
  });
  return succeed("Thank you. Our team will review this donation.");
}
