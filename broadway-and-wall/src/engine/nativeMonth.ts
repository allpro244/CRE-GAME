/**
 * A MONTH RUN BY THE NATIVE ENGINE (RUST_PORT_PLAN.md phase 6, PR 3). In the desktop app started with
 * --native-engine, the month runs in engine-rs natively in Godot's process (engine-gd), not in the page: the page
 * opens the month (sim.ts openMonthNative), the state is held natively, the runner plays the month on it
 * (month_run_held) from `monthOpens` to its end, and the state comes back once. The month's two TypeScript entries
 * are the opening the page already ran (`monthSetup`) and the firms' yield (`firmsYield`, which seeds TypeScript's
 * own land memo for its helpers and writes nothing to the state): the runner steps over it. Any other TypeScript
 * entry would be a month this cannot play natively: it throws, and the caller plays the month as before.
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

/** The town the engine holds (its parcel table object and cut count): loaded again when either changes. */
let town: { table: ParcelTable; adj: unknown; cuts: number } | null = null;
let table: [string, string, string][] | null = null;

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
): Promise<{ s: GameState; text: string } | null> {
  const s = openMonthNative(prev, parcels, bbls, adjacency);
  if (!s) return null;
  const cuts = s.cutOrder?.length ?? 0;
  if (!town || town.table !== parcels || town.adj !== adjacency || town.cuts !== cuts) {
    await ok(call("parcels_load", JSON.stringify(parcels)), "parcels_load");
    await ok(call("adjacency_load", JSON.stringify(adjacency ?? null)), "adjacency_load");
    town = { table: parcels, adj: adjacency, cuts };
  }
  table ??= JSON.parse(await ok(call("month_table"), "month_table")) as [string, string, string][];
  const at = (n: string) => table!.findIndex((e) => e[0] === n);
  let from = at("monthSetup") + 1;
  if (from <= 0 || table[from][0] !== "monthOpens") throw new Error("native month: the runner's table does not open with monthSetup, monthOpens");
  const held = await call("state_hold", JSON.stringify(s, rsReplacer));
  if (held) throw new Error(`native state_hold: ${held.slice(0, 200)}`);
  let ctx = "{}";
  for (;;) {
    const r = JSON.parse(await ok(call("month_run_held", ctx, "", from), "month_run_held")) as { at: number | null; ctx: unknown };
    ctx = JSON.stringify(r.ctx);
    if (r.at === null) break;
    const name = table[r.at][0];
    if (name !== "firmsYield") throw new Error(`native month: the runner stops at ${name}, a TypeScript stretch the page cannot run here`);
    from = r.at + 1;
  }
  const text = await ok(call("state_held"), "state_held");
  const out = JSON.parse(text, rsReviver) as GameState;
  // a lot split this month is in the state: the page's table takes it (the game's own load path)
  restoreCuts(out, parcels, bbls);
  // the month's views go (module memory only: the state, and so its text, is as it came back)
  closeMonthNative(out);
  return { s: out, text };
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
    const r = await monthText(cur, parcels, bbls, adjacency, call);
    if (!r) break;
    cur = r.s; text = r.text;
    const fresh = stop(cur);
    if (fresh) return end({ s: cur, months: i, reason: fresh.label, key: fresh.key, critical: fresh.critical });
    if (cur.gameOver) return end({ s: cur, months: i, reason: null });
  }
  return end({ s: cur, months: cap, reason: null });
}
