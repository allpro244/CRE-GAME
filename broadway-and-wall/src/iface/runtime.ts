/**
 * THE INTERFACE (RUST_PORT_PLAN.md, the interface switch; TS_RETIRE_PLAN.md step 5): the screens' calls into the
 * engine, answered by Rust. There is no TypeScript engine: a call no engine answers gives its safe empty value (the
 * spec's `none`, made by tools/rs-iface-gen.mjs from the return type), an action the state unchanged.
 *
 * Where the answer comes from:
 *   the native engine (the desktop: engine-rs in Godot's process): actions through `nativeAnswer` (state/nativeActions),
 *     the screens' reads from the cache `nativeReadsFill` keeps for the state on screen;
 *   the typed WebAssembly build, installed (`install`): synchronously, in tests (`BW_IFACE=rs`) and under `?iface=rs`.
 *
 * The wrappers are generated (src/iface/gen, tools/rs-iface-gen.mjs) and the app imports them as `@/iface/gen/<m>`.
 * The Rust module is handed in (`install`), never imported: the page bundle carries no WebAssembly.
 *
 * THE STATE CROSSES ONCE. Rust holds a copy of one state object (`state_hold`, the slot the month's held steps and
 * runner use: one copy for the screens and the month). A call on that object does not cross; a call on another
 * holds it first. An action Rust answers leaves its after-state held, and the object handed back to the game is
 * that state, so the next read does not cross either. The store replaces `game` and never edits it, which is what
 * makes identity enough. A reference into the state (its econ, a holding, a tenant, a lot's record) crosses as its
 * bbl (a record: when it is a lot of the town's), and anything else that is not the state's gets no answer.
 */
import { columnEnd } from "@/shared/columns";
import type { GameState, Holding } from "@/shared/engineTypes";
import type { ParcelRecord, ParcelTable } from "@/data/types";

/** "rs": the page's typed WebAssembly engine (`?iface=rs`, BW_IFACE=rs); "native": the desktop's native engine. */
export type Mode = "rs" | "native";
/** How an argument crosses: the held state, the town (Rust holds it), a reference into the held state, or JSON. */
export type ArgKind = "state" | "parcels" | "adj" | "econ" | "rec" | "holding" | "tenant" | "bbl" | "json"
  /** a lender of the state's (as its name), a desk's prices of the state's (as its key in econ.deskPx) */
  | "lender" | "deskpx"
  /** the state's own econ, kept as an empty place in the arm's arguments */
  | "econslot"
  /** a firm of the state's, as its id; a listing of the state's, as its bbl */
  | "rival" | "listing"
  /** the player's own street reader, built again by the arm */
  | "you"
  /** an optional argument the arm takes as present or not (a town given, a state given) */
  | "flag"
  /** one field of the object (`field:name`), or the object's place in a list of the state's (`index:pnl`) */
  | `field:${string}` | `index:${string}`
  /** the state's own field (`is:fund`, `is:month`), which the arm reads from the held state: checked, not sent (a value
   * that is not the state's, or none, answers in TypeScript) */
  | `is:${string}`
  /** an object that is one of the state's map's values (`key:econ.gov`): sent as its key */
  | `key:${string}`
  /** an argument Rust's arm does not take: a call that passes one answers in TypeScript */
  | "unsent"
  /** an optional cache of the state (a lookup the TypeScript call can be handed) the Rust arm builds from the held state: not sent */
  | "derived"
  /** the named fields of an earlier state, as an object holding them alone (the arm reads those fields) */
  | `part:${string}`;
/** A wrapped function as its signature reads (tools/rs-iface-gen.mjs). */
export interface Spec {
  /** "state": returns the state (a setter); "act": returns `{ s, err?, msg?, ... }`; "read": anything else */
  ret: "state" | "act" | "read";
  args: ArgKind[];
  /** the read answers undefined, never null: Rust's JSON null is its undefined */
  undef?: boolean;
  /** fields of a read's answer that JSON writes as null where TypeScript's answer is Infinity (a min over none): each
   *  such field is a number, never null, and Rust's null in it is that Infinity (tools/rs-iface-gen.mjs HAND) */
  inf?: string[];
  /** an answer JSON cannot carry as TypeScript returns it, rebuilt from what Rust's arm writes (tools/rs-iface-gen.mjs
   *  HAND): "ownerIndex" (Maps, written as pairs and the firms' ids), "portfolioQuote" (its capAtAsk, a function: each
   *  call asks the arm again with the ask) */
  post?: "ownerIndex" | "portfolioQuote";
  /** a read's safe empty answer when no engine answers (tools/rs-iface-gen.mjs, from the return type); none: it throws */
  none?: unknown;
}
/** The typed Rust engine's calls the switch uses (engine-rs/src/lib.rs). */
export interface IfaceEngine {
  state_hold(json: string): string;
  /** `state_hold` of a state with a mark where each big field stands (`marked`); an engine built before it has none. */
  state_hold_marked?(json: string): string;
  /** The state after the one held, put together a piece at a time beside it (month/mod.rs NEXT), then held in its place. */
  state_next?(patch: string): string;
  state_next_take?(): string;
  state_next_drop?(): void;
  /** The held state moved on by the fields that changed (engine-rs state/patch.rs); a build before it has none. */
  state_patch?(patch: string): string;
  state_held(): string;
  iface_call(name: string, args: string, read: boolean): string;
  /** a call that makes a state (sim.ts newGame): the state made, held after it */
  iface_make?(name: string, args: string): string;
  parcels_load(json: string): string;
  adjacency_load(json: string): string;
}
/** The town the game plays on (a split writes the parcel table: its cut count moves). */
export interface IfaceTown { parcels(): ParcelTable; adjacency(): unknown; cuts(): number }

