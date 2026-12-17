/**
 * FOR-SALE PINS, THE MAP FILTER AND THE PLACE NAMES, FOR THE GODOT CITY
 * (SWAP_PLAN.md, "lenses, labels, ground"). Godot draws; this decides, with the
 * browser map's own rules (src/map/MapView.tsx, the frozen backup):
 *
 *   sale    everything on the market, pinned over its roof: red a building on the
 *           tape, green vacant land, violet a motivated seller (a distress listing)
 *   firm    the map showing one competitor: an orange pin on each deed, a ring on
 *           each of its cranes
 *   keep    the map filter (Book / Cranes / firm): lots kept bright; null = no filter
 *   lit     the firm filter lights its buildings orange and yours gold
 *   dim     how far the rest is dimmed (0.55, or 0.42 with one firm lit)
 */
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import type { MapFilter } from "@/state/store";
import type { GeneratedCity } from "@/citygen/index.mjs";
import { civicCollection } from "@/map/civic";

export interface MarksMessage {
  t: "marks";
  sale: [string, "built" | "land" | "offmkt"][];
  firm: [string, "deed" | "crane"][];
  keep: string[] | null;
  lit: Record<string, "firm" | "mine">;
  dim: number;
}

export function marksMessage(game: GameState, parcels: ParcelTable, filter: MapFilter, firmId: string | null | undefined, showSale = true): MarksMessage {
  // the red for-sale pins only while the bar's For sale lens is on (owner, 2026-12-17: always on, no way off)
  const sale = !showSale ? [] : game.listings.map((l): [string, "built" | "land" | "offmkt"] =>
    [l.bbl, l.distress ? "offmkt" : parcels[l.bbl]?.class === "land" ? "land" : "built"]);
  const firm = filter === "firm" ? game.rivals.find((r) => r.id === firmId) : undefined;
  const pins: [string, "deed" | "crane"][] = firm ? [
    ...firm.bbls.map((b): [string, "deed"] => [b, "deed"]),
    ...(game.cityJobs ?? []).filter((j) => j.firmId === firm.id && !j.orphaned && !firm.bbls.includes(j.bbl)).map((j): [string, "crane"] => [j.bbl, "crane"]),
  ] : [];
  let keep: Set<string> | null = null;
  const lit: Record<string, "firm" | "mine"> = {};
  if (filter !== "all") {
    keep = new Set<string>();
    if (filter === "owned") {
      for (const b of Object.keys(game.holdings)) keep.add(b);
    } else if (filter === "firm") {
      // one competitor's book and its cranes, with yours kept for reference
      for (const b of firm?.bbls ?? []) keep.add(b);
      for (const j of game.cityJobs ?? []) if (j.firmId === firm?.id) keep.add(j.bbl);
      for (const b of Object.keys(game.holdings)) keep.add(b);
    } else {
      for (const d of Object.values(game.developments ?? {})) keep.add(d.bbl);
      for (const j of game.cityJobs ?? []) keep.add(j.bbl);
    }
    if (firm) {
      for (const b of firm.bbls) lit[b] = "firm";
      for (const b of Object.keys(game.holdings)) lit[b] = "mine";
    }
    // an assemblage's folded deeds stand under their parent's building
    for (const [child, parent] of Object.entries(game.merged ?? {})) if (keep.has(parent)) keep.add(child);
  }
  return { t: "marks", sale, firm: pins, keep: keep ? [...keep].sort() : null, lit, dim: firm ? 0.42 : 0.55 };
}

export interface NamesMessage {
  t: "names";
  on: boolean;
  /** the civic works' names (a park, a station, a bridge the city is building), payload metres */
  civic: { name: string; at: [number, number] }[];
}

/** The bar's Names switch, and the civic names, placed in the payload's frame (origin: its source.origin). */
export function namesMessage(game: GameState | null, parcels: ParcelTable | null, city: GeneratedCity | null, origin: [number, number] | null, on: boolean): NamesMessage {
  const civic: NamesMessage["civic"] = [];
  if (game && parcels && city && origin) {
    const [lo, la] = origin;
    const kx = 111320 * Math.cos(la * Math.PI / 180), ky = 110540;
    const fc = civicCollection(game, parcels, city.parcelFeatures as GeoJSON.FeatureCollection | undefined, city.context as GeoJSON.FeatureCollection | null);
    const seen = new Set<string>();
    for (const f of fc.features) {
      const name = f.properties?.name as string | undefined;
      if (!name) continue;
      let ll: [number, number] | null = null;
      if (f.geometry.type === "Point") ll = f.geometry.coordinates as [number, number];
      else if (f.geometry.type === "Polygon") {
        const ring = f.geometry.coordinates[0] as [number, number][];
        let cx = 0, cy = 0;
        for (const p of ring) { cx += p[0]; cy += p[1]; }
        ll = [cx / ring.length, cy / ring.length];
      }
      if (!ll) continue;
      const at: [number, number] = [Math.round((ll[0] - lo) * kx), Math.round((ll[1] - la) * ky)];
      const k = name + "|" + at.join(",");
      if (seen.has(k)) continue;
      seen.add(k);
      civic.push({ name, at });
    }
  }
  return { t: "names", on, civic };
}
