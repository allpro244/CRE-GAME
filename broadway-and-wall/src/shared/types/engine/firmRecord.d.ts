import type { GameState, Rival } from "./types";
/** The longest return window the record is read over: five years, today's fiveYearReturn [D]. */
export declare const RECORD_WINDOW_M = 60;
/** Cash flows kept: the longest window plus one twelve-month review cycle, so a raise that closes up to a year after its trigger still has its window [D: design §1.1]. */
export declare const RECORD_CF_M: number;
/** January rows kept: the ten-year time-weighted return reads eleven [D]. */
export declare const RECORD_YR_ROWS = 11;
/** How a record ended. */
export type RecordEnd = "failed" | "retired" | "woundUp" | "takenPrivate" | "takeover" | "absorbed" | "net";
export interface FirmRecord {
    /** The month the record opened (the firm's birth, or the first close after a save older than the record). */
    openM: number;
    /** NAV at the last month close. */
    nav: number;
    /** Outside equity in and out since the last close, the firm's view (in > 0). */
    fIn: number;
    fOut: number;
    /** Chain-linked time-weighted index, 1 at the open. */
    idx: number;
    /** Flat [month, amount] pairs, the partners' view (a contribution < 0, a distribution > 0), trailing RECORD_CF_M months. */
    cf: number[];
    /** The in-kind pairs of `cf` (a merger in, a split out): no cash crossed to anyone outside. */
    ik?: number[];
    /** Flat [month, nav, idx] rows each January, trailing RECORD_YR_ROWS. */
    yr: number[];
    /** The terminal value to the partners, their view, and why. */
    end?: {
        m: number;
        v: number;
        why: RecordEnd;
    };
    /** The yr rows before the open were backfilled from eqHist (a save older than the record); their idx chains the race chart's growth. */
    approx?: boolean;
    /** The month of the last close (closeRecordMonth, closeRecord): the month `nav` and `idx` stand at (step 9.02). */
    cm?: number;
    /**
     * Pairs ever noted in `cf`, counted from the open (the first pair kept is
     * number np − cf.length/2), and how many of them `nav` held at the last
     * close. A flow noted after the month's close waits for the next one, so a
     * return over the record (fundSize.ts recordReturn) reads the flows by
     * this count, not by their month (step 9.02).
     */
    np?: number;
    cn?: number;
    /** `cn` at each yr row; −1 for a row written before the count was kept (not read). */
    yn?: number[];
    /**
     * THE LAST FUND CLOSE (step 9.02, rivals.ts closeSponsorFunds and a first
     * close): its month, the index then, the pools it closed on and their
     * year's money then (the next fund's level, fundSize.ts poolGrowth), and
     * its place in the funds the current principals have run (the fund-growth
     * law's sequence number, back to 1 when the lead leaves: firmMind.ts retirePrincipals, step 9.10).
     */
    fund?: {
        m: number;
        idx: number;
        poolCap: number;
        ids: ("local" | "family" | "endowment" | "pension")[];
        n: number;
    };
}
/** The firm's NAV for its record. */
export declare const navOf: (r: Rival) => number;
/**
 * Open the firm's record at `nav` (its NAV now unless given). A no-op if it is
 * open. `backfill`: a firm with history and no record (a save older than it,
 * or the opening roster) takes its January rows from the race chart, flagged
 * `approx`, so a window over them reads today's measure until the true record
 * has filled.
 */
export declare function openRecord(s: GameState, r: Rival, nav?: number, backfill?: boolean): FirmRecord;
/**
 * Outside equity crossed the firm's account: `v` > 0 came in (a call, a raise,
 * JV partners' money), < 0 went out (a distribution, JV partners' take).
 * Called after the cash has moved. `inKind`: a merger or a split, which moves
 * equity without cash. After the record's end the partners' cash is still
 * logged (the ledger stays whole) but no longer enters a month's return.
 */
export declare function noteFlow(s: GameState, r: Rival, v: number, inKind?: boolean): void;
/**
 * THE MONTH CLOSE, right after the firm's monthly mark (rivals.ts, after
 * markRival). Opens a record the first time a firm without one is seen.
 */
export declare function closeRecordMonth(s: GameState, r: Rival): void;
/**
 * THE END. The firm stops; `v` is what its partners got (their view). The
 * stub since the last close is linked on the same Dietz rule; a failure
 * takes the index to 0. Idempotent: the first close stands.
 */
export declare function closeRecord(s: GameState, r: Rival, v: number, why: RecordEnd): void;
/**
 * A dead firm's record, each month (the receiver's branch in rivals.ts): the
 * safety-net close for an ending that missed its own (counted as "net"; the
 * design's test expects none), and its flows dropped once no window can
 * reach them [D: RECORD_WINDOW_M after the end].
 */
export declare function deadRecordMonth(s: GameState, r: Rival): void;
