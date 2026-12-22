/**
 * WHAT THE BUILD DESK'S AND THE PROPERTY FILE'S 3D VIEWS ASK FOR A MODEL (SchemeViewer,
 * BuildingViewer). In the browser game that is the map's own 3D layer (activeCity), unchanged.
 * In the Godot window no map is mounted, so they get a models-only layer of their own
 * (RealCityLayer.startModels): the town's families and lots, nothing built, nothing drawn. A
 * design on the desk and the player's own buildings model as the map would draw them, and an
 * ordinary street building is built alone from its own volumes, by the code the city build runs
 * for it (RealCityLayer streetModel).
 */
import { RealCityLayer, activeCity } from "@/map/real/RealCity";
import { GODOT } from "@/godot/bridge";
import { useStore } from "@/state/store";
import type { GameState } from "@/shared/types/engine/types";
import { START_YEAR } from "@/shared/types";
import type { PlayerItem } from "@/map/real/ctx";
import type { BuildingVolume } from "@/map/volume";

let layer: RealCityLayer | null = null;
let builtFor: unknown = null, builtSeed = -1;
/** The state the models were last set from: only compared, so held weakly (a month of the game is about 28 MB). */
let itemsFor: WeakRef<GameState> | null = null;

/** The game's finished buildings, as MapView hands them to the layer (setPlayerBuildings). */
function itemsOf(game: GameState): PlayerItem[] {
  const FLOOR_M = 3.55;
  const nowYear = START_YEAR + Math.floor(game.month / 12);
  const items: PlayerItem[] = [];
  for (const [bbl, now] of Object.entries(game.built ?? {})) {
    const job = game.developments?.[bbl];
    if (job && job.shell === undefined) continue;
    // a converted building stands as it was before (dynItems.ts): null, the town's own, is built from its volumes
    const b = now.shell === undefined ? now : now.shell;
    if (!b) continue;
    items.push({ bbl, cls: b.class, heightM: b.floors * FLOOR_M, floors: b.floors, construction: false, cov: b.cov, year: b.yearBuilt || nowYear, design: b.design,
      ...(b.mix ? { shops: (b.mix.retail ?? 0) > 0.001 } : {}) } as PlayerItem);
  }
  return items;
}

const coreOf = () => (useStore.getState().city?.manifest as unknown as { core?: [number, number] } | undefined)?.core;
/** Would viewerCity have a layer to give? Asked without making one, which reads every lot in town. */
export function viewerCityPossible(): boolean {
  if (activeCity || !GODOT) return !!activeCity;
  const s = useStore.getState();
  return !!s.city && !!s.game && Array.isArray(coreOf());
}

export function viewerCity(): RealCityLayer | null {
  if (activeCity || !GODOT) return activeCity;
  const s = useStore.getState();
  const core = coreOf();
  if (!s.city || !s.game || !Array.isArray(core)) return null;
  const seed = (s.game.citySeed ?? 1) >>> 0;
  if (!layer || builtFor !== s.city || builtSeed !== seed) {
    layer?.onRemove();
    const lots: Record<string, [number, number][]> = {};
    for (const f of (s.city.parcelFeatures as GeoJSON.FeatureCollection | undefined)?.features ?? []) {
      const bbl = f.properties?.bbl as string | undefined;
      if (!bbl || f.geometry?.type !== "Polygon") continue;
      const ring = (f.geometry as GeoJSON.Polygon).coordinates[0] as [number, number][];
      if (ring?.length >= 4) lots[bbl] = ring.slice(0, -1);
    }
    // the town's own volumes: an ordinary building is built from them on demand (streetModel)
    layer = new RealCityLayer((s.city.buildings3d ?? []) as BuildingVolume[], core, [], { lots } as never, seed);
    layer.startModels();
    builtFor = s.city; builtSeed = seed; itemsFor = null;
  }
  layer.setMonth(s.game.month);
  if (itemsFor?.deref() !== s.game) {
    itemsFor = new WeakRef(s.game);
    layer.setSites(s.game.merged ?? {});
    layer.setModelItems(itemsOf(s.game));
  }
  return layer;
}

// the test's handle (tools/steps/desk.mjs in the Godot window)
if (typeof window !== "undefined") (window as unknown as { __viewerCity?: unknown }).__viewerCity = viewerCity;
