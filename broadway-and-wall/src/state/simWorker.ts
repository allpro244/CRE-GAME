/**
 * THE MONTH, OFF THE MAIN THREAD.
 *
 * A tick is 50–200ms of engine work on a standard City, and more on a Great
 * City or late in a campaign. Run on the page's own thread it froze the map
 * for that long at every month turn — the camera stopped, the cranes stopped,
 * and Play read as a stutter once a second. Here the same engine runs in a
 * worker: the page keeps drawing while the month closes, and only the finished
 * state comes back.
 *
 * Nothing about the month changes. The engine is deterministic, never writes
 * to the parcel table, and keeps its caches on object identity, so a tick on a
 * structured copy of the state is the same tick (measured: byte-identical
 * JSON against an in-place tick). See state/simClient.ts for the page's side.
 *
 * The registers (households.a, economy.f, economy.L.slot) are typed-array
 * columns, about 1.6 MB on a standard City. On the way back their buffers are
 * TRANSFERRED rather than copied: the worker never reads a state again once it
 * has posted it, so it can hand the memory over. They are not transferred on
 * the way in, because the page keeps drawing from the state it sent.
 * test/worker-determinism.mjs runs this file under Node's worker_threads and
 * checks 24 months against the same months on one thread, byte for byte.
 */
import { advanceMonthWith, advanceUntilAttention, advanceUntilAttentionWith, type MonthHelpers } from "@/engine/sim";
import { helperShards } from "@/shared/sim";
import { landPricesFor } from "@/engine/value";
import { engineRs, useRustEngine } from "@/engine/landRs";
import { engineSwitch } from "@/engine/engineSwitch";
import type { Econ, GameState } from "@/shared/engineTypes";
import { installRsDrive, type RsDrive } from "@/engine/rsDrive";
import { loadTypedEngine, type TypedEngine } from "@/engine-rs/typed";
import type { ParcelRecord, ParcelTable } from "@/data/types";

type Town = { id: number; parcels: ParcelTable; bbls: string[]; adjacency: Record<string, string[]> | null };
export type SimRequest =
  | { type: "town"; town: Town }
  | { type: "month"; id: number; town: number; s: GameState }
  | { type: "span"; id: number; town: number; s: GameState; cap: number; seen?: string[] }
  /** this worker is a helper: answer land-price asks on `port` (ENGINE_SPEED_OPTIONS.md, option 2 step 1) */
  | { type: "helper"; port: MessagePort }
  /** this worker closes months: these ports are helpers it may ask */
  | { type: "helpers"; ports: MessagePort[] }
  /** `?engine=rs`: the ported pieces run in the Rust engine (RUST_PORT_PLAN.md); sent before anything else */
  | { type: "engine"; rs: boolean };
type HelperAsk = { id: number; recs: ParcelRecord[]; econ: Econ };
type HelperReply = { id: number; psf: Float64Array | null };
/** `helped`: helper shards answered in this worker so far (option 2 step 1; the page shows it as __sim.helped()) */
/** `engine`: the Rust engine's version once it has loaded here, "ts" while the switch is off (the page shows it as __sim.engine()) */
/** `text`: Rust's own text of the month's state where the month ended held in Rust (`?engine=rs`): the page's engine
 *  holds it as it is (iface/runtime.ts ifaceAdopt), with no stringify of the state on the page's thread. */
export type SimReply = { id: number; s?: GameState; span?: ReturnType<typeof advanceUntilAttention>; text?: string; err?: string; helped?: number; engine?: string };

let town: Town | null = null;
/**
 * `?engine=rs`'s month (RUST_PORT_PLAN.md phase 4): the typed Rust engine, fetched once, drives every ported step
 * with the state held in Rust between them (engine/rsDrive.ts), installed for the town this worker plays. Without
 * the typed build beside the page the month stays TypeScript and says so (`engineName`).
 */
let typed: Promise<TypedEngine | null> | null = null;
let drive: RsDrive | null = null;
let driveTown: number | null = null;
async function driveFor(t: Town): Promise<RsDrive | null> {
  if (!typed) return null;
  const te = await typed;
  if (!te) return null;
  if (drive && driveTown === t.id) return drive;
  drive?.uninstall();
  drive = installRsDrive(te.rs, { parcels: () => t.parcels, bbls: () => t.bbls }, t.adjacency, { held: true });
  driveTown = t.id;
  return drive;
}

