/**
 * MONEY ABOUT TO GO: which loans will fail a test that takes cash, and which contracts are in their last month.
 *
 * One rule in one place, for the three that need it: Open items (ui/docket/build.ts), the cards (state/moneyCards.ts)
 * and the clock (state/nativeMonth.ts, which asks it of every month a 1 yr or Next decision click goes past). Every
 * figure is the engine's (dscr, ltv, equityCureNeed, lenderValue, ownedHoldingValue, fundableNow). What is worked out
 * here is only when each test comes and what next January's appraisal would make of today's value.
 */
import type { GameState, Loan } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { nextCovenantTestMonth } from "@/shared/debt";
import { dscr, equityCureNeed, lenderValue, ltv, ltvTested } from "@/iface/gen/debt";
import { fundableNow } from "@/iface/gen/credit";
import { facilityCureNeed, facilityMetrics } from "@/iface/gen/facility";
import { ownedHoldingValue } from "@/iface/gen/value";
import { usd } from "@/ui/format";

/** A paydown over this share of the cash that would pay it is worth saying. A display threshold (playtest I2). */
export const BIG_PAYDOWN = 0.05;
/** How far ahead a test is said: a year, as a loan coming due is (attention.rs BALLOON_NOTICE_M). */
const AHEAD_M = 12;
/** engine-rs playerloans.rs APPRAISAL_ALPHA: how far a yearly appraisal moves from the last one to today's value. */
const APPRAISAL_ALPHA = 0.4;

export interface LoanReads { dscr: number | null; ltv: number | null; need: number; lender: number; mark: number; have: number }
type Facility = NonNullable<GameState["facility"]>;
/** The portfolio facility in the place of a building: one loan on a pool of them. */
export const POOL = "facility";
/** What a test is on, in words: the building's address, or the facility. */
export const loanName = (bbl: string, addr: (bbl: string) => string): string => bbl === POOL ? "Portfolio facility" : addr(bbl);
export interface LoanTest {
  /** The building the loan is on, or POOL. */
  bbl: string;
  kind: "DSCR" | "LTV";
  /** The month the test is made, and the cash is taken. */
  testM: number;
  need: number;
  /** What can be paid: the cash that pays for this building. Under `need`, nothing is paid and a cash sweep starts. */
  have: number;
  /** The ratio the test will read, as it stands today, and its limit. */
  at: number;
  limit: number;
}

/** The next test this loan fails that takes a sum worth saying, or null. */
export function testAhead(bbl: string, month: number, loan: Loan, apprM: number | undefined, ltvOn: boolean, r: LoanReads): LoanTest | null {
  const free = Math.ceil(loan.holidayUntilM ?? loan.originM + 12);   // no test before it
  const found: LoanTest[] = [];
  const add = (kind: "DSCR" | "LTV", testM: number, need: number, at: number, limit: number) => {
    if (need > 0 && need > BIG_PAYDOWN * Math.max(1, r.have) && testM - month <= AHEAD_M) found.push({ bbl, kind, testM, need: Math.round(need), have: r.have, at, limit });
  };
  // (this month's test has been made: the next is next month's at the soonest)
  if (loan.minDSCR > 0 && r.dscr !== null && r.dscr > 0 && r.dscr < loan.minDSCR) add("DSCR", nextCovenantTestMonth(month + 1, loan), r.need, r.dscr, loan.minDSCR);
  if (ltvOn && r.ltv !== null && r.lender > 0) {
    if (r.ltv > loan.maxLTV) add("LTV", Math.max(month + 1, free), r.need, r.ltv, loan.maxLTV);
    else {
      let next = (apprM ?? loan.originM) + 12;
      while (next <= month) next += 12;
      const value = APPRAISAL_ALPHA * r.mark + (1 - APPRAISAL_ALPHA) * r.lender;
      const balance = r.ltv * r.lender;
      if (value > 0) add("LTV", Math.max(next, free), balance - loan.maxLTV * value, balance / value, loan.maxLTV);
    }
  }
  return found.sort((a, b) => a.testM - b.testM || b.need - a.need)[0] ?? null;
}

