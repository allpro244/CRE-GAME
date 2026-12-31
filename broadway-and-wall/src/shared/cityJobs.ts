/** A competitor's or a builder's job, as every page says how far along it is. */
import type { GameState } from "@/shared/engineTypes";

type Job = NonNullable<GameState["cityJobs"]>[number];
/** Somebody else is building here and still at work: nothing to buy until it is done (engine-rs actions/offmarket.rs approach_owner). A stopped job can be bought. */
export const othersAtWork = (game: GameState, bbl: string): boolean => !!game.cityJobs?.some((j) => j.bbl === bbl && !j.orphaned);
/**
 * What a lot with a job on it is, in place of "vacant land", which is all its record says until the job opens. A conversion's
 * building stands on the map the whole time (BuiltOverride.shell), so it is never called a lot (the owner, 2026-12-31).
 */
export const jobSite = (game: GameState, bbl: string): string | null => {
  const j = game.developments?.[bbl] ?? game.cityJobs?.find((x) => x.bbl === bbl);
  return !j ? null : j.shell !== undefined ? "Building being converted" : "Building site";
};
/**
 * The share of its months of work a job has had, 0 to 1. Months the site stood still (`idleM`) are neither work done nor work
 * to do (engine-rs month/cityjobs.rs months_share), and a job taken over part built starts with the months already in it
 * (`builtM`). `now` 1 counts the month being worked.
 */
export function workShare(j: { startM: number; deliverM: number; idleM?: number; builtM?: number }, month: number, now = 0): number {
  const had = month - j.startM - (j.idleM ?? 0) + (j.builtM ?? 0) + now;
  return Math.min(1, Math.max(0, had / Math.max(1, j.deliverM - j.startM - (j.idleM ?? 0) + (j.builtM ?? 0))));
}
const spentShare = (j: Job) => {
  const spent = j.spent ?? 0;
  return Math.min(0.95, spent / Math.max(1, spent, (j.cost ?? 0) - Math.max(0, j.contingency ?? 0) - Math.max(0, j.letting ?? 0)));
};
/**
 * How much of it is built, 0 to 1. A stopped job stands still while the months go on, so it goes by the share of its budget
 * spent, as its site is listed for sale (engine-rs month/orphans.rs half_built_of).
 */
export function jobBuilt(j: Job, month: number): number {
  return j.orphaned ? spentShare(j) : workShare(j, month);
}
/** The share of its months of work a job had when it stopped, read off the money in it (engine-rs month/cityjobs.rs resume_months: the same curve turned round). */
export const stoppedShare = (j: Job): number => 0.5 - Math.sin(Math.asin(1 - 2 * spentShare(j)) / 3);
