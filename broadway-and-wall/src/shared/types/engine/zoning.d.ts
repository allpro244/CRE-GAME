import type { ParcelTable } from "@/data/types";
import type { GameState } from "./types";
/** What a landmark hearing costs the city and the objectors. It scales with what is at stake, because so do they. */
export declare function hearingCounsel(s: GameState, land: number): number;
/** The hardship case on one building today: what it could earn a year with its empty space let, against six per cent of its
 *  assessed value, and the odds of winning at each fee. `against` is what the other side spends; `refused`, whether a case was
 *  already turned down here (the odds count it); `months`, how long a ruling takes. */
export declare function landmarkHardship(s: GameState, parcels: ParcelTable, bbl: string): {
    earns: number;
    assessed: number;
    needed: number;
    against: number;
    refused: boolean;
    /** the odds today of the case already filed, null where none is */
    filed: number | null;
    stops: { spend: number; odds: number }[];
    months: number;
} | null;
/** The owner hires an attorney for `spend` against a designation, or one about to be voted on: paid now, ruled on when the city sits. */
export declare function contestLandmark(s: GameState, parcels: ParcelTable, bbl: string, spend: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
export declare function tickPlanning(s: GameState, parcels: ParcelTable, bbls: string[]): void;
