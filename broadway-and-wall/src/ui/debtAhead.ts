/**
 * THE NEXT THREE YEARS OF DEBT: what comes due, what would replace it, and what is left in cash after paying the rest.
 *
 * Every figure is the engine's as it stands today (refiQuotes, facilityQuotes, dscr, ltv, equityCureNeed, the firm's
 * monthly cash flow). Nothing here is a forecast: rents and rates are held at today's, and the line of credit is left
 * out, so a year that ends below zero is one the line or a sale has to cover.
 */
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import type { RefiQuote } from "@/shared/types/engine/debt";
import { dscr, equityCureNeed, ltv, ltvTested, payOffDue, refiQuotes } from "@/iface/gen/debt";
import { facilityQuotes } from "@/iface/gen/facility";
import { capPremiumOn } from "@/shared/debt";
import { loanTests } from "@/state/moneyAhead";
import { firmCfMonthly } from "@/ui/kit/derive";
import { yourPart } from "@/ui/deedMarks";

export const AHEAD_YEARS = 3;
/** How close to its limit a loan is listed: coverage within a tenth of the minimum, LTV within 5 points. Display thresholds. */
const NEAR_DSCR = 1.1, NEAR_LTV = 0.05;

/** A loan coming due. `net` is what the best new loan leaves for repaying it, after its fees; null: no lender would. */
export interface DueLoan { bbl: string | null; dueM: number; owed: number; loan: number; net: number | null; lender: string; ratePct: number | null; wasPct: number; mine: number }
export interface NearLimit { bbl: string; kind: "DSCR" | "LTV"; at: number; limit: number; cure: number; failing: boolean }
export interface DebtYear { toM: number; due: number; owed: number; loans: number; short: number; flow: number; jobs: number; tests: number; cash: number }

/** What you pay of a loan due that its replacement does not. */
export const shortOf = (d: Pick<DueLoan, "owed" | "net" | "mine">): number => Math.max(0, d.owed - Math.max(0, d.net ?? 0)) * d.mine;

/** The loan that reaches you with the most after its own fees, as the Refinance desk ranks them. */
export function bestRenewal(quotes: RefiQuote[], payoff: number): { loan: number; net: number; q: RefiQuote } | null {
  let best: { loan: number; net: number; q: RefiQuote } | null = null;
  for (const q of quotes) {
    const loan = Math.round(q.maxProceeds);
    if (!q.available || !(loan > 0)) continue;
    const net = loan - Math.round(Math.max(loan, payoff) * 0.01) - Math.round(loan * q.points) - (q.floating ? capPremiumOn(loan) : 0);
    if (!best || net > best.net) best = { loan, net, q };
  }
  return best;
}

export function loansDue(g: GameState, parcels: ParcelTable): DueLoan[] {
  const last = g.month + AHEAD_YEARS * 12, out: DueLoan[] = [];
  for (const h of Object.values(g.holdings)) {
    const liens = [h.loan, h.mezz].filter((l) => l && l.balance > 0);
    if (g.workouts?.[h.bbl]) continue;   // in default: the lender's terms, not a renewal
    const dueM = Math.min(...liens.map((l) => l!.maturityM));
    if (!liens.length || dueM > last) continue;
    // both liens are repaid by a new first mortgage (the Refinance desk's payoff); no penalty is owed at maturity
    const owed = liens.reduce((n, l) => n + payOffDue(l!, g.month, g.econ).balance, 0);
    const best = bestRenewal(refiQuotes(g, parcels, h.bbl).quotes, owed);
    out.push({ bbl: h.bbl, dueM, owed, loan: best?.loan ?? 0, net: best?.net ?? null, lender: best?.q.lender ?? "", ratePct: best?.q.ratePct ?? null, wasPct: liens[0]!.ratePct, mine: yourPart(g, h) });
  }
  const f = g.facility;
  if (f && f.balance > 0 && f.maturityM <= last) {
    let best: { loan: number; net: number; lender: string; ratePct: number } | null = null;
    for (const q of facilityQuotes(g, parcels, f.bbls.filter((b) => g.holdings[b]))) {
      const loan = Math.floor(q.base);
      if (!q.available || !(loan > 0)) continue;
      const net = loan - Math.round(loan * (0.01 + q.points));
      if (!best || net > best.net) best = { loan, net, lender: q.lender, ratePct: q.ratePct };
    }
    out.push({ bbl: null, dueM: f.maturityM, owed: f.balance, loan: best?.loan ?? 0, net: best?.net ?? null, lender: best?.lender ?? "", ratePct: best?.ratePct ?? null, wasPct: f.ratePct, mine: 1 });
  }
  return out.sort((a, b) => a.dueM - b.dueM || b.owed - a.owed);
}

