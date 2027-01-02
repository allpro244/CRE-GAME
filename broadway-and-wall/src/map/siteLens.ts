import type { Lens } from "@/state/store";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";

export const SITE_RAMP = ["#ffeb70", "#ffffff"];

export function lensActive(current: Lens, button: Lens) {
  return current === button || (current === "demandSites" && (button === "demand" || button === "sites"));
}

export function toggleLens(current: Lens, button: Lens): Lens {
  if (current === button) return "none";
  if (button === "demand" || button === "sites") {
    const other = button === "demand" ? "sites" : "demand";
    if (current === "demandSites") return other;
    if (current === other) return "demandSites";
  }
  return button;
}

// Match the map's dynamic buildings, including demolition and construction.
// A folded deed takes its assembled site's status. Tenant occupancy is unrelated.
export function siteValues(game: GameState, parcels: ParcelTable): Record<string, number> {
  const busy = new Set(Object.values(game.developments ?? {}).map(job => job.bbl));
  for (const job of game.cityJobs ?? []) busy.add(job.bbl);
  const values: Record<string, number> = {};
  for (const bbl of Object.keys(parcels)) {
    const site = game.merged?.[bbl] || bbl;
    const parcel = parcels[site] ?? parcels[bbl];
    const vacant = game.built?.[site] ? game.built[site].bldgArea === 0 : parcel.class === "land" || parcel.bldgArea === 0;
    values[bbl] = vacant && !busy.has(site) ? 0 : 1;
  }
  return values;
}
