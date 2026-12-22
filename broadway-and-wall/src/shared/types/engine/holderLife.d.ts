/**
 * WHO A PRIVATE HOLDER IS (competitor rebuild step 8, design D3, PR 8.03).
 *
 * A holder on the register is people, or money that answers to people: a
 * family and its children, a partnership of a few owners, a builder who kept
 * what he built, an estate in the hands of its executors, a pension board.
 * This file founds them, once, from sourced distributions:
 *
 *   PRINCIPALS  the head's age at the anchor (SCF 2022 owners of investment
 *               real estate; ABS 2020 construction owners for builders), sex,
 *               whether a couple (SCF), the spouse two years younger (CPS);
 *   PARTNERS    two where the name is two surnames (owners.ts nameFor), else
 *               the SOI spread of partners per partnership; a general
 *               partnership or an LLC by the SOI entity shares;
 *   HEIRS       children ever born (CPS Fertility Supplement), at the
 *               mother's age by the birth rates households.ts uses (ASFR);
 *               collateral heirs where there is no issue (EPTL 4-1.1);
 *   BASIS       a backward walk of the line: the basis steps up at the latest
 *               death after the family came in (§1014); a widow(er) holding
 *               jointly gets half (§2040(b));
 *   MIND        the holder's kind of money (firmMind.ts CAPITAL) with its
 *               own place in the row (r_h, ltvTarget_h), and its plans;
 *   SITUATION   its dated needs: an estate's statutory clock, a balloon
 *               inside REFI_LEAD_M.
 *
 * Founding values come from firmMind.ts `founding` (a holder's own
 * character, namespaced `hmind:`) and deaths from life.ts (nature). No RNG
 * stream is read or advanced (test/rng-discipline.mjs RNG_FREE): a life is a
 * pure function of the seed, the holder, its generation and the anchor, so
 * it is memoized here like the register and never stored. Only what is not
 * derivable goes on the state: s.lifeAnchorM, and s.holderLife for events
 * that later PRs apply (8.08 on).
 *
 * From 8.06 the floor reads it: the lock-in on a taxed holder's deferred
 * gain is priced on its principals' lives (lockInShare). The exit dice
 * (owners.ts EXIT_HAZARD) still run the register until 8.12. Holders'
 * principals are the one exception to ECONOMY.md "NO AGE, NO MORTALITY"
 * (decided by realism in step 8: a family's basis steps up when its people
 * die, and no model of what a family will sell for is right without it).
 */
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState } from "./types";
import { type CapitalSource, type PlanKind } from "./firmMind";
import { type Life, type Sex } from "./life";
import { type TaxStatus } from "./holderFloor";
import { type PlanValue } from "./plans";
import type { Holder } from "./owners";
import type { DealView } from "./propmarket";
/** Letters testamentary issue about three months after a death [S~: NY Surrogate's Court practice]. */
export declare const LETTERS_M = 3;
/** Distribution waits seven months after letters for creditors [S: SCPA 1802]. */
export declare const CREDITORS_M = 7;
export type HolderForm = "family" | "developer" | "general_partnership" | "llc" | "estate" | "trust" | "settled" | "institution" | "lender";
export interface LifePerson {
    role: "head" | "spouse" | "partner" | "decedent" | "child" | "parent";
    sex: Sex;
    bornM: number;
    /** The game month this person dies (history if before the anchor). */
    diedM: number;
}
export interface HolderLives {
    id: string;
    gen: number;
    anchorM: number;
    form: HolderForm;
    principals: LifePerson[];
    /** The principals' children, in birth order. */
    heirs: LifePerson[];
    /** No issue: the estate goes to collateral relatives (EPTL 4-1.1). */
    collateral: boolean;
    /** The month the basis was set and how (§1014 at a death; §2040(b) half at a joint holder's). */
    basis: {
        m: number;
        how: "purchase" | "stepped_up" | "half_stepped_up";
    };
    /** A day-one estate's statutory clock (from the last death). */
    estate?: {
        diedM: number;
        lettersM: number;
        taxDueM: number;
        distM: number;
    };
}
/** A sum the holder owes on a date (a co-heir's or a late partner's share, 8.10-8.11; an estate's tax, 8.09). */
export interface DatedNeed {
    dueM: number;
    /** what is owed, before interest */
    usd: number;
    /** interest a year on what is unpaid past `sinceM` (CPLR 5004's 9% on a §73 payout) */
    ratePct: number;
    sinceM: number;
    /** "buyout": a share bought from co-owners or a late partner's estate; "estateTax" (to the treasury); "commission" (the executors', SCPA 2307); "demolition" (the wrecker of an empty building) */
    what: "buyout" | "estateTax" | "commission" | "demolition";
    /** whose: the estate or heirs being paid (for the news and the report) */
    to: string;
}
/** What an event writes when it changes a holder (8.08 on). Absent for a holder nothing has happened to. */
export interface HolderLifeState {
    gen: number;
    /** event ids applied, so a month replayed (the opening's back-dated turns) applies nothing twice */
    applied?: string[];
    /** sums falling due (the reserve, 8.07, keeps them; payMonth's sweep leaves them in the account) */
    needs?: DatedNeed[];
    /** deeds whose basis stepped up at a death (§1014, §2040(b), §743(b)), holderEvents.ts stepUp */
    stepped?: Record<string, import("./holderEvents").SteppedBasis>;
    /** the exclusion a first-dying spouse left unused, ported to the survivor (§2010(c)(4)), in this town's dollars then */
    dsue?: number;
    /** the month an event put the holder's book under review (sim.ts refreshListings) */
    reviewM?: number;
    /** why, where it is not a death: the managing owner retired (8.19), a divorce (8.21) — the listing's reason */
    reviewWhy?: "retire" | "divorce";
    /** the month the last managing owner retired and the book went to a paid manager (8.19) */
    retiredM?: number;
    /** principals (by index in this generation) who left the holding alive — a general partner bought out at retirement (8.19), a spouse at a divorce (8.21) */
    left?: number[];
    /** a divorce (8.21): the month, and how the marital share was settled */
    divorce?: {
        m: number;
        how: "buyout" | "sale";
    };
    /**
     * FROM GENERATION 1 (8.10): who holds it now — the heirs who kept it, the
     * successor first — their children, the month they took it, and the form
     * they hold in. livesOf reads these in place of a founding.
     */
    people?: LifePerson[];
    heirs?: LifePerson[];
    anchorM?: number;
    form?: HolderForm;
    /** an estate opened at the last death on the record (8.10's minimal clock; 8.09 adds its tax), or a trust ended at its life beneficiary's */
    estate?: {
        diedM: number;
        lettersM: number;
        taxDueM: number;
        distM: number;
        reason: "estate" | "trust";
        doneM?: number;
    };
    /** a day-one A/B trust (8.10): the bypass (B) share, which does not step up at the second death */
    trust?: {
        bShare: number;
    };
    /** an heir family office seated as a firm (8.10): its id */
    firmId?: string;
    /** a general partnership dissolved at a partner's death (§62(4)) and continued by the survivors (8.11) */
    dissolvedM?: number;
    /** the estate's bill as its executors assessed it (8.09, holderEvents.ts levyEstate): the tax, the commission, what the Graegin rung raised, what went to market, and the month the §6161 extension runs to */
    levy?: {
        m: number;
        taxUsd: number;
        nyUsd: number;
        commissionUsd: number;
        borrowed: number;
        sold: number;
        extendedM?: number;
    };
}
/** The anchor of every life in this game: the opening (0) or, for an old save, the month it was first loaded. */
export declare const lifeAnchorOf: (s: Pick<GameState, "lifeAnchorM">) => number;
/**
 * THE HOLDER'S PEOPLE. Pure in (seed, holder, generation, anchor), memoized.
 * A family that used to be a firm (rivals.ts tickRivalRetirements) takes its
 * people from the firm's mind, anchored at the month it wound up.
 */