function modeAsked(): Mode {
  let m: string | null | undefined;
  try { m = new URLSearchParams(globalThis.location?.search ?? "").get("iface"); } catch { m = null; }
  m ??= (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.BW_IFACE;
  if (m === "rs") return "rs";
  if (m === "native") return "native";
  // the desktop (godot_wry's window.ipc): the page runs the typed Rust build itself, shipped beside it (ui/engine-rs-typed),
  // so the screens' reads answer at once instead of a message to the native engine each (owner, 2026-12-18: "get rid
  // of all delays"); the month and the actions stay on the native engine. ?iface=native turns it off
  try { if ((globalThis as { ipc?: unknown }).ipc) return "rs"; } catch { /* not a page */ }
  return "native";
}
/** Read once: whether the page loads its own typed engine (main.tsx, iface/page.ts). */
const MODE: Mode = modeAsked();
export const ifaceMode = (): Mode => MODE;

// ---- the report ----
/** One difference the shadow saw: where, and each side's value there. */
export interface Diff { path: string; ts: string; rs: string }
/** Per function: what the interface called and what each engine answered. */
export interface Count {
  calls: number;
  /** answered by Rust (rs: the game took it; shadow: compared) */
  rs: number;
  same: number;
  /** the same but for the last bits of a number (within 4 ulp): the browser's own Math, not the port (below) */
  ulp: number;
  differ: number;
  /** calls that did not reach Rust, by why */
  fell: Record<string, number>;
  /** Reads answered from readMemo (the same read on the same held state). */
  memo: number;
  /** the state crossed into Rust for it */
  crossings: number;
  /** a TypeScript read that changed the state it was handed (shadow): a read must not write */
  wrote: number;
  tsMs: number;
  rsMs: number;
  /** the first differences, and the first write, with their paths */
  diffs: Diff[];
}
const counts = new Map<string, Count>();
const countOf = (name: string): Count => counts.get(name)
  ?? counts.set(name, { calls: 0, rs: 0, same: 0, ulp: 0, differ: 0, fell: {}, memo: 0, crossings: 0, wrote: 0, tsMs: 0, rsMs: 0, diffs: [] }).get(name)!;
const fell = (c: Count, why: string) => { c.fell[why] = (c.fell[why] ?? 0) + 1; };
/** What the switch saw, per function (window.__iface.report()). */
export function ifaceReport(): Record<string, Count> {
  return Object.fromEntries([...counts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => [k, { ...v, fell: { ...v.fell }, diffs: v.diffs.map((d) => ({ ...d })) }]));
}
export function ifaceReset(): void { counts.clear(); }
/** The report's totals, and whether an engine is installed (the page's probe: tools/iface-probe.mjs). */
export function ifaceTotals(): { engine: boolean; calls: number; rs: number; same: number; ulp: number; differ: number; wrote: number; crossings: number; fell: Record<string, number>; tsMs: number; rsMs: number } {
  const t = { engine: !!engine, calls: 0, rs: 0, same: 0, ulp: 0, differ: 0, wrote: 0, crossings: 0, fell: {} as Record<string, number>, tsMs: 0, rsMs: 0 };
  for (const c of counts.values()) {
    t.calls += c.calls; t.rs += c.rs; t.same += c.same; t.ulp += c.ulp; t.differ += c.differ; t.wrote += c.wrote; t.crossings += c.crossings;
    t.tsMs += c.tsMs; t.rsMs += c.rsMs;
    for (const [k, n] of Object.entries(c.fell)) t.fell[k] = (t.fell[k] ?? 0) + n;
  }
  return t;
}

// ---- the engine, the town and the held state ----
let engine: IfaceEngine | null = null;
let town: IfaceTown | null = null;
const installedTown = (): IfaceTown | null => town;
let townAt: { table: unknown; adj: unknown; cuts: number } | null = null;
/** The state object Rust holds a copy of. */
let heldObj: GameState | null = null;
/**
 * A read's answer on the held state, by its name and arguments, while that state is held: a read leaves the held
 * state as it was (rs-action --held), so the same question has the same answer until another state is held. The
 * screens ask some reads several times a render (cycleDigest 4-8 times a month, 45-90 ms each in the page's Rust).
 * Kept as text and parsed per call, so no caller shares an object with another.
 */
let readMemo = new Map<string, string>();
/**
 * The answers of the states already left, for as long as the state itself is kept. Rust holds one state, so a read
 * on last month's was refused and came back as its empty value: "since last month" then printed the whole credit
 * line, every deed's whole value and all the deposits as this month's change. What was asked while a state was held
 * still answers on it (state/store.ts keepLastMonth asks what the comparisons need before the month closes).
 */
const pastMemo = new WeakMap<GameState, Map<string, string>>();
/**
 * WHAT THE SCREENS ASK OF THE STATE ON SCREEN, by the keys above. The page they stand on asks the same of the month after
 * it as that lands, some hundreds to some thousands of reads inside the click: so the engine is asked first, off the page's
 * thread, while the player reads (state/nativeMonth.ts MonthsAhead `foresee`). `asksMoved` is told when there are more.
 */
let asks = new Set<string>();
let asksOf: GameState | null = null, asksMoved: (() => void) | null = null, asksDue = false;
function noteAsk(s: GameState, key: string): void {
  if (s !== asksOf) { if (s !== current) return; asksOf = s; asks = new Set(); }
  if (asks.has(key)) return;
  asks.add(key);
  if (asksDue || !asksMoved) return;
  asksDue = true;
  setTimeout(() => { asksDue = false; asksMoved?.(); }, ASKS_MS);
}
/** [K] ms the screens have to ask all they ask, once one of them starts. */
const ASKS_MS = 250;
export const asksNow = (s: GameState): ReadonlySet<string> => (s === asksOf ? asks : new Set());
export const onAsks = (f: (() => void) | null): void => { asksMoved = f; };
function setHeld(s: GameState | null): void {
  // a state held again keeps what it answered (the month's own answers land on the page a moment before the store
  // moves to it: a read in between goes back to the month on screen)
  if (s !== heldObj) { readMemo = (s && (pastMemo.get(s) ?? stillGood(heldObj, s))) || new Map(); if (s) pastMemo.set(s, readMemo); }
  heldObj = s;
}
/**
 * THE PLAYER'S OWN MARKS: the starred buildings and the standing buy box. No figure in the game comes from them; the
 * only reads that look at them are named here (engine-rs/tests/state_patch.rs keeps the list whole), so after a star
 * every other answer on screen still stands and is not asked again: the largest city's City desk read 6,300 answers
 * over for one star.
 */
const MARKS: Record<string, readonly string[]> = {
  watch: ["attentionItems", "stopRuleData", "stopAt"],
  buyBox: ["attentionItems", "stopRuleData", "stopAt", "inBuyBox"],
};
/** What `was` answered that `now` would answer the same, where only marks differ between them; else null. */
function stillGood(was: GameState | null, now: GameState): Map<string, string> | null {
  if (!was) return null;
  const a = was as unknown as Record<string, unknown>, b = now as unknown as Record<string, unknown>;
  const moved = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => fieldOf(a, k) !== fieldOf(b, k));
  if (!moved.length || moved.some((k) => !Object.hasOwn(MARKS, k))) return null;
  const reads = new Set(moved.flatMap((k) => MARKS[k]));
  return new Map([...readMemo].filter(([k]) => !reads.has(k.slice(0, k.indexOf("\u0001")))));
}
/** The game's current state, for a call that is handed only a piece of it (a record, a holding). */
let current: GameState | null = null;

/** The Rust engine (the typed build) and the town it answers on. */
export function install(rs: IfaceEngine | null, t: IfaceTown | null = null): void {
  dropReady();
  engine = rs; town = t; townAt = null; adopted = null; setHeld(null);
}
/**
 * THE MONTH'S STATE, HELD WITHOUT A SECOND CROSSING (RUST_PORT_PLAN.md phase 6, the desktop build): the native
 * engine played the month and handed back its state's text, which the page parsed into `s`; the page's engine holds
 * that same text, so the screens' calls answer on the month's state with no stringify of it and no drift between
 * two copies. False when there is no engine or town yet (the next call holds `s` as usual). `said`: what that engine
 * answered on this very state already (nativeMonth.ts SAID), under the keys the reads here are kept by.
 */
export function ifaceAdopt(s: GameState, text: string, said?: ReadonlyMap<string, string>): boolean {
  if (!engine || !townReady()) return false;
  if (ready?.text === text && ready.state === s && ready.held && !engine.state_next_take!()) {
    adopted = { n: ready.held, s };
    (globalThis as { bwBigField?: typeof bigField }).bwBigField = bigField;
    ready = null;
    setHeld(s);
    for (const [k, v] of said ?? []) readMemo.set(k, v);
    return true;
  }
  dropReady();
  const { cuts, body } = wire(text), small = engine.state_hold_marked && cuts.length ? marked(s, cuts, body) : null;
  // (an engine that will not take the marks is given the whole text, as one without them is)
  const r = small === null || engine.state_hold_marked!(small) ? engine.state_hold(body) : "";
  if (r) { setHeld(null); return false; }
  setHeld(s);
  for (const [k, v] of said ?? []) readMemo.set(k, v);
  return true;
}

/**
 * THE BIG FIELDS CROSS WHEN A CALL READS THEM (engine-rs state/later.rs). Four fields are four fifths of a large town's
 * text (the marks `decodeNativeState` reads them by), and few calls look at them: the page's engine is given the state
 * with a mark where each stands, and asks for one here the first time something in it looks. What it gets is that
 * state's own field, as the engine wrote it or as the page has read it since: a state is never edited, and only the
 * one adopted last is ever asked about (a new hold leaves no older mark in the engine).
 */
let adopted: { n: number; s: GameState } | null = null;
let holds = 0;
function marked(s: GameState, cuts: Mark[], body: string): string {
  adopted = { n: ++holds, s };
  (globalThis as { bwBigField?: typeof bigField }).bwBigField = bigField;
  let out = "", from = 0;
  for (const c of cuts) {
    out += body.slice(from, c.at(-2) as number) + JSON.stringify(`\u0001later:${holds}:${c.slice(0, -2).join(".")}`);
    from = c.at(-1) as number;
  }
  return out + body.slice(from);
}
/** The text of a field held as a mark (`<hold>:<its keys>`); undefined where that hold is over. */
function bigField(at: string): string | undefined {
  const [n, path] = at.split(":"), keys = path.split("."), key = keys.pop()!;
  if (!adopted || String(adopted.n) !== n) return undefined;
  const d = Object.getOwnPropertyDescriptor(keys.reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], adopted.s), key);
  return (d?.get as Unread | undefined)?.text?.() ?? JSON.stringify(d?.value, replacer);
}

/** A later month than `s` is held: the page has its answers, and the store is about to move to it. */
export const ifaceAhead = (s: GameState): boolean => !!heldObj && heldObj.seed === s.seed && heldObj.month > s.month;

/** The state the game is on (the store calls this when `game` changes). */
export function ifaceState(s: GameState | null): void { current = s; }

