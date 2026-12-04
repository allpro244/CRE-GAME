// THE FIRM'S FORECAST RECORD — how good its own read of rent growth has been
// against the street's (competitor rebuild step 9, PR 9.04; design
// step9-final §4.1). Written from 9.04; from 9.05 the firm's own view is
// weighted by it (forecastLambda, read by plans.ts growthBelief: Bates &
// Granger 1969, each forecast in inverse proportion to its mean squared error).
//
//   when     once a quarter, right after every firm revises its beliefs
//            (beliefs.ts tickBeliefs), for each class the firm holds
//   what     its RAW own view of the class's real rent growth, f_own = cls + 2·D,
//            where cls is the street's (econ.growthExp) and D the firm's own
//            tilt (plans.ts ownTilt), before its optimism and the range guard:
//            today's belief, cls + D, is the equal-weight blend of the two
//            views; and the street's view, f_st = cls
//   scored   twelve months later, against the class's realised real rent
//            growth over those twelve months (the rent index over CPI, the
//            series growthExp itself remembers) [D: the forecast is an annual rate]
//   kept     per class, the squared errors as exponentially weighted sums
//            S_own, S_st and the weight N, with the beliefs' own memory weight
//            [D: beliefs.ts ALPHA, half the weight on the last year], so N is
//            at most 1/ALPHA ≈ 6.3 scored quarters
//
// No RNG; nothing outside r.fc is written.
import type { ParcelRecord } from "@/data/types";
import type { BuiltClass, GameState } from "./types";
import { BUILT_CLASSES } from "./types";
import { beliefOf, BELIEF_ALPHA } from "./beliefs";
import { mindOf } from "./firmMind";
import { ownTilt } from "./plans";
import { resolveRecBare } from "./value";

/** Months from a forecast to its score [D: the forecast is a rate for the year ahead]. */
export const FORECAST_H_M = 12;

export interface ForecastRecord {
  /** Forecasts waiting for their year, flat [month, class index in BUILT_CLASSES, own view, street view, the class's real rent level then]; at most 4 quarters × the classes held. */
  p: number[];
  /** Per class: [S_own, S_st, N], the exponentially weighted sums of squared errors and of weights. */
  e: Partial<Record<BuiltClass, [number, number, number]>>;
}

/** Numbers per pending forecast: the fields of `p` above [M]. */
const STRIDE = 5;

/** The class's real rent level: the rent index over CPI (market.ts growthExp's own series). */
function levels(s: GameState): number[] {
  const cpi = s.econ.cpi ?? 1;
  return BUILT_CLASSES.map((k) => {
    const x = s.econ.rentIdx?.[k];
    return x !== undefined && x > 0 && cpi > 0 ? x / cpi : NaN;
  });
}

/** Score the forecasts whose year is up; drop them either way. */
function score(s: GameState, fc: ForecastRecord, lvl: number[]): void {
  const p = fc.p;
  let w = 0;
  for (let i = 0; i < p.length; i += STRIDE) {
    if (p[i] > s.month - FORECAST_H_M) {
      if (w !== i) for (let j = 0; j < STRIDE; j++) p[w + j] = p[i + j];
      w += STRIDE;
      continue;
    }
    const ki = p[i + 1], now = lvl[ki], then = p[i + 4];
    if (!(now > 0 && then > 0)) continue;
    const y = now / then - 1;
    const eo = p[i + 2] - y, es = p[i + 3] - y;
    const k = BUILT_CLASSES[ki];
    const t = (fc.e[k] ??= [0, 0, 0]);
    t[0] = (1 - BELIEF_ALPHA) * t[0] + eo * eo;
    t[1] = (1 - BELIEF_ALPHA) * t[1] + es * es;
    t[2] = (1 - BELIEF_ALPHA) * t[2] + 1;
  }
  p.length = w;
}

/**
 * ONCE A QUARTER, after tickBeliefs: score every living firm's forecasts
 * whose year is up, then write this quarter's for each class it holds.
 */
export function tickForecasts(s: GameState, parcels: Record<string, ParcelRecord>): void {
  if (s.month % 3 !== 0) return;
  const lvl = levels(s);
  const cls = BUILT_CLASSES.map((k) => s.econ.growthExp?.[k] ?? 0);
  const held = new Set<number>();
  for (const r of s.rivals ?? []) {
    if (r.failedM !== undefined || r.retiredM !== undefined) continue;
    if (r.fc) score(s, r.fc, lvl);
    held.clear();
    for (const bbl of r.bbls ?? []) {
      const c = resolveRecBare(parcels, s, bbl)?.class;
      const ki = c ? BUILT_CLASSES.indexOf(c as BuiltClass) : -1;
      if (ki >= 0) held.add(ki);
      if (held.size === BUILT_CLASSES.length) break;
    }
    if (!held.size) continue;
    const m = mindOf(s, r);
    const fc = (r.fc ??= { p: [], e: {} });
    for (let ki = 0; ki < BUILT_CLASSES.length; ki++) {
      if (!held.has(ki) || !(lvl[ki] > 0)) continue;
      const D = ownTilt(m, beliefOf(s, r, BUILT_CLASSES[ki]), cls[ki]);
      fc.p.push(s.month, ki, cls[ki] + 2 * D, cls[ki], lvl[ki]);
    }
  }
}

/** A firm's mean squared errors in a class, own and street, and the weight behind them (null before its first scored year). */
export function forecastMse(r: { fc?: ForecastRecord }, k: BuiltClass): { own: number; st: number; n: number } | null {
  const t = r.fc?.e[k];
  return t && t[2] > 0 ? { own: t[0] / t[2], st: t[1] / t[2], n: t[2] } : null;
}

/**
 * Pseudo-observations of the prior: a firm starts as if it had two scored
 * years at the street's own skill [D: a Laplace prior, the smallest count
 * that gives the prior a variance; design step9-final §4.2].
 */
export const FORECAST_PRIOR_N = 2;

/**
 * THE WEIGHT ON THE FIRM'S OWN TILT (step 9.05; design §4.2). Bates and
 * Granger's combination weights each forecast by the inverse of its mean
 * squared error [S: Bates & Granger, "The Combination of Forecasts", OR
 * Quarterly 20(4), 1969]; the firm's own error is shrunk toward the street's
 * by FORECAST_PRIOR_N pseudo-observations,
 *   MSE_post = (2·MSE_st + S_own) / (2 + N),
 * and the weight on its own view against the street's, scaled so today's
 * equal-weight blend (cls + D) reads 1:
 *   λ = 2·MSE_st / (MSE_post + MSE_st), in (0, 2).
 * A firm whose own reads have beaten the street's leans on them up to twice
 * today's tilt; one whose reads were worse leans toward the street. 1 before
 * its first scored year, or where the street's error is nothing to weigh by.
 */
export function forecastLambda(r: { fc?: ForecastRecord }, k: BuiltClass): number {
  const t = r.fc?.e[k];
  if (!t || !(t[2] > 0)) return 1;
  const mseSt = t[1] / t[2];
  const post = (FORECAST_PRIOR_N * mseSt + t[0]) / (FORECAST_PRIOR_N + t[2]);
  const den = post + mseSt;
  return den > 0 && Number.isFinite(den) ? 2 * mseSt / den : 1;
}
