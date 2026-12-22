/**
 * WHAT A PRIVATE HOLDER WILL SELL FOR (the competitor rebuild, step 5:
 * COMPETITORS_REBUILD_PLAN.md §14; design §3.1, "holder floor F").
 *
 * A holder sells when the money in hand after the sale is worth more to it
 * than keeping the building. Both sides of that are its own facts:
 *
 *   KEEP  K: the building's value to it in use (propmarket.ts valueTo), on
 *        its own kind of money's cost of capital (firmMind.ts CAPITAL, the
 *        same rows the firms are founded on), less the tax it would one day
 *        pay on a sale it has not made yet (the lock-in, Tdef).
 *   SELL N(P): the price, less the cost of selling (rivals.ts
 *        streetSaleCost), less the tax on the gain — the unrecaptured §1250
 *        slice at 25%, the rest at the capital-gains rate of the year, the
 *        net investment income tax from 2013 — or nothing, for a holder the
 *        code does not tax.
 *
 * Its floor is the least price at which selling beats keeping: F = N⁻¹(K −
 * Tdef). If a replacement it could exchange into is on the tape (§1031), the
 * tax need not be paid at all, and the floor is only the round trip's cost.
 * An estate has a stepped-up basis (§1014) and a tax bill with a date on it.
 *
 * Read only in this PR: nothing in the month calls it. It is what PR4 puts
 * under every holder listing in place of the tape's flat 92% of the ask
 * (propmarket.ts listingReserve). No RNG (tools/rng-discipline.mjs RNG_FREE).
 *
 * Tags: [S] a source, [D] derived from sourced values or the engine's own.
 */
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState, Rival } from "./types";
import { type DealView } from "./propmarket";
import { type CapitalSource } from "./firmMind";
import { type Holder } from "./owners";
/** The calendar year of a game month, with its fraction (month 0 is January of START_YEAR). */
export declare const yearOfMonth: (m: number) => number;
/**
 * CPI-U, US city average, annual averages (1982-84 = 100) [S: BLS series
 * CUUR0000SA0]. 2025 and 2026 are the latest prints and the projection
 * [S~]. It turns a statutory dollar amount of a year into real terms, and a
 * pre-game purchase into its nominal price.
 */
export declare const CPI_U: [number, number][];
/** CPI-U at a (fractional) year, geometric between the table's years; flat outside it. */
export declare function cpiAt(y: number): number;
/**
 * WHAT THE MARKET WAS WHEN A HOLDER OF RECORD BOUGHT. The town has no history
 * before the opening, so the price level a pre-record purchase was struck at
 * is the nation's, an exogenous input like CPI-U: the US commercial real
 * estate price index, nominal, annual average [S: Federal Reserve Financial
 * Accounts Z.1, FL075035503, FRED BOGZ1FL075035503Q, read 2026-12-10].
 */
export declare const CRE_PRICE: [number, number][];
/**
 * The REAL commercial property price level of a (fractional) year against
 * START_YEAR's: the index over CPI-U, each geometric between its years. 1.16
 * in 1980, 1.10 at the 1989 peak, 0.76 in the 1993 trough, 1.00 in 2000.
 * Flat outside the table, as cpiAt is: the index begins in 1946, and a
 * purchase before it is read at 1946's level [K: no series reaches further].
 */
export declare function realCreLevel(y: number): number;
/**
 * A STATUTORY DOLLAR AMOUNT IN THIS TOWN'S MONEY. The law sets it in the
 * year's dollars; this town's prices have their own path from START_YEAR
 * (market.ts dollarLevel). The amount is carried in real terms: its real
 * value in START_YEAR dollars, at this town's price level today. Amounts the
 * law indexes to inflation (the estate exclusion from 2027, §2010(c)(3) as
 * amended in 2025) are constant in real terms past the table's last year.
 */
export declare function statutoryDollars(amount: number, lawYear: number, s: Pick<GameState, "econ">): number;
/**
 * Who the revenue taxes on a sale, read off what the holder is. A
 * "partnership" is a fund vehicle that pays no entity tax (§701) and decides
 * on its returns before its investors' tax; it is not exempt, its investors
 * are taxed on their own returns, which are not the fund's cost.
 */
