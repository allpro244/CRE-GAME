// WHAT THE FUND MAY STILL BORROW ON A DEAL: its loans are held to a share of its buildings' value (engine-rs month/fundlimits.rs).
// The lender list, the cash to close and the refusal at the button all read it here, so they size one loan.
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { fundSplitOf, fundState } from "@/iface/gen/fund";
import { ownedHoldingValue } from "@/iface/gen/value";
import { fundLive, fundPart } from "@/ui/kit/Owner";

/** True when the fund can take a share of a new deal: live and still buying. */
export function splitOffered(game: GameState): boolean {
  return fundLive(game) && game.month <= game.fund!.investEndM;
}

/** The fund's loans and its buildings' value with this one in, and the most the first may be of the second. */
export function fundLoans(game: GameState, parcels: ParcelTable, price: number, split: number) {
  const most = fundState(game)?.limits?.find(([k]) => k === "loans")?.[2];
  if (!most) return null;
  let owed = 0, worth = price * split;
  for (const h of Object.values(game.holdings)) {
    const k = game.developments?.[h.bbl] ? 0 : fundPart(game, h);
    if (k > 0) { owed += k * ((h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0)); worth += k * ownedHoldingValue(game, parcels, h); }
  }
  return { most, owed, worth };
}
/** The largest loan the fund's limit leaves for this deal; no limit on one that is all yours. */
export function fundLoanRoom(game: GameState, parcels: ParcelTable, bbl: string, price: number): number {
  const split = splitOffered(game) ? fundSplitOf(game, parcels, bbl, price) : 0, l = split > 0 ? fundLoans(game, parcels, price, split) : null;
  return l ? Math.max(0, l.most * l.worth - l.owed) / split : Infinity;
}

/** The share of the largest loan a page opens on: all of it, or what `room` leaves, by the slider's own steps. */
export const loanWithin = (full: number, room: number): number => (full > room ? Math.floor((room / full) * 50) / 50 : 1);
