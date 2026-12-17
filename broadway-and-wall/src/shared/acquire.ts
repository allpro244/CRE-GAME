// Moved from src/engine/acquire.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.

/**
 * EARNEST MONEY, HARD ON SIGNATURE. One and a half per cent, which is what a
 * deposit on a building of this size actually is. Credited at closing; kept by
 * the seller if the clock runs out. [S~: commercial earnest money runs 1-3%
 * of price, going hard after diligence (broker and M&A deal guides).]
 */
export const DEPOSIT_PCT = 0.015;
