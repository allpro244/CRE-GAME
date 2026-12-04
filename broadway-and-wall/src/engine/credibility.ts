// HOW MUCH A FIRM'S OWN EVIDENCE WEIGHS AGAINST THE MARKET'S — credibility
// from the data (competitor rebuild step 9, PR 9.06; design step9-final §5).
//
// Two shape constants used to say how far a firm believed its own broker's
// comps over the survey (COMP_CRED, "4 leases weigh as much as the survey")
// and its own floors over the market's vacancy (OWN_CRED, "a tenth of the
// class weighs half"). Both were judgement. Both are now the credibility
// constant k = v / a measured from the town's own data, the empirical-Bayes
// estimators of Bühlmann and Straub [S: Bühlmann, "Experience rating and
// credibility", ASTIN Bulletin 4(3), 1967; Bühlmann & Straub, "Glaubwürdigkeit
// für Schadensätze", Mitt. VSVM 70, 1970; the unbiased estimators as in
// Klugman, Panjer & Willmot, Loss Models, ch. on empirical Bayes credibility]:
//
//   groups i = 1..r, observations x_ij with exposures w_ij
//   w_i = Σ_j w_ij,  X̄_i = Σ_j w_ij x_ij / w_i,  w = Σ w_i,  X̄ = Σ w_i X̄_i / w
//   v̂ = Σ_i Σ_j w_ij (x_ij − X̄_i)² / Σ_i (n_i − 1)       within-group variance
//   â = (Σ_i w_i (X̄_i − X̄)² − (r − 1) v̂) / (w − Σ w_i² / w)  between-group variance
//   k̂ = v̂ / â,  Z_i = w_i / (w_i + k̂);  â ≤ 0 → Z = 0 (the groups do not differ
//   beyond their own noise, so a group's own mean says nothing more)
//
// Pure: nothing here reads or writes the game.

/** One group: its observations and their exposures (the same length). */
export interface CredGroup { x: readonly number[]; w: readonly number[] }

export interface CredEstimate {
  /** Expected within-group variance per unit exposure (v̂); NaN with no group of two. */
  v: number;
  /** Variance of the groups' true means (â), floored at 0; NaN with fewer than two groups. */
  a: number;
  /** v̂ / â: the exposure at which a group's own mean weighs half; Infinity when â ≤ 0. */
  k: number;
  /** Each group's credibility weight w_i / (w_i + k̂). */
  Z: number[];
}

/** The Bühlmann-Straub estimates over `groups` (see the head). */
export function credibilityK(groups: readonly CredGroup[]): CredEstimate {
  const gs = groups.filter((g) => g.x.length > 0);
  let vNum = 0, vDen = 0, wTot = 0, wx = 0, w2 = 0;
  const wi: number[] = [], mi: number[] = [];
  for (const g of gs) {
    let W = 0, S = 0;
    for (let j = 0; j < g.x.length; j++) { W += g.w[j]; S += g.w[j] * g.x[j]; }
    const m = W > 0 ? S / W : 0;
    for (let j = 0; j < g.x.length; j++) vNum += g.w[j] * (g.x[j] - m) ** 2;
    vDen += g.x.length - 1;
    wi.push(W); mi.push(m);
    wTot += W; wx += W * m; w2 += W * W;
  }
  const v = vDen > 0 ? vNum / vDen : NaN;
  let a = NaN;
  if (wi.length >= 2 && wTot > 0) {
    const mean = wx / wTot;
    let b = 0;
    for (let i = 0; i < wi.length; i++) b += wi[i] * (mi[i] - mean) ** 2;
    const den = wTot - w2 / wTot;
    a = den > 0 ? Math.max(0, (b - (wi.length - 1) * (Number.isFinite(v) ? v : 0)) / den) : NaN;
  }
  const k = Number.isFinite(v) && a > 0 ? v / a : Infinity;
  return { v, a, k, Z: groups.map((g) => {
    let W = 0;
    for (const x of g.w) W += x;
    return Number.isFinite(k) ? W / (W + k) : 0;
  }) };
}