export type TaxStatus = "individual" | "corporate" | "exempt" | "reit" | "estate" | "partnership";
/**
 * A HOLDER'S TAX STATUS, from what its register name says it is (a public
 * fact). A pension board or an endowment is exempt [S: IRC §501(a), §115];
 * an investment trust is a REIT that distributes its gains and pays no
 * entity tax on them [S: §857(b)(3)]; a life office or an insurer is a
 * corporation [S: §11, §801]; a family, a partnership and a builder's LLC
 * pass their gains to individuals [S: §701]; an estate holds on a basis
 * stepped up at death [S: §1014].
 */
export declare function taxStatusOf(h: Pick<Holder, "kind" | "name">): TaxStatus;
/**
 * A FIRM'S TAX STATUS, read off its kind of money (firmMind.ts CAPITAL): the
 * entity that owns the deed and what the code taxes it as on a sale.
 */
export declare function capitalTaxStatus(c: CapitalSource): TaxStatus;
/** A firm's tax status: its mind's kind of money, or, before it has one, the kind it was founded as (firmMind.ts sourceOf). */
export declare function firmTaxStatus(r: Pick<Rival, "mind" | "capital">): TaxStatus;
/** The top capital-gains rate [S: §1(h); 20% to 5 May 2003, 15% to 2012 (JGTRRA 2003, extended), 20% from 2013 (ATRA 2012)]. */
export declare const capGainsRate: (y: number) => 0.15 | 0.2;
/** Unrecaptured §1250 gain, the depreciation taken, at 25% [S: §1(h)(1)(E), since 1997]. */
export declare const RECAPTURE_RATE = 0.25;
/** Net investment income tax on an individual's gain [S: §1411, from 2013]. */
export declare const niitRate: (y: number) => 0 | 0.038;
/** The corporate rate [S: §11(b); 35% top bracket to 2017, 21% from 2018 (TCJA)]. */
export declare const corpRate: (y: number) => 0.35 | 0.21;
/**
 * Tax per dollar of gain: `a1` on the slice up to the depreciation taken, `a2`
 * on the gain above it. An estate's gain is taxed at the rates people pay
 * [S: §641(a), §1(h); the net investment income tax reaches estates, §1411(a)(2)]
 * — on a basis stepped up at death (§1014), so there is little of it.
 */
export interface GainRates {
    a1: number;
    a2: number;
}
export declare function gainRates(status: TaxStatus, y: number): GainRates;
/** The tax on a gain G with D of depreciation taken. */
export declare function taxOnGain(G: number, D: number, r: GainRates): number;
/** What a sale at P puts in the holder's hand: P less the cost of selling (a share c), less the tax on the gain over the adjusted basis AB. */
export declare function netOfSale(P: number, c: number, AB: number, D: number, r: GainRates): number;
/**
 * The price that puts N in hand: netOfSale inverted. It is piecewise linear
 * and rising (every rate is under one), so each segment inverts in closed
 * form: no gain (x ≤ AB), the recapture slice (AB < x ≤ AB + D), above it.
 */
export declare function priceForNet(N: number, c: number, AB: number, D: number, r: GainRates): number;
/**
 * THE ESTATE TAX: the basic exclusion and the top rate by year [S: IRC
 * §2010(c), §2001(c); 2010 at the $5M/35% election; 2026 $15M (P.L. 119-21,
 * 2025), indexed from 2027]. The tax is taken at the top rate on the estate
 * over the exclusion: exact where the top bracket starts under the
 * exclusion (2002 on), a little high for a small estate in 2000-01 [D].
 */
export declare const ESTATE_TAX: [number, number, number][];
/** The exclusion (in this town's dollars today) and the top rate for a death in year y. */
export declare function estateTaxLaw(y: number, s: Pick<GameState, "econ">): {
    exclusion: number;
    rate: number;
};
/**
 * NEW YORK'S ESTATE TAX [S: NY Tax Law §952]. The basic exclusion amount by
 * year of death (§952(c)(2)(A): $1M to 31 March 2014, then the reform's
 * steps, indexed from 2019 — NYS DTF's published amounts, taken by calendar
 * year), the rate table of §952(b), and the cliff of §952(c)(1): the credit
 * is the tax on the exclusion amount, phased out as the taxable estate runs
 * from 100% to 105% of it, so an estate past 105% pays on every dollar.
 * Before the 2014 reform the tax was the old state-death-tax-credit table
 * over the $1M filing threshold on the whole estate [S~: read here as the
 * same table with the cliff at $1M]. New York has no portability. Past 2026
 * the exclusion and the brackets are held constant in real terms, as the
 * federal exclusion is (statutoryDollars) [D].
 */
