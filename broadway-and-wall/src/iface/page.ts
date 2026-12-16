/**
 * THE INTERFACE SWITCH ON THE PAGE (RUST_PORT_PLAN.md, the interface switch, PR 4). Loaded only under
 * `?iface=rs|shadow` (main.tsx imports it dynamically, so the shipped page never fetches it): the typed Rust engine
 * is fetched from beside the page (`pnpm engine:rs --typed-web`, never shipped) and instantiated asynchronously,
 * which the page's own thread allows; until it is ready, and if it is not there, every call answers in TypeScript.
 * The switch follows the store's `game` and answers on its town.
 */
import { ifaceMode, ifaceState, install, type IfaceEngine } from "./runtime";
import { loadTypedEngine, typedEngineBase } from "@/engine-rs/typed";
import { engineLog } from "@/godot/engineClient";
import { useStore } from "@/state/store";

export async function startIface(): Promise<void> {
  if (ifaceMode() === "ts") return;
  ifaceState(useStore.getState().game);
  useStore.subscribe((st) => ifaceState(st.game));
  const t0 = performance.now();
  const e = await loadTypedEngine();
  if (!e) {
    console.warn("iface: no typed engine beside the page (pnpm engine:rs --typed-web): every call answers in TypeScript");
    engineLog({ t: "eng-log", text: `the page's Rust did not load from ${typedEngineBase()}: reads and actions answer in TypeScript` });
    return;
  }
  install(e.rs as unknown as IfaceEngine, {
    parcels: () => useStore.getState().parcels!,
    adjacency: () => useStore.getState().adjacency,
    cuts: () => useStore.getState().game?.cutOrder?.length ?? 0,
  });
  console.info(`iface: ${ifaceMode()} on, the typed engine (${(e.bytes / 1e6).toFixed(1)} MB) ready in ${Math.round(performance.now() - t0)} ms`);
  engineLog({ t: "eng-log", text: `the page's Rust (?iface=${ifaceMode()}) loaded from ${typedEngineBase()}: ${(e.bytes / 1e6).toFixed(1)} MB in ${Math.round(performance.now() - t0)} ms` });
}
