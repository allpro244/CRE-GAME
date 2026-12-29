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
