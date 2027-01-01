import type { ParcelTable } from "@/data/types";
import type { GameState } from "./types";
import type { LossClass } from "./pricing";
export type BookLoanKind = "senior" | "mezz" | "construction" | "facility" | "line";
/**
 * How the loan is performing, in a credit officer's three words.
 *
 *   current — paying as agreed.
 *   watch   — paying, but something is wrong: a tripped covenant and a cash
 *             sweep, a borrower whose whole book is under strain. Classified,
 *             not delinquent; it earns its coupon.
 *   default — not paying, or past its maturity with no takeout: arrears, a
 *             matured balloon in workout, a filed foreclosure, a construction
 *             job whose sponsor died. Nonaccrual — it earns nothing and it is
 *             what the desk's delinquency line counts.
 */
export type BookLoanStatus = "current" | "watch" | "default";
export interface BookLoan {
    /** The desk on the other side — whoever holds the paper today. */
    holder: string;
    /** "player", or a rival's id. */
    borrower: string;
    kind: BookLoanKind;
    balance: number;
    /** All you owe on it, where its lender sold other banks a part and `balance` is what it kept. Yours only. */
    owed?: number;
    status: BookLoanStatus;
    bbl?: string;
    /** Asset class of the collateral, when parcels were supplied. Construction paper is "construction". */
    klass?: string;
    /** What it is for its expected loss and capital (pricing.ts). */
    cls: LossClass;
    /** The coupon, where the loan carries one. */
    ratePct?: number;
    /** The month it was written, where the loan records it — the competitive tape counts new paper. */
    originM?: number;
    /** The borrower's name, for the statement (the player is "You"; a firm or a holder by name). */
    name?: string;
    /** The month the balloon is due, where the loan has one (term loans; not lines or construction). */
    maturityM?: number;
}
/** The desk that writes the firm's revolver. See credit.ts lineLender. */
export declare function lineHolder(s: GameState): string | undefined;
/**
 * EVERY NAMED LOAN IN TOWN. `parcels` is optional: without it the list carries
 * no asset class, which is all the monthly lender tick needs; the class ledger
 * passes it.
 */
export declare function cityLoanBook(s: GameState, parcels?: ParcelTable): BookLoan[];
export interface DeskTotals {
    /** Every named dollar this desk has out. */
    named: number;
    /** Of which not paying (status "default"). */
    defaulted: number;
    /** Of which on watch. */
    watch: number;
    /** Of which lent to the player — the single-name test. */
    yours: number;
    /** By collateral class, when parcels were supplied. */
    byClass: Record<string, number>;
    /** By loan type (pricing.ts LossClass): balance, in default, on watch, count. */
    byCls: Partial<Record<LossClass, {
        bal: number;
        def: number;
        watch: number;
        n: number;
    }>>;
    /** Coupon dollars a year on the performing paper that carries a coupon, and that paper's balance. */
    couponYr: number;
    rated: number;
    /** Term loans written in month `origM` (asked for), by dollars — the competitive tape. */
    orig: number;
}
/** The book, summed by the desk that holds it. `origM` counts the term paper written that month. */
export declare function deskTotals(book: BookLoan[], origM?: number): Record<string, DeskTotals>;