export declare const NY_BEA: [number, number][];
/** §952(b): [over, base tax, marginal rate] in the law's dollars. */
export declare const NY_RATES: [number, number, number][];
/** New York's estate tax on a taxable estate of `GE` (this town's dollars) for a death in year y. */
export declare function nyEstateTax(GE: number, y: number, s: Pick<GameState, "econ">): number;
/**
 * THE TAX ON AN ESTATE OF `GE` (this town's dollars) at a death in month
 * `diedM`: New York's first (§952), then the federal tax at the year's top
 * rate on what is left over the exclusion, the state tax deducted (§2058)
 * and a first spouse's unused exclusion added (`dsue`, §2010(c)(4)), less
 * any administration expense the estate deducts (`deduct`: a Graegin loan's
 * interest, §2053, Estate of Graegin, T.C. Memo 1988-477) [S law].
 */
export declare function estateTaxOn(GE: number, diedM: number, s: Pick<GameState, "econ">, dsue?: number, deduct?: number): {
    ny: number;
    federal: number;
    total: number;
    rate: number;
    exclusion: number;
};
/**
 * THE EXECUTOR'S COMMISSION [S: NY SCPA 2307(1)]: 5% of the first $100,000
 * received and paid out, 4% of the next $200,000, 3% of the next $700,000,
 * 2.5% of the next $4M, 2% of the rest — on cash and on property the
 * executor sells, not on real property distributed in kind [S: Matter of
 * Tenney; Matter of Katz]. The schedule's dollars are the statute's, not
 * indexed, carried into this town's at the year of death [D].
 */
export declare const SCPA_2307: [number, number][];
export declare function scpaCommission(base: number, diedM: number, s: Pick<GameState, "econ">): number;
/** The estate tax is due nine months after death [S: §6075(a)]; an illiquid estate may be given twelve more [S: §6161(a)(1); Treas. Reg. 20.6161-1(a)(1)]. */
export declare const ESTATE_DUE_M = 9;
export declare const ESTATE_EXTENSION_M = 12;
/** Interest on tax paid late: the federal short-term rate plus three points [S: §6621(a)(2)]. */
export declare const underpaymentRatePct: (s: Pick<GameState, "econ">) => number;
/**
 * A HOLDER AS ITS OWN BIDDER, ON THE FIRM MODEL: its kind's return (its own
 * place in the row's premium range, drawn once off its register id) carried
 * to a return on the building's own cash flows by the law the firms use
 * (plans.ts assetRateOf), and valued unlevered at that rate — how it
 * finances the building does not change what the building is worth to it.
 * Its leasing and its builder's floor are its kind's (ownership.ts
 * holderBidder); it reads no forecast of its own and makes no committee
 * error on a building it has owned for years.
 */
export declare function holderKeep(s: GameState, h: Holder, view: DealView, bbl?: string, premiumOverride?: number): {
    K: number;
    r: number;
    capital: CapitalSource;
    premiumPp: number;
    revealed: boolean;
};
/**
 * THE PREMIUM A PURCHASE REVEALS (competitor rebuild step 8, design D4, PR
 * 8.04). A holder that has just paid P for a deed, plus its closing, has
 * shown that keeping the deed is worth at least that to it: had it wanted a
 * higher return, it would not have paid the price [D: revealed preference].
 * Its required return on this deed is therefore the highest premium in its
 * kind of money's range (firmMind.ts CAPITAL) at which its keep still covers
 * what it paid: p* = max{p in [lo, hi] : K(p) ≥ P·(1 + BUY_CLOSING)}. K falls
 * as p rises, so p* is found by bisection [M: 8 halvings of a one-point
 * range is under half a basis point]. A holder whose keep at the row's
 * lowest premium still does not cover the price overpaid: it is read at the
 * lowest premium and the record says so (tools/holders-report.mjs).
 *
 * Why it matters: without it, a buyer that paid the top of the market holds
 * the deed on the founded premium of whoever the register hashes to it, and
 * its floor can sit under what it just paid; the review then relists the
 * deed months after the purchase (relisting churn). With it, the floor of a
 * deed bought within the year is never under the price paid grossed up for
 * the round trip, F ≥ P(1+c_buy)/(1−c) (test/revealed-premium.mjs).
 *
 * Keyed by deed, not holder: a deed the register hands back to a hashed
 * holder after a resale gets a fresh read at that resale (design §1.1).
 * No RNG.
 */
