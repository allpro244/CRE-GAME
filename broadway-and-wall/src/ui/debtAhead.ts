/**
 * THE NEXT THREE YEARS OF DEBT: what comes due, what would replace it, and what is left in cash after paying the rest.
 *
 * Every figure is the engine's as it stands today (loansDue, facilityQuotes, dscr, ltv, loanTestAhead, the firm's
 * monthly cash flow, the line of credit's room and rate, the tax a 1031 exchange still owes if nothing more is bought). Nothing here is a forecast: rents and rates are held at
 * today's. A new loan's payments take over from the old one's the month it closes. The line works as the month works it
 * (loc.rs): it pays what cash cannot, and spare cash pays it down. A year that still ends below zero needs a sale.
 */
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { exchangeTaxAtRisk } from "@/iface/gen/actions";
import { inTerm } from "@/state/moneyAhead";
import type { LoanDue } from "@/shared/types/engine/debt";
import { dscr, loansDue as renewals, loanTestAhead, ltv, ltvTested } from "@/iface/gen/debt";
import { facilityQuotes } from "@/iface/gen/facility";
import { locAvailable, locRate } from "@/iface/gen/credit";
import { nextCovenantTestMonth, PRODUCTS } from "@/shared/debt";
import { annualPayment } from "@/ui/panels/shared";
import { loanTests } from "@/state/moneyAhead";
import { firmCfMonthly, freeRentNow } from "@/ui/kit/derive";
import { yourPart } from "@/ui/deedMarks";

export const AHEAD_YEARS = 3;
/** How close to its limit a loan is listed: coverage within a tenth of the minimum, LTV within 5 points. Display thresholds. */
const NEAR_DSCR = 1.1, NEAR_LTV = 0.05;

/** A loan coming due. `net` is what the best new loan leaves for repaying it, after its fees; null: no lender would. */
export interface DueLoan { bbl: string | null; mezz?: boolean; dueM: number; owed: number; loan: number; net: number | null; lender: string; ratePct: number | null; wasPct: number; mine: number;
  /** A month's payment on the loan due, today; and on the new one: interest only for `ioM` months, then paid down. */
  was: number; next: Payment | null;
  /** What it would take from cash if the income, the value or the rates moved (a building's mortgage). */
  ifs?: NonNullable<LoanDue["ifs"]> }
export interface Payment { io: number; full: number; ioM: number }
export interface NearLimit { bbl: string; kind: "DSCR" | "LTV"; at: number; limit: number; failing: boolean;
  /** The loan's next test, and what the first one it fails would take (0: it passes; null: no paydown passes it). */
  testM: number; cure: number | null;
  /** What the ratio will read at that test, where it passes today and fails then. */
  then?: number;
  /** Over a limit today, and first tested in `testM`, over a year off: nothing is due yet. */
  early?: true }
export interface DebtYear { toM: number; due: number; owed: number; loans: number; short: number; flow: number; jobs: number; tests: number; /** Tax on 1031 exchanges whose window closes in the year. */ tax: number; cash: number;
  /** what the new loans' payments add to the year's (less than nothing: they save), and the interest on what the line has paid */
  pay: number;
  /** owed on the line of credit at the year's end */
  line: number }
/** The line of credit today: owed, what is left to draw, and its rate. */
export interface Line { owed: number; room: number; ratePct: number }

/** What you pay of a loan due that its replacement does not. */
export const shortOf = (d: Pick<DueLoan, "owed" | "net" | "mine">): number => Math.max(0, d.owed - Math.max(0, d.net ?? 0)) * d.mine;

/** What moves a renewal's cash, and by how much where the engine has not said (a portfolio facility's row). */
export type IfMoves = "leases" | "noi" | "value" | "rates";
export const IF_FALLS = 0.15, IF_POINTS = 1;
/** Your part of a loan due if one thing moved by then and the rest stayed (the engine's own ladder, creditreads.rs renewal_ifs);
 *  null where it is not worked out. A facility's largest loan falls with its buildings' income or value alike. */
