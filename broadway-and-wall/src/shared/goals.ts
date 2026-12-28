// The run's goal.
import type { GameState } from "@/shared/engineTypes";
import type { Goal } from "@/shared/types/engine/goals";

/** Picked and not yet decided. */
export const isLive = (g: Goal | undefined): g is Goal => !!g && g.doneM === undefined && g.failedM === undefined;

/** The goals met or missed in this run, oldest first. */
export const decidedGoals = (g: Pick<GameState, "goal" | "pastGoals">): Goal[] =>
  [...(g.pastGoals ?? []), ...(g.goal ? [g.goal] : [])].filter((x) => x.doneM !== undefined || x.failedM !== undefined);