/** The buffers behind the state's register columns, each once. */
export function registerBuffers(s: GameState | undefined): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  const take = (cols: unknown) => {
    if (!cols || typeof cols !== "object") return;
    for (const v of Object.values(cols)) {
      if (ArrayBuffer.isView(v) && v.buffer instanceof ArrayBuffer) out.add(v.buffer);
    }
  };
  if (s) {
    take(s.households?.a);
    take(s.economy?.f);
    take(s.economy?.L?.slot);
  }
  return [...out];
}

let engineName = "ts";
const post = (r: SimReply) => (self as unknown as Worker).postMessage({ ...r, helped: helperShards.answered, engine: engineName }, registerBuffers(r.s ?? r.span?.s));

/**
 * HELPERS: the cores beside this one (option 2 step 1). The page starts a few
 * more of these workers as helpers and hands this one a port to each. As the
 * firms' turn opens the month asks them to price shards of the town's lots
 * (sim.ts MonthHelpers); a helper that does not answer in time is dropped for
 * the session and its lots are priced here when read — the same numbers.
 */
const HELPER_PATIENCE_MS = 20_000;
let helpers: MonthHelpers | null = null;
function helpersOver(ports: MessagePort[]): MonthHelpers | null {
  const live = [...ports];
  const waiting = new Map<number, (psf: Float64Array | null) => void>();
  let ask = 0;
  for (const p of live) {
    p.onmessage = (e: MessageEvent<HelperReply>) => { const ok = waiting.get(e.data.id); waiting.delete(e.data.id); ok?.(e.data.psf); };
  }
  const h: MonthHelpers = {
    n: live.length,
    landPrices(i, recs, econ) {
      const port = live[i % live.length];
      if (!port) return Promise.resolve(null);
      const id = ++ask;
      return new Promise((ok) => {
        const timer = setTimeout(() => {
          if (!waiting.delete(id)) return;
          // a helper that has gone quiet is not asked again
          const k = live.indexOf(port);
          if (k >= 0) { live.splice(k, 1); h.n = live.length; }
          ok(null);
        }, HELPER_PATIENCE_MS);
        waiting.set(id, (psf) => { clearTimeout(timer); ok(psf); });
        port.postMessage({ id, recs, econ } satisfies HelperAsk);
      });
    },
  };
  return live.length ? h : null;
}
function serveAsHelper(port: MessagePort) {
  port.onmessage = (e: MessageEvent<HelperAsk>) => {
    let psf: Float64Array | null = null;
    try { psf = (engineSwitch.landPrices ?? landPricesFor)(e.data.recs, e.data.econ); } catch { psf = null; }
    port.postMessage({ id: e.data.id, psf } satisfies HelperReply, psf ? [psf.buffer] : []);
  };
}

self.onmessage = async (e: MessageEvent<SimRequest>) => {
  const m = e.data;
  if (m.type === "engine") {
    useRustEngine(m.rs);
    // loaded now, so a WebAssembly that fails shows at once (the month then fails with it, as a broken worker does)
    engineName = m.rs ? "rs " + engineRs().version() : "ts";
    if (m.rs && !typed) {
      typed = loadTypedEngine();
      void typed.then((te) => { engineName += te ? `, month in Rust (typed ${(te.bytes / 1e6).toFixed(1)} MB)` : ", month in TypeScript (no typed build)"; });
    }
    return;
  }
  if (m.type === "town") { town = m.town; return; }
  if (m.type === "helper") { serveAsHelper(m.port); return; }
  if (m.type === "helpers") { helpers = helpersOver(m.ports); return; }
  if (!town || town.id !== m.town) { post({ id: m.id, err: "town not loaded" }); return; }
  const t = town;
  try {
    // `m.s` is this worker's own copy, fresh off postMessage and never read
    // again: the month runs on it in place (`owned`), not on a copy of it
    const d = await driveFor(t);
    if (m.type === "month") {
      const s = await advanceMonthWith(m.s, t.parcels, t.bbls, t.adjacency, helpers, true);
      const text = d?.release(s);
      post({ id: m.id, s, text });
    } else {
      const span = await advanceUntilAttentionWith(m.s, t.parcels, t.bbls, t.adjacency, m.cap, m.seen, helpers, true);
      const text = span?.s ? d?.release(span.s) : undefined;
      post({ id: m.id, span, text });
    }
  } catch (err) {
    post({ id: m.id, err: String((err as Error)?.stack ?? err) });
  }
};
