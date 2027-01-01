/**
 * WHAT A LOAN ON YOUR BUILDING IS SIZED ON, AND TESTED AGAINST, the day it is quoted. The quote (refiQuotes) carries the
 * lender's appraisal and its sheet's own minimum DSCR; the desk lends on less in the months after a purchase and moves its
 * minimum with the market. Held to the engine by test/loan-basis.mjs.
 */
import { costPaid } from "@/shared/value";
import type { GameState, Holding } from "@/shared/engineTypes";
import { coverageKept, nextCovenantTestMonth, PRODUCTS } from "@/shared/debt";
import { monthLabel } from "@/shared/types";
import { cover } from "@/ui/format";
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

/** A new loan that opens under its own DSCR covenant: what it reads, and when that is first tested. "" where it opens above it. */
export function opensUnder(game: GameState, q: { id: string; keepsDSCR: number; agreedDSCR?: number; testM?: number; ioM: number }, noiYr: number, dsYr: number, dsIo: number): string {
  if (!(dsYr > 0)) return "";
  const first = nextCovenantTestMonth(game.month, { testM: q.testM, sweep: false, originM: game.month });
  // (a test in the interest only months reads that payment: signing.rs tested_payment_on)
  const d = noiYr / (q.ioM > 0 && first - 1 < game.month + q.ioM ? dsIo : dsYr), min = coverageKept(q, noiYr / dsYr);
  return !(min > 0) || d >= min ? "" : `DSCR ${d < 0 ? "below 0x" : cover(d, "x")} on leases in place, below this loan's min ${min.toFixed(2)}x. First test ${monthLabel(first)}, then cash sweep.`;
}

/** The DSCR a new loan has to show today: the sheet's, looser or tighter with lending (the agency's never looser), more on a worn building (quote.rs coverage). */
export function minDscrToday(game: GameState, q: { id: string; minDSCR: number }, h: Pick<Holding, "condition"> | undefined): number {
  const st = underwritingStandards(game), worn = h?.condition === "worn" || h?.condition === "obsolete" ? 0.1 : 0;
  return Math.max(1, q.minDSCR * (1 + 0.25 * Math.max(0, -st) - 0.12 * (q.id.startsWith("agency") ? 0 : Math.max(0, st))) + worn);
}
/** ... in words. A bridge lender may read it on the income the building will have once let (quote.rs plan_leg). */
export const closingDscrWords = (game: GameState, q: { id: string; minDSCR: number }, h: Pick<Holding, "condition"> | undefined): string =>
  `min ${minDscrToday(game, q, h).toFixed(2)}x${PRODUCTS.find((x) => x.id === q.id)?.bridge ? " on NOI or stabilized NOI" : ""}`;
