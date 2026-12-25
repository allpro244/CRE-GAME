/**
 * THE SAVES ON DISK (TS_RETIRE_PLAN.md step 5: storage is the page's, not the engine's). IndexedDB, the saves list's
 * records, and a save as a file. A save is the state as the game holds it (typed columns unpacked; IndexedDB clones
 * them, a file carries them as base64); reading one back (households' columns, the firm ledger's rows, a save's
 * version) is the engine's: Rust's load_save (creation/load.rs), through prepareSaveForResume (state/nativeLoad.ts).
 * The TypeScript engine's packing (save.ts packSaveState) went with it; Rust reads both packed and unpacked saves.
 */
import type { GameState } from "@/shared/types/engine/types";
import { isIronman } from "@/shared/setup";
import { describeGame } from "@/state/city";
import { versionRefusal } from "@/shared/save";
import { columnEnd } from "@/shared/columns";
import { asKeep, townOf, type TownKeep } from "@/state/townKeep";
const DB = "broadway-and-wall";
const STORE = "saves";
/**
 * THE SAVES LIST WITHOUT OPENING THE SAVES. Each save's month, cash and world
 * sit in a small record of their own, written in the same transaction as the
 * campaign. The list used to walk a cursor over every save and read each
 * whole campaign back to show its month: measured in headless Chrome on a
 * year-1 Great City (12 MB a save; tools/save-write-probe.mjs), one write
 * held the page ~150 ms and listing seven saves (the autosave, five yearly
 * rewind points, one named save) held it 2.2 s — and a named save, the
 * yearly rewind point and the Saves page all listed after writing. That is
 * the multi-second "saveTo" of the 2026-12-07 playtest. A save from before
 * this store is read whole once, and its record written then.
 */
const META = "meta";
/**
 * A CAMPAIGN IS WRITTEN A PIECE AT A TIME. `put` copies what it is given on the page's own thread. The whole campaign
 * at once held the page 80-100 ms in a new Great City (cloud machine, 2026-12-22; a campaign grows), five seconds after
 * every decision, and the click that fell in it waited. The pieces go in one after another in one transaction, so a
 * click is answered between two of them, and the save is there whole or not at all. They are kept beside the save's own
 * record, under [slot, 0], [slot, 1] and on; the record holds how many (`parts`) in place of the campaign. One from
 * before holds the campaign itself (`state`), and both are read. No new store, so that a build from before still opens
 * the saves it can read.
 */
const DB_VERSION = 2;

export interface SaveMeta {
  slot: string; month: number; cash: number; savedAt: number;
  /** The game it is, in a line: size, build-out, cash, what was chosen (city.ts describeGame). */
  setup?: string; sandbox?: boolean;
  /** The game has ended. */
  over?: boolean;
  /** Which game it is a save of, and whether that game allows named saves. */
  seed?: number; ironman?: boolean;
  /** The town it was played in, and the state's version: enough to offer it, and to cut its town, with the save unread
   *  (none in a record from before 26 December 2026, or for a save that names no town). */
  town?: SaveTown;
}
export interface SaveTown {
  v: number; island?: string; seed: number; size?: string; dev?: string; plan?: number; parks?: string; streets?: string;
  /** It holds lots split or joined in play. */
  cuts?: boolean;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * One transaction over the named stores. It settles when the transaction
 * COMMITS, not when a request succeeds — and a full disk (QuotaExceededError)
 * arrives as an ABORT of the transaction, which no request handler sees.
 * Listening only to the request left a quota failure as a promise that never
 * settled: the autosave waited on it forever and every later write queued
 * behind it (playtest 2026-12-07: the campaign reopened 26 months back).
 */
async function txn<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    let t: IDBTransaction;
    try { t = db.transaction(stores, mode); } catch (e) { db.close(); reject(e); return; }
    let result: T;
    let req: IDBRequest<T> | void;
    try { req = fn(t); } catch (e) { try { t.abort(); } catch { /* already done */ } db.close(); reject(e); return; }
    if (req) { const r = req; r.onsuccess = () => { result = r.result; }; }
    t.oncomplete = () => { db.close(); resolve(result); };
    t.onabort = () => { db.close(); reject(t.error ?? (req ? req.error : null) ?? new Error("the save was not written")); };
    t.onerror = () => { /* followed by onabort, which settles */ };
  });
}

