/**
 * DEAL-BY-DEAL SYNDICATION — outside equity in one job (CAPITAL_RAISING_PLAN.md
 * §4). This is how a small developer actually builds something bigger than
 * its own balance sheet: it puts in what it has, and people who know it put
 * in the rest of the equity on a pref-and-promote deal.
 *
 * WHAT IS BUILT HERE (the first slice of §0.5 step 4):
 *   - a syndication is formed when ground is broken (startDevelopment's
 *     `syndicate` option), on a deed the sponsor owns outright;
 *   - the money is FRIENDS AND FAMILY only, on the terms the plan gives an
 *     Unknown sponsor (§3.4): at most $1 of outside equity per $1 of the
 *     sponsor's own, a 12% pref, a 10% promote only above a 15% IRR, and the
 *     sponsor guarantees completion — overruns past the investors'
 *     commitment are the sponsor's alone;
 *   - the network is finite (`ffNetwork`), shrinks when its money is lost and
 *     grows by what it earned when it is paid back.
 * NOT YET: the reputation score and the bands above Unknown, the investor
 * market and raise times, fees, the capital-source picker beyond the build
 * desk, recaps. Each is its own step in §0.5.
 *
 * HOW THE MONEY MOVES. The deed stays on the sponsor's books and every cheque
 * still moves through `s.cash`, so nothing else in the engine changes. Every
 * owner-side flow booked to the deed nets into `pending` (types.ts logBooks);
 * once a month (and at formation) the net settles with the investors through
 * the waterfall (waterfall.ts): a surplus is a distribution, a shortfall a
 * capital call. Netting first is what stops a sponsor taking promote on
 * gross rent while sharing costs pro rata. The record lives in
 * `s.syndications`, off the holding, so the last settlement after ANY exit —
 * a sale, a foreclosure, an auction — is the same code.
 *
 * The settlement books `lpCalled` / `lpDistributed` WITHOUT the deed: the
 * deed's own equity ledger stays the whole deal's (the gross deal IRR on its
 * exit record), and the investors' net IRR is written when the deal closes
 * (`synClosed`), which is the record investors read.
 */
import type { ParcelTable } from "@/data/types";
import type { GameState, Syndication } from "./types";
import { type InvestorSource } from "./investors";
/** The investors a first-time sponsor can call. */
export declare const FF_INVESTOR = "Friends and family";
/**
 * Terms for an Unknown sponsor (CAPITAL_RAISING_PLAN.md §3.4, the band table):
 * a 12% pref, nothing extra until the investors clear a 15% IRR, 10% of what
 * is above it. Starting design values from the plan, cited there against
 * small-sponsor syndication practice; not tuned.
 */
export declare const FF_TERMS: {
    readonly hurdles: readonly [0.12, 0.15];
    readonly promotes: readonly [0, 0.1];
};
/** At most $1 of outside equity per $1 of the sponsor's own (§3.4, Unknown). */
export declare const FF_MAX_OUTSIDE_PER_OWN = 1;
/**
 * THE FRIENDS-AND-FAMILY NETWORK. A shape parameter (§3.4: "sized at the start
 * of the game"): people who know a founder tend to have money on the
 * founder's own scale, so it opens at the founder's opening bankroll. It is
 * not refilled by the clock — only by paying it back with a profit (the money
 * it made comes back to be reinvested), and it shrinks by 70% of what it
 * loses (§3.4: 70% of friends and family who lose money leave for good).
 */
export declare function ffNetwork(s: GameState): {
    cap: number;
};
/** What the network has not already committed to the sponsor's live deals. */
export declare function ffAvailable(s: GameState): number;
/** Everything the player could raise today: the network, and every investor pool the band opens. */
export declare function outsideCapacity(s: GameState): number;
/**
 * Split an outside commitment across the sources that can carry it: the
 * network first (people who know you write first), then each open pool in
 * the band's order. For the engine's instant path; a launched raise records
 * who actually circled (raise.ts).
 */
