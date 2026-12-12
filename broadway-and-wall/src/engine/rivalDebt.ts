// A COMPETITOR'S DEBT, LOAN BY LOAN.
//
// A firm on this street used to carry one number, `Rival.debt`, and the
// mortgage record (ledger.ts) was a projection of it: every month the number
// was spread across the firm's financed deeds by appraised value, every row
// took the firm's status, and the desk on each row was a hashed guess. So a
// sale retired "the firm's leverage times the price" rather than the loan on
// the building, a balloon was a hashed date rather than a term somebody
// agreed, one firm's squeeze defaulted every loan it had at once, and the
// revolver was a lifetime tally of draws with no balance to repay.
//
// Now the loans are the truth and the number is their sum (BANKING.md,
// "Handoff to the rivals revamp"):
//
//   r.debt = Σ rows on s.cityLoans (one first mortgage per deed)
//          + r.lineBal (the corporate revolver, at the firm's bank)
//          + Σ construction balances on its live jobs (s.cityJobs)
//
// A ROW IS ORIGINATED BY THE DESK THAT WROTE IT. The amount is sized where it
// always was (`streetRefiProceeds` / `acquisitionLoan`); the desk is the
// cheapest one in town that will write that amount on that building today —
// `quote(..., street = true)`, the same sheet the player is quoted off — and
// that has room for it under the two rules `placeLoan` enforces: one
// borrower's share of the book (`singleNameCap`) and the capital to carry a
// bigger book (`capital / targetCapital − book`). Its coupon and its balloon
// are that desk's.
//
// THE LINE is an outstanding balance at one named bank, priced like the
// player's: the bank's own junior-paper price (credit.ts locRate). A sale pays
// the mortgage on the building at the closing table and then the line out of
// what is left, because a revolver's borrowing base just lost a building.
//
// Nothing here draws on the RNG stream.
import type { CityLoan, CreditRecord, GameState, Rival } from "./types";
import { memoCheck, mleg, rk } from "./types";
import { bridgeDesk, matchedRate, noteCompetition, productById, productSpread, quote, streetRateAt, REFI_FEE, nameLimit, windowOpen, CAP_TERM_M, type StabView, relOn, relDiscountAt, bumpFile, covenantTestMonth, noteLoanClosed, noteLoanDefault, noteResolved, recordSpread, DEFAULT_DPD_M } from "./debt";
import { capPremiumOn, monthlyPayment } from "./amortize";
import { chargeLenderLoss, targetCapital, deskPxOf } from "./lenders";
import type { Lender } from "./lenders";
import { bankRatePct, liveSpread } from "./pricing";
import { shortIndexOf } from "./market";
import { why } from "./why";

/** Deterministic 0..1 from a string. */
function hash01(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100000) / 100000;
}

/**
 * ITS FILE WITH THE DESKS (competitor rebuild step 9.08a): the player's file,
 * kept the player's way. It used to be two quirks drawn at founding — a "late
 * payer" half a point wider on every loan it ever took, a "loyal" firm fifteen
 * basis points inside — a label where a record belongs. Now a firm earns its
 * file at each desk on the events the player's is moved by, by the same
 * amounts (debt.ts bumpLenderRel's callers). The file earns the desk's
 * patience with an extension; the price is the firm's credit record, priced
 * the way the player's is (debt.ts recordSpread, step 9.08b).
 */
export function rivalRelOf(r: Rival, lender: string): number {
  return relOn(r.lenderRel, lender);
}
/** Move the firm's file at one desk (debt.ts bumpFile, the player's arithmetic). */
export function bumpRivalRel(r: Rival, lender: string | undefined, amt: number): void {
  if (!lender) return;
  r.lenderRel = bumpFile(r.lenderRel, lender, amt);
}
/**
 * WHAT ITS RECORD DOES TO ITS COUPON, points (+ wider than the sheet, −
 * inside it): the expected-loss price of its loans that defaulted against
 * the book's (debt.ts recordSpread, step 9.08b), the same at every desk and
 * the same law as the player's. A firm that has never borrowed pays the sheet.
 */
export function recordSpreadOf(s: GameState, r: Rival): number {
  return recordSpread(s, r.creditRec);
}

// ------------------------------------------------------------------ reading

/**
 * THE RECORD BY BORROWER. Every firm's service, amortisation, payment status
 * and debt total reads its own rows, and the record is keyed by BBL — numeric
 * keys, which every walk has to collect and sort — so a walk per firm per
 * reader was a tenth of the month. The index is the walk done once: each
 * firm's rows in record order, rebuilt whenever the record is a different
 * object or anything has put a row on it, taken one off or moved one to
 * another borrower. Every such write in the engine calls `loanBookTouched()`;
 * and as a backstop for any writer that does not (a harness deleting a row),
 * a firm's rows are checked on every read — each still on the record under
 * its key and still this firm's — and any miss rebuilds. (Balances, rates and
 * statuses are read off the rows themselves and need no bump.)
 */
let LOAN_REV = 0;
export function loanBookTouched(): void { LOAN_REV++; }
/**
 * `byL`: each desk's rows in record order, the same walk read by lender (perf,
 * 2026-12-12): a desk's room summed its rows by walking the whole record at
 * every ask outside a pass (deskRoomWalk, ~3% of a late giant month). Kept
 * current by the same rules as `by`; no writer moves a row to another lender
 * in place (rows are put, replaced or deleted by key), and every read checks
 * its rows are still on the record under their key and still this desk's.
 */
type LoanIx = { book: Record<string, CityLoan>; rev: number; by: Map<string, { keys: string[]; rows: CityLoan[] }>; byL: Map<string, { keys: string[]; rows: CityLoan[] }> };
let LOAN_IX: LoanIx | null = null;
function buildLoanIx(L: Record<string, CityLoan>): LoanIx {
  const by: LoanIx["by"] = new Map(), byL: LoanIx["byL"] = new Map();
  for (const k in L) {
    const x = L[k];
    const e = by.get(x.obligorId);
    if (e) { e.keys.push(k); e.rows.push(x); } else by.set(x.obligorId, { keys: [k], rows: [x] });
    const f = byL.get(x.lender);
    if (f) { f.keys.push(k); f.rows.push(x); } else byL.set(x.lender, { keys: [k], rows: [x] });
  }
  return { book: L, rev: LOAN_REV, by, byL };
}
/** Put `key`/`row` into a list kept in record order: a new numeric key sits among the numeric keys in ascending order. */
function placeIn(m: Map<string, { keys: string[]; rows: CityLoan[] }>, id: string, key: string, row: CityLoan): void {
  const n = Number(key);
  const e = m.get(id);
  if (!e) { m.set(id, { keys: [key], rows: [row] }); return; }
  let i = 0;
  while (i < e.keys.length && isIndexKey(e.keys[i]) && Number(e.keys[i]) < n) i++;
  e.keys.splice(i, 0, key);
  e.rows.splice(i, 0, row);
}
/** An array-index key: for..in walks these first, in ascending numeric order. */
const isIndexKey = (k: string) => /^(?:0|[1-9][0-9]*)$/.test(k) && Number(k) <= 4294967294;
/**
 * PUT A ROW ON THE RECORD, keeping the index current where that is the same
 * as rebuilding it: a NEW numeric key (every BBL is one) sits among the
 * numeric keys in ascending order, ahead of every other key, so it goes into
 * its borrower's list at exactly that place. Anything else — a key already on
 * the record, a non-numeric key, an index that was not current — just bumps.
 */
function loanPut(L: Record<string, CityLoan>, key: string, row: CityLoan): void {
  const ix = LOAN_IX;
  const current = !!ix && ix.book === L && ix.rev === LOAN_REV;
  const existed = Object.prototype.hasOwnProperty.call(L, key);
  L[key] = row;
  if (!current || existed || !isIndexKey(key)) { loanBookTouched(); return; }
  placeIn(ix!.by, row.obligorId, key, row);
  placeIn(ix!.byL, row.lender, key, row);
}

