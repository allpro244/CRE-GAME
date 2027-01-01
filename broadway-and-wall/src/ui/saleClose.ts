// WHAT A CLOSING PAYS EACH OWNER, one answer for every screen that sells (FUND_SYSTEM_PLAN.md step 5). A fund's
// building pays the fund and leaves you only your part of the tax, so your side alone read "you pay in $1,441" on a
// $2.63M sale.
import type { GameState, Holding } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { saleClosesIntoExchange, saleProceedsToSeller, sellerCashAtClose } from "@/iface/gen/actions";
import { fundName, fundPart } from "@/ui/kit/Owner";
import { usd } from "@/ui/format";

/** Months to buy a replacement after a closing (tables.rs EXCHANGE_WINDOW_M). */
export const EXCHANGE_WINDOW_M = 6;

/** The firm behind an offer has gone out of business, so the sale cannot close (engine-rs month/sales.rs street_buyer_of).
 *  A private owner does not (its offer goes by "holder:", month/privatebuyers.rs). A package's bid is checked where the package
 *  is sold. */
export function buyerFailed(game: Pick<GameState, "rivals">, offer: { firmId?: string; from?: string; pkg?: boolean }): boolean {
  if (offer.pkg || offer.firmId?.startsWith("holder:")) return false;
  return !(game.rivals ?? []).some((r) => r.failedM === undefined && (offer.firmId ? r.id === offer.firmId : r.name === offer.from));
}

/** How long a buyer needs to pay once you accept (engine-rs month/closing.rs closing_months): "closes in 3 mo". */
export const closesIn = (b: { closeM?: number }): string => (b.closeM === undefined ? "" : `closes in ${b.closeM} mo`);
/** A sale you signed that could not close on its date, and why (sales.rs apply_sale_instructions); it has one more month. */
export const closingFailed = (offer: { contract?: boolean; held?: boolean }): boolean => !!offer.contract && !!offer.held;
export function closingFailedWhy(offer: { heldWhy?: string }): string {
  const w = offer.heldWhy ?? "It did not close on its date.";
  return w[0].toUpperCase() + w.slice(1);
}

/** `tax` is your tax on the gain at this price, counted in `you` unless a 1031 exchange defers it. */
export interface Closing { you: number; fund: number; share: number; name: string; tax?: number; deferred?: boolean }

export function closing(game: GameState, parcels: ParcelTable, h: Holding, price: number): Closing {
  const share = fundPart(game, h), you = sellerCashAtClose(game, parcels, h, price);
  const p = saleProceedsToSeller(game, parcels, h, price), tax = p.tax, deferred = saleClosesIntoExchange(game, h, tax);
  if (!(share > 0)) return { you, fund: 0, share: 0, name: "", tax, deferred };
  return { you, fund: share >= 1 ? p.toSeller : Math.round(p.toSeller * share), share, name: fundName(game), tax, deferred };
}
/** The tax in an offer, beside what it nets: "estimated tax $310K", or that a 1031 exchange defers it; none at a loss. */
export const taxWords = (c: Closing): string => (!((c.tax ?? 0) >= 1) ? "no tax due" : `estimated tax ${usd(c.tax!)}${c.deferred ? ", deferred by a 1031 exchange" : ""}`);
const side = (who: string, v: number) => `${who} ${v < 0 ? (who === "you" ? "pay" : "pays") : who === "you" ? "get" : "gets"} ${usd(Math.abs(v))}`;
/** "Fund I gets $1.24M, you pay $1,441"; with no fund in it, `alone` says your side. */
export const closingWords = (c: Closing, alone: (net: number) => string): string =>
  c.share > 0 ? `${side(c.name, c.fund)}${Math.abs(c.you) >= 1 ? `, ${side("you", c.you)}` : ""}` : alone(c.you);
/** With no fund in it: what a sale puts in your account, or what it asks you to pay in. */
export const cashWords = (net: number): string => (net < 0 ? `you owe ${usd(-net)}` : `net ${usd(net)}`);
