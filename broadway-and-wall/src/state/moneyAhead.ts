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
import { nextCovenantTestMonth } from "@/shared/debt";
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
  /** What can be paid: the cash that pays for this building, then the credit line. Under `need`, nothing is paid and a cash sweep starts. */
  have: number;
  /** The part of `have` that is cash, where the credit line adds to it. */
  cash?: number;
  /** The ratio the test will read, and its limit. */
  at: number;
  limit: number;
  /** The other limit it is over by then, where `need` pays for both. */
  also?: { kind: "DSCR" | "LTV"; at: number; limit: number };
  /** ROUGH_M or more ahead. */
  rough?: true;
  /** What it would take with the loan's floating rate 0.25 points higher (views.rs RATE_STEP). */
  rateUp?: number;
  /** The month the loan was made: a new loan's test has not been told of. */
  loanM?: number;
}

/** The test a loan fails next that takes cash, as the engine reads it ahead, or null. One no paydown would pass takes none. */
export const testAhead = (bbl: string, r: LoanTestAhead | null, have: number, month = Infinity, cash = have): LoanTest | null =>
  r?.fails && r.fails.need > 0 ? { ...(cash < have ? { cash } : {}), bbl, kind: r.fails.kind, testM: r.fails.testM, need: Math.round(r.fails.need), have, at: r.fails.at, limit: r.fails.limit, ...(r.fails.also ? { also: r.fails.also } : {}), ...(r.fails.testM - month >= ROUGH_M ? { rough: true as const } : {}), ...(r.fails.rateUp !== undefined ? { rateUp: Math.round(r.fails.rateUp) } : {}) } : null;
const cashOf = (t: LoanTest): number => t.cash ?? t.have;
/** Large enough against the cash that would pay it for a card, a row or a stop. A large credit line makes no paydown small. */
export const worthSaying = (t: LoanTest): boolean => t.need > BIG_PAYDOWN * Math.max(1, cashOf(t));
/** What pays it: "$48K of cash", or "$48K: $32K cash, $16K credit line". */
export const paidWith = (t: LoanTest): string => t.need <= cashOf(t) ? `${usd(t.need)} of cash` : `${usd(t.need)}: ${usd(cashOf(t))} cash, ${usd(t.need - cashOf(t))} credit line`;

/**
 * The facility's first test, or null. It is tested every month once its first year is over (facility.rs tick_facility), so
 * a pool that fails in that free year loses the cash the month the year ends. Failing already, it has its own row.
 */
export function poolTestAhead(month: number, f: Facility, r: { dscr: number | null; ltv: number | null; testsLtv: boolean; need: number; have: number; cash?: number }): LoanTest | null {
  if (f.sweep || f.breachedSince !== undefined || f.accelM !== undefined || (r.dscr !== null && r.dscr <= 0)) return null;
  const low = r.dscr !== null && r.dscr < f.minDSCR, high = r.testsLtv && r.ltv !== null && r.ltv > f.maxLTV;
  if (!low && !high) return null;
  // (the value is tested every month, the coverage as a single loan's is)
  const testM = high ? Math.max(month + 1, Math.ceil(f.originM + 12)) : nextCovenantTestMonth(month, { ...f, sweep: !!f.sweep });
  if (!(r.need > 0) || testM - month > AHEAD_M) return null;
  return { bbl: POOL, kind: low ? "DSCR" : "LTV", testM, need: Math.round(r.need), have: r.have, ...(r.cash === undefined ? {} : { cash: r.cash }), at: low ? r.dscr! : r.ltv!, limit: low ? f.minDSCR : f.maxLTV, ...(low && high ? { also: { kind: "LTV" as const, at: r.ltv!, limit: f.maxLTV } } : {}), ...(testM - month >= ROUGH_M ? { rough: true as const } : {}) };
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
    const { value: [have, cash], pending } = withReadStatus(() => [fundableNow(g, parcels, { bbl }), fundableNow(g, parcels, { bbl, allowLoc: false })]);
    const t = pending ? null : testAhead(bbl, r, Math.max(0, have), g.month, Math.max(0, cash));
    if (t && !swept(g, bbl, t)) out.push({ ...t, loanM: g.holdings[bbl].loan!.originM });
  }
  if (g.facility && !g.spectator) {
    const m = facilityMetrics(g, parcels);
    const t = poolTestAhead(g.month, g.facility, { dscr: m.dscr, ltv: m.ltv, testsLtv: m.testsLtv, need: facilityCureNeed(g, parcels), have: Math.max(0, fundableNow(g, parcels, {})), cash: Math.max(0, fundableNow(g, parcels, { allowLoc: false })) });
    if (t) out.push(t);
  }
  return out.sort((a, b) => a.testM - b.testM || b.need - a.need);
}