// typed columns cross as base64 with their kind (engine/rsDrive.ts's replacer, kept here so the page's bundle
// does not pull the month driver in)
function b64(u8: Uint8Array): string {
  const bytes = u8 as Uint8Array & { toBase64?: () => string };
  if (bytes.toBase64) return bytes.toBase64();
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export const replacer = (_k: string, v: unknown): unknown =>
  ArrayBuffer.isView(v) && !(v instanceof DataView)
    ? { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v;
/** The same without the empty end of a column, whose length goes beside it (engine-rs state/mod.rs ROOM), for a text only an engine reads. */
const roomless = (_k: string, v: unknown): unknown => {
  if (!ArrayBuffer.isView(v) || v instanceof DataView) return v;
  const b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength), n = columnEnd(b);
  return b.length - n < 64 ? replacer("", v) : { __ta: v.constructor.name, b64: b64(b.subarray(0, n)), room: b.length };
};
// NaN and the infinities in a read's answer, which JSON cannot write (engine-rs actions/mod.rs jn)
const NONFINITE: Record<string, number> = { "\u0000NaN": NaN, "\u0000Infinity": Infinity, "\u0000-Infinity": -Infinity };
export const reviver = (_k: string, v: unknown): unknown => {
  if (typeof v === "string") return v.charCodeAt(0) === 0 && v in NONFINITE ? NONFINITE[v] : v;
  const t = v as { __ta?: unknown; b64?: unknown; room?: number } | null;
  if (!t || typeof t !== "object" || typeof t.__ta !== "string" || typeof t.b64 !== "string") return v;
  const bytes = Uint8Array as typeof Uint8Array & { fromBase64?: (s: string) => Uint8Array<ArrayBuffer> };
  let u8: Uint8Array<ArrayBuffer>;
  if (bytes.fromBase64) u8 = bytes.fromBase64(t.b64);
  else {
    const bin = atob(t.b64);
    u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  }
  // (the empty end of a column is not sent: engine-rs state/mod.rs ROOM)
  if (t.room !== undefined && t.room > u8.length) { const whole = new Uint8Array(t.room); whole.set(u8); u8 = whole; }
  return new (globalThis as unknown as Record<string, new (b: ArrayBuffer) => unknown>)[t.__ta](u8.buffer);
};

// A native action returns the whole town. JSON.parse with a reviver calls JS
// for every field, even ordinary numbers. Rust writes literal __ta keys and
// escapes NUL in non-finite answers. Most reads have neither marker.
export function parseEngineJson(text: string): unknown {
  if (text.includes("\\u0000")) return JSON.parse(text, reviver);
  const value = JSON.parse(text);
  return text.includes('"__ta"') ? restoreColumns(value) : value;
}

function restoreColumns(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  if (typeof record.__ta === "string" && typeof record.b64 === "string") return reviver("", record);
  for (const key in record) {
    const child = record[key];
    if (child && typeof child === "object") {
      const restored = restoreColumns(child);
      if (restored !== child) record[key] = restored;
    }
  }
  return value;
}

/** The town into Rust when it is new or was cut; false when it cannot be. */
function townReady(): boolean {
  if (!engine || !town) return false;
  const table = town.parcels(), adj = town.adjacency(), cuts = town.cuts();
  if (!table) return false;
  if (townAt && townAt.table === table && townAt.adj === adj && townAt.cuts === cuts) return true;
  const p = engine.parcels_load(JSON.stringify(table)), a = engine.adjacency_load(JSON.stringify(adj ?? null));
  if (String(p).startsWith("error") || String(a).startsWith("error")) { townAt = null; return false; }
  townAt = { table, adj, cuts };
  for (const s of [heldObj, current]) if (s) pastMemo.delete(s);
  setHeld(null); // a state read before the town changed was read against the old one
  return true;
}
/** `s` held in Rust; the reason not, or null. */
function hold(s: GameState, c: Count): string | null {
  if (s === heldObj) return null;
  // only the game's own state crosses (the store's, ifaceState): a screen that reads another state too (last month's,
  // a projection) would otherwise send the whole state across at every turn between the two, ~0.2 s a time on the
  // page (7 crossings a month where the store set one new state); on another state TypeScript answers
  if (s !== current) return "not the game's state";
  const patch = engine!.state_patch && heldObj ? statePatch(heldObj, s) : null;
  // (a patch the engine will not take leaves it part-way between the two: the whole state then replaces it)
  if (patch === null || engine!.state_patch!(patch)) {
    const r = engine!.state_hold(nativeStateText(s));
    if (r) { setHeld(null); return `hold: ${r.slice(0, 60)}`; }
    adopted = null;
  }
  setHeld(s);
  c.crossings++;
  return null;
}

/** An argument the TypeScript call left undefined (a trailing one is not sent at all). */
const UNDEF = Symbol("undefined");
/** The arguments as Rust's arm takes them (actions/mod.rs: after the state and the town), or why they cannot cross. */
/** Whether a screen's copy holds what the state's object holds (key order aside: a spread keeps it). */
/** Arguments for Rust with the copies of deeds a read was handed (rustArgs "holding"), keyed by bbl. */
type Over = unknown[] & { over?: Record<string, unknown> };
/** The read's argument text: the plain list, or `{over: {holdings}, args}` where a copy of a deed stands in. */
function argTextOf(args: unknown[]): string {
  const o = (args as Over).over;
  return o ? JSON.stringify({ over: { holdings: o }, args: [...args] }, replacer) : JSON.stringify(args, replacer);
}
function sameContent(a: unknown, b: unknown): boolean { return JSON.stringify(a, replacer) === JSON.stringify(b, replacer); }
function rustArgs(spec: Spec, a: unknown[], s: GameState, town: IfaceTown | null = installedTown()): unknown[] | string {
  const out: unknown[] = [];
  let lastRef: string | null = null; // a record and its holding side by side cross as one bbl
  for (let i = 0; i < spec.args.length; i++) {
    const v = a[i];
    switch (spec.args[i]) {
      case "state": if (v !== s) return "a second state"; break;
      case "parcels": if (v !== town?.parcels()) return "another town"; break;
      case "adj": if ((v ?? null) !== (town?.adjacency() ?? null)) return "another town"; break;
      case "econ": if (v !== s.econ) return "an econ not the state's"; break;
      case "econslot": if (v !== s.econ) return "an econ not the state's"; out.push(null); lastRef = null; break;
      case "lender": {
        const l = v as { name?: string } | null;
        if (!l || !(s.lenders ?? []).includes(l as never)) return "a lender not the state's";
        out.push(l.name); lastRef = null;
        break;
      }
      case "deskpx": {
        const px = (s.econ as unknown as { deskPx?: Record<string, unknown> }).deskPx ?? {};
        const k = Object.keys(px).find((x) => px[x] === v);
        if (k === undefined) return "a desk's prices not the state's";
        out.push(k); lastRef = null;
        break;
      }
      case "holding": {
        if (v == null) { out.push(null); lastRef = null; break; }
        const h = v as Holding;
        // the state's own holding, or a copy of it the screen made (the same content: it crosses as the deed)
        const own = s.holdings[h.bbl];
        if (own !== h && (!own || sameContent(own, h) === false)) {
          // a read on the screen's own changed copy: the copy crosses whole and stands in the deed's place for that
          // read alone (engine-rs actions/mod.rs call_held, "over"); an action on one gets no answer
          if (spec.ret !== "read" || typeof h.bbl !== "string") return "a holding not the state's";
          ((out as Over).over ??= {})[h.bbl] = h;
        }
        if (lastRef !== h.bbl) out.push(h.bbl);
        lastRef = h.bbl;
        break;
      }
      case "rec": {
        if (v == null) { out.push(null); lastRef = null; break; }
        const r = v as ParcelRecord;
        // a lot of the town's (the arm resolves it on the held state itself)
        if (!r.bbl || !town?.parcels()[r.bbl]) return "a record not the town's";
        if (lastRef !== r.bbl) out.push(r.bbl);
        lastRef = r.bbl;
        break;
      }
      case "tenant": {
        let at: [string, number] | null = null;
        // a building the screen made for this read (above) may be the tenant's: a seller's roll, read as yours
        const deeds = Object.entries({ ...s.holdings, ...(out as Over).over as GameState["holdings"] | undefined });
        for (const [b, h] of deeds) { const k = h.tenants.indexOf(v as never); if (k >= 0) { at = [b, k]; break; } }
        // a copy of one of the state's tenants (the same content), found where it sits
        if (!at && v && typeof v === "object") {
          const want = JSON.stringify(v, replacer);
          for (const [b, h] of deeds) { const k = h.tenants.findIndex((t) => JSON.stringify(t, replacer) === want); if (k >= 0) { at = [b, k]; break; } }
        }
        if (!at) return "a tenant not the state's";
        out.push(at[0], at[1]); lastRef = null;
        break;
      }
      case "bbl":
        if (v !== lastRef) out.push(v ?? null);
        lastRef = typeof v === "string" ? v : null;
        break;
      case "unsent": if (v != null) return "an argument Rust does not take"; break;
      case "derived": break;
      // the player's own street reader (plans.ts streetReader("you", the firm's short name)), which the arm builds itself
      case "you": {
        const r = v as { id?: string; name?: string; aum?: unknown } | null;
        if (!r || r.id !== "you" || r.name !== (s.firm?.short ?? "you") || r.aum !== undefined) return "a reader not the player's";
        break;
      }
      case "rival": {
        const r = v as { id?: string } | null;
        if (!r || !(s.rivals ?? []).includes(r as never)) return "a firm not the state's";
        out.push(r.id); lastRef = null;
        break;
      }
      case "listing": {
        const l = v as { bbl?: string } | null;
        if (l == null) { out.push(null); lastRef = null; break; }
        if (!(s.listings ?? []).includes(l as never)) return "a listing not the state's";
        out.push(l.bbl); lastRef = null;
        break;
      }
      case "flag": out.push(v != null); lastRef = null; break;
      default: {
        const kind = spec.args[i];
        // the parts of an earlier state a read compares (`part:econ`, `part:rivals,cityJobs`): the state is ~5 MB,
        // and the arm reads those fields alone (actions/stories.rs earlier_part)
        if (kind.startsWith("part:")) {
          if (v == null) { out.push(null); lastRef = null; break; }
          // a dotted path (`econ.capRate`) keeps its parents: { econ: { capRate } }
          const part: Record<string, unknown> = {};
          for (const path of kind.slice(5).split(",")) {
            const keys = path.split(".");
            let from: unknown = v, to = part;
            for (const [i, k] of keys.entries()) {
              from = (from as Record<string, unknown> | null | undefined)?.[k];
              // the last key, or a parent that is not there (as it is not in the state: the arm reads it as absent)
              if (i === keys.length - 1 || from == null) { to[k] ??= from ?? null; break; }
              to = (to[k] ??= {}) as Record<string, unknown>;
            }
          }
          out.push(part);
          lastRef = null; break;
        }
        if (kind.startsWith("key:")) {
          const map = kind.slice(4).split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | null | undefined)?.[k], s) as Record<string, unknown> | null | undefined;
          const k = map && v != null ? Object.keys(map).find((x) => map[x] === v) : undefined;
          if (k === undefined) return `not one of the state's ${kind.slice(4)}`;
          out.push(k); lastRef = null; break;
        }
        if (kind.startsWith("is:")) {
          const own = kind.slice(3).split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | null | undefined)?.[k], s);
          if (v == null || v !== own) return `not the state's ${kind.slice(3)}`;
          lastRef = null; break;
        }
        if (kind.startsWith("field:")) { out.push(v == null ? null : (v as Record<string, unknown>)[kind.slice(6)] ?? null); lastRef = null; break; }
        if (kind.startsWith("index:")) {
          const list = (s as unknown as Record<string, unknown[] | undefined>)[kind.slice(6)] ?? [];
          const k = list.indexOf(v);
          if (k < 0) return `a row not in the state's ${kind.slice(6)}`;
          out.push(k); lastRef = null;
          break;
        }
        // JSON has no NaN or Infinity (a bid "not a number" would reach the arm as null): TypeScript answers it
        if (typeof v === "number" && !Number.isFinite(v)) return "a number JSON cannot carry";
        out.push(v === undefined ? UNDEF : v); lastRef = null;
      }
    }
  }
  // an argument the call left out is not sent: an arm can tell a bid not given from a bid given as null (buyListing)
  while (out.length && out[out.length - 1] === UNDEF) out.pop();
  return Object.assign(out.map((x) => (x === UNDEF ? null : x)), { over: (out as Over).over }) as Over;
}

