import type { BuiltClass, DeedLedger, Rival } from "./types";
/** Months of collected NOI a review reads [S~: the annual post-acquisition review; the first-year NOI is the number the committee approved]. */
export declare const REVIEW_M = 12;
export interface LookBack {
    /** Per class: [Σw·e, Σw·e², Σw, month of the last update]. */
    e: Partial<Record<BuiltClass, [number, number, number, number]>>;
}
/** Write what the buyer underwrote onto the deed's ledger (rivals.ts rivalBuys). */
export declare function noteUnderwriting(l: DeedLedger | undefined, month: number, k: BuiltClass, noi1: number): void;
/** The look-back, once the ledger has collected a year (rivalLedger.ts tagRivalMonth). */
export declare function reviewDeed(r: Rival, l: DeedLedger, month: number): void;
/**
 * THE CORRECTION A FIRM'S LOOK-BACKS SAY TO MAKE to the income it reads in a
 * class, as a multiplier (1 = none). The class's weighted mean miss, its
 * weight decayed to today by the beliefs' memory (old reviews count for less
 * until new ones come), shrunk by the positive-part James-Stein factor
 * 1 − (σ²/n)/mean² toward no correction, with σ² the firm's own scatter of
 * misses pooled across every class it has reviewed (a deal-level variance
 * read off two deals is no variance). A mean well outside its own sampling
 * noise is taken nearly whole, one inside it not at all. Fewer than two
 * effective reviews in the class: none.
 */
export declare function lookbackAdj(r: {
    lb?: LookBack;
}, k: BuiltClass, month: number): number;
