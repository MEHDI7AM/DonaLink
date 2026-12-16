import { afterAll, describe, expect, it } from "vitest";
import { query } from "@/lib/db";
import { getSettings, listAdminDonations, listAudit, listOrganizations, listReports, listUsers, saveSettings } from "@/lib/admin";
import { AdminError, decideVerification, handleReport, moderateDonation, setUserStatus } from "@/lib/moderation";
import {
  deleteCategory, deleteQuestion, FieldError, parseOptions, saveCategory, saveQuestion, setCategoryActive, slugify,
} from "@/lib/category-admin";
import { loadCategories } from "@/lib/categories";
import { acceptRequest, createRequest } from "@/lib/requests";
import { persistDonation } from "@/lib/donation-write";
import { blankItem, blankPayload } from "@/lib/donation-types";
import { categoryId, makeDonation, makeDonor, makeRecipient, stock, uniq } from "./helpers";
import { randomUUID } from "node:crypto";

async function makeAdmin() {
  const [u] = await query<{ id: string }>(
    "INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, 'x', 'Admin Test', 'admin') RETURNING id",
    [`admin-${uniq()}@example.org`],
  );
  return u.id;
}
const rejects = async (p: Promise<unknown>, cls: new (...a: never[]) => Error = AdminError as never) => {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(cls);
  return err as Error;
};
const auditActions = async (entityId: string) =>
  (await query<{ action: string }>("SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY id", [entityId])).map((r) => r.action);

afterAll(async () => {
  await saveSettings({ requireModeration: false, requireVerifiedRecipients: false, siteName: "DonaLink" });
});

describe("organization verification", () => {
  it("verifies, declines with a reason, resets and writes an audit trail", async () => {
    const admin = await makeAdmin();
    const rec = await makeRecipient();
    await decideVerification(admin, rec.orgId, "reset", "");
    let [o] = await query<{ verification_status: string; verified_by: string | null }>("SELECT verification_status, verified_by FROM organizations WHERE id = $1", [rec.orgId]);
    expect(o).toMatchObject({ verification_status: "unverified", verified_by: null });

    await decideVerification(admin, rec.orgId, "verify", "");
    [o] = await query("SELECT verification_status, verified_by FROM organizations WHERE id = $1", [rec.orgId]);
    expect(o).toMatchObject({ verification_status: "verified", verified_by: admin });

    await rejects(decideVerification(admin, rec.orgId, "reject", " "));
    await decideVerification(admin, rec.orgId, "reject", "Not found in the register");
    [o] = await query("SELECT verification_status, verified_by FROM organizations WHERE id = $1", [rec.orgId]);
    expect(o).toMatchObject({ verification_status: "rejected", verified_by: null });

    expect(await auditActions(rec.orgId)).toEqual(["organization.reset", "organization.verify", "organization.reject"]);
    await rejects(decideVerification(admin, "not-a-uuid", "verify", ""));
  });
});

describe("account suspension", () => {
  it("suspends, signs the person out everywhere, and protects admins and yourself", async () => {
    const admin = await makeAdmin();
    const other = await makeAdmin();
    const rec = await makeRecipient();
    await query("INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')", [rec.userId, `h-${uniq()}`]);

    await setUserStatus(admin, rec.userId, "suspended");
    expect((await query<{ status: string }>("SELECT status FROM users WHERE id = $1", [rec.userId]))[0].status).toBe("suspended");
    expect(await query("SELECT 1 FROM sessions WHERE user_id = $1", [rec.userId])).toHaveLength(0);

    await setUserStatus(admin, rec.userId, "active");
    expect((await query<{ status: string }>("SELECT status FROM users WHERE id = $1", [rec.userId]))[0].status).toBe("active");

    await rejects(setUserStatus(admin, admin, "suspended"));
    await rejects(setUserStatus(admin, other, "suspended"));
    expect(await auditActions(rec.userId)).toEqual(["user.suspend", "user.reactivate"]);
  });
});