export interface RevealedPremium {
    holderId: string;
    pp: number;
    m: number;
    px: number;
    overpaid?: boolean;
    held?: boolean;
    /** where even the row's lowest premium does not cover what it paid (or holds at): the keep it revealed over its model's, K(lo)·kx = P(1 + BUY_CLOSING) (8.05) */
    kx?: number;
}
export declare function revealPremium(s: GameState, h: Holder, bbl: string, view: DealView, px: number): RevealedPremium | null;
/**
 * WHAT HOLDING REVEALS (step 8 8.05). A holder found holding a deed when the
 * record begins (the opening, or the month an older save is first loaded)
 * bought it at the market at some point, and that purchase revealed what
 * every purchase does (revealPremium): its keep covers the price and its
 * closing. The price is the deed's value at the market of its in-service
 * year (realCreLevel, the US index [S]), not today's: its floor sits a round
 * trip over what it paid, F ≥ P(1 + c_buy)/(1 − c), and P differs from
 * today's value by how far the market has moved since it bought.
 * Without it the register's founded premiums put most of the opening's
 * holders a fifth under the market (their keep against the broker's value)
 * and the first year's reviews listed three deeds in four. No RNG.
 */
export declare function revealHolding(s: GameState, h: Holder, bbl: string, view: DealView, value: number): RevealedPremium | null;
/** The premium a holder revealed on a deed by buying it, or undefined (another holder's purchase, or none on record). */
export declare function revealedPremium(s: Pick<GameState, "holderPrem">, holderId: string, bbl: string): number | undefined;
/** The deed's last recorded sale (the public record): price and month, or null where it has not traded since the record began. */
export declare function lastSale(s: GameState, bbl: string): {
    price: number;
    m: number;
} | null;
/**
 * WHAT THE HOLDER PAID AND HAS WRITTEN OFF. A deed sold since the record
 * began has its price and date on the record. One that has not was bought
 * when the holder came into town, or when the building went up if that was
 * later; its price then is today's value at that year's real price level
 * (realCreLevel: the Federal Reserve's commercial property index over CPI-U
 * [S]), carried back by CPI-U. It was today's value in real terms, on the
 * long-run finding that commercial property holds its real value (Eichholtz
 * 1997) — true of the long run, and not of the year a holder bought in: the
 * real level ran 0.76 to 1.16 of 2000's over 1946-2000. Depreciation is straight
 * line over the class's life [S: §168(c), 27.5 and 39 years] on the
 * building's share of the basis (tax.ts depreciableBasis). Capital spent
 * since is not on any record a holder files publicly and is left out.
 *
 * Today's value in real terms is today's value over this town's own
 * inflation since the opening (econ.cpi), in this town's dollars. It was
 * over dollarLevel, which also divides by the town's units against the
 * reference table (econ.priceLevel, a choice of units drawn at the
 * opening, not a price change): a town whose dollars run at 0.3 of the
 * table's carried every pre-record basis back at 3.3 times its value
 * (step 5 PR11, test/firm-tax.mjs).
 */
