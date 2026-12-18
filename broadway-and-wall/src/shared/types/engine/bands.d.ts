/**
 * THE STREET'S SPACE MARKET BY QUALITY — TENANT_TIERS_PLAN.md.
 *
 * A city's office market is not one market. The law firm that wants the best
 * floor in town and the start-up that wants the cheapest are both "office
 * demand", and they do not compete for the same floors until prices push them
 * to. Every building carries one quality score, 1-100 (`overallScore`: the
 * address and the building blended), and every tenant shops for the best
 * space it can afford on that scale. The street's stock — every building the
 * player does not own — is kept here in ten-point bands of that score, and
 * the aggregate market (the pool, absorption, the class rent index in
 * market.ts) is DISTRIBUTED across them rather than replaced:
 *
 *   - each band's stock and its rent premium are measured off the real
 *     buildings once a year, and a building that slips down the scale takes
 *     its tenants with it;
 *   - net absorption arrives by room and leaves weighted to the bottom of the
 *     scale, because weak credits fail first and a firm that consolidates
 *     gives back its worst floors;
 *   - every month the tenants whose leases are rolling look across the scale
 *     and weigh what better space costs against what it is worth to them
 *     (`moveOdds`). When good space gets cheap the upgrade is a bargain and
 *     they take it — a glut of new towers empties the bottom of the market.
 *     When the market is dear they hold, or trade down to save the rent;
 *   - each band's rent swings around its static premium with its own vacancy
 *     gap against the class's.
 */
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { BuiltClass, Econ, GameState } from "./types";
/** Before the first measurement, a street spread around the middle of the scale. */
export declare const DEFAULT_SHARE: number[];
/**
 * MEASURE THE STREET OFF ITS BUILDINGS, once a year with the stock vintage:
 * each band's floor area, and the average static rent premium its buildings
 * carry (location, plate, condition, spec) over the class's. The clock
 * (`tierCtx`) is stamped with it so any reader can score a building from the
 * economy alone.
 */
export declare function stampBands(s: GameState, parcels: ParcelTable): void;
/**
 * THE ODDS A TENANT IN SPACE OF QUALITY `sFrom` TAKES SPACE OF QUALITY `sTo` —
 * a scale, not a switch, and two things at once:
 *
 *   NEAR WHAT IT HAS. A firm shops around the quality it is used to — what it
 *   can afford and what its business needs: most moves are within twenty
 *   points of the score it sits at, and a move of forty is rare.
 *   THE BARGAIN. The normal premium for better space is the market's price of
 *   quality (measured off the buildings), and paying it is not a reason to
 *   move or not to. What moves tenants is space that is cheap or dear FOR
 *   WHAT IT IS — `dearTo` against `dearFrom`, each the rent over what space at
 *   that score normally lets for. When prime that normally costs half again
 *   what a mid tenant pays comes down to a tenth more, the upgrade is a
 *   bargain and most of them take it; when it is dear for what it is, they
 *   stay, or trade down to save the rent.
 *
 * Shape parameters, stated as such: 20 points of reach, and a 6% spread over
 * which a bargain turns from unlikely to likely.
 */
export declare function moveOdds(sFrom: number, dearFrom: number, sTo: number, dearTo: number): number;
/**
 * How dear a building is for what it is. Its own static premium (location,
 * plate, condition, spec) is the market's price for those things, exactly as
 * it is for every street building in its band — so, at its market rent, the
 * only thing that makes it dear or cheap is the market's swing at its score.
 * The owner's ask over or under market rides on top at the leasing desk.
 */
export declare function dearnessOf(e: Econ, k: BuiltClass, score: number): number;
/**
 * A BUILDING'S OWN STATIC PREMIUM over its class — location, plate,
 * condition, spec — on the same footing as the bands' (`stampBands`).
 */
export declare function staticPremOf(e: Econ, rec: ParcelRecord, k: BuiltClass, condIdx: number): number;
/** Months for a band's rent to close half its gap to what its blocks ask — the same order as the class rent's own press term. */
export declare const BAND_RENT_TAU = 12;
/** A band's rent relative to the class: its static premium times the market's swing on it. */
export declare const bandRent: (bk: {
    prem: number[];
    rent: number[];
}, b: number) => number;
/**
 * ONE MONTH OF THE STREET BY QUALITY for class `k`, run after the class's own
 * occupied and vacancy are set (market.ts). Conserves: the bands' stock and
 * occupied always sum to the street's.
 */
export declare function tickBands(e: Econ, k: BuiltClass, month?: number): void;
/**
 * THE TENANTS A BUILDING DRAWS, per foot it has empty, against an average
 * empty foot of the class (absorption.ts leasingOdds): every band's movers
 * spread across the market's empty floors by their odds of taking them, and
 * this is how many land per foot here — at this building's own score, its own
 * premium, the market's swing at its score and the owner's ask on top.
 */
export declare function scoreDraw(e: Econ, k: BuiltClass, score: number, askRel?: number): number;
/**
 * WHAT A TENANT'S QUALITY DOES TO ITS LETTER, on a scale. Better tenants (the
 * law firm, the headquarters) sign longer, fit out heavier and carry better
 * covenants; the bottom of the scale signs short, fits out light, and is the
 * weaker credit — the term and TI spreads between Class A and B/C lease comps
 * (CBRE / JLL) run on that order. A tenant stretching up the scale offers
 * less to get in; one settling below what it usually takes pays up to close.
 */
export declare function tenantQualityTerms(q: number, score: number): {
    rent: number;
    term: number;
    ti: number;
    credit: number;
};
/** For the economy page and probes: each band's stock, vacancy and rent vs the class. */
export declare function bandTable(e: Econ, k: BuiltClass): {
    lo: number;
    stock: number;
    vac: number;
    rent: number;
}[];
