// The run's goal, and what a year's review says beside it.
import type { Goal } from "@/shared/types/engine/goals";
import type { YearMark } from "@/shared/types/engine/standing";

/** Picked and not yet decided. */
export const isLive = (g: Goal | undefined): g is Goal => !!g && g.doneM === undefined && g.failedM === undefined;

/** Cash as a share of net worth, both at the last month's close; none where the firm is worth nothing. */
export function cashShare(g: { cash: number; nwHistory: number[] }): number | null {
  const nw = g.nwHistory.at(-1) ?? 0;
  return nw > 0 ? g.cash / nw : null;
}

/** How many years running the firm had closed year `y` at the same place among the firms (0: it moved that year). */
export function yearsAtRank(marks: readonly YearMark[] | undefined, y: number): number {
  const upTo = (marks ?? []).filter((k) => k.y <= y);
  const last = upTo.at(-1);
  if (!last) return 0;
  let from = last.y;
  for (const k of [...upTo].reverse()) { if (k.rank !== last.rank) break; from = k.y; }
  return last.y - from;
}
