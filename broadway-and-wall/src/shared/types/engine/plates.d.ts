/**
 * FLOORPLATE INVENTORY — a building is a stack of plates, not a pre-cut of N
 * equal suites. Tenants arrive with a size; the landlord demises to fit
 * (Phase 2). Vacant inventory is contiguous blocks. See LEASING_OVERHAUL_PLAN.
 *
 * This file is the physical layer. It does not price a lease and it does not
 * decide who signs. It answers: what plates does this building have, which
 * floors is this tenant on, and what vacant blocks are left.
 */
import type { ParcelRecord } from "@/data/types";
import type { BuiltClass, Holding, Tenant, GameState } from "./types";
export type CommercialUse = Exclude<BuiltClass, "multifamily" | "land">;
/** One commercial component of one building, as floors. */
export interface PlateStack {
    use: CommercialUse;
    plateSf: number;
    floors: number;
    /** 1-indexed from grade, inclusive. */
    floorLo: number;
    floorHi: number;
}
/** A contiguous vacant space. Derived; optional cache on the holding. */
export interface SpaceBlock {
    id: number;
    use: BuiltClass;
    floorLo: number;
    floorHi: number;
    sf: number;
    kind: "floors" | "partial" | "remnant";
    /** Demising walls standing on this space. */
    cuts: number;
}
/**
 * A partial floor is a remnant when it is under 35% of its plate AND under
 * the class's market-norm suite. Shape parameter: a space that cannot take a
 * standard suite layout without borrowing the corridor. Not a fact; not
 * turned to make a median run look right.
 */
export declare const REMNANT_OF_PLATE = 0.35;
/**
 * Market-norm suite by class — the size the demand distribution is aimed at,
 * not a cut the building is forced into. Office median ~5k is CompStak / JLL
 * national lease comps (plan §0.3). Retail smaller; industrial a bay.
 */
export declare const MARKET_NORM_SF: Record<CommercialUse, number>;
/**
 * Log-normal size draw for a new tenancy (Phase 1 rent-roll + Phase 2
 * prospects). μ = ln(median), TRUNCATED at the smallest suite a building is
 * cut into (COMMERCIAL_SUITE_MIN, the owner's minimum: 2,000 sf): the firms
 * that lease here are the distribution's firms at or above it, so no size
 * piles up on the floor (`drawTenantSf`). Below the floor, a firm is not in
 * this market.
 *
 * RE-CALIBRATED TO THE TENANT BASE (2026-10-15). The office draw had its
 * median at 5,000 sf and its p95 one plate (15,000): a mean of ~6,300 sf and
 * almost no tail. The US average office lease is ~3,300-3,800 sf (CoStar:
 * 3,275 sf in 2023; Miami 3,206-3,758 sf 2024-25; Raleigh Class B 3,158 sf)
 * and the market's volume sits in a fat tail — the hundred largest deals were
 * 19% of US office leasing in 2020 (CBRE). So: median at the minimum suite,
 * σ 1.15 — a mean of ~4,400 sf before the building's own pull (`sizeScale`)
 * when the floor clamped; truncated at the floor the office tenant's mean is
 * ~6,800 sf and its median ~4,300 (the US average counts the sub-2,000 sf
 * leases this market does not write),
 * p99 ~29,000 sf, the top 1% of deals carrying ~11% of the feet. That is
 * ~22 employees per office tenant at the town's ~170 sf per worker, against
 * a US average establishment of ~16-22. Retail likewise: most shops at the
 * minimum, a tail of boxes. Industrial's draw already sat on the 10-50k sf
 * band that is the most leased segment (JLL 2021); its floor is a bay.
 */
export declare const SIZE_DIST: Record<CommercialUse, {
    mu: number;
    sigma: number;
    floor: number;
}>;
/**
 * The mean requirement at a building whose pull on bigger firms is `scale`
 * (`sizeScale`): the mean of the log-normal above, times the pull, GIVEN it
 * clears the floor (the draw is truncated at the floor, `drawTenantSf`). It
 * turns a rate of capture in feet into a rate of letters.
 */
export declare function sizeMean(use: BuiltClass, scale?: number): number;
/**
 * BIGGER TENANTS TAKE BETTER BUILDINGS. In Orlando, trophy/Class A leases
 * averaged 8,784 sf against 3,596 sf in Class B (Avison Young, 2025) — 2.4x
 * across roughly thirty points of score — and 74% of leases over 10,000 sf
 * were signed in trophy/A space. So a building's requirement draw scales by
 * exp(2.9 x (score - 55) / 100): ~1x at the middle of the stock, ~2x at 80.
 */
