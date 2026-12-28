import type { PlayerFund } from "@/shared/types/engine/fund";
import { costPaid } from "@/shared/value";
import type { BuiltClass, GameState, Holding } from "@/shared/engineTypes";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { ownedHoldingValue, ownedContractNoiYr, rentableSf, useRentableSf, flatsRollPsf, flatsMarkPsf } from "@/iface/gen/value";
import { marketRentFor } from "@/iface/gen/leasing";
import type { BalanceSheetView } from "@/iface/gen/books";
import { fundPart } from "@/ui/kit/Owner";
import { allocatedAmount } from "@/iface/gen/facility";
import { fundReturnsToDate, returnsToDate } from "@/iface/gen/standing";
import type { DeedReturn } from "@/shared/types/engine/standing";

/**
 * ONE APPRAISAL PER DEED PER STATE. The Portfolio and Books tables re-ran a
 * full appraisal of every building on every render — opening a row's refinance
 * panel or ticking a bundle box re-appraised a thirty-deed book. The game state
 * is replaced, never mutated, between renders, so a mark keyed on the state
 * object is exactly the mark the engine would compute; a new month is a new
 * state and a fresh read.
 */
import { nativeReadsVersion } from "@/iface/runtime";
const cache = new WeakMap<GameState, Map<string, { v: number; noi: number }>>();

export function deedMark(s: GameState, parcels: ParcelTable, bbl: string): { v: number; noi: number } {
  let m = cache.get(s);
  // a fill of the desktop engine's answers drops what was read before it (an empty value)
  if (m && (m as unknown as { ver?: number }).ver !== nativeReadsVersion()) m = undefined;
  if (!m) { m = new Map(); (m as unknown as { ver?: number }).ver = nativeReadsVersion(); cache.set(s, m); }
  let r = m.get(bbl);
  if (!r) {
    const h = s.holdings[bbl];
    r = h ? { v: ownedHoldingValue(s, parcels, h), noi: ownedContractNoiYr(s, parcels, h) } : { v: 0, noi: 0 };
    m.set(bbl, r);
  }
  return r;
}

/** A job under way, as the balance sheet counts it (monthclose.rs cip, cipDebt): the money spent and the loan on it. */
export function jobMoney(s: GameState, bbl: string): { spent: number; loan: number } {
  const d = s.developments[bbl];
  if (!d) return { spent: 0, loan: 0 };
  const spent = Math.max(0, d.equitySpent + d.drawn - d.reserveUsed);
  return { spent, loan: Math.min(d.loanBalance, spent) };
}

/** What net worth counts of a job under way, on top of the lot it stands on: the money in it, net of its loan (networth.rs cip_equity). */
export function moneyInJob(s: GameState, bbl: string): number {
  const j = jobMoney(s, bbl);
  return j.spent - j.loan;
}

/** One building on every list of them: its value and cost with the money in a job, and its debt with the job's loan and its share of the facility. */
export function deedSheet(s: GameState, parcels: ParcelTable, bbl: string): { value: number; cost: number; debt: number; equity: number } {
  const j = jobMoney(s, bbl), value = deedMark(s, parcels, bbl).v + j.spent, debt = deedDebtService(s, parcels, bbl).debt + j.loan;
  return { value, debt, equity: value - debt, cost: (s.holdings[bbl] ? costPaid(s.holdings[bbl]) : 0) + j.spent };
}

/** Your part of a building, 0 to 1: what is left after your fund's and a partner's. */
export const yourPart = (s: GameState, h: Holding): number => (1 - fundPart(s, h)) * (1 - (h.jv?.share ?? 0));

/** The debt on everything you run that is not yours: your fund's part and a partner's, by their share of each building. */
export function othersDebt(s: GameState, parcels: ParcelTable): { fund: number; partner: number } {
  let fund = 0, partner = 0;
  for (const h of Object.values(s.holdings)) {
    const f = fundPart(s, h), mine = yourPart(s, h);
    if (mine === 1) continue;
    const { debt } = deedSheet(s, parcels, h.bbl);
    fund += f * debt;
    partner += (1 - f - mine) * debt;
  }
  return { fund, partner };
}

