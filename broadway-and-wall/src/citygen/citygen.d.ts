// The generator is plain .mjs, shared verbatim between the build pipeline and
// the browser — one copy, so a city built by `pnpm cities` and a city built on
// page load are the same city. These are the shapes the app cares about.
declare module "@/citygen/index.mjs" {
  import type { Adjacency, DataManifest, ParcelTable } from "@/data/types";

  export interface GeneratedCity {
    id: string;
    seed: number;
    name: string;
    parcels: ParcelTable;
    adjacency: Adjacency;
    stations: { name: string; lines: string; ll: [number, number]; weight?: number }[];
    manifest: DataManifest;
    /** Parcel polygons for the map, with bbl / demand / landpsf properties. */
    parcelFeatures: unknown;
    /** Building footprints, already massed into setback silhouettes. */
    buildingFeatures: unknown;
    /** Water, parks, piers, street surfaces and labels — the basemap. */
    context: unknown;
    /** The compact volume feed the Three.js skyline renders. */
    buildings3d: unknown[];
    size?: string;
    /** Plan 23 and older: what this browser's Math said that the fixed routines do not (maths.mjs). */
    mathsDiffs?: Uint8Array;
    /** A print of every lot, in the table's order (state/townKeep.ts, put on by the town worker). */
    lotPrints?: Uint32Array;
    stats: {
      lots: number; blocks: number; coverage: number; edges: number;
      buildings: number; withNeighbours: number; heightsImputed: number;
      /** Buildings that stand as more than one volume, and how many volumes. */
      stacked?: number; tiersTotal?: number;
      /** How many buildings took each silhouette family. */
      shapes?: Record<string, number>;
    };
  }

  /** Fetch a city's baked data (Manhattan's plat) before makeCity. Idempotent. */
  export function preloadCity(cityId: string): Promise<void>;
  /** Manhattan's baked plat, fetched once (preloadCity uses this). */
  export function loadManhattanPlat(): Promise<unknown>;
  /** Hand the plat to a context that already holds it (the town worker). */
  export function setManhattanPlat(data: unknown): void;
  export function makeCity(cityId: string, seed: number, opts?: { density?: string; size?: string; planV?: number; parks?: string; streets?: string; maths?: "fixed" | "browser" | Uint8Array }): GeneratedCity;
  /** Which street generator cuts a generated town: the setup page's choice (natural.mjs). */
  export const STREET_PLANS: { id: "classic" | "natural"; name: string; note: string }[];
  export const DEFAULT_STREETS: string;
  /** How much of a generated town is park: the setup page's choice (island.mjs). */
  export const PARK_AMOUNTS: { id: "low" | "medium" | "high"; name: string; note: string }[];
  export const DEFAULT_PARKS: string;
  /** The street plan new towns are cut with (see GameState.cityPlan). */
  export const CITY_PLAN: number;
  /** The first plan cut with the town's own maths (maths.mjs), the same in every browser. */
  export const FIXED_MATHS_PLAN: number;
  /** `usual`: the lots an ordinary seed gives; `lots`: a size every seed is stretched to hold. */
  export function sizeList(): { id: string; k: number; usual: number; lots?: number; name: string; note: string }[];
  export function developmentList(): { id: string; name: string; note: string }[];
  export const DEFAULT_DEVELOPMENT: string;
  export const SIZES: Record<string, { k: number; usual: number; lots?: number; name: string; note: string }>;
  export function randomSeed(): number;
  export function cityList(): { id: string; name: string; tagline: string }[];
  /** The id of the written-down city. */
  export const MANHATTAN: string;
  /** The handmade whole island (manhattanIsland.mjs); not offered on the New Game screen yet. */
  export const ISLAND: string;
  /**
   * HOW FAR UPTOWN THE MAP GOES. A written-down city cannot take a size — see
   * makeCity — so this is what fills the size slot for Manhattan, and it is a
   * real place at real scale rather than the same island scaled.
   */
  export const EXTENTS: Record<string, { at: [number, number]; name: string; note: string }>;
  export const DEFAULT_EXTENT: string;
  export function extentList(): { id: string; name: string; note: string }[];
  /**
   * What the island at (id, seed) is called, without building it. Constant for
   * the authored islands; for the procedural one the name comes out of the seed
   * the same way the coastline does.
   */
  export function cityName(cityId: string, seed: number, opts?: { size?: string }): string;
  /** The id of the generated island. */
  export const PROCEDURAL: string;
  /** Fixed reference seed for harnesses and BASELINE.json. */
  export const REFERENCE_SEED: number;
}

declare module "@/citygen/platPreview.mjs" {
  import type { GeneratedCity } from "@/citygen/index.mjs";
  /** The town as a plat drawing for the setup screen: an SVG string, `w` px wide. */
  export function platPreviewSVG(city: GeneratedCity, w?: number): { svg: string; lots: number; name: string };
}

declare module "@/citygen/specialty.mjs" {
  /** The CBP spread of log location quotients for a region of `jobs` employment. */
  export function specSpread(jobs: number): number;
  /** The town's location quotient by industry id (traded industries only; others are 1). */
  export function townLQ(seed: number, sd: number): Record<string, number>;
}

declare module "@/citygen/stock.mjs" {
  export function rentableArea(gross: number, floors: number): number;
}
