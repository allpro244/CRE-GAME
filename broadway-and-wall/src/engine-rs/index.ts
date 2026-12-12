/**
 * THE BRIDGE TO THE RUST ENGINE (RUST_PORT_PLAN.md, phase 0).
 *
 * The engine's WebAssembly (engine-rs/, built by `pnpm engine:rs` into
 * ./pkg) loads in three places, all through this one function: the sim
 * worker (state/simWorker.ts), Node (test/.engine.mjs, for test/ and tools/)
 * and the one-file playable, where it is inlined as base64 like the sim
 * worker itself. It is instantiated synchronously, on first use, which a
 * browser allows only off the page's thread: only the sim workers call it.
 *
 * Off by default. `?engine=rs` (the page) or `BW_ENGINE=rs` (Node) turns the
 * switch on (`engineSwitch`, engine/engineSwitch.ts); nothing reads the Rust
 * engine unless it is on.
 */
import * as rs from "./pkg/engine_rs.js";
import { WASM_B64 } from "./pkg/wasm";

export type EngineRs = typeof rs;
let ready: EngineRs | null = null;

function bytesOf(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The Rust engine, instantiated on first call. */
export function engineRs(): EngineRs {
  if (!ready) {
    rs.initSync({ module: bytesOf(WASM_B64) });
    ready = rs;
  }
  return ready;
}
