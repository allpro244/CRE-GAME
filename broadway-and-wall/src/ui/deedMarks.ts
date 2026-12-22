import type { GameState, Holding } from "@/shared/engineTypes";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { ownedHoldingValue, ownedContractNoiYr, rentableSf } from "@/iface/gen/value";
import { allocatedAmount } from "@/iface/gen/facility";
import { returnsToDate } from "@/iface/gen/standing";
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

/** What net worth counts of a job under way, on top of the lot it stands on: the money in it, net of its loan (networth.rs cip_equity). */
export function moneyInJob(s: GameState, bbl: string): number {
  const d = s.developments[bbl];
  return d ? Math.max(0, d.equitySpent + d.drawn - d.reserveUsed - d.loanBalance) : 0;
}

/** The building's quarterly record. Its rent is kept per foot of floor area (holdingsmonth.rs); every other screen quotes the space that can be let, so this does too. */
export function quarters(rec: ParcelRecord, h: Holding): number[][] {
  const up = rec.bldgArea / Math.max(1, rentableSf(rec));
  return (h.hist ?? []).map((r) => (up > 1 ? [r[0], r[1], Math.round(r[2] * up), r[3]] : r));
}

/** The engine's return on each deed, with the money in a job under way counted as equity: it counts it going in and not what it became. */
export function returnsSoFar(s: GameState, parcels: ParcelTable): DeedReturn[] {
  return returnsToDate(s, parcels).map((r) => {
    const inJob = moneyInJob(s, r.bbl);
    if (!inJob) return r;
    const equityNow = r.equityNow + inJob;
    return { ...r, equityNow, multiple: (r.cashBack + equityNow) / Math.max(1, r.equityIn), irr: null };
  });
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
