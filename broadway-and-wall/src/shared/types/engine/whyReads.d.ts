import type { BuiltClass, GameState } from "./types";
/**
 * A CLASS'S AVAILABILITY this month (once a month, made when first cited): the
 * rate against a year ago, the package the leases give away, the months of
 * supply, what was delivered since it was last written, and
 * the town's month — the jobs that fill space or empty it.
 */
export declare function whyVacancy(s: GameState, k: BuiltClass): number;
/** Once a month, after the month has settled: write what moved past its step. */
export declare function noteReads(s: GameState): void;