/** This firm's rows in record order, off the index; null when the record is empty or absent. */
function obligorRows(s: GameState, id: string): CityLoan[] | null {
  const L = s.cityLoans;
  if (!L) return null;
  let ix = LOAN_IX;
  if (!ix || ix.book !== L || ix.rev !== LOAN_REV) ix = LOAN_IX = buildLoanIx(L);
  let e = ix.by.get(id);
  if (e) {
    for (let i = 0; i < e.rows.length; i++) {
      const x = e.rows[i];
      if (L[e.keys[i]] !== x || x.obligorId !== id) { ix = LOAN_IX = buildLoanIx(L); e = ix.by.get(id); break; }
    }
  }
  return e ? e.rows : null;
}

/** The by-desk lists, current and checked row by row (each still on the record under its key, still that desk's). */
function lenderIx(L: Record<string, CityLoan>): LoanIx["byL"] {
  let ix = LOAN_IX;
  if (!ix || ix.book !== L || ix.rev !== LOAN_REV) ix = LOAN_IX = buildLoanIx(L);
  for (const [name, e] of ix.byL) for (let i = 0; i < e.rows.length; i++) {
    const x = e.rows[i];
    if (L[e.keys[i]] !== x || x.lender !== name) return (LOAN_IX = buildLoanIx(L)).byL;
  }
  return ix.byL;
}
/** This desk's rows in record order, off the index (byL); null when it has none. Callers only read it. */
function lenderRows(s: GameState, name: string): CityLoan[] | null {
  const L = s.cityLoans;
  if (!L) return null;
  let ix = LOAN_IX;
  if (!ix || ix.book !== L || ix.rev !== LOAN_REV) ix = LOAN_IX = buildLoanIx(L);
  let e = ix.byL.get(name);
  if (e) {
    for (let i = 0; i < e.rows.length; i++) {
      const x = e.rows[i];
      if (L[e.keys[i]] !== x || x.lender !== name) { ix = LOAN_IX = buildLoanIx(L); e = ix.byL.get(name); break; }
    }
  }
  return e ? e.rows : null;
}

/** This firm's mortgages on the record, in record order (a fresh array the caller may sort). */
export function rowsOf(s: GameState, r: Rival): CityLoan[] {
  const rows = obligorRows(s, r.id);
  return rows ? rows.slice() : [];
}
/** The mortgage on one of this firm's deeds, if it has one. */
export function rowOn(s: GameState, r: Rival, bbl: string): CityLoan | undefined {
  const x = s.cityLoans?.[bbl];
  return x && x.obligorId === r.id ? x : undefined;
}
export function termDebtOf(s: GameState, r: Rival): number {
  let t = 0;
  const rows = obligorRows(s, r.id);
  if (rows) for (const x of rows) t += x.balance;
  return t;
}
export function jobDebtOf(s: GameState, r: Rival): number {
  let t = 0;
  for (const j of s.cityJobs ?? []) if (j.firmId === r.id) t += j.debt ?? 0;
  return t;
}
/** r.debt is the sum of what the firm actually owes. Call after any change to a row, the line, or a job. */
export function syncDebt(s: GameState, r: Rival) {
  r.debt = Math.round(termDebtOf(s, r) + (r.lineBal ?? 0) + jobDebtOf(s, r));
}

// ------------------------------------------------------------------ the desks

/**
 * HOW MUCH MORE THIS DESK WILL LEND THIS BORROWER — `placeLoan`'s two rules.
 * The single-name limit counts every named loan the desk holds against the
 * firm (its mortgages and its line); headroom is the book the desk's capital
 * carries at its own target, less the book it has. The opening record is
 * the exception `placeLoan` always made: those mortgages already exist inside
 * the stated books the city opened with, so a desk's named street paper only
 * has to stay within three quarters of that book.
 */
/**
 * SPEED (2026-11-12): THE LOAN RECORD, SUMMED ONCE FOR A PASS THAT ONLY READS
 * IT. A bid round asks every firm in the room how much room its desks have,
 * and each ask walked every street loan in town (600+ by year 50) — 10% of a
 * month. Inside `withLoanIndex` the walk is done once: each desk's book and
 * each borrower's exposure, accumulated in the record's own order, so every
 * sum is the one the walk would give, to the last bit. Only for passes that
 * write no loan (propmarket.ts bidRound's bids).
 */
type LoanIdx = {
  L: unknown; desk: Map<string, { onDesk: number; byObl: Map<string, number> }>; held?: boolean;
  /**
   * THE FIRMS' LINES AND JOB LOANS, read once for the pass too (perf,
   * 2026-12-11): every desk's room added each firm's drawn line and each of
   * the borrower's construction loans by walking the whole roster and every
   * job, at every ask. Kept in the roster's and the jobs' own order, so each
   * sum below adds the same numbers in the same order as the walk.
   * `R`/`J` are the roster and job list the index was read from.
   */
  R: unknown; J: unknown;
  lines: Map<string, { id: string; bal: number }[]>;
  jobs: Map<string, { lender: string | undefined; debt: number | undefined }[]>;
};
let loanIdx: LoanIdx | null = null;
export function withLoanIndex<T>(s: GameState, fn: () => T): T {
  const prev = loanIdx;
  // inside a held pass (withLoanIndexHeld) the record is summed once for every round in it
  if (prev?.held && prev.L === s.cityLoans) {
    if (memoCheck.on && !sameIdx(prev, loanIndexOf(s))) throw new Error(`MEMO_CHECK withLoanIndex month ${s.month}: the loan record moved inside a held pass`);
    return fn();
  }
  loanIdx = loanIndexOf(s);
  try { return fn(); } finally { loanIdx = prev; }
}
/**
 * A PASS THAT WRITES NO LOAN AT ALL (perf, 2026-12-07): the month's review of
 * the tape builds every listing's room (firmDeals.ts reviewTape A) before any
 * deal closes, and each room summed the whole record again. Inside this the
 * record is summed once and every bid round reads that sum. The harness's
 * check (types.ts memoCheck) sums it again at each round and throws if it moved.
 */
export function withLoanIndexHeld<T>(s: GameState, fn: () => T): T {
  const prev = loanIdx;
  loanIdx = { ...loanIndexOf(s), held: true };
  try { return fn(); } finally { loanIdx = prev; }
}
function sameIdx(a: LoanIdx, b: LoanIdx): boolean {
  if (a.desk.size !== b.desk.size) return false;
  for (const [k, d] of a.desk) {
    const e = b.desk.get(k);
    if (!e || !Object.is(d.onDesk, e.onDesk) || d.byObl.size !== e.byObl.size) return false;
    for (const [o, v] of d.byObl) if (!Object.is(e.byObl.get(o), v)) return false;
  }
  return true;
}
function loanIndexOf(s: GameState): LoanIdx {
  const desk: LoanIdx["desk"] = new Map();
  const L = s.cityLoans;
  // each desk's sums off its own rows in record order (lenderIx): the same additions, in the same order, as walking the record
  if (L) for (const [name, e] of lenderIx(L)) {
    let d: { onDesk: number; byObl: Map<string, number> } | undefined;
    for (const x of e.rows) {
      if (x.heldBy) continue;
      if (!d) { d = { onDesk: 0, byObl: new Map() }; desk.set(name, d); }
      const v = x.balance * (x.share ?? 1);
      d.onDesk += v;
      if (x.obligorId !== undefined) d.byObl.set(x.obligorId, (d.byObl.get(x.obligorId) ?? 0) + v);
    }
  }
  const lines: LoanIdx["lines"] = new Map();
  for (const r of s.rivals ?? []) {
    if (!((r.lineBal ?? 0) > 0) || r.lineBank === undefined) continue;
    let a = lines.get(r.lineBank);
    if (!a) lines.set(r.lineBank, (a = []));
    a.push({ id: r.id, bal: r.lineBal! });
  }
  const jobs: LoanIdx["jobs"] = new Map();
  for (const j of s.cityJobs ?? []) {
    if (j.firmId === undefined) continue;
    let a = jobs.get(j.firmId);
    if (!a) jobs.set(j.firmId, (a = []));
    a.push({ lender: j.lender, debt: j.debt });
  }
  return { L, desk, R: s.rivals, J: s.cityJobs, lines, jobs };
}
/** The pass's index when it was read from this state's loans, roster and jobs. */
function sideIdx(s: GameState): LoanIdx | null {
  const ix = loanIdx;
  return ix && ix.L === s.cityLoans && ix.R === s.rivals && ix.J === s.cityJobs ? ix : null;
}
/** The street loans' part of a desk's book and of one borrower's exposure to it: from the pass's index when there is one. */
function loansOn(s: GameState, lender: string, obligorId: string): { onDesk: number; exposure: number } | null {
  const ix = loanIdx;
  if (!ix || ix.L !== s.cityLoans) return null;
  const d = ix.desk.get(lender);
  return d ? { onDesk: d.onDesk, exposure: d.byObl.get(obligorId) ?? 0 } : { onDesk: 0, exposure: 0 };
}

