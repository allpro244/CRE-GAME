import type { Econ } from "./types";
import type { ParcelRecord } from "@/data/types";
import { type Comm } from "./tenantMarket";
/**
 * The read's terms by class, measured on the engine's own leases
 * (tools/playtest/rent-components.mjs; seeds 4242, 12007; 180 months)
 * [M: measured; re-measure with that probe when the letting changes]:
 * - `pb`: the between-building variance of the premium (its spread when
 *   nothing is known about the building), log units squared;
 * - `r`: one new lease's own noise about the building's premium;
 * - `rho`: the premium's persistence a year (AR(1)); from the three- and
 *   six-year window correlations, divided by the window means' reliability
 *   (pb / (pb + r) at about one lease a window).
 */
export declare const SUBJECT_TERMS: Record<Comm, {
    pb: number;
    r: number;
    rho: number;
}>;
/**
 * One building's read on one use: the premium in logs, its variance, the
 * month it was last moved, and the building it is about (its year built and
 * floor area): a read is evidence on that building, not on the lot, so a
 * scheme for the same lot or a building put up in its place reads nothing.
 */
export interface SubjectRead {
    y: number;
    /** The log climb in the quote the read was last taken against (types.d.ts `rentClimb`); none is the full step. */
    c?: number;
    P: number;
    m: number;
    yb: number;
    a: number;
}
/**
 * A NEW LEASE SIGNED: `eff` the effective rent it signed at (face over the
 * paid share, tenantMarket.ts paidShare), `mkt` the model's effective market
 * rent for that building and use the month it signed (useRentPsfYr). Moves
 * the building's read by how much evidence one lease is.
 */
export declare function noteSubjectRent(e: Econ, rec: ParcelRecord, k: Comm, m: number, eff: number, mkt: number): void;
/**
 * The building's rent against the model's for this use, today: exp(premium),
 * 1 with no lease on record (and for flats, whose roll is read lease by lease
 * against their own market elsewhere: value.ts flatsMarkPsf). `m` the month
 * read at; without one (an econ with no clock), the read as it was last moved.
 */
export declare function subjectRentMult(e: Econ, rec: ParcelRecord, k: string, m?: number): number;
/**
 * THE STREET'S NEW LEASES THIS MONTH, AS EVIDENCE (run after the street lets:
 * sim.ts, after tickStreetRolls). A street lease is new when it starts this
 * month: a renewal keeps its start (streetRolls.ts renewInPlace) and is not
 * evidence. Its effective rent is its face over the paid share
 * (tenantMarket.ts paidShare); the model's market is the one the letting
 * read for that building and use (the street desk's own building view:
 * streetRolls.ts bld, its grade and condition). The player's leases are
 * noted where they sign (leasing.ts).
 */
export declare function noteStreetSubjectRents(s: {
    month: number;
    econ: Econ;
    holdings?: Record<string, unknown>;
}, recOf: (bbl: string) => ParcelRecord | null, marketOf: (rec: ParcelRecord, bbl: string, k: Comm) => number): void;
