import type { SearchFilters } from "./donations";

/** Build query-string params for /discover from a filter object (defaults are omitted). */
export function filtersToParams(f: SearchFilters, over: Partial<SearchFilters> = {}): URLSearchParams {
  const x: SearchFilters = { ...f, ...over };
  const p = new URLSearchParams();
  const put = (k: string, v: string | number | null | undefined) => {
    if (v !== null && v !== undefined && v !== "") p.set(k, String(v));
  };
  put("q", x.q); put("category", x.category); put("condition", x.condition); put("functional", x.functional);
  put("minQty", x.minQty); put("maxQty", x.maxQty); put("city", x.city); put("postal", x.postal);
  put("department", x.department); put("region", x.region); put("radius", x.radius); put("from", x.from);
  put("availability", x.availability); put("before", x.before); put("donor", x.donor); put("sort", x.sort);
  for (const s of x.services) p.append("services", s);
  if (x.view !== "list") put("view", x.view);
  if (x.page > 1) put("page", x.page);
  return p;
}

export const discoverHref = (f: SearchFilters, over: Partial<SearchFilters> = {}) => {
  const qs = filtersToParams(f, over).toString();
  return qs ? `/discover?${qs}` : "/discover";
};
