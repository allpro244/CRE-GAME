/**
 * THE CAPITAL PLAN, FORWARD. What the monthly tick in leasing.ts will do to a
 * building's condition under each plan, year by year, and what that condition
 * is worth in rent, tenant pull and value at today's market.
 *
 * Nothing here is a new number. The step is the tick's own: condWear off,
 * part by part on Maintain the rated pace instead (value.ts stepParts, a leaking roof included), clamped to
 * [0.20, condCeiling] — and the bill is capPlanBillMo at the building's value
 * today (the tick re-reads value monthly; holding it fixed is the one
 * simplification, and it is stated on screen as "at today's value"). A
 * job (dev.ts) makes its part new on completion, as tickPrograms does.
 * Rent, draw and value are the engine's own readers at the projected index:
 * marketRentPsfYr, scoreDraw(overallScore), assetValue.
 */
import type { ParcelRecord } from "@/data/types";
import type { GameState, Holding } from "./types";
import { type PartId } from "./value";
export interface CapYear {
    yr: number;
    spend: number;
    condIdx: number;
}
export interface CapRead {
    condIdx: number;
    grade: string;
    rentPsf: number;
    draw: number;
    value: number;
}
export interface CapPath {
    plan: 0 | 1;
    label: string;
    years: CapYear[];
    total: number;
    end: CapRead;
}
/** What a building at this condition index reads as, at today's market. */
export declare function capRead(s: GameState, rec: ParcelRecord, condIdx: number): CapRead;
/** Month by month, as the tick runs it; one row per year. `bump` replaces one part, `atM` months out (a job). */
export declare function capPath(s: GameState, rec: ParcelRecord, h: Holding, gav: number, plan: 0 | 1, years?: number, bump?: {
    atM: number;
    part: PartId;
}): CapPath;
export declare function capPaths(s: GameState, rec: ParcelRecord, h: Holding, gav: number, years?: number): CapPath[];
export interface ProgRow {
    id: string;
    label: string;
    cost: number;
    months: number; /** condition the job adds today (0-1) */
    lift: number;
    end: CapRead; /** the month its part falls due */
    dueM: number;
    running: boolean;
}
/** Each job on the upkeep in force: its cost, and the building ten years on if it is started now. */
export declare function programRows(s: GameState, rec: ParcelRecord, h: Holding, gav: number, years?: number): ProgRow[];
/**
 * THE NEXT TEN YEARS, PART BY PART (BUILDING_QUALITY_PLAN.md §4.6, PR 9): the
 * reserve study. Each part runs forward on the upkeep in force (stepParts,
 * the tick's own step); the month it falls due it is listed at today's price
 * for its job and assumed replaced (new again, value.ts partNew), so a lobby
 * can come round twice. A part due already is listed now. Nothing here is a
 * new number: lives, wear and prices are the engine's.
 */
export interface DueRow {
    part: PartId;
    label: string;
    m: number;
    cost: number;
}
export declare function partSchedule(s: GameState, rec: ParcelRecord, h: Holding, gav: number, years?: number): DueRow[];
