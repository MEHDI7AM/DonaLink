import { query } from "./db";
import type { WizardImage } from "./donation-types";

export const imageUrl = (id: string, size: "main" | "thumb" = "main") => `/api/images/${id}${size === "thumb" ? "?size=thumb" : ""}`;

export async function listImages(donationId: string): Promise<WizardImage[]> {
  const rows = await query<{ id: string; item_id: string | null; is_cover: boolean; original_name: string | null }>(
    "SELECT id, item_id, is_cover, original_name FROM product_images WHERE donation_id = $1 ORDER BY sort_order, created_at",
    [donationId],
  );
  return rows.map((r) => ({ id: r.id, itemId: r.item_id, url: imageUrl(r.id), thumbUrl: imageUrl(r.id, "thumb"), isCover: r.is_cover, name: r.original_name }));
}

/** Guarantee that a donation that has photos has exactly one cover photo. */
export async function ensureCover(donationId: string): Promise<void> {
  await query(
    `UPDATE product_images SET is_cover = true
      WHERE id = (SELECT id FROM product_images WHERE donation_id = $1 ORDER BY sort_order, created_at LIMIT 1)
        AND NOT EXISTS (SELECT 1 FROM product_images WHERE donation_id = $1 AND is_cover)`,
    [donationId],
  );
}
