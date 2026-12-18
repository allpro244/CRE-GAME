import type { ParcelRecord } from "@/data/types";
export interface SplitZoneRule {
    /** minimum lot area, sf */
    minSf: number;
    /** minimum lot width at the street, ft */
    minFt: number;
    /** the side yard a building keeps from a new lot line, ft */
    sideFt: number;
    /** the most of the lot buildings may cover (the district's lot coverage maximum) */
    cov: number;
    /** a lot no deeper than this many times its width (nor wider than this many times its depth) */
    ratio: number;
    /** what kind of district, for the desk */
    family: string;
    src: string;
}
/**
 * MINIMUM LOTS BY DISTRICT [S]. Typical US code values for districts of the
 * character this engine gives each zone (its FAR, its use):
 *   C-4..C-8  high-density downtown commercial (FAR 8-30): no lot minimum in
 *             most downtown codes beyond the residential one — NYC ZR 23-32,
 *             1,700 sf and 18 ft for any residence in R6-R10 and their
 *             commercial equivalents; zero side yard (ZR 33-25, none required).
 *   C-1, C-2  main-street and general commercial (FAR 1-5): 2,500 sf and 25 ft,
 *             the 25-ft storefront lot of most Midwestern downtown districts.
 *   R6, R8    dense residential (FAR 6-11): 1,700 sf and 18 ft, no side yard for
 *             attached buildings (ZR 23-32, 23-46).
 *   R4        the old town's residential, houses and small flats: 3,800 sf and
 *             40 ft with 5-ft side yards, NYC's rule for detached houses in R4
 *             (ZR 23-32, 23-461).
 *   M1        light industrial: 20,000 sf and 100 ft, 10-ft side yards (typical
 *             M-1 districts, 10,000-40,000 sf).
 * LOT COVERAGE: commercial districts downtown have none (a commercial ground
 * floor may run lot line to lot line, ZR 33-23); NYC's residential maxima are
 * 55% in R4 (ZR 23-141), 65% in R6 and 70% in R8 (ZR 23-153, interior lots);
 * suburban codes run 50% for industry (the truck court and the car park).
 * The building's lot is
 * held to the lesser of this and the engine's own new-building coverage
 * (proforma.ts MAX_COVERAGE).
 * DEPTH RATIO: suburban subdivision regulations commonly cap depth at three
 * times width; urban districts are platted in 20x100 and 25x100 lots (4-5:1),
 * so they cap at five.
 */
export declare const SPLIT_RULES: Record<string, SplitZoneRule>;
export declare const splitRule: (zone: string) => SplitZoneRule;
/**
 * WHAT A MINOR SPLIT COSTS: a boundary survey and the new legal descriptions
 * ($2-5k on a town lot), title and counsel ($1.5-4k), the planning
 * department's application fee and county recording ($0.5-2k) [S, typical
 * 2020s fee schedules and survey quotes]: about $9k for two lots, $14k for four,
 * carried by the construction-cost index.
 */
export declare const MINOR_FIXED = 4000;
export declare const MINOR_PER_LOT = 2500;
/** The city's corner premium and demand curvature (citygen build.mjs cornerK, DEMAND_GAMMA): read, not chosen. */
export declare const CORNER_K = 1.18;
export declare const DEMAND_GAMMA = 1.05;
/** The strictest new-building coverage of the uses in a building (proforma.ts MAX_COVERAGE). */
export declare function coverageMax(rec: ParcelRecord): number;
