/**
 * THE DEMAND LENS'S TIERS, shared by the map paint (MapView) and its key
 * (ui/DemandKey). One list, so the colour on a roof and the label in the key
 * can never disagree.
 *
 * RANKS, NOT SCORES, AND STEPS, NOT A BLEND (owner, 2026-12-13: "sometimes the
 * demand in a game tops out at 65-70, others 95 ... I can't tell the difference
 * in colour between the top 20th percentile, they're always dark blue ... it
 * would be nice to easily see the top 1%, 5%, 10%"). A town's scores have no
 * fixed top, so each tier is a share of THIS town's lots, and the colour steps
 * at each cut instead of fading between them: a block in the top 5% and one in
 * the top 10% are different colours, not two shades of navy. The top tiers are
 * narrow and each gets a hue of its own; the bottom half, where the question is
 * only "weak or middling", gets fewer.
 *
 * Red still means weak and blue strong; the top 1% is magenta, above the blues.
 */
import { liveDemand } from "@/shared/liveDemand";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";

export interface DemandTier {
  /** the lowest rank in the tier, as a share of the town's lots (0 = weakest) */
  from: number;
  color: string;
  /** what the key calls it */
  label: string;
}

export const DEMAND_TIERS: DemandTier[] = [
  { from: 0, color: "#9e1b2a", label: "Bottom 10%" },
  { from: 0.10, color: "#d73c2c", label: "10–25%" },
  { from: 0.25, color: "#f08a32", label: "25–40%" },
  { from: 0.40, color: "#f2c84b", label: "40–55%" },
  { from: 0.55, color: "#b5d35a", label: "55–70%" },
  { from: 0.70, color: "#4fb36f", label: "Top 30%" },
  { from: 0.80, color: "#1f9a9a", label: "Top 20%" },
  { from: 0.90, color: "#3d86d8", label: "Top 10%" },
  { from: 0.95, color: "#2c3fa8", label: "Top 5%" },
  { from: 0.99, color: "#d62ba5", label: "Top 1%" },
];

/** Every lot's live demand (the parcel's score plus its block's drift); an assembled site's deeds read the site's. */
export function demandValues(game: GameState | null | undefined, parcels: ParcelTable): Map<string, number> {
  const vals = new Map<string, number>();
  for (const bbl of Object.keys(parcels)) {
    const r = parcels[bbl];
    vals.set(bbl, liveDemand(game ?? null, r.demandScore, r.block));
  }
  if (game) for (const [child, site] of Object.entries(game.merged ?? {})) {
    const v = vals.get(site);
    if (v === undefined) vals.delete(child); else vals.set(child, v);
  }
  return vals;
}

/** The score at which each tier starts in this town (the first is -Infinity), rising strictly. */
export function demandCuts(vals: Iterable<number>): number[] {
  const sorted = [...vals].filter(Number.isFinite).sort((a, b) => a - b);
  const at = (q: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : q * 100;
  const cuts: number[] = [-Infinity];
  for (const t of DEMAND_TIERS.slice(1)) cuts.push(Math.max(at(t.from), cuts[cuts.length - 1] + 0.01));
  return cuts;
}

/** The tier a score falls in. */
export function demandTierOf(v: number, cuts: number[]): number {
  let i = 0;
  while (i + 1 < cuts.length && v >= cuts[i + 1]) i++;
  return i;
}
