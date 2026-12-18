/**
 * ONE CONSTRUCTION DELIVERY QUEUE.
 *
 * The city used to carry every project twice: a physical job in `cityJobs` or
 * `developments`, and one anonymous cohort per use in `econ.cohorts`. The
 * cohort was what moved vacancy and rent, while the physical job was what put
 * a building on the map. When a sponsor failed, a schedule slipped, a site was
 * sold, or a ground lease ended, those two records could disagree. The market
 * then received space that never opened, or the map opened a building the
 * market had never expected.
 *
 * `deliveryQueue` is the authoritative bridge. One row represents one actual
 * project, with its complete use programme and delivery date. `cohorts` and
 * `pipeline` remain as derived compatibility views because the Economy page
 * and old saves speak that language; nobody should write them directly.
 */
import type { ParcelTable } from "@/data/types";
import type { BuiltClass, Econ, GameState, SupplySource, UseMix } from "./types";
/** Rebuild the old per-class views from the one project queue. */
export declare function syncSupplyViews(e: Econ, refreshPipeline?: boolean): void;
export declare function programmeSf(sf: number, mix: UseMix): Partial<Record<BuiltClass, number>>;
export declare function queueSupplyProject(s: GameState, input: {
    bbl: string;
    source: SupplySource;
    startM?: number;
    deliverM: number;
    sfByUse: Partial<Record<BuiltClass, number>>;
}): void;
/** Projects queued ahead of their groundbreak are counted as starts the month it comes (market.ts tickEcon). */
export declare function breakDueStarts(s: GameState): void;
export declare function rescheduleSupplyProject(s: GameState, bbl: string, deliverM: number): void;
export declare function stallSupplyProject(s: GameState, bbl: string): void;
export declare function cancelSupplyProject(s: GameState, bbl: string): void;
/**
 * Reconcile physical jobs before the economy settles this month's deliveries.
 * A stalled frame is still visible, but it is not deliverable supply. A job
 * whose site was sold or already built is cancelled before its square feet can
 * enter stock.
 */
export declare function reconcileSupplyQueue(s: GameState, parcels: ParcelTable): void;
/**
 * Settle all projects due this month atomically. Mixed-use legs arrive
 * together; stalled and cancelled jobs contribute nothing.
 *
 * Callers must have already run fundJobs + reconcileSupplyQueue this month so
 * orphaned / slipped physical jobs are not still marked active with a due date.
 */
export declare function settleSupplyDeliveries(s: GameState): Record<BuiltClass, number>;
/**
 * PLAYER SCHEDULE SLIPS AFTER SETTLE.
 *
 * City funding runs before tickEcon. Player site-risk runs inside
 * tickDevelopments, after settle. When a job that just settled is slipped out
 * of this month, put its square feet back on the queue and out of stock —
 * otherwise vacancy absorbs a building that is still a frame on the map.
 */
export declare function clawbackSlippedDeliveries(s: GameState): void;
