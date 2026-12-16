/**
 * WHERE THE CITY'S BUILD HAS GOT TO, for the Performance panel. Whatever draws the city says:
 * the old map's 3D layer (MapView: RealCityLayer.buildState), or the Godot city (src/godot/bridge.ts).
 */
export type CityBuildState = { phase: "building" | "handing over" | "drawn" | "failed"; left?: number; why?: string };
let source: (() => CityBuildState | undefined) | null = null;
export function setCityBuildSource(f: (() => CityBuildState | undefined) | null): void { source = f; }
export function cityBuildState(): CityBuildState | undefined { try { return source?.(); } catch { return undefined; } }
