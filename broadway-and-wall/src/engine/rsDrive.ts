/**
 * THE MONTH DRIVEN BY RUST (RUST_PORT_PLAN.md phase 4, the switch-on). At every month step that has a Rust port
 * (sim.ts viaRs) the state is handed to the Rust engine and the game continues on what comes back; between
 * consecutive ported steps the state stays in Rust (held) and comes back only where TypeScript runs (sim.ts viaTs
 * and monthMark). One copy, shared by test/rs-drive.mjs, test/conserve.mjs (RS_TYPED) and the
 * other parity harnesses (the page's ?engine=rs went with the browser build, 2026-12-17):
 * it takes the Rust module as an argument, so it reads no file, no clock and no random draw.
 *
 * OFF BY DEFAULT: nothing installs it unless a harness asks.
 */
import type { GameState } from "./types";
import type { ParcelTable, ParcelRecord } from "@/data/types";
import { monthStepHook, monthMarkHook, forgetMonthMemory } from "./sim";
import { adoptCuts } from "./lotsplit";
import { engineSwitch } from "./engineSwitch";
import { setRivalAdjacency } from "./rivals";
import { migrateNegs } from "./acquire";
import { loanBookTouched } from "./rivalDebt";
import { setLocMemo } from "./credit";

/** The typed Rust engine's entry points (engine-rs src/lib.rs, built with --typed-state). */
export interface RsEngine {
  state_step(name: string, json: string): string;
  state_hold(json: string): string;
  state_step_held(name: string): string;
  state_release(): string;
  parcels_load(json: string): string;
  adjacency_load(json: string): string;
}

/** A typed column (Float64Array and the like) as a crossing carries it: base64, with its kind. */
function b64(u8: Uint8Array): string {
  let s = "";
  // apply, not a spread: a spread of a chunk was most of a crossing's stringify (~95 of 160 ms on a 36-month state)
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000) as unknown as number[]);
  return btoa(s);
}
export const rsReplacer = (_k: string, v: unknown): unknown =>
  ArrayBuffer.isView(v) && !(v instanceof DataView)
    ? { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v;
type Ta = { __ta: string; b64: string };
const isTa = (v: unknown): v is Ta => !!v && typeof v === "object" && typeof (v as Ta).__ta === "string" && typeof (v as Ta).b64 === "string";
export const rsReviver = (_k: string, v: unknown): unknown => {
  if (!isTa(v)) return v;
  const bin = atob(v.b64); const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const Ctor = (globalThis as unknown as Record<string, new (b: ArrayBuffer) => unknown>)[v.__ta];
  return new Ctor(u8.buffer);
};

type Obj = Record<string, unknown>;
/**
 * WRITE A STEP'S RESULT INTO THE STATE IN PLACE: every object and array that is still there keeps its identity,
 * and only values that changed are written. The month keeps views and memos keyed on the objects they were built
 * from (rivals.ts bookIndex on each firm, the month's positions), and which moment of the month a view is first
 * built at is part of what the month does (tenantMarket.ts locCtx). Replacing the whole state with fresh objects
 * mid-month rebuilt those views on a later state: a firm's walk-away price on a talk moved (seed 550991, month 8),
 * a firm's looks were filed as passes (12007, month 6). A typed column of the same kind and length is copied into.
 */
export function patchInto<T>(dst: T, src: unknown): T {
  if (Array.isArray(dst) && Array.isArray(src)) {
    for (let i = 0; i < src.length; i++) dst[i] = patchValue(dst[i], src[i]);
    dst.length = src.length;
    return dst;
  }
  const d = dst as Obj, s = src as Obj;
  for (const k of Object.keys(d)) if (!(k in s)) delete d[k];
  const ks = Object.keys(s);
  for (const k of ks) d[k] = patchValue(d[k], s[k]);
  // THE KEYS IN THE RESULT'S ORDER (TS_RETIRE_PLAN.md, 2026-12-17). A key already there kept its old place, so a map
  // whose keys came back in another order (a swan's trades: apparel, food... after food, apparel...) was summed in
  // its old order by the next read, and a sum differed in its last digit (seed 12007, month 190, economy.swanInd).
  // Each value keeps its identity; only the order is written.
  const kd = Object.keys(d);
  let same = kd.length === ks.length;
  for (let i = 0; same && i < ks.length; i++) same = kd[i] === ks[i];
  if (!same) { const vals = ks.map((k) => d[k]); for (const k of ks) delete d[k]; for (let i = 0; i < ks.length; i++) d[ks[i]] = vals[i]; }
  return dst;
}
function patchValue(a: unknown, b: unknown): unknown {
  // a typed column as the replacer wrote it, revived here rather than by JSON.parse's reviver (which makes the
  // parse of a 5 MB state ~5x slower: a crossing's largest single cost)
  if (isTa(b)) b = rsReviver("", b);
  if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) {
    const ta = a as unknown as { constructor: unknown; length: number; set(x: unknown): void }, tb = b as unknown as { constructor: unknown; length: number };
    if (ta.constructor === tb.constructor && ta.length === tb.length) { ta.set(b); return a; }
    return b;
  }
  if (a && b && typeof a === "object" && typeof b === "object" && !ArrayBuffer.isView(a) && !ArrayBuffer.isView(b)
    && Array.isArray(a) === Array.isArray(b)) return patchInto(a, b);
  return revived(b);
}
/** A new value from a crossing, its typed columns revived (patchValue's job where nothing was there to patch). */
function revived(v: unknown): unknown {
  if (!v || typeof v !== "object" || ArrayBuffer.isView(v)) return v;
  if (isTa(v)) return rsReviver("", v);
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = revived(v[i]); return v; }
  const o = v as Obj;
  for (const k of Object.keys(o)) o[k] = revived(o[k]);
  return v;
}

