/**
 * THE TOWN, OFF THE MAIN THREAD.
 *
 * Break ground used to cut the city and deal its opening market on the page's
 * own thread, and on a big map that is a long time to hold it: Manhattan below
 * 59th Street at Metropolis build-out measured 10.5s in `makeCity` and 29s in
 * the opening pipeline (firstListings → seedOpeningPipeline) in a headless
 * Chromium, with the waiting screen frozen mid-sweep the whole way. Here the
 * same two calls run in a worker and only the finished town comes back.
 *
 * Nothing about the town changes. makeCity is a pure function of its
 * arguments, and the engine is the one simWorker.ts already runs off-thread:
 * deterministic, and caching on object identity, so dealing the market on a
 * structured copy is dealing the same market. See state/townClient.ts.
 */
import { makeCity, setManhattanPlat, type GeneratedCity } from "@/citygen/index.mjs";
import { normalizeParcels } from "@/shared/parcels";
import type { GameState } from "@/shared/engineTypes";
import type { GameSetup } from "@/shared/engineTypes";
import type { Adjacency, ParcelTable } from "@/data/types";
import { lotPrints } from "@/state/townKeep";

export type TownRequest = {
  island: string; seed: number; size: string; dev: string; plan?: number;
  /** How much of the town is park (citygen PARK_AMOUNTS); absent = the usual. */
  parks?: string;
  /** Which street generator (citygen STREET_PLANS); absent = classic. */
  streets?: string;
  /** An old town's own maths, from its save (state/townKeep.ts); absent = the plan's way. */
  maths?: Uint8Array;
  /** Manhattan's plat, when the island needs it: the worker cannot fetch it from the single-file build. */
  plat?: unknown;
  /** A new campaign's terms (Break ground): dealt by the native engine (state/nativeNewGame.ts), not here. */
  deal?: { runSeed: number; money: number; setup: Partial<GameSetup> };
};
export type TownReply = { built?: GeneratedCity; game?: GameState; err?: string };

/** The town (the opening market is the native engine's: state/nativeNewGame.ts). Shared by the worker and the page's fallback. */
export function cutTown(r: TownRequest): { built: GeneratedCity; game?: GameState } {
  const built = makeCity(r.island, r.seed, { size: r.size, density: r.dev, planV: r.plan, parks: r.parks, streets: r.streets, maths: r.maths });
  if (r.maths) built.mathsDiffs = r.maths;
  // Any record the pipeline still files as "mixed" becomes its dominant use
  // plus an explicit mix, once, at the door. In place: built.parcels is the table.
  normalizeParcels(built.parcels as ParcelTable);
  built.lotPrints = lotPrints(built.parcels as ParcelTable, built.adjacency as Adjacency);
  return { built };
}

// only when loaded as a worker: the page imports cutTown from here too
if (typeof document === "undefined" && typeof self !== "undefined") {
  self.onmessage = (e: MessageEvent<TownRequest>) => {
    const post = (r: TownReply) => (self as unknown as Worker).postMessage(r);
    try {
      if (e.data.plat) setManhattanPlat(e.data.plat);
      post(cutTown(e.data));
    } catch (err) {
      post({ err: String((err as Error)?.stack ?? err) });
    }
  };
}
