// The run's goal, and what a year's review says beside it.
import type { Goal } from "@/shared/types/engine/goals";
import type { YearMark } from "@/shared/types/engine/standing";

/** Picked and not yet decided. */
export const isLive = (g: Goal | undefined): g is Goal => !!g && g.doneM === undefined && g.failedM === undefined;

/** How many years running the firm had closed year `y` at the same place among the firms (0: it moved that year). */
export function yearsAtRank(marks: readonly YearMark[] | undefined, y: number): number {
  const upTo = (marks ?? []).filter((k) => k.y <= y);
  const last = upTo.at(-1);
  if (!last) return 0;
  let from = last.y;
  for (const k of [...upTo].reverse()) { if (k.rank !== last.rank) break; from = k.y; }
  return last.y - from;
}
