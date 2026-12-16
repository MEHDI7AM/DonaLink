import { describe, expect, it } from "vitest";
import { query } from "@/lib/db";
import { getOpenNeed, listPublicNeeds } from "@/lib/needs-read";
import { categoryId, inDays, makeRecipient, uniq } from "./helpers";

async function addNeed(orgId: string, over: { slug?: string; title?: string; deadline?: string | null; status?: string; quantity?: number; description?: string } = {}) {
  const [r] = await query<{ id: string }>(
    `INSERT INTO organization_needs (org_id, category_id, title, description, quantity, deadline, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [orgId, await categoryId(over.slug ?? "furniture-chairs"), over.title ?? `Need ${uniq()}`, over.description ?? null, over.quantity ?? 10, over.deadline ?? null, over.status ?? "active"],
  );
  return r.id;
}

const NANTES = { lat: 47.2184, lng: -1.5536 };
const PARIS = { lat: 48.8566, lng: 2.3522 };
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe("needs discovery for donors", () => {
  it("lists active needs, hides expired, fulfilled and archived ones", async () => {
    const org = await makeRecipient({ name: `Needy ${uniq()}`, ...NANTES });
    const tag = uniq();
    const open = await addNeed(org.orgId, { title: `Open ${tag}` });
    const future = await addNeed(org.orgId, { title: `Future ${tag}`, deadline: inDays(10) });
    const expired = await addNeed(org.orgId, { title: `Expired ${tag}`, deadline: inDays(-1) });
    const fulfilled = await addNeed(org.orgId, { title: `Done ${tag}`, status: "fulfilled" });
    const archived = await addNeed(org.orgId, { title: `Old ${tag}`, status: "archived" });

    const { rows } = await listPublicNeeds({ q: tag }, NANTES);
    expect(ids(rows).sort()).toEqual([open, future].sort());
    for (const hidden of [expired, fulfilled, archived]) expect(ids(rows)).not.toContain(hidden);
    expect(rows[0]).toMatchObject({ orgId: org.orgId, orgName: org.name, verified: true, categoryName: "Chairs" });
  });

  it("hides needs of suspended or deleted organizations and of organizations nobody can answer for", async () => {
    const tag = uniq();
    const suspended = await makeRecipient();
    const deleted = await makeRecipient();
    const visible = await makeRecipient();
    const a = await addNeed(suspended.orgId, { title: `Susp ${tag}` });
    const b = await addNeed(deleted.orgId, { title: `Del ${tag}` });
    const c = await addNeed(visible.orgId, { title: `Visible ${tag}` });
    await query("UPDATE users SET status = 'suspended' WHERE id = $1", [suspended.userId]);
    await query("UPDATE organizations SET deleted_at = now() WHERE id = $1", [deleted.orgId]);

    const { rows } = await listPublicNeeds({ q: tag }, NANTES);
    expect(ids(rows)).toEqual([c]);
    expect(ids(rows)).not.toContain(a);
    expect(ids(rows)).not.toContain(b);
  });

  it("filters by category (including sub-categories), text and distance, nearest first", async () => {
    const tag = uniq();
    const near = await makeRecipient({ ...NANTES });
    const far = await makeRecipient({ ...PARIS });
    const nChairs = await addNeed(near.orgId, { title: `Chairs ${tag}`, slug: "furniture-chairs" });
    const nBeds = await addNeed(near.orgId, { title: `Beds ${tag}`, slug: "medical-hospital-beds" });
    const fChairs = await addNeed(far.orgId, { title: `Chairs far ${tag}`, slug: "furniture-chairs" });

    const all = await listPublicNeeds({ q: tag }, NANTES);
    expect(ids(all.rows).slice(0, 2).sort()).toEqual([nChairs, nBeds].sort()); // both nearby needs come before Paris
    expect(ids(all.rows)[2]).toBe(fChairs);
    expect(all.rows[2].distanceKm).toBeGreaterThan(300);
    expect(all.rows[0].distanceKm).toBeLessThan(10);

    const chairs = await listPublicNeeds({ q: tag, categoryId: await categoryId("furniture-chairs") }, NANTES);
    expect(ids(chairs.rows).sort()).toEqual([nChairs, fChairs].sort());

    const within50 = await listPublicNeeds({ q: tag, maxKm: 50 }, NANTES);
    expect(ids(within50.rows).sort()).toEqual([nChairs, nBeds].sort());

    // without a position there is no distance and the km filter is ignored
    const anon = await listPublicNeeds({ q: tag, maxKm: 50 }, { lat: null, lng: null });
    expect(anon.total).toBe(3);
    expect(anon.rows.every((r) => r.distanceKm === null)).toBe(true);
  });

  it("treats search text literally and paginates", async () => {
    const tag = uniq();
    const org = await makeRecipient({ ...NANTES });
    for (let i = 0; i < 5; i++) await addNeed(org.orgId, { title: `Page ${tag} ${i}` });
    const p1 = await listPublicNeeds({ q: tag, pageSize: 2, page: 1 }, NANTES);
    const p3 = await listPublicNeeds({ q: tag, pageSize: 2, page: 3 }, NANTES);
    expect(p1).toMatchObject({ total: 5, pages: 3 });
    expect(p1.rows).toHaveLength(2);
    expect(p3.rows).toHaveLength(1);
    // % and _ are not wildcards
    expect((await listPublicNeeds({ q: "%" }, NANTES)).rows.every((r) => `${r.title}${r.description ?? ""}${r.orgName}`.includes("%"))).toBe(true);
    expect((await listPublicNeeds({ q: `${tag}_` }, NANTES)).total).toBe(0);
  });

  it("getOpenNeed only returns needs that are still open to donors", async () => {
    const org = await makeRecipient();
    const open = await addNeed(org.orgId, { title: "Open one", quantity: 7 });
    const done = await addNeed(org.orgId, { status: "fulfilled" });
    expect(await getOpenNeed(open)).toMatchObject({ id: open, title: "Open one", quantity: 7 });
    expect(await getOpenNeed(done)).toBeNull();
    expect(await getOpenNeed("not-a-uuid")).toBeNull();
    expect(await getOpenNeed("00000000-0000-4000-8000-000000000000")).toBeNull();
  });
});