export function shortIf(d: DueLoan, k: IfMoves): number | null {
  if (d.ifs) { const v = d.ifs[k]; return v === null ? null : Math.max(0, v) * d.mine; }
  if (d.mezz) return shortOf(d);   // never renewed: all of it is yours to pay, whatever moves
  if (d.bbl !== null || d.net === null || k === "rates" || k === "leases") return null;
  const fee = (d.loan - d.net) / Math.max(1, d.loan);
  return Math.max(shortOf(d), shortOf({ ...d, net: Math.min(d.owed, d.loan * (1 - IF_FALLS)) * (1 - fee) }));
}

/** A month's payment on a new loan of `loan`, as the engine sets it (debt.rs): interest only first, then the paydown, if it has one. */
export const paymentOn = (loan: number, q: { ratePct: number; amortYears: number; ioM: number; termM: number }): Payment => {
  const io = (loan * q.ratePct) / 1200;
  return { io, full: q.amortYears > 0 && q.ioM < q.termM ? annualPayment(loan, q.ratePct, q.amortYears) / 12 : io, ioM: q.ioM };
};
/** What a loan due adds to the payments of the months `from` to `to`: the new loan's less the old one's, from the month it is due. */
export function paymentChange(d: Pick<DueLoan, "dueM" | "was" | "next" | "mine">, from: number, to: number): number {
  let sum = 0;
  for (let m = Math.max(from, d.dueM); m < to; m++) sum += (d.next ? (m - Math.max(d.dueM, 0) < d.next.ioM ? d.next.io : d.next.full) : 0) - d.was;
  return sum * d.mine;
}

/**
 * What replaces each loan as it falls due: the engine's own automatic renewal, which borrows what is owed from the cheapest
 * lender that covers it, as Lenders shows it. It was the largest loan on offer: a $1.86M loan became $7.05M here, its payments
 * were charged to the years after and its cash was not. A mezzanine loan is not renewed.
 */
export function loansDue(g: GameState, parcels: ParcelTable): DueLoan[] {
  const last = g.month + AHEAD_YEARS * 12, out: DueLoan[] = [];
  for (const d of renewals(g, parcels, AHEAD_YEARS * 12)) {
    const h = g.holdings[d.bbl], l = d.mezzPaid !== undefined ? h?.mezz : h?.loan;
    if (!h || !l || d.workout) continue;   // the facility is below; in default: the lender's terms, not a renewal
    const r = d.renew, mezz = d.mezzPaid !== undefined, loan = r ? (r.covers ? d.balance : r.most) : 0;
    const p = r && PRODUCTS.find((x) => x.lender === r.lender && x.floating === r.floating && x.termM === r.termM);
    out.push({ bbl: d.bbl, mezz, dueM: d.dueM, owed: d.balance, loan, net: r ? loan - r.fee : mezz ? 0 : null, lender: r?.lender ?? "", ratePct: r?.ratePct ?? null, wasPct: d.ratePct,
      ...(d.ifs ? { ifs: d.ifs } : {}), mine: yourPart(g, h), was: l.monthlyPmt, next: r ? paymentOn(loan, { ratePct: r.ratePct, termM: r.termM, amortYears: p?.amortYears ?? 30, ioM: p?.ioM ?? 0 }) : null });
  }
  const f = g.facility;
  if (f && f.balance > 0 && f.accelM === undefined && f.maturityM <= last) {
    let best: { loan: number; net: number; lender: string; ratePct: number; next: Payment } | null = null;
    for (const q of facilityQuotes(g, parcels, f.bbls.filter((b) => g.holdings[b]))) {
      const loan = Math.floor(q.base);
      if (!q.available || !(loan > 0)) continue;
      const net = loan - Math.round(loan * q.feeShare);
      if (!best || net > best.net) best = { loan, net, lender: q.lender, ratePct: q.ratePct, next: paymentOn(loan, q) };
    }
    out.push({ bbl: null, dueM: f.maturityM, owed: f.balance, loan: best?.loan ?? 0, net: best?.net ?? null, lender: best?.lender ?? "", ratePct: best?.ratePct ?? null, wasPct: f.ratePct, mine: 1, was: f.monthlyPmt, next: best?.next ?? null });
  }
  return out.sort((a, b) => a.dueM - b.dueM || b.owed - a.owed);
}

