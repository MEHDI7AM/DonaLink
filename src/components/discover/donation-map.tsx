"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import type { MapMarker } from "@/lib/donations";

type Origin = { lat: number; lng: number } | null;

/**
 * OpenStreetMap / Leaflet map. Markers are built with DOM APIs (textContent), never innerHTML, because
 * donor names are user input. Private individuals are drawn as a ~1.5 km area, not as a point.
 */
export function DonationMap({
  markers, origin = null, className = "h-[28rem]", label = "Map of available donations", linkToDonor = true,
}: {
  markers: MapMarker[]; origin?: Origin; className?: string; label?: string; linkToDonor?: boolean;
}) {
  const el = useRef<HTMLDivElement>(null);
  const key = JSON.stringify([markers.map((m) => [m.orgId, m.lat, m.lng, m.count]), origin]);

  useEffect(() => {
    let map: import("leaflet").Map | undefined;
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !el.current) return;
      map = L.map(el.current, { scrollWheelZoom: false }).setView([46.6, 2.4], 5);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
      const pts: [number, number][] = [];

      for (const m of markers) {
        pts.push([m.lat, m.lng]);
        if (m.isIndividual) {
          L.circle([m.lat, m.lng], { radius: 1500, color: "#15803d", weight: 1, fillColor: "#16a34a", fillOpacity: 0.15 }).addTo(map);
        }
        const icon = L.divIcon({ className: "", html: `<div class="dl-marker">${m.count}</div>`, iconSize: [34, 34], iconAnchor: [17, 17], popupAnchor: [0, -16] });
        const box = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = m.orgName;
        box.appendChild(title);
        const line = (t: string) => {
          const p = document.createElement("div");
          p.textContent = t;
          p.style.marginTop = "2px";
          box.appendChild(p);
        };
        line(`${m.count} donation${m.count > 1 ? "s" : ""}${m.city ? ` · ${m.city}` : ""}`);
        if (m.categories.length) line(m.categories.join(", "));
        if (m.isIndividual) line("Approximate location");
        if (linkToDonor) {
          const a = document.createElement("a");
          a.href = `/discover?donor=${encodeURIComponent(m.orgId)}`;
          a.textContent = "See their donations";
          a.style.cssText = "display:inline-block;margin-top:6px;font-weight:600;color:#15803d";
          box.appendChild(a);
        }
        L.marker([m.lat, m.lng], { icon, title: `${m.orgName}: ${m.count} donation${m.count > 1 ? "s" : ""}`, alt: m.orgName }).addTo(map).bindPopup(box);
      }
      if (origin) {
        L.marker([origin.lat, origin.lng], { icon: L.divIcon({ className: "", html: '<div class="dl-marker you">You</div>', iconSize: [34, 34], iconAnchor: [17, 17] }), title: "Your location" }).addTo(map);
        pts.push([origin.lat, origin.lng]);
      }
      if (pts.length === 1) map.setView(pts[0], 12);
      else if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 13 });
      // enable wheel zoom only after the user focuses the map, so the page can still scroll
      map.on("focus", () => map?.scrollWheelZoom.enable());
      map.on("blur", () => map?.scrollWheelZoom.disable());
    })();
    return () => {
      cancelled = true;
      map?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return <div ref={el} role="region" aria-label={label} className={`z-0 w-full overflow-hidden rounded-2xl border border-sand-200 bg-sand-100 ${className}`} />;
}
