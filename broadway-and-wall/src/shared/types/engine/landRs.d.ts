import type { Econ } from "./types";
import type { ParcelRecord } from "@/data/types";
import { engineRs } from "@/engine-rs";
export { engineRs };
/** Numbers a lot (engine-rs/src/land/market.rs REC_STRIDE). */
export declare const REC_STRIDE = 24;
export declare const landRsStats: {
    calls: number;
    lots: number;
    marketFallbacks: number;
    lotFallbacks: number;
    one: number;
    markets: number;
    schemes: number;
};
/** The market as the land path reads it, as JSON; null if it cannot cross. */
export declare function landMarketRs(econ: Econ): string | null;
/** Lays one lot out at `at` in `buf`; false if it cannot cross. */
export declare function landRecRs(rec: ParcelRecord, econ: Econ, buf: Float64Array, at: number): boolean;
/**
 * The land prices of `recs` in `econ` from Rust: `landPricesFor` (value.ts),
 * value for value. A lot Rust cannot take is priced in TypeScript here.
 */
export declare function landPricesRs(recs: readonly ParcelRecord[], econ: Econ): Float64Array;
/**
 * One lot's land price from Rust: value.ts readLand's, value for value;
 * undefined when the market or the lot cannot cross (TypeScript prices it).
 * `market` stands for this market while it lasts (value.ts LAND_CTX), so the
 * market is read into Rust once for every lot priced on it.
 */
export declare function landPriceRs(rec: ParcelRecord, econ: Econ, market: object): number | undefined;
/**
 * Every scheme value.ts residualCoreOf tries on one lot at today's rents,
 * with its pro forma's lines, from Rust (engine-rs land_schemes: 1, then ten
 * numbers a scheme); undefined when the market or the lot cannot cross.
 */
export declare function landSchemesRs(rec: ParcelRecord, econ: Econ, market: object): Float64Array | undefined;
/** Turns the Rust engine on or off for the ported pieces (engineSwitch). */
export declare function useRustEngine(on: boolean): void;
