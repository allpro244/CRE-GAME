import { GROUND_REVIEW_LABEL, GROUND_TERM_MIN, GROUND_TOWER_TERM_MIN } from "@/shared/actions";
export { GROUND_REVIEW_LABEL, GROUND_TERM_MIN, GROUND_TOWER_TERM_MIN };
import type { Adjacency, ParcelRecord, ParcelTable } from "@/data/types";
import type { Bid, BuiltClass, Condition, Exchange1031, GameState, GroundLease, GroundReview, Holding, Rival, SaleInstructions } from "./types";
import { type RngChannel } from "./market";
import { assetValue } from "./value";
import { OWNER_ROOM } from "./beliefs";
import { type Holder } from "./owners";
import type { LoanOver } from "./debt";
export declare const SALE_FRICTION = 0.012;
/**
 * In-place deposits that settle onto the buyer at this closing — the same
 * paper `executePurchase` will take over. They are cash in / liability up,
 * so they shrink the cheque without shrinking the basis. Leaving them off
 * `buyQuote.equity` printed a number ~$4–5k above what actually left the
 * account on every occupied close.
 */
export declare function incomingDeposits(s: GameState, bbl: string): number;
export declare const CAP_GAINS_RATE = 0.2;
export declare const RECAPTURE_RATE = 0.25;
export declare const SALE_BROKERAGE = 0.015;
export { TRANSFER_TAX } from "./citygov";
export declare const EXCHANGE_WINDOW_M = 6;
export type BuyProduct = string;
/**
 * THE GRADE THE DEED ACTUALLY CONVEYS AT — the one the lender's desk sees at
 * the closing. `executePurchase` takes the paper's grade verbatim when a roll
 * was disclosed, and knocks a distressed listing down a step when it was not;
 * the term sheet has to be struck at the same grade or it quotes a loan the
 * closing cannot write (a life company quoting a "standard" building that
 * conveys "worn").
 */
export declare function conveyedGrade(s: GameState, rec: ParcelRecord, bbl: string): Condition;
/** Minimum cheque any desk writes — the same floor `originate` applies. */
export declare const MIN_ACQ_LOAN = 100000;
export declare function buyQuote(s: GameState, parcels: ParcelTable, bbl: string, price: number, product: BuyProduct, lev?: number): {
    uwNoi: number;
    modelBound: boolean;
    reqDscr: number;
    stabValue: number;
    stabNoi: number;
    sheetPct: number | undefined;
    principal: number;
    ratePct: number;
    equity: number;
    deposits: number;
    capPremium: number;
    pointsFee: number;
    bind: "income" | "condition" | "closed" | "minloan" | "classes" | "capital" | "borrower" | "year" | "guarantor" | "cash";
    /** The dollars your cash after closing falls short of what this lender asks, where that is why it lends nothing. */
    cashShort?: number;
    ltvCap: number;
    uwDscr: number;
    appraised: number;
    uwBasis: number;
    overpay: number;
    allInPct: number;
    /** What it costs a year besides its rate, in points: its fees, paying principal with money that could earn more, and what signing for it is expected to take. Parts of `allInPct`. */
    over?: LoanOver;
    /** The DSCR this note must keep (0: never tested) and the months between its tests (absent: every quarter), as signed. */
    keepsDSCR?: number;
    testM?: number;
    /** The penalty for repaying the loan the day it closes. */
    prepayNow?: number;
    sheetWhy: string | undefined;
    advanceWhy: string | undefined;
    guarantorWhy: string | undefined;
    /** The share of its loan the lender keeps lending on the leases in place (1: no cut), as the refinance desk cuts it, and why. */
    haircut: number;
    leasesWhy?: string;
} | {
    uwNoi: number;
    modelBound: boolean;
    reqDscr: number;
    stabValue: number;
    stabNoi: number;
    sheetPct: number | undefined;
    principal: number;
    ratePct: number;
    equity: number;
    deposits: number;
    capPremium: number;
    pointsFee: number;
    bind: "none";
    ltvCap: number;
    uwDscr: number;
    appraised: number;
    uwBasis: number;
    overpay: number;
    allInPct: number;
    /** What it costs a year besides its rate, in points: its fees, paying principal with money that could earn more, and what signing for it is expected to take. Parts of `allInPct`. */
    over?: LoanOver;
    /** The DSCR this note must keep (0: never tested) and the months between its tests (absent: every quarter), as signed. */
    keepsDSCR?: number;
    testM?: number;
    /** The penalty for repaying the loan the day it closes. */
    prepayNow?: number;
    /** How today's sheet was built, and why the loan is under it when it is. */
    sheetWhy?: undefined;
    advanceWhy?: undefined;
    guarantorWhy?: undefined;
    /** The share of its loan the lender keeps lending on the leases in place (1: no cut), as the refinance desk cuts it, and why. */
    haircut: number;
    leasesWhy?: string;
} | {
    principal: number;
    ratePct: number;
    sheetPct: number;
    equity: number;
    deposits: number;
    capPremium: number;
    pointsFee: number;
    bind: string;
    ltvCap: number;
    uwDscr: number;
    /** How today's sheet was built, and why the loan is under it when it is. */
    sheetWhy: string | undefined;
    advanceWhy: string | undefined;
    /** What the money costs a year, all in — see allInCostPct. */
    allInPct: number;
    /** What it costs a year besides its rate, in points: its fees, paying principal with money that could earn more, and what signing for it is expected to take. Parts of `allInPct`. */
    over?: LoanOver;
    /** The DSCR this note must keep (0: never tested) and the months between its tests (absent: every quarter), as signed. */
    keepsDSCR?: number;
    testM?: number;
    /** The penalty for repaying the loan the day it closes. */
    prepayNow?: number;
    guarantorWhy: string | undefined;
    /** The share of its loan the lender keeps lending on the leases in place (1: no cut), as the refinance desk cuts it, and why. */
    haircut: number;
    leasesWhy?: string;
    /** What the lender underwrote, and how far over it you are going. */
    appraised: number;
    uwBasis: number;
    overpay: number;
    /** The in-place NOI the desk sized on (inPlace at the underwriting basis). */
    uwNoi: number;
    /** A coverage-bound loan set by the desk's loss model, not the DSCR minimum. Bridge paper's coverage leg IS the loss model (sizeRest: `byDscr = byModel` on a bridge product), so a coverage-bound bridge quote is always this. */
    modelBound: boolean;
    /** The coverage minimum the desk tested today — requiredDscr on the grade sizeRest was given. */
    reqDscr: number;
    /** The plan a bridge desk sized on when bind is "stab": stabilised value and pro-forma NOI (0 when there is no plan). */
    stabValue: number;
    stabNoi: number;
};
/**
 * THE TAX A LIVE 1031 STILL OWES IF THE WINDOW CLOSED TODAY: the deferred tax
 * on the gain not yet rolled into replacement property. Proportional to the
 * gain, so the boot pays the sale's own blended rate — it does not order the
 * §1250 recapture first, a refinement this engine does not draw.
 */
