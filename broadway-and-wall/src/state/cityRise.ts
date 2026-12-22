/**
 * WHOEVER DRAWS THE TOWN, as far as starting a game needs to know it (the Godot bridge: src/godot/bridge.ts). The town
 * is offered the moment its lots are cut, so it goes up while the engine deals the opening; and the start screen stays
 * until it stands. With nobody to draw it (a test page), nothing is sent and nothing is waited for.
 */
import type { GeneratedCity } from "@/citygen/index.mjs";

export interface CityDrawer {
  /** Start building this town. */
  offer(city: GeneratedCity): void;
  /** Resolves when the town stands with all it has been told of, and has been drawn. */
  up(): Promise<void>;
}
/** How far a new game has got, from the parts that do the work: the opening the engine has dealt (0 to 1; absent for a
 *  saved game), what Godot is putting up and how much of it. */
export interface Rise { cut?: boolean; dealt?: number; town?: { at: string; done: number; of: number }; up?: boolean }

let drawer: CityDrawer | null = null;
let rise: Rise = {};
const subs = new Set<() => void>();
export const setCityDrawer = (d: CityDrawer | null): void => { drawer = d; };
export const offerCity = (city: GeneratedCity): void => drawer?.offer(city);
export const cityUp = (): Promise<void> => drawer?.up() ?? Promise.resolve();

export function setRise(r: Rise | null): void {
  rise = r ? { ...rise, ...r } : {};
  subs.forEach((f) => f());
}
export const riseNow = (): Rise => rise;
export const riseSubscribe = (f: () => void): (() => void) => { subs.add(f); return () => { subs.delete(f); }; };
