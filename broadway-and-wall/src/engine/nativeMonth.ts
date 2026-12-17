/**
 * A MONTH RUN BY THE NATIVE ENGINE (RUST_PORT_PLAN.md phase 6, PR 3). In the desktop app started with
 * --native-engine, the month runs in engine-rs natively in Godot's process (engine-gd), not in the page: the state is
 * held natively, the runner plays the whole month on it (month_run_held from the table's first entry: a Month
 * click's prologue, the set-up, every step), and the state comes back once. The month has no TypeScript entry left
 * (runner.rs MONTH); one appearing would be a month this cannot play natively: it throws, and the caller plays the
 * month as before.
 *
 * `call` is the engine's entry (engine-rs lib.rs names and strings): the Godot shell's client in the app
 * (src/godot/engineClient.ts), the WebAssembly build in the proof (test/native-month.mjs). Reads no file, clock or
 * random draw.
 */
import type { GameState } from "./types";
import type { ParcelTable } from "@/data/types";
import { closeMonthNative, openMonthNative, restoreCuts, stopRule } from "./sim";
import { rsReplacer, rsReviver } from "./rsDrive";

export type EngineCall = (call: string, a?: string, b?: string, n?: number) => Promise<string>;

/**
 * The town each engine lane holds (its parcel table object and cut count): loaded again when either changes. Lane 0
 * plays the months; lane 1 the month ahead (state/simClient.ts). A month ahead that is thrown away may have cut lots
 * into its lane's table that no real month has cut, so dropping one forgets that lane's town (`forgetLaneTown`); `gen`
 * keeps a month already under way from vouching for a table forgotten meanwhile.
 */
const towns = new Map<number, { table: ParcelTable; adj: unknown; cuts: number; gen: number }>();
const laneGen = new Map<number, number>();
export function forgetLaneTown(lane: number): void { towns.delete(lane); laneGen.set(lane, (laneGen.get(lane) ?? 0) + 1); }
/**
 * THE STATE LANE 0 STILL HOLDS (CPU_USE_REPORT.md fix 5): the page's state object made from the text of the month it
 * played last. A month from that very object (no action since: an action makes a new one) skips sending the state
 * in again (the page's stringify and the engine's parse, ~0.4 s a late giant month, every month of a span).
 * test/native-month.mjs --chain proves the held state plays the same months as one sent in again.
 */
let heldPage: GameState | null = null;
let table: [string, string, string][] | null = null;
/**
 * THE PAGE'S ACTIONS ON LANE 0 (TS_RETIRE_PLAN.md step 2b, iface/runtime.ts nativeAnswer): an action answered by the
 * native engine holds the state it acts on, and leaves the state it made held, so the next month (or action) from
 * that object sends nothing in again.
 */
export const nativeHeld = { get: (): GameState | null => heldPage, set: (s: GameState | null): void => { heldPage = s; } };
/** Lane 0's town loaded as a month loads it (playText), for a call between months. */
export async function nativeLaneTown(parcels: ParcelTable, adjacency: Record<string, string[]> | null, cuts: number, call: EngineCall): Promise<void> {
  const town = towns.get(0), gen = laneGen.get(0) ?? 0;
  if (town && town.table === parcels && town.adj === adjacency && town.cuts === cuts && town.gen === gen) return;
  towns.delete(0);
  heldPage = null;
  await ok(call("parcels_load", JSON.stringify(parcels)), "parcels_load");
  await ok(call("adjacency_load", JSON.stringify(adjacency ?? null)), "adjacency_load");
  towns.set(0, { table: parcels, adj: adjacency, cuts, gen });
}

async function ok(p: Promise<string>, what: string): Promise<string> {
  const r = await p;
  if (r.startsWith("error")) throw new Error(`native ${what}: ${r.slice(0, 200)}`);
  return r;
}

/** What the caller does with the month's state as it came back: its text, which closing the month does not change. */
export type OnState = (s: GameState, text: string) => void;

export async function nativeMonth(
  prev: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, call: EngineCall,
  onState?: OnState,
): Promise<GameState> {
  const r = await monthText(prev, parcels, bbls, adjacency, call);
  if (r && onState) onState(r.s, r.text);
  return r ? r.s : prev;
}

/**
 * The month, and the text of the state it ended on (null: the game is over). `prologue`: a Month click's (advanceMonth
 * fixes an older save's register first); a run of months (advanceUntilAttention) ticks without one.
 */
