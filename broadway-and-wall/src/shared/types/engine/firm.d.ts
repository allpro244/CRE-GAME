import type { ParcelTable } from "@/data/types";
import type { Epithet, GameState } from "./types";
/** The name parts, for the Rust port's tables (tools/rs-tables.mjs). */
export declare const FIRM_NAME_K: {
    FIRST: string[];
    SUFFIX: string[];
};
/** A name for a firm that does not have one yet. */
export declare function generateFirmName(seed: number): {
    name: string;
    short: string;
};
export declare function firmName(s: GameState): string;
export declare function firmShort(s: GameState): string;
/**
 * Recompute the live epithet set, preserving the month each claim first became
 * true. That date is the whole point: it turns "the largest landlord in
 * Harborside" into "who has been the largest landlord in Harborside since
 * 2014", which is a sentence about a career rather than a snapshot.
 */
export declare function tickFirm(s: GameState, parcels: ParcelTable): void;
/** The single line the city would lead with. */
export declare function headlineEpithet(s: GameState): Epithet | undefined;
/**
 * The firm, as a newspaper would introduce it — name plus the most quotable
 * true thing about it. This is what turns "You bought 118 Drydock Ave" into
 * "Corbin & Co., who has not sold a building since 2019, has paid $41.6M".
 */
export declare function describeFirm(s: GameState, opts?: {
    withEpithet?: boolean;
}): string;
