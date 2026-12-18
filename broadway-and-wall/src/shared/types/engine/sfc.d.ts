/** The economy's sectoral agents (ONE_ECONOMY_PLAN.md §1). */
export declare const ACCOUNTS: {
    readonly households: "hh";
    readonly government: "gov";
    readonly bank: "bank";
    readonly landlords: "land";
    readonly rest: "row";
    readonly market: "mkt";
};
/** A named agent (string) or a slot (number). */
export type Account = string | number;
export interface Ledger {
    /** Cash by named account. */
    bal: Record<string, number>;
    /** Loans outstanding by named borrower — the bank's claims on them. */
    loans: Record<string, number>;
    /** Slot accounts: cash and debt columns, `n` in use. */
    slot: {
        cash: Float64Array;
        debt: Float64Array;
        n: number;
        cls: string;
    };
    /** Bonds the city has sold, by holder. */
    bonds: Record<string, number>;
    /** This month's flows by "<from>><to>:<what>". */
    flow: Record<string, number>;
    /** Cumulative charge-offs, by borrower class. */
    chargeOffs: Record<string, number>;
    /** Transfers booked this month. */
    n: number;
}
export declare function newLedger(slotClass?: string, cap?: number): Ledger;
/** An account's class: a slot is its ledger's slot class ("firm"); a named account is its name. */
export declare const accountClass: (L: Ledger, a: Account) => string;
/** Make room for `n` slots (amortised doubling). */
export declare function ensureSlots(L: Ledger, n: number): void;
/** A new slot, cash and debt zero. Returns its index. */
export declare function addSlot(L: Ledger): number;
/** Remove closed slots, keeping order: `keep[i]` true keeps slot i. Returns the old index -> new index map (-1 dropped). Every closed slot must be empty. */
export declare function compactSlots(L: Ledger, keep: ArrayLike<boolean>): Int32Array;
/**
 * MOVE MONEY. The one way it moves. `what` names the payment; the flow is
 * booked under `key`, or "<from class>><to class>:<what>". A zero amount
 * books nothing; a non-finite one throws (a NaN once ate the player's
 * bankroll in silence; it will not eat the city's).
 */
export declare function transfer(L: Ledger, from: Account, to: Account, amount: number, what: string, key?: string): void;
export declare const cashOf: (L: Ledger, a: Account) => number;
export declare const debtOf: (L: Ledger, a: Account) => number;
/** A debt the borrower already carries when the books open: the bank's claim, no cash moving. */
export declare function openDebt(L: Ledger, borrower: Account, amount: number): void;
/** A loan: the bank pays the borrower and holds the claim. */
export declare function lend(L: Ledger, borrower: Account, amount: number, key?: string): void;
/** Principal repaid: cash back to the bank, the claim down by the same. */
export declare function repay(L: Ledger, borrower: Account, amount: number, key?: string): void;
/** A loan written off: no cash moves; the claim and the debt go together. Returns the amount. */
export declare function chargeOff(L: Ledger, borrower: Account): number;
/** The city sells a bond to `holder`: cash in, a bond outstanding. */
export declare function sellBond(L: Ledger, holder: string, amount: number): void;
/** THE IDENTITY: the sum of every balance, named and slot. Zero, to rounding. */
export declare function ledgerSum(L: Ledger): number;
/** The gross of every balance — what a rounding residual is measured against. */
export declare function ledgerGross(L: Ledger): number;
/** The bank's loan book: every claim, named and slot. */
export declare function loanBook(L: Ledger): number;
/** Balances summed by class. */
export declare function balancesByClass(L: Ledger): Record<string, number>;
/** Start a month: last month's flow table is dropped. */
export declare function newMonth(L: Ledger): void;
export { reviveF64, reviveLedger } from "@/shared/sfc";
