import { query } from "./db";
import { ancestorsMap, loadCategories } from "./categories";
import type { Condition } from "./constants";
import { todayISO } from "./dates";
import type { MatchContext, MatchNeed } from "./matching";
import type { OrgRule } from "./scheduling";

type NeedRow = {
  id: string; title: string; category_id: string; quantity: number; min_condition: Condition; radius_km: number | null;
  deadline: string | null; transport: "none" | "preferred" | "required";
};

/** Everything the matching engine needs to know about one recipient organisation. */
export async function loadMatchContext(orgId: string): Promise<MatchContext> {
  const today = todayISO();
  const [cats, needs, profile, rules] = await Promise.all([
    loadCategories(),
    query<NeedRow>(
      `SELECT id, title, category_id, quantity, min_condition, radius_km, deadline, transport
         FROM organization_needs WHERE org_id = $1 AND status = 'active' AND (deadline IS NULL OR deadline >= $2::date)`,
      [orgId, today],
    ),
    query<{ preferred_category_ids: string[]; default_radius_km: number; can_collect_themselves: boolean }>(
      "SELECT preferred_category_ids, default_radius_km, can_collect_themselves FROM recipient_profiles WHERE org_id = $1",
      [orgId],
    ),
    query<{ kind: "available" | "unavailable"; date_start: string | null; date_end: string | null; weekdays: number[] | null; time_start: string | null; time_end: string | null }>(
      "SELECT kind, date_start, date_end, weekdays, time_start, time_end FROM organization_availability WHERE org_id = $1",
      [orgId],
    ),
  ]);
  const p = profile[0];
  return {
    needs: needs.map<MatchNeed>((n) => ({
      id: n.id, title: n.title, categoryId: n.category_id, quantity: n.quantity, minCondition: n.min_condition,
      radiusKm: n.radius_km, deadline: n.deadline, transport: n.transport,
    })),
    preferredCategoryIds: p?.preferred_category_ids ?? [],
    defaultRadiusKm: p?.default_radius_km ?? 50,
    canCollectThemselves: p?.can_collect_themselves ?? true,
    availabilityRules: rules.map<OrgRule>((r) => ({
      kind: r.kind, dateStart: r.date_start, dateEnd: r.date_end, weekdays: r.weekdays, timeStart: r.time_start, timeEnd: r.time_end,
    })),
    ancestors: ancestorsMap(cats),
    categoryNames: new Map(cats.all.map((c) => [c.id, c.name])),
    today,
  };
}