/**
 * YOUR OWN SHEET, off the balance sheet (Books): your part of the debt, and your part of the assets, cash apart. The
 * balance sheet carries a building you share whole and takes the other owner's equity off as a liability; here their
 * debt goes too. The Debt page's "yours" and your row among the competitors are this.
 */
export function ownSheet(s: GameState, parcels: ParcelTable, b: BalanceSheetView): { assets: number; debt: number } {
  let theirs = 0;
  for (const h of Object.values(s.holdings)) {
    const mine = yourPart(s, h);
    if (mine < 1 && fundPart(s, h) < 1) theirs += (1 - mine) * deedSheet(s, parcels, h.bbl).debt;   // (a building all the fund's is not on it)
  }
  return {
    assets: b.totalAssets - b.cash - (b.partners ?? 0) - theirs,
    debt: b.mortgages + (b.mezz ?? 0) + b.facility + b.cipDebt + b.locBal - theirs,
  };
}

/**
 * A BUILDING'S RENT: every commercial lease at its rent and the leased apartments at what they pay, over the rentable
 * space leased, and the market rent of that same space, as the building's own page weighs it (readMemo marketOnLet).
 */
export function rollRead(s: GameState, rec: ParcelRecord, h: Holding): { leasedSf: number; rentYr: number; psf: number; mktPsf: number } {
  let leasedSf = 0, rentYr = 0, mkt = 0;
  for (const t of h.tenants) {
    leasedSf += t.sf; rentYr += t.rentPsf * t.sf;
    mkt += t.sf * marketRentFor(s.econ, rec, h, t.use ?? (rec.class as BuiltClass), "effective");
  }
  const flats = rec.class === "land" ? 0 : useRentableSf(rec, "multifamily") * (h.occ ?? 0);
  if (flats > 0) { leasedSf += flats; rentYr += flats * flatsRollPsf(rec, s.econ, h); mkt += flats * flatsMarkPsf(rec, s.econ, h); }
  return { leasedSf, rentYr, psf: leasedSf > 0 ? rentYr / leasedSf : 0, mktPsf: leasedSf > 0 ? mkt / leasedSf : 0 };
}

/** The building's quarterly record. Its rent is kept per foot of floor area (holdingsmonth.rs); every other screen quotes the space that can be let, so this does too. */
export function quarters(rec: ParcelRecord, h: Holding): number[][] {
  const up = rec.bldgArea / Math.max(1, rentableSf(rec));
  return (h.hist ?? []).map((r) => (up > 1 ? [r[0], r[1], Math.round(r[2] * up), r[3]] : r));
}

/** The yearly return on dated money, in and out by month; null when no single rate fits it or the record is not whole. */
export function yearlyReturn(flows: [number, number][]): number | null {
  if (!flows.some(([, v]) => v < 0) || !flows.some(([, v]) => v > 0)) return null;
  const m0 = flows[0][0], at = (r: number) => flows.reduce((a, [m, v]) => a + v / Math.pow(1 + r, (m - m0) / 12), 0);
  if (Math.max(...flows.map(([m]) => m)) - m0 < 12) return null;   // (under a year a yearly rate says nothing)
  let lo = -0.99, hi = 10;
  if (at(lo) * at(hi) > 0) return null;
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (at(lo) * at(mid) <= 0) hi = mid; else lo = mid; }
  return (lo + hi) / 2;
}