/** The parcel table and lot list the game is playing on (a split writes them: sim.ts restoreCuts). */
export interface RsTable { parcels(): ParcelTable; bbls(): string[] }
export interface RsDriveOptions {
  /** hold the state in Rust between consecutive ported steps (the switch-on); off: cross at every step */
  held?: boolean;
  /** replace the state's contents with fresh objects instead of patching in place (a diagnostic) */
  replace?: boolean;
  /** steps to leave in TypeScript */
  skip?: Set<string>;
  /** drive only these steps */
  only?: Set<string> | null;
}
export interface RsDrive {
  /** steps driven by Rust, by name */
  driven: Record<string, number>;
  /** crossings of the state as JSON since the last reset */
  crossings: number;
  /** where the state crossed, and how often (what the port has left to hold) */
  why: Record<string, number>;
  /** the held state back into the game's own object; Rust's text of it, or undefined when nothing was held */
  release(s: GameState): string | undefined;
  /** the hooks off (the held state is released first by the caller) */
  uninstall(): void;
}

/**
 * WHAT A STEP LEAVES OUTSIDE THE STATE, put back from what its Rust arm returns. A lot split writes the parcel
 * table, which is outside the state: it is put into the game's table from the state (restoreCuts, the game's own
 * load path). (The firms' commissions tickStreetRolls books are on the state: GameState.rivalOpex.)
 */
function sideOf(t: RsTable, adjacency: Record<string, string[]> | null): Record<string, { run: (s: GameState, ret: unknown) => unknown; needsState: (ret: unknown) => boolean }> {
  return {
    // the lots a split recorded, and a save's cut lots, into the game's table as Rust's table holds them (Rust's is
    // the table of record for cuts: lotsplit.ts adoptCuts), from what the step answers: no read of the state
    tickSplits: { run: (_s, ret) => { adoptRet(t.parcels(), t.bbls(), ret); return undefined; }, needsState: () => false },
    restoreCuts: { run: (_s, ret) => { adoptRet(t.parcels(), t.bbls(), ret); return undefined; }, needsState: () => false },
    // the month's set-up: TypeScript's module memory (which Rust keeps none of) dropped and pointed as the month in
    // TypeScript does; none of it reads or writes the state's values
    freshMonthViews: { run: (s) => { forgetMonthMemory(s); return undefined; }, needsState: () => false },
    setRivalAdjacency: { run: () => { setRivalAdjacency(adjacency); return undefined; }, needsState: () => false },
    // credit.ts's memo of the line's room is module memory too: these steps are handed it and return the one they
    // leave, which never reads the state
    holdingsMonth: { run: (s, ret) => { setLocMemo(s, ret as Parameters<typeof setLocMemo>[1]); return ret; }, needsState: () => false },
    debtClaims: { run: (s, ret) => { setLocMemo(s, ret as Parameters<typeof setLocMemo>[1]); return ret; }, needsState: () => false },
  };
}
/**
 * THE STEPS WHOSE ARGUMENTS NEVER READ THE STATE: module memory (the line's memo, credit.ts locMemoOf) and the
 * month's locals (`drawnAtOpen`). They run on the held state with their arguments, rather than giving it back to be
 * read for them (a step whose arguments read the state, a deed or its income, still crosses with it).
 */
