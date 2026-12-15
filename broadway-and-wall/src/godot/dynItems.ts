// PROTOTYPE: every lot the game has changed since the city was generated, as
// Godot draws it (world.gd set_dyn). The same three sources the 2D/three.js
// map reads (MapView.tsx, the player-buildings effect): the player's own jobs,
// everyone else's jobs, and buildings delivered or cleared since.
import { jobTrouble } from "@/engine/jobTrouble";
import { START_YEAR, type GameState } from "@/engine/types";

const FLOOR_M = 3.55;   // MapView: one storey, the city's
export interface DynItem { bbl: string; cls: string; h: number; floors: number; year: number; cons?: boolean; prog?: number; stopped?: boolean; cov?: number }

export function dynItems(game: GameState): DynItem[] {
  const out: DynItem[] = [];
  const nowYear = START_YEAR + Math.floor(game.month / 12);
  const sites = new Set<string>();
  for (const d of Object.values(game.developments ?? {})) {
    const total = Math.max(1, d.deliverM - d.startM);
    const prog = Math.min(1, Math.max(0, (game.month - d.startM + 1) / total));
    out.push({ bbl: d.bbl, cls: d.use, h: d.floors * FLOOR_M, floors: d.floors, year: START_YEAR + Math.floor(d.deliverM / 12), cons: true, prog, cov: d.coverage });
    sites.add(d.bbl);
  }
  for (const j of game.cityJobs ?? []) {
    if ((game.built?.[j.bbl]?.bldgArea ?? 0) > 0 || game.developments?.[j.bbl]) continue;
    const total = Math.max(1, j.deliverM - j.startM);
    const raw = (game.month - j.startM + 1) / total;
    const prog = Math.min(1, Math.max(0, j.orphaned ? Math.min(raw, 0.5) : raw));
    const tr = jobTrouble(game, j);
    const stopped = !!tr && (tr.label.startsWith("Stalled") || tr.label === "Loan cut off");
    out.push({ bbl: j.bbl, cls: j.use, h: j.floors * FLOOR_M, floors: j.floors, year: START_YEAR + Math.floor(j.deliverM / 12), cons: true, prog, stopped, cov: (j as { coverage?: number }).coverage });
    sites.add(j.bbl);
  }
  for (const [bbl, b] of Object.entries(game.built ?? {})) {
    // a job site stands on the cleared lot: the site is what is there (Godot keys items by bbl)
    if (sites.has(bbl)) continue;
    // a teardown leaves {bldgArea: 0}: an empty lot, drawn as nothing on it
    out.push({ bbl, cls: b.class, h: (b.bldgArea ?? 1) > 0 ? b.floors * FLOOR_M : 0, floors: b.floors, year: b.yearBuilt || nowYear, cov: b.cov });
  }
  return out;
}