export declare function sizeScale(score: number): number;
export declare function commercialUsesOf(rec: ParcelRecord): CommercialUse[];
/**
 * Stack the commercial components. Retail at grade, then industrial, then
 * office. Multifamily is out of scope — flats stay an occupancy rate.
 * Floors are allocated by area share of the commercial part and always sum
 * to the commercial storey count.
 */
export declare function stacksOf(rec: ParcelRecord): PlateStack[];
export declare function stackForUse(rec: ParcelRecord, use: BuiltClass): PlateStack | undefined;
export declare function marketNormSuiteSf(use: BuiltClass, plateSf: number): number;
/**
 * Demand-distribution parameter for this building and use — the size a
 * typical tenancy aims at, never a pre-cut the stack is forced into.
 * A whole plate smaller than the class norm is the plate (the shop, the shed).
 */
export declare function typicalSuiteSf(rec: ParcelRecord, use: BuiltClass): number;
export declare function remnantSf(sf: number, plateSf: number, use: BuiltClass): boolean;
export declare function blockKind(sf: number, plateSf: number, use: BuiltClass): SpaceBlock["kind"];
/**
 * Stamp floorLo/floorHi on tenants that lack them. Largest tenant gets the
 * lowest floor, per component, stable by tenant index. NO RNG — migrations
 * and first reads must not touch any stream.
 */
export declare function assignTenantFloors(rec: ParcelRecord, tenants: Tenant[]): void;
/**
 * Vacant inventory as contiguous blocks. Source of truth for the physical
 * layer. Assigns missing tenant floors first (deterministic, no RNG).
 * Vacant sf is the RENTABLE use area minus sitting tenants, laid on from the
 * top of the stack — largest tenant already took the bottom — so the identity
 * Σ blocks.sf + Σ tenants.sf == useRentableSf holds to the foot by construction.
 */
export declare function blocksOf(rec: ParcelRecord, h: Holding): SpaceBlock[];
/**
 * THE VACANT BLOCKS AS A READ: blocksOf on a copy of the holding (its tenants copied), so a screen or a check
 * never stamps the store. blocksOf writes each tenant's floors and `h.blocks`; called from a screen it changed the
 * game, since the engine reads both (the LOI's block, a tenant's floor span), so what a month did depended on which
 * screens the player had opened, and a Rust engine (which reads a copy) would play a different month.
 */
export declare function blocksRead(rec: ParcelRecord, h: Holding): SpaceBlock[];
/** Per-use identity the invariant checks. `useSf` here is the RENTABLE use area. */
export declare function blockIdentity(rec: ParcelRecord, h: Holding): {
    use: BuiltClass;
    tenantSf: number;
    blockSf: number;
    useSf: number;
    ok: boolean;
}[];
/**
 * Size a tenancy from the class log-normal, capped by what is left.
 * Industrial sheds often take the whole remaining plate — whole-bay product.
 */
export declare function drawTenantSf(s: GameState, use: BuiltClass, plateSf: number, cap: number, scale?: number): number;
/** Smallest vacant block of this use that can hold `sf`, else the nearest cover. */
export declare function blockIdForSf(rec: ParcelRecord, h: Holding, use: BuiltClass, sf: number): number | undefined;
/**
 * Demising cost, $/sf of the smaller resulting space, before cost inflation.
 * Anchor $5–15/sf (partition, corridor, split HVAC/metering). $9 is the
 * middle of that band — construction work, multiplies econ.costIdx.
 */
export declare const DEMISE_PSF = 9;
/** Guards on the size/shape rent term — not policy. Rails watch these. */
export declare const BLOCK_PREM_GUARD = 0.12;
export declare const BLOCK_DISC_GUARD = 0.15;
export interface BlockMatch {
    block: SpaceBlock;
    sf: number;
    demiseSf: number;
}
/**
 * Smallest vacant block that can take `want`. Multi-floor requirements
 * (larger than one plate) match only `floors` blocks. A cut leaves a remnant;
 * demiseSf is the smaller of the two resulting pieces.
 */
export declare function matchBlock(rec: ParcelRecord, h: Holding, use: BuiltClass, want: number): BlockMatch | null;
/** Place a tenant on the lowest floors of a stack that still have room. */
export declare function placeOnStack(rec: ParcelRecord, tenants: Tenant[], t: Tenant, stack: PlateStack): boolean;
