/**
 * THE PAGE'S SIDE OF THE SIM WORKER (state/simWorker.ts).
 *
 * The town — parcels, the lot list, adjacency — goes over once, when the
 * table first appears or changes. Each month then sends the state and gets
 * the next one back; the copy each way costs single-digit milliseconds
 * against a tick of tens to hundreds.
 *
 * If a worker cannot be started (an old browser, a locked-down page) or one
 * fails mid-month, the same engine call runs here instead, as it always did:
 * a month is never lost to the worker, only made slower.
 *
 * `?simworker=off` on the page's address runs every month here on purpose,
 * for measuring the page with and without the worker. `simWhere()` says
 * where the last month ran (window.__sim, for headless checks).
 *
 * THE NEXT MONTH IS CLOSED AHEAD (2026-11-20). While the player reads month
 * N, a second worker closes N+1 from exactly the state the page holds. If the
 * player presses Advance on that same state — the same object; the store only
 * ever replaces `game`, never edits it — the month is already there. If they
 * did anything (a lease, a bid, a load), the state is a different object and
 * the guess is dropped unread; the month is closed from what is there, as
 * before. advanceMonth is a pure function of the state and the town (it
 * writes nothing back into the parcel table — measured — and a month re-run
 * from the same state is byte-identical), so a month closed ahead is the
 * month that would have been closed: nothing about the game changes, only
 * when the waiting happens. A guess that is dropped also hands the ahead
 * worker the page's parcel table again (dropGuess), so lots a dropped month
 * cut can never reach a real one. `?simahead=off` turns it off.
 */
import SimWorker from "./simWorker?worker&inline";
import { advanceMonth, advanceUntilAttention } from "@/engine/sim";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import type { SimReply, SimRequest } from "./simWorker";
import { finishNativeMonth, forgetLaneTown, nativeMonth, nativeMonthAhead, nativeSpan } from "@/engine/nativeMonth";
import { rustAsked } from "@/engine/rustSetting";
import { engineLog, nativeEngine } from "@/godot/engineClient";
import { ifaceAdopt, ifaceMode } from "@/iface/runtime";

type Adj = Record<string, string[]> | null;
type Span = ReturnType<typeof advanceUntilAttention>;

let where: "worker" | "ahead" | "page" | "native" | "native-ahead" | "none" = "none";
/** How long the page waited for the last month's state, ms (headless checks: window.__sim.waited()). */
let waited = 0;
/** Helper shards the month's workers report answered (state/simWorker.ts `helped`), the most any lane has said. */
let helped = 0;
/** Which engine the month's worker says it runs: "ts", or "rs <version>" under `?engine=rs` (RUST_PORT_PLAN.md). */
let engineName = "ts";
/** Where the last month was closed: in the sim worker, ahead of time in the second worker, on the page, or none yet. */
export const simWhere = () => where;
if (typeof window !== "undefined") (window as unknown as { __sim?: { where: () => string; waited: () => number; helpers: () => number; helped: () => number; engine: () => string } }).__sim = { where: simWhere, waited: () => waited, helpers: () => helperPool?.length ?? 0, helped: () => helped, engine: () => engineName };

function flagOff(name: string): boolean {
  try { return new URLSearchParams(location.search).get(name) === "off"; } catch { return false; }
}
const workerOff = () => flagOff("simworker");
/** `?engine=rs`: the sim workers run the ported pieces in the Rust engine (off by default; engine/engineSwitch.ts). */
function engineRsAsked(): boolean {
  // `?engine=rs|ts` where given; else the one setting (engine/rustSetting.ts)
  let e: string | null = null;
  try { e = new URLSearchParams(location.search).get("engine"); } catch { e = null; }
  return e === "rs" || (e !== "ts" && rustAsked());
}
/** A sim worker, told which engine to run before anything else. */
function newSimWorker(): Worker {
  const w = new SimWorker();
  if (engineRsAsked()) w.postMessage({ type: "engine", rs: true } satisfies SimRequest);
  return w;
}
let seq = 0;
// which parcel table a worker holds, by identity; a new town re-sends it
const towns = new WeakMap<ParcelTable, number>();

