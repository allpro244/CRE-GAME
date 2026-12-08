/**
 * THE MARKET STUDY AS A RANGE (owner, 2026-12-08). A developer drawing a
 * scheme has one market study for it, and knows it is an estimate: the rent
 * it will let at, how full it will run, how long it takes to let and the cap
 * it will sell at are all read today for a building that delivers in one to
 * three years. The build studio shows that estimate as a range, and the range
 * is how far the town's own studies have missed — measured, not chosen.
 *
 * READ ONLY. It re-runs the drawn scheme's pro forma (dev.ts planDevelopment,
 * the same one every firm in town underwrites with) at the low and high case
 * of the study (proforma.ts StudyCase). It changes no state and draws no
 * dice, and no decision in the engine reads it: the firms underwrite on the
 * study's own read, the middle of the range.
 */
import type { BuiltClass, Contract, DevUse, GameState } from "./types";
import type { ParcelTable } from "../data/types";
import type { StudyCase } from "./proforma";
import { planDevelopment, tierProfit, type DevPlan } from "./dev";
import { dominantOf } from "./proforma";

type Q = { p10: number; p90: number };
/**
 * HOW FAR THE STUDY MISSED, by class: what the building's market gave it
 * against what the study underwrote at the start, as a ratio (actual / study).
 *   rent     the class's effective rent twelve months after delivery, against
 *            the underwritten rent (today's, at the market's belief)
 *   occ      the class's occupancy twelve months after delivery, against the
 *            underwritten stabilised occupancy
 *   leaseUp  the space left empty month by month over the three years after
 *            the building opens, off its own rent roll (the income forgone),
 *            against what the underwritten clock gives from the same opening
 *            (commercial buildings that opened with a quarter or more to let:
 *            23 of them; flats keep no roll and read the pooled figure)
 *   cap      the class cap twelve months after delivery, against the exit
 *            cap underwritten
 * The 10th and 90th percentiles across every start of the class; a class
 * with fewer than 20 reads of a measure (office and retail: 11 starts each;
 * every class's lease-up) reads all classes' starts together.
 * [M] measured: tools/projection-error.mjs, seeds 11, 22, 33 (the shock
 * suite's town), 183 starts in months 121-300, each read to twelve months
 * after delivery (2026-12-08).
 */
export const STUDY_MISS: Record<BuiltClass, { rent: Q; occ: Q; leaseUp: Q; cap: Q }> = {
  office: { rent: { p10: 0.985, p90: 1.262 }, occ: { p10: 0.988, p90: 1.05 }, leaseUp: { p10: 0.102, p90: 0.859 }, cap: { p10: 0.89, p90: 1.187 } },
  retail: { rent: { p10: 0.985, p90: 1.262 }, occ: { p10: 0.988, p90: 1.05 }, leaseUp: { p10: 0.102, p90: 0.859 }, cap: { p10: 0.89, p90: 1.187 } },
  industrial: { rent: { p10: 0.987, p90: 1.185 }, occ: { p10: 1, p90: 1.056 }, leaseUp: { p10: 0.102, p90: 0.859 }, cap: { p10: 0.893, p90: 1.199 } },
  multifamily: { rent: { p10: 0.979, p90: 1.276 }, occ: { p10: 0.983, p90: 1.045 }, leaseUp: { p10: 0.102, p90: 0.859 }, cap: { p10: 0.888, p90: 1.127 } },
};

/**
 * THE TWO CASES OF THE RANGE. Each class's four misses are taken together at
 * the share of their spread that leaves the joint outcome — the building's
 * value, rent × occupancy / cap — at its own measured 10th and 90th
 * percentile (VALUE_MISS): the misses are partly correlated, so stacking
 * every adverse decile at once would describe a market worse than any the
 * town has had.
 * [M] measured: tools/projection-error.mjs, the same runs.
 */
export const VALUE_MISS: Record<BuiltClass, Q> = {
  office: { p10: 0.899, p90: 1.283 },
  retail: { p10: 0.899, p90: 1.283 },
  industrial: { p10: 0.889, p90: 1.281 },
  multifamily: { p10: 0.981, p90: 1.292 },
};