/**
 * MONTH 0 IS THE OPENING, WHOEVER ASKS (2026-11-28). The opening books a
 * desk's room as three quarters of its book less what is on the record; from
 * the first month it is capital over the target ratio less the book. The
 * opening tape (sim.ts firstListings) asked with `opening`, but every other
 * deal struck before the first month had run — negotiate's reservation
 * (acquire.ts reservationOf), the buy paths, a screen's bid round — got the
 * steady-state room, which the opening has not set up, so no firm could
 * bid: 40 of 41 opening listings drew none (seed 20261, with `opening` 28
 * did), and the player's offer at the ask was agreed under a street bid the
 * tape itself had recorded (seed 20261: 14 of 14 listings whose opening round
 * bid over the ask; 4242: 10 of 10). newGame sets month 0 and tickMonth moves
 * the month on before anything in it runs, so month 0 is the opening as a
 * fact of the state, not of the caller. `opening` stays for a caller that
 * means it explicitly.
 */
const atOpening = (s: GameState, opening: boolean): boolean => opening || s.month === 0;

/** Some live desk would take `amount` more against this name. */
/** `opening`: the desks' room as the opening books it (`deskRoom` opening: three quarters of the book less what is on the record), for a deal struck before the first month has run — which month 0 always is (`atOpening`). */
export function deskWithRoom(s: GameState, obligorId: string, amount: number, opening = false): boolean {
  opening = atOpening(s, opening);
  const ix = sideIdx(s);
  if (!ix) return deskWithRoomWalk(s, obligorId, amount, opening);
  const v = deskWithRoomIx(s, ix, obligorId, amount, opening);
  if (memoCheck.on && v !== deskWithRoomWalk(s, obligorId, amount, opening)) throw new Error(`MEMO_CHECK deskWithRoom ${obligorId} month ${s.month}: the index's lines or jobs differ from a walk`);
  return v;
}
/** deskWithRoom off the pass's index (sideIdx): the same sums, in the same order, without walking the roster and the jobs. */
function deskWithRoomIx(s: GameState, ix: LoanIdx, obligorId: string, amount: number, opening: boolean): boolean {
  const lenders = s.lenders ?? [];
  const acc = new Map<string, { onDesk: number; exposure: number }>();
  for (const l of lenders) if (l.failedM === undefined && !acc.has(l.name)) acc.set(l.name, { onDesk: 0, exposure: 0 });
  if (!acc.size) return false;
  for (const [name, a] of acc) {
    const d = ix.desk.get(name);
    if (d) { a.onDesk = d.onDesk; a.exposure = d.byObl.get(obligorId) ?? 0; }
  }
  for (const [bank, xs] of ix.lines) {
    const a = acc.get(bank);
    if (!a) continue;
    for (const x of xs) { a.onDesk += x.bal; if (x.id === obligorId) a.exposure += x.bal; }
  }
  for (const j of ix.jobs.get(obligorId) ?? []) {
    if (!(j.debt ?? 0) || !j.lender) continue;
    const a = acc.get(j.lender);
    if (a) a.exposure += j.debt!;
  }
  for (const l of lenders) {
    if (l.failedM !== undefined) continue;
    const a = acc.get(l.name)!;
    const nameRoom = nameLimit(l) - a.exposure;
    const room = opening ? l.book * 0.75 - a.onDesk : l.capital / Math.max(0.01, targetCapital(l.name)) - l.book;
    if (Math.min(nameRoom, room) >= amount) return true;
  }
  return false;
}
function deskWithRoomWalk(s: GameState, obligorId: string, amount: number, opening: boolean): boolean {
  // `deskRoom` for every live desk off ONE pass over the record: each desk's
  // totals accumulate in the same order, so each is the number deskRoom gives.
  const lenders = s.lenders ?? [];
  const acc = new Map<string, { onDesk: number; exposure: number }>();
  for (const l of lenders) if (l.failedM === undefined && !acc.has(l.name)) acc.set(l.name, { onDesk: 0, exposure: 0 });
  if (!acc.size) return false;
  const L = s.cityLoans;
  if (loanIdx && loanIdx.L === L) {
    for (const [name, a] of acc) { const x = loansOn(s, name, obligorId)!; a.onDesk = x.onDesk; a.exposure = x.exposure; }
  } else if (L) for (const [name, e] of lenderIx(L)) {
    const a = acc.get(name);
    if (!a) continue;
    for (const x of e.rows) {
      if (x.heldBy) continue;
      a.onDesk += x.balance * (x.share ?? 1);
      if (x.obligorId === obligorId) a.exposure += x.balance * (x.share ?? 1);
    }
  }
  for (const r of s.rivals ?? []) {
    if ((r.lineBal ?? 0) > 0) {
      const a = r.lineBank === undefined ? undefined : acc.get(r.lineBank);
      if (!a) continue;
      a.onDesk += r.lineBal!;
      if (r.id === obligorId) a.exposure += r.lineBal!;
    }
  }
  // The construction loans are loans to the same borrower (12 CFR 32.2(q)).
  for (const j of s.cityJobs ?? []) {
    if (j.firmId !== obligorId || !(j.debt ?? 0) || !j.lender) continue;
    const a = acc.get(j.lender);
    if (a) a.exposure += j.debt!;
  }
  for (const l of lenders) {
    if (l.failedM !== undefined) continue;
    const a = acc.get(l.name)!;
    const nameRoom = nameLimit(l) - a.exposure;
    const room = opening ? l.book * 0.75 - a.onDesk : l.capital / Math.max(0.01, targetCapital(l.name)) - l.book;
    if (Math.min(nameRoom, room) >= amount) return true;
  }
  return false;
}

