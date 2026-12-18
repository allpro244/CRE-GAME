import type { GameState, Rival } from "./types";
/** Fund-growth sensitivity to IRR for a firm's first fund [S: Chung-Sensoy-Stern-Weisbach 2012, Table IV Panel B, real estate (1)]. */
export declare const CHUNG_B0 = 3.899;
/** ...and its change per fund in the sequence [S: same table and column, IRR × preceding fund sequence number]. */
export declare const CHUNG_BN = -0.708;
/**
 * The last sequence number the linear interaction is read at [D]: b_n = 3.899
 * − 0.708n crosses zero at n = 5.51, so b_5 = 0.359 is the last positive
 * slope and b_6 would be −0.349 — a better record shrinking the next fund,
 * which neither the paper's learning model (sensitivity falls toward zero as
 * ability is learned, its §II) nor its data (117 real-estate partnerships,
 * 2.13 funds each on average, three at the upper quartile, its Table I)
 * supports. Past five, the fifth fund's slope holds.
 */
export declare const CHUNG_N_MAX = 5;
/** The shortest record a return is read over: two years, the race chart's old rule (fiveYearReturn) [K]. */
export declare const RETURN_MIN_M = 24;
/** The paper's slope for a firm whose current fund is its n-th, n clamped to [1, CHUNG_N_MAX]. */
export declare function chungSlope(n: number | undefined): number;
/** Where a firm's return window starts: its current fund's close, five years back at most. */
export declare function windowStart(s: GameState, r: Rival): number;
/**
 * THE FIRM'S RETURN TO ITS PARTNERS over [a, its last close] (design §1.2),
 * annualised. The window opens at the first January row of the record at or
 * after `a` (the street's firms are all read at the same row) and needs
 * RETURN_MIN_M months. The stream: the NAV at the row paid in, every outside
 * flow the record counted after it, and the NAV at the last close — or, for a
 * firm that has ended, what its partners got — paid out. Solved as a monthly
 * IRR (types.ts deedIrr); where no unique rate exists, the chain-linked index
 * over the same months [D]; where every dollar went in and none came back, −1
 * [D]. Undefined with no record, or too short a one.
 */
export declare function recordReturn(r: Rival, a: number): number | undefined;
/**
 * THE STREET'S RETURN over the window from `a`: the median of recordReturn
 * over every firm in the town, living or dead, whose record covers
 * RETURN_MIN_M months of it [S: Brown-Goetzmann-Ibbotson-Ross 1992 — a
 * benchmark of the living alone flatters it]. Undefined when no firm does.
 */
export declare function streetReturn(s: GameState, a: number): number | undefined;
/** The firm's return and the street's over the firm's window (the street's only read when the firm has one). */
export declare function recordAndStreet(s: GameState, r: Rival): {
    own?: number;
    street?: number;
};
/** r − r̄; a firm with no readable record, or a street with none, is read at the street's (r := r̄) [D]. */
export declare function excessOf(own: number | undefined, street: number | undefined): number;
/** The pools' growth since the firm's last close: what the pools it closed on hold this year over what they held then; 1 with no close on the record [D]. */
export declare function poolGrowth(s: GameState, r: Rival): number;
/** A SUCCESSOR FUND'S SIZE over the last one: max(0, P + b_n · (r − r̄)), n the funds the current lead has run (reset at a key-person event, firmMind.ts retirePrincipals; r.funds before the record). */
export declare function successorMultiple(s: GameState, r: Rival): number;
/**
 * A FIRST CLOSE over a first-time sponsor's typical raise: max(0, 1 + b_1 ·
 * (r_parent − r̄)) — a spinout carries its parent's record as its team's
 * first; a new name has none (r := r̄). The level is 1: the typical raise is
 * already struck on this year's pools (rivals.ts firstCloseOf) [D].
 */
export declare function firstCloseMultiple(own: number | undefined, street: number | undefined): number;
/**
 * FUNDS CLOSING THE SAME MONTH SHARE THE POOLS PRO RATA. For each pool in
 * `order`, every claim open to it gets the pool's remaining money in
 * proportion to what it still wants, all of it when the pool covers them all
 * (so nothing is left over to spread again); then the next pool. Pure:
 * returns each claim's dollars by pool, whole dollars, never more than a pool
 * holds. One claim alone fills pool by pool in order, as a single close
 * always has.
 */
export declare function proRataFill(wants: readonly number[], idsOf: readonly (readonly string[])[], left: Readonly<Record<string, number>>, order: readonly string[]): Record<string, number>[];
/** The bottom quintile's slope: the paper's −0.013 is not different from zero (t −1.15; "no statistically significant relation"), so 0 [S: Downs et al. 2016 Table 4 (i)]. */
export declare const DOWNS_LOW = 0;
/** The middle three quintiles' slope, monthly flow per unit of rank [S: Downs et al. 2016 Table 4 (i), 0.018, t 5.05]. */
export declare const DOWNS_MID = 0.018;
/** The top quintile's slope [S: Downs et al. 2016 Table 4 (i), 0.043, t 2.46]. */
export declare const DOWNS_HIGH = 0.043;
/** The rank law's level [D: the allocation is struck on this year's pools — see above]. */
export declare const DOWNS_LEVEL = 1;
/** The paper's monthly flow from a fractional rank (its eq. 5-6, the rank terms only). */
export declare function downsFlow(rank: number): number;
/**
 * A FUND'S TRAILING RETURN, the paper's ranking variable: the record's
 * chain-linked index (time-weighted, firmRecord.ts) from the last January row
 * at least twelve months before its last close, annualised. The record keeps
 * a row a year, so the window is twelve to twenty-three months [D].
 * Undefined with no such row.
 */
export declare function trailingReturn(r: Rival): number | undefined;
/**
 * EACH OPEN-END FUND'S FACTOR on its built-weighted share of the pools:
 * max(0, L + 12(β_i − β̄)), normalised so the funds' combined share is kept.
 * A fund with no trailing return, or one of fewer than two ranked, reads at
 * β̄ (factor 1 before normalising). Ties share their mean rank.
 */
export declare function coreFlowFactors(funds: readonly {
    r: Rival;
    built: number;
}[]): Map<Rival, number>;
