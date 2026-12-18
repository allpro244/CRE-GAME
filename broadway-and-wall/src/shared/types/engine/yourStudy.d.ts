/**
 * YOUR OWN MARKET STUDY (owner, 2026-12-08). The build studio no longer tells
 * the player what a scheme makes. A developer knows its costs — the builder's
 * price, the operating budget, the tax bill, the bank's terms — and guesses
 * its market: the rent it will let at, how full it will run, how long it
 * takes to let and the cap it will sell at. So the studio's pro forma is a
 * form: the game fills in the facts, the player the guesses, and the returns
 * are worked out on the player's numbers.
 *
 * THE FACTS ARE THE ENGINE'S OWN. The income stack is `noiLines`' — each
 * use's rentable feet, its operating cost and the share tenants pay back
 * (proforma.ts useLines), a management fee on income (MGMT_FEE) — and the
 * value is the same tax-loaded capitalisation every buyer and the land
 * residual use (the plan's `taxLoadPct` on top of the cap, the buyer's
 * capital plan `reserveGap`). Only the four market figures are the player's.
 *
 * THE LOAN IS NOT. A construction desk sizes its advance on its own view —
 * its cost test, its appraisal at today's rents, the rent it expects at
 * takeout — whatever the borrower's pro forma says, as a real lender does.
 * Nothing here moves the loan, the budget or the cheque.
 *
 * READ ONLY: no state, no dice, and no firm reads it.
 */
import type { BuiltClass } from "./types";
import { type DevPlan } from "./dev";
/**
 * THE LEASED SHARE THE FORM STARTS AT, for every use: 95%, the 5% vacancy
 * line every underwriting pro forma carries until the developer writes its
 * own (the same floor the agencies size a loan on, proforma.ts
 * LENDER_MIN_UW_VACANCY). The player changes it; clearing the box goes back
 * to it. One less figure to write, and still the player's to move.
 */
export declare const defaultLeasedPct: () => number;
/** The vacancy the study reads for a use, %: yours, or the form's 5% until you write one. */
export declare const vacOf: (g: YourStudy | undefined, u: BuiltClass) => number;
/** The player's market view for one scheme. Rent $/sf a year; vacancy (unset: the form's 5%) and cap in %; months until about 95% let. */
export interface YourStudy {
    rent?: Partial<Record<BuiltClass, number>>;
    vac?: Partial<Record<BuiltClass, number>>;
    leaseUpM?: number;
    cap?: number;
}
export interface YourUseLine {
    use: BuiltClass;
    sf: number;
    gpr: number;
    vacancy: number;
    recovered: number;
    egi: number;
    opex: number;
    mgmt: number;
    noi: number;
}
export interface YourProForma {
    lines: YourUseLine[];
    /** the market part of the income, on your numbers */
    marketNoi: number;
    /** a signed build-to-suit or anchor lease's income: a contract, not a guess */
    contractNoi: number;
    noi: number;
    /** income not earned while it lets, on your months, beyond what the lease-up budget already carries */
    forgone: number;
    yoc: number;
    /** your cap plus the owner's tax load (after any abatement), % */
    exitYield: number;
    value: number;
    profit: number;
}
/** Which of the four figures the scheme still needs from you. */
export declare function studyMissing(plan: DevPlan, g: YourStudy | undefined): string[];
export declare const usesOf: (plan: DevPlan) => BuiltClass[];
/** The scheme's pro forma on your figures, or null until every one is in. */
export declare function yourProForma(plan: DevPlan, g: YourStudy | undefined): YourProForma | null;
