/**
 * A RUN'S AMBITION, CHOSEN AT THE START. A hundred-year town has no win screen,
 * and "climb the street" is a direction, not a finish line. A goal is a line
 * the player draws for themselves — a target and a deadline — read off
 * quantities the game already keeps (the year marks, net worth, deliveries,
 * the rent roll). Nothing here draws a random number or moves a dollar.
 */
import type { GameState } from "./types";
import type { ParcelTable } from "@/data/types";
export type GoalId = "street" | "nw100" | "builder" | "landlord" | "manager" | "nw500" | "developer" | "firm" | "double" | "block";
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
    /** Deliveries already on the record when the goal was set — a goal set in
     * year twenty counts what is built from then, not what was built before. */
    base?: number;
    /** The firm (its id) or the block the goal is about. */
    target?: string;
    /** The money it is measured against: the net worth to reach, or the firm's when the goal was picked. */
    aim?: number;
    /** What it is called, where the town named it. */
    label?: string;
    detail?: string;
    /** Given up for another goal, or for none. */
    droppedM?: number;
}
export declare function goalDef(id: GoalId): GoalDef;
/** None where the town no longer offers it. */
export declare function newGoal(id: GoalId, month: number, s?: GameState): Goal;
/** Goals a player could take on now: not the current one, and not already met. */
export declare function goalsOpen(s: GameState, parcels?: ParcelTable | null): GoalDef[];
/** Where the run stands against its goal: a 0..1 share and a line to print. */
export declare function goalProgress(s: GameState, parcels?: ParcelTable | null): {
    share: number;
    text: string;
    /** The lots still to buy, for a block. */
    left?: string[];
} | null;
/** Has the goal just been met, or has its deadline passed? Pure read. */
export declare function goalVerdict(s: GameState, parcels?: ParcelTable | null): "done" | "failed" | null;
