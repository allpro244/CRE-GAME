import { type RollTerms, type Disclosure } from "./value";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { BuiltClass, CapPrint, Condition, Econ, GameState, Listing, Rival } from "./types";
import { type Room, type PlanOpts } from "./plans";
import { type PlanKind } from "./firmMind";
export { VALUATION_SD };
import { beliefSignals, VALUATION_SD } from "./beliefs";
export declare const bentIndex: (i: number) => number;
/** Points on the acquisition loan (streetLoanCost charges about one).
 *  [S~] Commercial origination fees run 0.5-1% of the loan amount (CommLoan,
 *  "Loan origination fees"; commercialrealestate.loans glossary); one point is
 *  the top of that range. */
export declare const LOAN_POINTS = 0.01;
/**
 * RENT GROWTH MEAN-REVERTS: annual rent-growth autocorrelation runs 0.5-0.7 in
 * US office and industrial series, so a growth surprise decays at
 * -ln(0.6) a year, and a Gordon buyer capitalises g0 x y/(y + kappa) of it.
 */
export declare const GROWTH_DECAY: number;
/** A firm's sealed bid in a room of `n`: its own number shaded for the competition (the derivation above). */
export declare const shadedBid: (max: number, n: number) => number;
/** A bid with nobody else in the room: a private approach to an owner who has not listed. */
export declare const loneBid: (max: number) => number;
/** For the Rust port's table generator (tools/rs-tables.mjs); export only. */
export declare const PROPMARKET_K: {
    RENEW_P: Partial<Record<BuiltClass, number>>;
    LC_NEW: number;
    LC_RENEW: number;
    BEND: number;
    BEND_REF: number;
};
/** One building on the table, the parts of the underwriting that do not depend on who is bidding. */
export interface DealView {
    rec: ParcelRecord;
    bbl: string;
    k: BuiltClass;
    cond: Condition;
    condIdx: number;
    /** in-place contract NOI before property tax, $/yr */
    noiPre: number;
    /** stabilised NOI before property tax, $/yr */
    stabPre: number;
    /** of the shortfall to stabilised, the part that is space standing empty: what letting it adds, $/yr (value.ts leaseUpGapNoiYr) */
    vacGap?: number;
    /** the years this market takes to let space of the building's quality (proforma.ts leaseUpMonthsOf on its tier's vacancy) */
    toLetY?: number;
    /** the commission to let that empty space, $, once (value.ts letGapCommission): present with vacGap */
    fill?: number;
    /** the disclosed roll's leases and flats, for how long its gap lasts (value.ts rollTerms); absent where no roll is read (the steps, an undisclosed building) */
    roll?: RollTerms;
    /** the building's rent roll if it were ordinary, $/yr of face rent, read with `roll` (value.ts ordinaryRollRent) */
    ordRent?: number;
    /** the owner-borne property tax, as a share of value a year */
    tau: number;
    /** re-letting capital, $/yr */
    leaseCap: number;
    /** the capital plan the plant needs, $/yr (upkeepOf: on the building's replacement cost) */
    cx: number;
    /** deferred maintenance the buyer pays to bring the plant back to standard, $ once (dev.ts catchUpCapex) */
    catchUp: number;
    /**
     * the free rent the sitting roll has still to give, $ once (value.ts
     * remainingAbatement): the income above counts every lease at its contract
     * rent, so a buyer that keeps the tenants credits the months not yet burned
     * off, dollar for dollar, as the appraiser does (holdingValue). 0 where no
     * roll is read (the street's class income, the courthouse steps, a
     * stabilised reference building).
     */
    abate?: number;
    /** the street's loan: min(a x price, cap); the desk's rate, % */
    debtA: number;
    debtCap: number;
    rd: number;
    /** the desk's coupon at a share of the price, [ltv, rate %] rising to debtA — what a buyer borrowing less pays (streetRateAt) */
    rdCurve?: [number, number][];
    /** a special product's thinner buyer pool, points (products.ts capSpread) */
    prod: number;
    /** the dirt, for a buyer who builds */
    land: number;
    /** what buyers have seen of this building's submarket (tickLocBeliefs): a risk premium in points, and income growth against the class, a share a year */
    locPrem: number;
    locG: number;
    /** the share of its rentable feet let (value.ts inPlace; on the courthouse steps, what a building of its kind there lets) */
    occ: number;
    /**
     * WHAT HANDING IT OVER EMPTY WOULD COST: every lease bought out and the flats
     * emptied (value.ts vacantPossessionCost) on the roll the buyer has seen; on
     * a roll it has not seen, the let feet at the going rent for half the
     * class's lease term (a staggered roll's average remaining term), at the
     * same premium. A builder that would knock it down or convert it pays this
     * or waits for the leases to run off.
     */
    clearing: number;
}
/**
 * WHAT OWNING A BUILDING COSTS BEYOND ITS TAX, AS A BUYER DEDUCTS IT
 * (dealView, and a builder that keeps what it builds, plans.ts): the
 * re-letting capital its leases need, $/yr — the fit-out and commissions on
 * each lease that rolls, new and renewing, at the class's renewal odds — and
 * the capital plan that holds the line, $/yr (CAP_PLAN_RATE of the building's
 * replacement cost, scaled by how fast it wears; capPlanBillMo). `month` dates the
 * building's age. One reading for a standing building and a finished scheme.
 */
export declare function upkeepOf(rec: ParcelRecord, e: Econ, c: Condition, q: number | undefined, month: number, 
/** a standing building reads its own rent (apprRentPsfYr); a scheme not yet built, the model's */
standing?: boolean): {
    leaseCap: number;
    cx: number;
};
/**
 * WHAT KEEPING A FINISHED SCHEME COSTS BEYOND ITS TAX, the same for every firm
 * (dealView's reading of a new building, `asBuilt` on delivery): its
 * re-letting capital as a share of its stabilised income; the capital plan,
 * the product's cap spread and the location's risk premium, a share of value
 * a year; and its submarket's income growth against the class. A firm that
 * keeps what it builds values it on these (plans.ts builderMargin), as it
 * values every building it holds.
 */