/** The test and what it takes, in one line. `auto`: the firm pays by itself. */
export function testLine(t: LoanTest, addr: string, auto = true): string {
  const what = `${addr}: ${monthLabel(t.testM)} ${t.kind} test`;
  return !auto ? `${what} fails. Cash sweep starts` : t.need > t.have ? `${what} needs about ${usd(t.need)}, more than ${t.cash === undefined ? "the cash" : "your cash and credit"} to pay it` : `${what} takes about ${paidWith(t)}${t.rough ? ", rough estimate" : ""}`;
}
export const ratioOf = (kind: "DSCR" | "LTV", x: number): string => kind === "DSCR" ? (x < 0 ? "below 0x" : `${x.toFixed(2)}x`) : `${(x * 100).toFixed(1)}%`;

/** A limit and what the loan reads against it: "0.98x, min 1.15x". */
export const readOf = (x: { kind: "DSCR" | "LTV"; at: number; limit: number }): string => `${ratioOf(x.kind, x.at)}, ${x.kind === "DSCR" ? "min" : "max"} ${ratioOf(x.kind, x.limit)}`;

/** The last month a contract to buy can close in (the engine ends it at `closeByM`). */
export const contractLastM = (t: { closeByM?: number; openedM: number }): number => (t.closeByM ?? t.openedM + 3) - 1;

/** The contracts in their last month in `month`, by key. */
function lastContracts(month: number, talks: GameState["talks"], addr: (bbl: string) => string): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of Object.values(talks ?? {})) if (t.agreed && contractLastM(t) === month)
    out.set(`contract-last:${t.bbl}`, `${addr(t.bbl)}: last month to close, or lose the ${usd(t.deposit ?? 0)} deposit`);
  return out;
}

/**
 * ONE TEST IS SAID ONCE, NOT EVERY MONTH IT IS AHEAD. What the player was last told of each loan: a loan that fails quarter
 * after quarter stopped the clock as each test came into sight, the month before it and the month it was made, for one $24K
 * loan. It is said again when it takes a quarter more than was said, then once more in the last month to act where it takes a
 * quarter of the cash there is: one card came back for a dollar more, and $917K went with no stop. The next quarter's test, at as
 * much or less, is not new: one of $60K falling to $42K stopped it three times in six months.
 */
