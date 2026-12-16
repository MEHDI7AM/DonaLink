"use server";

import { revalidatePath } from "next/cache";
import { query } from "@/lib/db";
import { requireOrgUser } from "@/lib/auth/session";
import { fail, succeed, str, type ActionState } from "@/lib/action-types";
import { loadCategories, questionsFor } from "@/lib/categories";
import { todayISO } from "@/lib/dates";
import { defer } from "@/lib/defer";
import { limits } from "@/lib/env";
import { DonationError, deleteDonation, pauseDonation, persistDonation, resumeDonation } from "@/lib/donation-write";
import { normalizePayload } from "@/lib/donation-schema";
import { validatePayload, type SaveDonationResult } from "@/lib/donation-types";
import { notifyMatchingRecipients } from "@/lib/match-notify";
import { notifyUser } from "@/lib/notifications";
import { hit } from "@/lib/ratelimit";
import { ensureCover, listImages } from "@/lib/product-images";

function refresh() {
  revalidatePath("/my-donations");
  revalidatePath("/discover");
  revalidatePath("/");
}

/**
 * Save the wizard. `step` = the step the donor is leaving; everything up to it is validated.
 * A draft is only stored once the products are valid (step 3), because photos need a donation id.
 * `publish` validates every step and puts the donation online (or in the moderation queue).
 */
export async function saveDonationAction(raw: unknown, step: number, publish: boolean): Promise<SaveDonationResult> {
  const user = await requireOrgUser("donor");
  if (!hit(`donation-save:${user.id}`, 90, 10 * 60_000).allowed) return { ok: false, error: "You are saving too fast. Please wait a moment." };

  const payload = normalizePayload(raw);
  if (!payload) return { ok: false, error: "Some of the information could not be read. Please reload the page and try again." };

  const cats = await loadCategories();
  const upTo = publish ? 6 : Math.min(7, Math.max(3, Math.trunc(Number(step)) || 3));
  const errors = validatePayload(payload, upTo, {
    today: todayISO(),
    questionsFor: (id) => questionsFor(cats, id),
    categoryExists: (id) => cats.byId.has(id),
    maxItems: limits.maxItemsPerDonation,
    thisYear: new Date().getFullYear(),
  });
  if (errors.length > 0) return { ok: false, errors };

  try {
    const r = await persistDonation({ userId: user.id, org: user.org }, payload, { publish });
    await ensureCover(r.donationId);
    refresh();
    if (r.newlyPublished) defer(() => notifyMatchingRecipients(r.donationId));
    if (publish && r.status === "pending_review") {
      defer(async () => {
        const admins = await query<{ id: string }>("SELECT id FROM users WHERE role = 'admin' AND status = 'active'");
        await Promise.all(
          admins.map((a) =>
            notifyUser(a.id, { type: "account", title: "A donation is waiting for review", body: payload.title, link: "/admin/donations?status=pending_review" }),
          ),
        );
      });
    }
    return { ok: true, donationId: r.donationId, status: r.status, images: await listImages(r.donationId) };
  } catch (err) {
    if (err instanceof DonationError) return { ok: false, error: err.message };
    console.error("[saveDonation]", err);
    return { ok: false, error: "We could not save your donation. Please try again in a moment." };
  }
}

function idOf(fd: FormData): string {
  return str(fd, "id", 64);
}

export async function pauseDonationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser("donor");
  try {
    await pauseDonation(user.org.id, idOf(fd));
    refresh();
    return succeed("Donation deactivated. Recipients can no longer see or request it.");
  } catch (err) {
    if (err instanceof DonationError) return fail(err.message);
    throw err;
  }
}

export async function resumeDonationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser("donor");
  try {
    const status = await resumeDonation(user.org.id, idOf(fd));
    refresh();
    return succeed(status === "pending_review" ? "Sent for review. It goes online once approved." : "Donation is online again.");
  } catch (err) {
    if (err instanceof DonationError) return fail(err.message);
    throw err;
  }
}

export async function deleteDonationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser("donor");
  try {
    await deleteDonation(user.org.id, idOf(fd));
    refresh();
    return succeed("Donation deleted.");
  } catch (err) {
    if (err instanceof DonationError) return fail(err.message);
    throw err;
  }
}
