// Moved from src/engine/jv.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.

/**
 * Lack of control and marketability on a minority stake — see the note above.
 * [S~: minority discounts on interests in real-estate holding entities run
 * 10-25% (Marcum and Marks Paneth valuation notes, drawing on the Partnership
 * Profiles re-sale discount survey); 12% is the shallow end.]
 */
export const JV_MINORITY_DISCOUNT = 0.12;

export const JV_SHARES = [0.25, 0.49];