export declare function exchangeTaxAtRisk(ex: Exchange1031): number;
/** The live exchanges, earliest deadline first. Empty when none is open. */
export declare function liveExchanges(s: GameState): Exchange1031[];
/** What every live exchange still owes if its window closed today. */
export declare function exchangesTaxAtRisk(s: GameState): number;
/** Replacement still to buy, across every live exchange, to defer all of it. */
export declare function exchangesStillToBuy(s: GameState): number;
/**
 * EVERY TAXABLE SALE OPENS ITS OWN 1031, with no election to make. The firm
 * keeps a standing qualified-intermediary arrangement, which is how an active
 * buyer runs its sales (the exchange has to be set up before the closing, so
 * a firm that might buy again sets it up on every one), and an exchange that
 * finds no replacement costs nothing but the tax that was due anyway, paid
 * when the window closes (sim.ts). Returns the exchange opened.
 */
export declare function openExchange(next: GameState, ex: Omit<Exchange1031, "deadlineM" | "replaced" | "rolled">, 
/** the deeds this sale relinquishes: never their own replacement */
sold?: string[]): Exchange1031;
/**
 * A REPLACEMENT PURCHASE AGAINST A LIVE 1031, and the boot when it falls short.
 *
 * Under IRC §1031(b) gain is recognised to the extent of boot, and a
 * replacement worth less than what was relinquished leaves the shortfall as
 * boot: deferred gain = realised gain − min(realised gain, relinquished price
 * − replacement price). Several replacement properties bought inside the
 * 180-day window count together (Treas. Reg. §1.1031(k)-1(c)(4), the
 * three-property identification rule) [S~]. So this applies each purchase to
 * the running total: the gain the new price covers rolls into the new deeds'
 * basis (spread by price), and the rest stays at risk until the window
 * closes, when it is taxed as boot (sim.ts). The deferral never exceeds the
 * price bought, so a basis cannot go below its closing costs. Purchases made
 * one at a time each take the deferral their own price added (the regulations
 * spread the total over the properties by value; the total is the same, and
 * an earlier deed's basis is not reopened).
 *
 * Several exchanges can be open at once (one per sale). A purchase is applied
 * to the earliest deadline first, up to what that exchange still needs, and
 * the rest of its price carries to the next one: identification is per
 * relinquished property, and the oldest clock is the one about to cost tax.
 *
 * This replaced "a purchase of 80% of the sale price completes the exchange
 * and defers all of it": a 20% trade-down sheltered the whole gain, and a
 * fully depreciated sale rolled into a smaller deed left a negative basis
 * (playtest F5, 2026-11-27). Cash and mortgage boot are not modelled: there is
 * no qualified intermediary and the seller keeps the proceeds.
 */
export declare function applyExchangeReplacement(next: GameState, deeds: {
    h: Holding;
    price: number;
}[], what: string): void;
export declare function executePurchase(...a: Parameters<typeof executePurchaseUncapped>): ReturnType<typeof executePurchaseUncapped>;
declare function executePurchaseUncapped(s: GameState, parcels: ParcelTable, bbl: string, price: number, product: BuyProduct, offMarket: boolean, lev?: number, opts?: {
    entity?: boolean;
    noExchange?: boolean;
    receiverFor?: string;
}): {
    s: GameState;
    err?: string;
};
/**
 * WHAT THE SELLER DOES WITH YOUR NUMBER (PARITY_PLAN.md P1, 2026-11-06).
 *
 * An offer under the ask on the tape used to be a dice roll: a logistic curve
 * centred on a table of seller kinds (`reserveMidOf`), shifted by the street's
 * appetite index. The firms bidding on the same listing faced something else
 * entirely: the seller's own floor (`listingReserve`: a named firm's hold value
 * plus the tax and costs of selling, or the loan it must clear; an anonymous
 * holder's belief of value) and each other, in the month's bid round. One
 * building, two sellers, depending on who rang.
 *
 * Now there is one seller. Your offer goes into the same round as theirs: it
 * is taken when it clears the seller's own floor and beats every bid from a
 * firm that can close (`bidRound`, `landBidRound`). Under the floor it is a
 * no; under a better bid it is a no with the reason. The appetite index is
 * gone from this path because the appetite is the bids themselves.
 *
 * THE STREET'S NUMBERS ARE STANDING OFFERS (step 5 PR12b). The firms bid
 * on the tape in talks of their own (firmDeals.ts reviewTape): each has a
 * standing offer the seller holds, and the best of them (`O`) is what your
 * number must beat by a tick, wherever it binds (sellerNeeds: the seller's
 * walk-away max(F, O + tick)). There is no sealed round to run on your
 * offer, no best and final and no signed number left on the listing for the
 * next month: a number under what the seller would take hears that number,
 * and a firm's standing offer over yours is named. One offer a month
 * (`offeredM`), as the seller reads offers once a month.
 */
