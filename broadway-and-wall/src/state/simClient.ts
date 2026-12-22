/**
 * THE PAGE'S MONTH: played by the native engine (engine-rs in Godot's process, engine-gd), the only engine the game
 * has (TS_RETIRE_PLAN.md step 5: the TypeScript month and its workers are gone). With no native engine (a plain
 * browser page) the month cannot run: monthOffThread and spanOffThread throw, and the store says so.
 *
 * THE NEXT MONTH IS CLOSED AHEAD (CPU_USE_REPORT.md fix 2). While the player reads month N, the engine's second
 * thread (lane 1) plays N+1 from exactly the state the page holds. If the player presses Month on that same state
 * (the same object; the store only ever replaces `game`, never edits it) the month is already there. Anything else
 * drops the guess unread, and with it lane 1's town (its month may have cut lots no real month has).
 * `?simahead=off` turns it off. `simWhere()` says where the last month ran (window.__sim, for headless checks).
 */
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { finishNativeMonth, forgetLaneTown, nativeMonth, nativeMonthAhead, nativeSpan, type EngineCall } from "@/state/nativeMonth";
import { engineLog, nativeEngine } from "@/godot/engineClient";
import { ifaceAdopt } from "@/iface/runtime";

type Adj = Record<string, string[]> | null;
type Span = { s: GameState; months: number; reason: string | null; key?: string; critical?: boolean };

let where: "native" | "native-ahead" | "none" = "none";
/** How long the page waited for the last month's state, ms (headless checks: window.__sim.waited()). */
let waited = 0;
/** Where the last month was closed: natively, natively ahead of time, or none yet. */
export const simWhere = () => where;
if (typeof window !== "undefined") (window as unknown as { __sim?: { where: () => string; waited: () => number; engine: () => string } }).__sim = { where: simWhere, waited: () => waited, engine: () => "native" };

function flagOff(name: string): boolean {
  try { return new URLSearchParams(location.search).get(name) === "off"; } catch { return false; }
}
const lane0: EngineCall = (c, a, b, n, read) => nativeEngine.call(c, a, b, n, read);
const lane1: EngineCall = (c, a, b, n, read) => nativeEngine.call(c, a, b, n, read, 1);
function needEngine(): void {
  if (!nativeEngine.ready()) throw new Error("no engine: the month runs in the desktop app's native engine");
}

/**
 * The month after the page's settled state, played on the native engine's second thread while the player reads
 * (state/store.ts calls this a moment after `game` stops changing). Nothing without a native engine.
 */
let nativeNext: { from: GameState; parcels: ParcelTable; p: Promise<string | null> } | null = null;
export function dropNativeGuess() {
  if (!nativeNext) return;
  nativeNext = null;
  forgetLaneTown(1);
}
export function primeAhead(s: GameState, parcels: ParcelTable, _bbls: string[], adjacency: Adj) {
  if (!nativeEngine.ready()) return;
  if (nativeNext && nativeNext.from === s && nativeNext.parcels === parcels) return;
  dropNativeGuess();
  if (s.gameOver || flagOff("simahead")) return;
  const p = nativeMonthAhead(s, parcels, adjacency, lane1, lane0).catch(() => null);
  nativeNext = { from: s, parcels, p };
}

/** Runs a month on lane 0 with the lane to itself (state/nativeReads.ts holdReadsForMonth). */
type HoldLane = <T>(play: () => Promise<T>) => Promise<T>;
/** One month, played by the native engine. */
export async function monthOffThread(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Adj, hold: HoldLane): Promise<GameState> {
  const t0 = performance.now();
  try { return await monthCore(s, parcels, bbls, adjacency, hold); } finally { waited = Math.round(performance.now() - t0); }
}
/**
 * The page's typed engine (`?iface=rs` only) holds the month's state from its text, so its reads answer on it with no
 * second crossing. Nothing when there is none (ifaceAdopt answers false).
 */
const adoptInPage = (s: GameState, text: string) => { ifaceAdopt(s, text); };

async function monthCore(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Adj, hold: HoldLane): Promise<GameState> {
  needEngine();
  const t0 = performance.now();
  // the month ahead, if it was played from this very state; anything else it was is dropped
  const guess = nativeNext && nativeNext.from === s && nativeNext.parcels === parcels ? nativeNext.p : null;
  if (guess) nativeNext = null; else dropNativeGuess();
  const text = guess ? await guess : null;
  if (guess && text === null) forgetLaneTown(1);
  let r: GameState;
  if (text !== null) { r = await finishNativeMonth(text, s, parcels, bbls, lane1, 1); adoptInPage(r, text); where = "native-ahead"; }
  else { r = await hold(() => nativeMonth(s, parcels, bbls, adjacency, lane0, adoptInPage)); where = "native"; }
  engineLog({ t: "eng-month", where: "native", ahead: text !== null, month: r.month, ms: Math.round(performance.now() - t0) });
  return r;
}

/** Up to `cap` months, stopping where the engine's stop rule stops, played by the native engine. */
export async function spanOffThread(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Adj, cap: number, seen?: string[]): Promise<Span> {
  needEngine();
  dropNativeGuess();
  const t0 = performance.now();
  // Bridge waits include queueing and Godot polling. Keep them distinct from CPU time.
  let runWait = 0, stopWait = 0, stateWait = 0, stateChars = 0;
  const timed: EngineCall = async (name, ...args) => {
    const start = performance.now();
    const result = await lane0(name, ...args);
    const elapsed = performance.now() - start;
    if (name === "month_run_held") runWait += elapsed;
    if (name === "iface_call") stopWait += elapsed;
    if (name === "state_held") { stateWait += elapsed; stateChars += result.length; }
    return result;
  };
  const r = await nativeSpan(s, parcels, bbls, adjacency, cap, seen, timed, adoptInPage);
  where = "native";
  engineLog({ t: "eng-month", where: "native", months: r.months, month: r.s.month,
    run_wait_ms: Math.round(runWait), stop_wait_ms: Math.round(stopWait), state_wait_ms: Math.round(stateWait), state_chars: stateChars, ms: Math.round(performance.now() - t0) });
  return r;
}
