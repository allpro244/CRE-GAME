import type { ParcelTable } from "@/data/types";
import type { GameState } from "./types";
/** A rival's net equity — gross assets as marked, less debt, plus cash. The one expression. */
export declare const rivalEquity: (m: {
    aum: number;
}, r: {
    debt: number;
    cash: number;
}) => number;
export interface Standing {
    rank: number;
    of: number;
    equity: number;
    leader: {
        name: string;
        eq: number;
        me: boolean;
    };
    /** The firm one place above you, when there is one. */
    above: {
        name: string;
        eq: number;
    } | null;
    /** The live firms' median equity, the player excluded. */
    medianRival: number;
}
/** Your place on the street by equity, among the firms still trading. */
export declare function streetStanding(s: GameState, parcels: ParcelTable, nwKnown?: number): Standing;
export interface YearMark {
    y: number;
    m: number;
    nw: number;
    rank: number;
    of: number;
    medianRival: number;
    holdings: number;
    above?: string;
    tier?: number;
}
/**
 * THE DECEMBER CLOSE, KEPT. Called from the tick on the same month the
 * balance sheet is stamped; also writes the opening mark the first time it
 * runs, so year one has a start. Mutates `s`.
 */
export declare function stampYearMark(s: GameState, parcels: ParcelTable, nw: number): void;
export interface YearReview {
    y: number;
    year: number;
    nw0: number;
    nw1: number;
    nwPct: number;
    rank0: number;
    rank1: number;
    of: number;
    streetPct: number;
    cashFromBuildings: number;
    overhead: number;
    taxes: number;
    bought: number;
    sold: number;
    deedsIn: number;
    deedsOut: number;
    leases: number;
    milestones: string[];
    next: {
        label: string;
    } | null;
    verdict: string;
    /** The firm you climbed past, or the one that climbed past you. */
    passed: string | null;
    passedBy: string | null;
    tier0: string | null;
    tier1: string | null;
    /** The building whose income grew most over the year, and the one that emptied most. */
    star: {
        bbl: string;
        noi0: number;
        noi1: number;
    } | null;
    worry: {
        bbl: string;
        occ0: number;
        occ1: number;
    } | null;
    /**
     * THE COMPETITORS' YEAR (COMPETITORS_PLAN.md §7): the biggest purchase a
     * competitor made, the firms that went under, and the ones that raised.
     */
    street: {
        deal: {
            buyer: string;
            address: string;
            price: number;
        } | null;
        failed: string[];
        raised: string[];
    };
}
/**
 * THE YEAR, TOLD BACK. Everything on it was already on the books: the marks
 * above, the year's ledger, the exits and deeds dated inside it, the
 * milestones stamped inside it. Null until the year has closed.
 */
export declare function yearReview(s: GameState, y: number, milestoneList: {
    id: string;
    label: string;
}[], startYear: number): YearReview | null;
export declare function ordinal(n: number): string;
/**
 * WHAT IS WORTH A LOOK ON THE TAPE: listed buildings whose going-in yield
 * beats the cheapest money a desk will write against them — positive
 * leverage, the first test any buyer runs. The same two numbers the
 * financing card sets side by side (the in-place NOI at the ask, and the
 * cheapest all-in coupon of a desk that will lend); no opinion of its own.
 */
export declare function positiveLeverage(s: GameState, parcels: ParcelTable): {
    count: number;
    of: number;
    best: {
        bbl: string;
        cap: number;
        coupon: number;
    } | null;
};
/**
 * WHAT A SKIP DID. Yr ▸▸ and ⏭ used to end on "A year passes." — twelve
 * months of leases, deeds and cash with nothing said about any of it unless
 * the run happened to close a December. This is the same count the year card
 * makes, over whatever window the clock actually ran: the months between two
 * states of the same campaign. Reads only; draws nothing.
 */
