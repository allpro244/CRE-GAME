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
export type EngineCall = (call: string, a?: string, b?: string, n?: number) => Promise<string>;
export declare function forgetLaneTown(lane: number): void;
/**
 * THE PAGE'S ACTIONS ON LANE 0 (TS_RETIRE_PLAN.md step 2b, iface/runtime.ts nativeAnswer): an action answered by the
 * native engine holds the state it acts on, and leaves the state it made held, so the next month (or action) from
 * that object sends nothing in again.
 */
export declare const nativeHeld: {
    get: () => GameState | null;
    set: (s: GameState | null) => void;
};
/** Lane 0's town loaded as a month loads it (playText), for a call between months. */
export declare function nativeLaneTown(parcels: ParcelTable, adjacency: Record<string, string[]> | null, cuts: number, call: EngineCall): Promise<void>;
/** What the caller does with the month's state as it came back: its text, which closing the month does not change. */
export type OnState = (s: GameState, text: string) => void;
export declare function nativeMonth(prev: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, call: EngineCall, onState?: OnState): Promise<GameState>;
/** The page's side of a month the engine played: the state from its text, its lot cuts in the page's table. */
export declare function finishNativeMonth(text: string, parcels: ParcelTable, bbls: string[]): GameState;
/**
 * THE MONTH AHEAD (CPU_USE_REPORT.md fix 2): a Month click's month from `prev`, played on engine lane 1 while the
 * player reads, kept as text. Nothing on the page changes until it is used (`finishNativeMonth`): a guess thrown away
 * leaves the page's table and state as they were. The same month a click plays on lane 0 (the same calls on the same
 * text; two engine threads play identical months: tools/native-bench).
 */
export declare function nativeMonthAhead(prev: GameState, parcels: ParcelTable, adjacency: Record<string, string[]> | null, call: EngineCall): Promise<string | null>;
/**
 * A YEAR OR SKIP CLICK IN THE NATIVE ENGINE: sim.ts advanceUntilAttention's months, each played by `nativeMonth`,
 * stopping where it stops (the same stopRule, read after every month) with the same answer. A span ticks one copy in
 * place and a Month click a fresh one; the months are the same (test/span-months.mjs), and so is this.
 */
export declare function nativeSpan(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, cap: number, seen: readonly string[] | undefined, call: EngineCall, onState?: OnState): Promise<{
    s: GameState;
    months: number;
    reason: string | null;
    key?: string;
    critical?: boolean;
}>;
