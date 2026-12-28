/**
 * A RUN'S AMBITION, CHOSEN AT THE START. A hundred-year town has no win screen,
 * and "climb the street" is a direction, not a finish line. A goal is a line
 * the player draws for themselves — a target and a deadline — read off
 * quantities the game already keeps (the year marks, net worth, deliveries,
 * the rent roll). Nothing here draws a random number or moves a dollar.
 */
import type { GameState } from "./types";
import type { ParcelTable } from "@/data/types";
export type GoalId = "street" | "nw100" | "builder" | "landlord" | "manager" | "nw500" | "developer" | "firm" | "double" | "block" | "beat" | "space";
export interface GoalDef {
    id: GoalId;
    label: string;
    detail: string;
    years: number;
}
export declare const GOALS: readonly GoalDef[];
export interface Goal {
    id: GoalId;
    setM: number;
    deadlineM: number;
    doneM?: number;
    failedM?: number;
    /** What there was already when the goal was set: deliveries on the record, square feet leased or owned, lots of the block, your net worth. */
    base?: number;
    /** The firm (its id) or the block the goal is about. */
    target?: string;
    /** What it is measured against: the net worth or the space to reach, or the firm's net worth when the goal was picked. */
    aim?: number;
    /** What it is called, where the town named it. */
    label?: string;
    detail?: string;
    /** Given up for another goal, or for none. */
    droppedM?: number;
    /** Where it stood the month it was met or missed. */
    result?: string;
}
export declare function goalDef(id: GoalId): GoalDef;
/** None where the town no longer offers it. */
export declare function newGoal(id: GoalId, month: number, s?: GameState): Goal;
/** Goals a player could take on now: not the current one, and not already met. */
export declare function goalsOpen(s: GameState, parcels?: ParcelTable | null): GoalDef[];
/** Where the run stands against its goal: a 0..1 share of the way from where it was picked, and a line to print. */
export declare function goalProgress(s: GameState, parcels?: ParcelTable | null): {
    share: number;
    text: string;
    /** The pace it needs from here beside the one so far. */
    pace?: string;
    /** It cannot be done, or nobody here has done as much: `pace` says why. */
    out?: boolean;
    /** The lots still to buy, for a block. */
    left?: string[];
} | null;
/** Has the goal just been met, or has its deadline passed? Pure read. */
export declare function goalVerdict(s: GameState, parcels?: ParcelTable | null): "done" | "failed" | null;