/** A piece of a campaign: more entries of the object or list at `at`, in their order. */
type Piece = { at: string[]; d: Record<string, unknown> | unknown[] };
/** [K] The values in a piece: a few ms to copy. */
const PIECE = 20000;
/** How many values `v` holds, counted no further than `cap`. */
function weigh(v: unknown, cap: number): number {
  if (typeof v === "string") return 1 + v.length / 32;
  if (v === null || typeof v !== "object") return 1;
  if (ArrayBuffer.isView(v)) return 1 + v.byteLength / 32;
  let n = 1;
  for (const x of Array.isArray(v) ? v : Object.values(v)) { n += weigh(x, cap - n); if (n >= cap) break; }
  return n;
}
/**
 * THE EMPTY END OF A COLUMN IS NOT WRITTEN. The household register's columns double when they are full, so up to half of
 * them is room for those to come: tens of MB of zeros in each save of a long Great City game. Kept as the part in use
 * and the length it has, and given its length again as it is read (`whole`).
 */
type Column = { length: number; byteLength: number; buffer: ArrayBufferLike; byteOffset: number; BYTES_PER_ELEMENT: number; slice(a: number, b: number): Column };
function inUse(v: unknown): unknown {
  if (!ArrayBuffer.isView(v) || v instanceof DataView) return v;
  const x = v as unknown as Column, b = new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  const n = columnEnd(b);
  return b.length - n < 64 ? v : { __room: x.length, used: x.slice(0, Math.ceil(n / x.BYTES_PER_ELEMENT)) };
}
function whole(v: unknown): unknown {
  const c = v as { __room?: number; used?: Column } | null;
  if (typeof c?.__room !== "number" || !ArrayBuffer.isView(c.used)) return v;
  const x = new (c.used.constructor as new (n: number) => Column & { set(a: unknown): void })(c.__room);
  x.set(c.used);
  return x;
}
/** `v` (at `at`) in pieces: put back together in order they give the same object, its keys in the same order. */
export function* pieces(v: object, at: string[] = []): Generator<Piece> {
  const list = Array.isArray(v), none = (): Piece["d"] => (list ? [] : {});
  let d = none(), n = 0, sent = false;
  // (read one at a time: a month's big fields are parsed when they are first read, src/iface/runtime.ts, and all of them
  // at once held the page for as long as the whole save takes)
  for (const k of Object.keys(v)) {
    const x0 = (v as Record<string, unknown>)[k], x = inUse(x0), column = x !== x0 || ArrayBuffer.isView(x);
    const w = weigh(x, PIECE), big = w >= PIECE && !!x && typeof x === "object" && !column;
    if ((n && n + w > PIECE) || (big && (n || !sent))) { yield { at, d }; d = none(); n = 0; sent = true; }
    if (big) { yield* pieces(x, [...at, k]); continue; }
    if (list) (d as unknown[]).push(x); else (d as Record<string, unknown>)[k] = x;
    n += w;
  }
  if (n || !sent) yield { at, d };
}
export function joined(all: readonly Piece[]): object {
  let root: Record<string, unknown> | undefined;
  for (const { at, d } of all) {
    let to: Record<string, unknown> = root ??= {};
    for (const [i, k] of at.entries()) to = (to[k] ??= i === at.length - 1 && Array.isArray(d) ? [] : {}) as Record<string, unknown>;
    if (Array.isArray(d)) for (const x of d) (to as unknown as unknown[]).push(whole(x)); else for (const [k, x] of Object.entries(d)) to[k] = whole(x);
  }
  return root ?? {};
}
/** The keys of a save's pieces. */
const partsOf = (slot: string) => IDBKeyRange.bound([slot], [slot, []]);

const metaOf = (slot: string, state: GameState, savedAt: number): SaveMeta => ({
  slot, month: state.month, cash: state.cash, savedAt,
  setup: describeGame(state), sandbox: !!state.setup?.sandbox,
  over: !!state.gameOver, seed: state.seed, ironman: isIronman(state),
  ...(state.citySeed === undefined ? {} : { town: { v: state.v, island: state.cityIsland, seed: state.citySeed >>> 0, size: state.citySize, dev: state.cityDev,
    plan: state.cityPlan, parks: state.cityParks, streets: state.cityStreets, cuts: hasCuts(state) } }),
});
/** Lots split or joined in play: the state's town is not the one its seed cuts. */
export const hasCuts = (g: GameState | null | undefined): boolean => !!g && (!!g.cutOrder?.length || !!g.splits?.some((sp) => sp.done));

/** What one write cost: `syncMs` it worked on the page's thread (in pieces), `totalMs` until it was on disk. */
export interface SaveCost { syncMs: number; totalMs: number; }

