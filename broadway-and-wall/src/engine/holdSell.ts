/**
 * HOLD OR SELL, ON ONE PAGE (playtest 3, I4; ui-revamp/PLAYTEST_UI_FIX_PLAN.md
 * 4.4). The sell desk showed what a sale pays and never what keeping is worth,
 * so a player selling a building had nothing to weigh the price against.
 *
 * No new projection: both sides are figures the engine already uses.
 *  - KEEP is the owner's own read (plans.ts ownReadOf, on its own roll,
 *    leasing.ts ownerDisclosure): the income on the leases, let at the
 *    market's pace, at the cap read of a shop of the street's kind. It is the
 *    same read a firm weighing its own deed takes and the one the overview
 *    shows as "your read" (parity: one rulebook). Less the debt as it stands,
 *    it is the equity kept; the tax is deferred, not forgiven, and the costs
 *    of a sale are not paid.
 *  - SELL is what the close puts in the account (actions.ts sellerCashAtClose:
 *    costs, the lender, a kicker, the partner and the tax, as the sale books it).
 * The difference is the decision: the price against the read, less what
 * selling costs. Read-only; no draw, no hash.
 */
import type { GameState, Holding } from "./types";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { ownReadOf, streetReader } from "./plans";
import { ownerDisclosure } from "./leasing";
import { saleProceedsToSeller, saleClosesIntoExchange, sellerCashAtClose } from "./actions";
import { stackPayoff } from "./debt";
import { ownedHoldingValue } from "./value";

export interface HoldVsSell {
  /** Your read of the building kept, $ (ownReadOf on your own roll). */
  keep: number;
  /** The debt it carries today, $ (balance, before any prepayment penalty: you are not paying it off). */
  debt: number;
  /** keep − debt: the equity you keep, before any tax, which keeping defers. */
  keepEquity: number;
  /** The sale price weighed. */
  price: number;
  /** Broker, transfer tax and closing, $. */
  costs: number;
  /** The lender's payoff, prepayment penalty included, $. */
  payoff: number;
  /** Tax due on the gain, $ (0 when the sale rolls into a 1031). */
  tax: number;
  exchange: boolean;
  /** What the close puts in your account, $. */
  sellCash: number;
  /** keepEquity − sellCash, before tax on keeping (positive: keeping is worth more on your read). */
  edge: number;
  /** Someone else owns part of it (a partner, investors, the fund): the sale cash is your share and the kept equity is the whole, so the two are not weighed. */
  shared: boolean;
}

export function holdVsSell(s: GameState, parcels: ParcelTable, rec: ParcelRecord, h: Holding, price: number): HoldVsSell {
  const own = ownerDisclosure(s, rec, h.bbl, undefined, undefined, h);
  // The read is anchored on the value of record, not the price being weighed:
  // the price sizes the view's tax bill (ownReadOf), and an owner that keeps
  // the building pays tax on its assessment, not on a buyer's price, so the
  // keep side must not move as the ask is dragged.
  const ref = ownedHoldingValue(s, parcels, h);
  const keep = ownReadOf(s, streetReader("you", s.firm?.short), rec, h.bbl, ref, undefined, undefined, own);
  const debt = stackPayoff(h, s.month, s.econ).balance;
  const p = saleProceedsToSeller(s, parcels, h, price);
  const exchange = saleClosesIntoExchange(s, h, p.tax);
  const sellCash = sellerCashAtClose(s, parcels, h, price);
  const keepEquity = keep - debt;
  return {
    keep, debt, keepEquity, price,
    costs: price - p.net, payoff: p.loanPayoff + p.breakFee, tax: exchange ? 0 : p.tax, exchange,
    sellCash, edge: keepEquity - sellCash,
    shared: p.partner > 0 || p.investors > 0 || Math.abs(sellCash - (p.toSeller - (exchange ? 0 : p.tax))) > 1,
  };
}
