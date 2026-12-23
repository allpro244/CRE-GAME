// Moved from src/engine/actions.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.
import type { GroundReview } from "@/shared/engineTypes";

/**
 * GRANT A GROUND LEASE ON A LOT YOU ARE NOT GOING TO BUILD ON.
 *
 * Land costs 1.2% a year to hold vacant. A ground lease is the real answer:
 * somebody else puts a building on your dirt, you take a coupon with a chosen
 * review structure and no operating risk, and you do not get the site back
 * for a very long time. The trade is income now against every cycle you will
 * sit through unable to build on it — and against the improvement reverting
 * to you at the end, aged.
 */
export const GROUND_REVIEW_LABEL: Record<GroundReview, string> = {
  fixed: "Fixed increases",
  cpi: "CPI increases",
  fmv: "Market resets",
};

/**
 * HOW LONG A GROUND LEASE HAS TO BE.
 *
 * Pads (shops, storage, dealerships) clear from 49 years — still a generation,
 * not a construction loan horizon. Full office / multifamily towers need 75+,
 * which is what leasehold lenders actually underwrite. Shorter paper used to
 * plant a max-FAR tower on $2M of dirt and hand the bones back for free.
 */
export const GROUND_TERM_MIN = 49;

/**
 * Minimum term before a tower-scale lessee program is allowed.
 * [S≠] "What leasehold lenders underwrite" is not 75 years: Freddie Mac's
 * Multifamily Seller/Servicer Guide ch. 30 (§30.2, 2026) asks for the ground
 * lease to run 10 years past maturity on a fully amortising loan, the longer
 * of amortisation + IO or 20 years past maturity on a subordinated one, and
 * 30 years past maturity on an unsubordinated one — 40-60 years on a 10-30
 * year loan. Still to be reconciled; left as a game floor.
 */
export const GROUND_TOWER_TERM_MIN = 75;
