import type { ParcelRecord } from "@/data/types";
import type { BuiltClass, GameState } from "./types";
/** Months from a forecast to its score [D: the forecast is a rate for the year ahead]. */
export declare const FORECAST_H_M = 12;
export interface ForecastRecord {
    /** Forecasts waiting for their year, flat [month, class index in BUILT_CLASSES, own view, street view, the class's real rent level then]; at most 4 quarters × the classes held. */
    p: number[];
    /** Per class: [S_own, S_st, N], the exponentially weighted sums of squared errors and of weights. */
    e: Partial<Record<BuiltClass, [number, number, number]>>;
}
/**
 * ONCE A QUARTER, after tickBeliefs: score every living firm's forecasts
 * whose year is up, then write this quarter's for each class it holds.
 */
export declare function tickForecasts(s: GameState, parcels: Record<string, ParcelRecord>): void;
/** A firm's mean squared errors in a class, own and street, and the weight behind them (null before its first scored year). */
export declare function forecastMse(r: {
    fc?: ForecastRecord;
}, k: BuiltClass): {
    own: number;
    st: number;
    n: number;
} | null;
/**
 * Pseudo-observations of the prior: a firm starts as if it had two scored
 * years at the street's own skill [D: a Laplace prior, the smallest count
 * that gives the prior a variance; design step9-final §4.2].
 */
export declare const FORECAST_PRIOR_N = 2;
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
export declare function forecastLambda(r: {
    fc?: ForecastRecord;
}, k: BuiltClass): number;
