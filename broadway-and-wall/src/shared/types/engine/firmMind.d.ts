import type { BuiltClass, GameState, Rival } from "./types";
/** Whose money it is. Each row of CAPITAL is one of these. */
export type CapitalSource = "pension_sma" | "core_open_end" | "reit_listed" | "reit_nontraded" | "value_add_fund" | "opportunity_fund" | "family_office" | "syndicator" | "private_operator" | "owner_user" | "merchant_builder" | "developer_owner" | "land_fund" | "cross_border";
/** What a firm's committee prices a plan at. */
export type TargetBasis = "unlevered" | "levered_irr" | "cost_of_space";
/** The plans a mandate may run (COMPETITORS_DATA_MODEL.md §4). */
export type PlanKind = "hold" | "lease_up_hold" | "lease_up_sell" | "reposition" | "convert" | "redevelop" | "assemble" | "occupy" | "land_bank" | "buy_debt";
export type BuildMode = "none" | "to_sell" | "to_hold" | "own_use";
export interface Box {
    /** The classes it may own; null = any. */
    classes: BuiltClass[] | null;
    /** Dirt: never, only to build on, or to bank for the builders. */
    land: "never" | "to_build" | "to_bank";
    /** The plans its mandate allows. */
    plans: PlanKind[];
    /** Whether it will buy a worn or obsolete building (a repositioning mandate), or only standard and better. */
    worn: boolean;
    /** Where an institution stands, 0 to 1, between the least and the most investors ask for a building under Class A. */
    grade?: number;
    /** How many years a firm with no date to sell by keeps what it buys: its own habit. */
    keeps?: number;
}
export type Horizon = {
    kind: "indefinite";
} | {
    kind: "closed_end";
    vintageM: number;
    investEndM: number;
    endM: number;
};
export interface Person {
    name: string;
    role: string;
    born: number;
    /** One line: where they came from. Display only. */
    from: string;
    /**
     * The month they took the seat, when it was after the firm's founding: a
     * successor (corporate.ts succession). Unset for a founding principal.
     */
    joinedM?: number;
    /**
     * The month this person dies (step 9.17), drawn once from the life table
     * (life.ts) conditional on their being alive when they took the seat, and
     * kept. Unset until first read (principalDiesM).
     */
    diesM?: number;
}
/**
 * THE AGE A PRINCIPAL LEAVES AT: 67 [S~: SSA full retirement age for people
 * born 1960 or later; a proxy for a principal's exit, not a measured
 * retirement age for real-estate principals]. When the last of a firm's
 * founding principals reaches it, the firm faces its succession case
 * (corporate.ts). Shared with step 8's people.
 */
export declare const RETIRE_AGE = 67;
/**
 * HOW OLD A FOUNDER IS (competitor rebuild step 9.10): the age at founding of
 * the people who start US firms with employees, mean 41.9 [S: Azoulay, Jones,
 * Kim & Miranda 2020, "Age and High-Growth Entrepreneurship", AER: Insights
 * 2(1), the headline mean over 2.7 million founders, 2007-2014; the design's
 * New York row, 41.4, was not verified and the national figure is used], with
 * a spread of 11.6 years [S~: the design's reading of the same paper's age
 * distribution, not verified here]. A normal law truncated below at 21, the
 * youngest a principal of a firm that raises or borrows is taken to be
 * [K: the age of majority plus a first job; the truncation cuts 3.6% of the
 * law's mass and lifts its mean to 42.85], by inverse CDF from one founding draw [M].
 */
