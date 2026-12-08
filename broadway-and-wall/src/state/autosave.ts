// HOW OFTEN THE AUTOSAVE WRITES UNDER A RUNNING CLOCK — the page's policy,
// not the simulation's: nothing here touches the campaign. Pure and import-
// free so test/save-resume.mjs can run it as it is.

/**
 * [K] The share of play time the autosave may hold the page while the clock
 * runs: 5%, a twentieth of the time between months. A judgement about what a
 * player notices, not a fact about the world.
 */
export const AUTOSAVE_SHARE = 0.05;
/** The cadence's worst case: once a game year, the cadence before it was measured (store.ts, 2026-12-02). */
export const AUTOSAVE_MAX_MONTHS = 12;

/**
 * HOW MANY GAME MONTHS APART THE AUTOSAVE FALLS: the fewest whole months over
 * which the last write's synchronous cost `writeMs` (saveGame's SaveCost.syncMs)
 * is at most AUTOSAVE_SHARE of the wall time those months took (`msPerMonth`
 * each) — ceil(W / (share · M)), between one month and a year. Both are
 * measured live, in the player's browser, on their campaign (store.ts
 * persist). Until a write has been timed it writes every month.
 */
export function autosaveEvery(writeMs: number | null, msPerMonth: number | null): number {
  if (writeMs === null || msPerMonth === null || !(msPerMonth > 0)) return 1;
  return Math.max(1, Math.min(AUTOSAVE_MAX_MONTHS, Math.ceil(writeMs / (AUTOSAVE_SHARE * msPerMonth))));
}
