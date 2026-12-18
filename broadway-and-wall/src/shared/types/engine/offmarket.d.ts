import type { Adjacency, ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState, Rival } from "./types";
import { type Holder } from "./owners";
/** A listing that came off the tape unsold is a lead for this long [S~: the year a broker works its expired listings]. */
export declare const WITHDRAWN_LEAD_M = 12;
/** One desk's call this month: the firm, the deed, its holder, and the firm's limit on it (firmLimit). */
/** `keep`: the equity its plan must keep past the closing (plans.ts buildEquityOf; firmDeals.ts limitToday). */
export interface DeskCall {
    r: Rival;
    rec: ParcelRecord;
    held: Holder;
    max: number;
    keep?: number;
}
/** Why a deed is in front of a firm this month. */
export type LeadKind = "refi" | "default" | "withdrawn" | "adjacent" | "dealt" | "knock";
/**
 * THE TOWN'S PUBLIC LEADS THIS MONTH (step 6.14): deeds whose owner the
 * record says may sell — a loan due within REFI_LEAD_M that would not
 * refinance, a loan on watch or in default, a listing that came off the tape
 * unsold within WITHDRAWN_LEAD_M. Stamps the month each was first a lead
 * (s.leadSeen) and forgets the ones that are no longer. Mutates `s`.
 */
export declare function publicLeads(s: GameState): Map<string, {
    kind: LeadKind;
    since: number;
}>;
/**
 * THE CALLS THE DESKS MAKE THIS MONTH: who rings which owner (step 6.14).
 * What is said is firmDeals.ts openApproach. Mutates the firms' door
 * memory, the town's lead stamps and the "reach" stream.
 */
export declare function deskCalls(s: GameState, parcels: ParcelTable, adjacency?: Adjacency): DeskCall[];