export function deskRoom(s: GameState, l: Lender, obligorId: string, opening = false): number {
  if (l.failedM !== undefined) return 0;
  opening = atOpening(s, opening);
  const ix = sideIdx(s);
  if (!ix) return deskRoomWalk(s, l, obligorId, opening);
  const v = deskRoomIx(ix, l, obligorId, opening);
  if (memoCheck.on) {
    const w = deskRoomWalk(s, l, obligorId, opening);
    if (!Object.is(v, w)) throw new Error(`MEMO_CHECK deskRoom ${l.name}/${obligorId} month ${s.month}: index ${v}, walk ${w}`);
  }
  return v;
}
/** deskRoom off the pass's index (sideIdx): the same sums, in the same order, without walking the roster and the jobs. */
function deskRoomIx(ix: LoanIdx, l: Lender, obligorId: string, opening: boolean): number {
  const d = ix.desk.get(l.name);
  let onDesk = d ? d.onDesk : 0, exposure = d ? d.byObl.get(obligorId) ?? 0 : 0;
  for (const x of ix.lines.get(l.name) ?? []) { onDesk += x.bal; if (x.id === obligorId) exposure += x.bal; }
  for (const j of ix.jobs.get(obligorId) ?? []) if (j.lender === l.name) exposure += j.debt ?? 0;
  const nameRoom = nameLimit(l) - exposure;
  const room = opening
    ? l.book * 0.75 - onDesk
    : l.capital / Math.max(0.01, targetCapital(l.name)) - l.book;
  return Math.min(nameRoom, room);
}
function deskRoomWalk(s: GameState, l: Lender, obligorId: string, opening: boolean): number {
  let exposure = 0, onDesk = 0;
  const L = s.cityLoans;
  const ix = loansOn(s, l.name, obligorId);
  if (ix) { onDesk = ix.onDesk; exposure = ix.exposure; }
  else if (L) {
    // the desk's own rows, in record order (lenderRows): the same sums as walking the record
    const rows = lenderRows(s, l.name);
    if (rows) for (const x of rows) {
      if (x.heldBy) continue;
      onDesk += x.balance * (x.share ?? 1);
      if (x.obligorId === obligorId) exposure += x.balance * (x.share ?? 1);
    }
    if (memoCheck.on) {
      let o2 = 0, e2 = 0;
      for (const k in L) { const x = L[k]; if (x.lender !== l.name || x.heldBy) continue; o2 += x.balance * (x.share ?? 1); if (x.obligorId === obligorId) e2 += x.balance * (x.share ?? 1); }
      if (!Object.is(o2, onDesk) || !Object.is(e2, exposure)) throw new Error(`MEMO_CHECK lenderRows ${l.name}/${obligorId} month ${s.month}: rows ${onDesk}/${exposure}, walk ${o2}/${e2}`);
    }
  }
  for (const r of s.rivals ?? []) {
    if (r.lineBank === l.name && (r.lineBal ?? 0) > 0) {
      onDesk += r.lineBal!;
      if (r.id === obligorId) exposure += r.lineBal!;
    }
  }
  for (const j of s.cityJobs ?? []) if (j.firmId === obligorId && j.lender === l.name) exposure += j.debt ?? 0;
  const nameRoom = nameLimit(l) - exposure;
  const room = opening
    ? l.book * 0.75 - onDesk
    : l.capital / Math.max(0.01, targetCapital(l.name)) - l.book;
  return Math.min(nameRoom, room);
}

/** `deskRoom(s, l, obligorId, opening)` for every desk in `s.lenders`, off one walk of the record. */
function deskRooms(s: GameState, obligorId: string, opening: boolean): Map<Lender, number> {
  opening = atOpening(s, opening);
  const acc = new Map<string, { onDesk: number; exposure: number }>();
  for (const l of s.lenders ?? []) if (!acc.has(l.name)) acc.set(l.name, { onDesk: 0, exposure: 0 });
  const L = s.cityLoans;
  if (L) for (const [name, e] of lenderIx(L)) {
    const a = acc.get(name);
    if (!a) continue;
    for (const x of e.rows) {
      if (x.heldBy) continue;
      a.onDesk += x.balance * (x.share ?? 1);
      if (x.obligorId === obligorId) a.exposure += x.balance * (x.share ?? 1);
    }
  }
  for (const r of s.rivals ?? []) {
    if ((r.lineBal ?? 0) > 0) {
      const a = r.lineBank === undefined ? undefined : acc.get(r.lineBank);
      if (!a) continue;
      a.onDesk += r.lineBal!;
      if (r.id === obligorId) a.exposure += r.lineBal!;
    }
  }
  // The construction loans are loans to the same borrower (12 CFR 32.2(q)).
  for (const j of s.cityJobs ?? []) {
    if (j.firmId !== obligorId || !(j.debt ?? 0) || !j.lender) continue;
    const a = acc.get(j.lender);
    if (a) a.exposure += j.debt!;
  }
  const out = new Map<Lender, number>();
  for (const l of s.lenders ?? []) {
    if (l.failedM !== undefined) { out.set(l, 0); continue; }
    const a = acc.get(l.name)!;
    const nameRoom = nameLimit(l) - a.exposure;
    const room = opening
      ? l.book * 0.75 - a.onDesk
      : l.capital / Math.max(0.01, targetCapital(l.name)) - l.book;
    out.set(l, Math.min(nameRoom, room));
  }
  return out;
}

/** The sheets a firm on this street calls for a mortgage, by what the collateral is. */
function sheetsFor(noiYr: number): string[] {
  // The ladder the player's balloon walks (debt.ts balloonLadder).
  return noiYr > 0 ? ["pelican", "ashford", "agencyFixed", "conduit", "bowline", "savings25", "savings", "harbor", "cordage"] : ["land", "tideLand"];
}

export { noteCompetition };

export interface Origination { lender: string; ratePct: number; termM: number; product: string }

/**
 * EVERY DESK'S QUOTE ON THIS BUILDING TODAY — what a borrower who is not the
 * player gets when it rings round: each open sheet's coupon and the most it
 * will write, cheapest first. The player's own desk shows the same quotes
 * (debt.ts `quote`); the street and the private owners shop off this list.
 */
export function deskQuotes(
  s: GameState, value: number, noiYr: number,
  o: { klass?: string; stab?: StabView; condition?: string } = {},
): (Origination & { principal: number })[] {
  const out: (Origination & { principal: number })[] = [];
  for (const id of sheetsFor(noiYr)) {
    const p = productById(id);
    if (!p || !windowOpen(s, p)) continue;
    const l = (s.lenders ?? []).find((x) => x.name === p.lender);
    if (!l || l.failedM !== undefined) continue;
    const q = quote(s, p, value, Math.max(0, noiYr), o.klass, true, p.bridge ? o.stab : undefined, o.condition);
    if (!(q.principal > 0)) continue;
    out.push({ lender: p.lender, ratePct: q.ratePct, termM: p.termM, product: p.id, principal: q.principal });
  }
  return out.sort((a, b) => a.ratePct - b.ratePct);
}

/** What one borrower asks the town's desks for (shopLoan). */
export interface LoanAsk {
  value: number; noiYr: number; amount: number;
  klass?: string; stab?: StabView; condition?: string;
  /** What each desk still has room to lend THIS borrower; omitted, room is not asked. */
  room?: (lender: string) => number;
  /** The borrower's own coupon on a sheet (its file, paying for the risk it takes); omitted, the sheet's. */
  price?: (q: Origination & { principal: number }) => number;
}
/** One desk's offer on the ask: its coupon to this borrower, the most it writes, its room, and whether it writes the whole amount. */
export interface Offer extends Origination { principal: number; room: number; writes: boolean }

/**
 * ONE SHOP FOR EVERY BORROWER WHO IS NOT THE PLAYER (BANKING_COMPETITION_PLAN.md
 * step 3). The borrower rings round every open sheet (deskQuotes); each desk
 * offers its coupon to this borrower and the most it will write, and says
 * whether it has the room. `writers` are the offers that would fund the whole
 * amount with room for it, cheapest first; `best` is the first; `runnerUp` is
 * the cheapest writer from ANOTHER desk — the term sheet the borrower takes
 * back to the favourite. Firms (pickDesk) and private owners (streetLoans.ts)
 * shop here; how each borrower chooses among the offers is still its own
 * (step 3 keeps every decision as it was — the state hash says so).
 */
export function shopLoan(s: GameState, ask: LoanAsk): { offers: Offer[]; writers: Offer[]; best?: Offer; runnerUp?: Offer } {
  const offers: Offer[] = deskQuotes(s, ask.value, ask.noiYr, { klass: ask.klass, stab: ask.stab, condition: ask.condition }).map((c) => {
    const ratePct = ask.price ? ask.price(c) : c.ratePct;
    const room = ask.room ? ask.room(c.lender) : Infinity;
    return { ...c, ratePct, room, writes: c.principal >= ask.amount * 0.98 && room >= ask.amount };
  });
  const writers = offers.filter((c) => c.writes).sort((a, b) => a.ratePct - b.ratePct);
  const best = writers[0];
  const runnerUp = best ? writers.find((c) => c.lender !== best.lender) : undefined;
  return { offers, writers, best, runnerUp };
}

