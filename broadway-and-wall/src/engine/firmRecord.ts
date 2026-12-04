// THE FIRM RECORD — what a dollar did with this firm, net of the money its
// partners put in and took out (competitor rebuild step 9, PR 9.01; design
// step9-final §1). Written from 9.01; from 9.02 fundraising reads it
// (fundSize.ts) instead of the race chart (eqHist, which counts a capital
// call as a gain and a distribution as a loss).
//
//   NAV        book at the firm's own mark less debt plus cash, floored at 0
//              [D: limited liability; partners cannot lose more than their equity]
//   the month  closeRecordMonth, right after the firm's monthly mark: Modified
//              Dietz on the outside flows since the last close,
//              R = (NAV1 - NAV0 - F) / (NAV0 + F/2) [S: Dietz 1966; GIPS 2020
//              accepts it as the time-weighted approximation for a period],
//              R = 0 when NAV0 + F/2 <= 0 [D: no capital at risk], chain-linked
//              monthly into `idx`, floored at 0 [S: GIPS, linking at least monthly]
//   flows      noteFlow at the verified legs only (design §1.3): JV partners'
//              money in and out, own-pool takes, fund closes, capital calls,
//              distributions. Openings are not flows (the record opens at that
//              NAV); a merger or a split is an IN-KIND flow (`ik`): it keeps the
//              survivor from being credited with equity it was handed, and no
//              cash crossed to anyone outside.
//   the end    closeRecord, once, wherever a firm stops: its terminal value to
//              its partners (`end.v`, their view). A dead firm with no close is
//              closed at NAV by the safety net ("net"), which should never fire.
//
// eqHist is unchanged: it still feeds the display, reputation's opening
// equity (reputation.ts firstEq, which is not a return) and the backfill here.
import type { GameState, Rival } from "./types";

/** The longest return window the record is read over: five years, today's fiveYearReturn [D]. */
export const RECORD_WINDOW_M = 60;
/** Cash flows kept: the longest window plus one twelve-month review cycle, so a raise that closes up to a year after its trigger still has its window [D: design §1.1]. */
export const RECORD_CF_M = RECORD_WINDOW_M + 12;
/** January rows kept: the ten-year time-weighted return reads eleven [D]. */
export const RECORD_YR_ROWS = 11;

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
  end?: { m: number; v: number; why: RecordEnd };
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
  fund?: { m: number; idx: number; poolCap: number; ids: ("local" | "family" | "endowment" | "pension")[]; n: number };
}

/** The firm's equity, unfloored: book at its own mark less debt, plus cash (rivals.ts eqOf). */
const rawEq = (r: Rival) => (r.aum ?? 0) - (r.debt ?? 0) + (r.cash ?? 0);
/** The firm's NAV for its record. */
export const navOf = (r: Rival): number => Math.max(0, Math.round(rawEq(r)));

/**
 * Open the firm's record at `nav` (its NAV now unless given). A no-op if it is
 * open. `backfill`: a firm with history and no record (a save older than it,
 * or the opening roster) takes its January rows from the race chart, flagged
 * `approx`, so a window over them reads today's measure until the true record
 * has filled.
 */
export function openRecord(s: GameState, r: Rival, nav = navOf(r), backfill = false): FirmRecord {
  if (r.record) return r.record;
  const rec: FirmRecord = { openM: s.month, nav: Math.max(0, Math.round(nav)), fIn: 0, fOut: 0, idx: 1, cf: [], yr: [] };
  if (backfill && r.eqHist?.length) {
    for (const [y, eq] of r.eqHist.slice(-RECORD_YR_ROWS)) {
      const v = Math.max(0, eq);
      rec.yr.push(Math.round(y * 12), v, rec.nav > 0 ? v / rec.nav : 0);
      (rec.yn ??= []).push(0);
    }
    rec.approx = true;
  }
  r.record = rec;
  return rec;
}

/**
 * Outside equity crossed the firm's account: `v` > 0 came in (a call, a raise,
 * JV partners' money), < 0 went out (a distribution, JV partners' take).
 * Called after the cash has moved. `inKind`: a merger or a split, which moves
 * equity without cash. After the record's end the partners' cash is still
 * logged (the ledger stays whole) but no longer enters a month's return.
 */
