import type { ParcelTable } from "@/data/types";
import type { GameState, Rival, StreetLoan } from "./types";
import type { Holder } from "./owners";
import type { DeedUpkeep } from "./ownership";
import { deskQuotes } from "./rivalDebt";
/** One month's debt service on a loan: interest, and principal once its interest-only period has run. */
export declare function streetDebtService(s: GameState, x: StreetLoan): {
    interest: number;
    amort: number;
};
/** The room a desk has for one more loan to this holder: the lesser of its single-name and capital limits. */
export declare function roomOf(s: GameState, lender: string, holderId: string, replacing?: number, held?: Map<string, number>): number;
export declare function deskHasRoom(s: GameState, lender: string, holderId: string, amount: number, extra: Map<string, number>, replacing?: number, held?: Map<string, number>): boolean;
type Deed = {
    bbl: string;
    h: Holder;
    v: number;
    noi: number;
    dirt: boolean;
    klass: string;
    condition?: string;
    up?: DeedUpkeep;
};
/** Write a loan at the best quote this building can get today. Null if no desk will lend on it. */
export declare function writeLoan(s: GameState, d: Deed, amount: number, into: number, pick?: (q: ReturnType<typeof deskQuotes>[number]) => boolean, strict?: boolean): StreetLoan | null;
/**
 * THE NOTE A PRIVATE DEED CARRIES ON THE FIRST DAY (step 8 8.22, design D22),
 * derived from the holder's own leverage and the deed's history [D]:
 *  - ON ITS BASIS MONTH (holderLife.ts holderBasisMonth) the holder financed
 *    it as a buyer on this street does: min(ltvTarget_h x V, the desk's
 *    principal) (buyerAdvance, 8.15);
 *  - THE PAPER ROLLED at each of the desk's terms since. At each roll the
 *    note was renewed at its balance, on the original schedule, or
 *    re-levered to the target when leverage paid for the table, the rule a
 *    holder renews under now (cashOutAtRenewal, 8.13: the building's yield
 *    and the growth its owner counts on beat the coupon, and the spread over
 *    the term covers what the new money costs), the firms' own rule. An
 *    estate in administration does not re-lever.
 *  - TODAY it is `into` months into the term it was last written on.
 * Clear when the purchase note has amortised away (held a schedule or more
 * without re-levering), or the target is nil. The town's history before the
 * game has no rate or value series, so each roll is read at today's quote
 * and today's value [K: the only series there is]. Null when clear. No RNG.
 */
export declare function openingNote(s: GameState, h: Holder, d: {
    bbl: string;
    v: number;
    noi: number;
    dirt: boolean;
    klass: string;
    condition?: string;
}): {
    amount: number;
    into: number;
} | null;
/**
 * The buyer's note: down the quotes from the cheapest, each desk writes
 * min(want, its own principal on the building) when it has the room for it
 * [D]. Null when no desk will.
 */
export declare function buyerLoan(s: GameState, d: Deed, want: number, extra: Map<string, number>): StreetLoan | null;
/**
 * A PRIVATE OWNER SELLS A DEED AT THE CLOSING (rivals.ts rivalBuys, the
 * player's purchase, a land developer's farm): the owner the register last
 * read on it is paid, and its note is paid off out of the price. Returns the
 * seller's account key for the buyer's leg — "x:owner" only for a deed that
 * reached the register since its last read and so has no holder on the
 * record yet (counted by test/money-audit.mjs).
 */
export declare function ownerSells(s: GameState, parcels: ParcelTable, bbl: string, price: number, buyer: string, lent?: {
    cp: string;
    amt: number;
}): string;
/**
 * HEIRS WHO KEEP THE BOOK AS A FIRM (step 8 8.10, holderEvents.ts) take it in
 * kind: no sale, no proceeds. Each deed's note goes with it — the firm
 * assumes it on the same desk, balance, coupon and maturity (a CityLoan row,
 * rivalDebt.ts) — and the holder's account goes to the firm as its cash. The
 * register's next read finds nothing to settle on these deeds.
 */
export declare function assumeStreetNotes(s: GameState, holderId: string, firm: Rival, bbls: string[]): number;
/** A deed sold to the private market: the register's new holder pays this price at the next read. */
export declare function noteRegisterBuy(s: GameState, bbl: string, price: number, from: string): void;
/**
 * THE QUARTERLY READ: who holds what, what it earns, and every change of
 * hands since the last one. The first call seeds the opening book.
 */
export declare function readHolders(s: GameState, parcels: ParcelTable): void;
/**
 * A HOLDER BORROWS AGAINST ITS BOOK FOR A DATED NEED (step 8 8.13): an
 * estate's tax and commission (the Graegin rung, design D9/D13), heirs' or
 * survivors' buyouts. Deed by deed, biggest first, it re-papers a building's
 * note at the cheapest desk that will write more and has the room for it, up
 * to `ltvCap` of the building's value, and only at a coupon under `maxRatePct`
 * (the holder's own required return: money dearer than what keeping the
 * building earns it is better raised by selling) [D]. The old note is paid
 * off from the new one; the increase and the table's cost (points, the
 * renewal fee: streetLoanCost) go through the holder's account. A note in
 * default or past its balloon is nobody's collateral. Returns what it raised,
 * net of the table, and the dearest coupon it paid.
 */
export declare function holderBorrow(s: GameState, parcels: ParcelTable, holderId: string, bbls: string[], want: number, maxRatePct: number, ltvCap: number): {
    raised: number;
    ratePct: number;
};
/**
 * THE MATURITY WINDOW (step 8 8.13, design D13). REFI_LEAD_M (12) months
 * before a balloon its owner works on the refinancing [S~: practitioners
 * plan a refinancing 12-18 months out]. Once per note term, the holder reads
 * its takeout at today's terms (the most any desk with room would write,
 * deskQuotes) against what it owes. A gap its account can fund by the
 * balloon (its cash now and what its book clears after debt service until
 * then) is an ordinary review of the deed — the review lists it iff the
 * street pays its floor. A gap it cannot fund leaves it the outcome of a
 * default: it sells ahead of the balloon ("duress", reason "maturity") rather
 * than hand the building to the court. Returns both sets; the note is marked
 * (leadM) so the window opens once a term.
 */
export declare function maturityReviews(s: GameState, parcels: ParcelTable): {
    review: Set<string>;
    duress: StreetLoan[];
};
/**
 * One month of the private owners' mortgages. Runs before the desks close
 * their books (tickLenders), so the statement counts this month's payments.
 */
/** Pay off the private owners' notes on lots folded into a site this month (see tickStreetLoans). */
export declare function retireFoldedLoans(s: GameState, parcels: ParcelTable): void;
export declare function tickStreetLoans(s: GameState, parcels: ParcelTable): void;
export {};
