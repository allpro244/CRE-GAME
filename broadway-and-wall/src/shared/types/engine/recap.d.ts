/**
 * REFINANCE YOUR PARTNERS OUT AND KEEP THE BUILDING — the recap buyout
 * (CAPITAL_RAISING_PLAN.md §4.5).
 *
 * A common real exit: at stabilisation the sponsor buys its investors out at
 * what they would have been paid on a sale, and keeps 100% of the building.
 * The promote it earned becomes ownership rather than cash.
 *
 * THE PRICE IS WHAT A SALE WOULD HAVE PAID THEM. The deal's waterfall is run
 * on a hypothetical sale at an independent appraisal (the deed's mark), with
 * no selling costs because nobody pays a broker: investors take their
 * capital, their pref and their tiers exactly as if it had sold. Below
 * Proven they also ask a fairness premium (2–5% by band; shape parameter)
 * for selling to the person who knows the building best. Control changing
 * hands (the investors held more than half the capital) pays transfer tax on
 * the share transferred.
 *
 * FUNDED FROM CASH AND THE LINE. A refinance is the sponsor's to run first
 * (its proceeds go through the waterfall like any other) or after, as the
 * sole owner; the buyout itself is a cheque.
 *
 * AFTER: the investors count it as a realised exit (reputation.ts); the
 * purchased share's basis steps up to the price; and if the building is sold
 * within 24 months for more than 15% above the buyout appraisal, investors
 * read it as having been bought out cheap (−10, reputation.ts) — in life, the
 * lawsuit.
 */
import type { ParcelTable } from "@/data/types";
import type { GameState } from "./types";
import { type Band } from "./reputation";
/** The fairness premium investors ask a sponsor who buys them out, by band (§4.5: 2–5% below Proven). Shape parameter. */
export declare const RECAP_PREMIUM: Record<Band, number>;
/** A deal is a recap candidate once its building has stabilised: a year after delivery (or two after formation, for a deed with no delivery). */
export declare const RECAP_SEASON_M = 12;
export interface RecapQuote {
    ok: boolean;
    why?: string;
    appraisal: number;
    equity: number;
    investorsTake: number;
    premium: number;
    transferTax: number;
    price: number;
    total: number;
}
export declare function recapQuote(s: GameState, parcels: ParcelTable, bbl: string): RecapQuote;
export declare function recapBuyout(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
