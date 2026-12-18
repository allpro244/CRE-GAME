import { PROPERTY_HISTORY_CAP } from "@/shared/history";
export { PROPERTY_HISTORY_CAP };
import type { GameState, PropertyEvent, TenantMove } from "./types";
export declare function recordPropertyEvent(s: GameState, bbl: string, event: Omit<PropertyEvent, "m"> & {
    m?: number;
}): void;
/**
 * A big tenant move, for the paper (stories.ts). Display only — a record of
 * something the engine already decided, written after the fact, drawing no
 * random numbers. Capped so a century of churn stays small.
 */
export declare function noteTenantMove(s: GameState, mv: Omit<TenantMove, "m">): void;
export declare function propertyTimeline(s: GameState, bbl: string): PropertyEvent[];
export declare function describePropertyEvent(e: PropertyEvent): {
    when: string;
    title: string;
    detail: string;
};
/**
 * THE STREET'S DISTRESS OVER A WINDOW (2026-10-15). The distress board showed
 * only the moment — who is behind today, which receiver is selling today —
 * so a year in which a hundred buildings went back to their lenders left no
 * trace once the sales had cleared, and the owner's read of a 20%-rate glut
 * was "nothing happened". This is the tally behind it: buildings that went
 * back to a lender (deed in lieu or foreclosure, `default` in the property
 * log), firms that went under, banks that closed.
 */
export declare function distressTally(s: GameState, months?: number): {
    defaults: number;
    firms: number;
    banks: number;
};
