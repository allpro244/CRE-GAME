import { derive, nwOf } from "@/ui/derive";
import { markRival } from "@/iface/gen/rivals";
import { rivalEquity } from "@/iface/gen/standing";
import type { ParcelTable } from "@/data/types";
import type { GameState } from "@/shared/engineTypes";

/** Every competitor with today's marks, by net worth, the ones that are gone at the foot: the competitors table's order. Once a state. */
export const markedFirms = (game: GameState, parcels: ParcelTable) => derive(game, "street.marked", () => (game.rivals ?? []).map((r) => ({ r, m: markRival(game, parcels, r) }))
  .sort((a, b) => (a.r.failedM !== undefined ? 1 : 0) - (b.r.failedM !== undefined ? 1 : 0) || rivalEquity(b.m, b.r) - rivalEquity(a.m, a.r)),
[parcels], true);

/** A firm's place today among every firm still trading, yours included: the count the top bar and the table give. */
export function rankNow(game: GameState, parcels: ParcelTable, id: string): { rank: number; of: number } | null {
  const eq = markedFirms(game, parcels).filter(({ r }) => r.failedM === undefined).map(({ r, m }) => ({ id: r.id, v: rivalEquity(m, r) }));
  const own = eq.find((x) => x.id === id)?.v;
  return own === undefined ? null : { rank: 1 + eq.filter((x) => x.v > own).length + (nwOf(game, parcels) > own ? 1 : 0), of: eq.length + 1 };
}
