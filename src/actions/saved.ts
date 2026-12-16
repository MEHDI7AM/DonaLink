"use server";

import { revalidatePath } from "next/cache";
import { query } from "@/lib/db";
import { requireOrgUser } from "@/lib/auth/session";

/** Save / un-save a donation for the signed-in recipient organisation. Returns the new state. */
export async function toggleSaveAction(donationId: string): Promise<{ saved: boolean }> {
  const user = await requireOrgUser("recipient");
  if (!/^[0-9a-f-]{36}$/i.test(donationId)) return { saved: false };
  const existing = await query("DELETE FROM saved_donations WHERE org_id = $1 AND donation_id = $2 RETURNING 1", [user.org.id, donationId]);
  if (existing.length > 0) {
    revalidatePath("/saved");
    return { saved: false };
  }
  await query(
    `INSERT INTO saved_donations (org_id, donation_id)
     SELECT $1, d.id FROM donations d WHERE d.id = $2 AND d.status IN ('active', 'paused')
     ON CONFLICT DO NOTHING`,
    [user.org.id, donationId],
  );
  revalidatePath("/saved");
  return { saved: true };
}
