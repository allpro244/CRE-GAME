/**
 * ONE PRICE FOR A PACKAGE, TAKEN APART, off the schedule its closing runs (`portfolioSettlement`). The desk, its bids and the
 * card that stops the screen all read it here, so "net to you" is one figure on all of them.
 */
import type { GameState, PortfolioSettlement } from "@/shared/engineTypes";
import { fundName } from "@/ui/kit/Owner";
import { usd } from "@/ui/format";

export const signedUsd = (v: number) => `${v < 0 ? "−" : ""}${usd(Math.abs(v))}`;

export function packageSplit(b: PortfolioSettlement) {
  const costs = b.legs.reduce((n, l) => n + l.price - l.net, 0), gain = b.legs.reduce((n, l) => n + l.gain, 0);
  return {
    gain, costs, owed: b.deposits + b.bills, partners: b.investors, loan: b.loanPayoff + b.kick + b.breakFee + b.release + b.facilityDue,
    // yours goes into a 1031 exchange where there is a gain; on a fund's sale your part is paid from your own cash
    tax: b.tax, deferred: !b.toFund && gain > 0, keeps: b.netToYou,
  };
}
export const packageTaxLine = (b: PortfolioSettlement): string => {
  const s = packageSplit(b);
  return s.tax < 1 ? "No tax due" : b.toFund ? `Your tax ${usd(s.tax)}, paid from your own cash` : s.deferred ? `Tax ${usd(s.tax)}, deferred by a 1031 exchange and due if not replaced in time` : `Tax ${usd(s.tax)}, refunded in January`;
};
/** What a price puts in your hands (or the fund's) at closing, after loans, costs and a tax that is not deferred. */
export const packageNet = (b: PortfolioSettlement): number => { const s = packageSplit(b); return b.toFund || s.deferred ? s.keeps : s.keeps - s.tax; };
export const packageNetWords = (game: GameState, b: PortfolioSettlement): string => {
  const n = packageNet(b), who = b.toFund ? fundName(game) : "you";
  return n < 0 ? `${b.toFund ? `${who} pays` : "You pay"} ${usd(-n)}` : `Net to ${who} ${usd(n)}`;
};