/**
 * The same Bühlmann-Straub k̂ (see the head) from each group's running sums,
 * every observation at unit exposure: `n` observations, their sum and their
 * sum of squares. What a record that keeps sums, not lists, can feed (the
 * counterparty concessions, acquire.ts concessionRead). Returns k̂ and the
 * exposure-weighted grand mean X̄.
 */
export function credibilityKSums(groups: readonly { n: number; sum: number; sq: number }[]): { k: number; mean: number } {
  const gs = groups.filter((g) => g.n > 0);
  let vNum = 0, vDen = 0, wTot = 0, wx = 0, w2 = 0;
  for (const g of gs) {
    vNum += Math.max(0, g.sq - (g.sum * g.sum) / g.n);
    vDen += g.n - 1;
    wTot += g.n; wx += g.sum; w2 += g.n * g.n;
  }
  const mean = wTot > 0 ? wx / wTot : NaN;
  const v = vDen > 0 ? vNum / vDen : NaN;
  if (gs.length < 2 || !(wTot > 0)) return { k: Infinity, mean };
  let b = 0;
  for (const g of gs) b += g.n * (g.sum / g.n - mean) ** 2;
  const den = wTot - w2 / wTot;
  const a = den > 0 ? Math.max(0, (b - (gs.length - 1) * (Number.isFinite(v) ? v : 0)) / den) : NaN;
  return { k: Number.isFinite(v) && a > 0 ? v / a : Infinity, mean };
}

/**
 * The plain variance ratio k = σ² / τ² for a fresh sample against a stale
 * reading of a moving truth (Bühlmann's n / (n + σ²/τ²) with the stale
 * reading as the prior): `sigma2` the noise of one observation, `tau2` how far
 * the truth moves while the stale reading lags. τ² = 0 (nothing moved) gives
 * Infinity (the stale reading is the truth); σ² = 0 with τ² > 0 gives 0.
 * Undefined inputs read as no evidence: Infinity for σ², 0 for τ².
 */
export function varianceRatioK(sigma2: number, tau2: number): number {
  const s2 = Number.isFinite(sigma2) ? Math.max(0, sigma2) : Infinity;
  const t2 = Number.isFinite(tau2) ? Math.max(0, tau2) : 0;
  if (!(t2 > 0)) return Infinity;
  return s2 / t2;
}

/** The credibility weight of `n` units of exposure at constant `k`: n / (n + k), 0 for none or an infinite k. */
export const credWeight = (n: number, k: number): number => (n > 0 && Number.isFinite(k) ? n / (n + k) : 0);

/** One group summarised: its (possibly decayed) count, Σx and Σx², each observation of unit exposure. */
export interface CredSums { n: number; sx: number; sxx: number }

/**
 * The same estimators (credibilityK) from each group's running sums, unit
 * exposure per observation: v̂ = Σ (Σx² − (Σx)²/n) / Σ (n − 1) over groups
 * with more than one, â unbiased as above. A decayed count is a weight, so
 * n − 1 is floored at 0 [M].
 */
export function credibilityFromSums(groups: readonly CredSums[]): CredEstimate {
  let vNum = 0, vDen = 0, wTot = 0, wx = 0, w2 = 0, r = 0;
  for (const g of groups) {
    if (!(g.n > 0)) continue;
    const m = g.sx / g.n;
    vNum += Math.max(0, g.sxx - g.sx * m);
    vDen += Math.max(0, g.n - 1);
    wTot += g.n; wx += g.sx; w2 += g.n * g.n; r++;
  }
  const v = vDen > 0 ? vNum / vDen : NaN;
  let a = NaN;
  if (r >= 2 && wTot > 0) {
    const mean = wx / wTot;
    let b = 0;
    for (const g of groups) if (g.n > 0) b += g.n * (g.sx / g.n - mean) ** 2;
    const den = wTot - w2 / wTot;
    a = den > 0 ? Math.max(0, (b - (r - 1) * (Number.isFinite(v) ? v : 0)) / den) : NaN;
  }
  const k = Number.isFinite(v) && a > 0 ? v / a : Infinity;
  return { v, a, k, Z: groups.map((g) => (g.n > 0 && Number.isFinite(k) ? g.n / (g.n + k) : 0)) };
}
