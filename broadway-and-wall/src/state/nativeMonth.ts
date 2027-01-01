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
import { moneyHeld, moneyRule, newMoney, paidOver, tell, toldTests, type MoneyRule, type RunMoney, type ToldTests } from "@/state/moneyAhead";
import { asksNow, decodeNativeState, dropReady, dropStateText, onAsks, parseEngineJson, passedAs, readReady, readyState, replacer, sendState, statePatch } from "@/iface/runtime";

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
export function forgetLaneTown(lane: number): void {
  towns.delete(lane);
  laneGen.set(lane, (laneGen.get(lane) ?? 0) + 1);
}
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
  /** (null: another state is on its way there) */
  set: (s: GameState | null): void => { holdRevision++; heldPage = s; coming = !s; if (s) for (const f of waiting.splice(0)) f(); },
  revision: (): number => holdRevision,
};
/** A state is on its way to lane 0, and who waits for it. */
let coming = false;
const waiting: (() => void)[] = [];
/** [K] ms it is waited for, where the other way is to write the whole state out again. */
const ON_ITS_WAY_MS = 2000;
const onItsWay = (): Promise<void> => new Promise((r) => {
  const late = setTimeout(() => { coming = false; r(); }, ON_ITS_WAY_MS);
  waiting.push(() => { clearTimeout(late); r(); });
});
/** Lane 0's town loaded as a month loads it (playText), for a call between months. */
export async function nativeLaneTown(parcels: ParcelTable, adjacency: Record<string, string[]> | null, cuts: number, call: EngineCall, lane = 0): Promise<void> {
  const town = towns.get(lane), gen = laneGen.get(lane) ?? 0;
  if (town && town.table === parcels && town.adj === adjacency && town.cuts === cuts && town.gen === gen) return;
  towns.delete(lane);
  // (both sent at once: the lane takes its calls in turn. A state it holds stays held)
  await Promise.all([ok(call("parcels_load", JSON.stringify(parcels)), "parcels_load"),
    ok(call("adjacency_load", JSON.stringify(adjacency ?? null)), "adjacency_load")]);
  towns.set(lane, { table: parcels, adj: adjacency, cuts, gen });
}

/**
 * THE MONTH AHEAD STARTS AND ENDS INSIDE THE ENGINE: lane 1 plays from a copy of the state lane 0 holds, and the state
 * it ends on waits there for lane 0 (engine-rs month/mod.rs PASSED), so the page posts no whole state for either.
 * Where lane 0 holds another state, or the engine has no such call, the state goes as text (`sendState`).
 */
/** (From the clock, as `guesses`: what a page that died had asked for may still land after the next page is up.) */
let keys = Date.now();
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
  if (!heldPage && coming) await onItsWay();   // (the screens' reads are putting the state on screen there: nativeReads.ts)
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
export type OnState = (s: GameState, text: string, said?: Said) => void;

export async function nativeMonth(
  prev: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, call: EngineCall,
  onState?: OnState,
): Promise<GameState> {
  const r = await monthText(prev, parcels, bbls, adjacency, call);
  if (r && onState) onState(r.s, r.text, r.said);
  return r ? r.s : prev;
}

/** The month, and the text of the state it ended on (null: the game is over). */
async function monthText(
  prev: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, call: EngineCall,
  prologue = true,
): Promise<{ s: GameState; text: string; said: Said } | null> {
  for (let tries = 1; ; tries++) {
    const playing = playText(prev, parcels, adjacency, call, prologue);
    const mine = holdRevision;   // (playText's own, taken before its first wait)
    let got: { text: string; said: Said } | null;
    try { got = await playing; } catch (e) { heldPage = null; throw e; }
    if (got === null) return null;
    if (holdRevision !== mine) {
      // something else put its state on the lane meanwhile (a load): the text may be that one's, not the month's
      heldPage = null;
      forgetLaneTown(0);
      if (tries < 3) continue;
      throw new Error("The native state changed during the month");
    }
    const s = await finishNativeMonth(got.text, prev, parcels, bbls, call);
    if (holdRevision === mine) heldPage = s;
    return { s, ...got };
  }
}

