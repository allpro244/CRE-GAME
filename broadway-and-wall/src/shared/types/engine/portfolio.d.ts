import type { ParcelTable } from "@/data/types";
import type { GameState, Rival, SaleInstructions } from "./types";
/** A fund behind its pace rings an owner unprompted once this far through the cycle to its LPs' next review, which it would lose at today's pace (deployRamp, rivals.ts) — past half the time to its deadline ([K]). */
export declare const RING_RAMP = 0.5;
/**
 * WHO WRITES PORTFOLIO CHEQUES IN THIS TOWN: the firms on the Players list
 * that could close this exact book at this price, out of their own cash with
 * their leverage inside their own limit (`packageCanClose`).
 *
 * This was a list of six desks that existed nowhere else in the game —
 * "Kestrel Core Fund", "Marchpane Institutional" — with a minimum ticket each
 * and no balance sheet. They bid on the player's book, won it, paid with money
 * that did not exist, and the buildings went into no one's portfolio. The
 * owner built the largest book in the city, offered it, and was bid on by a
 * name that was not on the players list. A buyer is now somebody you can
 * click on, and the cheque comes out of its account; when nobody on the street
 * is big enough, there is no bid.
 */
export declare function portfolioBuyers(s: GameState, parcels: ParcelTable, bbls: string[], price: number): Rival[];
/** How many firms on the street can underwrite this book at this price. */
export declare function portfolioBuyerDepth(s: GameState, parcels: ParcelTable, bbls: string[], price: number): number;
export interface PortfolioQuote {
    /** What the buildings are worth one at a time, added up. */
    sumOfParts: number;
    /** What a bundle of exactly these buildings is worth. */
    indicative: number;
    /** indicative ÷ sumOfParts − 1. Usually negative, and that is the point. */
    spreadPct: number;
    /** Every adjustment, in the words a broker would use. */
    why: {
        label: string;
        pct: number;
    }[];
    /** Roughly how many buyers in this city can write this cheque. */
    depth: number;
    count: number;
    /**
     * THE NUMBER THE BUYER CONVERTS THE ASK INTO, for the bundle as one ticket.
     *
     * A portfolio is quoted as a cap rate, not as a price — an institution's
     * committee paper has one going-in yield on it and the price is whatever
     * that yield implies. The desk was showing the ask in dollars and the spread
     * against the sum of the parts, neither of which is the number the buyer is
     * actually underwriting to, so a player could take a book to market with no
     * idea whether they were asking a 5% or an 8%.
     *
     * Aggregate NOI, not an average of per-building cap rates: yields do not
     * average, and blending them by anything other than income is one of the
     * standard ways to be wrong about a portfolio. Struck the same way the
     * single-building card strikes it — re-assessed AT THE ASK through
     * `asIfOwned`, because the tax bill a buyer inherits is set by what they pay
     * and not by what the seller paid.
     */
    noiYr: number;
    /** The going-in cap the CURRENT ask implies, in percent. 0 when unknowable. */
    capAtAsk(ask: number): number;
}
/**
 * WHAT A BUNDLE IS WORTH, and why it is not the sum of the parts.
 *
 * Each term below is a real thing an acquisitions committee does to a rent
 * roll, and every one of them is readable in the UI before you commit, because
 * a discount you cannot see coming is a punishment rather than a decision.
 */