/**
 * WHO WRITES THIS LOAN. Every desk whose sheet is open and whose quote would
 * fund `amount` against this building, cheapest coupon first, among those
 * with room for this borrower. If nobody quotes the full amount (the amount
 * was sized at the street's own covenant and a desk with room sizes tighter),
 * the desk that quotes the most writes it. If no desk has room for it, it goes
 * to whichever has the most — a syndicate, which is what `placeLoan` did.
 */
export function pickDesk(
  s: GameState, obligorId: string, amount: number, value: number, noiYr: number,
  o: { klass?: string; stab?: StabView; condition?: string; opening?: boolean; seed?: string; credit?: CreditRecord; record?: boolean } = {},
): Origination {
  type C = Origination & { principal: number; room: number };
  // ...LESS WHAT THE BORROWER'S RECORD IS WORTH ON THAT SHEET (step 9.08b;
  // negative is a surcharge): what the player's quote takes off the same
  // sheet (debt.ts quote, relDiscount).
  const fileOff = (_lender: string, product: string) => {
    const p = productById(product);
    return p ? relDiscountAt(s, p, o.credit) : 0;
  };
  // Every desk's `deskRoom` off one walk of the record, worked out the first
  // time one is asked for: nothing below writes a loan, a line or a book.
  let rooms: Map<Lender, number> | null = null;
  const roomOf = (l: Lender) => (rooms ??= deskRooms(s, obligorId, o.opening ?? false)).get(l) ?? deskRoom(s, l, obligorId, o.opening);
  const byName = (name: string) => (s.lenders ?? []).find((x) => x.name === name)!;
  const shop = shopLoan(s, {
    value, noiYr, amount, klass: o.klass, stab: o.stab, condition: o.condition,
    room: (name) => roomOf(byName(name)),
    // ...each at its coupon for THIS loan: a borrower taking less than a desk's
    // most pays for the risk it takes (debt.ts streetRateAt, 2026-11-18).
    price: (c) => {
      const take = Math.min(amount, c.principal);
      // (never under the floor bankRatePct holds every coupon to)
      return Math.max(0.05, (value > 0 && take < c.principal * 0.995
        ? Math.min(c.ratePct, streetRateAt(s, productById(c.product), take / value, o.klass))
        : c.ratePct) - fileOff(c.lender, c.product));
    },
  });
  const cands: C[] = shop.offers;
  if (shop.best) {
    // ...AND IS HELD TO THE RUNNER-UP'S TERM SHEET (debt.ts matchedRate, plan step 4)
    const won = { ...shop.best, ratePct: matchedRate(s, shop.best, shop.writers, amount, value, o.klass) };
    if (o.record) noteCompetition(s, won, shop.offers, amount, value, o.klass);
    return won;
  }
  const roomy = cands.filter((c) => c.room >= amount).sort((a, b) => b.principal - a.principal);
  if (roomy.length) return roomy[0];
  if (cands.length) return cands.sort((a, b) => b.room - a.room)[0];
  // EVERY WINDOW SHUT. Paper that exists anyway (an opening mortgage, a
  // construction takeout already committed) sits with the desk with the most
  // room, at the street's coupon for that desk's benchmark.
  const live = (s.lenders ?? []).filter((l) => l.failedM === undefined && l.kind !== "fund");
  const best = live.sort((a, b) => roomOf(b) - roomOf(a))[0];
  const fallback = noiYr > 0 ? productById("harbor") : productById("land");
  const lender = best?.name ?? fallback.lender;
  return {
    lender,
    ratePct: Math.max(0.05, bankRatePct(s.econ.indexRate, best ? liveSpread(deskPxOf(s, best.name), "income") : productSpread(s, fallback))
      - fileOff(lender, fallback.id)),
    termM: fallback.termM, product: fallback.id,
  };
}

/**
 * A MORTGAGE ON THIS DEED. A deed carries one first mortgage: borrowing more
 * against a building that already has one is a refinancing — the old loan is
 * taken out, and the whole balance goes onto the new desk's paper at today's
 * coupon and a fresh term. `backdate` places an opening loan part-way through
 * its term, because the town did not take out all its mortgages the day you
 * arrived.
 */
export function originateRow(
  s: GameState, r: Rival, bbl: string, amount: number, value: number, noiYr: number,
  o: { klass?: string; stab?: StabView; condition?: string; opening?: boolean; backdate?: boolean } = {},
): CityLoan | null {
  amount = Math.round(amount);
  if (!(amount > 0)) return null;
  if (!s.cityLoans) s.cityLoans = {};
  const old = s.cityLoans[bbl];
  const prior = old && old.obligorId === r.id ? old.balance : 0;
  // a loan on the deed against somebody else is written over: it leaves that borrower's books here
  if (old && old.obligorId !== r.id) mleg(s, `rival:${old.obligorId}`, "debt", -old.balance, "replacedOnDeed", rk(r));
  const total = prior + amount;
  const d = pickDesk(s, r.id, total, Math.max(value, total), noiYr, { ...o, credit: r.creditRec, record: !o.opening && !o.backdate });
  const originM = o.backdate ? s.month - Math.round(hash01(bbl + ":" + r.id) * Math.max(1, d.termM - 6)) : s.month;
  const row: CityLoan = {
    bbl, lender: d.lender, obligorId: r.id, balance: total,
    ratePct: +d.ratePct.toFixed(2), originM, maturityM: originM + d.termM,
    origValue: Math.round(Math.max(value, 1)), klass: o.klass ?? old?.klass ?? "land",
    status: "current", product: d.product,
  };
  // A floater is written at the short index plus the desk's margin, with a
  // cap bought at the table (debt.ts originate: struck a point over today's
  // index, for the loan's term or three years, whichever is shorter).
  // A LOAN NO DESK CAN CARRY IS SYNDICATED. pickDesk's last resorts hand a
  // loan that fits nobody to the desk with the most room; that desk leads it,
  // keeps what its capital and its single-name limit allow, and sells the
  // rest to banks out of town. Measured before this: a $110M tower loan landed
  // whole on a debt fund carrying $2M, and a $230M one on a money-centre desk
  // carrying nothing, and each was closed by its regulator a few years later
  // with no loss at all — its capital simply could not carry the book.
  {
    const l = (s.lenders ?? []).find((x) => x.name === d.lender);
    if (l && !o.opening) {
      const room = deskRoom(s, l, r.id, false) + (old && old.lender === l.name ? old.balance * (old.share ?? 1) : 0);
      if (room < total) row.share = +Math.max(0.05, Math.min(1, room / total)).toFixed(4);
    }
  }
  if (productById(d.product ?? "harbor")?.floating) {
    const idx = shortIndexOf(s.econ);
    row.spread = +(row.ratePct - idx).toFixed(2);
    row.cap = { strike: +(idx + 1.0).toFixed(2), expiresM: originM + Math.min(d.termM, CAP_TERM_M) };
  }
  loanPut(s.cityLoans, bbl, row);
  syncDebt(s, r);
  bumpRivalRel(r, row.lender, 2);   // a closed loan starts a file (the player's: debt.ts originate)
  r.creditRec = noteLoanClosed(s, r.creditRec, d.termM);   // ...and a line on its record (step 9.08b)
  return row;
}

/**
 * WHAT A STREET LOAN COSTS AT THE TABLE, the player's own closing costs: the
 * desk's points on what is borrowed, the rate cap no desk writes a floater
 * without, and on a refinance the 1% fee on the whole new balance. Rivals'
 * acquisitions and cash-outs used to close free while the player paid all of
 * it on the same desks (renewRow already charged it).
 */
export function streetLoanCost(row: CityLoan, borrowed: number, refiBalance = 0): number {
  return productCost(row.product, borrowed, refiBalance);
}
/** streetLoanCost's arithmetic for a loan on `product`. */
function productCost(product: string | undefined, borrowed: number, refiBalance = 0): number {
  const p = productById(product ?? "harbor");
  const base = Math.max(borrowed, refiBalance);
  return Math.round(borrowed * (p?.points ?? 0) + refiBalance * REFI_FEE) + (p?.floating ? capPremiumOn(base) : 0);
}