/** Loans over a limit or close to one, the worst first. */
export function nearLimits(g: GameState, parcels: ParcelTable): NearLimit[] {
  const out: (NearLimit & { room: number })[] = [];
  for (const h of Object.values(g.holdings)) {
    const l = h.loan, rec = parcels[h.bbl];
    if (!l || !(l.balance > 0) || !rec || g.workouts?.[h.bbl]) continue;
    const d = l.minDSCR > 0 ? dscr(rec, g, h) : null, v = ltvTested(l) ? ltv(rec, g, h, parcels) : null;
    const cov = d !== null ? d / l.minDSCR : Infinity, lev = v !== null ? l.maxLTV / v : Infinity;
    const failsD = d !== null && d < l.minDSCR, failsV = v !== null && v > l.maxLTV;
    if (!failsD && !failsV && !(d !== null && cov < NEAR_DSCR) && !(v !== null && v > l.maxLTV - NEAR_LTV)) continue;
    // one row a loan: the limit it is further over, or nearer to
    const byDscr = cov <= lev;
    out.push({ bbl: h.bbl, kind: byDscr ? "DSCR" : "LTV", at: byDscr ? d! : v!, limit: byDscr ? l.minDSCR : l.maxLTV,
      cure: failsD || failsV ? equityCureNeed(rec, g, h, parcels) : 0, failing: failsD || failsV, room: Math.min(cov, lev) });
  }
  return out.sort((a, b) => a.room - b.room);
}

/** The months of year `k` (from 0) that fall before month `endM`, over all the months to it: a job's share of that year. */
export const shareIn = (month: number, endM: number, k: number): number => {
  const left = Math.max(1, endM - month);
  return Math.max(0, Math.min(left, (k + 1) * 12) - k * 12) / left;
};

export function yearsAhead(cash: number, month: number, flowYr: number, due: DueLoan[], jobs: { left: number; endM: number }[], tests: number): DebtYear[] {
  const out: DebtYear[] = [];
  for (let k = 0; k < AHEAD_YEARS; k++) {
    const toM = month + (k + 1) * 12;
    // (a loan past its date is this year's)
    const here = due.filter((d) => d.dueM <= toM && (k === 0 || d.dueM > toM - 12));
    const short = here.reduce((n, d) => n + shortOf(d), 0);
    const inJobs = jobs.reduce((n, j) => n + j.left * shareIn(month, j.endM, k), 0);
    const tested = k === 0 ? tests : 0;
    cash += flowYr - short - inJobs - tested;
    out.push({ toM, due: here.length, owed: here.reduce((n, d) => n + d.owed * d.mine, 0), loans: here.reduce((n, d) => n + d.loan * d.mine, 0), short, flow: flowYr, jobs: inJobs, tests: tested, cash });
  }
  return out;
}

export function debtAhead(g: GameState, parcels: ParcelTable) {
  const due = loansDue(g, parcels), near = nearLimits(g, parcels);
  const soon = new Set(due.filter((d) => d.dueM <= g.month + 12).map((d) => d.bbl));
  // a loan repaid within the year is not also cured; one that cannot be cured starts a cash sweep and takes no cash
  const tests = g.noAutoCure ? 0 : loanTests(g, parcels).reduce((n, t) => n + (t.need <= t.have && !soon.has(t.bbl) ? t.need * (g.holdings[t.bbl] ? yourPart(g, g.holdings[t.bbl]) : 1) : 0), 0);
  const jobs = Object.values(g.developments ?? {}).map((d) => ({
    left: Math.max(0, d.equityBudget - d.equitySpent) * (g.holdings[d.bbl] ? yourPart(g, g.holdings[d.bbl]) : 1), endM: d.deliverM,
  }));
  return { due, near, years: yearsAhead(g.cash, g.month, firmCfMonthly(g, parcels) * 12, due, jobs, tests) };
}
