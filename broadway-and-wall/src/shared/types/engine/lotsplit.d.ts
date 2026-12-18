import type { ParcelTable, ParcelRecord } from "@/data/types";
import type { GameState, SplitRecord } from "./types";
import { SPLIT_RULES, splitRule, MINOR_FIXED, MINOR_PER_LOT, coverageMax, type SplitZoneRule } from "./lotcode";
export { SPLIT_RULES, splitRule, MINOR_FIXED, MINOR_PER_LOT, coverageMax, type SplitZoneRule };
import { type SplitCut } from "./lotsplitGeom";
/** A flag lot's access easement: 20 ft, the fire apparatus access width (IFC 503.2.1) [S]. */
export declare const EASE_FT = 20;
/** Staff review and recording: one to three months [S]. */
export declare const MINOR_MONTHS: (lots: number) => number;
/** The most lots a minor (administrative) split may make; five and up is a subdivision [S, most US codes: 2-4]. */
export declare const MINOR_MAX_LOTS = 4;
/** The lender's counsel reviewing the partial release and the consent: $1.5-5k [S]. */
export declare const LENDER_CONSENT_FEE = 2500;
/** The most lots one split may cut (beyond this it is a plat with streets, the land desk's business). */
export declare const MAX_SPLIT_LOTS = 24;
export interface SplitPlan {
    cuts: SplitCut[];
    /** landlocked lot index -> the lot its access easement runs over */
    ease?: Record<number, number>;
    debt?: "allocate" | "release";
}
export interface SplitPieceRow {
    i: number;
    /** the lot that keeps the parent's BBL (and its building) */
    keep: boolean;
    a: number;
    f: number;
    w: number;
    d: number;
    corner: boolean;
    access: "street" | "easement" | "none";
    /** the lot this one's easement runs over */
    over?: number;
    /** a neighbour an easement could run over, for the desk to offer */
    could?: number;
    /** sf of this lot under another lot's easement */
    burden: number;
    areaOk: boolean;
    frontOk: boolean;
    ratioOk: boolean;
    bldg: boolean;
    /** the building's lot: does it still conform, and if not, which rule fails */
    conform: {
        ok: boolean;
        why: string[];
        far: number;
        farMax: number;
        cov: number;
        covMax: number;
        yardFt: number;
        yardMin: number;
    } | null;
    value: number;
    ok: boolean;
    why: string[];
}
export interface SplitQuote {
    ok: boolean;
    /** why it cannot be filed, in the order a planner would say it */
    why: string[];
    zone: string;
    rule: SplitZoneRule;
    kind: "minor" | "major";
    lots: number;
    cost: number;
    months: number;
    odds: number;
    pieces: SplitPieceRow[];
    parentValue: number;
    piecesValue: number;
    /** the pieces apart less the whole, before costs */
    gain: number;
    debt: null | {
        lender: string;
        balance: number;
        maxLTV: number;
        mode: "allocate" | "release";
        modes: ("allocate" | "release")[];
        /** principal the lender wants back at recording, and the prepayment charge on it */
        paydown: number;
        penalty: number;
        fee: number;
        /** the loan each lot carries after recording */
        after: number[];
    };
    /** at filing: the fees; at recording: the release payment */
    cashNow: number;
    cashAtRecording: number;
}
/**
 * THE LOTS OF ONE SPLIT AS PARCEL RECORDS, from the parent's record and the
 * recipe — the one place a split lot is made, for the quote and for the table.
 * The lot that keeps the parent's BBL keeps everything that stands on it; the
 * others are vacant land with the parent's district, texture and address.
 * An easement strip comes off its lot's envelope (nothing can be built on it).
 */
export declare function splitRecords(P: ParcelRecord, sp: Pick<SplitRecord, "id" | "parent" | "pieces">): ParcelRecord[];
/**
 * Put every recorded split's lots into the parcel table and the BBL list, in
 * place, in the order they were recorded (a lot cut again later is cut from
 * its own record). Idempotent and a pure function of the state: the page, the
 * worker and a harness arrive at the same table. Returns the BBLs it added.
 */
export declare function materializeSplits(s: GameState, parcels: ParcelTable, bbls?: string[]): string[];
/** One recorded split's lots into the table (sim.ts restoreCuts replays them in the order they were cut). */
export declare function materializeSplit(parcels: ParcelTable, bbls: string[] | undefined, sp: SplitRecord | undefined, added?: string[]): string[];
/**
 * THE CUT LOTS AS RUST'S TABLE HOLDS THEM, INTO THIS TABLE (RUST_PORT_PLAN.md phase 5: Rust's table, state::PARCELS,
 * is the table of record for cuts; a TypeScript copy serves the screens). `added`: the lots Rust added, in the order
 * it added them (materializeSplit's order); `recs`: every recorded split's pieces as Rust's table has them after. A new
 * lot goes into the table and the BBL list in `added`'s order, a changed record replaces this table's, and the table's
 * version moves when anything did (tableVersion.ts). Returns `added`.
 */
export declare function adoptCuts(parcels: ParcelTable, bbls: string[] | undefined, added: string[], recs: [string, ParcelRecord | null][]): string[];
/** The month's splits: the staff's sign-offs and the board's decisions. */
export declare function tickSplits(s: GameState, parcels: ParcelTable, bbls: string[]): void;
