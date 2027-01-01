// WHEN A DEFAULT COMES TO A HEAD, in one place: every page and Open items show the engine's own date (engine-rs
// month/playerworkout.rs comes_to_a_head). Open items had "due this month" while the Debt page said Jun 2010.
import type { GameState, Workout } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { workoutHead } from "@/iface/gen/workout";

export interface WhenDue { m: number | null; pays: boolean; monthly: number }
/** The auction, the end of an extension, or the first month the lender can file (null: it waits while you make the payments). */
export function whenDue(game: GameState, w: Workout): WhenDue {
  return workoutHead(game, w.bbl) ?? { m: w.stage === "foreclosure" ? w.saleM ?? w.decideM : w.decideM, pays: false, monthly: 0 };
}
/** A covenant file whose loan passes its tests: nothing to pay, and the lender closes it after two straight quarters. */
export const passesNow = (w: Workout): boolean => w.cause === "covenant" && w.cure <= 0;
/** ", moved from Jul 2009": a later auction in the place of one that was called off. */
export const movedFrom = (w: Workout): string => (w.stage === "foreclosure" && w.wasSaleM !== undefined && w.wasSaleM !== w.saleM ? `, moved from ${monthLabel(w.wasSaleM)}` : "");
/** What a default file is called on every page: a loan past its date or one that failed its tests is still being paid. */
export const fileWord = (w: Workout): string => w.stage === "foreclosure" || w.missedMs > 0 || w.cause === "arrears" ? "In default"
  : w.cause === "balloon" ? "Past due date, unpaid" : "Covenant default";
/** What the file says and its date, for a table's cell. */
export function dueWords(game: GameState, w: Workout): string {
  const { m, pays } = whenDue(game, w);
  return w.stage === "foreclosure" ? `Foreclosure filed. Auction ${monthLabel(m!)}${movedFrom(w)}`
    : w.stage === "forbearance" ? `Loan extended to ${monthLabel(m!)}`
    : m === null ? `${fileWord(w)}. No foreclosure while payments are made`
    : `${fileWord(w)}. Lender can file ${pays ? "in" : "from"} ${monthLabel(m)}${pays ? ", sooner if a payment is missed" : ""}`;
}
