/**
 * WHAT A PURCHASE NEEDS FROM YOU, from the lenders' own quotes.
 *
 * The buy file printed "~X at 65% LTV" as a flat 37% of the price: a number
 * no lender had quoted, the same for a trophy tower and a tired walk-up.
 * The engine prices every acquisition loan (`buyQuote`: the lesser of cost
 * or value, the DSCR test, the product's own gates, points and any rate cap
 * in the cheque), so the cash a deal needs is the smallest equity cheque any
 * open product will write, and all cash is price plus closing. Market's
 * "Within reach" filter and the buy file both read this one function.
 */
import type { GameState } from "@/engine/types";
import type { ParcelTable } from "@/data/types";
import { buyQuote } from "@/engine/actions";
import { PRODUCTS, onIncome } from "@/engine/debt";
import { resolveRec } from "@/engine/value";

export interface CashToClose {
  /** price + closing − deposits, no loan */
  cash: number;
  /** the least equity any open acquisition loan needs; null when none will lend */
  loan: number | null;
  /** that lender and product */
  lender: string | null;
  label: string | null;
}

export function cashToClose(game: GameState, parcels: ParcelTable, bbl: string, price: number): CashToClose {
  const cash = buyQuote(game, parcels, bbl, price, "cash").equity;
  const rec = resolveRec(parcels, game, bbl);
  const land = !rec || rec.class === "land" || !(rec.bldgArea > 0);
  let best: CashToClose = { cash, loan: null, lender: null, label: null };
  for (const p of PRODUCTS) {
    if (p.mezz || (land ? onIncome(p) : !onIncome(p))) continue;
    const q = buyQuote(game, parcels, bbl, price, p.id, 1);
    if (!(q.principal > 0)) continue;
    if (best.loan === null || q.equity < best.loan) best = { cash, loan: q.equity, lender: p.lender, label: p.label };
  }
  return best;
}
