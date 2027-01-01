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
import { locDrawFor, spendable } from "@/iface/gen/credit";
import { fundSplitOf } from "@/iface/gen/fund";
import { closingCosts } from "@/iface/gen/sim";
import { depositAt } from "@/ui/panels/purchaseTerms";
import { fundLoanRoom, loanWithin } from "@/ui/fundLoans";
import { usd } from "@/ui/format";

/** A loan of less than this share of the price is no way to buy it: the lender list folds it away, and no page offers it as the cheap one. */
export const SMALL_LOAN = 0.1;

export interface CashToClose {
  /** price + closing − deposits, no loan */
  cash: number;
  /** the least equity any open acquisition loan needs; null when none will lend */
  loan: number | null;
  /** the same, bridge loans left out */
  bankLoan: number | null;
  /** that lender and product */
  lender: string | null;
  label: string | null;
  /** its product, for the terms and the payment beside the cheque */
  loanId: string | null;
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
  usualId: string | null;
  /** the lowest all-in rate on a loan worth having (SMALL_LOAN), whether or not you can close with it */
  cheapId: string | null;
  /** how many loans worth having are on offer */
  offers: number;
}

/**
 * THE PRODUCT THE BUY FILE'S COMMIT PANE OPENS ON. One rule, read by the
 * pane, the cash-to-close bar and Market's Within reach, so the three cannot
 * disagree: the cheapest all-in quote your own cash can close with, else the
 * cheapest cash and credit can, else the one that asks least; all cash when
 * every quote is negative leverage and your own cash covers the price.
 */
export function pickBuyProduct(game: GameState, parcels: ParcelTable, bbl: string, price: number): string {
  return purchaseQuotes(game, parcels, bbl, price).usual?.p.id ?? "cash";
}

/** A year's interest on the part of your cheque the credit line pays: borrowed like the loan, so it comes off the cash flow. On a
 * deal shared with the fund it is yours and not the deal's, so none is counted there. */
export function lineInterestYr(game: GameState, parcels: ParcelTable, due: number, split = 0): number {
  if (split > 0 || !(due > 0)) return 0;
  const d = locDrawFor(game, parcels, due);
  return Math.round((d.draw * d.rate) / 100);
}

/** Why the pane opened on a loan that is not the cheapest, and what the cheapest asks. Null when it opened on the cheapest, or on all cash. */
export function whyThisLoan(game: GameState, parcels: ParcelTable, bbl: string, price: number): string | null {
  const { usual, why, cheap, noneReal } = purchaseQuotes(game, parcels, bbl, price);
  if (usual && noneReal) return `No lender offers over ${SMALL_LOAN * 100}% of this price, so nearly all of it is cash.`;
  // (with the fund paying, whose money ran short is on the table of who pays)
  if (fundSplitOf(game, parcels, bbl, price) > 0 || !usual || !cheap || usual.p.id === cheap.p.id || !(usual.q.allInPct > cheap.q.allInPct)) return null;
  const own = why === "cash" ? "Cheapest loan your cash alone can close" : why === "line" ? "Cheapest loan your cash and credit line can close" : "Selected for the least cash";
  return `${own}. ${cheap.p.lender} is ${cheap.q.allInPct.toFixed(2)}% all-in, ${usd(cheap.q.equity - usual.q.equity)} more to close.`;
}