async function monthText(
  prev: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, call: EngineCall,
  prologue = true,
): Promise<{ s: GameState; text: string } | null> {
  let text: string | null;
  try { text = await playText(prev, parcels, adjacency, call, prologue, 0); } catch (e) { heldPage = null; throw e; }
  if (text === null) return null;
  const s = finishNativeMonth(text, parcels, bbls);
  heldPage = s;
  return { s, text };
}

/** The month played on engine lane `lane`, as the text of the state it ended on (null: the game is over). */
async function playText(
  prev: GameState, parcels: ParcelTable, adjacency: Record<string, string[]> | null, call: EngineCall, prologue: boolean,
  lane: number,
): Promise<string | null> {
  const s = openMonthNative(prev, adjacency);
  if (!s) return null;
  const cuts = s.cutOrder?.length ?? 0;
  const town = towns.get(lane), gen = laneGen.get(lane) ?? 0;
  let still = lane === 0 && heldPage === prev;
  if (lane === 0) heldPage = null;
  if (!town || town.table !== parcels || town.adj !== adjacency || town.cuts !== cuts || town.gen !== gen) {
    towns.delete(lane);
    still = false;
    await ok(call("parcels_load", JSON.stringify(parcels)), "parcels_load");
    await ok(call("adjacency_load", JSON.stringify(adjacency ?? null)), "adjacency_load");
    towns.set(lane, { table: parcels, adj: adjacency, cuts, gen });
  }
  table ??= JSON.parse(await ok(call("month_table"), "month_table")) as [string, string, string][];
  if (!still) {
    const held = await call("state_hold", JSON.stringify(s, rsReplacer));
    if (held) throw new Error(`native state_hold: ${held.slice(0, 200)}`);
  }
  const r = JSON.parse(await ok(call("month_run_held", JSON.stringify(prologue ? { prologue: true } : {}), "", 0), "month_run_held")) as { at: number | null };
  if (r.at !== null) throw new Error(`native month: the runner stops at ${table[r.at][0]}, a TypeScript stretch the page cannot run here`);
  return ok(call("state_held"), "state_held");
}

/** The page's side of a month the engine played: the state from its text, its lot cuts in the page's table. */
export function finishNativeMonth(text: string, parcels: ParcelTable, bbls: string[]): GameState {
  const out = JSON.parse(text, rsReviver) as GameState;
  // a lot split this month is in the state: the page's table takes it (the game's own load path)
  restoreCuts(out, parcels, bbls);
  // the month's views go (module memory only: the state, and so its text, is as it came back)
  closeMonthNative(out);
  return out;
}

/**
 * THE MONTH AHEAD (CPU_USE_REPORT.md fix 2): a Month click's month from `prev`, played on engine lane 1 while the
 * player reads, kept as text. Nothing on the page changes until it is used (`finishNativeMonth`): a guess thrown away
 * leaves the page's table and state as they were. The same month a click plays on lane 0 (the same calls on the same
 * text; two engine threads play identical months: tools/native-bench).
 */
export function nativeMonthAhead(
  prev: GameState, parcels: ParcelTable, adjacency: Record<string, string[]> | null, call: EngineCall,
): Promise<string | null> {
  return playText(prev, parcels, adjacency, call, true, 1);
}

/**
 * A YEAR OR SKIP CLICK IN THE NATIVE ENGINE: sim.ts advanceUntilAttention's months, each played by `nativeMonth`,
 * stopping where it stops (the same stopRule, read after every month) with the same answer. A span ticks one copy in
 * place and a Month click a fresh one; the months are the same (test/span-months.mjs), and so is this.
 */
export async function nativeSpan(
  s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, cap: number,
  seen: readonly string[] | undefined, call: EngineCall, onState?: OnState,
): Promise<{ s: GameState; months: number; reason: string | null; key?: string; critical?: boolean }> {
  if (s.gameOver || cap <= 0) return { s, months: 0, reason: null };
  const stop = stopRule(s, parcels, seen);
  let cur = s, text: string | null = null;
  // the span's last state goes to `onState` once, as it ends
  const end = <T>(r: T): T => { if (text !== null && onState) onState(cur, text); return r; };
  for (let i = 1; i <= cap; i++) {
    const r = await monthText(cur, parcels, bbls, adjacency, call, false);
    if (!r) break;
    cur = r.s; text = r.text;
    const fresh = stop(cur);
    if (fresh) return end({ s: cur, months: i, reason: fresh.label, key: fresh.key, critical: fresh.critical });
    if (cur.gameOver) return end({ s: cur, months: i, reason: null });
  }
  return end({ s: cur, months: cap, reason: null });
}
