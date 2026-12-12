/**
 * WHICH ENGINE RUNS THE PORTED PIECES (RUST_PORT_PLAN.md).
 *
 * Off by default: the TypeScript engine runs everything. On, the pieces that
 * have been ported to Rust and proved identical run there instead
 * (engine-rs/, loaded through src/engine-rs/index.ts). The page turns it on
 * with `?engine=rs` (state/simClient.ts tells each sim worker); Node with
 * `BW_ENGINE=rs`. A piece only reads it once its parity proof has landed.
 *
 * The ported pieces hang here as hooks, set by engine/landRs.ts when the
 * switch is on (in the sim worker, the helper cores and Node), so the engine
 * reads a hook and never imports the Rust build itself: the page's own
 * bundle, which never runs a month, does not carry the WebAssembly.
 */
import type { Econ } from "./types";
import type { ParcelRecord } from "@/data/types";

const nodeEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
export const engineSwitch: {
  rs: boolean;
  /** Phase 1: the land prices of a run of lots, value for value value.ts landPricesFor (engine/landRs.ts). */
  landPrices: ((recs: readonly ParcelRecord[], econ: Econ) => Float64Array) | null;
} = { rs: nodeEnv?.BW_ENGINE === "rs", landPrices: null };