type Answer = { v: unknown } | { why: string };
/**
 * A STATE BACK FROM RUST IS A SAVE READ BACK (engine/rsDrive.ts does the same): JSON writes Infinity as null, and an
 * approached owner's open-ended clock (negs[].T) comes back null; the game's own load fix-up (acquire.ts migrateNegs)
 * makes it whole; and the loan book is a new object under TypeScript's loan index, so its revision moves
 * (rivalDebt.ts loanBookTouched). Every state the switch takes from Rust goes through it.
 */
export function landed(s: GameState): GameState {
  // acquire.ts migrateNegs: an approached owner's open-ended clock is Infinity, which JSON writes as null
  for (const n of Object.values(s.negs ?? {})) {
    if ((n.T === null || n.T === undefined) && n.clock === "owner") n.T = Infinity;
  }
  for (const r of s.rivals ?? []) delete (r as { coldHolders?: unknown }).coldHolders;
  return s;
}
// The store replaces game objects on changes. Keep only the latest native
// snapshot, keyed weakly so leaving the game releases its text. A new object
// (including an edited copy or a loaded save) must serialize its own fields.
let snapshot = new WeakMap<GameState, string>();

/** The marks of a state's big fields as the engine sent them ([key, .., from, to]; engine-rs state/mod.rs text_with_cuts), and the state's own text.
 *  `fields`: where each field of the state stands, from its key on. */
type Mark = (string | number)[];
type Wire = { cuts: Mark[]; fields?: [string, number, number][]; body: string };
function wire(text: string): Wire {
  if (!text.startsWith('{"cuts":')) return { cuts: [], body: text };
  const at = text.indexOf("\u0001");
  return { ...JSON.parse(text.slice(0, at)) as Omit<Wire, "body">, body: text.slice(at + 1) };
}
/** The newest state's big fields, to be read once the page is idle (`dropStateText`). `own` gives one that has to wait
 *  longer its own piece of the text, so the whole can go. */
let unread: { read: () => void; own: () => void }[] = [];
/** The reader of a big field nobody has read yet, and the text it would read. */
type Unread = (() => unknown) & { text?: () => string };
/** `o[key]` read from its piece of the text the first time anything reads it (a copy, a save and a screen alike), then plain. */
function later(o: Record<string, unknown>, key: string, text: string, from: number, to: number, into: typeof unread = unread): void {
  let whole: string | null = text, piece = "";
  const set = (value: unknown) => { whole = null; piece = ""; Object.defineProperty(o, key, { value, writable: true, enumerable: true, configurable: true }); };
  const get: Unread = () => { const v = parseEngineJson(whole === null ? piece : whole.slice(from, to)); set(v); return v; };
  get.text = () => (whole === null ? piece : whole.slice(from, to));
  Object.defineProperty(o, key, { get, set, enumerable: true, configurable: true });
  // a slice keeps the text it is of; joined to a space and looked into, it is written out as a string of its own
  into.push({ read: () => { void o[key]; }, own: () => { if (whole !== null) { piece = " " + whole.slice(from, to); piece.charCodeAt(1); whole = null; } } });
}
/** `o[key]` to hold against another's: one nobody has read yet is not read for it (it is no other state's value: a copy reads it). */
function fieldOf(o: Record<string, unknown>, key: string): unknown {
  const d = Object.getOwnPropertyDescriptor(o, key);
  return d?.get ?? d?.value;
}
function ownPieces(): void { for (const f of unread) f.own(); unread = []; }

/**
 * The state from the engine's text. Its big fields (the household register's columns, the firms' ledger, the street's
 * rolls) are three quarters of the text and few screens read them: where the engine marked them off, each is parsed
 * when something first reads it, so a month's click does not wait for them.
 */
export function decodeNativeState(sent: string): GameState {
  if (ready?.text === sent) { const s = landReady(); if (s) return s; }
  const { cuts, body: text } = wire(sent);
  ownPieces();
  let rest = "", from = 0;
  for (const c of cuts) { rest += text.slice(from, c.at(-2) as number) + "null"; from = c.at(-1) as number; }
  const state = parseEngineJson(cuts.length ? rest + text.slice(from) : text) as GameState;
  for (const c of cuts) {
    const [a, b] = c.slice(-2) as [number, number], keys = c.slice(0, -2) as string[], key = keys.pop()!;
    later(keys.reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], state) as Record<string, unknown>, key, text, a, b);
  }
  snapshot = new WeakMap();
  keepText(state, text, !text.includes("\\u0000"));
  return landed(state);
}

/**
 * THE NEXT MONTH READ BEFORE IT IS PLAYED. The text of the month after the one on screen is here a second after it, and
 * waits for a click. Reading it (10 to 15 MB beside the big fields: the page's parse and its engine's) was most of what
 * the click took, so it is read while the page is idle, a few fields to a turn, into a state nobody sees; the engine
 * puts its own together beside the one it holds. A click that comes meanwhile reads what is left. Nothing of the
 * state on screen is touched until the month lands (`decodeNativeState`, `ifaceAdopt`), and a month that is not to be is
 * dropped whole (`dropReady`).
 */