describe("donation moderation", () => {
  it("approves a listing waiting for review", async () => {
    const admin = await makeAdmin();
    const donor = await makeDonor();
    const d = await makeDonation(donor);
    await query("UPDATE donations SET status = 'pending_review' WHERE id = $1", [d.id]);
    await moderateDonation(admin, d.id, "approve", "");
    expect((await query<{ status: string }>("SELECT status FROM donations WHERE id = $1", [d.id]))[0].status).toBe("active");
    await rejects(moderateDonation(admin, d.id, "approve", "")); // not waiting any more
  });

  it("removes a listing: reason required, open requests cancelled, stock released, restorable", async () => {
    const admin = await makeAdmin();
    const donor = await makeDonor();
    const rec = await makeRecipient();
    const d = await makeDonation(donor, {}, 30);
    const { id: reqId } = await createRequest({ userId: rec.userId, org: rec.org }, { donationId: d.id, items: [{ itemId: d.itemId, quantity: 12 }] });
    await acceptRequest({ userId: donor.userId, orgId: donor.orgId }, reqId);
    expect((await stock(d.itemId)).quantity_reserved).toBe(12);

    await rejects(moderateDonation(admin, d.id, "remove", "  "));
    const r = await moderateDonation(admin, d.id, "remove", "Photos show another product");
    expect(r.cancelledRequests).toBe(1);

    const [don] = await query<{ status: string; moderation_note: string }>("SELECT status, moderation_note FROM donations WHERE id = $1", [d.id]);
    expect(don).toMatchObject({ status: "removed", moderation_note: "Photos show another product" });
    const [req] = await query<{ status: string; cancel_reason: string; cancelled_by_org_id: string | null }>("SELECT status, cancel_reason, cancelled_by_org_id FROM donation_requests WHERE id = $1", [reqId]);
    expect(req.status).toBe("cancelled");
    expect(req.cancel_reason).toContain("Photos show another product");
    expect(req.cancelled_by_org_id).toBeNull();
    expect(await stock(d.itemId)).toMatchObject({ quantity_reserved: 0, quantity_available: 30 });
    expect((await query<{ n: number }>("SELECT count(*)::int AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.donation_id = $1 AND m.kind = 'system'", [d.id]))[0].n).toBeGreaterThan(0);

    await rejects(moderateDonation(admin, d.id, "remove", "again")); // already removed
    await moderateDonation(admin, d.id, "restore", "");
    const [back] = await query<{ status: string; moderation_note: string | null }>("SELECT status, moderation_note FROM donations WHERE id = $1", [d.id]);
    expect(back).toMatchObject({ status: "active", moderation_note: null });
    expect(await auditActions(d.id)).toEqual(["donation.remove", "donation.restore"]);
  });

  it("restores to expired when the deadline has passed", async () => {
    const admin = await makeAdmin();
    const d = await makeDonation(await makeDonor());
    await moderateDonation(admin, d.id, "remove", "Test");
    await query("UPDATE donations SET collection_deadline = current_date - 1 WHERE id = $1", [d.id]);
    await moderateDonation(admin, d.id, "restore", "");
    expect((await query<{ status: string }>("SELECT status FROM donations WHERE id = $1", [d.id]))[0].status).toBe("expired");
  });
});

describe("reports", () => {
  it("moves a report through review, resolution and reopening", async () => {
    const admin = await makeAdmin();
    const rec = await makeRecipient();
    const d = await makeDonation(await makeDonor());
    const [rep] = await query<{ id: string }>(
      "INSERT INTO reports (reporter_user_id, donation_id, reason, details) VALUES ($1, $2, 'spam', 'looks like an advert') RETURNING id", [rec.userId, d.id],
    );
    expect((await listReports({ status: "open", page: 1 })).rows.some((r) => r.id === rep.id)).toBe(true);

    await handleReport(admin, rep.id, "reviewing", "");
    await handleReport(admin, rep.id, "resolved", "Donor was contacted");
    let [r] = await query<{ status: string; resolved_at: Date | null; resolution_note: string | null; handled_by: string }>("SELECT status, resolved_at, resolution_note, handled_by FROM reports WHERE id = $1", [rep.id]);
    expect(r.status).toBe("resolved");
    expect(r.resolved_at).not.toBeNull();
    expect(r.resolution_note).toBe("Donor was contacted");
    expect(r.handled_by).toBe(admin);
    expect((await listReports({ status: "open", page: 1 })).rows.some((x) => x.id === rep.id)).toBe(false);
    expect((await listReports({ status: "closed", page: 1 })).rows.some((x) => x.id === rep.id)).toBe(true);

    await handleReport(admin, rep.id, "reviewing", "");
    [r] = await query("SELECT status, resolved_at, resolution_note, handled_by FROM reports WHERE id = $1", [rep.id]);
    expect(r.status).toBe("reviewing");
    expect(r.resolved_at).toBeNull();
    await rejects(handleReport(admin, randomUUID(), "resolved", ""));
  });
});

