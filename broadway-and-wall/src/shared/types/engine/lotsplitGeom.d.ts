export type LL = [number, number];
export type SplitCut = [LL, LL];
type XY = [number, number];
/** What a split needs to know about one site: its ring, what stands on it, and the streets around it. */
export interface SiteGeo {
    bbl: string;
    ring: LL[];
    footprints: LL[][];
    streets: {
        pts: LL[];
        w: number;
        id: number;
    }[];
}
export interface PieceGeo {
    ring: LL[];
    /** share of the parent's area (0..1) */
    share: number;
    /** the longest run of lot line on one public street, ft (PLUTO's LotFront) */
    frontFt: number;
    /** all street frontage, ft */
    frontAllFt: number;
    /** how many streets it touches (a corner lot touches two) */
    streets: number;
    /** extent along the frontage and behind it, ft */
    widthFt: number;
    depthFt: number;
    c: LL;
    /** the frontage run, for drawing a dimension on it */
    front: [LL, LL] | null;
    /** the parent's building stands on this piece */
    bldg: boolean;
    /** least distance from the building to a new lot line, ft (Infinity where there is no building) */
    yardFt: number;
    /** pieces sharing a new lot line with this one, and the length shared, ft */
    touches: {
        j: number;
        ft: number;
    }[];
}
/** A point in the recipe: degrees to 1e-7 (about a centimetre), so a save round-trips exactly. */
export declare const roundLL: (p: LL) => LL;
type FC = {
    features: {
        geometry: {
            type: string;
            coordinates: unknown;
        };
        properties?: Record<string, unknown> | null;
    }[];
};
/**
 * The site as the city drew it: the deed's ring (the largest, if it was drawn
 * in parts), the footprints of everything standing on it, and every street
 * centreline within 150 m.
 */
export declare function siteGeometry(parcelFeatures: FC, buildingFeatures: FC | null, context: FC | null, bbl: string): SiteGeo | null;
/**
 * The pieces a set of cut lines makes of a ring, in order: each line splits
 * every piece it crosses, left side first. A line that misses a piece leaves
 * it whole. Slivers under a square metre are dropped (a line grazing a corner).
 */
export declare function cutPieces(ring: LL[], cuts: SplitCut[]): LL[][];
/**
 * Measure the pieces a plan makes: area shares, frontage, width and depth, which
 * piece the building stands on and how far it is from the new lines, and which
 * pieces share a new line. `crosses` names a cut through a footprint.
 */
export declare function measurePieces(geo: SiteGeo, cuts: SplitCut[]): {
    pieces: PieceGeo[];
    crosses: boolean;
    straddles: boolean;
};
/**
 * N LOTS OF EQUAL AREA ALONG THE FRONTAGE: cut lines square to the main
 * frontage, placed by bisection so each lot holds 1/N of the land — on a
 * rectangle that is equal frontage; on a wedge it is the fair version of it.
 */
export declare function equalCuts(geo: SiteGeo, n: number): SplitCut[];
/**
 * A STRAIGHT CUT AT A FRACTION OF THE SITE: square to the main frontage at
 * `frac` of the way along it ("width"), or parallel to it at `frac` of the way
 * back ("depth": a front lot and a rear lot).
 */
export declare function fracCut(geo: SiteGeo, frac: number, along: "width" | "depth"): SplitCut;
/**
 * THE LAND BESIDE THE BUILDING: cut lines square to the frontage just clear of
 * the building's side yard on either side, and parallel to it just clear of
 * its rear — the excess land a building on an oversized lot does not use.
 * Candidates only; the code decides (lotsplit.ts splitQuote).
 */
export declare function buildingCuts(geo: SiteGeo, yardFt: number): SplitCut[];
/** The site in its frontage frame, for a desk to draw square to the street: corners and the frontage run, local metres. */
export declare function siteFrame(geo: SiteGeo): {
    u: XY;
    ring: XY[];
    front: [XY, XY];
    toLL: (p: XY) => LL;
    toXY: (p: LL) => XY;
};
/**
 * A HAND-DRAWN CUT, CLEANED UP: within 8 degrees of square to the main
 * frontage it snaps square (the way lot lines are actually drawn), within 8
 * degrees of parallel it snaps parallel, and its ends are moved to where the
 * line crosses the parcel boundary, so the recipe holds the line, not the drag.
 */
export declare function snapCut(geo: SiteGeo, p: LL, q: LL, snapDeg?: number): SplitCut;
/** Square feet of a ring in degrees (for drawing checks). */
export declare function ringSf(ring: LL[]): number;
/**
 * THE MAP AFTER THE SPLITS: every finished split's pieces drawn in place of its
 * parent, in the order they were recorded (a piece cut again later finds its
 * own ring here). Returns the new feature list; the pieces' properties come
 * from `props(bbl)`, the parent's feature where it returns nothing.
 */
export declare function applySplitFeatures<F extends {
    type?: string;
    id?: unknown;
    geometry: {
        type: string;
        coordinates: unknown;
    };
    properties?: Record<string, unknown> | null;
}>(features: F[], splits: {
    parent: string;
    cuts: SplitCut[];
    n?: number;
    pieces: {
        bbl: string;
    }[];
    done?: boolean;
}[], props?: (bbl: string) => Record<string, unknown> | null, 
/** the city's context layer: a split recorded as N equal lots (a firm's) is cut square to its frontage on these streets */
context?: FC | null): F[];
export {};
