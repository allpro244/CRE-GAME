/** A competitor's or a builder's job, as every page says how far along it is. */
import type { GameState } from "@/shared/engineTypes";

type Job = NonNullable<GameState["cityJobs"]>[number];
/**
 * How much of it is built, 0 to 1: the share of its months gone by. A stopped job stands still while the months go on, so it
 * goes by the share of its budget spent, as its site is listed for sale (engine-rs month/orphans.rs half_built_of).
 */
export function jobBuilt(j: Job, month: number): number {
  if (j.orphaned) {
    const spent = j.spent ?? 0;
    return Math.min(0.95, spent / Math.max(1, spent, (j.cost ?? 0) - Math.max(0, j.contingency ?? 0) - Math.max(0, j.letting ?? 0)));
  }
  return Math.min(1, Math.max(0, (month - j.startM) / Math.max(1, j.deliverM - j.startM)));
}