describe("category and question editor", () => {
  it("creates, nests, refuses cycles and over-deep trees, and deletes only what is unused", async () => {
    const admin = await makeAdmin();
    const s = uniq();
    const root = await saveCategory(admin, { parentId: null, name: `Garden ${s}`, slug: "", description: "", icon: "", sortOrder: 5 });
    expect((await loadCategories()).byId.get(root)?.slug).toBe(slugify(`Garden ${s}`));

    const dup = (await rejects(saveCategory(admin, { parentId: null, name: "Other", slug: slugify(`Garden ${s}`), description: "", icon: "", sortOrder: 0 }), FieldError)) as FieldError;
    expect(dup.field).toBe("slug");
    await rejects(saveCategory(admin, { parentId: null, name: "x", slug: "", description: "", icon: "", sortOrder: 0 }), FieldError);
    await rejects(saveCategory(admin, { parentId: null, name: "Bad slug", slug: "Not Valid!", description: "", icon: "", sortOrder: 0 }), FieldError);

    const child = await saveCategory(admin, { parentId: root, name: `Tools ${s}`, slug: "", description: "", icon: "", sortOrder: 1 });
    const grand = await saveCategory(admin, { parentId: child, name: `Spades ${s}`, slug: "", description: "", icon: "", sortOrder: 1 });
    await rejects(saveCategory(admin, { parentId: grand, name: `Too deep ${s}`, slug: "", description: "", icon: "", sortOrder: 0 }), FieldError);

    // cycle: the root cannot move under its own descendant, nor under itself
    const cyc = (await rejects(saveCategory(admin, { id: root, parentId: grand, name: "Garden", slug: "", description: "", icon: "", sortOrder: 0 }), FieldError)) as FieldError;
    expect(cyc.field).toBe("parentId");
    await rejects(saveCategory(admin, { id: root, parentId: root, name: "Garden", slug: "", description: "", icon: "", sortOrder: 0 }), FieldError);
    // moving a 3-level subtree below a 2nd-level parent would make it 4 levels deep
    const other = await saveCategory(admin, { parentId: null, name: `Other root ${s}`, slug: "", description: "", icon: "", sortOrder: 0 });
    const otherChild = await saveCategory(admin, { parentId: other, name: `Other child ${s}`, slug: "", description: "", icon: "", sortOrder: 0 });
    await rejects(saveCategory(admin, { id: root, parentId: otherChild, name: "Garden", slug: "", description: "", icon: "", sortOrder: 0 }), FieldError);

    // hide cascades to sub-categories, show does not
    await setCategoryActive(admin, root, false);
    let data = await loadCategories();
    expect([root, child, grand].map((i) => data.byId.get(i)?.isActive)).toEqual([false, false, false]);
    await setCategoryActive(admin, root, true);
    data = await loadCategories();
    expect([root, child, grand].map((i) => data.byId.get(i)?.isActive)).toEqual([true, false, false]);

    await rejects(deleteCategory(admin, root)); // has sub-categories
    await deleteCategory(admin, grand);
    await deleteCategory(admin, child);
    await deleteCategory(admin, root);
    expect((await loadCategories()).byId.has(root)).toBe(false);

    // a category used by listings cannot be deleted
    const donor = await makeDonor();
    await makeDonation(donor);
    await rejects(deleteCategory(admin, await categoryId("furniture-chairs")));
  });

  it("validates and stores category questions", async () => {
    const admin = await makeAdmin();
    const cat = await saveCategory(admin, { parentId: null, name: `Medical ${uniq()}`, slug: "", description: "", icon: "", sortOrder: 0 });
    const base = { categoryId: cat, key: "", label: "Is it electric?", helpText: "", type: "boolean" as const, options: [], required: true, sortOrder: 0 };

    const q1 = await saveQuestion(admin, base);
    const stored = (await loadCategories()).questions.find((q) => q.id === q1)!;
    expect(stored).toMatchObject({ key: "is_it_electric", type: "boolean", required: true, options: [] });

    expect(((await rejects(saveQuestion(admin, base), FieldError)) as FieldError).field).toBe("key"); // same identifier twice
    expect(((await rejects(saveQuestion(admin, { ...base, key: "color", label: "Colour", type: "select", options: [{ value: "red", label: "Red" }] }), FieldError)) as FieldError).field).toBe("options");
    await rejects(saveQuestion(admin, { ...base, key: "Bad Key", label: "Another" }), FieldError);

    const q2 = await saveQuestion(admin, { ...base, key: "color", label: "Colour", type: "select", required: false, options: parseOptions("red = Red\nblue = Blue\nred = Duplicate") });
    expect((await loadCategories()).questions.find((q) => q.id === q2)!.options).toEqual([{ value: "red", label: "Red" }, { value: "blue", label: "Blue" }]);

    // switching a choice question to a free-text type drops its options
    await saveQuestion(admin, { ...base, id: q2, key: "color", label: "Colour", type: "text", required: false });
    expect((await loadCategories()).questions.find((q) => q.id === q2)!.options).toEqual([]);

    await deleteQuestion(admin, q1);
    expect((await loadCategories()).questions.some((q) => q.id === q1)).toBe(false);
    await rejects(deleteQuestion(admin, q1));
  });

  it("parses option lists", () => {
    expect(parseOptions("a\nb; c = Cee\n\n")).toEqual([{ value: "a", label: "a" }, { value: "b", label: "b" }, { value: "c", label: "Cee" }]);
    expect(slugify("Matériel médical & lits")).toBe("materiel-medical-lits");
  });
});

