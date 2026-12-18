/**
 * A FIRM'S PER-DEED EQUITY LEDGER — competitor rebuild step 9.14.
 *
 * The player's deeds each keep their own equity cash ledger (types.ts
 * `GameState.deedCf`, `DeedLedger`, signed by `DEED_SIGN`), closed into the
 * exit (`closeDeedLedger`) so the record can say what each deal returned on
 * the money in it. The firms' realised rows said only what the street could
 * guess: an own-money sale counted as "a deed sold" whatever it made. This is
 * the same ledger on the firm's side, kept in `Rival.deedCf` and closed into
 * the realised row (`realised[].deedCf`), one rule for both (PARITY_PLAN.md).
 *
 * WHERE THE FIRM'S MONEY MEETS ONE BUILDING. The firm's cheques are tagged at
 * the events that already exist:
 *   - bought: the equity cheque and closing costs at a purchase (and a loan's
 *     fee at origination), which also opens the ledger (`from`);
 *   - borrowed: + the acquisition mortgage or a cash-out draw, − a balloon
 *     paid down or the loan retired out of the sale;
 *   - noi and debtSvc: each deed's own NOI and its own row's interest and
 *     amortisation (markRival's byBbl, monthlyService's byRow);
 *   - capex and leasing: the firm's capital plan and leasing spend, which it
 *     budgets on the whole book (tickAssetManagement), allocated to deeds by
 *     their marks, the base the budget was sized on [D];
 *   - dev: the sponsor's own development equity (the day-one cheque, the
 *     monthly draws past the facility, cash construction interest);
 *   - sold: the price less the selling costs, pre-tax as the player's is.
 * Corporate overhead, the line's interest and the firm's deposits are the
 * firm's, not a building's, as `ga` and `interest` are the player's.
 *
 * DATED BY QUARTER. The recurring flows (noi, debtSvc, capex, leasing) are
 * dated at the last month of their quarter; cheques (bought, sold, borrowed,
 * dev) at their month. A firm holds tens of deeds for decades and the whole
 * state is deep-cloned on every action, so a monthly pair per deed would
 * triple what a century of ledgers costs to carry; a flow dated at most two
 * months late moves an IRR by well under a tenth of a point at real-estate
 * rates [K: dating granularity, not a parameter of the game].
 *
 * NEVER TRUSTED: a ledger pooled with partners' money (a deed with deal
 * investors, `jvFund`), or one stamped at a mark — a deed the firm held before
 * the ledger existed (held at load, or bought before 9.14) opens at
 * −(mark − its loan) (`stamp`). Its multiple and IRR are kept for display; the
 * reputation reads only trusted rows (step 9.15).
 */
import type { DeedLedger, DeedResult, GameState, Rival } from "./types";
export type RivalLedgerKey = "bought" | "noi" | "debtSvc" | "capex" | "borrowed" | "sold" | "leasing" | "dev";
/** Book one signed owner-side flow onto a ledger (DEED_SIGN, cents). */
export declare function tagLedger(l: DeedLedger, month: number, key: RivalLedgerKey, amt: number): void;
/** Book a firm's cheque on one of its deeds. */
export declare function tagRivalDeed(s: GameState, r: Rival, key: RivalLedgerKey, amt: number, bbl: string | undefined): void;
/** Partners' money in the deed (jvFund): the ledger is not the firm's alone. */
export declare function poolRivalLedger(r: Rival, bbl: string): void;
/** Take a deed's ledger off the firm (the deed is leaving). */
export declare function takeRivalLedger(r: Rival, bbl: string): DeedLedger | undefined;
/** A deed that moves with a company (merger, take-private, an heirs' split) keeps its ledger: the entity moved, not the building. */
export declare function moveRivalLedger(from: Rival, to: Rival, bbl: string): void;
/** An assemblage folds a lot into its site (rivals.ts assembly): the site's ledger is all of their equity. */
export declare function foldRivalLedger(r: Rival, from: string, into: string, fromBoughtM: number): void;
/** Close a ledger taken off a leaving deed into what its realised row keeps. */
export declare function closeRivalLedger(l: DeedLedger | undefined, boughtM: number | undefined): DeedResult | undefined;
/**
 * THE MONTH'S OPERATING FLOWS, deed by deed, and the stamp for any deed with
 * no ledger yet. `byBbl` is markRival's per-deed mark and NOI, `svc` the
 * month's service by row; `capex` and `leasing` what the firm spent on the
 * book this month (allocated by mark).
 */
export declare function tagRivalMonth(s: GameState, r: Rival, byBbl: Record<string, {
    v: number;
    noi: number;
    cash?: number;
}>, svcByRow: Record<string, number>, capex: number, leasing: number): void;
/**
 * THE MONTH'S BOOK-LEVEL SPEND, waiting for the money block to allocate it
 * (GameState.rivalOpex): the street's renewal commissions (streetRolls.ts)
 * and tickAssetManagement's bills, taken by the firm's money block later in
 * the month (rivals.ts rivalMoneyMonth).
 */
export declare function noteRivalOpex(s: GameState, r: Rival, key: "capex" | "leasing", amt: number): void;
export declare function takeRivalOpex(s: GameState, r: Rival): {
    capex: number;
    leasing: number;
};
/** The one ledger rule, re-exported for the harness (test/rival-deedledger.mjs). */
export { ledgerResult } from "./types";