/** Of the loans on offer for a pool, the one that leaves the most cash once it has repaid the old ones. */
export const mostCash = <Q extends { available: boolean; netToYou: number }>(quotes: Q[]): Q | undefined =>
  quotes.reduce<Q | undefined>((a, x) => (x.available && (!a || x.netToYou > a.netToYou) ? x : a), undefined);

/** Loans over a limit or close to one, the worst first. One over a limit with no test in the year ahead (a new building's,
 *  still leasing up) comes last, with the month of its first. */
export function nearLimits(g: GameState, parcels: ParcelTable): NearLimit[] {
  const out: (NearLimit & { room: number })[] = [];
  for (const h of Object.values(g.holdings)) {
    const l = h.loan, rec = parcels[h.bbl];
    if (!l || !(l.balance > 0) || !rec || g.workouts?.[h.bbl]) continue;
    // (a coverage test after the loan falls due is never made: it is repaid or renewed first)
    const dscrM = nextCovenantTestMonth(g.month, l);
    const d = l.minDSCR > 0 && dscrM <= l.maturityM ? dscr(rec, g, h) : null, v = ltvTested(l) ? ltv(rec, g, h, parcels) : null;
    const cov = d !== null ? d / l.minDSCR : Infinity, lev = v !== null ? l.maxLTV / v : Infinity;
    const failsD = d !== null && d < l.minDSCR, failsV = v !== null && v > l.maxLTV;
    const t = inTerm(l, loanTestAhead(rec, g, h, parcels));
    if (!t || (t.firstM === null && !failsD && !failsV)) continue;
    if (t.firstM !== null && !failsD && !failsV && !t.fails && !(d !== null && cov < NEAR_DSCR) && !(v !== null && v > l.maxLTV - NEAR_LTV)) continue;
    // one row a loan: the limit it is further over, or nearer to
    // (a test it will fail comes first: a coverage test taking $583K stood here as "LTV 76.1%, max 82.0%")
    const byDscr = t.fails ? t.fails.kind === "DSCR" : cov <= lev;
    // (this limit's own test: `firstM` is the first of any kind, and a December coverage test stood under the next month's LTV test)
    const testM = t.fails?.testM ?? (byDscr ? dscrM : Math.max(g.month + 1, Math.ceil(l.holidayUntilM ?? l.originM + 12)));
    if (testM > l.maturityM) continue;
    const early = testM > g.month + 12;
    out.push({ bbl: h.bbl, kind: byDscr ? "DSCR" : "LTV", at: byDscr ? d! : v!, ...(t.fails && !failsD && !failsV ? { then: t.fails.at } : {}), limit: byDscr ? l.minDSCR : l.maxLTV,
      testM, cure: !t.fails ? 0 : t.fails.need > 0 ? t.fails.need : null, failing: failsD || failsV, room: Math.min(cov, lev),
      ...(early ? { early } : {}) });
  }
  return out.sort((a, b) => Number(!!a.early) - Number(!!b.early) || a.room - b.room);
}

/** The months of year `k` (from 0) that fall before month `endM`, over all the months to it: a job's share of that year. */
export const shareIn = (month: number, endM: number, k: number): number => {
  const left = Math.max(1, endM - month);
  return Math.max(0, Math.min(left, (k + 1) * 12) - k * 12) / left;
};