export interface Told { testM: number; need: number; short: boolean; /** Told in the month before the test. */ last: boolean; loanM?: number }
export type ToldTests = Record<string, Told>;
/** Months between the tests of a loan that is failing (playerloans.rs COVENANT_TEST_EVERY_M): one that then passes a test has nothing told of it any more. */
const TEST_EVERY_M = 3;
/** A quarter more than was said, or of the cash that pays it, is worth saying again. A display threshold. */
const QUARTER = 0.25;
const isLast = (t: LoanTest, month: number) => t.testM - 1 === month;
/** What was told of this loan's tests, while it goes on failing them: of this one, or of the quarter's before it. */
const knownTest = (t: LoanTest, told: ToldTests, month: number): Told | undefined => {
  const was: Told | undefined = told[t.bbl];
  return was && was.loanM === t.loanM && month < was.testM + TEST_EVERY_M && t.testM <= was.testM + TEST_EVERY_M ? was : undefined;
};
/** The tests to say in `month`, and whether it is their last month. */
export function testNews(month: number, tests: LoanTest[], told: ToldTests): { t: LoanTest; last: boolean }[] {
  return tests.flatMap((t) => {
    const was = knownTest(t, told, month), last = isLast(t, month), known = !!was;
    // (the facility keeps no count of what its tests take, so its last month is always said: `newMoney`)
    if (last && !was?.last && (t.bbl === POOL || t.need > QUARTER * cashOf(t))) return [{ t, last }];
    const more = known && t.need > (1 + QUARTER) * was.need;
    return !known || more ? [{ t, last }] : [];
  });
}
/** What the player has been told once `month`'s news is said. */
export function tell(month: number, tests: LoanTest[], told: ToldTests): ToldTests {
  const out = { ...told };
  // (nothing new to say of it: what was told holds for the next test too)
  for (const t of tests) { const was = t.bbl === POOL ? undefined : knownTest(t, told, month); if (was) out[t.bbl] = { ...was, testM: t.testM }; }
  for (const { t, last } of testNews(month, tests, told)) out[t.bbl] = { testM: t.testM, need: t.need, short: t.need > t.have, last, ...(t.loanM !== undefined ? { loanM: t.loanM } : {}) };
  return Object.fromEntries(Object.entries(out).filter(([, x]) => month < x.testM + TEST_EVERY_M).sort(([a], [b]) => (a < b ? -1 : 1)));
}
let toldNow: ToldTests = {};
/** What the player on screen has been told (moneyCards.ts keeps it; a loaded game starts from what its month shows). */
export const toldTests = (): ToldTests => toldNow;
export const setToldTests = (x: ToldTests): void => { toldNow = x; };
/** What a turn of many months knows of the money when it lands: what had been told by the month before the last, and the paydowns of the last month that were larger. */
export interface RunMoney { told: ToldTests; over: Record<string, number> }
let landedRun: (RunMoney & { month: number }) | null = null;
export const landRun = (month: number, x: RunMoney | undefined): void => { landedRun = x ? { ...x, month } : null; if (x) toldNow = x.told; };
export const runOver = (month: number): Record<string, number> | undefined => (landedRun?.month === month ? landedRun.over : undefined);
/** Paydowns the tests took since month `since` that are larger than the one said: "about $2,827" said, $16K taken. */
export const morePaid = (bbl: string, paid: number, since: number, month: number, told: ToldTests, cash: number): boolean =>
  paid - (told[bbl] && told[bbl].testM > since && told[bbl].testM <= month ? told[bbl].need : 0) > BIG_PAYDOWN * Math.max(1, cash);

