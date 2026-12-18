/**
 * THE DEAL WATERFALL — how one syndicated deal's cash splits between its
 * investors (the LPs) and the sponsor (the GP). CAPITAL_RAISING_PLAN.md §4.
 *
 * The method is the hurdle-account ("accretion") waterfall that real
 * operating agreements write: every hurdle is a balance the LPs are owed,
 * grown monthly at that hurdle's rate on what they put in and cut by what they
 * have been paid. A distribution walks the tiers in order:
 *
 *   1. the PREF, pari passu: every partner, GP co-invest included, is paid
 *      pro rata to its own pref balance (capital plus the pref on it) until
 *      all are whole;
 *   2. each promote tier: the LPs take their capital share of
 *      (1 − that tier's promote), the GP the rest, until the LPs' balance at
 *      the next hurdle is paid down to zero;
 *   3. above the last hurdle, the same split at the top promote.
 *
 * Because the balances carry the LPs' IRR position, the same function serves a
 * monthly operating distribution, a refinance, a sale and a hypothetical
 * liquidation (net worth), and the promote is earned only on returns already
 * delivered. A sponsor cannot take promote on gross revenue while sharing
 * costs pro rata — the caller nets a period's flows before calling (see
 * `syndicate.ts`), which is the money pump this order of operations closes.
 *
 * PURE. No imports beyond types; the ownership layer (`vehicles.ts`) reads it,
 * and that module must stay light (see its header).
 */
import type { Syndication } from "./types";
/** Grow every hurdle balance one month at its own rate. Mutates `w`. */
export declare function accrueMonth(w: Syndication): void;
/** Capital in from each side. Mutates `w`. */
export declare function contribute(w: Syndication, lp: number, gp: number): void;
/** The LPs' share of capital contributed (the pro-rata share below the promote). */
export declare function lpCapShare(w: Syndication): number;
/**
 * Split `amount` (≥ 0) through the tiers. Mutates the balances in `w`; the
 * caller decides whether that is a real distribution or a what-if on a copy.
 * Returns whole dollars that sum to `amount`.
 */
export declare function distribute(w: Syndication, amount: number): {
    lp: number;
    gp: number;
};
/** A copy safe to run a what-if on. */
export declare function cloneWaterfall(w: Syndication): Syndication;
/**
 * SETTLE THE PERIOD. `w.pending` is the net of every owner-side flow booked to
 * the deed since the last settlement. A surplus is distributed through the
 * waterfall; a shortfall is a capital call — the investors fund their
 * `lpShare` of it until their commitment is used up, and the sponsor funds the
 * rest, which is the completion guarantee every first-time sponsor signs.
 * Once the deed has left the book (`held` false) nobody calls the investors
 * for more: what is left to pay is the guarantor's.
 *
 * Mutates `w`. Returns the cash that moves to the sponsor's account (+, the
 * investors' call) or out of it (−, their distribution), and the parts.
 */
export declare function settlePeriod(w: Syndication, month: number, held: boolean): {
    cash: number;
    lp: number;
    gp: number;
};
/**
 * WHAT THE SPONSOR'S POSITION IN THE DEAL IS WORTH TODAY, given `equity`, the
 * deed's equity at its mark (work in progress included). Settles the open
 * period on a copy (the sponsor's account holds the investors' share of a
 * surplus, or is owed their share of a shortfall), then liquidates the deal
 * at `equity` through the waterfall. Underwater, the investors' claim is
 * nothing and the deficit is the sponsor's, who holds the deed and its debt.
 *
 * Net worth adds this instead of the deed's equity: the sponsor's cash already
 * includes whatever the open period moved through it.
 */
export declare function sponsorPosition(w: Syndication, equity: number, month: number, held: boolean): number;
/**
 * WHAT THE INVESTORS TAKE OF AN EXIT: `toOwners` reaching the deal's side of a
 * closing table, settled through the waterfall with whatever else is open
 * this period. Display only — the closing pays the sponsor's account and the
 * month's settlement pays the investors (syndicate.ts).
 */
export declare function investorsTakeOfExit(w: Syndication, toOwners: number, month: number): number;
/**
 * WHAT A PROJECTION PROMISES THE INVESTORS. A deal pitched at a project IRR
 * pays its investors less than that once the sponsor's promote comes out, so
 * judging their realised IRR against the project's number would call a deal
 * delivered exactly on plan a miss. This runs the projection — one equity
 * cheque in, `(1 + projIrr)^years` out — through the same tiers `distribute`
 * pays: the pref in full, then each band above it net of that band's promote.
 * The investors' share of the equity cancels, so it is per dollar. Returns
 * their projected net IRR.
 */
export declare function lpNetIrr(projIrr: number, years: number, hurdles: number[], promotes: number[]): number;
/**
 * Monthly IRR of a [month, amount, month, amount, …] series, annualised; null
 * when it has no sign change or does not converge. Bisection: robust, and the
 * series are short.
 */
export declare function seriesIrr(cf: number[]): number | null;
