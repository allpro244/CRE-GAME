// THE MAP'S CHIPS OVER THE GODOT CITY: the badges (a door from a building to the desk that owns
// its decision), the negotiation callout on the selected lot, and the event pops rising after an
// advance. What they say is the old map's own (ui/mapFacts.ts: badgesFor, calloutFor, popsFor);
// where they stand comes from Godot's screen projection (projection.ts), so they follow every
// camera move. The DOM is the old map's too (map/badges.css classes), placed by hand instead of
// by maplibre's markers: the badge's bottom over the lot (6 px up), the callout's top under it
// (10 px down), a pop's bottom 26 px up.
import { useEffect, useRef } from "react";
import { useStore } from "@/state/store";
import type { GameState } from "@/shared/engineTypes";
import { badgeSig, cachedBadges, calloutFor, routeTo, popsFor, LIFE_MS } from "@/ui/mapFacts";
import { projection, screenAt } from "./projection";
import "@/map/badges.css";

// The old map hid the chips below zoom 14, where the lots are too small to own one. Godot's
// camera at about this distance from its focus shows the same few blocks.
const BADGE_MAX_DIST = 2200;

type Placed = { el: HTMLElement; bbl: string; anchor: "bottom" | "top"; dy: number; fades: boolean };

/** Keep a set of elements glued to their lots: on every projection, move or hide each. */
function glue(placed: Placed[]) {
  const place = () => {
    const far = projection.get().d > BADGE_MAX_DIST;
    for (const p of placed) {
      const at = screenAt(p.bbl);
      const hidden = !at || (p.fades && far);
      // (visibility, not opacity: a pop's rise animates its own opacity)
      p.el.style.visibility = hidden ? "hidden" : "visible";
      if (at) {
        p.el.style.left = `${at.x}px`;
        p.el.style.top = `${at.y}px`;
        p.el.style.transform = p.anchor === "bottom"
          ? `translate(-50%, calc(-100% - ${p.dy}px))` : `translate(-50%, ${p.dy}px)`;
      }
    }
  };
  place();
  return projection.subscribe(place);
}

function layer(): HTMLElement {
  let l = document.getElementById("godot-chips");
  if (!l) {
    l = document.createElement("div");
    l.id = "godot-chips";
    l.className = "godot-chips";
    // inside the app, so the chips take its theme (the --card, --ink… variables live there)
    (document.querySelector(".app") ?? document.body).appendChild(l);
  }
  return l;
}

function BadgesBody() {
  const city = useStore((s) => s.city);
  const sig = useStore((s) =>
    s.game && s.parcels
      ? badgeSig(cachedBadges(s.game, s.parcels), calloutFor(s.game, s.selectedBBL, s.parcels))
      : "");
  useEffect(() => {
    const { game, parcels, selectedBBL } = useStore.getState();
    if (!game || !parcels) return;
    const root = layer();
    const placed: Placed[] = [];
    for (const b of cachedBadges(game, parcels)) {
      const rec = parcels[b.bbl];
      if (!rec) continue;
      const el = document.createElement("button");
      el.type = "button";
      el.className = "map-badge godot-chip" + (b.cls === "neutral" ? "" : " badge-" + b.cls);
      el.title = b.label;
      el.setAttribute("aria-label", `${rec.address} — ${b.label}`);
      const glyph = document.createElement("span");
      glyph.className = "map-badge-glyph";
      glyph.setAttribute("aria-hidden", "true");
      glyph.textContent = b.glyph;
      el.appendChild(glyph);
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
      el.addEventListener("click", (ev) => { ev.stopPropagation(); routeTo(b); });
      root.appendChild(el);
      placed.push({ el, bbl: b.bbl, anchor: "bottom", dy: 6, fades: true });
    }
    const co = calloutFor(game, selectedBBL, parcels);
    const rec = co ? parcels[co.bbl] : undefined;
    if (co && rec) {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "map-badge map-badge-callout godot-chip";
      el.title = co.text;
      el.setAttribute("aria-label", `${rec.address} — ${co.text}`);
      el.textContent = co.text;
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const st = useStore.getState();
        st.focus(co.bbl);
        st.setPage("deals");
      });
      root.appendChild(el);
      // exempt from the distance fade, as from the map's zoom fade: the player asked about it
      placed.push({ el, bbl: co.bbl, anchor: "top", dy: 10, fades: false });
    }
    projection.want("badges", placed.map((p) => p.bbl));
    const unglue = glue(placed);
    return () => {
      unglue();
      projection.want("badges", []);
      for (const p of placed) p.el.remove();
    };
  }, [sig, city]);
  return null;
}

/** The badges and the callout: the same guards as the old map's (map/Badges.tsx). */
export function GodotBadges() {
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
  if (photoFrame || !awake) return null;
  if (lens !== "none" && lens !== "owners") return null;
  return <BadgesBody />;
}

/** What the last advance did, rising off the lots for a few seconds (map/EventPops.tsx). */
export function GodotEventPops() {
  const game = useStore((s) => s.game);
  const photoFrame = useStore((s) => s.photoFrame);
  const lastPrev = useRef<GameState | null>(null);
  useEffect(() => {
    const { prevForDigest: prev, parcels, adjacency } = useStore.getState();
    if (!game || !prev || !parcels || photoFrame || prev === game) return;
    if (prev === lastPrev.current) return;
    lastPrev.current = prev;
    if (prev.month >= game.month || game.month - prev.month > 36) return;
    const pops = popsFor(prev, game, parcels, adjacency);
    if (!pops.length) return;
    const root = layer();
    const placed: Placed[] = pops.map((p, i) => {
      const el = document.createElement("div");
      el.className = `map-pop map-pop-${p.cls} godot-chip`;
      el.style.animationDelay = `${i * 90}ms`;
      el.textContent = p.text;
      el.setAttribute("aria-hidden", "true");
      root.appendChild(el);
      return { el, bbl: p.bbl, anchor: "bottom", dy: 26, fades: false };
    });
    const id = `pops-${game.month}`;
    projection.want(id, placed.map((p) => p.bbl));
    const unglue = glue(placed);
    const done = () => { unglue(); projection.want(id, []); placed.forEach((p) => p.el.remove()); };
    const t = setTimeout(done, LIFE_MS + pops.length * 90);
    return () => { clearTimeout(t); done(); };
  }, [game, photoFrame]);
  return null;
}