const HELD_ARGS = new Set(["holdingsMonth", "debtClaims"]);

/** A cut step's answer (month/mod.rs tickSplits, restoreCuts: the lots added, and every piece's record) into a table. */
function adoptRet(parcels: ParcelTable, bbls: string[], ret: unknown): string[] {
  const [added, recs] = (ret ?? [[], []]) as [string[], [string, ParcelRecord | null][]];
  return adoptCuts(parcels, bbls, added, recs);
}
/**
 * A LOAD PATH'S CUTS BY RUST (engineSwitch.cuts): the save's cut lots into Rust's table (the table of record for
 * cuts), and from it into `parcels`. The table is handed to Rust first when it is not the one Rust holds.
 */
export function rsCutter(rs: Pick<RsEngine, "state_step" | "parcels_load">, loaded: { table: ParcelTable | null }): (s: GameState, parcels: ParcelTable, bbls?: string[]) => string[] {
  return (s, parcels, bbls) => {
    if (loaded.table !== parcels) {
      const p = rs.parcels_load(JSON.stringify(parcels));
      if (String(p).startsWith("error")) throw new Error(`rsCutter: parcels_load: ${p}`);
      loaded.table = parcels;
    }
    const [got, ret] = rs.state_step("restoreCuts", JSON.stringify(s, rsReplacer)).split("\u0001");
    if (got.startsWith("error: ")) throw new Error(`rsCutter: ${got.slice(0, 300)}`);
    return adoptRet(parcels, bbls ?? [], ret === undefined ? undefined : JSON.parse(ret));
  };
}

/**
 * Install the Rust-driven month: the parcel table and adjacency loaded into the Rust engine, and sim.ts's step and
 * mark hooks pointed at it. Returns the handle that counts what it drove and takes the hooks off again.
 */
/**
 * THE ECON'S FIELDS TYPESCRIPT REPLACES WHOLE, AND NEVER EDITS: its writers hand these a fresh object (the bands and
 * their clock, bands.ts; last year's land queue; the comps, comps.ts; the desks' prices, lenders.ts; the tenders,
 * contractors.ts; the cap grid and location risk), and value.ts's land memo tells a move by the object's identity
 * (LAND_GATE keeps the very `tierCtx` and `bandStamp` it was built on as its record; residualGateHolds). A crossing
 * that patched January's numbers into the old objects edited the gate's record with them, so the gate held and last
 * year's land residuals were served on this year's bands (seed 12007, month 12: firms' walk-away prices on land talks
 * $1,000 apart, stampBands; found here and by corporate, #1341, whose list this is). A changed one is swapped for a
 * new object, as TypeScript does; one whose data did not move keeps its object.
 */
const REPLACED: (keyof GameState["econ"])[] = ["tierCtx", "bandStamp", "landQueuePrev", "landComps", "deskPx", "tenderExp", "capFit", "locRisk"];
function fresh(s: GameState, src: Partial<GameState>): GameState {
  const e = s.econ as unknown as Obj, n = src.econ as unknown as Obj | undefined;
  if (e && n) for (const k of REPLACED) {
    if (e[k] && typeof e[k] === "object" && JSON.stringify(e[k], rsReplacer) !== JSON.stringify(n[k])) delete e[k];
  }
  return s;
}

