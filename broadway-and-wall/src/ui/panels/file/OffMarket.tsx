import { useStore } from "@/state/store";
import type { GameState } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { usd } from "@/ui/format";

/** The signed sale that stops everything else on a building, in the engine's words (month/sales.rs under_contract), or null. */
export function signedSale(game: GameState, bbl: string): string | null {
  const o = game.holdings[bbl]?.sale?.offer;
  return o?.contract ? `Under contract to ${o.from ?? "a buyer"} at ${usd(o.price)}, closing ${monthLabel(o.expiresM)}.` : null;
}

/** What building, clearing or joining does to a building that is for sale (actions/portfolio.rs off_market), or null where it is not. */
function leavesMarket(game: GameState, bbl: string): string | null {
  const sale = game.holdings[bbl]?.sale, bids = sale?.bids?.filter((b) => !b.dropped).length ?? 0;
  if (sale?.unsolicited) return `Turns down the offer from ${sale.offer?.from ?? "the buyer"}.`;
  if (sale) return `Takes it off the market${bids ? `, loses ${bids} bid${bids === 1 ? "" : "s"}` : sale.offer ? ", loses the offer" : ""}.`;
  const pkg = game.portfolioSale;
  if (pkg?.unsolicited && pkg.bbls.includes(bbl)) return `Declines the bid from ${pkg.bids[0]?.name ?? "a buyer"} for ${pkg.bbls.length} buildings.`;
  return pkg?.bbls.includes(bbl) ? `Takes it out of the package for sale${pkg.bids.length ? ", loses the bids on it" : ""}.` : null;
}

/** Said beside the button, before the click. */
export function OffMarket({ bbls, className = "pf-fx-note" }: { bbls: string[]; className?: string }) {
  const game = useStore((s) => s.game);
  const parcels = useStore((s) => s.parcels);
  const said = game ? bbls.flatMap((b) => { const w = signedSale(game, b) ?? leavesMarket(game, b); return w ? [bbls.length > 1 ? `${parcels?.[b]?.address ?? b}: ${w}` : w] : []; }) : [];
  return said.length ? <div className={className}>{said.join(" ")}</div> : null;
}
