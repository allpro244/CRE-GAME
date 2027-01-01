import { liveDemand } from "@/shared/liveDemand";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";

// Equally spaced colours in both Godot and the key. The scores at these
// landmarks follow the town, so a weaker market still uses the full ramp.
const landmarks = [
  { rank: 0, color: "#a42538", label: "Low" },
  { rank: 0.10, color: "#dc5035", label: "10%" },
  { rank: 0.25, color: "#ef913c", label: "25%" },
  { rank: 0.40, color: "#efc755", label: "40%" },
  { rank: 0.55, color: "#b5d35a", label: "55%" },
  { rank: 0.70, color: "#4fb36f", label: "Top 30%" },
  { rank: 0.80, color: "#1f9a9a", label: "Top 20%" },
  { rank: 0.90, color: "#3d86d8", label: "Top 10%" },
  { rank: 0.95, color: "#4552bc", label: "Top 5%" },
  { rank: 0.99, color: "#8841bc", label: "Top 1%" },
  { rank: 1, color: "#d62ba5", label: "High" },
];

/** Every lot's live demand (the parcel's score plus its block's drift); an assembled site's deeds all read the best of them, as the site itself does (engine-rs month/lots.rs). */
export function demandValues(game: GameState | null | undefined, parcels: ParcelTable): Map<string, number> {
  const vals = new Map<string, number>();
  for (const bbl of Object.keys(parcels)) {
    const r = parcels[bbl];
    vals.set(bbl, liveDemand(game ?? null, r.demandScore, r.block));
  }
  const joined = Object.entries(game?.merged ?? {});
  for (const [child, site] of joined) {
    const v = vals.get(site), c = vals.get(child);
    if (v !== undefined && c !== undefined && c > v) vals.set(site, c);
  }
  for (const [child, site] of joined) {
    const v = vals.get(site);
    if (v === undefined) vals.delete(child); else vals.set(child, v);
  }
  return vals;
}

/** Collapse tied percentiles so one score always has one colour. */
export function demandScale(vals: Iterable<number>) {
  const sorted = [...vals].filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return [];
  if (sorted[0] === sorted[sorted.length - 1]) {
    return [{ label: "All lots", color: "#b5d35a", score: sorted[0] }];
  }
  const points = landmarks.map(({ rank, color, label }) => ({
    color, label, score: sorted[Math.min(sorted.length - 1, Math.floor(rank * sorted.length))],
  }));
  return points.filter(({ score }, i) => i === 0 || i === points.length - 1 ||
    (score !== points[i - 1].score && score !== sorted[sorted.length - 1]));
}