/**
 * WHAT A NEW LOAN WILL COST AT THE TABLE, asked before it is written: the
 * desk originateRow would put it with (pickDesk, on the same reads) and that
 * desk's points and cap (streetLoanCost). Reads the books, writes nothing. A
 * firm's closing pays it out of the account (rivals.ts rivalBuys), so a test
 * of whether the firm can close counts it (rivals.ts closingFinance).
 */
export function originationCost(
  s: GameState, r: Rival, bbl: string, borrowed: number, value: number, noiYr: number,
  o: { klass?: string; stab?: StabView; condition?: string } = {},
): number {
  const amount = Math.round(borrowed);
  if (!(amount > 0)) return 0;
  const old = s.cityLoans?.[bbl];
  const total = (old && old.obligorId === r.id ? old.balance : 0) + amount;
  // on the firm's own record, as originateRow asks (it passed none, so the
  // desk it named was picked on the player's record: relDiscountAt)
  return productCost(pickDesk(s, r.id, total, Math.max(value, total), noiYr, { ...o, credit: r.creditRec }).product, borrowed);
}

/**
 * A BALLOON RENEWED. The outstanding balance goes onto whichever desk clears
 * it cheapest today — the way the player's balloon rolls (balloonLadder) —
 * at today's coupon and a fresh term, and the borrower pays what a renewal
 * costs at the table: the 1% fee, the new desk's points and, on floating
 * paper, a rate cap. Returns that fee; the caller pays it.
 */
export function renewRow(
  s: GameState, r: Rival, bbl: string, value: number, noiYr: number,
  o: { stab?: StabView; condition?: string } = {},
): number {
  const x = rowOn(s, r, bbl);
  if (!x) return 0;
  const bal = x.balance;
  delete s.cityLoans![bbl];
  loanBookTouched();
  const row = originateRow(s, r, bbl, bal, value, noiYr, { ...o, klass: x.klass });
  if (!row) return 0;
  row.arrearsMs = x.arrearsMs;
  const p = productById(row.product ?? "harbor");
  return Math.round(bal * (REFI_FEE + (p?.points ?? 0))) + (p?.floating ? capPremiumOn(bal) : 0);
}

// ------------------------------------------------------------------ the line

/** The bank that writes this firm's line: the bank holding the most of its mortgages, else the town's biggest. */
export function lineBankOf(s: GameState, r: Rival): Lender | undefined {
  const banks = (s.lenders ?? []).filter((l) => l.kind === "bank");
  if (r.lineBank) {
    const pinned = banks.find((l) => l.name === r.lineBank);
    // A failed bank's receiver still holds the drawn balance; a new draw goes elsewhere.
    if (pinned && (pinned.failedM === undefined || (r.lineBal ?? 0) > 0)) return pinned;
  }
  const live = banks.filter((l) => l.failedM === undefined);
  if (!live.length) return undefined;
  const by: Record<string, number> = {};
  for (const x of rowsOf(s, r)) by[x.lender] = (by[x.lender] ?? 0) + x.balance;
  return [...live].sort((a, b) => (by[b.name] ?? 0) - (by[a.name] ?? 0) || b.book - a.book)[0];
}
/**
 * WHAT THE LINE'S BANK READS ABOUT THIS FIRM, BY VALUE (competitor rebuild
 * step 6.01), pushed onto `out` for a memo of the line's room (rivals.ts
 * lineRoom). Which bank (lineBankOf): the pinned bank and the drawn line, the
 * firm's mortgages by desk, every bank's kind, state and book. That bank's
 * room for it after the opening (deskRoom): its capital and book, and this
 * firm's exposure to it — its mortgages (lender, balance, share, whether sold
 * on), its line as the town's list of firms holds it, and its construction
 * loans (lender and debt; and the work in place, which lineRoom reads too).
 * The record's revision (LOAN_REV) too; it does not move when a balance
 * does, which is why the balances are in the key. Not the desk's whole book:
 * deskRoom reads that only at the opening, which lineRoom does not remember.
 */
export function lineDeskInputs(s: GameState, r: Rival, out: unknown[]): void {
  // each list goes in after its length, so two different lists never read as one key
  out.push(LOAN_REV, r.lineBank, r.lineBal);
  const rows = obligorRows(s, r.id);
  out.push(rows?.length ?? 0);
  if (rows) for (const x of rows) out.push(x.lender, x.balance, x.share, x.heldBy);
  let at = out.length, n = 0;
  out.push(n);
  for (const x of s.rivals ?? []) if (x.id === r.id) { out.push(x.lineBank, x.lineBal); n++; }
  out[at] = n;
  at = out.length; n = 0;
  out.push(n);
  for (const j of s.cityJobs ?? []) if (j.firmId === r.id) { out.push(j.lender, j.debt, j.spent); n++; }
  out[at] = n;
  out.push(s.lenders?.length ?? 0);
  for (const l of s.lenders ?? []) out.push(l.name, l.kind, l.failedM, l.book, l.capital);
}
/** The line's coupon: the short index plus the line spread at its bank's appetite — the player's `locRate` arithmetic. */
export function lineRatePct(s: GameState, r: Rival): number {
  const bank = lineBankOf(s, r);
  // The bank's own costs and appetite (pricing.ts liveSpread); a receiver
  // holding a failed bank's line charges what the bank last did.
  // No record price: the player's line takes none either (credit.ts locRate).
  return bankRatePct(shortIndexOf(s.econ), liveSpread(deskPxOf(s, bank?.name ?? productById("harbor").lender), "junior"));
}
/** Draw the line: cash in, balance up, at the firm's bank. */
export function drawLine(s: GameState, r: Rival, draw: number) {
  draw = Math.round(draw);
  if (!(draw > 0)) return;
  if (!r.lineBank || (r.lineBal ?? 0) <= 0) r.lineBank = lineBankOf(s, r)?.name ?? r.lineBank;
  r.lineBal = (r.lineBal ?? 0) + draw;
  mleg(s, rk(r), "line", draw, "draw", `bank:${r.lineBank ?? "?"}`);
  r.revolver = (r.revolver ?? 0) + draw;
  r.cash += draw;
  mleg(s, rk(r), "cash", draw, "draw", `bank:${r.lineBank ?? "?"}`);
  syncDebt(s, r);
}
/**
 * Debt that lands on the firm with no cash and no deed behind it — a
 * capitalised fee, a deficiency after a short sale, a note bought on margin.
 * It is owed on the corporate line, which is where a bank puts it.
 */
export function addToLine(s: GameState, r: Rival, amt: number) {
  amt = Math.round(amt);
  if (!(amt > 0)) return;
  if (!r.lineBank || (r.lineBal ?? 0) <= 0) r.lineBank = lineBankOf(s, r)?.name ?? r.lineBank;
  r.lineBal = (r.lineBal ?? 0) + amt;
  mleg(s, rk(r), "line", amt, "lineAdd", `bank:${r.lineBank ?? "?"}`);
  syncDebt(s, r);
}

// ------------------------------------------------------------------ repaying

/**
 * PAY DOWN `amt` OF DEBT (the caller moves the cash). The line first — it is
 * the dearest money and a revolver is meant to be repaid — then the
 * mortgages, dearest coupon first. Returns what was repaid.
 */
export function payDown(s: GameState, r: Rival, amt: number): number {
  let left = Math.round(amt);
  if (!(left > 0)) return 0;
  const fromLine = Math.min(left, r.lineBal ?? 0);
  r.lineBal = (r.lineBal ?? 0) - fromLine;
  mleg(s, rk(r), "line", -fromLine, "repay", `bank:${r.lineBank ?? "?"}`);
  left -= fromLine;
  if (left > 0) {
    const rows = rowsOf(s, r).sort((a, b) => b.ratePct - a.ratePct);
    for (const x of rows) {
      if (left <= 0) break;
      const take = Math.min(left, x.balance);
      x.balance -= take;
      left -= take;
      if (x.balance <= 0) { delete s.cityLoans![x.bbl]; loanBookTouched(); }
    }
  }
  syncDebt(s, r);
  return Math.round(amt) - left;
}

