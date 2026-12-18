import { PRIVATE_CASH_RESERVE } from "@/shared/privateCredit";
export { PRIVATE_CASH_RESERVE };
import type { ParcelTable } from "@/data/types";
import type { GameState, Note, Rival } from "./types";
/** Outstanding private-originated face ≤ this share of net worth. */
export declare const PRIVATE_BOOK_NW = 0.35;
/** Purchased + originated credit claims ≤ this share of NW (Phase C rail). */
export declare const CREDIT_BOOK_NW = 0.5;
/** Originated face to one rival ≤ this share of NW. */
export declare const PRIVATE_OBLIGOR_NW = 0.15;
/** Face you have already written that is still on the book. */
export declare function privateBookFace(s: GameState): number;
/**
 * HOW MUCH MORE FACE YOU CAN WRITE. Cash sleeve + NW rail. Unlevered — the
 * LOC is for buildings, not for warehousing other people's mortgages.
 */
export declare function privateSleeveCapacity(s: GameState, parcels: ParcelTable): number;
/** Purchased notes at basis + originated face — the whole credit sleeve. */
export declare function creditBookFace(s: GameState): number;
/** How much more credit face/basis you can still put on. */
export declare function creditBookRoom(s: GameState, parcels: ParcelTable): number;
/** Originated face already out to one rival. */
export declare function privateObligorFace(s: GameState, rivalId: string): number;
/**
 * Drop or transfer the cityLoans row in your name.
 * Payoff / deed → delete. Sale of the note → rename the lender; the obligor's
 * debt stays — you transferred the claim, you did not forgive it.
 */
export declare function releasePrivateStreetRecord(s: GameState, n: Note, newLender?: string): void;
/** Extinguish the claim — rival debt down and street record cleared. */
export declare function clearPrivateOrigination(s: GameState, n: Note): void;
/** Spawn / expire private asks. */
export declare function tickPrivateCredit(s: GameState, parcels: ParcelTable): void;
/**
 * FUND THE ASK. Cash out, points in, rival gets the advance, you hold a Note.
 */
export declare function fundPrivateAsk(s: GameState, parcels: ParcelTable, id: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
export declare function declinePrivateAsk(s: GameState, id: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * THE RATE A FIRM WOULD LEND AT (step 10.16): the lowest coupon that earns it
 * its own required return on its own basis. A firm whose mandate buys debt
 * (box.plans has buy_debt) holds a bridge as it holds anything, with back
 * leverage at its target (ltvTarget) on its own line (lineRatePct): its
 * equity earns (rate − L·line)/(1 − L), and it wants index + premiumPp, so
 * rate = (index + premiumPp)(1 − L) + L·line [D]. An unlevered firm (L = 0)
 * would need its premium on the coupon itself. Never under the hard-money
 * floor (privateBase + PRIVATE_PREMIUM[0], the band's [S~] floor): no private
 * desk quotes under the band. Null when its mandate does not lend.
 */
export declare function rivalLendRatePct(s: GameState, r: Rival): number | null;
/**
 * How long the private market leaves a building alone after a quote on it
 * lapses or is declined. A shape choice (a year — one budgeting cycle for a
 * lender's pipeline), not calibrated to a measured outcome.
 */
export declare const PRIVATE_QUOTE_COOL_M = 12;
/** Spawn / expire private borrow quotes to the player. */
export declare function tickPrivateBorrow(s: GameState, parcels: ParcelTable): void;
/**
 * TAKE THE PRIVATE BRIDGE. Same conserve shape as refinance: pay off the old
 * lien, book net draw, put Cordage-shaped paper on the deed with the rival as
 * holder. Their cash funds the advance.
 */
export declare function acceptPrivateBorrowQuote(s: GameState, parcels: ParcelTable, id: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
export declare function declinePrivateBorrowQuote(s: GameState, id: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