export declare function buyListing(s: GameState, parcels: ParcelTable, bbl: string, product: BuyProduct, lev?: number, bid?: number): {
    s: GameState;
    err?: string;
    msg?: string;
    refused?: boolean;
};
export declare function assemblagePressure(s: GameState, adjacency: Adjacency, bbl: string, owner?: Rival): number;
/**
 * MERGE THE LOTS YOU HAVE BEEN BUYING.
 *
 * Assemblage pressure has been in this file since the beginning: the more of a
 * block you own, the harder the last holdout squeezes, and every approach you
 * make gets dearer. That was a tax with no payoff — you could pay the premium
 * and still only ever build on one lot at a time.
 *
 * This is the payoff, and it is the whole reason anyone assembles: three lots
 * that carry six floors each carry one building of eighteen, on a plate three
 * times the size, with one core and one lobby instead of three. The envelope
 * is the sum of the deeds; the address is the biggest of them.
 *
 * Cost is real but small — survey, title, the lawyers who write it — because
 * the expensive part already happened at the closing table.
 */
export declare function mergeCost(s: GameState, lots: number): number;
/** The parent of an assemblage, or the deed itself if it stands alone. */
export declare function siteRoot(s: GameState, bbl: string): string;
/** Every deed in a site — the root plus every child folded into it. */
export declare function siteDeeds(s: GameState, bbl: string, kids?: Map<string, string[]>): string[];
/** Static lot area of an entire site (root + every child's original dirt). */
export declare function siteLotArea(s: GameState, parcels: ParcelTable, bbl: string, kids?: Map<string, string[]>): number;
/**
 * Cheap gate for the land desk: is there ANY owned site touching this one?
 * O(neighbours of this site), not a walk of the whole owned block. The desk
 * used to BFS the contiguous component on every render of every selected
 * parcel — including buildings with nothing to assemble — and every click
 * hitching on that walk is what the player felt.
 */
export declare function hasOwnedSiteNeighbor(s: GameState, adjacency: Adjacency, bbl: string): boolean;
/**
 * Site roots that share a property line with this site — adjacency walks
 * every deed in the assemblage, so a neighbour that only touches a folded
 * child still counts as contiguous. Roots, not children, so the caller can
 * treat already-assembled sites as single nodes.
 */
export declare function siteNeighborRoots(s: GameState, adjacency: Adjacency, bbl: string, kids?: Map<string, string[]>): string[];
/**
 * Owned contiguous sites reachable from `bbl` — the whole block of dirt you
 * can legally fold into one assemblage from this corner, as site roots.
 */
export declare function contiguousOwnedRoots(s: GameState, adjacency: Adjacency, bbl: string): string[];
/**
 * What retiring the paper on an assemblage costs: every deed's senior and mezz
 * balance plus any break fee. A merger re-papers the title, and no lender
 * keeps a lien on a lot that has just become part of somebody else's site,
 * so the loans come off at the filing (payOffLoan, deed by deed).
 */
export declare function assemblyPayoff(s: GameState, bbls: string[]): {
    due: number;
    balance: number;
    penalty: number;
    deeds: string[];
};
export declare function assembleLots(s: GameState, parcels: ParcelTable, adjacency: Adjacency, bbls: string[], opts?: {
    payoff?: boolean;
    /** the buildings on the lots cleared and demolished first, in the same press */
    clear?: boolean;
}): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * THE FEE OWNER'S CASH FLOW ON AN ABSOLUTELY-NET GROUND LEASE.
 *
 * This game's form puts every property-level and transaction-level obligation
 * on the lessee: taxes, insurance, operation, construction, TI and the brokers
 * and lawyers who paper their leasehold. That is a specific deal structure,
 * not a claim that every ground lease in the world closes for free. It is the
 * structure quoted by this desk, and the player must be able to audit it.
 */
export declare function groundLeaseExpenseBreakdown(rentYr: number): {
    grossRentYr: number;
    propertyTaxYr: number;
    insuranceYr: number;
    operatingYr: number;
    tiAtSigning: number;
    brokerageAtSigning: number;
    legalAtSigning: number;
    netRentYr: number;
};
export declare function groundLeaseQuote(s: GameState, parcels: ParcelTable, bbl: string, years: number, review?: GroundReview): {
    land: number;
    rentYr: number;
    capPct: number;
    years: number;
    review: GroundReview;
    stepPct: number;
    stepEveryM: number;
    takeMult: number;
    fmvCapPct: number;
    /** Shorter than tower term: only pad uses will take. */
    padOnly: boolean;
    cashFlow: {
        grossRentYr: number;
        propertyTaxYr: number;
        insuranceYr: number;
        operatingYr: number;
        tiAtSigning: number;
        brokerageAtSigning: number;
        legalAtSigning: number;
        netRentYr: number;
    };
    reviewNote: string;
    termNote: string;
} | null;
/**
 * OFFERING IS A LISTING, NOT A CLOSING. The offer sits on the holding; the
 * counterparty arrives through tickGroundLeases at odds set by demand, the
 * build climate, and how hard the review structure is to underwrite.
 */
export declare function offerGroundLease(s: GameState, parcels: ParcelTable, bbl: string, years: number, review?: GroundReview): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * THE LEASED FEE LEFT YOUR BOOK.
 *
 * Selling or losing a leased fee does not cancel the lease. The coupon and
 * the reversion go with the deed. We keep the encumbrance on
 * `cityGroundLeases` so the site cannot reappear as freehold inventory (or get
 * torn down under the lessee) until the term ends.
 */
