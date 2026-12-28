/**
 * MONEY ABOUT TO GO: which loans will fail a test that takes cash, and which contracts are in their last month.
 *
 * One rule in one place, for the three that need it: Open items (ui/docket/build.ts), the cards (state/moneyCards.ts)
 * and the clock (state/nativeMonth.ts, which asks it of every month a 1 yr or Next decision click goes past). Which test
 * comes, when, and what it takes on its own date is the engine's (loanTestAhead, engine-rs month/loantest.rs). A list
 * leaves out the tests too small to say (`worthSaying`); a sum never does.
 */
import type { GameState, Loan } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import type { LoanTestAhead } from "@/shared/types/engine/debt";
import { loanTestAhead } from "@/iface/gen/debt";
import { fundableNow } from "@/iface/gen/credit";
import { facilityCureNeed, facilityMetrics } from "@/iface/gen/facility";
import { withReadStatus } from "@/iface/runtime";
import { usd } from "@/ui/format";

/** A paydown over this share of the cash that would pay it is worth saying. A display threshold (playtest I2). */
export const BIG_PAYDOWN = 0.05;
/** From this many months out a figure is a rough one: tenants fail and leave first, and it has been 68% low to 14% high
 *  (FINDINGS_NEW_BREAKAGES.md, "The new test estimate"). The month before, it is right to 1%. */
export const ROUGH_M = 6;
/** How far ahead a test is said: a year, as a loan coming due is (attention.rs BALLOON_NOTICE_M). */
const AHEAD_M = 12;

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
  /** The ratio the test will read, and its limit. */
  at: number;
  limit: number;
  /** The other limit it is over by then, where `need` pays for both. */
  also?: { kind: "DSCR" | "LTV"; at: number; limit: number };
  /** ROUGH_M or more ahead. */
  rough?: true;
}

/** The test a loan fails next that takes cash, as the engine reads it ahead, or null. One no paydown would pass takes none. */
export const testAhead = (bbl: string, r: LoanTestAhead | null, have: number, month = Infinity): LoanTest | null =>
  r?.fails && r.fails.need > 0 ? { bbl, kind: r.fails.kind, testM: r.fails.testM, need: Math.round(r.fails.need), have, at: r.fails.at, limit: r.fails.limit, ...(r.fails.also ? { also: r.fails.also } : {}), ...(r.fails.testM - month >= ROUGH_M ? { rough: true as const } : {}) } : null;
/** Large enough against the cash that would pay it for a card, a row or a stop. */
export const worthSaying = (t: LoanTest): boolean => t.need > BIG_PAYDOWN * Math.max(1, t.have);

/**
 * The facility's first test, or null. It is tested every month once its first year is over (facility.rs tick_facility), so
 * a pool that fails in that free year loses the cash the month the year ends. Failing already, it has its own row.
 */
export function poolTestAhead(month: number, f: Facility, r: { dscr: number | null; ltv: number | null; need: number; have: number }): LoanTest | null {
  if (f.sweep || f.breachedSince !== undefined || f.accelM !== undefined || (r.dscr !== null && r.dscr <= 0)) return null;
  const low = r.dscr !== null && r.dscr < f.minDSCR, high = r.ltv !== null && r.ltv > f.maxLTV;
  if (!low && !high) return null;
  const testM = Math.max(month + 1, Math.ceil(f.originM + 12));
  if (!(r.need > 0) || testM - month > AHEAD_M) return null;
  return { bbl: POOL, kind: low ? "DSCR" : "LTV", testM, need: Math.round(r.need), have: r.have, at: low ? r.dscr! : r.ltv!, limit: low ? f.minDSCR : f.maxLTV, ...(low && high ? { also: { kind: "LTV" as const, at: r.ltv!, limit: f.maxLTV } } : {}), ...(testM - month >= ROUGH_M ? { rough: true as const } : {}) };
}

const tests = (l: Loan) => l.minDSCR > 0 || l.maxLTV > 0;
const watched = (g: GameState): string[] => g.spectator ? [] :
  Object.entries(g.holdings).flatMap(([bbl, h]) => h.loan && h.loan.balance > 0 && tests(h.loan) && !g.workouts?.[bbl] ? [bbl] : []);

