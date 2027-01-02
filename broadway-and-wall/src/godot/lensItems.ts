/**
 * THE MAP LENSES, FOR THE GODOT CITY (SWAP_PLAN.md, "lenses, labels, ground").
 *
 * Godot paints what the page tells it to and decides nothing. This works out,
 * lot by lot, where each lot sits on the active lens's colour ramp, with the
 * same functions, stops and colours the browser map uses (src/map/MapView.tsx,
 * the lens effect and the owners tints). So the legends in the interface
 * (DemandKey and the rest) read the same in both windows.
 *
 * The message is {t:"lensdata", lens, ramp, step, vals, rest, alpha}:
 *   ramp   the lens's colours, in order
 *   step   false: vals are positions on [0, 1] and the colour blends between
 *          stops spaced evenly along it, the way MapLibre's `interpolate` and
 *          the three roofs (toT) both read the same ramp. true: vals are
 *          indices into ramp (listings, owners).
 *   vals   bbl -> position or index; a building with a value is painted, one
 *          without keeps its own face
 *   rest   colour for a lot with no value (the old fill's fallback), or null
 *   alpha  the old parcel fill's opacity
 *
 * The stops and ramps are COPIES of MapView's, kept here so the Godot bridge
 * does not import the MapLibre map; change one, change the other. MapView
 * stays the browser game's frozen backup.
 */
import { liveDemand } from "@/shared/liveDemand";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import type { Lens } from "@/state/store";
import { ownerIndex } from "@/iface/gen/ownership";
import { holderOf } from "@/iface/gen/owners";
import { holdersUnderPressure } from "@/iface/gen/holderLife";
import { lensValues } from "@/ui/kit/lensData";
import { SITE_RAMP, siteValues } from "@/map/siteLens";
import { demandScale, demandValues } from "@/map/demandTiers";
import { VALUE_RAMP, valueStops } from "@/map/valueScale";

export interface LensData {
  t: "lensdata";
  lens: Lens;
  ramp: string[];
  step: boolean;
  vals: Record<string, number>;
  rest: string | null;
  alpha: number;
  sites?: Record<string, number>;
  siteRamp?: string[];
}

// Copies of MapView.tsx's tables (see its lens effect). Same order, same colours.
const LEASES = { stops: [0, 25, 50, 75, 100], ramp: ["#3a3428", "#6b5230", "#b07a2e", "#d4a03a", "#f0c96a"], rest: "#d8d2c4", alpha: 0.88 };
const PENCILS = { stops: [0, 79, 80, 99, 100, 140], ramp: ["#cfcac0", "#cfcac0", "#e8c25a", "#d9a032", "#5fae6e", "#1f7a45"], rest: "#ece8df", alpha: 0.88 };
const VACANCY = { stops: [40, 65, 80, 90, 97], ramp: ["#1f2a3c", "#3d5170", "#7088ab", "#b5c3d7", "#eef1f5"], rest: "#d8d2c4", alpha: 0.85 };
// style.ts landLensColor, in its order
const LAND_RAMP = ["#f0ead8", "#e3c876", "#cf9738", "#a85f1d", "#6e3414"];

/** MapView.tsx FIRM_TINT: a multiplier on the building's own colour, one per firm. */
const FIRM_TINT: [number, number, number][] = [
  [0.72, 0.92, 1.24], [1.18, 0.78, 0.86], [0.80, 1.16, 0.86], [1.16, 1.02, 0.72],
  [0.94, 0.82, 1.20], [0.74, 1.12, 1.16], [1.20, 0.92, 0.70], [0.86, 0.86, 0.86],
];
/** MapView.tsx HOLDER_TINT: the private stock, by kind of owner. */
const HOLDER_TINT: Record<string, [number, number, number]> = {
  estate: [1.10, 0.96, 0.94], institution: [0.94, 0.98, 1.10], partnership: [1.06, 1.00, 0.92],
  local: [0.96, 1.06, 0.96], developer: [1.08, 1.04, 0.90], lender: [1.00, 0.94, 0.94],
};
const CRISIS: [number, number, number] = [1.38, 0.66, 0.62];   // a firm six months behind on its debt
const PRESSED: [number, number, number] = [1.42, 1.22, 0.55];  // a holder whose book is likely to come to market
// The browser multiplies these into a pale masonry face; Godot has no such face
// under a flat overlay, so the tint is applied to the browser's model-white.
const OWNER_BASE = 0.72;

/** MapView.tsx toT: position on [0, 1] with stop i at i/(n-1). */
function toT(v: number, stops: number[]): number {
  const n = stops.length;
  if (v <= stops[0]) return 0;
  for (let i = 0; i < n - 1; i++) {
    if (v <= stops[i + 1]) return (i + (v - stops[i]) / Math.max(1e-9, stops[i + 1] - stops[i])) / (n - 1);
  }
  return 1;
}

const hex = (c: [number, number, number]) =>
  "#" + c.map((x) => Math.round(Math.min(1, Math.max(0, x * OWNER_BASE)) * 255).toString(16).padStart(2, "0")).join("");