export declare function transferGroundLeaseOffBook(s: GameState, bbl: string): void;
/** Live ground lease on a parcel — yours, or one that left with a sold fee. */
export declare function liveGroundLease(s: GameState, bbl: string): GroundLease | undefined;
/** Withdraw the offer. Nothing has signed, so nothing unwinds. */
export declare function pullGroundOffer(s: GameState, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * Gross SF a ground lessee may build under zoning — same envelope clamp as
 * `planDevelopment`. Exported so the harness can lock the FAR bug closed.
 */
export declare function groundLesseeBuildableSf(s: GameState, parcels: ParcelTable, bbl: string, use: BuiltClass): {
    sf: number;
    floors: number;
    far: number;
    envelope: number;
} | null;
/**
 * What it costs the fee owner to TAKE the leasehold improvement on short paper.
 * Depreciated replacement, haircut for leasehold buyout — not a free skyline.
 */
export declare function groundLeaseImprovementBuyout(s: GameState, parcels: ParcelTable, bbl: string, standing: {
    class: BuiltClass;
    bldgArea: number;
    floors: number;
    yearBuilt: number;
    mix?: ParcelRecord["mix"];
}): number;
/** Long paper earns free reversion; shorter paper does not. */
export declare function groundLeaseFreeReversion(gl: GroundLease): boolean;
/**
 * TERMINATE A DEFAULTED GROUND LEASE.
 *
 * Long paper (≥75y): the leasehold is the fee owner's security — dirt and
 * standing bones revert vacant, free. Short paper: default is not a free
 * tower. Mid-build always clears to dirt. Opened short leases clear the
 * improvement unless the fee owner can fund a leasehold buyout this month.
 */
export declare function defaultGroundLease(s: GameState, parcels: ParcelTable, bbl: string): boolean;
/**
 * Offer book, then construction, then coupons and reviews. Called once a month.
 */
export declare function tickGroundLeases(s: GameState, parcels: ParcelTable): void;
/**
 * And the owner with no name on this street — which is most of the map. A
 * private holder of a small building is not an institution and does not behave
 * like one: private and individual CRE owners hold for a decade and more, and
 * the last time they had a professional opinion of value was the day they
 * signed for it. Eleven years is the middle of the reported private-investor
 * hold [S~]: Ghent, "What's Wrong with Pittsburgh? Delegated Investors and
 * Liquidity Concentration" (2019, RCA and CBRE data), Table 4 — direct
 * (non-delegated) buyers of 2001-03 held a median 12 years and a mean 9.9
 * (the mean censored at 15 years, so a floor). And it is a MEAN, not a constant — the draw below is exponential,
 * which is the right shape for "time since the last event" and puts plenty of
 * owners at two years and a long tail at thirty.
 */
export declare const PRIVATE_VALUATION_AGE_M = 132;
/**
 * WHETHER THEY SAY IT OUT LOUD. Same draw, other half: a number that came out
 * of a file gets named, and a number that came out of somebody's head does
 * not, because its owner knows it will not survive being written down. That is
 * the whole difference between "we'd take nine-two" and "make me an offer",
 * and it is why the two outcomes cannot be a coin flip layered on top — the
 * kind of owner who deflects is the same kind whose private number is wild.
 *
 * The line is five years of not having looked: an owner whose last opinion of
 * value is younger than that has a figure it can defend and names it; one
 * whose opinion predates the last cycle deflects. That is a judgement about
 * how people negotiate when they cannot defend their figure, not a
 * measurement, and it is stated as one [K].
 *
 * It was a coin (2026-11-10): rng < 1 / (1 + (ageM / 60)^1.2), so two owners
 * with the same file answered differently. Now the owner's own file decides —
 * the age of its valuation: a firm's mark, or a private holder's own draw
 * (firmValuationAgeM, holderValuationAgeM).
 */
export declare const QUOTE_HALF_M = 60;
/**
 * THE SAME OWNER, RUNG BY A FIRM (2026-10-10).
 *
 * Firms bought only what was listed; the off-market call was the player's
 * alone, though in a small or mid-sized market something like a third to a
 * half of trades never reach a listing. A firm's acquisitions desk rings the
 * same private holders, and the holder answers it the way it answers the
 * player: the same refusal (less the player's own assemblage pressure and
 * standing, which are the player's), the same stale private valuation, the
 * same premium for a holder of that kind, the same chance of "make me an
 * offer". Draws come from the stream the caller names, so the player's own
 * conversations keep theirs.
 */
/**
 * HOW FAR OVER ITS OWN FLOOR AN OWNER OPENS. An owner who names a price does
 * not know what you would pay; it knows the building and that buyers' values
 * of it spread about its own. Facing a buyer whose value is spread evenly
 * over its floor with the measured dispersion of informed valuations
 * (VALUATION_SD, uniform, half-width sqrt(3) x that), the price that does
 * best for it — (p - r) x P(buyer's value > p) — is half-way up the spread:
 * r x (1 + sqrt(3) x sd). An owner whose last valuation is stale is less sure
 * where the market is (`unadvised`, the same staleness that lets its number
 * drift), so its spread, and its opening, are wider: up to twice as wide for
 * a file nobody has looked at in decades. About 10-14% over the floor for the
 * owners who quote at all, which is the room a negotiated sale shows off its
 * ask. It replaced three dice: a slope on how far under the ask you came,
 * soft-counter odds on rails, and a die on how much of the gap they gave.
 */
export { OWNER_ROOM };
/** What an owner with a quoted ask will take: its stored floor, or — an ask from an older save, or one rung in by the owner — the ask less the narrowest room. */
export declare function ownerFloor(a: {
    ask?: number;
    reserve?: number;
}): number;
/**
 * THE OWNER'S NUMBER, from its base (a holder's floor, or a vacant lot's one
 * reservation), the holdout the caller's own assemblage earns, and the age
 * of the owner's file: the figure it will take, whether it names a price
 * (QUOTE_HALF_M) and the ask it opens with (its room, OWNER_ROOM, wider the
 * staler its file). One rule for the player's call and a firm's.
 */
export declare function ownerNumber(base: number, holdout: number, ageM: number): {
    reserve: number;
    unadvised: number;
    quotes: boolean;
    ask?: number;
};
/**
 * A FIRM RINGS AN OWNER WHO HAS NOT LISTED (step 5 PR12a; firmDeals.ts): the
 * owner answers it on the player's rule (approachOwner). A private holder on
 * the register names its own floor (holderFloor.ts), on the roll that goes
 * out with the call; a vacant lot its one reservation (vacantPrivateLot);
 * and on top, only the holdout the caller's own assemblage earns
 * (assemblagePressure with the caller), the player's 0.22p + 0.55p³. The age
 * of its file decides whether it names a price and how much room it opens
 * with: the one draw. No coin: an owner with a floor takes the call — a
 * seller does not refuse a buyer, it prices it. A lender's deed reaches the
 * tape by REO, and an owner with no floor (a deed the register cannot price)
 * has nothing to say; neither draws.
 */
export declare function ownerAnswersCall(s: GameState, parcels: ParcelTable, adjacency: Adjacency, rec: ParcelRecord, held: Holder | null, caller: Rival, ch: RngChannel): {
    refused: true;
    why: "no-floor";
} | {
    refused: false;
    reserve: number;
    quotes: boolean;
    ask?: number;
    value: number;
    unadvised: number;
};
export declare function approachOwner(s: GameState, parcels: ParcelTable, adjacency: Adjacency, bbl: string): {
    s: GameState;
    err?: string;
    refused?: boolean;
    ask?: number;
    blind?: boolean;
};
/**
 * BIDDING AGAINST A NUMBER YOU CANNOT SEE.
 *
 * The owner said "make me an offer", which means the only instrument the
 * player has is the offer itself, and the only feedback is what the owner does
 * with it. That is the mechanic, and it is worth being careful about what each
 * outcome tells them:
 *
 *   OVER THE RESERVE  — done, at YOUR number, not theirs. This is the honest
 *     cost of bidding blind and it is the reason the mechanic has teeth: bid
 *     over a low reserve and you have overpaid and nobody will say so. What
 *     the game gives you instead is the tell every buyer in this business
 *     knows — an owner who takes the first number without a murmur was never
 *     going to hold out — plus the comp, which recordComp files at the close
 *     like any other trade, for you to look at against the ones beside it.
 *
 *   UNDER IT, CLOSE     — they name their figure. A bid that lands near the
 *     reserve proves you are a real buyer, and at that point deflecting costs
 *     them the deal. This is how the hidden number becomes a visible one, and
 *     it is not free: they know now that you want it, and the figure that
 *     comes back has that in it.
 *
 *   UNDER IT, WELL UNDER — they say no and do not say what yes is. You have
 *     learned almost nothing and spent one of a small number of goes.
 *
 *   INSULTING            — they end the conversation, same as the named-ask
 *     path has always done.
 *
 * Patience runs down with every bid, which is what stops the whole thing being
 * a free binary search for the reserve. Measured over 1,403 blind
 * conversations, a player who opens at 0.9x appraisal and escalates until
 * something happens gets the number out of 13.5% of them, gets hung up on in
 * 30.7%, and buys 28.1% — at a median of 1.60x appraisal, because escalating
 * blind is how you find the top of somebody's range and then pay it. Against
 * that, one honest bid at appraisal and no more buys 7.4% at exactly
 * appraisal. The search works and it is not free, which is the whole design.
 */
/**
 * BLIND BID — a number, and nothing else.
 *
 * The stack used to sit in front of this: Thesis → Structure → Commit before
 * the seller ever saw a figure. Nobody bids that way. You name a price; if
 * they take it you go under contract and then find the money. Probing a soft
 * "no" never required a loan product.
 */
export declare function submitBlindBid(s: GameState, parcels: ParcelTable, bbl: string, bid: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
export declare function buyOffMarket(s: GameState, parcels: ParcelTable, bbl: string, product: BuyProduct, lev?: number, bid?: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * WHAT THE PLAYER CAN KNOW OF THE CHANCE THE OWNER TAKES A COUNTER at `px`.
 * The owner's answer is not a roll — it takes a counter at or over its floor
 * (counterOffMarket) — but the player does not see the floor, only the ask,
 * and an owner opens over its floor by a room it alone knows (OWNER_ROOM, up
 * to twice as wide for an owner whose valuation is stale). So the chance, from
 * where the player sits, is the share of that range of rooms that puts the
 * floor at or under `px`. A number named in answer to a bid opened by the
 * narrowest room. The negotiation panel draws this.
 */
export declare function counterTakeOdds(_s: GameState, _adjacency: Adjacency, _bbl: string, a: {
    ask?: number;
    named?: boolean;
}, px: number): number;
export declare function counterOffMarket(s: GameState, parcels: ParcelTable, adjacency: Adjacency, bbl: string, offerPx?: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
export declare function listForSale(s: GameState, parcels: ParcelTable, bbl: string, ask: number, mode?: "quiet" | "marketed", instructions?: SaleInstructions): {
    s: GameState;
    err?: string;
};
/**
 * THE SELL-SIDE FEE — and the quiet one is what your name is worth.
 *
 * A run process costs two and a half points and gets you every buyer in the
 * city in the same room on the same day. That fee is a fact about the business
 * and it does not move.
 *
 * The quiet sale is a different trade and it was priced as if it were the same
 * one. Selling off-market means somebody already knew you had it and rang you,
 * or you rang them — and if you are the one who found the buyer there is no
 * broker in the room to pay. The owner asked for that to be free, and the
 * condition they attached is exactly right: it should depend on your standing,
 * because standing is the only thing that produces a buyer without a broker.
 * A firm nobody has dealt with cannot sell a building off-market; they have no
 * phone to pick up. They pay the point and a half and get a sign on the door.
 *
 * So the quiet fee runs from the full point and a half down to nothing, on two
 * things that already exist and are already how this game keeps score:
 *
 *   `street`      the named firms who have traded with you. Every one of them
 *                 is somebody who might take the call, and the share of the
 *                 living firms who know you is the cleanest reading of reach
 *                 this engine has.
 *   `lowballs`    the market-wide bill for being the sixty-per-cent guy, which
 *                 `repFloorMult` already charges on the buy side. A reputation
 *                 that raises every seller's floor against you also means
 *                 nobody takes your call when you are the one selling.
 *
 * This is deliberately a HOOK and not a system: when the reputation tab is
 * built, it replaces the body of this function and nothing else changes,
 * because every caller asks the same question — what does this sale cost.
 */
export declare function quietFeeRate(s: GameState): number;
export declare function saleFeeRate(h: Holding, s?: GameState): number;
/**
 * THE ROOM FOR YOUR BUILDING — the same room every other seller faces.
 *
 * Offers on the player's listings used to arrive on a coin
 * ((0.55 - 0.42 x ask/appraisal) x appetite) and price at a draw of
 * 90-103% of the PLAYER'S OWN APPRAISAL, from a firm picked at random among
 * those that could close; a competing bump was a 12% coin worth 2-6%. A
 * rival's or an anonymous holder's listing meanwhile went to the street's
 * bid round (propmarket.ts bidRound): every firm that would and could buy it
 * underwriting it on its own capital, its desks' loan sizing, its cash and
 * its line. Two rulebooks for the same building, depending on whose name was
 * on the deed (PARITY_PLAN.md).
 *
 * Now the player's listing goes to that round. Each bid is the firm's own
 * number (maxPrice, shaded by how many are in the room); a firm that cannot
 * fund that bids what it can fund only if that clears the seller's floor,
 * and otherwise does not bid at all — never its bank balance (bidRound,
 * owner 2026-11-27: the seller of 673 State St at $5.66M was offered $123K,
 * "next best $47K"). The floor is your standing instruction's "decline
 * below" when you gave one (it is your reserve, said out loud), else the
 * tape's (listingReserve). A firm counts only if it could close at its bid
 * (rivalCanClose, the test acceptSaleOffer applies at the table). `walk` is
 * its walk-away — the lower of its value and its purse — which a counter is
 * read against.
 * `campaign`: a broker campaign reaches every buyer in town; a quiet listing
 * is heard first by the listing broker's own clients (beliefs.ts
 * hearsOfListing), as a tape listing is.
 *
 * Returns null for a leased fee, which is a ground coupon with a deed
 * attached and which the building round cannot price: it keeps the old path.
 */
interface StreetBid {
    r: Rival;
    bid: number;
    walk: number;
    w: number;
    afford: number;
    plan?: string;
}
/** Your opening counter on the screen: your own ask when it is over their number, or one tick over it. */
export declare function counterFrom(ask: number, price: number): number;
/**
 * THE OFFER ON A QUIET LISTING (step 5 PR9): each firm in the room answers
 * your ask on its own line. A quiet sale shows a firm no campaign to read, so
 * its opening is the posted-price optimum against its read of your floor —
 * the appraisal, under your ask (negotiation.ts postedOpening; Riley &
 * Zeckhauser 1983, Myerson 1981) — never over the ask; from the month it
 * first bid (`sale.firmT0`) it concedes toward its limit by its horizon, and
 * it takes the ask when the ask is inside its next bid or the deed would
 * likely be gone by next month (firmAnswer's test). The best answer from a
 * firm whose number you have not already let go (`sale.passed`) is the
 * offer. Two firms that both take the ask push it up to the cover's own
 * number, never past the leader's walk-away: the second-best bid sets the
 * price, as on the tape.
 */
export declare function quietOffer(s: GameState, parcels: ParcelTable, rec: ParcelRecord, sale: NonNullable<Holding["sale"]>, room: StreetBid[], value: number): {
    top: StreetBid;
    price: number;
    cover?: StreetBid;
    open: number;
    t0: number;
    rivals: number;
} | null;
/**
 * THE LIST IS ALWAYS BEST-FIRST. Every "take the best bid" control in the game
 * (the building file's footer, the pipeline, the inbox, the bids-are-in card,
 * the Deals desk) takes index 0, so anything that moves a price or drops a
 * bidder re-ranks: live bids first, highest price first. counterBid used not
 * to, and a bidder who came up past the field on a private call sat second
 * while "Take best" signed the old leader at their first number.
 */
export declare function rankBids(bids: Bid[]): Bid[];
/**
 * BEST AND FINAL.
 *
 * Go back to the top of the list and tell them there is another number they
 * have to beat. Most of them sharpen. Some of them, correctly, tell you they
 * were at their best the first time and walk — and if the one who walks was
 * your top bid, you have just talked yourself down the list. One round only,
 * because a second is how a seller becomes a story.
 */
export declare function bestAndFinal(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * TAKE A BID — and find out whether they meant it.
 *
 * A number on a bid list is not a closing. The weaker the covenant behind it,
 * the likelier the buyer comes back after they have been through the building
 * with a reason the price should be lower. A retrade is not a refusal; it is a
 * new offer at a worse number, and you already have the machinery to accept it,
 * counter it, or tell them to go away.
 */
export declare function acceptBid(s: GameState, parcels: ParcelTable, bbl: string, index: number, name?: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * WHO WANTS IT, AND WHAT THAT IS WORTH.
 *
 * An unsolicited approach is not a random number — it is a specific firm with
 * a specific reason, and the reason is the price. A neighbour assembling a
 * site will pay well over the mark because the lot is worth more to them than
 * it is to the market; a fund adding to a position pays a modest premium for
 * not having to compete for it; an opportunist who noticed your building is
 * half empty is not paying a premium at all.
 *
 * This is the same assemblage logic that has been making YOUR approaches
 * dearer since the first one, pointed back at you — which is exactly how it
 * works from the other side of the table.
 */
/**
 * WHO IS ASSEMBLING AROUND THIS DEED — every firm that holds a lot touching
 * it and whose plan library can build on the merged site: an assembler
 * ("assemble": a merchant builder, a developer that holds) or any firm that
 * redevelops (a listed REIT, an opportunity fund, a family office: the same
 * scheme on a bigger lot; firmMind.ts CAPITAL) [D]. Each prices completing
 * the block on its own plans (assemblageGain), and the one to whom it is
 * worth most is the caller, with what it is worth to it. It was only a
 * firm with the "assemble" mandate holding two or more of the neighbours,
 * the one holding the most: in the red team's runs (the holdout bot, 2026-
 * 12-04) no firm ever rang about a holdout lot. Null when completing the
 * block is worth nothing to any of them.
 */
export declare function holdoutAssembler(s: GameState, parcels: ParcelTable, adjacency: Adjacency | null, rec: ParcelRecord, bbl: string, skip?: readonly string[]): {
    r: Rival;
    n: number;
    gain: number;
} | null;
/**
 * WHAT COMPLETING THE BLOCK IS WORTH TO THE ASSEMBLER (step 10.19b): its own
 * number on the whole block with the holdout in it — the lots merged and
 * cleared, priced on its own plans (plans.ts firmLimit), less the demolition
 * of every building on it — less its own number on each lot it already
 * holds there, as their owner (keep value) [D]. The assemblage gain is the
 * most it can pay for the last lot and still be no worse off; it replaced
 * 1.15 + 0.5 x (1 - Discipline) of appraisal [none sourced].
 */
export declare function assemblageGain(s: GameState, parcels: ParcelTable, adjacency: Adjacency | null, r: Rival, rec: ParcelRecord): number;
export declare function unsolicitedBidder(s: GameState, parcels: ParcelTable, adjacency: Adjacency | null, rec: ParcelRecord, h: Holding, value: number): {
    firm: Rival;
    name: string;
    why: string;
    mult?: number;
} | null;
export declare function delist(s: GameState, bbl: string): GameState;
export declare function saleTaxQuote(h: Holding, price: number, s?: GameState): {
    net: number;
    gain: number;
    tax: number;
    recapture: number;
    appreciation: number;
};
/**
 * THE SPONSOR'S TAX ON A SALE — what leaves the sponsor's own account at the
 * closing. A JV deed: each side is taxed on its own share (the basis is
 * already the owner's alone). A live fund's deed: the vehicle is a
 * partnership and pays no entity tax; its gain passes through, and the
 * sponsor owes only its co-invest share of it (gpCapitalShare). The LPs'
 * shares are taxed on the LPs' returns, off this book.
 */
/**
 * THE GAIN ON A JV DEED IS THE OWNER'S SHARE OF THE PRICE OVER THE OWNER'S
 * BASIS. A partner on the deed cuts `costBasis` to the owner's share (jv.rs), so the
 * full price over it overstated the gain shown, the 1031 roll and the kicker.
 * `owner` is what the owner is taxed on and rolls; `property` is the whole
 * building's gain, which is what a participating lender takes its cut of.
 */
export declare function saleGains(s: GameState, h: Holding, price: number): {
    owner: number;
    property: number;
};
export declare function sponsorsSaleTax(s: GameState, h: Holding, price: number): number;
/**
 * WHAT REACHES THE SELLER — one helper for the offer modal and the close.
 *
 * The modal used to show `saleTaxQuote.net − loan − tax` and omit the
 * participating kicker, prepayment break fee, and facility release. Accepting
 * then took those off at the table, so "Net to you" lied by up to the release
 * premium on a crossed deed.
 */
/**
 * A SHORT SALE: THE LENDER TAKES LESS THAN IT IS OWED, IF THAT BEATS FORECLOSING.
 *
 * A borrower in default still owns the building until the sale on the steps,
 * and can sell it — and when the price will not clear the loan, the lender
 * decides whether to release its lien for what the sale brings. It agrees when
 * the sale nets it at least what foreclosing would: the as-is value an auction
 * reads (the docket's own number, `ownedHoldingValue`), sold through the same
 * costs, less the legal of filing (notes.ts FILE_COST) and the coupon it goes
 * without until the July sale. On recourse paper it does not need to — it
 * keeps its claim on the borrower for the rest — and a second lender (mezz)
 * would have to agree too, which nothing here models, so both are excluded.
 * Returns the principal the lender forgives (0 when it does not agree).
 */
export declare function shortSaleRelief(s: GameState, parcels: ParcelTable, h: Holding, shortBy: number): number;
export declare function saleProceedsToSeller(s: GameState, parcels: ParcelTable, h: Holding, price: number): {
    net: number;
    gain: number;
    tax: number;
    kick: number;
    breakFee: number;
    release: number;
    loanPayoff: number;
    toSeller: number;
    partner: number;
    /** A syndicate's investors' share of `toSeller`, paid from it at the month's settlement. */
    investors: number;
    /** Principal the lender releases in a short sale (shortSaleRelief), 0 otherwise. */
    forgiven: number;
    /** The tenants' deposits you hand to the buyer. */
    deposits: number;
    /** Brokers' bills still owed on this building, paid at the close. */
    bills: number;
};
/** Cash that lands in the sponsor's own account if `price` closes today —
 *  the offer modal's "net to you", shared with the sale desks. */
/**
 * DOES THIS SALE CLOSE INTO A 1031? Every one with tax to defer does, unless
 * the deed's vehicle has a say in its gain (vehicles.ts consentFor): the one
 * rule acceptSaleOffer runs and the buttons quote.
 */
export declare function saleClosesIntoExchange(s: GameState, h: Holding, tax: number): boolean;
/** The sentence every sale screen prints about the 1031 a sale at `price` would open, or null when it opens none. */
export declare function saleExchangeNote(s: GameState, parcels: ParcelTable, h: Holding, price: number): string | null;
/**
 * WHAT A REPLACEMENT OF EACH SIZE DEFERS, for the sale screen's table: the
 * tax still due if the window closed after buying `buy` of property. The same
 * rule applyExchangeReplacement and exchangeTaxAtRisk run — recognised gain is
 * min(gain, price − replacement) (IRC §1031(b)), taxed at the sale's own
 * blended rate — so the table is the bill, not an estimate of it.
 */
export declare function saleExchangeLadder(s: GameState, parcels: ParcelTable, h: Holding, price: number): {
    minPrice: number;
    gain: number;
    tax: number;
    byM: number;
    rows: {
        buy: number;
        due: number;
        deferred: number;
    }[];
} | null;
export declare function sellerCashAtClose(s: GameState, parcels: ParcelTable, h: Holding, price: number): number;
/** The street firm behind an offer: by id, or by name on an older save. */
export declare function streetBuyerOf(s: GameState, offer: {
    from?: string;
    firmId?: string;
}): Rival | undefined;
export declare function acceptSaleOffer(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
};
export declare function declineSaleOffer(s: GameState, bbl: string): GameState;
/** Why a set of standing instructions is not one a broker could act on, or null. */
export declare function saleInstructionsError(ins: SaleInstructions): string | null;
/**
 * TELL THE BROKER WHAT YOU WILL TAKE. Pass `{}` (or null) to withdraw the
 * instructions and take every call yourself again. Reads no dice.
 */
export declare function setSaleInstructions(s: GameState, bbl: string, ins: SaleInstructions | null): {
    s: GameState;
    err?: string;
};
/**
 * THE BROKER ACTS ON STANDING INSTRUCTIONS.
 *
 * Runs after the month's offers have landed. An offer at or over the owner's
 * number closes through acceptSaleOffer — the same waterfall, ledger lines,
 * deed-ledger close and exit record (and 1031) as a manual accept. An
 * offer under the floor is passed on through declineSaleOffer. Anything in
 * between is left on the desk as it always was.
 *
 * Draws no dice of its own, and does nothing at all on a listing without
 * instructions, so a game that never sets them runs the same month it did.
 */
export declare function applySaleInstructions(s: GameState, parcels: ParcelTable): void;
/**
 * INBOUND BROKERAGE.
 *
 * Twenty years of play produced five decisions. Not because the simulation was
 * wrong — a two-tenant building genuinely does not generate much — but because
 * the only deal flow that reached the player was a public tape they had to go
 * and read. That is not how this business works. Brokers call you, unprompted,
 * about a building that is not for sale, because they know what you own and
 * they want the fee.
 *
 * This is the existing off-market channel run in the other direction: it
 * writes an Approach exactly as walking up to an owner would, so the same
 * counter-and-close path applies. Nothing new to learn, and something to
 * think about most quarters instead of most decades.
 */
/**
 * How long the town takes to learn your name. No off-market call reaches a
 * principal before this, whatever the hazard says.
 */
export declare const FIRST_CALL_M = 24;
export declare function tickBrokerCalls(s: GameState, parcels: ParcelTable, bbls: string[]): void;
/**
 * COUNTER A BID ON YOUR OWN BUILDING (step 5 PR9: one rulebook, negotiation.ts).
 *
 * The buyer answers on its own book (firmAnswer): it takes your number when
 * it is inside its next bid, or when waiting a month for a lower one is worth
 * less than the chance the building goes to someone else; otherwise it comes
 * back on its own line, up from where it stood. One counter a month. Asking
 * high does not lose the buyer — it walks only at its own horizon with your
 * number past what the building is worth to it, which no screen shows. A
 * number it took is agreed (`countered`) and good for two months.
 *
 * A retrade is the buyer's number after diligence — it priced what it found —
 * and stands; so does an offer with no firm to ask (a leased fee).
 */
export declare function counterSale(s: GameState, parcels: ParcelTable, bbl: string, price: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
export declare function tickSales(s: GameState, parcels: ParcelTable, adjacency?: Adjacency | null): void;
export declare function tickListingAbsorption(s: GameState, parcels: ParcelTable): void;
export declare function setBroker(s: GameState, parcels: ParcelTable, bbl: string, on: boolean): {
    s: GameState;
    err?: string;
};
/**
 * THE EXCLUSIVE, ACROSS THE WHOLE BOOK.
 *
 * The same argument as `setOpsPolicy`: whether the house works your phones is a
 * standing decision about how you run buildings, and a principal with twenty
 * deeds takes it once. Doing it per building meant twenty clicks for one policy,
 * and it is the same fee on every one of them.
 *
 * Multifamily is skipped rather than refused, because a mixed book is the normal
 * case and an error on the one apartment block should not stop the other
 * nineteen — the engine already says a broker does not work flats.
 */
export declare function setBrokerAll(s: GameState, parcels: ParcelTable, on: boolean): {
    s: GameState;
    err?: string;
    msg?: string;
};
export declare function startRenovation(...a: Parameters<typeof startRenovationUncapped>): ReturnType<typeof startRenovationUncapped>;
declare function startRenovationUncapped(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
};
export { assetValue };
/**
 * GOING BACK TO ONE BIDDER (step 5 PR9: one rulebook, negotiation.ts).
 *
 * Best-and-final puts the whole list in the room on the same day; this is the
 * private call to one number. The bidder answers on its own book
 * (firmAnswer): it takes your number, or comes back up its own line, or —
 * only at its horizon with your number past what the building is worth to it
 * — walks. The rest of the list never hears about it. One call a month to
 * each bidder; after a best and final its number is its final.
 */
export declare function counterBid(s: GameState, parcels: ParcelTable, bbl: string, index: number, price: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** Your price put to every bidder who can still be countered this month and is under it, all in the same moment. */
export declare function counterAll(s: GameState, parcels: ParcelTable, bbl: string, price: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * A NEW NUMBER ON THE SAME SIGN.
 *
 * Repricing used to mean delisting and relisting, which throws away the
 * campaign, the bid list and every month the building has been on the market.
 * No seller does that; they ring the broker. What it costs is what it costs in
 * life: a cut tells every bidder you are motivated, and a raise mid-campaign
 * loses the buyers who were nearly there.
 */
export declare function repriceListing(s: GameState, parcels: ParcelTable, bbl: string, ask: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * What pressing a closing's button would do, run on a copy: why it would be refused, or the loan it signs. `args` is the
 * action's own arguments after (game, parcels), as JSON text, which keeps an object's keys in the order they were written.
 */
export declare function closingCheck(s: GameState, parcels: ParcelTable, action: "closeDeal" | "buyOffMarket" | "refinance" | "placeMezz" | "startDevelopment" | "startAdaptiveReuse" | "clearAndDemolish" | "clearAndConvert" | "assembleLots" | "clearAndBuild" | "offerGroundLease" | "openFacility" | "acceptPrivateBorrowQuote", args: string): {
    err: string | null;
    principal?: number;
    ratePct?: number;
    allInPct?: number;
    over?: LoanOver;
    /** what it takes from your cash and credit line today; none for a fund building */
    spent?: number;
    /** the credit line as this closing leaves it, when any of it is drawn: the new loan counts against its limit */
    line?: { drawn: number; limit: number };
};
/** What has moved this lender's loan on a building under contract since the price was agreed, with the figures; null when nothing has. */
export declare function loanSinceAgreed(s: GameState, parcels: ParcelTable, bbl: string, product: string): string | null;