export interface Upkeep {
    leaseShare: number;
    load: number;
    locG: number; /** the capital plan alone, $/yr (in `leaseShare`, with the re-letting capital) */
    cx?: number;
}
export declare function schemeUpkeep(e: Econ, asBuilt: ParcelRecord, stabNoi: number, month: number): Upkeep;
/** The street's permanent coupon at a share of the price, %: the bank desk's sheet (BANK_DESKS) at that leverage (debt.ts streetRateAt). */
export declare function streetPermRatePct(s: GameState, ltv: number): number;
export declare function dealView(s: GameState, rec: ParcelRecord, bbl: string, pRef: number, cond?: Condition, condIdx?: number, steps?: boolean, stabilised?: boolean, 
/** the roll its owner holds (leasing.ts ownerDisclosure): an owner reads its own paper where nothing is disclosed */
own?: Disclosure | null, 
/**
 * A READ THAT NEVER LOOKS AT THE LOAN (perf, 2026-12-07): a party's own read
 * of value (plans.ts ownRead) reads the income, the roll and the plant, never
 * the desks' loan, so a view struck only for it asks no desk: debtA, debtCap
 * and rd are 0 and there is no rdCurve. Never for a view a bid, a cheque or a
 * plan reads.
 */
noLoan?: boolean): DealView | null;
/** One bidder's temperament, as the underwriting reads it. */
export interface Bidder {
    id: string;
    /** -1 contrarian .. +1 extrapolator (a firm's mind.outlook.extrapolation) */
    lean: number;
    /** leasing effort, 1 = market: how much sooner than the market it lets (1 / mind.edge.leaseMonths) */
    lease: number;
    /** the most of the price it will borrow (its own covenant) */
    ltvCap: number;
    /** its equity premium over the bent index, points, after dry powder */
    eqPrem: number;
    /** what its credit record does to its coupon, points (rivals.ts spreadAdj: the expected-loss price of its record, step 9.08b) */
    fileSpread: number;
    /** a builder can always tear down: the dirt is its floor */
    builds: boolean;
}
/**
 * A FIRM AT THE BID DESK reads its own mind (step 10.13b): its required
 * return over the index (mind.premiumPp, the CAPITAL row's sourced range),
 * how it carries the trend it has seen (mind.outlook — which already prices
 * the cycle, so a contrarian's extra appetite when credit shuts is not added
 * again), its leasing team's record (mind.edge) and whether it builds. Its
 * local knowledge lives in its edge and in what its broker shows it
 * (beliefs.ts), not in a home-turf factor; and its valuation differs from
 * the next firm's through what it has seen and believes (beliefs.ts, plans
 * growthBelief) — not through a second, hashed error on top.
 */
export declare function bidderOf(s: GameState, r: Rival, _rec: ParcelRecord): Bidder;
export interface Underwriting {
    /** what the building is worth to this bidder, $ */
    V: number;
    /** its blended cost of capital, its equity target, its debt rate, the debt share, the growth it underwrites — all shares a year */
    r: number;
    rE: number;
    rd: number;
    w: number;
    g: number;
}
/**
 * WHAT THE BUILDING IS WORTH TO THIS BIDDER.
 *
 *   V (r - g + tau + cx) = stabilised NOI - re-letting capital      (Gordon, on the capital stack)
 *   r = w rd + (1 - w) rE,   w = loan / V,   loan = min(a V, cap)
 *
 * plus the in-place income's gap to stabilised, held for as long as such gaps
 * last (GAP_CLOSE_YR, discounted at r). `g` is the contractual bump and
 * expected inflation over it (underwrittenGrowthPct), plus the share of real
 * growth a yield can capitalise when growth mean-reverts (GROWTH_DECAY) — its
 * class's ten-year record as buyers watched it, tilted by the firm's own lean
 * — and no more growth than the rent at which a rival would build next door
 * allows (siteHurdle; DiPasquale & Wheaton ch. 10).
 */
/** The desk's coupon on a loan of `ltv` of the price, read off the deal's curve (linear between its points). */
export declare function rdAt(v: Pick<DealView, "rd" | "rdCurve">, ltv: number): number;
export declare function valueTo(e: Econ, v: DealView, b: Bidder, rentSig?: ReturnType<typeof beliefSignals>): Underwriting;
/** The most this bidder pays: its value less the closing and the loan's points. */
export declare function maxPrice(e: Econ, v: DealView, b: Bidder, rentSig?: ReturnType<typeof beliefSignals>): {
    max: number;
    uw: Underwriting;
};
/** Run `fn` with each firm's line room read once (ROOM_MEMO). Only for passes that write no books. */
export declare function withRoomMemo<T>(fn: () => T): T;
export declare function affordable(s: GameState, parcels: ParcelTable, r: Rival, v: DealView, b: Pick<Bidder, "ltvCap">, keep?: number): number;
/**
 * THE EQUITY A FIRM HAS FOR ONE MORE CLOSING (affordable's own sum, as a
 * function): its cash less what its standing contracts already hold, what
 * its fund can call, and its line's room, less the reserve it keeps.
 * `exceptBbl` leaves that deed's own contract out. May be negative.
 */
export declare function equityRoom(s: GameState, parcels: ParcelTable, r: Rival, exceptBbl?: string): number;
/**
 * THE EQUITY ONE CLOSING TAKES at `price`: what `affordable` inverts. The
 * price and its closing costs, less the loan the deal carries — the lower of
 * its desk's advance and the firm's own leverage cap, or the desk's dollar
 * cap where that binds, and no loan at all where that comes to less than the
 * smallest one the desks write (MIN_ACQ_LOAN). [M: the inverse of affordable]
 */
export declare function equityNeed(s: Pick<GameState, "seed" | "month">, v: Pick<DealView, "debtA" | "debtCap">, r: Rival, price: number): number;
/** `afford`: the most the firm can fund at the table (affordable) — with `max`, its walk-away is the lower of the two. */
/**
 * THE STREET'S BEST BID TODAY (the property file's key figure): the top bid of a round at the ask, as a number, 0 where
 * no firm has one. The file reads only this of the round, so the interface asks Rust for the number, not for the
 * firms' whole records and underwriting.
 */
