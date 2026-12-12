/**
 * WHICH ENGINE RUNS THE PORTED PIECES (RUST_PORT_PLAN.md).
 *
 * Off by default: the TypeScript engine runs everything. On, the pieces that
 * have been ported to Rust and proved identical run there instead
 * (engine-rs/, loaded through src/engine-rs/index.ts). The page turns it on
 * with `?engine=rs` (state/simClient.ts tells each sim worker); Node with
 * `BW_ENGINE=rs`. A piece only reads it once its parity proof has landed.
 */
const nodeEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
export const engineSwitch: { rs: boolean } = { rs: nodeEnv?.BW_ENGINE === "rs" };
export { engineRs } from "../engine-rs";
