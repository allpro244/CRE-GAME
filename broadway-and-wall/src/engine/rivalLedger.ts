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
import { DEED_SIGN, foldDeedLedger, ledgerResult } from "./types";
import { reviewDeed } from "./dealReview";

export type RivalLedgerKey = "bought" | "noi" | "debtSvc" | "capex" | "borrowed" | "sold" | "leasing" | "dev";

/** Which flows recur month by month and are dated by quarter (see the header) [D: the operating lines of DEED_SIGN; a classification, not a quantity]. */
const QUARTERLY: Partial<Record<RivalLedgerKey, 1>> = { noi: 1, debtSvc: 1, capex: 1, leasing: 1 };

/** Last month of the quarter that holds month m [M]. */
const quarterEnd = (m: number): number => m - (((m % 3) + 3) % 3) + 2;

/** Book one signed owner-side flow onto a ledger (DEED_SIGN, cents). */
export function tagLedger(l: DeedLedger, month: number, key: RivalLedgerKey, amt: number): void {
  const sign = DEED_SIGN[key];
  if (!sign || !amt || !Number.isFinite(amt)) return;
  if (key === "bought" && amt > 0 && l.from === undefined && !l.stamp) l.from = month;
  // the operating lines as received, running totals (DeedLedger.ni / nn / ox)
  if (key === "noi") { l.ni = (l.ni ?? 0) + amt; l.nn = (l.nn ?? 0) + 1; }
  else if (key === "capex" || key === "leasing") l.ox = (l.ox ?? 0) + amt;
  const m = QUARTERLY[key] ? quarterEnd(month) : month;
  const cf = l.cf;
  const n = cf.length;
  if (n >= 2 && cf[n - 2] === m) cf[n - 1] = Math.round((cf[n - 1] + sign * amt) * 100) / 100;
  else cf.push(m, Math.round(sign * amt * 100) / 100);
}

/** Book a firm's cheque on one of its deeds. */
export function tagRivalDeed(s: GameState, r: Rival, key: RivalLedgerKey, amt: number, bbl: string | undefined): void {
  if (!bbl || !amt || !Number.isFinite(amt)) return;
  tagLedger(((r.deedCf ??= {})[bbl] ??= { cf: [] }), s.month, key, amt);
}

/** Partners' money in the deed (jvFund): the ledger is not the firm's alone. */
export function poolRivalLedger(r: Rival, bbl: string): void {
  ((r.deedCf ??= {})[bbl] ??= { cf: [] }).pooled = 1;
}

/** Take a deed's ledger off the firm (the deed is leaving). */
export function takeRivalLedger(r: Rival, bbl: string): DeedLedger | undefined {
  const l = r.deedCf?.[bbl];
  if (l) delete r.deedCf![bbl];
  return l;
}

/** A deed that moves with a company (merger, take-private, an heirs' split) keeps its ledger: the entity moved, not the building. */
export function moveRivalLedger(from: Rival, to: Rival, bbl: string): void {
  const l = takeRivalLedger(from, bbl);
  if (l) (to.deedCf ??= {})[bbl] = l;
}

/** An assemblage folds a lot into its site (rivals.ts assembly): the site's ledger is all of their equity. */
export function foldRivalLedger(r: Rival, from: string, into: string, fromBoughtM: number): void {
  if (!r.deedCf?.[from] && !r.deedCf?.[into]) return;
  foldDeedLedger((r.deedCf ??= {}), from, into, fromBoughtM);
}

/** Close a ledger taken off a leaving deed into what its realised row keeps. */
export function closeRivalLedger(l: DeedLedger | undefined, boughtM: number | undefined): DeedResult | undefined {
  if (!l) return undefined;
  return ledgerResult(l, boughtM ?? Number.NEGATIVE_INFINITY) ?? undefined;
}

/**
 * THE MONTH'S OPERATING FLOWS, deed by deed, and the stamp for any deed with
 * no ledger yet. `byBbl` is markRival's per-deed mark and NOI, `svc` the
 * month's service by row; `capex` and `leasing` what the firm spent on the
 * book this month (allocated by mark).
 */
export function tagRivalMonth(
  s: GameState, r: Rival,
  byBbl: Record<string, { v: number; noi: number; cash?: number }>,
  svcByRow: Record<string, number>,
  capex: number, leasing: number,
): void {
  const map = (r.deedCf ??= {});
  // A deed that left by a route that kept no record takes its ledger with it (sweepDeedLedgers).
  for (const bbl of Object.keys(map)) if (!r.bbls.includes(bbl)) delete map[bbl];
  let book = 0;
  for (const bbl of r.bbls) book += Math.max(0, byBbl[bbl]?.v ?? 0);
  for (const bbl of r.bbls) {
    const mk = byBbl[bbl];
    if (!mk) continue;
    let l = map[bbl];
    if (!l) {
      // HELD BEFORE THE LEDGER: opened at the mark less the loan on it.
      const loan = s.cityLoans?.[bbl];
      const debt = loan && loan.obligorId === r.id ? loan.balance : 0;
      l = map[bbl] = { cf: [], stamp: 1 };
      const eq0 = Math.round(Math.max(0, mk.v - debt));
      if (eq0 > 0) l.cf.push(s.month, -eq0);
    }
    // what the deed collected this month (markAsset `cash`: its leases' rent, free months off)
    tagLedger(l, s.month, "noi", (mk.cash ?? mk.noi) / 12);
    // a year collected: the look-back against what it underwrote (dealReview.ts)
    if (l.uw) reviewDeed(r, l, s.month);
    const svc = svcByRow[bbl];
    if (svc) tagLedger(l, s.month, "debtSvc", svc);
    if (book > 0 && mk.v > 0) {
      const w = mk.v / book;
      if (capex > 0) tagLedger(l, s.month, "capex", capex * w);
      if (leasing > 0) tagLedger(l, s.month, "leasing", leasing * w);
    }
  }
}

/**
 * THE MONTH'S BOOK-LEVEL SPEND, waiting for the money block to allocate it
 * (GameState.rivalOpex): the street's renewal commissions (streetRolls.ts)
 * and tickAssetManagement's bills, taken by the firm's money block later in
 * the month (rivals.ts rivalMoneyMonth).
 */
export function noteRivalOpex(s: GameState, r: Rival, key: "capex" | "leasing", amt: number): void {
  if (!(amt > 0)) return;
  const book = (s.rivalOpex ??= {});
  const o = (book[r.id] ??= { capex: 0, leasing: 0 });
  o[key] += amt;
}
export function takeRivalOpex(s: GameState, r: Rival): { capex: number; leasing: number } {
  const o = s.rivalOpex?.[r.id];
  if (!o) return { capex: 0, leasing: 0 };
  delete s.rivalOpex![r.id];
  if (!Object.keys(s.rivalOpex!).length) delete s.rivalOpex;
  return o;
}

/** The one ledger rule, re-exported for the harness (test/rival-deedledger.mjs). */
export { ledgerResult } from "./types";