export declare const AGE_MEAN = 41.9;
export declare const AGE_SD = 11.6;
/** A founder's age at founding from a uniform u in [0, 1) (inverse CDF of the truncated law) [M]. */
export declare function foundingAge(u: number): number;
export interface FirmMind {
    /** 1: founded before step 10 (checked once against its record on load, mindMigrate.ts); 2: founded or checked since. */
    v: 1 | 2;
    capital: CapitalSource;
    basis: TargetBasis;
    /** Its own required return over the loan index, points a year, on `basis`. */
    premiumPp: number;
    /** The leverage it runs at and the most it will ever carry (LTV, or LTC for a builder). */
    ltvTarget: number;
    ltvMax: number;
    /** How long it means to hold a deal, years; null = no planned exit. */
    holdYears: number | null;
    horizon: Horizon;
    build: BuildMode;
    box: Box;
    edge: Edge;
    outlook: {
        optimism: number;
        extrapolation: number;
    };
    people: Person[];
    foundedM: number;
}
export interface Edge {
    /** Its own crews: its hard cost against a general contractor's quote (1 = the GC's price). */
    buildCost: number;
    /** Its leasing team's record against the market: months to let and the rent it signs (1 = market). Moves with its leasing record each quarter (letRecord.ts, step 9.07). */
    leaseMonths: number;
    leaseRent: number;
    /** The finish its crews know (0 to 1), a builder's first: buildCost is what it pays there, and a contractor's price at any other. Unset: any finish. */
    spec?: number;
}
interface CapitalRow {
    label: string;
    basis: TargetBasis;
    /**
     * The required return over the loan index, points [lo, hi]. The industry
     * quotes targets as returns; this is the quoted target less the ten-year
     * Treasury when the survey was taken, so a firm's hurdle moves with rates
     * (risk premia, not absolute returns, are the stable quantity: Duarte &
     * Rosa 2015). [D: the targets in each row's comment less a 2.5-4% ten-year,
     * 2015-2023.]
     */
    premium: [number, number];
    /** LTV (LTC for builders): the target range and the ceiling. */
    ltv: [number, number, number];
    /** Planned hold, years; null = indefinite. */
    hold: [number, number] | null;
    /** A closed-end vehicle: [investment period, life], years; null = evergreen. */
    life: [number, number] | null;
    build: BuildMode;
    plans: PlanKind[];
    land: Box["land"];
    worn: boolean;
    /** How its money is pooled (CapitalPool). */
    pool: CapitalPool;
}
/**
 * HOW A KIND OF MONEY IS POOLED (step 10.07) [D: each row's vehicle
 * definition, above]:
 *   principal — the money is the principal's own (a family, an operator, an
 *               occupier's company);
 *   single    — one investor's mandate (a pension's or an insurer's separate
 *               account, a sovereign's or an offshore pension's direct book);
 *   pooled    — a commingled vehicle with many investors (an open-end fund, a
 *               REIT's shareholders, a closed-end fund's LPs);
 *   deal      — raised deal by deal from that deal's own investors and paid
 *               out at its sale (a syndicator, a merchant builder's or a
 *               developer's joint venture per job).
 */
export type CapitalPool = "principal" | "single" | "pooled" | "deal";
export declare const capitalRow: (c: CapitalSource) => CapitalRow;
/** How a kind of money is pooled (CapitalPool). */
export declare const poolOf: (c: CapitalSource) => CapitalPool;
/** An insurer or a pension fund by name is a separate account, not a commingled fund. */
export declare const SMA_NAME: RegExp;
/** An institution's money by its name: an insurer's or a pension's separate account, else an open-end core fund. */
export declare const institutionSource: (name: string) => CapitalSource;
/**
 * The firm's own place in a range, drawn once at founding (its character, not
 * a decision). A hash of the seed, the firm and the question: it never draws
 * from the game's RNG stream, so calling it cannot re-roll anything.
 */
export declare const founding: (s: Pick<GameState, "seed">, id: string, what: string) => number;
/**
 * The capital source a firm runs on: the kind of money it was founded as
 * (Rival.capital), else its mind's. Every firm is founded with one (step
 * 10.25), and an old save's is set on load from what it was cast as
 * (save.ts stripOldFirmFields, through mindMigrate.ts legacySource), so the
 * last fallback is only a hand-built record's.
 */
