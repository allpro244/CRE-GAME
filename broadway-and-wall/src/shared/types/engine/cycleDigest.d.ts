/**
 * Monthly cycle digest — measured fields only, no invented causality.
 * Pure: takes two snapshots (or one) and reports what moved.
 */
import type { GameState } from "./types";
export type CycleDigest = {
    month: number;
    label: string;
    phase: string;
    rumored: string | null;
    ratePct: number;
    dRateBp: number | null;
    caps: {
        cls: string;
        pct: number;
        dBp: number | null;
    }[];
    vac: {
        cls: string;
        pct: number;
        dPp: number | null;
    }[];
    balloons12: number;
    floatingShare: number;
    underConstruction: number;
};
export declare function cycleDigest(game: GameState, prev?: GameState | null): CycleDigest;
/** Holdings that completed ground-up delivery this month. */
export declare function deliveriesThisMonth(prev: GameState, next: GameState): string[];
/** Rival / city jobs that left the pipeline this month (delivered or cancelled). */
export declare function cityDeliveriesThisMonth(prev: GameState, next: GameState): string[];