export function noteFlow(s: GameState, r: Rival, v: number, inKind = false): void {
  if (!v) return;
  if (!r.record && r.failedM !== undefined) return;   // dead before the record existed
  const rec = r.record ?? openRecord(s, r, inKind ? navOf(r) : rawEq(r) - v);
  if (!rec.end) { if (v > 0) rec.fIn += v; else rec.fOut -= v; }
  rec.np = (rec.np ?? rec.cf.length / 2) + 1;
  rec.cf.push(s.month, -v);
  if (inKind) (rec.ik ??= []).push(s.month, -v);
}

/** Drop pairs older than `m0` from a flat [m, v] list. */
function trim(a: number[] | undefined, m0: number): void {
  if (!a) return;
  let k = 0;
  while (k < a.length && a[k] < m0) k += 2;
  if (k) a.splice(0, k);
}

/**
 * THE MONTH CLOSE, right after the firm's monthly mark (rivals.ts, after
 * markRival). Opens a record the first time a firm without one is seen.
 */
export function closeRecordMonth(s: GameState, r: Rival): void {
  const rec = r.record ?? openRecord(s, r, navOf(r), true);
  if (rec.end) return;
  const nav = navOf(r);
  const F = rec.fIn - rec.fOut;
  const d = rec.nav + 0.5 * F;
  const R = d > 0 ? (nav - rec.nav - F) / d : 0;
  rec.idx = Math.max(0, rec.idx * (1 + R));
  rec.nav = nav;
  rec.fIn = 0; rec.fOut = 0;
  rec.cm = s.month;
  rec.cn = rec.np ?? rec.cf.length / 2;
  // January, the race chart's month
  if (s.month > 0 && s.month % 12 === 0) {
    const yn = (rec.yn ??= []);
    while (yn.length < rec.yr.length / 3) yn.unshift(-1);
    rec.yr.push(s.month, nav, rec.idx);
    yn.push(rec.cn);
    if (rec.yr.length > 3 * RECORD_YR_ROWS) rec.yr.splice(0, rec.yr.length - 3 * RECORD_YR_ROWS);
    if (yn.length > RECORD_YR_ROWS) yn.splice(0, yn.length - RECORD_YR_ROWS);
  }
  const m0 = s.month - RECORD_CF_M;
  if (rec.cf.length && rec.cf[0] < m0) { trim(rec.cf, m0); trim(rec.ik, m0); }
}

/**
 * THE END. The firm stops; `v` is what its partners got (their view). The
 * stub since the last close is linked on the same Dietz rule; a failure
 * takes the index to 0. Idempotent: the first close stands.
 */
export function closeRecord(s: GameState, r: Rival, v: number, why: RecordEnd): void {
  const rec = r.record ?? openRecord(s, r);
  if (rec.end) return;
  const F = rec.fIn - rec.fOut;
  const d = rec.nav + 0.5 * F;
  const R = d > 0 ? (v - rec.nav - F) / d : 0;
  rec.idx = why === "failed" ? 0 : Math.max(0, rec.idx * (1 + R));
  rec.nav = Math.max(0, Math.round(v));
  rec.fIn = 0; rec.fOut = 0;
  rec.cm = s.month;
  rec.cn = rec.np ?? rec.cf.length / 2;
  rec.end = { m: s.month, v: Math.round(v), why };
}

/**
 * A dead firm's record, each month (the receiver's branch in rivals.ts): the
 * safety-net close for an ending that missed its own (counted as "net"; the
 * design's test expects none), and its flows dropped once no window can
 * reach them [D: RECORD_WINDOW_M after the end].
 */
export function deadRecordMonth(s: GameState, r: Rival): void {
  const rec = r.record;
  if (!rec) return;
  if (!rec.end) closeRecord(s, r, navOf(r), "net");
  if (s.month > rec.end!.m + RECORD_WINDOW_M && rec.cf.length) { rec.cf = []; delete rec.ik; }
}
