import type { ParcelTable } from "@/data/types";
import type { GameState, ReoSurplus } from "./types";
/**
 * THE BANKS RUN THE SAME PROCESS ON THE STREET THAT THEY RUN ON YOU.
 *
 * A desk with a delinquency problem and a borrower six months into a squeeze
 * notices a sale — and then the interesting part happens: most of the firms
 * that recover, reinstate. Measured on the live tree, 23–56% of rival stress
 * episodes end in recovery, and every one of those is now a foreclosure that
 * QUIETLY DIES, which is what most foreclosures do. The docket in July is the
 * residue of the year's failures, not its scares.
 */
export declare function tickBankForeclosures(s: GameState, parcels: ParcelTable): void;
/**
 * THE FIRST SALES OF THE CAMPAIGN come in the third summer (the docket's old
 * first July, month 30), and each file's sale settles the month after its
 * July, as the hammer fell the tick after the docket.
 */
export declare const FIRST_SALE_M = 31;
/** Every file whose July has passed, settled on the foreclosing party's credit bid (exported for the tests). */
export declare function settleForeclosures(s: GameState, parcels: ParcelTable): void;
/**
 * THE SURPLUS OF A FORECLOSED DEED'S SALE (owner's decision, 2026-12-15). With
 * no hammer, the foreclosing desk takes the deed at its credit bid and sells it
 * from REO; what that sale nets over the desk's claim is not the desk's. It
 * goes, as a foreclosure sale distributes its proceeds, to the junior liens in
 * priority up to what each lost, and the rest to the former owner. The desk's
 * own book and loss are trued up by lenders.ts settleReoSale, called beside
 * this wherever an REO sells. Mutates `s`.
 */
export declare function settleReoSurplus(s: GameState, li: {
    bbl: string;
    reoSurplus?: ReoSurplus;
} | undefined, price: number): void;
export declare function tickAuction(s: GameState, parcels: ParcelTable): void;