export function yearsAhead(cash: number, month: number, flowYr: number, due: DueLoan[], jobs: { left: number; endM: number }[], tests: number, loc: Line = { owed: 0, room: 0, ratePct: 0 }, taxes: { m: number; tax: number }[] = [], free = { left: 0, until: 0 }): DebtYear[] {
  const out: DebtYear[] = [];
  let line = loc.owed, room = Math.max(0, loc.room);
  for (let k = 0; k < AHEAD_YEARS; k++) {
    const toM = month + (k + 1) * 12;
    // (a loan past its date is this year's)
    const here = due.filter((d) => d.dueM <= toM && (k === 0 || d.dueM > toM - 12));
    const short = here.reduce((n, d) => n + shortOf(d), 0);
    const inJobs = jobs.reduce((n, j) => n + j.left * shareIn(month, j.endM, k), 0);
    const tested = k === 0 ? tests : 0;
    const tax = taxes.reduce((n, x) => n + (x.m <= toM && (k === 0 || x.m > toM - 12) ? x.tax : 0), 0);
    // the free months tenants still have come off the years they fall in, not off every year
    const flow = flowYr - (free.left > 0 ? free.left * shareIn(month, free.until, k) : 0);
    // (today's cash flow already pays the interest on what the line owes today)
    const pay = due.reduce((n, d) => n + paymentChange(d, toM - 12, toM), 0) + ((line - loc.owed) * loc.ratePct) / 100;
    cash += flow - pay - short - inJobs - tested - tax;
    // the line pays what cash cannot, as far as it goes; spare cash pays it down
    const draw = cash < 0 ? Math.min(room, -cash) : -Math.min(line, cash);
    cash += draw; line += draw; room -= draw;
    out.push({ toM, due: here.length, owed: here.reduce((n, d) => n + d.owed * d.mine, 0), loans: here.reduce((n, d) => n + d.loan * d.mine, 0), short, flow, jobs: inJobs, tests: tested, tax, cash, pay, line });
  }
  return out;
}

/** Loans already in the lender's hands: `n` of them, what is owed, and what settles them. Your part of each. */
export interface PastDue { n: number; owed: number; pay: number; /** Extended: due by this month, the first of them. */ byM?: number }
/** In default and due now (a portfolio facility its lender has called with them), and extended to a date. */
export function pastDue(g: GameState): PastDue[] {
  const now: PastDue = { n: 0, owed: 0, pay: 0 }, ext: PastDue = { n: 0, owed: 0, pay: 0 };
  for (const w of Object.values(g.workouts ?? {})) {
    const h = g.holdings[w.bbl], l = w.junior ? h?.mezz : h?.loan;
    if (!h || !l) continue;
    const mine = yourPart(g, h), to = w.stage === "forbearance" ? ext : now;
    to.n++; to.owed += l.balance * mine; to.pay += w.cure * mine;
    if (to === ext) ext.byM = Math.min(ext.byM ?? Infinity, w.decideM);
  }
  const f = g.facility;
  if (f && f.balance > 0 && (f.accelM !== undefined || (f.pastDue ?? 0) >= 1)) { now.n++; now.owed += f.balance; now.pay += f.accelM === undefined || f.accelWhy === "arrears" ? f.pastDue ?? 0 : f.balance; }
  return [now, ext].filter((x) => x.n > 0);
}

export function debtAhead(g: GameState, parcels: ParcelTable) {
  const due = loansDue(g, parcels), near = nearLimits(g, parcels);
  const soon = new Set(due.filter((d) => d.dueM <= g.month + 12).map((d) => d.bbl));
  // a loan repaid within the year is not also cured; one that cannot be cured starts a cash sweep and takes no cash
  const tests = g.noAutoCure ? 0 : loanTests(g, parcels).reduce((n, t) => n + (t.need <= t.have && !soon.has(t.bbl) ? t.need * (g.holdings[t.bbl] ? yourPart(g, g.holdings[t.bbl]) : 1) : 0), 0);
  const jobs = Object.values(g.developments ?? {}).map((d) => ({
    left: Math.max(0, d.equityBudget - d.equitySpent) * (g.holdings[d.bbl] ? yourPart(g, g.holdings[d.bbl]) : 1), endM: d.deliverM,
  }));
  // (the engine takes it the month after the window's last)
  const taxes = (g.exchanges ?? []).map((ex) => ({ m: ex.deadlineM + 1, tax: exchangeTaxAtRisk(ex) })).filter((x) => x.tax > 0);
  const past = pastDue(g);
  return { due, near, taxes, past, years: yearsAhead(g.cash, g.month, firmCfMonthly(g, parcels) * 12, due, jobs, tests, { owed: g.loc?.balance ?? 0, room: locAvailable(g, parcels), ratePct: locRate(g) }, taxes, freeRentNow(g, parcels)) };
}
