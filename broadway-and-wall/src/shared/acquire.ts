// Moved from src/engine/acquire.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; the two at the end read what an owner has told you.
import type { Approach, GameState } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import { negId } from "@/shared/negotiation";

/**
 * EARNEST MONEY, HARD ON SIGNATURE. One and a half per cent, which is what a
 * deposit on a building of this size actually is. Credited at closing; kept by
 * the seller if the clock runs out. [S~: commercial earnest money runs 1-3%
 * of price, going hard after diligence (broker and M&A deal guides).]
 */
export const DEPOSIT_PCT = 0.015;

/** The month an owner who said no takes your next call: the day it named, or the month its no lapses (offmarket.rs approach_owner). */
export function reopensM(a: Approach): number {
  if (a.left) return a.endM ?? a.q;   // (you left: it takes your call today)
  // (a no from an old save, whose owner names its price today: stance.rs was_flat_no)
  if (a.refused && a.no && ["partners", "loss", "content"].includes(a.no)) return a.q;
  if (!a.refused || a.coldUntilM === undefined) return a.q + 6;
  return a.no && a.callM !== undefined ? Math.min(a.coldUntilM, a.callM) : a.coldUntilM;
}

/** When to ask again, said beside the owner's own words. An owner who named a later day has said it: two dates in one answer
 *  read as a contradiction, though an earlier call costs nothing (offmarket.rs approach_owner). */
export function askAgain(a: Approach): string {
  const from = reopensM(a);
  return (a.callM ?? 0) > from ? "" : `Ask again from ${monthLabel(from)}.`;
}

/** Your final offer this listing's seller refused: it hears nothing more under its asking price (actions/buy.rs final_refused). */
export function finalRefused(game: GameState, listing: { bbl: string; listedM: number } | undefined): { price: number; m: number } | null {
  const n = listing && game.negs?.[negId(listing.bbl, { k: "player" })];
  if (!n || n.via !== "listing" || n.state !== "walked" || n.openedM < listing.listedM) return null;
  const last = [...n.offers].reverse().find((o) => o.by === "buyer");
  return last?.final ? { price: last.price, m: last.m } : null;
}