export declare function streetBestBid(s: GameState, parcels: ParcelTable, rec: ParcelRecord, li: {
    bbl: string;
    ask: number;
    cond?: Condition;
    condIdx?: number;
    /** Where no firm would send a bid today, the most any would offer (your building, or one with its rent roll shown). */
    near?: boolean;
}): number;
/** What that estimate is good to either side: the spread of buyers' own values (bidround.rs shade). About half of best bids land inside it (test/sale-page-after.mjs). */
export declare function bestBidRange(best: number): {
    lo: number;
    hi: number;
};
export interface Bid {
    r: Rival;
    max: number;
    bid: number;
    uw: Underwriting;
    afford?: number; /** its plan, as it says on the bid (plans.ts) */
    plan?: string; /** ...and which plan it is */
    kind?: PlanKind;
}
/**
 * A FIRM'S TEAM LOOKS AT SO MANY DEALS A MONTH (step 6.25; §5 teamOf L:
 * LOOKS_PER_CLOSE opportunities considered per close, Gompers, Kaplan &
 * Mukharlyamov 2016, at N closes a year), builders included (their L is sized
 * from their slots, dev.ts). A marketed listing is underwritten only on a
 * look: one the brokers sent it this month (planTapeLooks), one it is already
 * pursuing at this ask or lower (sticky), or, for a listing that comes to
 * market after the month's plan, a look left unplanned. A listing it read and
 * passed on is not re-read until the ask is cut (noteTapePass).
 * `peek`: asks without spending a look. Mutates the firm's look record
 * (r.looks). No draw.
 */
export declare const tapeLooks: {
    on: boolean;
};
export declare function tapeLook(s: GameState, parcels: ParcelTable, r: Rival, li: {
    bbl: string;
    ask: number;
}, peek?: boolean): boolean;
export declare function bidRound(s: GameState, parcels: ParcelTable, rec: ParcelRecord, li: Pick<Listing, "bbl" | "ask" | "distress" | "reserve" | "reason" | "receiverFor" | "loanBasis"> & {
    listedM?: number;
    open?: boolean;
    cond?: Condition;
    condIdx?: number;
    opening?: boolean;
    floor?: number;
    tape?: boolean;
}): {
    bids: Bid[];
    n: number;
    view: DealView | null;
};
/**
 * WHAT A FORCED SALE WOULD FETCH TODAY: the best bid the street would put on
 * it as a distress listing (a building), or the best builder's residual (a
 * lot), never above the mark. Zero when nobody in town would bid — which in a
 * shut credit market is the answer. This replaced a fixed 78 cents on the
 * dollar (DURESS_MID) wherever a firm under pressure weighs a sale against
 * handing back the keys.
 */
export declare function forcedSalePrice(s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string, mark: number): number;
/** The forced sale's best bid (forcedSalePrice) and the firm that made it — the buyer a foreclosure conveys to. */
export declare function forcedSaleBid(s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string, mark: number): {
    px: number;
    r?: Rival;
};
/**
 * WHAT A DISTRESSED OWNER'S BROKER TELLS IT TO ASK: what the best buyer in the
 * room thinks the building is worth (its `max`, shaded for the competition
 * the way a sealed bid is), never above the mark. NOT what that buyer can
 * pay today: a bid is the lesser of the two, and in a cash-poor street that
 * made the ask what the richest firm had in the bank — three firms valuing a
 * $3.4M block of flats at $2.6-3.6M bid $74K-194K, it listed at $194K, and the
 * tape read caps of 100-1,000% (measured, seed 7919). Cash decides who can
 * close (the listing still needs a bid at its reserve); it does not decide
 * what the building is worth. Zero when nobody in town values it at all.
 */
export declare function forcedSaleAsk(s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string, mark: number): number;
/**
 * A FORECLOSURE SALE: the receiver or the creditors put the deed to the room,
 * and it goes for the courthouse room's bid (below) — the named firms who
 * can close, against a seller who must sell today. This replaced a formula
 * (sponsor.ts distressPrice: 90 cents, less up to 22 for a credit crunch and
 * 8 for the cycle, floored at 62), which priced a fire sale without asking
 * whether anyone in town had the money.
 *
 * THE FORECLOSING CREDITOR BIDS ITS CLAIM (2026-11-28, playtest wave 2). At
 * a foreclosure sale the creditor may bid what it is owed without putting up
 * cash — a credit bid — and it takes the deed whenever nobody bids more. It
 * bids at most its claim (a bid over the debt is cash out of its own pocket)
 * and no more than the property is worth (the fair-value rule credits the
 * borrower that much against any deficiency in any case: a deficiency is the
 * debt less the GREATER of the sale price and fair market value [S: NY RPAPL
 * §1371(2); most states have a fair-value rule]). So the sale goes to a third
 * party only for a bid over min(mark, claim), and the borrower's surplus
 * exists only above the claim. With nobody over it the creditor takes title
 * at its credit bid: there is no surplus, and no comp, because nothing traded
 * at arm's length.
 *
 * This read the rule backwards: an empty room cleared at the full mark, paid
 * to the borrower, while a room with one low bid cleared at the bid — an empty
 * courthouse beat a bidder (seed 12007 month 8: 29 of 60 buildings cleared at
 * 100% of the mark, the 31 with a bid at 58-65%), and a low third-party bid
 * under the creditor's claim was taken although the creditor would have
 * outbid it. The rivals' foreclosure already paid surplus only over a third
 * party's bid (rivals.ts); now every foreclosure runs this one function.
 * `claim` is what the foreclosing creditors are owed, grossed up for the sale's
 * costs where the caller nets them (sim.ts, facility.ts). No new constant.
 */
export declare function foreclosureSale(s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string, mark: number, claim: number): {
    px: number;
    bid: boolean;
    winner?: Rival;
};
/**
 * THE COURTHOUSE ROOM'S PRICE (foreclosureSale; auction.ts runs the same room
 * for the player's lots): an open-outcry round over a building as the steps
 * see it, where each firm stays in up to its limit (`top` is the best one's)
 * and the winner pays the runner-up's limit or the `floor` (the credit bid),
 * whichever is higher (`px`). Nobody in the room: zeros.
 */
