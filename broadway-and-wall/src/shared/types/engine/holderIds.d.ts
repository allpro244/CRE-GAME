import type { ParcelTable } from "@/data/types";
import type { GameState } from "./types";
/** Mutates `s`. Idempotent: a state already on the current scheme (every new game) is left as it is. */
export declare function migrateHolderIds(s: GameState, parcels: ParcelTable): void;
