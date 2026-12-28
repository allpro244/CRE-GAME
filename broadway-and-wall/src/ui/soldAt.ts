import type { GameState, Holding } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { saleProceedsToSeller } from "@/iface/gen/actions";
import { multipleSoldAt, returnSoFar } from "@/ui/deedMarks";

/** Brokers' bills still owed on a fund's building: its sale pays them out of the building's account, and the closing lists none of yours (sale.rs owed_on_deed). */
const fundBills = (game: GameState, h: Holding): number =>
  h.fundOwned && game.fund && !game.fund.settled ? (game.leasingPayables ?? []).reduce((n, x) => n + (x.bbl === h.bbl && !x.accrued ? x.amount : 0), 0) : 0;

/** The equity multiple a sale at this price would go on the sales record with, before tax; whole for a fund's; null for one shared with a partner, or with no full record of its own cash. */
export function soldAt(game: GameState, parcels: ParcelTable, h: Holding, price: number): { put: number; mult: number } | null {
  if ((h.jv?.share ?? 0) > 0 || game.syndications?.[h.bbl]) return null;
  const r = returnSoFar(game, parcels, h);
  if (!r || !(r.equityIn > 0)) return null;
  const p = saleProceedsToSeller(game, parcels, h, price);
  // (the tenants' deposits go to the buyer, and are no loss of yours: they were not counted as money of yours when they came)
  const at = multipleSoldAt(r, p.net - p.loanPayoff - p.kick - p.breakFee - p.release - p.bills - fundBills(game, h));
  // (bought and sold in one month: the ledger has one figure, and the record no multiple)
  return at.put > 0 ? at : null;
}
