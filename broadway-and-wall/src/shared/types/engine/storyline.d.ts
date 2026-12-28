import { ROLE_LABEL, ARC_LABEL } from "@/shared/storyline";
export { ROLE_LABEL, ARC_LABEL };
import type { ParcelTable } from "@/data/types";
import type { GameState, Rival } from "./types";
export type Role = "trouble" | "nemesis" | "neighbour" | "highFlyer" | "circling" | "upstart";
export type Arc = "raising" | "deploying" | "overreaching" | "strained" | "crisis" | "rescued" | "fireSale" | "foreclosed" | "takenOver" | "steady";
/** Where a firm is in its story, from signals the engine already keeps. */
export declare function arcOf(s: GameState, r: Rival, ltv: number): Arc;
export interface Headliner {
    r: Rival;
    arc: Arc;
    why: string;
    coming: string[];
    /** Its kind of money, from its mind (firmMind.ts). */
    label: string;
    /** The role it was picked for; absent for the giants that fill the strip. */
    role?: Role;
}
/**
 * WHO MATTERS RIGHT NOW. Scores every living firm for each role and fills
 * the roles in order, one firm per role, up to six. Pure; call it on render.
 */
export declare function headliners(s: GameState, parcels: ParcelTable, max?: number, trouble?: boolean): Headliner[];
/**
 * WHAT A FIRM IS, IN A WORD OR THREE: its kind of money (firmMind.ts CAPITAL
 * row), the same record that sets its hurdle, leverage, hold and box. A label
 * cannot drift away from what the firm does, because it is what the firm does.
 */
export declare function labelOf(s: Pick<GameState, "seed" | "month">, r: Rival): string;
/**
 * WHAT'S COMING — read-only foreshadowing (§6.3). Each line is a fact the
 * engine already holds, said before it resolves.
 */
export declare function comingFor(s: GameState, parcels: ParcelTable, r: Rival, ltv: number): string[];
/**
 * THE BEATS BETWEEN TWO MONTHS — what a spectator would want the clock to
 * stop for (§6.4, §7). Only things that happened to a firm: it went under, it
 * fell into crisis, a new firm raised, a tower topped out.
 * Pure: compares the state before and after a month.
 */
export declare function beatsBetween(prev: GameState, next: GameState): string[];
