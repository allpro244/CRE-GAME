/**
 * ONE PRICE FOR A PACKAGE, TAKEN APART, off the schedule its closing runs (`portfolioSettlement`). The desk, its bids and the
 * card that stops the screen all read it here, so "net to you" is one figure on all of them.
 */
import type { GameState, PortfolioSettlement } from "@/shared/engineTypes";
import { fundName } from "@/ui/kit/Owner";
import { usd } from "@/ui/format";
import { EXCHANGE_WINDOW_M } from "@/ui/saleClose";

export const signedUsd = (v: number) => `${v < 0 ? "−" : ""}${usd(Math.abs(v))}`;

export function packageSplit(b: PortfolioSettlement) {
  const sum = (f: (l: PortfolioSettlement["legs"][number]) => number) => b.legs.reduce((n, l) => n + f(l), 0);
  const costs = sum((l) => l.price - l.net), gain = sum((l) => l.gain);
  return {
    gain, costs, owed: b.deposits + b.bills, investors: b.investors, loan: b.loanPayoff + b.kick + b.breakFee + b.release + b.facilityDue,
    // a building you share: the trust's part, and your own fund's
    partner: sum((l) => l.partner), fund: b.coFund,
    // yours goes into a 1031 exchange where there is a gain; on a fund's sale your part is paid from your own cash
    tax: b.tax, deferred: !b.toFund && gain > 0,
    // before tax: with no gain on the whole the closing takes the tax, and `netToYou` is after it
    keeps: b.netToYou + (!b.toFund && gain <= 0 ? b.tax : 0),
  };
}
export const packageTaxLine = (b: PortfolioSettlement): string => {
  const s = packageSplit(b);
  return s.tax < 1 ? "No tax due" : b.toFund ? `Your tax ${usd(s.tax)}, paid from your own cash` : s.deferred ? `Tax ${usd(s.tax)}, or none if you buy ${usd(b.price)} of property within ${EXCHANGE_WINDOW_M} mo of closing` : `Tax ${usd(s.tax)}, refunded in January`;
};
/** What a price puts in your hands (or the fund's) at closing, after loans, costs and a tax that is not deferred. */
export const packageNet = (b: PortfolioSettlement): number => b.netToYou;
/** What a 1031 exchange asks for, before you sign; null where the sale opens none. In the words of one building's (SaleConfirm.tsx exchangeLine). */
export const packageExchange = (b: PortfolioSettlement): string | null => {
  const s = packageSplit(b);
  return s.deferred && s.tax >= 1 ? `1031 exchange: defers ${usd(s.tax)} of tax if you buy ${usd(b.price)} of property within ${EXCHANGE_WINDOW_M} mo of closing, debt included. Buy less and part is due.` : null;
};
export const packageNetWords = (game: GameState, b: PortfolioSettlement): string => {
  const n = packageNet(b), who = b.toFund ? fundName(game) : "you";
  return n < 0 ? `${b.toFund ? `${who} pays` : "You pay"} ${usd(-n)}` : `Net to ${who} ${usd(n)}`;
};
