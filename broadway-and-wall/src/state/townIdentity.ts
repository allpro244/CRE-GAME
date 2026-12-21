import type { ParcelTable } from "@/data/types";
import type { GameState } from "@/shared/engineTypes";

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

// #1702 lost the plan on first action. Named saves put the seed back, and
// setup retained the park choice and explicit Classic override. #1702 shipped
// plan 21, #1703 plan 22. Never substitute a later generator, a browser seed,
// or a match on BBLs alone (they repeat across towns).
export async function rebuildTown<T extends { parcels: ParcelTable }>(
  saved: GameState,
  build: (plan: number, parks: GameState["cityParks"], streets: GameState["cityStreets"]) => Promise<T>,
  stock: (parcels: ParcelTable) => Promise<GameState["econ"]["baseStock"]>,
): Promise<{ game: GameState; town: T } | null> {
  const setup = saved.setup;
  if (saved.cityPlan !== undefined || saved.v !== 40 || !setup?.island || !setup.size || !setup.dev) {
    // Saves predating plan 2 deliberately omit the plan.
    return { game: saved, town: await build(saved.cityPlan ?? 1, saved.cityParks, saved.cityStreets) };
  }
  const base = saved.econ.baseStock;
  if (saved.citySeed === undefined || !base || !saved.cityLots || saved.cityLots !== saved.totalLots
      || saved.cityIsland !== setup.island || saved.citySize !== setup.size || saved.cityDev !== setup.dev) return null;

  const parks = setup.parks ?? "medium";
  const streets = setup.streets ?? "natural";
  let match: { game: GameState; town: T } | null = null;
  for (const plan of [21, 22]) {
    const town = await build(plan, parks, streets);
    // Compare the original plat BEFORE restoring subsequent lot splits.
    const rows = Object.values(town.parcels);
    if (rows.length !== saved.cityLots || rows.filter(r => r.class !== "land").length !== saved.builtAtStart) continue;
    const actual = await stock(town.parcels);
    if (!actual || !(["office", "industrial", "retail", "multifamily"] as const)
      .every(k => Number.isFinite(base[k]) && actual[k] === base[k])) continue;
    if (match) return null; // two plausible towns, no unique recovery
    match = { game: { ...saved, cityPlan: plan, cityParks: parks, cityStreets: streets }, town };
  }
  return match;
}
