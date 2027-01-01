import type { GameState, Holding } from "@/shared/engineTypes";
/**
 * WHEN A LIST OF BIDS COMES BACK after "Decide later": a new bidder, a best price above any you put off, or the best bid's
 * last month, once. Not when a price falls, a bidder leaves or a month passes. Kept as text in the store's cardSeen:
 * `<listing>|<best price>|<bidders>`, with `|last` when the best bid was in its last month.
 */
export function bidsSeenKey(listing: string, bids: { name: string; price: number; expiresM?: number }[], month: number): string {
  const top = bids.reduce((a, b) => (b.price > a.price ? b : a));
  const last = top.expiresM !== undefined && top.expiresM <= month;
  return [listing, top.price, bids.map((b) => b.name).sort().join("~"), ...(last ? ["last"] : [])].join("|");
}
export function bidsPutOff(key: string, seen: string[]): boolean {
  const [listing, price, names, last] = key.split("|");
  const mine = seen.filter((k) => k.startsWith(`${listing}|`)).map((k) => k.split("|"));
  if (!mine.length || last && !mine.some((k) => k[3])) return false;
  const told = new Set(mine.flatMap((k) => k[2].split("~")));
  return Number(price) <= Math.max(...mine.map((k) => Number(k[1]))) && names.split("~").every((n) => told.has(n));
}
type Sale = NonNullable<Holding["sale"]>;
/** An offer your broker still has: further under your asking price than your standing order shows you (engine: standingorders.rs broker_has, the same rule). */
export function brokerHas(g: GameState, sale: Sale, price: number): boolean {
  const w = g.standing?.counterWithin;
  return w !== undefined && !sale.unsolicited && price < Math.round(sale.ask * (1 - w));
}
type Package = NonNullable<GameState["portfolioSale"]>;
/** A bid on your package that your broker still has, by the same order (engine: standingorders.rs broker_has_package, the same rule). */
export function brokerHasPackage(g: GameState, ps: Package, b: Package["bids"][number]): boolean {
  const w = g.standing?.counterWithin;
  return w !== undefined && !ps.unsolicited && b.signedM === undefined && !b.held && b.price < Math.round(ps.ask * (1 - w));
}
/** The bids on your package that are yours to answer. */
export const packageBidsForYou = (g: GameState) => (g.portfolioSale?.bids ?? []).filter((b) => b.signedM === undefined && !brokerHasPackage(g, g.portfolioSale!, b));
/** The bids on a building that are yours to answer. */
export const bidsForYou = (g: GameState, sale: Sale | undefined) => (sale?.bids ?? []).filter((b) => !b.dropped && !brokerHas(g, sale!, b.price));
/** The one offer on a building, where it is still with your broker: a quiet listing's or the next in line's, not a contract or a price reopened. */
export const offerWithBroker = (g: GameState, sale: Sale | undefined): boolean =>
  !!sale?.offer && !sale.offer.contract && !sale.offer.held && !sale.offer.retrade && brokerHas(g, sale, sale.offer.price);
