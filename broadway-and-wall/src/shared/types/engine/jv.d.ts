import type { ParcelTable } from "@/data/types";
import type { GameState, Holding } from "./types";
/** Counsel on the operating agreement, both ways. About a point. */
export declare const JV_DEAL_COST = 0.01;
export { JV_CONSENT } from "./vehicles";
/** The partner's share of this deed, 0 when there is none. */
export declare function jvShare(h: Holding | undefined): number;
/** The refusal for a major decision on a JV deed, or null. */
export declare function jvConsent(h: Holding | undefined): string | null;
/**
 * THE PARTNER FUNDS ITS SHARE of a capital outlay the owner has just paid in
 * full — a capital call, booked as partner equity in. Mutates `s`.
 */
export declare function partnerFunds(s: GameState, h: Holding, paid: number): void;
/**
 * THE MONTH'S CASH, SPLIT. `cf` is the deed's cash after debt. The partner's
 * share of a surplus leaves as a distribution; its share of a shortfall comes
 * in as a call. Returns what stays with the owner.
 */
export declare function splitMonthCf(s: GameState, h: Holding, cf: number): number;
/**
 * Proceeds reaching the owners at an exit, less the partner's share — of a
 * surplus or of a shortfall, as `splitMonthCf` splits a month and
 * `routeProceeds` (vehicles.ts) an exit: the partner funds its share of a
 * shortfall at the closing table as it funds a negative month.
 */
export declare function ownersShareOfProceeds(h: Holding, toOwners: number): number;
/** What buying the partner out costs today: the full pro-rata share of equity, plus counsel and transfer. */
export declare function buyoutCost(s: GameState, parcels: ParcelTable, h: Holding): number;
export declare function buyOutPartner(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