interface Ready {
  text: string; body: string;
  state: GameState | null;
  /** the page's engine has all of it, under this hold (0: it has not, and is given the text as ever) */
  held: number;
  unread: typeof unread;
  plain: boolean;
  /** One turn's reading; true once there is no more. */
  read: () => boolean;
}
let ready: Ready | null = null;
/** [K] Letters read in one turn: 4 to 8 ms on the page and in its engine (one field may be longer). */
const TURN = 300_000;
export function dropReady(): void {
  if (!ready) return;
  ready = null;
  engine?.state_next_drop?.();
}
/** Starts reading `text`, the next month's as the engine sent it. Nothing where the engine did not say where its fields stand. */
export function readReady(text: string, done?: () => void): void {
  if (ready?.text === text) return;
  dropReady();
  const { cuts, fields, body } = wire(text);
  if (!fields?.length) return;
  const state: Record<string, unknown> = {}, keys = JSON.stringify(fields.map((f) => f[0])), hold = ++holds;
  let i = 0, inEngine = !!engine?.state_next && !!heldObj && cuts.length > 0;
  const mine: Ready = {
    text, body, state: null, held: 0, unread: [], plain: true,
    read: () => {
      if (i < fields.length) {
        const from = fields[i][1], had = i;
        while (i < fields.length && (i === had || fields[i][2] - from <= TURN)) i++;
        const to = fields[i - 1][2], within = cuts.filter((c) => (c.at(-2) as number) >= from && (c.at(-1) as number) <= to);
        const piece = (put: (c: Mark) => string) => {
          let out = "", at = from;
          for (const c of within) { out += body.slice(at, c.at(-2) as number) + put(c); at = c.at(-1) as number; }
          return `{${out}${body.slice(at, to)}}`;
        };
        Object.assign(state, parseEngineJson(piece(() => "null")));
        for (const c of within) {
          const [a, b] = c.slice(-2) as [number, number], path = c.slice(0, -2) as string[], key = path.pop()!;
          later(path.reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], state) as Record<string, unknown>, key, body, a, b, mine.unread);
        }
        if (inEngine) inEngine = !engine!.state_next!(`{"keys":${keys},"set":${piece((c) => JSON.stringify(`\u0001later:${hold}:${c.slice(0, -2).join(".")}`))}}`);
        return false;
      }
      mine.plain = !body.includes("\\u0000");
      mine.state = state as unknown as GameState;
      mine.held = inEngine ? hold : 0;
      if (!inEngine) engine?.state_next_drop?.();
      return true;
    },
  };
  ready = mine;
  const turn = () => {
    if (ready !== mine || mine.state) return;
    try { if (!mine.read()) idle(turn); else done?.(); } catch { if (ready === mine) dropReady(); }
  };
  idle(turn);
}
/** The next month's state, once all of it is read (to look at: it is on no screen). */
export const readyState = (text: string | null | undefined): GameState | null => (ready && ready.text === text ? ready.state : null);
const idle = (f: () => void) => { if (typeof requestIdleCallback === "function") requestIdleCallback(f, { timeout: 1000 }); else setTimeout(f); };
/** The state read so, what was left of it read now, as `decodeNativeState` gives it; null where it could not be read. */
function landReady(): GameState | null {
  const r = ready!;
  try { while (!r.state) r.read(); } catch { dropReady(); return null; }
  ownPieces();
  unread = r.unread;
  snapshot = new WeakMap();
  keepText(r.state!, r.body, r.plain);
  return landed(r.state!);
}
/** `text` is what `state` was read from, and what it would be written as. */
function keepText(state: GameState, text: string, plain: boolean): void {
  // An owner clock of null becomes Infinity, which serializes back to null.
  // Other legacy fixups can change the wire representation. Re-encode those.
  if (plain && !state.rivals?.some(r => "coldHolders" in r)
      && !Object.values(state.negs ?? {}).some(n => n.clock === "owner" && n.T === undefined)) {
    snapshot.set(state, text);
  }
}

export function nativeStateText(state: GameState): string {
  return snapshot.get(state) ?? JSON.stringify(state, replacer);
}

/** Every engine holds the latest state: nobody reads its text again (an engine that comes later has it written anew).
 *  The whole map goes, not one key: a copy of that state (its alerts put away as toasts) would leave the original's text. */
export function dropStateText(): void {
  snapshot = new WeakMap();
  // what no screen has asked for yet is read now, one field to an idle moment: a page opened later finds it there, and
  // so does the autosave (which goes by what its write cost)
  const rest = unread;
  const next = () => {
    if (unread !== rest) return;   // (a newer state is in: `ownPieces`)
    rest.shift()?.read();
    if (rest.length) requestIdleCallback(next);
  };
  if (typeof requestIdleCallback === "function") requestIdleCallback(next); else ownPieces();
}
/**
 * The states one engine thread left waiting for the other (state/nativeMonth.ts), and the key each waits under: only
 * one the page holds just as the engine wrote it (its snapshot), so taking it is the same as sending its text.
 */
const passed = new WeakMap<GameState, string>();
/** The last of them: what the page makes of it before any thread has it (a month whose old news is put away as it lands) starts from there. */
let lastPassed: WeakRef<GameState> | null = null;
/** `held`: lane 0 lent the very state it holds for this object, which is `state` however the page came by it. */
export function passedAs(state: GameState, key: string, held = false): void {
  if (!held && !snapshot.has(state)) return;
  passed.set(state, key);
  lastPassed = new WeakRef(state);
}
/**
 * `state` onto an engine thread: taken from where the other thread left it, else what changed from the state the thread
 * holds (`was`; null: nothing known) or from the last one left waiting, else sent as its text. "" or why not.
 */
export async function sendState(state: GameState, call: NativeCall, was: GameState | null = null): Promise<string> {
  const key = passed.get(state);
  if (key) {
    passed.delete(state);
    if (await call("state_take", key) === "") return "";
    was = null;   // (the thread may have been given another state while it was asked)
  }
  const patch = was ? statePatch(was, state) : null;
  if (patch !== null && await call("state_patch", patch) === "") return "";
  const from = lastPassed?.deref(), at = from && passed.get(from), step = at ? statePatch(from!, state) : null;
  if (step !== null) {
    passed.delete(from!);
    if (await call("state_take", at!) === "" && await call("state_patch", step) === "") return "";
  }
  return call("state_hold", nativeStateText(state));
}

/**
 * ONLY WHAT CHANGED CROSSES (engine-rs state/patch.rs). A state is ~50 MB of text in the largest city, 0.5-0.8 s to
 * write out on the page's thread, and most of what a player does replaces one or two of its ~90 fields: the store
 * spreads the old state into a new object, so a field that did not change is the very same value. From a state an
 * engine holds (`was`) to the next, the patch names every field and carries the new ones; the economy (~10 MB of rent
 * rolls, of which a purchase changes one short index) is patched field by field in its turn.
 *
 * Null where the whole state is the better way: the engine's own text of `now` is at hand, or nothing is shared.
 */
export function statePatch(was: GameState, now: GameState): string | null {
  const from = answered.get(now);
  if (from && from.was.deref() === was) return from.patch;
  if (snapshot.has(now)) return null;
  return changes(was as unknown as Fields, now as unknown as Fields, "econ");
}
type Fields = Record<string, unknown>;
type Patch = { keys: string[]; set: Fields; part?: Record<string, PartOf>; in?: Record<string, Patch> };
/** What changed in a long field (engine-rs state/parts.rs): a list as stretches of the old one and new records, a book as
 *  the keys that went and the records that are new or changed, the log of reasons as each of its two. */
type PartOf = { list: ([number, number] | { put: unknown[] })[] } | { map: { drop: string[]; set: Fields } } | { of: Record<string, PartOf>; next: unknown };
function parted(old: unknown, p: PartOf): unknown {
  if ("list" in p) return p.list.flatMap((x) => Array.isArray(x) ? (old as unknown[]).slice(x[0], x[1]) : x.put);
  if ("map" in p) {
    const next = { ...(old as Fields) };
    for (const k of p.map.drop) delete next[k];
    return Object.assign(next, p.map.set);
  }
  const next: Fields = { ...(old as Fields), next: p.next };
  for (const [k, q] of Object.entries(p.of)) next[k] = parted((old as Fields)[k], q);
  return next;
}
/** The patch from `a` to `b`, `inner` patched in its turn; null where most of it changed. */
function changes(a: Fields, b: Fields, inner?: string): string | null {
  const keys = Object.keys(b).filter((k) => fieldOf(b, k) !== undefined);
  let set = keys.filter((k) => fieldOf(b, k) !== fieldOf(a, k));
  if (set.length * 2 > keys.length) return null;
  const within = inner && set.includes(inner) && a[inner] && b[inner] ? changes(a[inner] as Fields, b[inner] as Fields) : null;
  if (within) set = set.filter((k) => k !== inner);
  return `{"keys":${JSON.stringify(keys)},"set":{${set.map((k) => `${JSON.stringify(k)}:${JSON.stringify(b[k], replacer)}`).join(",")}}${within ? `,"in":{"${inner}":${within}}` : ""}}`;
}
/** `old` moved on by a patch: the same values wherever it names no change. */
function patched(old: Fields, p: Patch): Fields {
  const next: Fields = {};
  for (const k of p.keys) next[k] = p.in && k in p.in ? patched(old[k] as Fields, p.in[k]) : p.part && k in p.part ? parted(old[k], p.part[k]) : k in p.set ? p.set[k] : old[k];
  return next;
}
/** The states made from an engine's patch: that patch again, for the page's own engine to follow by. */
const answered = new WeakMap<GameState, { was: WeakRef<GameState>; patch: string }>();
/** `was` after an action the engine answered with the fields it changed; every other field is the same value. */
export function patchedState(was: GameState, patch: string): GameState {
  const s = landed(patched(was as unknown as Fields, parseEngineJson(patch) as Patch) as unknown as GameState);
  answered.set(s, { was: new WeakRef(was), patch });
  return s;
}

