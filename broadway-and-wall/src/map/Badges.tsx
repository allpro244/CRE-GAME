import { useEffect } from "react";
import type { RefObject } from "react";
import maplibregl from "maplibre-gl";
import { useStore } from "@/state/store";
import "./badges.css";
import { BADGE_MIN_ZOOM, badgeSig, cachedBadges, calloutFor, routeTo } from "@/ui/mapFacts";
export { badgesFor } from "@/ui/mapFacts";
export type { Badge } from "@/ui/mapFacts";

/**
 * THE SKYLINE AS A TICKLER FILE.
 *
 * Every fact a chip carries here already lives on a desk — the covenant on
 * the Debt page, the letters on the Deals page, the roll on the Leasing page.
 * What none of those can do is tell you WHERE. A principal watching the town
 * from the air should be able to see which of his buildings has the bank in
 * it, which one balloons next spring, and which one has tenants at the door,
 * without opening a single sheet. So the buildings that need him get a chip
 * pinned to the parcel, and the chip is a door back to the desk that owns
 * the decision.
 *
 * The chips are maplibregl.Markers with our own DOM — the same machinery as
 * the district name labels — so the map keeps them glued to their parcels
 * through every camera move with no per-frame work of ours.
 */

function BadgesBody({ mapRef }: { mapRef: RefObject<maplibregl.Map | null> }) {
  // A new city is a new map instance; the markers have to follow it.
  const city = useStore((s) => s.city);
  const sig = useStore((s) =>
    s.game && s.parcels
      ? badgeSig(cachedBadges(s.game, s.parcels), calloutFor(s.game, s.selectedBBL, s.parcels))
      : "");

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const { game, parcels, selectedBBL } = useStore.getState();
    if (!game || !parcels) return;

    const markers: maplibregl.Marker[] = [];
    const fading: HTMLElement[] = [];

    for (const b of cachedBadges(game, parcels)) {
      const rec = parcels[b.bbl];
      if (!rec) continue;
      const el = document.createElement("button");
      el.type = "button";
      el.className = "map-badge" + (b.cls === "neutral" ? "" : " badge-" + b.cls);
      el.title = b.label;
      el.setAttribute("aria-label", `${rec.address} — ${b.label}`);
      const glyph = document.createElement("span");
      glyph.className = "map-badge-glyph";
      glyph.setAttribute("aria-hidden", "true");
      glyph.textContent = b.glyph;
      el.appendChild(glyph);
      // WHAT IT MEANS, ON HOVER (owner, Oct 2026: "i have no clue what this
      // means"): the sentence slides out beside the icon, no tooltip delay
      const words = document.createElement("span");
      words.className = "map-badge-words";
      words.textContent = b.label;
      el.appendChild(words);
      if (b.count !== undefined && b.count > 1) {
        const n = document.createElement("span");
        n.className = "map-badge-n mono";
        n.textContent = String(b.count);
        el.appendChild(n);
      }
      el.addEventListener("click", (ev) => {
        // the map's own click handler would re-select whatever lot happens to
        // sit under the chip — the chip's answer is the desk, not the dirt
        ev.stopPropagation();
        routeTo(b);
      });
      fading.push(el);
      markers.push(
        new maplibregl.Marker({ element: el, anchor: "bottom", offset: [0, -6] })
          .setLngLat(rec.centroid)
          .addTo(map),
      );
    }

    const co = calloutFor(game, selectedBBL, parcels);
    const rec = co ? parcels[co.bbl] : undefined;
    if (co && rec) {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "map-badge map-badge-callout";
      el.title = co.text;
      el.setAttribute("aria-label", `${rec.address} — ${co.text}`);
      el.textContent = co.text;
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const st = useStore.getState();
        st.focus(co.bbl);
        st.setPage("deals");
      });
      // Below the anchor, so it never covers the parcel's own severity chip.
      // Deliberately exempt from the zoom fade: the player asked about this
      // parcel by selecting it, and the answer should not dissolve on zoom-out.
      markers.push(
        new maplibregl.Marker({ element: el, anchor: "top", offset: [0, 10] })
          .setLngLat(rec.centroid)
          .addTo(map),
      );
    }

    // Same inline-opacity fade as the name labels. pointer-events goes with
    // it — an invisible chip must not eat the click meant for the parcel.
    const fade = () => {
      const on = map.getZoom() >= BADGE_MIN_ZOOM;
      for (const el of fading) {
        el.style.opacity = on ? "1" : "0";
        el.style.pointerEvents = on ? "auto" : "none";
      }
    };
    map.on("zoom", fade);
    fade();

    return () => {
      map.off("zoom", fade);
      for (const mk of markers) mk.remove();
    };
  }, [sig, city, mapRef]);

  return null;
}

interface Props {
  mapRef: RefObject<maplibregl.Map | null>;
  mapReady: boolean;
}

export default function Badges({ mapRef, mapReady }: Props) {
  // Awake guard: the full subscription only mounts once there is anything a
  // badge could say. Photo frame silences all chrome; the paint lenses turn
  // the ground into a colour ramp the parchment chips would sit on top of and
  // fight, so only the plain view and the Owners lens keep them — Owners is
  // the watching mode the badges exist for.
  const photoFrame = useStore((s) => s.photoFrame);
  const lens = useStore((s) => s.lens);
  const awake = useStore((s) => {
    const g = s.game;
    if (!g) return false;
    return Object.keys(g.holdings).length > 0
      || (g.lois ?? []).length > 0
      || Object.keys(g.developments ?? {}).length > 0
      || Object.keys(g.talks ?? {}).length > 0
      || Object.keys(g.approaches ?? {}).length > 0;
  });
  if (!mapReady || photoFrame || !awake) return null;
  if (lens !== "none" && lens !== "owners") return null;
  return <BadgesBody mapRef={mapRef} />;
}
