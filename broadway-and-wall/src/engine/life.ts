/**
 * WHEN A HOLDER'S PEOPLE DIE (competitor rebuild step 8, design D3, PR 8.03).
 *
 * Nature, like the weather: a person's death is not a decision anybody in the
 * town takes, so it is drawn, once, from the life table of the people who own
 * investment property, keyed by who they are (tools/mechanism-audit.mjs
 * counts this file as the outside world, OUTSIDE_FILES). Nothing here reads
 * or advances the game's RNG streams: a draw is a hash of the seed and the
 * person, so building a life can never re-roll a campaign.
 *
 *   THE TABLE   the Social Security actuaries' period life table, by sex
 *               (SSA OACT, period life table for 2022, used in the 2025
 *               Trustees Report, table 4C6) [S~: q_x rounded to two
 *               significant figures at the ages listed, log-linear between
 *               them, the shape households.ts LIFE_Q uses].
 *   THE PEOPLE  owners of investment property live longer than the average
 *               American. Chetty et al. 2016 (JAMA 315(16), fig. 1) give the
 *               expected age at death of a 40-year-old by household income
 *               percentile; families that own investment real estate other
 *               than their home sit in the top income decile far more often
 *               than the rest (SCF 2022, ownership of other residential and
 *               nonresidential property by income percentile). The table's
 *               hazard is scaled by one factor κ per sex so that its life
 *               expectancy at 40 is Chetty's at the 90th percentile [D: κ is
 *               solved, not chosen]. A report can still read the unscaled
 *               table (kappa 1).
 *   A DEATH     by inverse survival with deaths spread evenly within each
 *               year of age (UDD), keyed `${seed}:life:${id}:${gen}:${i}`. A
 *               person known to be alive at an age is drawn conditional on
 *               it: T = S⁻¹(u·S(a)). A death known to have happened between
 *               two ages (history before the game) is drawn inside them.
 *   ANNUITIES   ā_x(δ) = Σ_m e^{−δm/12} S_x(m)/12, the present value of a
 *               dollar a year paid while the life lasts (single, joint, or
 *               last survivor), memoized by whole age, sex and δ to 1 bp.
 */
import { hash01 } from "./hash";

export type Sex = "m" | "f";

/**
 * q_x, the chance of dying within the year at exact age x, men and women
 * [S~: SSA OACT period life table 2022 (Trustees Report 2025, table 4C6),
 * rounded; the table closes at 119]. Log-linear between the ages listed.
 */
const SSA_Q: Record<Sex, [number, number][]> = {
  m: [
    [0, 0.0058], [1, 0.0004], [5, 0.00012], [10, 0.00012], [15, 0.0005], [20, 0.0013], [25, 0.0017], [30, 0.0021],
    [35, 0.0026], [40, 0.0031], [45, 0.0040], [50, 0.0057], [55, 0.0086], [60, 0.0124], [65, 0.0172], [70, 0.0248],
    [75, 0.0375], [80, 0.0595], [85, 0.0975], [90, 0.162], [95, 0.258], [100, 0.36], [105, 0.46], [110, 0.56],
    [115, 0.66], [119, 0.75],
  ],
  f: [
    [0, 0.0049], [1, 0.0003], [5, 0.0001], [10, 0.0001], [15, 0.00025], [20, 0.0005], [25, 0.0007], [30, 0.0009],
    [35, 0.0013], [40, 0.0017], [45, 0.0024], [50, 0.0034], [55, 0.0051], [60, 0.0074], [65, 0.0106], [70, 0.0162],
    [75, 0.0258], [80, 0.0425], [85, 0.0725], [90, 0.128], [95, 0.216], [100, 0.316], [105, 0.42], [110, 0.53],
    [115, 0.64], [119, 0.75],
  ],
};
/** The last age in the table: nobody is alive at its end [S~: SSA's tables close at 119]. */
const OMEGA = 120;

/**
 * Expected age at death of a 40-year-old at the 90th percentile of household
 * income, men and women [S~: Chetty et al. 2016, JAMA 315(16), fig. 1, read
 * off the curve; the top 1% is 87.3 and 88.9].
 */
const CHETTY_P90_AGE40: Record<Sex, number> = { m: 85.4, f: 87.9 };

/** q_x on the unscaled table at a whole age. */
function qRaw(sex: Sex, x: number): number {
  const L = SSA_Q[sex];
  if (x <= L[0][0]) return L[0][1];
  for (let k = 1; k < L.length; k++) {
    const [a1, q1] = L[k], [a0, q0] = L[k - 1];
    if (x <= a1) return q0 * Math.pow(q1 / q0, (x - a0) / (a1 - a0));
  }
  return 1;
}

/** l_x for x = 0..OMEGA on the table with the hazard scaled by κ (l_0 = 1, l_OMEGA = 0). */
function lTable(sex: Sex, kappa: number): Float64Array {
  const l = new Float64Array(OMEGA + 1);
  l[0] = 1;
  for (let x = 0; x < OMEGA; x++) l[x + 1] = x + 1 >= OMEGA ? 0 : l[x] * (1 - Math.min(1, kappa * qRaw(sex, x)));
  return l;
}
/** Complete life expectancy at a whole age on a table, deaths even within the year. */
function eAt(l: Float64Array, x: number): number {
  if (!(l[x] > 0)) return 0;
  let T = 0;
  for (let k = x; k < OMEGA; k++) T += (l[k] + l[k + 1]) / 2;
  return T / l[x];
}

