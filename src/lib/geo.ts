/** Pure geographic helpers — safe to import from client components. */
import { DEPARTMENT_BY_CODE, TOWNS, type Town } from "./geo-data";

const R_KM = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * SQL expression for the great-circle distance in km between a row's coordinates
 * and two bind parameters (latParam / lngParam are placeholders such as "$3").
 * Values are never interpolated: column names come from code, never from users.
 */
export function haversineSql(latCol: string, lngCol: string, latParam: string, lngParam: string): string {
  return `(2 * 6371 * asin(least(1, sqrt(
    power(sin(radians(${latCol} - ${latParam}::float8) / 2), 2) +
    cos(radians(${latParam}::float8)) * cos(radians(${latCol})) * power(sin(radians(${lngCol} - ${lngParam}::float8) / 2), 2)
  ))))`;
}

export function formatDistance(km: number | null | undefined, approximate = false): string {
  if (km === null || km === undefined || Number.isNaN(km)) return "";
  const prefix = approximate ? "≈ " : "";
  if (km < 1) return `${prefix}< 1 km`;
  if (km < 10) return `${prefix}${km.toFixed(1).replace(/\.0$/, "")} km`;
  return `${prefix}${Math.round(km)} km`;
}

export function normalizeName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’'`-]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^(saint|st) /, "saint ")
    .trim();
}

/** French postal code → département code ('44', '2A', '971'…). */
export function departmentFromPostal(postal: string | null | undefined): string | null {
  const p = (postal ?? "").trim();
  if (!/^\d{5}$/.test(p)) return null;
  if (p.startsWith("20")) {
    const n = Number.parseInt(p, 10);
    return n < 20200 ? "2A" : "2B";
  }
  if (p.startsWith("97")) {
    const d3 = p.slice(0, 3);
    return DEPARTMENT_BY_CODE.has(d3) ? d3 : null;
  }
  const d2 = p.slice(0, 2);
  return DEPARTMENT_BY_CODE.has(d2) ? d2 : null;
}

export type OfflineGeocode = { lat: number; lng: number; precision: "town" | "department"; label: string };

const TOWN_INDEX = new Map<string, Town[]>();
for (const t of TOWNS) {
  const key = normalizeName(t.name);
  TOWN_INDEX.set(key, [...(TOWN_INDEX.get(key) ?? []), t]);
}

/**
 * Bundled fallback geocoder: matches a known town name, or falls back to the
 * centroid of the département implied by the postal code. Good enough for
 * "within 25 km" style search; the remote geocoder gives street-level accuracy.
 */
export function geocodeOffline(postal: string | null | undefined, city: string | null | undefined): OfflineGeocode | null {
  const dept = departmentFromPostal(postal);
  if (city) {
    const key = normalizeName(city);
    let candidates = TOWN_INDEX.get(key);
    if (!candidates) {
      // tolerate "La Baule" for "La Baule-Escoublac", "Ancenis" for "Ancenis-Saint-Géréon"
      const partial = TOWNS.filter((t) => normalizeName(t.name).startsWith(`${key} `));
      candidates = partial.length ? partial : undefined;
    }
    if (candidates?.length) {
      const hit = (dept && candidates.find((c) => c.dept === dept)) || (!dept ? candidates[0] : undefined);
      if (hit) return { lat: hit.lat, lng: hit.lng, precision: "town", label: hit.name };
    }
  }
  if (dept) {
    const d = DEPARTMENT_BY_CODE.get(dept)!;
    return { lat: d.lat, lng: d.lng, precision: "department", label: d.name };
  }
  return null;
}

/**
 * Snap a point to the centre of a ~1.5 km grid cell. This is irreversible,
 * so it is safe to expose even if the jitter secret leaks.
 */
export function snapToGrid(lat: number, lng: number, stepDeg = 0.015): { lat: number; lng: number } {
  const snap = (v: number) => Math.round(v / stepDeg) * stepDeg;
  return { lat: Number(snap(lat).toFixed(5)), lng: Number(snap(lng).toFixed(5)) };
}