describe("platform settings", () => {
  it("round-trips and drives the moderation queue", async () => {
    await saveSettings({ requireModeration: true, requireVerifiedRecipients: true, siteName: "Test Site" });
    expect(await getSettings()).toEqual({ requireModeration: true, requireVerifiedRecipients: true, siteName: "Test Site" });

    const donor = await makeDonor();
    const p = { ...blankPayload({ addressLine: "1 rue Test", postalCode: "44000", city: "Nantes" }), title: "Moderated", flexible: true,
      items: [{ ...blankItem(randomUUID(), await categoryId("furniture-chairs"), "Chairs"), quantity: 3, condition: "good" as const, functionalStatus: "fully_functional" as const }] };
    const r = await persistDonation({ userId: donor.userId, org: donor.org }, p, { publish: true });
    expect((await query<{ status: string }>("SELECT status FROM donations WHERE id = $1", [r.donationId]))[0].status).toBe("pending_review");

    // an unverified recipient cannot request while verification is required
    const rec = await makeRecipient();
    await query("UPDATE organizations SET verification_status = 'unverified' WHERE id = $1", [rec.orgId]);
    const [item] = await query<{ id: string }>("SELECT id FROM donation_items WHERE donation_id = $1", [r.donationId]);
    await query("UPDATE donations SET status = 'active' WHERE id = $1", [r.donationId]);
    const err = await createRequest({ userId: rec.userId, org: { ...rec.org, verificationStatus: "unverified" } }, { donationId: r.donationId, items: [{ itemId: item.id, quantity: 1 }] }).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/verified/);

    await saveSettings({ requireModeration: false, requireVerifiedRecipients: false, siteName: "DonaLink" });
    expect((await getSettings()).requireModeration).toBe(false);
  });
});

describe("admin lists", () => {
  it("search and filter without errors, treating LIKE wildcards literally", async () => {
    const rec = await makeRecipient({ name: `Zed 100% ${uniq()}` });
    expect((await listOrganizations({ q: "100%", page: 1 })).rows.map((o) => o.id)).toContain(rec.orgId);
    expect((await listOrganizations({ q: "%", page: 1 })).rows.length).toBeLessThanOrEqual((await listOrganizations({ page: 1 })).rows.length);
    expect((await listOrganizations({ q: "no-such-thing-xyz", page: 1 })).total).toBe(0);
    expect((await listUsers({ q: rec.email, page: 1 })).rows).toHaveLength(1);
    expect((await listUsers({ role: "recipient", status: "active", page: 1 })).total).toBeGreaterThan(0);
    expect((await listAdminDonations({ status: "pending_review", page: 1 })).rows.every((d) => d.status === "pending_review")).toBe(true);
    expect((await listAudit(1)).rows.length).toBeGreaterThan(0);
  });
});
