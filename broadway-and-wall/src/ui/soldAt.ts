import type { GameState, Holding } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { saleProceedsToSeller } from "@/iface/gen/actions";
import { closing } from "@/ui/saleClose";
import { multipleSoldAt, returnsSoFar } from "@/ui/deedMarks";

/** The equity multiple a sale at this price would go on the sales record with, before tax; null for a building shared with a fund or a partner, or with no full record of its own cash. */
export function soldAt(game: GameState, parcels: ParcelTable, h: Holding, price: number): { put: number; mult: number } | null {
  if (closing(game, parcels, h, price).share > 0 || (h.jv?.share ?? 0) > 0 || game.syndications?.[h.bbl]) return null;
  const r = returnsSoFar(game, parcels).find((x) => x.bbl === h.bbl);
  if (!r || !(r.equityIn > 0)) return null;
  const p = saleProceedsToSeller(game, parcels, h, price);
  // (the tenants' deposits go to the buyer, and are no loss of yours: they were not counted as money of yours when they came)
  const at = multipleSoldAt(r, p.net - p.loanPayoff - p.kick - p.breakFee - p.release - p.bills);
  // (bought and sold in one month: the ledger has one figure, and the record no multiple)
  return at.put > 0 ? at : null;
}