export declare function courthouseBid(s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string, mark: number, floor: number): {
    px: number;
    top: number;
    r?: Rival;
};
/** Why a named firm is selling — what sets how low it will go. */
export type SaleWhy = "duress" | "forced" | "voluntary";
/**
 * A NAMED SELLER'S TERMS, from its own situation.
 *
 *   duress     in arrears or over its covenant: it takes the best bid in the
 *              room (reserve 0) and lists at the appraisal.
 *   forced     a fund at the end of its life, a merchant exit, a book being
 *              cut back to its covenant: it must sell, but not for less than
 *              clears the loan on the building and the cost of selling.
 *   voluntary  it sells only at what the building is worth to it to keep, plus
 *              the gains tax a sale crystallises and the cost of selling —
 *              and lists at that number (step 10.19a).
 *
 * `keeping` narrows what keeping means: a fund in its extension (rivals.ts
 * windDown, step 6.11) keeps a building only on its income, until the
 * extension's end, and then sells at a forced seller's price.
 */
export declare function sellerTerms(s: GameState, parcels: ParcelTable | undefined, r: Rival, rec: ParcelRecord, bbl: string, mark: number, why: SaleWhy, grade?: Condition, keeping?: PlanOpts): {
    reserve: number;
    ask: number;
    inUse: number;
    read: number;
};
/**
 * WHAT PUTTING THE MONEY BACK TO WORK COSTS (2026-12-05). Money with no
 * planned exit (mind.holdYears null: a pension's or insurer's account, an
 * open-end fund, a REIT, a family, an operator, an occupier, a developer
 * that holds, offshore money) does not hand a sale's proceeds back to
 * anyone: it buys again, and the replacement costs it a buyer's closing
 * (month/closingcost.rs: legal, title, diligence) and the new loan's points at its
 * own leverage (LOAN_POINTS x mind.ltvTarget) on a building of the same
 * size. A sale is worth that much less to it than its price net of the
 * broker, the transfer tax and the revenue, so a long-hold owner does not
 * sell on a small difference of opinion [D: the round trip; S: Ghent, JFE
 * 2021 (RCA): direct and core owners hold a median ~12 years; Collett,
 * Lizieri & Ward 2003: holding periods lengthen with transaction costs].
 * Money that sells to pay its investors out (a closed-end fund, a
 * syndicator's deal, a merchant builder) or is winding down (exiting) does
 * not reinvest, and pays none of it. Measured before (tools/firm-iq.mjs,
 * three towns, 20 years): private operators sold 62% of their buys inside
 * three years and listed REITs 42%, each review listing a deed the month the
 * appraisal ran a few points over its own number plus the sale's costs.
 */
export declare function redeployCost(s: GameState, r: Rival, gross: number): number;
/**
 * A SHORT SALE: WHAT AN UNDERWATER OWNER'S LENDER TAKES (owner, 2026-12-01:
 * "a group in crippling debt, asking a 5 cap on a building underwater, and
 * they refuse to negotiate"). A firm whose building no longer covers its loan
 * cannot clear the loan from a sale, and the street's income paper is
 * non-recourse (rivalDebt.ts settleSale): the shortfall is the lender's. So
 * the least the deed sells for is not the payoff but what the lender would
 * accept — and the lender accepts any price that beats its own alternative,
 * foreclosing: the cure period and the court (NOTICE_M + FORECLOSE_M, 20
 * months [S: Trepp]), the receiver's and lawyers' bill and the REO sale's
 * cost, the building's income collected meanwhile, all discounted at the
 * loan's own coupon [S: short-sale consent is granted when net proceeds beat
 * the lender's REO recovery; FDIC, Fannie Mae servicing guides]. Undefined
 * where the building covers its loan, or carries none.
 */
export declare const FORECLOSURE_COST = 0.06;
export declare function shortSaleFloor(s: GameState, r: Rival, rec: ParcelRecord, bbl: string, mark: number, noiYrPre?: number): number | undefined;
/**
 * THE SAME FLOOR FOR ANY DEBTOR (step 5, holderFloor.ts): `row` is the loan
 * on the deed — a firm's row (rowOn), a private owner's street loan, a city
 * loan in workout — whoever owes it. One formula, no new numbers.
 */
export declare function recoveryFloor(s: GameState, row: {
    balance: number;
    ratePct?: number;
} | null | undefined, rec: ParcelRecord, mark: number, noiYrPre?: number): number | undefined;
/**
 * WHAT THE COURT'S SALE RECOVERS, today: the building sold at its mark less
 * the sale's and the receiver's costs, plus the income collected over the
 * cure period and the court's calendar, discounted at the loan's coupon.
 * The lender takes its balance from it and the owner keeps any surplus.
 */
export declare function courtRecovery(s: GameState, row: {
    ratePct?: number;
}, rec: ParcelRecord, mark: number, noiYrPre?: number): number;
/**
 * A HOLDER UNDER NO PRESSURE ASKS ITS ANCHOR, AND ITS ANCHOR IS WHAT IT PAID.
 * A seller who would book a nominal loss against its own purchase price
 * lists above the expected price by a share of that loss: 25-35% of the gap
 * for owner-occupants, about half that for investors (Genesove & Mayer 2001,
 * QJE 116(4), Boston condominiums 1990-97) — 0.15 here, the investors' half
 * of the middle [S]. A seller with a gain asks the expected price. So in a
 * falling market the asks of recent buyers hold up and the bid-ask gap opens
 * from the holders who bought near the top, as the record shows (Bokhari &
 * Geltner 2011 find the same in commercial deals).
 *
 * The basis is the last price the deed traded at in this town (the property
 * log, `history.ts propertyTimeline`, which every recorded sale writes). A holder whose deed
 * has not traded since the record began has no nominal loss to avoid: it
 * bought decades ago, below any value the town now prints.
 *
 * It was the higher of today's appraisal and today's value restated at last
 * year's cap read: a market-wide anchor every holder shared, whatever it had
 * paid (FORMULA_LEDGER #23's first fix).
 */