export declare function livesOf(s: GameState, h: Holder): HolderLives;
/**
 * THE CHILDREN OF A PERSON WHO TAKES A BOOK (8.10), founded once for the
 * generation `gen`: their mother is the person, or (a man) a wife the CPS gap
 * younger [K: the successor's household as the register's families are].
 */
export declare function foundHeirs(s: GameState, id: string, gen: number, anchorM: number, head: LifePerson): LifePerson[];
export interface HolderMind {
    capital: CapitalSource;
    /** r_h: its required return over the loan index, points, inside its row's range. */
    premiumPp: number;
    /** ltvTarget_h: the leverage it runs at, inside its row's [lo, max]; and the ceiling. */
    ltvTarget: number;
    ltvMax: number;
    plans: PlanKind[];
    tax: TaxStatus;
}
/**
 * WHAT KIND OF MONEY A HOLDER IS (design §2.1; firmMind.ts CAPITAL) — the one
 * reading, for its floor (holderFloor.ts holderKeep, revealPremium) and its
 * mind (holderMind, selfManaged) alike, so the premium a holder sells on is
 * the premium it borrows, plans and manages on.
 *
 * An investment trust is a non-traded REIT. Any other institution is read by
 * its name as the firms' are (firmMind.ts institutionSource): an insurer's or
 * a pension board's direct holding is a separate account; an endowment's or
 * a fund's is core money. An old family with a major book (or a firm's
 * family wound up into one, "Family Holdings") is a family office; a smaller
 * family is a private owner-operator. A partnership or LLC of named partners
 * holding indefinitely and managing its own buildings (selfManaged) is an
 * owner-operator, not a syndicator: a syndicator raises LP money deal by deal
 * on a 5-7 year hold and pays out at the sale (the CAPITAL row), and nothing
 * in the register's partnerships does either [D: their form and principals,
 * livesOf, founded from SOI partnership counts]. A trust's trustee and an
 * executor run family money; heirs who have settled the estate are owners
 * like any family. A builder that keeps what it built is a developer that
 * holds. A lender's own book is not a holder's keep (its floor is
 * holderFloor.ts recoveryFloor); its row is core money only where something
 * reads one. No RNG.
 */
