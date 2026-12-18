/**
 * THE INTERFACE SWITCH (RUST_PORT_PLAN.md, the interface switch): the screens' calls into the engine, answered by
 * Rust's action entry or by TypeScript.
 *
 * `?iface=ts|rs|shadow` on the page, `BW_IFACE` in Node; `ts` by default:
 *   ts      every call is TypeScript's own function: `via` hands back the function itself, so off costs nothing;
 *   rs      a call Rust answers goes to Rust, the rest to TypeScript;
 *   shadow  both run, the game takes TypeScript's answer, and every difference is reported.
 *
 * The wrappers are generated (src/iface/gen, tools/rs-iface-gen.mjs) and the interface reaches them through
 * vite.config.ts's plugin, so no screen imports this file. The Rust module is handed in (`install`), never
 * imported: the page bundle carries no WebAssembly.
 *
 * THE STATE CROSSES ONCE. Rust holds a copy of one state object (`state_hold`, the slot the month's held steps and
 * runner use: one copy for the screens and the month). A call on that object does not cross; a call on another
 * holds it first. An action Rust answers leaves its after-state held, and the object handed back to the game is
 * that state, so the next read does not cross either. The store replaces `game` and never edits it, which is what
 * makes identity enough. A reference into the state (its econ, a holding, a tenant, a lot's record) crosses as its
 * bbl, and only when it IS the held state's own (a record: the one resolveRec gives for it); anything else, a
 * what-if the screen built, falls through to TypeScript.
 */
import { resolveRec } from "@/engine/value";
import { migrateNegs } from "@/engine/acquire";
import { loanBookTouched } from "@/engine/rivalDebt";
import { rustAsked } from "@/engine/rustSetting";
import type { GameState, Holding } from "@/shared/engineTypes";
import type { ParcelRecord, ParcelTable } from "@/data/types";

export type Mode = "ts" | "rs" | "shadow";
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
}
/** The typed Rust engine's calls the switch uses (engine-rs/src/lib.rs). */
export interface IfaceEngine {
  state_hold(json: string): string;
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
  if (m === "rs" || m === "shadow" || m === "ts") return m;
  // not named: the one setting (engine/rustSetting.ts) turns it on
  return rustAsked() ? "rs" : "ts";
}
/** Read once, when the wrappers are made: `ts` makes them the engine's own functions. */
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
const readMemo = new Map<string, string>();
function setHeld(s: GameState | null): void { if (s !== heldObj) readMemo.clear(); heldObj = s; }
/** The game's current state, for a call that is handed only a piece of it (a record, a holding). */
let current: GameState | null = null;

/** The Rust engine (the typed build) and the town it answers on. */
export function install(rs: IfaceEngine | null, t: IfaceTown | null = null): void {
  engine = rs; town = t; townAt = null; setHeld(null);
}
/**
 * THE MONTH'S STATE, HELD WITHOUT A SECOND CROSSING (RUST_PORT_PLAN.md phase 6, the desktop build): the native
 * engine played the month and handed back its state's text, which the page parsed into `s`; the page's engine holds
 * that same text, so the screens' calls answer on the month's state with no stringify of it and no drift between
 * two copies. False when there is no engine or town yet (the next call holds `s` as usual).
 */
export function ifaceAdopt(s: GameState, text: string): boolean {
  if (!engine || !townReady()) return false;
  const r = engine.state_hold(text);
  if (r) { setHeld(null); return false; }
  setHeld(s);
  return true;
}

/** The state the game is on (the store calls this when `game` changes). */
export function ifaceState(s: GameState | null): void { current = s; }

/** test/rs-iface.mjs: every wrapper calls the engine's function directly (TypeScript's answer, on the same engine). */
let bypass = false;
export function ifaceBypass(on: boolean): void { bypass = on; }

