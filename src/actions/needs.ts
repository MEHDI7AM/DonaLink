"use server";

import { revalidatePath } from "next/cache";
import { requireOrgUser } from "@/lib/auth/session";
import { fail, intOrNull, str, strOrNull, succeed, type ActionState } from "@/lib/action-types";
import { loadCategories } from "@/lib/categories";
import { CONDITIONS, UNITS } from "@/lib/constants";
import { todayISO } from "@/lib/dates";
import { maybeOne, query } from "@/lib/db";

const NEED_LIMIT = 50;

/** Create (no id) or update (id) one of the recipient's needs / wishlist entries. */
export async function saveNeedAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser("recipient");
  const id = str(fd, "id", 64);
  const title = str(fd, "title", 200);
  const categoryId = str(fd, "categoryId", 64);
  const quantity = intOrNull(fd, "quantity");
  const unit = str(fd, "unit", 40) || "piece(s)";
  const cond = str(fd, "minCondition", 20);
  const deadline = strOrNull(fd, "deadline", 10);
  const radius = intOrNull(fd, "radiusKm");
  const transport = str(fd, "transport", 12) || "none";

  const errors: Record<string, string> = {};
  if (!title) errors.title = "Give this need a short title.";
  const cats = await loadCategories();
  if (!cats.byId.has(categoryId)) errors.categoryId = "Choose a category.";
  if (!quantity || quantity < 1 || quantity > 100000) errors.quantity = "Enter how many you need (1 or more).";
  if (!(UNITS as readonly string[]).includes(unit)) errors.unit = "Choose a unit.";
  if (!(CONDITIONS as readonly string[]).includes(cond)) errors.minCondition = "Choose the minimum condition.";
  if (deadline && (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || deadline < todayISO())) errors.deadline = "The deadline must be today or later.";
  if (radius !== null && (radius < 1 || radius > 2000)) errors.radiusKm = "Enter a distance between 1 and 2000 km.";
  if (!["none", "preferred", "required"].includes(transport)) errors.transport = "Choose an option.";
  if (Object.keys(errors).length > 0) return fail("Please check the highlighted fields.", errors);

  const vals = [title, str(fd, "description", 1000) || null, categoryId, quantity, unit, cond, radius, deadline, transport];
  if (id) {
    const r = await query("UPDATE organization_needs SET title=$3, description=$4, category_id=$5, quantity=$6, unit=$7, min_condition=$8, radius_km=$9, deadline=$10, transport=$11 WHERE id=$1 AND org_id=$2 RETURNING id", [id, user.org.id, ...vals]);
    if (r.length === 0) return fail("This need could not be found.");
  } else {
    const n = await maybeOne<{ n: number }>("SELECT count(*)::int AS n FROM organization_needs WHERE org_id = $1 AND status = 'active'", [user.org.id]);
    if ((n?.n ?? 0) >= NEED_LIMIT) return fail(`You can have up to ${NEED_LIMIT} active needs. Archive some first.`);
    await query("INSERT INTO organization_needs (org_id, title, description, category_id, quantity, unit, min_condition, radius_km, deadline, transport) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [user.org.id, ...vals]);
  }
  revalidatePath("/needs");
  revalidatePath("/dashboard");
  revalidatePath("/discover");
  return succeed(id ? "Need updated." : "Need added. We will tell you when a matching donation appears.");
}

export async function setNeedStatusAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser("recipient");
  const status = str(fd, "status", 12);
  if (!["active", "fulfilled", "archived", "delete"].includes(status)) return fail("Unknown action.");
  const id = str(fd, "id", 64);
  if (status === "delete") await query("DELETE FROM organization_needs WHERE id = $1 AND org_id = $2", [id, user.org.id]);
  else await query("UPDATE organization_needs SET status = $3 WHERE id = $1 AND org_id = $2", [id, user.org.id, status]);
  revalidatePath("/needs");
  revalidatePath("/dashboard");
  return succeed();
}