export declare function holderBasis(s: GameState, rec: ParcelRecord, bbl: string, h: Pick<Holder, "since"> & {
    id?: string;
}, value: number): {
    B: number;
    D: number;
    AB: number;
    boughtM: number | null;
    inServiceY: number;
    yearsHeld: number;
};
export interface HolderFloor {
    holderId: string;
    status: TaxStatus;
    capital: CapitalSource;
    /** keep value, its rate, and the cost of selling as a share of price */
    K: number;
    r: number;
    c: number;
    B: number;
    D: number;
    AB: number;
    boughtM: number | null;
    yearsHeld: number;
    /** the prepayment penalty a sale now would pay on the deed's note (debt.ts streetPrepayPenalty, step 8 8.14): a cost of selling, so it is in F */
    prepay: number;
    /** the tax a sale at K would owe, the part of it a keeper expects to pay (present value), and the hazards that set it */
    taxAtK: number;
    Tdef: number;
    lambdaS: number;
    lambdaD: number;
    Ftax: number;
    /** the exchange floor and whether a replacement is on the tape */
    Fexch: number | null;
    exchange: boolean;
    estate?: EstateRead;
    F: number;
    route: "tax" | "exchange" | "exempt" | "estate";
}
export interface EstateRead {
    exitM: number;
    dueM: number;
    extended: boolean;
    taxable: number;
    exclusion: number;
    rate: number;
    /** what is left to pay once the bill is assessed, else the bill read ahead */
    tax: number;
    cash: number;
    shortfall: number;
    ratePct: number;
    monthsToSell: number;
    /** the interest this building's own sale would stop, to the due date while that lies ahead: what the wait takes off K */
    carry: number;
}
/**
 * THE HOLDER'S FLOOR ON ONE BUILDING. `view` is the deal as the street reads
 * it (propmarket.ts dealView); `book` is the holder's deeds, needed only for
 * an estate's bill (holdingsOf), and found if not given.
 */
export declare function holderFloor(s: GameState, parcels: ParcelTable, h: Holder, rec: ParcelRecord, bbl: string, view: DealView, value: number, book?: string[]): HolderFloor | null;
/**
 * A HOLDER'S READ OF ITS OWN DEED, for its keep and its floor: the deal on the
 * roll it holds (leasing.ts ownerDisclosure: the paper the deed conveys, which
 * a listing would hand the buyers), struck at its own read of what the market
 * pays (plans.ts ownRead, through the shop its id reads by: streetReader) —
 * the price only sizes the view's tax and loan. It was the class model's
 * building (nothing disclosed: today's occupancy at market rent, no leases)
 * struck at the conveyed appraisal, so a holder's keep and its read of the
 * market were two different buildings (owner, 2026-12-04: sellers decide on
 * their own read, never the appraisal). `value` is that read.
 */
export declare function holderView(s: GameState, rec: ParcelRecord, bbl: string, holderId?: string): {
    view: DealView;
    value: number;
} | null;
/** What a private holder's closing owes the revenue, and why. */
export interface HolderSaleTax {
    tax: number;
    status: TaxStatus;
    /** "none": a holder the code does not tax; "exchange": the gain deferred into a replacement (§1031). */
    route: "none" | "tax" | "exchange" | "estate";
    /** the net of the sale over the adjusted basis, the depreciation taken, and that basis */
    gain: number;
    D: number;
    AB: number;
}
/**
 * THE TAX A PRIVATE HOLDER PAYS AT ITS CLOSING (step 5 PR11). The same law
 * its floor nets, on the same basis: the price less the cost of selling, over
 * its adjusted basis (holderBasis), the depreciation taken at the recapture
 * rate and the rest at the year's capital-gains rate (taxOnGain). Its floor
 * priced the sale on paying this; now the closing pays it.
 *
 *  - A holder the code does not tax (a pension board, an endowment, an
 *    investment trust distributing its gains) pays nothing.
 *  - A holder whose floor, at the closing, goes through an exchange (holder-
 *    Floor route "exchange": a replacement it could put the proceeds into is
 *    on the tape, §1031) pays nothing now: the deferred gain rides into the
 *    replacement [S: §1031(a), §1031(d) carryover basis].
 *  - An estate holds on a basis stepped up at death [S: §1014(a)], and its
 *    depreciation since: its gain is the sale over the deed's value at the
 *    date of death, at the rates people pay [S: §641, §1(h), §1411(a)(2)].
 *    The death is dated where the floor dates it: the month the settlement
 *    began (s.holderExit, where the floor starts the §6075 clock), or, for an
 *    estate that has not begun settling, before the record (an estate on
 *    the opening register was one on day one): its value at the record's
 *    opening, carried in real terms as holderBasis carries a pre-record
 *    purchase [D]. For a death on the record, the deed's value as read now
 *    stands for its value at the death: the settlement runs at most
 *    ESTATE_DUE_M + ESTATE_EXTENSION_M months past it, and the street marks a
 *    private deed once a year (streetLoans.ts readHolders) [D]. A deed it
 *    came to after the death is on its cost.
 *  - A lot has no floor on this model (a lot's value to its holder is the
 *    builders' residual the land tape reads), so it has no exchange route to
 *    read and its holder pays.
 *
 * `value` is the deed's value as its floor reads it (conveyedValue); where the
 * deed conveys nothing (a lot folded into a site), the register's own
 * appraisal, else the price. A lender holds no deed on the register (its
 * result on a deed is its own book's). No RNG.
 */