/** One case: each multiple moved `k` of the way (in logs) from 1 to its decile. */
function caseAt(u: BuiltClass, low: boolean): StudyCase {
  const m = STUDY_MISS[u], v = VALUE_MISS[u];
  // bad for the scheme: rent and occupancy low, lease-up and cap high
  const r = low ? m.rent.p10 : m.rent.p90, o = low ? m.occ.p10 : m.occ.p90;
  const l = low ? m.leaseUp.p90 : m.leaseUp.p10, c = low ? m.cap.p90 : m.cap.p10;
  const stacked = Math.log((r * o) / c);
  const target = Math.log(low ? v.p10 : v.p90);
  const k = Math.abs(stacked) > 1e-9 ? Math.max(0, Math.min(1, target / stacked)) : 1;
  const at = (x: number) => Math.exp(Math.log(x) * k);
  return { rent: at(r), occ: at(o), leaseUp: at(l), cap: at(c) };
}

export interface StudyRead { noi: number; yoc: number; value: number; profit: number }
export interface ProjectionRange {
  lo: StudyRead; mid: StudyRead; hi: StudyRead;
  /** The study's ranges for the scheme's lead use: rent $/sf/yr, lease-up months, exit cap %. */
  rent: { lo: number; mid: number; hi: number };
  leaseUp: { lo: number; mid: number; hi: number };
  cap: { lo: number; mid: number; hi: number };
}

/** Each figure's lowest and highest across the two cases and the study itself. */
function spread(a: StudyRead, mid: StudyRead, b: StudyRead): { lo: StudyRead; mid: StudyRead; hi: StudyRead } {
  const k = ["noi", "yoc", "value", "profit"] as const;
  const lo = {} as StudyRead, hi = {} as StudyRead;
  for (const f of k) { lo[f] = Math.min(a[f], mid[f], b[f]); hi[f] = Math.max(a[f], mid[f], b[f]); }
  return { lo, mid, hi };
}
/** A study figure across the two cases, lowest to highest (a measured miss can sit on one side of the study). */
const span = (mid: number, a: number, b: number) => ({ lo: mid * Math.min(a, b, 1), mid, hi: mid * Math.max(a, b, 1) });

const readOf = (p: DevPlan): StudyRead => ({
  noi: p.stabNoi,
  yoc: p.yieldOnCost,
  value: p.exitYield > 0 ? p.stabNoi / (p.exitYield / 100) : 0,
  profit: p.exitYield > 0 ? tierProfit(p) : 0,
});

/**
 * The drawn scheme at the study's low, middle and high case. `plan` is the
 * middle (the scheme as the desk already priced it); the arguments are the
 * ones it was priced with.
 */
export function projectionRange(
  s: GameState, parcels: ParcelTable, bbl: string, plan: DevPlan,
  use: DevUse, floors: number, cov: number, contract: Contract, ltc: number | undefined,
  custom: Parameters<typeof planDevelopment>[8], lender: string | undefined, spec: number,
): ProjectionRange | null {
  const u = dominantOf(plan.mix);
  const lo = caseAt(u, true), hi = caseAt(u, false);
  const at = (c: StudyCase) => planDevelopment(s, parcels, bbl, use, floors, cov, contract, ltc, { ...(custom ?? {}), study: c }, lender, spec);
  const pl = at(lo), ph = at(hi);
  if (!pl || !ph) return null;
  const L = plan.noiLines;
  const rent = L && L.rentable > 0 ? L.gpr / L.rentable : 0;
  const lu = plan.leaseUpM ?? 0;
  return {
    ...spread(readOf(pl), readOf(plan), readOf(ph)),
    rent: span(rent, lo.rent, hi.rent),
    leaseUp: span(lu, lo.leaseUp, hi.leaseUp),
    cap: span(plan.exitCap, lo.cap, hi.cap),
  };
}