/** A read's answer (the second part of iface_call's answer) as TypeScript returns it: the switch's own fix-ups. */
function readValue(name: string, spec: Spec, ret: string, a: unknown[], s: GameState, c: Count): unknown {
  const r = parseEngineJson(ret) as unknown;
  // a read that hands back a whole state (save.ts prepareSaveForResume: `{ ok, state }`)
  const st = (r as { state?: GameState } | null)?.state;
  if (st && typeof st === "object" && "econ" in st) landed(st);
  if (spec.inf && r && typeof r === "object") for (const k of spec.inf) if ((r as Record<string, unknown>)[k] === null) (r as Record<string, unknown>)[k] = Infinity;
  if (spec.post === "ownerIndex" && r) {
    const o = r as { books: [string, string[]][]; rivals: string[] };
    const byId = new Map((s.rivals ?? []).map((x) => [x.id, x] as const));
    return { books: new Map(o.books), rivals: new Map(o.rivals.map((id) => [id, byId.get(id)])) };
  }
  if (spec.post === "portfolioQuote" && r) {
    // the arm answers capAtAsk for one ask: each call asks again (with the ask after the deeds); NaN with no answer
    const one: Spec = { ...spec, post: undefined, args: [...spec.args, "json"] };
    (r as { capAtAsk: (k: number) => number }).capAtAsk = (k: number) => {
      // (in the desktop app the ask is one more read off the cache: there is no engine in the page to ask)
      const got = !engine && NATIVE_READS ? nativeCached(name, one, [...a, k], c) : rustAnswer(name, one, [...a, k], c);
      return "v" in got ? (got.v as { capAtAsk: number }).capAtAsk : NaN;
    };
  }
  return r === null && spec.undef ? undefined : r;
}
/** The call answered by Rust on `s` (held first), as TypeScript would return it, or why not. */
function rustAnswer(name: string, spec: Spec, a: unknown[], c: Count): Answer {
  if (!engine) return { why: "no engine" };
  // A CALL THAT MAKES A STATE (newGame): none is held before it, and the one it makes is held after it, so the
  // calls on it that follow (firstListings, the screens' reads) do not cross
  if (spec.ret === "state" && !spec.args.includes("state")) {
    if (!engine.iface_make) return { why: "no make in this engine" };
    if (!townReady()) return { why: "no town" };
    const args = rustArgs(spec, a, (current ?? {}) as GameState);
    if (typeof args === "string") return { why: args };
    let got: string;
    try { got = engine.iface_make(name, JSON.stringify(args, replacer)); }
    catch (e) { engine = null; setHeld(null); return { why: `rust threw: ${String((e as Error)?.message ?? e).slice(0, 60)}` }; }
    if (got.startsWith("error: ")) return { why: got.startsWith("error: no action") ? "rust: no action" : `rust: ${got.slice(7, 60)}` };
    const next = landed(parseEngineJson(got.slice(got.indexOf("\u0001") + 1)) as GameState);
    setHeld(next);
    return { v: next };
  }
  const s = (spec.args.includes("state") ? a[spec.args.indexOf("state")] : current) as GameState | null;
  if (!s) return { why: "no state" };
  if (!townReady()) return { why: "no town" };
  const args = rustArgs(spec, a, s);
  if (typeof args === "string") return { why: args };
  const argText = argTextOf(args);
  const key = spec.ret === "read" ? `${name}\u0001${argText}` : null;
  if (key !== null && !(args as Over).over) noteAsk(s, key);
  if (s !== heldObj && key !== null) {
    const past = pastMemo.get(s)?.get(key);
    if (past !== undefined) { c.memo++; return { v: readValue(name, spec, past.split("\u0001")[1], a, s, c) }; }
  }
  const why = hold(s, c);
  if (why) return { why };
  let got: string;
  const known = key === null ? undefined : readMemo.get(key);
  if (known !== undefined) { c.memo++; got = known; }
  else try { got = engine.iface_call(name, argText, spec.ret === "read"); if (key !== null && !got.startsWith("error: ")) readMemo.set(key, got); }
  catch (e) { engine = null; setHeld(null); return { why: `rust threw: ${String((e as Error)?.message ?? e).slice(0, 60)}` }; } // a panic leaves the instance unusable
  if (got.startsWith("error: ")) return { why: got.startsWith("error: no action") ? "rust: no action" : `rust: ${got.slice(7, 60)}` };
  const [head, ret, after] = got.split("\u0001");
  const h = JSON.parse(head) as { err?: string; msg?: string };
  if (spec.ret === "read") return { v: readValue(name, spec, ret, a, s, c) };
  const r = parseEngineJson(ret) as unknown;
  // an action: the state it was given where Rust's is as it was (a refusal, or nothing to do: TypeScript hands back
  // that very object), else the state Rust now holds
  let next = s;
  // THE CROSSING IS A SAVE AND A LOAD (as engine/rsDrive.ts lands the month): landed() (above)
  if (after) { next = landed(parseEngineJson(after) as GameState); setHeld(next); }
  if (spec.ret === "state") return { v: next };
  return { v: { s: next, ...h, ...(r && typeof r === "object" ? r : {}) } };
}

// ---- comparing as the screen sees a value ----
/**
 * Canonical text of a value: keys sorted, and Infinity, -0, NaN and undefined kept apart from null and 0. A key
 * holding undefined reads as no key (JSON drops it, and a screen reading `o.k` sees undefined either way).
 */
export function shown(v: unknown): string {
  const norm = (x: unknown): unknown => {
    if (typeof x === "number") return Number.isFinite(x) ? (Object.is(x, -0) ? "#-0" : x) : `#${x}`;
    if (x === undefined) return "#undefined";
    if (!x || typeof x !== "object") return x;
    if (ArrayBuffer.isView(x)) return replacer("", x);
    if (Array.isArray(x)) return x.map(norm);
    const o = x as Record<string, unknown>;
    return Object.fromEntries(Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => [k, norm(o[k])]));
  };
  return JSON.stringify(norm(v)) ?? "#undefined";
}
const now = () => globalThis.performance?.now() ?? Date.now();

/** Each wrapper to its arm's name and spec: the native path finds them here. */
const SPECS = new Map<Function, { name: string; spec: Spec }>();

/** One call on the native engine (godot/engineClient.ts nativeEngine.call): the call, its strings, number and read flag. */
export type NativeCall = (call: string, a?: string, b?: string, n?: number, read?: boolean) => Promise<string>;
/** The native engine's lane 0 between months (engine/nativeMonth.ts): its town, and the state it holds. */
export interface NativeLane {
  town(parcels: ParcelTable, adjacency: Record<string, string[]> | null, cuts: number): Promise<void>;
  held(): GameState | null;
  setHeld(s: GameState | null): void;
  /** Moves every time another state is put on the lane, or taken for a month. */
  revision(): number;
}
/**
 * AN ACTION ANSWERED BY THE NATIVE ENGINE (TS_RETIRE_PLAN.md step 2b): the async counterpart of rustAnswer for the
 * desktop, where engine-rs runs in Godot's process and the page reaches it by message. `fn` is the action the store
 * imports (the engine's function or its wrapper); `a` its arguments, the state among them. The state crosses only
 * when lane 0 does not already hold it (the month it played, or the last action's result). Returns the action's
 * result as the wrapper returns it, or why not (the caller then has no answer: state/nativeActions.ts).
 */
