/**
 * THE MONTH DRIVEN BY RUST (RUST_PORT_PLAN.md phase 4, the switch-on). At every month step that has a Rust port
 * (sim.ts viaRs) the state is handed to the Rust engine and the game continues on what comes back; between
 * consecutive ported steps the state stays in Rust (held) and comes back only where TypeScript runs (sim.ts viaTs
 * and monthMark). One copy, shared by test/rs-drive.mjs, test/conserve.mjs (RS_TYPED) and the game (?engine=rs):
 * it takes the Rust module as an argument, so it reads no file, no clock and no random draw.
 *
 * OFF BY DEFAULT: nothing installs it unless a harness or the URL asks.
 */
import type { GameState } from "./types";
import type { ParcelTable } from "@/data/types";
/** The typed Rust engine's entry points (engine-rs src/lib.rs, built with --typed-state). */
export interface RsEngine {
    state_step(name: string, json: string): string;
    state_hold(json: string): string;
    state_step_held(name: string): string;
    state_release(): string;
    parcels_load(json: string): string;
    adjacency_load(json: string): string;
}
export declare const rsReplacer: (_k: string, v: unknown) => unknown;
export declare const rsReviver: (_k: string, v: unknown) => unknown;
/**
 * WRITE A STEP'S RESULT INTO THE STATE IN PLACE: every object and array that is still there keeps its identity,
 * and only values that changed are written. The month keeps views and memos keyed on the objects they were built
 * from (rivals.ts bookIndex on each firm, the month's positions), and which moment of the month a view is first
 * built at is part of what the month does (tenantMarket.ts locCtx). Replacing the whole state with fresh objects
 * mid-month rebuilt those views on a later state: a firm's walk-away price on a talk moved (seed 550991, month 8),
 * a firm's looks were filed as passes (12007, month 6). A typed column of the same kind and length is copied into.
 */
export declare function patchInto<T>(dst: T, src: unknown): T;
/** The parcel table and lot list the game is playing on (a split writes them: sim.ts restoreCuts). */
export interface RsTable {
    parcels(): ParcelTable;
    bbls(): string[];
}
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
 * A LOAD PATH'S CUTS BY RUST (engineSwitch.cuts): the save's cut lots into Rust's table (the table of record for
 * cuts), and from it into `parcels`. The table is handed to Rust first when it is not the one Rust holds.
 */
export declare function rsCutter(rs: Pick<RsEngine, "state_step" | "parcels_load">, loaded: {
    table: ParcelTable | null;
}): (s: GameState, parcels: ParcelTable, bbls?: string[]) => string[];
export declare function installRsDrive(rs: RsEngine, t: RsTable, adjacency: Record<string, string[]> | null, o?: RsDriveOptions): RsDrive;