export declare function sourceOf(r: Pick<Rival, "capital"> & {
    mind?: Pick<FirmMind, "capital">;
}): CapitalSource;
/**
 * THE MIND_FLAT PLACEBO (step 9.00; step 9 design §11, item 8): a measuring
 * tool's switch, off in every game and in every save. Set on before a game
 * starts (tools read MIND_FLAT=1), every firm founds at the median of its
 * kind of money's ranges — its own place in each is 0.5, the median of the
 * uniform founding draw [M], and the leverage the roster dealt it is read at
 * that median too — so firms of one kind of money differ only by luck and
 * history. If the spread of firms' returns and its persistence do not
 * collapse toward the shuffled-label placebo with it on, the spread was luck,
 * not minds. The people keep their own draws: they are the story, never the
 * behaviour. Nothing reads it but foundMind.
 */
export declare const mindFlat: {
    on: boolean;
};
/** Found a mind for a firm: its kind of money's row, and its own place in each range. */
export declare function foundMind(s: Pick<GameState, "seed" | "month">, r: Rival): FirmMind;
/** Every living firm has a mind: founded the first time it is seen (a new firm, or one from an older save). No RNG. */
export declare function ensureMinds(s: GameState): void;
/**
 * THE MONTH THE FIRM'S CURRENT FUND CLOSED: its latest close on this street
 * (rivals.ts closeSponsorFund stamps `fundM`), else the month the firm opened,
 * else the month its mind was founded. A vintage, in the industry's word: the
 * month a closed-end fund closes and its term starts running [S~: the
 * vintage-year convention of Preqin and Cambridge Associates, the year of a
 * fund's first close or first call].
 */
export declare const fundVintageM: (s: Pick<GameState, "month">, r: Rival) => number;
/**
 * THE FIRM'S FUND CLOCK (step 6.05, defect D1). A closed-end vehicle runs
 * from its vintage through its investment period, life[0] years, to the end
 * of its term, life[1] years (the CAPITAL rows [S]); an evergreen one has no
 * end. Pure: a function of the firm's vintage and its kind of money.
 *
 * It never reads `fundEndM`. That is the month the LPs voted the investment
 * period off (tickRivals' review), and the old horizon took it for the end of
 * the fund's life: a fund whose period was cut at month 40 read as one that
 * must be sold out by month 40, and sellYears floored every hold it priced to
 * a year. The period's end does not move the term's end: an agreement's term
 * runs from the fund's closing, whatever ends its investment period early
 * [S: ILPA Model LPA (2020), "Term" and "Investment Period" are separate
 * clauses; an early end of the period, for cause or by LP vote, leaves the
 * term as written].
 */
export declare function horizonOf(s: Pick<GameState, "month">, r: Rival, capital?: CapitalSource): Horizon;
/**
 * Put the firm's mind on its current fund's clock (ensureMinds each month, and
 * closeSponsorFund the month a successor closes). Mutates the mind only when
 * the clock moved.
 */
export declare function refreshHorizon(s: Pick<GameState, "month">, r: Rival): void;
/**
 * THE FUND THAT BOUGHT THIS DEED (step 6.05, defect D2): its vintage. A
 * successor fund restarts the firm's clock for what it buys next, not for
 * what the old fund owns: each fund is its own partnership with its own
 * term and its own LPs, so the old fund's buildings are still sold by the old
 * fund's end [S: ILPA Model LPA (2020), "Term": a fund's term runs from its
 * own initial closing, extended only with its own LPs' consent]. The stamp (`deedFundM`) is the old fund's vintage, pinned on every
 * deed it holds when the successor closes (rivals.ts closeSponsorFund), or
 * the opening roster's backdated vintage (rivals.ts initRivals). A deed with
 * no stamp was bought by the fund the firm runs now.
 */
export declare const deedVintageM: (s: Pick<GameState, "month">, r: Rival, bbl: string) => number;
/** The month this deed's fund reaches the end of its term, before extensions; undefined for evergreen money. */
export declare function deedEndM(s: Pick<GameState, "month">, r: Rival, bbl: string): number | undefined;
/**
 * HOW LONG THE FIRM HAS HELD THIS DEED, months (step 6.06, D4): since it
 * bought it (`heldSince`, which every purchase and transfer stamps), or, for
 * a deed with no purchase on the record (the opening book), since the firm
 * opened (bornM), as the engine's other hold clocks read it.
 */