/** κ by sex: the scale on the table's hazard that gives Chetty's life expectancy at 40 [D: solved by bisection on ln κ]. */
const KAPPA: Partial<Record<Sex, number>> = {};
export function kappaOf(sex: Sex): number {
  const got = KAPPA[sex];
  if (got !== undefined) return got;
  const want = CHETTY_P90_AGE40[sex] - 40;
  let lo = Math.log(0.02), hi = Math.log(2);
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (eAt(lTable(sex, Math.exp(mid)), 40) > want) lo = mid; else hi = mid;
  }
  return (KAPPA[sex] = Math.exp((lo + hi) / 2));
}

const L_MEMO = new Map<string, Float64Array>();
/** The survivorship column a life is drawn from: the scaled table, or the raw one (`raw`, for reports). */
function lOf(sex: Sex, raw = false): Float64Array {
  const k = `${sex}:${raw ? 1 : 0}`;
  let l = L_MEMO.get(k);
  if (!l) { l = lTable(sex, raw ? 1 : kappaOf(sex)); L_MEMO.set(k, l); }
  return l;
}

/** S(age): the share of births alive at a (fractional) age, deaths even within each year (UDD). */
export function survival(sex: Sex, age: number, raw = false): number {
  if (age <= 0) return 1;
  if (age >= OMEGA) return 0;
  const l = lOf(sex, raw), i = Math.floor(age), f = age - i;
  return l[i] - f * (l[i] - l[i + 1]);
}
/** The age at which survival falls to `target` (S⁻¹), deaths even within each year. */
function ageAtSurvival(sex: Sex, target: number, raw = false): number {
  const l = lOf(sex, raw);
  if (target >= 1) return 0;
  if (target <= 0) return OMEGA;
  let i = 0;
  while (i < OMEGA - 1 && l[i + 1] >= target) i++;
  const d = l[i] - l[i + 1];
  return d > 0 ? i + (l[i] - target) / d : i + 1;
}
/** The chance of dying within the year at a whole age, on the scaled table (raw: the SSA table). */
export const qx = (sex: Sex, x: number, raw = false) => {
  const l = lOf(sex, raw), i = Math.max(0, Math.min(OMEGA - 1, Math.floor(x)));
  return l[i] > 0 ? 1 - l[i + 1] / l[i] : 1;
};

/** The uniform a person's death is read from: a hash of the seed, the holder, the generation and the person. */
export const lifeU = (seed: number, id: string, gen: number, i: number | string) => hash01(`${seed}:life:${id}:${gen}:${i}`);

/** Age at death of a person known to be alive at age `a`: T = S⁻¹(u·S(a)). */
export function deathAgeAfter(sex: Sex, a: number, u: number, raw = false): number {
  const Sa = survival(sex, a, raw);
  return Math.max(a, ageAtSurvival(sex, Math.max(1e-12, u) * Sa, raw));
}
/** Age at death of a person known to have died between ages a0 and a1 (history): inverse survival inside the window. */
export function deathAgeBetween(sex: Sex, a0: number, a1: number, u: number, raw = false): number {
  if (!(a1 > a0)) return a0;
  const S0 = survival(sex, a0, raw), S1 = survival(sex, a1, raw);
  if (!(S0 > S1)) return a0 + u * (a1 - a0);
  return Math.min(a1, Math.max(a0, ageAtSurvival(sex, S0 - u * (S0 - S1), raw)));
}

// ------------------------------------------------------------------ annuities

/** A life in an annuity: its age now and its sex. */
export interface Life { age: number; sex: Sex }
const A_MEMO = new Map<string, number>();
/**
 * ā at force of interest δ (a decimal a year): a dollar a year, paid monthly
 * while the life lasts (`single`), while both last (`joint`), or until the
 * second death (`last`) [M]. Ages are taken at whole years for the memo.
 */
export function annuity(lives: Life[], delta: number, mode: "single" | "joint" | "last" = "single"): number {
  // (no arrays or objects a call: the memo is hit thousands of times a month,
  // and a miss walks up to 12 x OMEGA months; the same sums in the same order)
  const n = lives.length;
  let key = `${mode}:${Math.round(delta * 1e4)}:`;
  for (let j = 0; j < n; j++) key += `${j ? "," : ""}${lives[j].sex}${Math.max(0, Math.floor(lives[j].age))}`;
  const got = A_MEMO.get(key);
  if (got !== undefined) return got;
  const d = Math.round(delta * 1e4) / 1e4;
  const ages = new Array<number>(n), sexes = new Array<Sex>(n), S0 = new Array<number>(n);
  for (let j = 0; j < n; j++) {
    ages[j] = Math.max(0, Math.floor(lives[j].age)); sexes[j] = lives[j].sex;
    S0[j] = survival(sexes[j], ages[j]);
  }
  const pOf = (j: number, m: number) => (S0[j] > 0 ? survival(sexes[j], ages[j] + m / 12) / S0[j] : 0);
  let pv = 0;
  for (let m = 0; m < 12 * OMEGA; m++) {
    let alive: number;
    if (mode === "joint") { alive = 1; for (let j = 0; j < n; j++) alive = alive * pOf(j, m); }
    else if (mode === "last") { let q = 1; for (let j = 0; j < n; j++) q = q * (1 - pOf(j, m)); alive = 1 - q; }
    else alive = pOf(0, m);
    if (!(alive > 1e-9)) break;
    pv += Math.exp(-d * m / 12) * alive / 12;
  }
  if (A_MEMO.size > 50_000) A_MEMO.clear();
  A_MEMO.set(key, pv);
  return pv;
}
