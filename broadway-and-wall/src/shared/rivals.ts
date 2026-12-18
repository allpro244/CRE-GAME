// Moved from src/engine/rivals.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.

// HOW LONG A FIRST FUND TAKES TO RAISE, and that is ALL it is.
//
// Twelve to eighteen months from "there is money to be made in this town" to a
// first close is what a first-time sponsor actually experiences: the meetings,
// the consultant, the legal, the first anchor. That is a fact about
// fundraising, and it belongs in a monthly hazard as a DENOMINATOR OF ONE — if
// the conditions for raising a fund hold every month, a fund arrives about
// every fourteen months.
//
// It used to be doing a second job, and the second job was a fake. The hazard
// read `spread / marketAppetite / RAISE_M`, in which the numerator is a number
// of PERCENTAGE POINTS: a spread of 1.2pp and an appetite of 1.2 produced "1.0
// units of opportunity", and dividing points by months to get a probability is
// a scale choice wearing a fact's label. RAISE_M was the only thing setting how
// big the answer was, and nothing in the expression could ever say no.
//
// Everything above the divide is a probability now. See maybeNewFirm.
//
// [S~] Preqin Real Estate Spotlight, August 2015 (via Hedgeweek, 12 Aug 2015):
// the average closed-end real estate fund took 14.2 months to reach a final
// close in 2010, rising to 19.5 months in 2014 and 19.8 in 2015 to date; the
// top ten managers since 2013, 14.7 months. Fourteen sits at the fast end.
export const RAISE_M = 14;

/** Where `cash` would rank among the opening firms (competitorOpeningTable's rankBy): one more than the firms over it. */
export function openingRank(rankBy: number[], cash: number): number {
  return rankBy.filter((v) => v > cash).length + 1;
}
