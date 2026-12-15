/**
 * THE INTERFACE SWITCH (RUST_PORT_PLAN.md, the interface switch): the screens' calls into the engine, answered by
 * Rust's action entry or by TypeScript.
 *
 * `?iface=ts|rs|shadow` on the page, `BW_IFACE` in Node; `ts` by default:
 *   ts      every call is TypeScript's own function: `via` hands back the function itself, so off costs nothing;
 *   rs      a call Rust answers goes to Rust, the rest to TypeScript;
 *   shadow  both run, the game takes TypeScript's answer, and every difference is reported.
 *
 * The wrappers are generated (src/iface/gen, tools/rs-iface-gen.mjs) and the interface reaches them through
 * vite.config.ts's plugin, so no screen imports this file. The Rust module is handed in (`install`), never
 * imported: the page bundle carries no WebAssembly.
 */

export type Mode = "ts" | "rs" | "shadow";
/** How an argument crosses: the held state, the town (Rust holds it), a reference into the held state, or JSON. */
export type ArgKind = "state" | "parcels" | "adj" | "econ" | "rec" | "holding" | "json";
/** A wrapped function as its signature reads (tools/rs-iface-gen.mjs). */
export interface Spec {
  /** "state": returns the state (a setter); "act": returns `{ s, err?, msg?, ... }`; "read": anything else */
  ret: "state" | "act" | "read";
  args: ArgKind[];
}

function modeAsked(): Mode {
  let m: string | null | undefined;
  try { m = new URLSearchParams(globalThis.location?.search ?? "").get("iface"); } catch { m = null; }
  m ??= (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.BW_IFACE;
  return m === "rs" || m === "shadow" ? m : "ts";
}
/** Read once, when the wrappers are made: `ts` makes them the engine's own functions. */
const MODE: Mode = modeAsked();
export const ifaceMode = (): Mode => MODE;

/** Per function: how often the interface called it, and why a call did not reach Rust. */
export interface Count { calls: number; fell: Record<string, number> }
const counts = new Map<string, Count>();
const countOf = (name: string): Count => counts.get(name) ?? counts.set(name, { calls: 0, fell: {} }).get(name)!;
/** What the switch saw, per function (window.__iface.report()). */
export function ifaceReport(): Record<string, Count> {
  return Object.fromEntries([...counts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => [k, { calls: v.calls, fell: { ...v.fell } }]));
}
export function ifaceReset(): void { counts.clear(); }

/** The Rust engine the switch calls (the typed build); none until the page or a harness installs it. */
let engine: unknown = null;
export function install(rs: unknown): void { engine = rs; }

/** test/rs-iface.mjs: every wrapper calls the engine's function directly (TypeScript's answer, on the same engine). */
let bypass = false;
export function ifaceBypass(on: boolean): void { bypass = on; }

/**
 * THE WRAPPER: the engine's own function under `ts`. Under `rs` and `shadow` a call is counted and answered by
 * TypeScript until the crossing lands (the next PR); `spec` says how it will cross.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function via<F extends (...a: any[]) => any>(name: string, fn: F, spec: Spec): F {
  if (MODE === "ts") return fn;
  void spec;
  return ((...a: Parameters<F>) => {
    if (bypass) return fn(...a);
    const c = countOf(name);
    c.calls++;
    const why = engine ? "not yet crossing" : "no engine";
    c.fell[why] = (c.fell[why] ?? 0) + 1;
    return fn(...a);
  }) as F;
}

if (typeof window !== "undefined" && MODE !== "ts")
  (window as unknown as { __iface?: object }).__iface = { mode: ifaceMode, report: ifaceReport, reset: ifaceReset };
