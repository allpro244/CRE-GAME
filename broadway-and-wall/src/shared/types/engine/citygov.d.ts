import { PLATFORM_LABEL, PLATFORM_PARTY } from "@/shared/citygov";
export { PLATFORM_LABEL, PLATFORM_PARTY };
import type { Econ, GameState } from "./types";
/** Deed stamps, paid by the seller at closing (statutory default; the council can move it). */
export declare const TRANSFER_TAX = 0.006;
/** For the Rust port's table generator (tools/rs-tables.mjs); export only. */
export declare const CITYGOV_K: {
    RENEW_STAB: number;
};
/** The civic works' cost. [K: judgement, no source found — round figures for an infill station, a park and a bridge.] */
export declare const WORK_COST: Record<string, number>;
/**
 * Federal and state capital grants carry half a station or a bridge; a park is the city's alone.
 * Station: [S~] FTA Capital Investment Grants are capped at 60% for New Starts (49 U.S.C. 5309)
 * and recent awards run near 50% (FTA FY27 Annual Report project profiles, 2026). Bridge:
 * [S≠ source says the federal-aid highway share is normally 80% (23 U.S.C. 120), so the
 * city's part of a bridge would be well under half; to reconcile].
 */
export declare const WORK_CITY_SHARE: Record<string, number>;
export type Platform = "growth" | "populist" | "austerity";
export interface CityBond {
    face: number;
    coupon: number;
    matM: number;
    kind: "bond" | "note" | "state";
}
export interface BudgetLines {
    rev: {
        property: number;
        payroll: number;
        sales: number;
        transfer: number;
        fees: number;
        aid: number;
        interest: number;
    };
    spend: {
        services: number;
        schools: number;
        pensions: number;
        interest: number;
        capital: number;
    };
    principal: number;
    /** Of the principal, what was notes — short paper meant to be rolled, not repaid from the budget. */
    notesRepaid: number;
    borrowed: number;
}
export interface CityPolicy {
    propRate: number;
    wageRate: number;
    salesRate: number;
    transferRate: number;
    abate: {
        pct: number;
        years: number;
    } | null;
    rentCap: {
        share: number;
        sinceYr: number;
    } | null;
    service: number;
}
export interface CityGov {
    cash: number;
    bonds: CityBond[];
    pension: {
        liab: number;
        assets: number;
        assumed?: number;
    };
    /** Real income per resident against the opening, five-year memory — what residents' demand for services follows (Wagner). */
    incEma?: number;
    /** Real income per resident at the opening, in the town's own units. */
    inc0?: number;
    policy: CityPolicy;
    policy0: {
        propRate: number;
        wageRate: number;
    };
    /** The grand list: the roll value of every built foot and home in town, at the last revaluation's prices (value.ts). */
    assessed: number;
    /**
     * THE LAST REVALUATION: the value per foot of each built class (BUILT_CLASSES
     * order) and per household the assessor struck that January. Between
     * revaluations the roll is the stock today at those prices — what is built
     * joins the list, what is torn down leaves it, and the market moves nothing.
     * Unset on an old save: struck the first month it is read.
     */
    reval?: {
        m: number;
        psf: number[];
        perHh: number;
    };
    abated: {
        endM: number;
        pct: number;
        sf: number[];
    }[];
    prevStock: number[];
    mo: BudgetLines;
    fy: BudgetLines;
    lastFy?: BudgetLines & {
        yr: number;
    };
    rev12: number;
    op12: number;
    defShare: number;
    spread: number;
    open: boolean;
    shut: boolean;
    capUnfunded: number;
    works: {
        id: string;
        kind: string;
        left: number;
        perM: number;
    }[];
    mayor: {
        name: string;
        platform: Platform;
        sinceM: number;
        nextElectionM: number;
        share: number;
        terms: number;
        uAt: number;
    };
    control: {
        sinceM: number;
        balancedYrs: number;
    } | null;
    crises: {
        m: number;
        face: number;
        spread: number;
        shut: boolean;
        cut: number;
        surcharge: number;
    }[];
    /** Months a maturity could not be paid or refinanced in the market — every crisis is one of these. */
    failedRolls: number[];
    jApplied: number;
    burden0: number;
    rentBurden0: number;
    /** The city's own record: elections, crises, the board — kept past the news wire's 120 lines. */
    log: {
        m: number;
        kind: "election" | "crisis" | "board" | "policy";
        text: string;
    }[];
    hist: {
        yr: number;
        rev: number;
        spend: number;
        deficit: number;
        debt: number;
        spread: number;
        propRate: number;
        wageRate: number;
        service: number;
        platform: Platform;
        control: boolean; /** the assessment roll's total, $, the year it was levied on (value.ts annualAppraisals) */
        roll?: number;
    }[];
}
export declare const revTotal: (L: BudgetLines) => number;
export declare const spendTotal: (L: BudgetLines) => number;
/** Operating spending: everything but the capital programme, which bonds fund. */
export declare const opSpend: (L: BudgetLines) => number;
export declare const cityDebt: (g: CityGov, kind?: CityBond["kind"]) => number;
/** The deed-transfer tax a seller pays at closing, this month. */
export declare function transferTaxRate(s?: {
    econ?: Econ;
} | null): number;
/** The abatement a job breaking ground today is entitled to (eligibility is fixed at commencement). */
export declare function abatementAtStart(e: Econ): {
    pct: number;
    years: number;
} | undefined;
/** A stabilised building's renewal cap this year, or null where none applies. */
export declare function stabilisedCap(e: Econ, yearBuilt: number | undefined): number | null;
/**
 * A month of a block of flats' in-place rent walking toward the market — a
 * twelfth of the leases turn. At market every one of them reprices; under
 * stabilisation the renewals (most of them) are capped and only the vacancies
 * reprice. Unstabilised, this is the expression leasing.ts always used.
 */