export declare function allocateSources(s: GameState, amount: number): Partial<Record<InvestorSource, number>>;
/**
 * The most outside equity this job can take. `cashNeed` is the whole cash the
 * job needs from its owners (equity, change-order margin and any land loan
 * repaid at close); `landEquity` is what the sponsor contributes in kind.
 * Bound by the network, by the $1-per-$1 rule on the sponsor's whole capital
 * (land plus its own cash), and by the cash need itself.
 */
export declare function maxOutside(s: GameState, cashNeed: number, landEquity: number): number;
/** Why this deed cannot be syndicated, or null. */
export declare function syndicateBar(s: GameState, bbl: string): string | null;
/**
 * FORM THE DEAL. Mutates `s`. The sponsor contributes the deed at its equity
 * (`landEquity`, at the mark less any land loan the job repays) as capital;
 * the investors commit `lpCommit` of cash, called pro rata (`lpShare` of
 * every call) alongside the sponsor's own.
 */
export declare function formSyndication(s: GameState, bbl: string, lpCommit: number, cashNeed: number, landEquity: number, sources?: Partial<Record<InvestorSource, number>>): Syndication;
/**
 * A FEE THE DEAL PAYS ITS SPONSOR (§4.1). No cash moves when it is charged:
 * the deal owes it (a cost booked to the deed, so it nets into the month's
 * settlement and the investors fund their share in the call), and the
 * sponsor earns it (fee income, taxed as the firm's own). What the
 * investors actually pay is their share of it, through the waterfall.
 * Mutates `s`.
 */
export declare function chargeDealFee(s: GameState, w: Syndication, fee: number): void;
/**
 * The development fee on a month's construction spend (dev.ts calls it with
 * the month's build cost). Market: 3–5% of hard and soft cost, paid over
 * construction (§4.1); the rate is the band's, signed into the deal.
 */
export declare function chargeDevFee(s: GameState, bbl: string, spend: number): void;
/**
 * THE MONTH'S SETTLEMENT for every live deal. Mutates `s`. `accrue` grows the
 * hurdle balances a month (the month tick); formation settles without it.
 * A deal whose deed has left the book closes after its last settlement.
 */
export declare function settleSyndications(s: GameState, parcels: ParcelTable, accrue?: boolean, only?: string): void;
/** One syndicated deed as its sponsor reads it — the property page and the books. */
export interface SyndicateView {
    investor: string;
    formedM: number;
    lpCommit: number;
    lpCalled: number;
    lpDist: number;
    /** Their share of each call while their commitment lasts. */
    lpShare: number;
    /** Their share of the capital in (the pro-rata share below the promote). */
    capShare: number;
    /** What they are still owed before the sponsor earns any promote: capital plus pref. */
    owedAtPref: number;
    /** …and to reach the hurdle where the promote starts. */
    owedAtHurdle: number;
    pref: number;
    hurdle: number;
    promote: number;
    /** The deal's equity at the mark (work in progress at money sunk), and the waterfall's split of it. */
    equity: number;
    yours: number;
    theirs: number;
    /** Flags the quarterly investor reports have raised (reviewSyndications). */
    flags: string[];
}
export declare function syndicateView(s: GameState, parcels: ParcelTable, bbl: string): SyndicateView | null;
/**
 * THE QUARTERLY INVESTOR REPORT (§3.4, "warning signs before the end").
 * Investors do not wait for the exit: each live deal is read against what it
 * was pitched, and each of these raises a flag — provisional evidence of −3
 * each, at most −10 a deal, replaced by the real result at the end
 * (reputation.ts):
 *   - delivery more than six months behind the pitched date;
 *   - cash in more than 10% over the job's pitched cash need (an overrun the
 *     guarantee had to fund);
 *   - two years after delivery, NOI under 85% of the pitched stabilised NOI
 *     (lease-up a year or more behind the plan's twelve months);
 *   - two years after delivery, nothing distributed for a year.
 * Thresholds from the plan; the last stands in for "below the pitched
 * distribution schedule", which a deal-by-deal raise does not pitch. Mutates `s`.
 */
export declare function reviewSyndications(s: GameState, parcels: ParcelTable): void;
/** Wind a deal up: record what it paid its investors, settle the network, drop the record. `recap` marks a buyout (recap.ts). */
export declare function closeSyndication(s: GameState, parcels: ParcelTable, w: Syndication, recap?: boolean): void;
