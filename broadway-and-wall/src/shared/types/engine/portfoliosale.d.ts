import type { GameState, PortfolioListing, Rival } from "./types";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { packageFinance } from "./rivals";
export { packageFinance };
/** What the individual buildings are worth, before the discount for buying them together: each at the value it has sold alone (yours at the year's appraisal, a firm's on its own book, a receiver's on its roll and condition). */
export declare function grossOf(s: GameState, parcels: ParcelTable, bbls: string[]): number;
/** The debt riding on the player's own buildings in a package — it has to be paid off at close. */
export declare function playerDebtOn(s: GameState, bbls: string[]): number;
/**
 * WHAT A BUYER UNDERWRITES WHEN THEY OPEN A STREET / REO BOOK.
 *
 * The Marketplace card used to show ask, gross and a discount — three price
 * numbers and nothing about the income. A package is a going-in yield decision
 * against a cash cheque; without occupancy and NOI the discount is scenery.
 *
 * REO books use the same worn + borrower-occ basis the foreclosure auction
 * sheet already shows (`collateralAsIs` / `capRateFor(worn)`). Fund wind-downs
 * and player packages use `inPlace` — disclosed roll when one exists, market
 * model otherwise — so the card cannot invent a happier rent roll than the
 * engine will hand you at close.
 */
export type StreetBookAsset = {
    bbl: string;
    address: string;
    cls: string;
    sf: number;
    floors: number;
    yearBuilt: number;
    val: number;
    askShare: number;
    noi: number;
    occ: number;
    land: boolean;
    disclosed: boolean;
};
export type StreetBookStats = {
    totSf: number;
    leasedSf: number;
    /** SF-weighted occupancy across operated buildings; null if the book is all land. */
    occ: number | null;
    noi: number;
    yieldOnAsk: number | null;
    yieldOnGross: number | null;
    askPsf: number | null;
    byClass: {
        cls: string;
        n: number;
        sf: number;
        noi: number;
    }[];
    assets: StreetBookAsset[];
    /** Where the income reading came from — drives the hint on the card. */
    basis: "receiver" | "disclosed" | "market" | "mixed";
};
export declare function streetBookStats(s: GameState, parcels: ParcelTable, p: PortfolioListing): StreetBookStats;
export declare function listStreetPortfolio(s: GameState, parcels: ParcelTable, bbls: string[], askOverride?: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
export declare function withdrawPortfolio(s: GameState, id: string): GameState;
/**
 * WHAT A RECEIVER WILL TAKE FOR THE BOOK.
 *
 * A bank that just took the package wants it off the books. The single-asset
 * receiver desk already reserves at 88% of ask / loan basis; a book is the
 * same animal, only larger. A fund winding down is less desperate — 92%.
 * The floor is not published on the card.
 */
export declare function bookReservation(p: PortfolioListing): number;
/** The player buying somebody else's book, in one transaction. */
export declare function buyPortfolio(s: GameState, parcels: ParcelTable, id: string, price?: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * NAME A PRICE ON A STREET / REO BOOK.
 *
 * Take-it-or-leave-it at the posted ask is the wrong market for a lender that
 * just took the package — they would love it off the books. Same shape as
 * the single-asset receiver desk: at or above the ask they take the ask; at
 * or above the reservation they take your number; inside the talking range
 * they come back once; too low and they wait for the next quarterly cut.
 */
export declare function offerStreetBook(s: GameState, parcels: ParcelTable, id: string, price: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** Take the receiver's last number. */
export declare function acceptStreetBook(s: GameState, parcels: ParcelTable, id: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * A PACKAGE HAS TO SUIT THE BUYER, deed by deed (step 10.17c): every deed in
 * it must be one its mandate has a plan for (plans.ts boxAdmits), or it does
 * not bid for the lot — 1 if all pass, else 0. What the lot is worth to it is
 * firmLimit's job, not a fit score.
 */
export declare function packageFit(s: GameState, parcels: ParcelTable, r: Rival, recs: ParcelRecord[]): number;
/**
 * CAN THIS FIRM WRITE THE CHEQUE FOR THE WHOLE BOOK. The whole reason a
 * portfolio trades back from the sum of its parts is that this list is short:
 * the buyer needs the equity for the entire package at once, with a reserve
 * left over, and its leverage after the deal inside its own limit. The same
 * test for a street book (tickPortfolios) and for yours (portfolio.ts): every
 * portfolio buyer is a firm on the Players list, and when none passes there is
 * no bid.
 */
export declare function packageCanClose(s: GameState, parcels: ParcelTable, r: Rival, bbls: string[], price: number): boolean;
export declare function tickPortfolios(s: GameState, parcels: ParcelTable): void;
/**
 * A FUND'S LAST BUILDINGS AS ONE TICKET (step 6.11). Called by rivals.ts
 * windDown when four or more of a fund's deeds are left at the point the
 * fourth-last must go to market on forced terms: one closing instead of
 * four or more, each with its own diligence, inside the time the extension
 * has left. Four is the street's floor for a package (section 3b: two is a
 * pair of deals). The book clears at what the firms that can fund the whole
 * cheque bid (section 1), never under what clears the loans on it (each
 * deed's forced reserve, propmarket.ts sellerTerms). It runs to the fund's
 * hard end (`expiresM`).
 *
 * A SELLER LISTS A PACKAGE ONLY WHERE A BUYER CAN CLOSE IT (step 9.03): at
 * least one living firm (packageCanClose: its box admits every deed, its
 * equity covers the cheque at the ask, its leverage after stays under its
 * ceiling) or the player (cash plus the undrawn line covers the ask and the
 * closing costs, buyPortfolio's own test) [D: a seller's broker lists a book
 * as one ticket only when the buyer list for it is not empty]. One package
 * per seller. This replaces a cap of three non-player packages on the street
 * [K]. False when nobody can close it and the fund sells deed by deed.
 */
export declare function packageBuyers(s: GameState, parcels: ParcelTable, sellerId: string, bbls: string[], ask: number): number;
export declare function listWindDownPackage(s: GameState, parcels: ParcelTable, r: Rival, take: string[], expiresM: number, calledHome: boolean): boolean;
/**
 * A BANK TAKES A BORROWER'S WHOLE RELATIONSHIP INTO RECEIVERSHIP.
 *
 * Called when a lender ends up holding more than one building off the same
 * failed borrower. It does not want to be a landlord eleven times over, so the
 * book goes out as one ticket, a little under the market — and then it walks
 * its own price down, quarter after quarter, until somebody takes it. That is
 * the whole answer to "what happens when nobody bids".
 */
export declare function openReoPortfolio(s: GameState, parcels: ParcelTable, lender: string, bbls: string[], borrower?: string, basis?: number): void;
