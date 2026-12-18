import type { ParcelTable } from "@/data/types";
import type { GameState } from "./types";
/**
 * WHAT DID NOT GO THROUGH THE LOANS. Every path that changes a firm's debt
 * moves a row, the line or a job (rivalDebt.ts), and r.debt is re-summed from
 * them. A path that still wrote r.debt directly would leave the two
 * disagreeing; the difference is booked to the line (more owed) or paid down
 * (less), and counted here so a test can hold the count at zero.
 */
export declare const debtDrift: {
    n: number;
    abs: number;
};
/** One month of keeping the record true. Runs after the street, before the note desk. */
export declare function tickLedger(s: GameState, parcels: ParcelTable): void;
