/** Administrator editing of the category tree and of the category-specific questions shown in the donation wizard. */
import { query, tx, pgCode, PG } from "./db";
import { audit } from "./admin";
import { descendantIds, invalidateCategories, loadCategories, type QuestionOption, type QuestionType } from "./categories";
import { AdminError } from "./moderation";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const KEY = /^[a-z][a-z0-9_]{0,48}$/;
const MAX_DEPTH = 3;

export const slugify = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

export type CategoryInput = { id?: string; parentId: string | null; name: string; slug: string; description: string; icon: string; sortOrder: number };

export class FieldError extends AdminError {
  constructor(public field: string, message: string) {
    super(message, "invalid");
  }
}

export async function saveCategory(actorId: string, input: CategoryInput): Promise<string> {
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80) throw new FieldError("name", "Enter a name between 2 and 80 characters.");
  const slug = (input.slug.trim() || slugify(name)).toLowerCase();
  if (!SLUG.test(slug)) throw new FieldError("slug", "Use lowercase letters, digits and dashes only.");
  if (input.id && !UUID.test(input.id)) throw new AdminError("This category could not be found.", "not_found");
  if (input.parentId && !UUID.test(input.parentId)) throw new FieldError("parentId", "Choose a valid parent category.");

  const data = await loadCategories();
  if (input.id && !data.byId.has(input.id)) throw new AdminError("This category could not be found.", "not_found");
  if (input.parentId) {
    if (!data.byId.has(input.parentId)) throw new FieldError("parentId", "Choose a valid parent category.");
    if (input.id && (input.parentId === input.id || descendantIds(data, input.id).includes(input.parentId))) {
      throw new FieldError("parentId", "A category cannot be placed inside itself.");
    }
    let depth = 1;
    for (let p: string | null | undefined = input.parentId; p; p = data.byId.get(p)?.parentId) depth++;
    const height = (id: string): number => 1 + Math.max(0, ...(data.children.get(id) ?? []).map((c) => height(c.id)));
    // depth of the deepest descendant after the move = depth of this category + its own sub-tree height - 1
    if (depth + (input.id ? height(input.id) - 1 : 0) > MAX_DEPTH) {
      throw new FieldError("parentId", `Categories can be nested ${MAX_DEPTH} levels deep at most.`);
    }
  }
  const description = input.description.trim().slice(0, 300) || null;
  const icon = input.icon.trim().slice(0, 40) || null;
  const sort = Number.isFinite(input.sortOrder) ? Math.max(0, Math.min(9999, Math.trunc(input.sortOrder))) : 0;

  try {
    const id = await tx(async (c) => {
      let id = input.id;
      if (id) {
        await c.query(
          "UPDATE categories SET parent_id = $2, name = $3, slug = $4, description = $5, icon = $6, sort_order = $7 WHERE id = $1",
          [id, input.parentId, name, slug, description, icon, sort],
        );
      } else {
        id = (await c.query<{ id: string }>(
          "INSERT INTO categories (parent_id, name, slug, description, icon, sort_order) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
          [input.parentId, name, slug, description, icon, sort],
        )).rows[0].id;
      }
      await audit(actorId, input.id ? "category.update" : "category.create", "category", id, { name, slug }, c);
      return id;
    });
    invalidateCategories();
    return id;
  } catch (err) {
    if (pgCode(err) === PG.uniqueViolation) throw new FieldError("slug", "Another category already uses this web name.");
    throw err;
  }
}

export async function setCategoryActive(actorId: string, id: string, active: boolean): Promise<void> {
  if (!UUID.test(id)) throw new AdminError("This category could not be found.", "not_found");
  const data = await loadCategories();
  const ids = active ? [id] : [id, ...descendantIds(data, id)];
  const rows = await query("UPDATE categories SET is_active = $2 WHERE id = ANY($1::uuid[]) RETURNING id", [ids, active]);
  if (rows.length === 0) throw new AdminError("This category could not be found.", "not_found");
  await audit(actorId, active ? "category.activate" : "category.deactivate", "category", id, { affected: rows.length });
  invalidateCategories();
}

export async function deleteCategory(actorId: string, id: string): Promise<void> {
  if (!UUID.test(id)) throw new AdminError("This category could not be found.", "not_found");
  const data = await loadCategories();
  const cat = data.byId.get(id);
  if (!cat) throw new AdminError("This category could not be found.", "not_found");
  if ((data.children.get(id) ?? []).length > 0) throw new AdminError("This category has sub-categories. Move or delete them first.", "conflict");
  const [u] = await query<{ n: number }>(
    `SELECT ((SELECT count(*) FROM donations WHERE category_id = $1)
           + (SELECT count(*) FROM donation_items WHERE category_id = $1)
           + (SELECT count(*) FROM organization_needs WHERE category_id = $1))::int AS n`,
    [id],
  );
  if (u.n > 0) throw new AdminError("Donations or needs use this category. Deactivate it instead; it will stay on existing listings.", "conflict");
  await tx(async (c) => {
    await c.query("DELETE FROM categories WHERE id = $1", [id]);
    await audit(actorId, "category.delete", "category", id, { name: cat.name }, c);
  });
  invalidateCategories();
}

