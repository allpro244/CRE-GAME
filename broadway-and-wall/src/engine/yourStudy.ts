/**
 * YOUR OWN MARKET STUDY (owner, 2026-12-08). The build studio no longer tells
 * the player what a scheme makes. A developer knows its costs — the builder's
 * price, the operating budget, the tax bill, the bank's terms — and guesses
 * its market: the rent it will let at, how full it will run, how long it
 * takes to let and the cap it will sell at. So the studio's pro forma is a
 * form: the game fills in the facts, the player the guesses, and the returns
 * are worked out on the player's numbers.
 *
 * THE FACTS ARE THE ENGINE'S OWN. The income stack is `noiLines`' — each
 * use's rentable feet, its operating cost and the share tenants pay back
 * (proforma.ts useLines), a management fee on income (MGMT_FEE) — and the
 * value is the same tax-loaded capitalisation every buyer and the land
 * residual use (the plan's `taxLoadPct` on top of the cap, the buyer's
 * capital plan `reserveGap`). Only the four market figures are the player's.
 *
 * THE LOAN IS NOT. A construction desk sizes its advance on its own view —
 * its cost test, its appraisal at today's rents, the rent it expects at
 * takeout — whatever the borrower's pro forma says, as a real lender does.
 * Nothing here moves the loan, the budget or the cheque.
 *
 * READ ONLY: no state, no dice, and no firm reads it.
 */
import type { BuiltClass } from "./types";
import { BUILT_CLASSES } from "./types";
import { MGMT_FEE } from "./value";
import { reserveGap, type DevPlan } from "./dev";
import { LENDER_MIN_UW_VACANCY } from "./proforma";

/**
 * THE LEASED SHARE THE FORM STARTS AT, for every use: 95%, the 5% vacancy
 * line every underwriting pro forma carries until the developer writes its
 * own (the same floor the agencies size a loan on, proforma.ts
 * LENDER_MIN_UW_VACANCY). The player changes it; clearing the box goes back
 * to it. One less figure to write, and still the player's to move.
 */
export const defaultLeasedPct = () => Math.round((1 - LENDER_MIN_UW_VACANCY) * 1000) / 10;
/** The vacancy the study reads for a use, %: yours, or the form's 5% until you write one. */
export const vacOf = (g: YourStudy | undefined, u: BuiltClass): number => {
  const v = g?.vac?.[u];
  return v !== undefined && v >= 0 ? v : 100 - defaultLeasedPct();
};

/** The player's market view for one scheme. Rent $/sf a year; vacancy (unset: the form's 5%) and cap in %; months until about 95% let. */
export interface YourStudy {
  rent?: Partial<Record<BuiltClass, number>>;
  vac?: Partial<Record<BuiltClass, number>>;
  leaseUpM?: number;
  cap?: number;
}

export interface YourUseLine { use: BuiltClass; sf: number; gpr: number; vacancy: number; recovered: number; egi: number; opex: number; mgmt: number; noi: number }
export interface YourProForma {
  lines: YourUseLine[];
  /** the market part of the income, on your numbers */
  marketNoi: number;
  /** a signed build-to-suit or anchor lease's income: a contract, not a guess */
  contractNoi: number;
  noi: number;
  /** income not earned while it lets, on your months, beyond what the lease-up budget already carries */
  forgone: number;
  yoc: number;
  /** your cap plus the owner's tax load (after any abatement), % */
  exitYield: number;
  value: number;
  profit: number;
}

/** Which of the four figures the scheme still needs from you. */
export function studyMissing(plan: DevPlan, g: YourStudy | undefined): string[] {
  const out: string[] = [];
  for (const u of usesOf(plan)) {
    if (!(g?.rent?.[u]! > 0)) out.push(`rent (${u})`);
  }
  if (!(g?.leaseUpM! >= 0)) out.push("months to let");
  if (!(g?.cap! > 0)) out.push("exit cap");
  return out;
}

export const usesOf = (plan: DevPlan): BuiltClass[] =>
  BUILT_CLASSES.filter((u) => (plan.useLines?.[u]?.sf ?? 0) > 0);

/** The scheme's pro forma on your figures, or null until every one is in. */
export function yourProForma(plan: DevPlan, g: YourStudy | undefined): YourProForma | null {
  if (!g || !plan.useLines || studyMissing(plan, g).length) return null;
  const lines: YourUseLine[] = [];
  let mkt = 0, lostYr = 0;
  for (const u of usesOf(plan)) {
    const L = plan.useLines[u]!;
    const occ = Math.max(0, Math.min(1, 1 - vacOf(g, u) / 100));
    const gpr = L.sf * g.rent![u]!;
    const rent = gpr * occ;
    const recovered = L.opex * occ * L.recovery;
    const egi = rent + recovered;
    const mgmt = egi * MGMT_FEE;
    const noi = egi - L.opex - mgmt;
    lines.push({ use: u, sf: L.sf, gpr, vacancy: gpr - rent, recovered, egi, opex: L.opex, mgmt, noi });
    mkt += noi;
    // what the let floors pay while the rest let (proforma.ts lostM): rent and recoveries on the stabilised share
    lostYr += rent + recovered;
  }
  const share = plan.marketShare ?? 1;
  const marketNoi = mkt * share;
  // the contracted part is what the plan's own income holds beyond its market part
  const contractNoi = plan.noiLines ? Math.max(0, plan.stabNoi - plan.noiLines.noi * share) : 0;
  const noi = marketNoi + contractNoi;
  // THE WAIT, ON YOUR CLOCK. "Months to let" is read as the time to about
  // 95% let: on the clock's exponential (proforma.ts "ONE SHAPE FOR ONE
  // LEASE-UP") that is three of its e-folding months. The months of full
  // emptiness it adds up to are 1 / (1 - e^(-1/tau)); less what the lease-up
  // budget already carries (the empty floors' costs, the unpaid coupon).
  const tau = Math.max(1e-6, g.leaseUpM! / 3);
  const emptyMonths = g.leaseUpM! > 0 ? 1 / (1 - Math.exp(-1 / tau)) : 0;
  const forgone = Math.max(0, (lostYr / 12) * share * emptyMonths - (plan.leaseUpCovered ?? 0));
  const exitYield = g.cap! + (plan.taxLoadPct ?? 0);
  const value = exitYield > 0 ? noi / (exitYield / 100 + reserveGap(plan)) : 0;
  return {
    lines, marketNoi, contractNoi, noi, forgone,
    yoc: plan.basisTotal + forgone > 0 ? (noi / (plan.basisTotal + forgone)) * 100 : 0,
    exitYield, value,
    profit: value - plan.basisTotal - forgone,
  };
}