/** One sim worker and its own bookkeeping: the month's worker, and the one that closes the next month ahead. */
type Lane = {
  w: Worker | null | undefined;
  waiting: Map<number, { ok: (r: SimReply) => void; fail: (e: unknown) => void }>;
  townSent: number;
};
const main: Lane = { w: undefined, waiting: new Map(), townSent: 0 };
const ahead: Lane = { w: undefined, waiting: new Map(), townSent: 0 };

function failAll(lane: Lane, why: unknown) {
  for (const w of lane.waiting.values()) w.fail(why);
  lane.waiting.clear();
}

/**
 * HELPER CORES (option 2 step 1, ENGINE_SPEED_OPTIONS.md). A few more sim
 * workers, started once and shared by both lanes, that price the town's lots
 * as the firms' turn opens; the month is the same month with or without them
 * (test/helpers-determinism.mjs). One per core left over after the page, the
 * month's worker and the ahead worker, up to seven: on an 8-core, 16-thread
 * desktop chip that is seven; on a 4-thread laptop, one. `?helpers=off` turns
 * them off; `?helpers=N` asks for N.
 */
let helperPool: Worker[] | null = null;
function helperCount(): number {
  let asked: string | null = null;
  try { asked = new URLSearchParams(location.search).get("helpers"); } catch { /* no page */ }
  if (asked === "off") return 0;
  if (asked !== null && Number.isFinite(Number(asked))) return Math.max(0, Math.min(15, Math.floor(Number(asked))));
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 2 : 2;
  return Math.max(0, Math.min(7, cores - 3));
}
function helpersFor(w: Worker): void {
  if (!helperPool) {
    helperPool = [];
    const n = helperCount();
    for (let i = 0; i < n; i++) {
      try {
        const h = newSimWorker();
        // a helper that fails is simply not there: the month's worker stops asking it when it goes quiet
        h.onerror = (e) => { e.preventDefault?.(); };
        helperPool.push(h);
      } catch { break; }
    }
  }
  if (!helperPool.length) return;
  const ports: MessagePort[] = [];
  for (const h of helperPool) {
    const ch = new MessageChannel();
    h.postMessage({ type: "helper", port: ch.port1 } satisfies SimRequest, [ch.port1]);
    ports.push(ch.port2);
  }
  w.postMessage({ type: "helpers", ports } satisfies SimRequest, ports);
}

function getWorker(lane: Lane = main): Worker | null {
  if (lane.w !== undefined) return lane.w;
  if (typeof Worker === "undefined" || workerOff() || (lane === ahead && flagOff("simahead"))) { lane.w = null; return null; }
  try {
    const w = newSimWorker();
    w.onmessage = (e: MessageEvent<SimReply>) => {
      const p = lane.waiting.get(e.data.id);
      if (!p) return;
      lane.waiting.delete(e.data.id);
      if (e.data.helped !== undefined) helped = Math.max(helped, e.data.helped);
      if (e.data.engine !== undefined) engineName = e.data.engine;
      if (e.data.err) p.fail(new Error(e.data.err));
      else p.ok(e.data);
    };
    // a worker that dies (failed to load, out of memory) is retired for the
    // session; everything after runs on the page (or, for the ahead lane, not at all)
    w.onerror = (e) => { e.preventDefault?.(); lane.w = null; failAll(lane, e.message || "sim worker failed"); w.terminate(); };
    lane.w = w;
    helpersFor(w);
  } catch {
    lane.w = null;
  }
  return lane.w;
}

