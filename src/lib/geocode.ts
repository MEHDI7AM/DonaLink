/** Server-side geocoding and location-privacy helpers. */
import { createHmac } from "node:crypto";
import { env } from "./env";
import { departmentFromPostal, geocodeOffline, snapToGrid } from "./geo";

export type GeocodeResult = {
  lat: number;
  lng: number;
  source: "ban" | "offline";
  precision: "address" | "town" | "department";
  department: string | null;
};

/**
 * Resolve an address to coordinates. Tries the French national address service
 * (api-adresse.data.gouv.fr, no key needed) and silently falls back to the bundled
 * offline table, so a network problem never blocks a donor from publishing.
 */
export async function geocode(input: {
  addressLine?: string | null;
  postalCode?: string | null;
  city?: string | null;
}): Promise<GeocodeResult | null> {
  const postal = input.postalCode?.trim() || null;
  const city = input.city?.trim() || null;
  const department = departmentFromPostal(postal);

  if (env.geocoderEnabled && (postal || city)) {
    try {
      const q = [input.addressLine, postal, city].filter(Boolean).join(" ");
      const url = new URL(env.geocoderUrl);
      url.searchParams.set("q", q);
      url.searchParams.set("limit", "1");
      if (postal) url.searchParams.set("postcode", postal);
      const res = await fetch(url, { signal: AbortSignal.timeout(2500), headers: { accept: "application/json" } });
      if (res.ok) {
        const data = (await res.json()) as {
          features?: { geometry?: { coordinates?: [number, number] }; properties?: { type?: string; score?: number } }[];
        };
        const f = data.features?.[0];
        const c = f?.geometry?.coordinates;
        if (c && Number.isFinite(c[0]) && Number.isFinite(c[1]) && (f?.properties?.score ?? 0) > 0.3) {
          const type = f?.properties?.type;
          return {
            lat: c[1],
            lng: c[0],
            source: "ban",
            precision: type === "housenumber" || type === "street" ? "address" : "town",
            department,
          };
        }
      }
    } catch {
      /* fall through to the offline lookup */
    }
  }

  const off = geocodeOffline(postal, city);
  if (!off) return null;
  return { lat: off.lat, lng: off.lng, source: "offline", precision: off.precision, department };
}

/**
 * The coordinates other users are allowed to see.
 *  - professional donors: exact
 *  - individuals: snapped to a ~1.5 km grid, then displaced by a secret, per-donation offset
 */
export function publicCoordinates(
  lat: number,
  lng: number,
  isIndividual: boolean,
  seed: string,
): { lat: number; lng: number } {
  if (!isIndividual) return { lat, lng };
  const snapped = snapToGrid(lat, lng);
  const h = createHmac("sha256", env.appSecret).update(seed).digest();
  // two bytes each → offsets in [-0.004°, +0.004°] (≈ ±450 m)
  const dLat = ((h.readUInt16BE(0) / 65535) * 2 - 1) * 0.004;
  const dLng = ((h.readUInt16BE(2) / 65535) * 2 - 1) * 0.004;
  return { lat: Number((snapped.lat + dLat).toFixed(5)), lng: Number((snapped.lng + dLng).toFixed(5)) };
}
