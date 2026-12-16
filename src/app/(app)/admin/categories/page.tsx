import Link from "next/link";
import clsx from "clsx";
import { requireAdmin } from "@/lib/auth/session";
import { descendantIds, loadCategories, type Category, type CategoryData } from "@/lib/categories";
import { query } from "@/lib/db";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { Icon } from "@/components/icons";
import { CategoryForm, CategoryRowActions, QuestionForm, QuestionRowActions } from "@/components/admin/admin-forms";

export const metadata = { title: "Categories · Administration" };

const TYPE_LABEL: Record<string, string> = { text: "Short text", textarea: "Long text", number: "Number", boolean: "Yes / no", select: "One choice", multiselect: "Several choices" };

type Flat = { cat: Category; depth: number };
function flatten(data: CategoryData, parent: string | null = null, depth = 0): Flat[] {
  return (data.children.get(parent) ?? []).flatMap((cat) => [{ cat, depth }, ...flatten(data, cat.id, depth + 1)]);
}

export default async function AdminCategoriesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const data = await loadCategories();
  const flat = flatten(data);
  const selected = sp.cat ? data.byId.get(sp.cat) : undefined;

  // how many listings and needs use each category (own level only) → decides whether "Delete" is offered
  const usage = new Map(
    (await query<{ id: string; n: number }>(
      `SELECT category_id AS id, count(*)::int AS n FROM (
         SELECT category_id FROM donation_items UNION ALL SELECT category_id FROM organization_needs UNION ALL
         SELECT category_id FROM donations WHERE category_id IS NOT NULL) u GROUP BY category_id`,
    )).map((r) => [r.id, r.n]),
  );
  const questionCount = (id: string) => data.questions.filter((q) => q.categoryId === id).length;

  const blocked = new Set(selected ? descendantIds(data, selected.id) : []);
  const parentOptions = flat
    .filter(({ cat }) => !blocked.has(cat.id) && flat.find((f) => f.cat.id === cat.id)!.depth < 2)
    .map(({ cat, depth }) => ({ value: cat.id, label: `${"— ".repeat(depth)}${cat.name}` }));

  const questions = selected ? data.questions.filter((q) => q.categoryId === selected.id) : [];

  return (
    <>
      <PageHeader title="Categories" subtitle="The tree donors pick from, and the extra questions asked for each kind of product." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <Card className="self-start p-3">
          <ul className="grid gap-0.5">
            {flat.map(({ cat, depth }) => (
              <li key={cat.id} style={{ paddingLeft: `${depth * 1.1}rem` }}>
                <Link
                  href={`/admin/categories?cat=${cat.id}`}
                  aria-current={selected?.id === cat.id ? "page" : undefined}
                  className={clsx(
                    "flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm hover:bg-sand-100",
                    selected?.id === cat.id && "bg-brand-50 font-semibold text-brand-900",
                    !cat.isActive && "text-sand-500",
                  )}
                >
                  <span className="min-w-0 truncate">{cat.name}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {!cat.isActive && <Badge tone="sand" icon="eye-off">Hidden</Badge>}
                    {questionCount(cat.id) > 0 && <span className="text-xs text-sand-500">{questionCount(cat.id)} question{questionCount(cat.id) === 1 ? "" : "s"}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/admin/categories" className="btn-secondary btn-sm mt-3 w-full"><Icon name="plus-circle" className="size-4" /> New top-level category</Link>
        </Card>

        <div className="grid gap-6">
          {!selected ? (
            <Card className="p-5">
              <h2 className="mb-3 text-lg font-bold">New category</h2>
              <CategoryForm parentOptions={parentOptions} />
              <p className="hint mt-4">Select a category on the left to edit it, add sub-categories or manage its questions.</p>
            </Card>
          ) : (
            <>
              <Card className="p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-bold">{selected.name}</h2>
                  <CategoryRowActions
                    id={selected.id} active={selected.isActive}
                    deletable={(data.children.get(selected.id) ?? []).length === 0 && !usage.get(selected.id)}
                  />
                </div>
                {!selected.isActive && <Alert tone="warn" className="mb-3">Hidden: donors cannot pick this category. Existing listings keep it.</Alert>}
                <CategoryForm
                  key={selected.id} parentOptions={parentOptions}
                  category={{ id: selected.id, parentId: selected.parentId, name: selected.name, slug: selected.slug, description: selected.description ?? "", icon: selected.icon ?? "", sortOrder: selected.sortOrder }}
                />
              </Card>

              <Card className="p-5">
                <h2 className="mb-1 text-lg font-bold">Questions for “{selected.name}”</h2>
                <p className="hint mb-4">Asked in the donation form for every product in this category and its sub-categories.</p>
                {questions.length === 0 ? (
                  <p className="mb-4 text-sand-600">No question yet.</p>
                ) : (
                  <ul className="mb-4 grid gap-2">
                    {questions.map((q) => (
                      <li key={q.id} className="rounded-xl border border-sand-200">
                        <details>
                          <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3">
                            <span className={clsx("font-semibold", !q.isActive && "text-sand-500 line-through")}>{q.label}</span>
                            <span className="flex gap-1.5">
                              <Badge tone="sand">{TYPE_LABEL[q.type] ?? q.type}</Badge>
                              {q.required && <Badge tone="warn">Required</Badge>}
                              {!q.isActive && <Badge tone="sand" icon="eye-off">Hidden</Badge>}
                            </span>
                          </summary>
                          <div className="grid gap-4 border-t border-sand-200 p-4">
                            <QuestionForm
                              categoryId={selected.id}
                              question={{
                                id: q.id, key: q.key, label: q.label, helpText: q.helpText ?? "", type: q.type, required: q.required, sortOrder: q.sortOrder,
                                options: q.options.map((o) => `${o.value} = ${o.label}`).join("\n"),
                              }}
                            />
                            <QuestionRowActions id={q.id} active={q.isActive} />
                          </div>
                        </details>
                      </li>
                    ))}
                  </ul>
                )}
                <details className="rounded-xl border border-dashed border-sand-300">
                  <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 font-semibold text-brand-800"><Icon name="plus-circle" className="size-5" /> Add a question</summary>
                  <div className="border-t border-sand-200 p-4"><QuestionForm categoryId={selected.id} /></div>
                </details>
              </Card>

              <Card className="p-5">
                <h2 className="mb-3 text-lg font-bold">Add a sub-category</h2>
                {flat.find((f) => f.cat.id === selected.id)!.depth >= 2 ? (
                  <p className="text-sand-600">Categories can be nested three levels deep at most.</p>
                ) : (
                  <CategoryForm key={`new-${selected.id}`} parentOptions={parentOptions} defaultParentId={selected.id} />
                )}
              </Card>
            </>
          )}
        </div>
      </div>
    </>
  );
}
