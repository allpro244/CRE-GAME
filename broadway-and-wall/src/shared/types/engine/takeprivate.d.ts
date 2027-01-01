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
    /** A job on the lot, running or stopped: what is left to spend, the month it opens, what builders would pay for it as it stands. `value` counts the work at cost. */
    work?: { left: number; opensM: number; stopped: boolean; sells: number } | null;
}
export interface TakePrivateQuote {
    firmId: string;
    name: string;
    /** Its kind of money (the mind's capital source). */
    capital: CapitalSource;
    available: boolean;
    /** The month its board hears your offers under its asking price again, after it refused one. Its asking price it always takes. */
    coolM?: number | null;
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
     * The least the board takes: what its owners would have without this sale. Each deed kept, less its share of the
     * office, or sold by itself after costs; in arrears, sold one by one while there is time before the lender takes them, then at what buyers in town would pay today. Less the debt, plus the cash.
     * The page does not show it; a refusal names it.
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
    /** What the board asks for the equity: max(NAV, keep), a building already listed under its value counted at its listing. */
    ask: number;
    noi: number;
    deposits: number;
    /** What paying off its loans before their time costs whoever buys it. */
    prepay: number;
    /** The deeds sold one by one at their appraisals, less what selling costs, the debt and what paying it early costs, plus the cash. */
    apart: number;
    /** How many of the deeds are on the market by themselves, and what those are listed for. */
    listed: number;
    listedAsk: number;
    /** Parts past their life in its buildings, at what replacing them costs today. */
    partsDue: number;
}
/**
 * WHAT THE FIRM IS WORTH AND WHAT ITS BOARD WANTS FOR IT. Pure: reads the
 * state, draws nothing, writes nothing.
 */
export declare function takePrivateQuote(s: GameState, parcels: ParcelTable, firmId: string): TakePrivateQuote | null;
/**
 * WHAT THE PARTS WOULD FETCH: each building's best bid if you owned the firm and a broker called for offers on it today, one at
 * a time (a project: what builders would pay), and what that leaves after selling costs and the debt, plus the cash. `why`:
 * the closing cannot go through, so there is no figure. It runs the closing and a round of bids for each building: ask for one firm, not a list.
 */
export declare function takePrivateParts(s: GameState, parcels: ParcelTable, firmId: string): { bids: { bbl: string; bid: number }[]; net: number; why?: string } | null;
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
    /** What paying off the firm's own loans before their time costs. */
    prepay: number;
    deposits: number;
    /** Cash and line the closing draws, the tenants' deposits that come with the buildings counted in, and `toBuild`. Short, what it would take with its loans. */
    need: number;
    purse: number;
    short: number;
    /** The jobs under way that come with it, and the equity they ask of you as they are built, after new construction loans. You must have it at the closing; it is spent later. */
    jobs: number;
    toBuild: number;
    /** Once it has closed: your cash, your line's balance, and what the two still raise with the new buildings behind the line. */
    after?: { cash: number; line: number; left: number };
    /** Why no closing is possible: a deed that cannot be conveyed, or a price the firm's own cash covers. */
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
 * MAKE THE OFFER. At or over the ask the board takes the ask. Under it, a competitor that would pay more goes over you
 * (`GameState.takePrivate.bids`) and closes next month unless you go over that. With none, the board takes what leaves its owners better off
 * than no sale (`keep`), and refuses less: no call for a year, two if the number was an insult.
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
