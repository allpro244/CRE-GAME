/**
 * A SAVE RESUMED BY THE NATIVE ENGINE (TS_RETIRE_PLAN.md step 2b, the load path). On the desktop, with the native
 * engine on and the flag set (`?native-load=1`, or localStorage `bw.nativeLoad` = "1"), save.ts prepareSaveForResume
 * runs in Rust (iface/runtime.ts nativeResume). Off by default. A save Rust does not take (an older version, which
 * only TypeScript migrates) and any failure fall back to TypeScript's prepareSaveForResume, as before.
 */
import type { GameState } from "@/engine/types";
import { prepareSaveForResume } from "@/engine/save";
import { nativeResume, type NativeLane } from "@/iface/runtime";
import { nativeHeld, nativeLaneTown } from "@/engine/nativeMonth";
import { engineLog, nativeEngine } from "@/godot/engineClient";

export function nativeLoadOn(): boolean {
  if (typeof window === "undefined" || !nativeEngine.ready()) return false;
  try {
    // on by default (owner, 2026-12-18); `?native-load=0` or localStorage "0" turns it off
    if (new URLSearchParams(window.location.search).get("native-load") === "0") return false;
    return window.localStorage?.getItem("bw.nativeLoad") !== "0";
  } catch { return false; }
}

const LANE: NativeLane = {
  town: (parcels, adjacency, cuts) => nativeLaneTown(parcels, adjacency, cuts, (c, a, b, n) => nativeEngine.call(c, a, b, n)),
  held: () => nativeHeld.get(),
  setHeld: (s) => nativeHeld.set(s),
};

/** prepareSaveForResume(raw): in the native engine when the flag is on, else (or where it cannot) in TypeScript. */
export async function prepareResume(raw: GameState): Promise<ReturnType<typeof prepareSaveForResume>> {
  if (nativeLoadOn()) {
    const r = await nativeResume(raw, (c, a, b, n, read) => nativeEngine.call(c, a, b, n, read), LANE);
    if ("v" in r) return r.v;
    engineLog({ t: "native-load-fell", why: r.why });
  }
  return prepareSaveForResume(raw);
}
