// THE FIRM'S YEARS, as its January review and the Record's table tell them. A year runs from one January to the next, so the
// appraisals each January brings are in the year they judge. Every January's net worth is kept, yours and each firm's, so a
// year's row never changes and one row ends where the next begins. Only the causes are kept by the month for no more than
// four years, and by the calendar year before that: an older year's causes are December to December, and say so.
import type { GameState } from "@/shared/engineTypes";

export interface FirmYear { y: number; from: number; to: number; nw0: number; nw1: number; rank0: number; rank1: number; of: number; /** The middle one of the competitors' own changes, null with no January before this one on their record. */ median: number | null }
type Stand = { nw: number; rank: number; of: number };
/** Today's place, as the top bar has it. */
export type Today = { equity: number; rank: number; of: number };

/** The last year a January has closed, or -1. */
export const lastYear = (g: Pick<GameState, "month">): number => Math.floor(g.month / 12) - 1;

/** Your place among the firms in January `m`: theirs as each January's record has it, yours as that month closed. */
function standAt(g: GameState, m: number): Stand | null {
  if (m === 0) { const k = g.yearMarks?.find((x) => x.y < 0); return k ? { nw: k.nw, rank: k.rank, of: k.of } : null; }
  const nw = g.nwHistory[m];
  if (nw === undefined) return null;
  const eq = (g.rivals ?? []).filter((r) => !(r.failedM !== undefined && r.failedM <= m)).flatMap((r) => r.eqHist?.find((x) => x[0] === m / 12)?.[1] ?? []);
  return { nw, rank: 1 + eq.filter((x) => x > nw).length, of: eq.length + 1 };
}

/** What year `y` did to the middle competitor: of the firms there at both its Januaries, each against itself. The middle firm
 *  of one January against the middle one of the next fell by half in a year they all grew, when one small firm opened. */
function middle(g: GameState, y: number): number | null {
  const at = (h: [number, number][] | undefined, k: number) => h?.find((x) => x[0] === k)?.[1];
  const all = (g.rivals ?? []).flatMap((r) => { const a = at(r.eqHist, y), z = at(r.eqHist, y + 1); return a !== undefined && a > 0 && z !== undefined ? [z / a - 1] : []; }).sort((a, b) => a - b);
  return all.length ? all[Math.floor((all.length - 1) / 2)] : null;
}

/** Year `y` of the run. `today` stands in for the record where the year closed this month. Null where it has not closed. */
export function firmYear(g: GameState, y: number, today?: Today | null): FirmYear | null {
  if (y < 0 || y > lastYear(g)) return null;
  const from = y * 12, to = from + 12;
  const a = standAt(g, from), z = to === g.month && today ? { nw: today.equity, rank: today.rank, of: today.of } : standAt(g, to);
  if (a && z) return { y, from, to, nw0: a.nw, nw1: z.nw, rank0: a.rank, rank1: z.rank, of: z.of, median: middle(g, y) };
  // (a save with no record of that January: its Decembers)
  const marks = g.yearMarks ?? [], i = marks.findIndex((k) => k.y === y), end = marks[i], start = marks[i - 1];
  if (!end || !start) return null;
  return { y, from: start.m, to: end.m, nw0: start.nw, nw1: end.nw, rank0: start.rank, rank1: end.rank, of: end.of, median: middle(g, y) };
}

/** A change as a share of what it was, 0 where there was nothing to grow. */
export const grew = (from: number, to: number): number => (from > 0 ? to / from - 1 : 0);

/** How many years running the firm had closed year `y` at the same place among the firms (0: it moved that year). */
export function yearsAtRank(g: GameState, y: number, today?: Today | null): number {
  const last = firmYear(g, y, today);
  let n = 0;
  for (let at = last; at && last && at.rank0 === last.rank1; at = firmYear(g, at.y - 1)) n++;
  return n;
}
