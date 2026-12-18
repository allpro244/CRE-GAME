import { LEASEHOLD_STEP } from "@/shared/leasehold";
export { LEASEHOLD_STEP };
import type { ParcelTable } from "@/data/types";
import type { GameState, Holding } from "./types";
/** Ninety-nine years: the ordinary term for a ground lease a lender will finance under. */
export declare const LEASEHOLD_TERM_M: number;
/** Counsel, title and the ground buyer's advisers on a fee sale — about a point, a fact of the trade. */
export declare const LEASEHOLD_DEAL_COST = 0.01;
export interface LeaseholdQuote {
    ok: boolean;
    why?: string;
    price: number;
    rentYr: number;
    yieldPct: number;
    costs: number;
    payoff: number;
    tax: number;
    toOwner: number;
    valueBefore: number;
    valueAfter: number;
}
/** What selling the land under this building would do, today. Mutates nothing. */
export declare function leaseholdQuote(s: GameState, parcels: ParcelTable, bbl: string): LeaseholdQuote;
/** Sell the fee, lease the ground back for 99 years, keep the building. */
export declare function sellLandLeaseBack(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * What the fee costs to buy back today: what it is worth to its owner — the
 * rent to the next market reset, then the land at that reset (groundLeasePv,
 * on the lot as if vacant) — plus the transfer tax and legal.
 */
export declare function landBuybackCost(s: GameState, parcels: ParcelTable, h: Holding): number;
/** Buy the land back and own the building freehold again. */
export declare function buyLandBack(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * The annual step, on each lease's own anniversary, and the market reset every
 * `resetEveryM` (GROUND_FMV_RESET_M): the rent goes to the land as if vacant
 * times the opening rate for the stretch ahead — the same rate the fee sold
 * at — unless the stepped rent is already above it (no-decrease clause). The
 * step clock restarts at the reset. Mutates `s`.
 */
export declare function tickLeaseholds(s: GameState, parcels: ParcelTable): void;
