// Moved from src/engine/save.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.

/**
 * THE REGION MAP IS GONE (owner, 2026-12-08: "REGION GENERATOR NEEDS TO BE
 * TAKEN OUT OF THE GAME"). A campaign saved on it names island "region"; it is
 * refused, in these words, before anything else reads it — its farms, plats
 * and houses are state no part of this build knows how to run.
 */
export const REGION_SAVE_REFUSAL = "This save is on the region map, which has been removed from the game.";