export function installRsDrive(rs: RsEngine, t: RsTable, adjacency: Record<string, string[]> | null, o: RsDriveOptions = {}): RsDrive {
  const p = rs.parcels_load(JSON.stringify(t.parcels()));
  if (String(p).startsWith("error")) throw new Error(`rsDrive: parcels_load: ${p}`);
  // a load path's cuts go through Rust's table while the drive is installed (sim.ts restoreCutsHere)
  engineSwitch.cuts = rsCutter(rs, { table: t.parcels() });
  const a = rs.adjacency_load(JSON.stringify(adjacency ?? null));
  if (String(a).startsWith("error")) throw new Error(`rsDrive: adjacency_load: ${a}`);
  const side = sideOf(t, adjacency);
  let held = false, heldOk = false, tsDepth = 0;
  const d: RsDrive = {
    driven: {}, crossings: 0, why: {},
    release: (s) => release(s),
    uninstall: () => { monthStepHook.on = null; monthMarkHook.ts = null; monthMarkHook.mark = null; engineSwitch.cuts = null; },
  };
  const why = (k: string) => { d.why[k] = (d.why[k] ?? 0) + 1; };
  /** A crossing's result into the game's object. THE CROSSING IS A SAVE AND A LOAD: JSON writes Infinity as null,
   *  and an approached owner's open-ended clock (negs[].T) came back as null; the game's own load fix-up
   *  (acquire.ts migrateNegs) makes it whole. The loan book changed under TypeScript's loan index, which is keyed on
   *  the book object and a revision (rivalDebt.ts LOAN_REV): a takeout written in Rust left later TypeScript steps on
   *  a stale index (month close's finding: an extra start at seed 550991, month 3), so the revision moves. */
  const land = (s: GameState, text: string) => {
    if (!o.replace) { const src = JSON.parse(text) as Partial<GameState>; patchInto(fresh(s, src), src); }
    else { const next = JSON.parse(text, rsReviver) as Obj; for (const k of Object.keys(s)) delete (s as unknown as Obj)[k]; Object.assign(s, next); }
    migrateNegs(s);
    loanBookTouched();
  };
  function release(s: GameState): string | undefined {
    if (!held) return undefined;
    held = false; d.crossings++;
    const got = rs.state_release();
    if (got.startsWith("error: ")) throw new Error(`rsDrive: release: ${got.slice(0, 300)}`);
    land(s, got);
    return got;
  }
  monthMarkHook.ts = o.held ? (name, s, run) => {
    if (held) why(`given back for ${name}`);
    release(s); tsDepth++;
    try { return run(); } finally { tsDepth--; }
  } : null;
  monthMarkHook.mark = o.held ? (s, at) => {
    if (at === "ts" && held) why("given back at a mark");
    if (at === "ts") release(s);
    heldOk = at === "rs";
  } : null;
  monthStepHook.on = (name, s, run, args) => {
    if (o.skip?.has(name) || (o.only && !o.only.has(name))) { release(s); return run(); }
    // a step handed more than the state (a deed, its month's income) crosses with it: the held state is given back
    // first, unless its arguments never read the state (HELD_ARGS)
    if (o.held && heldOk && tsDepth === 0 && (!args || HELD_ARGS.has(name))) {
      if (!held) {
        const e = rs.state_hold(JSON.stringify(s, rsReplacer));
        if (e) throw new Error(`rsDrive: hold: ${e}`);
        held = true; d.crossings++;
      }
      const out = rs.state_step_held(args ? `${name}\u0002${JSON.stringify(args(), rsReplacer)}` : name);
      if (out.startsWith("error: ")) throw new Error(`rsDrive: ${name}: ${out.slice(0, 300)}`);
      d.driven[name] = (d.driven[name] ?? 0) + 1;
      const back = out ? JSON.parse(out.slice(1), rsReviver) : undefined;
      // a step that leaves something outside the state reads the state it left: give it back first, where it reads it
      const sd = side[name];
      if (sd) { if (sd.needsState(back)) { why(`given back for ${name}'s side effect`); release(s); } return sd.run(s, back); }
      return back;
    }
    if (held) why(`given back for ${name}'s arguments`);
    release(s);
    d.crossings += 2; why(name + (args ? " (with arguments)" : tsDepth ? " (inside TypeScript)" : heldOk ? "" : " (outside the month)"));
    const [got, ret] = rs.state_step(args ? `${name}\u0002${JSON.stringify(args(), rsReplacer)}` : name, JSON.stringify(s, rsReplacer)).split("\u0001");
    if (got.startsWith("error: ")) throw new Error(`rsDrive: ${name}: ${got.slice(0, 300)}`);
    land(s, got);
    d.driven[name] = (d.driven[name] ?? 0) + 1;
    const back = ret === undefined ? undefined : JSON.parse(ret, rsReviver);
    if (side[name]) return side[name].run(s, back);
    return back;
  };
  return d;
}