// ------------------------------------------------------------------ questions
export type QuestionInput = {
  id?: string; categoryId: string; key: string; label: string; helpText: string; type: QuestionType;
  options: QuestionOption[]; required: boolean; sortOrder: number;
};

const Q_TYPES: QuestionType[] = ["text", "textarea", "number", "boolean", "select", "multiselect"];

/** "red = Red, blue = Blue" or one option per line; the value part is optional. */
export function parseOptions(raw: string): QuestionOption[] {
  const out: QuestionOption[] = [];
  for (const line of raw.split(/\r?\n|;/)) {
    const t = line.trim();
    if (!t) continue;
    const [a, ...rest] = t.split("=");
    const label = (rest.length ? rest.join("=") : a).trim();
    const value = (rest.length ? slugify(a).replace(/-/g, "_") : slugify(label).replace(/-/g, "_")) || "option";
    if (!out.some((o) => o.value === value)) out.push({ value, label: label.slice(0, 80) });
  }
  return out;
}

export async function saveQuestion(actorId: string, q: QuestionInput): Promise<string> {
  if (!UUID.test(q.categoryId)) throw new AdminError("This category could not be found.", "not_found");
  if (q.id && !UUID.test(q.id)) throw new AdminError("This question could not be found.", "not_found");
  const label = q.label.trim();
  if (label.length < 2 || label.length > 120) throw new FieldError("label", "Enter the question (2 to 120 characters).");
  const key = (q.key.trim() || slugify(label).replace(/-/g, "_")).toLowerCase();
  if (!KEY.test(key)) throw new FieldError("key", "Start with a letter; use lowercase letters, digits and underscores.");
  if (!Q_TYPES.includes(q.type)) throw new FieldError("type", "Choose an answer type.");
  const needsOptions = q.type === "select" || q.type === "multiselect";
  if (needsOptions && q.options.length < 2) throw new FieldError("options", "Give at least two choices, one per line.");
  const options = needsOptions ? q.options.slice(0, 30) : [];
  const sort = Number.isFinite(q.sortOrder) ? Math.max(0, Math.min(9999, Math.trunc(q.sortOrder))) : 0;
  const data = await loadCategories();
  if (!data.byId.has(q.categoryId)) throw new AdminError("This category could not be found.", "not_found");

  try {
    const id = await tx(async (c) => {
      let id = q.id;
      if (id) {
        const r = await c.query(
          "UPDATE category_questions SET key = $3, label = $4, help_text = $5, type = $6, options = $7::jsonb, required = $8, sort_order = $9 WHERE id = $1 AND category_id = $2",
          [id, q.categoryId, key, label, q.helpText.trim().slice(0, 300) || null, q.type, JSON.stringify(options), q.required, sort],
        );
        if (r.rowCount === 0) throw new AdminError("This question could not be found.", "not_found");
      } else {
        id = (await c.query<{ id: string }>(
          `INSERT INTO category_questions (category_id, key, label, help_text, type, options, required, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8) RETURNING id`,
          [q.categoryId, key, label, q.helpText.trim().slice(0, 300) || null, q.type, JSON.stringify(options), q.required, sort],
        )).rows[0].id;
      }
      await audit(actorId, q.id ? "question.update" : "question.create", "category_question", id, { key, categoryId: q.categoryId }, c);
      return id;
    });
    invalidateCategories();
    return id;
  } catch (err) {
    if (pgCode(err) === PG.uniqueViolation) throw new FieldError("key", "This category already has a question with this identifier.");
    throw err;
  }
}

export async function setQuestionActive(actorId: string, id: string, active: boolean): Promise<void> {
  if (!UUID.test(id)) throw new AdminError("This question could not be found.", "not_found");
  const rows = await query("UPDATE category_questions SET is_active = $2 WHERE id = $1 RETURNING id", [id, active]);
  if (rows.length === 0) throw new AdminError("This question could not be found.", "not_found");
  await audit(actorId, active ? "question.activate" : "question.deactivate", "category_question", id);
  invalidateCategories();
}

export async function deleteQuestion(actorId: string, id: string): Promise<void> {
  if (!UUID.test(id)) throw new AdminError("This question could not be found.", "not_found");
  const rows = await query("DELETE FROM category_questions WHERE id = $1 RETURNING id", [id]);
  if (rows.length === 0) throw new AdminError("This question could not be found.", "not_found");
  await audit(actorId, "question.delete", "category_question", id);
  invalidateCategories();
}