/** The month played on lane 0, as the text of the state it ended on and what the engine says of it (null: the game is over). */
async function playText(prev: GameState, parcels: ParcelTable, adjacency: Record<string, string[]> | null, call: EngineCall, prologue: boolean): Promise<{ text: string; said: Said } | null> {
  if (prev.gameOver) return null;
  // (a thread the engine failed on is replaced, and the new one holds no town: engine-gd start_lane)
  try {
    await putOn(prev, parcels, adjacency, call, 0, () => true);
    await run(call, prologue ? { prologue } : {});
    const text = ok(call("state_held", "cuts"), "state_held"), said: Said = new Map();
    const [got] = await Promise.all([text, sayOf(call, said)]);
    return { text: got, said };
  } catch (e) { towns.delete(0); throw e; }
}
/** A month's answer: the runner's stop (null: played), whether the month cut lots, whether it ended the game. */
type Played = { at: number | null; cut?: boolean; over?: boolean };
/** One month on the state the lane holds. */
async function run(call: EngineCall, how: object): Promise<Played> {
  const r = JSON.parse(await ok(call("month_run_held", JSON.stringify(how)), "month_run_held")) as Played;
  if (r.at !== null) throw new Error(`native month: the runner stops at ${table?.[r.at]?.[0] ?? r.at}, a step Rust does not play`);
  return r;
}
/** The town and the state `prev` on engine lane `lane`. False once `wanted` says no: nothing more is sent, a whole state least of all. */
async function putOn(
  prev: GameState, parcels: ParcelTable, adjacency: Record<string, string[]> | null, call: EngineCall, lane: number,
  wanted: () => boolean, lend?: EngineCall, settled?: () => Promise<void>,
): Promise<boolean> {
  const cuts = prev.cutOrder?.length ?? 0;
  const town = towns.get(lane), gen = laneGen.get(lane) ?? 0;
  let was = lane === 0 ? heldPage : null;
  if (lane === 0) nativeHeld.set(null);
  const at = holdRevision;
  if (!town || town.table !== parcels || town.adj !== adjacency || town.cuts !== cuts || town.gen !== gen) {
    towns.delete(lane);
    await ok(call("parcels_load", JSON.stringify(parcels)), "parcels_load");
    if (!wanted()) return false;
    await ok(call("adjacency_load", JSON.stringify(adjacency ?? null)), "adjacency_load");
    if (!wanted()) return false;
    towns.set(lane, { table: parcels, adj: adjacency, cuts, gen });
  }
  table ??= JSON.parse(await ok(call("month_table"), "month_table")) as [string, string, string][];
  if (!wanted()) return false;
  if (lane === 0 && holdRevision !== at) was = null;   // something else was put there while the town loaded
  if (was !== prev) {
    if (lend) {
      // A decision being answered holds lane 0, which can lend nothing meanwhile. Written out instead, the state is
      // 35 MB of text, half a second of the page, for months the decision is about to throw away: wait for it, be it
      // made before the state is lent or meanwhile.
      await settled?.();
      if (!wanted()) return false;
      await lendToAhead(prev, lend);
      await settled?.();
    }
    if (!wanted()) return false;
    const held = await sendState(prev, call, was);
    if (!wanted()) return false;
    if (held) throw new Error(`native state_hold: ${held.slice(0, 200)}`);
  }
  return true;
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
 * forgotten (the page's table changed); a state lane 0 holds stays held.
 */
export async function nativeRestoreCuts(s: GameState, parcels: ParcelTable, bbls: string[], call: EngineCall): Promise<string[]> {
  if (!s.cutOrder?.length && !s.splits?.length) return [];
  await ok(call("parcels_load", JSON.stringify(parcels)), "parcels_load");
  forgetLaneTown(0); forgetLaneTown(1); forgetLaneTown(2);
  await ok(call("creation_json", "restoreCuts\u0001[]", heldPage === s ? "held" : JSON.stringify(s, replacer)), "restoreCuts");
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
  forgetLaneTown(1); forgetLaneTown(2);
  return true;
}

/** The page's side of a month the engine played: the state from its text, the lots it cut in the page's table. */
export async function finishNativeMonth(text: string, prev: GameState, parcels: ParcelTable, bbls: string[], call: EngineCall, lane = 0, key = ""): Promise<GameState> {
  const out = decodeNativeState(text);
  cut = null;
  if (key) passedAs(out, key);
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

/** A month of a turn played ahead: how many from the state on screen, where it waits, its text where the page has it, and the rule its months were played under. */
/** `paidWas`, `toldWas`: what the loans' tests had taken, and what had been told of them, by the month before it. */
export type Reached = { months: number; key: string; text: string | null; rule: Rule; paidWas?: Record<string, number>; toldWas?: ToldTests };
/** [K] The months played ahead: a Year click's. */
export const MONTHS_AHEAD = 12;
/** [K] The months ahead the page has the text of: the next Month click's, and the one after it. */
const TEXTS = 2;
/** [K] The cores a month past those may use: it has the whole of the player's reading time, and the picture wants the rest. */
const TURN_LANES = 3;
/** [K] The share of the PC's free memory the waiting months may take. They take about as much as their text. */
const MEMORY_SHARE = 0.25;
/** [K] Months wait at least so many however little memory is free: those with a text, and one being played. */
const FEWEST = 3;
/** [K] ms the lane has had nothing to do before a Year click's last month is written out too. */
const QUIET_MS = 2000;
/**
 * What the screens will ask of `then` that ask `asked` of `on`: the same, but where a building for sale is asked about at
 * its price, at its price then; where at its condition, at its condition then; and what the listings on the screen are
 * asked is asked of every listing then. `said`: what the engine answered on `then` already. A building's condition is an
 * answer itself (`gradeOf`), so the reads that name one follow it, a message later.
 */
export function asksOn(asked: ReadonlySet<string>, on: GameState, then: GameState, said?: ReadonlyMap<string, string>): string[] {
  const now = new Map(on.listings.map((l) => [l.bbl, l.ask])), next = new Map(then.listings.map((l) => [l.bbl, l.ask]));
  const grade = (bbl: string): string | undefined => said?.get(`gradeOf\u0001["${bbl}"]`)?.split("\u0001")[1];
  const out = new Set<string>(), each = new Map<string, { name: string; how: "" | "ask" | "grade"; n: number }>();
  for (const k of asked) {
    const cut = k.indexOf("\u0001"), name = k.slice(0, cut), args = k.slice(cut + 1), bbl = /^\["([^"]+)"/.exec(args)?.[1], ask = bbl && now.get(bbl);
    if (ask === undefined || ask === "") { out.add(k); continue; }
    const plain = args === `["${bbl}"]`, priced = args === `["${bbl}",${ask}]`, graded = !plain && !priced && /^\["[^"]+","[a-z]+"\]$/.test(args);
    if (plain || priced || graded) {
      const how = priced ? "ask" : graded ? "grade" : "", e = each.get(name + how);
      if (e) e.n++; else each.set(name + how, { name, how, n: 1 });
    }
    if (!next.has(bbl!)) { if (!priced) out.add(k); continue; }
    out.add(priced ? `${name}\u0001["${bbl}",${next.get(bbl!)}]` : k);
    const g = graded ? grade(bbl!) : undefined;
    if (g) out.add(`${name}\u0001["${bbl}",${g}]`);
  }
  // (asked of so many: a list of them is on the screen, and any of them may move up into its drawn rows)
  for (const { name, how, n } of each.values()) if (n >= Math.min(A_LIST, now.size / 2)) for (const [bbl, ask] of next) {
    const last = how === "ask" ? ask : how === "grade" ? grade(bbl) : "";
    if (last !== undefined) out.add(`${name}\u0001["${bbl}"${how ? `,${last}` : ""}]`);
  }
  return [...out];
}
/** [K] Listings asked the same thing that make a list of them, not a building looked at and its neighbours. */
const A_LIST = 12;
/** [K] The reads one message asks at most. (One read the page is left to answer can cost it a tenth of a second: the first
 *  that looks at the street's rolls takes them all in.) */
const ASKS_MOST = 6000;
/** A month played ahead: the key its state waits under in the engine, once it is `lent`; whether it cut lots; its text once it has come (null: asked for). */
type Step = { key: string; lent: Promise<unknown>; cut: boolean; text?: string | null; said: Said; tried: Set<string> };
/** What the engine answered on a month it has just played, by the page's own key for the read (iface/runtime.ts readMemo). */
export type Said = Map<string, string>;
/**
 * [K] The reads the top bar asks on every month's state that look at the whole town: the player's place on the street
 * marks every firm's every building, 0.17 s on the page's thread. The engine answers them where it played the month,
 * on the same state with the same code, and the answers come with it. `by`: the arguments the page asks with, from the
 * answers themselves.
 */
export const SAID: readonly { name: string; by: (ret: string) => string }[] = [
  { name: "netWorth", by: () => "[]" },
  { name: "firmOverheadMonthly", by: () => "[]" },
  { name: "streetStanding", by: (ret) => JSON.stringify([(JSON.parse(ret) as { equity: number }).equity]) },
];
/** Those reads, asked of the month lane `call` holds. One that fails is asked by the page as before. */
async function sayOf(call: EngineCall, said: Said): Promise<void> {
  await Promise.all(SAID.map(({ name, by }) => call("iface_call", name, "[]", 0, true).then((got) => {
    if (!got.startsWith("error: ")) said.set(`${name}\u0001${by(got.split("\u0001")[1])}`, got);
  }).catch(() => {})));
}
/**
 * THE MONTHS AHEAD (CPU_USE_REPORT.md sections 20 and 21), played on lane 1 one after the other from the state on screen
 * (`on`) and never waiting for the page. Each month's state waits in the engine until it is on screen, so none is played
 * twice: a Month click that lands moves the line on by one (`next`), and lane 1 plays one month more at the far end. The
 * text of the next two goes to the page, written by a thread of its own (`clerk`) while lane 1 plays on. A Year click
 * starts from the month it would stop on, or the furthest there is (`landed`).
 *
 * The line ends with a month that cuts lots (they are in this lane's own table until the page takes them) or ends the
 * game, and at once when it is dropped: any other change of the state on screen.
 */
export class MonthsAhead {
  /** Settled once lane 1 is let go. */
  readonly ended: Promise<void>;
  // In months from the line's start: the state on screen; the last month played; the last one looked at (`look`); the
  // last there will be.
  private at = 0; private have = 0; private looked = 0; private end = Infinity;
  private alive = true;
  /** The months from the one on screen on, how many may wait, and the keys of those that left the screen. */
  private steps = new Map<number, Step>(); private room = FEWEST; private gone: string[] = [];
  private waiting = new Map<number, () => void>();
  /** What stops a turn from month n, and the first month found to stop it (0: not known). */
  private ruleAt = new Map<number, Rule>(); private stopped = new Map<number, number>();
  private wake = () => {};

  /** `clerk`: the third engine thread. `settled`: no decision is being answered. `before`: the line before it has let go of the lane. */
  constructor(
    public on: GameState, readonly parcels: ParcelTable, readonly adjacency: Record<string, string[]> | null, readonly seen: readonly string[] | undefined,
    private readonly call: EngineCall, private readonly lane0: EngineCall, private readonly clerk: EngineCall, private readonly settled?: () => Promise<void>, before?: Promise<void>,
  ) {
    // (a month dropped on the way says so, and whether it had cut lots by then: engine-rs month/mod.rs month_run_held)
    this.ended = Promise.resolve(before).then(() => this.play()).catch((e) => { if (!/: error: dropped$/.test(String((e as Error)?.message))) forgetLaneTown(1); });
  }

  /** The month after the state on screen, once its text is here (null: there is none). */
  async first(): Promise<Ahead | null> {
    const n = this.at + 1;
    if (!this.steps.get(n)?.text && n <= this.end) await new Promise<void>((r) => { this.waiting.set(n, r); });
    return this.landed(n);
  }
  /** The same where it is here already, with the furthest month a turn from the state on screen would go past, or end on. */
  landed(n = this.at + 1): Ahead | null {
    const step = this.steps.get(n), m = this.goal(), far = this.steps.get(m);
    return step?.text ? { text: step.text, key: step.key, cut: step.cut, said: step.said, further: far && m > n ? { months: m - this.at, key: far.key, text: far.text ?? null, rule: this.ruleAt.get(this.at)!, paidWas: this.ruleAt.get(m - 1)?.paid, toldWas: this.ruleAt.get(m - 1)?.told } : null } : null;
  }
  /** The month a Year click would end on, or the furthest one looked at (0: not known). */
  private goal(): number {
    const m = Math.min(this.stopped.get(this.at) ?? Infinity, this.at + MONTHS_AHEAD, this.looked);
    return this.ruleAt.has(this.at) ? m - (this.steps.get(m)?.cut ? 1 : 0) : 0;
  }
  /** Whether no month after the state on screen will come. */
  over(): boolean { return this.at >= this.end; }
  /** The month after the state on screen is on screen now, as `on`. */
  next(on: GameState): void {
    this.on = on;
    const old = this.steps.get(this.at);
    if (old) this.gone.push(old.key);
    for (const x of [this.steps, this.ruleAt, this.stopped]) x.delete(this.at);
    const step = this.steps.get(++this.at);
    if (step) step.text = null;   // (the page's state holds it)
    this.write(TEXTS);
    this.wake();
    this.makeReady();
  }
  /** The next month's text is here: it is read, and asked what the screens ask, before the click. */
  private makeReady(): void {
    const text = this.steps.get(this.at + 1)?.text;
    if (!text || !this.alive) return;
    onAsks(() => this.foresee());
    readReady(text, () => this.foresee());
    this.foresee();
  }
  /** Nothing of it is wanted any more, the lots it cut in the lane's town least of all. */
  drop(): void {
    this.alive = false;
    onAsks(null);
    dropReady();
    if ([...this.steps].some(([n, x]) => n > this.at && x.cut)) forgetLaneTown(1);
    dropGuesses(this.call);
    this.finish(this.at);
    this.wake();
  }

  /** Something failed: month `end` is the last one. */
  private stop(end: number): void {
    this.alive = false;
    this.finish(Math.max(this.at, end));
    this.wake();
  }
  private finish(end: number): void {
    this.end = Math.min(this.end, end);
    for (const [n, land] of this.waiting) if (n > this.end) { this.waiting.delete(n); land(); }
  }
  /** The next `count` months' texts are asked for, and the text of month `last`; the page keeps no other. */
  private write(count: number, last = 0): void {
    for (const [n, step] of this.steps) {
      if (n <= this.at) continue;
      if (n > this.at + count && n !== last) { step.text = undefined; continue; }
      if (step.text !== undefined) continue;
      step.text = null;
      void step.lent.then(() => ok(this.clerk("state_held", "cuts", step.key), "state_held")).then((text) => {
        if (this.steps.get(n) !== step || step.text !== null || n <= this.at) return;
        step.text = text;
        this.waiting.get(n)?.();
        this.waiting.delete(n);
        void this.measure(text.length);
        if (n === this.at + 1) this.makeReady();
      }).catch(() => this.stop(n - 1));
    }
  }
  /**
   * THE NEXT MONTH IS ASKED WHAT THE SCREENS ASK OF THIS ONE, by the third engine thread and on the state that waits, while
   * the player reads: the click that lands it finds the answers there, and asks the page's own engine only for what is new
   * (a listing that came, a price that moved). Asked again when another page is opened. A month that cut lots is
   * asked on lane 1, whose town alone has them: it is the line's last, and that thread has nothing more to play.
   */
  private foreseen: Promise<void> | null = null;
  private foresee(): void {
    const n = this.at + 1, step = this.steps.get(n), on = this.on;
    if (this.foreseen || !this.alive || !step?.text || on.gameOver) return;
    // (once its listings are known: half of what a list of them asks names a price, and prices move)
    const then = readyState(step.text);
    if (!then) return;
    const want = asksOn(asksNow(on), on, then, step.said).filter((k) => !step.said.has(k) && !step.tried.has(k)).slice(0, ASKS_MOST);
    if (!want.length) return;
    for (const k of want) step.tried.add(k);
    this.foreseen = (async () => {
      if (step.cut) await this.ended;
      else await nativeLaneTown(this.parcels, this.adjacency, on.cutOrder?.length ?? 0, this.clerk, 2);
      if (this.steps.get(n) !== step || this.at !== n - 1 || !this.alive) return;
      const got = (await ok((step.cut ? this.call : this.clerk)("iface_many", JSON.stringify(want.map((k) => k.split("\u0001"))), step.key), "iface_many")).split("\u0002");
      if (got.length === want.length) got.forEach((a, i) => { if (!a.startsWith("error: ")) step.said.set(want[i], a); });
    })().catch(() => { forgetLaneTown(2); }).finally(() => { this.foreseen = null; this.foresee(); });
  }
  /** Month n is held now: which of the turns from the months before it it stops, and what would stop one from its own. */
  private told: ToldTests | null = null;
  private paidWas: Record<string, number> | undefined;
  private async lookAt(n: number): Promise<void> {
    const from = [...this.ruleAt].filter(([b]) => b >= this.at && b < n && !this.stopped.has(b));
    const month = this.on.month + n - this.at, addr = (b: string) => this.parcels[b]?.address ?? b;
    const money = moneyHeld(this.on, month, this.parcels, (name, args) => heldRead(this.call, name, args));
    const told = this.told ?? toldTests(), paidWas = this.ruleAt.get(n - 1)?.paid ?? this.paidWas;
    await Promise.all([
      Promise.all([heldRead(this.call, "stopRuleData", [seenOf(this.seen)]), money]).then(([r, m]) => { const mine = moneyRule(month, m, told); this.told = mine.told; this.paidWas = mine.paid; this.ruleAt.set(n, { ...r as StopRuleData, ...mine }); }),
      ...from.map(async ([b, rule]) => {
        const [engines, m] = await Promise.all([heldRead(this.call, "stopAt", [rule]), money]);
        if ((engines || newMoney({ ...rule, told, paid: paidWas }, month, m, addr)) && !this.stopped.has(b)) this.stopped.set(b, n);
      }),
    ]);
    if (this.looked >= n - 1) this.looked = n;
  }
  private look(n: number): Promise<void> { return this.lookAt(n).catch(() => this.stop(this.have)); }
  private async play(): Promise<void> {
    const { call } = this;
    try {
      if (!this.alive || this.on.gameOver || !await putOn(this.on, this.parcels, this.adjacency, call, 1, () => this.alive, this.lane0, this.settled)) return;
      if (heldPage === this.on) dropStateText();
      // (a month is asked all its questions before the month after it is played: a loan test ahead has a second one, asked
      // once the first is answered. Asked of the wrong month, a turn went past what stopped the very next one.)
      let looking = this.look(0), quiet = false;
      while (this.alive && this.have < this.end) {
        if (this.have >= this.at + this.room) {
          await looking;
          if (quiet) this.write(TEXTS, this.goal());
          const at = this.at;
          await new Promise<void>((r) => { this.wake = r; if (!quiet) setTimeout(r, QUIET_MS); });
          quiet = this.at === at;
          continue;
        }
        await looking;
        if (!this.alive) return;
        const n = this.have + 1;
        asked = true;
        const r = await run(call, { guess: ++guesses, ...(n === 1 ? { prologue: true } : {}), ...(n > this.at + TEXTS ? { lanes: TURN_LANES } : {}) });
        const cut = r.cut !== false, key = `s${++keys}`;
        if (!this.alive) { if (cut) forgetLaneTown(1); return; }
        const lent = ok(call("state_lend", key, n === 1 ? "" : `+${this.gone.shift() ?? ""}`), "state_lend");
        lent.catch(() => {});
        const said: Said = new Map();
        this.steps.set(this.have = n, { key, lent, cut, said, tried: new Set() });
        void sayOf(call, said);
        if (cut || r.over) this.end = n;
        looking = this.look(n);
        this.write(TEXTS);
        quiet = false;
      }
      await looking;
    } finally {
      this.finish(this.have);
      await call("state_drop");
    }
  }
  /** How many months of `size` letters may wait, by what the PC has free (the last minute's sample; not known: a whole turn's). */
  private async measure(size: number): Promise<void> {
    const free = Number(await this.clerk("pc_free_mb").catch(() => "") || NaN);
    this.room = Math.min(MONTHS_AHEAD, Math.max(FEWEST, Math.floor((isNaN(free) ? Infinity : free) * 1e6 * MEMORY_SHARE / size)));
    this.wake();
  }
}
/** The engine's stop rule, and what of the player's money was already said to be going when the turn began (moneyAhead.ts). */
type Rule = StopRuleData & MoneyRule;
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
/** What lane 1 has played from the state on screen: the month ahead (its text, the key its state waits under, whether it cut lots), and the furthest month of a turn. */
export type Ahead = { text: string; key: string; cut?: boolean; said?: Said; further?: Reached | null };
/**
 * The furthest month lane 1 has played that a turn of `cap` months under `rule` would reach, now held on lane 0. Null where
 * it waits no more: lane 0 still holds the state the turn starts from.
 */
async function takeAhead(ahead: Ahead, rule: StopRuleData, cap: number, call: EngineCall): Promise<{ months: number; text: string | null; paidWas?: Record<string, number>; toldWas?: ToldTests } | null> {
  const { further } = ahead;
  if (further && further.months <= cap && goesOn(further.rule, rule) && await call("state_take", further.key) === "") return further;
  return await call("state_take", ahead.key) === "" ? { months: 1, text: ahead.text } : null;
}

/**
 * A YEAR OR SKIP CLICK IN THE NATIVE ENGINE: sim.ts advanceUntilAttention's months, each played by `nativeMonth`,
 * stopping where it stops (the engine's stop rule, stopRuleData at the start and stopAt after every month).
 * `ahead`: the first of them, where the engine has played them already (MonthsAhead: the month ahead and the
 * furthest month, from `s`, a state with nothing left for a Month click's prologue to do: `sameMonthAhead`). One still
 * being played is never waited for: it runs at the lowest priority, and this lane may have the month sooner.
 */
export async function nativeSpan(
  s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, cap: number,
  seen: readonly string[] | undefined, call: EngineCall, onState?: OnState, ahead?: Ahead | null,
): Promise<{ s: GameState; months: number; reason: string | null; key?: string; critical?: boolean; ahead?: number; money?: RunMoney }> {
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
    const addr = (b: string) => parcels[b]?.address ?? b;
    const money = (month: number) => moneyHeld(s, month, parcels, (name, args) => heldRead(call, name, args));
    const [asked0, money0] = await Promise.all([heldRead(call, "stopRuleData", [seenOf(seen)]), money(s.month)]);
    const rule: Rule = { ...asked0 as StopRuleData, ...moneyRule(s.month, money0, toldTests()) };
    checkLane();
    const taken = ahead ? await takeAhead(ahead, rule, cap, call) : null;
    let paidWas = taken?.paidWas ?? rule.paid, toldWas = taken?.toldWas ?? rule.told ?? {};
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
      const [engines, going] = await Promise.all([heldRead(call, "stopAt", [rule]) as Promise<AttentionItem | null>, money(s.month + i)]);
      const fresh = engines ?? (newMoney({ ...rule, told: toldWas, paid: paidWas }, s.month + i, going, addr) as AttentionItem | undefined) ?? null;
      checkLane();
      if (!fresh && i < cap) { paidWas = going.paid; toldWas = tell(s.month + i, going.tests, toldWas); continue; }
      const mine: RunMoney = { told: toldWas, over: paidOver({ told: toldWas, paid: paidWas }, s.month + i, going) };
      const text = (played && taken?.text) || await ok(call("state_held", "cuts"), "state_held");
      checkLane();
      const cur = await finishNativeMonth(text, s, parcels, bbls, call);
      checkLane();
      if (cur.month !== s.month + i) throw new Error("Unexpected native month");
      if (cutCount(cur) !== cutCount(s)) forgetLaneTown(1);
      heldPage = cur;
      onState?.(cur, text);
      if (fresh && !(fresh.key === "over" && seen?.includes("over"))) {
        return { s: cur, months: i, reason: fresh.label, key: fresh.key, critical: fresh.critical, ahead: taken?.months, money: mine };
      }
      return { s: cur, months: i, reason: null, ahead: taken?.months, money: mine };
    }
    return { s, months: 0, reason: null };
  } catch (error) {
    // Even an abandoned turn can have cut lots. Never reuse its table.
    heldPage = null;
    forgetLaneTown(0); forgetLaneTown(1);
    throw error;
  }
}