/** A finished fund's multiple to its investors, on the money they put in (reputation.rs investor_result, which scores it). */
export const investorMultiple = (x: { called: number; distributed: number; lpDistributed?: number; gpCommit: number }): number | undefined => {
  const [paid, called] = x.lpDistributed !== undefined ? [x.lpDistributed, x.called - x.gpCommit] : [x.distributed, x.called];
  return called > 0 ? paid / called : undefined;
};
/** A fund's yearly return to its investors on its record of calls and payouts, and on what is left of it for them now; null where the record is not whole. */
export function fundIrr(f: PlayerFund, left?: { m: number; amt: number }): number | null {
  const moves = f.moves ?? [], recorded = moves.reduce((a, x) => a + Math.max(0, x.amt), 0);
  if (Math.abs(recorded - f.called) >= 2) return null;
  return yearlyReturn([...moves.map((x): [number, number] => [x.m, -(x.amt - (x.you ?? 0))]), ...(left ? [[left.m, left.amt] as [number, number]] : [])]);
}

/**
 * The IRR of a deed held about 13 years or more, which the engine leaves out: its search starts at a monthly rate whose powers
 * run past what a number can hold (firmend.rs deed_irr). Same ledger and same rule, a year's rate, null where no rate fits.
 */
function longIrr(s: GameState, r: DeedReturn): number | null {
  const cf = s.deedCf?.[r.bbl]?.cf;
  if (!cf?.length) return null;
  const flows: [number, number][] = [];
  for (let i = 0; i + 1 < cf.length; i += 2) flows.push([cf[i], cf[i + 1]]);
  return yearlyReturn([...flows, [s.month, r.equityNow]]);
}

/** The engine's return on each deed of yours, with the yearly rate on one held longer than its search can go. */
export function returnsSoFar(s: GameState, parcels: ParcelTable): DeedReturn[] {
  return returnsToDate(s, parcels).map((r) => (r.irr === null && r.years >= 1 && !s.developments[r.bbl] ? { ...r, irr: longIrr(s, r) } : r));
}
/** The money in one building and out of it so far, yours or your fund's: what its sales record is made of. */
export const returnSoFar = (s: GameState, parcels: ParcelTable, h: Holding): DeedReturn | undefined =>
  (h.fundOwned && s.fund && !s.fund.settled ? fundReturnsToDate : returnsToDate)(s, parcels).find((r) => r.bbl === h.bbl);

/**
 * What a sale this month that hands you `cash` before tax makes of the money in a deed: the equity put in and the multiple
 * its sales record will show (deedexit.rs close_deed_ledger). The ledger adds a month up to one figure, so the sale's money
 * and this month's bills on the building are one.
 */
export function multipleSoldAt(r: Pick<DeedReturn, "equityIn" | "cashBack" | "monthNet">, cash: number): { put: number; mult: number } {
  const last = r.monthNet + cash;
  const put = r.equityIn - Math.max(0, -r.monthNet) + Math.max(0, -last);
  return { put, mult: (r.cashBack - Math.max(0, r.monthNet) + Math.max(0, last)) / Math.max(1, put) };
}

/**
 * WHAT ONE DEED PUTS IN THE ACCOUNT EACH MONTH: its NOI less its own paper —
 * the mortgage, any mezz, and its share of a pooled facility's payment. One
 * function for the Portfolio row and the map's hover card, so the two cannot
 * print different cash flows for the same building. (The top bar's CF / yr
 * also carries the firm's own lines — construction interest, the revolver,
 * overhead — which belong to no single deed.)
 */
export function deedDebtService(s: GameState, parcels: ParcelTable, bbl: string): { debt: number; dsMo: number } {
  const h = s.holdings[bbl];
  if (!h) return { debt: 0, dsMo: 0 };
  const facBal = allocatedAmount(s, parcels, bbl);
  const facPmt = s.facility && s.facility.balance > 0 ? s.facility.monthlyPmt * (facBal / s.facility.balance) : 0;
  return {
    debt: (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0) + facBal,
    dsMo: (h.loan?.monthlyPmt ?? 0) + (h.mezz?.monthlyPmt ?? 0) + facPmt,
  };
}
