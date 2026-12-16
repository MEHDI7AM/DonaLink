import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { maybeOne, query } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { forbidden, isSameOrigin } from "@/lib/csrf";
import { limits } from "@/lib/env";
import { ImageError, processImage } from "@/lib/images";
import { hit } from "@/lib/ratelimit";
import { storage } from "@/lib/storage";
import { ensureCover, imageUrl } from "@/lib/product-images";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Upload one photo for a donation the signed-in donor owns. multipart: file, itemId? */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return forbidden();
  const { id } = await params;
  const user = await getSession();
  if (!user?.org || user.org.kind !== "donor") return Response.json({ error: "Please sign in as a donor." }, { status: 401 });
  if (!UUID.test(id)) return Response.json({ error: "Donation not found." }, { status: 404 });
  if (!hit(`upload:${user.id}`, 120, 10 * 60_000).allowed) return Response.json({ error: "Too many uploads. Please wait a few minutes." }, { status: 429 });

  const d = await maybeOne<{ id: string; status: string }>("SELECT id, status FROM donations WHERE id = $1 AND org_id = $2", [id, user.org.id]);
  if (!d || ["removed", "deleted", "completed"].includes(d.status)) return Response.json({ error: "Donation not found." }, { status: 404 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: "The upload could not be read. Please try again." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) return Response.json({ error: "No photo received." }, { status: 400 });
  const itemRaw = form.get("itemId");
  const itemId = typeof itemRaw === "string" && itemRaw ? itemRaw : null;
  if (itemId) {
    if (!UUID.test(itemId)) return Response.json({ error: "Unknown product." }, { status: 400 });
    const ok = await maybeOne("SELECT 1 FROM donation_items WHERE id = $1 AND donation_id = $2", [itemId, id]);
    if (!ok) return Response.json({ error: "Unknown product." }, { status: 400 });
  }

  const [counts] = await query<{ total: number; per_item: number }>(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE item_id = $2)::int AS per_item FROM product_images WHERE donation_id = $1`,
    [id, itemId],
  );
  if (counts.total >= limits.maxImagesPerDonation) return Response.json({ error: `A donation can have up to ${limits.maxImagesPerDonation} photos.` }, { status: 400 });
  if (itemId && counts.per_item >= limits.maxImagesPerItem) return Response.json({ error: `A product can have up to ${limits.maxImagesPerItem} photos.` }, { status: 400 });

  let processed;
  try {
    processed = await processImage(Buffer.from(await file.arrayBuffer()));
  } catch (err) {
    if (err instanceof ImageError) return Response.json({ error: err.message }, { status: 400 });
    console.error("[upload]", err);
    return Response.json({ error: "This photo could not be processed." }, { status: 500 });
  }

  const base = `donations/${id}/${randomUUID()}`;
  const mainKey = `${base}.webp`;
  const thumbKey = `${base}-thumb.webp`;
  await storage.put(mainKey, processed.main);
  await storage.put(thumbKey, processed.thumb);
  try {
    const [row] = await query<{ id: string; is_cover: boolean }>(
      `INSERT INTO product_images (donation_id, item_id, storage_key, thumb_key, mime, width, height, size_bytes, original_name, sort_order, uploaded_by)
       VALUES ($1,$2,$3,$4,'image/webp',$5,$6,$7,$8,(SELECT coalesce(max(sort_order), -1) + 1 FROM product_images WHERE donation_id = $1),$9)
       RETURNING id, is_cover`,
      [id, itemId, mainKey, thumbKey, processed.width, processed.height, processed.main.length, file.name.slice(0, 200) || null, user.id],
    );
    await ensureCover(id);
    const cover = await maybeOne<{ is_cover: boolean }>("SELECT is_cover FROM product_images WHERE id = $1", [row.id]);
    return Response.json({
      image: { id: row.id, itemId, url: imageUrl(row.id), thumbUrl: imageUrl(row.id, "thumb"), isCover: cover?.is_cover ?? false, name: file.name.slice(0, 200) || null },
    });
  } catch (err) {
    await Promise.all([storage.delete(mainKey), storage.delete(thumbKey)]).catch(() => {});
    console.error("[upload]", err);
    return Response.json({ error: "The photo could not be saved." }, { status: 500 });
  }
}
