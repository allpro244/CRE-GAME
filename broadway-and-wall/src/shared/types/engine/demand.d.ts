import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { BuiltClass, GameState } from "./types";
import { type Sector } from "./types";
/** What the neighbourhood panel can recommend: a use, or a mixed-use stack. */
export type WantsKey = BuiltClass | "mixed";
/** One-time bump when a tower tops out — the street feels it before lease-up. */
export declare function nudgeBlockDemand(s: GameState, block: string, pts: number): void;
/**
 * What each kind of work is worth and how far it reaches. Stations reach the
 * five-minute walk and carry the most; a park is loved closer in; a bridge
 * reprices a whole quarter because it changes what the quarter is attached to,
 * takes points from a wider base, and is the slowest to build after the vote.
 * Points spans are the same order as the old station-only draw (16-26), scaled
 * by kind rather than retuned.
 */
export declare const WORK_KINDS: {
    readonly station: {
        readonly lo: 4;
        readonly span: 4;
        readonly sigma: 380;
        readonly buildM: 72;
    };
    readonly park: {
        readonly lo: 2;
        readonly span: 2;
        readonly sigma: 300;
        readonly buildM: 36;
    };
    readonly bridge: {
        readonly lo: 3;
        readonly span: 4;
        readonly sigma: 520;
        readonly buildM: 60;
    };
};
/** demand.ts's constants under one name, read by tools/rs-tables.mjs (several share a name with another module's). */
export declare const DEMAND_K: {
    REACH_M: number;
    RESPONSE: number;
    LOG_CAP: number;
    LEG_FLOOR: number;
    MOMENTUM: number;
    CONSTRUCTION_PTS_PER_100K: number;
    DRIFT_CAP: number;
    TOTAL_CAP: number;
    EMP_RESPONSE: number;
    EMP_DECAY: number;
    EMP_CAP: number;
    EMP_CONC: number;
    LINE_RATE: number;
    LINE_SIGMA: number;
    LINE_EARLY: number;
    LINE_DIGGING: number;
    RUMOR_M: number;
    LINE_RUMOR: number;
};
export interface BlockGeom {
    id: string;
    bbls: string[];
    cx: number;
    cy: number;
    landArea: number;
    baseD: number;
    neighbours: {
        id: string;
        w: number;
    }[];
    nbLandArea: number;
}
export interface DemandModel {
    blocks: Map<string, BlockGeom>;
    ofBbl: Map<string, string>;
    baseStock: Map<string, Partial<Record<BuiltClass, number>>>;
    /** emergence at generation, per block — the zero point */
    e0: Map<string, number>;
    /** neighbourhood intensity at generation — the zero point the DRIFT uses */
    mix0: Map<string, number>;
    /** what the tenants around each block do for a living, shares summing to 1 */
    trades: Map<string, Partial<Record<Sector, number>>>;
    /** land VALUE per block, and the city's total — the weights demand redistributes over */
    landW: Map<string, number>;
    landWTot: number;
    /** the densities that count as "a lot", learned from the city itself */
    refJobs: number;
    refPop: number;
    refAmen: number;
    /** what share of the city's payroll each trade is — see the block below `landWTot` */
    sectorShare: Partial<Record<Sector, number>>;
}
/**
 * Which trades live in which kind of building. Not a claim that a warehouse
 * cannot hold a law firm — a claim about where the mass of each trade sits.
 * [K: judgement, no source found — relative weights set by eye, not read off
 * an employment-by-building-type table.]
 */
export declare const TRADE_AFFINITY: Record<BuiltClass, Partial<Record<Sector, number>>>;
export declare function demandModel(parcels: ParcelTable): DemandModel;
/**
 * One month of the neighbourhood. Every block's desirability walks toward what
 * its surroundings now justify, with enough momentum that a district turns over
 * years rather than overnight.
 */
/**
 * DENSITY AND DEMAND HAVE TO AGREE, AND AT GENERATION THEY DID NOT.
 *
 * The player noticed this before the model did: "in some parts of the city
 * there are large buildings and heavy density where it feels weird to have it,
 * and others there's very high density and very low demand."
 *
 * They were right, and it is a reconciliation bug rather than a taste one.
 * demandScore is computed in the generator from two Gaussian distance
 * functions — transit gravity and employment gravity — and NOTHING ELSE. The
 * buildings are placed by a separate process keyed off zoning and era. The two
 * were never reconciled, so a block can carry six hundred thousand feet of
 * offices and score 30 for demand, or sit nearly empty at 80. In a real city
 * that cannot happen for long, because density IS demand made physical: the
 * jobs, residents and shopfronts in those buildings are what make the corner
 * worth something.
 *
 * And nothing corrected it afterwards, because the runtime model only measures
 * CHANGE against the generated baseline — so the original mismatch was frozen
 * in for the whole run.
 *
 * This runs once, at newGame, and pins that gap. Every block is scored on what
 * is actually standing on and around it, compared against what its gravity
 * score implied, and the difference is written into blockD as a permanent
 * offset. A dense block in a low-gravity corner gets the lift its own buildings
 * earned; an empty block riding on a station it does not use gets the haircut.
 * Drift from that day forward still works exactly as before, on top of it.
 */
export declare function reconcileDemand(s: GameState, parcels: ParcelTable): void;
export declare function isCivicLand(s: GameState, bbl: string): boolean;
export declare function tickDemand(s: GameState, parcels: ParcelTable): void;
/**
 * A parcel's live demand: what the generator gave it, plus whatever its
 * neighbourhood has become since — on a bounded scale (see liveDemand),
 * because nothing in Ashport is worthless and nothing is perfect.
 */
export declare function demandNow(s: GameState, rec: ParcelRecord): number;
/**
 * What a block is made of right now, for the panel that shows you why a corner
 * is getting better. Nothing here is computed for the simulation — it is the
 * same numbers, phrased for a person.
 */
export declare function blockReport(s: GameState, parcels: ParcelTable, block: string): {
    jobs: number;
    residents: number;
    amenitySf: number;
    baseD: number;
    drift: number;
    /** the block's employment advantage right now, in demand points */
    hiring: number;
    /** the three trades most of the work around here is in */
    trades: {
        k: Sector;
        label: string;
        share: number;
    }[];
    /** a funded line inside the walk, and how many months until it runs */
    line: {
        name: string;
        monthsOut: number;
        pts: number;
        kind?: "station" | "park" | "bridge";
    } | null;
    /** each leg against what counts as a full measure of it in this city, 0..1+ */
    mix: {
        jobs: number;
        residents: number;
        amenity: number;
    };
    /** the programme that would lift this block most per square foot */
    wants: WantsKey;
    /** true when no use is meaningfully better than the next — the block is balanced */
    balanced: boolean;
} | null;
