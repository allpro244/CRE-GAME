/**
 * THE SCREENS' READS ON THE NATIVE ENGINE, THE PAGE'S SIDE (TS_RETIRE_PLAN.md step 2b, reads; iface/runtime.ts
 * nativeReadsFill). With the flag on (`?native-reads=1`, localStorage `bw-native-reads` = "1") and the native engine
 * there, the page asks it for the reads the screens want each time the game's state changes (a month, an action)
 * and after a render that missed; a screen that calls `useNativeReads()` renders again when the answers land. Off,
 * or with no native engine, nothing here runs and every read answers in TypeScript as before.
 */
import { useEffect, useReducer } from "react";
import { ifaceState, nativeReadsFill, nativeReadsFiller, nativeReadsOn, nativeReadsSubscribe, nativeReadsTown, type NativeLane } from "@/iface/runtime";
import { nativeHeld, nativeLaneTown } from "@/state/nativeMonth";
import { nativeEngine } from "@/godot/engineClient";
import { useStore } from "@/state/store";
import type { GameState } from "@/shared/engineTypes";

const LANE: NativeLane = {
  town: (parcels, adjacency, cuts) => nativeLaneTown(parcels, adjacency, cuts, (c, a, b, n) => nativeEngine.call(c, a, b, n)),
  held: () => nativeHeld.get(),
  setHeld: (s) => nativeHeld.set(s),
};

let running: Promise<number> | null = null;
let again: GameState | null = null;
// A Year/Skip owns lane 0 until its final snapshot. Drain a fill already in
// flight before starting, then answer new requests on the published state.
export function pendingNativeReads() { return running; }
/** One fill at a time; a fill asked for while one runs runs after it, on the latest state asked. */
function fill(s: GameState): void {
  if (running) { again = s; return; }
  const { parcels, adjacency, game } = useStore.getState();
  if (!parcels || game !== s || useStore.getState().advancing) return;
  running = nativeReadsFill(s, parcels, (adjacency ?? null) as Record<string, string[]> | null,
    (c, a, b, n, read) => nativeEngine.call(c, a, b, n, read), LANE);
  void running.finally(() => {
    running = null;
    const next = again; again = null;
    if (next) fill(next);
  });
}

let started = false;
/** Start filling (the app calls this once): nothing happens unless the flag is on and the native engine is there. */
export function startNativeReads(): void {
  if (started || !nativeReadsOn()) return;
  started = true;
  const on = () => nativeEngine.ready();
  nativeReadsFiller((s) => { if (on()) fill(s); });
  const town = (st: ReturnType<typeof useStore.getState>) => {
    if (st.parcels) nativeReadsTown(st.parcels, (st.adjacency ?? null) as Record<string, string[]> | null, () => useStore.getState().game?.cutOrder?.length ?? 0);
  };
  town(useStore.getState());
  // the state on screen: a read that takes no state (its arguments a lender, an econ, a record of the state's) is
  // read on it; without this every such read answered in TypeScript ("no state")
  ifaceState(useStore.getState().game);
  useStore.subscribe((st, prev) => {
    if (st.game !== prev.game) ifaceState(st.game);
    if (st.parcels !== prev.parcels || st.adjacency !== prev.adjacency) town(st);
    if (on() && st.game && (st.game !== prev.game || (prev.advancing && !st.advancing))) fill(st.game);
  });
}

/** A screen that reads through the cache: renders again when a fill lands. Returns the cache's version (a memo key). */
export function useNativeReads(): number {
  const [v, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => (nativeReadsOn() ? nativeReadsSubscribe(bump) : undefined), []);
  return v;
}
