/**
 * WHAT A LOAN ON YOUR BUILDING IS SIZED ON, AND TESTED AGAINST, the day it is quoted. The quote (refiQuotes) carries the
 * lender's appraisal and its sheet's own minimum DSCR; the desk lends on less in the months after a purchase and moves its
 * minimum with the market. Held to the engine by test/loan-basis.mjs.
 */
import { costPaid } from "@/shared/value";
import type { GameState, Holding } from "@/shared/engineTypes";
import { PRODUCTS } from "@/shared/debt";
import { underwritingStandards } from "@/iface/gen/debt";

/** engine-rs balloon.rs REFI_SEASON_M: how long after a purchase a lender counts no more than what you paid. */
export const REFI_SEASON_M = 6;

/** The value this lender sizes its loan on: the lesser of its appraisal and your cost while the purchase is new (balloon.rs collateral_for). Bridge lenders go by the appraisal. */
export function lentOn(game: GameState, h: Holding, q: { id: string }, value: number): number {
  const p = PRODUCTS.find((x) => x.id === q.id);
  const built = h.deliveredM !== undefined && h.deliveredM >= h.boughtM;
  if (!p || p.bridge || p.mezz || p.id === "cordage" || built || !(costPaid(h) > 0) || game.month - h.boughtM >= REFI_SEASON_M) return value;
  return Math.min(value, costPaid(h));
}

/** The DSCR a new loan has to show today: the sheet's, looser or tighter with lending, more on a worn building (quote.rs coverage). */
export function minDscrToday(game: GameState, q: { minDSCR: number }, h: Pick<Holding, "condition"> | undefined): number {
  const st = underwritingStandards(game), worn = h?.condition === "worn" || h?.condition === "obsolete" ? 0.1 : 0;
  return Math.max(1, q.minDSCR * (1 + 0.25 * Math.max(0, -st) - 0.12 * Math.max(0, st)) + worn);
}