/** The deed leaves with its loan (a foreclosure, the keys, a deed through the paper). Returns what the row was. */
export function dropDeed(s: GameState, r: Rival | undefined, bbl: string, why?: string): number {
  const x = s.cityLoans?.[bbl];
  if (!r) return 0;
  // RE-SUM EVEN WHEN THERE IS NOTHING TO DROP. A path that moved the deed
  // first (the auction's third-party buyer takes title before the borrower is
  // settled) has already retired the row, and returning early left the firm
  // owing a loan that no longer existed — $5.4M on one seed until the ledger
  // noticed, measured by test/rival-loans.mjs.
  if (!x || x.obligorId !== r.id) { syncDebt(s, r); return 0; }
  // test/money-audit.mjs: the debt leaves with the deed and no cash (a
  // foreclosure, the keys); a payoff names no reason — its cash leg carried it
  if (why) mleg(s, rk(r), "debt", -x.balance, why, x.heldBy ? (x.heldBy === "player" ? "player" : `rival:${x.heldBy}`) : `bank:${x.lender}`);
  delete s.cityLoans![bbl];
  loanBookTouched();
  syncDebt(s, r);
  return x.balance;
}

/**
 * WHAT A SALE AT `price` RETIRES, without retiring it: the mortgage on the
 * building, and the line out of whatever is left. Read by the disposal
 * decision and by every settlement, so the two cannot disagree.
 */
export function saleRelief(s: GameState, r: Rival, bbl: string, price: number, keep = 0): number {
  const row = rowOn(s, r, bbl)?.balance ?? 0;
  // `keep`: what the seller itself pays at the table out of the price (its
  // selling costs and the gains tax). The line is paid down with what is left
  // after them, not before: swept first, the costs came out of an empty
  // account (seed 7919, month 6: Garrison Mutual Life sold at $1.506M, paid
  // all of it to its line and ended the month $49,698 overdrawn by the
  // closing's own costs).
  const afterRow = Math.max(0, price - row - Math.max(0, keep));
  return Math.min(price, row) + Math.min(afterRow, r.lineBal ?? 0);
}

/**
 * THE CLOSING TABLE. The mortgage on the building is paid off out of the
 * price; if the price does not cover it the shortfall is still owed (bank
 * paper is recourse) and moves to the line. What is left pays the line down.
 * Returns the debt retired out of the proceeds — the seller's cash is
 * `price − relief`.
 */
export function settleSale(s: GameState, r: Rival, bbl: string, price: number, keep = 0): number {
  const relief = saleRelief(s, r, bbl, price, keep);
  const row = rowOn(s, r, bbl);
  if (row) {
    delete s.cityLoans![bbl];
    loanBookTouched();
    // A SHORT SALE'S SHORTFALL IS THE MORTGAGE LENDER'S (2026-11-06). The
    // street's income paper is non-recourse (rivals.ts deedInLieu): what the
    // price does not cover is its holder's loss, booked against its own share.
    // It used to move onto the firm's corporate line — a different bank's
    // book, with no limit, so a life company's short paper became a hometown
    // bank's exposure. A land loan is recourse and stays owed, on the line.
    if (row.balance > price) {
      if (row.klass === "land") addToLine(s, r, row.balance - price);
      else {
        const loss = Math.round((row.balance - price) * (row.share ?? 1));
        chargeLenderLoss(s, row.lender, loss, { borrower: r.name, id: r.id, bbl, cls: "income", how: "short sale" });
        mleg(s, rk(r), "debt", -(row.balance - price), "shortSaleLoss", `bank:${row.lender}`);
        // a sale the desk took a loss on is a default on the record (step 9.08b)
        r.creditRec = noteResolved(s, r.creditRec, row, row.balance * (row.share ?? 1), loss);
      }
    } else if (row.dflt) r.creditRec = noteResolved(s, r.creditRec, row, row.balance * (row.share ?? 1), 0, true);   // a default the sale paid in full
  }
  const fromLine = relief - Math.min(price, row?.balance ?? 0);
  mleg(s, rk(r), "line", Math.max(0, (r.lineBal ?? 0) - fromLine) - (r.lineBal ?? 0), "repay", `bank:${r.lineBank ?? "?"}`);
  r.lineBal = Math.max(0, (r.lineBal ?? 0) - fromLine);
  syncDebt(s, r);
  return relief;
}

/**
 * A PACKAGE BOUGHT ON ONE CHEQUE is still mortgaged deed by deed: the debt is
 * spread across the buildings by value and each piece is written by the desk
 * that will take it.
 */
export function financePackage(
  s: GameState, r: Rival, total: number,
  items: { bbl: string; v: number; noi: number; klass?: string; condition?: string }[],
) {
  const tv = items.reduce((a, x) => a + Math.max(1, x.v), 0);
  if (!(total > 0) || !(tv > 0)) return;
  for (const x of items) {
    originateRow(s, r, x.bbl, Math.round(total * Math.max(1, x.v) / tv), x.v, x.noi, { klass: x.klass, condition: x.condition });
  }
}

/** One firm takes another's book: every mortgage, the line and the jobs move with the deeds. */
export function assumeBook(s: GameState, from: Rival, to: Rival) {
  for (const x of rowsOf(s, from)) {
    mleg(s, rk(from), "debt", -x.balance, "assumed", rk(to));
    mleg(s, rk(to), "debt", x.balance, "assumed", rk(from));
    x.obligorId = to.id;
  }
  if ((from.lineBal ?? 0) > 0) mleg(s, rk(from), "debt", -from.lineBal!, "assumed", rk(to));
  loanBookTouched();
  if ((from.lineBal ?? 0) > 0) { addToLine(s, to, from.lineBal!); mleg(s, rk(to), "debt", from.lineBal!, "assumed", rk(from)); mleg(s, rk(from), "line", -from.lineBal!, "assumed", rk(to)); from.lineBal = 0; }
  syncDebt(s, from);
  syncDebt(s, to);
}

/** Construction balance moving with a job to a new sponsor is the job's business; both sponsors re-read it. */
export function resyncAll(s: GameState) {
  for (const r of s.rivals ?? []) if (r.failedM === undefined) syncDebt(s, r);
}

// ------------------------------------------------------------------ the monthly carry

/**
 * ONE MONTH OF DEBT SERVICE. Each mortgage at its own coupon, amortising on
 * its own product's schedule (rowPrincipal: interest-only through the
 * product's IO period, then the level payment over what is left of its
 * amortisation — the player's rule, amortize.ts recastPayment); the line at
 * its floating coupon, interest only. Construction interest is not here: it is
 * capitalised into the job (rivals.ts fundJobs), and charging it again on the
 * firm's account counted it twice. Returns what was owed by loan, for the
 * payment test.
 */
/**
 * FLOATING PAPER FLOATS (2026-10-15). The street's floaters — bank five-years,
 * bridges, construction takeouts — were charged the coupon they were written
 * at for their whole term, so a firm on floating debt paid 7% through a 20%
 * index and never missed a payment: measured, delinquency on the desks ran to
 * 14-30% in a glut while not one firm fell behind. The player's floater has
 * always reset every month off the short index, through its cap until the cap
 * runs out (debt.ts). The street's does the same now. A row written before
 * this carries no margin: it is read off its current coupon the first time,
 * uncapped.
 */
export function repriceFloating(s: GameState, r: Rival) {
  repriceRows(s, rowsOf(s, r));
}
/** Reprices rows in place; it moves no row on or off the record and changes no obligor. */
function repriceRows(s: GameState, rows: CityLoan[]) {
  const idx = shortIndexOf(s.econ);
  for (const x of rows) {
    if (!productById(x.product ?? "harbor")?.floating) continue;
    if (x.spread === undefined) x.spread = +(x.ratePct - idx).toFixed(2);
    if (x.cap && s.month >= x.cap.expiresM) delete x.cap;
    const eff = x.cap ? Math.min(idx, x.cap.strike) : idx;
    x.ratePct = +(eff + x.spread).toFixed(2);
  }
}