export declare const LOSS_AVERSION = 0.15;
export declare function sellerBasis(s: GameState, bbl: string): number | undefined;
export declare function anchoredAsk(s: GameState, rec: ParcelRecord, value: number): number;
/**
 * THE LEAST A FIRM SHORT OF ITS OWN NUMBER MAY BID (bidRound, landBidRound;
 * owner 2026-11-27, playtest F7: "no bid may be its bank balance"): the
 * seller's own reserve — or, when the seller names none or takes any bid
 * (reserve 0: a firm under duress, propmarket.ts sellerTerms, rivals.ts
 * listUnderDuress; a round struck for a deed that is not listed), 92% of the
 * ask (88% on a lender's sale) [K: the tape's old floor, kept here only for
 * the purse rule]. A duress seller still takes a firm's OWN number however
 * low, since that is what the building is worth to the room; what it is
 * never offered is a purse. With the zero reserve read literally, a firm with
 * $47K could still bid $47K on a $5M building whose seller was under duress
 * — the one place the bank-balance bid survived.
 * A FIRM UNDER DURESS NAMES A RESERVE (rivals.ts duressReserve): the least
 * price at which the sale raises it cash. A purse is still never offered it
 * under the tape's floor — the higher of the two. Its listing is the
 * motivated seller's with no other reason given and no lender behind it.
 *
 * (Step 5 P1 took this rule out of listingReserve, where it priced every
 * listing that stamped no reserve; it bounds only purse bids now.)
 *
 * A FIRM UNDER DURESS NAMES A RESERVE (2026-12-04, rivals.ts duressReserve):
 * the least price at which the sale raises it cash, over which it takes any
 * bid. A purse is still never offered it under the tape's floor — the higher
 * of the two. Its listing is the motivated seller's with no other reason
 * given and no lender behind it.
 */
export declare function purseFloor(li: Pick<Listing, "ask" | "reserve" | "distress" | "reason" | "receiverFor" | "loanBasis">): number;
/**
 * The least the seller of a listing takes: the reservation every listing
 * stamps from its seller's own situation (step 5 P1; tools/reserve-sources.mjs
 * counts them by source) — a named firm's terms (sellerTerms), a private
 * holder's floor (holderFloor.ts), an owner in default's court floor
 * (defaultFloor), a lender's recovery on its claim (lenderReserve,
 * reoReserve), a lot owner's own belief, or 0 for a seller under duress who
 * takes the room's best bid. There is no fallback: the tape's 92% of the ask
 * (a lender's 88%) [K] that priced every unstamped listing is gone; a save
 * from before it stamps its listings in flight on load (save.ts
 * migrateListingReserves).
 */
export declare function listingReserve(li: Pick<Listing, "reserve">): number;
/**
 * A VOLUNTARY SELLER AT ITS FLOOR (step 6.09). A firm's voluntary listing whose
 * ask already stands at its reserve: the ask comes toward the room's best bid
 * a round at a time and never under the reserve, so here it can come no
 * further. When a round fails with the ask here, the market has answered and
 * the seller withdraws (firmDeals.ts reviewTape), as a willing seller
 * whose broker brings nothing at its price does, rather than sitting out the
 * rest of its LISTING_TERM_M. Compelled listings (fund life, merchant,
 * deleverage, receivers) are not voluntary and run to their term. The ask is
 * quoted to the $1,000, so at its floor it is the reserve or the reserve so
 * rounded [M].
 */
export declare function voluntaryAtReserve(li: Pick<Listing, "ask" | "reserve" | "reason" | "sellerId">): boolean;
export declare const TAPE_MONTHS = 36;
export declare const TAPE_MAX = 600;
/** The reference building a class's cap is quoted for: mid location, standard condition, market spec. */
export declare const CAP_REF_X: [number, number, number];
/**
 * THE CAP RATE A PRICE IMPLIES ON THE APPRAISER'S OWN INCOME. The appraiser
 * values the building at `mv` by capitalising its income at capRateFor plus
 * the owner's tax; a price that differs says the market's yield on that same
 * income is (cap + tau) x mv / price - tau. Null where the appraisal is the
 * dirt rather than the income (a teardown is not a cap-rate print).
 *
 * `mv` IS THE INCOME APPROACH, BEFORE THE MARKET CHECK (2026-12-02). Since
 * the appraisal was reconciled to what buyers pay (value.ts marketAdj, the
 * median of price over the raw appraisal), `marketAppraisal` is the raw
 * figure times that median, and a print read through it came out as
 * cap x median / (this price over raw): how a deal compared with the other
 * deals, never what it paid for the income. Every cap was then a fixed point
 * and the class read wandered with nothing holding it to price over income:
 * measured (tools/rent-collapse.mjs, metro run 2, years 31-33) the policy
 * rate at 6-7.5% with the flats' cap at 1.6% and the sheds' at 1.07%, and
 * (metro run 1) the flats' cap at 1.3-2% for eight years
 * (RENT_COLLAPSE_HANDOFF.md). The yield is read off the
 * income, so it is read off the raw appraisal.
 */
export declare function impliedCap(s: GameState, rec: ParcelRecord, bbl: string, price: number, cond: Condition, condIdx: number | undefined, parcels: ParcelTable): number | null;
/**
 * THE CAP RATE A PRICE IMPLIES ON A STABILISED BUILDING (the broker's survey):
 * its stabilised income before the owner's tax over the price, less that tax,
 * with impliedCap's guards (the income must be worth more than the dirt; a
 * print outside 0.5-40% is no print).
 */
export declare function surveyCap(s: GameState, rec: ParcelRecord, view: DealView, price: number): number | null;
/**
 * A BUILDING CLOSED (comps.ts recordComp calls this for every deed that moves:
 * the street, the player, the courthouse, the quiet treaty). Distress and
 * never-exposed sales are evidence at half weight, as an appraiser weights
 * them. Writes the trade to the cause ledger.
 */