/**
 * The facility's first test, or null. It is tested every month once its first year is over (facility.rs tick_facility), so
 * a pool that fails in that free year loses the cash the month the year ends. Failing already, it has its own row.
 */
export function poolTestAhead(month: number, f: Facility, r: { dscr: number | null; ltv: number | null; need: number; have: number }): LoanTest | null {
  if (f.sweep || f.breachedSince !== undefined || f.accelM !== undefined || (r.dscr !== null && r.dscr <= 0)) return null;
  const low = r.dscr !== null && r.dscr < f.minDSCR;
  if (!low && !(r.ltv !== null && r.ltv > f.maxLTV)) return null;
  const testM = Math.max(month + 1, Math.ceil(f.originM + 12));
  if (!(r.need > BIG_PAYDOWN * Math.max(1, r.have)) || testM - month > AHEAD_M) return null;
  return { bbl: POOL, kind: low ? "DSCR" : "LTV", testM, need: Math.round(r.need), have: r.have, at: low ? r.dscr! : r.ltv!, limit: low ? f.minDSCR : f.maxLTV };
}

const watched = (g: GameState): [string, Loan, number | undefined][] => g.spectator ? [] :
  Object.entries(g.holdings).flatMap(([bbl, h]) => h.loan && h.loan.balance > 0 && !g.workouts?.[bbl] ? [[bbl, h.loan, h.apprM] as [string, Loan, number | undefined]] : []);

/** The tests ahead on the state on screen, soonest first. A read not answered yet says nothing. */
export function loanTests(g: GameState, parcels: ParcelTable): LoanTest[] {
  const out: LoanTest[] = [];
  for (const [bbl, loan, apprM] of watched(g)) {
    const h = g.holdings[bbl], rec = parcels[bbl];
    if (!rec) continue;
    const on = ltvTested(loan);
    if (!on && !(loan.minDSCR > 0)) continue;
    const t = testAhead(bbl, g.month, loan, apprM, on, {
      dscr: loan.minDSCR > 0 ? dscr(rec, g, h) : null,
      ltv: on ? ltv(rec, g, h, parcels) : null,
      lender: on ? lenderValue(g, rec, h, parcels) : 0,
      mark: on ? ownedHoldingValue(g, parcels, h) : 0,
      need: equityCureNeed(rec, g, h, parcels),
      have: Math.max(0, fundableNow(g, parcels, { bbl, allowLoc: false })),
    });
    if (t) out.push(t);
  }
  if (g.facility && !g.spectator) {
    const m = facilityMetrics(g, parcels);
    const t = poolTestAhead(g.month, g.facility, { dscr: m.dscr, ltv: m.ltv, need: facilityCureNeed(g, parcels), have: Math.max(0, fundableNow(g, parcels, { allowLoc: false })) });
    if (t) out.push(t);
  }
  return out.sort((a, b) => a.testM - b.testM || b.need - a.need);
}

/** The test and what it takes, in one line. `auto`: the firm pays by itself. */
export function testLine(t: LoanTest, addr: string, auto = true): string {
  const what = `${addr}: ${monthLabel(t.testM)} ${t.kind} test`;
  return !auto ? `${what} fails. Cash sweep starts` : t.need > t.have ? `${what} needs about ${usd(t.need)}, more than your cash` : `${what} takes about ${usd(t.need)} of cash`;
}
export const ratioOf = (kind: "DSCR" | "LTV", x: number): string => kind === "DSCR" ? `${x.toFixed(2)}x` : `${(x * 100).toFixed(1)}%`;

/** The last month a contract to buy can close in (the engine ends it at `closeByM`). */
export const contractLastM = (t: { closeByM?: number; openedM: number }): number => (t.closeByM ?? t.openedM + 3) - 1;

