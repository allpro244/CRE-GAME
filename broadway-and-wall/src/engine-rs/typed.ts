/**
 * THE TYPED RUST ENGINE FOR THE PAGE (RUST_PORT_PLAN.md phase 4, the switch-on). The month's ported steps need the
 * build with the game state's types (engine-rs, cargo feature typed-state), about 13 MB of WebAssembly: too big to
 * inline like the phase-1 pkg (./pkg), so the sim worker fetches it at run time from beside the page
 * (`pnpm engine:rs --typed-web` writes it to public/engine-rs-typed/; it is never committed and no shipped build
 * carries it). Only a sim worker under `?engine=rs` calls this.
 *
 * Null when it is not there or will not load: the month then runs in TypeScript, as it does without the switch.
 */
import type { RsEngine } from "@/shared/types/engine/rsDrive";

/** Where the typed build is served from, beside the page. */
export function typedEngineBase(): string {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
  return `${base.endsWith("/") ? base : base + "/"}engine-rs-typed/`;
}

export interface TypedEngine { rs: RsEngine; bytes: number }

/** Fetch and instantiate the typed engine (wasm-bindgen's web glue), or null. */
export async function loadTypedEngine(base = typedEngineBase()): Promise<TypedEngine | null> {
  try {
    const res = await fetch(`${base}engine_rs_bg.wasm`);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const mod = await import(/* @vite-ignore */ `${base}engine_rs.js`) as { default: (o: { module_or_path: BufferSource }) => Promise<unknown> } & RsEngine;
    await mod.default({ module_or_path: buf });
    return { rs: mod, bytes: buf.byteLength };
  } catch {
    return null;
  }
}
