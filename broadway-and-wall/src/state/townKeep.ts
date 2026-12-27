/**
 * WHAT A SAVE KEEPS OF ITS TOWN, beside the seed it is cut from again.
 *
 * `lots`: a print of every lot, in the table's order. The town cut for a save is held against it before play, so a town
 * that came out another way is told and not played on in silence.
 * `maths`: only for a town of plan 23 or older, which was cut with the browser's own Math. Every answer of that browser's
 * which is not the fixed routines' (citygen/maths.mjs), so that a later browser still cuts the same town. An empty list
 * is a town cut with the fixed routines alone.
 *
 * It is written with the save and beside the game, not in it: the engine has no use for it, and the game's text crosses
 * to the engine with every decision.
 */
import type { Adjacency, ParcelTable } from "@/data/types";
import type { GameState } from "@/shared/engineTypes";
import type { GeneratedCity } from "@/citygen/index.mjs";
import { normalizeParcels } from "@/shared/parcels";

export interface TownKeep { lots: Uint32Array; maths?: Uint8Array }

/** What a lot is, to a game: its place, land, building and neighbours. A field added to the table later is not in it. */
const FIELDS = ["bbl", "address", "class", "bldgClass", "mix", "lotArea", "bldgArea", "floors", "yearBuilt", "unitsRes", "zoneDist",
  "district", "lotFront", "lotDepth", "corner", "demandScore", "landPsf", "centroid"] as const;
export function lotPrints(parcels: ParcelTable, adjacency: Adjacency): Uint32Array {
  const out = new Uint32Array(Object.keys(parcels).length);
  let n = 0;
  for (const [bbl, rec] of Object.entries(parcels)) {
    const text = JSON.stringify([FIELDS.map((k) => (rec as unknown as Record<string, unknown>)[k]), adjacency[bbl]]);
    let h = 2166136261;   // FNV-1a
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    out[n++] = h >>> 0;
  }
  return out;
}
/** A town just cut, as a game takes it. */
export function finishTown(built: GeneratedCity): GeneratedCity {
  // Any record the pipeline still files as "mixed" becomes its dominant use
  // plus an explicit mix, once, at the door. In place: built.parcels is the table.
  normalizeParcels(built.parcels as ParcelTable);
  built.lotPrints = lotPrints(built.parcels as ParcelTable, built.adjacency as Adjacency);
  return built;
}
/** The lots of `now` that are not as they were kept. Null: none. */
export function lotsChanged(was: Uint32Array, now: Uint32Array, bbls: string[]): { changed: string[]; of: number } | null {
  const changed = bbls.filter((_, i) => was[i] !== now[i]);
  return changed.length || was.length !== now.length ? { changed, of: Math.max(was.length, now.length) } : null;
}

type Town = Pick<GameState, "cityIsland" | "citySeed" | "citySize" | "cityDev" | "cityPlan" | "cityParks" | "cityStreets">;
const nameOf = (g: Town): string =>
  [g.cityIsland, g.citySeed, g.citySize, g.cityDev, g.cityPlan ?? 1, g.cityParks ?? "medium", g.cityStreets ?? "classic"].join("/");
/** The towns this page has put a game in, by name: a save of a game finds its own, however late it is written. */
const kept = new Map<string, TownKeep>();
export function keepOf(built: GeneratedCity): TownKeep | undefined {
  return built.lotPrints && { lots: built.lotPrints, ...(built.mathsDiffs ? { maths: built.mathsDiffs } : {}) };
}
export function keepTown(g: Town, keep: TownKeep | undefined): void { if (keep) kept.set(nameOf(g), keep); }
export function townOf(g: Town): TownKeep | undefined { return kept.get(nameOf(g)); }

/** The two records as one says it, or neither can tell. */
export const sameLots = (a?: TownKeep, b?: TownKeep): boolean =>
  !a || !b || (a.lots.length === b.lots.length && a.lots.every((x, i) => x === b.lots[i]));
/** A record read from a file, or undefined where it is not one. */
export function asKeep(x: unknown): TownKeep | undefined {
  const t = x as Partial<TownKeep> | undefined;
  if (!(t?.lots instanceof Uint32Array)) return undefined;
  return { lots: t.lots, ...(t.maths instanceof Uint8Array ? { maths: t.maths } : {}) };
}
