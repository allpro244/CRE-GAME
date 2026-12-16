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
import type { Econ, GameState } from "./types";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { rustAsked } from "./rustSetting";

const nodeEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
export const engineSwitch: {
  rs: boolean;
  /** Phase 1: the land prices of a run of lots, value for value value.ts landPricesFor (engine/landRs.ts). */
  landPrices: ((recs: readonly ParcelRecord[], econ: Econ) => Float64Array) | null;
  /**
   * Phase 1: one lot's land price, value for value value.ts readLand, or
   * undefined when it cannot cross (TypeScript prices it). `market` is an
   * object that stands for this market while it lasts (value.ts LAND_CTX), so
   * the market crosses once for every lot priced on it.
   */
  landPrice: ((rec: ParcelRecord, econ: Econ, market: object) => number | undefined) | null;
  /**
   * Phase 1: every scheme value.ts residualCoreOf tries on one lot at today's
   * rents, with its pro forma's lines (engine-rs land_schemes), or undefined
   * when it cannot cross. `market` as for `landPrice`.
   */
  landSchemes: ((rec: ParcelRecord, econ: Econ, market: object) => Float64Array | undefined) | null;
  /**
   * Phase 5: a save's cut lots put into `parcels` (and `bbls`) by the Rust engine, whose table is the table of record
   * for cuts (engine/rsDrive.ts rsCutter, set where a driver is installed: the sim worker, a harness). Null: TypeScript
   * cuts the table itself (sim.ts restoreCuts), as on the page, which carries no WebAssembly.
   */
  cuts: ((s: GameState, parcels: ParcelTable, bbls?: string[]) => string[]) | null;
} = { rs: nodeEnv?.BW_ENGINE === "rs" || (nodeEnv?.BW_ENGINE !== "ts" && rustAsked()), landPrices: null, landPrice: null, landSchemes: null, cuts: null };