/** The writes under way, a piece at a time, by slot. */
const underWay = new Map<string, IDBTransaction>();
/**
 * `leaving`: the page is going away, and there may be no later turn to write the next piece in. The campaign goes in
 * all at once, in place of a write to the same slot still under way (which is dropped, and changes nothing).
 */
export async function saveGame(slot: string, state: GameState, leaving = false, town: TownKeep | undefined = townOf(state)): Promise<SaveCost> {
  const t0 = Date.now();
  let syncMs = 0, mine: IDBTransaction | null = null;
  if (leaving) { try { underWay.get(slot)?.abort(); } catch { /* it has just finished */ } }
  await txn([STORE, META], "readwrite", (t) => {
    const store = t.objectStore(STORE), at = Date.now();
    store.delete(partsOf(slot));
    const end = (rec: object) => { store.put({ ...rec, savedAt: at, ...(town ? { town } : {}) }, slot); t.objectStore(META).put(metaOf(slot, state, at), slot); };
    if (leaving) { end({ state }); syncMs = Date.now() - at; return; }
    underWay.set(slot, t);
    mine = t;
    const all = pieces(state);
    let n = 0;
    const next = () => {
      const t1 = performance.now(), p = all.next();
      if (p.done) end({ parts: n }); else store.put(p.value, [slot, n++]).onsuccess = next;
      syncMs += performance.now() - t1;
    };
    next();
  }).finally(() => { if (mine && underWay.get(slot) === mine) underWay.delete(slot); });
  return { syncMs, totalMs: Date.now() - t0 };
}

export const loadGame = async (slot: string): Promise<GameState | null> => (await loadSave(slot))?.state ?? null;
/** A save's game, and what it keeps of its town (none in a save from before 25 December 2026). */
export async function loadSave(slot: string): Promise<{ state: GameState; town?: TownKeep } | null> {
  try {
    let rec: { state?: GameState; parts?: number; town?: TownKeep } | undefined, all: Piece[] = [];
    await txn([STORE], "readonly", (t) => {
      const store = t.objectStore(STORE), a = store.get(slot);
      a.onsuccess = () => {
        rec = a.result as typeof rec;
        if (rec?.parts === undefined) return;
        const b = store.getAll(partsOf(slot));
        b.onsuccess = () => { all = b.result as Piece[]; };
      };
    });
    const state = rec?.parts === undefined ? rec?.state : rec.parts > 0 && all.length === rec.parts ? joined(all) as GameState : undefined;
    return state ? { state, town: rec?.town } : null;
  } catch {
    return null;
  }
}

/** What is written with a save beside its game, the game unread: what it keeps of its town. Null: it is not all there. */
export async function peekSave(slot: string): Promise<{ town?: TownKeep } | null> {
  try {
    let rec: { state?: GameState; parts?: number; town?: TownKeep } | undefined, n = 0;
    await txn([STORE], "readonly", (t) => {
      const store = t.objectStore(STORE), a = store.get(slot), b = store.count(partsOf(slot));
      a.onsuccess = () => { rec = a.result as typeof rec; };
      b.onsuccess = () => { n = b.result; };
    });
    return rec && (rec.parts === undefined ? rec.state : rec.parts > 0 && n === rec.parts) ? { town: rec.town } : null;
  } catch {
    return null;
  }
}

/** The list's record of a save, with the town it is of. One from before records had it is made again from the save itself. */
export async function saveRecord(slot: string): Promise<SaveMeta | null> {
  const m = (await listSaves()).find((x) => x.slot === slot);
  if (!m || m.town) return m ?? null;
  const read = await loadSave(slot);
  if (!read) return null;
  const now = metaOf(slot, read.state, m.savedAt);
  await txn([META], "readwrite", (t) => { t.objectStore(META).put(now, slot); }).catch(() => {});
  return now;
}

/**
 * `state`'s town, written beside every save of the same game that has none: one opened years later still finds it. The
 * games themselves are not touched (a save written whole, as a page closed, is left: it gets its town when next saved).
 */
export async function keepTownBeside(state: GameState, town: TownKeep): Promise<void> {
  const mine = metaOf("", state, 0);
  const slots = (await listSaves()).filter((m) => m.seed === mine.seed && m.setup === mine.setup).map((m) => m.slot);
  if (!slots.length) return;
  await txn([STORE], "readwrite", (t) => {
    const store = t.objectStore(STORE);
    for (const slot of slots) {
      const a = store.get(slot);
      a.onsuccess = () => {
        const rec = a.result as { parts?: number; town?: TownKeep } | undefined;
        if (rec?.parts !== undefined && !rec.town) store.put({ ...rec, town }, slot);
      };
    }
  });
}

