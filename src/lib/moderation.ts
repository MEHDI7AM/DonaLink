/**
 * Administrator operations: verification, account suspension, listing moderation and report handling.
 * Every change is written to the audit log in the same transaction.
 */
import { tx, query } from "./db";
import { audit } from "./admin";
import { cancelOpenRequestsForDonation } from "./requests";
import { destroyAllSessions } from "./auth/session";
import { defer } from "./defer";
import { notifyOrg } from "./notifications";
import { notifyMatchingRecipients } from "./match-notify";
import { todayISO } from "./dates";

export class AdminError extends Error {
  constructor(message: string, public code: "not_found" | "invalid" | "conflict" = "invalid") {
    super(message);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const need = (id: string, what: string) => {
  if (!UUID.test(id)) throw new AdminError(`This ${what} could not be found.`, "not_found");
};

// ------------------------------------------------------------------ organisations
export type VerificationDecision = "verify" | "reject" | "reset";

export async function decideVerification(actorId: string, orgId: string, decision: VerificationDecision, note: string): Promise<void> {
  need(orgId, "organization");
  const cleanNote = note.trim().slice(0, 500);
  if (decision === "reject" && cleanNote.length < 3) throw new AdminError("Tell the organization why the verification was declined.");
  const status = decision === "verify" ? "verified" : decision === "reject" ? "rejected" : "unverified";
  const name = await tx(async (c) => {
    const row = (await c.query<{ name: string }>(
      `UPDATE organizations
          SET verification_status = $2,
              verified_at = CASE WHEN $2 = 'verified' THEN now() ELSE NULL END,
              verified_by = CASE WHEN $2 = 'verified' THEN $3::uuid ELSE NULL END
        WHERE id = $1 AND deleted_at IS NULL RETURNING name`,
      [orgId, status, actorId],
    )).rows[0];
    if (!row) throw new AdminError("This organization could not be found.", "not_found");
    await audit(actorId, `organization.${decision}`, "organization", orgId, { status, note: cleanNote || undefined }, c);
    return row.name;
  });
  if (decision !== "reset") {
    defer(() => notifyOrg(orgId, {
      type: "account",
      title: decision === "verify" ? "Your organization is verified" : "Verification was declined",
      body: decision === "verify"
        ? `${name} now shows the “Verified” badge. Thank you for your patience.`
        : `We could not verify ${name}. ${cleanNote}`,
      link: "/organization",
    }));
  }
}

// ------------------------------------------------------------------ users
export async function setUserStatus(actorId: string, userId: string, status: "active" | "suspended"): Promise<void> {
  need(userId, "user");
  if (userId === actorId) throw new AdminError("You cannot suspend your own account.");
  await tx(async (c) => {
    const u = (await c.query<{ role: string; status: string }>("SELECT role, status FROM users WHERE id = $1 FOR UPDATE", [userId])).rows[0];
    if (!u || u.status === "deleted") throw new AdminError("This user could not be found.", "not_found");
    if (u.role === "admin") throw new AdminError("Administrator accounts cannot be suspended here.");
    await c.query("UPDATE users SET status = $2 WHERE id = $1", [userId, status]);
    await audit(actorId, status === "suspended" ? "user.suspend" : "user.reactivate", "user", userId, {}, c);
  });
  if (status === "suspended") await destroyAllSessions(userId);
}

// ------------------------------------------------------------------ donations
export type DonationDecision = "approve" | "remove" | "restore";

export async function moderateDonation(actorId: string, donationId: string, decision: DonationDecision, note: string): Promise<{ cancelledRequests: number }> {
  need(donationId, "donation");
  const cleanNote = note.trim().slice(0, 500);
  if (decision === "remove" && cleanNote.length < 3) throw new AdminError("Write a short reason; the donor will see it.");

  const result = await tx(async (c) => {
    const d = (await c.query<{ status: string; org_id: string; title: string; collection_deadline: string | null }>(
      "SELECT status, org_id, title, to_char(collection_deadline, 'YYYY-MM-DD') AS collection_deadline FROM donations WHERE id = $1 FOR UPDATE",
      [donationId],
    )).rows[0];
    if (!d || d.status === "draft" || d.status === "deleted") throw new AdminError("This donation could not be found.", "not_found");
    let cancelled = 0;
    let newStatus: string;

    if (decision === "approve") {
      if (d.status !== "pending_review") throw new AdminError("This donation is not waiting for review.", "conflict");
      newStatus = d.collection_deadline && d.collection_deadline < todayISO() ? "expired" : "active";
      await c.query("UPDATE donations SET status = $2, published_at = coalesce(published_at, now()), moderation_note = NULL WHERE id = $1", [donationId, newStatus]);
    } else if (decision === "remove") {
      if (!["pending_review", "active", "paused", "expired"].includes(d.status)) throw new AdminError("This donation can no longer be removed.", "conflict");
      cancelled = await cancelOpenRequestsForDonation(c, donationId, `Reason: ${cleanNote}`);
      newStatus = "removed";
      await c.query("UPDATE donations SET status = 'removed', moderation_note = $2 WHERE id = $1", [donationId, cleanNote]);
    } else {
      if (d.status !== "removed") throw new AdminError("This donation is not removed.", "conflict");
      newStatus = d.collection_deadline && d.collection_deadline < todayISO() ? "expired" : "active";
      await c.query("UPDATE donations SET status = $2, published_at = coalesce(published_at, now()), moderation_note = NULL WHERE id = $1", [donationId, newStatus]);
    }
    await audit(actorId, `donation.${decision}`, "donation", donationId, { title: d.title, from: d.status, to: newStatus, note: cleanNote || undefined, cancelledRequests: cancelled }, c);
    return { orgId: d.org_id, title: d.title || "your donation", newStatus, cancelled };
  });

  const link = `/donation/${donationId}`;
  if (decision === "approve" || decision === "restore") {
    defer(() => notifyOrg(result.orgId, {
      type: "account",
      title: decision === "approve" ? "Your donation is online" : "Your donation is back online",
      body: `“${result.title}” is ${result.newStatus === "active" ? "visible to recipients" : "past its deadline; edit the dates to publish it again"}.`,
      link,
    }));
    if (result.newStatus === "active") defer(() => notifyMatchingRecipients(donationId));
  } else {
    defer(() => notifyOrg(result.orgId, {
      type: "account",
      title: "A donation was removed by a moderator",
      body: `“${result.title}” was taken offline. Reason: ${cleanNote}`,
      link: "/my-donations",
    }));
  }
  return { cancelledRequests: result.cancelled };
}

// ------------------------------------------------------------------ reports
export type ReportDecision = "reviewing" | "resolved" | "dismissed";

export async function handleReport(actorId: string, reportId: string, decision: ReportDecision, note: string): Promise<void> {
  need(reportId, "report");
  const cleanNote = note.trim().slice(0, 1000);
  const rows = await query(
    `UPDATE reports
        SET status = $2, handled_by = $3, resolution_note = CASE WHEN $2 = 'reviewing' THEN resolution_note ELSE nullif($4, '') END,
            resolved_at = CASE WHEN $2 = 'reviewing' THEN NULL ELSE now() END
      WHERE id = $1 RETURNING id`,
    [reportId, decision, actorId, cleanNote],
  );
  if (rows.length === 0) throw new AdminError("This report could not be found.", "not_found");
  await audit(actorId, `report.${decision}`, "report", reportId, { note: cleanNote || undefined });
}