// typed columns cross as base64 with their kind (engine/rsDrive.ts's replacer, kept here so the page's bundle
// does not pull the month driver in)
function b64(u8: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}
const replacer = (_k: string, v: unknown): unknown =>
  ArrayBuffer.isView(v) && !(v instanceof DataView)
    ? { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v;
// NaN and the infinities in a read's answer, which JSON cannot write (engine-rs actions/mod.rs jn)
const NONFINITE: Record<string, number> = { "\u0000NaN": NaN, "\u0000Infinity": Infinity, "\u0000-Infinity": -Infinity };
const reviver = (_k: string, v: unknown): unknown => {
  if (typeof v === "string") return v.charCodeAt(0) === 0 && v in NONFINITE ? NONFINITE[v] : v;
  const t = v as { __ta?: unknown; b64?: unknown } | null;
  if (!t || typeof t !== "object" || typeof t.__ta !== "string" || typeof t.b64 !== "string") return v;
  const bin = atob(t.b64); const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new (globalThis as unknown as Record<string, new (b: ArrayBuffer) => unknown>)[t.__ta](u8.buffer);
};

/** The town into Rust when it is new or was cut; false when it cannot be. */
function townReady(): boolean {
  if (!engine || !town) return false;
  const table = town.parcels(), adj = town.adjacency(), cuts = town.cuts();
  if (!table) return false;
  if (townAt && townAt.table === table && townAt.adj === adj && townAt.cuts === cuts) return true;
  const p = engine.parcels_load(JSON.stringify(table)), a = engine.adjacency_load(JSON.stringify(adj ?? null));
  if (String(p).startsWith("error") || String(a).startsWith("error")) { townAt = null; return false; }
  townAt = { table, adj, cuts };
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
  const text = JSON.stringify(s, replacer);
  const r = engine!.state_hold(text);
  if (r) { setHeld(null); return `hold: ${r.slice(0, 60)}`; }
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
          // read alone (engine-rs actions/mod.rs call_held, "over"); an action on one still answers in TypeScript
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
        const own = town ? resolveRec(town.parcels(), s, r.bbl) : null;
        // the same record, compared as the screen sees it (a record Rust answered has its keys in another order)
        if (!own || (own !== r && shown(own) !== shown(r))) return "a record not the state's";
        if (lastRef !== r.bbl) out.push(r.bbl);
        lastRef = r.bbl;
        break;
      }
      case "tenant": {
        let at: [string, number] | null = null;
        for (const [b, h] of Object.entries(s.holdings)) { const k = h.tenants.indexOf(v as never); if (k >= 0) { at = [b, k]; break; } }
        // a copy of one of the state's tenants (the same content), found where it sits
        if (!at && v && typeof v === "object") {
          const want = JSON.stringify(v, replacer);
          for (const [b, h] of Object.entries(s.holdings)) { const k = h.tenants.findIndex((t) => JSON.stringify(t, replacer) === want); if (k >= 0) { at = [b, k]; break; } }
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
function landed(s: GameState): GameState { migrateNegs(s); loanBookTouched(); return s; }
/** A read's answer (the second part of iface_call's answer) as TypeScript returns it: the switch's own fix-ups. */
function readValue(name: string, spec: Spec, ret: string, a: unknown[], s: GameState, c: Count, fn?: (...a: unknown[]) => unknown): unknown {
  const r = JSON.parse(ret, reviver) as unknown;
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
    // the arm answers capAtAsk for one ask: each call asks again (with the ask after the deeds), else TypeScript's
    const one: Spec = { ...spec, post: undefined, args: [...spec.args, "json"] };
    (r as { capAtAsk: (k: number) => number }).capAtAsk = (k: number) => {
      const got = rustAnswer(name, one, [...a, k], c);
      if ("v" in got) return (got.v as { capAtAsk: number }).capAtAsk;
      return (fn!(...a) as { capAtAsk: (k: number) => number }).capAtAsk(k);
    };
  }
  return r === null && spec.undef ? undefined : r;
}
/** The call answered by Rust on `s` (held first), as TypeScript would return it, or why not. */
function rustAnswer(name: string, spec: Spec, a: unknown[], c: Count, fn?: (...a: unknown[]) => unknown): Answer {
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
    const next = landed(JSON.parse(got.slice(got.indexOf("\u0001") + 1), reviver) as GameState);
    setHeld(next);
    return { v: next };
  }
  const s = (spec.args.includes("state") ? a[spec.args.indexOf("state")] : current) as GameState | null;
  if (!s) return { why: "no state" };
  if (!townReady()) return { why: "no town" };
  const args = rustArgs(spec, a, s);
  if (typeof args === "string") return { why: args };
  const why = hold(s, c);
  if (why) return { why };
  let got: string;
  const argText = argTextOf(args);
  const key = spec.ret === "read" ? `${name}\u0001${argText}` : null;
  const known = key === null ? undefined : readMemo.get(key);
  if (known !== undefined) { c.memo++; got = known; }
  else try { got = engine.iface_call(name, argText, spec.ret === "read"); if (key !== null && !got.startsWith("error: ")) readMemo.set(key, got); }
  catch (e) { engine = null; setHeld(null); return { why: `rust threw: ${String((e as Error)?.message ?? e).slice(0, 60)}` }; } // a panic leaves the instance unusable
  if (got.startsWith("error: ")) return { why: got.startsWith("error: no action") ? "rust: no action" : `rust: ${got.slice(7, 60)}` };
  const [head, ret, after] = got.split("\u0001");
  const h = JSON.parse(head) as { err?: string; msg?: string };
  if (spec.ret === "read") return { v: readValue(name, spec, ret, a, s, c, fn) };
  const r = JSON.parse(ret, reviver) as unknown;
  // an action: the state it was given where Rust's is as it was (a refusal, or nothing to do: TypeScript hands back
  // that very object), else the state Rust now holds
  let next = s;
  // THE CROSSING IS A SAVE AND A LOAD (as engine/rsDrive.ts lands the month): landed() (above)
  if (after) { next = landed(JSON.parse(after, reviver) as GameState); setHeld(next); }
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
/**
 * Within 4 units in the last place. The browser's V8 does not compute Math.exp, log, pow, sin, cos, cbrt, ... as Node's
 * does (measured 2026-12-15: Chromium 158 against Node 22's V8 12.4, 1-10% of inputs differ in the last bits; sqrt and
 * hypot agree). Rust's math is Node's V8's, bit for bit (fmath; test/rs-math.mjs), so in a browser a number computed
 * through them can differ in its last bits. That is the browser, not the port: counted as `ulp`, apart from `differ`.
 */
// Only in a browser: in Node (every CI and harness proof) Rust's numbers are V8's, and any difference is a difference.
const BROWSER_MATH = typeof window !== "undefined" && !(globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node;
function nearUlp(a: number, b: number): boolean {
  if (!BROWSER_MATH || !Number.isFinite(a) || !Number.isFinite(b) || Math.sign(a) !== Math.sign(b)) return false;
  const f = new Float64Array([a, b]), i = new BigInt64Array(f.buffer);
  const d = i[0] - i[1];
  return (d < 0n ? -d : d) <= 4n;
}
/** The first place two values differ, with each side there; `ulp` when every difference is within 4 ulp. */
function firstDiff(a: unknown, b: unknown, path = "$"): (Diff & { ulp?: boolean }) | null {
  if (shown(a) === shown(b)) return null;
  if (typeof a === "number" && typeof b === "number" && nearUlp(a, b)) return { path, ts: String(a), rs: String(b), ulp: true };
  if (a && b && typeof a === "object" && typeof b === "object" && !ArrayBuffer.isView(a) && !ArrayBuffer.isView(b)) {
    const ka = Object.keys(a as object), kb = Object.keys(b as object);
    let near: (Diff & { ulp?: boolean }) | null = null;
    for (const k of [...new Set([...ka, ...kb])].sort()) {
      const d = firstDiff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
      if (d && !d.ulp) return d;
      near ??= d;
    }
    if (near) return near;
  }
  return { path, ts: shown(a).slice(0, 120), rs: shown(b).slice(0, 120) };
}
const now = () => globalThis.performance?.now() ?? Date.now();

/**
 * THE WRAPPER: the engine's own function under `ts`. Under `rs` a call goes to Rust where it can and to
 * TypeScript where it cannot; under `shadow` both run and TypeScript's answer is returned.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
/** Each wrapped function (the engine's, and its wrapper) to its arm's name and spec: the native path finds them here. */
const SPECS = new Map<Function, { name: string; spec: Spec; fn: (...a: any[]) => any }>();

/** One call on the native engine (godot/engineClient.ts nativeEngine.call): the call, its strings, number and read flag. */
export type NativeCall = (call: string, a?: string, b?: string, n?: number, read?: boolean) => Promise<string>;
/** The native engine's lane 0 between months (engine/nativeMonth.ts): its town, and the state it holds. */
export interface NativeLane {
  town(parcels: ParcelTable, adjacency: Record<string, string[]> | null, cuts: number): Promise<void>;
  held(): GameState | null;
  setHeld(s: GameState | null): void;
}
/**
 * AN ACTION ANSWERED BY THE NATIVE ENGINE (TS_RETIRE_PLAN.md step 2b): the async counterpart of rustAnswer for the
 * desktop, where engine-rs runs in Godot's process and the page reaches it by message. `fn` is the action the store
 * imports (the engine's function or its wrapper); `a` its arguments, the state among them. The state crosses only
 * when lane 0 does not already hold it (the month it played, or the last action's result). Returns the action's
 * result as TypeScript returns it, or why not (the caller then runs TypeScript's).
 */
export async function nativeAnswer(fn: Function, a: unknown[], parcels: ParcelTable, adjacency: Record<string, string[]> | null,
  call: NativeCall, lane: NativeLane): Promise<{ v: unknown } | { why: string }> {
  const w = SPECS.get(fn);
  if (!w) return { why: "not a wrapped function" };
  const { name, spec } = w;
  if (spec.ret === "read") return { why: "a read (the native path takes actions)" };
  if (!spec.args.includes("state")) return { why: "no state" };
  const s = a[spec.args.indexOf("state")] as GameState;
  const t: IfaceTown = { parcels: () => parcels, adjacency: () => adjacency, cuts: () => s.cutOrder?.length ?? 0 };
  const args = rustArgs(spec, a, s, t);
  if (typeof args === "string") return { why: args };
  try {
    await lane.town(parcels, adjacency, s.cutOrder?.length ?? 0);
    if (lane.held() !== s) {
      lane.setHeld(null);
      const r = await call("state_hold", JSON.stringify(s, replacer));
      if (r) return { why: `hold: ${r.slice(0, 60)}` };
      lane.setHeld(s);
    }
    const got = await call("iface_call", name, JSON.stringify(args, replacer), 0, false);
    if (got.startsWith("error: ")) return { why: `rust: ${got.slice(7, 60)}` };
    const [head, ret, after] = got.split("\u0001");
    const h = JSON.parse(head) as { err?: string; msg?: string };
    const r = JSON.parse(ret, reviver) as unknown;
    let next = s;
    if (after) { next = landed(JSON.parse(after, reviver) as GameState); lane.setHeld(next); }
    if (spec.ret === "state") return { v: next };
    return { v: { s: next, ...h, ...(r && typeof r === "object" ? r : {}) } };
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
 * this state, and otherwise answers in TypeScript as before, the read noted as wanted. After the state changes (a
 * month, an action) and after a render that missed, `nativeReadsFill` asks the native engine for every wanted read on
 * the new state in turn and calls the subscribers, and a screen that subscribed renders again, now from the cache.
 * The answer is the same either way (Rust's arms are TypeScript's to the byte, proven by test/rs-action.mjs and
 * test/native-reads.mjs); what moves is where it is computed. Off unless asked: `?native-reads=1`, localStorage
 * `bw-native-reads` = "1", or BW_NATIVE_READS=1 (Node).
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
/** The reads the screens asked lately, most recent last: each fill asks for these (at most WANT_MAX). */
const WANT_MAX = 4000;
const nr = {
  /** the state the cache answers for */
  s: null as GameState | null,
  town: null as IfaceTown | null,
  answers: new Map<string, string>(),
  want: new Map<string, { name: string; argText: string }>(),
  /** wanted since the last fill began */
  fresh: 0,
  hits: 0, misses: 0, filled: 0, version: 0,
  subs: new Set<() => void>(),
  filler: null as null | ((s: GameState) => void),
  /** the fills Rust refused, by read and its first words (a read always answered in TypeScript says why) */
  refused: new Map<string, string>(),
};
/** Why the native engine refused a read when filling (test/native-reads.mjs reports it). */
export const nativeReadsRefused = (): Map<string, string> => nr.refused;
export const nativeReadsOn = (): boolean => NATIVE_READS;
/** What the cache has done: answers served, misses (answered in TypeScript), reads filled, fills (its version). */
export function nativeReadsStats(): { hits: number; misses: number; filled: number; version: number; wanted: number; cached: number } {
  return { hits: nr.hits, misses: nr.misses, filled: nr.filled, version: nr.version, wanted: nr.want.size, cached: nr.answers.size };
}
export function nativeReadsReset(): void { nr.s = null; nr.answers.clear(); nr.want.clear(); nr.hits = nr.misses = nr.filled = nr.fresh = 0; }
/** Calls `f` each time a fill lands; returns the unsubscribe. */
export function nativeReadsSubscribe(f: () => void): () => void { nr.subs.add(f); return () => { nr.subs.delete(f); }; }
export const nativeReadsVersion = (): number => nr.version;
/** The town the reads cross on (its parcel table and adjacency): set when the page has it, so a first miss is noted. */
export function nativeReadsTown(parcels: ParcelTable, adjacency: Record<string, string[]> | null, cuts: () => number): void {
  nr.town = { parcels: () => parcels, adjacency: () => adjacency, cuts };
}
/** The page's filler (state/nativeReads.ts): asked to fill for a state after a render that missed. */
export function nativeReadsFiller(f: ((s: GameState) => void) | null): void { nr.filler = f; }
let refill = false;
/** A read on `s` from the cache, or why not (the read is then noted as wanted). */
function nativeCached(name: string, spec: Spec, a: unknown[], c: Count, fn: (...a: unknown[]) => unknown): Answer {
  const s = (spec.args.includes("state") ? a[spec.args.indexOf("state")] : current) as GameState | null;
  if (!s) return { why: "no state" };
  if (!nr.town) return { why: "no town" };
  const args = rustArgs(spec, a, s, nr.town);
  if (typeof args === "string") return { why: args };
  const argText = argTextOf(args);
  const key = `${name}\u0001${argText}`;
  const got = nr.s === s ? nr.answers.get(key) : undefined;
  if (got !== undefined) { nr.hits++; return { v: readValue(name, spec, got, a, s, c, fn) }; }
  nr.misses++;
  if (nr.want.has(key)) nr.want.delete(key);
  else nr.fresh++;
  nr.want.set(key, { name, argText });
  if (nr.want.size > WANT_MAX) nr.want.delete(nr.want.keys().next().value as string);
  // a render that missed asks for a fill once it is over (one at a time; the fill itself asks only what is new)
  if (nr.filler && !refill) { refill = true; queueMicrotask(() => { refill = false; if (nr.filler) nr.filler(s); }); }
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
  if (nr.s !== s) { nr.s = s; nr.answers = new Map(); }
  nr.fresh = 0;
  let n = 0;
  try {
    await lane.town(parcels, adjacency, s.cutOrder?.length ?? 0);
    if (lane.held() !== s) {
      lane.setHeld(null);
      const r = await call("state_hold", JSON.stringify(s, replacer));
      if (r) return 0;
      lane.setHeld(s);
    }
    for (const [key, w] of [...nr.want]) {
      if (nr.answers.has(key)) continue;
      if (nr.s !== s || lane.held() !== s) break;
      const got = await call("iface_call", w.name, w.argText, 0, true);
      if (got.startsWith("error: ")) { nr.want.delete(key); if (!nr.refused.has(w.name)) nr.refused.set(w.name, got.slice(7, 90)); continue; }
      // the second part is the read's answer (readValue parses it, as rustAnswer does)
      if (nr.s === s) { nr.answers.set(key, got.split("\u0001")[1]); n++; }
    }
  } catch { lane.setHeld(null); }
  nr.filled += n;
  if (n) { nr.version++; nr.subs.forEach((f) => f()); }
  return n;
}

export function via<F extends (...a: any[]) => any>(name: string, fn: F, spec: Spec): F {
  SPECS.set(fn, { name, spec, fn });
  if (MODE === "ts" && !(NATIVE_READS && spec.ret === "read")) return fn;
  const w = ((...a: Parameters<F>) => {
    if (bypass) return fn(...a);
    const c = countOf(name);
    c.calls++;
    // the desktop's native engine: the screens' reads from its cache (nativeReadsFill), TypeScript on a miss
    if (NATIVE_READS && !engine && spec.ret === "read") {
      const r = nativeCached(name, spec, a, c, fn as (...a: unknown[]) => unknown);
      if ("v" in r) { c.rs++; return r.v; }
      fell(c, r.why);
      return fn(...a);
    }
    if (MODE === "ts") return fn(...a);
    // no engine yet (the page is still fetching it) or none at all: TypeScript, with nothing else done
    if (!engine) { fell(c, "no engine"); return fn(...a); }
    if (MODE === "rs") {
      const t = now();
      const r = rustAnswer(name, spec, a, c, fn);
      if ("v" in r) { c.rs++; c.rsMs += now() - t; return r.v; }
      fell(c, r.why);
      const t2 = now(); const v = fn(...a); c.tsMs += now() - t2;
      return v;
    }
    // shadow: Rust first, on the state as it is before TypeScript touches it
    const s = (spec.args.includes("state") ? a[spec.args.indexOf("state")] : current) as GameState | null;
    const before = s ? JSON.stringify(s, replacer) : null;
    const t = now();
    const r = rustAnswer(name, spec, a, c, fn);
    c.rsMs += now() - t;
    const t2 = now(); const v = fn(...a); c.tsMs += now() - t2;
    // a read (or an action on its input) that changed the state it was handed: the #1382 kind
    if (s && before !== null) {
      const after = JSON.stringify(s, replacer);
      if (after !== before) {
        c.wrote++;
        if (c.diffs.length < 4) c.diffs.push({ path: `wrote ${firstDiff(JSON.parse(before), JSON.parse(after))?.path ?? "$"}`, ts: "", rs: "" });
        if (heldObj === s) setHeld(null); // Rust's copy is the state before the write
      }
    }
    if (!("v" in r)) { fell(c, r.why); return v; }
    c.rs++;
    // a state compares as it crosses (as a save exported as text holds it): JSON has no -0 and no Infinity, so a state
    // back from Rust reads 0 where TypeScript's has -0 (a firm's mind, r2 of a small negative), and its owners' open
    // clocks are made whole by landed(); a read is compared as the screen sees it, -0 apart
    const asCrossed = (x: unknown) => (spec.ret === "read" ? x : JSON.parse(JSON.stringify(x, replacer) ?? "null"));
    const d = firstDiff(asCrossed(v), asCrossed(r.v));
    if (d?.ulp) { c.ulp++; if (c.ulp === 1 && c.diffs.length < 4) c.diffs.push({ path: `ulp ${d.path}`, ts: d.ts, rs: d.rs }); }
    else if (d) { c.differ++; if (c.diffs.length < 4) c.diffs.push(d); if (c.differ === 1) console.warn(`iface shadow: ${name} differs at ${d.path}: ts ${d.ts} rs ${d.rs}`); }
    else {
      c.same++;
      // the action's result is the state Rust holds: the game goes on with TypeScript's object, the same state
      const ns = spec.ret === "state" ? v : spec.ret === "act" ? (v as { s?: unknown })?.s : null;
      if (ns && heldObj === (spec.ret === "state" ? r.v : (r.v as { s?: unknown }).s)) heldObj = ns as GameState;
    }
    return v;
  }) as F;
  SPECS.set(w, { name, spec, fn });
  return w;
}

if (typeof window !== "undefined" && MODE !== "ts")
  (window as unknown as { __iface?: object }).__iface = { mode: ifaceMode, report: ifaceReport, reset: ifaceReset, totals: ifaceTotals };

/**
 * A SAVE RESUMED BY THE NATIVE ENGINE (TS_RETIRE_PLAN.md step 2b, the load path): save.ts prepareSaveForResume on
 * engine-rs (actions/creation.rs, creation/load.rs load_save), the saved state held and read once. Rust answers a
 * save of this version; an older one (or anything Rust refuses) answers `why`, and the caller migrates it in
 * TypeScript. The lane holds nothing after (the next action holds the state the store keeps).
 */
export async function nativeResume(raw: GameState, call: NativeCall, lane: NativeLane):
  Promise<{ v: { ok: true; state: GameState } | { ok: false; reason: string } } | { why: string }> {
  try {
    lane.setHeld(null);
    const h = await call("state_hold", JSON.stringify(raw, replacer));
    if (h) return { why: `hold: ${h.slice(0, 60)}` };
    const got = await call("iface_call", "prepareSaveForResume", "[]", 0, true);
    if (got.startsWith("error: ")) return { why: `rust: ${got.slice(7, 60)}` };
    const r = JSON.parse(got.split("\u0001")[1], reviver) as { ok: true; state: GameState } | { ok: false; reason: string };
    if (r.ok) landed(r.state);
    return { v: r };
  } catch (e) {
    return { why: `native: ${String((e as Error)?.message ?? e).slice(0, 60)}` };
  } finally { lane.setHeld(null); }
}
