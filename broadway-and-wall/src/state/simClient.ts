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
import { actionsSettled } from "@/state/nativeActions";
import { finishNativeMonth, forgetLaneTown, MonthsAhead, nativeHeld, nativeMonth, nativeSpan, sameMonthAhead, type EngineCall } from "@/state/nativeMonth";
import { engineLog, nativeEngine } from "@/godot/engineClient";
import { dropStateText, ifaceAdopt } from "@/iface/runtime";
import type { RunMoney } from "@/state/moneyAhead";

type Adj = Record<string, string[]> | null;
type Span = { s: GameState; months: number; reason: string | null; key?: string; critical?: boolean; money?: RunMoney };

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
const lane2: EngineCall = (c, a, b, n, read) => nativeEngine.call(c, a, b, n, read, 2);
function needEngine(): void {
  if (!nativeEngine.ready()) throw new Error("no engine: the month runs in the desktop app's native engine");
}

/**
 * The months after the page's settled state, played on the native engine's second thread while the player reads
 * (state/store.ts calls primeAhead a moment after `game` stops changing). Nothing without a native engine.
 */
let ahead: MonthsAhead | null = null;
/** A Month click is waiting for the month ahead, or landing it: the store's change to that month is not one that drops it. */
let landing = false;
/** What the last line of months was asked with, and when it lets go of lane 1. */
let last: { seen: readonly string[]; ended: Promise<void> } | null = null;
/** What is played ahead is dropped, unless it is played from this very state. */
export function dropNativeGuess(but?: GameState | null, parcels?: ParcelTable | null) {
  if (!ahead || landing || (ahead.on === but && ahead.parcels === parcels)) return;
  ahead.drop();   // (it forgets the lane's town where a month it played had cut lots: most decisions leave the table as it was)
  ahead = null;
}
/** `seen`: the cards already shown, which do not stop a turn. */
export function primeAhead(from: GameState, parcels: ParcelTable, adjacency: Adj, seen: readonly string[]) {
  if (!nativeEngine.ready()) return;
  if (ahead?.on === from && ahead.parcels === parcels) {
    if (nativeHeld.get() === from) dropStateText();
    if (!ahead.over()) return;
    ahead.drop();   // (its last month is the one on screen, with the lots it cut)
    ahead = null;
  }
  dropNativeGuess();
  if (from.gameOver || flagOff("simahead")) return;
  ahead = new MonthsAhead(from, parcels, adjacency, seen, lane1, lane0, lane2, actionsSettled, last?.ended);
  last = { seen, ended: ahead.ended };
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
const adoptInPage = (s: GameState, text: string, said?: ReadonlyMap<string, string>) => { ifaceAdopt(s, text, said); };

async function monthCore(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Adj, hold: HoldLane): Promise<GameState> {
  needEngine();
  const t0 = performance.now();
  // the month ahead, if it was played from this very state; anything else it was is dropped
  const line = ahead && ahead.on === s && ahead.parcels === parcels ? ahead : null;
  if (!line) dropNativeGuess();
  landing = !!line;
  let r: GameState | null = null, text: string | null = null;
  try {
    const first = line && await line.first();
    // (an engine that stops as the page takes the lots this month cut: it is played again below)
    if (first) r = await finishNativeMonth(first.text, s, parcels, bbls, lane1, 1, first.key).catch(() => null);
    if (line && first && r) {
      text = first.text;
      // (the page's engine takes the month it has read ahead, before the line has the one after it read)
      adoptInPage(r, text, first.said);
      line.next(r);
      where = "native-ahead";
    } else {
      if (line) { landing = false; dropNativeGuess(); }
      r = await hold(() => nativeMonth(s, parcels, bbls, adjacency, lane0, adoptInPage));
      where = "native";
      // lane 0 holds the state that lands, so the month after it starts now: in a run of clicks the next comes at once
      if (last) primeAhead(r, parcels, adjacency, last.seen);
    }
  } finally { landing = false; }
  engineLog({ t: "eng-month", where: "native", ahead: text !== null, month: r.month, ms: Math.round(performance.now() - t0) });
  return r;
}

/** Up to `cap` months, stopping where the engine's stop rule stops, played by the native engine. */
export async function spanOffThread(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Adj, cap: number, seen?: string[]): Promise<Span> {
  needEngine();
  // it starts from the furthest month played ahead, where the month ahead has landed
  const line = ahead && ahead.on === s && ahead.parcels === parcels && sameMonthAhead(s) ? ahead : null, first = line?.landed();
  const guess = first && !first.cut ? first : null;
  if (guess) { line!.drop(); ahead = null; } else dropNativeGuess();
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
  // (lane 1's table may hold the lots that month cut, whatever went wrong before it was looked at)
  const r = await nativeSpan(s, parcels, bbls, adjacency, cap, seen, timed, adoptInPage, guess).catch((e) => { if (guess) forgetLaneTown(1); throw e; });
  where = "native";
  engineLog({ t: "eng-month", where: "native", months: r.months, ahead: r.ahead ?? 0, month: r.s.month,
    run_wait_ms: Math.round(runWait), stop_wait_ms: Math.round(stopWait), state_wait_ms: Math.round(stateWait), state_chars: stateChars, ms: Math.round(performance.now() - t0) });
  return r;
}
