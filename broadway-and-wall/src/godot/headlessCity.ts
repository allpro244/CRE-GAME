// THE BUILD DESK'S AND THE PROPERTY FILE'S 3D VIEWS UNDER GODOT. SchemeViewer and BuildingViewer
// (and through them the Build desk's look and stack pickers) ask the old map's 3D layer for a
// building's model (`activeCity.schemeModel`, `.buildingModel`) and draw it on their own canvas.
// Inside the Godot window the old map is never mounted, so there was no layer to ask. The simplest
// route that keeps those views exactly as they are: stand the layer up headless (RealCityLayer
// startHeadless: the families and the city's buildings, no map, nothing drawn) from the same city
// MapView plants, hand it to the desks where MapView did (window.__three: the LookPicker's facade
// thumbnails, the StackEditor's measure and forms, the Performance panel's build state), and feed
// it the scheme on the desk as MapView's designPreview effect does (what the lot can take:
// designSigFits).
import { RealCityLayer } from "@/map/real/RealCity";
import type { BuildingVolume } from "@/map/volume";
import type { GeneratedCity } from "@/citygen/index.mjs";
import { useStore } from "@/state/store";
import { START_YEAR, type BuildingDesign, type GameState } from "@/engine/types";
import { jobTrouble } from "@/engine/jobTrouble";

let layer: RealCityLayer | null = null;
let builtFor: unknown = null;

export function standHeadlessCity(city: GeneratedCity, citySeed: number, month: number): void {
  if (city === builtFor) return;
  builtFor = city;
  layer?.onRemove();
  const volumes = city.buildings3d as BuildingVolume[];
  const m = city.manifest as unknown as { core?: [number, number] };
  if (!volumes?.length || !Array.isArray(m?.core)) { layer = null; return; }
  const lots: Record<string, [number, number][]> = {};
  const fc = city.parcelFeatures as GeoJSON.FeatureCollection | undefined;
  for (const f of fc?.features ?? []) {
    const bbl = f.properties?.bbl as string | undefined;
    if (!bbl || f.geometry?.type !== "Polygon") continue;
    const ring = (f.geometry as GeoJSON.Polygon).coordinates[0] as [number, number][];
    if (ring?.length >= 4) lots[bbl] = ring.slice(0, -1);
  }
  // the same frame and deeds MapView plants the 3D city with (plant: frame.core, ctx.lots, citySeed)
  layer = new RealCityLayer(volumes, m.core, [], { lots } as never, citySeed >>> 0);
  layer.setMonth(month);
  layer.startHeadless();
  (window as unknown as { __three?: unknown }).__three = layer;
  dynSig = "";
  previewNow();
  playerNow(useStore.getState().game);
}

// MapView's designPreview effect, line for line
function previewNow(): void {
  const l = layer as unknown as { setPreview?: (i: unknown) => void; onPreviewFits?: ((k: string[]) => void) | null } | null;
  if (!l?.setPreview) return;
  l.onPreviewFits = (keys) => {
    const cur = useStore.getState().designSigFits;
    if (!cur || cur.join() !== keys.join()) useStore.setState({ designSigFits: keys });
  };
  const p = useStore.getState().designPreview;
  const month = useStore.getState().game?.month ?? 0;
  const FLOOR_M = 3.55;
  l.setPreview(p ? {
    bbl: p.bbl, cls: p.cls ?? p.use, heightM: p.floors * FLOOR_M, floors: p.floors, construction: false,
    cov: p.cov, year: p.year ?? START_YEAR + Math.floor(month / 12), design: p.design, shops: p.shops,
  } : null);
}
// THE PLAYER'S AND THE CITY'S NEW BUILDINGS, as MapView's "player construction and city growth onto
// the skyline" effect hands them to the layer (setSites, setPlayerBuildings), line for line, so a
// building the player put up opens in its file as they designed it
type Item = { bbl: string; cls: string; heightM: number; floors: number; construction: boolean; prog?: number; stopped?: boolean; fresh?: boolean; cov?: number; year?: number; design?: BuildingDesign; shops?: boolean };
let dynSig = "";
function playerNow(game: GameState | null | undefined): void {
  if (!layer || !game) return;
  const FLOOR_M = 3.55;
  const nowYear = START_YEAR + Math.floor(game.month / 12);
  const items: Item[] = [];
  for (const d of Object.values(game.developments ?? {})) {
    const total = Math.max(1, d.deliverM - d.startM);
    const prog = Math.min(1, Math.max(0, (game.month - d.startM + 1) / total));
    items.push({ bbl: d.bbl, cls: d.use, heightM: d.floors * FLOOR_M, prog, floors: d.floors, construction: true, cov: d.coverage, year: START_YEAR + Math.floor(d.deliverM / 12),
      ...(d.design ? { design: d.design } : {}), shops: (d.mix?.retail ?? 0) > 0.001 });
  }
  for (const j of game.cityJobs ?? []) {
    if ((game.built?.[j.bbl]?.bldgArea ?? 0) > 0 || game.developments?.[j.bbl]) continue;
    const total = Math.max(1, j.deliverM - j.startM);
    const raw = (game.month - j.startM + 1) / total;
    const prog = Math.min(1, Math.max(0, j.orphaned ? Math.min(raw, 0.5) : raw));
    const jcov = (j as { coverage?: number }).coverage;
    const tr = jobTrouble(game, j);
    const stopped = !!tr && (tr.label.startsWith("Stalled") || tr.label === "Loan cut off");
    items.push({ bbl: j.bbl, cls: j.use, heightM: j.floors * FLOOR_M, prog, floors: j.floors, construction: true, stopped, year: START_YEAR + Math.floor(j.deliverM / 12), cov: jcov });
  }
  for (const [bbl, b] of Object.entries(game.built ?? {})) {
    if (game.developments?.[bbl]) continue;
    const dM = game.holdings[bbl]?.deliveredM;
    const fresh = dM !== undefined && game.month - dM <= 3;
    items.push({ bbl, cls: b.class, heightM: b.floors * FLOOR_M, floors: b.floors, construction: false, fresh, cov: b.cov, year: b.yearBuilt || nowYear, design: b.design,
      ...(b.mix ? { shops: (b.mix.retail ?? 0) > 0.001 } : {}) });
  }
  layer.setSites(game.merged ?? {});
  const sig = items.map((i) => i.bbl + ":" + i.heightM.toFixed(1) + (i.prog !== undefined ? "@" + i.prog.toFixed(3) : "") + (i.construction ? "c" : "") + (i.stopped ? "s" : "") + (i.fresh ? "f" : "") + (i.design ? JSON.stringify(i.design) : "")).join("|");
  if (sig !== dynSig) { dynSig = sig; layer.setPlayerBuildings(items as never); }
}

let watching = false;
/** Keep the headless layer in step with the desk's scheme and the game's buildings (call once). */
export function watchDesignPreview(): void {
  if (watching) return;
  watching = true;
  useStore.subscribe((s, p) => {
    if (s.designPreview !== p.designPreview) previewNow();
    if (s.game !== p.game) playerNow(s.game);
  });
}
