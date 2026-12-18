import { USE_WORD } from "@/shared/mix";
export { USE_WORD };
import type { ParcelRecord } from "@/data/types";
import type { BuiltClass, UseMix } from "./types";
export type { UseMix };
/** A building reads as single-use above this share. */
export declare const DOMINANT_AT = 0.85;
/** Drop immaterial legs and rescale to 1. */
export declare function normalize(raw: UseMix): UseMix;
/** The composition of a building. Single-use buildings are a mix of one. */
export declare function mixOf(rec: Pick<ParcelRecord, "class" | "bbl" | "floors" | "unitsRes"> & {
    mix?: UseMix;
}): UseMix;
/**
 * Rewrite a legacy parcel table in place: any record still filed as "mixed"
 * becomes its dominant use plus an explicit mix.
 *
 * The derived mix above makes reads safe, but it does not make `rec.class`
 * safe — and a surprising amount of code legitimately indexes a per-class
 * table by it. Rather than hunt every one of those forever, the data is made
 * true once, at the door. Idempotent, deterministic, and cheap.
 */
export declare function normalizeParcels(table: Record<string, ParcelRecord>): Record<string, ParcelRecord>;
/** Square feet of one component. */
export declare function useSf(rec: ParcelRecord, use: BuiltClass): number;
/** Every use present, biggest first. */
export declare function uses(rec: ParcelRecord): BuiltClass[];
/** The leg the building is filed under. */
export declare function dominantUse(rec: ParcelRecord): BuiltClass;
/**
 * OFFICES OR FLATS OVER SHOPS (owner, 2026-12-07: "if an apartment or office
 * has a groundfloor retail, make sure it doesn't classify that as mixed use").
 * The use upstairs when the building is that use and retail, and the retail is
 * about the ground storey (no more than 1.25 floors' worth: a deeper or taller
 * shop floor); null otherwise. A name only: rents, values and the per-use
 * splits still read the whole mix.
 */
export declare function overShops(rec: ParcelRecord): "office" | "multifamily" | null;
/** What to call a building's uses: "office over ground-floor retail", else the split. */
export declare function mixName(rec: ParcelRecord): string;
/** True when no single use carries the building. Offices or flats over shops at grade (overShops) are not mixed-use. */
export declare function readsMixed(rec: ParcelRecord): boolean;
/** True when no single use carries the building (by floor area: the splits read this). */
export declare function isMixedUse(rec: ParcelRecord): boolean;
/**
 * The blend. Any per-class number — rent, cap rate, opex, occupancy, cost —
 * weighted by how much of the building is that use. This is the whole of the
 * economics change: one function, applied wherever a class used to index a
 * table directly.
 */
export declare function blend(rec: ParcelRecord, table: Record<BuiltClass, number> | Partial<Record<BuiltClass, number>>): number;
/** Blend by an arbitrary per-use function, for tables that aren't plain records. */
export declare function blendBy(rec: ParcelRecord, f: (use: BuiltClass) => number): number;
/** The share of the building that leases as commercial space with named tenants. */
export declare function commercialShare(rec: ParcelRecord): number;
/** "58% office · 27% apartments · 15% retail" — the label a broker would use. */
export declare function mixLabel(rec: ParcelRecord): string;
/**
 * WHAT A DISTRICT IS CALLED. `district` is a key (`thechange`); the name the
 * map prints (`The Change`) rides on `districtName`. Saves from before the
 * name travelled fall back to the key rather than to a blank.
 */
export declare function districtLabel(rec: {
    district: string;
    districtName?: string;
}): string;
/** The same, from a district key alone — scans the table once per table. */
export declare function districtLabelOf(parcels: Record<string, {
    district: string;
    districtName?: string;
}>, key: string): string;
