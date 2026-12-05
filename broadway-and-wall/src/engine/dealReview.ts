// THE POST-ACQUISITION REVIEW — a firm's look-back on its own deals (2026-12-05).
//
// A real asset manager reviews every acquisition against its underwriting a
// year after the closing: what the building actually collected against the
// first-year NOI the investment committee approved. The variance is reported
// to the committee, and a shop whose pro formas keep missing the same way
// learns to haircut (or credit) the next one; the look-back is standard
// investment-committee practice and the basis of underwriting-accuracy
// tracking [S~: PREA / NCREIF performance-measurement practice; Geltner et
// al., Commercial Real Estate Analysis & Investments, 3rd ed., ch. 22 on
// "ex post" vs "ex ante" returns]. No firm sees anyone's books but its own:
// the review reads the firm's own deed ledger (rivalLedger.ts DeedLedger.ni,
// the NOI it collected) against what it wrote down at the closing
// (DeedLedger.uw, its own read's first-year NOI), never the appraisal and
// never the engine's hidden numbers.
//
//   when     at a purchase (rivals.ts rivalBuys): the firm's own first-year
//            NOI on the deed, after property tax at the price it paid
//            (plans.ts underwrittenNoi1, its read before any correction)
//   scored   the month the deed has collected twelve months of NOI on its
//            ledger (rivalLedger.ts tagRivalMonth): e = ln(collected / underwritten)
//   kept     per class, exponentially weighted sums of e, e² and the weight,
//            decayed by the beliefs' own quarterly memory [D: beliefs.ts
//            BELIEF_ALPHA, half the weight on the last year], so a busy shop
//            keeps more evidence than a quiet one
//   used     its mean, shrunk toward no correction by the positive-part
//            James-Stein rule on the evidence's own sampling variance
//            [S: James & Stein 1961; Efron & Morris, JASA 1975], is the log
//            correction its next pro forma applies to the income it reads
//            (plans.ts streamOf, via lookbackAdj). No constant: the data set
//            the size of the correction and how much of it to trust.
//
// No RNG. Nothing outside r.lb and the ledger's uw is written.
import type { BuiltClass, DeedLedger, Rival } from "./types";
import { BUILT_CLASSES } from "./types";
import { BELIEF_ALPHA } from "./beliefs";

/** Months of collected NOI a review reads [S~: the annual post-acquisition review; the first-year NOI is the number the committee approved]. */
export const REVIEW_M = 12;

export interface LookBack {
  /** Per class: [Σw·e, Σw·e², Σw, month of the last update]. */
  e: Partial<Record<BuiltClass, [number, number, number, number]>>;
}

/** Write what the buyer underwrote onto the deed's ledger (rivals.ts rivalBuys). */
export function noteUnderwriting(l: DeedLedger | undefined, month: number, k: BuiltClass, noi1: number): void {
  if (!l || !(noi1 > 0)) return;
  const ki = BUILT_CLASSES.indexOf(k);
  if (ki < 0) return;
  l.uw = [month, Math.round(noi1), ki];
}

/** The look-back, once the ledger has collected a year (rivalLedger.ts tagRivalMonth). */
export function reviewDeed(r: Rival, l: DeedLedger, month: number): void {
  const uw = l.uw;
  if (!uw || (l.nn ?? 0) < REVIEW_M) return;
  delete l.uw;
  const got = l.ni ?? 0;
  if (!(got > 0) || !(uw[1] > 0)) return;
  const k = BUILT_CLASSES[uw[2]];
  if (!k) return;
  const e = Math.log(got / uw[1]);
  if (!Number.isFinite(e)) return;
  const t = ((r.lb ??= { e: {} }).e[k] ??= [0, 0, 0, month]);
  const d = Math.pow(1 - BELIEF_ALPHA, Math.max(0, month - t[3]) / 3);
  t[0] = d * t[0] + e;
  t[1] = d * t[1] + e * e;
  t[2] = d * t[2] + 1;
  t[3] = month;
}

/**
 * THE CORRECTION A FIRM'S LOOK-BACKS SAY TO MAKE to the income it reads in a
 * class, as a multiplier (1 = none). The class's weighted mean miss, its
 * weight decayed to today by the beliefs' memory (old reviews count for less
 * until new ones come), shrunk by the positive-part James-Stein factor
 * 1 − (σ²/n)/mean² toward no correction, with σ² the firm's own scatter of
 * misses pooled across every class it has reviewed (a deal-level variance
 * read off two deals is no variance). A mean well outside its own sampling
 * noise is taken nearly whole, one inside it not at all. Fewer than two
 * effective reviews in the class: none.
 */
export function lookbackAdj(r: { lb?: LookBack }, k: BuiltClass, month: number): number {
  const all = r.lb?.e;
  const t = all?.[k];
  if (!all || !t) return 1;
  const n = t[2] * Math.pow(1 - BELIEF_ALPHA, Math.max(0, month - t[3]) / 3);
  if (!(n >= 2)) return 1;
  const mean = t[0] / t[2];
  // the pooled within-class scatter (decay leaves each class's mean and scatter unchanged)
  let ss = 0, N = 0, K = 0;
  for (const x of Object.values(all)) {
    if (!x || !(x[2] > 0)) continue;
    ss += Math.max(0, x[1] - x[0] * x[0] / x[2]);
    N += x[2]; K++;
  }
  if (!(N - K > 1) || !(mean !== 0)) return 1;
  const v = ss / (N - K);
  const c = mean * Math.max(0, 1 - (v / n) / (mean * mean));
  return Number.isFinite(c) ? Math.exp(c) : 1;
}
