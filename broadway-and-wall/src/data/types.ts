// Mixed-use is NOT here on purpose. It is not a market — there is no
// mixed-use cap rate and no mixed-use tenant. A building that is part shops,
// part offices and part apartments carries a `mix` and is described by it.
// See engine/mix.ts.
/** "house": a detached single-family home — owner-occupied or a single-family rental, never commercial space. */
export type AssetClass = "office" | "retail" | "multifamily" | "industrial" | "land" | "house";

/** A building's grades by part, 0..1 each (0.15 Value, 0.5 Standard, 0.75 Premium, 0.95 Trophy). */
export interface BuildGrades { bones: number; roof: number; facade: number; mech: number; lobby: number }

export interface ParcelRecord {
  bbl: string;
  address: string;
  borough: string;
  block: string;
  lot: string;
  zoneDist: string;
  farMaxComm: number;
  farMaxRes: number;
  /** the share of a new building that can be let, kept from its plan; absent on standing stock (rentableRatio) */
  net?: number;
  bldgClass: string;
  district: string;     // the neighbourhood — the unit of a submarket (a KEY: `thechange`)
  districtName?: string;  // what it is called on the map (`The Change`); absent on old saves
  class: AssetClass;              // the dominant use; the mix has the rest
  mix?: Partial<Record<Exclude<AssetClass, "land" | "house">, number>>;  // shares of floor area by use
  /**
   * HOW THE BUILDING IS CUT UP, in square feet per leasable space.
   *
   * Absent for everything the generator produced — those fall back to the
   * class defaults in plates.typicalSuiteSf, which is what a building of that
   * size and use is normally demised into. It is present on buildings YOU
   * developed, because deciding whether a 200,000 sf tower is eight big floors
   * or ninety small suites is a real programming decision with real
   * consequences: small suites lease faster and cost far more to fit out and
   * to manage, big ones sit empty longer and never turn.
   */
  suites?: Partial<Record<Exclude<AssetClass, "land" | "house">, number>>;
  lotArea: number;      // sf
  bldgArea: number;     // sf
  /**
   * Stamped by `resolveRec`, never stored: the block's cornice datum (the
   * tallest distance-weighted comparable, floors) and the town's maturity
   * (0..1) as of the state the record was resolved against — the two
   * state-dependent inputs of the one height rule (`heightCapFloors`), so the
   * land residual can read it. Absent on a record nobody resolved.
   */
  cornice?: number;
  maturity?: number;
  /**
   * The month and seed the record was resolved at, so a reader handed only
   * (rec, econ) can read this site's own construction cost (value.ts
   * `siteCostMult`, the draw dev.ts `projectCostMult` books the job at).
   * Absent on a record nobody resolved.
   */
  siteAt?: { m: number; seed: number; ground?: number };
  /** The lot's price a foot as the past year left it, and the lot size it was struck on (GameState.landKept). */
  landKept?: [number, number];
  /** What a builder would pay a foot for the site under the building, kept the same way (GameState.siteKept). */
  siteKept?: [number, number];
  /** The land price a foot a bare lot is taxed on: January's appraisal (GameState.cityAppr). */
  landTaxed?: number;
  floors: number;
  yearBuilt: number;
  /** the year it passes for since its last full renovation, an appraiser's effective year built (engine-rs month/renovation.rs) */
  effYear?: number;
  unitsRes: number;
  /**
   * The island's share of its region's residents (city plan 18, citygen
   * demand.mjs), the same on every lot of a town; absent on earlier plans.
   * The engine opens the region's population at the island's residents over
   * it (market.ts `initEcon`).
   */
  regionShare?: number;
  /** The town's traded-industry draw (city plan 19, citygen specialty.mjs): the city seed and the CBP spread for its region's size, the same on every lot. */
  specSeed?: number; specSd?: number;
  assessedLand: number;
  assessedTotal: number;
  /**
   * HOW WELL THIS BUILDING WAS BUILT, 0..1, with 0.5 as ordinary market
   * standard. Set when the player or the street breaks ground. A gut
   * renovation puts the replaced parts in at a modern grade and leaves the bones
   * at theirs. yearBuilt is the thing a renovation cannot reach: floor-to-floor,
   * the core, the slab. Read by `condCeiling`. QUALITY_BALANCE_PLAN.md §1.
   */
  buildSpec?: number;
  /**
   * HOW EACH PART WAS BUILT (BUILDING_QUALITY_PLAN.md phase 5): the bones and
   * the four replaceable parts, each 0..1 on the same scale as buildSpec.
   * Absent on a building built to one spec (every part at buildSpec). Where
   * present, resolveRec sets buildSpec to their cost-weighted mean
   * (engine/value.ts specOfGrades), so every reader of one spec reads the
   * building as a whole.
   */
  grades?: BuildGrades;
  demandScore: number;  // 0–100
  /**
   * A PRODUCT TYPE (engine/products.ts): a delivered pad, centre, flex
   * building, distribution box or plant carries its type, which sets its shop
   * depth and its cap-rate spread. Stamped by resolveRec from `built`.
   */
  product?: string;
  /**
   * AN ANCHOR'S DRAW: the demand score of the anchor's trade area, while the
   * anchor is open. An anchored centre's inline shops trade at this address
   * rather than the lot's own (value.ts retailDemandOf). Stamped by resolveRec.
   */
  retailDraw?: number;
  /**
   * ON A VACANT LOT BIG ENOUGH FOR A CENTRE: the demand of the trade area an
   * anchor here would draw from, by trade-area radius in metres
   * (value.ts tradeAreaDemand). Stamped by resolveRec; the desk and the land
   * residual both read it.
   */
  tradeDraw?: Record<number, number>;
  /** Hedonic multiplier from waterfront / corridor / corner (mean 1). Appraisal only. */
  locPremium?: number;
  shoreM?: number;
  corridorM?: number;
  corner?: boolean;
  /**
   * Street frontage of the lot and the depth behind it, in feet (PLUTO's
   * LotFront / LotDepth). Frontage is the longest run of lot line on one
   * street; depth is area over that. Absent on towns cut before street plan 4
   * had them measured, and on lots with no street line at all.
   */
  lotFront?: number;
  lotDepth?: number;
  landPsf: number;      // $/sf of land, engine-evolved in later phases
  landPsfHistory: number[];
  imputed: string[];
  centroid: [number, number];
  /** The lot split (engine/lotsplit.ts SplitRecord id) that last cut this record. */
  split?: number;
  /** A flag lot: no street frontage of its own, reached by a recorded access easement over a neighbour. */
  flag?: boolean;
}

export type ParcelTable = Record<string, ParcelRecord>;

export type Adjacency = Record<string, string[]>;

export interface DataManifest {
  source: "nyc-open-data" | "synthetic" | "fictional";
  district: string;
  city?: string;
  /** district key -> display name, from the generator */
  districts?: Record<string, string>;
  lots: number;
  adjacencyEdges: number;
}

export const CLASS_LABEL: Record<AssetClass, string> = {
  office: "Office",
  retail: "Retail",
  multifamily: "Apartments",
  industrial: "Industrial",
  land: "Vacant land",
  house: "House",
};

export const CLASS_COLOR: Record<AssetClass, string> = {
  office: "#7f95ad",
  retail: "#c08552",
  multifamily: "#8aab8a",
  industrial: "#8f8f7a",
  land: "#b5a67f",
  house: "#c9b38a",
};
