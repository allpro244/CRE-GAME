// THE DENOMINATOR EFFECT: AN INSTITUTION REBALANCES ITS ALLOCATION (step 8
// 8.24, design D24).
//
// A pension board, an endowment or a mutual insurer on the register holds
// its buildings inside a larger portfolio, with a policy target for real
// estate and a range around it. When the public markets fall, the rest of
// the portfolio falls with them while the buildings are still carried at
// last year's appraisal, so real estate's share rises over its range and
// the policy calls for sales: the denominator effect (2001, 2008-09, 2022)
// [S: NCREIF / Pension Real Estate Association commentary; Andonov, Eichholtz
// & Kok, "Intermediated investment management in private markets", 2015].
//
// The rest of the portfolio is the liquid book: it moves with an equity
// index read off the town's own economy, never a die (eqIndex). The real
// estate is the holder's own deeds at the street's annual appraisal
// (streetLoans.ts readHolders), which is what lags. The review falls at the
// close of the fiscal year most public plans keep (June 30) [S~: NASRA,
// public pension fiscal years]. No RNG.
import type { ParcelTable } from "@/data/types";
import type { Econ, GameState } from "./types";
import { holderOf } from "./owners";
import { resolveRec, assetValue } from "./value";
import { gradeOf, ownerOf } from "./rivals";
import { RE_ALLOC } from "./investors";

/**
 * THE EQUITY RISK PREMIUM over the long Treasury: 4.6% [S~: Damodaran,
 * implied ERP on the S&P 500, January 2024]. The index's earnings yield is
 * the real long rate plus it (Gordon: E/P = r - g with r the real rate plus
 * the premium and g the real growth folded into the premium) [D].
 */
export const ERP = 0.046;
/**
 * THE POLICY RANGE around the real-estate target, either side: three points
 * [S~: public pension investment policy statements set real-estate ranges
 * of roughly +/- 2 to 5 points around the target; the low middle].
 */
export const ALLOC_RANGE = 0.03;
/** The month of the year the allocation is reviewed: July, at the close of a June 30 fiscal year [S~: NASRA]. */
export const ALLOC_REVIEW_MONTH = 6;

/**
 * THE EQUITY INDEX, on the town's economy [D]: earnings move with nominal
 * output (real output x the price level: profits keep their share of it),
 * and the price is earnings over the earnings yield, the real long rate plus
 * the premium (floored at one point). It falls in a recession and when real
 * rates rise, as 2008 and 2022 did. Only its ratio month to month is read.
 */
export function eqIndex(e: Econ): number {
  const nominal = (e.outputIdx ?? 1) * (e.cpi ?? 1);
  const ey = Math.max(0.01, (e.indexRate ?? 0) / 100 - (e.inflExp ?? 0.02) + ERP);
  return nominal / ey;
}

/**
 * The deeds an institution lists to bring its allocation back to target, on
 * its review month. Each holder's liquid book opens at the size that puts
 * its buildings on target (RE_ALLOC, the surveyed institutional target)
 * [D: a portfolio on policy at its first review]; from then it moves with
 * the index, takes in what its sales raised and pays out what its purchases
 * cost (the change in its deeds, at their appraisals) [D]. Over the range,
 * it sells the excess over the target: the smallest building that covers
 * what is left of it, else the largest, until it is covered [D].
 */
export function rebalanceSales(s: GameState, parcels: ParcelTable, bbls: string[]): { bbl: string; holder: string }[] {
  if (((s.month % 12) + 12) % 12 !== ALLOC_REVIEW_MONTH) return [];
  const books = new Map<string, Record<string, number>>();
  for (const bbl of bbls) {
    if (s.holdings[bbl] || ownerOf(s, bbl)) continue;
    const h = holderOf(s, parcels, bbl);
    if (!h || h.kind !== "institution") continue;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    const v = s.streetDeedValue?.[bbl] ?? assetValue(rec, s.econ, gradeOf(s, rec));
    if (!(v > 0)) continue;
    const b = books.get(h.id) ?? {};
    b[bbl] = Math.round(v);
    books.set(h.id, b);
  }
  const eq = eqIndex(s.econ);
  const A = (s.holderAlloc ??= {});
  const out: { bbl: string; holder: string }[] = [];
  for (const id of Object.keys(A)) if (!books.has(id)) delete A[id];
  for (const [id, deeds] of books) {
    const re = Object.values(deeds).reduce((a, x) => a + x, 0);
    const prev = A[id];
    let other: number;
    if (!prev) other = re * (1 - RE_ALLOC) / RE_ALLOC;
    else {
      let sold = 0, bought = 0;
      for (const k in prev.book) if (!(k in deeds)) sold += prev.book[k];
      for (const k in deeds) if (!(k in prev.book)) bought += deeds[k];
      other = Math.max(0, prev.other * eq / prev.eq + sold - bought);
    }
    A[id] = { eq, other: Math.round(other), book: deeds };
    if (!(re / (re + other) > RE_ALLOC + ALLOC_RANGE)) continue;
    let excess = re - RE_ALLOC * (re + other);
    const left = Object.entries(deeds)
      .filter(([bbl]) => !s.listings.some((l) => l.bbl === bbl))
      .sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
    while (excess > 0 && left.length) {
      const i = left.findIndex(([, v]) => v >= excess);
      const [bbl, v] = left.splice(i >= 0 ? i : left.length - 1, 1)[0];
      out.push({ bbl, holder: id });
      excess -= v;
    }
  }
  return out;
}
