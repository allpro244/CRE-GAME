import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { Condition, GameState, Sector } from "./types";
import type { PlanKind } from "./firmMind";
export interface Comp {
    m: number;
    bbl: string;
    address: string;
    cls: string;
    price: number;
    sf: number;
    psf: number;
    capRate: number;
    buyer: string;
    seller: string;
    distress?: boolean;
    /**
     * NEVER EXPOSED TO THE MARKET. A deed is a deed and this one is real, but
     * the price was never tested — no marketing, no second bidder, no evidence
     * anybody else would have paid it. An appraiser takes an off-market print
     * and weights it down for exactly that reason; they do not throw it away,
     * because it is still somebody's money. See `tickLandComps`.
     */
    offMarket?: boolean;
    /**
     * THE APPRAISAL THIS LOT CARRIED ON THE DAY IT CLOSED — dirt only.
     *
     * A comp is a price at a date. Comparing it to an appraisal at a DIFFERENT
     * date measures the months in between and calls the answer location. See
     * `tickLandComps`, which divided by it and got the sign backwards for it.
     */
    mark?: number;
    /**
     * SOLD BY A SELLER AGAINST A DEADLINE — dirt only (2026-11-21): the listing's
     * reason was a fund's life, a merchant builder's exit, a non-core disposal,
     * an estate or a deleveraging (anything but "voluntary"; a receiver's sale is
     * `distress`). A real price under compulsion: evidence, adjusted and
     * down-weighted by what the tape shows such sales do (landForcedRead).
     */
    forced?: boolean;
    /**
     * WHAT THE INCOME APPROACH SAID THIS LOT WAS WORTH ON THE DAY IT CLOSED,
     * $/sf of land — dirt only (2026-12-08): the builder's residual where it
     * would build, else the holder's car park and option (value.ts readLand,
     * LandRead.income). The comps desk reads a land print as its price over
     * this; see `tickLandComps`.
     */
    inc?: number;
    /**
     * WHAT THE INDEX SAID IT WAS WORTH, AND THE INDEX, on the day it closed —
     * buildings only (2026-10-16). The cap-rate index follows where the
     * market's sales actually clear (market.ts): a print under the model's
     * value is the market saying yields are higher than the index thinks.
     */
    mv?: number;
    capAt?: number;
    /** A building worth more cleared, the month it sold: what it was worth on its income, and what its site was, cleared. */
    own?: number;
    site?: number;
}
export declare const MAX_COMPS = 240;
/** The sales tape's window: this year's twelve months and last year's, for a year-on-year read. [D: two years is what a Y/Y change needs] */
export declare const SALES_TAPE_M = 24;
/**
 * Record a closed sale. Called from every path where a deed moves — the
 * player buying, the player selling, and the street trading with itself —
 * because a comps sheet with only some of the trades in it is worse than none.
 */
export declare function recordComp(s: GameState, parcels: ParcelTable, rec: ParcelRecord, price: number, buyer: string, seller: string, distress?: boolean, condition?: Condition, offMarket?: boolean, 
/** the plan a firm bought it for (rivals.ts rivalBuys): a price for another use is no cap print (propmarket.ts printTrade) */
plan?: PlanKind): void;
/**
 * What the market has actually been paying for a class, over a window of
 * months. Returns null when there are too few prints to say anything — which
 * is itself the answer, and far more honest than averaging two trades and
 * calling it a market.
 */
export declare function compStats(s: GameState, cls: string, months?: number): {
    n: number;
    medCap: number;
    medPsf: number;
    volume: number;
    distressShare: number;
} | null;
/**
 * THE BUILDING SALES MARKET OVER TWELVE MONTHS: trades, dollar volume, the
 * median price per foot and its change on the twelve months before, and the
 * share sold by a receiver. Read from `salesTape`, which is kept by age, so
 * the count is the market's and never the comps sheet's 240-print cap.
 * `since` is the first month the tape covers (a save older than the tape
 * starts it the month it loaded); a window that starts after month−12 is
 * reported as partial by the caller.
 */
export declare function salesYear(s: GameState, k?: string): {
    n: number;
    vol: number;
    medPsf: number;
    medPsfPrev: number | null;
    distShare: number;
    since: number;
};
/**
 * Who has been buying and who has been selling, over a window.
 *
 * NAMED PARTICIPANTS ONLY. Half the counterparties in the ledger are
 * placeholders — "a private owner", "a listed seller", "a distressed buyer" —
 * and aggregating them produced a row for the anonymous public reading
 * "getting out, ask why before you buy what they are selling", which is
 * nonsense dressed as insight. A read on a firm is only worth having when
 * there is a firm to read.
 */
export declare function compFlows(s: GameState, months?: number): {
    net: number;
    bought: number;
    sold: number;
    boughtN: number;
    soldN: number;
    name: string;
}[];
/**
 * WHAT YOUR RENT ROLL DOES FOR A LIVING, across the whole book.
 *
 * The single most important number a landlord can know about themselves and
 * the game had no way to compute it. Concentration is not a per-building
 * property: you can own twelve diversified buildings and still be sixty per
 * cent finance, and when finance turns you find that out all at once.
 */
export declare function portfolioIndustries(s: GameState): {
    rows: {
        share: number;
        stress: number;
        mom: number;
        phase: "boom" | "steady" | "bust";
        income: number;
        sf: number;
        tenants: number;
        sector: Sector;
    }[];
    total: number;
    top: {
        share: number;
        stress: number;
        mom: number;
        phase: "boom" | "steady" | "bust";
        income: number;
        sf: number;
        tenants: number;
        sector: Sector;
    };
    atRisk: number;
};
export declare function tickLandComps(s: GameState, parcels: Record<string, ParcelRecord>): void;
/** A land print's price restated to market terms: a forced sale by the tape's conditions-of-sale gap (landForcedRead), anything else as it closed. */
export declare function landEvidenceAdj(c: Pick<Comp, "forced" | "distress">, e: {
    landForced?: {
        adj: number;
    };
}): number;
/**
 * HOW MUCH A LAND PRINT IS WORTH AS EVIDENCE — the one rule for the comps desk
 * (tickLandComps, what value.ts reconciles with the residual) and the land
 * index's tape (propmarket.ts printLandTrade), so the two read land off the
 * same prints at the same weights.
 *
 *   - A distress sale is the price of the compulsion, not of the land
 *     (USPAP market value: neither party under compulsion). Weight 0.
 *   - An off-market deed is a real price nobody tested: most of its weight
 *     when it paid over the appraisal (an assembler's premium leaks), a third
 *     when under (a favour, an estate). [K: stated weights, as before]
 *   - A sale against a deadline (`forced`): the weight the tape measures for
 *     it (landForcedRead), 0 until it can; its price is restated
 *     (landEvidenceAdj).
 *   - Anything else, marketed and closed: 1.
 */
export declare function landEvidenceWeight(c: Pick<Comp, "distress" | "offMarket" | "psf" | "mark" | "forced">, e: {
    landForced?: {
        w: number;
    };
}): number;
