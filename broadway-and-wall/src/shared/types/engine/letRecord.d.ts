import type { GameState, Rival } from "./types";
type Sums = [number, number, number];
/** A firm's leasing record: the month last decayed to, and per measure [n, Σx, Σx²]. */
export interface LetRecord {
    m: number;
    ms?: Sums;
    rent?: Sums;
    fl?: Sums;
}
type Measure = "ms" | "rent" | "fl";
/** One letting's measure, on the firm's record. */
export declare function noteLet(s: GameState, r: Rival, what: Measure, x: number): void;
/** ONCE A QUARTER: every living firm's leasing edge, from its record against everyone's. */
export declare function tickLetEdges(s: GameState): void;
export {};