export declare function printTrade(s: GameState, parcels: ParcelTable, rec: ParcelRecord, price: number, buyer: string, seller: string, cond: Condition, distress?: boolean, offMarket?: boolean, 
/** the plan the buyer bought it for, where a firm says (rivals.ts rivalBuys); only an income plan is a cap print */
plan?: PlanKind): void;
/** The round that closed: who was in the room and what the winner paid for its debt. */
export declare function noteRoundClosed(s: GameState, bbl: string, round: {
    bids: Bid[];
    n: number;
}, askCap: number | null): void;
/** A round that did not close: the best bid is evidence, at half weight; no bid at all is counted. */
export declare function noteRoundFailed(s: GameState, parcels: ParcelTable, rec: ParcelRecord, li: Listing, round: {
    bids: Bid[];
    n: number;
    view: DealView | null;
}): void;
/**
 * THE APPRAISERS' INDEX: A TIME-DUMMY HEDONIC GRID, READ BY AN APPRAISER WHO
 * WEIGHS EACH NEW COMP AGAINST WHAT IT ALREADY KNEW (PROOF.md #6).
 *
 * WHAT WAS WRONG. A class's cap was the weighted median of a year of prints
 * restated through a ridge fit on the same three years of tape. With 3-13
 * prints a class a year and a print's own scatter about the grid measured at
 * 0.26-0.34 in log cap (2 seeds x 50 years), that median moves ~0.13 in log a
 * year on noise alone — 0.7-1.9 points a year against 0.2-0.5 in NCREIF/RCA —
 * while the market under it moved 0.05-0.12 (method of moments on the year
 * means, same runs). And a grid fitted to 30-odd prints with condition's
 * spread at 0.13 has a standard error on its condition slope of ~0.4: its
 * sign was a coin (econ.capFit "better buildings get higher caps").
 *
 * THE GRID is the time-dummy hedonic regression transaction indices use
 * (Fisher, Geltner & Pollakowski 2007, the MIT/NCREIF TBI; MSCI/RCA's hedonic
 * series): log cap on location, condition and spec, with a free level every
 * calendar year so the characteristics are priced within years and never by
 * a market that moved, fitted on the whole record (the TBI's full sample),
 * kept as running sums. It also prices WHAT KIND of evidence a print is — an
 * unclosed round's bid-ask midpoint, a broker's indication, a distress or
 * never-listed sale, a seller under compulsion (a fund at the end of its
 * life, a merchant builder's exit, a non-core trim, an estate, a receiver —
 * sellerTerms "forced") — so a year rich in failed rounds or forced sellers
 * does not read as a market that moved, and a slope is not a seller's
 * situation (the selection the median could not see). Measured on that grid
 * (2 seeds x 50 years): condition's slope is near zero for office, retail
 * and flats in the prints themselves — bidders priced condition only through
 * the income the appraiser already capitalises (dealView's capital plan read
 * age and spec, not condition; it now also deducts the deferred maintenance a
 * building below standard carries, dev.ts catchUpCapex) — and clearly
 * negative for industrial.
 * The ridge (RIDGE, a shape parameter: about ten prints spread across the town
 * to trust a slope halfway) is the prior that there is no adjustment until
 * the prints show one; +/-2 is a guard only.
 *
 * THE READ is the appraiser's own updating (Quan & Quigley 1991, "Price
 * formation and the appraisal function in real estate markets", JREFE 4;
 * Geltner 1993, JRER 8): each comp, restated to the reference building, moves
 * the read by its reliability against how far the market can have moved since
 * the read was last informed — gain = P / (P + s2/w) — and an outlying comp is
 * weighed at the edge of what is plausible rather than taken at face value
 * (Huber's k = 1.345, the robust Kalman filter of Masreliez & Martin 1977).
 * This IS appraisal smoothing, and it is the appraisers' behaviour, not a dial
 * on the number: s2 is the prints' measured scatter about the grid, and how
 * far the market moves in a year is measured off the appraisers' own record —
 * the year means' squared changes less their sampling noise — starting from a
 * prior worth Q_PRIOR_YRS years of record. The windows (12/24/36 months) say
 * how thin the evidence is and give the raw median the read is compared with.
 */
export declare const RIDGE = 0.4;
/**
 * The prior on a class's true year-on-year move in log cap: about 0.10, the
 * order of the transaction-based (unsmoothed) commercial index's annual
 * volatility (Geltner, Miller, Clayton & Eichholtz, Commercial Real Estate
 * Analysis and Investments, ch. 25: the TBI ~10%/yr against NCREIF's ~5-6%).
 * Worth Q_PRIOR_YRS years of the appraisers' own record (a shape parameter);
 * after that the record speaks.
 */
export declare const CAP_Q0 = 0.1;
/** Land's: commercial land prices swing about twice as hard (Nichols, Oliner & Mulhall 2013, JUE 73: US commercial land prices fell about half in three years after 2007). */
export declare const LAND_Q0 = 0.2;
export declare const Q_PRIOR_YRS = 5;
/** Huber's tuning constant (Huber 1964): 95% efficiency at the normal. A statistical constant, not a fit. */
export declare const HUBER_K = 1.345;
/** E[psi(Z)^2] for Huber's psi at HUBER_K, Z standard normal: the consistency factor of the Huber scale (a statistical constant).
 *  [M] = 2Φ(k) - 1 - 2kφ(k) + 2k²(1 - Φ(k)) at k = 1.345 ≈ 0.710. */
export declare const HUBER_PSI2 = 0.7102;
/** Closed years' means kept for the volatility record. */
export declare const YRS_KEPT = 40;
/** The standard lot a land read is quoted for: 25 x 100 ft, the Manhattan standard lot.
 *  [S~] the 25 x 100 ft city lot laid out under the Commissioners' Plan of 1811. */
export declare const LAND_REF_LOT = 2500;
/** A print restated to the reference building through the grid the class's last read used (for the screens and the tests). */
export declare function capPrintAtRef(e: Econ, p: CapPrint): number;
export declare const CLASS_WORD: Record<BuiltClass, string>;
/**
 * EACH CLASS'S CAP RATE, READ OFF THE TAPE, monthly (tickEcon). The read is
 * the appraisers' index (above: every print restated through the hedonic grid
 * and weighed as it arrived); the window says how thin the evidence behind it
 * is. The window is a year; with fewer than MIN_EVIDENCE prints' worth of
 * evidence it widens to two years, then three, and the window's own median
 * restated to the reference is published beside the read (`raw`); with none
 * in three years the read stands where the last evidence left it, and says
 * so. A cap rate is never set here — only read.
 *
 * MIN_EVIDENCE is five: an appraiser wants three to five comparable sales
 * (Appraisal Institute practice), and a median of three implied caps that
 * each carry a bidder's own idiosyncrasy moved office two and a half points in
 * a year in a measured run. Widening the window instead trades that noise for
 * lag, which is what a thin market is.
 * [S~] Fannie Mae Selling Guide B4-1.3-08: an appraisal must report at least
 * three closed comparable sales; five sits at the top of the usual 3-5.
 */