export declare const deedHeldM: (s: Pick<GameState, "month">, r: Rival, bbl: string) => number;
export declare const mindOf: (s: Pick<GameState, "seed" | "month">, r: Rival) => FirmMind;
/**
 * A PRIVATE HOLDER'S PLACE IN ITS KIND OF MONEY'S RANGE (step 5,
 * holderFloor.ts): drawn once, as a firm's is at founding, off the holder's
 * own register id — its character, not a decision. Namespaced so a holder
 * never shares a firm's draw.
 */
export declare function holderPremiumPp(s: Pick<GameState, "seed">, holderId: string, c: CapitalSource): number;
/** For the Rust port (tools/rs-tables.mjs): the founding tables, read where they are defined. */
export declare const MIND_K: {
    CAPITAL: Record<CapitalSource, CapitalRow>;
    GC_FEE: [number, number];
    GIVEN: string[];
    SURNAME: string[];
    ROLES: Record<CapitalSource, [string, string]>;
    FROM: Record<CapitalSource, string[]>;
    AGE_MIN: number;
};
/** The team that takes over a firm's seats at its succession, this month (corporate.ts). No RNG. */
export declare const successorTeam: (s: Pick<GameState, "seed" | "month">, r: Rival, c: CapitalSource) => Person[];
/**
 * RETIREMENTS (competitor rebuild step 9.10), each January and at each fund
 * close: every principal who has reached RETIRE_AGE leaves. The second
 * principal steps up to a departed lead's seat (and role); a hire fills each
 * empty seat, drawn under the seat's own key this month (no RNG). When the
 * lead leaves, the fund-growth law's sequence starts again: the next close is
 * the new lead's first (`record.fund.n` = 1) [S: key-person clauses in LPAs;
 * Chung, Sensoy, Stern & Weisbach 2012 count n under the same team]. Returns
 * the people who left and whether the lead was one of them. Mutates the mind.
 */
export declare function retirePrincipals(s: Pick<GameState, "seed" | "month">, r: Rival): {
    left: Person[];
    leadLeft: boolean;
};
/**
 * WHEN A PRINCIPAL DIES (competitor rebuild step 9.17): drawn once, from the
 * life table of the people who own investment property (life.ts: the SSA
 * period table scaled to Chetty's top decile) [S~: SSA OACT period life
 * table 2022; Chetty et al. 2016], conditional on their being alive at the
 * age they took the seat (the firm's founding for a founder, the opening for
 * the opening roster), on a key of the seed, the firm and the person: the
 * outside world's own draw (tools/mechanism-audit.mjs OUTSIDE_FILES life.ts),
 * so no stream of the town's moves. Kept on the person.
 */
export declare function principalDiesM(s: Pick<GameState, "seed" | "month">, r: Rival, p: Person): number;
/**
 * THIS MONTH'S DEATHS AT ONE FIRM (step 9.17): every principal whose month
 * has come leaves the seat as a retirement does (principalsLeave): the second
 * steps up, a hire fills the seat, and a lead's death restarts the fund
 * sequence (the key-person clause reads a death as it reads a departure).
 * Returns who died. Mutates the mind.
 */
export declare function principalDeaths(s: Pick<GameState, "seed" | "month">, r: Rival): {
    left: Person[];
    leadLeft: boolean;
};
/**
 * THIS YEAR'S RETIREMENTS AT ONE FIRM (step 9.10): who left, who stepped up,
 * who was hired, written to its log; and the fund-growth law's sequence
 * restarted when the lead left (firmMind.ts retirePrincipals).
 */
export declare function retireAndLog(s: GameState, r: Rival): void;
export declare const planWord: (p: PlanKind) => string;
export declare const capitalLabel: (c: CapitalSource) => string;
/** The words, for the Rust port's tables (tools/rs-tables.mjs). */
export declare const MIND_WORDS: {
    PLAN_WORD: Record<PlanKind, string>;
    CLASS_WORD: Record<BuiltClass, string>;
};
/** "Core-plus fund · targets 3.4 points over the loan index unlevered · 25% LTV, 35% at most · holds indefinitely" */
export declare function mandateLine(m: FirmMind, indexRate?: number): string;
export {};
