/**
 * A MONTH RUN BY THE NATIVE ENGINE (RUST_PORT_PLAN.md phase 6; moved from engine/nativeMonth.ts, TS_RETIRE_PLAN.md
 * step 5). In the desktop app the month runs in engine-rs natively in Godot's process (engine-gd): the state is held
 * natively, the runner plays the whole month on it (month_run_held from the table's first entry: a Month click's
 * prologue, the set-up, every step), and the state comes back once. The page keeps no engine of its own: a lot split
 * in the month is read back from the engine's parcel table (`adoptCuts`), and a span stops where the engine's own
 * stop rule says (sim.ts stopRuleData and stopAt, answered by Rust's arms).
 *
 * `call` is the engine's entry (engine-rs lib.rs names and strings): the Godot shell's client in the app
 * (src/godot/engineClient.ts). Reads no file, clock or random draw.
 */
import type { GameState } from "@/shared/engineTypes";
import type { AttentionItem, StopRuleData } from "@/shared/types/engine/sim";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { decodeNativeState, dropStateText, parseEngineJson, passedAs, replacer, sendState, statePatch } from "@/iface/runtime";

/** One call on an engine lane (the lane bound by the caller: godot/engineClient.ts nativeEngine.call). */
export type EngineCall = (call: string, a?: string, b?: string, n?: number, read?: boolean) => Promise<string>;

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
 * played last, or the state the last action left held. A month or action from that very object sends nothing in again.
 */
let heldPage: GameState | null = null;
// A screen fill, load or action can replace lane 0 while a span is awaiting a reply.
let holdRevision = 0;
let table: [string, string, string][] | null = null;
export const nativeHeld = {
  get: (): GameState | null => heldPage,
  set: (s: GameState | null): void => { holdRevision++; heldPage = s; },
  revision: (): number => holdRevision,
};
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

/**
 * THE MONTH AHEAD STARTS AND ENDS INSIDE THE ENGINE: lane 1 plays from a copy of the state lane 0 holds, and the state
 * it ends on waits there for lane 0 (engine-rs month/mod.rs PASSED), so the page posts no whole state for either.
 * Where lane 0 holds another state, or the engine has no such call, the state goes as text (`sendState`).
 */
let keys = 0;
/** The last month played ahead: its text, the key its state waits under, whether it cut lots, and what stops a turn from the state before it. */
let aheadLeft: { text: string; key: string; cut: boolean; rule: StopRuleData | null } | null = null;
/**
 * The number of the last month asked of lane 1. It starts from the clock: the engine outlives the page (another save
 * opened loads the page again), and still drops every number up to the last one the page before told it to.
 */