/** A month's money, as the clock's rule reads it: contracts in their last month, tests worth saying, and what each loan's tests have taken so far. `have`: the cash behind a loan that has paid one. */
export interface MoneyNow { contracts: Map<string, string>; tests: LoanTest[]; paid: Record<string, number>; have: Record<string, number> }
/** What had been said, and what each loan's tests had taken, by the month before the one looked at. */
export interface MoneyRule { money?: string[]; told?: ToldTests; paid?: Record<string, number> }
export const moneyRule = (month: number, now: MoneyNow, told: ToldTests): Required<MoneyRule> => ({ money: [...now.contracts.keys()].sort(), told: tell(month, now.tests, told), paid: now.paid });
/** What each loan's test took in `month` over what had been said. */
export function paidOver(rule: MoneyRule, month: number, now: MoneyNow): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [bbl, x] of Object.entries(now.paid)) {
    const paid = x - (rule.paid?.[bbl] ?? x);
    if (morePaid(bbl, paid, month - 1, month, rule.told ?? {}, (now.have[bbl] ?? 0) + paid)) out[bbl] = paid;
  }
  return out;
}
/** The first thing about the player's money that a turn begun under `rule` stops for in `month`. */
export function newMoney(rule: MoneyRule, month: number, now: MoneyNow, addr: (bbl: string) => string): { key: string; label: string } | undefined {
  for (const [key, label] of now.contracts) if (!rule.money?.includes(key)) return { key, label };
  // a turn begun in a contract's last month: the contract has ended since, closed by nobody
  const gone = rule.money?.find((k) => k.startsWith("contract-last:") && !now.contracts.has(k))?.slice("contract-last:".length);
  if (gone) return { key: `contract-lost:${gone}`, label: `${addr(gone)}: purchase contract ended` };
  const n = testNews(month, now.tests, rule.told ?? {})[0];
  if (n) return { key: `${n.last ? "loan-last" : "loan-test"}:${n.t.bbl}`, label: testLine(n.t, loanName(n.t.bbl, addr)) };
  for (const [bbl, paid] of Object.entries(paidOver(rule, month, now))) return { key: `loan-paid:${bbl}`, label: `${addr(bbl)}: loan test took ${usd(paid)} of cash` };
  // (the facility keeps no count of what its tests took)
  const pool = rule.told?.[POOL];
  if (pool?.last && pool.testM === month) return { key: `loan-paid:${POOL}`, label: `${loanName(POOL, addr)}: loan tested this month` };
  return undefined;
}

/**
 * That month's money where the engine holds it and the page does not (a year being played): asked of that month, with the loans
 * and contracts of `from`, the state the year began in. A loan or a contract made since stops the year by itself.
 */
export async function moneyHeld(from: GameState, month: number, parcels: ParcelTable, ask: (name: string, args: unknown[]) => Promise<unknown>): Promise<MoneyNow> {
  const found: LoanTest[] = [], paid: Record<string, number> = {}, cash: Record<string, number> = {};
  if (!from.spectator && !from.noAutoCure) await Promise.all(watched(from).map(async (bbl) => {
    const r = inTerm(from.holdings[bbl].loan, await ask("loanTestAhead", [bbl]) as LoanTestAhead | null);
    paid[bbl] = r?.paid ?? 0;
    const took = paid[bbl] > (from.holdings[bbl].loan?.curedPaid ?? 0);
    if (!r?.fails && !took) return;
    const pot = async (o: object) => Math.max(0, (await ask("fundableNow", [{ bbl, ...o }]) as number | null) ?? 0);
    const [have, own] = await Promise.all([pot({}), pot({ allowLoc: false })]);
    if (took) cash[bbl] = own;
    const t = testAhead(bbl, r, have, month, own);
    if (t && !swept(from, bbl, t)) found.push({ ...t, loanM: from.holdings[bbl].loan!.originM });
  }));
  // (a facility swept or called since stops the year by itself: poolTestAhead reads it as the year began)
  const f = from.facility;
  if (f && !from.spectator && !from.noAutoCure) {
    const m = await ask("facilityMetrics", []) as { dscr: number | null; ltv: number | null; testsLtv: boolean } | null;
    if (m && poolTestAhead(month, f, { ...m, need: Infinity, have: 0 })) {
      const [need, have, cash] = await Promise.all([ask("facilityCureNeed", []), ask("fundableNow", [{}]), ask("fundableNow", [{ allowLoc: false }])]) as (number | null)[];
      const t = poolTestAhead(month, f, { ...m, need: need ?? 0, have: Math.max(0, have ?? 0), cash: Math.max(0, cash ?? 0) });
      if (t) found.push(t);
    }
  }
  return { contracts: lastContracts(month, from.spectator ? undefined : from.talks, (b) => parcels[b]?.address ?? b), have: cash,
    tests: found.filter(worthSaying).sort((a, b) => a.testM - b.testM || b.need - a.need), paid: Object.fromEntries(Object.entries(paid).sort(([a], [b]) => (a < b ? -1 : 1))) };
}