/** What should stop the clock in `month`, by key: a test first seen, a test next month, a contract's last month. */
export function moneyStops(month: number, tests: LoanTest[], talks: GameState["talks"], addr: (bbl: string) => string): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of Object.values(talks ?? {})) if (t.agreed && contractLastM(t) === month)
    out.set(`contract-last:${t.bbl}`, `${addr(t.bbl)}: last month to close, or lose the ${usd(t.deposit ?? 0)} deposit`);
  for (const t of tests) {
    const line = testLine(t, loanName(t.bbl, addr));
    out.set(`loan-test:${t.bbl}`, line);
    if (t.testM - 1 === month) out.set(`loan-last:${t.bbl}`, line);
  }
  return out;
}

/** The turn began in the month before a test, and that test has now been made: the cash went in this month. */
export const tested = (rule: { money?: string[] }, now: Map<string, string>): string | undefined => {
  const k = rule.money?.find((x) => x.startsWith("loan-last:") && !now.has(x));
  return k && k.replace("loan-last:", "loan-paid:");
};
export const testedLine = (key: string, addr: (bbl: string) => string) => `${loanName(key.slice(key.indexOf(":") + 1), addr)}: loan tested this month`;

const ltvOnBy = new Map<string, boolean>();
/**
 * The same for a month the engine holds and the page does not (a year being played): asked of that month, with the loans
 * and contracts of `from`, the state the year began in. A loan or a contract made since stops the year by itself.
 */
export async function moneyStopsHeld(from: GameState, month: number, parcels: ParcelTable, ask: (name: string, args: unknown[]) => Promise<unknown>): Promise<Map<string, string>> {
  const tests: LoanTest[] = [];
  if (!from.spectator && !from.noAutoCure) await Promise.all(watched(from).map(async ([bbl, loan, apprM]) => {
    let on = ltvOnBy.get(loan.product);
    if (on === undefined) ltvOnBy.set(loan.product, on = await ask("ltvTested", [loan]) === true);
    if (!on && !(loan.minDSCR > 0)) return;
    const n = (name: string) => ask(name, [bbl]) as Promise<number | null>;
    const [d, l, lender, mark] = await Promise.all([loan.minDSCR > 0 ? n("dscr") : null, on ? n("ltv") : null, on ? n("lenderValue") : 0, on ? n("ownedHoldingValue") : 0]);
    const reads: LoanReads = { dscr: d, ltv: l, lender: lender ?? 0, mark: mark ?? 0, need: Infinity, have: 0 };
    if (!testAhead(bbl, month, loan, apprM, on, reads)) return;   // passes, or comes later than is said
    const [need, have] = await Promise.all([n("equityCureNeed"), ask("fundableNow", [{ bbl, allowLoc: false }]) as Promise<number | null>]);
    const t = testAhead(bbl, month, loan, apprM, on, { ...reads, need: need ?? 0, have: Math.max(0, have ?? 0) });
    if (t) tests.push(t);
  }));
  // (a facility swept or called since stops the year by itself: poolTestAhead reads it as the year began)
  const f = from.facility;
  if (f && !from.spectator && !from.noAutoCure) {
    const m = await ask("facilityMetrics", []) as { dscr: number | null; ltv: number | null } | null;
    if (m && poolTestAhead(month, f, { ...m, need: Infinity, have: 0 })) {
      const [need, have] = await Promise.all([ask("facilityCureNeed", []) as Promise<number | null>, ask("fundableNow", [{ allowLoc: false }]) as Promise<number | null>]);
      const t = poolTestAhead(month, f, { ...m, need: need ?? 0, have: Math.max(0, have ?? 0) });
      if (t) tests.push(t);
    }
  }
  return moneyStops(month, tests.sort((a, b) => a.testM - b.testM), from.spectator ? undefined : from.talks, (b) => parcels[b]?.address ?? b);
}