/** MapView.tsx mirrorSites: an assembled site's deeds read the site's value. */
function mirrorSites(next: Map<string, number>, game: GameState): Map<string, number> {
  for (const [child, site] of Object.entries(game.merged ?? {})) {
    const v = next.get(site);
    if (v === undefined) next.delete(child); else next.set(child, v);
  }
  return next;
}

const round = (m: Map<string, number>, step: boolean): Record<string, number> => {
  const o: Record<string, number> = {};
  for (const [k, v] of m) if (Number.isFinite(v)) o[k] = step ? v : Math.round(v * 1000) / 1000;
  return o;
};

/** The active lens's paint, or null for no lens. */
export function lensData(game: GameState | null, parcels: ParcelTable | null, lens: Lens): LensData | null {
  if (!game || !parcels || lens === "none") return null;
  const ramped = (lens2: Lens, spec: { stops: number[]; ramp: string[]; rest: string | null; alpha: number }): LensData => {
    const vals = mirrorSites(new Map(lensValues(game, parcels, lens2)), game);
    const t = new Map<string, number>();
    for (const [b, v] of vals) t.set(b, toT(v, spec.stops));
    return { t: "lensdata", lens, ramp: spec.ramp, step: false, vals: round(t, false), rest: spec.rest, alpha: spec.alpha };
  };
  switch (lens) {
    case "sites":
      return { t: "lensdata", lens, ramp: SITE_RAMP, step: true, vals: siteValues(game, parcels), rest: null, alpha: 1 };
    case "demandSites":
    case "demand": {
      const vals = demandValues(game, parcels);
      const scale = demandScale(vals.values());
      const stops = scale.map((point) => point.score);
      const positions: Record<string, number> = {};
      for (const [b, v] of vals) if (Number.isFinite(v)) positions[b] = toT(v, stops);
      return { t: "lensdata", lens, ramp: scale.map((point) => point.color), step: false, vals: positions, rest: null, alpha: 0.82,
        ...(lens === "demandSites" && { sites: siteValues(game, parcels), siteRamp: SITE_RAMP }) };
    }
    case "value":
      return ramped("value", { stops: valueStops(lensValues(game, parcels, "value").values()), ramp: VALUE_RAMP, rest: null, alpha: 0.82 });
    case "leases": return ramped("leases", LEASES);
    case "pencils": return ramped("pencils", PENCILS);
    case "vacancy": return ramped("vacancy", VACANCY);
    case "listings": {
      const listed = new Set(game.listings.map((l) => l.bbl));
      const idx = new Map<string, number>();
      for (const b of Object.keys(parcels)) idx.set(b, listed.has(b) ? 1 : 0);
      return { t: "lensdata", lens, ramp: ["#d8d4cb", "#c8452f"], step: true, vals: round(idx, true), rest: null, alpha: 0.52 };
    }
    case "land": {
      // percentile stops over CURRENT land $/sf, exactly as MapView samples them
      const nowPsf = (bbl: string) => {
        const r = parcels[bbl];
        const d = liveDemand(game, r.demandScore, r.block);
        return r.landPsf * game.econ.landIdx * (1 + 0.22 * (0.25 + 0.9 * (d / 100)) * game.econ.cycleDev);
      };
      const bbls = Object.keys(parcels);
      const sample: number[] = [];
      const stride = Math.max(1, Math.floor(bbls.length / 4000));
      for (let i = 0; i < bbls.length; i += stride) sample.push(nowPsf(bbls[i]));
      sample.sort((a, b) => a - b);
      const q = (p: number) => sample[Math.min(sample.length - 1, Math.floor(sample.length * p))];
      const stops = [q(0.05), q(0.35), q(0.6), q(0.82), q(0.97)];
      const t = new Map<string, number>();
      for (const b of bbls) t.set(b, toT(nowPsf(b), stops));
      return { t: "lensdata", lens, ramp: LAND_RAMP, step: false, vals: round(t, false), rest: null, alpha: 0.82 };
    }
    case "owners": {
      // MapView's owners tints: firms by firm (red in crisis), private stock by kind (gold under pressure)
      const ramp: string[] = [];
      const at = new Map<string, number>();
      const slot = (c: [number, number, number]) => {
        const h = hex(c);
        let i = at.get(h);
        if (i === undefined) { i = ramp.length; ramp.push(h); at.set(h, i); }
        return i;
      };
      const vals: Record<string, number> = {};
      const idx = ownerIndex(game, parcels);
      const pressed = new Set(holdersUnderPressure(game, parcels).map((x) => x.h.id));
      for (const [id, book] of idx.books) {
        const r = idx.rivals.get(id);
        let c: [number, number, number] | undefined;
        if (r) {
          c = (r.stressMs ?? 0) >= 6 && r.failedM === undefined ? CRISIS : FIRM_TINT[(game.rivals ?? []).indexOf(r) % FIRM_TINT.length];
        } else {
          const h = holderOf(game, parcels, book[0]);
          c = h && pressed.has(h.id) ? PRESSED : h ? HOLDER_TINT[h.kind] : undefined;
        }
        if (c) { const i = slot(c); for (const b of book) vals[b] = i; }
      }
      return { t: "lensdata", lens, ramp, step: true, vals, rest: null, alpha: 0.82 };
    }
  }
  return null;
}
