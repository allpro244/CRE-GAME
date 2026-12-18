/** One group: its observations and their exposures (the same length). */
export interface CredGroup {
    x: readonly number[];
    w: readonly number[];
}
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
export declare function credibilityK(groups: readonly CredGroup[]): CredEstimate;
/**
 * The same Bühlmann-Straub k̂ (see the head) from each group's running sums,
 * every observation at unit exposure: `n` observations, their sum and their
 * sum of squares. What a record that keeps sums, not lists, can feed (the
 * counterparty concessions, acquire.ts concessionRead). Returns k̂ and the
 * exposure-weighted grand mean X̄.
 */
export declare function credibilityKSums(groups: readonly {
    n: number;
    sum: number;
    sq: number;
}[]): {
    k: number;
    mean: number;
};
/**
 * The plain variance ratio k = σ² / τ² for a fresh sample against a stale
 * reading of a moving truth (Bühlmann's n / (n + σ²/τ²) with the stale
 * reading as the prior): `sigma2` the noise of one observation, `tau2` how far
 * the truth moves while the stale reading lags. τ² = 0 (nothing moved) gives
 * Infinity (the stale reading is the truth); σ² = 0 with τ² > 0 gives 0.
 * Undefined inputs read as no evidence: Infinity for σ², 0 for τ².
 */
export declare function varianceRatioK(sigma2: number, tau2: number): number;
/** The credibility weight of `n` units of exposure at constant `k`: n / (n + k), 0 for none or an infinite k. */
export declare const credWeight: (n: number, k: number) => number;
/** One group summarised: its (possibly decayed) count, Σx and Σx², each observation of unit exposure. */
export interface CredSums {
    n: number;
    sx: number;
    sxx: number;
}
/**
 * The same estimators (credibilityK) from each group's running sums, unit
 * exposure per observation: v̂ = Σ (Σx² − (Σx)²/n) / Σ (n − 1) over groups
 * with more than one, â unbiased as above. A decayed count is a weight, so
 * n − 1 is floored at 0 [M].
 */
export declare function credibilityFromSums(groups: readonly CredSums[]): CredEstimate;
