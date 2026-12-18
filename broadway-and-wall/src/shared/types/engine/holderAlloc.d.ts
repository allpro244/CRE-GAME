import type { ParcelTable } from "@/data/types";
import type { Econ, GameState } from "./types";
/**
 * THE EQUITY RISK PREMIUM over the long Treasury: 4.6% [S~: Damodaran,
 * implied ERP on the S&P 500, January 2024]. The index's earnings yield is
 * the real long rate plus it (Gordon: E/P = r - g with r the real rate plus
 * the premium and g the real growth folded into the premium) [D].
 */
export declare const ERP = 0.046;
/**
 * THE POLICY RANGE around the real-estate target, either side: three points
 * [S~: public pension investment policy statements set real-estate ranges
 * of roughly +/- 2 to 5 points around the target; the low middle].
 */
export declare const ALLOC_RANGE = 0.03;
/** The month of the year the allocation is reviewed: July, at the close of a June 30 fiscal year [S~: NASRA]. */
export declare const ALLOC_REVIEW_MONTH = 6;
/**
 * THE EQUITY INDEX, on the town's economy [D]: earnings move with nominal
 * output (real output x the price level: profits keep their share of it),
 * and the price is earnings over the earnings yield, the real long rate plus
 * the premium (floored at one point). It falls in a recession and when real
 * rates rise, as 2008 and 2022 did. Only its ratio month to month is read.
 */
export declare function eqIndex(e: Econ): number;
/**
 * The deeds an institution lists to bring its allocation back to target, on
 * its review month. Each holder's liquid book opens at the size that puts
 * its buildings on target (RE_ALLOC, the surveyed institutional target)
 * [D: a portfolio on policy at its first review]; from then it moves with
 * the index, takes in what its sales raised and pays out what its purchases
 * cost (the change in its deeds, at their appraisals) [D]. Over the range,
 * it sells the excess over the target: the smallest building that covers
 * what is left of it, else the largest, until it is covered [D].
 */
export declare function rebalanceSales(s: GameState, parcels: ParcelTable, bbls: string[]): {
    bbl: string;
    holder: string;
}[];