export declare function flatRollStep(e: Econ, yearBuilt: number | undefined, inPlace: number, mkt: number): number;
/**
 * A MONTH OF A BLOCK OF FLATS' ROLL, FROM WHO ACTUALLY SIGNED (2026-12-11).
 * `flatRollStep` closes a twelfth of the gap to the ask whatever happened in
 * the building, so the renters who moved in during lease-up (up to 8% of the
 * block a month) paid the old roll, not the ask the owner had set: a block
 * 30% let that cut its ask to fill took a year to see the cut, and one that
 * raised it on delivery filled at the old number (owner, 2026-12-11: "when
 * you set your rents to x $ psf, do tenants actually sign leases at that
 * rental rate?"). Now the roll is the feet that pay each rent: the leases
 * not yet due keep theirs; a twelfth of the twelve-month leases end, the
 * movers among them leave and the rest renew at the ask (held to the
 * guideline on a stabilised block); every new renter signs at the ask.
 * [D: the roll's own arithmetic — no constant.]
 */
export declare function flatRollMonth(e: Econ, yearBuilt: number | undefined, inPlace: number, ask: number, occSf: number, leftSf: number, wonSf: number): number;
/** What a sitting tenant is asked at renewal: the street's ask, held to the cap on a stabilised block. */
export declare function renewalAsk(e: Econ, yearBuilt: number | undefined, ask: number, rent: number): number;
/** The market value the assessor is chasing: the map's buildings at their actual occupancy, and the town's homes off it. */
export declare function marketRoll(e: Econ): {
    commercial: number;
    homes: number;
};
export declare function openCityGov(s: GameState): CityGov;
export declare function tickCityGov(s: GameState): void;
/**
 * THE HEARING ON A CIVIC WORK ASKS THE BUDGET (demand.ts tickTransit). A city
 * under a control board or shut out of the market builds nothing new, and a
 * park is the first thing cut from a budget in deficit. A funded work is put
 * on the capital programme — the city's share of its cost, spent over the
 * build and bonded with the rest. No draw: the old hearing's hash still
 * decides the politics; this decides whether there is money.
 */
export declare function cityFundsWork(s: GameState, kind: string, id: string, months: number): boolean;
/** Tests and probes: what the next maturity is, and a hook to force a state. Never called by the game. */
export declare function nextMaturity(g: CityGov): {
    m: number;
    face: number;
} | null;
