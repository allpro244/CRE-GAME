import type { ParcelTable } from "@/data/types";
import type { GameState } from "@/shared/engineTypes";
import { FIXED_MATHS_PLAN } from "@/citygen/index.mjs";
import { lotsChanged, type TownKeep } from "@/state/townKeep";

type Town = Required<Pick<GameState, "cityIsland" | "citySeed" | "citySize" | "cityDev" | "cityPlan"
  | "cityParks" | "cityStreets" | "cityLots">>;

// decodeNativeState caches the original wire text by identity. Never stamp the
// engine's object in place or the next action will hold the unstamped text.
export function openingState(dealt: GameState, town: Town): GameState {
  return { ...dealt, ...town, autoLeaseNew: false };
}

export function fitsTown(saved: GameState, parcels: ParcelTable): boolean {
  return Object.keys(saved.holdings).every(b => Object.hasOwn(parcels, b))
    && saved.listings.every(l => Object.hasOwn(parcels, l.bbl));
}

type Stock = GameState["econ"]["baseStock"];
const CLASSES = ["office", "industrial", "retail", "multifamily"] as const;
/** The town cut with the fixed routines alone, which is what an old web view's own Math gave (citygen/maths.mjs). */
const FIXED = new Uint8Array(0);

/**
 * WHETHER `parcels` IS THE TOWN AN OLD SAVE WAS PLAYED IN, by what every save says of its opening: how many lots, how many
 * built, and the floor space of each use, to the foot. A use with next to none was counted at 7.8% of the town in games
 * begun before 2026-12-22 (creation/mod.rs stock_from_parcels), so such a one may say more than stands, up to that.
 */
export async function standsFor(saved: GameState, parcels: ParcelTable, stock: (p: ParcelTable) => Promise<Stock>): Promise<boolean> {
  const rows = Object.values(parcels), base = saved.econ.baseStock;
  if (saved.cityLots && rows.length !== saved.cityLots) return false;
  if (saved.builtAtStart !== undefined && rows.filter((r) => r.class !== "land").length !== saved.builtAtStart) return false;
  if (!base) return true;
  const now = await Promise.resolve(stock(parcels)).catch(() => undefined);
  if (!now) return true;
  const floor = 0.078 * CLASSES.reduce((t, k) => t + now[k], 0) + 1;
  return CLASSES.every((k) => base[k] === now[k] || (base[k] > now[k] && base[k] <= floor));
}

/** How a town differs from its save's: which lots, where the save kept them, and out of how many. */
export type TownOdd = { changed?: string[]; of?: number };

/**
 * A SAVE'S TOWN, CUT AGAIN AND HELD AGAINST THE SAVE. `keep` is what the save kept of it (state/townKeep.ts). A town that
 * came out another way is still handed back, with `odd`: whoever asked must tell the player before play.
 *
 * A town of plan 23 or older is cut with the maths its save kept, and failing that with this browser's own, as it always
 * was, and failing that with the fixed routines: a browser from before the change of routines gave exactly those, so a
 * save whose town an update has already moved gets it back.
 *
 * #1702 lost the plan on first action. Named saves put the seed back, and setup retained the park choice and explicit
 * Classic override. #1702 shipped plan 21, #1703 plan 22. Never substitute a later generator, a browser seed, or a match
 * on BBLs alone (they repeat across towns).
 */
export async function rebuildTown<T extends { parcels: ParcelTable; prints?: Uint32Array }>(
  saved: GameState,
  build: (plan: number, parks: GameState["cityParks"], streets: GameState["cityStreets"], maths?: Uint8Array) => Promise<T>,
  stock: (parcels: ParcelTable) => Promise<Stock>,
  keep?: TownKeep,
): Promise<{ game: GameState; town: T; odd?: TownOdd } | null> {
  const setup = saved.setup;
  if (saved.cityPlan !== undefined || saved.v !== 40 || !setup?.island || !setup.size || !setup.dev) {
    // Saves predating plan 2 deliberately omit the plan.
    const plan = saved.cityPlan ?? 1;
    const ways = plan >= FIXED_MATHS_PLAN ? [undefined] : keep?.maths ? [keep.maths, undefined, FIXED] : [undefined, FIXED];
    let first: { game: GameState; town: T; odd: TownOdd } | null = null;
    for (const maths of ways) {
      const town = await build(plan, saved.cityParks, saved.cityStreets, maths);
      const odd = keep && town.prints ? lotsChanged(keep.lots, town.prints, Object.keys(town.parcels))
        : await standsFor(saved, town.parcels, stock) ? null : {};
      if (!odd) return { game: saved, town };
      first ??= { game: saved, town, odd: { changed: (odd as TownOdd).changed, of: (odd as TownOdd).of } };
    }
    return first;
  }
  const base = saved.econ.baseStock;
  if (saved.citySeed === undefined || !base || !saved.cityLots || saved.cityLots !== saved.totalLots
      || saved.cityIsland !== setup.island || saved.citySize !== setup.size || saved.cityDev !== setup.dev) return null;

  const parks = setup.parks ?? "medium";
  const streets = setup.streets ?? "natural";
  for (const maths of [undefined, FIXED]) {
    let match: { game: GameState; town: T } | null = null;
    for (const plan of [21, 22]) {
      const town = await build(plan, parks, streets, maths);
      // Compare the original plat BEFORE restoring subsequent lot splits.
      const rows = Object.values(town.parcels);
      if (rows.length !== saved.cityLots || rows.filter(r => r.class !== "land").length !== saved.builtAtStart) continue;
      const actual = await stock(town.parcels);
      if (!actual || !CLASSES.every(k => Number.isFinite(base[k]) && actual[k] === base[k])) continue;
      if (match) return null; // two plausible towns, no unique recovery
      match = { game: { ...saved, cityPlan: plan, cityParks: parks, cityStreets: streets }, town };
    }
    if (match) return match;
  }
  return null;
}