export async function nativeAnswer(fn: Function, a: unknown[], parcels: ParcelTable, adjacency: Record<string, string[]> | null,
  call: NativeCall, lane: NativeLane): Promise<{ v: unknown } | { why: string }> {
  return onLane<unknown>(fn, [a], parcels, adjacency, call, lane, async (name, [args], land) => {
    const got = await call("iface_act", name, args);
    if (got.startsWith("error: ")) return { why: `rust: ${got.slice(7, 60)}` };
    const [head, ret, after] = got.split("\u0001");
    const h = JSON.parse(head) as { err?: string; msg?: string };
    const r = parseEngineJson(ret) as unknown;
    const next = land(after);
    if (SPECS.get(fn)!.spec.ret === "state") return { v: next };
    return { v: { s: next, ...h, ...(r && typeof r === "object" ? r : {}) } };
  });
}
/** What one action of many said (`actEach`): the game is the one they all left. */
export interface Said1 { err?: string; msg?: string }
/**
 * One action done to many buildings, each on the state the one before it left, in one message (engine-rs actions/mod.rs
 * acts_held): what changed comes back once. The argument lists all name the state the first one starts from.
 */
export async function nativeAnswers(fn: Function, lists: unknown[][], parcels: ParcelTable, adjacency: Record<string, string[]> | null,
  call: NativeCall, lane: NativeLane): Promise<{ v: { s: GameState; said: Said1[] } } | { why: string }> {
  return onLane<{ s: GameState; said: Said1[] }>(fn, lists, parcels, adjacency, call, lane, async (name, texts, land) => {
    const got = await call("iface_acts", name, JSON.stringify(texts));
    if (got.startsWith("error: ")) return { why: `rust: ${got.slice(7, 60)}` };
    const cut = got.indexOf("\u0002");
    const said = (JSON.parse(got.slice(0, cut)) as string[]).map((x) => JSON.parse(x.slice(0, x.indexOf("\u0001"))) as Said1);
    return { v: { s: land(got.slice(cut + 1)), said } };
  });
}
/** `ask` with the state and the town on the lane; `land` makes the state an action left from its patch ("": as it was). */
async function onLane<R>(fn: Function, lists: unknown[][], parcels: ParcelTable, adjacency: Record<string, string[]> | null,
  call: NativeCall, lane: NativeLane, ask: (name: string, args: string[], land: (patch: string) => GameState) => Promise<{ v: R } | { why: string }>): Promise<{ v: R } | { why: string }> {
  const w = SPECS.get(fn);
  if (!w) return { why: "not a wrapped function" };
  const { name, spec } = w;
  if (spec.ret === "read") return { why: "a read (the native path takes actions)" };
  if (!spec.args.includes("state")) return { why: "no state" };
  const s = lists[0][spec.args.indexOf("state")] as GameState;
  const t: IfaceTown = { parcels: () => parcels, adjacency: () => adjacency, cuts: () => s.cutOrder?.length ?? 0 };
  const texts: string[] = [];
  for (const a of lists) {
    const args = rustArgs(spec, a, s, t);
    if (typeof args === "string") return { why: args };
    texts.push(JSON.stringify(args, replacer));
  }
  try {
    await lane.town(parcels, adjacency, s.cutOrder?.length ?? 0);
    // what the lane holds is about to be another state: until the answer is in, nothing else may count on it
    // (and if something else put a state there while this one crossed, it crosses again)
    let at: number;
    do {
      const was = lane.held();
      lane.setHeld(null);
      at = lane.revision();
      const r = was === s ? "" : await sendState(s, call, was);
      if (r) return { why: `hold: ${r.slice(0, 60)}` };
    } while (lane.revision() !== at);
    return await ask(name, texts, (patch) => {
      const next = patch ? patchedState(s, patch) : s;
      if (lane.revision() === at) lane.setHeld(next);
      return next;
    });
  } catch (e) {
    lane.setHeld(null);
    return { why: `native: ${String((e as Error)?.message ?? e).slice(0, 60)}` };
  }
}


// ---- the screens' reads, answered by the native engine (TS_RETIRE_PLAN.md step 2b, reads) ----
/**
 * THE SCREENS' READS ON THE NATIVE ENGINE. The screens read synchronously while they render; the native engine
 * (engine-rs in Godot's process) answers by message. So the page keeps a cache of its answers for the state on
 * screen: a wrapped read is served from it when the same read (name and arguments as they cross) was answered on
 * this state. A miss queues the read and returns its last answer or an empty value. Each fill answers only
 * outstanding requests and notifies subscribers. After a state change, screens request their own reads again,
 * so previously visited screens do not add work to every action.
 */
function nativeReadsAsked(): boolean {
  // on by default in the page (owner, 2026-12-18); `?native-reads=0` or localStorage "0" turns it off. Node (tests)
  // keeps it off unless BW_NATIVE_READS=1. It answers only where the native engine is there (the desktop app).
  try { if (new URLSearchParams(globalThis.location?.search ?? "").get("native-reads") === "0") return false; } catch { /* no location */ }
  try { if (globalThis.localStorage?.getItem("bw-native-reads") === "0") return false; } catch { /* no storage */ }
  if (typeof (globalThis as { document?: unknown }).document !== "undefined") return true;
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.BW_NATIVE_READS === "1";
}
const NATIVE_READS = nativeReadsAsked();
/**
 * Bound both outstanding reads and previous answers, independently. The outstanding ones hold a read of every lot in
 * the biggest town (4,404) and to spare: under that, a list of all buildings dropped its first rows' reads each
 * round and asked for them again the next.
 */
const WANT_MAX = 12000, LAST_MAX = 4000;
const nr = {
  /** the state the cache answers for */
  s: null as GameState | null,
  town: null as IfaceTown | null,
  answers: new Map<string, string>(),
  /** every read's latest answer, on whichever state (shown until the fill answers it on the state on screen) */
  last: new Map<string, string>(),
  want: new Map<string, { name: string; argText: string }>(),
  /** the reads the engine refused on this state: not asked again until it changes */
  no: new Set<string>(),
  hits: 0, misses: 0, filled: 0, version: 0,
  subs: new Set<() => void>(),
  filler: null as null | ((s: GameState) => void),
  /** the fills Rust refused, by read and its first words (a read always answered in TypeScript says why) */
  refused: new Map<string, string>(),
};
/** Why the native engine refused a read when filling (test/native-reads.mjs reports it). */
export const nativeReadsRefused = (): Map<string, string> => nr.refused;
export const nativeReadsOn = (): boolean => NATIVE_READS;
/** Reads given their empty value because no answer has come yet, on this state or any before it. */
let emptyReads = 0;
/** How many reads so far drew an empty value for an answer on its way: more after a render than before it, and the render holds a
 *  $0 or a "None" that nobody worked out. (A read with last month's answer to show, or one the engine refuses, is not counted.) */