export async function listSaves(): Promise<SaveMeta[]> {
  try {
    let keys: IDBValidKey[] = [];
    let metas: SaveMeta[] = [];
    await txn([STORE, META], "readonly", (t) => {
      const a = t.objectStore(STORE).getAllKeys();
      a.onsuccess = () => { keys = a.result; };
      const b = t.objectStore(META).getAll();
      b.onsuccess = () => { metas = b.result as SaveMeta[]; };
    });
    const bySlot = new Map(metas.map((m) => [m.slot, m]));
    const out: SaveMeta[] = [];
    for (const k of keys) {
      if (Array.isArray(k)) continue;   // a piece of one
      const slot = String(k);
      let m = bySlot.get(slot);
      if (!m || m.over === undefined) {
        // a save from before the list records, or before they said whether the game had ended: read it whole this once, and write its record
        const rec = await txn<{ state: GameState; savedAt: number } | undefined>([STORE], "readonly", (t) => t.objectStore(STORE).get(k) as IDBRequest<{ state: GameState; savedAt: number } | undefined>);
        if (!rec?.state) continue;
        m = metaOf(slot, rec.state, rec.savedAt);
        const meta = m;
        await txn([META], "readwrite", (t) => { t.objectStore(META).put(meta, slot); }).catch(() => {});
      }
      out.push(m);
    }
    return out;
  } catch {
    return [];
  }
}

export async function deleteSave(slot: string): Promise<void> {
  await txn([STORE, META], "readwrite", (t) => { const store = t.objectStore(STORE); store.delete(slot); store.delete(partsOf(slot)); t.objectStore(META).delete(slot); });
}

/** Drop the whole save database — used when a new playable build lands so
 *  campaigns from a previous zip cannot resume against changed rules. */
export async function clearAllSaves(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error("clearAllSaves failed"));
    // Another tab holding the DB open — treat as best-effort; boot continues.
    req.onblocked = () => resolve();
  });
}

// ---------------------------------------------------------------- a save as a file

/**
 * A SAVE YOU CAN HAND SOMEBODY (owner, 2026-12-02: "how can I export my
 * save"). The campaign as one JSON file: the same state a named save stores
 * (households packed as the save packs them), with any typed column written
 * as base64 so it comes back as the same typed column, not a plain object.
 */
const TA_TYPES: Record<string, { new (b: ArrayBuffer): ArrayBufferView }> = {
  Float64Array, Float32Array, Int32Array, Uint32Array, Int16Array, Uint16Array, Int8Array, Uint8Array, Uint8ClampedArray,
};
function b64Of(u8: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export function exportSaveText(state: GameState, town: TownKeep | undefined = townOf(state)): string {
  return JSON.stringify({ kind: "broadway-and-wall-save", v: 1, exportedAt: Date.now(), state, town }, (_k, val) => {
    if (ArrayBuffer.isView(val) && !(val instanceof DataView)) {
      const v = val as unknown as { constructor: { name: string }; buffer: ArrayBuffer; byteOffset: number; byteLength: number };
      return { __ta: v.constructor.name, b64: b64Of(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
    }
    return val;
  });
}
/** Read a file written by exportSaveText into a named save; returns the slot name, or an error. */
export async function importSaveText(text: string, slot: string): Promise<{ slot?: string; err?: string }> {
  let doc: { kind?: string; state?: GameState; town?: unknown };
  try {
    doc = JSON.parse(text, (_k, val) => {
      if (val && typeof val === "object" && typeof val.__ta === "string" && typeof val.b64 === "string" && TA_TYPES[val.__ta]) {
        const bin = atob(val.b64); const u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        return new TA_TYPES[val.__ta](u8.buffer);
      }
      return val;
    });
  } catch { return { err: "Cannot read that file." }; }
  const s = doc?.state;
  if (doc?.kind !== "broadway-and-wall-save" || !s || typeof s !== "object") return { err: "Not a Broadway & Wall save." };
  // what the list prints and the game opens from: a file without them sat in the list as "undefined NaN, None"
  const part = (x: unknown) => !!x && typeof x === "object";
  if (!Number.isInteger(s.month) || s.month < 0 || !Number.isFinite(s.cash) || !Number.isFinite(s.seed) || !part(s.holdings) || !part(s.econ)) return { err: "That save file is damaged or incomplete." };
  const old = versionRefusal(s.v);
  if (old) return { err: `That save cannot be opened: ${old}.` };
  await saveGame(slot, s, false, asKeep(doc.town));
  return { slot };
}