export declare const MIN_EVIDENCE = 5;
export declare function tickCapRead(s: GameState): void;
/**
 * WHAT BUYERS SEE OF EACH SUBMARKET, monthly. The street's stock is kept in
 * ten quality bands per class (bands.ts — the address and the building
 * blended), each with its own occupancy and its own rent swing. A buyer
 * watching the town sees each band's income (rent swing x occupancy) move,
 * and remembers two things: how it has grown against the class, and how
 * much it has swung. Nobody tells it that the edge of town is risky; it has
 * watched the edge of town empty first in every glut (bands.ts: absorption
 * leaves from the bottom of the scale).
 *
 * WHAT IS MEASURED IS A YEAR'S CHANGE (2026-11-29). This read each band's
 * month-on-month change in log income against the class and called its
 * variance x 12 the annual volatility, which is the annual figure only for a
 * random walk. A band's income is not one: its occupancy flickers as single
 * tenants move and comes back, so most of a month's change undoes itself
 * within the year. Measured on seed 12007 (144 months), the variance of the
 * annual change over 12 x the monthly one — the variance ratio of Lo &
 * MacKinlay (1988, RFS 1) — ran 0.32-0.65 in the office and industrial bands
 * that hold most of the stock: the volatility RISK_PRICE prices was read
 * 1.2-1.8x too high. Each band's change against the class is now the change
 * over twelve months, taken every month (the overlapping annual change), and
 * its square is the annual variance with no scaling at all.
 *
 * ...AS A SYMMETRIC GROWTH RATE, NOT A LOG (2026-11-29). A band with stock
 * and none of it let has no log income; it was logged at the 1e-6 guard, a
 * fall of 13.8, and on the first month — with no scale yet to weigh it
 * against — that entered whole: one thin industrial band (2% of the stock)
 * remembered a swing of 3,322 points a year at month 3 and still 286 at
 * month 144, charging its buildings 18.7 points of yield and moving every
 * other band's centre with it (seed 12007). The change is now Davis,
 * Haltiwanger & Schuh's growth rate (Job Creation and Destruction, 1996):
 * (x1 - x0) / ((x1 + x0) / 2), the log change to second order, bounded at
 * +/-2 where a band empties or fills from nothing — a fact about the band,
 * with no guard constant in it. And no change enters without a scale to
 * weigh it against: before a band has one, the class's own spread of
 * annual changes that month is the scale.
 */
export declare function tickLocBeliefs(e: Econ): void;
/**
 * THE OPENING, BEFORE ANYTHING HAS TRADED: the broker's survey of every class,
 * run at newGame once the street exists (sim.ts). The provisional rates it
 * replaces (CAP_BASE) are only the appraiser's guess for the opening books the
 * firms bring with them. Two passes, because the appraiser's income the
 * survey reads through depends on the rate it is reading.
 */
export declare function openingCapSurvey(s: GameState, parcels: ParcelTable): void;
/**
 * THE BROKERS' SURVEY, EVERY QUARTER, EVERY CLASS (sim.ts, monthly; each
 * class on its own month of the quarter): six indications, half weight each
 * — about one and a half trades' worth of evidence. The investor surveys the
 * appraisers read (PwC Real Estate Investor Survey, RERC, CBRE's cap rate
 * survey) are quarterly or half-yearly and cover every major class whether
 * or not it traded [S]. The prints are the bidders' own numbers; nothing
 * here is a formula for a cap.
 * WHY EVERY CLASS (2026-11-07): the survey ran only for a class with no
 * print in a year, so a class that traded read only its tape — the closed
 * trades cut off at the sellers' reserves (the high-bid tail) and the failed
 * rounds printed at the midpoint of bid and the seller's ask, which is the
 * read itself. Held at +1.85pp on the ten-year, the bidders' prices fell
 * 19-20% while the office read fell 0.4-0.6pp over three years (seeds
 * 11/22): backwards. With the survey every quarter the read moves +0.5-1.1pp,
 * about 0.3-0.6 of the ten-year's move (Chervachidze & Wheaton 2013).
 */
export declare function tickBrokerSurvey(s: GameState, parcels: ParcelTable): void;
export interface PackageBid {
    r: Rival;
    /** the firm's own number for the whole book, and its bid */
    max: number;
    bid: number;
}
/**
 * WHO CAN BUY A WHOLE BOOK, AND FOR WHAT (step 7b). Every firm with a track
 * record values the package building by building on its own underwriting
 * (the same numbers it bids on the tape) and shades for the room — and then
 * has to write the cheque itself: its account, its corporate line and the
 * desks' loan on the book (owner's decision: no fund raise, no joint venture
 * for now). When nobody can, there is no bid; that is the market.
 *
 * There is no size discount. A book trades back from the sum of its parts
 * only because the list of people who can write the cheque is short, and
 * shorter in a bad year, when the desks cut the advance.
 */
export declare function packageBids(s: GameState, parcels: ParcelTable, bbls: string[], sellerId?: string, _distress?: boolean): PackageBid[];
/**
 * WHAT A FIRM WOULD PAY FOR A LOT, ON ITS OWN BOOKS.
 *
 *   A BUILDER bids its own residual: the street's best scheme for the lot
 *   (landRead — highest and best use, the envelope, the queue it waits in),
 *   with the margin taken at THIS firm's number (plans.ts builderMargin) instead of the
 *   trade's. The scheme's own wait and carry are kept: they are facts about
 *   the lot, not the firm.
 *   A LAND BANKER, whether or not it also builds, bids the option: the residual at the
 *   rents a holder expects at the next peak, discounted for the wait
 *   (landRead's holder bid), or the builder's residual where that is higher.
 *
 * Nobody here bids the map's texture: that number is the appraiser's, and it
 * is what the prints test.
 */
