import { afterEach, describe, expect, it } from "vitest";
import { query } from "@/lib/db";
import { runMaintenance } from "@/lib/maintenance";
import { acceptRequest, createRequest, proposeAppointment, respondToAppointment } from "@/lib/requests";
import { GET, POST } from "@/app/api/cron/maintenance/route";
import { inDays, makeDonation, makeDonor, makeRecipient, stock, uniq } from "./helpers";

const as = (x: { userId: string; orgId: string; name?: string }) => ({ userId: x.userId, orgId: x.orgId, orgName: x.name ?? "Org" });
const notes = (orgId: string, type: string) =>
  query<{ title: string; body: string; link: string }>(
    `SELECT n.title, n.body, n.link FROM notifications n JOIN organization_members m ON m.user_id = n.user_id WHERE m.org_id = $1 AND n.type = $2 ORDER BY n.created_at`,
    [orgId, type],
  );
const status = async (table: "donations" | "donation_requests", id: string) =>
  (await query<{ status: string }>(`SELECT status FROM ${table} WHERE id = $1`, [id]))[0].status;

describe("maintenance job", () => {
  it("expires listings past their deadline, cancels unanswered requests and keeps accepted ones", async () => {
    const donor = await makeDonor();
    const r1 = await makeRecipient();
    const r2 = await makeRecipient();
    const d = await makeDonation(donor, {}, 30);
    const pending = (await createRequest({ userId: r1.userId, org: r1.org }, { donationId: d.id, items: [{ itemId: d.itemId, quantity: 5 }] })).id;
    const accepted = (await createRequest({ userId: r2.userId, org: r2.org }, { donationId: d.id, items: [{ itemId: d.itemId, quantity: 8 }] })).id;
    await acceptRequest(as(donor), accepted);
    await query("UPDATE donations SET collection_deadline = $2 WHERE id = $1", [d.id, inDays(-1)]);

    const rep = await runMaintenance();
    expect(rep.errors).toEqual([]);
    expect(rep.expired).toBeGreaterThanOrEqual(1);
    expect(await status("donations", d.id)).toBe("expired");
    expect(await status("donation_requests", pending)).toBe("cancelled");
    expect(await status("donation_requests", accepted)).toBe("accepted");
    expect(await stock(d.itemId)).toMatchObject({ quantity_reserved: 8, quantity_available: 22 }); // the accepted reservation survives
    expect((await notes(donor.orgId, "donation_expiring")).some((n) => /expired/i.test(n.title))).toBe(true);

    const again = await runMaintenance();
    expect(again.expired).toBe(0); // idempotent
  });

  it("warns once before expiry, and again after the donor extends the deadline", async () => {
    const donor = await makeDonor();
    const d = await makeDonation(donor);
    await query("UPDATE donations SET collection_deadline = $2 WHERE id = $1", [d.id, inDays(2)]);

    await runMaintenance();
    expect((await notes(donor.orgId, "donation_expiring")).filter((n) => /expires soon/i.test(n.title))).toHaveLength(1);
    await runMaintenance();
    expect((await notes(donor.orgId, "donation_expiring")).filter((n) => /expires soon/i.test(n.title))).toHaveLength(1); // not repeated

    // far deadline → nothing; then it approaches again → a second warning
    await query("UPDATE donations SET collection_deadline = $2 WHERE id = $1", [d.id, inDays(30)]);
    await runMaintenance();
    await query("UPDATE donations SET collection_deadline = $2 WHERE id = $1", [d.id, inDays(1)]);
    await query("UPDATE donations SET expiry_warned_at = now() - interval '20 days' WHERE id = $1", [d.id]); // as if warned for the earlier deadline
    await runMaintenance();
    expect((await notes(donor.orgId, "donation_expiring")).filter((n) => /expires soon/i.test(n.title))).toHaveLength(2);
  });

  it("does not warn about a listing that is fully reserved", async () => {
    const donor = await makeDonor();
    const rec = await makeRecipient();
    const d = await makeDonation(donor, {}, 4);
    const { id } = await createRequest({ userId: rec.userId, org: rec.org }, { donationId: d.id, items: [{ itemId: d.itemId, quantity: 4 }] });
    await acceptRequest(as(donor), id);
    await query("UPDATE donations SET collection_deadline = $2 WHERE id = $1", [d.id, inDays(1)]);
    await runMaintenance();
    expect(await notes(donor.orgId, "donation_expiring")).toHaveLength(0);
  });

  it("reminds both sides the day before a confirmed collection, once", async () => {
    const donor = await makeDonor();
    const rec = await makeRecipient();
    const d = await makeDonation(donor);
    const { id } = await createRequest({ userId: rec.userId, org: rec.org }, { donationId: d.id, items: [{ itemId: d.itemId, quantity: 3 }] });
    await acceptRequest(as(donor), id);
    await proposeAppointment(as(rec), id, { date: inDays(1), start: "14:00", end: "16:00" });
    const [ap] = await query<{ id: string }>("SELECT id FROM collection_appointments WHERE request_id = $1", [id]);
    await respondToAppointment(as(donor), ap.id, true);

    const first = await runMaintenance();
    expect(first.collectionReminders).toBeGreaterThanOrEqual(1);
    for (const org of [donor.orgId, rec.orgId]) {
      const n = await notes(org, "collection_reminder");
      expect(n).toHaveLength(1);
      expect(n[0].link).toBe(`/requests/${id}`);
      expect(n[0].body).toMatch(/14:00/);
    }
    expect((await runMaintenance()).collectionReminders).toBe(0);

    // a collection two days away is not reminded yet
    const d2 = await makeDonation(donor);
    const r2 = (await createRequest({ userId: rec.userId, org: rec.org }, { donationId: d2.id, items: [{ itemId: d2.itemId, quantity: 1 }] })).id;
    await acceptRequest(as(donor), r2);
    await proposeAppointment(as(rec), r2, { date: inDays(2), start: "09:00", end: "10:00" });
    const [ap2] = await query<{ id: string }>("SELECT id FROM collection_appointments WHERE request_id = $1", [r2]);
    await respondToAppointment(as(donor), ap2.id, true);
    expect((await runMaintenance()).collectionReminders).toBe(0);
  });

  it("purges stale data and keeps what is still needed", async () => {
    const rec = await makeRecipient();
    const tag = uniq();
    await query("INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, now() - interval '1 day'), ($1, $3, now() + interval '1 day')", [rec.userId, `old-${tag}`, `new-${tag}`]);
    await query(
      `INSERT INTO notifications (user_id, type, title, body, read_at, created_at) VALUES
         ($1, 'account', 'old read', 'x', now() - interval '100 days', now() - interval '100 days'),
         ($1, 'account', 'old unread', 'x', NULL, now() - interval '100 days'),
         ($1, 'account', 'recent read', 'x', now(), now() - interval '5 days')`,
      [rec.userId],
    );
    await query("INSERT INTO email_outbox (user_id, to_email, subject, body_text, status, created_at) VALUES ($1, 'a@b.c', $2, 'x', 'sent', now() - interval '45 days'), ($1, 'a@b.c', $3, 'x', 'sent', now())", [rec.userId, `old-${tag}`, `new-${tag}`]);

    const rep = await runMaintenance();
    expect(rep.purged.sessions).toBeGreaterThanOrEqual(1);
    expect((await query("SELECT 1 FROM sessions WHERE token_hash = $1", [`old-${tag}`]))).toHaveLength(0);
    expect((await query("SELECT 1 FROM sessions WHERE token_hash = $1", [`new-${tag}`]))).toHaveLength(1);
    const titles = (await query<{ title: string }>("SELECT title FROM notifications WHERE user_id = $1", [rec.userId])).map((r) => r.title);
    expect(titles).toContain("old unread"); // never dropped before the person has seen it
    expect(titles).toContain("recent read");
    expect(titles).not.toContain("old read");
    const subjects = (await query<{ subject: string }>("SELECT subject FROM email_outbox WHERE user_id = $1", [rec.userId])).map((r) => r.subject);
    expect(subjects).toEqual([`new-${tag}`]);
  });
});

describe("cron route", () => {
  const call = (handler: typeof GET, auth?: string) =>
    handler(new Request("http://localhost/api/cron/maintenance", { method: "POST", headers: auth ? { authorization: auth } : {} }));
  const original = process.env.CRON_SECRET;
  afterEach(() => {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  });

  it("is disabled until a secret is configured", async () => {
    delete process.env.CRON_SECRET;
    expect((await call(POST, "Bearer anything")).status).toBe(503);
    expect((await call(GET)).status).toBe(503);
  });

  it("rejects a missing or wrong secret and runs with the right one", async () => {
    process.env.CRON_SECRET = "s3cret-for-tests-only";
    expect((await call(POST)).status).toBe(401);
    expect((await call(POST, "Bearer wrong")).status).toBe(401);
    expect((await call(POST, "Bearer s3cret-for-tests-only-but-longer")).status).toBe(401);
    const ok = await call(POST, "Bearer s3cret-for-tests-only");
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ errors: [], purged: expect.any(Object) });
    expect((await call(GET, "bearer s3cret-for-tests-only")).status).toBe(200);
  });
});

