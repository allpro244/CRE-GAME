export declare const ABS_MAX_FLOORS_V = 90;
/** The plate's narrow dimension in feet, from the lot's proportions. */
export declare function plateNarrowFt(plateSf: number, rec?: {
    lotFront?: number;
    lotDepth?: number;
}): number;
/** The tallest structure a plate this size can carry: slenderness, and core. */
export declare function physicalMaxFloors(plateSf: number, rec?: {
    lotFront?: number;
    lotDepth?: number;
}): number;
