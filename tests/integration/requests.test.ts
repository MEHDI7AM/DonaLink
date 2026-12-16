import { describe, expect, it } from "vitest";
import { query } from "@/lib/db";
import { DonationError, persistDonation } from "@/lib/donation-write";
import {
  acceptRequest, cancelRequest, confirmCollection, counterOffer, createRequest, proposeAppointment, rejectRequest, RequestError,
  respondToAppointment, respondToCounter,
} from "@/lib/requests";
import { inDays, makeDonation, makeDonor, makeRecipient, stock, today } from "./helpers";

const ask = (r: Awaited<ReturnType<typeof makeRecipient>>, donationId: string, itemId: string, quantity: number, extra = {}) =>
  createRequest({ userId: r.userId, org: r.org }, { donationId, items: [{ itemId, quantity }], ...extra });

const as = (x: { userId: string; orgId: string; name?: string }) => ({ userId: x.userId, orgId: x.orgId, orgName: x.name ?? "Org" });

describe("request workflow", () => {
  it("handles a partial request: reserve on accept, release on cancel", async () => {
    const donor = await makeDonor();
    const rec = await makeRecipient();
    const d = await makeDonation(donor, {}, 40);

    const { id } = await ask(rec, d.id, d.itemId, 15);
    expect((await stock(d.itemId)).quantity_reserved).toBe(0); // nothing reserved until accepted

    await acceptRequest(as(donor), id);
    expect(await stock(d.itemId)).toMatchObject({ quantity_reserved: 15, quantity_available: 25 });

    await cancelRequest(as(rec), id, "plans changed");
    expect(await stock(d.itemId)).toMatchObject({ quantity_reserved: 0, quantity_available: 40 });
    const [r] = await query<{ status: string }>("SELECT status FROM donation_requests WHERE id = $1", [id]);
    expect(r.status).toBe("cancelled");
  });

  it("refuses to request more than is available and a second open request", async () => {
    const donor = await makeDonor();
    const rec = await makeRecipient();
    const d = await makeDonation(donor, {}, 10);
    await expect(ask(rec, d.id, d.itemId, 11)).rejects.toMatchObject({ code: "stock" });
    await expect(ask(rec, d.id, d.itemId, 0)).rejects.toBeInstanceOf(RequestError);
    await ask(rec, d.id, d.itemId, 5);
    await expect(ask(rec, d.id, d.itemId, 2)).rejects.toMatchObject({ code: "conflict" });
  });

  it("never overbooks when two accepts race (business rule: reservation integrity)", async () => {
    const donor = await makeDonor();
    const a = await makeRecipient();
    const b = await makeRecipient();
    const d = await makeDonation(donor, {}, 25);
    const ra = await ask(a, d.id, d.itemId, 15);
    const rb = await ask(b, d.id, d.itemId, 15);

    const results = await Promise.allSettled([acceptRequest(as(donor), ra.id), acceptRequest(as(donor), rb.id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(failed.reason).toMatchObject({ code: "stock" });

    const s = await stock(d.itemId);
    expect(s.quantity_reserved).toBe(15);
    expect(s.quantity_available).toBe(10);
  });

  it("many parallel accepts can never exceed the total", async () => {
    const donor = await makeDonor();
    const d = await makeDonation(donor, {}, 10);
    const recs = await Promise.all(Array.from({ length: 6 }, () => makeRecipient()));
    const reqs = await Promise.all(recs.map((r) => ask(r, d.id, d.itemId, 4)));
    const results = await Promise.allSettled(reqs.map((q) => acceptRequest(as(donor), q.id)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2); // 4 + 4 = 8 ≤ 10, a third would be 12
    const s = await stock(d.itemId);
    expect(s.quantity_reserved).toBe(8);
    expect(s.quantity_available).toBe(2);
  });

  it("supports counter-offers", async () => {
    const donor = await makeDonor();
    const rec = await makeRecipient();
    const d = await makeDonation(donor, {}, 30);
    const { id } = await ask(rec, d.id, d.itemId, 20);
    await expect(counterOffer(as(donor), id, [{ itemId: d.itemId, quantity: 25 }])).rejects.toMatchObject({ code: "invalid" });
    await expect(counterOffer(as(donor), id, [{ itemId: d.itemId, quantity: 20 }])).rejects.toMatchObject({ code: "invalid" });
    await counterOffer(as(donor), id, [{ itemId: d.itemId, quantity: 12 }], "Only 12 are in good shape");
    expect((await stock(d.itemId)).quantity_reserved).toBe(0);
    await respondToCounter({ ...as(rec), orgName: rec.name }, id, true);
    expect(await stock(d.itemId)).toMatchObject({ quantity_reserved: 12, quantity_available: 18 });
  });

  it("lets the recipient decline a counter-offer", async () => {
    const donor = await makeDonor();
    const rec = await makeRecipient();
    const d = await makeDonation(donor, {}, 30);
    const { id } = await ask(rec, d.id, d.itemId, 20);
    await counterOffer(as(donor), id, [{ itemId: d.itemId, quantity: 5 }]);
    await respondToCounter({ ...as(rec), orgName: rec.name }, id, false);
    const [r] = await query<{ status: string }>("SELECT status FROM donation_requests WHERE id = $1", [id]);
    expect(r.status).toBe("cancelled");
    expect((await stock(d.itemId)).quantity_reserved).toBe(0);
  });

  it("only the donor can decide; strangers see nothing", async () => {
    const donor = await makeDonor();
    const rec = await makeRecipient();
    const stranger = await makeRecipient();
    const d = await makeDonation(donor, {}, 10);
    const { id } = await ask(rec, d.id, d.itemId, 3);
    await expect(acceptRequest(as(rec), id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(acceptRequest(as(stranger), id)).rejects.toMatchObject({ code: "not_found" });
    await expect(cancelRequest(as(stranger), id)).rejects.toMatchObject({ code: "not_found" });
    await rejectRequest(as(donor), id, "Sorry");
    await expect(acceptRequest(as(donor), id)).rejects.toMatchObject({ code: "conflict" });
  });

  it("schedules a collection and completes only when both parties confirm, on or after the date", async () => {
    const donor = await makeDonor();
    const rec = await makeRecipient();
    const d = await makeDonation(donor, {}, 6);
    const { id } = await ask(rec, d.id, d.itemId, 6);
    await expect(proposeAppointment(as(rec), id, { date: today(), start: "09:00", end: "10:00" })).rejects.toMatchObject({ code: "conflict" }); // not accepted yet
    await acceptRequest(as(donor), id);

    await expect(proposeAppointment(as(rec), id, { date: "2020-01-01", start: "09:00", end: "10:00" })).rejects.toBeInstanceOf(RequestError);
    await expect(proposeAppointment(as(rec), id, { date: today(), start: "11:00", end: "10:00" })).rejects.toBeInstanceOf(RequestError);

    // future date first → cannot be confirmed as collected yet
    await proposeAppointment({ ...as(rec), orgName: rec.name }, id, { date: inDays(3), start: "10:00", end: "12:00" });
    const [ap1] = await query<{ id: string }>("SELECT id FROM collection_appointments WHERE request_id = $1 AND status = 'proposed'", [id]);
    await expect(respondToAppointment({ ...as(rec), orgName: rec.name }, ap1.id, true)).rejects.toMatchObject({ code: "forbidden" }); // proposer cannot self-confirm
    await respondToAppointment({ ...as(donor), orgName: "Donor" }, ap1.id, true);
    expect((await query<{ status: string }>("SELECT status FROM donation_requests WHERE id = $1", [id]))[0].status).toBe("collection_scheduled");
    await expect(confirmCollection({ ...as(donor), orgName: "Donor" }, id)).rejects.toMatchObject({ code: "invalid" });

    // reschedule to today (a new proposal supersedes the confirmed one once accepted)
    await proposeAppointment({ ...as(donor), orgName: "Donor" }, id, { date: today(), start: "09:00", end: "17:00" });
    const [ap2] = await query<{ id: string }>("SELECT id FROM collection_appointments WHERE request_id = $1 AND status = 'proposed'", [id]);
    await respondToAppointment({ ...as(rec), orgName: rec.name }, ap2.id, true);
    const statuses = await query<{ status: string }>("SELECT status FROM collection_appointments WHERE request_id = $1 ORDER BY created_at", [id]);
    expect(statuses.map((s) => s.status)).toEqual(["superseded", "confirmed"]);

    expect(await confirmCollection({ ...as(donor), orgName: "Donor" }, id)).toEqual({ completed: false });
    expect((await query<{ status: string }>("SELECT status FROM donation_requests WHERE id = $1", [id]))[0].status).toBe("collection_scheduled");
    expect(await confirmCollection({ ...as(rec), orgName: rec.name }, id)).toEqual({ completed: true });

    expect((await query<{ status: string }>("SELECT status FROM donation_requests WHERE id = $1", [id]))[0].status).toBe("completed");
    expect((await query<{ status: string }>("SELECT status FROM reserved_quantities WHERE request_id = $1", [id]))[0].status).toBe("fulfilled");
    expect((await query<{ status: string }>("SELECT status FROM donations WHERE id = $1", [d.id]))[0].status).toBe("completed");
    expect((await stock(d.itemId)).quantity_reserved).toBe(6); // fulfilled stock stays taken
  });

  it("a donor edit can never drop the total below what is reserved, nor delete requested products", async () => {
    const donor = await makeDonor();
    const rec = await makeRecipient();
    const d = await makeDonation(donor, {}, 20);
    const { id } = await ask(rec, d.id, d.itemId, 12);
    await acceptRequest(as(donor), id);

    const lower = { ...d.payload, id: d.id, items: d.payload.items.map((i) => ({ ...i, id: d.itemId, quantity: 8 })) };
    await expect(persistDonation({ userId: donor.userId, org: donor.org }, lower, { publish: false })).rejects.toMatchObject({ code: "below_reserved" });

    const ok = { ...lower, items: lower.items.map((i) => ({ ...i, quantity: 12 })) };
    await persistDonation({ userId: donor.userId, org: donor.org }, ok, { publish: false });
    expect((await stock(d.itemId)).quantity_available).toBe(0);

    const empty = { ...ok, items: [{ ...ok.items[0], id: crypto.randomUUID() }] }; // drops the requested item
    await expect(persistDonation({ userId: donor.userId, org: donor.org }, empty, { publish: false })).rejects.toBeInstanceOf(DonationError);
  });

  it("does not let a donor request their own donation, nor request a paused one", async () => {
    const donor = await makeDonor();
    const rec = await makeRecipient();
    const d = await makeDonation(donor, {}, 5);
    await expect(createRequest({ userId: donor.userId, org: { ...donor.org, kind: "recipient", verificationStatus: "verified" } }, { donationId: d.id, items: [{ itemId: d.itemId, quantity: 1 }] })).rejects.toMatchObject({ code: "forbidden" });
    await query("UPDATE donations SET status = 'paused' WHERE id = $1", [d.id]);
    await expect(ask(rec, d.id, d.itemId, 1)).rejects.toMatchObject({ code: "conflict" });
  });
});