export declare function portfolioQuote(s: GameState, parcels: ParcelTable, bbls: string[]): PortfolioQuote;
/** Take a bundle to market. */
/** Is this deed on the live fund's book (rather than the sponsor's balance sheet)? */
export declare function onFundBook(s: GameState, bbl: string): boolean;
/** A bundle with deeds on both the fund's book and the sponsor's. */
export declare function mixesVehicles(s: GameState, bbls: string[]): boolean;
/** `mode` absent: marketed. `instructions`: your broker's limits from the day it is listed. */
export declare function listPortfolio(s: GameState, parcels: ParcelTable, bbls: string[], ask: number, mode?: "marketed" | "quiet", instructions?: SaleInstructions): {
    s: GameState;
    err?: string;
    msg?: string;
};
export declare function delistPortfolio(s: GameState): GameState;
/** Your broker's limits on the package for sale; `{}` or null withdraws them. */
export declare function setPortfolioInstructions(s: GameState, ins: SaleInstructions | null): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** One price to every bidder that can still be countered, each answering as it does to counterPortfolio. */
export declare function counterAllPortfolio(s: GameState, price: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** The bidders asked once for their best and final, by the rule one building's are (bestAndFinal). Not on a quiet package. */
export declare function portfolioBestAndFinal(s: GameState, parcels: ParcelTable): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** Turn down the one buyer of a quiet package, by name, and the next has its turn. Not a bid you never asked for, nor one you signed. */
export declare function declinePortfolioBid(s: GameState, who: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** Move the ask. A portfolio that has sat for six months is telling you something. */
export declare function repricePortfolio(s: GameState, ask: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * ANSWERING A BUNDLE BID, AND THE THREE THINGS A BUYER CAN DO.
 *
 * Reported by the owner: "when you get an offer on your portfolio you have
 * listed, it seems if you counter it that they always reject the counter, no
 * matter what." Confirmed, and it was worse than that. The odds were:
 *
 *     counter +1%    36% they walk        +8%    81% they walk
 *     counter +5%    62% they walk       +11%   100% they walk
 *     anything at or beyond +11%         100%, always, with no exception
 *
 * `give = max(0, 1 - (stretch - 1) / 0.11)` reaches zero at exactly 11% and
 * stays there, so every counter past that point was a certainty rather than a
 * risk. And there were only two outcomes — they move, or they WITHDRAW and the
 * bid is deleted — so a failed counter did not fail, it destroyed the offer.
 *
 * That is not how a bid gets answered. A buyer who will not meet your number
 * usually restates their own and waits; walking away entirely is what happens
 * when you push far past their limit, not when you push past it at all. So
 * there are three outcomes now, which is what the table actually has:
 *
 *   THEY MOVE   inside their limit, and they split the difference.
 *   THEY HOLD   past it but not absurdly. Their number stands and stays on the
 *               table; you have had your go and can still take it.
 *   THEY WALK   far past it, or the bundle was never worth the trouble.
 *
 * And the limit is per-bidder now (see `bidderLimit`), so the question is what
 * THIS buyer will bear rather than what the rule says.
 *
 * `who` is the bidder answered, by name; the best bid where it is left out.
 */
export declare function counterPortfolio(s: GameState, price: number, who?: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** One deed inside a bundle, priced and settled on its own. */
export interface PortfolioLeg {
    bbl: string;
    address: string;
    /** Resolved class, or "land". What the player needs to recognise the deed. */
    cls: string;
    /** What it is worth on its own — the weight the bundle price is split by. */
    mark: number;
    /** Its share of the bundle price. */
    price: number;
    net: number;
    gain: number;
    tax: number;
    kick: number;
    breakFee: number;
    release: number;
    loanPayoff: number;
    toSeller: number;
    /** An outside partner's part of the proceeds, already out of `toSeller`. */
    partner: number;
    /** What the building's lender writes off, already out of `loanPayoff`. */
    forgiven: number;
    /** Paid out of `toSeller` to your own fund, for the part of the building it owns: net of its part of `bills` and of an advance it repays you, which stays with you. Under 0 where it pays in. 0 on a building that is all yours or all the fund's. */
    coFund: number;
    /** Paid out of `toSeller`: the building's investors, its tenants' deposits (to the buyer), brokers' bills still owed. */
    investors: number;
    deposits: number;
    bills: number;
}
/**
 * WHAT EVERY DEED IN A BUNDLE ACTUALLY SETTLES AT — one function, three readers.
 *
 * There is one price for the portfolio and one closing date, and underneath
 * that there are nine separate settlements: brokerage and transfer tax, the
 * mortgage and whatever mezzanine sits behind it, the participation, the
 * prepayment break, the facility release, the gain and the tax on it. This is
 * that schedule, and the decision card, the desk and the close all read it,
 * because the alternative is what was here before — the card netting through
 * `saleProceedsToSeller` (mezzanine included) while the close netted through
 * the senior balance alone. On a mezz-levered deed the player was shown one
 * number, paid another, and the mezzanine was written off with the holding.
 *
 * The pool is walked in the order the close walks it: each release is that
 * deed's allocated share of what is LEFT in the facility, at the premium, so
 * the sequence and the balance cap are the same arithmetic in both places.
 * The walk runs on a shallow view of the state — `releaseCost` reads the
 * facility and the holdings and nothing else — so this stays a pure read.
 */
export interface PortfolioSettlement {
    legs: PortfolioLeg[];
    /** Sum of the individual marks used to allocate the price. */
    totalMark: number;
    price: number;
    loanPayoff: number;
    kick: number;
    breakFee: number;
    release: number;
    tax: number;
    /** Proceeds after every payoff, before tax. */
    toSeller: number;
    /**
     * WHAT IS LEFT OF THE FACILITY WHEN THE POOL FALLS THROUGH ITS FLOOR.
     *
     * A facility is written against a pool, not a building: below
     * `FACILITY_MIN_ASSETS` deeds the lender does not have a facility any more,
     * it has a mortgage it never underwrote. Selling the pool out from under it
     * repays it at the table. That is the cost the old crossed-deed refusal was
     * hiding, and it is charged rather than hidden — see `listPortfolio`.
     */
    facilityDue: number;
    /** The charge for repaying it early, counted in `facilityDue`. */
    facilityPen: number;
    /** Paid out of `toSeller` to your own fund, for its part of buildings you own together: the legs' own, added up. 0 when there are none, and on a package that is all the fund's. */
    coFund: number;
    /** Paid out of `toSeller`: investors in the buildings, tenants' deposits (to the buyer), brokers' bills still owed. */
    investors: number;
    deposits: number;
    bills: number;
    /** What your cash changes by at closing, once all of that and any facility payoff is paid. The tax is in it only where the package sells at no gain: otherwise yours goes into a 1031, and on a fund's sale your share is paid from your own account. */
    netToYou: number;
    /** The bundle is the fund's book: `netToYou` is what reaches the vehicle, not the sponsor. */
    toFund: boolean;
}
/** `mode`: how the package is or would be sold, for its broker's fee. Absent: the package for sale's own, or marketed where none is. */
export declare function portfolioSettlement(s: GameState, parcels: ParcelTable, bbls: string[], price: number, mode?: "marketed" | "quiet"): PortfolioSettlement;
/**
 * CLOSE IT. Every building settles individually, because that is what actually
 * happens at the table: one price for the portfolio, allocated across the
 * deeds pro rata to value, and then nine separate loan payoffs, nine separate
 * gain calculations and nine separate tax bills — `portfolioSettlement`, the
 * same schedule the card and the desk print before you sign.
 *
 * `who` is the bidder accepted, by name; the best bid where it is left out.
 */
export declare function acceptPortfolioBid(s: GameState, parcels: ParcelTable, who?: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * The process, month by month. Indications arrive, they are never as good as
 * the ask, and a bundle nobody bids on is the market telling you what it
 * thinks of the weakest building in it.
 */
export declare function tickPortfolio(s: GameState, parcels: ParcelTable): void;
