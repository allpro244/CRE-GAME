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
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { buyQuote } from "@/iface/gen/actions";
import { onIncome } from "@/iface/gen/debt";
import { PRODUCTS } from "@/shared/debt";
import { resolveRec, inPlace } from "@/iface/gen/value";
import { spendable } from "@/iface/gen/credit";
import { usd } from "@/ui/format";

export interface CashToClose {
  /** price + closing − deposits, no loan */
  cash: number;
  /** the least equity any open acquisition loan needs; null when none will lend */
  loan: number | null;
  /** that lender and product */
  lender: string | null;
  label: string | null;
  /** is that least-equity loan bridge money (short, floating, a balloon)? */
  bridge: boolean;
  /**
   * THE CHEQUE THE CLOSE BUTTON ASKS FOR (playtest M1, 2026-12-12): the equity
   * with the product the commit pane opens on (pickBuyProduct), which is the
   * cheapest money, not the most. The bar used to quote only `loan`, the
   * smallest cheque any desk writes (often a 3-year bridge at 89% LTV), and the
   * button then asked for nearly twice that. Null when no lender quotes or the
   * default is all cash.
   */
  usual: number | null;
  usualLender: string | null;
  usualLabel: string | null;
}

/**
 * THE PRODUCT THE BUY FILE'S COMMIT PANE OPENS ON. One rule, read by the
 * pane, the cash-to-close bar and Market's Within reach, so the three cannot
 * disagree: the cheapest all-in quote that will lend; all cash when every
 * quote is negative leverage and the purse covers the price.
 */
export function pickBuyProduct(game: GameState, parcels: ParcelTable, bbl: string, price: number): string {
  const rec = resolveRec(parcels, game, bbl);
  const land = !rec || rec.class === "land" || !(rec.bldgArea > 0);
  const live = PRODUCTS.filter((p) => !p.mezz && (land ? !onIncome(p) : onIncome(p)))
    .map((p) => ({ p, q: buyQuote(game, parcels, bbl, price, p.id, 1) }))
    .filter((x) => x.q.principal > 0)
    .sort((a, b) => a.q.allInPct - b.q.allInPct);
  if (!live.length) return "cash";
  const ip = rec ? inPlace(rec, game, bbl, price) : null;
  const goingInPct = price > 0 ? ((ip?.noi ?? 0) / price) * 100 : 0;
  const allNegLev = goingInPct > 0 && live[0].q.allInPct > goingInPct;
  const canCash = spendable(game, parcels).total >= Math.round(price * 1.02);
  return allNegLev && canCash ? "cash" : live[0].p.id;
}

export function cashToClose(game: GameState, parcels: ParcelTable, bbl: string, price: number): CashToClose {
  const cash = buyQuote(game, parcels, bbl, price, "cash").equity;
  const rec = resolveRec(parcels, game, bbl);
  const land = !rec || rec.class === "land" || !(rec.bldgArea > 0);
  let best: CashToClose = { cash, loan: null, lender: null, label: null, bridge: false, usual: null, usualLender: null, usualLabel: null };
  for (const p of PRODUCTS) {
    if (p.mezz || (land ? onIncome(p) : !onIncome(p))) continue;
    const q = buyQuote(game, parcels, bbl, price, p.id, 1);
    if (!(q.principal > 0)) continue;
    if (best.loan === null || q.equity < best.loan) best = { ...best, loan: q.equity, lender: p.lender, label: p.label, bridge: !!p.bridge };
  }
  const id = pickBuyProduct(game, parcels, bbl, price);
  const up = id === "cash" ? null : PRODUCTS.find((p) => p.id === id) ?? null;
  if (up) best = { ...best, usual: buyQuote(game, parcels, bbl, price, up.id, 1).equity, usualLender: up.lender, usualLabel: up.label };
  return best;
}

export interface CloseShort extends CashToClose {
  /** the least cash the close needs: the best loan's equity, or all cash when no lender quotes */
  need: number;
  /** cash plus undrawn line today (credit.ts spendable) */
  purse: number;
  /** how far the purse falls short of `need`; 0 when it can close */
  short: number;
}

/**
 * CAN YOU CLOSE AT THIS PRICE, asked before the price is agreed (playtest O7).
 * The engine takes an offer once the deposit can be paid (acquire.ts), so a
 * player could agree a price the Commit tab then cannot close, and walking
 * away forfeits the deposit. Same quotes as the buy file's cash-to-close bar
 * (cashToClose) against the same purse the desks read (spendable).
 */
export function closeShort(game: GameState, parcels: ParcelTable, bbl: string, price: number): CloseShort {
  const c = cashToClose(game, parcels, bbl, price);
  const need = Math.max(0, Math.min(c.cash, c.loan ?? c.cash));
  const purse = spendable(game, parcels).total;
  return { ...c, need, purse, short: Math.max(0, need - purse) };
}

/** The one sentence both buy desks print when `closeShort` finds a shortfall. */
export function closeShortLine(c: CloseShort, price: number): string {
  const how = c.loan !== null ? `${usd(c.need)} equity with ${c.label ?? c.lender}` : `${usd(c.need)} all cash; no lender quotes`;
  return `To close at ${usd(price)} you would need ${usd(c.short)} more cash than you have (${how}; you have ${usd(c.purse)} in cash and line). The deposit is forfeit if you walk away.`;
}
