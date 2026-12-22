/** The advance a desk writes against its own sheet, as a multiplier: its balance sheet, not the window. */
export declare function appetiteAdvance(app: number): number;
/** What a loan is, for its expected loss and the capital held against it. */
export type LossClass = "income" | "construction" | "land" | "junior";
/** One desk's live pricing, in points a year (lenders.ts deskPricing). */
export interface DeskPx {
    /** Funding over the market rate the desk's own money prices off (short for banks and funds, long for insurers and the conduit). */
    fund: number;
    /** The same funding over the ten-year and over the short index — what a fixed or a floating loan is priced against. */
    fundLong?: number;
    fundShort?: number;
    /** Funding against this desk's ordinary mix — what passes into the quote. */
    dFund: number;
    /** Expected annual loss by class (two-thirds own experience, a third the industry's long-run rate). */
    el: Partial<Record<LossClass, number>>;
    /** Expected loss against the long-run rate — what passes into the quote. */
    dEl: Partial<Record<LossClass, number>>;
    /** What its own money costs over borrowed money, by class: its share of the loan (a bank's by risk weight, a debt fund's
     * the same on every loan) × (its owners' pre-tax return − what its borrowed money costs). */
    cap: Partial<Record<LossClass, number>>;
    /** Running cost, % of book a year. */
    opex: number;
}
/**
 * THE SPREAD THIS DESK QUOTES TODAY, built from its own costs — no rate card
 * underneath (2026-11-11, REAL_ECONOMY_PLAN "Banks, the rest of the sheet").
 *
 *   funding      its money against the market (px.fund)
 *   + loss       the expected loss on THIS loan, a year (`el`, worked out by
 *                the caller off the loan's own leverage and term — debt.ts
 *                loanEl — or the desk's loss experience on the class)
 *   + opex       its running cost
 *   + capital    the equity the loan ties up × the return its owners want
 *
 * NO COMPETITIVE MARGIN (2026-12-05, BANKING_COMPETITION_PLAN.md step 6).
 * The desk-wide `chase` — a margin each desk moved toward its rivals' price
 * by its share of the town's lending against its share of the opening book,
 * in [K] quarter-point steps — is gone. What a desk asks is its cost and the
 * normal return on the capital the loan ties up: the price of a contestable
 * national market, where a margin over that draws the next lender in. On a
 * loan another desk would write, the winner is held to just under the best
 * other offer (debt.ts matchedRate), never over its own ask.
 *
 * FUNDING IS MATCHED TO THE LOAN (funds-transfer pricing): a desk prices a
 * fixed loan off the term rate and a floater off the short rate, and charges
 * its own funding spread against whichever the loan is written on — a bank
 * swaps or term-funds the fixed book rather than betting its margin on the
 * curve (OCC Comptroller's Handbook, "Interest Rate Risk", 2020: matched-
 * maturity FTP as the standard method) [S]. So one funding spread serves
 * both benchmarks.
 */
export declare function liveSpread(px: DeskPx, cls: LossClass, el?: number): number;
/**
 * Below this a desk loses money on the loan before its own equity is paid
 * anything: its funding, the loan's expected loss and its running cost.
 */
export declare function costFloor(px: DeskPx, cls: LossClass, el?: number): number;
/** What a desk's flagship paper costs it before any margin: funding, loss, running cost, capital. */
export declare function economicCost(px: DeskPx, cls: LossClass, el?: number): number;
/** The coupon: benchmark + the desk's live spread + the borrower's own file. Never under 0.05%. */
export declare function bankRatePct(bench: number, spread: number, t?: {
    standingAdd?: number;
    rel?: number;
    dealAdd?: number;
}): number;
/** Which loss class a sheet is. Land sheets lend on dirt; the fund's bridge and mezz are transitional paper. */
export declare function lossClassOf(p: {
    id: string;
    mezz?: boolean;
    bridge?: boolean;
}): LossClass;
