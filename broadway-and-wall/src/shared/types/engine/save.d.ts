import { REGION_SAVE_REFUSAL } from "@/shared/save";
export { REGION_SAVE_REFUSAL };
import type { GameState } from "./types";
/**
 * THE STATE AS A SAVE STORES IT — the one function a named save, the autosave
 * and an exported file all pack through, and the one `test/save-resume.mjs`
 * proves round-trips. `migrateSaveState` is its inverse.
 */
export declare function packSaveState(state: GameState): GameState;
/**
 * THE OLD FIRM'S FIELDS GO (competitor rebuild step 10.26, design §3 phase
 * 2). Runs on every load AFTER migrateFirmMinds has read the old cast. A
 * firm's kind of money is written down first (its mind's, else what its
 * profile or style read as: mindMigrate.ts legacySource, the frozen reading),
 * then the trait sheet, rules, quirks, profile, thesis, feud, style, the
 * backer clock and the old counters are deleted (the player's trait reads
 * went in migrateFirmsOnly, step 10.04). Its old `lessons` become career lines. A take-private
 * record closed before step 10.12a keeps its seller's kind of money in
 * `capital`. Pure and idempotent; SAVE_VERSION does not move (a field strip,
 * like migrateFirmsOnly).
 */
export declare function stripOldFirmFields(state: GameState): void;
export declare const SAVE_VERSION: 40;
/** Pure save-shape migrations, also exported for a fast round-trip harness. */
export declare function migrateSaveState(state: GameState): GameState;
/**
 * PURE CONTINUE PREP — migrate, version-gate, require a rebuildable town.
 * The store and the harness both call this so IndexedDB is not the only path
 * that proves a campaign can be resumed.
 */
export declare function prepareSaveForResume(state: GameState): {
    ok: true;
    state: GameState;
} | {
    ok: false;
    reason: string;
};
export { saveGame, loadGame, listSaves, deleteSave, clearAllSaves, exportSaveText, importSaveText, type SaveMeta, type SaveCost } from "@/state/saves";