export const readsEmpty = (): number => emptyReads;
// A refused argument or absent engine can yield a placeholder without a cache miss.
let unansweredReads = 0, refusedReads = 0;
/** Only synchronous reads within the callback count. (Whoever asks this way is told, and draws no empty value: not in readsEmpty.) */
export function withReadStatus<T>(read: () => T) {
  const before = nr.misses, unanswered = unansweredReads, empty = emptyReads;
  const value = read();
  emptyReads = empty;
  return { value, pending: nr.misses !== before, placeholder: unansweredReads !== unanswered };
}
/** How many reads so far had no answer yet: the same before and after some reads, there is nothing more to wait for. */
export const readsUnanswered = (): number => unansweredReads - refusedReads;
/** How many reads so far had no answer of their own for the state on screen (withReadStatus's `pending`, over a whole render). */
export const readsMissed = (): number => nr.misses;
/** A figure kept from reads that had no answer of their own yet, handed out again (ui/derive.ts): as unsettled as when it was read. */
export const missedAgain = (): void => { nr.misses++; };
/** Whether the engine still owes the screens an answer. */
export const nativeReadsWanted = (): boolean => nr.want.size > 0;
/** What the cache has done: answers served, misses (previous or empty answers), reads filled, fills (its version). */
export function nativeReadsStats(): { hits: number; misses: number; filled: number; version: number; wanted: number; cached: number } {
  return { hits: nr.hits, misses: nr.misses, filled: nr.filled, version: nr.version, wanted: nr.want.size, cached: nr.answers.size };
}
export function nativeReadsReset(): void { nr.s = null; nr.answers.clear(); nr.no.clear(); nr.last.clear(); nr.want.clear(); nr.hits = nr.misses = nr.filled = 0; }
/** Calls `f` each time a fill lands; returns the unsubscribe. */
export function nativeReadsSubscribe(f: () => void): () => void { nr.subs.add(f); return () => { nr.subs.delete(f); }; }
export const nativeReadsVersion = (): number => nr.version;
/** The town the reads cross on (its parcel table and adjacency): set when the page has it, so a first miss is noted. */
export function nativeReadsTown(parcels: ParcelTable, adjacency: Record<string, string[]> | null, cuts: () => number): void {
  // Lot IDs repeat across towns. A prior campaign is not the previous month.
  if (nr.town && nr.town.parcels() !== parcels) nativeReadsReset();
  nr.town = { parcels: () => parcels, adjacency: () => adjacency, cuts };
}
/** The page's filler (state/nativeReads.ts): asked to fill for a state after a render that missed. */
export function nativeReadsFiller(f: ((s: GameState) => void) | null): void { nr.filler = f; }
// These Rust queries use only the complete arguments in the cache key or
// static tables. Other reads can consult the held state even without a state
// argument (for example, records are often passed as just their lot ID).
const argumentOnly = new Set(["onIncome", "appraise", "ordinal", "sellerText"]);
let refill = false;
/** A read on `s` from the cache, or why not (the read is then noted as wanted). */
function nativeCached(name: string, spec: Spec, a: unknown[], c: Count): Answer {
  const s = (spec.args.includes("state") ? a[spec.args.indexOf("state")] : current) as GameState | null;
  if (!s) return { why: "no state" };
  if (!nr.town) return { why: "no town" };
  const args = rustArgs(spec, a, s, nr.town);
  if (typeof args === "string") return { why: args };
  const argText = argTextOf(args);
  const key = `${name}\u0001${argText}`;
  const got = (nr.s === s ? nr.answers.get(key) : undefined)
    ?? (argumentOnly.has(name) ? nr.last.get(key) : undefined);
  if (got !== undefined) { nr.hits++; return { v: readValue(name, spec, got, a, s, c) }; }
  if (nr.s === s && nr.no.has(key)) { refusedReads++; return { why: "refused" }; }
  nr.misses++;
  // the same read's answer on the state before (a month or an action ago) until the fill answers it on this one
  const last = nr.last.get(key);
  nr.want.delete(key);
  nr.want.set(key, { name, argText });
  if (nr.want.size > WANT_MAX) {
    const oldest = nr.want.keys().next().value as string;
    nr.want.delete(oldest);
  }
  // a render that missed asks for a fill once it is over (one at a time; the fill itself asks only what is new)
  if (nr.filler && !refill) { refill = true; queueMicrotask(() => { refill = false; if (nr.filler) nr.filler(current ?? s); }); }
  if (last !== undefined) return { v: readValue(name, spec, last, a, s, c), stale: true } as Answer;
  // Never substitute another parcel's record or quote. A dependent read would
  // send that other BBL back to Rust and show its income against this asking price.
  emptyReads++;
  return { why: nr.s === s ? "not filled" : "another state" };
}
/**
 * Ask the native engine for every wanted read on `s` (held on lane 0 first, unless it is already), keep the answers,
 * and tell the subscribers. Stops early when the lane or the state moves on (the next fill starts again). Resolves to
 * the reads answered.
 */
export async function nativeReadsFill(s: GameState, parcels: ParcelTable, adjacency: Record<string, string[]> | null,
  call: NativeCall, lane: NativeLane): Promise<number> {
  nr.town = { parcels: () => parcels, adjacency: () => adjacency, cuts: () => s.cutOrder?.length ?? 0 };
  if (nr.s !== s) { nr.s = s; nr.answers = new Map(); nr.no.clear(); }
  let n = 0, no = 0;
  try {
    await lane.town(parcels, adjacency, s.cutOrder?.length ?? 0);
    const was = lane.held();
    if (was !== s) {
      lane.setHeld(null);
      const at = lane.revision();
      if (await sendState(s, call, was)) return 0;
      // an action took the lane: asked again once it is done (state/nativeReads.ts fill)
      if (lane.revision() !== at) { setTimeout(() => nr.filler?.(s), 0); return 0; }
      lane.setHeld(s);
    }
    // every wanted read sent at once: the engine thread answers them in order, and the page waits one round trip
    // for all of them, not one per read (a screen asks dozens; each round trip waits on Godot's frame)
    const asks = [...nr.want].filter(([key]) => !nr.answers.has(key));
    const gots = await Promise.all(asks.map(([, w]) => call("iface_call", w.name, w.argText, 0, true).catch((e) => `error: ${String(e)}`)));
    asks.forEach(([key, w], i) => {
      const got = gots[i];
      // (sent while the lane held `s`, and the lane answers in order: whatever is put there since, these are on `s`)
      if (nr.s !== s) return;
      // A fulfilled request leaves the queue. Keep its last value for the
      // next render, but only refresh it if a screen actually asks again.
      nr.want.delete(key);
      if (got.startsWith("error: ")) {
        if (!nr.refused.has(w.name)) nr.refused.set(w.name, got.slice(7, 90));
        nr.no.add(key);
        no++;
        return;
      }
      const v = got.split("\u0001")[1];
      nr.answers.set(key, v);
      nr.last.delete(key);
      nr.last.set(key, v);
      if (nr.last.size > LAST_MAX) nr.last.delete(nr.last.keys().next().value as string);
      n++;
    });
  } catch { lane.setHeld(null); }
  nr.filled += n;
  if (n || no) { nr.version++; nr.subs.forEach((f) => f()); }
  return n;
}

/**
 * NO ANSWER: an action leaves the state as it was (a refusal the store shows), a read gives its safe empty value
 * (`none`), and a read with none throws: the screen asking it needs the engine.
 */
function noAnswer(name: string, spec: Spec, a: unknown[], why: string): unknown {
  const s = spec.args.includes("state") ? a[spec.args.indexOf("state")] as GameState : null;
  if (spec.ret === "state") return s;
  if (spec.ret === "act") return { s, err: `no engine answer (${why})`, msg: `The engine did not answer (${why}).` };
  unansweredReads++;
  if (spec.undef) return undefined;
  if ("none" in spec) return structuredClone(spec.none);
  throw new Error(`${name}: no engine answer (${why})`);
}

/** Whether `fn` hands back a bare state (a setter), with no place to say it was not answered. */
export function isSetter(fn: unknown): boolean { return SPECS.get(fn as never)?.spec.ret === "state"; }

/**
 * THE WRAPPER (src/iface/gen): the call answered by the installed engine (the typed WebAssembly build, synchronous),
 * else by the native engine's read cache, else no answer (`noAnswer`).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function via<F extends (...a: any[]) => any>(name: string, spec: Spec): F {
  const w = ((...a: Parameters<F>) => {
    const c = countOf(name);
    c.calls++;
    if (engine) {
      const t = now();
      const r = rustAnswer(name, spec, a, c);
      if ("v" in r) { c.rs++; c.rsMs += now() - t; return r.v; }
      fell(c, r.why);
      return noAnswer(name, spec, a, r.why);
    }
    // the desktop's native engine: the screens' reads from its cache (nativeReadsFill)
    if (NATIVE_READS && spec.ret === "read") {
      const r = nativeCached(name, spec, a, c);
      if ("v" in r) { c.rs++; return r.v; }
      fell(c, r.why);
      return noAnswer(name, spec, a, r.why);
    }
    fell(c, "no engine");
    return noAnswer(name, spec, a, "no engine");
  }) as F;
  SPECS.set(w, { name, spec });
  return w;
}

if (typeof window !== "undefined")
  (window as unknown as { __iface?: object }).__iface = { mode: ifaceMode, report: ifaceReport, reset: ifaceReset, totals: ifaceTotals };

/**
 * A SAVE RESUMED BY THE NATIVE ENGINE (TS_RETIRE_PLAN.md step 2b, the load path): save.ts prepareSaveForResume on
 * engine-rs (actions/creation.rs open_save, creation/load.rs load_save), which goes on holding the state it answers: a
 * save's whole text crosses once each way. It comes back as a month does, its big fields read when something asks.
 */
export async function nativeResume(raw: GameState, call: NativeCall, lane: NativeLane):
  Promise<{ v: { ok: true; state: GameState } | { ok: false; reason: string } } | { why: string }> {
  try {
    const text = JSON.stringify(raw, roomless);
    await new Promise((r) => setTimeout(r));   // (the start screen moves on between writing 50 MB and sending it)
    lane.setHeld(null);
    const mine = lane.revision(), got = await call("state_open", text);
    if (got.startsWith("refused: ")) return { v: { ok: false, reason: got.slice(9) } };
    if (got.startsWith("error: ")) return { why: `rust: ${got.slice(7, 60)}` };
    const state = decodeNativeState(got);
    // (unless a month begun meanwhile has put its own state on the lane)
    if (lane.revision() === mine) lane.setHeld(state);
    return { v: { ok: true, state } };
  } catch (e) {
    lane.setHeld(null);
    return { why: `native: ${String((e as Error)?.message ?? e).slice(0, 60)}` };
  }
}
