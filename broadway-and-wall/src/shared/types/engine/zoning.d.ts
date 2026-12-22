import type { ParcelTable } from "@/data/types";
import type { GameState } from "./types";
/** What a landmark hearing costs: lawyers, an architect, an expediter. It scales with what is at stake, because so do the objectors. */
export declare function hearingCounsel(s: GameState, land: number): number;
/** The hardship test on one building today: its net operating income against six per cent of its assessed value. */
export declare function landmarkHardship(s: GameState, parcels: ParcelTable, bbl: string): {
    noi: number;
    assessed: number;
    needed: number;
    hardship: boolean;
    counsel: number;
} | null;
/** The player contests a calendared building of theirs: counsel is paid now, and the vote reads the hardship test when it sits. */
export declare function contestLandmark(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
export declare function tickPlanning(s: GameState, parcels: ParcelTable, bbls: string[]): void;
