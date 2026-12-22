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
const DB_VERSION = 2;

export interface SaveMeta {
  slot: string; month: number; cash: number; savedAt: number;
  /** The game it is, in a line: size, build-out, cash, what was chosen (city.ts describeGame). */
  setup?: string; sandbox?: boolean;
  /** The game has ended. */
  over?: boolean;
  /** Which game it is a save of, and whether that game allows named saves. */
  seed?: number; ironman?: boolean;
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
const tx = <T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>) => txn<T>([STORE], mode, (t) => fn(t.objectStore(STORE)));

const metaOf = (slot: string, state: GameState, savedAt: number): SaveMeta => ({
  slot, month: state.month, cash: state.cash, savedAt,
  setup: describeGame(state), sandbox: !!state.setup?.sandbox,
  over: !!state.gameOver, seed: state.seed, ironman: isIronman(state),
});

/** A campaign and its list record, in one transaction. `state` is already packed. */
function putSave(t: IDBTransaction, slot: string, state: GameState, savedAt: number): void {
  t.objectStore(STORE).put({ state, savedAt }, slot);
  t.objectStore(META).put(metaOf(slot, state, savedAt), slot);
}

/** What one write cost: `syncMs` held the page (pack + the structured clone `put` takes), `totalMs` until it was on disk. */
export interface SaveCost { syncMs: number; totalMs: number; }

export async function saveGame(slot: string, state: GameState): Promise<SaveCost> {
  const t0 = Date.now();
  let syncMs = 0;
  await txn([STORE, META], "readwrite", (t) => {
    const t1 = Date.now();
    putSave(t, slot, state, Date.now());
    syncMs = Date.now() - t1;
  });
  return { syncMs, totalMs: Date.now() - t0 };
}

export async function loadGame(slot: string): Promise<GameState | null> {
  try {
    const rec = await tx<{ state: GameState } | undefined>("readonly", (s) => s.get(slot) as IDBRequest<{ state: GameState } | undefined>);
    if (!rec?.state) return null;
    return rec.state;
  } catch {
    return null;
  }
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
      const slot = String(k);
      let m = bySlot.get(slot);
      if (!m || m.over === undefined) {
        // a save from before the list records, or before they said whether the game had ended: read it whole this once, and write its record
        const rec = await tx<{ state: GameState; savedAt: number } | undefined>("readonly", (s) => s.get(k) as IDBRequest<{ state: GameState; savedAt: number } | undefined>);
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
  await txn([STORE, META], "readwrite", (t) => { t.objectStore(STORE).delete(slot); t.objectStore(META).delete(slot); });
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
export function exportSaveText(state: GameState): string {
  return JSON.stringify({ kind: "broadway-and-wall-save", v: 1, exportedAt: Date.now(), state }, (_k, val) => {
    if (ArrayBuffer.isView(val) && !(val instanceof DataView)) {
      const v = val as unknown as { constructor: { name: string }; buffer: ArrayBuffer; byteOffset: number; byteLength: number };
      return { __ta: v.constructor.name, b64: b64Of(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
    }
    return val;
  });
}
/** Read a file written by exportSaveText into a named save; returns the slot name, or an error. */
export async function importSaveText(text: string, slot: string): Promise<{ slot?: string; err?: string }> {
  let doc: { kind?: string; state?: GameState };
  try {
    doc = JSON.parse(text, (_k, val) => {
      if (val && typeof val === "object" && typeof val.__ta === "string" && typeof val.b64 === "string" && TA_TYPES[val.__ta]) {
        const bin = atob(val.b64); const u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        return new TA_TYPES[val.__ta](u8.buffer);
      }
      return val;
    });
  } catch { return { err: "That file could not be read as a save." }; }
  if (doc?.kind !== "broadway-and-wall-save" || !doc.state) return { err: "That file is not a Broadway & Wall save." };
  await txn([STORE, META], "readwrite", (t) => putSave(t, slot, doc.state!, Date.now()));
  return { slot };
}

