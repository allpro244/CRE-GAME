// Moved from src/engine/save.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.

/** The save version this game writes and opens. Source: the engine's own save format, `v` in engine-rs/src/creation/mod.rs
 *  (a new game is written with it); creation/load.rs refuses any other. Change all three together. */
export const SAVE_V = 40;
/** Why a save of another version cannot be opened, or null for one of this version. */
export const versionRefusal = (v: unknown): string | null =>
  v === SAVE_V ? null : typeof v === "number" && v > SAVE_V ? "it is from a newer version of the game" : "it is from an older version of the game";

/**
 * THE REGION MAP IS GONE (owner, 2026-12-08: "REGION GENERATOR NEEDS TO BE
 * TAKEN OUT OF THE GAME"). A campaign saved on it names island "region"; it is
 * refused, in these words, before anything else reads it — its farms, plats
 * and houses are state no part of this build knows how to run.
 */
export const REGION_SAVE_REFUSAL = "This save is on the region map, which has been removed from the game.";
