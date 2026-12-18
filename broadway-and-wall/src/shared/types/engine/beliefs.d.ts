import type { ParcelRecord } from "@/data/types";
import type { BuiltClass, ClassBelief, GameState } from "./types";
/** Months a commercial survey lags the market [S~ 2-4 quarters; see the head]. */
export declare const SURVEY_LAG_M = 6;
/** The memory's weight on a new quarter, 1 - 0.5^(1/MEMORY_HALF_Q) ≈ 0.159 (forecastRecord.ts scores forecasts with it too). */
export declare const BELIEF_ALPHA: number;
/** beliefs.ts's constants under one name, read by tools/rs-tables.mjs. */
export declare const BELIEFS_K: {
    SURVEY_LAG_M: number;
    FLATS_LAG_M: number;
    SEEN_Q: number;
    G_RANGE: number;
    BELIEF_ALPHA: number;
};
export declare const lagOf: (k: BuiltClass) => 6 | 2;
/**
 * HOW FAR APART INFORMED VALUATIONS OF ONE BUILDING SIT: a standard deviation
 * of about 6% of value. [S~] Valuation-variance studies put independent
 * valuations of the same property at a standard deviation of roughly 5-10%
 * (Crosby, Lavers & Murdoch 1998, "Property valuation variation and the
 * 'margin of error' in the UK", J. Property Research 15(4); IPF/MSCI
 * valuation-and-sale-price reports, a mean absolute gap of 6-9% between the
 * last valuation and the price); 6% is the low half, since a committee with
 * its broker's comps is a valuer that did its diligence. The one number the
 * bidders' errors (`misreadShare`), their shading (SHADE) and an owner's room
 * over its own floor (actions.ts OWNER_ROOM) are all read from.
 */
export declare const VALUATION_SD = 0.06;
/** An owner's room over its own floor (see actions.ts). Defined here, beside
 * the error it is read from, because the worker bundles' import cycle runs
 * actions.ts before this module could be read from it. */
export declare const OWNER_ROOM: number;
/** The house shop a firm works with: stable for its life, no RNG. */
export declare function shopOf(s: GameState, id: string): string;
export declare function shopName(s: GameState, shop: string): string;
/**
 * ONCE A QUARTER every living firm, and the anonymous trade ("street"),
 * revises what it believes. Called from the month, before anyone builds or bids.
 */
export declare function tickBeliefs(s: GameState, parcels: Record<string, ParcelRecord>): void;
/** What this firm (or, with null, the anonymous trade) believes of a class. */
export declare function beliefOf(s: GameState, r: {
    id: string;
} | null | undefined, k: BuiltClass): ClassBelief;
/**
 * WHERE A CLASS'S CAP SITS IN ITS OWN CYCLE, as the published survey shows it
 * (2026-12-05). Cap rates forecast returns: a high cap is followed by higher
 * returns and a low one by lower, because the cap mean-reverts (Plazzi,
 * Torous & Valkanov 2010, RFS 23(9); Chervachidze, Costello & Wheaton 2009
 * on the compression and its reversal) [S]. Real-estate vintages bought at
 * the troughs earned the most (Cambridge Associates by vintage) [S~]. An
 * underwriter who prices the exit at today's cap buys every cycle at
 * whatever the market pays, so it reads the cap it will sell at from the
 * survey's own record instead: the ten years it remembers (SEEN_Q quarters,
 * the survey's lag behind, as `seen`), their mean in logs, and how much of a
 * quarter's gap from that mean survives to the next — the AR(1) coefficient
 * of the log cap on its own lag, least squares on that record, held in
 * [0, 1] (a record that does not revert is read as a walk: no pull) [M]. Not
 * a peek: the survey is published, and the same for every firm; the firm's
 * own cap read (its broker's) is what it reverts. Null until the record has
 * twelve quarters, as `dev`. Pure; memoised on the record's newest point.
 */
export interface CapCycle {
    meanLn: number;
    rho: number;
}
export declare function capCycle(s: GameState, k: BuiltClass): CapCycle | null;
/**
 * THE SHARE OF TODAY'S CAP GAP THAT HAS CLOSED BY AN EXIT `years` AWAY, and
 * the gap: the log of the cap the firm expects to sell at over the cap it
 * reads today is (1 - rho^(4·years)) x (meanLn - ln capNow) [M: the AR(1)'s
 * expected path]. 0 with no record. Pure.
 */
export declare function capReversionLn(s: GameState, k: BuiltClass, capNow: number, years: number): number;
/** The rent signals a firm reads (the shape rivals.ts rentSignals had): its expected growth and its level against its memory. */
export declare function beliefSignals(s: GameState, r: {
    id: string;
} | null | undefined): Record<BuiltClass, {
    g: number;
    dev: number;
}>;
/**
 * Months the listing shop markets a building to its own buyers before the
 * offering memorandum goes to the whole street. Investment-sales brokers
 * "pre-market" to their own client list for a few weeks ahead of the wide
 * launch [S~: 2-6 weeks in capital-markets practice; one month].
 */
export declare const PREMARKET_M = 1;
/**
 * WHO HEARS OF A LISTING. The shop that has the seller's ear (broker.ts
 * brokerIdFor) brings its own clients first; everyone else hears when the
 * memorandum goes wide, PREMARKET_M later. A round with no listing date (a
 * forced-sale estimate, a lender's quick look) is open to all.
 */
export declare function hearsOfListing(s: GameState, r: {
    id: string;
}, li: {
    bbl: string;
    listedM?: number;
}): boolean;
/**
 * THE BELIEF BEHIND A DECISION, on the cause ledger, once per firm, class and
 * quarter: "Ridgeway underwrote 4.0% rent growth: 9 leases through Marsh
 * Reade and a survey six months old". Returns the event id to cite.
 */
export declare function whyBelief(s: GameState, r: {
    id: string;
    name?: string;
} | null | undefined, k: BuiltClass): number;
