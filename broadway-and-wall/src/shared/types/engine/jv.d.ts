import { JV_MINORITY_DISCOUNT, JV_SHARES } from "@/shared/jv";
export { JV_MINORITY_DISCOUNT, JV_SHARES };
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
export interface StakeQuote {
    ok: boolean;
    why?: string;
    share: number;
    equity: number;
    price: number;
    costs: number;
    tax: number;
    toOwner: number;
}
export declare function stakeQuote(s: GameState, parcels: ParcelTable, bbl: string, share: number): StakeQuote;
export declare function sellStake(s: GameState, parcels: ParcelTable, bbl: string, share: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** What buying the partner out costs today: the full pro-rata share of equity, plus counsel and transfer. */
export declare function buyoutCost(s: GameState, parcels: ParcelTable, h: Holding): number;
export declare function buyOutPartner(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * THE FUND TAKES A SHARE OF A SITE THE SPONSOR OWNS, before a job breaks
 * ground on it (coinvest, 2026-12). A development is a new investment, and a
 * fund in its investment period is offered its share of it (fund.ts
 * fundEntitlement); on a lot the sponsor already owns that means the vehicle
 * buys into the site first. A GP selling its own asset to its fund is an
 * affiliate transaction, and the LPA's answer is a price set by appraisal,
 * not by the GP [S: ILPA Principles 3.0 (2019), affiliate transactions
 * reviewed by the LPAC at fair value]: the fund pays `share` of the site's
 * equity at the mark (ownedHoldingValue less the debt on it) — no minority
 * discount, since it buys pari passu with the sponsor's own share, not a
 * passive stake. The sponsor is taxed on the share it sold, as on a stake
 * (stakeQuote's arithmetic), and the deed becomes co-owned (`fundShare`), or
 * the fund's outright at 100%. Then every cheque of the job — the day-one
 * equity, each draw, an overrun call — settles by share through the deed
 * ledger (types.ts settleVehicleDeedFlow), and the delivered building is
 * co-owned at the same share.
 */
export interface SiteShareQuote {
    ok: boolean;
    why?: string;
    share: number;
    equity: number;
    price: number;
    tax: number;
    call: number;
}
export declare function siteShareQuote(s: GameState, parcels: ParcelTable, bbl: string, share: number): SiteShareQuote;
export declare function fundTakesSiteShare(s: GameState, parcels: ParcelTable, bbl: string, share: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