export declare function holderSaleTax(s: GameState, parcels: ParcelTable, h: Holder, rec: ParcelRecord, bbl: string, price: number): HolderSaleTax;
/**
 * A LENDER'S FLOOR, FOR ANY DEBTOR: what it recovers by taking the building
 * through the court instead (propmarket.ts recoveryFloor, the formula
 * shortSaleFloor reads for a firm's row). Undefined where the building
 * covers its loan.
 */
export declare function lenderFloor(s: GameState, rec: ParcelRecord, bbl: string, mark: number, noiYrPre?: number): number | undefined;
/**
 * WHAT A LENDER SELLING A DEED TAKES (step 5 P1: every listing stamps its
 * seller's floor). A desk clearing a loan in workout, or holding a deed it
 * took for its debt (REO), takes a price whose net beats what the court's
 * route recovers on its claim (recoveryFloor, the formula shortSaleFloor
 * reads for a firm's row) and, where the building covers the claim, the
 * claim itself grossed up for the cost of selling: the `clear` a forced
 * seller's terms read (propmarket.ts sellerTerms) [D]. `claim.ratePct` is the
 * loan's coupon; a deed held as REO has no loan left, so the desk's money is
 * priced at the coupon it lends on such paper today (deskCouponPct) [D]: what
 * it gives up by holding the building instead of the loan.
 *
 * Never over the desk's own ask [D]: a lender lists at its mark (lenders.ts
 * reoAsk) and takes it. That is what listing at a price says.
 */
export declare function lenderReserve(s: GameState, rec: ParcelRecord, bbl: string, claim: {
    balance: number;
    ratePct?: number;
}, mark: number, ask: number): number;
/** A desk's coupon today on paper of this class (pricing.ts liveSpread over the index): the rate a REO's money is priced at. */
export declare function deskCouponPct(s: GameState, lender: string, land: boolean): number;
/** A desk holding a deed for its debt (REO): lenderReserve on the debt it took the deed for, at its own coupon today. */
export declare function reoReserve(s: GameState, rec: ParcelRecord, bbl: string, lender: string, owed: number, mark: number, ask: number): number;
/**
 * A PRIVATE OWNER IN DEFAULT (streetLoans.ts: a missed payment, a balloon it
 * cannot refinance). Its alternative to a sale is the court's: the lender
 * sells, takes its balance, and the owner keeps the surplus (courtRecovery).
 * So the owner takes a price whose net beats what the court would leave it,
 * and where the building no longer covers the loan its lender consents to a
 * price whose net beats its own recovery. Either way the floor is the
 * court's recovery, grossed up for the cost of selling. No new numbers.
 */
export declare function defaultFloor(s: GameState, row: {
    ratePct?: number;
}, rec: ParcelRecord, mark: number, noiYrPre?: number): number;
/**
 * WHAT A BUYER CAN READ ABOUT THE SELLER (design §5): the register's name and
 * kind, the tax status its name declares, the deed's last sale and its date,
 * how long it has held, and for an estate in settlement the filing and the
 * statutory due date. Nothing private: not its keep, its floor, its cash or
 * whether its cash covers the bill.
 */
export interface SituationCard {
    name: string;
    kind: Holder["kind"];
    status: TaxStatus;
    since: number;
    lastSale: {
        price: number;
        m: number;
    } | null;
    yearsHeld: number;
    estate?: {
        filedM: number;
        dueM: number;
        extensionUpToM: number;
    };
    listing?: {
        listedM: number;
        expiresM: number;
        monthsOn: number;
    };
}
export declare function situationCard(s: GameState, rec: ParcelRecord, bbl: string, h: Holder): SituationCard;