// The minimum cheque and the default product use the same lender responses.
// Keep product order for ties on both equity and all-in rate.
function purchaseQuotes(game: GameState, parcels: ParcelTable, bbl: string, price: number) {
  const rec = resolveRec(parcels, game, bbl);
  const land = !rec || rec.class === "land" || !(rec.bldgArea > 0);
  type Quote = { p: typeof PRODUCTS[number]; q: ReturnType<typeof buyQuote> };
  const quotes: Quote[] = [];
  // (what the lenders offer, before the fund's own limit cuts it)
  let most = 0;
  const room = fundLoanRoom(game, parcels, bbl, price);
  for (const p of PRODUCTS) {
    if (p.mezz || (land ? onIncome(p) : !onIncome(p))) continue;
    let q = buyQuote(game, parcels, bbl, price, p.id, 1);
    most = Math.max(most, q.principal);
    // (the contract page opens on no more than the fund's limit leaves: the cash it asks for is that loan's)
    if (q.principal > room) q = buyQuote(game, parcels, bbl, price, p.id, loanWithin(q.principal, room));
    if (!(q.principal > 0)) continue;
    quotes.push({ p, q });
  }
  const least = (list: Quote[], of: (x: Quote) => number) => list.reduce<Quote | null>((a, x) => (!a || of(x) < of(a) ? x : a), null);
  const best = least(quotes, (x) => x.q.equity);
  // A LOAN YOU CANNOT CLOSE WITH IS NO DEFAULT: the cheapest rate can be on a loan of 19% of the price, and the page then
  // opened $727K short with a lender two rows down who would have closed it
  const split = fundSplitOf(game, parcels, bbl, price), fund = Math.max(0, game.fund?.cash ?? 0) + Math.max(0, game.fund?.uncalled ?? 0);
  // a deposit already paid has left the cash and is credited at the closing
  const t = game.talks?.[bbl], paid = t?.agreed && t.agreedPrice === price ? t.deposit ?? 0 : 0, fundPaid = paid > 0 ? t?.fundDeposit ?? 0 : 0;
  // A LOAN OF A TENTH OF THE PRICE OR LESS IS NO WAY TO BUY IT while a lender offers more: the page opened on one of 4%, the cheapest
  // rate your cash could close with, and Close asked for nearly the whole price
  const real = quotes.filter((x) => x.q.principal > SMALL_LOAN * price), pool = real.length ? real : quotes;
  const under = (cash: number) => least(pool.filter((x) => x.q.equity * (1 - split) - (paid - fundPaid) <= cash && x.q.equity * split - fundPaid <= fund), (x) => x.q.allInPct);
  const own = under(game.cash), withLine = own ? null : under(spendable(game, parcels).total);
  let usual = own ?? withLine ?? best;
  const why: "cash" | "line" | "least" = own ? "cash" : withLine ? "line" : "least";
  const cheap = least(real, (x) => x.q.allInPct);
  if (usual) {
    const ip = rec ? inPlace(rec, game, bbl, price) : null;
    const goingInPct = price > 0 ? ((ip?.noi ?? 0) / price) * 100 : 0;
    const allNegLev = goingInPct > 0 && least(quotes, (x) => x.q.allInPct)!.q.allInPct > goingInPct;
    // (not on the credit line: it costs more than the loans turned down)
    if (allNegLev && (split > 0 ? spendable(game, parcels).total : game.cash) >= price + closingCosts(game, price, 1)) usual = null;
  }
  const bank = least(quotes.filter((x) => !x.p.bridge), (x) => x.q.equity);
  return { best, bank, usual, why, cheap, offers: real.length, noneReal: most <= SMALL_LOAN * price };
}

export function cashToClose(game: GameState, parcels: ParcelTable, bbl: string, price: number): CashToClose {
  const cash = buyQuote(game, parcels, bbl, price, "cash").equity;
  const { best, bank, usual, cheap, offers } = purchaseQuotes(game, parcels, bbl, price);
  return {
    cheapId: cheap?.p.id ?? null, offers,
    cash, loan: best?.q.equity ?? null, bankLoan: bank?.q.equity ?? null, lender: best?.p.lender ?? null, label: best?.p.label ?? null, loanId: best?.p.id ?? null,
    bridge: !!best?.p.bridge, usual: usual?.q.equity ?? null,
    usualLender: usual?.p.lender ?? null, usualLabel: usual?.p.label ?? null, usualId: usual?.p.id ?? null,
  };
}

export interface CloseShort extends CashToClose {
  /** the least cash the close needs: the best loan's equity, or all cash when no lender quotes */
  need: number;
  /** cash plus undrawn line today (credit.ts spendable) */
  purse: number;
  /** how far the purse falls short of `need`; 0 when it can close */
  short: number;
  /** how far your cash is under zero: raised first, before a dollar of it can close anything */
  below: number;
  /** how far the fund falls short of its own part */
  fundShort: number;
}

/** The deposit at this price that is yours to pay: the fund pays its share of a deal it is buying (tapetalk.rs). */
export function yourDeposit(game: GameState, parcels: ParcelTable, bbl: string, price: number): number {
  const dep = depositAt(price), part = Math.round(dep * fundSplitOf(game, parcels, bbl, price));
  return part > 0 && Math.max(0, game.fund!.cash) + Math.max(0, game.fund!.uncalled) >= part ? dep - part : dep;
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
  // each side pays its own part: the fund's is short only of the fund's money, yours only of yours
  const whole = Math.max(0, Math.min(c.cash, c.loan ?? c.cash)), split = fundSplitOf(game, parcels, bbl, price);
  const need = split >= 1 ? 0 : whole - Math.round(whole * split), fund = whole - need;
  const purse = spendable(game, parcels).total;
  const below = Math.max(0, -game.cash);
  const fundShort = fund > 0 ? Math.max(0, fund - Math.max(0, game.fund!.cash) - Math.max(0, game.fund!.uncalled)) : 0;
  return { ...c, need, purse, below, fundShort, short: fundShort + (need > purse ? need - purse + below : 0) };
}

/** The one sentence both buy desks print when `closeShort` finds a shortfall. */
export function closeShortLine(c: CloseShort, price: number): string {
  if (c.fundShort > 0) return `The fund is ${usd(c.fundShort)} short at ${usd(price)}.`;
  const how = `${usd(c.need)} ${c.loan !== null ? `equity with ${c.lender ?? c.label}` : "all cash, no lender"}`;
  return `${usd(c.short)} short at ${usd(price)}. Need ${how}. ${c.below > 0 ? `Cash is overdrawn ${usd(c.below)}, available credit ${usd(c.purse)}` : `Available ${usd(c.purse)}`}. Failing to close forfeits the deposit.`;
}