export declare function landMaxPrice(s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord, room?: Room): number;
/** What a land fund prices off: its rent view, its equity target, its leverage, its file. */
export interface BankerView {
    id: string;
    lean: number;
    eqPrem: number;
    ltvCap: number;
    fileSpread: number;
    /**
     * A FIRM PRICING THE WAIT ON ITS OWN NUMBERS (plans.ts land_bank): its rate
     * on the lot's own cash flows (decimal, nominal; no debt blended in — how it
     * finances the dirt does not change what the dirt is worth to it), its
     * year-one real rent growth for a class, and the latest it can sell, years
     * (a closed-end fund's remaining life; null = it can wait). Read in place
     * of eqPrem, ltvCap and lean.
     */
    own?: {
        rate: number;
        growth: (k: BuiltClass) => number;
        maxT: number | null;
    };
}
export declare function bankerViewOf(s: GameState, r: Rival, rec: ParcelRecord): BankerView;
/** A fund being raised, before it has a sheet: the land banker's equity target, no lean, its leverage. */
export declare function entrantBankerView(): BankerView;
/**
 * WHAT A LOT IS WORTH TO SOMEBODY WHO WILL HOLD IT FOR A BUILDER.
 *
 * A land banker does not build. It buys dirt today and sells it to the builder
 * who will put a building on it — this year if one would pay more than it is
 * worth held, or in some later year when rents have grown into it. So its
 * number is the best, over the years it can wait, of:
 *
 *   the builder's residual in year T, at the rents the banker expects then
 *   (the street's own residual scheme for the lot, residualScheme, at today's
 *   costs and caps with rents grown by the banker's view), discounted at the
 *   banker's own cost of capital in real terms,
 *   less the property tax it pays on the lot while it waits.
 *
 * The rent view is the class's record as the street watched it (growthExp,
 * real), tilted by the firm's own lean on the last three years' rents, as in
 * valueTo, and decaying the way rent growth mean-reverts (GROWTH_DECAY): a
 * growth surprise is not carried for fifteen years. The cost of capital is the
 * firm's equity target over the bent index (entrantPremiumPp: a land fund is
 * private equity), with the land desk's half-advance at the firm's own
 * leverage. Nothing here reads the land level: when builders' prospects rise,
 * this number rises, and the dirt it buys prints it (tickLandRead).
 */
export declare function bankerHoldValue(s: GameState, r: Rival, rec: ParcelRecord, waitOnly?: boolean): number;
/** `waitOnly`: the lot's worth to a holder who does NOT sell this year — what a builder's bid has to beat for a banker to let it go. */
export declare function holdValueFor(s: GameState, bv: BankerView, rec: ParcelRecord, waitOnly?: boolean): number;
/**
 * A land bid round: builders and land bankers, each on its own number, shaded
 * by the room — or, short of that, what it can fund if that clears the
 * seller's floor; never its bank balance (bidRound, owner 2026-11-27).
 */
export declare function landBidRound(s: GameState, parcels: ParcelTable, rec: ParcelRecord, li: Pick<Listing, "bbl" | "ask" | "distress" | "reserve" | "reason" | "receiverFor" | "loanBasis"> & {
    floor?: number;
    tape?: boolean;
}): {
    bids: Bid[];
    n: number;
};
/** The scatter the land index weighs a print by now (log variance per unit weight: landS2), for the UI and the tests. */
export declare function landPrintScatter(s: GameState): number;
/**
 * A lot closed (comps.ts recordComp). `w` is its weight as evidence, by the
 * comps desk's own rule (comps.ts landEvidenceWeight): 0 for a distress sale,
 * less than 1 for a deed never exposed to the market, 1 for a marketed sale —
 * so the index and the comps desk read one tape at one set of weights.
 *
 * Two exclusions this used to make on its own are gone with the split: an
 * off-market deed was dropped outright (when only land bankers printed, at
 * half weight they took the level down 87% in 25 years), and so was a seller
 * against a deadline (a fund's exit, an estate: lots at 1-13% of appraisal
 * to a thin builder residual took the level 1.22 -> 0.04 in three years,
 * seed 1). Both measurements were made while this level set the floor under
 * every lot; it now sets nothing but the opening seed (value.ts readLand), so
 * the comps desk's rule, which already counts them, is the one rule.
 */
export declare function printLandTrade(s: GameState, rec: ParcelRecord, price: number, _buyer: string, w: number): void;
/** A land round that did not close: the best bid and the ask met halfway, at half weight — read only when sales are thin. */
export declare function noteLandRoundFailed(s: GameState, rec: ParcelRecord, li: Listing, round: {
    bids: Bid[];
}): void;
/**
 * THE TEXTURE LEVEL, READ OFF THE LAND TAPE, monthly (market.ts) — the same
 * rules as a cap rate: a year of prints, two or three when thin, stale when
 * there are none. It used to be set: rent against construction cost to the
 * 1.15, times the cycle, a vacancy discount and a bidders' term, closed 4% a
 * month (FORMULA_LEDGER #24, Removed).
 */
export declare function tickLandRead(s: GameState): void;
export declare function tickLandSurvey(s: GameState, parcels: ParcelTable): void;
/**
 * THE OPENING, BEFORE ANY DIRT HAS TRADED: the same survey, run at newGame
 * once the street exists (sim.ts), as the cap rates already are
 * (openingCapSurvey). The land level used to open at a formula — the opening
 * office rent over the construction cost, to the 1.15 — and the first
 * survey, six months in, then pulled it to what the street's builders and
 * land funds would actually bid: the town's land fell by about half in two
 * years in both towns measured (seed 99: $537M -> $254M; seed 20261: $453M ->
 * $274M) with nothing about the dirt changed, and every building marked at
 * its land fell with it. The survey's level is what every later read is
 * referenced to (zLand); now the opening is too. Where fewer than half the
 * sampled lots draw a bid the survey is not a level (as each year), and the
 * provisional opening stands.
 */
export declare function openingLandSurvey(s: GameState, parcels: ParcelTable): void;
/** For the UI: the read's line, numbers first. */
export declare function capReadLine(e: Econ, k: BuiltClass): string | null;
