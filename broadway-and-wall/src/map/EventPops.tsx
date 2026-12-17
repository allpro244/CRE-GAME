import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import maplibregl from "maplibre-gl";
import { useStore } from "@/state/store";
import type { GameState } from "@/shared/engineTypes";
import { LIFE_MS, popsFor } from "@/ui/mapFacts";
export { popsFor } from "@/ui/mapFacts";
import "./badges.css";

/**
 * WHAT JUST HAPPENED, WHERE IT HAPPENED. The badges pin standing conditions
 * (a covenant, a balloon); nothing on the map said what the month just did.
 * These rise off the parcel for a few seconds after an advance and fade:
 * a lease signed, a tenant gone, a deed bought or sold, a building delivered,
 * a trade next door to something you own. Every one is a diff of two states
 * of the same campaign — the store's prevForDigest against the live game —
 * so nothing here is a number of its own.
 */
export default function EventPops({ mapRef, mapReady }: { mapRef: RefObject<maplibregl.Map | null>; mapReady: boolean }) {
  const game = useStore((s) => s.game);
  const photoFrame = useStore((s) => s.photoFrame);
  // One advance, one rise. Every later action makes a new game object with
  // the same prevForDigest; without this the last month replayed on each.
  const lastPrev = useRef<GameState | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    const { prevForDigest: prev, parcels, adjacency } = useStore.getState();
    if (!mapReady || !map || !game || !prev || !parcels || photoFrame || prev === game) return;
    if (prev === lastPrev.current) return;
    lastPrev.current = prev;
    if (prev.month >= game.month || game.month - prev.month > 36) return;
    const pops = popsFor(prev, game, parcels, adjacency);
    if (!pops.length) return;
    const markers: maplibregl.Marker[] = [];
    pops.forEach((p, i) => {
      const rec = parcels[p.bbl];
      const el = document.createElement("div");
      el.className = `map-pop map-pop-${p.cls}`;
      el.style.animationDelay = `${i * 90}ms`;
      el.textContent = p.text;
      el.setAttribute("aria-hidden", "true");
      markers.push(new maplibregl.Marker({ element: el, anchor: "bottom", offset: [0, -26] }).setLngLat(rec.centroid).addTo(map));
    });
    const t = setTimeout(() => markers.forEach((m) => m.remove()), LIFE_MS + pops.length * 90);
    return () => { clearTimeout(t); markers.forEach((m) => m.remove()); };
  }, [game, mapReady, photoFrame, mapRef]);
  return null;
}