function send(lane: Lane, w: Worker, parcels: ParcelTable, bbls: string[], adjacency: Adj, req: (town: number, id: number) => SimRequest): Promise<SimReply> {
  let id = towns.get(parcels);
  if (id === undefined) { id = ++seq; towns.set(parcels, id); }
  if (lane.townSent !== id) {
    w.postMessage({ type: "town", town: { id, parcels, bbls, adjacency } } satisfies SimRequest);
    lane.townSent = id;
  }
  const n = ++seq;
  return new Promise<SimReply>((ok, fail) => {
    lane.waiting.set(n, { ok, fail });
    w.postMessage(req(id!, n));
  });
}

/** Rust's own text of a state a worker played (SimReply.text), for the page's engine to hold without a stringify. */
const rustText = new WeakMap<GameState, string>();
/** The month being closed ahead: from which state, on which town. */
let next: { from: GameState; parcels: ParcelTable; p: Promise<GameState | null> } | null = null;

/** Start closing the month after `s` in the ahead lane, if there is one. */
function closeAhead(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Adj) {
  if (next) dropGuess();
  if (s.gameOver) return;
  const w = getWorker(ahead);
  if (!w) return;
  const p = send(ahead, w, parcels, bbls, adjacency, (town, id) => ({ type: "month", id, town, s }))
    .then((r) => { if (r.s && r.text) rustText.set(r.s, r.text); return r.s ?? null; }, () => null);
  next = { from: s, parcels, p };
}

/**
 * A guess thrown away. Its month may have finished a plat or a split and cut
 * lots into the ahead worker's parcel table that no real month has cut; the
 * engine replays the state's own cuts each month (sim.ts restoreCuts) but
 * cannot un-cut extra ones. So the ahead worker is retired and the next guess
 * starts a fresh one, handed the page's table — which only ever holds the
 * cuts of real months.
 */
function dropGuess() {
  next = null;
  // A worker cannot be interrupted mid-month: left running, a dropped guess
  // would hold the lane and the next guess (and the click that waits on it)
  // queues behind a month nobody will read. So the ahead worker is retired
  // and the next guess starts a fresh one with the page's table.
  if (ahead.w) { ahead.w.terminate(); failAll(ahead, "guess dropped"); }
  ahead.w = undefined;
  ahead.townSent = 0;
}

/**
 * Close the month after the page's settled state, ahead of the click
 * (state/store.ts calls this a moment after `game` stops changing).
 * Nothing if that month is already being closed.
 */
export function primeAhead(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Adj) {
  if (nativeEngine.ready()) { primeNativeAhead(s, parcels, adjacency); return; }   // the native engine's own month ahead
  if (next && next.from === s && next.parcels === parcels) return;
  closeAhead(s, parcels, bbls, adjacency);
}

/**
 * THE NATIVE MONTH AHEAD (CPU_USE_REPORT.md fix 2): the month after the page's settled state, played on the native
 * engine's second thread (lane 1) while the player reads; a Month click on that very state takes its text. Any change
 * to the state drops it (and the lane's town: its month may have cut lots no real month has).
 */
let nativeNext: { from: GameState; parcels: ParcelTable; p: Promise<string | null> } | null = null;
function dropNativeGuess() {
  if (!nativeNext) return;
  nativeNext = null;
  forgetLaneTown(1);
}
function primeNativeAhead(s: GameState, parcels: ParcelTable, adjacency: Adj) {
  if (nativeNext && nativeNext.from === s && nativeNext.parcels === parcels) return;
  dropNativeGuess();
  if (s.gameOver || flagOff("simahead")) return;
  const p = nativeMonthAhead(s, parcels, adjacency, (c, a, b, n) => nativeEngine.call(c, a, b, n, false, 1)).catch(() => null);
  nativeNext = { from: s, parcels, p };
}

/** One month, off the page's thread where it can be. */
export async function monthOffThread(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Adj): Promise<GameState> {
  const t0 = performance.now();
  try { return await monthCore(s, parcels, bbls, adjacency); } finally { waited = Math.round(performance.now() - t0); }
}
/**
 * The desktop build's one copy: the native month's state goes into the page's engine (the interface switch's
 * WebAssembly, `?iface=rs`), so the screens' reads and the player's actions answer on that state with no second
 * crossing. So does a worker's month that ended held in Rust (its reply's `text`): ~65 ms of stringify on the
 * page's thread a month saved (RUST_PORT_PLAN.md, the switch-on's item 5). Nothing when the switch is off.
 */
