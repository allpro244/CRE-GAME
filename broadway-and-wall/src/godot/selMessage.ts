// The selection as Godot draws it (lot_marks.gd): the whole assembled site in white, and the lots touching it
// (siteDeeds; the store's adjacency).
import { siteDeeds } from "@/iface/gen/actions";
import type { GameState } from "@/shared/engineTypes";

export interface SelMessage { t: "sel"; bbl: string | null; site: string[]; nbrs: string[] }

export function selMessage(game: GameState | null | undefined, adjacency: Record<string, string[]> | null | undefined, bbl: string | null | undefined): SelMessage {
  if (!bbl) return { t: "sel", bbl: null, site: [], nbrs: [] };
  // the engine answers a moment after it is first asked (empty until then): the lot itself is marked at once
  const deeds = game ? siteDeeds(game, bbl) : [], site = deeds.length ? deeds : [bbl];
  const inSite = new Set(site);
  const nbrs: string[] = [];
  for (const d of site) for (const n of adjacency?.[d] ?? []) if (!inSite.has(n) && !nbrs.includes(n)) nbrs.push(n);
  return { t: "sel", bbl, site, nbrs };
}
