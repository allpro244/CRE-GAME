import type { BuiltClass, GameState, Rival } from "./types";
import { capitalLabel } from "./firmMind";
import type { ParcelTable } from "@/data/types";
export { positionOf, type FirmPosition, type Deadline, type Team } from "./rivals";
/** What the firm believes of each class against what the published survey says (the town's anonymous trade). */
export declare function beliefRows(s: GameState, r: Rival): {
    k: BuiltClass;
    g: number;
    gStreet: number;
    vac: number;
    vacStreet: number;
    cap: number;
    capStreet: number;
    comps: number;
}[];
/** The card's headline lines, in plain words. */
export declare function cardLines(s: GameState, r: Rival): {
    mandate: string;
    fund?: string;
    edge: string;
    plans: string;
    box: string;
    outlook: string;
    people: string[];
};
export { capitalLabel };
/**
 * WHAT IT MEANS TO DO WITH ITS LATEST BUY: the plan its own arithmetic picks
 * for that building today (plans.ts bestPlan), on the latest deed it bought
 * and still owns. Null when it has bought nothing it still holds.
 */
export declare function latestPlan(s: GameState, parcels: ParcelTable | null | undefined, r: Rival): {
    bbl: string;
    address: string;
    plan: string;
} | null;