export interface PeriodRecap {
    months: number;
    dCash: number;
    /** stamped net worth at each end — the figure nwHistory already carries */
    nw0: number;
    nw1: number;
    leases: number;
    bought: number;
    sold: number;
    delivered: number;
}
export declare function periodRecap(a: GameState, b: GameState): PeriodRecap;
/** The firm's standing tier, where a state stands — for noticing a step up as it happens. */
export declare function firmTier(s: GameState): {
    tier: number;
    label: string;
};
/**
 * A FIRST BUILDING WORTH LOOKING AT. The year-one nudge said "buy a building
 * off the tape" and sent a newcomer to a page of fourteen rows with nothing to
 * say which one. This names one: the best going-in yield on the tape (in-place
 * NOI off the disclosed roll over the ask — the Marketplace's own sort) among
 * let buildings the firm could buy outright today, closing costs included.
 * A suggestion, not a verdict; the property file carries the rest.
 */
export declare function starterPicks(s: GameState, parcels: ParcelTable, purse: number, n?: number): {
    bbl: string;
    cap: number;
    cash: number;
    occ: number;
}[];
export declare function starterPick(s: GameState, parcels: ParcelTable, purse: number): {
    bbl: string;
    cap: number;
    cash: number;
    occ: number;
} | null;
/**
 * RETURNS TO DATE, DEED BY DEED — the exit card's equity multiple and IRR,
 * read on buildings still held. The ledger is the deed's own (s.deedCf: every
 * property dollar booked with its bbl); the terminal value is today's equity
 * at the mark every desk uses (ownedHoldingValue less the mortgage and the
 * mezz, the partner's share out), BEFORE selling costs — so it is labelled a
 * mark, not a sale. Deeds whose ledger is not the whole story (pooled in a
 * facility, bought before the ledger, vehicle deeds that are mostly the LPs')
 * report nothing rather than a wrong number.
 */
export interface DeedReturn {
    bbl: string;
    equityIn: number;
    cashBack: number;
    equityNow: number;
    multiple: number;
    irr: number | null;
    years: number;
    /** what this month alone has brought (or taken, under zero) so far, inside cashBack or equityIn */
    monthNet: number;
}
export declare function returnsToDate(s: GameState, parcels: ParcelTable): DeedReturn[];
/** The same on the live fund's own buildings, each of them whole: what its sale goes on the record with. */
export declare function fundReturnsToDate(s: GameState, parcels: ParcelTable): DeedReturn[];
/**
 * WHAT THE INVESTOR RECORD READS OF THE BOOK STILL HELD (reputation.ts
 * UNREALISED_WEIGHT). Deeds with their own ledger read their levered returns
 * (returnsToDate). A deed the ledger cannot speak for — pooled in the
 * facility, merged into a site, bought before the ledger — still has a price
 * paid and a mark: it reads the UNLEVERED multiple, today's value over its
 * cost basis, which understates a levered win and so errs low. Its size is
 * read at a typical 35% equity cheque. Fund deeds are the LPs' record.
 */
export declare function recordMarks(s: GameState, parcels: ParcelTable): DeedReturn[];
/** A cause of a change in net worth: engine-rs/src/month/nwwhy.rs CAUSES, in its order. The first seven are a building's. */
export type NwCause = "rent" | "leasing" | "values" | "loans" | "building" | "deals" | "partners" | "taxes" | "overhead" | "lending" | "fund" | "deposits";
export interface NwMoveDeed {
    bbl: string;
    address: string;
    held: boolean;
    /** by cause, whole dollars */
    by: number[];
    /** what January's appraisal put the change of value down to: market, leases, condition, first appraisal against the price */
    of: number[];
    sum: number;
}
export interface NwMove {
    /** The close of this month... */
    from: number;
    /** ...to the close of this one, or to now. */
    to: number;
    nw0: number;
    nw1: number;
    /** By cause, the firm's own line and every building's: they add up to nw1 less nw0. */
    by: number[];
    of: number[];
    firm: number[];
    deeds: NwMoveDeed[];
}
/**
 * WHY NET WORTH MOVED, from the close of month `from` to that of `to`, or to now where `to` is this month. Starts later than
 * asked where the record does. Null with no record, or where only whole years are kept and part of one is asked for.
 */
export declare function nwMove(s: GameState, parcels: ParcelTable, from: number, to: number): NwMove | null;