/** Its lender sweeps the building already and the cash is not there: the next test changes nothing, so it is not said each quarter. */
const swept = (g: GameState, bbl: string, t: LoanTest) => !!g.holdings[bbl]?.loan?.sweep && t.need > t.have;

/** A test after the loan falls due is never made on it: the loan is repaid or renewed first, and the new one starts a year without tests. */
export const inTerm = (l: Loan | null | undefined, r: LoanTestAhead | null): LoanTestAhead | null => (r?.fails && l && r.fails.testM > l.maturityM ? { ...r, fails: null } : r);
/** Every test ahead that takes cash on the state on screen, soonest first, the small ones too. A read not answered yet says nothing. */
export function loanTests(g: GameState, parcels: ParcelTable): LoanTest[] {
  const out: LoanTest[] = [];
  for (const bbl of watched(g)) {
    const rec = parcels[bbl], r = rec ? inTerm(g.holdings[bbl].loan, loanTestAhead(rec, g, g.holdings[bbl], parcels)) : null;
    if (!r?.fails) continue;
    // (not answered yet it reads as no cash, and the row said "more than there is to pay it" beside $3.00M)
    const { value: have, pending } = withReadStatus(() => fundableNow(g, parcels, { bbl, allowLoc: false }));
    const t = pending ? null : testAhead(bbl, r, Math.max(0, have), g.month);
    if (t && !swept(g, bbl, t)) out.push(t);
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
  return !auto ? `${what} fails. Cash sweep starts` : t.need > t.have ? `${what} needs about ${usd(t.need)}, more than the cash to pay it` : `${what} takes about ${usd(t.need)} of cash${t.rough ? ", rough estimate" : ""}`;
}
export const ratioOf = (kind: "DSCR" | "LTV", x: number): string => kind === "DSCR" ? (x < 0 ? "below 0x" : `${x.toFixed(2)}x`) : `${(x * 100).toFixed(1)}%`;

/** A limit and what the loan reads against it: "0.98x, min 1.15x". */
export const readOf = (x: { kind: "DSCR" | "LTV"; at: number; limit: number }): string => `${ratioOf(x.kind, x.at)}, ${x.kind === "DSCR" ? "min" : "max"} ${ratioOf(x.kind, x.limit)}`;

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

/**
 * The same for a month the engine holds and the page does not (a year being played): asked of that month, with the loans
 * and contracts of `from`, the state the year began in. A loan or a contract made since stops the year by itself.
 */
export async function moneyStopsHeld(from: GameState, month: number, parcels: ParcelTable, ask: (name: string, args: unknown[]) => Promise<unknown>): Promise<Map<string, string>> {
  const found: LoanTest[] = [];
  if (!from.spectator && !from.noAutoCure) await Promise.all(watched(from).map(async (bbl) => {
    const r = inTerm(from.holdings[bbl].loan, await ask("loanTestAhead", [bbl]) as LoanTestAhead | null);
    if (!r?.fails) return;
    const t = testAhead(bbl, r, Math.max(0, (await ask("fundableNow", [{ bbl, allowLoc: false }]) as number | null) ?? 0), month);
    if (t && !swept(from, bbl, t)) found.push(t);
  }));
  // (a facility swept or called since stops the year by itself: poolTestAhead reads it as the year began)
  const f = from.facility;
  if (f && !from.spectator && !from.noAutoCure) {
    const m = await ask("facilityMetrics", []) as { dscr: number | null; ltv: number | null } | null;
    if (m && poolTestAhead(month, f, { ...m, need: Infinity, have: 0 })) {
      const [need, have] = await Promise.all([ask("facilityCureNeed", []) as Promise<number | null>, ask("fundableNow", [{ allowLoc: false }]) as Promise<number | null>]);
      const t = poolTestAhead(month, f, { ...m, need: need ?? 0, have: Math.max(0, have ?? 0) });
      if (t) found.push(t);
    }
  }
  return moneyStops(month, found.filter(worthSaying).sort((a, b) => a.testM - b.testM), from.spectator ? undefined : from.talks, (b) => parcels[b]?.address ?? b);
}