export declare function holderCapital(s: GameState, h: Holder): CapitalSource;
/**
 * THE MONTH A HOLDER'S BASIS IN A DEED WAS SET (step 8 8.05, 8.22): the month
 * the deed last traded, else its holder's basis (livesOf basis.m). A basis set
 * by a purchase in the year the register records (Holder.since) has no month
 * on the record: the deed's own place in that year stands in for it, off a
 * hash of the parcel (a scheduler with no decision in it), or every such deed
 * would review in January [D]. Read by the review calendar (sim.ts
 * deedBasisMonth, cached there) and the opening note (streetLoans.ts
 * openingNote). No RNG.
 */
export declare function holderBasisMonth(s: GameState, h: Holder, bbl: string): number;
/** The holder's mind: its row, its own place in the row (founded, [taste]), its plans and its tax status. */
export declare function holderMind(s: GameState, h: Holder): HolderMind;
/** K_h: the holder's best plan for a deed it holds, on its own mind (plans.ts holderPlanValues). Null for a lender's book. */
export declare function holderKeepPlan(s: GameState, parcels: ParcelTable | undefined, h: Holder, rec: ParcelRecord, view?: DealView | null, bbl?: string): PlanValue | null;
/**
 * A DIRECT HOLDER'S EXPECTED HOLD: twelve years [S: Ghent, "What's Driving
 * the Hold?", Real Estate Economics 2021 (NCREIF/RCA direct holdings; private
 * owners hold longer than funds, a median near a decade and more)]. A sale
 * arrives at the constant hazard with that median: λs = ln 2 / 12 [D].
 */
export declare const DIRECT_HOLD_Y = 12;
export declare const lambdaSale: () => number;
export declare function inheritedShare(): number;
/** One slice of the deferred gain: its share ω and the lives whose deaths step it up, with how (single, joint, last survivor). */
export interface LockSlice {
    w: number;
    lives: Life[];
    mode: "single" | "joint" | "last";
}
/**
 * WHOSE DEATHS STEP THE BASIS UP (§1014), slice by slice (design D6). The
 * tax a holder defers on a sale it has not made is wiped at a death; who
 * dies and how much that wipes depends on the form it holds in:
 *
 *  - a couple holding jointly: the first death steps up the decedent's half
 *    [S: §2040(b)], the second the survivor's — half on the joint life, half
 *    on the last survivor [K: spousal joint form];
 *  - one person: the single life;
 *  - a partnership or an LLC: each member's share steps up at that member's
 *    death [S: §743(b), with the §754 election made, K; a general
 *    partnership dissolves at a partner's death, §62(4) NY Partnership Law,
 *    which reaches the same step-up], equal shares [K];
 *  - nobody alive on the line (a death the month has not yet processed):
 *    the heirs, equal shares in common [S: EPTL 4-1.1].
 *
 * Empty for a holder that is not people (an institution, a lender, an
 * estate, which holds on its stepped-up basis already).
 */
export declare function lockSlices(s: GameState, h: Holder): LockSlice[];
/**
 * THE PRESENT VALUE OF THE TAX A KEEPER EXPECTS TO PAY (design D6), per
 * dollar of tax a sale today would owe: a sale arrives at hazard λs and the
 * tax is paid only if it comes before the death that steps the slice up, at
 * the holder's own rate r: E[e^{−r τs} 1{τs < τd}] = λs · ā(r + λs) on the
 * slice's lives [D: ∫ λs e^{−(λs + r) t} S(t) dt]. Null where there are no
 * lives to read (the caller uses the sale-only form λs/(λs + r)).
 */
export declare function lockInShare(s: GameState, h: Holder, r: number): number | null;
/**
 * WHO MANAGES ITS OWN BUILDINGS (step 8 8.19, design D19): an owner-operator
 * (firmMind.ts CAPITAL private_operator) in the small and middle tiers — a
 * family whose head runs the book, a partnership or LLC whose members do.
 * Such an owner pays no manager: the street's NOI pays MGMT_FEE (value.ts),
 * and it keeps that fee for its own work while it works [S: the fee is what
 * the market charges for the job, CORE Advisors 2026; IREM]. A major family's
 * office, an estate's executors, a builder and an institution pay one.
 */
