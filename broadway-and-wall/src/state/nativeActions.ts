/**
 * THE PLAYER'S ACTIONS ON THE NATIVE ENGINE (TS_RETIRE_PLAN.md step 2b). On the desktop, engine-rs runs in Godot's
 * process (godot/engineClient.ts); a store action asks it (iface/runtime.ts nativeAnswer) and waits. There is no
 * TypeScript engine: anything the native path cannot answer (no engine, an argument that cannot cross) calls the
 * wrapper itself, which answers on the page's typed engine if one is installed, else leaves the state as it was
 * (iface/runtime.ts noAnswer). `?native-actions=0` or localStorage `bw-native-actions` = "0" skips the native path.
 *
 * One action at a time: a second while one waits is refused (runAction answers null), so the store never replaces
 * `game` with the answer to a stale state. The store has the second click wait its turn (store.ts holdWhileTicking).
 */
import { isSetter, nativeAnswer, nativeAnswers, type NativeLane, type Said1 } from "@/iface/runtime";
import { nativeHeld, nativeLaneTown } from "@/state/nativeMonth";
import { engineLog, nativeEngine } from "@/godot/engineClient";
import type { ParcelTable } from "@/data/types";
import type { GameState } from "@/shared/engineTypes";

export function nativeActionsOn(): boolean {
  try {
    // on by default (owner, 2026-12-18); `?native-actions=0` or localStorage "0" turns it off
    if (new URLSearchParams(location.search).get("native-actions") === "0") return false;
    return localStorage.getItem("bw-native-actions") !== "0";
  } catch { return false; }
}

const LANE: NativeLane = {
  town: (parcels, adjacency, cuts) => nativeLaneTown(parcels, adjacency, cuts, (c, a, b, n) => nativeEngine.call(c, a, b, n)),
  held: () => nativeHeld.get(),
  setHeld: (s) => nativeHeld.set(s),
  revision: () => nativeHeld.revision(),
};

let onUnanswered: (why: string) => void = () => {};
/** What tells the player that a null had no answer (the store's toast). */
export function sayUnanswered(f: (why: string) => void): void { onUnanswered = f; }

let busy = false;
let answered: () => void = () => {}, answer: Promise<void> | null = null;
/** Whether an action is waiting on the native engine. */
export function actionWaiting(): boolean { return busy; }
/** When none is, and the store has had its turn to show what the last one left (at once where none waits). */
export async function actionsSettled(): Promise<void> {
  while (busy) { await answer; await new Promise((r) => setTimeout(r)); }
}

/**
 * `fn(...args)`, answered by the native engine when it is there, else by the wrapper itself. Null: no answer, and
 * the player has been told (another action still waiting, or a setter the engine did not answer).
 */
export function runAction<R>(fn: (...a: any[]) => R, args: unknown[], parcels: ParcelTable, adjacency: Record<string, string[]> | null): R | Promise<R | null> {
  // no native engine (or the path turned off): the wrapper, synchronously
  if (!nativeActionsOn() || !nativeEngine.ready()) return fn(...args);
  if (busy) { onUnanswered("it is on another decision"); return Promise.resolve(null); }
  return native(fn, args, parcels, adjacency);
}
/** One action done to many buildings, one after another: the game they leave, and what each said. */
export type Each = { s: GameState; said: Said1[] };
/** The same action for many buildings (`rest`: each one's arguments after the game), answered at once. Null as `runAction`. */
export function runEach(fn: (...a: any[]) => unknown, game: GameState, rest: unknown[][], parcels: ParcelTable, adjacency: Record<string, string[]> | null): Each | Promise<Each | null> {
  if (!nativeActionsOn() || !nativeEngine.ready()) {
    let s = game;
    const said = rest.map((a): Said1 => { const r = fn(s, ...a) as GameState | (Said1 & { s: GameState }); s = isSetter(fn) ? r as GameState : (r as { s: GameState }).s; return isSetter(fn) ? {} : r as Said1; });
    return { s, said };
  }
  if (busy) { onUnanswered("it is on another decision"); return Promise.resolve(null); }
  return alone(async () => {
    const r = await nativeAnswers(fn, rest.map((a) => [game, ...a]), parcels, adjacency, (c, a, b, n, read) => nativeEngine.call(c, a, b, n, read), LANE);
    if ("v" in r) return r.v;
    engineLog({ t: "native-action-fell", why: r.why });
    onUnanswered(r.why);
    return null;
  });
}
/** `ask` with the lane to itself. */
async function alone<R>(ask: () => Promise<R>): Promise<R> {
  busy = true;
  answer = new Promise((r) => { answered = r; });
  try { return await ask(); } finally { busy = false; answered(); }
}
function native<R>(fn: (...a: any[]) => R, args: unknown[], parcels: ParcelTable, adjacency: Record<string, string[]> | null): Promise<R | null> {
  return alone(async () => {
    const r = await nativeAnswer(fn, args, parcels, adjacency, (c, a, b, n, read) => nativeEngine.call(c, a, b, n, read), LANE);
    if ("v" in r) return r.v as R;
    engineLog({ t: "native-action-fell", why: r.why });
    // there is no other engine: the store shows an action's err as a refusal, and the reason stays in the log above
    // (a setter hands back a bare state, with no place for one)
    if (isSetter(fn)) { onUnanswered(r.why); return null; }
    const err = "That did not go through. Press it again.";
    return { s: args[0], err, msg: err } as R;
  });
}
