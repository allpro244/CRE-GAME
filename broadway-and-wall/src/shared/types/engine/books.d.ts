/**
 * THE BOOKS — period views the statement and the sheet share.
 *
 * Year buckets already live on GameState via logBooks. Monthly income and a
 * year-end balance snapshot need their own stamps so the player can toggle
 * without inventing a second set of numbers.
 */
import type { ParcelTable } from "@/data/types";
import type { BalanceSnapshot, BooksMonth, BooksYear, GameState, Holding, PnlYear } from "./types";
import { logBooks, deedCfProbe, moneyProbe, mancestry, mcut, deedIrr, pnlYear, moveDeposit, vehiclePay } from "./types";
/** Re-export so harnesses that load `books` can dual-write without pulling all of types. */
export { logBooks };
/** The per-deed equity ledger's test hook and IRR solver — see test/deedledger.mjs. */
export { deedCfProbe, moneyProbe, deedIrr, mancestry, mcut };
/** The vehicle's purse doors and the income statement's year, for test/fund.mjs. */
export { moveDeposit, vehiclePay, pnlYear };
export interface BalanceSheetView {
    m: number;
    label: string;
    cash: number;
    deposits: number;
    propGross: number;
    mortgages: number;
    landOnly: number;
    bldgCount: number;
    landCount: number;
    byClass: Record<string, {
        n: number;
        gross: number;
        debt: number;
    }>;
    cip: number;
    cipDebt: number;
    cipN: number;
    notesVal: number;
    noteCount: number;
    locBal: number;
    locLim: number;
    facility: number;
    fundInterest?: number;
    fundDeeds?: number;
    mezz?: number;
    partners?: number;
    totalAssets: number;
    totalLiab: number;
    equity: number;
    nwEngine: number;
    rate: number;
    /** True when this is a frozen year-end stamp, not today's live sheet. */
    historical: boolean;
}
/**
 * Live balance sheet from the same marks the TopBar and the lenders use — AND
 * THE SAME CONSOLIDATION. This summed every deed at 100%: the fund's buildings
 * (which are mostly the LPs'), a JV partner's share, and no mezzanine. Its
 * equity line then disagreed with the engine net worth printed above it on the
 * same page, by +47% on one measured run. It now reads the vehicle as the
 * sponsor's interest in it, the partner's share as what it is, and the mezz
 * as debt — portfolioMark's arithmetic, line by line, so the two agree.
 */
export declare function buildBalanceSheet(s: GameState, parcels: ParcelTable): BalanceSheetView;
/** Compact year-end stamp — enough to re-open last December without the rent roll. */
export declare function captureBalanceSnapshot(s: GameState, parcels: ParcelTable): BalanceSnapshot;
export declare function balanceSnapshotView(snap: BalanceSnapshot): BalanceSheetView;
/** Stamp December of each game year. Keeps one entry per year. */
export declare function maybeStampYearEndBalance(s: GameState, parcels: ParcelTable): void;
export declare function booksMonthAsYear(b: BooksMonth): BooksYear;
/**
 * THE MONTH'S REVENUE ON ONE DEED, stamped at the moment its NOI is booked so
 * the two are the same month of the same building. `egiYr` is the operating
 * statement's effective gross income; a leased fee's revenue is its coupon.
 */
export declare function stampPnlDeed(s: GameState, h: Holding, noiMonth: number, egiYr: number | null): void;
/**
 * MONTH-END ACCRUALS: interest on everything owed, and a twelfth of last
 * January's depreciation. Interest accrues on the balance outstanding at the
 * contract rate — the same `balance × rate / 12` `tickLoan` charges — whether
 * or not a cheque left this month; a loan in foreclosure is still accruing,
 * which is exactly what an accrual statement is for. Construction loans are
 * left out: their interest is capitalised into the job (see `dev`).
 */
export declare function stampPnlMonth(s: GameState): void;
/**
 * JANUARY TRUES THE YEAR UP. The return just filed is the one answer to how
 * much depreciation last year carried, so the year's accrual is replaced by
 * it — a deed bought in November and depreciated for the full year by the
 * return shows up here exactly as the return took it.
 */
export declare function closePnlDepreciation(s: GameState, closingYr: number, deprTotal: number): void;
export interface PnlView {
    yr: number;
    label: string;
    months: number;
    rev: number;
    intInc: number;
    fees: number;
    totalRev: number;
    propOpex: number;
    leasing: number;
    capex: number;
    /** Without the purchase deposits lost, which are the next line. */
    ga: number;
    deposits: number;
    totalOpex: number;
    ebitda: number;
    depr: number;
    deprFinal: boolean;
    ebit: number;
    intExp: number;
    gains: number;
    jv: number;
    pretax: number;
    taxes: number;
    net: number;
}
/**
 * One year of the income statement, assembled. Gains on sale come from the
 * exits ledger — the same figure the Realized gains tile prints — struck on
 * net proceeds over the depreciated basis (`saleTaxQuote`).
 */
export declare function pnlView(s: GameState, e: PnlYear): PnlView;