export declare function selfManaged(s: GameState, h: Holder): boolean;
/** Which principals manage: a family's head [K: the head runs the book, the spouse does not], every partner or member. */
export declare function managers(L: HolderLives): number[];
/** The month principal `j` retires, founded once on the self-employed exit curve (RETIRE_AGE); never before the anchor's age bands allow. */
export declare function retireMOf(s: GameState, h: Holder, L: HolderLives, j: number): number;
/**
 * THE MONTH THE HOLDER STOPS MANAGING ITS OWN BOOK: the last of its managers
 * to retire or die (a member who has left is out of it). Null for a holder
 * that does not manage itself; a month already behind for one retired.
 */
export declare function managesUntilM(s: GameState, h: Holder): number | null;
/**
 * WHAT MANAGING IT ITSELF IS WORTH TO THE HOLDER on one building: the fee it
 * does not pay (`mgmtYr`, MGMT_FEE of the building's income) for as long as
 * it still manages, discounted at its own rate r — an annuity certain to the
 * month it stops: fee · (1 − e^{−rT}) / r [D]. Past that month its keep pays
 * the manager like anyone's, and the deed is reviewed (holderEvents.ts).
 */
export declare function selfManagementPV(s: GameState, h: Holder, mgmtYr: number, r: number): number;
/**
 * THE MONTH A COUPLE ON THE REGISTER DIVORCES, or null (step 8 8.21, design
 * D21): the wife's age-specific divorce hazard (DIVORCE_RATE) from the
 * anchor, read against one founded uniform as an exponential clock —
 * the first month the hazard accumulated since the anchor reaches −ln(1 − u)
 * [D: inverse of a piecewise-constant hazard] — and only while both live.
 * The marriage's duration is not on the record; age carries it [S~].
 */
export declare function divorceMOf(s: GameState, h: Holder, L: HolderLives): number | null;
export interface Situation {
    /** An estate in administration: its statutory dates. */
    estate?: HolderLives["estate"] & {
        inAdministration: boolean;
    };
    /** Balloons falling due within REFI_LEAD_M. */
    maturities: {
        bbl: string;
        maturityM: number;
        balance: number;
    }[];
    /** The month its managing owner retired (8.19). */
    retiredM?: number;
    /** A divorce in the family (8.21). */
    divorce?: {
        m: number;
        how: "buyout" | "sale";
    };
}
/** A holder's dated needs this month (the reserve, 8.07, and the review events, 8.13, read them). */
export declare function situationOf(s: GameState, h: Holder): Situation;
/**
 * THE HOLDER'S DATED NEEDS INSIDE `horizonM` (design D7): what it owes on a
 * date and has not paid (with the interest running on it), plus the gap a
 * balloon falling due inside the horizon leaves over what its kind of money
 * would borrow against the building (holderMind ltvMax × the deed's value) [D].
 * `maturing` is the holder's notes, when the caller has them grouped.
 */
export declare function datedNeeds(s: GameState, h: Holder, horizonM?: number, maturing?: {
    balance: number;
    value: number;
    maturityM: number;
    gap?: number;
}[]): number;
/**
 * THE DEATH AN ESTATE IN ADMINISTRATION RUNS FROM (the floor's §6075 clock):
 * one opened at a death on the record (holderEvents.ts), or a day-one
 * estate's own, until it distributes. Undefined once settled.
 */
export declare function estateDeathM(s: GameState, h: Holder): number | undefined;
/**
 * EVERY LIFE HAS AN ANCHOR. A new game anchors at its opening; a save from
 * before lives existed anchors at the month it is first loaded, so the
 * people on it are drawn alive then and no backlog of deaths falls due at
 * once. Idempotent: a second load is a no-op. The lives themselves are
 * derived (livesOf), so nothing else is written.
 */
export declare function ensureHolderLives(s: GameState): void;
/** Why a holder is under pressure: what the record shows has a date on it. */
export type PressureWhy = "estate" | "buyout" | "maturity" | "dissolved" | "retired" | "divorce";
/**
 * THE HOLDERS UNDER PRESSURE (step 8 8.18, design D18): the private holders
 * whose situation has a date on it that the market can read off the public
 * record — an estate in administration (letters testamentary and the
 * probate file are public, SCPA 1401 ff.), a buyout owed to co-heirs or a
 * late partner's estate, a balloon falling due within REFI_LEAD_M that
 * the takeout will not cover (the recorded mortgage, its maturity and what
 * the building now borrows), a partnership dissolved at a
 * partner's death (§62(4)). It replaced holdersLikelyToSell, a hashed
 * "readiness" past READY_TELL: a tell is what a broker reads, not a die.
 * A retirement (8.19) and a divorce (8.21) are dated too. The biggest
 * books first.
 */
export declare function holdersUnderPressure(s: GameState, parcels: ParcelTable): {
    h: Holder;
    n: number;
    why: PressureWhy[];
}[];
