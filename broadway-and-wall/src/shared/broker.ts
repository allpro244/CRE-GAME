// Moved from src/engine/broker.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.

/** Closings through one shop before the first looks start. Aligned with the
 * #33 seller-relationship work, where one closing (relOf.deals > 0) opens the
 * private pools — a listing shown to nobody else is a bigger favour, so it
 * costs three. */
export const EARLY_FEES = 3;

/** How long a first look stays yours alone, in months. */
export const EARLY_WINDOW_M = 2;
