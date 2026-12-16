import { NextRequest } from "next/server";
import { maybeOne, query, tx } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { forbidden, isSameOrigin } from "@/lib/csrf";
import { storage } from "@/lib/storage";
import { ensureCover } from "@/lib/product-images";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_STATUSES = ["active", "paused", "completed", "expired"];

type Row = { id: string; donation_id: string; item_id: string | null; storage_key: string; thumb_key: string; org_id: string; status: string };

async function load(id: string): Promise<Row | null> {
  if (!UUID.test(id)) return null;
  return maybeOne<Row>(
    `SELECT i.id, i.donation_id, i.item_id, i.storage_key, i.thumb_key, d.org_id, d.status
       FROM product_images i JOIN donations d ON d.id = i.donation_id WHERE i.id = $1`,
    [id],
  );
}

async function ownerOrAdmin(orgId: string): Promise<{ allowed: boolean; userId: string | null }> {
  const user = await getSession();
  if (!user) return { allowed: false, userId: null };
  return { allowed: user.role === "admin" || user.org?.id === orgId, userId: user.id };
}

/** Photos of published donations are public; drafts and moderated listings only to their owner and admins. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const img = await load(id);
  if (!img || img.status === "deleted") return new Response("Not found", { status: 404 });
  const isPublic = PUBLIC_STATUSES.includes(img.status);
  if (!isPublic && !(await ownerOrAdmin(img.org_id)).allowed) return new Response("Not found", { status: 404 });
  const thumb = req.nextUrl.searchParams.get("size") === "thumb";
  const data = await storage.get(thumb ? img.thumb_key : img.storage_key);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "image/webp",
      "Content-Length": String(data.length),
      "Cache-Control": isPublic ? "public, max-age=86400, stale-while-revalidate=604800" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Change the cover photo or the product a photo belongs to. JSON: { cover?: true, itemId?: string | null } */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return forbidden();
  const { id } = await params;
  const img = await load(id);
  if (!img) return Response.json({ error: "Photo not found." }, { status: 404 });
  if (!(await ownerOrAdmin(img.org_id)).allowed) return Response.json({ error: "Photo not found." }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { cover?: unknown; itemId?: unknown } | null;
  if (!body) return Response.json({ error: "Invalid request." }, { status: 400 });

  const itemId = body.itemId === undefined ? undefined : typeof body.itemId === "string" && UUID.test(body.itemId) ? body.itemId : null;
  const badItem = await tx(async (c) => {
    if (itemId !== undefined) {
      if (itemId) {
        const ok = await c.query("SELECT 1 FROM donation_items WHERE id = $1 AND donation_id = $2", [itemId, img.donation_id]);
        if (ok.rowCount === 0) return true;
      }
      await c.query("UPDATE product_images SET item_id = $2 WHERE id = $1", [id, itemId]);
    }
    if (body.cover === true) {
      await c.query("UPDATE product_images SET is_cover = false WHERE donation_id = $1 AND is_cover", [img.donation_id]);
      await c.query("UPDATE product_images SET is_cover = true WHERE id = $1", [id]);
    }
    return false;
  });
  if (badItem) return Response.json({ error: "Unknown product." }, { status: 400 });
  return Response.json({ ok: true });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return forbidden();
  const { id } = await params;
  const img = await load(id);
  if (!img) return Response.json({ ok: true });
  if (!(await ownerOrAdmin(img.org_id)).allowed) return Response.json({ error: "Photo not found." }, { status: 404 });
  await query("DELETE FROM product_images WHERE id = $1", [id]);
  await Promise.all([storage.delete(img.storage_key), storage.delete(img.thumb_key)]).catch(() => {});
  await ensureCover(img.donation_id);
  return Response.json({ ok: true });
}