let guesses = Date.now();
let asked = false;
/** What lane 1 is playing is wanted no more: it stops at the month's next step (engine-rs runner.rs drop_guesses). */
export function dropGuesses(lane1: EngineCall): void { if (asked) void lane1("month_drop", String(guesses)).catch(() => {}); }
/** The cards already shown, as the stop rule takes them. */
const seenOf = (seen: readonly string[] | undefined) => seen?.filter((key) => key !== "over") ?? null;
async function lendToAhead(prev: GameState, lane0: EngineCall): Promise<void> {
  if (heldPage !== prev) {
    // a change the page made itself (a star, a draft): lane 0 moves on to it by what changed, where it can
    const patch = heldPage && statePatch(heldPage, prev);
    if (!patch) return;
    heldPage = null;
    const at = ++holdRevision;
    const r = await lane0("state_patch", patch);
    if (r !== "" || holdRevision !== at) return;
    heldPage = prev;
  }
  const key = `s${++keys}`;
  const r = await lane0("state_lend", key);
  // an action answered meanwhile left another state on the lane
  if (r === "" && heldPage === prev) passedAs(prev, key, true);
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

/** The month, and the text of the state it ended on (null: the game is over). */
async function monthText(
  prev: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, call: EngineCall,
  prologue = true,
): Promise<{ s: GameState; text: string } | null> {
  for (let tries = 1; ; tries++) {
    const playing = playText(prev, parcels, adjacency, call, prologue, 0);
    const mine = holdRevision;   // (playText's own, taken before its first wait)
    let text: string | null;
    try { text = await playing; } catch (e) { heldPage = null; throw e; }
    if (text === null) return null;
    if (holdRevision !== mine) {
      // something else put its state on the lane meanwhile (a load): the text may be that one's, not the month's
      heldPage = null;
      forgetLaneTown(0);
      if (tries < 3) continue;
      throw new Error("The native state changed during the month");
    }
    const s = await finishNativeMonth(text, prev, parcels, bbls, call);
    if (holdRevision === mine) heldPage = s;
    return { s, text };
  }
}

/** The month played on engine lane `lane`, as the text of the state it ended on (null: the game is over). */
function playText(...a: Parameters<typeof playOn>): Promise<string | null> {
  // (a thread the engine failed on is replaced, and the new one holds no town: engine-gd start_lane)
  return playOn(...a).catch((e) => { towns.delete(a[5]); throw e; });
}
async function playOn(
  prev: GameState, parcels: ParcelTable, adjacency: Record<string, string[]> | null, call: EngineCall, prologue: boolean,
  lane: number, lend?: EngineCall, seen?: readonly string[], settled?: () => Promise<void>,
): Promise<string | null> {
  if (prev.gameOver) return null;
  const cuts = prev.cutOrder?.length ?? 0;
  const town = towns.get(lane), gen = laneGen.get(lane) ?? 0;
  // A player action can invalidate the speculative month at any await.
  // Stop before the next transfer, especially the full state in either direction.
  const obsolete = () => lane === 1 && (laneGen.get(lane) ?? 0) !== gen;
  let was = lane === 0 ? heldPage : null;
  if (lane === 0) nativeHeld.set(null);
  const at = holdRevision;
  if (!town || town.table !== parcels || town.adj !== adjacency || town.cuts !== cuts || town.gen !== gen) {
    towns.delete(lane);
    was = null;
    await ok(call("parcels_load", JSON.stringify(parcels)), "parcels_load");
    if (obsolete()) return null;
    await ok(call("adjacency_load", JSON.stringify(adjacency ?? null)), "adjacency_load");
    if (obsolete()) return null;
    towns.set(lane, { table: parcels, adj: adjacency, cuts, gen });
  }
  table ??= JSON.parse(await ok(call("month_table"), "month_table")) as [string, string, string][];
  if (obsolete()) return null;
  if (lane === 0 && holdRevision !== at) was = null;   // something else was put there while the town loaded
  if (was !== prev) {
    if (lend) {
      // A decision being answered holds lane 0, which can lend nothing meanwhile. Written out instead, the state is
      // 35 MB of text, half a second of the page, for a month the decision is about to throw away: wait for it.
      await settled?.();
      if (obsolete()) return null;
      await lendToAhead(prev, lend);
    }
    if (obsolete()) return null;
    const held = await sendState(prev, call, was);
    if (obsolete()) return null;
    if (held) throw new Error(`native state_hold: ${held.slice(0, 200)}`);
  }
  if (lane === 1 && heldPage === prev) dropStateText();
  // what would stop a turn that starts here, read while the state is still the one before it (nativeTurnAhead)
  const rule = lane === 1 ? await heldRead(call, "stopRuleData", [seenOf(seen)]) as StopRuleData | null : null;
  if (obsolete()) return null;
  if (lane === 1) asked = true;
  const how = { ...(prologue ? { prologue } : {}), ...(lane === 1 ? { guess: ++guesses } : {}) };
  const r = JSON.parse(await ok(call("month_run_held", JSON.stringify(how)), "month_run_held")) as { at: number | null; cut?: boolean };
  if (obsolete()) return null;
  if (r.at !== null) throw new Error(`native month: the runner stops at ${table[r.at][0]}, a step Rust does not play`);
  if (lane === 0) return ok(call("state_held", "cuts"), "state_held");
  // Lane 1 is sent its state afresh every month (`was` above): it lets go of this one, which waits for lane 0.
  const key = `s${++keys}`;
  const text = await call("state_pass", key, "cuts");
  if (text.startsWith("error")) return ok(call("state_release", ""), "state_release");
  aheadLeft = { text, key, cut: r.cut !== false, rule };
  return text;
}

/** How many lots the state has cut (its recorded cuts and splits): a month that moved it cut lots. */
const cutCount = (s: GameState): string => `${s.cutOrder?.length ?? 0}:${(s.splits ?? []).filter((sp) => sp.done).length}`;

/**
 * THE LOTS A STATE CUT, INTO THE PAGE'S TABLE: the engine's parcel table is the table of record for cuts (creation
 * restoreCuts, and every month's splits); the lots it holds that the page does not, and the split parents' records,
 * are copied into `parcels` and appended to `bbls` in the engine's order. Returns the lots added.
 */
export async function adoptCuts(s: GameState, parcels: ParcelTable, bbls: string[], call: EngineCall): Promise<string[]> {
  const got = await ok(call("creation_json", "parcelsDump\u0001[]", "null"), "parcelsDump");
  const theirs = JSON.parse(JSON.parse(got.slice(got.indexOf("\u0001") + 1)) as string) as Record<string, ParcelRecord>;
  const added: string[] = [];
  for (const [b, r] of Object.entries(theirs)) {
    if (parcels[b]) continue;
    parcels[b] = r;
    bbls.push(b);
    added.push(b);
  }
  for (const sp of s.splits ?? []) {
    const r = theirs[sp.parent];
    if (r && JSON.stringify(parcels[sp.parent]) !== JSON.stringify(r)) parcels[sp.parent] = r;
  }
  return added;
}

/**
 * A LOADED SAVE'S CUTS (the load path: sim.ts restoreCuts, by the engine): the page's table loaded into the engine,
 * the save's recorded splits cut in it, and the lots they made copied back into `parcels`. The lanes' towns are
 * forgotten (the page's table changed).
 */
export async function nativeRestoreCuts(s: GameState, parcels: ParcelTable, bbls: string[], call: EngineCall): Promise<string[]> {
  if (!s.cutOrder?.length && !s.splits?.length) return [];
  await ok(call("parcels_load", JSON.stringify(parcels)), "parcels_load");
  forgetLaneTown(0); forgetLaneTown(1);
  heldPage = null;
  await ok(call("creation_json", "restoreCuts\u0001[]", JSON.stringify(s, replacer)), "restoreCuts");
  return adoptCuts(s, parcels, bbls, call);
}

/** The month whose lots were last cut in the page's table, and how to make them whole again. */
let cut: { s: GameState; back: () => void } | null = null;
/**
 * A MONTH THAT IS NOT TO BE (a decision goes in on the month before it: store.ts advanceOne). The lots it cut are whole
 * again in the page's table, which the lanes then load afresh. True when it had cut any.
 */
export function dropNativeMonth(s: GameState): boolean {
  if (cut?.s !== s) return false;
  cut.back();
  cut = null;
  heldPage = null;
  forgetLaneTown(0);
  forgetLaneTown(1);
  return true;
}

/** The page's side of a month the engine played: the state from its text, the lots it cut in the page's table. */
export async function finishNativeMonth(text: string, prev: GameState, parcels: ParcelTable, bbls: string[], call: EngineCall, lane = 0): Promise<GameState> {
  const out = decodeNativeState(text);
  cut = null;
  if (lane === 1 && aheadLeft?.text === text) passedAs(out, aheadLeft.key);
  if (lane === 1) aheadLeft = null;
  if (cutCount(out) !== cutCount(prev)) {
    const whole = (out.splits ?? []).map((sp) => [sp.parent, parcels[sp.parent]] as const);
    const added = await adoptCuts(out, parcels, bbls, call);
    cut = { s: out, back: () => {
      for (const b of added) { delete parcels[b]; bbls.splice(bbls.lastIndexOf(b), 1); }
      for (const [b, r] of whole) if (r) parcels[b] = r;
    } };
    const town = towns.get(lane);
    if (town) town.cuts = out.cutOrder?.length ?? 0;
  }
  return out;
}

/**
 * THE MONTH AHEAD (CPU_USE_REPORT.md fix 2): a Month click's month from `prev`, played on engine lane 1 while the
 * player reads, kept as text. Nothing on the page changes until it is used (`finishNativeMonth`).
 */
export function nativeMonthAhead(
  prev: GameState, parcels: ParcelTable, adjacency: Record<string, string[]> | null, call: EngineCall, lane0: EngineCall,
  seen?: readonly string[], settled?: () => Promise<void>,
): Promise<string | null> {
  return playText(prev, parcels, adjacency, call, true, 1, lane0, seen, settled);
}

/** A month the second thread reached beyond the month ahead: how many from the state on screen, where it waits, and its text where the turn ends on it. */
export type Reached = { months: number; key: string; text: string | null; rule: StopRuleData };
/** [K] The cores a turn ahead may use: it has the whole of the player's reading time, and the picture wants the rest. */
const TURN_LANES = 3;
/**
 * THE TURN AHEAD (CPU_USE_REPORT.md section 20): once the month ahead has landed (`text`) and the player goes on reading,
 * lane 1 plays on as a Year click would, to the month that stops the clock or `cap`. Each month it reaches waits for lane
 * 0 in the last one's place (`reached`). It stops as soon as `on` says so, and at the first month that cuts lots, whose
 * lots are in this lane's own table only.
 */
export async function nativeTurnAhead(text: string, cap: number, call: EngineCall, reached: (r: Reached) => void, on: () => boolean): Promise<void> {
  const first = aheadLeft;
  if (first?.text !== text || !first.rule || first.cut) return;
  const { rule } = first;
  await ok(call("state_copy", first.key), "state_copy");
  for (let months = 1; on(); months++) {
    const last = await heldRead(call, "stopAt", [rule]) || months >= cap;
    if (!on()) break;
    if (months > 1) {
      const at: Reached = { months, key: `s${++keys}`, text: null, rule };
      await ok(call("state_lend", at.key, "on"), "state_lend");
      reached(at);
      if (last && on()) reached({ ...at, text: await ok(call("state_held", "cuts"), "state_held") });
    }
    if (last || !on()) break;
    const said = await call("month_run_held", JSON.stringify({ guess: ++guesses, lanes: TURN_LANES }));
    const r = said.startsWith("error") ? null : JSON.parse(said) as { at: number | null; cut?: boolean };
    if (r ? r.cut !== false : !/^error: dropped$/.test(said)) { forgetLaneTown(1); break; }
    if (!r || r.at !== null) break;
  }
  await call("state_drop");
}
/** Whether a turn played under `was` would have stopped in none of the months it went past under `now` too: more cards seen since only take stops away. */
function goesOn(was: StopRuleData, now: StopRuleData): boolean {
  const { seen: a, ...x } = was, { seen: b, ...y } = now;
  return JSON.stringify(x) === JSON.stringify(y) && (a ?? []).every((k) => b?.includes(k));
}

/** One read on the state lane 0 holds (iface_call): its answer, or null. */
async function heldRead(call: EngineCall, name: string, args: unknown[]): Promise<unknown> {
  const got = await ok(call("iface_call", name, JSON.stringify(args, replacer), 0, true), name);
  return parseEngineJson(got.split("\u0001")[1] ?? "null");
}

/** Whether a Month click's month from `s` is a year's first month too: the prologue only gives an older save what it lacks. */
export const sameMonthAhead = (s: GameState): boolean => !!s.registerMix;
/** What lane 1 has played from the state on screen: the month ahead's text, and the furthest month it reached beyond it. */
export type Ahead = { text: string; further?: Reached | null };
/**
 * The furthest month lane 1 has played that a turn of `cap` months under `rule` would reach, now held on lane 0. Null where
 * there is none, or the month ahead cut lots (they are in lane 1's parcel table, not in lane 0's: that lane's town is
 * forgotten): lane 0 still holds the state the turn starts from.
 */
async function takeAhead(ahead: Ahead, rule: StopRuleData, cap: number, call: EngineCall): Promise<{ months: number; text: string | null } | null> {
  const first = aheadLeft, { further } = ahead;
  aheadLeft = null;
  if (first?.text === ahead.text && !first.cut) {
    if (further && further.months <= cap && goesOn(further.rule, rule) && await call("state_take", further.key) === "") return further;
    if (await call("state_take", first.key) === "") return { months: 1, text: first.text };
  }
  forgetLaneTown(1);
  return null;
}

/**
 * A YEAR OR SKIP CLICK IN THE NATIVE ENGINE: sim.ts advanceUntilAttention's months, each played by `nativeMonth`,
 * stopping where it stops (the engine's stop rule, stopRuleData at the start and stopAt after every month).
 * `ahead`: the first of them, where the engine has played them already (nativeMonthAhead's text and nativeTurnAhead's
 * furthest month, from `s`, a state with nothing left for a Month click's prologue to do: `sameMonthAhead`). One still
 * being played is never waited for: it runs at the lowest priority, and this lane may have the month sooner.
 */
export async function nativeSpan(
  s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, cap: number,
  seen: readonly string[] | undefined, call: EngineCall, onState?: OnState, ahead?: Ahead | null,
): Promise<{ s: GameState; months: number; reason: string | null; key?: string; critical?: boolean; ahead?: number }> {
  if (s.gameOver || cap <= 0) { if (ahead) forgetLaneTown(1); return { s, months: 0, reason: null }; }
  // the rule is read on the span's first state, held on lane 0
  await nativeLaneTown(parcels, adjacency, s.cutOrder?.length ?? 0, call);
  if (heldPage !== s) {
    const was = heldPage, at = ++holdRevision;
    heldPage = null;
    await ok(sendState(s, call, was), "state_hold");
    if (holdRevision !== at) throw new Error("The native state changed before the advance");
    heldPage = s;
  }
  const town = towns.get(0);
  const revision = holdRevision;
  heldPage = null;
  const checkLane = () => {
    if (holdRevision !== revision || towns.get(0) !== town || heldPage !== null) {
      throw new Error("The native state changed during advance");
    }
  };
  try {
    // stopAt always includes a new "over" card on game over (attention.rs).
    // If a save already marked it seen, restore the previous silent stop below.
    const rule = await heldRead(call, "stopRuleData", [seenOf(seen)]) as StopRuleData;
    checkLane();
    const taken = ahead ? await takeAhead(ahead, rule, cap, call) : null;
    checkLane();
    // The runner updates its own parcel table. No page code needs the intermediate
    // states. Preserve every tick and every stop check, including the last one.
    for (let i = taken?.months ?? 1; i <= cap; i++) {
      const played = i === taken?.months;
      if (!played) {
        const tick = JSON.parse(await ok(call("month_run_held", "{}"), "month_run_held")) as { at: number | null };
        checkLane();
        if (tick.at !== null) throw new Error(`native span stopped at entry ${tick.at}`);
      }
      const fresh = await heldRead(call, "stopAt", [rule]) as AttentionItem | null;
      checkLane();
      if (!fresh && i < cap) continue;
      const text = (played && taken?.text) || await ok(call("state_held", "cuts"), "state_held");
      checkLane();
      const cur = await finishNativeMonth(text, s, parcels, bbls, call);
      checkLane();
      if (cur.month !== s.month + i) throw new Error("Unexpected native month");
      if (cutCount(cur) !== cutCount(s)) forgetLaneTown(1);
      heldPage = cur;
      onState?.(cur, text);
      if (fresh && !(fresh.key === "over" && seen?.includes("over"))) {
        return { s: cur, months: i, reason: fresh.label, key: fresh.key, critical: fresh.critical, ahead: taken?.months };
      }
      return { s: cur, months: i, reason: null, ahead: taken?.months };
    }
    return { s, months: 0, reason: null };
  } catch (error) {
    // Even an abandoned turn can have cut lots. Never reuse its table.
    heldPage = null;
    forgetLaneTown(0); forgetLaneTown(1);
    throw error;
  }
}