/** The month's interest and principal on the firm's debt. `reprice` false reads the rows at the rates the month's tick set, and writes nothing (a read off the card). */
/**
 * THIS MONTH'S PRINCIPAL ON ONE ROW, BY ITS PRODUCT'S SCHEDULE (step 10.06).
 * A firm's mortgage is a desk's product like the player's (rows carry
 * `product` and `originM`), so it amortises the way the player's does:
 * nothing until `originM + ioM`, then the level annuity over the
 * amortisation remaining since origination, never under a year (amortize.ts
 * recastPayment; debt.ts PRODUCTS carry each desk's ioM and amortYears [S]).
 * Principal is the level payment less the month's interest. One rulebook for
 * firm and player: the style table that set a share of a thirty-year straight
 * line (family 1, merchant 0.15, ...) is gone.
 */
export function rowPrincipal(x: CityLoan, month: number, ratePct: number): number {
  if (!(x.balance > 0)) return 0;
  const p = productById(x.product ?? "harbor");
  if (month < x.originM + p.ioM) return 0;
  const yearsLeft = Math.max(1, p.amortYears - (month - x.originM) / 12);
  const i = (x.balance * ratePct) / 100 / 12;
  return Math.min(x.balance, Math.max(0, monthlyPayment(x.balance, ratePct, yearsLeft) - i));
}

export function monthlyService(s: GameState, r: Rival, reprice = true): { interest: number; amort: number; byRow: Record<string, number> } {
  // Repricing leaves the firm's rows the rows they were, so one read serves both.
  const rows = rowsOf(s, r);
  if (reprice) repriceRows(s, rows);
  // Each row at its own coupon: the record's price is in the coupon the
  // desk wrote (pickDesk), as it is in the player's (steps 9.08a-b).
  let interest = 0, amort = 0;
  const byRow: Record<string, number> = {};
  for (const x of rows) {
    const i = (x.balance * x.ratePct) / 100 / 12;
    const a = rowPrincipal(x, s.month, x.ratePct);
    interest += i; amort += a;
    byRow[x.bbl] = i + a;
  }
  if ((r.lineBal ?? 0) > 0) interest += (r.lineBal! * lineRatePct(s, r)) / 100 / 12;
  return { interest, amort, byRow };
}
/** Book the scheduled principal: each row comes down by its own product's schedule. */
export function amortizeRows(s: GameState, r: Rival) {
  // The rows that remain are these rows in the same order, less the ones paid
  // to zero — which add nothing — so their sum is termDebtOf's, without a rescan.
  let term = 0;
  for (const x of rowsOf(s, r)) {
    x.balance = Math.max(0, Math.round(x.balance - rowPrincipal(x, s.month, x.ratePct)));
    if (x.balance <= 0) { delete s.cityLoans![x.bbl]; loanBookTouched(); }
    else term += x.balance;
  }
  r.debt = Math.round(term + (r.lineBal ?? 0) + jobDebtOf(s, r));
}

/**
 * STATUS FROM PAYMENTS. A firm that cannot meet the month's service does not
 * miss every loan it has: it pays the buildings that pay for themselves and
 * stops feeding the ones that do not. The shortfall falls on the rows whose
 * own income covers least of their own service, worst first, until the
 * unpaid service covers the shortfall; those rows are in arrears and every
 * other row is paid. A missed payment is a default the month it is missed —
 * the rule the player's loans are counted under (loanbook.ts) — and a row
 * whose building no longer covers its coupon, or that is living on an
 * extension, is on watch.
 */
export function markPayments(
  s: GameState, r: Rival, shortfall: number, byRow: Record<string, number>,
  noiOf: (bbl: string) => number, extended: (bbl: string) => boolean,
) {
  const rows = rowsOf(s, r);
  const cover = (x: CityLoan) => noiOf(x.bbl) / 12 / Math.max(1, byRow[x.bbl] ?? 1);
  const missed = new Set<string>();
  if (shortfall > 0) {
    let left = shortfall;
    for (const x of [...rows].sort((a, b) => cover(a) - cover(b))) {
      if (left <= 0) break;
      missed.add(x.bbl);
      left -= byRow[x.bbl] ?? 0;
    }
  }
  for (const x of rows) {
    // THE CAUSE LEDGER (why.ts): the month a firm first misses on a loan, and
    // why — what the building pays against its service, and how short the
    // firm's account came up after its line. Records only.
    if (missed.has(x.bbl) && !(x.arrearsMs ?? 0)) {
      const svc = byRow[x.bbl] ?? 0;
      x.whyId = why(s, {
        k: "loan.default", a: "rival", aid: r.id, name: r.name, bbl: x.bbl,
        n: { owedMo: Math.round(svc), buildingNoiMo: Math.round(noiOf(x.bbl) / 12), firmShortMo: Math.round(shortfall), balance: Math.round(x.balance), lineBal: Math.round(r.lineBal ?? 0) },
        t: `${r.name} missed its payment to ${x.lender} · the building pays $${Math.round(noiOf(x.bbl) / 12 / 1000)}k/mo against $${Math.round(svc / 1000)}k/mo owed`
          + ` · the firm was $${Math.round(shortfall / 1000)}k short after its line`,
      });
    }
    const was = x.arrearsMs ?? 0;
    if (missed.has(x.bbl)) x.arrearsMs = was + 1;
    else x.arrearsMs = 0;
    const watch = extended(x.bbl) || (x.klass !== "land" && !bridgeDesk(x.lender) && cover(x) < 1);
    x.status = (x.arrearsMs ?? 0) >= 1 ? "workout" : watch ? "watch" : "current";
    // THE RECORD (step 9.08b) is the borrower's, whoever holds the note now:
    // ninety days past due is a default; the arrears paid off after it, a
    // default resolved at no loss.
    if ((x.arrearsMs ?? 0) >= DEFAULT_DPD_M) r.creditRec = noteLoanDefault(s, r.creditRec, x);
    else if (x.arrearsMs === 0 && x.dflt) r.creditRec = noteResolved(s, r.creditRec, x, x.balance * (x.share ?? 1), 0, true);
    if (!x.heldBy) fileEvents(s, r, x, was, watch);
  }
}

/**
 * THE FILE MOVES ON THE PLAYER'S EVENTS, BY THE PLAYER'S AMOUNTS (step
 * 9.08a), one loan at a time, at the desk that holds it (a note sold to the
 * player or a firm has no desk on it, and moves no file):
 *  - a default notice when the third payment in a row is missed, −6: the
 *    player's desk opens its file at three months (debt.ts tickLoan,
 *    workout.ts openWorkout);
 *  - the arrears paid off once that notice is out, +4 (workout.ts cure);
 *  - the coverage covenant, tested at the quarter ends the player's is
 *    (debt.ts covenantTestMonth): a failed test trips it, −3; each clean
 *    test while it is tripped, +0.1, and two lift it (debt.ts tickLoan);
 *  - each year on a loan whose covenant is not tripped, +0.6 (debt.ts tickLoan).
 * The close (+2) is booked where the loan is written (originateRow), the
 * deed in lieu and the foreclosure where the deed goes (rivals.ts deedInLieu).
 */
function fileEvents(s: GameState, r: Rival, x: CityLoan, was: number, watch: boolean): void {
  const a = x.arrearsMs ?? 0;
  if (a === 3 && was < 3) bumpRivalRel(r, x.lender, -6);
  else if (a === 0 && was >= 3) bumpRivalRel(r, x.lender, 4);
  if (covenantTestMonth(s.month)) {
    if (watch) {
      if (!x.covTrip) { bumpRivalRel(r, x.lender, -3); x.covTrip = true; }
      x.cleanQs = 0;   // a failed test starts the clean count again, as the player's does
    } else if (x.covTrip) {
      x.cleanQs = (x.cleanQs ?? 0) + 1;
      bumpRivalRel(r, x.lender, 0.1);
      if (x.cleanQs >= 2) { delete x.covTrip; delete x.cleanQs; }
    }
  }
  if (!x.covTrip && s.month % 12 === 0) bumpRivalRel(r, x.lender, 0.6);
}
