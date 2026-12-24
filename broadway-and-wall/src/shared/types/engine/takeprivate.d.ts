import type { ParcelTable } from "@/data/types";
import type { GameState } from "./types";
import { type CapitalSource } from "./firmMind";
/** "Pell Street Holdings'" — not "Holdings's". */
export declare const poss: (name: string) => string;
export type TakePrivateSituation = "distressed" | "strained" | "healthy";
export interface TakePrivateDeed {
    bbl: string;
    address: string;
    cls: string;
    sf: number;
    land: boolean;
    /** As the deed conveys it — `conveyedValue`, the same number the tape's asks use. */
    value: number;
    noi: number;
    occ: number;
    deposits: number;
}
export interface TakePrivateQuote {
    firmId: string;
    name: string;
    /** Its kind of money (the mind's capital source). */
    capital: CapitalSource;
    available: boolean;
    /** Why the board will not take the call, or why it cannot be done. */
    why?: string;
    situation: TakePrivateSituation;
    situationWhy: string;
    deeds: TakePrivateDeed[];
    gross: number;
    /** What the street table marks their book at — their own portfolio occupancy, not the deeds' rolls. */
    bookMark: number;
    debt: number;
    cash: number;
    propertyEquity: number;
    nav: number;
    /**
     * What the equity is worth to its owners to keep: Σ over the deeds of the
     * least each would sell for on the firm's own terms (sellerTerms reserve,
     * from its situation), less the debt, plus the cash.
     */
    keep: number;
    /**
     * The premium the ask implies over property equity (cash at par) — a
     * measure, not an input. Reported against Goodwin's REIT M&A reviews
     * (public-target premiums 2012-2017: median 13.3%, mean 16.4%), never
     * targeted (test/take-private.mjs prints the distribution).
     */
    premium: number;
    /** How the board got to its number. */
    askWhy: string[];
    /** What the board asks for the equity — and the least it takes: max(NAV, keep). */
    ask: number;
    noi: number;
    deposits: number;
}
/**
 * WHAT THE FIRM IS WORTH AND WHAT ITS BOARD WANTS FOR IT. Pure: reads the
 * state, draws nothing, writes nothing.
 */
export declare function takePrivateQuote(s: GameState, parcels: ParcelTable, firmId: string): TakePrivateQuote | null;
/** One deed's share of the closing, at a struck price. */
export interface TakePrivateLeg {
    bbl: string;
    address: string;
    /** Allocated real-estate price — basis, and what the closing is run at. */
    price: number;
    transferTax: number;
    product: string;
    principal: number;
    /** The cheque at this deed's closing table (price + 2% − loan + fees). */
    equity: number;
}
export interface TakePrivateTerms {
    price: number;
    /** Premium the struck price implies over property equity. */
    premium: number;
    realEstatePrice: number;
    closingCosts: number;
    transferTax: number;
    loans: number;
    deposits: number;
    /** Cash and line the closing draws, the tenants' deposits that come with the buildings counted in. Short, what it would take with its loans. */
    need: number;
    purse: number;
    short: number;
    /** Why no closing is possible at any price: a deed that cannot be conveyed. */
    blocked?: string;
    legs: TakePrivateLeg[];
}
/**
 * WHAT A GIVEN PRICE COSTS YOU, deed by deed. `price` is for the equity; the
 * real estate is then `price − cash + debt` (the cash comes across, the paper
 * is paid off), allocated across the deeds by value. Computed by running the
 * closing on a copy — see `runClose` for why nothing cheaper is honest.
 */
export declare function takePrivateTerms(s: GameState, parcels: ParcelTable, q: TakePrivateQuote, price: number, financing: "cash" | "debt"): TakePrivateTerms;
/**
 * MAKE THE OFFER. At or over the ask the board takes the ask. Under it, the
 * board says no and will not take the call for a year — two if the number was
 * an insult. The ask IS its floor: it is built from the least each building
 * would sell for and the NAV, so there is nothing under it the board would
 * rather have than its alternative (the hashed two-to-six-point slack it used
 * to keep under the ask is gone).
 * The money is checked BEFORE the board is asked, as `buyListing` does: an
 * offer you could not fund is not an offer.
 */
export declare function offerTakePrivate(s: GameState, parcels: ParcelTable, firmId: string, price: number, financing: "cash" | "debt"): {
    s: GameState;
    err?: string;
    msg?: string;
    refused?: boolean;
};
/**
 * THE BOARD RINGS YOU. A firm that is struggling
 * retains a banker, and the banker calls the buyers who could close. Once a
 * year at most is checked (July), no more than one conversation every three
 * years, and only the firms whose situation is a reason to sell. The call
 * comes to you only when the equity cheque on ordinary acquisition leverage
 * (about 60% loans, the typical term desk) plus costs is inside what you could
 * raise today — a banker does not waste a board's time on a buyer who cannot
 * close. Gated by a hash, not the RNG, so an unplayed city is untouched.
 */
export declare function tickTakePrivateApproach(s: GameState, parcels: ParcelTable): void;
export declare function tickRivalTakeovers(s: GameState, parcels: ParcelTable): void;
