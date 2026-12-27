/**
 * A SAVE RESUMED BY THE NATIVE ENGINE (TS_RETIRE_PLAN.md step 2b, the load path): save.ts prepareSaveForResume runs in
 * Rust (iface/runtime.ts nativeResume; actions/creation.rs, creation/load.rs load_save). Rust refuses a save older than
 * version 40 (the owner, 2026-12-18: such saves are not opened). With no native engine the wrapper answers (the page's
 * typed engine under `?iface=rs`), else the save is refused.
 */
import type { GameState } from "@/shared/engineTypes";
import { prepareSaveForResume } from "@/iface/gen/save";
import { REGION_SAVE_REFUSAL, versionRefusal } from "@/shared/save";
import { nativeResume, type NativeLane } from "@/iface/runtime";
import { nativeHeld, nativeLaneTown } from "@/state/nativeMonth";
import { engineLog, nativeEngine } from "@/godot/engineClient";

export function nativeLoadOn(): boolean {
  if (typeof window === "undefined" || !nativeEngine.ready()) return false;
  try {
    if (new URLSearchParams(window.location.search).get("native-load") === "0") return false;
    return window.localStorage?.getItem("bw.nativeLoad") !== "0";
  } catch { return false; }
}

const LANE: NativeLane = {
  town: (parcels, adjacency, cuts) => nativeLaneTown(parcels, adjacency, cuts, (c, a, b, n) => nativeEngine.call(c, a, b, n)),
  held: () => nativeHeld.get(),
  setHeld: (s) => nativeHeld.set(s),
  revision: () => nativeHeld.revision(),
};

let resuming = false;
/** A save is on lane 0 being opened: the screens' reads wait, or each would put its state back over the other's for ever. */
export function saveResuming(): boolean { return resuming; }

type Prepared = { ok: true; state: GameState } | { ok: false; reason: string };
/** prepareSaveForResume(raw): in the native engine, else the wrapper; a save neither answers is refused. */
export async function prepareResume(raw: GameState): Promise<Prepared> {
  if ((raw.cityIsland as string | undefined) === "region") return { ok: false, reason: REGION_SAVE_REFUSAL };
  const old = versionRefusal(raw.v);
  if (old) return { ok: false, reason: old };
  if (nativeLoadOn()) {
    resuming = true;
    const r = await nativeResume(raw, (c, a, b, n, read) => nativeEngine.call(c, a, b, n, read), LANE)
      .finally(() => { resuming = false; });
    if ("v" in r) return r.v;
    engineLog({ t: "native-load-fell", why: r.why });
    return { ok: false, reason: "the game could not read it" };
  }
  try {
    const r = prepareSaveForResume(raw) as Prepared | null;
    if (r && typeof r === "object" && "ok" in r && (r.ok === false || r.state)) return r;
  } catch { /* no engine */ }
  return { ok: false, reason: "no engine is running to open it" };
}
