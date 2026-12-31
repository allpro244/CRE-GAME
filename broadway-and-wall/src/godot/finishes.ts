import type { BuildGrades, ParcelTable } from "@/data/types";
import type { GameState } from "@/shared/types/engine/types";
import { jobsOn } from "@/shared/dev";
import { buildingScore } from "@/iface/gen/value";

// A finish is physical. The score is the building-only letter on the
// property file, never its location score or its use (DynItem.cls).
// Bin wear so ordinary monthly depreciation doesn't rebuild every block.
export function finish(spec = 0.5, grades?: BuildGrades) {
  return { lobby: grades?.lobby ?? spec, facade: grades?.facade ?? spec };
}

const condition = (q?: number) => q == null ? undefined : Math.round(q * 10) / 10;

export function finishItems(game: GameState, parcels: ParcelTable) {
  // No per-parcel read across the city. Only ask Rust for live holdings.
  // After a sale the deed retains the completed work, including part grades.
  const ids = new Set([game.holdings, game.built, game.specOf, game.gradesOf, game.deedCond]
    .flatMap(map => Object.keys(map ?? {})));
  // A conversion works inside a building that stands (dynItems.ts): it is under scaffold until it is done.
  const converting = new Set([...Object.values(game.developments ?? {}), ...(game.cityJobs ?? [])].filter((j) => j.shell !== undefined).map((j) => j.bbl));
  const out = [];
  for (const bbl of ids) {
    const h = game.holdings[bbl], built = game.built?.[bbl], rec = parcels[bbl];
    if (!rec || (!converting.has(bbl) && ((built ?? rec).bldgArea <= 0 || game.developments?.[bbl]))) continue;
    const grades = game.gradesOf?.[bbl] ?? rec.grades;
    const spec = game.specOf?.[bbl] ?? built?.buildSpec ?? rec.buildSpec;
    const q = h?.condIdx ?? game.deedCond?.[bbl]?.q;
    const scaffold = converting.has(bbl) || (h?.renovatingUntilM ?? 0) > game.month ||
      jobsOn(h).some((p) => p.id === "facade" && p.untilM > game.month);
    const score = h ? buildingScore(rec, h, game) : undefined;
    // The generated native read returns a zeroed Trophy until the
    // batch arrives. Never treat that placeholder as a real upgrade.
    const grade = score && !(score.grade === "Trophy" && score.score === 0) ? score.grade : undefined;
    out.push({ bbl, grade, scaffold, ...finish(spec, grades),
      lobbyCondition: condition(h?.parts?.lobby ?? q),
      facadeCondition: condition(h?.parts?.facade ?? q) });
  }
  return out;
}
