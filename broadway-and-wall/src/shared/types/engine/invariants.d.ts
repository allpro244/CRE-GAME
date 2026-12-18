import type { ParcelTable } from "@/data/types";
import type { GameState } from "./types";
export interface Violation {
    code: string;
    where: string;
    detail: string;
}
/**
 * Check one state. Returns every violation found, so a broken month reports
 * its whole story rather than the first symptom.
 */
export declare function checkInvariants(s: GameState, parcels: ParcelTable, prev?: GameState): Violation[];
/** Throwing form, for a test that should stop at the first broken month. */
export declare function assertInvariants(s: GameState, parcels: ParcelTable, prev?: GameState): void;
