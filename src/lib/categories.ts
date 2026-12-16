import { query } from "./db";

export type Category = {
  id: string;
  parentId: string | null;
  slug: string;
  name: string;
  description: string | null;
  icon: string | null;
  sortOrder: number;
  isActive: boolean;
};

export type QuestionType = "text" | "textarea" | "number" | "boolean" | "select" | "multiselect";
export type QuestionOption = { value: string; label: string };
export type Question = {
  id: string;
  categoryId: string;
  key: string;
  label: string;
  helpText: string | null;
  type: QuestionType;
  options: QuestionOption[];
  required: boolean;
  sortOrder: number;
  isActive: boolean;
};

export type CategoryData = {
  all: Category[];
  byId: Map<string, Category>;
  children: Map<string | null, Category[]>;
  questions: Question[];
};

let cache: { at: number; data: CategoryData } | null = null;
const TTL_MS = 10_000;

export function invalidateCategories(): void {
  cache = null;
}

type CatRow = {
  id: string; parent_id: string | null; slug: string; name: string; description: string | null;
  icon: string | null; sort_order: number; is_active: boolean;
};
type QRow = {
  id: string; category_id: string; key: string; label: string; help_text: string | null; type: QuestionType;
  options: QuestionOption[]; required: boolean; sort_order: number; is_active: boolean;
};

/** All categories and questions, held in memory for a few seconds (the tree is tiny and read on every page). */
export async function loadCategories(): Promise<CategoryData> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.data;
  const [cats, qs] = await Promise.all([
    query<CatRow>("SELECT id, parent_id, slug, name, description, icon, sort_order, is_active FROM categories ORDER BY sort_order, name"),
    query<QRow>("SELECT id, category_id, key, label, help_text, type, options, required, sort_order, is_active FROM category_questions ORDER BY sort_order, label"),
  ]);
  const all: Category[] = cats.map((c) => ({
    id: c.id, parentId: c.parent_id, slug: c.slug, name: c.name, description: c.description,
    icon: c.icon, sortOrder: c.sort_order, isActive: c.is_active,
  }));
  const byId = new Map(all.map((c) => [c.id, c]));
  const children = new Map<string | null, Category[]>();
  for (const c of all) children.set(c.parentId, [...(children.get(c.parentId) ?? []), c]);
  const questions: Question[] = qs.map((q) => ({
    id: q.id, categoryId: q.category_id, key: q.key, label: q.label, helpText: q.help_text, type: q.type,
    options: Array.isArray(q.options) ? q.options : [], required: q.required, sortOrder: q.sort_order, isActive: q.is_active,
  }));
  const data = { all, byId, children, questions };
  cache = { at: Date.now(), data };
  return data;
}

/** id → [itself, parent, grandparent …] */
export function ancestorsMap(data: CategoryData): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const c of data.all) {
    const chain: string[] = [];
    let cur: Category | undefined = c;
    let guard = 0;
    while (cur && guard++ < 10) {
      chain.push(cur.id);
      cur = cur.parentId ? data.byId.get(cur.parentId) : undefined;
    }
    out.set(c.id, chain);
  }
  return out;
}

export function descendantIds(data: CategoryData, id: string): string[] {
  const out = [id];
  for (const child of data.children.get(id) ?? []) out.push(...descendantIds(data, child.id));
  return out;
}

export function topLevel(data: CategoryData, onlyActive = true): Category[] {
  return (data.children.get(null) ?? []).filter((c) => !onlyActive || c.isActive);
}

export function categoryPath(data: CategoryData, id: string): string {
  const chain = (ancestorsMap(data).get(id) ?? [id]).map((i) => data.byId.get(i)?.name ?? "").reverse();
  return chain.join(" › ");
}

/** The top-level ancestor of a category. */
export function rootOf(data: CategoryData, id: string): Category | undefined {
  const chain = ancestorsMap(data).get(id);
  return chain ? data.byId.get(chain[chain.length - 1]) : undefined;
}

/**
 * Questions that apply to a category = its own + those inherited from every ancestor
 * (most general first). Only active questions are returned.
 */
export function questionsFor(data: CategoryData, categoryId: string): Question[] {
  const chain = [...(ancestorsMap(data).get(categoryId) ?? [categoryId])].reverse(); // root first
  const out: Question[] = [];
  for (const id of chain) {
    out.push(...data.questions.filter((q) => q.categoryId === id && q.isActive));
  }
  return out;
}

/** Validate and normalise the answers a donor gave to category questions. Unknown keys are dropped. */
export function sanitizeAnswers(
  data: CategoryData,
  categoryId: string,
  raw: Record<string, unknown> | null | undefined,
): { answers: Record<string, string | number | boolean | string[]>; errors: Record<string, string> } {
  const answers: Record<string, string | number | boolean | string[]> = {};
  const errors: Record<string, string> = {};
  for (const q of questionsFor(data, categoryId)) {
    const v = raw?.[q.key];
    const empty = v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
    if (empty) {
      if (q.required) errors[q.key] = "Please answer this question.";
      continue;
    }
    switch (q.type) {
      case "boolean":
        answers[q.key] = v === true || v === "true" || v === "yes";
        break;
      case "number": {
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0 || n > 1_000_000) errors[q.key] = "Enter a number.";
        else answers[q.key] = n;
        break;
      }
      case "select": {
        const ok = q.options.some((o) => o.value === v);
        if (!ok) errors[q.key] = "Choose one of the options.";
        else answers[q.key] = String(v);
        break;
      }
      case "multiselect": {
        const arr = Array.isArray(v) ? v.map(String) : [String(v)];
        if (!arr.every((x) => q.options.some((o) => o.value === x))) errors[q.key] = "Choose from the options.";
        else answers[q.key] = arr;
        break;
      }
      default:
        answers[q.key] = String(v).slice(0, q.type === "textarea" ? 2000 : 300);
    }
  }
  return { answers, errors };
}

/** Human-readable "Label: value" pairs for display. */
export function describeAnswers(
  data: CategoryData,
  categoryId: string,
  answers: Record<string, unknown> | null | undefined,
): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  for (const q of questionsFor(data, categoryId)) {
    const v = answers?.[q.key];
    if (v === undefined || v === null || v === "") continue;
    let text: string;
    if (q.type === "boolean") text = v ? "Yes" : "No";
    else if (q.type === "select") text = q.options.find((o) => o.value === v)?.label ?? String(v);
    else if (q.type === "multiselect" && Array.isArray(v)) text = v.map((x) => q.options.find((o) => o.value === x)?.label ?? x).join(", ");
    else text = String(v);
    out.push({ label: q.label.replace(/\?$/, ""), value: text });
  }
  return out;
}