const adoptInPage = (s: GameState, text: string) => { if (ifaceMode() !== "ts") ifaceAdopt(s, text); };

async function monthCore(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Adj): Promise<GameState> {
  // THE DESKTOP APP'S NATIVE ENGINE (Godot started with --native-engine; RUST_PORT_PLAN.md phase 6): the month runs
  // natively in Godot's process. Off everywhere else; a month it cannot play runs below, as before.
  if (nativeEngine.ready()) {
    try {
      const t0 = performance.now();
      // the month ahead, if it was played from this very state; anything else it was is dropped
      const guess = nativeNext && nativeNext.from === s && nativeNext.parcels === parcels ? nativeNext.p : null;
      if (guess) nativeNext = null; else dropNativeGuess();
      const text = guess ? await guess : null;
      if (guess && text === null) forgetLaneTown(1);
      let r: GameState;
      if (text !== null) { r = finishNativeMonth(text, parcels, bbls); adoptInPage(r, text); where = "native-ahead"; }
      else { r = await nativeMonth(s, parcels, bbls, adjacency, (c, a, b, n) => nativeEngine.call(c, a, b, n), adoptInPage); where = "native"; }
      engineLog({ t: "eng-month", where: "native", ahead: text !== null, month: r.month, ms: Math.round(performance.now() - t0) });
      return r;
    } catch (e) {
      const why = String((e as Error)?.message ?? e);
      console.warn("The native engine could not play this month; it runs here:", why);
      engineLog({ t: "eng-month", where: "page", why: why.slice(0, 160) });
    }
  }
  // Already closed ahead from this very state?
  const ready = next && next.from === s && next.parcels === parcels ? next.p : null;
  if (next && !ready) dropGuess();
  next = null;
  if (ready) {
    const r = await ready;
    if (r) { where = "ahead"; const text = rustText.get(r); if (text) adoptInPage(r, text); return r; }
  }
  const w = getWorker();
  if (w) {
    try {
      const r = await send(main, w, parcels, bbls, adjacency, (town, id) => ({ type: "month", id, town, s }));
      if (r.s) { where = "worker"; if (r.text) adoptInPage(r.s, r.text); return r.s; }
    } catch (e) { console.warn("Sim worker failed; this month runs on the page:", String((e as Error)?.message ?? e)); }
  }
  where = "page";
  return advanceMonth(s, parcels, bbls, adjacency);
}

/** Up to `cap` months, stopping where advanceUntilAttention stops, off the page's thread where it can be. */
export async function spanOffThread(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Adj, cap: number, seen?: string[]): Promise<Span> {
  // the desktop app's native engine (as monthCore): the span's months natively, the same stop
  if (nativeEngine.ready()) {
    try {
      const t0 = performance.now();
      const r = await nativeSpan(s, parcels, bbls, adjacency, cap, seen, (c, a, b, n) => nativeEngine.call(c, a, b, n), adoptInPage);
      where = "native";
      engineLog({ t: "eng-month", where: "native", months: r.months, month: r.s.month, ms: Math.round(performance.now() - t0) });
      return r;
    } catch (e) {
      const why = String((e as Error)?.message ?? e);
      console.warn("The native engine could not play this span; it runs here:", why);
      engineLog({ t: "eng-month", where: "page", why: why.slice(0, 160) });
    }
  }
  const w = getWorker();
  if (w) {
    try {
      const r = await send(main, w, parcels, bbls, adjacency, (town, id) => ({ type: "span", id, town, s, cap, seen }));
      if (r.span) { where = "worker"; if (r.text && r.span.s) adoptInPage(r.span.s, r.text); return r.span; }
    } catch { /* fall through */ }
  }
  where = "page";
  return advanceUntilAttention(s, parcels, bbls, adjacency, cap, seen);
}
