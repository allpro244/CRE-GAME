/**
 * HOW MANY OF THE TENANTS LOOKING CAN TAKE A SPACE, on a building you do not own yet. Once it is yours the engine
 * answers (`leaseOutlook`); that read takes a deed of yours, so the buying page counts the same firms the same way
 * (engine-rs streetmonth.rs lease_outlook), and test/seeker-fit.mjs holds the two to one answer.
 */
import type { GameState } from "@/shared/engineTypes";
import type { Seeker } from "@/shared/types/engine/streetRolls";

/** engine-rs streetmonth.rs REQ_FIT: the share of the space it wants that a firm will settle for. */
const REQ_FIT = { office: 0.8, retail: 0.5, industrial: 0.5 } as const;

/** `vacant`: its empty feet of this use (useVacantSf). */
export function seekersFit(game: Pick<GameState, "econ" | "month" | "developments" | "cityJobs">, bbl: string, use: string, vacant: number): number {
  const least = REQ_FIT[use as keyof typeof REQ_FIT];
  if (!least) return 0;
  // (feet being made ready after a move-out cannot be shown yet: they come with the deed as its makeReady)
  const avail = Math.round(vacant - (game.econ.streetRolls?.[bbl]?.ready ?? []).reduce((a, r) => a + (r.use === use && r.readyM > game.month ? r.sf : 0), 0));
  // a firm signed for a building still going up looks nowhere else (engine-rs devlease.rs Held)
  const signed = new Set<number>();
  const add = (rows?: { loi?: { fid?: number } }[]) => rows?.forEach((x) => { if (x.loi?.fid !== undefined) signed.add(x.loi.fid); });
  Object.values(game.developments ?? {}).forEach((d) => add(d.signed));
  game.cityJobs?.forEach((j) => { if (!j.orphaned) add(j.signed); });
  Object.values(game.econ.preleased ?? {}).forEach(add);
  // the firm itself, in no building yet or in the one it leaves (streetmonth.rs firm_of_seeker)
  const known = (k: Seeker) => !!k.t || !!(k.from && game.econ.streetRolls?.[k.from]?.t.some((t) => t.fid === k.fid));
  return (game.econ.seekers ?? []).filter((k) => k.use === use && !signed.has(k.fid) && k.from !== bbl && avail >= k.want * least && known(k)).length;
}
