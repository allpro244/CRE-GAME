// Valuation: honest economics, legible causality. Value = NOI ÷ cap rate;
// land = lot area × evolved land $/sf. Every number here is traceable from
// the parcel record and the market state — no hidden multipliers.
import type { ParcelRecord, ParcelTable, BuildGrades } from "@/data/types";
import type { BuildingParts, Condition, Econ, GameState, Holding, Sector, Tenant } from "./types";
import { memoCheck, sameData, serviceSpec, START_YEAR, fundDepositsHeld, BUILT_CLASSES, CAP_PLAN_RATE, coShareOn } from "./types";
export { START_YEAR };
import type { BuiltClass, UseMix } from "./types";
import type { ConstructionQuote } from "./proforma";
import { blend, blendBy, commercialShare, uses, useSf } from "./mix";
import { packageOf } from "./space";
import { industryStress, openingVac, CAP_BASE, developerOptimism, LEASE_TERM_M, forwardVacancy, RENT_BASE, underwrittenGrowthPct, PLAN_LEAD_M, BUILD_MONTHS } from "./market";
import { gpInterestInFund } from "./fund";
import { developmentProForma, marketConstructionQuote, farMaxFor, underwritingEcon, MAX_COVERAGE, leaseUpMonthsOf, stabilisedVacancy, wreckCost, inResidualScope, letCommissionPsf } from "./proforma";
import { productOf, PRODUCT_TYPES, PRODUCT_KEYS, layoutProduct, type ProductKey } from "./products";
import { flatRollStep } from "./citygov";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));


/**
 * WHAT A LOT MAY HOST: ANYTHING (2026-10-10). This town has no zoning, like
 * Houston — the owner's call, and a real regime (Houston has never adopted
 * use zoning; voters rejected it in 1948, 1962 and 1993). What a lot becomes
 * is what pays there. The plat's district letters survive as a record of what
 * the generator drew and what the neighbourhood was; nothing reads them as
 * law. Kept as one function because every reader — the pencil, the shovel,
 * the residual, the desk — asks it, and one answer is what keeps them agreed.
 */
export function zonePermits(
  zone: string | undefined, use: BuiltClass, demand = 100, econ?: Econ,
): boolean {
  void zone; void use; void demand; void econ;
  return true;
}

/**
 * THE SAME RULE, ASKED BY THE DEVELOP DESK — and why not, in words.
 *
 * `zonePermits` priced the dirt, drew the city's cranes and the rivals' and
 * never once stood between the player and a shovel: the desk would plan and
 * break ground on two storeys of shops on an R6 lot the tape priced as flats
 * only, and measured, 4 of 10 affordable plans that cleared their hurdle were
 * uses the zoning does not host. One quantity, two answers (CLAUDE.md, fake
 * #3). This is the one rule, asked of a whole programme.
 *
 * A mixed programme is permitted when every use in it is — except shops at
 * grade. Street retail under flats or offices is what `withStreetRetail`
 * programmes on any lot (the pro forma does it on the "Always" setting too),
 * i.e. the accessory ground-floor commercial a residential district's
 * overlay allows, so retail up to that ground-floor share (a floor and a
 * quarter, never more than the two-plate cap) does not need the district to
 * host shops. Past it, the building is a shop building and it does.
 *
 * Returns null when the programme is legal here, or the reason it is not.
 */
export function zoneUseBar(
  rec: { zoneDist?: string; demandScore?: number }, use: BuiltClass | "mixed",
  econ?: Econ, mix?: UseMix, floors = 1,
): string | null {
  // No zoning: no programme is barred (zonePermits).
  void rec; void use; void econ; void mix; void floors;
  return null;
}

/**
 * THE DEMAND SCORE IS A SCALE, NOT A PRICE.
 *
 * The pipeline reshapes raw location gravity with a gamma before it writes
 * `demandScore`. Gamma 1.9 was the un-plateau for a two-term blend that piled
 * at the top. The polycentric blend does not pile, so 1.9 crushed displayed
 * scores under the demand>70 office gate. 1.05 is a mild exclusivity bend
 * on a surface that already has a shape.
 *
 * What it is NOT is a repricing. Everything economic below this line reads the
 * gravity back out through `demandIdx`, so rents, land betas, cap-rate spreads
 * and expense loads are bit-for-bit what they were. Measured both ways over
 * fifty years: leaving the consumers reading the raw reshaped score moved the
 * competent player's median from $92.8M to $1.09B, because a steeper gradient
 * on prime ground is an enormous silent buff to anybody who buys prime ground.
 * A change about how a map READS has no business rebalancing the game, and if
 * the gradient should be steeper that is its own decision, made deliberately
 * with the harnesses and not smuggled in behind this one.
 */
const DEMAND_GAMMA = 1.05;   // must match DEMAND_GAMMA in src/citygen/build.mjs [K: a display shape, no source]
/** DEMAND_GAMMA under its own name (lotcode.ts exports one too, and the bundle keeps neither) */
export const VALUE_DEMAND_GAMMA = DEMAND_GAMMA;
export function demandIdx(demandScore: number): number {
  // One-entry memo: the pro forma asks this of the same lot dozens of times in
  // a row, and a pow is the whole cost. Pure, so the number cannot change.
  if (Object.is(demandScore, lastDemandIn)) return lastDemandOut;
  lastDemandIn = demandScore;
  return (lastDemandOut = Math.pow(Math.max(0, demandScore) / 100, 1 / DEMAND_GAMMA));
}
let lastDemandIn: number = NaN;
let lastDemandOut: number = NaN;
/** The reshaped score expressed back on the old 0-100 economic scale. */
export function demandLinear(demandScore: number): number {
  return 100 * demandIdx(demandScore);
}

/**
 * A PARCEL'S LIVE DEMAND: its generated score moved by its block's drift.
 *
 * THE TOP OF THE SCALE IS SCARCE, AND ADDING POINTS IGNORED THAT (2026-10-13).
 * The drift used to be added in points and clamped at 100, so a corner that
 * started at 85 and gained the same twenty points a dead block can gain sat on
 * the rail at 105. Measured over fifty years on three seeds: day one has no
 * parcel at 100 and 1.1% at 80 or better; from year twenty on, 1.0-1.4% of
 * parcels are pinned at 100 with uncapped scores running to 114, 3.5% sit at
 * 90+, and the share at 80+ has grown eightfold while the median has not
 * moved. That is fake number five — a load-bearing rail — and it is also not
 * how prime works. A prime address is defined by having nothing better
 * nearby; a neighbourhood that doubles lifts an ordinary block into a good
 * one, but it does not make the best block in town twice as much the best.
 * Rent for the very best space is set by the few occupiers who will pay for
 * it, and that bid does not scale with how much got built around them.
 *
 * So the drift moves the score's LOG-ODDS, which is how a bounded index takes
 * a shift. The scale is fixed, not tuned: every drift term in engine/demand.ts
 * was sized in points at an ordinary address ("a point is ~2.5% of rent at an
 * ordinary address", the station premium, the doubled neighbourhood), and the
 * log-odds slope at 50 is 4/100 — so at a mid-town address a point of drift
 * is still a point of demand, and at the edges each point buys less. 45 + 20
 * lands at 64.6 instead of 65; 80 + 20 lands at 89.9 instead of 100; 100 is
 * approached and never reached. The floor is treated the same way, for the
 * same reason.
 *
 * Only the EMERGENT part bends. `blockA` is the generator's permanent day-one
 * reconciliation — part of where the parcel starts, not something that has
 * happened to it — so it is added in points as before, and day one is
 * bit-for-bit what it was. Measured after: parcels at 100 from ~1.2% to none,
 * 90+ from ~3.5% to ~1.3%, the 99th percentile from ~97 to ~90, median
 * unmoved (three seeds, years 20-50).
 */
export const DRIFT_LOGIT_PER_PT = 4 / 100;
export function liveDemand(
  s: { blockD?: Record<string, number>; blockA?: Record<string, number> } | null | undefined,
  base: number, block: string,
): number {
  const drift = s?.blockD?.[block] ?? 0;
  const anchor = s?.blockA?.[block] ?? 0;
  const start = Math.max(2, Math.min(100, base + anchor));
  const moved = drift - anchor;
  if (!moved) return start;
  const p = Math.max(0.005, Math.min(0.995, start / 100));
  const x = Math.log(p / (1 - p)) + moved * DRIFT_LOGIT_PER_PT;
  return Math.max(2, Math.min(100, 100 / (1 + Math.exp(-x))));
}

// How hard a parcel's land value rides the cycle: prime demand swings harder.
export function demandBeta(demandScore: number): number {
  return 0.25 + 0.9 * demandIdx(demandScore);
}

// ------------------------------------------------- THE PLATE IS THE BUILDING
//
// A site is not just an area. Three lots of five thousand feet are three
// buildings, each carrying its own core, its own lift bank, its own lobby and
// its own two means of egress out of a floor plate too small to absorb any of
// them. One lot of fifteen thousand is ONE building: one core serving three
// times the area, a floor a tenant with a covenant will actually take, light
// on more than one side, and a lobby somebody can put an address on.
//
// That is the whole of why anybody assembles, and none of it was in the model.
// Measured before this block existed: three lots folded into one produced a
// building with 1.056x the floor area, 1.070x the basis and SEVEN BASIS POINTS
// LESS yield on cost than building on the three lots separately — and on a
// retail site, 1.001x of everything. `sf = lotArea x coverage x floors` is
// exactly additive in lot area, and the zoning envelope binds on 94.9% of
// merged sites against 46.2% of single lots, so merging moves the constraint
// off the plate curve (which rewards size) and onto the FAR curve (which is
// blind to it). Assembling bought you nothing but a legal fee.
//
// Three consequences of plate size, and they are all physical:
//
//   EFFICIENCY  A core is mostly fixed per floor. The share of a plate it eats
//               falls as the plate grows, so a big plate delivers more
//               rentable feet per gross foot you pay to build.
//   RENT        A big regular plate lets better, and lets to better names.
//               Offices and sheds care enormously; flats do not, because a
//               flat wants a window and a deep plate does not have one.
//   LAND        Dirt is worth what can be built on it. A lot too narrow to
//               reach the envelope it is zoned for is not worth its zoning,
//               and that discount is exactly what an assembler is buying up.
export { physicalMaxFloors } from "./structure";
import { physicalMaxFloors } from "./structure";
import { purseOf, partnerShare } from "./vehicles";
import { sponsorPosition } from "./waterfall";
import { tableVersion } from "./tableVersion";
import { typicalSuiteSf } from "./plates";
import { schemeUpkeep, type Upkeep } from "./propmarket";
import { catchUpCapex } from "./dev";
import { engineSwitch } from "./engineSwitch";
import { subjectRentMult } from "./subjectRent";

/**
 * The plate a median NEW building in this city actually carries — measured at
 * 4,325 ft² over 390 vacant lots, each planned at the coverage and height that
 * maximises its profit. Everything below is expressed RELATIVE to it, so the
 * median job's cost, the median building's rent and the median lot's land are
 * all unchanged and only the spread around them is new. This constant is the
 * difficulty dial for the whole of development: raising it makes every
 * building slightly worse and every big site relatively better.
 * [D: measured off the generated city — a normaliser, not a world figure.]
 */
export const REF_PLATE_SF = 4300;
/** The median lot, for the same reason. [D: measured off the generated city] */
export const REF_LOT_SF = 4950;
/**
 * THE FIXED PART OF A CORE IS VERTICAL CIRCULATION, AND A LOW BUILDING NEEDS
 * LESS OF IT.
 *
 * The 420 ft² a floor was always two exit stairs, a lift and the risers:
 * a code stair enclosure (44" flights, 48" landings) is about 170 ft² a floor,
 * so two are ~340; a passenger hoistway ~60; risers and shafts ~20. It was
 * charged on every floor of every building, which is right for the median
 * mid-rise and wrong at the bottom of the height range, which is exactly where
 * every small lot lives:
 *
 *   ONE STOREY  has no stair and no lift — its exits are doors at grade. What
 *               is left is walls, toilets and plant, the proportional 7%.
 *               (Single-storey retail and industrial are let on the footprint;
 *               the 0.92 ceiling on the ratio still binds.)
 *   NO LIFT     is the law, not a saving: the 2010 ADA Standards 206.2.3,
 *               Exception 1, do not require an accessible route between
 *               storeys in a private building of fewer than three storeys OR
 *               under 3,000 ft² a storey, and the walk-up is the ordinary
 *               small apartment building. Above four storeys nobody builds a
 *               walk-up whatever the code says, so five and up always has one.
 *               Two stairs stay in every case — IBC 1006 single-exit
 *               allowances are narrow and are not modelled.
 *
 * `floors` undefined is the old question (a plate with no height attached)
 * and keeps the full 420, so `plateEfficiency` — an index against the median
 * mid-rise plate — does not move.
 */
export const CORE_STAIRS_SF = 360;   // two enclosed exit stairs + risers
export const CORE_LIFT_SF = 60;      // one passenger hoistway
function verticalCoreSf(plateSf: number, floors?: number): number {
  if (floors === undefined || !Number.isFinite(floors)) return CORE_STAIRS_SF + CORE_LIFT_SF;
  const fl = Math.round(floors);
  if (fl <= 1) return 0;
  const lift = fl >= 5 || (fl >= 3 && plateSf >= 3000);
  return CORE_STAIRS_SF + (lift ? CORE_LIFT_SF : 0);
}
/** How much of a floor the core, the risers and the corridor take. */
function coreLoss(plateSf: number, floors?: number): number {
  return 0.07 + verticalCoreSf(plateSf, floors) / Math.max(400, plateSf);
}
const REF_CORE_LOSS = coreLoss(REF_PLATE_SF);
/**
 * RENTABLE FEET PER GROSS FOOT. The number the business actually uses.
 *
 * A floor is not all demiseable. The core, the two stairs, the risers and the
 * corridor take a bite that is mostly FIXED, so a big plate gives up a tenth
 * of itself and a narrow one gives up a quarter. `1 - coreLoss` runs 0.72 to
 * 0.92, which is the BOMA office range (BOMA 2017 / typical loss factor
 * 8–28%). This is a measured fact about buildings, not a coefficient.
 *
 * `bldgArea` stays GROSS — zoning counts it, the contractor bills it, the
 * map draws it. Every income, occupancy and space-market read goes through
 * `rentableSf` / `useRentableSf` so rent psf, NOI and cap rate are quoted
 * against the feet a tenant can actually sit in. One function, one answer.
 * A panel that computed its own haircut would be a second opinion.
 */
export function rentableRatio(plateSf: number, floors?: number): number {
  return clamp(1 - coreLoss(plateSf, floors), 0.72, 0.92);
}
/** The floor count the core is sized for — a record with none reads as one storey. */
const floorsOf = (rec: { floors: number }) => Math.max(1, rec.floors || 1);
export function rentableSf(rec: { bldgArea: number; floors: number }): number {
  if (!rec.bldgArea) return 0;
  return rec.bldgArea * rentableRatio(plateOf(rec), floorsOf(rec));
}
/** Rentable feet of a planned shell — same identity, no parcel yet. */
export function rentableFromSpec(gsf: number, floors: number): number {
  if (!(gsf > 0)) return 0;
  return gsf * rentableRatio(gsf / Math.max(1, floors), Math.max(1, floors || 1));
}
export function useRentableSf(rec: ParcelRecord, use: BuiltClass): number {
  return useSf(rec, use) * rentableRatio(plateOf(rec), floorsOf(rec));
}
/**
 * Plate quality against the median plate — an INDEX, not the rentable ratio.
 *
 * The true ratio is `rentableRatio`. This stays relative so a median new
 * building still reads 1.0 for land-quality and assemblage comparisons
 * (`siteQualityMult` divides by `REF_SITE_Q`). Capped at 1.0: rentable
 * cannot exceed gross, and the old un-capped form stored big-plate offices
 * with more area than they were zoned for.
 */
export function plateEfficiency(plateSf: number): number {
  return clamp((1 - coreLoss(plateSf)) / (1 - REF_CORE_LOSS), 0.78, 1.0);
}

// Who cares about a big floor. A shed cares most — a clear-span box IS the
// product. An office cares nearly as much. A shop cares about frontage, which
// a wide site also buys. A flat does not care at all: past about eighty feet
// of depth there is no window, and the extra area is corridor. So assembling
// gets you an office or an industrial site, and not necessarily a residential
// one, which is a decision rather than a bonus.
// [K: judgement, no source found.]
export const PLATE_RENT_BETA: Partial<Record<BuiltClass, number>> = {
  office: 0.07, retail: 0.05, industrial: 0.08, multifamily: 0,
};
export function plateOf(rec: { bldgArea: number; floors: number }): number {
  if (!rec.bldgArea || !rec.floors) return REF_PLATE_SF;
  return rec.bldgArea / Math.max(1, rec.floors);
}
/** What a bigger floor is worth in rent, per doubling, against the median. */
/**
 * A SHOP IS LET BY ITS FRONT.
 *
 * The plate beta above stood in for frontage — "a wide site also buys it" —
 * because no lot in the city had a frontage to read. Street plan 4 measures
 * one, and retail is then priced the way retail is actually valued: the
 * zoning method (RICS; the standard for shop rents in Britain and the logic
 * of every "price per front foot" quote in America). The first 20 ft back
 * from the window is Zone A at full rate; each further 20 ft is worth half the
 * one in front of it; past 60 ft the remainder is an eighth. So a shop's rent
 * per square foot falls with its depth, and the same floor area laid shallow
 * along a wide front lets for more than laid deep behind a narrow one — which
 * is what assembling two 25 ft lots into one 50 ft shop buys.
 *
 * Depth is the building's plate over the lot's frontage. Expressed against
 * REF_SHOP_DEPTH_FT, the median shop's plate depth measured on plan-4 towns
 * (1,881 standing shops over the twelve harness seeds: median 38.3 ft,
 * quartiles 25 and 60; per-seed medians 30-50), so the median
 * shop's rent is unchanged and only the spread around it is new — the same
 * convention as REF_PLATE_SF. The zone width and halving are the method's own
 * constants, not tuned. The clamp is a guard: a plate under 20 ft deep is all
 * Zone A (the ceiling, 1.57) and only a big box past ~250 ft reaches the floor.
 * Zone width: 6.1 m (20 ft) zones from the window, each half the one in front,
 * the remainder half of zone C (VOA, "How we value small shops", 2022) [S];
 * REF_SHOP_DEPTH_FT is measured off the generated towns [D].
 */
const ZONE_FT = 20;
export const REF_SHOP_DEPTH_FT = 38;
function zonedPerSf(depthFt: number): number {
  const d = Math.max(1, depthFt);
  const zoned = Math.min(d, ZONE_FT)
    + 0.5 * Math.min(Math.max(d - ZONE_FT, 0), ZONE_FT)
    + 0.25 * Math.min(Math.max(d - 2 * ZONE_FT, 0), ZONE_FT)
    + 0.125 * Math.max(d - 3 * ZONE_FT, 0);
  return zoned / d;
}
export function shopFrontMult(rec: { bldgArea: number; floors: number; lotFront?: number; lotDepth?: number }): number | null {
  if (!rec.lotFront || rec.lotFront <= 0) return null;
  const depth = plateOf(rec) / rec.lotFront;
  const capped = rec.lotDepth && rec.lotDepth > 0 ? Math.min(depth, rec.lotDepth) : depth;
  return clamp(zonedPerSf(capped) / zonedPerSf(REF_SHOP_DEPTH_FT), 0.3, 1.6);
}
export function plateRentMult(rec: { bldgArea: number; floors: number; lotFront?: number; lotDepth?: number; product?: string }, use: BuiltClass): number {
  // A CENTRE'S SHOPS FACE ITS CAR PARK, NOT THE LOT LINE: their depth is the
  // product's inline depth [ICSC], read by the same zoning method.
  // An industrial product is its own clear-span box: the plate premium is a
  // town shed's, measured against town plates, and a distribution box is not
  // one (its rent is the market's industrial rent, its form is in the table).
  const prodT = rec.product ? productOf(rec.product) : undefined;
  const pd = prodT?.shopDepthFt;
  if (use === "retail" && pd) return clamp(zonedPerSf(pd) / zonedPerSf(REF_SHOP_DEPTH_FT), 0.3, 1.6);
  if (use === "industrial" && prodT) return 1;
  if (use === "retail") {
    const f = shopFrontMult(rec);
    if (f !== null) return f;
  }
  const beta = PLATE_RENT_BETA[use] ?? 0;
  if (!beta) return 1;
  const p = plateOf(rec);
  if (p <= 0) return 1;
  return clamp(1 + beta * (Math.log(p / REF_PLATE_SF) / Math.LN2), 0.85, 1.10);
}

// the footprints a new building may take (proforma.ts MIN_COVERAGE to the
// widest MAX_COVERAGE) [D: 0.6 to 0.85 in five-point steps]
const COVERAGE_LADDER = [0.6, 0.65, 0.7, 0.75, 0.8, 0.85];
/**
 * How much of its own zoning envelope this dirt can physically carry, at the
 * best coverage available to it. A 2,500 ft lot zoned for ten FAR cannot build
 * ten FAR — the plate will not carry the floors — so it is not worth ten FAR.
 */
export function envelopeRealisation(rec: { lotArea: number; farMaxComm: number; farMaxRes: number; lotFront?: number; lotDepth?: number }): number {
  const far = Math.max(rec.farMaxComm, rec.farMaxRes);
  if (!rec.lotArea || far <= 0) return 1;
  let best = 0;
  for (const cov of COVERAGE_LADDER) {
    const fl = Math.min(Math.floor(far / cov), physicalMaxFloors(rec.lotArea * cov, rec));
    best = Math.max(best, cov * Math.max(1, fl));
  }
  return clamp(best / far, 0.30, 1);
}
/** The median lot reaches 98.5% of its envelope. Measured over three cities. [D: measured off the generated cities] */
const REF_REALISATION = 0.985;
const siteQ = (plateSf: number) => plateEfficiency(plateSf) * plateRentMult({ bldgArea: plateSf, floors: 1 }, "office");
const REF_SITE_Q = siteQ(REF_LOT_SF * 0.70);
/**
 * What a foot of THIS dirt is worth against a foot of median dirt, before the
 * cycle and before location. A site that can reach its envelope and carry a
 * good building is worth more per foot than one that cannot — which is the
 * entire economics of assemblage, stated once, in the one place land is priced.
 * Three narrow lots stuck at 70% of their envelope are each discounted; folded
 * into one site that reaches 100%, all three lots' worth of dirt reprices.
 */
export function siteQualityMult(rec: { lotArea: number; farMaxComm: number; farMaxRes: number }): number {
  if (!rec.lotArea) return 1;
  const useable = envelopeRealisation(rec) / REF_REALISATION;
  return clamp(useable * (siteQ(Math.max(400, rec.lotArea * 0.70)) / REF_SITE_Q), 0.82, 1.22);
}

/**
 * WHAT IT COSTS TO PUT UP A BUILDING — THE LOW-RISE BASE. These live here,
 * below dev.ts, because land is priced as a residual and a residual cannot be
 * computed without them. dev.ts re-exports them, so every caller is untouched.
 *
 * THESE USED TO BE SOLVED BACKWARDS AND THE COMMENT SAID SO: "not observed
 * averages... SOLVED: the cost at which a new building on a median site yields
 * about 150bp over its own exit cap." That is CLAUDE.md's fake number #1 stated
 * out loud — a constant chosen to make an outcome come out right — and it had
 * stopped producing even the outcome it was solved for. Measured by
 * `pnpm breakeven`, which inverts the engine's own residual: office on a median
 * site needed 171% MORE rent than it earned, retail 121% more, multifamily 51%
 * more. Not 150bp over. Underwater, by multiples, on three classes out of four.
 *
 * And the fourth was the tell. Industrial was the only class whose cost had
 * never been inflated to match, so it was the only one that cleared its own
 * bar — which meant a two-floor shed outbid every other use for 82% of the
 * sites in the city, `pnpm devyield` reported 0 office sites pencilling of
 * 1,363 and 0 retail, and the city kept building office anyway because
 * `devPencils` never looked at any of this.
 *
 * So these are observed now, and they are the LOW-RISE BASE — `heightPremium`
 * takes them up a real cost curve from there, which is the structure the old
 * table did not have. Sources are 2024 US, secondary-market (the comparison
 * class is Providence / Charleston / Portland ME, NOT Manhattan — a 250,000
 * -person harbour town does not build at CBD trophy prices, and calibrating to
 * the famous markets is what put $865/sf on a two-storey shop):
 *
 *   office       RSMeans 2025 office range $202-574/sf, single-storey average
 *                $313; secondary-market low-rise clusters $240-350.
 *   retail       RSMeans 2024 retail store national average $214/sf. Strip
 *                centres run $309-371 but carry sitework and parking fields
 *                this game's two-storey street shops do not.
 *   multifamily  mid-rise $210-310/sf, secondary markets $300-350. This is the
 *                low-rise base, so it sits under the mid-rise figure.
 *   industrial   modern warehouse / flex, $90-150/sf. The one number that was
 *                already right, which is exactly why it broke everything else.
 */
export const HARD_COST_PSF: Record<BuiltClass, number> = {
  office: 254,        // [S] RSMeans 2-4 storey office national average $253.63/sf (Gordian RSMeans data, Q2 2026, via Building Design+Construction 'Office building construction costs for 2026'); was 295, the single-storey $313 read as the low-rise base
  multifamily: 300,   // low-rise base under the $310 mid-rise national average
  retail: 245,        // RSMeans retail store $214, above it for two-storey urban shell
  industrial: 100,    // modern warehouse/flex $90-150 — was 125; class never cleared hurdle
};

/**
 * HEIGHT COSTS MONEY, AND IT COSTS MORE THAN THIS LADDER USED TO SAY.
 *
 * The same square foot on floor forty needs more structure, more lift, more
 * hoisting and more time than it does on floor two. The old ladder topped out
 * at 1.28 and was WRITTEN OUT FOUR TIMES — value.ts:421, dev.ts:563, dev.ts:690
 * and rivals.ts:260 — four copies of one quantity that happened to agree. They
 * would not have agreed for long: this change alone would have moved one and
 * left three, silently, which is how CLAUDE.md's fault #3 gets created rather
 * than found. One function now, four callers.
 *
 * The old table hid the ladder's weakness because its BASE was already a
 * high-rise number: $560/sf office meant a two-storey building was priced like
 * a tower and a tower was priced like a two-storey building with a 28% tip. On
 * an honest low-rise base the premium has to do real work, and the real curve
 * is much steeper — roughly +15% at 5-8 storeys, +45-50% at 19-30, and +80-100%
 * above that, against low-rise. Checked against the source range: 254 * 1.85 =
 * $470/sf for a forty-storey tower, inside RSMeans' $202-574 office band
 * (2025's 2-4 storey range runs $247-498) toward the top where a tower belongs.
 *
 * This is also what stops every lot becoming a tower. A ladder that is too flat
 * makes floor area nearly free above the eighth storey, and then the only thing
 * limiting height is the zoning — which is a rule, not an economy.
 *
 * A CURVE, NOT A STAIRCASE. The bands above were written as steps — 1.00 to
 * eight storeys, 1.16 to eighteen, 1.48 to thirty, 1.85 beyond — and a step
 * prices the WHOLE building at the new band the moment one floor crosses it:
 * the 31st storey repriced the thirty below it by 25%, and a plan's yield on
 * cost fell a full point for one more floor (tools/mdga/floor-scan.mjs). The
 * cost surveys the bands come from are band AVERAGES of a smooth rise, and
 * nothing in a building code sits at 9, 19 or 31 storeys. So each band's level
 * now sits at its middle and the premium runs straight between them: 1.00
 * through four storeys, 1.16 at thirteen, 1.48 at twenty-four and a half, 1.85
 * at forty (the tower the RSMeans check above was made on), and on to 2.00 by
 * sixty — inside the +80-100% the source gives above thirty — flat past it,
 * where slenderness (maxFloorsFor) governs rather than cost. A real step does
 * exist where the construction TYPE changes, which is why the wood-frame
 * apartment ladder below keeps its steps: that one is the building code.
 */
const HEIGHT_PREMIUM_PTS: [number, number][] = [[4, 1], [13, 1.16], [24.5, 1.48], [40, 1.85], [60, 2.0]];
export function heightPremium(floors: number): number {
  const fl = Math.max(1, floors || 1);
  const pts = HEIGHT_PREMIUM_PTS;
  if (fl <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    if (fl <= x1) {
      const [x0, y0] = pts[i - 1];
      return y0 + ((y1 - y0) * (fl - x0)) / (x1 - x0);
    }
  }
  return pts[pts.length - 1][1];
}
/**
 * WHAT A LOW-RISE APARTMENT IS BUILT OF (MDGA phase 2).
 *
 * `HARD_COST_PSF.multifamily` is labelled the low-rise base but sits at $300,
 * a hair under the $310 national MID-rise average — the price of a concrete
 * or steel-and-podium building. A three-storey walk-up is not that building:
 * it is wood frame on a slab, and it costs a good deal less per foot. RSMeans
 * 2024 secondary-market apartments: 1-3 storeys about $200/sf, 4-7 storeys
 * (wood over a podium) about $250/sf, against the ~$300 base from eight up.
 * As multiples of that base: 0.68 and 0.83. The ladder for every other class
 * is untouched — an office or a shop is not framed in timber.
 *
 * Measured before this existed, at the opening bell: a three-storey and a
 * six-storey apartment block cost the same $313/sf, so the product a young
 * town actually builds on its edge (the garden walk-up) was priced as a tower
 * and the outskirts, 85% of the vacant land, never paid in fifty years.
 */
export function constructionTypeMult(use: BuiltClass, floors: number): number {
  if (use !== "multifamily") return 1;
  const fl = Math.max(1, floors || 1);
  return fl <= 3 ? 0.68 : fl <= 7 ? 0.83 : 1;
}
// [S~] Soft cost as a share of TOTAL development cost: 15-25% for multifamily
// (Fannie Mae Multifamily / RSMeans, "Location, location, location: multifamily
// construction"); 16.2% for seniors housing (CBRE 2026 Senior Housing
// Development Costs, Q2 2026; 18.5% in its 2022 survey). 0.16 of hard cost is
// ~14% of hard + soft, at the bottom of that band. Kept, not raised: the
// surveys' totals carry items (land carry, developer fee) this engine books
// elsewhere.
export const SOFT_COST = 0.16;    // design, legal, permits, insurance, financing fees
// [S~] Hard-cost contingency: most commercial projects carry 5-10% of hard cost,
// 5-8% with complete documents and a bid GC contract (Terrapin, "Commercial
// Construction Contingency by Project Type", 2026).
export const CONTINGENCY = 0.06;  // held against change orders; unspent is yours

/**
 * THE DEVELOPER'S MARGIN — what the trade requires to take the risk, as a
 * share of cost. 15-20% on cost is the standard hurdle a lender underwrites
 * to and a developer will not go below; below it, nobody breaks ground.
 * [S~] RICS Land Journal, "Approaches to developer returns in appraisals": the
 * margin most small and medium developers required was 15-20%; NSW Local
 * Government Housing Kit, Module 4: developer's margin on total project cost
 * typically 15-20%. 0.17 sits inside both.
 */
export const DEV_MARGIN = 0.17;

/** One mathematical hurdle for class orders, parcel plans and land residuals. */
export function developmentHurdle(yieldOnCost: number, exitCap: number): {
  requiredYield: number;
  hurdleRatio: number;
  clears: boolean;
} {
  const requiredYield = exitCap * (1 + DEV_MARGIN);
  const hurdleRatio = yieldOnCost / Math.max(1e-6, requiredYield);
  return { requiredYield, hurdleRatio, clears: hurdleRatio >= 1 };
}
/*
 * A RESIDUAL IS A FUTURE NUMBER AND LAND IS BOUGHT TODAY. This was a fixed
 * BUILD_DISCOUNT of 1/1.12^2.5 = 0.752 on every scheme, and the desk charged
 * the same wait nothing — so a lot bought at exactly its residual read a
 * hurdle well above 1.0 at the desk. It is `landCarryFactor` (proforma.ts)
 * now, at the same 12% land rate, for the scheme's own construction schedule,
 * and the desk carries the identical charge in its basis.
 */
/**
 * AND WHEN NOTHING PENCILS TODAY, THE DIRT IS STILL WORTH SOMETHING — the
 * option to develop it (McDonald & Siegel 1986; Capozza & Helsley 1990;
 * Williams 1991). An owner holds the right, not the duty, to put up the
 * building: V, the finished value net of the developer's margin, against K,
 * the non-land cost, both in today's money per square foot of land. V moves
 * as the town's property value moves. The owner builds when V first reaches
 *
 *   V* = beta/(beta-1) * K
 *
 * and until then the dirt is worth (V/V*)^beta * (V* - K), which is more than
 * V - K whenever there is anything to wait for. beta is the positive root of
 *
 *   1/2 sigma^2 beta(beta-1) + (r - delta) beta - r = 0
 *
 * with sigma the town's OWN measured volatility of the class's property value
 * (`econ.landSigma`, market.ts measurePropertyVol), delta the payout the
 * finished building would throw off (its exit yield: what a holder of the
 * option forgoes by waiting), and r the land rate the residual already
 * discounts the wait at — the town's long rate (`econ.indexRate`), risk-neutral. This replaced a holder bid
 * struck at a hand-set "peak" (rents x 1.25) and a hand-set five-year wait
 * (x 0.567).
 *
 * With no measured sigma (a town's first two years) the root is the
 * deterministic limit r/(r - delta): the wait is still worth what the drift
 * alone makes it.
 */
export type LandOption = {
  /** The option's price, $/sf of land, after the build queue. */
  psf: number;
  /** V - K, $/sf of land, before the queue: what building today would pay. */
  intrinsicPsf: number;
  /** V, K and the trigger V*, $/sf of land (today's money). */
  v: number; k: number; vStar: number;
  beta: number; sigma: number; delta: number;
  /** V >= V*: the owner builds now; the dirt is worth what building pays. */
  exercise: boolean;
  use: BuiltClass;
  /**
   * What the lot earns while it waits, capitalised, $/sf of land: the car
   * park (`interimValuePsf`). Building gives it up, so it is part
   * of what building costs (K in the trigger includes it), and the holder's
   * dirt is worth it plus the option (Capozza & Helsley 1989, land in an
   * interim use with a conversion option).
   */
  interimPsf: number;
};

/**
 * The positive root beta of 1/2 sigma^2 beta(beta-1) + (r-delta) beta - (r+tau) = 0
 * (Infinity: never worth waiting).
 *
 * `tau` IS WHAT THE WAIT COSTS (2026-11-20). An owner holding dirt for its
 * building pays the property tax and the liability policy on the dirt every
 * year it waits (`idleLandCarryRate`), a running cost proportional to the
 * option's own value. In the option's equation that is a charge of tau F on
 * top of the r F a holder forgoes, so the constant term is r + tau (a holding
 * cost proportional to value: Dixit & Pindyck 1994, ch. 5-6). Without it the wait
 * was free, the trigger sat too far out and every unripe lot read dearer than
 * its holder could carry.
 */
export function optionBeta(sigma: number, r: number, delta: number, tau = 0): number {
  const a = 0.5 * sigma * sigma;
  const b = r - delta - a;
  const c = r + Math.max(0, tau);
  const d = Math.sqrt(b * b + 4 * a * c);
  // the stable form of (-b + sqrt D)/2a: it holds as sigma -> 0
  const den = b + d;
  return den > 1e-12 ? (2 * c) / den : Infinity;
}

/** The development option: the price of dirt whose building is worth V and costs K. */
function optionValue(v: number, k: number, beta: number): { f: number; vStar: number; exercise: boolean } {
  const finite = Number.isFinite(beta) && beta < 1e6;
  if (!(k > 0)) return { f: Math.max(0, v), vStar: 0, exercise: v > 0 };
  if (!finite) return { f: Math.max(0, v - k), vStar: k, exercise: v >= k };
  const vStar = (beta / (beta - 1)) * k;
  if (!(v > 0)) return { f: 0, vStar, exercise: false };
  if (v >= vStar) return { f: v - k, vStar, exercise: true };
  return { f: Math.pow(v / vStar, beta) * (vStar - k), vStar, exercise: false };
}

/**
 * THE SHAPE EACH USE HAS. Shops and sheds are flat — two floor plates is the
 * whole allowance, for the same reason in both cases: the use has a shape.
 * dev.ts re-exports these; they live here because the residual has to know
 * them or it prices a fringe lot as thirty storeys of shops.
 *
 * Getting this wrong was the first draft's biggest error and it is worth
 * writing down: the residual took the best use over the FULL envelope, so a
 * 15.7-FAR lot was priced as fifteen floor-plates of retail at $865/sf
 * against retail rents. That produced a land price nothing could pay, and
 * measurably: zero jobs pencilled anywhere in the city.
 */
export const RETAIL_FLOORS_MAX = 2;
export const INDUSTRIAL_FLOORS_MAX = 2;

/** The four things anybody would consider building here. */
const RESIDUAL_USES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];
const USE_FLOORS_MAX: Partial<Record<BuiltClass, number>> = {
  retail: RETAIL_FLOORS_MAX,
  industrial: INDUSTRIAL_FLOORS_MAX,
};

/**
 * THE SCHEMES A BUILDER WOULD DRAW HERE, as the desk's own dials: floors and
 * site coverage. The coverage is chosen so the scheme sits inside the envelope
 * the city will permit (`far`), which means the desk — planning against the
 * legal envelope — draws exactly the same building from the same two numbers.
 * Each use at its own coverage limit (`MAX_COVERAGE`: flats 70%, offices 80%,
 * shops and sheds 85%). `developmentProForma` then applies the structure clamp the desk
 * applies, and the scheme reports what it actually drew.
 */
function residualFloorChoices(use: BuiltClass, far: number): { floors: number; coverage: number }[] {
  // THE COVERAGE IS THE USE'S, AND THE DESK'S (MAX_COVERAGE, proforma.ts). The
  // residual held offices and flats to 70% and shops and sheds to 85% while
  // the desk let all four cover 90%, so the desk's land value ran 1.2-1.9x
  // the market's on the same lot. One limit now, read by both.
  const covMax = MAX_COVERAGE[use];
  const envelopeFl = Math.max(1, Math.round(far / covMax));
  // Shops and sheds: every storey up to the use's cap — the one-storey box has
  // no stair to pay for (see the note below), and the two-storey one is drawn
  // even where it cannot fill its plate, because the desk can draw it too.
  const floors = schemeFloorLadder(use, envelopeFl);
  const out: { floors: number; coverage: number }[] = [];
  for (const fl of floors) {
    const usable = Math.min(far, fl * covMax);
    const coverage = usable / fl;
    if (coverage > 0) out.push({ floors: fl, coverage });
  }
  return out;
}

/**
 * THE HEIGHTS A BUILDER CONSIDERS on a lot whose envelope reaches `envelopeFl`
 * storeys — the land residual's ladder, exported so every reader that asks
 * "does anything pencil here" asks it of the same buildings (dev.ts's site
 * sampler did not, and priced only the envelope).
 */
export function schemeFloorLadder(use: BuiltClass, envelopeFl: number): readonly number[] {
  // A pure function of two small numbers, asked for on every lot every month:
  // the ladder is built once per (use, envelope) and shared. Callers only read it.
  // (-0 is a different ladder from 0 and a Map cannot tell them apart.)
  if (Object.is(envelopeFl, -0)) return buildFloorLadder(use, envelopeFl);
  let byFl = LADDERS.get(use);
  if (!byFl) { byFl = new Map(); LADDERS.set(use, byFl); }
  let ladder = byFl.get(envelopeFl);
  if (!ladder) {
    if (byFl.size >= 4096) byFl.clear();
    ladder = buildFloorLadder(use, envelopeFl);
    byFl.set(envelopeFl, ladder);
  }
  return ladder;
}
const LADDERS = new Map<BuiltClass, Map<number, readonly number[]>>();
function buildFloorLadder(use: BuiltClass, envelopeFl: number): readonly number[] {
  const cap = USE_FLOORS_MAX[use];
  return cap !== undefined
    ? Array.from({ length: cap }, (_, i) => i + 1)
    // A builder picks the height that maximises residual, not the zoning
    // maximum. Pricing every office/multifamily lot as a tower made
    // heightPremium sink those uses while the desk (capped at 14, coverage
    // 0.6) said they pencilled — one quantity, two answers. Low-rise (no
    // premium), mid-rise, and the envelope are the three rungs the cost
    // ladder actually has.
    //
    // ...AND THE BOTTOM OF THE LADDER HAS RUNGS OF ITS OWN. A one-storey
    // building carries no stair and no lift; two storeys need stairs and no
    // lift; up to four can still be a walk-up on a small plate (see
    // `verticalCoreSf`). On fringe dirt, where eight storeys of anything cost
    // more than they are worth, one of those is what actually gets built —
    // and the Develop desk could already draw it, so the desk found schemes
    // with a positive residual on lots the land market read as having no
    // builder at all (measured: 21 of 434 vacant 3-5k sf lots, 20 of 287
    // 5-8k, at coverage the residual also uses; tools/smalllot-lines.mjs).
    : [...new Set([1, 2, 4, 8, 14].map((f) => Math.min(f, envelopeFl)).concat(envelopeFl))];
}

/**
 * THE RESIDUAL: WHAT A FOOT OF THIS DIRT IS WORTH TO THE ONLY PERSON WHO CAN
 * USE IT.
 *
 * This is the fix for the fault that paid for the whole $6M-to-$200M run.
 * `landPsfNow` used to be `rec.landPsf` — a static number stamped on the
 * parcel by the city generator — multiplied by indices. It never read what
 * could be BUILT on the lot. The only channel from the envelope to the price
 * was `siteQualityMult`, and measured across 1,421 parcels that channel was
 * broken in three separate ways at once: 29.4% of the city rested on its
 * [0.82, 1.22] clamp, its correlation with buildable FAR was -0.305, and its
 * correlation with demand was -0.283. Both BACKWARDS. `pnpm audit` reports
 * backwards as worse than broken, because a wire that transmits the wrong way
 * is a fake that also lies.
 *
 * The consequence was that land price per buildable square foot FELL across
 * the top demand deciles ($157.89 -> $60.74 -> $88.12) while the residual
 * doubled and doubled again ($110.73 -> $202.89 -> $477.73), and land came to
 * 13.6% of an all-in development budget on the best corners in town against
 * 35-50% in life. Buildings were therefore worth far more than they cost, and
 * the difference was simply handed to whoever broke ground.
 *
 * So: land is valued the way land is actually valued. Take the highest and
 * best use, work out what the finished building is worth, subtract what it
 * costs to build and the margin the trade requires, and what is left is what
 * somebody can pay for the dirt. This is the residual method and it is the
 * primary approach for any site whose value is in its development potential.
 *
 * Everything it needs — rent, occupancy, operating cost, recovery, cap rate,
 * construction cost — is already modelled and none of it reads land value, so
 * there is no circularity. The envelope enters where it belongs: multiplied
 * through the buildable area, which is why a 34-FAR lot is now worth many
 * times a 2-FAR lot beside it instead of slightly less.
 */
/**
 * THE WINNING SCHEME AND THE NUMBER IT PRODUCES, WHICH ARE THE SAME CALCULATION.
 *
 * The parcel card used to work this out again in the UI — its own envelope, its
 * own margin algebra, its own cost path through `planDevelopment` — and got a
 * different answer. Median −$0.08M on the card against $0.46M in the engine for
 * the same lots. CLAUDE.md names that fault directly: the same quantity with two
 * different answers means one of them is fiction and the player is being shown a
 * decision that is not the decision they are taking.
 *
 * Four things differed and every one of them was defensible on its own. The card
 * forced 0.6 site coverage and derived floors from FAR, so it never found the
 * best scheme. It took the margin as `value·(1−m)` where the engine takes
 * `value/(1+m)`. It skipped BUILD_DISCOUNT entirely, so it was pricing a
 * completed building and calling it dirt. And it read spot rent where the engine
 * reads `rentExp`. Agreeing on four numbers by hand is not a fix; there being
 * only one number is.
 *
 * So the residual returns its working, `residualLandPsf` is the same call with
 * the working thrown away, and the card renders what the engine decided. The two
 * cannot drift again because there is no longer a second one to drift.
 */
export type ResidualScheme = {
  /** $/sf of LAND, after the builder's margin and the wait. What the dirt is worth. */
  psf: number;
  use: BuiltClass;
  /** $/sf of BUILDING: what it is worth finished, and what it costs all-in to build. */
  valuePsf: number;
  costPsf: number;
  /** The envelope this use can actually reach here, as FAR, and the floors it implies. */
  usable: number;
  floors: number;
  /** Site coverage — with floors, the desk's two dials; the Develop desk opens on both. */
  coverage: number;
  /**
   * EVERY USE THAT WAS CONSIDERED, AND WHAT IT BID — including the ones that
   * could not cover their own construction, which are reported as a negative
   * bid rather than dropped. A residual that only reports its winner cannot be
   * asked the one question worth asking of it, which is WHO ELSE WAS CLOSE.
   * The first time it was asked, the answer was that industrial was the high
   * bidder for nine lots in ten and office for none of them.
   */
  all: { use: BuiltClass; psf: number; scheme?: UseScheme }[];
  /** When the best scheme is a product type (products.ts): which. The desk and the street build that. */
  product?: ProductKey;
  /**
   * THE SCHEME'S OWN WORKING, so a firm can price the same building on its own
   * numbers (plans.ts buildPlan) without backing it out of the land price:
   * its stabilised income before tax, $/yr; its exit yield (the market's cap
   * with the product's spread and the owner's tax, %) and the tax alone, %;
   * the income given up while it lets, $; the land rate's carry over the
   * schedule, a share; the lot's place in the queue (queueFactor); the months
   * to build; and what keeping it costs beyond the tax (propmarket.ts
   * schemeUpkeep).
   */
  work?: {
    stabNoi: number; exitYieldPct: number; taxPct: number; forgone: number; carry: number; queue: number; months: number;
    upkeep?: Upkeep;
  };
};

export function residualLandPsf(rec: ParcelRecord, econ: Econ, rentMult = 1): number {
  return residualScheme(rec, econ, rentMult)?.psf ?? 0;
}

export function residualScheme(rec: ParcelRecord, econ: Econ, rentMult = 1): ResidualScheme | null {
  return residualCore(rec, econ, rentMult, null).best;
}

/**
 * `residualScheme` on the live market, through the land memo (perf, 2026-12-01):
 * at today's rents the scheme `readLand` already solved for this lot is handed
 * back, and at any other rent the market's shared underwriting and quotes are
 * reused (`LandCtx`). The same numbers as `residualScheme` — the cache carries
 * only work that is a function of the market and the lot, cleared with them.
 * For readers on the live econ only: a hypothetical econ (refreshLandQueue's
 * `bare`) would clear the memo on every call, and stays on `residualScheme`.
 */
export function residualSchemeLive(rec: ParcelRecord, econ: Econ, rentMult = 1): ResidualScheme | null {
  if (!rec.lotArea) return null;
  if (rentMult === 1) {
    const m = landMemoFor(rec, econ);
    if (m.now !== undefined && residualGateHolds(m.nowAt!, econ)) return m.now.best;
    const core = residualCore(rec, econ, 1, LAND_CTX, schemeMemoFor(rec));
    m.now = core; m.nowAt = LAND_GATE!;
    return core.best;
  }
  // a holder's rents: the lot's schemes at today's rents, re-run at those rents (schemeAtRents)
  const m = landMemoFor(rec, econ);
  if (m.now === undefined || !residualGateHolds(m.nowAt!, econ)) {
    m.now = residualCore(rec, econ, 1, LAND_CTX, schemeMemoFor(rec)); m.nowAt = LAND_GATE!;
  }
  return inResidualScope(rec, econ, () => schemeAtRents(rec, econ, m.now!.picks ?? [], rentMult, LAND_CTX));
}

/** The development option on this lot (see `LandOption`); null where nothing can be built. */
export function landOption(rec: ParcelRecord, econ: Econ): LandOption | null {
  return residualCore(rec, econ, 1, null).opt;
}

type ResidualCore = { best: ResidualScheme | null; opt: LandOption | null; picks?: ResidualPick[] };
/** A scheme the residual found best for its use (or a product it priced): the programme a rent sensitivity re-runs. */
type ResidualPick = { use: BuiltClass; product?: ProductKey; o: Omit<DevProFormaOpts, "rentMult" | "uw" | "quote"> };
type DevProFormaOpts = Parameters<typeof developmentProForma>[2];

/**
 * A LOT'S SCHEMES AT OTHER RENTS (perf, 2026-12-01). A land fund pricing a
 * lot on a spread of future rents runs a sensitivity on the programmes the
 * lot supports — each use's best scheme at today's rents and each product it
 * can carry — rather than a fresh density study at every rent: the building
 * is fixed by the site and the zoning, the rent is the variable [S: Argus /
 * pro forma sensitivity tables hold the programme and flex the rent]. The
 * same pro forma and the same algebra as residualCoreOf.
 */
function schemeAtRents(rec: ParcelRecord, econ: Econ, picks: ResidualPick[], rentMult: number, ctx: LandCtx | null): ResidualScheme | null {
  const uw = ctx ? ctxUnderwriting(ctx, econ, rentMult) : underwritingEcon(econ, rentMult);
  const quote = ctx
    ? (mix: UseMix) => ctxQuote(ctx, econ, mix)
    : (mix: UseMix, preReserve: number) => marketConstructionQuote(econ, mix, preReserve);
  let best: ResidualScheme | null = null;
  for (const p of picks) {
    const pf = developmentProForma(rec, econ, { ...p.o, rentMult, uw, quote } as DevProFormaOpts);
    if (!pf || !(pf.exitYieldPct > 0)) continue;
    const value = pf.stabNoi / (pf.exitYieldPct / 100);
    const nowTotal = (value / (1 + DEV_MARGIN) - pf.nonLandBasis - pf.leaseUpForgone) / (1 + pf.landCarryRate);
    const landTotal = nowTotal > 0 ? nowTotal * queueFactor(econ, p.use, nowTotal / rec.lotArea) : nowTotal;
    const psf = landTotal / rec.lotArea;
    if (!(landTotal > 0)) continue;
    if (!best || psf > best.psf) {
      best = {
        psf, use: p.use, ...(p.product ? { product: p.product } : {}),
        valuePsf: value / pf.gsf, costPsf: pf.nonLandBasis / pf.gsf,
        usable: pf.gsf / rec.lotArea, floors: pf.floors, coverage: pf.coverage, all: [],
        work: workOf(pf, landTotal / nowTotal),
      };
    }
  }
  return best;
}

/**
 * EACH USE'S OWN BEST SCHEME ON THE LOT, KEPT BESIDE ITS BID (step 7 PR 7.08):
 * the same working as the winner's (`work`), with its building, so a firm
 * whose box is not the market's winning use can price the scheme it would
 * build (plans.ts devScheme) instead of only the winner. Carried in the land
 * memo; it changes no number the residual reports. The upkeep is read by the
 * firm that asks (propmarket.ts schemeUpkeep on `built`).
 */
export type UseScheme = {
  costPsf: number; usable: number; floors: number; coverage: number;
  work: NonNullable<ResidualScheme["work"]>;
  built: ParcelRecord;
  product?: ProductKey;
};
function useSchemeOf(pf: NonNullable<ReturnType<typeof developmentProForma>>, rec: ParcelRecord, queue: number): UseScheme {
  return {
    costPsf: pf.nonLandBasis / pf.gsf, usable: pf.gsf / rec.lotArea, floors: pf.floors, coverage: pf.coverage,
    work: workOf(pf, queue), built: pf.asBuilt,
  };
}

/** A scheme's working (ResidualScheme.work), its upkeep read once it has won. */
function workOf(pf: NonNullable<ReturnType<typeof developmentProForma>>, queue: number): NonNullable<ResidualScheme["work"]> {
  return {
    stabNoi: pf.stabNoi, exitYieldPct: pf.exitYieldPct, taxPct: pf.exitYieldPct - pf.exitCap,
    forgone: pf.leaseUpForgone, carry: pf.landCarryRate, queue, months: pf.months,
  };
}

/**
 * `ctx` is landPsfNow's per-market cache; null everywhere else. Same numbers.
 * One pass over the schemes gives both today's residual (`best`, the winner
 * among schemes that pay for their own dirt) and the development option
 * (`opt`, the best option over EVERY scheme: one that cannot pay today
 * still carries the right to wait for the day it can).
 */
function residualCore(rec: ParcelRecord, econ: Econ, rentMult: number, ctx: LandCtx | null, schemes?: SchemeMemoEntry): ResidualCore {
  return inResidualScope(rec, econ, () => residualCoreOf(rec, econ, rentMult, ctx, schemes));
}
function residualCoreOf(rec: ParcelRecord, econ: Econ, rentMult: number, ctx: LandCtx | null, schemesIn?: SchemeMemoEntry): ResidualCore {
  const none: ResidualCore = { best: null, opt: null };
  if (!rec.lotArea) return none;
  // THE PRO FORMAS' LINES FROM RUST, when the switch is on (RUST_PORT_PLAN.md
  // phase 1): every scheme below is tried there, and here a pro forma is run
  // in full only for the few whose building is kept (RsProForma)
  const rs = rentMult === 1 && ctx && engineSwitch.landSchemes ? engineSwitch.landSchemes(rec, econ, ctx) : undefined;
  let rsAt = rs ? 1 : -1;
  // the lot's pro formas, reused across the land queue's moves (SCHEME_MEMO):
  // only for the lot's own record at today's rents, as the land memo is
  const schemes = rentMult === 1 && !rs ? schemesIn : undefined;
  let pfAt = 0;
  // The envelope you can actually reach, not the one the zoning text allows.
  // This is what siteQualityMult was reaching for and could not express as a
  // price multiplier: a narrow lot that cannot fit an efficient floor plate
  // builds less, and building less is exactly how that fact should reach the
  // price. Folding three such lots into one site raises the realisation for
  // all three, which is the entire economics of assemblage.
  // THE ENVELOPE THE CITY WILL PERMIT, NOT THE ONE THE ZONING TEXT ALLOWS.
  //
  // `envelopeRealisation` is PHYSICAL — can this plate carry that FAR. It is
  // not the whole story, because the city also has a behavioural cornice:
  // `cityInfillCap` (dev.ts) is what a shovel actually gets, and on this
  // city's best corners it runs 5-8 floors against a legal 17-56. Pricing dirt
  // on the legal envelope therefore sold a building nobody would be permitted
  // to build — measured at year 15 on the prime office lot, land at $9,624 per
  // square foot of LAND, struck on a 14-floor scheme where the envelope
  // allowed six, giving 5.29% yield on cost against a 6.68% hurdle while yield
  // on cost EX LAND was 15.0%. The building was never the problem.
  //
  // `econ.infillShare` is the median buildable-over-legal ratio, published
  // once a year by the same sampler that already walks these lots (dev.ts).
  // This function is handed only (rec, econ) and cannot call cityInfillCap
  // itself, which is why the share travels on econ rather than being computed
  // here. Absent on old saves and read as 1, which is the old behaviour.
  //
  // ...AND THE HEIGHT IS THIS LOT'S, NOT THE TOWN'S MEDIAN. A single median
  // share applied to every lot priced dirt for more floors than the city's
  // own height rule allows on lots whose comp set is short (measured, seeds
  // 9001/9005 at years 10 and 18: 2-13% of builder-priced vacant lots, whose
  // residual scheme then planned at hurdle 0.93-0.99 at the floors the shovel
  // actually gets — land priced for a building nobody could put up), and for
  // fewer where the comp set is tall. A record resolved against a state
  // carries its block's cornice datum and the town's maturity, and each use's
  // envelope is capped at `heightCapFloors` on exactly those — the rule
  // `cityInfillCap` applies to every autonomous start. `infillShare` survives
  // only for a record nobody resolved (no state to read the skyline from).
  const legalFar = farMaxFor(rec) * envelopeRealisation(rec);
  const known = rec.cornice !== undefined && rec.maturity !== undefined;
  const far = known ? legalFar : legalFar * clamp(econ.infillShare ?? 1, 0.15, 1);
  if (!(far > 0)) return none;

  let best: ResidualScheme | null = null;
  let bestBuilt: ParcelRecord | null = null;
  let opt: LandOption | null = null;
  // r is the RISK-FREE rate, not a developer's hurdle: the option is priced
  // risk-neutrally (McDonald & Siegel 1986), and the risk lives in sigma.
  // Struck at a 12% hurdle the trigger sat at V ~ 2K and almost no lot was
  // ever ripe; at the long rate it lands near 1.3K, where Quigg (1993) found it.
  const r = Math.max(0.005, (econ.indexRate ?? 5.4) / 100);
  const tau = idleLandCarryRate(econ);
  // THE LOT ALREADY EARNS SOMETHING WHILE IT WAITS (a car park), and building
  // ends that: the income given up is a cost of building like the
  // construction, so it sits in K (Capozza & Helsley 1989: urban land is the
  // capitalised interim rent plus the option to convert; conversion costs
  // the structure AND the interim rent forgone). A residual that cannot beat
  // the car park is not a reason to build, and the trigger says so.
  const interimPsf = interimValuePsf(rec, econ);
  const consider = (use: BuiltClass, value: number, nonLand: number, carry: number, exitYieldPct: number): void => {
    const v = value / (1 + DEV_MARGIN) / (1 + carry) / rec.lotArea;
    const k = nonLand / (1 + carry) / rec.lotArea + interimPsf;
    const sigma = econ.landSigma?.[use] ?? 0;
    const delta = exitYieldPct / 100;
    const beta = optionBeta(sigma, r, delta, tau);
    const o = optionValue(v, k, beta);
    if (!(o.f > 0)) return;
    const psf = o.f * queueFactor(econ, use, o.f);
    if (!opt || psf > opt.psf) {
      opt = { psf, intrinsicPsf: v - k, v, k, vStar: o.vStar, beta, sigma, delta, exercise: o.exercise, use, interimPsf };
    }
  };
  const all: ResidualScheme["all"] = [];
  const picks: ResidualPick[] = [];
  let uwLazy: Econ | undefined;
  const uwOf = (): Econ => (uwLazy ??= ctx ? ctxUnderwriting(ctx, econ, rentMult) : underwritingEcon(econ, rentMult));
  const quote = ctx
    ? (mix: UseMix) => ctxQuote(ctx, econ, mix)
    : (mix: UseMix, preReserve: number) => marketConstructionQuote(econ, mix, preReserve);
  // One pro forma, from the lot's scheme memo when it holds this very scheme (same use,
  // height, coverage, envelope and product), else run and kept. Same calls, same order.
  const proForma = (use: BuiltClass, floors: number, coverage: number, envelopeFar: number, product: string | undefined, costMult: number, run: (uw: Econ) => ReturnType<typeof developmentProForma>): ReturnType<typeof developmentProForma> => {
    if (rs && rsAt >= 0) {
      const j = rsAt;
      const pi = product === undefined ? -1 : PRODUCT_KEYS.indexOf(product.split("|")[0] as ProductKey);
      if (j + RS_SCHEME_STRIDE <= rs.length && rs[j] === RESIDUAL_USES.indexOf(use) && Object.is(rs[j + 1], floors)
        && Object.is(rs[j + 2], coverage) && rs[j + 3] === pi) {
        rsAt += RS_SCHEME_STRIDE;
        const pf = rs[j + 4] === 1 ? new RsProForma(rs, j + 5, () => run(uwOf())) as unknown as ReturnType<typeof developmentProForma> : null;
        if (memoCheck.on) rsProFormaCheck(rec, pf, run(uwOf()));
        landSchemeStats.rs++;
        return pf;
      }
      // Rust tried another scheme here: the rest of this lot is run here
      rsAt = -1;
      landSchemeStats.miss++;
    }
    if (!schemes) return run(uwOf());
    const i = pfAt++;
    const hit = schemes.pfs[i];
    if (hit && hit.use === use && Object.is(hit.floors, floors) && Object.is(hit.coverage, coverage) && Object.is(hit.far, envelopeFar) && hit.product === product && Object.is(hit.costMult, costMult)) {
      if (!hit.pf || hit.on === rec) return hit.pf;
      const again = restampPf(hit.pf, hit.on, rec);
      if (again) { if (again !== hit.pf) { hit.pf = again; hit.on = rec; } return again; }
    }
    const pf = run(uwOf());
    schemes.pfs[i] = { use, floors, coverage, far: envelopeFar, product, costMult, pf, on: rec };
    return pf;
  };
  for (const use of RESIDUAL_USES) {
    if (!zonePermits(rec.zoneDist, use, rec.demandScore, econ)) continue;
    const farUse = known
      ? Math.min(far, heightCapFloors(rec.cornice!, rec.maturity!, econ, rec, use) * MAX_COVERAGE[use])
      : far;
    const choices = residualFloorChoices(use, farUse);
    if (!choices.length) continue;
    // the site's cost for this use, the same for every height: asked once, not once a scheme
    const custom = { costMult: recCostMult(rec, use) };

    let bestForUse = -Infinity;
    let pickForUse: ResidualPick | null = null;
    let schemeForUse: UseScheme | undefined;
    for (const { floors, coverage } of choices) {
      // THE DESK'S OWN PRO FORMA, SOLVED FOR THE DIRT.
      //
      // This used to be a second pro forma written out by hand — its own
      // occupancy, its own rent, its own lease-up, its own interest, its own
      // wait — and it disagreed with the desk by -30% to +45% on the same lot
      // and the same scheme (see proforma.ts for the term-by-term account).
      // Now it is `developmentProForma`, the function `planDevelopment` calls,
      // with the two inputs only the desk knows filled the way the market
      // fills them: the construction loan comes from the volume desk on
      // market terms, and the lot is priced as if vacant (demolition is the
      // seller's problem in an appraisal, and a vacant lot has none).
      //
      // Stabilised NOI and the tax-loaded exit yield are the street's own
      // (`noiYr`, `capRateFor` + `taxBorneShare`), read at the underwritten
      // market (`rentExp`, and the market's cap — see underwritingEcon). What is left is
      // the algebra of the hurdle, run backwards:
      //
      //   the desk clears exactly when  NOI / basis = exitYield × (1 + margin)
      //   with                          basis = build + reserves + points + land × (1 + carry)
      //   so the dirt can cost          land = (value / (1 + margin) − build − reserves − points) / (1 + carry)
      //
      // which is the residual method with the margin taken on value and the
      // wait charged at the land rate for the scheme's own schedule.
      // THE SITE'S OWN COST IS IN ITS PRICE (2026-11-19). The desk books a
      // job at its site's cost (`siteCostMult`) and this priced the dirt at
      // the town's median: a lot that is a quarter cheaper to build on sold
      // for what an ordinary one does, and its buyer kept the difference.
      // Measured, seed 12007: every one of the five vacant lots that cleared
      // office at the opening drew a cost 12-25% under the median, the desk
      // could pay $77-161/sf for the dirt where this bid $13-47, and the
      // town's builders found those lots one after another — office starts
      // ran on into 20-25% vacancy, a quarter more office in five years.
      // A site's advantages are capitalised into what it sells for (Ricardo):
      // the same cost on both sides of the trade.
      // ...THE GROUND'S ADVANTAGES, NOT THE BUILDER'S (2026-12-11): the price
      // carries the lot's ground (`siteGroundMult`, its distance from the water); the crews
      // and the season are the builder's and stay on the job (see siteCostMult).
      const pf = proForma(use, floors, coverage, farUse, undefined, custom.costMult, (uw) => developmentProForma(rec, econ, {
        use, floors, coverage, contract: "gmp", spec: 0.5, lean: true,
        envelopeFar: farUse, asIfVacant: true, rentMult, uw,
        quote, custom, leadM: PLAN_LEAD_M[use],
      }));
      if (!pf || !(pf.exitYieldPct > 0)) continue;
      const value = pf.stabNoi / (pf.exitYieldPct / 100);
      // (the income the lease-up gives up is a cost of the scheme the land is priced on: proforma.ts leaseUpForgone)
      const nowTotal = (value / (1 + DEV_MARGIN) - pf.nonLandBasis - pf.leaseUpForgone) / (1 + pf.landCarryRate);
      consider(use, value, pf.nonLandBasis + pf.leaseUpForgone, pf.landCarryRate, pf.exitYieldPct);
      // ...AND THE LOT WAITS ITS TURN. See `queueFactor`.
      const landTotal = nowTotal > 0 ? nowTotal * queueFactor(econ, use, nowTotal / rec.lotArea) : nowTotal;
      const psf = landTotal / rec.lotArea;
      if (psf > bestForUse) {
        bestForUse = psf;
        pickForUse = { use, o: { use, floors, coverage, contract: "gmp", spec: 0.5, lean: true, envelopeFar: farUse, asIfVacant: true, custom, leadM: PLAN_LEAD_M[use] } };
        schemeForUse = nowTotal > 0 ? useSchemeOf(pf, rec, landTotal / nowTotal) : undefined;
      }
      if (!(landTotal > 0)) continue;
      if (!best || psf > best.psf) {
        best = {
          psf, use,
          valuePsf: value / pf.gsf,
          costPsf: pf.nonLandBasis / pf.gsf,
          usable: pf.gsf / rec.lotArea,
          floors: pf.floors,
          coverage: pf.coverage,
          all,
          work: workOf(pf, landTotal / nowTotal),
        };
        bestBuilt = pf.asBuilt;
      }
    }
    all.push({ use, psf: Number.isFinite(bestForUse) ? bestForUse : 0, ...(schemeForUse ? { scheme: schemeForUse } : {}) });
    if (pickForUse) picks.push(pickForUse);
  }
  // AND THE PRODUCTS A BIG LOT CAN CARRY (products.ts). Off a downtown street
  // a shop or a shed is a pad, a centre, a flex building or a box, each on its
  // own site plan; pricing a ten-acre lot as an 85%-coverage shed priced
  // ground its car park and truck court would never let it build on. The same
  // pro forma, the same algebra, the product's own building. Only lots big
  // enough for the smallest of them (a pad's half-acre outparcel) ask.
  if (rec.lotArea >= PRODUCT_LOT_MIN_SF) {
    for (const key of PRODUCT_KEYS) {
      const p = PRODUCT_TYPES[key];
      // the grocer's own store is underwritten on its sales, which no lot here knows
      if (key === "grocery") continue;
      if (!zonePermits(rec.zoneDist, p.use, rec.demandScore, econ)) continue;
      if (!layoutProduct(p, rec.lotArea)) continue;
      const draw = p.tradeRadiusM && p.anchors.length ? rec.tradeDraw?.[p.tradeRadiusM] : undefined;
      const pcm = recCostMult(rec, p.use);
      const pf = proForma(p.use, 1, 1, far, draw !== undefined ? `${key}|${draw}` : key, pcm, (uw) => developmentProForma(rec, econ, {
        use: p.use, floors: 1, coverage: 1, contract: "gmp", spec: 0.5, lean: true,
        envelopeFar: far, asIfVacant: true, rentMult, uw, quote, leadM: PLAN_LEAD_M[p.use],
        custom: { product: { key, ...(draw !== undefined ? { draw } : {}) }, costMult: pcm },
      }));
      if (!pf || !(pf.exitYieldPct > 0)) continue;
      picks.push({ use: p.use, product: key, o: {
        use: p.use, floors: 1, coverage: 1, contract: "gmp", spec: 0.5, lean: true,
        envelopeFar: far, asIfVacant: true, leadM: PLAN_LEAD_M[p.use],
        custom: { product: { key, ...(draw !== undefined ? { draw } : {}) }, costMult: recCostMult(rec, p.use) },
      } });
      const value = pf.stabNoi / (pf.exitYieldPct / 100);
      const nowTotal = (value / (1 + DEV_MARGIN) - pf.nonLandBasis - pf.leaseUpForgone) / (1 + pf.landCarryRate);
      consider(p.use, value, pf.nonLandBasis + pf.leaseUpForgone, pf.landCarryRate, pf.exitYieldPct);
      const landTotal = nowTotal > 0 ? nowTotal * queueFactor(econ, p.use, nowTotal / rec.lotArea) : nowTotal;
      const psf = landTotal / rec.lotArea;
      const row = all.find((x) => x.use === p.use);
      if (row && psf > row.psf) { row.psf = psf; row.scheme = nowTotal > 0 ? { ...useSchemeOf(pf, rec, landTotal / nowTotal), product: key } : undefined; }
      if (!(landTotal > 0)) continue;
      if (!best || psf > best.psf) {
        best = {
          psf, use: p.use, product: key,
          valuePsf: value / pf.gsf, costPsf: pf.nonLandBasis / pf.gsf,
          usable: pf.gsf / rec.lotArea, floors: 1, coverage: pf.coverage, all,
          work: workOf(pf, landTotal / nowTotal),
        };
        bestBuilt = pf.asBuilt;
      }
    }
  }
  const b = best as ResidualScheme | null;
  const built = bestBuilt as ParcelRecord | null;
  if (b?.work && built) b.work.upkeep = schemeUpkeep(econ, built, b.work.stabNoi, econ.m ?? 0);
  return { best: b && { ...b, all }, opt, picks };
}
/** Numbers a scheme in what Rust hands back [D: engine-rs/src/land/mod.rs SCHEME_STRIDE, a layout, not an economic number]. */
const RS_SCHEME_STRIDE = 10;
/** Schemes whose pro forma lines came from Rust, and lots where Rust tried another scheme (each a parity fault). */
export const landSchemeStats = { rs: 0, miss: 0 };
type FullProForma = NonNullable<ReturnType<typeof developmentProForma>>;
/**
 * A PRO FORMA WHOSE LINES CAME FROM RUST: the five the residual reads for
 * every scheme, and the rest (the building, its schedule) from the same pro
 * forma run here the first time one is read, only for the schemes it keeps.
 */
class RsProForma {
  private whole: FullProForma | null = null;
  constructor(private readonly d: Float64Array, private readonly at: number, private readonly run: () => ReturnType<typeof developmentProForma>) {}
  private full(): FullProForma {
    if (!this.whole) {
      const pf = this.run();
      if (!pf) throw new Error("RsProForma: Rust found a pro forma where TypeScript has none");
      this.whole = pf;
    }
    return this.whole;
  }
  get stabNoi(): number { return this.d[this.at]; }
  get exitYieldPct(): number { return this.d[this.at + 1]; }
  get nonLandBasis(): number { return this.d[this.at + 2]; }
  get leaseUpForgone(): number { return this.d[this.at + 3]; }
  get landCarryRate(): number { return this.d[this.at + 4]; }
  get gsf(): number { return this.full().gsf; }
  get floors(): number { return this.full().floors; }
  get coverage(): number { return this.full().coverage; }
  get exitCap(): number { return this.full().exitCap; }
  get months(): number { return this.full().months; }
  get asBuilt(): ParcelRecord { return this.full().asBuilt; }
}
/** MEMO_CHECK: Rust's pro forma lines against the same pro forma run here. */
function rsProFormaCheck(rec: ParcelRecord, got: ReturnType<typeof developmentProForma>, own: ReturnType<typeof developmentProForma>): void {
  const same = (!got && !own) || (!!got && !!own && Object.is(got.stabNoi, own.stabNoi) && Object.is(got.exitYieldPct, own.exitYieldPct)
    && Object.is(got.nonLandBasis, own.nonLandBasis) && Object.is(got.leaseUpForgone, own.leaseUpForgone) && Object.is(got.landCarryRate, own.landCarryRate));
  if (!same) throw new Error(`MEMO_CHECK land scheme ${rec.bbl}: ${got ? got.stabNoi : null} from Rust, ${own ? own.stabNoi : null} here`);
}

/** The smallest site any product comes on: a pad's half-acre outparcel, less the 20% layoutProduct allows. */
const PRODUCT_LOT_MIN_SF = 0.5 * 43_560 * 0.8;

/**
 * A RESIDUAL IS WORTH WHAT IT IS WORTH ON THE DAY IT CAN BE BUILT (2026-10-11).
 *
 * The residual above prices a lot as if its building could be delivered and
 * let tomorrow. Every lot in town was priced that way at once. Measured at an
 * office peak (map 2954813494, years 69-71): the residual made office the
 * highest use of 447-467 STANDING lots — a 55M sf queue in a town whose whole
 * office stock is about 5M sf and which absorbs 48-63k sf of office a year.
 * A thousand years of demand, every lot of it priced as if it alone got the
 * tower; 266 of 423 apartment buildings were marked at that phantom dirt
 * rather than at their income, and when the peak cap and rent turned, the
 * dirt — and the appraisal sitting on it — fell 80-90% while NOI barely moved.
 *
 * Highest and best use has a test for exactly this: a use must be FINANCIALLY
 * FEASIBLE, and feasibility includes market demand to absorb it (Appraisal
 * Institute, The Appraisal of Real Estate, ch. 16). The real-options
 * literature says how to price the wait: land is the present value of the
 * residual at the date it is built (Titman 1985; Capozza & Helsley 1990).
 * Here the date is set by the queue. Sites are taken best first, so a lot
 * waits behind the floor area of every site whose residual beats its own,
 * served at the rate the town actually takes up space of that class — net
 * absorption plus the stock it loses to demolition, both measured off the
 * last five years of the tape. The wait is discounted at the class's
 * market cap (`capRate`), the same yield the residual's own exit is struck
 * at: the residual grows with the asset, so it discounts like one.
 *
 * The best site in town waits for nothing and keeps its whole residual. The
 * four-hundredth office site in a 50k sf/yr office market is worth nothing AS
 * an office site, and prices at the use it can actually get built — which is
 * what the auction in `readLand` then does, use by use. No floor, no cap: a
 * market that is absorbing fast shortens the wait and the full residual comes
 * back on its own.
 */
export function queueFactor(econ: Econ, use: BuiltClass, psf: number): number {
  // The queue is re-measured every month (refreshLandQueue), so there is no
  // older measurement to glide in from. A save from before that carries
  // landQueuePrev / landQueueW; both are cleared at its next month.
  return queueFactorOf(econ.landQueue?.[use], psf);
}

function queueFactorOf(q: NonNullable<Econ["landQueue"]>[BuiltClass] | undefined, psf: number): number {
  if (!q || !(psf > 0) || !q.psf.length) return 1;
  // THE QUEUE IS A SAMPLE, READ AS A CURVE (2026-11-17). refreshLandQueue
  // measures it on a sample of lots and each sampled site stands for `step`
  // lots' floor area — in a City, eleven to thirteen office sites carrying up
  // to 480k sf each, five years of the town's office take-up. Read as a
  // staircase, a lot whose residual edged past one sampled site jumped five
  // years up the queue, and its land price doubled in a month and fell back
  // the next with rents, caps and costs unchanged (seed 20261, a 9,598 sf
  // warehouse: land $199 -> $397 -> $269 /sf of lot in months 137-139, and the
  // building's mark with it). A sampled site is evidence of floor area spread
  // around its residual, not an atom at it, so the wait is read off the line
  // between neighbouring samples (and, below the last, down to a residual of
  // nothing behind the whole queue). Same samples, same total, same best and
  // worst place in line; only the steps between them are gone.
  const n = q.psf.length;
  let ahead: number;
  if (psf >= q.psf[0]) ahead = q.ahead[0];
  else {
    let i = 1;
    while (i < n && psf < q.psf[i]) i++;
    if (i < n) {
      // between sample i (cheaper) and i-1 (dearer): ahead runs from ahead[i]
      // at psf[i] to ahead[i-1] at psf[i-1]
      const hi = q.psf[i - 1], lo = q.psf[i];
      const t = hi > lo ? (hi - psf) / (hi - lo) : 1;
      ahead = q.ahead[i - 1] + (q.ahead[i] - q.ahead[i - 1]) * t;
    } else {
      // under the cheapest sample: its floor area spread down to a residual of nothing
      const last = q.psf[n - 1];
      const t = last > 0 ? Math.min(1, (last - psf) / last) : 1;
      ahead = q.ahead[n - 1] + (q.total - q.ahead[n - 1]) * t;
    }
  }
  if (!(ahead > 0)) return 1;
  if (!(q.absYr > 0)) return 0;
  return Math.pow(1 + Math.max(0.01, q.r), -ahead / q.absYr);
}

/** The economic life of a commercial building, years: 50-60 in US appraisal practice (BOMA; IRS depreciation is 39) [S~]. */
const ECONOMIC_LIFE_YR = 55;

/** Lots sampled per refresh — the queue is a distribution, and a Great City has ~6,000 lots. [K: a sample size for speed, not an economic quantity] */
const LAND_QUEUE_SAMPLE = 400;

/**
 * MEASURE THE QUEUE, every month. The residuals are struck WITHOUT the queue
 * (it is what the market would build if it could), on a deterministic sample
 * of lots scaled to the town. A standing building joins only where its dirt
 * beats the building on it — that is the stock the wrecking ball is pointed
 * at — and only for the floor area its scheme would ADD in that use.
 */
export function refreshLandQueue(s: GameState, parcels: Record<string, ParcelRecord>, bbls: string[]): void {
  const e = s.econ;
  // OWNERS LEARN THE LAND MARKET SLOWLY — see `ownerAskPsf`. Monthly, toward
  // the level the panel last measured.
  if (e.landMkt !== undefined) {
    e.landBelief = (e.landBelief ?? e.landMkt) + BELIEF_MONTHLY * (e.landMkt - (e.landBelief ?? e.landMkt));
  }
  const h = e.history ?? [];
  const L = Math.min(60, h.length - 1);
  if (L < 12) return;
  // THE QUEUE IS MEASURED EVERY MONTH, RANKING AND ALL (2026-11-17). The
  // take-up was read monthly but the ranking once a year, and a lot's place in
  // line was found by setting ITS residual this month against the dollar
  // residuals the panel's sites had LAST JANUARY. Residuals are a thin slice of
  // a building's value (value / (1 + margin) - cost), so a 10% move in rents or
  // cap rates moves every residual in town by half: between measurements every
  // lot slid years up or down a queue that had not changed order, and slid back
  // when January re-ranked it. Measured on seed 31337, years 15-35: builders'
  // value/cost held at 1.34-1.67 while the median vacant lot's best builder bid
  // per unit of its texture went 9.7, 1.6, 6.7, 7.2, 2.1, 8.3, 15.8 in
  // successive Julys. A site's place in line is its rank among the others, and
  // a market move that lifts them all together leaves it where it was; the
  // panel is re-struck every month so the lot is always ranked against the
  // same month's residuals (~0.2 s a month on a City's 400-lot panel).
  const absYrOf = (use: BuiltClass): number => {
    const now = h[h.length - 1], then = h[h.length - 1 - L];
    let netAbs = 0, comp = 0;
    for (let i = h.length - L; i < h.length; i++) { netAbs += h[i].abs?.[use] ?? 0; comp += h[i].comp?.[use] ?? 0; }
    const lost = comp - ((now.stock?.[use] ?? 0) - (then.stock?.[use] ?? 0));
    // THE STOCK THAT MUST BE REPLACED IS AT LEAST THE STOCK WEARING OUT
    // (2026-11-20). A town whose tape shows no net take-up and no demolitions
    // read a take-up of zero, and `queueFactor` then priced every site behind
    // the first at nothing — a young or stalled town's whole land market sat
    // on the old stamped floor. But a town with flat demand still needs new
    // floors: its buildings age out, and the tenants of the worn stock move to
    // new space whether or not the wrecking ball has caught up with the old.
    // That flow is the occupied stock over the economic life of a commercial
    // building, 55 years (US practice runs 50-60: appraisers and BOMA; the
    // same life dev.ts's teardown note uses) [S~]. It stands in for `lost`
    // only where demolitions have run slower than wear; the larger is what
    // the town replaces.
    const wear = ((now.occupied?.[use] ?? e.occupied?.[use] ?? 0) / ECONOMIC_LIFE_YR) * L / 12;
    return (Math.max(0, netAbs) + Math.max(0, lost, wear)) * 12 / L;
  };
  const rOf = (use: BuiltClass): number => e.capRate[use] / 100;
  // the yearly measurement's glide (landQueuePrev / landQueueW) has nothing to glide between now
  e.landQueuePrev = undefined; e.landQueueW = undefined;
  const bare = { ...e, landQueue: undefined, landQueuePrev: undefined } as Econ;
  const n = bbls.length;
  const take = Math.min(n, LAND_QUEUE_SAMPLE);
  const step = n / take;
  // A FIXED PANEL, the same lots every year (2026-10-12). The offset used to
  // move with the month, so each refresh surveyed a different 400 lots, and
  // at the top of the market — where one sampled lot stands for `step` real
  // ones — the queue ahead of a prime site was mostly which lots happened to
  // be drawn. Measured on a developer's 100-year run: one prime lot's land
  // value went $93M, $42M, $109M, $136M, $21M on five consecutive January
  // refreshes with rents and rates moving smoothly. A survey that changes its
  // sample every wave reports its sampling error as a market; a panel moves
  // only when the lots in it do. Deterministic per city, and never the RNG.
  const off = ((s.seed ^ 0x9e3779b1) >>> 0) % Math.max(1, Math.floor(step));
  const rows: Record<BuiltClass, { psf: number; sf: number }[]> = { office: [], retail: [], multifamily: [], industrial: [] };
  let mktSum = 0, mktN = 0;
  for (let j = 0; j < take; j++) {
    const bbl = bbls[Math.min(n - 1, Math.floor(j * step) + off)];
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || !(rec.lotArea > 0)) continue;
    { const p = landPsfNow(rec, e); if (p > 0) { mktSum += Math.log(p); mktN++; } }
    // (bare is the live market less its queue, which no pro forma reads: the lot's pro formas just run for landPsfNow serve it)
    landMemoFor(rec, e);
    const sch = rec.lotArea ? residualCore(rec, bare, 1, null, schemeMemoFor(rec)).best : null;
    if (!sch || !(sch.psf > 0)) continue;
    let sf = sch.usable * rec.lotArea;
    if (rec.class !== "land" && rec.bldgArea > 0) {
      const asIs = incomeValueAsIs(rec, bare, streetCondition(s, rec), streetCondIdxAt(s, rec));
      if (sch.psf * rec.lotArea <= asIs) continue;
      if (rec.class === sch.use) sf -= rec.bldgArea;
    }
    if (sf > 0) rows[sch.use].push({ psf: sch.psf, sf: sf * step });
  }
  const q: NonNullable<Econ["landQueue"]> = {};
  for (const use of BUILT_CLASSES) {
    const absYr = absYrOf(use);
    const xs = rows[use].sort((a, b) => b.psf - a.psf);
    const psf: number[] = [], ahead: number[] = [];
    let cum = 0;
    const every = Math.max(1, Math.ceil(xs.length / 48));
    xs.forEach((x, i) => { if (i % every === 0) { psf.push(+x.psf.toFixed(2)); ahead.push(Math.round(cum)); } cum += x.sf; });
    q[use] = { psf, ahead, total: Math.round(cum), absYr: Math.round(absYr), r: rOf(use) };
  }
  e.landQueue = q;
  // THE LAND MARKET'S LEVEL IS AN INDEX OF THE TYPICAL LOT, NOT THE MEAN DOLLAR (2026-11-07): the geometric
  // mean of the panel's prices (a Jevons index; land indices are log-hedonic: Nichols, Oliner & Mulhall 2013).
  // The arithmetic mean of $/sf was the few prime lots whose residuals swing hardest — real land read 107, 41,
  // 53, 21 over nine years of flat property values on seed 11 — and every owner's ask scales by belief over it.
  if (mktN > 0) {
    e.landMkt = Math.exp(mktSum / mktN);
    if (e.landBelief === undefined) e.landBelief = e.landMkt;
  }
}

/**
 * WHAT THE OWNER OF A VACANT LOT WILL TAKE FOR IT (2026-10-11).
 *
 * The engine priced every lot at one number — the model's own residual and
 * comparable-sales read — and every owner knew it exactly. Land is the least
 * comparable asset there is: it trades rarely, every lot is different, and the
 * owner holds old comps while the buyer holds a pro forma, a zoning read and
 * a market view. So asks scatter widely around value (Haughwout, Orr &
 * Bedoll 2008, on New York land prices), buyers and sellers carry different
 * information (Garmaise & Moskowitz 2004), and sellers anchor on what they
 * believe the market was rather than what it is (Genesove & Mayer 2001).
 *
 * Two parts, both the OWNER's, neither touching the appraisal:
 *
 *   - BELIEF. Owners learn the land market at appraisal-smoothing speed —
 *     about 40% of the gap a year, the smoothing parameter measured in
 *     appraisal-based property indices (Geltner 1993). So in a boom they ask
 *     under the market and developers find bargains; in a bust they ask over
 *     it, hold out, and land stops trading rather than printing at cents.
 *   - ERROR. A lasting per-lot miss, log-normal with a 15% spread — the upper
 *     end of measured appraisal error on income property (Webb 1994; Cole,
 *     Guilkey & Miles 1986), which land, the hardest asset to comp, does not
 *     undercut. A shape parameter taken from that range, not fitted here.
 *
 * A developer compares what the lot is worth to IT against what the owner
 * asks, buys where the owner underprices, and leaves the overpriced lots
 * sitting — which is where development profit actually comes from.
 */
const BELIEF_MONTHLY = 1 - Math.pow(0.6, 1 / 12);
export const OWNER_ERR_SIGMA = 0.15;
function ownerErr(bbl: string): number {
  return hashNormal(bbl);
}
/**
 * WHAT IT COSTS TO BUILD ON THIS SITE, against the town's cost index
 * (2026-11-19; moved from dev.ts `projectCostMult`, which now reads it).
 * Comparable buildings of one type in one city spread about +/-15% around the
 * median between the quartiles (RSMeans square-foot costs, 25th/75th
 * percentile), a log spread near 0.2, some of it specification the engine
 * models separately — so each job draws its own hard cost, lognormal with
 * sigma 0.15 in all [S~: shape set from that spread]. The job is booked at it.
 *
 * TWO PARTS, AND ONLY ONE OF THEM IS THE LAND'S (2026-12-11). The spread is
 * the site's and its builder's, and they are not the same kind of thing:
 *
 *   - THE GROUND (`siteGroundMult`): what is under the lot. It is the lot's
 *     and nobody else's, it never turns over, and it is capitalised into what
 *     the dirt sells for (Ricardo) — the 2026-11-19 finding stands for it: a
 *     lot that really is cheaper to build on sells for more, or its buyer
 *     keeps the difference and the town's builders queue up for it.
 *   - THE BUILDER AND THE SEASON: whose crews and subs, that year's book,
 *     the assemblage in hand. It belongs to whoever controls the site, turns
 *     over with control about every five years (staggered by lot), and is
 *     NOT the land's — the next owner brings their own. It is the builder's
 *     development profit (or loss), booked on the job and not in the price.
 *     (The tender, contractors.ts, is a different and smaller thing: the
 *     winning bid's spread across sites for one job is ~5% between the
 *     quartiles, against ~24% for this draw — measured, seed 7777, years 35
 *     and 50 — so it does not stand in for the builder's season.)
 *
 * Both were priced into the land, and the land is a residual (value less a
 * cost that runs 70-85% of it), so a +/-15% cost draw became a 2-4x gap
 * between neighbouring lots and a lot re-priced 0.2-6.4x overnight when its
 * five-year draw turned over, with nothing in the city having moved
 * (measured, seed 7777, years 35 and 50: 17% of neighbouring vacant pairs of
 * one zoning sat 3x or more apart; with the draw out of the price, none).
 *
 * THE GROUND IS GEOGRAPHY, NOT A DICE ROLL (2026-12-11). It was a second
 * hashed draw per lot, independent of the lot next door — but ground
 * conditions are spatially continuous: the lot beside yours sits on the same
 * soil. What this map knows about the ground is how far each lot is from the
 * water (`shoreM`), and that is the condition that dominates foundation cost
 * in a harbour town: the waterline is made land and high groundwater, so it
 * builds on piles behind dewatered, braced excavations. See SITE_FILL.
 */
export const SITE_COST_SIGMA = 0.15;
export const SITE_COST_TERM_M = 60;
/** The site's season: which control period of SITE_COST_TERM_M months, staggered by lot, `month` falls in. The site's cost draw and its bidders' estimates (contractors.ts) turn over with it. */
export function siteSeason(bbl: string, month: number): number {
  let h = 2166136261;
  for (let i = 0; i < bbl.length; i++) { h ^= bbl.charCodeAt(i); h = Math.imul(h, 16777619); }
  const phase = (h >>> 0) % SITE_COST_TERM_M;
  return Math.floor((month + phase) / SITE_COST_TERM_M);
}
/**
 * WHAT BUILDING BY THE WATER COSTS (`siteGroundMult`): `premium` on the hard
 * cost at the waterline, fading inland over `reachM`. Foundations and site
 * work are about 10-15% of a building's hard cost (RSMeans division shares)
 * and piling, dewatering and braced excavation on made ground roughly double
 * them, so about +12% at the water; harbour fill runs one to a few blocks in
 * from the old shoreline, so the premium is gone a few hundred metres inland
 * (about 37% of it left at 100 m, 5% at 300 m) [K: judgement from those
 * shares and the extent of urban harbour fill, one mechanism's two numbers].
 */
export const SITE_FILL = { premium: 0.12, reachM: 100 };
/** The builder's and the season's part of a site's cost: the whole sourced spread, the ground being geography [D: SITE_COST_SIGMA]. */
const SITE_BUILDER_SIGMA = SITE_COST_SIGMA;
/**
 * AGAINST THE TOWN'S OWN TYPICAL SITE. The cost index is the town's (its
 * contractors' winning bids, contractors.ts), so it already carries the
 * ground a typical job here is built on; the lot's term is the difference
 * from that, normalised so the town's lot-area-weighted mean is exactly 1
 * [D: the index is the typical site]. Taken raw it put 3.4% on every job in
 * the reference town (a harbour town: 441 of 1,473 lots within 100 m of the
 * water), a level shift and not a spread, which moved office rent +12%
 * (paired baseline, six seeds, t 2.2) through the starts it priced out.
 */
const GROUND_MEAN = new WeakMap<Record<string, ParcelRecord>, { v: number; mean: number }>();
function groundRaw(shoreM: number | undefined): number {
  return shoreM !== undefined && shoreM >= 0 ? 1 + SITE_FILL.premium * Math.exp(-shoreM / SITE_FILL.reachM) : 1;
}
/** The ground's part of a site's cost: the lot's own, persistent, priced into its land (see above). */
export function siteGroundMult(parcels: Record<string, ParcelRecord>, bbl: string): number {
  const v = tableVersion(parcels);
  let hit = GROUND_MEAN.get(parcels);
  if (!hit || hit.v !== v) {
    let w = 0, x = 0;
    for (const b in parcels) { const p = parcels[b]; if (!(p?.lotArea > 0)) continue; w += p.lotArea; x += p.lotArea * groundRaw(p.shoreM); }
    hit = { v, mean: w > 0 ? x / w : 1 };
    GROUND_MEAN.set(parcels, hit);
  }
  return groundRaw(parcels[bbl]?.shoreM) / hit.mean;
}
export function siteCostMult(bbl: string, use: string, month: number, seed: number, ground: number): number {
  const epoch = siteSeason(bbl, month);
  // ONE DRAW PER SITE, NOT PER USE (2026-12-02). The draw is the site's and
  // its controller's — ground, assemblage, crews, the season's book — so it
  // is the same whatever goes on the lot. Keyed by use too, one lot priced
  // each use at its own independent +/-15%: a mixed scheme of 45% office and
  // 40% flats came in at $197/gsf beside $249 office and $252 flats on the
  // same lot (12 storeys, metro-0), and every best-use choice picked the
  // luckiest of several draws. `use` stays in the signature for the callers.
  void use;
  return ground * Math.exp(SITE_BUILDER_SIGMA * hashNormal(`${bbl}|${epoch}|${seed}`));
}
/**
 * The site's cost AS THE LAND MARKET PRICES IT, on a resolved record: the
 * ground's part only (1 on a record nobody resolved: the town's median). The
 * builder's part is the builder's, booked on the job (`projectCostMult`).
 */
function recCostMult(rec: ParcelRecord, use: string): number {
  void use;
  return rec.siteAt?.ground ?? 1;
}

/** A standard normal hashed off a key: deterministic, persistent, never the RNG. */
export function hashNormal(key: string): number {
  // Two independent uniform hashes off the key -> one standard normal
  // (Box-Muller). Persistent: the same owner, the same misread, every month.
  const bbl = key;
  let h1 = 2166136261, h2 = 5381;
  for (let i = 0; i < bbl.length; i++) {
    const c = bbl.charCodeAt(i);
    h1 ^= c; h1 = Math.imul(h1, 16777619);
    h2 = Math.imul(h2, 33) ^ c;
  }
  // MIXED BEFORE USE (2026-10-29). Unmixed, a key that differs only in its
  // last characters — a month, a quarter — moved h2 by a few units, so u2 and
  // the sign of the draw barely changed: consecutive months' draws for one
  // firm correlated 0.77. A tenant's fortune (tenantBooks.ts, AR(1) at 0.985
  // on these draws) then wandered like a random walk with its own drift: its
  // spread reached 0.48 in two years and ~2.0 in fifty against the 0.19 it
  // was sized to, and its mean e^z 1.6 to 4 — so half of the town's
  // professional firms ran at a loss while their industry made 22%. The
  // murmur3 finaliser makes each key's draw independent of its neighbour's.
  const u1 = (fmix32(h1) % 1_000_000 + 0.5) / 1_000_000;
  const u2 = (fmix32(h2 ^ h1) % 1_000_000 + 0.5) / 1_000_000;
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}
/** murmur3's 32-bit finaliser: every input bit moves every output bit. */
function fmix32(h: number): number {
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
export function ownerAskPsf(rec: ParcelRecord, econ: Econ): number {
  const model = landPsfNow(rec, econ);
  const belief = econ.landMkt && econ.landBelief ? econ.landBelief / econ.landMkt : 1;
  return model * belief * Math.exp(OWNER_ERR_SIGMA * ownerErr(rec.bbl));
}

/**
 * WHY THE DIRT COSTS WHAT IT COSTS — the three bids, and which of them won.
 *
 * `landPsfNow` is this with the reasoning discarded. The panel wants the
 * reasoning, and it must not go and work it out again: that is how the residual
 * on the parcel card came to disagree with the residual in the engine.
 */
export type LandRead = {
  /** The price, $/sf of land. Identical to `landPsfNow` by construction. */
  psf: number;
  /** The income approach's bids, $/sf of land, and the opening seed (`texture`: also the land index's unit, propmarket.ts). */
  builder: number;
  holder: number;
  /** What the income approach says, $/sf of land: the builder's residual where it would build now, else the holder's. The comps desk reads a print against this (comps.ts). */
  income: number;
  texture: number;
  /** The comparable sales' read for this lot (comps.ts landComps), $/sf of land, and the evidence behind it and behind the opening seed, in prints. */
  sales?: number;
  salesW?: number;
  seedW?: number;
  /**
   * Which piece of evidence carried the most of the price ("texture": the
   * opening seed, the generator's stamp read at the opening survey's level),
   * and the scheme behind the builder's.
   */
  winner: "builder" | "holder" | "sales" | "texture";
  scheme: ResidualScheme | null;
  /** The development option the price was struck on (see LandOption); null where nothing can be built. */
  option?: LandOption | null;
};

/**
 * DOES BUILDING PAY, CITY-WIDE, CLASS BY CLASS — one pro forma, read by
 * everyone who can dig a hole.
 *
 * The distribution half of that sentence was fixed a while ago and the pro
 * forma half was not. This used to live in market.ts and read nothing real:
 *
 *     underwritten = rentIdx[k] / RENT_BASE[k]
 *     required     = rateEma/100 + DEV_SPREAD          // 7.25%, class-blind
 *     yoc          = BASE_YOC * underwritten / costIdx // 7.3% base, class-blind
 *
 * Three faults in three lines. It never touched HARD_COST_PSF, so a cost table
 * that was wrong by a factor of two was invisible to the thing deciding how
 * much got built. It never touched the class's own cap rate, so one hurdle
 * served office at CAP_BASE 8.50 and flats at 5.60 — about 270bp too loose for
 * one and 70bp too strict for the other, in opposite directions, at the same
 * time. And it measured the hurdle against a DEBT index, when what a developer
 * needs to clear is the yield the finished building will trade at.
 *
 * So it is a pro forma now, built from the same tables the residual and the
 * desk read: the class's own effective rent, its own opex, its own recovery,
 * the management fee that `noiYr` charges, its own hard cost, and a hurdle of
 * its own exit cap plus the developer's margin — the same DEV_MARGIN the land
 * residual takes out before it prices dirt. When the three models disagree now
 * it is because they are looking at different sites, not different worlds.
 *
 * WHERE it underwrites matters as much as what. A city builds on its good
 * corners, so this asks the question at `locIdxDevP90` — the ninth decile of
 * the town's buildable lots — through the same `locationRentMult` every other
 * rent in the engine goes through, which is what gives each class its own
 * prime-to-fringe spread. Asked at the mean instead, multifamily yields 5.28%
 * against a 6.55% hurdle and city supply stops dead, while `pnpm devyield`
 * finds 66 multifamily sites that clear. The mean site is not where anybody
 * builds.
 *
 * The response curve is unchanged and it is a SHAPE PARAMETER, stated as such:
 * appetite is a multiplier rather than a gate because a developer with a site
 * and a conviction still builds into a thin margin — he just does it less
 * often — and a negative margin stops him dead.
 */
export function devPencils(
  e: Econ, k: BuiltClass = "office",
  /**
   * Charge the lease-up (the developer's pencil, default). False reads the
   * finished building's Tobin's q — stabilised value against replacement
   * cost, which is how q is defined: the opening's rent solve (market.ts)
   * reads it so, and the lease-up does not move an opening rent.
   */
  leaseUp = true,
  /**
   * Where the pro forma stands. "dev" (default): the ninth decile of the
   * buildable lots, where a city's supply decision is taken. "ordinary": the
   * class's own mean address (location multiplier 1), the building the class
   * rent index describes — what the opening's q solve reads (market.ts).
   */
  at: "dev" | "ordinary" = "dev",
): number {
  const pivot = e.locIdxMeanBy?.[k] ?? e.locIdxMean ?? 0.62;
  const shape = LOC_SPREAD[k] ?? LOC_SPREAD.office;
  const where = at === "ordinary" ? pivot : e.locIdxDevP90 ?? e.locIdxMean ?? 0.62;
  const locMult = Math.min(shape.max, Math.max(shape.min, Math.pow(where / Math.max(0.01, pivot), shape.exp)));

  // Developers chase the trend; the residual does not. developerOptimism
  // already said so and was unused. A jobs shock (spot above rentExp) now
  // underwrites above today's rent, which is how a pipeline overshoots.
  // THE BUILDING OPENS INTO THE MARKET AT DELIVERY, NOT TODAY'S (2026-10-09).
  // Every developer and every construction lender reads the pipeline: space
  // under construction is vacancy on the day it opens, less whatever the
  // market absorbs meanwhile. This read today's vacancy and today's
  // concessions, which in a pinned market stay pinned until the first
  // deliveries land, so every start in that window underwrote the same
  // shortage. Measured on industrial (3 worlds x 50 years): each time sheds
  // finally pencilled, 15-20% of stock started inside five years against a
  // shortage of ~4.5% of stock, and vacancy went to 15-25% for a decade.
  // What the market can absorb by delivery is the tenant base's trend growth
  // over a typical build (18 months).
  // TODAY'S PACKAGE, AS SIGNED: the effective index is what the comps
  // signed at. This multiplied in the package a "natural" vacancy schedule
  // gave at forward vacancy over today's; what the pipeline does to the
  // scheme is now its lease-up at the market's own lettings, below.
  const rent = (e.effRentIdx?.[k] ?? e.rentIdx?.[k] ?? 0) * locMult * (1 + developerOptimism(e, k));
  if (!(rent > 0)) return 0;
  // THE PRO FORMA READS THE MARKET'S VACANCY. This underwrote 90% (95% for
  // flats) whatever the market was doing, so the pipeline kept starting into
  // a glut: seed 20603 delivered 78 buildings while office vacancy sat at 30%
  // and the city lost a fifth of its people. Then it read a haircut against
  // one and a half times a "natural" vacancy. Now (2026-11-07) it reads what
  // the market shows, as the site pro forma does: stabilised at the vacancy
  // the scheme opens into (`forwardVacancy`, its own feet in it; never fuller
  // than its own turnover allows, `stabilisedVacancy`).
  //
  // ...AND THE LEASE-UP AT THE MARKET'S OWN LETTINGS: the months its empty
  // feet take to let at fair share of what the market lets (proforma.ts
  // `leaseUpMonthsOf`), each a month of full rent lost — the reserve the site
  // pro forma carries. It is a developer's carry, not part of the finished
  // building's q, so the opening's rent solve reads the pencil without it
  // (`leaseUp` false): charged there, opening rents rose 6-52% (seeds
  // 11/22/33: office +33/+9/+6%, sheds +52/+11/+31%) to pay for it.
  const ownSf = rentableFromSpec(45_000, 3);
  // TO ITS DELIVERY DATE (step 7 PR 7.07): the lead to the start plus this
  // three-storey scheme's own build on the class schedule (proforma.ts: the
  // slow end of BUILD_MONTHS reached at twenty-one storeys).
  const fwd = forwardVacancy(e, k, ownSf, PLAN_LEAD_M[k] + Math.round(BUILD_MONTHS[k][0] + (BUILD_MONTHS[k][1] - BUILD_MONTHS[k][0]) * (3 - 1) / 20));
  const occ = 1 - stabilisedVacancy(e, k, fwd);
  // the P90 site's opex, not the mean's — same station as its rent
  const opex = opexPsf(k, e, false) * Math.pow(locMult, OPEX_LOC_ELASTICITY);
  const recov = RECOVERY_RATE[k] ?? 0;
  const egi = rent * occ + opex * recov * occ;
  const noiPsf = egi - opex - egi * MGMT_FEE;
  if (!(noiPsf > 0)) return 0;

  // A city's infill is low-rise; the tower is the exception and it prices
  // itself through `heightPremium` where it is actually planned — and
  // low-rise apartments are wood frame (constructionTypeMult).
  const lostRent = leaseUp ? rent * occ * leaseUpMonthsOf(e, k, ownSf, 0, fwd) / 12 : 0;
  // per gross foot, like the cost (REAL_ECONOMY_PLAN 2.6): the NOI and the lost rent are per rentable foot, the hard cost per gross
  const costPsf = HARD_COST_PSF[k] * constructionTypeMult(k, 3) * e.costIdx * (1 + SOFT_COST) * (1 + CONTINGENCY)
    + lostRent * ownSf / 45_000;
  const yoc = noiPsf * ownSf / 45_000 / Math.max(1, costPsf);
  // AGAINST THE TAX-LOADED EXIT, as the site pro forma (proforma.ts
  // `fullYieldPct`) and the appraiser read it (2026-11-21). The cap rate is
  // quoted on NOI after the owner's property tax (propmarket.ts impliedCap),
  // and this NOI is before it, so a class whose owner pays the tax (flats,
  // gross; office, full-service, all but the 8% its stops recover) has to
  // clear the cap PLUS the tax rate. Without it the class pencil read flats
  // and offices about 1.7-1.8 points of yield richer than any site plan of
  // the same building, and the opening's q solve priced both classes' rents
  // that much under what they need. Shops and sheds are triple-net: the
  // tenants pay the tax.
  const taxLoad = taxRate(e) * (1 - (k === "multifamily" ? 0 : RECOVERY_RATE[k] ?? 0));
  const hurdle = developmentHurdle(yoc, (e.capRate?.[k] ?? CAP_BASE[k]) / 100 + taxLoad);
  // THE RESPONSE CURVE WAS CALIBRATED FOR INPUTS THIS FUNCTION NO LONGER HAS.
  //
  // It returned `clamp((yoc / required - 1) * 3.2 + 0.55, 0, 2.2)`, and that
  // shape was fitted when the inputs were index ratios hovering near 1. Once
  // this became a real pro forma read at the ninth decile of buildable sites,
  // the ratio moved: `node tools/rails.mjs` measured the result sitting on the
  // 2.2 ceiling in 57.2% of all calls. A signal that is pinned at its maximum
  // in more than half of all months is a constant, and the pro forma underneath
  // it was being computed and then thrown away.
  //
  // That is the same lesson as everything else this week — change the inputs
  // and the thing downstream that was fitted to the old ones is now the model.
  // So the response is the same elasticity form `buildClimate` uses, for the
  // same reason and from the same literature: development responds to the ratio
  // of what a finished building is worth to what it costs, with a supply
  // elasticity around 1.2 for a land-constrained market. Neutral at parity by
  // construction — a deal that exactly clears its hurdle gets built at the
  // ordinary rate — positive without a floor, and unbounded above without a
  // ceiling, so neither rail carries anything.
  //
  // The clamp that remains is a guard on a ratio, not a shape: `required` is a
  // cap rate and cannot be zero, but a NaN upstream should not become infinite
  // appetite.
  return Math.min(3, Math.pow(Math.max(0, hurdle.hurdleRatio), Q_ELASTICITY_DEV));
}
/** Same supply elasticity `buildClimate` uses; see the note there. [D: equal to dev.ts Q_ELASTICITY, which cites Saiz 2010] */
const Q_ELASTICITY_DEV = 1.2;

export function landPsfNow(rec: ParcelRecord, econ: Econ): number {
  // A PURE-PERFORMANCE MEMO — it changes no number. `landRead` runs two full
  // residuals (four uses × up to three schemes × one pro forma each) and the
  // tick asks it for the same lot many times a month: every rival mark, every
  // appraisal floor, every listing. The answer depends on exactly the fields
  // named in `landMarketMatches` / `landLotMatches` and nothing else, so it is
  // reused when every one of them is identical (Object.is) to the last call's.
  // A previous cut fingerprinted every scalar on the market and cost what it
  // saved; comparing the read-set in place costs a few dozen property reads.
  // If you make landRead (or anything it calls — residualScheme,
  // developmentProForma, underwritingEcon, noiYr, capRateFor, useOccupancy,
  // marketConstructionQuote...) read a NEW field of the market or the lot,
  // add it to the matching list below or this memo will serve a stale price.
  const m = landMemoFor(rec, econ);
  if (m.psf !== undefined) return m.psf;
  // the Rust engine, when it is on, strikes the same price (RUST_PORT_PLAN.md
  // phase 1); LAND_CTX lasts exactly as long as this market does
  const rs = engineSwitch.landPrice && LAND_CTX ? engineSwitch.landPrice(rec, econ, LAND_CTX) : undefined;
  if (rs !== undefined && memoCheck.on) {
    const own = readLand(rec, econ, false, LAND_CTX, m).psf;
    if (!Object.is(own, rs)) throw new Error(`MEMO_CHECK land price ${rec.bbl}: ${rs} from Rust, ${own} here`);
  }
  const psf = rs ?? readLand(rec, econ, false, LAND_CTX, m).psf;
  m.psf = psf;
  return psf;
}

/**
 * ONE ENTRY PER LOT for everything the land read works out: the price, the
 * whole read, and the two residuals both are built from (today's rents, and
 * the holder's peak). The price and the read share their residuals — the
 * read used to run today's residual again for a lot whose price had just
 * been struck on it. Valid on the same read-set as before; an entry whose lot
 * fields have moved is replaced whole.
 */
type LandMemoEntry = {
  lotArea: number; farMaxComm: number; farMaxRes: number; zoneDist: unknown; demandScore: number;
  landPsf: number; district: unknown; yearBuilt: number;
  cornice: number | undefined; maturity: number | undefined;
  /** whether a building stands (the car park, interimValuePsf, is only a vacant lot's), its product and its ground */
  class: unknown; bldgArea: number; product: string | undefined; ground: number | undefined;
  psf?: number;
  read?: LandRead;
  /** residualCore at today's rents (the residual and the option); undefined until run. */
  now?: ResidualCore;
  nowAt?: ResidualGate;
};
/**
 * WHAT THE MARKET KEY DOES NOT COVER AND A RESIDUAL STILL READS: the street's
 * quality bands (the building score of the scheme, `overallScore`), which are
 * re-stamped mid-month, and the blend of last year's land queue into this
 * year's (`queueFactor`). The whole memo is now cleared when any of them moves
 * (`syncLandMemos`, LAND_GATE), so a price, a read or a residual is only ever
 * served on the bands it was run on; the per-entry stamp below is kept as the
 * residual's own guard and agrees with it.
 */
type ResidualGate = { tierCtx: unknown; bandStamp: unknown; queuePrev: unknown; queueW: unknown };
function residualGate(econ: Econ): ResidualGate {
  return { tierCtx: econ.tierCtx, bandStamp: econ.bandStamp, queuePrev: econ.landQueuePrev, queueW: econ.landQueueW };
}
function residualGateHolds(g: ResidualGate, econ: Econ): boolean {
  return g.tierCtx === econ.tierCtx && g.bandStamp === econ.bandStamp
    && g.queuePrev === econ.landQueuePrev && Object.is(g.queueW, econ.landQueueW);
}
let LAND_MEMO = new Map<string, LandMemoEntry>();
/**
 * EACH LOT'S PRO FORMAS, KEPT WHILE ONLY THE LAND QUEUE MOVES (perf, 2026-12-07).
 * The land memo is cleared whenever any field a land read depends on moves,
 * and the land queue (`landQueue`, and the gate's `landQueuePrev`/`landQueueW`)
 * is one of them: refreshLandQueue rewrites it every month, after its own panel
 * has been priced. But the queue enters a residual only through `queueFactor`,
 * applied to each scheme after its pro forma: no pro forma reads it. So the
 * pro formas a residual ran (`residualCoreOf`, in its own order, each checked
 * against its scheme) are kept here per lot and cleared with the land memo on
 * every other move — the same numbers, without running them again.
 */
type SchemeMemoEntry = {
  key: LandMemoEntry;
  /** the record the pro formas were run on (see `sameButClock`) */
  rec: ParcelRecord;
  pfs: { use: BuiltClass; floors: number; coverage: number; far: number; product: string | undefined; costMult: number | undefined; pf: ReturnType<typeof developmentProForma>; on: ParcelRecord }[];
};
let SCHEME_MEMO = new Map<string, SchemeMemoEntry>();
/** The scheme memo entry for this lot (call only right after syncLandMemos on the live econ). */
function schemeMemoFor(rec: ParcelRecord): SchemeMemoEntry {
  const hit = SCHEME_MEMO.get(rec.bbl);
  if (hit && landLotMatches(hit.key, rec)) return hit;
  // a new month's stamp on the same lot: the pro formas stand (`sameButClock`)
  if (hit && sameButClock(hit.rec, rec)) { hit.key = lotKey(rec); hit.rec = rec; return hit; }
  const m: SchemeMemoEntry = { key: lotKey(rec), rec, pfs: [] };
  SCHEME_MEMO.set(rec.bbl, m);
  return m;
}
/**
 * THE SAME LOT, RESTAMPED FOR A NEW MONTH (perf, 2026-12-07). `resolveRec`
 * stamps every record with the town's maturity, the block's cornice and the
 * month its site cost is drawn at (`siteAt`), and the maturity moves every
 * month: every lot's pro formas were run again on the first read of the
 * month, the market unchanged. No pro forma reads any of the three: the
 * cornice and the maturity reach a residual only through the height cap (the
 * envelope each scheme is checked on) and `siteAt` only through the site's
 * cost (`costMult`, checked too). They do reach the pro forma's `asBuilt`,
 * a copy of the record, which `proForma` re-stamps from the new record
 * (`restampPf`). Every other field must be the very same, in the same order.
 */
function sameButClock(a: ParcelRecord, b: ParcelRecord): boolean {
  const ra = a as unknown as Record<string, unknown>, rb = b as unknown as Record<string, unknown>;
  const ka = Object.keys(ra), kb = Object.keys(rb);
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) {
    const k = ka[i];
    if (k !== kb[i]) return false;
    if (k === "cornice" || k === "maturity" || k === "siteAt") continue;
    if (!Object.is(ra[k], rb[k])) return false;
  }
  return true;
}
/**
 * A kept pro forma for the record `rec`: the same object when it was run on a
 * record with the same stamp, else the same numbers on `asBuilt` made from
 * `rec` exactly as `asBuiltRec` makes it (the record, then the scheme's
 * class, mix, area, floors and spec), so the copy is what a fresh run gives.
 * null when it cannot be (a product, which adds fields of its own): run it.
 */
function restampPf(pf: NonNullable<ReturnType<typeof developmentProForma>>, on: ParcelRecord, rec: ParcelRecord): ReturnType<typeof developmentProForma> | undefined {
  if (Object.is(on.cornice, rec.cornice) && Object.is(on.maturity, rec.maturity)
    && (on.siteAt === rec.siteAt || (!!on.siteAt && !!rec.siteAt && Object.is(on.siteAt.m, rec.siteAt.m) && Object.is(on.siteAt.seed, rec.siteAt.seed)))) return pf;
  if (pf.product) return undefined;
  const a = pf.asBuilt;
  return { ...pf, asBuilt: { ...rec, class: a.class, mix: a.mix, bldgArea: a.bldgArea, floors: a.floors, buildSpec: a.buildSpec } as ParcelRecord };
}
/**
 * THE MONTH'S LAND PRICES, STRUCK ON OTHER CORES (perf, 2026-12-12; option 2
 * step 1, ENGINE_SPEED_OPTIONS.md). A land price is a function of the lot and
 * the land market and nothing else (the read-set `landPsfNow` checks), and
 * the market holds still from the moment the firms' turn opens until the
 * first deal of it closes. A late giant month priced ~4,600 lots there, one
 * after another, ~15% of the month. So the month pauses as the firms' turn
 * opens (sim.ts tickMonthSteps), helpers price the town's lots on a copy of
 * that market, and the prices are put into the memo for the lots it does not
 * hold yet: every read after it is the number the read would have struck.
 *
 * Helper side: every lot priced in a memo of its own, so nothing in this
 * thread's memo is read or kept.
 */
export function landPricesFor(recs: readonly ParcelRecord[], econ: Econ): Float64Array {
  const outer = swapLandMemo(null);
  try {
    const out = new Float64Array(recs.length);
    for (let i = 0; i < recs.length; i++) out[i] = landPsfNow(recs[i], econ);
    return out;
  } finally { swapLandMemo(outer); }
}
/**
 * Month side: the helpers' prices into the live memo, on the live market, for
 * the lots that have none yet (a lot whose fields have moved since is a new
 * entry and is priced when read). Under MEMO_CHECK every seeded price is
 * struck again here and must be the same number.
 */
export function seedLandPrices(recs: readonly ParcelRecord[], econ: Econ, psf: Float64Array): number {
  syncLandMemos(econ);
  let n = 0;
  for (let i = 0; i < recs.length; i++) {
    const m = landMemoFor(recs[i], econ);
    if (m.psf !== undefined) continue;
    if (memoCheck.on) {
      const own = readLand(recs[i], econ, false, LAND_CTX, m).psf;
      if (!Object.is(own, psf[i])) throw new Error(`MEMO_CHECK land price ${recs[i].bbl}: ${psf[i]} from a helper, ${own} here`);
    }
    m.psf = psf[i];
    n++;
  }
  return n;
}
/**
 * The market a helper needs: the econ without the three registers no land
 * read touches (the street's and the flats' rent rolls, and the history),
 * ~0.45 MB of a ~7.7 MB econ on a late giant town.
 */
export function landMarketCopy(econ: Econ): Econ {
  const { streetRolls: _a, flatRolls: _b, history: _c, ...rest } = econ as Econ & { streetRolls?: unknown; flatRolls?: unknown; history?: unknown };
  return rest as Econ;
}
/** The entry for this lot under the current market, made fresh if its lot fields have moved. */
function landMemoFor(rec: ParcelRecord, econ: Econ): LandMemoEntry {
  syncLandMemos(econ);
  const hit = LAND_MEMO.get(rec.bbl);
  if (hit && landLotMatches(hit, rec)) return hit;
  const m = lotKey(rec);
  LAND_MEMO.set(rec.bbl, m);
  return m;
}
/** The lot fields a land read depends on — the key the memo is checked against. */
function lotKey(rec: ParcelRecord): LandMemoEntry {
  return {
    lotArea: rec.lotArea, farMaxComm: rec.farMaxComm, farMaxRes: rec.farMaxRes,
    zoneDist: rec.zoneDist, demandScore: rec.demandScore, landPsf: rec.landPsf,
    district: rec.district, yearBuilt: rec.yearBuilt,
    cornice: rec.cornice, maturity: rec.maturity,
    class: rec.class, bldgArea: rec.bldgArea, product: rec.product, ground: rec.siteAt?.ground,
  };
}
/**
 * Clear the land memo when any market field a read depends on has moved —
 * the street's quality bands and last year's queue included.
 *
 * THE BANDS ARE PART OF THE KEY (2026-11-29). The memo used to be keyed on
 * the market and lot fields alone, with the bands guarding only the residual
 * handed between the price and the read (`ResidualGate`). But the price and
 * the read are themselves residuals, and the month re-stamps the bands
 * (sim.ts stampBands, in month 1 and every January) after the firms have
 * marked their books: every lot priced before the stamp kept its pre-stamp
 * price for the rest of the month, and after it, in the instance that ran
 * the month, while a lot first priced after the stamp — or any lot in a
 * fresh instance (the page's thread, a reloaded save) — was priced on the
 * new bands. Two prices for one lot in one state: seed 550991, month 1, 150
 * of the 898 remembered prices were stale (1001860001 remembered at
 * $33.70/sf, $34.29 read fresh; restoring the pre-stamp `tierCtx` alone
 * gives back $33.70), and through the property tax inside a renewal read
 * they moved a deed's mark (test/memo-purity.mjs). The gate's fields are
 * replaced whole by whoever writes them, so identity is the right test, and
 * a re-stamp costs one more clear in the month it happens.
 */
let LAND_GATE: ResidualGate | null = null;
/**
 * THE LAND MEMO, SET ASIDE WHILE THE MARKET IS PUT BACK IN TIME (perf, 2026-12-01).
 *
 * The opening's backdated starts (dev.ts pastSpaceMarket) move the live econ's
 * vacancy and rents to what they were `lag` months ago, underwrite one scheme,
 * and put them back. Every such round trip failed `landMarketMatches` twice,
 * and the memo was cleared twice: measured on the reference town, seed 12007,
 * 18,118 of the start's 20,763 residuals were the same lots re-priced on the
 * same two markets. A memo is a function of the market it was filled on, and
 * the market comes back to exactly the numbers it left: so the present memo
 * is set aside whole while the past one is in force, and handed back with the
 * market. Each state keeps its own market snapshot, so a state handed back on
 * a market that has moved is cleared on its next read exactly as before.
 */
export type LandMemoState = { memo: Map<string, LandMemoEntry>; mkt: unknown[] | null; ctx: LandCtx | null; gate: ResidualGate | null; schemes: Map<string, SchemeMemoEntry> };
/** Install `next` (a fresh, empty memo when null) and return the one it replaces. */
export function swapLandMemo(next: LandMemoState | null): LandMemoState {
  LAND_GEN++;
  const prev: LandMemoState = { memo: LAND_MEMO, mkt: LAND_MKT, ctx: LAND_CTX, gate: LAND_GATE, schemes: SCHEME_MEMO };
  LAND_MEMO = next?.memo ?? new Map(); LAND_MKT = next?.mkt ?? null; LAND_CTX = next?.ctx ?? null; LAND_GATE = next?.gate ?? null;
  SCHEME_MEMO = next?.schemes ?? new Map();
  return prev;
}
/**
 * THE LAND MEMO'S GENERATION: moved whenever the memo is cleared (the market or the gate moved) or swapped for
 * another market's. A memo built on land reads elsewhere (propmarket.ts holdValueFor's bankMemo) keys on it, so it
 * is cleared when they are, and never serves a number struck on a market that has since moved.
 */
let LAND_GEN = 0;
/** The land memo synced to `econ`, and its generation (LAND_GEN). */
export function landMemoGen(econ: Econ): number { syncLandMemos(econ); return LAND_GEN; }
function syncLandMemos(econ: Econ): void {
  LAND_MKT_QUEUE_ONLY = false;
  const sameMarket = landMarketMatches(econ);
  // A COPY OF THE STATE IS THE SAME GATE (perf, 2026-12-07): every action
  // clones the state (cloneState), which hands the econ fresh objects for the
  // bands, their clock and last year's queue with the very same contents. The
  // gate is moved onto the copies, in place, when every one of them holds the
  // same data; the entries keep this gate object (`nowAt`), so they follow it.
  if (sameMarket && LAND_GATE && !residualGateHolds(LAND_GATE, econ)
    && Object.is(LAND_GATE.queueW, econ.landQueueW)
    && sameData(LAND_GATE.tierCtx, econ.tierCtx) && sameData(LAND_GATE.bandStamp, econ.bandStamp)
    && sameData(LAND_GATE.queuePrev, econ.landQueuePrev)) {
    LAND_GATE.tierCtx = econ.tierCtx; LAND_GATE.bandStamp = econ.bandStamp; LAND_GATE.queuePrev = econ.landQueuePrev;
  }
  if (!sameMarket || !LAND_GATE || !residualGateHolds(LAND_GATE, econ)) {
    // only the queue (its curve, or the gate's glide) or the comps moved: the pro formas stand
    const queueOnly = (sameMarket || LAND_MKT_QUEUE_ONLY) && !!LAND_GATE
      && (LAND_GATE.tierCtx === econ.tierCtx || sameData(LAND_GATE.tierCtx, econ.tierCtx))
      && (LAND_GATE.bandStamp === econ.bandStamp || sameData(LAND_GATE.bandStamp, econ.bandStamp));
    if (!queueOnly) SCHEME_MEMO.clear();
    LAND_MEMO.clear(); LAND_CTX = null; LAND_GATE = residualGate(econ);
    LAND_GEN++;
  }
  if (LAND_CTX?.econ !== econ) LAND_CTX = { econ, uw: new Map(), quotes: [] };
}
/** The market fields landRead reads, flattened, as of the entries in LAND_MEMO. */
let LAND_MKT: unknown[] | null = null;
const LAND_DICTS = [
  "locIdxMeanBy", "cityVac", "structTight", "sublet", "stock", "pipeline", "classDrvTrend", "landQueue",
  "rentIdx", "effRentIdx", "rentExp", "capRate",
  // the building's cap: the grid fitted to the prints, and the price of each
  // band's location risk (capRateFor; both fresh objects each month)
  "capFit", "locRisk",
  // the lease-up clock (proforma.ts leaseUpMonths: gross lettings and the
  // between-tenants floor read the occupied stock, its measured turnover, net
  // take-up, the looking pool and the dark floors)
  "occupied", "absorb12", "turnMeas", "pool", "darkSf",
  // the land option's sigma (market.ts measurePropertyVol), re-measured yearly
  "landSigma",
  // the plans on file and the share of them that start (dev.ts syncFiledPlans,
  // monthly; step 7 PR 7.06): forwardVacancy counts them
  "filed", "planRho",
] as const;
const LAND_SCALARS = [
  "locIdxMean", "landIdx", "cpi", "infillShare", "costIdx", "indexRate",
  // the comparable sales and the opening seed's weight (comps.ts tickLandComps,
  // a fresh object each quarter), and the car park's downtown pivot (interimUsePsfYr)
  "landComps", "landSeedW", "locIdxDevP90",
  "creditIdx", "phase", "constructionAppetite", "vintageMean",
  "wageIdx", "population", "priceLevel",
  // the property-tax rate the council set (citygov.ts), and its policy stamp
  // (abatements reach the residual through the pro forma)
  "taxMult", "govStamp",
  // the plans on file by lot (dev.ts syncFiledPlans bumps it when `filedAt` is rewritten)
  "filedStamp",
  // the tender a typical builder expects by the job's size (contractors.ts
  // expectedTenders, struck monthly): every residual's hard cost reads it
  "tenderExp",
  // the desks' published prices (lenders.ts tickLenders, a fresh object each
  // month): the construction and land-carry rates every residual pays read
  // them (proforma.ts constructionRatePct, landCarryRatePa). Left out, a land
  // price read before the month's tickLenders (readHolders values the
  // register each quarter) was served to every read after it at last month's
  // desk prices (found by the Rust port's replays, 2026-12-13).
  "deskPx",
  // the trades' price (dev.ts tickCrews, monthly): a crew-short town builds slower and dearer, and every residual's
  // build reads it. Left out, a land price struck before the month's crews moved was served after it (the baseline
  // town, seed 12007 month 32, a firm's bid; found against engine-rs, TS_RETIRE_PLAN.md)
  "crewIdx",
] as const;
const LAND_CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];
const LAND_MKT_LEN = LAND_SCALARS.length + LAND_DICTS.length * (1 + LAND_CLASSES.length);

function landMarketMatches(econ: Econ): boolean {
  if (LAND_MKT && LAND_FAST && landMarketSame(econ, LAND_MKT)) return true;
  if (!LAND_MKT) { landMarketRead(econ, LAND_MKT = new Array(LAND_MKT_LEN), false); return false; }
  return landMarketRead(econ, LAND_MKT, true);
}
/**
 * Set by landMarketRead: every field that moved is one no pro forma reads —
 * the land queue (read only by `queueFactor`, on a scheme's result) and the
 * comparable sales and the opening seed's weight (read only by `readLand`,
 * beside the residual) — so the lots' pro formas (SCHEME_MEMO) stand.
 */
let LAND_MKT_QUEUE_ONLY = false;
const LAND_QUEUE_AT = LAND_SCALARS.length + LAND_DICTS.indexOf("landQueue") * (1 + LAND_CLASSES.length);
const LAND_COMPS_AT = LAND_SCALARS.indexOf("landComps"), LAND_SEEDW_AT = LAND_SCALARS.indexOf("landSeedW");
/** Read the market into `snap`; true when it was `same` and every field matched what `snap` held. */
function landMarketRead(econ: Econ, snap: unknown[], same: boolean): boolean {
  const e = econ as unknown as Record<string, unknown>;
  let i = 0;
  // `qOnly`: compared, and every field that moved is one no pro forma reads (LAND_MKT_QUEUE_ONLY)
  let qOnly = same;
  for (const k of LAND_SCALARS) {
    const v = e[k];
    // a copy of the same data (the state cloned, see syncLandMemos) is not a move
    if (!Object.is(snap[i], v) && !sameData(snap[i], v)) { same = false; if (i !== LAND_COMPS_AT && i !== LAND_SEEDW_AT) qOnly = false; }
    snap[i++] = v;
  }
  for (const k of LAND_DICTS) {
    const d = e[k] as Record<string, unknown> | undefined | null;
    const present = d ? 1 : 0;
    const q = i === LAND_QUEUE_AT;
    if (snap[i] !== present) { same = false; if (!q) qOnly = false; }
    snap[i++] = present;
    for (const u of LAND_CLASSES) {
      const v = d?.[u];
      if (!Object.is(snap[i], v) && !sameData(snap[i], v)) { same = false; if (!q) qOnly = false; }
      snap[i++] = v;
    }
  }
  LAND_MKT_QUEUE_ONLY = qOnly;
  return same;
}
/**
 * THE SAME TEST, UNROLLED (perf, 2026-12-01): `landMarketMatches` runs on every
 * land read, thousands a month, and the loop above reads the econ by computed
 * key. This reads the same fields by name and only compares; on any miss the
 * loop above re-reads the market. It must list exactly LAND_SCALARS, LAND_DICTS
 * and LAND_CLASSES in their order: `LAND_FAST` proves that at load against the
 * loop (every field, moved one at a time, must be seen), and the loop alone is
 * used if it ever disagrees — so a field added to the lists and not here costs
 * speed, never a stale price.
 */
function landMarketSame(econ: Econ, s: unknown[]): boolean {
  const e = econ as unknown as Record<string, Record<string, unknown> | undefined | null>;
  const is = Object.is;
  if (!(is(s[0], e.locIdxMean)
    && is(s[1], e.landIdx)
    && is(s[2], e.cpi)
    && is(s[3], e.infillShare)
    && is(s[4], e.costIdx)
    && is(s[5], e.indexRate)
    && is(s[6], e.landComps)
    && is(s[7], e.landSeedW)
    && is(s[8], e.locIdxDevP90)
    && is(s[9], e.creditIdx)
    && is(s[10], e.phase)
    && is(s[11], e.constructionAppetite)
    && is(s[12], e.vintageMean)
    && is(s[13], e.wageIdx)
    && is(s[14], e.population)
    && is(s[15], e.priceLevel)
    && is(s[16], e.taxMult)
    && is(s[17], e.govStamp)
    && is(s[18], e.filedStamp)
    && is(s[19], e.tenderExp)
    && is(s[20], e.deskPx)
    && is(s[21], e.crewIdx))) return false;
  let d: Record<string, unknown> | undefined | null;
  d = e.locIdxMeanBy;
  if (s[22] !== (d ? 1 : 0) || !(is(s[23], d?.office) && is(s[24], d?.retail) && is(s[25], d?.multifamily) && is(s[26], d?.industrial))) return false;
  d = e.cityVac;
  if (s[27] !== (d ? 1 : 0) || !(is(s[28], d?.office) && is(s[29], d?.retail) && is(s[30], d?.multifamily) && is(s[31], d?.industrial))) return false;
  d = e.structTight;
  if (s[32] !== (d ? 1 : 0) || !(is(s[33], d?.office) && is(s[34], d?.retail) && is(s[35], d?.multifamily) && is(s[36], d?.industrial))) return false;
  d = e.sublet;
  if (s[37] !== (d ? 1 : 0) || !(is(s[38], d?.office) && is(s[39], d?.retail) && is(s[40], d?.multifamily) && is(s[41], d?.industrial))) return false;
  d = e.stock;
  if (s[42] !== (d ? 1 : 0) || !(is(s[43], d?.office) && is(s[44], d?.retail) && is(s[45], d?.multifamily) && is(s[46], d?.industrial))) return false;
  d = e.pipeline;
  if (s[47] !== (d ? 1 : 0) || !(is(s[48], d?.office) && is(s[49], d?.retail) && is(s[50], d?.multifamily) && is(s[51], d?.industrial))) return false;
  d = e.classDrvTrend;
  if (s[52] !== (d ? 1 : 0) || !(is(s[53], d?.office) && is(s[54], d?.retail) && is(s[55], d?.multifamily) && is(s[56], d?.industrial))) return false;
  d = e.landQueue;
  if (s[57] !== (d ? 1 : 0) || !(is(s[58], d?.office) && is(s[59], d?.retail) && is(s[60], d?.multifamily) && is(s[61], d?.industrial))) return false;
  d = e.rentIdx;
  if (s[62] !== (d ? 1 : 0) || !(is(s[63], d?.office) && is(s[64], d?.retail) && is(s[65], d?.multifamily) && is(s[66], d?.industrial))) return false;
  d = e.effRentIdx;
  if (s[67] !== (d ? 1 : 0) || !(is(s[68], d?.office) && is(s[69], d?.retail) && is(s[70], d?.multifamily) && is(s[71], d?.industrial))) return false;
  d = e.rentExp;
  if (s[72] !== (d ? 1 : 0) || !(is(s[73], d?.office) && is(s[74], d?.retail) && is(s[75], d?.multifamily) && is(s[76], d?.industrial))) return false;
  d = e.capRate;
  if (s[77] !== (d ? 1 : 0) || !(is(s[78], d?.office) && is(s[79], d?.retail) && is(s[80], d?.multifamily) && is(s[81], d?.industrial))) return false;
  d = e.capFit;
  if (s[82] !== (d ? 1 : 0) || !(is(s[83], d?.office) && is(s[84], d?.retail) && is(s[85], d?.multifamily) && is(s[86], d?.industrial))) return false;
  d = e.locRisk;
  if (s[87] !== (d ? 1 : 0) || !(is(s[88], d?.office) && is(s[89], d?.retail) && is(s[90], d?.multifamily) && is(s[91], d?.industrial))) return false;
  d = e.occupied;
  if (s[92] !== (d ? 1 : 0) || !(is(s[93], d?.office) && is(s[94], d?.retail) && is(s[95], d?.multifamily) && is(s[96], d?.industrial))) return false;
  d = e.absorb12;
  if (s[97] !== (d ? 1 : 0) || !(is(s[98], d?.office) && is(s[99], d?.retail) && is(s[100], d?.multifamily) && is(s[101], d?.industrial))) return false;
  d = e.turnMeas;
  if (s[102] !== (d ? 1 : 0) || !(is(s[103], d?.office) && is(s[104], d?.retail) && is(s[105], d?.multifamily) && is(s[106], d?.industrial))) return false;
  d = e.pool;
  if (s[107] !== (d ? 1 : 0) || !(is(s[108], d?.office) && is(s[109], d?.retail) && is(s[110], d?.multifamily) && is(s[111], d?.industrial))) return false;
  d = e.darkSf;
  if (s[112] !== (d ? 1 : 0) || !(is(s[113], d?.office) && is(s[114], d?.retail) && is(s[115], d?.multifamily) && is(s[116], d?.industrial))) return false;
  d = e.landSigma;
  if (s[117] !== (d ? 1 : 0) || !(is(s[118], d?.office) && is(s[119], d?.retail) && is(s[120], d?.multifamily) && is(s[121], d?.industrial))) return false;
  d = e.filed;
  if (s[122] !== (d ? 1 : 0) || !(is(s[123], d?.office) && is(s[124], d?.retail) && is(s[125], d?.multifamily) && is(s[126], d?.industrial))) return false;
  d = e.planRho;
  if (s[127] !== (d ? 1 : 0) || !(is(s[128], d?.office) && is(s[129], d?.retail) && is(s[130], d?.multifamily) && is(s[131], d?.industrial))) return false;
  return true;
}
const LAND_FAST: boolean = (() => {
  const base = (): Record<string, unknown> => {
    const e: Record<string, unknown> = {};
    let n = 1;
    for (const k of LAND_SCALARS) e[k] = n++;
    for (const k of LAND_DICTS) { const d: Record<string, unknown> = {}; for (const u of LAND_CLASSES) d[u] = n++; e[k] = d; }
    return e;
  };
  const snap = new Array(LAND_MKT_LEN);
  landMarketRead(base() as unknown as Econ, snap, false);
  if (!landMarketSame(base() as unknown as Econ, snap)) return false;
  const moved = (f: (e: Record<string, unknown>) => void): boolean => { const e = base(); f(e); return !landMarketSame(e as unknown as Econ, snap); };
  for (const k of LAND_SCALARS) if (!moved((e) => { e[k] = -1; })) return false;
  for (const k of LAND_DICTS) {
    if (!moved((e) => { e[k] = undefined; })) return false;
    for (const u of LAND_CLASSES) if (!moved((e) => { (e[k] as Record<string, unknown>)[u] = -1; })) return false;
  }
  return true;
})();
/**
 * Whether the unrolled compare is in use. When a field is added to the lists
 * and not to `landMarketSame` (or the positions drift), LAND_FAST quietly goes
 * false and every land read takes the loop: the same prices, slower. It did,
 * from the commit that added `tenderExp` until 2026-12-12 (~2% of a late
 * month). test/land-fast.mjs, in CI, fails when it is off.
 */
export const landFastOn = (): boolean => LAND_FAST;

/**
 * WHAT EVERY LOT'S RESIDUAL SHARES WHILE THE MARKET STANDS STILL. Valid only
 * while `landMarketMatches` holds and for this one econ object — landPsfNow
 * drops it the moment either changes. `underwritingEcon` reads only fields in
 * that list (rentIdx, effRentIdx, rentExp, capRate) and prototypes the
 * econ it was handed, so it is the same object's worth of numbers each time.
 * The volume desk's quote reads the market (creditIdx, phase, indexRate,
 * constructionAppetite, cityVac, structTight — all in the list) and the
 * programme's four shares, and nothing else: with no hold limit passed, the
 * cost it is handed never enters it.
 */
type LandCtx = {
  econ: Econ;
  uw: Map<number, Econ>;
  quotes: { o: number; r: number; m: number; i: number; q: ConstructionQuote }[];
};
let LAND_CTX: LandCtx | null = null;
function ctxUnderwriting(ctx: LandCtx, econ: Econ, rentMult: number): Econ {
  let uw = ctx.uw.get(rentMult);
  if (!uw) { uw = underwritingEcon(econ, rentMult); ctx.uw.set(rentMult, uw); }
  return uw;
}
function ctxQuote(ctx: LandCtx, econ: Econ, mix: UseMix): ConstructionQuote {
  const o = mix.office ?? 0, r = mix.retail ?? 0, m = mix.multifamily ?? 0, i = mix.industrial ?? 0;
  for (const c of ctx.quotes) {
    if (Object.is(c.o, o) && Object.is(c.r, r) && Object.is(c.m, m) && Object.is(c.i, i)) return c.q;
  }
  const q = marketConstructionQuote(econ, mix, 0);
  if (ctx.quotes.length >= 256) ctx.quotes.length = 0;
  ctx.quotes.push({ o, r, m, i, q });
  return q;
}

function landLotMatches(m: LandMemoEntry, rec: ParcelRecord): boolean {
  return Object.is(m.lotArea, rec.lotArea) && Object.is(m.farMaxComm, rec.farMaxComm)
    && Object.is(m.farMaxRes, rec.farMaxRes) && Object.is(m.zoneDist, rec.zoneDist)
    && Object.is(m.demandScore, rec.demandScore) && Object.is(m.landPsf, rec.landPsf)
    && Object.is(m.district, rec.district) && Object.is(m.yearBuilt, rec.yearBuilt)
    && Object.is(m.cornice, rec.cornice) && Object.is(m.maturity, rec.maturity)
    // THE LOT UNDER A BUILDING IS NOT THE BUILDING (2026-12-12). A vacant lot earns its car park while it waits
    // (interimValuePsf) and a built one does not, so the price reads the class and the floor area; the key did
    // not, and the bare lot under a building (a leasehold's ground, a leased fee: holdingValueParts) was served
    // the building's price or the other way round, by which was asked first. Found by the Rust port's replay
    // (RUST_PORT_PLAN.md), whose land kernel reads both. The product and the ground are read too (landPsf's lot).
    && Object.is(m.class, rec.class) && Object.is(m.bldgArea, rec.bldgArea)
    && Object.is(m.product, rec.product) && Object.is(m.ground, rec.siteAt?.ground);
}

export function landRead(rec: ParcelRecord, econ: Econ): LandRead {
  // THE SAME PURE-PERFORMANCE MEMO as `landPsfNow`, for the whole read (both
  // bids and the scheme): firms, the comps desk, the order book and the map
  // ask for the same lot's read many times a month, and every ask ran two full
  // residuals with no cache under them. Valid on exactly the same read-set —
  // the market fields in `landMarketMatches` and the lot fields in
  // `landLotMatches` — and cleared together with the price memo, so it can
  // never serve a number a fresh read would not give. Callers only read it.
  const m = landMemoFor(rec, econ);
  if (m.read) return m.read;
  const read = readLand(rec, econ, true, LAND_CTX, m);
  m.read = read;
  return read;
}

/**
 * THE LAND READ FOR A RECORD THAT IS NOT THE LOT'S OWN — a hypothetical
 * envelope (zoning.ts varianceUse asks "what would a builder pay here at the
 * FAR I am applying for?"). landRead's arithmetic without the lot memo: the
 * memo is keyed by bbl, so feeding it a what-if record would evict the lot's
 * real read and recompute it on the next map paint. LAND_CTX caches only
 * market-level underwriting and construction quotes, so the numbers are the
 * ones landRead would give the same record.
 */
export function landReadAsIf(rec: ParcelRecord, econ: Econ): LandRead {
  syncLandMemos(econ);
  return readLand(rec, econ, true, LAND_CTX);
}

/**
 * HOW MUCH EVIDENCE THE INCOME APPROACH IS WORTH, in land prints: three.
 * An appraiser reconciling a residual against comparable sales gives the
 * comps the governing weight once there is a market of them, and the
 * residual the governing weight when there is not; three recent arm's-length
 * prints in a district are where the two weigh the same. Three is the
 * comps desk's own line between a market and an anecdote ("one sale is an
 * anecdote, two is a coincidence", comps.ts) — a stated shape, not fitted.
 */
export const LAND_CREDIBILITY = 3;

/**
 * `whole` false is for `landPsfNow`, which keeps only the price: the holder's
 * bid can only set the price when the builder's residual is not positive, so
 * on a lot that pencils the second residual is not run and `holder` comes back
 * as 0. The price is the same number either way.
 */
function readLand(rec: ParcelRecord, econ: Econ, whole: boolean, ctx: LandCtx | null, memo?: LandMemoEntry): LandRead {
  // LOCATION PRICES DIRT AT THE LEVEL, NOT ONLY IN THE CYCLE.
  //
  // Demand used to enter only as a multiplier on `cycleDev`, so a block that
  // gained thirty points of desirability put nothing on its land value in a
  // flat market. The level term is centred on the CITY'S OWN mean location
  // index: a better corner gains what a worse one gives up, and the aggregate
  // is not silently shifted by the choice of pivot.
  const mean = econ.locIdxMean ?? 0.62;
  const level = Math.max(0.35, 1 + 0.85 * (demandIdx(rec.demandScore) - mean));

  // THE PRICE OF DIRT IS WHAT THE RIGHT TO BUILD ON IT IS WORTH.
  //
  // A BUILDER's residual is what the finished building is worth less what it
  // costs to build less the margin the trade requires (see residualLandPsf).
  // That is the option's intrinsic value, and it is the price only when the
  // owner would build NOW: when V has reached the trigger V* (see LandOption).
  // Below the trigger the dirt trades on the option, which is worth more than
  // the residual (more than nothing where nothing pencils) because the right
  // to wait for the rent is itself worth something. The crossover, V = V*, is
  // where redevelopment starts, which is the most important line in a city.
  // (`memo` is the lot's memo entry: the residual is run at most once a market.)
  let core: ResidualCore;
  if (memo && memo.now !== undefined && residualGateHolds(memo.nowAt!, econ)) core = memo.now;
  else { core = residualCore(rec, econ, 1, ctx, memo ? schemeMemoFor(rec) : undefined); if (memo) { memo.now = core; memo.nowAt = LAND_GATE!; } }
  const scheme = core.best;
  const option = core.opt;
  const builder = scheme?.psf ?? 0;
  const ripe = !!option?.exercise && builder > 0;

  // THE HOLDER: WHAT THE DIRT IS WORTH TO AN OWNER WHO WAITS (2026-11-20).
  //
  // Where the owner would rather wait, the dirt is worth what it earns while
  // it waits — a surface car park, the commonest interim use
  // (`interimValuePsf`) — plus the option to give
  // that up for a building later (residualCore: K includes the car park
  // forgone, and the option is struck net of the tax and insurance the wait
  // costs). Capozza & Helsley 1989. Both halves move with the town: a slump
  // lowers V and the office rent and fill the car park is priced off, and
  // the holder's number falls with them. Nothing here is a floor.
  const interimPsf = option?.interimPsf ?? interimValuePsf(rec, econ);
  const holder = ripe ? 0 : (option?.psf ?? 0) + interimPsf;
  void whole;
  // what the income approach says the dirt is worth: the builder's residual
  // where it would build now (the best option and the best residual can be
  // different schemes; the higher is the price), the holder's number where not
  const income = ripe ? Math.max(builder, option?.psf ?? 0) : holder;
  const incomeWho: LandRead["winner"] = ripe ? "builder" : "holder";

  // THE COMPARABLE SALES: WHAT DIRT NEARBY HAS ACTUALLY FETCHED.
  //
  // A lot's price is discovered, not stamped: the residual (income approach)
  // reconciled with what lots in the same district have recently sold for
  // (sales comparison). The comps desk (comps.ts tickLandComps) reads every
  // arm's-length land print in the district as its price over that lot's own
  // income approach the day it closed — the comparable adjusted for its
  // highest and best use, so a lot a builder could use is not carried at its
  // price to the lot beside it that nobody can build on (2026-12-08; it was
  // price per foot of zoned envelope, which carried the few ripe lots that
  // sold to every lot in the district: see comps.ts) — weighted by how
  // recent it is. Here that ratio is applied to this lot's own income
  // approach. Its weight is how much evidence there is (`w`, recent prints
  // counted at full weight and fading over a year's half-life); the income
  // approach carries LAND_CREDIBILITY prints' worth (comps.ts). So a district
  // that trades often prices off its trades, one nobody has bought in for
  // years prices off what can be built and what waiting is worth, and land
  // the buyers have walked away from loses its comps as they age — no floor
  // holds it up. (Bühlmann credibility: w / (w + k).)
  //
  // THE MAP'S STAMP IS THE FIRST COMP AND ONLY THE FIRST. Before any dirt
  // has traded, the town still has a land market: the opening broker survey
  // (propmarket.ts openingLandSurvey) read at the generator's location
  // texture (`texture`, stamp x landIdx x the level of the day). It stands as
  // one district's worth of prints dated at the opening and ages like any
  // print (`landSeedW`, comps.ts); it is never a floor under the price, and
  // after a few years it is gone. It used to be a floor at 0.30 x itself,
  // and it set the price of 59% of the vacant lots.
  const texture = rec.landPsf * econ.landIdx * level * envelopeRealisation(rec) * (econ.cpi ?? 1) * (econ.priceLevel ?? 1);
  // (The 0.30 is the unit the land index is kept in — propmarket.ts reads
  // every land print as a level per unit of exactly this number — so it
  // cancels: the opening survey sets landIdx to what the street's builders
  // and land funds bid per unit of it, and `seed` is that bid, spread across
  // the map by the stamp. It only matters where the survey drew too few bids
  // to read, and then only until the seed has aged out.)
  const seed = texture * 0.30;
  const wSeed = econ.landSeedW ?? LAND_CREDIBILITY;
  const lc = econ.landComps?.[rec.district ?? "—"];
  const sales = lc && lc.r > 0 && income > 0 ? lc.r * income : 0;
  const wSales = sales > 0 ? lc!.w : 0;
  const wS = seed > 0 ? wSeed : 0;
  const wTot = wSales + wS + LAND_CREDIBILITY;
  let base = (wSales * sales + wS * seed + LAND_CREDIBILITY * income) / wTot;
  // which piece of evidence carried the most of the price
  let winner: LandRead["winner"] = incomeWho;
  {
    const parts: [LandRead["winner"], number][] = [[incomeWho, LAND_CREDIBILITY * income], ["sales", wSales * sales], ["texture", wS * seed]];
    let top = -Infinity;
    for (const [k, v] of parts) if (v > top) { top = v; winner = k; }
  }
  return {
    psf: base,
    builder, holder, income, texture: seed,
    sales, salesW: wSales, seedW: wS,
    winner,
    scheme,
    option,
  };
}

export function landValue(rec: ParcelRecord, econ: Econ): number {
  return rec.lotArea * landPsfNow(rec, econ);
}

/**
 * BUYING A BUILDING EMPTY.
 *
 * There is no legal way to knock down an occupied building, and waiting out a
 * rent roll takes a decade. So you buy the leases: every sitting tenant is
 * offered the whole remaining value of their contract, plus a quarter again on
 * top for the inconvenience of moving a business they did not want to move.
 *
 * The premium is what makes this a decision rather than a button. A building
 * full of leases with eight years to run costs a fortune to empty, which is
 * precisely why the site under a well-let building is worth less than the site
 * under a half-empty one — and why the buildings that get redeveloped in real
 * cities are the ones whose leases were about to roll anyway.
 */
export const BUYOUT_PREMIUM = 1.25;

/**
 * WHAT IT COSTS TO HAND OVER A STANDING BUILDING AS A CLEAR SITE: the leases
 * bought out (the remaining rent on each and the premium, leasing.ts
 * buyOutTenants) and the flats emptied (a year of their rent at the same
 * premium), at today's roll. The demolition is landAppraisalFloor's.
 */
export function vacantPossessionCost(rec: ParcelRecord, econ: Econ, h: Holding, month: number): number {
  let c = 0;
  for (const t of h.tenants ?? []) {
    if (t.defaulted) continue;
    c += (t.rentPsf * t.sf / 12) * Math.max(0, t.endM - month) * BUYOUT_PREMIUM;
  }
  const resSf = useRentableSf(rec, "multifamily") * (h.occ ?? 0);
  if (resSf > 0) c += resSf * useRentPsfYr(rec, econ, h.condition, "multifamily", h.condIdx) * BUYOUT_PREMIUM;
  return c;
}

/**
 * WHAT A STANDING BUILDING CANNOT FALL BELOW: the site it stands on, as a
 * buyer would get it — the land, less taking the building down (proforma.ts
 * wreckCost, the cost the Build desk and the redevelopment test charge) and
 * less clearing it (`clearing`, vacantPossessionCost: the leases bought out).
 *
 * This was the land x 0.92, a flat "demolition allowance": a different answer
 * from the one development gives the same question (dev.ts demolitionCost,
 * and the redevelopment test income < land - demolition), and it ignored the
 * leases altogether, so a fully let building was floored at the price of the
 * empty site under it.
 *
 * A building in its first lease-up is not a demolition candidate: nobody
 * knocks down a tower that opened this month, so its floor is the whole site
 * (the weight is leaseUpWeight: 1 through the market's lease-up span, fading
 * to 0 at twice it, so the costs of clearing arrive as the fabric ages rather
 * than as a step the day a window closes).
 */
export function landAppraisalFloor(rec: ParcelRecord, econ: Econ, inLeaseUp: boolean | number, clearing = 0): number {
  const land = landValue(rec, econ);
  const w = typeof inLeaseUp === "number" ? clamp(inLeaseUp, 0, 1) : inLeaseUp ? 1 : 0;
  const toClear = rec.class !== "land" && rec.bldgArea > 0 ? wreckCost(rec.bldgArea, econ.costIdx) + clearing : 0;
  return Math.max(0, land - (1 - w) * toClear);
}

/**
 * Rent by grade. good : standard = 1.20 against a Class A premium over lower
 * grades of ~25% (Savills, late 2023; 25.5% over Class B, Q1 2026, ConnectCRE)
 * [S~]. The worn and obsolete steps below standard are still judgements [K].
 */
export const CONDITION_RENT_MULT: Record<Condition, number> = {
  obsolete: 0.62, worn: 0.82, standard: 1.0, good: 1.2,
};

/**
 * HOW WELL IT WAS BUILT, on the rent.
 *
 * Condition is the grade of the plant today. Specification is the bones —
 * slab-to-slab, curtain wall, plant room — and it is permanent. Day-one rent
 * used to ignore spec entirely: every new building opened "good", so the
 * specification slider moved cost ±31% and rent not at all. That is not a
 * quality decision, it is a tax on building well.
 *
 * Class A over Class B asking rents in US office run ~25-40% in the broker
 * surveys (CBRE / JLL quarterly, 2015-2024), but much of that gap is location
 * and age. Holding the submarket fixed — the hedonic office-rent studies, and
 * the like-for-like A-vs-B spreads inside one CBD — leaves roughly 10-20%
 * for the building itself, with trophy over commodity at the top of that.
 * Condition is priced separately (CONDITION_RENT_MULT), so this is only the
 * permanent part: ±15% at the extremes of spec, +11% for "Signature" (0.88),
 * −7% for "Box" (0.28). Calibrated against that band, not tuned to an arm.
 * (It was ±10%, off a cited 8-15% that was the unadjusted multifamily gap;
 * measured with `pnpm spec-arms`, every dollar of spec then bought 44¢ of
 * value and the cheapest building was always the right one.)
 */
export function specRentMult(spec = 0.5, use?: BuiltClass): number {
  return 1 + (use ? SPEC_RENT_SLOPE[use] : 0.30) * (spec - 0.5);
}
/**
 * ...AND IT IS NOT THE SAME IN EVERY CLASS (2026-12-05). One slope served
 * all four, so a Trophy (spec 0.95) let for 13.5% over a Standard (0.5) at
 * the same address whatever it was. The slope is now the class's own, set
 * so Trophy over Standard at one address matches the class's
 * location-controlled spread (Trophy over Standard = 0.45 x slope):
 *  - office 0.44 (+20%): trophy runs 25-40% over Class A in the broker
 *    surveys (Newmark; Colliers Q2 2024: Sacramento A+ +35%, Manhattan
 *    post-2000 +33%), much of it address and height; Colliers' Chicago
 *    trophy high floors run $6-10 over average Class A (13-22%) — about a
 *    fifth is the building's [S~];
 *  - flats 0.40 (+18%): Class A over B 28% nationally (RealPage 2024), a
 *    median 13-22% inside one submarket by supply (RealPage Q3 2024) [S~];
 *  - industrial 0.27 (+12%): Class A over B 10-15% (RENX 2025 GTA by clear
 *    height, ~13%; GlobeSt 2018 10%); clear height 32'+ over 24' 15-25% [S~];
 *  - retail 0.30 (+13.5%), the old slope: a shop's rent is its trading area
 *    and its draw, and no source holding the trading area fixed was found
 *    [K: unchanged pending a source].
 */
export const SPEC_RENT_SLOPE: Record<BuiltClass, number> = { office: 0.44, multifamily: 0.40, industrial: 0.27, retail: 0.30 };

/**
 * THE FOUR WAYS TO BUILD. The spec number stays 0..1 underneath — saves,
 * gut renovations and every reader keep working on it — and the desk offers
 * four named points on it. Cost is `specCostMult` at each point, untouched.
 * BUILD_CLASS_PLAN.md. [K: the four points are a design choice.]
 */
export const BUILD_TIERS = [
  { key: "value" as const, label: "Value", spec: 0.15,
    blurb: "value-engineered box — cheapest to build, short-life plant, the weakest covenants" },
  { key: "standard" as const, label: "Standard", spec: 0.5,
    blurb: "what the street builds" },
  { key: "premium" as const, label: "Premium", spec: 0.75,
    blurb: "institutional grade — better skin, plant and lobby; long paper and the life company" },
  { key: "trophy" as const, label: "Trophy", spec: 0.95,
    blurb: "name-on-the-building — holds its tenants when the rest of the street empties" },
];
export type BuildTierKey = (typeof BUILD_TIERS)[number]["key"];
/** The tier a spec reads as — the nearest named point, so an odd saved spec still has a word. */
export function buildTier(spec = 0.5): (typeof BUILD_TIERS)[number] {
  let best = BUILD_TIERS[1];
  for (const t of BUILD_TIERS) if (Math.abs(t.spec - spec) < Math.abs(best.spec - spec)) best = t;
  return best;
}

/**
 * CHEAP PLANT WEARS OUT SOONER. Value-engineered systems are the point of a
 * value build: packaged rooftop units instead of a central plant, single-ply
 * membrane instead of a long-life roof, a thinner skin. Their replacement
 * cycles run roughly 15-20 years against 25-30 for institutional grade
 * (BOMA / RSMeans life-cycle tables), i.e. about 1.3x the replacement
 * frequency at the bottom of the scale and ~0.75x at the top. A shape
 * parameter, set against those cycles, not tuned to an arm. The capital
 * plan cheque already scales with wear, so this lands on the capex line by
 * itself — and so does what a buyer pays for it (`capRateFor`).
 */
export function specWearMult(spec = 0.5): number {
  return Math.max(0.75, Math.min(1.3, 1 + 0.6 * (0.5 - spec)));
}

/**
 * WHERE A NEW BUILDING OPENS. New is not the same as good: a value box is new
 * and ordinary on day one — basic finishes, a lobby that is a corridor — and
 * it opens low in the "good" band rather than at the top of it. Standard opens
 * where every delivery used to (0.945); trophy at the top. Capped by the
 * ceiling the bones allow.
 */
export function openingCondIdx(spec = 0.5): number {
  const x = Math.max(0, Math.min(1, spec));
  // At and above market spec this is exactly the old 0.90 + 0.09 x spec.
  return x >= 0.5 ? 0.90 + 0.09 * x : 0.80 + 0.29 * x;
}

/**
 * THE BUILDING SCORE, 0-100, and the letter the street uses for it.
 *
 * The BUILDING only — location is priced on its own (`locationRentMult`,
 * the credit draw, the cap spread), and folding it in here would count it
 * twice. Three parts:
 *   structure       40  the bones you built (spec) — permanent
 *   condition       35  the plant and finishes today (condIdx)
 *   competitiveness 25  how new it is against the city's own stock in that
 *                       use — falls as the building ages and better space
 *                       delivers around it, without the owner doing anything
 * The letter is a reading of the score; anything that should slide reads the
 * score, and only yes/no gates read the letter.
 */
export type BuildingGrade = "Trophy" | "A" | "B" | "C";
export interface BuildingScore { score: number; structure: number; condition: number; competitiveness: number; grade: BuildingGrade }
export function buildingScore(
  rec: { yearBuilt: number; buildSpec?: number; grades?: BuildGrades; class?: string },
  h: { condIdx?: number } | null | undefined,
  s: { month: number; stockVintage?: Partial<Record<BuiltClass, number>>; deedCond?: Record<string, { q: number; m: number }> },
): BuildingScore {
  const spec = bonesSpec(rec);
  const structure = 40 * Math.max(0, Math.min(1, spec));
  const idx = h?.condIdx ?? streetCondIdxAt(s, rec as ParcelRecord);
  const condition = 35 * Math.max(0, Math.min(1, (idx - 0.20) / 0.77));
  const year = START_YEAR + Math.floor(s.month / 12);
  const age = year - (rec.yearBuilt || year);
  const cls = (rec.class ?? "office") as BuiltClass;
  const stockAge = year - (s.stockVintage?.[cls] ?? year - 40);
  // A logistic on age against the stock: a delivery reads ~24, a building as
  // old as the average reads 12.5, one a generation older than it ~3. The
  // 10-year scale is how fast a new building stops being "the new one" in a
  // broker's book — a shape parameter.
  const competitiveness = 25 / (1 + Math.exp((age - stockAge) / 10));
  const score = Math.round(structure + condition + competitiveness);
  return {
    score, grade: buildingGrade(score),
    structure: Math.round(structure), condition: Math.round(condition), competitiveness: Math.round(competitiveness),
  };
}
/**
 * THE ONE NUMBER A TENANT SHOPS ON, 1-100 (TENANT_TIERS_PLAN.md).
 *
 * A tenant does not weigh a building's spec, its plant, its age and its
 * corner one at a time; it forms one view of how good the space is and then
 * asks what it costs. That view is a blend of the land (`demandScore`, the
 * address) and the building (`buildingScore`: bones, condition, how new it is
 * against the city's stock) — and the address is the bigger part of it in
 * every class (owner, 2026-10-15). Measured across a town's standing stock
 * before weighting: log rent tracked the address at r = 0.94 for offices,
 * 0.89 for flats and retail, and the building at 0.18 / 0.33 / 0.16 — the
 * market prices location first. Industrial is the one class where the
 * building nearly matches it (0.48 against 0.53: clear height, doors, the
 * slab), so it is the closest to even. A 50/50 blend ranked a score-64 office
 * on a demand-48 corner above a score-57 one on a demand-77 corner that let
 * for $3/sf more; at these weights the order is the market's.
 * [K: chosen against the measured correlations above, not fitted.]
 */
export const SCORE_LOC_WEIGHT: Record<BuiltClass, number> = { office: 0.7, retail: 0.8, multifamily: 0.65, industrial: 0.55 };
export function overallScore(rec: ParcelRecord, econ: Econ, use?: BuiltClass, condIdx?: number): number {
  const cls = (use ?? rec.class) as BuiltClass;
  const w = SCORE_LOC_WEIGHT[cls] ?? 0.5;
  const ctx = econ.tierCtx;
  const b = ctx && rec.class !== "land" && rec.bldgArea
    ? buildingScoreOf(rec, condIdx, ctx)
    : 50;
  return Math.max(1, Math.min(100, w * locScoreOf(rec, cls) + (1 - w) * b));
}
/** The address half of `overallScore`, 0-100: the lot's demand score (a shop's on its walk-in draw). */
export function locScoreOf(rec: ParcelRecord, use?: BuiltClass): number {
  const cls = (use ?? rec.class) as BuiltClass;
  const dem = cls === "retail" ? retailDemandOf(rec) : rec.demandScore;
  return Math.max(0, Math.min(100, dem ?? 50));
}
/** The location band a lot's address sits in (bands.ts `locBands`). */
export const locBandOf = (rec: ParcelRecord, use?: BuiltClass) => Math.max(0, Math.min(N_BANDS - 1, Math.floor(locScoreOf(rec, use) / 10)));
/**
 * THE ONE NUMBER, AND WHAT IT IS MADE OF (2026-11-18) — for the listing card.
 * `score` is `overallScore` itself, the number tenants shop on; the parts are
 * its own inputs, read the same way: the address (`location`, retail on its
 * walk-in draw), the building (`buildingScore`: bones, condition, newness
 * against the town's stock, and its letter) and the address's weight in the
 * blend. Nothing here is a second opinion of the building; it is the first
 * one, shown.
 */
export interface ScoreParts {
  score: number; location: number; locWeight: number;
  building: BuildingScore | null;
}
/**
 * THE SCORE CARD, EVERY LINE OUT OF 100 (BUILDING_QUALITY_PLAN.md §4.1). The
 * same arithmetic as `overallScore` and `buildingScore`, read so a player can
 * follow it: each line 0-100 beside its weight. Bones 0-40, condition 0-35 and
 * newness 0-25 points are the same numbers as 0-100 x 40/35/25%. Nothing here
 * is a second opinion; the weights are the score's own.
 * [D: buildingScore's 40 / 35 / 25 points over 100.]
 */
export const BUILDING_WEIGHTS = { bones: 0.40, condition: 0.35, newness: 0.25 } as const;
export interface ScoreCard {
  overall: number;
  location: number; locWeight: number;
  /** null on a lot or a building the score has no clock for */
  building: null | {
    score: number; grade: BuildingGrade;
    bones: number; condition: number; newness: number;
    /** the year the building went up, and the year the city's average building of its use did */
    built: number; stockYear: number | null;
  };
}
/** A condition index (0-1) on the card's 0-100 scale: the score's own reading of it (0.20 reads 0, 0.97 reads 100). */
export function condScore100(idx: number): number { return 100 * Math.max(0, Math.min(1, (idx - 0.20) / 0.77)); }
export function scoreCard(rec: ParcelRecord, econ: Econ, use?: BuiltClass, condIdx?: number): ScoreCard {
  const sp = scoreParts(rec, econ, use, condIdx);
  const ctx = econ.tierCtx;
  let building: ScoreCard["building"] = null;
  if (ctx && rec.class !== "land" && rec.bldgArea) {
    const cls = (use ?? rec.class) as BuiltClass;
    const year = START_YEAR + Math.floor(ctx.month / 12);
    const vintage = ctx.vintage?.[cls];
    const idx = condIdx ?? streetCondIdxAt({ month: ctx.month }, rec);
    const age = year - (rec.yearBuilt || year);
    const stockAge = year - (vintage ?? year - 40);
    const bs = buildingScore(rec, condIdx !== undefined ? { condIdx } : null, { month: ctx.month, stockVintage: ctx.vintage });
    building = {
      score: bs.score, grade: bs.grade,
      bones: Math.round(100 * Math.max(0, Math.min(1, bonesSpec(rec)))),
      condition: Math.round(condScore100(idx)),
      newness: Math.round(100 / (1 + Math.exp((age - stockAge) / 10))),
      built: rec.yearBuilt || year, stockYear: vintage !== undefined ? Math.round(vintage) : null,
    };
  }
  return { overall: sp.score, location: sp.location, locWeight: sp.locWeight, building };
}
/**
 * WHAT LOWERED NEWNESS (BUILDING_QUALITY_PLAN.md PR 10). Newness is this
 * building's age against the city's stock of its use (sim.ts
 * stampStockVintage, sf-weighted, city-wide), so what moves it down is the
 * newer buildings of the same use that open: here they are by name, newest
 * first, from the deliveries the engine records (s.built). `since` is a year.
 */
export function newerStock(s: GameState, parcels: ParcelTable, rec: { bbl?: string; class: string; yearBuilt: number }, since: number, limit = 3): { n: number; sf: number; latest: { bbl: string; address: string; year: number }[] } {
  const all: { bbl: string; address: string; year: number; sf: number }[] = [];
  for (const [bbl, b] of Object.entries(s.built ?? {})) {
    const r = b as { class?: string; bldgArea?: number; yearBuilt?: number };
    if (bbl === rec.bbl || r.class !== rec.class || !r.bldgArea || !r.yearBuilt) continue;
    if (r.yearBuilt < since || r.yearBuilt <= rec.yearBuilt) continue;
    all.push({ bbl, address: resolveRec(parcels, s, bbl)?.address ?? bbl, year: r.yearBuilt, sf: r.bldgArea });
  }
  all.sort((a, b) => b.year - a.year || b.sf - a.sf || (a.bbl < b.bbl ? -1 : 1));
  return { n: all.length, sf: all.reduce((a, x) => a + x.sf, 0), latest: all.slice(0, limit).map(({ bbl, address, year }) => ({ bbl, address, year })) };
}
export function scoreParts(rec: ParcelRecord, econ: Econ, use?: BuiltClass, condIdx?: number): ScoreParts {
  const cls = (use ?? rec.class) as BuiltClass;
  const ctx = econ.tierCtx;
  const dem = cls === "retail" ? retailDemandOf(rec) : rec.demandScore;
  const building = ctx && rec.class !== "land" && rec.bldgArea
    ? buildingScore(rec, condIdx !== undefined ? { condIdx } : null, { month: ctx.month, stockVintage: ctx.vintage })
    : null;
  return {
    score: Math.round(overallScore(rec, econ, use, condIdx)),
    location: Math.round(Math.max(0, Math.min(100, dem ?? 50))),
    locWeight: SCORE_LOC_WEIGHT[cls] ?? 0.5,
    building,
  };
}
/**
 * `buildingScore(...).score` behind a one-entry memo on exactly what it reads
 * — the record's year, spec and class, the condition index, the clock and the
 * class's stock vintage. A pro forma scores the same paper building three
 * times per use; this is the same number without the three allocations.
 * [M: not a parameter — a memo cell; NaN is empty.]
 */
const BSCORE = { grades: undefined as unknown, yearBuilt: NaN as unknown, buildSpec: NaN as unknown, cls: NaN as unknown, condIdx: NaN as unknown, month: NaN as unknown, vintage: NaN as unknown, score: 0 };
function buildingScoreOf(rec: ParcelRecord, condIdx: number | undefined, ctx: NonNullable<Econ["tierCtx"]>): number {
  const m = BSCORE;
  const vintage = ctx.vintage?.[(rec.class ?? "office") as BuiltClass];
  if (m.grades === rec.grades && Object.is(m.yearBuilt, rec.yearBuilt) && Object.is(m.buildSpec, rec.buildSpec) && Object.is(m.cls, rec.class)
    && Object.is(m.condIdx, condIdx) && Object.is(m.month, ctx.month) && Object.is(m.vintage, vintage)) return m.score;
  const score = buildingScore(rec, condIdx !== undefined ? { condIdx } : null, { month: ctx.month, stockVintage: ctx.vintage }).score;
  m.grades = rec.grades; m.yearBuilt = rec.yearBuilt; m.buildSpec = rec.buildSpec; m.cls = rec.class;
  m.condIdx = condIdx; m.month = ctx.month; m.vintage = vintage; m.score = score;
  return score;
}

/**
 * THE STREET'S STOCK BY SCORE, IN TEN-POINT BANDS — bookkeeping, not tiers:
 * a tenant and a building each carry their exact score, and every reader
 * below interpolates across bands, so a 74 and a 76 are the same market.
 * [M: ten-point bands of a 0-100 score.]
 */
export const N_BANDS = 10;
export const bandCenter = (b: number) => b * 10 + 5;
/** Kernel weight of band `b` for a score — how much of that band's market a building at `score` is in. */
function bandW(score: number, b: number): number {
  const d = (score - bandCenter(b)) / 7;
  return Math.exp(-0.5 * d * d);
}
/**
 * All ten `bandW(score, b)`, for the last few scores asked — the readers below
 * ask the same scores in runs, and a rent read alternates two of them (the
 * address's, `locSwingOf`, and the building's, `scoreRentMult`), which a single
 * cell missed every time (perf, 2026-12-07; the same numbers). A returned
 * kernel is valid until KERNEL_N more scores have been asked.
 */
const KERNEL_N = 4; // [M] cache slots: rent reads alternate between two scores, four covers both with room
const KERNELS: Float64Array[] = Array.from({ length: KERNEL_N }, () => new Float64Array(N_BANDS));
const KERNEL_AT: number[] = new Array(KERNEL_N).fill(NaN);
const KERNEL_SET: boolean[] = new Array(KERNEL_N).fill(false);
let KERNEL_NEXT = 0;
function bandKernel(score: number): Float64Array {
  for (let i = 0; i < KERNEL_N; i++) if (KERNEL_SET[i] && Object.is(KERNEL_AT[i], score)) return KERNELS[i];
  const i = KERNEL_NEXT; KERNEL_NEXT = (i + 1) % KERNEL_N;
  const k = KERNELS[i];
  for (let b = 0; b < N_BANDS; b++) k[b] = bandW(score, b);
  KERNEL_AT[i] = score; KERNEL_SET[i] = true;
  return k;
}
/** The street's vacancy around a score (kernel over the bands); absent bands, the street's or the city's. */
export function scoreVacOf(econ: Econ, use: BuiltClass, score: number): number {
  const bk = econ.bands?.[use];
  const fallback = econ.streetVac?.[use] ?? econ.cityVac?.[use] ?? openingVac(use);
  if (!bk) return fallback;
  let st = 0, oc = 0;
  const k = bandKernel(score);
  for (let b = 0; b < N_BANDS; b++) { const w = k[b]; st += w * bk.stock[b]; oc += w * bk.occ[b]; }
  return st > 0 ? Math.max(0, Math.min(0.9, 1 - oc / st)) : fallback;
}
/** The market's swing on rent around a score, around the premium the building always carries; 1 absent bands. */
export function scoreRentMult(econ: Econ, use: BuiltClass, score: number): number {
  const bk = econ.bands?.[use];
  if (!bk) return 1;
  let a = 0, w = 0;
  const k = bandKernel(score);
  const r = bk.read ?? bk.rent;
  for (let b = 0; b < N_BANDS; b++) { const x = k[b] * (bk.stock[b] > 0 ? 1 : 0); a += x * r[b]; w += x; }
  return w > 0 ? a / w : 1;
}

/**
 * THE MARKET'S SWING ON RENT AT AN ADDRESS, net of the quality bands' (bands.ts,
 * 2026-12-05): kernel over the location bands with evidence; 1 absent any.
 * The quality bands are keyed on `overallScore`, which is mostly the address,
 * so on their own they took up whatever the location table mispriced, and a
 * building built better moved up a band and paid for it in its neighbours'
 * mispricing. The address's correction now lives here, and the quality
 * bands read what is left: the price of the building.
 */
export function locSwingOf(econ: Econ, use: BuiltClass, loc: number): number {
  const lb = econ.locBands?.[use];
  if (!lb) return 1;
  let a = 0, w = 0;
  const k = bandKernel(loc);
  const r = lb.read ?? lb.rent;
  for (let b = 0; b < N_BANDS; b++) { const x = k[b] * (lb.w[b] > 0 ? 1 : 0); a += x * r[b]; w += x; }
  return w > 0 ? a / w : 1;
}
/** Both market swings on a building's rent: its address's and its quality's. */
export function swingOf(econ: Econ, rec: ParcelRecord, use: BuiltClass, score: number): number {
  return locSwingOf(econ, use, locScoreOf(rec, use)) * scoreRentMult(econ, use, score);
}

export function buildingGrade(score: number): BuildingGrade {
  return score >= 90 ? "Trophy" : score >= 72 ? "A" : score >= 50 ? "B" : "C";
}

/**
 * HOW FAST THE PLANT GOES OFF, per month, on a building of no particular age.
 *
 * Offices are the worst of it: lifts, air handling, risers, and a floorplate
 * that dates faster than the structure it sits in. Industrial is a shed and
 * barely moves. These are the numbers the decay in tickLeasing runs on, and
 * they are deliberately close to the 0.0024 the street already pays in
 * tickAssetManagement — the player and the firms are running the same model.
 */
/**
 * THE WEAR A `Fund` PLAN IS PRICED AGAINST — an ordinary building of no
 * particular age. The plan cheque scales with wear / COND_WEAR_REF, so a 1928
 * office eats more reserve than a 2015 shed and the bill says so. Calibrated
 * against the actual owned book so that Fund costs, to within a few basis
 * points, what the automatic plan cost before there was a choice.
 */
export const COND_WEAR_REF = 0.0038;
export const COND_DECAY: Record<BuiltClass, number> = {
  office: 0.0029, retail: 0.0026, multifamily: 0.0023, industrial: 0.0016,
};

/**
 * ONE MONTH OF WEAR on a building — the class's decay, faster on old bones
 * (up to +50% at 110 years) and on cheap plant (specWearMult). The monthly
 * tick in leasing.ts subtracts this from condIdx, and the capital plan bill
 * scales with it, so the Operations panel can quote that bill per plan.
 */
export function condWear(rec: ParcelRecord, q: number): number {
  const age = START_YEAR + Math.floor(q / 12) - rec.yearBuilt;
  return (COND_DECAY[rec.class as BuiltClass] ?? 0.0024)
    * (1 + Math.min(0.50, age / 220))
    * specWearMult(rec.buildSpec);
}

/** The capital plan's monthly cheque: CAP_PLAN_RATE a year of `repl`, what
 *  the building would cost to build again (dev.ts replacementCost: the plant,
 *  not the land under it), times the plan's multiplier, scaled by how fast
 *  this building wears. */
export function capPlanBillMo(repl: number, wear: number, mult: number): number {
  return Math.round((CAP_PLAN_RATE * mult * repl * (wear / COND_WEAR_REF)) / 12);
}

/** Where each grade begins. Condition is a READING of condIdx, not a state. */
export const COND_BANDS: [Condition, number][] = [["good", 0.78], ["standard", 0.52], ["worn", 0.34], ["obsolete", 0]];
/**
 * WHAT A BUILDING'S HARD COST BUYS, BY PART (BUILDING_QUALITY_PLAN.md phase
 * 5): the bones (substructure, frame, floors, core, the site and general
 * conditions with them), the roof, the facade (exterior enclosure), the
 * mechanicals (conveying, plumbing, HVAC, fire, electrical) and the lobby and
 * common-area interiors. UNIFORMAT II level-1 splits of RSMeans square-foot
 * models for a mid-rise office run about 37 / 3 / 16 / 32 / 12 [S~]. They are
 * the weights a building's one spec is read from when its parts were built to
 * different grades (specOfGrades), and how its hard cost divides by part.
 */
export const GRADE_KEYS = ["bones", "roof", "facade", "mech", "lobby"] as const;
export type GradeKey = (typeof GRADE_KEYS)[number];
export const GRADE_SHARE: Record<GradeKey, number> = { bones: 0.37, roof: 0.03, facade: 0.16, mech: 0.32, lobby: 0.12 }; // [S~] UNIFORMAT II / RSMeans office model
/** One spec for a building built part by part: the grades at their hard-cost shares. Five equal grades are that grade exactly. */
export function specOfGrades(g: BuildGrades): number {
  if (g.bones === g.roof && g.roof === g.facade && g.facade === g.mech && g.mech === g.lobby) return g.bones;
  let a = 0;
  for (const k of GRADE_KEYS) a += GRADE_SHARE[k] * g[k];
  return a;
}
/** What the bones were built to: the structure nothing short of a rebuild replaces. */
export function bonesSpec(rec: { buildSpec?: number; grades?: BuildGrades }): number { return rec.grades?.bones ?? rec.buildSpec ?? 0.5; }
/** What a part was built (or last replaced) to. */
export function partSpec(rec: { buildSpec?: number; grades?: BuildGrades }, k: PartId): number { return rec.grades?.[k] ?? rec.buildSpec ?? 0.5; }
/** Five grades all at one spec. */
export function gradesAt(spec: number): BuildGrades { return { bones: spec, roof: spec, facade: spec, mech: spec, lobby: spec }; }
/**
 * A PART'S SHARE OF THE MONTH'S WEAR at its own grade: the building's wear
 * (condWear, at the building's spec) times the part's share, rescaled from
 * the building's wear multiplier to the part's (specWearMult): a Value roof on
 * a Premium building goes sooner than the rest. One grade throughout: exactly
 * `wear × PART_WEAR[k]`.
 */
export function partWear(rec: { buildSpec?: number; grades?: BuildGrades }, k: PartId, wear: number): number {
  const ps = partSpec(rec, k), bs = rec.buildSpec ?? 0.5;
  return ps === bs ? wear * PART_WEAR[k] : wear * PART_WEAR[k] * specWearMult(ps) / specWearMult(bs);
}

/**
 * THE FOUR PARTS AND WHAT EACH WEIGHS IN CONDITION (BUILDING_QUALITY_PLAN.md
 * §4.2). Mechanicals carry the most because they are what the tenants in the
 * building live with every day (heat, cooling, lifts); the facade and the
 * lobby are the two first impressions; the roof is the one tenants rarely
 * see, and what it does is protect the other three.
 * [K: owner-approved weights, 2026-12-14; no hedonic source found that
 * splits a building's condition by system.]
 */
export const PART_IDS = ["roof", "facade", "mech", "lobby"] as const;
export type PartId = (typeof PART_IDS)[number];
export const PART_WEIGHT: Record<PartId, number> = { roof: 0.15, facade: 0.25, mech: 0.35, lobby: 0.25 };
export const PART_LABEL: Record<PartId, string> = { roof: "Roof", facade: "Facade", mech: "Mechanicals", lobby: "Lobby" };
/**
 * HOW LONG EACH PART LASTS at standard specification, in years: roof 20-25,
 * curtain wall and masonry facade 30-50 (sealants 15-20), HVAC plant and
 * lifts 20-25, lobby and common-area finishes 10-15 (Fannie Mae / Freddie Mac
 * PCA estimated-useful-life tables; BOMA; ASTM E2018 practice) [S~]. Build
 * quality scales every life the way it scales wear (specWearMult).
 */
export const PART_LIFE_Y: Record<PartId, number> = { roof: 25, facade: 35, mech: 25, lobby: 15 };
/**
 * EACH PART'S SHARE OF THE MONTH'S WEAR. A part goes off in proportion to
 * one over its life, scaled so the four together, at their weights, wear
 * exactly the building's `condWear`: the city does not age faster for having
 * parts, only unevenly — a lobby is tired long before the facade is. [D]
 */
const PART_WEAR_SUM = PART_IDS.reduce((a, k) => a + PART_WEIGHT[k] / PART_LIFE_Y[k], 0);
export const PART_WEAR: Record<PartId, number> = {
  roof: 1 / PART_LIFE_Y.roof / PART_WEAR_SUM, facade: 1 / PART_LIFE_Y.facade / PART_WEAR_SUM,
  mech: 1 / PART_LIFE_Y.mech / PART_WEAR_SUM, lobby: 1 / PART_LIFE_Y.lobby / PART_WEAR_SUM,
};
/** A part's life in months on this building: its standard life over the build's wear multiplier (a Value roof goes sooner, a Trophy one later). */
export function partLifeM(k: PartId, spec?: number): number { return Math.round(PART_LIFE_Y[k] * 12 / specWearMult(spec)); }
/**
 * WHERE A PART'S LIFE ENDS: the standard grade's floor (COND_BANDS
 * "standard", the same 0.52 a buyer's engineer prices deferred maintenance
 * down to, dev.ts CATCHUP_TO). Below it the part is past its useful life. [D]
 */
export const PART_END = 0.52;
/** What a part is when it is new on this building today: where the building opens, under the ceiling its age leaves (condCeiling). A job lands its part here. [D] */
export function partNew(rec: { yearBuilt: number; buildSpec?: number; grades?: BuildGrades }, month: number, k?: PartId): number {
  return Math.min(condCeiling(rec, month), openingCondIdx(k ? partSpec(rec, k) : rec.buildSpec));
}
/**
 * A PART'S EFFECTIVE AGE, in months: where its condition sits between new
 * (where this building opens) and the end of its life, read in years of that
 * life — the appraiser's "effective age", which is condition read as years
 * (The Appraisal of Real Estate, depreciation by the age-life method) [S~].
 * Read off the part's condition, so age and score can never disagree: a
 * neglected part is older than the calendar says, a well-kept one younger.
 */
export function partEffAgeM(rec: ParcelRecord, k: PartId, idx: number, month: number): number {
  const open = partNew(rec, month, k);
  const span = open - PART_END;
  return span > 0 ? Math.max(0, partLifeM(k, partSpec(rec, k)) * (open - idx) / span) : 0;
}
/** The month a part falls due: now, plus what is left of its life (now or earlier when it is past it). */
export function partDueM(rec: ParcelRecord, k: PartId, idx: number, month: number): number {
  return Math.round(month + partLifeM(k, partSpec(rec, k)) - partEffAgeM(rec, k, idx, month));
}
/**
 * ONE MONTH OF A PART'S WEAR UNDER MAINTAIN (BUILDING_QUALITY_PLAN.md §4.3):
 * its rated pace, new to the end of its life over its life (so its effective
 * age above runs one month a month), or the building's own wear share if that
 * is slower (a young building wears less than the tables). Defer is the full
 * share, `wear × PART_WEAR[k]`. No new number: lives and wear are both above.
 */
export function partMaintainedWear(rec: ParcelRecord, k: PartId, wear: number, month: number): number {
  const rated = Math.max(0, partNew(rec, month, k) - PART_END) / partLifeM(k, partSpec(rec, k));
  return Math.min(partWear(rec, k, wear), rated);
}
/**
 * A ROOF PAST ITS LIFE LEAKS (BUILDING_QUALITY_PLAN.md PR 7). Water through
 * the roof is what routine upkeep cannot keep up with: once the roof is past
 * its life, the three parts under it wear at the unmaintained rate however
 * the building is kept (the roof itself is still maintained). No new number:
 * the leak is the gap between the two rates this file already has. [D]
 */
export function roofLeaking(p: BuildingParts): boolean { return p.roof < PART_END; }
/** What a month of Maintain gives back to one part against the full wear: zero on Defer, and zero below a leaking roof. */
export function partUpkeepBack(rec: ParcelRecord, k: PartId, wear: number, month: number, leaking: boolean): number {
  if (leaking && k !== "roof") return 0;
  return partWear(rec, k, wear) - partMaintainedWear(rec, k, wear, month);
}
/**
 * ONE MONTH OF THE PARTS, as the monthly tick runs it (leasing.ts) and as the
 * capital plan's forecast runs it (capplan.ts): each part loses its share of
 * the month's wear; kept up, it gets back the difference to its rated pace,
 * unless the roof leaks. Clamped to [0.20, ceiling]. Mutates `p`.
 */
export function stepParts(rec: ParcelRecord, p: BuildingParts, wear: number, month: number, kept: boolean, ceil: number): void {
  const leaking = roofLeaking(p);
  for (const k of PART_IDS) {
    p[k] -= partWear(rec, k, wear);
    if (kept) p[k] += partUpkeepBack(rec, k, wear, month, leaking);
    p[k] = Math.max(0.20, Math.min(ceil, p[k]));
  }
}
/** The building's month of wear under Maintain: the parts' maintained wear at their weights (for a book that carries one condition). */
export function maintainedWear(rec: ParcelRecord, wear: number, month: number): number {
  let a = 0;
  for (const k of PART_IDS) a += PART_WEIGHT[k] * partMaintainedWear(rec, k, wear, month);
  return a;
}
/** Condition as the parts' weighted mean. Four equal parts are that number exactly, not its float re-sum. */
export function partsMean(p: BuildingParts): number {
  if (p.roof === p.facade && p.facade === p.mech && p.mech === p.lobby) return p.roof;
  let a = 0, w = 0;
  for (const k of PART_IDS) { a += PART_WEIGHT[k] * p[k]; w += PART_WEIGHT[k]; }
  return a / w;
}
/**
 * KEEP THE PARTS AND THE CONDITION NUMBER AS ONE. A holding without parts (an
 * old save, a new purchase, a delivery) gets all four at its condition. A
 * write to condIdx from elsewhere (a gut, a programme, a delivery) moves every
 * part by the same amount, inside [0.20, the building's ceiling]; then condIdx
 * is the parts' mean again. Returns the parts.
 */
export function syncParts(h: Pick<Holding, "condIdx" | "parts">, ceil: number, rec?: ParcelRecord, month?: number): BuildingParts {
  const c = h.condIdx ?? 0.6;
  // A BUILDING THAT ARRIVES WITHOUT ITS PARTS (an old save, a purchase): each
  // part is read off the same wear the building has had, at its own rate, so
  // a tired building's lobby is more tired than its facade — and their mean
  // is the building's condition. [D]
  if (!h.parts && rec && month !== undefined) {
    const gone = Math.max(0, Math.min(ceil, openingCondIdx(rec.buildSpec)) - c);
    const p = {} as BuildingParts;
    for (const k of PART_IDS) p[k] = Math.max(0.20, Math.min(ceil, Math.min(ceil, openingCondIdx(partSpec(rec, k))) - gone * PART_WEAR[k]));
    h.parts = p;
    const d = c - partsMean(p);
    if (d !== 0) for (const k of PART_IDS) p[k] = Math.max(0.20, Math.min(ceil, p[k] + d));
    h.condIdx = partsMean(p);
  }
  if (!h.parts) h.parts = { roof: c, facade: c, mech: c, lobby: c };
  const p = h.parts;
  const d = c - partsMean(p);
  if (d === 0) return p;
  // four equal parts follow the number exactly (no float re-sum)
  if (p.roof === p.facade && p.facade === p.mech && p.mech === p.lobby && c >= 0.20 && c <= ceil) {
    p.roof = p.facade = p.mech = p.lobby = c;
    return p;
  }
  {
    for (const k of PART_IDS) h.parts[k] = Math.max(0.20, Math.min(ceil, h.parts[k] + d));
    h.condIdx = partsMean(h.parts);
  }
  return h.parts;
}
export function condGrade(condIdx: number): Condition {
  for (const [g, lo] of COND_BANDS) if (condIdx >= lo) return g;
  return "obsolete";
}

/**
 * HOW GOOD THIS BUILDING CAN EVER BE MADE, which is not "new".
 *
 * A repositioned 1920s walk-up with a new skin and new plant is a good old
 * building. It is not a 2015 tower and no amount of money makes it one — the
 * floorplate, the slab-to-slab and the core are what they are. Without this
 * ceiling the oldest, cheapest stock in the city would also be the highest
 * -return capital project in the city, which is not a decision, it is an
 * arbitrage. It is also why ground-up development is worth doing: new bones
 * are the only bones that start at the top of the scale.
 */
export function condCeiling(rec: { yearBuilt: number; buildSpec?: number; grades?: BuildGrades }, month = 0): number {
  const age = START_YEAR + Math.floor(month / 12) - rec.yearBuilt;
  // HOW WELL IT WAS BUILT IS PERMANENT, and this is the line that makes the
  // specification slider worth paying for. Anyone can renovate a building; what
  // nobody can retrofit is a floor-to-floor height, a curtain wall that does
  // not leak, a structure that takes the loads, and a plant room with room in
  // it. A building built to a trophy specification ages more slowly and keeps a
  // higher ceiling forever; one built to a budget hits its ceiling in twenty
  // years and no amount of capital lifts it past. spec is 0..1 with 0.5 as
  // ordinary market standard.
  const spec = bonesSpec(rec);
  const lift = (spec - 0.5) * 0.14;                 // +/- 7 points of ceiling
  const wear = 0.0022 * (1 - (spec - 0.5) * 0.45);  // and it goes off more slowly
  return clamp(0.97 + lift - age * wear, 0.58, 0.995);
}

/**
 * What the bricks are worth on the day the deed moves: the age of the building,
 * adjusted by what the last owner did about it. `grade` is the seller's
 * stewardship as rivals.gradeOf reads it, so a corner bought out of a well-run
 * core fund arrives in better order than the same corner bought out of a
 * levered shop that deferred the roof. Nothing starts obsolete.
 */
export function initialCondIdx(rec: ParcelRecord, month = 0, grade?: Condition): number {
  const age = START_YEAR + Math.floor(month / 12) - rec.yearBuilt;
  const notch = grade === "good" ? 0.10 : grade === "worn" ? -0.08 : 0;
  // SURVIVORS GET RECAPITALISED (2026-10-13). This was linear wear with a
  // stop at 0.42, and 30% of the opening stock sat on the stop. A building
  // still standing at 90 has had its roof, plant and windows replaced on a
  // cycle, so the stock's condition decays toward the level that cycle
  // sustains instead of through it: same 0.72 points/decade when new, the
  // old 0.42 now an asymptote that no building is pinned to.
  const worn = 0.42 + (0.95 - 0.42) * Math.exp(-age * 0.0072 / (0.95 - 0.42));
  return clamp(worn + notch, 0, condCeiling(rec, month));
}

// A condition that isn't one of the three silently produced NaN rent, which
// then propagated through NOI, value, DSCR and the lender's sizing without a
// single error. Numbers that quietly become NaN are worse than numbers that
// throw, so this collapses to the honest middle instead.
function condMult(c: Condition): number {
  return CONDITION_RENT_MULT[c] ?? 1.0;
}

/**
 * CONDITION IS A NUMBER; THE GRADE IS A WORD FOR IT.
 *
 * `condIdx` drifts a thousandth a month and the grade is a reading of it
 * (`condGrade`). But rent and the cap rate read the WORD: a building whose
 * index crept from 0.5195 to 0.5200 crossed into "standard" and its market
 * rent rose 19% (`CONDITION_RENT_MULT`), its cap fell 70bp (`qualSpread`)
 * and its mark rose 53% — in one month, with the same tenants paying the
 * same rent. That was the owner's "one building, three appraisals in six
 * months" (HANDOFF 0f), measured on 2856 Old State St: $1.93M in month four,
 * $2.95M in month five. A building does not become a different building
 * because a thousandth ticked over; the market prices what it sees, which is
 * continuous. So every price reader takes the index and interpolates between
 * the grades' centres; the grade keeps its jobs as a label and a gate (the
 * life company's "good", the desk's repairs holdback).
 * [D: midpoints of COND_BANDS — 0-0.34, 0.34-0.52, 0.52-0.78, and 0.78-0.95 for good.]
 */
export const COND_CENTRE: Record<Condition, number> = { obsolete: 0.17, worn: 0.43, standard: 0.65, good: 0.865 };
const COND_PTS = new Map<Record<Condition, number>, [number, number][]>();
function condLerp(idx: number, table: Record<Condition, number>): number {
  // The four points are the table's, laid out once per table (both are constants).
  let pts = COND_PTS.get(table);
  if (!pts) {
    pts = (["obsolete", "worn", "standard", "good"] as Condition[]).map((g) => [COND_CENTRE[g], table[g]] as [number, number]);
    COND_PTS.set(table, pts);
  }
  if (idx <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (idx <= pts[i][0]) { const t = (idx - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]); return pts[i - 1][1] + t * (pts[i][1] - pts[i - 1][1]); }
  }
  return pts[pts.length - 1][1];
}
/** The rent multiplier at a condition index — the grade table, read continuously. */
export function condMultAt(idx: number): number { return condLerp(idx, CONDITION_RENT_MULT); }
/** The cap-rate spread by grade, points. [K: judgement, no source found] */
const QUAL_SPREAD: Record<Condition, number> = { obsolete: 1.85, worn: 0.70, standard: 0, good: -0.40 };
/** The cap-rate spread for the state of the building, read continuously. */
export function qualSpreadAt(idx: number): number { return condLerp(idx, QUAL_SPREAD); }
/**
 * The index a reader should price at: the holding's own where there is one,
 * else the age-derived index the grade would have been read from. A grade
 * with no index prices at that grade's centre, which is the table value —
 * so every reader that only knows the word gets exactly what it got before.
 */
export function condIdxOf(rec: ParcelRecord, month: number, condition?: Condition, h?: { condIdx?: number } | null): number {
  if (h?.condIdx !== undefined) return h.condIdx;
  if (condition) return COND_CENTRE[condition] ?? 0.65;
  return initialCondIdx(rec, month);
}

/**
 * A STREET DEED'S CONDITION WHERE WORK SET ONE (step 8 8.20, s.deedCond): the
 * index the work left (a holder's repositioning, or a firm's book's at its
 * sale, step 6.19's r.cond), aged from then on the stock's own curve — the
 * same fall initialCondIdx reads between those two months — under the
 * plant's ceiling [D]. Null where nothing has been done to it on the record.
 */
/**
 * THE PLAYER'S DEED LEAVES IN THE CONDITION IT WAS KEPT IN (2026-12-10), on
 * the street's record (s.deedCond), as a firm's does (rivals.ts forgetDeed).
 * A sale, a seizure, a deed in lieu or an auction deleted the holding and with
 * it the index the player's capital plan had kept, so the next reader of the
 * street's record (streetCondIdx) read the deed's age estimate instead, as if
 * no owner had ever spent a dollar on it.
 */
export function leaveDeedCond(s: GameState, bbl: string): void {
  const q = s.holdings[bbl]?.condIdx;
  if (q !== undefined && Number.isFinite(q)) (s.deedCond ??= {})[bbl] = { q, m: s.month };
}
export function streetCondIdx(s: { month: number; deedCond?: Record<string, { q: number; m: number }> }, rec: ParcelRecord): number | null {
  const d = s.deedCond?.[rec.bbl];
  if (!d) return null;
  return clamp(d.q + initialCondIdx(rec, s.month) - initialCondIdx(rec, d.m), 0.2, condCeiling(rec, s.month));
}
/**
 * A STREET BUILDING NO WORK IS ON RECORD FOR AGES TOO (2026-12-10). Its grade
 * was its vintage's for ever (2000 on good, 1965-99 standard, older worn), read
 * from the year it went up and never from the clock: a building put up in the
 * town's first year was "good" at its hundredth, a 1960 block "worn" in every
 * year it stood, and every reader that prices at the grade (condIdxOf: the
 * grade's centre) priced it frozen. And the same building had two grades: the
 * street's by vintage, and the age curve's (initialCondIdx) the day the player
 * or a firm bought it. Measured, seed 12007, month 120: 423 of 539 street
 * buildings eligible for redevelopment read "standard" at a mean age of ~55.
 *
 * So the grade is now the reading (condGrade) of an index that ages: it opens
 * at the centre of the vintage's grade, the label the opening was calibrated
 * on, and from then on falls as the age curve falls (initialCondIdx without a
 * notch), the way a deed's recorded work does (streetCondIdx). A building put
 * up after the opening starts at the curve under its vintage's notch the month
 * it goes up. One number, and the word for it; every reader of a street
 * building (the appraiser, the seller's paper, the street's rolls, a purchase)
 * reads it through condIdxForGrade.
 *
 * The other way (the index as the curve under the vintage's notch, and the
 * grade its reading from the opening) was tried and measured: it relabels 654
 * of 805 street buildings on day one, mostly upward, and the repricing starts
 * a building rush in the first month (the town's crews booked at the opening;
 * test/contract-price.mjs failed 5 checks).
 */
export function unrecordedCondIdx(rec: ParcelRecord, month: number): number {
  const m0 = Math.max(0, (rec.yearBuilt - START_YEAR) * 12);
  const q0 = m0 > 0 ? initialCondIdx(rec, m0, vintageCondition(rec)) : COND_CENTRE[vintageCondition(rec)];
  if (month <= m0) return q0;
  return clamp(q0 + initialCondIdx(rec, month) - initialCondIdx(rec, m0), 0.2, condCeiling(rec, month));
}
/**
 * THE INDEX A STREET BUILDING IS PRICED AT, given the grade a caller holds:
 * the street's own (streetCondIdxAt) where the grade is the street's, else the
 * curve under that grade's notch (a disclosed or a firm's grade). A street
 * grade is now a reading of the index, so its notch must not be added again.
 */
export function condIdxForGrade(s: { month: number; deedCond?: Record<string, { q: number; m: number }> }, rec: ParcelRecord, grade?: Condition): number {
  return grade === undefined || grade === streetCondition(s, rec) ? streetCondIdxAt(s, rec) : initialCondIdx(rec, s.month, grade);
}
/** A street deed's index: its work's (streetCondIdx), else its age's from the opening (unrecordedCondIdx). */
export function streetCondIdxAt(s: { month: number; deedCond?: Record<string, { q: number; m: number }> }, rec: ParcelRecord): number {
  return streetCondIdx(s, rec) ?? unrecordedCondIdx(rec, s.month);
}
/** The grade a street deed is in: its work's (streetCondIdx), else its age's. */
export function streetCondition(s: { month: number; deedCond?: Record<string, { q: number; m: number }> }, rec: ParcelRecord): Condition {
  return condGrade(streetCondIdxAt(s, rec));
}
/** The opening survey's grade, by vintage alone: the town as it stood the month it opened. */
function vintageCondition(rec: ParcelRecord): Condition {
  if (rec.yearBuilt >= 2000) return "good";
  if (rec.yearBuilt >= 1965) return "standard";
  return "worn";
}
/**
 * The grade of a building no work is on record for: the reading of its index
 * (unrecordedCondIdx) the month the record was read in — resolveRec stamps it
 * (`siteAt.m`); a raw record reads the opening's.
 */
export function initialCondition(rec: ParcelRecord): Condition {
  return condGrade(unrecordedCondIdx(rec, rec.siteAt?.m ?? 0));
}

// Location multiplier on citywide class rent: demand is the location. Reads
// the gravity, not the display scale — see demandIdx above.
/**
 * WHAT A CORNER CHARGES (ECONOMY.md). The old line — 0.62 + 0.76 x idx — put
 * a 1.5x ceiling on the whole city and the acceptance run measured 1.40x
 * achieved between demand 16 and 98, where a real market runs 2-3x. This is
 * an exponential pivoted on the city's measured sf-weighted mean, so the
 * spread widens to ~2.7x asking while the aggregate price level cannot move:
 * the median block reads ~1.0 on every map the generator can produce.
 * (Exponent measured against the acceptance suite: at 0.9 the ACHIEVED
 * spread between demand 16 and 98 came in at 1.87x — lease vintages and
 * concessions eat a fifth of the asking spread, so asking has to run wider
 * than the 2x the test demands of achieved.) The econ parameter is optional
 * so old callers (and the generator's own pricing, which has no econ yet)
 * fall back to the historical pivot.
 */
export function locationRentMult(rec: ParcelRecord, econ?: Econ, use?: BuiltClass): number {
  // PIVOTED PER CLASS. The citywide mean is set by the offices, so measuring a
  // shed against it priced the entire industrial market at ~0.5x its own
  // calibrated base — a shed on the fringe is in an ordinary industrial
  // location, and its rent multiplier should read ~1.0 there, not 0.5.
  const cls = (use ?? rec.class) as BuiltClass;
  const pivot = (cls !== "land" as string ? econ?.locIdxMeanBy?.[cls] : undefined) ?? econ?.locIdxMean ?? 0.62;
  // LOCATION IS A SEPARATE DIAL FROM THE RENT LEVEL, and it has to be, or the
  // two get traded against each other. Tightening the sustainable rent-to-
  // income ratio — a statement about the LEVEL of rents against wages —
  // compressed the prime-to-fringe SPREAD as a side effect, because the best
  // addresses carry the highest rent-to-income and the anchor bit them
  // hardest: the achieved spread between a demand-16 site and a demand-98 site
  // fell to 1.84x. That is not what the anchor is for. The exponent and the
  // ceiling are what price location, so they are what moves here.
  // ...AND THE SPREAD IS NOT THE SAME WIDTH IN EVERY MARKET.
  //
  // One exponent and one ceiling served all four classes, and combined with the
  // per-class pivot above that produced a real fault: industrial's pivot sits
  // low, because sheds stand on cheap fringe dirt, so a merely good corner was
  // already at the 2.15 ceiling. Measured after land was repriced as a
  // residual, a demand-68 lot paid $32.80/sf/yr for INDUSTRIAL against a
  // citywide industrial median of $11.26 — and because a shed is the cheapest
  // thing there is to build, all 337 vacant lots in New Alden then chose to be
  // sheds at their highest and best use. A two-floor warehouse outbidding a
  // tower for the best dirt in town is not a market.
  //
  // How far rent actually travels from fringe to prime is a fact about each
  // business, and they are wildly different facts:
  //
  //   retail       the most location-sensitive real estate there is. A high
  //                street pitch against a dead parade is many times over —
  //                footfall is the product and it does not travel.
  //   office       about two to two-and-a-half times in a secondary city
  //                (CBD against fringe); primary trophy markets run wider.
  //   multifamily  two to two and a half. People will commute; they will not
  //                pay four times for the same flat.
  //   industrial   the narrowest of the four. A distribution tenant is cost
  //                -driven and will happily drive another twenty minutes, so
  //                infill carries a premium for the last mile and not much
  //                more. This is also why industrial land is cheap, and the
  //                land residual now depends on getting it right.
  // One-entry memo per class: a pure function of (class, demand, pivot), and
  // the pro forma asks it of the same lot and class many times running.
  const dem = cls === "retail" ? retailDemandOf(rec) : rec.demandScore;
  const hit = LOC_MULT_MEMO[cls];
  if (hit && Object.is(hit.d, dem) && Object.is(hit.p, pivot)) return hit.v;
  const shape = LOC_SPREAD[cls] ?? LOC_SPREAD.office;
  const v = Math.min(shape.max, Math.max(shape.min, Math.pow(demandIdx(dem) / pivot, shape.exp)));
  LOC_MULT_MEMO[cls] = { d: dem, p: pivot, v };
  return v;
}
const LOC_MULT_MEMO: Record<string, { d: number; p: number; v: number }> = Object.create(null);

/**
 * The prime-to-fringe rent spread each class actually runs, as an exponent on
 * the location index and a ceiling on the multiplier. See locationRentMult.
 */
// THE FLOOR IS NOT WHY THE FRINGE STAYS EMPTY (measured 2026-10-08; nothing
// below was changed by it). The table runs wider than the comment in
// locationRentMult says (5.5x for offices, 3.75x for flats) and most of the
// town's spare land sits on the floor (57-74% of vacant lots by year 30), so
// the floors looked like the reason the edge of town never gets built.
// Raising them to the stated spreads (flats 0.87, offices 0.98, sheds 0.86)
// was tried and REJECTED: supply did not move, offices lost almost all
// location premium (98% of office lots on the floor), and a garden-apartment
// scheme on a fringe lot still needed 0.94-1.00 of the city's rent just to
// cover construction on FREE land. At the AVERAGE location new space barely
// covers its replacement cost, so only above-average dirt can ever pay for
// land, whatever the floor. Whether a growing, short city's rents should sit
// above replacement cost (Glaeser, Gyourko & Saks 2005: only elastic cities
// sit at it) is a question about the rent LEVEL, not this spread.
//
// Also measured and NOT adopted: solving each class's pivot so the stock's
// multiplier averages exactly 1.0. The curve is convex and floored, so the
// standing stock averages above 1.0 at the current pivot; making the index
// the true average reprices every typical building down by that gap and the
// life company's quote share fell from >= 8% to 5% (test/advance.mjs). That
// is a citywide repricing to be decided on its own, not a cleanup.
const LOC_SPREAD: Record<BuiltClass, { exp: number; max: number; min: number }> = {
  retail:      { exp: 1.45, max: 3.10, min: 0.34 },
  // Office ceiling was 2.45 — primary CBD trophy vs suburban commodity.
  // Procedural islands are secondary markets as a rule of thumb; ~2.2× is
  // CBD-vs-fringe for a harbour / working city. Density scaling lifts the
  // citywide index on Metropolis fabric; location should not also mint
  // Midtown on every seed's best block.
  office:      { exp: 1.28, max: 2.20, min: 0.40 },
  // THE FRINGE FLAT FLOOR IS THE SPREAD THIS FILE STATES (2026-10-10).
  // "Multifamily: two to two and a half" is written in locationRentMult; the
  // floor of 0.52 made it 3.75x (1.95 / 0.52) across an island a mile wide,
  // where the commute that rent gradients price (Alonso-Muth-Mills) is a
  // fifteen-minute walk. 0.80 makes it 2.4x. Tried before alongside the
  // other classes and rejected on supply that did not move; measured now on
  // its own, after replacements were held to the order book, over six
  // 100-year Frontier towns: peak flats vacancy 11.4% against 10.8% without
  // it, population at year 100 56.3k against 53.8k.
  multifamily: { exp: 1.10, max: 1.95, min: 0.80 },
  // A SHED ON THE FRINGE IS IN AN ORDINARY INDUSTRIAL LOCATION (2026-10-10).
  // locationRentMult says so — "its rent multiplier should read ~1.0 there" —
  // and calls industrial the narrowest spread of the four. The floor of 0.62
  // made it 2.5x, wider than flats, and priced every fringe shed at 62% of
  // the town's industrial rent: on FREE land a shed then yielded 2.6% on
  // cost against 8.7% required, the site pencil read 0.00 for most of a
  // century, industrial stock went 342k to 352k sf while the town tripled,
  // and with supply unable to answer, rent did all the clearing — real
  // industrial rent swung -65% / +183% over five-year windows, the most
  // volatile class in the town, where in life it is the steadiest. 0.95
  // makes the spread 1.6x: the last mile still earns its premium.
  industrial:  { exp: 0.82, max: 1.55, min: 0.95 },
};
/** LOC_SPREAD under its own name (credit.ts exports a LOC_SPREAD too, and the bundle keeps neither) */
export const LOC_RENT_SPREAD = LOC_SPREAD;

export function marketRentPsfYr(rec: ParcelRecord, econ: Econ, condition: Condition, condIdx?: number): number {
  if (rec.class === "land") return 0;
  // The blended rent of a building that is shops below and flats above is the
  // area-weighted average of the shop market and the flat market. There is no
  // third market it belongs to.
  // ...and each of those markets pays for the floor plate it is getting. See
  // plateRentMult: an office or a shed cares enormously about a big regular
  // floor, a flat does not care at all.
  // ...and each at its own place on that market's quality scale (TENANT_TIERS_PLAN.md).
  return blendBy(rec, (u) => marketLegRent(rec, econ, u, condIdx) * specRentMult(rec.buildSpec, u))
    * (condIdx !== undefined ? condMultAt(condIdx) : condMult(condition));
}

/**
 * ONE LEG'S MARKET, BEFORE CONDITION AND SPEC: the index, the plate, the
 * address and the tier. Both rent readers below are this times the same two
 * multipliers, so they cannot disagree.
 *
 * AN INDUSTRIAL PRODUCT LETS AT THE INDUSTRIAL RENT, office finish and all.
 * Blending a flex building's office share at the engine's office rent was
 * tried and refused (2026-10-22): the office index is the town's office
 * market, and at an upper-quartile commercial lot it put flex at $38-50/sf
 * (2024 $) against an observed $12-25 for US flex — a CBD price on a
 * showroom. Flex's office finish is in its cost (products.ts tiPsf) and not
 * yet in its rent; that is a known gap, not a number made up to close it.
 */
function marketLegRent(rec: ParcelRecord, econ: Econ, u: BuiltClass, condIdx?: number): number {
  const lm = LEG_MEMO;
  if (lm && lm.rec === rec && condIdx === undefined) {
    for (let i = 0; i < lm.us.length; i++) if (lm.us[i] === u && lm.es[i] === econ) return lm.vs[i];
    const v = marketLegRentOf(rec, econ, u, undefined);
    lm.es.push(econ); lm.us.push(u); lm.vs.push(v);
    return v;
  }
  return marketLegRentOf(rec, econ, u, condIdx);
}
/**
 * ONE PRO FORMA'S RENT LEGS, READ ONCE (perf, 2026-12-07). A development pro
 * forma reads its paper building's market rent leg by leg three times — the
 * rent the lease-up and commissions are struck on, and the underwritten and
 * the bank's NOI (devNoiTriple) — two of them on the same underwritten market.
 * Nothing in a pro forma writes the building, the market or the underwriting,
 * so while it runs (`legMemoOpen` on its own as-built record, which nothing
 * outside it holds yet) a leg is worked out once per market object and use:
 * the same number from the same code.
 */
export type LegMemo = { rec: ParcelRecord; es: Econ[]; us: BuiltClass[]; vs: number[] } | null;
let LEG_MEMO: LegMemo = null;
/** Open the leg memo on `rec`; returns the memo it replaces, for `legMemoClose`. */
export function legMemoOpen(rec: ParcelRecord): LegMemo {
  const outer = LEG_MEMO;
  LEG_MEMO = { rec, es: [], us: [], vs: [] };
  return outer;
}
export function legMemoClose(outer: LegMemo): void { LEG_MEMO = outer; }
export function legMemoNow(): LegMemo { return LEG_MEMO; }
function marketLegRentOf(rec: ParcelRecord, econ: Econ, u: BuiltClass, condIdx?: number): number {
  const leg = (econ.effRentIdx?.[u] ?? econ.rentIdx[u] ?? 0) * plateRentMult(rec, u) * locationRentMult(rec, econ, u) * swingOf(econ, rec, u, overallScore(rec, econ, u, condIdx));
  return leg;
}

/**
 * THE BUILDING'S MARKET RENT AS AN APPRAISER READS IT (2026-12-12): the
 * model's (useRentPsfYr) moved by the building's own new leases
 * (subjectRent.ts: a credibility read, each lease weighed against the
 * model's spread and its own noise, fading at the class's measured
 * persistence). Every value of a STANDING building reads this: the
 * appraisal, the street's bids, the lender's collateral. A building that
 * keeps letting over the model is valued on what it lets for, and one that
 * lets under it on that. The tenants' side does not: a firm values a suite on
 * what it is worth to it (tenantMarket.ts worthOf), and the model is the
 * market it reads.
 */
export function apprRentPsfYr(rec: ParcelRecord, econ: Econ, condition: Condition, use: BuiltClass, condIdx?: number): number {
  return useRentPsfYr(rec, econ, condition, use, condIdx) * subjectRentMult(econ, rec, use, econ.m);
}

/** What one component of a building rents for, in its own market. */
export function useRentPsfYr(rec: ParcelRecord, econ: Econ, condition: Condition, use: BuiltClass, condIdx?: number): number {
  // EFFECTIVE, not asking: everything that prices a deal or values an asset
  // reads what deals actually sign at. The Economy page shows both lines.
  return marketLegRent(rec, econ, use, condIdx)
    * (condIdx !== undefined ? condMultAt(condIdx) : condMult(condition)) * specRentMult(rec.buildSpec, use);
}

/**
 * A COMP SET IS WALKING DISTANCE, NOT A PROPERTY LINE.
 *
 * The datum used to read only parcels sharing this parcel's `block` id — a
 * mean of 3.4 lots on this island. So a lot facing a twenty-storey tower
 * across the street inherited nothing from it, and the cornice restarted from
 * zero at every kerb. Measured over 3 seeds x 50 years: block datum p50 3
 * floors against a legal envelope p50 11, with the cornice (not zoning)
 * binding on 72% of lots. Height could not propagate.
 *
 * That is not how the comp set works. A developer arguing for eighteen storeys
 * points at what is standing within a few streets, and a lender underwrites
 * the same set. The adjustment for distance is the appraiser's own: a tower on
 * your own block is a full comparable, one three hundred metres away is worth
 * something and less. So the datum is the best DISTANCE-ADJUSTED comparable
 * rather than the tallest thing sharing a lot line — one mechanism, not a
 * blend of two.
 *
 * 300m is about a four-minute walk and is the radius the retail and station
 * layers in this engine already treat as "here".
 *
 * NEUTRAL IN A FLAT CITY BY CONSTRUCTION. Where nothing nearby is taller than
 * the home block, the home block's own weight of 1 wins and the number is
 * exactly what it was. It moves only where height already varies, which is
 * where a real comp set would have found the argument.
 */
export const COMP_RADIUS_M = 300;   // [K: judgement, no source found]
export const M_PER_DEG_LAT = 111_320;   // [M] metres per degree of latitude
type BlockGeo = {
  /** the cut of the table it was built from (tableVersion.ts) */
  v?: number;
  byBlock: Map<string, string[]>;
  neigh: Map<string, { b: string; w: number }[]>;
};
/** Static geometry, computed once per parcel table — same pattern as demand.ts. */
const BLOCK_GEO = new WeakMap<Record<string, ParcelRecord>, BlockGeo>();

function blockGeo(parcels: Record<string, ParcelRecord>): BlockGeo {
  const hit = BLOCK_GEO.get(parcels);
  if (hit && hit.v === tableVersion(parcels)) return hit;
  const byBlock = new Map<string, string[]>();
  const acc = new Map<string, [number, number, number]>();
  for (const bbl in parcels) {
    const p = parcels[bbl];
    if (!p?.block) continue;
    const list = byBlock.get(p.block);
    if (list) list.push(bbl); else byBlock.set(p.block, [bbl]);
    const c = p.centroid;
    if (!c) continue;
    const a = acc.get(p.block) ?? [0, 0, 0];
    a[0] += c[0]; a[1] += c[1]; a[2]++;
    acc.set(p.block, a);
  }
  const centre = new Map<string, [number, number]>();
  for (const [b, a] of acc) if (a[2] > 0) centre.set(b, [a[0] / a[2], a[1] / a[2]]);
  const blocks = [...byBlock.keys()];
  const neigh = new Map<string, { b: string; w: number }[]>();
  for (const b of blocks) {
    const out: { b: string; w: number }[] = [{ b, w: 1 }];
    const c0 = centre.get(b);
    if (c0) {
      const mPerLon = M_PER_DEG_LAT * Math.cos((c0[1] * Math.PI) / 180);
      for (const o of blocks) {
        if (o === b) continue;
        const c1 = centre.get(o);
        if (!c1) continue;
        const d = Math.hypot((c1[0] - c0[0]) * mPerLon, (c1[1] - c0[1]) * M_PER_DEG_LAT);
        if (d >= COMP_RADIUS_M) continue;
        out.push({ b: o, w: 1 - d / COMP_RADIUS_M });
      }
    }
    neigh.set(b, out);
  }
  const geo = { byBlock, neigh, v: tableVersion(parcels) };
  BLOCK_GEO.set(parcels, geo);
  return geo;
}

/**
 * THE LOTS WITHIN A FEW STREETS OF A BLOCK, each with its distance weight
 * (1 on the block itself, falling to 0 at COMP_RADIUS_M): the same
 * neighbourhood the cornice datum reads. The variance board reads a site's
 * context from it (zoning.ts varianceFindings).
 */
export function nearbyLots(parcels: Record<string, ParcelRecord>, block: string): { bbl: string; w: number }[] {
  const { byBlock, neigh } = blockGeo(parcels);
  const out: { bbl: string; w: number }[] = [];
  for (const { b, w } of neigh.get(block) ?? [{ b: block, w: 1 }]) {
    for (const bbl of byBlock.get(b) ?? []) out.push({ bbl, w });
  }
  return out;
}

export function blockDatumFloors(
  s: GameState, parcels: Record<string, ParcelRecord>, block: string, memo?: Map<string, number>,
): number {
  const { byBlock, neigh } = blockGeo(parcels);
  let datum = 0;
  for (const { b, w } of neigh.get(block) ?? [{ b: block, w: 1 }]) {
    let top = memo?.get(b);
    if (top === undefined) {
      top = blockTopFloors(s, parcels, byBlock.get(b));
      memo?.set(b, top);
    }
    // w > 0, and multiplying by a positive constant is monotone in floating
    // point, so the block's tallest times w is exactly the largest
    // floors * w over its lots — the number the per-lot loop used to find.
    const adjusted = top * w;
    if (adjusted > datum) datum = adjusted;
  }
  return Math.floor(datum);
}

/**
 * The tallest standing building on one block, 0 when there is none. Only
 * class and floors are read, so this skips resolveRec's full copy of the
 * record: they are the delivered building's (s.built) when there is one, and
 * the deed's own otherwise — including on a merged-away child, which
 * resolveRec returns without consulting s.built.
 */
function blockTopFloors(s: GameState, parcels: Record<string, ParcelRecord>, lots: string[] | undefined): number {
  if (!lots) return 0;
  const built = s.built;
  const merged = s.merged;
  let top = 0;
  for (const bbl of lots) {
    const rec = parcels[bbl];
    if (!rec) continue;
    const d = merged?.[bbl] ? undefined : built?.[bbl];
    const cls = d ? d.class : rec.class;
    const floors = d ? d.floors : rec.floors;
    if (cls === "land" || !(floors > 0)) continue;
    if (floors > top) top = floors;
  }
  return top;
}

/**
 * A per-block memo for `cityInfillCap` / `blockDatumFloors`, for a caller that
 * asks about many lots in one pass. Valid only while nothing is built,
 * demolished or merged — make a fresh one for each such pass.
 */
export type DatumMemo = Map<string, number>;


/**
 * THE TOWN'S MATURITY, 0..1 — how far the comp set's height increment has
 * grown (2 floors in year one to 6 by year 65). One reading for every path:
 * the teardown desk used to pass 1 here while the city's greenfield starts,
 * the rivals and the sampler passed month/780, so the same lot had two
 * heights depending on which crane asked.
 */
export function townMaturity(s: { month: number }): number {
  return Math.min(1, Math.max(0, s.month) / 780);
}

/**
 * THE BLOCK'S CORNICE DATUM AS OF THIS STATE, memoised per state object. The
 * standing stock is read once per block per state, so the height rule and the
 * land residual that reads it off `resolveRec` see the same comp set within a
 * tick. A tick clones the state, so each month reads that month's skyline.
 */
const CORNICE = new WeakMap<object, Map<string, number>>();
/** Forget this state's skyline: a copy ticked in place reads the new month's (sim.ts freshMonthViews). */
export function forgetSkyline(s: GameState): void {
  CORNICE.delete(s);
}
export function corniceDatum(s: GameState, parcels: Record<string, ParcelRecord>, block: string): number {
  let memo = CORNICE.get(s);
  if (!memo) { memo = new Map(); CORNICE.set(s, memo); }
  const top = memo.get("\u0000" + block);
  if (top !== undefined) return top;
  const d = blockDatumFloors(s, parcels, block, memo);
  memo.set("\u0000" + block, d);
  return d;
}

/**
 * HOW HIGH A SHOVEL GETS ON THIS LOT TODAY — the one envelope rule.
 *
 * Every autonomous start (the anonymous city, a named firm on the city's job
 * or on its own dirt, a teardown), the order book's pencil sampler AND the
 * land residual read this, so "what can be built here" has one answer. The
 * inputs are the lot, the market, the town's maturity and the block's
 * cornice datum (the tallest distance-weighted comparable within a few
 * streets, `blockDatumFloors`); `cityInfillCap` (dev.ts) supplies the last two
 * from the state, and `resolveRec` stamps them on every resolved record
 * (`cornice`, `maturity`) so the residual — which is handed only (rec, econ) —
 * reads the same numbers. See ECONOMY.md "ONE LOT, ONE ENVELOPE".
 */
export function heightCapFloors(
  datum: number, maturity: number, econ: Econ,
  rec: { lotArea: number; farMaxComm?: number; farMaxRes?: number; lotFront?: number; lotDepth?: number },
  use: BuiltClass = "office",
): number {
  // NO HEIGHT LIMIT BUT THE ENGINEERING (2026-10-10). This was the cornice
  // rule: as-of-right to one step above the block's datum, discretionary
  // review (with its cost, its wait and its odds) above it. Houston has no
  // such review. What stops a building there is what it costs to go up —
  // `heightPremium` in the pro forma — and what the plate can stand up.
  void datum; void maturity; void econ; void use;
  return physicalMaxFloors(rec.lotArea * 0.62, rec);
}


// A delivered development overrides the static record — resolve before use.
// So does the neighbourhood: a block's demand drifts with what gets built and
// occupied around it (see engine/demand.ts), and every reader of demandScore
// below this line gets the live number without knowing the model exists.
export function resolveRec(parcels: Record<string, ParcelRecord>, s: GameState, bbl: string): ParcelRecord | null {
  const r = resolveRecOnly(parcels, s, bbl);
  if (!r) return null;
  // THE HEIGHT THE SHOVEL GETS, ON THE RECORD. The land residual is handed
  // (rec, econ) and nothing else, so the two state-dependent inputs of the
  // one envelope rule (`heightCapFloors`) travel with the lot: the block's
  // cornice datum and the town's maturity. Every reader of the land price
  // then prices the building the city would actually permit here.
  // ...AND FOR A LOT BIG ENOUGH TO CARRY A CENTRE, THE ADDRESS ITS ANCHOR
  // WOULD GIVE IT (tradeAreaDemand): the desk and the residual read one number.
  // ...AND WHAT IT COSTS TO BUILD ON (`siteCostMult`): the month and seed its
  // site's own cost is drawn at.
  // SPEED (2026-12-01): resolveRecOnly hands back either the parcel table's
  // own record or a copy made for this call that nobody else holds. Only the
  // table's record needs copying before it is stamped; the fresh copy is
  // stamped in place — the same keys, in the same order, with the same values
  // as copying it again would give.
  if (r === parcels[bbl]) return stampTradeDraw(s, parcels, { ...r, cornice: corniceDatum(s, parcels, r.block), maturity: townMaturity(s), siteAt: { m: s.month, seed: s.seed, ground: siteGroundMult(parcels, bbl) } });
  r.cornice = corniceDatum(s, parcels, r.block);
  r.maturity = townMaturity(s);
  r.siteAt = { m: s.month, seed: s.seed, ground: siteGroundMult(parcels, bbl) };
  return stampTradeDraw(s, parcels, r);
}

/**
 * THE MERGE RECORD BY PARENT. `resolveRecOnly` needs a parent's children and
 * the record is keyed by BBL — numeric keys, collected and sorted on every
 * walk — so walking it on every resolve was a few per cent of the month. The
 * index is that walk done once per record object, rebuilt when the record is
 * another object or `mergedTouched()` has been called; every in-place write
 * to a merge record calls it. A parent's list is also checked on each read
 * (every child still points at it) and rebuilt on any miss.
 */
let MERGE_REV = 0;
export function mergedTouched(): void { MERGE_REV++; }
let MERGE_IX: { m: Record<string, string>; rev: number; kids: Map<string, string[]> } | null = null;
const NO_KIDS: readonly string[] = [];
function buildMergeIx(m: Record<string, string>): NonNullable<typeof MERGE_IX> {
  const kids = new Map<string, string[]>();
  for (const child in m) {
    const p = m[child];
    const list = kids.get(p);
    if (list) list.push(child); else kids.set(p, [child]);
  }
  return { m, rev: MERGE_REV, kids };
}
function childrenOf(m: Record<string, string>, bbl: string): readonly string[] {
  let ix = MERGE_IX;
  if (!ix || ix.m !== m || ix.rev !== MERGE_REV) ix = MERGE_IX = buildMergeIx(m);
  let list = ix.kids.get(bbl);
  if (list && list.some((c) => m[c] !== bbl)) { ix = MERGE_IX = buildMergeIx(m); list = ix.kids.get(bbl); }
  return list ?? NO_KIDS;
}

/**
 * THE RECORD WITHOUT ITS STAMPS: what stands on the lot, its envelope and its
 * live demand, but not the cornice datum, the town's maturity or an anchor's
 * trade-area draw that resolveRec adds. For a reader that only asks WHAT the
 * lot is (its class, its floor area, its mix) on every lot every month — the
 * street's roll-call (streetRolls.ts) — and so must not pay for the trade-area
 * walk resolveRec runs on every big vacant lot. Same object resolveRec starts
 * from; nothing it returns differs in a field this reader is allowed to read.
 */
export function resolveRecBare(parcels: Record<string, ParcelRecord>, s: GameState, bbl: string): ParcelRecord | null {
  return resolveRecOnly(parcels, s, bbl);
}

function resolveRecOnly(parcels: Record<string, ParcelRecord>, s: GameState, bbl: string): ParcelRecord | null {
  let rec = parcels[bbl];
  if (!rec) return null;
  // ASSEMBLED SITES. A merged lot's land has moved into its parent: the parent
  // is as big as the sum of the deeds, and the child is a deed with no
  // buildable area left in it. Everything downstream — the envelope, the land
  // value, what a lender will lend on — reads this without knowing it exists.
  const m = s.merged;
  if (m) {
    // The child keeps whatever STANDS on it — and only that. This returned the
    // static parcel, so a lot you demolished and then folded into a site came
    // back as its original building: the Leasing desk listed a 79,000 sf
    // office that had been knocked down. Resolve through `built` like any lot.
    if (m[bbl]) return { ...(resolveBase(s, rec) ?? rec), lotArea: 0, farMaxComm: 0, farMaxRes: 0 };
    // A MERGED SITE'S DIRT IS THE DIRT THAT WENT INTO IT. This used to take
    // the sum of the areas and keep the PARENT'S landPsf — and the parent is
    // the biggest lot, which this generator prices cheapest per foot. So
    // merging silently repriced the whole site down to the worst psf in the
    // set: measured over 120 merges, 55% of them DESTROYED land value and the
    // worst lost 16% of the dirt at the moment the deeds were folded together.
    //
    // AND ITS ENVELOPE IS THE ENVELOPE THAT WENT INTO IT. A merged zoning lot
    // carries the floor area of every piece — each lot's area at its own FAR
    // — not the parent's FAR stretched over everybody's dirt. Taking the
    // parent's made the buildable area depend on which deed happened to end up
    // as parent: on the reference map 82% of neighbouring lots on a block
    // differ in FAR (by up to 28%), so the same three lots assembled in a
    // different order planned a different building.
    const kids = childrenOf(m, bbl);
    if (kids.length) {
      const pieces: ParcelRecord[] = [rec];
      for (const child of kids) { const c = parcels[child]; if (c) pieces.push(c); }
      // AND ITS ADDRESS IS THE BEST ONE THAT WENT INTO IT (assembledDemand).
      const dM = assembledDemand(pieces);
      const fM = 0.6 + 0.9 * dM / 100;
      let area = 0, psfSum = 0, commSum = 0, resSum = 0;
      for (const c of pieces) {
        const a = c.lotArea ?? 0;
        area += a;
        // Each lot's dirt at the site's address: the generator's own curve
        // (landPsf ∝ 0.6 + 0.9·demand/100, citygen build.mjs), as a ratio.
        psfSum += a * c.landPsf * fM / (0.6 + 0.9 * c.demandScore / 100);
        commSum += a * c.farMaxComm;
        resSum += a * c.farMaxRes;
      }
      if (area > rec.lotArea) {
        return resolveBase(s, {
          ...rec, lotArea: area, landPsf: psfSum / Math.max(1, area), demandScore: dM,
          farMaxComm: commSum / Math.max(1, area), farMaxRes: resSum / Math.max(1, area),
        });
      }
    }
  }
  return resolveBase(s, rec);
}

/**
 * THE DEMAND OF AN ASSEMBLED SITE: its best lot's.
 *
 * A merged site is one building with one front door, and the door goes on the
 * best lot: the best street the site touches, the corner if it has one, the
 * shortest walk to the station. Tenants rent the building at that address,
 * so the site's demand is its best lot's. Three lots at (85, 70, 69) make an
 * 85 site.
 *
 * Not less: what a deep site costs is its plate (the efficiency of the floor,
 * below) and its envelope, not its address. Not more: a lot's score is access
 * times frontage (citygen build.mjs), and taking one lot's access with
 * another's corner was measured on the reference map to give a third of
 * neighbouring triples an address up to 11 points better than any lot in them,
 * a door on the corner and at the station at once. The old rule took the
 * BIGGEST lot's score (on that map 4.4 points under the best, on average), so
 * a corner folded into its backland traded at the backland's address.
 */
export function assembledDemand(pieces: Array<Pick<ParcelRecord, "demandScore">>): number {
  let best = 0;
  for (const p of pieces) if (p.demandScore > best) best = p.demandScore;
  return best;
}

function resolveBase(s: GameState, rec: ParcelRecord): ParcelRecord | null {
  const bbl = rec.bbl;
  const b = s.built?.[bbl];
  const adj = s.landAdj?.[bbl];
  const dd = s.blockD?.[rec.block];
  // ZONING. The district's multiplier, plus anything you won at a hearing on
  // this specific site — and nothing at all if it has been landmarked, which
  // freezes the envelope at what is already standing.
  const zx = s.zoneAdj?.[rec.district] ?? 1;
  const vr = s.variance?.[bbl] ?? 0;
  const marked = s.landmarks?.[bbl] !== undefined;
  const zu = s.zoneUse?.[bbl];
  // WHAT IT WAS BUILT TO, from the save: a delivery stamps `built`, a gut
  // stamps `specOf`. Never from a write to the static parcel table.
  // A building with grades by part reads as their cost-weighted mean (phase 5).
  const grades = s.gradesOf?.[bbl];
  const spec = grades ? specOfGrades(grades) : s.specOf?.[bbl] ?? b?.buildSpec;
  if (!b && !adj && !dd && zx === 1 && !vr && !marked && !zu && spec === undefined) return rec;
  const out = { ...rec };
  if (spec !== undefined) out.buildSpec = spec;
  if (grades) out.grades = grades;
  if (zu) out.zoneDist = zu;
  if (marked) {
    // A landmark's envelope is what is standing on it. The redevelopment
    // option is gone and every reader of FAR below this line sees that.
    const builtFar = rec.lotArea > 0 ? rec.bldgArea / rec.lotArea : 0;
    out.farMaxComm = Math.min(rec.farMaxComm, builtFar);
    out.farMaxRes = Math.min(rec.farMaxRes, builtFar);
  } else if (zx !== 1 || vr) {
    // AN ABSOLUTE CEILING ON THE ENVELOPE. The generator's densest ground is
    // already 37 FAR; multiplying an upzoning on top of that produced 96, and
    // then a variance on top of THAT. No city has ever been 96 FAR. Capping
    // the resolved envelope means upzoning is worth a great deal where there
    // is room for it and nothing at all downtown — which is exactly how a real
    // rezoning works, and why the fights are always about the fringe.
    // NO CEILING ON THE ENVELOPE (2026-10-12). This capped a rezoned or
    // varied lot at 40 FAR. No city zones that high — New York's as-of-right
    // commercial maximum is 15, about 18 with bonuses and 27-33 in special
    // districts through bonuses and transferred air rights — but the owner's
    // rule is that density is a zoning decision and height an engineering one:
    // what stops a tower is `physicalMaxFloors` (1:12 across the narrow side,
    // the core ramp, ABS_MAX_FLOORS_V) and what it costs to go up.
    out.farMaxComm = +(rec.farMaxComm * zx + vr).toFixed(2);
    out.farMaxRes = +(rec.farMaxRes * zx + vr).toFixed(2);
  }
  if (adj) out.landPsf = rec.landPsf * adj;
  // THE WIRE FROM DEMAND TO DIRT, WHICH WAS CUT.
  //
  // The generator prices land as `assessedPsf / 0.45 * (0.6 + 0.9 * demand/100)`
  // — see citygen/build.mjs. Cross-sectionally, therefore, the same dirt at
  // demand 79 is worth 1.26x the same dirt at demand 49. At runtime it was
  // worth 1.033x, because `landPsfNow` read the frozen `landPsf` and demand
  // entered only through `demandBeta`, which modulates the CYCLE and not the
  // level. So a block could gain thirty points of desirability, put 13% on its
  // rents, and its ground would not move: the one asset whose entire value IS
  // location was the one asset location did not price.
  //
  // This is not a new number. It is the generator's own curve, applied as a
  // RATIO so day one is bit-for-bit unchanged and only movement reprices. Every
  // reader of landPsfNow, landValue, the appraisal, the lender's sizing and the
  // rivals' land bids gets it without knowing it exists.
  if (dd) {
    const d1 = liveDemand(s, rec.demandScore, rec.block);
    out.demandScore = d1;
    out.landPsf *= (0.6 + 0.9 * d1 / 100) / (0.6 + 0.9 * rec.demandScore / 100);
  }
  if (b) {
    out.class = b.class; out.bldgArea = b.bldgArea; out.floors = b.floors; out.yearBuilt = b.yearBuilt;
    // and its composition — a delivered mixed-use building that reported as
    // single-use was the whole point of the change, undone at the last step
    out.mix = b.mix;
    // ...and how you chose to cut it up, which decides the whole leasing story
    out.suites = b.suites;
    // ...AND ITS FLATS, AS IT WAS DRAWN (2026-12-11). A delivered building
    // kept the lot's assessor count: none on a vacant lot (so the households
    // read a flat as 850 ft, streetRolls `flatUnitSf`) or, on a site knocked
    // down and rebuilt, the OLD building's count spread over the new one's
    // feet. The households now let the player's flats one by one, so the
    // count is the number of doors: the residential leg cut to the demise it
    // was drawn to (plates.ts `typicalSuiteSf`).
    {
      const res = useRentableSf(out, "multifamily");
      out.unitsRes = res > 0 ? Math.max(1, Math.round(res / typicalSuiteSf(out, "multifamily"))) : 0;
    }
    // ...and what product it is (products.ts), and while its anchor trades,
    // the address its inline shops trade at (retailDemandOf).
    if (b.product) out.product = b.product;
    if (b.draw !== undefined && anchorOpen(s, bbl, b.anchors)) out.retailDraw = b.draw;
  }
  return out;
}

/**
 * IS THE ANCHOR STILL TRADING. Co-tenancy is a clause about occupation: the
 * inline shops signed for the grocer's shoppers, and when the grocer's lease
 * runs out and it goes, the draw goes with it. Read off the owner's roll; a
 * building the player does not own is taken as it was delivered.
 */
function anchorOpen(s: GameState, bbl: string, names: string[] | undefined): boolean {
  const h = s.holdings?.[bbl];
  if (!h || !names?.length) return true;
  for (const t of h.tenants ?? []) if (names.includes(t.name) && t.endM > s.month) return true;
  return false;
}

/**
 * THE ADDRESS A SHOP TRADES AT. Footfall is the product (locationRentMult),
 * and an anchor manufactures footfall: a grocer pulls its shoppers from a
 * three-mile trade area [ICSC], and the inline shops beside it trade on them
 * rather than on the passing street. So an anchored centre's retail reads the
 * better of the lot's own demand and its anchor's trade-area demand
 * (`retailDraw`, measured by dev.ts tradeAreaDemand) — through the market's
 * own location, tier and vacancy curves, which is where the higher inline
 * rent and occupancy come from. An unanchored strip has no draw and lets on
 * the street it stands on. Everything else reads the lot's own score.
 */
export function retailDemandOf(rec: { demandScore: number; retailDraw?: number }): number {
  return rec.retailDraw !== undefined && rec.retailDraw > rec.demandScore ? rec.retailDraw : rec.demandScore;
}

/**
 * THE ADDRESS AN ANCHOR GIVES ITS CENTRE: the demand of the trade area it
 * pulls shoppers from, weighted by where the people are — the floor area of
 * the buildings within `radiusM` [ICSC trade-area radii, products.ts], at each
 * one's live demand. A grocer on a cheap edge-of-town lot draws the town; on
 * the best block in town it draws nothing the block did not already have,
 * which is why retailDemandOf takes the better of the two. A pure reader,
 * memoised on exactly what it reads (module-level, like owners.register —
 * never on the state).
 */
/**
 * THE TABLE ON A GRID, for tradeAreaDemand: each deed with a centroid, by its index in
 * table (for..in) order, binned on a grid of CELL_DEG degrees. `near` returns every index
 * whose cell meets the box (padded by a cell), sorted — a superset of the circle, in table
 * order, so the exact distance test below sees the same deeds in the same order as the
 * full walk did. Per table cut (tableVersion.ts).
 */
export const CELL_DEG = 0.003;
type DrawGrid = { p: object; v: number; lon0: number; lon1: number; lat0: number; lat1: number; keys: string[]; cells: Map<string, number[]>; near: (lon: number, lat: number, dLon: number, dLat: number) => number[] };
let DRAW_GRID: DrawGrid | null = null;
function drawGrid(parcels: Record<string, ParcelRecord>): DrawGrid {
  const v = tableVersion(parcels);
  if (DRAW_GRID && DRAW_GRID.p === parcels && DRAW_GRID.v === v) return DRAW_GRID;
  const keys: string[] = [];
  const cells = new Map<string, number[]>();
  let gx0 = Infinity, gx1 = -Infinity, gy0 = Infinity, gy1 = -Infinity;
  let lon0 = Infinity, lon1 = -Infinity, lat0 = Infinity, lat1 = -Infinity;
  for (const b in parcels) {
    const c = parcels[b].centroid;
    if (!c) continue;
    const i = keys.length;
    keys.push(b);
    const cx = Math.floor(c[0] / CELL_DEG), cy = Math.floor(c[1] / CELL_DEG);
    if (c[0] < lon0) lon0 = c[0]; if (c[0] > lon1) lon1 = c[0]; if (c[1] < lat0) lat0 = c[1]; if (c[1] > lat1) lat1 = c[1];
    if (cx < gx0) gx0 = cx; if (cx > gx1) gx1 = cx; if (cy < gy0) gy0 = cy; if (cy > gy1) gy1 = cy;
    const k = cx + ":" + cy;
    const l = cells.get(k);
    if (l) l.push(i); else cells.set(k, [i]);
  }
  const near = (lon: number, lat: number, dLon: number, dLat: number) => {
    const x0 = Math.floor((lon - dLon) / CELL_DEG) - 1, x1 = Math.floor((lon + dLon) / CELL_DEG) + 1;
    const y0 = Math.floor((lat - dLat) / CELL_DEG) - 1, y1 = Math.floor((lat + dLat) / CELL_DEG) + 1;
    // a box over the whole table (the wider anchor radii on a small town) is every deed, in order
    if (x0 <= gx0 && x1 >= gx1 && y0 <= gy0 && y1 >= gy1) return all;
    const out: number[] = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const l = cells.get(x + ":" + y);
      if (l) for (const i of l) out.push(i);
    }
    return out.sort((a, b) => a - b);
  };
  const all = keys.map((_, i) => i);
  DRAW_GRID = { p: parcels, v, lon0, lon1, lat0, lat1, keys, cells, near };
  return DRAW_GRID;
}
const DRAW_MEMO = new Map<string, number>();
const DRAW_ON: unknown[] = [null, null, NaN, NaN];
/**
 * THE TOWN AS THE MONTH'S FIRST TRADE-AREA READ FOUND IT: each deed's floor area and floor
 * area x live demand, in grid order, and the whole table's two sums. Every trade area read
 * in the month sums out of this.
 *
 * It used to read each deed's area and live demand afresh for every lot and radius, and
 * memoise the answer per lot for the month — so a lot first asked after a house finished
 * (homes.ts writes `built` in place, which the memo key cannot see) read a different town
 * from a lot asked before it, and which lot was asked first was an accident of call order.
 * Now the month's trade areas all read one town. A deliberate change (results move; see the
 * commit), and the walk per lot is a sum over two arrays.
 */
let DRAW_SNAP: { area: Float64Array; ad: Float64Array; W: number; D: number } | null = null;
function drawSnap(s: GameState, parcels: Record<string, ParcelRecord>, G: DrawGrid) {
  if (DRAW_SNAP) return DRAW_SNAP;
  const n = G.keys.length, area = new Float64Array(n), ad = new Float64Array(n);
  let W = 0, D = 0;
  for (let i = 0; i < n; i++) {
    const b = G.keys[i], p = parcels[b];
    const a = s.built?.[b]?.bldgArea ?? p.bldgArea ?? 0;
    if (!(a > 0)) continue;
    area[i] = a;
    ad[i] = a * liveDemand(s, p.demandScore, p.block);
    W += a; D += ad[i];
  }
  DRAW_SNAP = { area, ad, W, D };
  return DRAW_SNAP;
}
export function tradeAreaDemand(s: GameState, parcels: Record<string, ParcelRecord>, bbl: string, radiusM: number): number {
  // KEYED ON THE STATE, NOT ON ITS `built` AND `blockD` OBJECTS (2026-12-15): nothing replaces those after a game
  // is made, so in a game they named the state; a crossing to Rust and back hands them back as new objects, and the
  // month's town was taken again part-way through the month (test/rs-drive.mjs --replace). Hash-identical.
  if (DRAW_ON[0] !== parcels || DRAW_ON[1] !== s || DRAW_ON[2] !== s.month || DRAW_ON[3] !== tableVersion(parcels)) {
    DRAW_MEMO.clear(); DRAW_SNAP = null;
    DRAW_ON[0] = parcels; DRAW_ON[1] = s; DRAW_ON[2] = s.month; DRAW_ON[3] = tableVersion(parcels);
  }
  const k = `${bbl}|${radiusM}`;
  const hit = DRAW_MEMO.get(k);
  if (hit !== undefined) return hit;
  const me = parcels[bbl];
  const c0 = me?.centroid;
  if (!c0) return me?.demandScore ?? 50;
  const mLon = M_PER_DEG_LAT * Math.cos((c0[1] * Math.PI) / 180);
  let w = 0, d = 0;
  // Every deed in the table, in table order, as the walk always went — but only the ones
  // in the cells the circle can touch (drawGrid): the same deeds, in the same order, so the
  // same sum to the last bit. The walk over the whole table, for every big vacant lot in
  // town at each anchor radius, every month, was a tenth of a grown region's month.
  // The distance test is the walk's own Math.hypot wherever it could matter: the squared
  // distance settles every deed clearly inside or clearly outside (a relative margin far
  // above rounding), and hypot is asked only within a hair of the edge.
  const G = drawGrid(parcels);
  const S = drawSnap(s, parcels, G);
  const cand = G.near(c0[0], c0[1], radiusM / mLon, radiusM / M_PER_DEG_LAT);
  const r2lo = radiusM * radiusM * (1 - 1e-9), r2hi = radiusM * radiusM * (1 + 1e-9);
  // a circle round the whole town is the whole town: the month's two sums, added in the same order
  const fx = Math.max(Math.abs(G.lon0 - c0[0]), Math.abs(G.lon1 - c0[0])) * mLon;
  const fy = Math.max(Math.abs(G.lat0 - c0[1]), Math.abs(G.lat1 - c0[1])) * M_PER_DEG_LAT;
  if (fx * fx + fy * fy < r2lo) { w = S.W; d = S.D; }
  else for (const i of cand) {
    if (!(S.area[i] > 0)) continue;
    const c = parcels[G.keys[i]].centroid;
    const dx = (c[0] - c0[0]) * mLon, dy = (c[1] - c0[1]) * M_PER_DEG_LAT, d2 = dx * dx + dy * dy;
    if (d2 > r2hi || (d2 >= r2lo && Math.hypot(dx, dy) > radiusM)) continue;
    w += S.area[i];
    d += S.ad[i];
  }
  const out = +(w > 0 ? d / w : (me.demandScore ?? 50)).toFixed(2);
  DRAW_MEMO.set(k, out);
  return out;
}

/**
 * The smallest lot an anchored centre fits on: a 30,000 sf neighbourhood
 * centre at its solved site plan (products.ts) needs about 100,000 sf. Only
 * vacant lots this big carry the trade-area reads, so the reader is never
 * asked of an ordinary town lot. [D: the products.ts site plan]
 */
export const ANCHORED_LOT_MIN_SF = 100_000;
export const ANCHOR_RADII = [...new Set(PRODUCT_KEYS.map((k) => PRODUCT_TYPES[k]).filter((p) => p.tradeRadiusM && p.anchors.length).map((p) => p.tradeRadiusM!))];
function stampTradeDraw(s: GameState, parcels: Record<string, ParcelRecord>, r: ParcelRecord): ParcelRecord {
  if (r.class !== "land" || !(r.lotArea >= ANCHORED_LOT_MIN_SF) || r.bldgArea > 0) return r;
  const draw: Record<number, number> = {};
  for (const m of ANCHOR_RADII) draw[m] = tradeAreaDemand(s, parcels, r.bbl, m);
  return { ...r, tradeDraw: draw };
}

/**
 * THE FACE/EFFECTIVE GROSS-UP — how far a QUOTE sits above what a deal nets.
 *
 * `effRentIdx` is the net-effective index: asking less the concession package
 * a tenant can extract at today's dial (market.ts). Valuation reads it, which
 * is right — an asset is worth what deals actually net.
 *
 * A QUOTE is not a net number. A landlord names the face rate and pays for the
 * deal in free rent and fit-out, and the leasing desk in this engine then
 * writes exactly that package on every letter. Quoting the effective index and
 * ALSO writing the package charged the concession twice: measured over four
 * seeds through a 35%-of-stock glut, letters signed at a straight-line net
 * effective 27% under the line the Economy page draws as "effective", and the
 * asking line was a rate nobody in the game was ever quoted (buildings quoted
 * 11-13% under it). This grosses the quote back to face so that the two lines
 * on the chart mean what the caption says: asking is quoted, effective is
 * struck.
 */
export function faceGrossUp(econ: Econ, use: BuiltClass): number {
  const eff = econ.effRentIdx?.[use] ?? 0;
  const ask = econ.rentIdx?.[use] ?? 0;
  if (!(eff > 0) || !(ask > 0)) return 1;
  return ask / eff;
}

// Achievable rent for NEW leases in a managed building: capital programs and
// the owner's rent stance move it off the pure market number.
//
// FACE, NOT EFFECTIVE. This is the number the parcel card prints, the letter
// arrives at, the renewal is scored against and the rent roll is marked to —
// every one of them a FACE rent, because the concession package is written
// separately on the deal itself. See faceGrossUp.
export function managedRentPsfYr(rec: ParcelRecord, econ: Econ, h: Holding, use?: BuiltClass): number {
  // A landmarked building is one people care about, and it lets a little
  // better than the market for the rest of its life. That premium is the
  // entire compensation for never being allowed to knock it down.
  // With a use, the rent of that component in its own market. Without one, the
  // blended number the whole building is worth — which is the right answer for
  // an appraisal and the wrong one for a lease.
  let m = use
    ? useRentPsfYr(rec, econ, h.condition, use, h.condIdx) * faceGrossUp(econ, use)
    : blendBy(rec, (u) => useRentPsfYr(rec, econ, h.condition, u, h.condIdx) * faceGrossUp(econ, u));
  // Programmes used to multiply here AND lift condIdx (PROGRAM_LIFT →
  // CONDITION_RENT_MULT). Measured on a 1940 office: condition lift 1.20×,
  // explicit lobby×1.04×facade×1.08 = 1.12×, both together 1.35× — the same
  // cheque twice. The condition channel stays; the arrival factor in
  // absorption.ts is velocity, not a third price. See QUALITY_BALANCE_PLAN.md §2.
  return m * askPremium(h, use);
}

/** The owner's ask on one use: its own where set (a mixed-use building priced by use), else the building's. */
export function stanceOf(h: Pick<Holding, "stance" | "stanceBy">, use?: BuiltClass): number {
  return (use !== undefined ? h.stanceBy?.[use] : undefined) ?? h.stance ?? 0;
}

/** The owner's asking posture and the landmark premium, on top of the market (managedRentPsfYr, absorption.ts currentAskPsfYr). */
export function askPremium(h: Pick<Holding, "stance" | "stanceBy" | "landmarked">, use?: BuiltClass): number {
  return (1 + ASK_STEP * stanceOf(h, use)) * (h.landmarked ? 1.07 : 1);
}
/**
 * One unit of `Holding.stance` on the ask: 8%. The stance was Fill / Market /
 * Push (−1 / 0 / +1) and is now any number — the owner's ask over or under
 * the market, as far as they like — kept in the old unit so a save's Push is
 * still +8%. [M: a unit, not a quantity.]
 */
export const ASK_STEP = 0.08;
/** The lowest ask an owner can post, in points against the market: −99, all but free (owner, 2026-12-07: "100% on each side"). Not −100: a tenant bids as a share of the post (leasing.ts offerForPlayer/tourOpen), so a $0 post draws no letter at all — a lease is a rent. [M: a definition, not a rail: nothing rests on it.] */
export const ASK_MIN_PCT = -99;
/** A stance as whole points of ask against the market (+3 = 3% over). */
export function askPctOfStance(stance: number | undefined): number {
  return Math.round((stance ?? 0) * ASK_STEP * 100);
}
/** Whole points of ask against the market, as a stance. */
export function askStanceOfPct(pct: number): number {
  const p = Number.isFinite(pct) ? Math.max(ASK_MIN_PCT, Math.round(pct)) : 0;
  return p / (ASK_STEP * 100);
}

/**
 * WHERE THE FLATS' ROLL IS HEADED: their own market, your asking posture and
 * the landmark premium — the same number the flats' lease-up is scored
 * against (leasing.ts), net of the concession gross-up because a flat's roll
 * is what it collects. The roll walked toward the BUILDING's blended market
 * rent with no posture in it, so Push +8% on flats slowed the letting and
 * collected nothing more, and flats over shops re-let at the shop rent.
 */
export function flatsMarkPsf(rec: ParcelRecord, econ: Econ, h: Holding): number {
  return managedRentPsfYr(rec, econ, h, "multifamily") / faceGrossUp(econ, "multifamily");
}
/**
 * WHAT A FLAT HERE IS OFFERED AT: to a household that tours it, and to a
 * sitting one at its renewal (households.ts). The mark (`flatsMarkPsf`) is
 * the engine's read of the market for this block, and it is what the books
 * mark the roll against; the street's landlords do not ask it, they ask what
 * their own guest cards say a flat lets for (streetRolls `priceFlats`).
 * Measured on two blocks built at seed 7919 (FLATS_LEASING_PLAN.md), the
 * mark ran 10-40% over what the households touring were paying, so a block
 * of the player's at "market" filled slower than the street's beside it for
 * no reason a renter would know. So the player may have its leasing office
 * price as theirs do (`flatsPricing: "office"`) or hold the mark (the
 * default); the owner's ask applies on top either way.
 */
export function flatsAskPsf(rec: ParcelRecord, econ: Econ, h: Holding): number {
  const px = h.flatsPricing === "office" ? h.flats?.px : undefined;
  return flatsMarkPsf(rec, econ, h) * (px !== undefined && Number.isFinite(px) ? Math.exp(px) : 1);
}
/** What the flats pay now: the roll in place (Holding.resRentPsf), at the mark until one is written. */
export function flatsRollPsf(rec: ParcelRecord, econ: Econ, h: Holding): number {
  return h.resRentPsf ?? flatsMarkPsf(rec, econ, h);
}

// OCCUPANCY IS A DISTRIBUTION, NOT A NUMBER.
//
// Every building in the city used to sit within a few points of its class
// norm — the only variation was a small cycle swing and a smaller demand
// nudge, so the whole tape read 90%+ and a "weak" building meant 87%. Real
// stock is nothing like that. Citywide office vacancy of twelve per cent is
// not every building at 88: it is most buildings nearly full and a long tail
// at 70, 55, 40 — the wrong corner, the dark lobby, the floor plates nobody
// wants — and that tail is where every value-add deal in history has lived.
//
// Three terms produce the spread:
//   cycle    — the whole market breathes together, harder than before
//   location — vacancy concentrates at the bottom of the market; a fringe
//              building loses tenants FIRST and re-lets LAST
//   character— RETIRED 2026-10-16: a per-building hash stood in for why
//              some buildings lease badly. The street's buildings now carry
//              real rolls (streetRolls.ts), and a 68% building is 68% because
//              of who left it and who would not come.
// RETIRED. This was the level occupancy sat at, and it disagreed with
// 1 - the natural rate by 1.5-6.0pp per class — see the derivation at `base` in
// useOccupancy. The level then came from a natural rate, and since 2026-11-08
// from the market's own vacancy (the tier's), so there is one answer to
// "how full is this class" instead of two. Kept only as a record of what the
// numbers used to be: office 0.84, retail 0.89, multifamily 0.94, industrial
// 0.87, against 0.885 / 0.915 / 0.955 / 0.930.

/**
 * A BUILDING THAT OPENED THIS MONTH IS EMPTY.
 *
 * Occupancy was a pure function of class, location and a per-building hash,
 * with no notion of age at all — so the day the city finished a tower it was
 * already 93% let, and every new building in town arrived stabilised. Nobody
 * has ever opened a building full. It takes two to three years of touring,
 * concessions and fit-out to fill one, and that lease-up is the single largest
 * risk in development — which the player carries in full on their own jobs and
 * everyone else was being handed for free.
 *
 * Apartments fill faster than offices because the space is fungible and the
 * leases are twelve months, which is why residential lease-up risk is priced
 * so much lower than commercial.
 */
/** Years from opening to a stabilised roll, by class. */
export const LEASE_UP_YEARS = (apt: boolean) => (apt ? 1.6 : 3.2);

function leaseUpFactor(rec: ParcelRecord, econ: Econ, apt: boolean): number {
  if (!rec.yearBuilt || econ.m === undefined) return 1;
  const nowYr = START_YEAR + econ.m / 12;
  const age = nowYr - rec.yearBuilt;
  if (age < 0 || age > 4) return 1;
  return leaseUpCurve(age, apt);
}

/**
 * The market's lease-up curve: the share of its stabilised occupancy a
 * building `ageYears` old is let at. Opens at a fifth let and climbs — the
 * shape of a real lease-up curve — to stabilised at LEASE_UP_YEARS. Exported
 * so a building with a real roll (tickLeasing's apartment walk) can be read
 * against the same curve the market reads every other new building on.
 */
export function leaseUpCurve(ageYears: number, apt: boolean): number {
  if (!(ageYears >= 0)) return 1;
  const span = LEASE_UP_YEARS(apt);
  if (ageYears >= span) return 1;
  return clamp(0.2 + 0.8 * Math.pow(ageYears / span, 0.75), 0.2, 1);
}

/** Share of a use's rentable space let on a street building's own roll (streetRolls.ts), or undefined. */
export function streetLetShare(rec: ParcelRecord, econ: Econ, use: BuiltClass): number | undefined {
  if (use === "multifamily") {
    const f = econ.flatRolls?.[rec.bbl];
    if (!f) return undefined;
    const cap = useRentableSf(rec, use);
    return cap > 0 ? Math.max(0, Math.min(1, f.occ / cap)) : undefined;
  }
  const roll = econ.streetRolls?.[rec.bbl];
  if (!roll) return undefined;
  const cap = useRentableSf(rec, use);
  if (!(cap > 0)) return undefined;
  let l = 0;
  for (const t of roll.t) if ((t.use ?? "office") === use) l += t.sf;
  return Math.max(0, Math.min(1, l / cap));
}

/**
 * `stabilised`: false — as is (a street building's own roll; else the model's read with the lease-up);
 * true — the occupancy it runs at once no longer new: its tier's vacancy today, its location kept, its
 * own roll and calendar out — what an appraiser capitalises before deducting the lease-up
 * (stabilisedIncome). There is no "natural" mode: no market publishes a vacancy norm.
 */
export function useOccupancy(rec: ParcelRecord, econ: Econ, use: BuiltClass, stabilised = false): number {
  // THE STREET'S BUILDINGS HAVE TENANTS NOW (streetRolls.ts). As-is, a
  // standing building the player does not own is exactly as full as its own
  // roll — the tenants a listing discloses and an appraiser counts. What
  // follows is the model's read, kept for the stabilised question (where the
  // building settles once its calendar is behind it) and for any building
  // with no roll: the player's own, a scheme on paper, a scratch economy.
  if (!stabilised) { const roll = streetLetShare(rec, econ, use); if (roll !== undefined) return roll; }
  const apt = use === "multifamily";
  // The swing*cycleDev term died here (ECONOMY.md): with the vacancy wire
  // below live, it counted the cycle twice — cityVac already carries the
  // phase, honestly now that the space market conserves tenants.
  // Location: 0.16 -> 0.22. Fringe market buildings run ~-9pp, prime ~+8pp,
  // which feeds the submarket table, so fringe neighbourhoods read looser and
  // the local-vacancy channel REINFORCES the arrival gradient instead of
  // fighting it.
  // PIVOTED ON THIS CITY'S OWN MEAN, not on a constant from another map.
  //
  // This read a hardcoded 0.62. `econ.locIdxMeanBy` is the sf-weighted mean
  // demandIdx of the built stock PER CLASS, measured once at init, and its own
  // doc comment says it exists to keep the location curves "mean-neutral on any
  // map" — it was simply never wired to the curve it was made for. Measured on
  // the reference town: the real pivots are office 0.562, retail 0.478,
  // multifamily 0.414, industrial 0.416, so against 0.62 this term was not a
  // location premium at all, it was a flat -1.3pp on office, -3.1pp on retail
  // and -4.5pp on multifamily and industrial, applied to the whole stock.
  // A shed competes with sheds, which is why the per-class pivot is the right
  // one and the town-wide `locIdxMean` is only the fallback.
  const locPivot = econ.locIdxMeanBy?.[use] ?? econ.locIdxMean ?? 0.62;
  const loc = 0.22 * (demandIdx(use === "retail" ? retailDemandOf(rec) : rec.demandScore) - locPivot);
  // NO DRAWN CHARACTER (2026-10-16). This added a fixed per-building hash —
  // ±11pp of idiosyncrasy and one building in eight "troubled" — standing in
  // for what made one building fuller than another. Every standing building
  // now has a roll of real tenants and households (streetRolls.ts), and how
  // full it is is what they did: its location, its quality, its price, its
  // owner. What is left here is the market's read for a building with no
  // roll — the player's own, a scheme on paper — and the stabilised question.
  // THE SPACE MARKET WAS NOT WIRED TO A SINGLE BUILDING.
  //
  // econ.cityVac[use] is recomputed every month out of stock, deliveries,
  // employment, absorption and price — the whole four-quadrant model the
  // Economy page draws graphs of — and NOTHING downstream ever read it. A
  // building's occupancy was a constant plus a nine-point swing on cycleDev,
  // so citywide office vacancy could go from 4.5% to 30% and every building in
  // town would sit at exactly the occupancy it had before. Measured on the
  // renderer, which is where it finally showed: pushing office vacancy from
  // 4.5% to 30% moved 0.34% of the pixels in the frame, against a noise floor
  // of 0.23%. The market was a set of numbers on a page about a city it could
  // not touch.
  //
  // THE LEVEL IS THE MARKET'S OWN OCCUPANCY (no-normal-vacancy step 7,
  // 2026-11-08). This was a DIFFERENCE from a "natural" vacancy — 1 − natural
  // at the tier, plus 85% of the gap between natural and today's — so a
  // building with no roll read most of the cycle and a fixed yardstick for
  // the rest, and the appraisers' "natural" mode read the yardstick alone.
  // Now it is the vacancy the building's own tier runs at today
  // (`scoreVacOf`, the street's bands by quality: a Class C building reads
  // the C market, where a glut of new towers lands), with its location on
  // top. Damping toward a norm is gone with the norm: a building that does
  // not reprice the moment the market does is one with a roll, and that is
  // read off the roll above.
  // The street's own vacancy (market.ts streetVac): the player's empty floors
  // are not an incumbent's, and the tenants the player takes from it are.
  const tierLive = !!econ.bands?.[use];
  const sc = tierLive ? overallScore(rec, econ, use) : 50;
  const vacNow = tierLive ? scoreVacOf(econ, use, sc) : (econ.streetVac?.[use] ?? econ.cityVac?.[use] ?? openingVac(use));
  // QUALITY SEGMENTS THE MARKET (ECONOMY.md) where the tiers are not live
  // (a scratch economy): the 1928 building carries ~3x the vacancy last
  // year's does, renormalised by the city's measured vintage mean so the
  // books reconcile. With the tiers live their own vacancy carries this.
  let vacHere = vacNow;
  if (!tierLive) {
    const age = Math.max(0, 2000 - (rec.yearBuilt || 1960));
    const vintage = Math.min(1.7, Math.max(0.5, 0.5 + age / 80));
    vacHere *= vintage / (econ.vintageMean ?? 1.0);
  }
  // THE ADDRESS ONCE (2026-12-11). With the tiers live, the building's tier
  // is read on its overall score, and the score is mostly its address
  // (SCORE_LOC_WEIGHT: 0.55-0.80), so `vacNow` already carries location; the
  // `loc` term added it a second time. Measured on the street's own rolls
  // (every standing building's tenants, streetLetShare) against the tier's
  // read, seed 12007 at months 32 and 93, sf-weighted: the slope of (let
  // share − tier read) on `loc` ran −0.46 to +0.13 across the four classes,
  // where a real location term reads 1.0; fringe flats let 95.1-95.3%
  // against a tier read of 94.2-95.5% and tier+loc of 89.8-91.2%. So the
  // appraisal and every bidder (propmarket.ts reads this stabilised) took
  // ~4 points of occupancy off a fringe building and put ~4 on a prime one
  // that its own market does not, and the build desk — which reads the
  // tier alone (proforma.ts stabilisedVacancy) — disagreed with both about
  // the same finished building. The term stands where the tiers do not (a
  // scratch economy), the only place nothing else reads the address.
  // The 0.28-0.99 band is a guard, not a level.
  const base = clamp(1 - vacHere + (tierLive ? 0 : loc), 0.28, 0.99);
  // AS-IF-STABILISED IS THE SAME BUILDING WITHOUT THE CALENDAR. `stabilised`
  // asks for the occupancy this building runs at once it is no longer new —
  // which is what an appraiser means by the phrase, and what the stabilised
  // leg of holdingValue has to be measured against. Everything else on this
  // engine wants the honest as-is number and gets it by default.
  return stabilised ? base : base * leaseUpFactor(rec, econ, apt);
}
export function occupancy(rec: ParcelRecord, econ: Econ): number {
  if (rec.class === "land") return 0;
  return blendBy(rec, (u) => useOccupancy(rec, econ, u));
}

/**
 * PHYSICAL OCCUPANCY OF A BUILDING YOU ACTUALLY OWN — commercial square feet
 * under lease plus residential square feet occupied, over the building.
 * `occupancy` above is the market's read on a building; this is the roll.
 *
 * It lived in the panel, which meant the number on screen and any number the
 * engine wanted to record were two implementations of one quantity. It is here
 * now, and the panel imports it.
 */
export function physicalOcc(rec: ParcelRecord, h: Holding): number {
  if (!rec.bldgArea) return 0;
  const comm = h.tenants.reduce((a, t) => a + t.sf, 0);
  const res = useRentableSf(rec, "multifamily") * (h.occ ?? 0);
  return Math.min(1, (comm + res) / Math.max(1, rentableSf(rec)));
}

// ---------------------------------------------------------------- the opex stack
// A single blended $/sf hides the two things that actually matter: which line
// items a tenant reimburses, and which ones the owner can do anything about.
// Split them, because the split is what a recovery clause is written against.
//
//   controllable — R&M, utilities, cleaning, admin. Systems capex bites here.
//   fixed        — insurance and the like. Property tax is separate; it has
//                  its own assessment and its own reimbursement treatment.
//
// $/sf/yr at costIdx 1.
// Apartments were carrying a 22% expense ratio, a number no operator has ever
// seen. Residential is the most operationally intensive class there is —
// payroll, turns, marketing, utilities the tenant does not pay — and it runs
// 40-45% before the capex reserve. Understating it made multifamily pencil on
// ninety-nine sites out of a hundred.
/**
 * INDUSTRIAL WAS $3.50/SF AND THE BUSINESS RUNS $0.50-1.50.
 *
 * A warehouse is a slab, a shell and a roof. There is no lobby to staff, no
 * lifts to service, no cleaning contract for common areas, no chilled water:
 * landlord-retained opex on a single-tenant shed is roughly $0.50-1.50/sf/yr
 * excluding taxes, and at the bottom of that band on an absolute-net deal
 * where the tenant carries the roof. This carried $2.30 controllable + $1.20
 * fixed = $3.50, which is 2.3x to 7x the real figure and read as 33% of base
 * rent where the business runs 5-12%.
 *
 * Corrected to $0.75 + $0.45 = $1.20/sf. Worth being honest about the size of
 * the consequence: because industrial leases here are overwhelmingly net, the
 * tenant reimburses most of this, so on a fully-let shed the owner's NOI moves
 * about 1% — the visible change is in the operating statement reading like an
 * industrial building instead of an office one, and in what a VACANT shed
 * costs to sit on, which is where the whole difference lands.
 * [K: the class levels and the fee are judgements; no survey figure checked.]
 */
export const OPEX_CONTROLLABLE: Record<BuiltClass, number> = { office: 4.17, retail: 3.20, multifamily: 6.21, industrial: 0.50 };
export const OPEX_FIXED: Record<BuiltClass, number> = { office: 1.72, retail: 1.54, multifamily: 2.01, industrial: 0.30 };
export const MGMT_FEE = 0.04;   // of effective gross income; office fees run 3-4% Class A, 4-5.5% Class B (CORE Advisors, Commercial Property Management Fees 2026) [S~]
/**
 * THE REPLACEMENT RESERVE ON A BLOCK OF FLATS, and it is NOT the management
 * fee — which is the confusion this constant exists to end.
 *
 * Apartments used to carry one 7% line doing two jobs, labelled "Reserves for
 * turns and repairs" on the statement and standing in for the management fee
 * as well. They are different money paid to different people for different
 * reasons: the fee is 3-4% of collections paid to whoever runs the building,
 * and the reserve is capital set aside for carpets, appliances, roofs and
 * turns — roughly $250-350 a unit a year, which on ordinary unit sizes is
 * about three points of collections. Together they are the seven points that
 * were there before, so this splits a number rather than changing one.
 * (Fannie Mae Multifamily Selling and Servicing Guide, Part III 105.01, 2026:
 * the replacement reserve is at least $250 per unit per year) [S]
 */
export const APT_RESERVE = 0.03;

/**
 * OPERATING COST IS ITS INPUTS (ONE_ECONOMY_PLAN.md step 8; FORMULA_LEDGER
 * item 17). The stack above was one number per class times the construction
 * cost index, so the janitor's pay, the electricity and the insurance all
 * moved with the price of concrete. Each line now follows what it is made of:
 *
 *   labour   cleaning, security, engineers, the office — the town's wage
 *   energy   the utilities the owner carries — the nation's prices and its oil
 *   repairs  repairs and maintenance — what the trades charge (the cost index)
 *   fixed    insurance and the like — the replacement cost it insures (the
 *            cost index) times the property-insurance market's rate, which
 *            hardens after a heavy loss year and when yields fall, then
 *            softens as capital comes back (inputs.ts)
 *
 * Shares of the controllable stack by class [S]: office from BOMA's
 * Experience Exchange Report (2019: cleaning $1.70, security and grounds
 * $0.90, administration $1.80 — labour 0.49; utilities $2.20 — 0.25; repairs
 * and maintenance $2.30 — 0.26); apartments from the NAA Survey of Operating
 * Income & Expenses (payroll, administration and marketing ~0.60 of the
 * controllable stack, utilities ~0.22, repairs ~0.18); retail common area
 * maintenance (ICSC: cleaning, security and landscaping ~0.45, utilities
 * ~0.25, repairs ~0.30); industrial is a roof, a slab and a lot (repairs
 * ~0.65, utilities 0.15, labour 0.20).
 *
 * Every component index equals the cost index on the day it began, so the
 * opening's opex is to the cent what it was.
 */
export const OPEX_MIX: Record<BuiltClass, { labour: number; energy: number; repairs: number }> = {
  office: { labour: 0.49, energy: 0.25, repairs: 0.26 },
  retail: { labour: 0.45, energy: 0.25, repairs: 0.30 },
  multifamily: { labour: 0.60, energy: 0.22, repairs: 0.18 },
  industrial: { labour: 0.20, energy: 0.15, repairs: 0.65 },
};
/** The controllable stack's index for a class: its inputs, weighted. */
export function opexCtrlIdx(cls: BuiltClass, econ: Econ): number {
  const o = econ.opexIdx;
  if (!o) return econ.costIdx;
  const w = OPEX_MIX[cls];
  return w.labour * o.labour + w.energy * o.energy + w.repairs * econ.costIdx;
}
/** The fixed stack's index: the cost index (replacement cost insured) times the insurance market's rate. */
export function opexFixedIdx(econ: Econ): number {
  const o = econ.opexIdx;
  return o ? econ.costIdx * Math.exp(o.ins) : econ.costIdx;
}

/** Total operating cost per sf/yr before management fee and property tax. */
/**
 * WHAT NEW PLANT SAVES ON THE CONTROLLABLE BILL: 18%, at the plant's first day
 * (the systems programme's saving since it was written; energy and repair
 * savings from replacing HVAC and controls run 15-30% of those lines, DOE /
 * ENERGY STAR retrofit studies) [S~]. It is `plantSave` of that, a share that
 * fades as the mechanicals age to the end of their life (value.ts plantSave).
 */
export const PLANT_SAVING = 0.18;
/**
 * HOW MUCH OF THE NEW-PLANT SAVING A BUILDING STILL HAS (BUILDING_QUALITY_PLAN.md
 * PR 5): none unless you replaced the plant (the systems programme); then the
 * mechanicals' place between new (where the building opens) and the end of
 * their life (PART_END). It was a flat 0.82 forever: a 1990 chiller still
 * saving in 2050. [D]
 */
export function plantSave(rec: { buildSpec?: number; grades?: BuildGrades }, h: Pick<Holding, "programsDone" | "parts" | "condIdx">): number {
  if (h.programsDone?.systems === undefined) return 0;
  const q = h.parts?.mech ?? h.condIdx ?? 0.6;
  const open = openingCondIdx(partSpec(rec, "mech"));
  return open > PART_END ? Math.max(0, Math.min(1, (q - PART_END) / (open - PART_END))) : 0;
}
/** `save`: the share of PLANT_SAVING the building has (plantSave); `true` is all of it, `false` none. */
export function opexPsf(cls: BuiltClass, econ: Econ, save: boolean | number, service?: -1 | 0 | 1): number {
  return OPEX_CONTROLLABLE[cls] * (1 - PLANT_SAVING * +save) * serviceSpec(service).opex * opexCtrlIdx(cls, econ)
    + OPEX_FIXED[cls] * opexFixedIdx(econ);
}

/** Controllable opex only — the half the service level moves; fixed costs are separate. */
function controllableOpexPsf(
  cls: BuiltClass, econ: Econ, save: boolean | number, service?: -1 | 0 | 1,
): number {
  return OPEX_CONTROLLABLE[cls] * (1 - PLANT_SAVING * +save) * serviceSpec(service).opex * opexCtrlIdx(cls, econ);
}

function managedOpexPsf(
  cls: BuiltClass, econ: Econ, save: boolean | number, service?: -1 | 0 | 1,
): number {
  return controllableOpexPsf(cls, econ, save, service) + OPEX_FIXED[cls] * opexFixedIdx(econ);
}

/**
 * A CHEAP BUILDING IS CHEAPER TO RUN.
 *
 * `opexPsf` is one number per class, city-wide, and it was charged to every
 * address alike. Measured at the opening bell across six seeds: apartment
 * rent runs $13.5 a rentable foot on the fringe fifth of the city and $48
 * on the prime fifth — a 3.6x spread, which is already the top of what the
 * location gradient means to produce — but a flat $8.23 of opex against both
 * turned that into a 10.8x spread in NOI (28% margin against 85%) and a
 * 13.9x spread in value per foot ($36 against $502). Half the city's flats
 * sat in a bin whose median value was $77 a foot, a standing 1986 waterfront
 * block appraised at $11, and a fringe building at 73% let earned less than
 * nothing. Real secondary metros run three to four times fringe to prime.
 *
 * The missing fact is that operating cost follows the building's station.
 * Payroll, turns, utilities the owner carries, the standard of the finishes
 * that get repaired: the NAA and IREM income-expense surveys put class-A
 * garden apartments at roughly 1.3x class-C opex per foot against rents
 * about 1.7x apart, which is an elasticity of about one half on the rent
 * level. Property tax is separate and already ad valorem; the management fee
 * is already a share of collections. This is applied through the SAME
 * location multiplier the rent reads, pivoted on the city's mean address, so
 * the average building's expense line does not move — the fringe gets
 * cheaper to run and the prime dearer, which is what the surveys say.
 *
 * Applied at every site that prices a PARCEL. The class-level pro formas
 * (`devPencils` at the P90 site, the order book's class check) read the mean
 * or their own location, as noted at each.
 */
export const OPEX_LOC_ELASTICITY = 0.5;
export function locOpexMult(rec: ParcelRecord, econ: Econ | undefined, cls: BuiltClass): number {
  return Math.pow(locationRentMult(rec, econ, cls), OPEX_LOC_ELASTICITY);
}

// THE LEGACY FLAT TABLE IS GONE. It was "kept for compatibility with anything
// still asking the old question", and the thing still asking was multifamily —
// which billed $10.00/sf while planDevelopment, the land residual and every
// other class read opexPsf() at $8.22. A compatibility shim with one caller is
// not a shim, it is a second answer, and this one was worth 22% of an
// apartment building's operating cost. Deleted so it cannot come back: there
// is one operating-cost model and opexPsf is it.

/**
 * What share of the expense stack a TYPICAL roll of each class bills back.
 *
 * These are not free parameters — they fall out of the lease basis each class
 * is written on (leasing.ts leaseBasis, one per class, owner 2026-11-18).
 * Shops and sheds are triple-net: the tenants pay the whole bill on what they
 * occupy. Office is full-service with a base-year stop, which recovers only the
 * growth above each lease's stop: across a roll whose leases are spread over
 * an 84-month term, at 2.5% a year, the recovered share of today's bill is the
 * mean over lease ages a in [0, 7] of 1 - 1.025^-a, about 8%. Apartments
 * recover nothing: a residential lease is gross, always.
 *
 * This exists so that the income quoted on the tape is the income the
 * building earns. Ignore recoveries and a triple-net retail building looks a
 * third poorer than it is; assume full recovery and a gross office building
 * looks richer. Either way the number on the screen is a lie, and the loan
 * sized against it is a lie too.
 * [D: triple-net 1; base-year 1 - (1 - 1.025^-7)/(7 ln 1.025) = 0.08; gross 0.
 * The mix it replaced — office 30% NNN, 58% base-year, 12% gross — read the
 * base-year leases as recovering a third, which they do only after decades of
 * inflation, and gave office 0.50.]
 */
export const RECOVERY_RATE: Record<BuiltClass, number> = {
  retail: 1, industrial: 1, office: 0.08, multifamily: 0,
};

/**
 * WHAT A CLASS'S RENT IS QUOTED ON, and the same rent on a net basis (2026-11-18).
 * The class rent indices are the face of the leases that signed, and a class's
 * leases are each written on one basis (leasing.ts leaseBasis): office full-service with a
 * base-year stop (the landlord pays the bills, the tenant only their growth),
 * shops and sheds triple-net, flats gross. So an office's $25 and a
 * shop's $14 are not the same kind of number, and set side by side they read
 * as office at nearly twice the shop. The net-equivalent takes out what the
 * landlord pays and does not recover: the class's unrecovered share
 * (1 - RECOVERY_RATE, the class's basis) of the market operating bill and
 * of the tax on an average building of the class (its value read as the NOI
 * at the class cap; tax left out of that NOI, a one-pass estimate) [D].
 */
export const LEASE_BASIS: Record<BuiltClass, { short: string; long: string }> = {
  office: { short: "full-service", long: "full-service with a base-year stop: the rent covers operating costs and tax; the tenant pays only their growth over the year it signed" },
  retail: { short: "NNN", long: "triple-net: the tenant pays its share of operating costs and tax on top of the rent" },
  industrial: { short: "NNN", long: "triple-net: the tenant pays its share of operating costs and tax on top of the rent" },
  multifamily: { short: "gross", long: "gross: the landlord pays operating costs and tax" },
};
/**
 * THE CLASS'S AVERAGE BILL, $/sf a year: the market operating bill for the
 * class and the tax on an average building of it (its value read as the NOI
 * at the class cap, tax left out of that NOI: a one-pass estimate) [D]. What
 * a triple-net tenant pays on top of its rent, and what a full-service rent
 * carries inside it.
 */
export function classExpensePsf(econ: Econ, k: BuiltClass, rent = econ.rentIdx?.[k] ?? 0): { opex: number; tax: number; total: number } {
  const opex = opexPsf(k, econ, false);
  const unrec = 1 - (RECOVERY_RATE[k] ?? 0);
  const occ = 1 - (econ.cityVac?.[k] ?? 0.08);
  const cap = Math.max(0.03, (econ.capRate?.[k] ?? 7) / 100);
  const valuePsf = Math.max(0, (Math.max(0, rent) * occ - unrec * opex) / cap);
  const tax = valuePsf * taxRate(econ);
  return { opex, tax, total: opex + tax };
}
export function netEquivalentRent(econ: Econ, k: BuiltClass, rent = econ.rentIdx?.[k] ?? 0): number {
  if (!(rent > 0)) return 0;
  return Math.max(0, rent - (1 - (RECOVERY_RATE[k] ?? 0)) * classExpensePsf(econ, k, rent).total);
}
/** What the market pays gross, $/sf a year: a triple-net rent plus the class's average bill; a full-service or gross rent is already gross. */
export function grossRent(econ: Econ, k: BuiltClass, rent = econ.rentIdx?.[k] ?? 0): number {
  return LEASE_BASIS[k].short === "NNN" ? rent + classExpensePsf(econ, k, rent).total : rent;
}

/** The share of the property-tax bill this building's owner actually eats. */
export function taxBorneShare(rec: ParcelRecord): number {
  if (rec.class === "land") return 1;
  return 1 - blendBy(rec, (u) => RECOVERY_RATE[u] * (u === "multifamily" ? 0 : 1));
}

/**
 * How a lease reimburses operating cost. This is the difference between an
 * office building that keeps its margin through an inflation decade and one
 * that quietly gives it all back.
 *
 *   nnn   — tenant pays its pro-rata share of opex AND taxes. Owner is flat.
 *   base  — base-year stop. The tenant reimburses only the growth in expenses
 *           above the level in the year it signed. Signed cheap in a cheap
 *           year and you carry that gap for the whole term; sign in an
 *           expensive year and the stop protects you.
 *   gross — the owner eats everything. Priced into the rent, in theory.
 */
export type Recovery = "nnn" | "base" | "gross";

export function recoveryOf(t: { recovery?: Recovery; net?: boolean }): Recovery {
  return t.recovery ?? (t.net ? "nnn" : "gross");
}

/**
 * What a tenant actually reimburses this year, in dollars, for opex and for
 * property tax. `baseStopPsf` is the expense level frozen at signing.
 */
/**
 * WHAT A TENANT WILL REIMBURSE of the service policy.
 *
 * Institutional service is +12% on the controllable half. An NNN clause
 * recovers the MARKET operating bill — the building's share of heat, tax,
 * insurance — not the extra front desk the landlord chose to staff. Lean
 * recovers lean (you cannot bill more than you spend). Above-market service
 * is an unrecovered amenity. See QUALITY_BALANCE_PLAN.md §3.
 */
export function recoverableService(service?: -1 | 0 | 1): -1 | 0 | 1 {
  return (Math.min(service ?? 0, 0)) as -1 | 0 | 1;
}

export function recoveryFor(
  t: { sf: number; recovery?: Recovery; net?: boolean; baseStopPsf?: number },
  opexNowPsf: number,
  taxNowPsf: number,
): { opex: number; tax: number } {
  const kind = recoveryOf(t);
  if (kind === "nnn") return { opex: t.sf * opexNowPsf, tax: t.sf * taxNowPsf };
  if (kind === "gross") return { opex: 0, tax: 0 };
  const stop = t.baseStopPsf ?? opexNowPsf + taxNowPsf;
  const overage = Math.max(0, opexNowPsf + taxNowPsf - stop);
  // a base-year stop recovers the growth, not the base — and it recovers it
  // against the combined bill, which is how the clause is actually written
  const total = overage * t.sf;
  const share = opexNowPsf + taxNowPsf > 0 ? opexNowPsf / (opexNowPsf + taxNowPsf) : 1;
  return { opex: total * share, tax: total * (1 - share) };
}

// PROPERTY TAX, BILLED THE WAY A TOWN BILLS IT. On net leases the tenant
// reimburses it; the landlord eats the share on vacant space and gross leases.
//
//   bill = roll value x ASSESS_RATIO x MILL_RATE x taxMult
//
// `h.assessed` (and citygov's `g.assessed`) is the ROLL VALUE — the assessor's
// fair market value as of the last revaluation, not today's price. The taxable
// assessment is a statutory fraction of it, and the mill rate is levied on
// that. This is the formula the Lincoln Institute / Minnesota Center for
// Fiscal Excellence study computes every city's bill with: "Net Tax Bill =
// [(Market Value x Sales Ratio) - Exemptions] x Assessment Ratio x Tax Rate"
// (50-State Property Tax Comparison Study for Taxes Paid in 2023, July 2024,
// p. 8). The sales ratio is not a constant here: it is the roll's lag behind
// the market, produced by the revaluation cycle below.
//
// THE CONVENTION IS CONNECTICUT'S, because one state's whole rulebook is
// coherent where a pick of numbers from several is not:
//   - ASSESS_RATIO: real property is assessed at 70% of its fair market value
//     at the last revaluation (CGS §12-62a(b); CT OPM, "Phase-In Revaluation
//     Overview": "70% of the property's revalued fair market value") [S].
//   - REVAL_YEARS: "Each municipality shall implement a revaluation not later
//     than the first day of October and every five years thereafter" (CGS
//     §12-62(b); CT OPM, Revaluation Date by Municipality) [S]. Between
//     revaluations the grand list does not follow the market.
//   - Not modelled: the local-option phase-in of increases over up to five
//     years (CGS §12-62c) — a town that adopts none bills the full new value
//     at once, which is what is built.
//   - WHERE THIS DEPARTS FROM CONNECTICUT: a SALE re-marks the deed at the
//     price (actions.ts executePurchase, `asIfOwned` below, every buyer's
//     quote). Connecticut does not reassess on sale; that is California's rule
//     (a change in ownership sets a new base-year value, Cal. Const. art. XIII
//     A §2, R&T Code §110.1). It stays because changing it reaches the
//     closing, the comps and every quote — recorded as a follow-up in
//     REAL_ECONOMY_PLAN.md, not hidden.
//
// THE LEVEL: the effective tax on a $1M commercial property averaged 1.809%
// of market value across the largest city in each state (53 cities) in 2023
// (median of the 53: 1.79%) (Lincoln Institute / MCFE, same study, p. 26)
// [S]. COMMERCIAL_EFFECTIVE is that figure on a FRESH roll (sales ratio 1,
// the level an IAAO ratio study targets); the study's cities carry their own
// sales ratios, so the bill this town actually levies on market value runs
// below it by exactly as much as its roll lags — which is the point. (This
// was 1.1%, tagged as disputed: its only source was NAHB's 0.89% on owner-occupied
// homes, not commercial property.)
/** Assessed at 70% of fair market value (CGS §12-62a(b); CT OPM) [S]. */
export const ASSESS_RATIO = 0.70;
/** A revaluation every five years (CGS §12-62(b); CT OPM) [S]. */
export const REVAL_YEARS = 5;
/** Commercial effective rate, $1M property, 53 largest cities, 2023: 1.809% (Lincoln Institute / MCFE 50-State Study, 2024) [S]. */
export const COMMERCIAL_EFFECTIVE = 0.01809;
/** The statutory rate on the taxable assessment (2.584%, 25.84 mills) — derived, not chosen [D]. */
export const MILL_RATE = COMMERCIAL_EFFECTIVE / ASSESS_RATIO;
/** The bill per dollar of ROLL value at the adopted rate: mill rate x assessment ratio [D]. */
export const TAX_RATE = MILL_RATE * ASSESS_RATIO;
/**
 * IS THIS JANUARY A REVALUATION? Every REVAL_YEARS years from the town's
 * founding (which opens on a fresh roll). One schedule for the whole town:
 * the city's grand list (citygov.ts) and every deed on it (sim.ts) are
 * re-marked the same January, the player's and everyone else's.
 */
export const isRevaluation = (m: number) => m > 0 && m % 12 === 0 && (m / 12) % REVAL_YEARS === 0;
/**
 * The rate this year: the statutory one times what City Hall levies against
 * it (`taxMult`, set every month by citygov.ts from the rate the council
 * adopted — a budget, a mayor's platform, a control board's surcharge). One
 * where no government has been seated, so an old save reads as before.
 */
export const taxRate = (econ?: { taxMult?: number }) => TAX_RATE * (econ?.taxMult ?? 1);

/**
 * WHAT A YEAR OF HOLDING IDLE DIRT COSTS, as a share of its value: the
 * property tax the council actually levies (`taxRate`), and a vacant-land
 * liability policy. This was a flat 1.2% — the statutory 1.1% plus a tenth of
 * a point — so a council that halved or doubled its rate (citygov.ts
 * `taxMult`) never reached the owner of an empty lot (found in #565). The
 * tenth of a point is the insurance that 1.2% always carried above the tax:
 * vacant-land general-liability cover runs a few hundred dollars a year a
 * lot, around 0.1% of a typical urban lot's value (commercial-lines quotes;
 * no building, so no property cover). [K: no quote checked.]
 */
const IDLE_LAND_INS = 0.001;
export const idleLandCarryRate = (econ?: { taxMult?: number }) => taxRate(econ) + IDLE_LAND_INS;

/**
 * WHAT A VACANT LOT EARNS WHILE IT WAITS, $/sf of land a year, net of what it
 * costs to run: a surface car park (2026-11-08).
 *
 * The engine gave a waiting lot no income at all — only the farm tracts had
 * one — so a lot nobody can build on was worth exactly its option, and once
 * the option was priced on a rent that reverts (propmarket.ts holdValueFor) a
 * fringe lot's option went to nothing, the broker's land survey printed
 * 0.0001-0.09 of the opening texture, and land-backed credit came apart
 * (60-year centuries, seeds 22/33). Vacant urban land in life is not idle:
 * the commonest interim use is a pay car park, run "as a temporary use of
 * land being held for future development" (VTPI, Transportation Cost and
 * Benefit Analysis 5.4, Parking, 2022), and the lot as an option to build
 * that pays a holding return while it waits is the textbook model of vacant
 * land (Titman 1985; Capozza & Helsley 1990). One rule for every holder: the
 * player books it as the lot's NOI (holdingNOIYr), a rival through its mark
 * (noiYr), and a land bidder counts it as the dividend of the option.
 *
 *   Spaces: off-street lots need 250-350 sf a space with aisles, 125-175 an
 *   acre by design; six surveyed lots averaged 85 an acre (VTPI 5.4) [S].
 *   Price: the US median monthly unreserved rate across 44 downtowns,
 *   $166.26 (Colliers International, North America Parking Rate Survey 2012)
 *   [S], in table dollars by CPI-U (229.6 -> 313.7, 2012 -> 2024) [S]. A town's
 *   downtown is its ninth-decile building site (locIdxDevP90, where devPencils
 *   prices the city's pro forma); away from it, and as the town's offices
 *   rise and fall, the rate moves with the office rent at the lot — parking
 *   is priced off the same commuters' demand. That proportionality is a
 *   stated shape [K], not a measured elasticity.
 *   Fill: the share of the town's offices let — a lot fills with the jobs
 *   around it [K].
 *   Cost: a simple suburban-standard surface lot, $436 a space a year of
 *   annualised paving and $400 of operation and maintenance (VTPI Table
 *   5.4.3-8, 2022 dollars; CPI-U 292.7 -> 313.7) [S], at the town's
 *   construction cost (costIdx). Property tax and the liability policy are
 *   the carry already charged (idleLandCarryRate).
 *
 * Zero where it does not pay.
 */
const PARK_SF_PER_SPACE = 43_560 / 85;
const PARK_RATE_MO = 166.26 * (313.7 / 229.6);
const PARK_COST_YR = (436 + 400) * (313.7 / 292.7);
export function interimUsePsfYr(rec: ParcelRecord, econ: Econ): number {
  if (!(rec.lotArea > 0)) return 0;
  if (rec.class !== "land" && rec.bldgArea > 0) return 0;
  const office = econ.effRentIdx?.office ?? econ.rentIdx?.office ?? 0;
  if (!(office > 0)) return 0;
  const pivot = econ.locIdxMeanBy?.office ?? econ.locIdxMean ?? 0.62;
  const shape = LOC_SPREAD.office;
  const cbd = Math.min(shape.max, Math.max(shape.min, Math.pow((econ.locIdxDevP90 ?? econ.locIdxMean ?? 0.62) / Math.max(0.01, pivot), shape.exp)));
  const rateMo = PARK_RATE_MO * (office / RENT_BASE.office) * locationRentMult(rec, econ, "office") / cbd;
  const fill = 1 - clamp(econ.cityVac?.office ?? openingVac("office"), 0, 1);
  const net = rateMo * 12 * fill - PARK_COST_YR * (econ.costIdx ?? 1);
  return net > 0 ? net / PARK_SF_PER_SPACE : 0;
}

/**
 * A VACANT LOT'S YEAR, LINE BY LINE ($/yr): the car park's net takings
 * (interimUsePsfYr) and the carry — property tax and the liability policy on
 * the lot's value (idleLandCarryRate). `noi` is what holdingNOIYr books every
 * month for a lot the player owns and what noiYr reads for anybody's, so the
 * property file shows the same statement the ledger is paid on.
 *
 * `site`: the lot is a building site (siteAtWork). The car park closed when
 * the ground broke, so it takes nothing; the tax and the liability policy on
 * the land are still the owner's (the job's soft costs do not carry them:
 * SOFT_COST above).
 */
export function lotStatementYr(rec: ParcelRecord, econ: Econ, site = false): { park: number; carry: number; noi: number } {
  const park = site ? 0 : interimUsePsfYr(rec, econ) * rec.lotArea;
  const carry = landValue(rec, econ) * idleLandCarryRate(econ);
  return { park, carry, noi: park - carry };
}

/**
 * IS THIS LOT A BUILDING SITE THIS MONTH (2026-12-08)? Ground has broken on
 * it: the player's job (`developments`), or a firm's or a private builder's
 * (`cityJobs`, once its start month has come; a stalled frame is still a
 * site). A lot that is being dug cannot park cars, so its owner's statement
 * drops the car park's takings (lotStatementYr `site`). Before this a lot kept
 * its full car park income through the whole build, for the player and for a
 * firm alike. One rule for every owner.
 */
export function siteAtWork(s: Pick<GameState, "developments" | "cityJobs" | "month">, bbl: string): boolean {
  if (s.developments?.[bbl]) return true;
  // read fresh: a memo of each list's earliest starts, checked by the list's length alone, would serve a stale
  // answer to a job edited in place or a list spliced to the same length
  for (const j of s.cityJobs ?? []) if (j.bbl === bbl && j.startM <= s.month) return true;
  return false;
}

/**
 * WHAT THE CAR PARK IS WORTH, $/sf of land: its net income capitalised the
 * way this engine capitalises any income — at the market's cap rate, with the
 * property tax the owner pays on the value solved in (V = NOI / (cap + t),
 * as `classValuePsf`), plus the liability policy (`idleLandCarryRate`). The
 * cap is the office market's: the car park is priced off the same commuters'
 * demand as the offices (interimUsePsfYr), so it carries the same risk.
 * The market's cap, like every residual (2026-11-28: the exit is the market cap).
 */
export function interimValuePsf(rec: ParcelRecord, econ: Econ): number {
  const c = interimUsePsfYr(rec, econ);
  if (!(c > 0)) return 0;
  const cap = Math.max(0.5, econ.capRate?.office ?? CAP_BASE.office) / 100;
  return c / (cap + idleLandCarryRate(econ));
}

/**
 * WHAT A FOOT OF EACH CLASS IS WORTH, citywide: NOI at the class's occupancy
 * today (or at `occ`) the way this engine computes NOI, capitalised at the class's cap
 * rate with the tax solve V = NOI / (cap + t(1 - recovery)). One copy, read by
 * the build brake (dev.ts cityValueToReplacement) and by the assessor's roll
 * (citygov.ts) — the city taxes the same value the market builds against.
 */
export function classValuePsf(e: Econ, k: BuiltClass, occ: number = 1 - (e.cityVac?.[k] ?? openingVac(k))): number {
  const rent = e.effRentIdx?.[k] ?? e.rentIdx[k];
  const opex = opexPsf(k, e, false);
  const recov = RECOVERY_RATE[k] ?? 0;
  const egi = rent * occ + opex * recov * occ;
  const noiPsf = egi - opex - egi * MGMT_FEE;
  const cap = Math.max(3, e.capRate[k]) / 100;
  return noiPsf / (cap + taxRate(e) * (1 - recov));
}

/**
 * THE SHARE OF A HOLDING'S TAX BILL AN ABATEMENT STILL FORGIVES (421-a, ICAP —
 * citygov.ts): the abatement the job was started under, for its years from
 * delivery. Zero once it has run out, or for a building that never had one.
 */
export function abatedShare(h: { taxAbate?: { pct: number; untilM: number } }, econ?: { m?: number }): number {
  const a = h.taxAbate;
  return a && (econ?.m ?? 0) < a.untilM ? a.pct : 0;
}

// ---------------------------------------------------------------- what the market charges for a location's risk

/**
 * THE PRICE OF A SUBMARKET'S RISK. A buyer asks more of income that has swung
 * more, and the market's price for a point of property income volatility is
 * about four tenths of a point of return: NCREIF unlevered excess returns
 * over their de-smoothed volatility, 1978-2019, run a Sharpe ratio of
 * roughly 0.3-0.5. The equity targets (EQUITY_PREMIUM) are for the class's
 * ordinary building, so only a submarket's volatility over the class's mean
 * is charged — and a calmer one is credited. A calibrated fact, not a spread.
 * The ratio is quoted on ANNUAL returns, so the volatility it prices is the
 * swing of a year's income, measured as one (propmarket.ts tickLocBeliefs).
 */
export const RISK_PRICE = 0.4;
/** A ten-year memory, as `growthExp`: what a submarket has done over a cycle, not a season. */
export const LOC_MEMORY_M = 120;
/** A year of months: the horizon the volatility RISK_PRICE prices is measured over. [M] */
export const LOC_YEAR_M = 12;

/**
 * THIS MONTH'S PRICE OF EACH BAND'S RISK, from what buyers have seen of it
 * (econ.locSeen, propmarket.ts tickLocBeliefs): per quality band, the
 * premium in points of yield and the income growth against the class (a
 * share a year). Built once a month, when the record moves, and kept on
 * econ.locRisk — a fresh object each month, so a memo keyed on it (the land
 * read) sees the market move. Null until a band has a year's change to
 * show; then each band's record is believed as far as it is long (credShrink).
 */
/**
 * HOW FULL AN EXPONENTIAL MEMORY STARTED FROM NOTHING IS after `n` entries:
 * the weight its LOC_MEMORY_M-month average has put on what it has seen. It
 * reads too calm (and too flat) until it has filled; dividing by this undoes
 * that. Each band's memory has run for the changes it has entered (`nb`).
 */
export function locFill(n: number): number {
  return 1 - Math.pow(1 - 1 / LOC_MEMORY_M, Math.max(1, n));
}

/** Each band's count of annual changes, for a record kept before `nb`: the class's count where the band has a variance, else none. */
export function locBandCounts(seen: { v: number[]; na: number }): number[] {
  return seen.v.map((v) => v > 0 ? seen.na : 0);
}

/**
 * HOW MANY MONTHS OF NEWS A BAND'S RECORD HOLDS, after `n` monthly entries
 * in an exponential memory: the memory's effective sample size,
 * (sum w)^2 / sum w^2 (Kish 1965) — n while it is young, 2M - 1 once it is
 * full. Each entry is a year's change taken every month, so neighbours
 * share eleven months of it: what that is worth in independent years
 * depends on what is read off it (locRiskTable).
 */
export function locMonths(n: number): number {
  if (!(n > 0)) return 0;
  const a = 1 / LOC_MEMORY_M, q = 1 - a;
  return (1 - Math.pow(q, n)) ** 2 * (1 - q * q) / (a * a * (1 - Math.pow(q, 2 * n)));
}

/**
 * HOW FAR TO BELIEVE EACH BAND'S OWN RECORD OVER THE CLASS'S, by how long
 * it is (2026-11-30): Buhlmann-Straub credibility, Z = n / (n + K), in its
 * empirical-Bayes form Z = VHM / (VHM + s2) for a band whose figure has
 * sampling variance s2 (EPV / n). VHM, how much the bands really differ, is
 * read off the bands themselves: the spread they show less the part their
 * own sampling noise explains (the nonparametric estimate; Buhlmann &
 * Straub 1970; Klugman, Panjer & Willmot, Loss Models, ch. 19; Efron &
 * Morris 1973). Each band's figure is moved that far from the class's mean
 * toward its own. Where the bands spread no more than their noise
 * explains, nothing is believed (Z = 0). `w` are the weights the class mean
 * is taken on.
 */
function credShrink(x: number[], s2: number[], w: number[], on: (j: number) => boolean): number[] {
  let W = 0, mx = 0;
  for (let j = 0; j < x.length; j++) if (on(j)) { W += w[j]; mx += w[j] * x[j]; }
  if (!(W > 0)) return x.slice();
  mx /= W;
  let disp = 0, noise = 0;
  for (let j = 0; j < x.length; j++) if (on(j)) { disp += w[j] * (x[j] - mx) ** 2; noise += w[j] * s2[j]; }
  const vhm = (disp - noise) / W;
  return x.map((v, j) => {
    if (!on(j)) return v;
    const z = vhm > 0 && Number.isFinite(s2[j]) ? vhm / (vhm + s2[j]) : 0;
    return z * v + (1 - z) * mx;
  });
}

/**
 * THE TRIGAMMA FUNCTION, psi'(x), x > 0: the variance of log(chi2_nu / nu)
 * is psi'(nu / 2) — exactly, for a sample variance of nu independent normal
 * draws; about 2 / nu once nu is large, and far more for a short record.
 * Recurrence up to 6, then the asymptotic series (Abramowitz & Stegun 6.4.12).
 */
function trigamma(x: number): number {
  if (!(x > 0)) return Infinity;
  let acc = 0;
  while (x < 6) { acc += 1 / (x * x); x += 1; }
  const i = 1 / x, i2 = i * i;
  return acc + i + i2 / 2 + i * i2 * (1 / 6 - i2 * (1 / 30 - i2 * (1 / 42 - i2 / 30)));
}

export function locRiskTable(e: Econ, k: BuiltClass): { prem: number[]; g: number[] } | null {
  const seen = e.locSeen?.[k], bk = e.bands?.[k];
  // nothing is believed before a band has a year's change to show; after
  // that, as far as its record is long (credShrink)
  if (!seen || !bk || !Array.isArray(seen.r) || !(seen.na > 0)) return null;
  const nb = seen.nb ?? locBandCounts(seen);
  // NO RECORD, NO PREMIUM (2026-11-30). A band too thin to be a market
  // (tickLocBeliefs: under half a per cent of the class's stock) enters no
  // annual change, so its variance stayed at nothing — and was read as a
  // perfectly calm submarket and credited about cred x RISK_PRICE x the
  // class's centre (flats band 2 -0.02 points at month 97, up to -0.15 on
  // seed 12007). A buyer who has never seen a submarket's record charges
  // nothing for it either way: no premium, no growth, and out of the centre.
  const has = (j: number) => bk.stock[j] > 0 && nb[j] > 0;
  // an exponential memory started from nothing reads too calm until it has
  // filled: correct for it, each band for its own run (locFill)
  const v0 = seen.v.map((v, j) => Math.max(0, v / locFill(nb[j])));   // a year's variance, as a share^2
  const g0 = seen.g.map((x, j) => x / locFill(nb[j]));
  let w = 0;
  for (let b = 0; b < v0.length; b++) if (bk.stock[b] > 0) w += bk.stock[b];
  if (!(w > 0)) return null;
  // HOW MUCH TO BELIEVE A THIN SUBMARKET. A band holding a few buildings
  // swings with every tenant who moves, and a buyer credits its record in
  // proportion to how much of the market it is (Buhlmann credibility: a band
  // with a tenth of the class's stock is believed halfway; a shape parameter).
  const credOf = (j: number) => (bk.stock[j] / w) / (bk.stock[j] / w + 0.1);
  // THE RECORD IS PHASED IN AS IT LENGTHENS (2026-11-30). The table switched
  // on whole once a class had twelve annual changes (month 24 of a new game,
  // and 24 months after loading an older save), and every appraisal, lender
  // mark and firm mark moved that month: on seed 12007 the flats' top band
  // went from 0 to +1.26 points of yield in one month, against month-on-month
  // moves of 0.17 or less after. A buyer believes a submarket's record as far
  // as it is long against how much the submarkets really differ (credShrink).
  // A year's swing is a variance: one year's squared change about its mean
  // has variance 2 sigma^4 [S: the normal's fourth moment, 3 sigma^4]; a
  // year's mean change has variance sigma^2.
  // The swing is shrunk as a log variance, whose sampling variance does not
  // depend on its size: psi'(nu / 2) for nu independent years (trigamma).
  // Overlapping annual changes taken monthly over T months estimate a year's
  // variance as well as nu = T x 3h / (2h^2 + 1) independent years, h = 12
  // (Bartlett 1946: the squared autocorrelations of h-overlapping sums,
  // sum (1 - |l|/h)^2), and their mean as well as T / h years, so a band's
  // mean growth has sampling variance (the class's year variance) x h / T.
  const h = LOC_YEAR_M;
  const mo = nb.map(locMonths);
  const wc = bk.stock.map((st, j) => st * credOf(j));
  const pos = (j: number) => has(j) && v0[j] > 0;
  const lv = v0.map((v) => Math.log(Math.max(v, Number.MIN_VALUE)));
  const lv1 = credShrink(lv, mo.map((t) => trigamma(t * 3 * h / (2 * h * h + 1) / 2)), wc, pos);
  let vw = 0, vbar = 0;
  for (let j = 0; j < v0.length; j++) if (has(j)) { vw += wc[j]; vbar += wc[j] * v0[j]; }
  vbar = vw > 0 ? vbar / vw : 0;
  const gr = credShrink(g0, mo.map((t) => t > 0 ? vbar * h / t : Infinity), wc, has);
  const sig = lv1.map((x, j) => v0[j] > 0 ? Math.sqrt(Math.exp(x)) * 100 : 0);   // annual, points
  // ...AND MEASURES EACH BAND AGAINST THE CLASS AS IT BELIEVES IT, not as the
  // raw records say. The equity targets are for the class's ordinary
  // building, so a premium must average to nothing over the class's stock.
  // Centring on the raw stock-weighted record and only then shrinking each
  // band toward it broke that: the thin bands' noise (one empty shed in a
  // band of two reads as a 300-point swing) sat in the centre but not in
  // their own, shrunk, premium — measured on seed 22 at year 10, the
  // industrial stock as a whole was credited 3.2 points of yield (the band
  // holding half of it 7.9 points, against a required yield of 7.9), and
  // its buildings priced at 1%. The centre that makes the credited premiums
  // average to zero is the credibility-weighted one, sum(w Z x) / sum(w Z)
  // (Buhlmann & Straub 1970, the collective estimate); the same for growth.
  let ws = 0, ms = 0, mg = 0;
  for (let j = 0; j < sig.length; j++) {
    if (!has(j)) continue;
    const wz = bk.stock[j] * credOf(j);
    ws += wz; ms += wz * sig[j]; mg += wz * gr[j];
  }
  if (!(ws > 0)) return null;
  ms /= ws; mg /= ws;
  // where no band is believed to differ, nothing is charged (not the
  // rounding left by averaging equal numbers)
  const one = (xs: number[]) => { const r = xs.filter((_, j) => has(j)); return r.every((x) => x === r[0]); };
  const flatS = one(sig), flatG = one(gr);
  // the growth is a year's change already (tickLocBeliefs)
  return {
    prem: sig.map((s, j) => has(j) && !flatS ? credOf(j) * RISK_PRICE * (s - ms) : 0),
    g: gr.map((x, j) => has(j) && !flatG ? credOf(j) * (x - mg) : 0),
  };
}

/**
 * WHAT THE MARKET CHARGES FOR THIS BUILDING'S LOCATION RISK — ONE ANSWER
 * (2026-11-29). The premium in points of yield its band's income swing
 * earns (locRiskTable), and the band's income growth against the class.
 * Every buyer adds the premium to its required yield (propmarket.ts
 * dealView / valueTo), and the appraiser adds the same premium to the
 * building's cap (capRateFor) — so the dev desk's exit yield, the land
 * residual and every lender's appraisal read it too.
 *
 * It had two answers. The buyers charged this premium; the appraiser read
 * location off a log-linear slope in the address's demand fitted to the
 * prints (capFit), which cannot carry a premium that is not a line in the
 * address — industrial's runs -1.9 points at band 5 and +3.0 at band 7 on
 * seed 12007, while the grid gave the top addresses a cap 2.8% (log) lower.
 * So the bids on a let building scattered around its appraisal by the
 * premium: corr(best eligible bid / appraisal, premium) = -0.90 office,
 * -0.95 industrial (tools/value-parity.mjs, months 12-60), and the value-add
 * bot's let sheds in bands 7-8 drew 0.44-0.64 of their appraisal.
 *
 * The appraiser's practice is the sales-comparison grid: a market cap from
 * comparable sales, each adjusted for how the subject differs, location
 * first (Appraisal Institute, The Appraisal of Real Estate, 14th ed., chs.
 * 18 and 23, market extraction). The comps are buyers' prices, so each
 * already carries the premium of the place it traded: the appraiser takes
 * each comp's own premium out before it enters the grid (propmarket.ts
 * capSee, `lp`) and adds the subject's — the paired-sales adjustment for
 * location, at the price the market charges for it. The grid's slopes are
 * then what location, condition and spec are worth beyond that risk.
 */
export function locRiskPremium(e: Econ, rec: ParcelRecord, k: BuiltClass, condIdx?: number): { prem: number; g: number } {
  const t = e.locRisk?.[k];
  if (!t || rec.class === "land" || !(rec.bldgArea > 0)) return { prem: 0, g: 0 };
  // READ AT THE ADDRESS (2026-12-05). The table is measured on the quality
  // bands, which are mostly the address; reading it at the building's own
  // score moved a building built better into the next band's record and
  // charged it that band's swing — a Trophy office on a Standard one's lot
  // was capped 0.3 points higher for its spec (BUILD_CLASS_PLAN.md §11).
  // Location risk is the address's: it is read at the address with an
  // ordinary building on it (`condIdx` no longer moves it).
  // [K: 50, the middle of the building scale, as overallScore reads a lot with no building clock.]
  void condIdx;
  const w = SCORE_LOC_WEIGHT[k] ?? 0.5;
  const b = Math.max(0, Math.min(N_BANDS - 1, Math.floor((w * locScoreOf(rec, k) + (1 - w) * 50) / 10)));
  return { prem: t.prem[b] ?? 0, g: t.g[b] ?? 0 };
}

// ---------------------------------------------------------------- what a signed lease is worth over the market's rent

/**
 * THE PRICE OF MARKET RISK THAT A SIGNED LEASE DOES NOT CARRY, in a share of
 * yield (2026-12-14): RISK_PRICE (the price of a point of property income
 * volatility, sourced above) times the swing of a year's income a foot in
 * this class, as buyers have seen it (econ.classSeen, propmarket.ts
 * tickLocBeliefs; the memory's fill corrected as locFill does). A lease's
 * rent does not move with the market for its term; the market's rent does.
 * No record, no premium.
 *
 * Measured (tools/mdga/lease-risk.mjs, 20 years, seeds 7919 / 12007): office
 * 7.0% / 10.6% a year, shops 6.2% / 5.1%, sheds 4.4% / 6.3% — 1.8 to 4.2
 * points of yield. Tenant credit is not in it: a tenant's failure is its own
 * books' (leasing.ts tickTenantFin), and the lease is priced here as paid.
 */
export function contractRiskPrice(econ: Econ, k: BuiltClass): number {
  const cs = econ.classSeen?.[k];
  if (!cs || !(cs.n > 0) || !(cs.v > 0)) return 0;
  return RISK_PRICE * Math.sqrt(cs.v / locFill(cs.n));
}

/**
 * THE BUILDING'S RENT ROLL IF IT WERE ORDINARY, $/yr of face rent: its
 * commercial feet at the occupancy its tier stabilises at, at the face rent
 * its own read gives (the effective rent grossed up by the market's package,
 * space.ts packageOf) — the units a lease's `w` is in (rollTerms). Flats are
 * let on a year's lease and carry no term to speak of: none.
 */
export function ordinaryRollRent(rec: ParcelRecord, econ: Econ, condition: Condition, condIdx?: number): number {
  let R = 0;
  for (const u of uses(rec)) {
    if (u === "multifamily") continue;
    const sf = useRentableSf(rec, u);
    if (!(sf > 0)) continue;
    R += sf * useOccupancy(rec, econ, u, true) * apprRentPsfYr(rec, econ, condition, u, condIdx) / Math.max(0.05, 1 - packageOf(econ, u));
  }
  return R;
}

/**
 * WHAT THE LEASES IN PLACE ARE WORTH OVER THE ORDINARY BUILDING'S, $
 * (2026-12-14): a signed lease's rent is discounted at `r` less the market
 * risk it does not carry (contractRiskPrice) for the years it has left; the
 * same for an ordinary roll of this building's size — its leases spread
 * evenly over the class's term (market.ts LEASE_TERM_M) — is taken off, so
 * an ordinary building gains nothing. The cap index is struck on ordinary
 * buildings, and the premium centres on them, as the location premium does
 * (locRiskTable).
 *
 * So a building let whole on a long lease is worth more than its stabilised
 * value says, and an empty one less, by what its missing leases would have
 * been worth — what buyers of empty buildings and of fully let ones pay in
 * life [S: Appraisal Institute, The Appraisal of Real Estate, 15th ed.,
 * ch. 23: leased and speculative cash flows discounted at different rates].
 * Measured with the model in lease-risk.mjs (both seeds): let whole for ten
 * years +3% to +8%, three years about -1%, empty -1% to -3%.
 *
 * Read by every bidder (propmarket.ts valueTo), every firm's plan (plans.ts
 * solve and ownRead) and the appraiser (termAndReversionParts), each at its
 * own discount rate. A building whose roll is not known (the street's, not
 * disclosed) is read as ordinary: nothing.
 */
export function contractPremiumValue(econ: Econ, k: BuiltClass, leases: readonly { w: number; yrs: number }[], ordRent: number, r: number): number {
  return contractPremiumAt(k, contractRiskPrice(econ, k), leases, ordRent, r);
}
/** contractPremiumValue at a given price of the market's risk `p` (contractRiskPrice), for a reader that carries it (plans.ts Stream). */
export function contractPremiumAt(k: BuiltClass, p: number, leases: readonly { w: number; yrs: number }[], ordRent: number, r: number): number {
  if (!(p > 0) || k === "multifamily") return 0;
  const lo = Math.max(0.005, r - p);
  const ann = (y: number, T: number) => (T > 0 ? (y > 1e-9 ? (1 - Math.pow(1 + y, -T)) / y : T) : 0);
  let dv = 0;
  for (const l of leases) dv += l.w * (ann(lo, l.yrs) - ann(r, l.yrs));
  if (ordRent > 0) {
    // twelve tranches, mid-month of each twelfth of the term [M: the midpoint rule]
    const term = LEASE_TERM_M[k] / 12;
    let avg = 0;
    for (let i = 0; i < 12; i++) { const T = ((i + 0.5) / 12) * term; avg += ann(lo, T) - ann(r, T); }
    dv -= ordRent * avg / 12;
  }
  return dv;
}

/**
 * THE APPRAISER'S CAP RATE FOR THIS BUILDING: comps plus income.
 *
 * The class's cap rate is what its closed deals say (propmarket.ts
 * tickCapRead: the appraisers' index of the prints, each net of its own
 * location risk premium, restated to a reference building through a
 * time-dummy hedonic grid), and this building's is that read moved by the adjustment grid
 * the same prints were fitted to — location, condition and spec, each worth
 * whatever the buyers who closed actually paid for it (econ.capFit) — plus
 * the premium the market charges for this building's location risk
 * (locRiskPremium, the one every buyer adds to its yield). Before any print
 * exists the grid is flat and the read is the opening survey's; the premium
 * is nothing before the bands have a year's record, and grows in as far as
 * their records are long and really differ (locRiskTable).
 *
 * The class read is the ordinary building's: the premiums average to
 * nothing over the class's stock (locRiskTable), so the reference cap is the
 * cap of a building at the class's average risk.
 *
 * Nothing here is a spread asserted by a formula: the location, quality,
 * spec, reserve and product spreads and the floor over the ten-year
 * (FORMULA_LEDGER.md #2, #3) are gone. A trophy trades tighter than a walk-up
 * on the edge of town only if the bidders paid more for it — and they do when
 * the stack of money that wants it is cheaper, its plant needs less reserve,
 * and more of them are in the room (propmarket.ts valueTo / bidRound).
 *
 * The bound at 2-20% is a guard on a broken input, not a price.
 */
export function capRateFor(rec: ParcelRecord, econ: Econ, condition: Condition, condIdx?: number): number {
  const base = rec.class === "land" ? 6 : blend(rec, econ.capRate) || 6;
  const cls = (rec.class === "land" ? "office" : rec.class) as BuiltClass;
  const b = econ.capFit?.[cls];
  const q = condIdx ?? COND_CENTRE[condition] ?? 0.65;
  const risk = locRiskPremium(econ, rec, cls, q).prem;
  if (!b) return clamp(base + risk, 2, 20);
  const loc = Math.max(0, Math.min(1, demandLinear(rec.demandScore) / 100));
  const spec = rec.buildSpec ?? 0.5;
  // the reference building (propmarket.ts CAP_REF_X): mid location, standard, market spec
  const adj = b[0] * (loc - 0.5) + b[1] * (q - 0.6) + b[2] * (spec - 0.5);
  return clamp(base * Math.exp(adj) + risk, 2, 20);
}


// Appraisals are opinions. Each parcel's appraisal carries a stable bias off
// true value, and the honest range around it is about ±6%. Offers and lender
// sizing run off true value — the band is what YOU get to see.
export function appraise(bbl: string, value: number): { lo: number; mid: number; hi: number } {
  let hsh = 2166136261;
  for (let i = 0; i < bbl.length; i++) { hsh ^= bbl.charCodeAt(i); hsh = Math.imul(hsh, 16777619); }
  const bias = (((hsh >>> 8) % 1000) / 1000 - 0.5) * 0.07; // ±3.5%, fixed per parcel
  const mid = value * (1 + bias);
  return { lo: mid * 0.94, mid, hi: mid * 1.06 };
}

// market-implied NOI before property tax (unowned parcels; also the
// stabilized case for owned). Tax is capitalized in assetValue.
export function noiYr(
  rec: ParcelRecord, econ: Econ, condition: Condition, stabilised = false, condIdx?: number,
  /** A forecast occupancy by use in place of the market read (a pro forma's: proforma.ts `developmentProForma`). */
  occOf?: (use: BuiltClass) => number,
): number {
  if (rec.class === "land" || !rec.bldgArea) {
    // carry: taxes and insurance bleed on idle land (idleLandCarryRate),
    // against what the lot earns as a car park while it waits (interimUsePsfYr)
    return lotStatementYr(rec, econ).noi;
  }
  // ONE OPERATING-COST MODEL.
  //
  // This used to apply a flat expense RATIO per class while an owned building
  // was run through the line-item stack — two different numbers for the same
  // building. Worse, those ratios were all-in figures that already carried
  // property tax, so `noiAfterTaxYr` then took the tax off a second time. The
  // effect was that a building's NOI rose by a median of 31% the moment you
  // bought it: the tape, the acquisition panel and the loan desk were all
  // quoting income a third below what the asset actually earned.
  //
  // So it is the line-item stack here too — rent, less operating cost per
  // square foot, less the management fee — and property tax is subtracted
  // exactly once, in `noiAfterTaxYr`, where it says it is. A useful property
  // falls out for free: because operating cost is per square foot and rent is
  // not, an expensive corner runs a LOWER expense ratio than a cheap one,
  // which is how the business actually works and which no flat ratio can say.
  // (inline, not through noiLines: noiYr runs millions of times a game and an
  // object a call was a tenth of the run in garbage collection; same sums,
  // same order, so the two agree to the cent)
  let rent = 0, recovered = 0, opex = 0;
  for (const use of uses(rec)) {
    const sf = useRentableSf(rec, use); if (sf <= 0) continue;
    const occ = occOf ? occOf(use) : useOccupancy(rec, econ, use, stabilised);
    const op = sf * opexPsf(use, econ, false) * locOpexMult(rec, econ, use);
    // a standing building at its own read (apprRentPsfYr); a pro forma (`occOf`) prices a building not yet let
    rent += sf * (occOf ? useRentPsfYr : apprRentPsfYr)(rec, econ, condition, use, condIdx) * occ;
    opex += op;
    recovered += op * occ * RECOVERY_RATE[use];
  }
  const egi = rent + recovered;
  return egi - opex - egi * MGMT_FEE;
}

/**
 * THE INCOME STACK, LINE BY LINE — the exact arithmetic `noiYr` returns, with
 * its parts kept, so a pro forma on screen adds up to the engine's NOI (one
 * quantity, one answer). `gpr` is rent at 100% occupancy; `vacancy` what the
 * occupancy read takes off it; `recovered` the operating cost let space bills
 * back; `egi` = rent collected + recoveries; `opex` the operating cost of the
 * whole building; `mgmt` the management fee on EGI. Property tax is not in
 * here: it is subtracted once, where the caller says so (noiAfterTaxYr; a
 * development pro forma's taxYr1). Built buildings only.
 */
export function noiLines(
  rec: ParcelRecord, econ: Econ, condition: Condition, stabilised = false, condIdx?: number,
  occOf?: (use: BuiltClass) => number,
): { rentable: number; gpr: number; vacancy: number; recovered: number; egi: number; opex: number; mgmt: number; noi: number } {
  let rent = 0, recovered = 0, opex = 0, gpr = 0, rentable = 0;
  for (const use of uses(rec)) {
    // Income and opex on RENTABLE feet. Industry $/sf is BOMA rentable;
    // quoting it on gross (core, stairs, risers in) was the largest fake
    // number still standing — every rent, NOI and cap rate ~17% high.
    const sf = useRentableSf(rec, use);
    if (sf <= 0) continue;
    const occ = occOf ? occOf(use) : useOccupancy(rec, econ, use, stabilised);
    const op = sf * opexPsf(use, econ, false) * locOpexMult(rec, econ, use);
    const full = sf * (occOf ? useRentPsfYr : apprRentPsfYr)(rec, econ, condition, use, condIdx);
    rent += full * occ;
    gpr += full;
    rentable += sf;
    opex += op;
    // ...and what a typical roll of that class bills back. Recovery is
    // pro-rata on LET space, so an empty building eats its own expenses.
    recovered += op * occ * RECOVERY_RATE[use];
  }
  const egi = rent + recovered;
  const mgmt = egi * MGMT_FEE;
  return { rentable, gpr, vacancy: gpr - rent, recovered, egi, opex, mgmt, noi: egi - opex - mgmt };
}

/**
 * A DEVELOPMENT'S THREE STABILISED NOIs IN ONE PASS (perf, 2026-12-01): the
 * pro forma reads the as-built building at the underwritten rents (`uw`), at
 * today's rents (the construction lender's), and at today's rents on the
 * lender's occupancy floor. Each is exactly `noiYr(rec, e, "good", true,
 * undefined, occ)` — same sums, same order, to the cent — but the uses, their
 * feet, their operating cost (which no rent index enters) and the occupancy
 * are read once, not three times. `lines` is `noiLines` at `uw`, when asked.
 * Built records only.
 */
export function devNoiTriple(
  rec: ParcelRecord, uw: Econ, econ: Econ,
  occOf: (use: BuiltClass) => number, lenderOcc: (use: BuiltClass) => number,
  /** The condition it opens in (openingCondIdx): see proforma.ts THE BUILDING AS IT OPENS. */
  condIdx?: number,
): { uw: number; bank: number; spec: number; lines: ReturnType<typeof noiLines> } {
  let rentU = 0, recU = 0, rentB = 0, recB = 0, rentS = 0, recS = 0, opex = 0, gpr = 0, rentable = 0;
  for (const use of uses(rec)) {
    const sf = useRentableSf(rec, use); if (sf <= 0) continue;
    const occ = occOf(use), occL = lenderOcc(use);
    const op = sf * opexPsf(use, uw, false) * locOpexMult(rec, uw, use);
    const fullU = sf * useRentPsfYr(rec, uw, "good", use, condIdx);
    const fullB = sf * useRentPsfYr(rec, econ, "good", use, condIdx);
    rentU += fullU * occ; rentB += fullB * occ; rentS += fullB * occL;
    gpr += fullU; rentable += sf; opex += op;
    recU += op * occ * RECOVERY_RATE[use]; recB += op * occ * RECOVERY_RATE[use]; recS += op * occL * RECOVERY_RATE[use];
  }
  const egiU = rentU + recU, egiB = rentB + recB, egiS = rentS + recS;
  const mgmt = egiU * MGMT_FEE;
  return {
    uw: egiU - opex - egiU * MGMT_FEE, bank: egiB - opex - egiB * MGMT_FEE, spec: egiS - opex - egiS * MGMT_FEE,
    lines: { rentable, gpr, vacancy: gpr - rentU, recovered: recU, egi: egiU, opex, mgmt, noi: egiU - opex - mgmt },
  };
}

/**
 * NET OPERATING INCOME, the way the industry defines it: after real estate
 * taxes. `noiYr` above deliberately stops short of them, because valuation
 * capitalises pre-tax income at a tax-loaded cap rate — algebraically the same
 * answer, and it avoids the circularity of taxing a value you have not
 * computed yet. But that number must never reach a player or a lender.
 *
 * It was reaching both. The tape, the acquisition panel and the loan desk were
 * all quoting income that ignored a bill running about 1.1% of value a year,
 * so every building looked roughly 110 basis points better than it was, every
 * loan was sized against income the building would never earn, and NOI fell
 * the moment you closed — because owned assets were computed correctly and
 * unowned ones were not.
 */
export function noiAfterTaxYr(rec: ParcelRecord, econ: Econ, condition: Condition, price: number): number {
  if (rec.class === "land" || !rec.bldgArea) return noiYr(rec, econ, condition);
  return noiYr(rec, econ, condition) - price * taxRate(econ) * taxBorneShare(rec);
}

/**
 * THE STABILISED PRO-FORMA, AND IT IS NOT THE GOING-IN NUMBER.
 *
 * What this building earns once it is full — the same expense stack, the same
 * recoveries, the same tax bill, run against the occupancy the market says an
 * asset like this one settles at rather than the occupancy it has today. An
 * offering memorandum shows it, and it should: the SPREAD between this and
 * `inPlace().noi` below is the entire value-add trade, and a player who cannot
 * see it cannot tell a bargain from a leasing problem.
 *
 * It must never be the headline. It is a forecast, it is the seller's forecast,
 * and getting there costs money and years that this number does not carry.
 */
export function proFormaNOIYr(rec: ParcelRecord, econ: Econ, condition: Condition, price: number): number {
  if (rec.class === "land" || !rec.bldgArea) return noiYr(rec, econ, condition, true);
  return noiYr(rec, econ, condition, true) - price * taxRate(econ) * taxBorneShare(rec);
}

/**
 * WHAT THE SELLER HAS DISCLOSED: the rent roll, the residential occupancy, and
 * the grade the deed will convey. This is a FACT about the building, not an
 * estimate of one — see Listing.roll and Approach.roll for why it is written
 * once, when the building comes to market or the conversation opens, and never
 * regenerated.
 */
export interface Disclosure {
  roll?: Tenant[];
  occ?: number;
  cond?: Condition;
  condIdx?: number;
  resRentPsf?: number;
}

/**
 * ONE APPRAISAL FOR A BUILDING YOU DO NOT OWN YET.
 *
 * The parcel desk appraised a listed building with `assetValue` — the class
 * model's opinion of a building like this one, at market occupancy, with no
 * roll and no roll-quality spread — while the ask was struck on
 * `conveyedValue` (the roll, taxed at nothing) and the deed, the day it
 * closed, marked at `holdingValue` (the roll, taxed at the price). Three
 * readers, three numbers, and "vs appraisal −7%" on a card whose appraisal
 * was not an appraisal of this building. Measured on the tape (six seeds,
 * `askmark`): the class model ran 35% over the roll-based value on a 96%-let
 * shop with one short tenant, and under it on a full block of flats.
 *
 * A lender's appraiser, a buyer's underwriter and the seller's broker all
 * read the same thing: the rent roll in hand, its gap to market held for as
 * long as its leases run, capitalised at the building's cap rate, taxed at
 * the standing assessment. That is
 * `holdingValue` on the disclosed roll, which is the same function the deed
 * will be marked with after the closing — so the only thing that changes at
 * the closing table is the tax reassessment at the price, and the card says
 * so. A building with no disclosure (nobody has listed it, nobody has rung)
 * still gets the class model, because there is nothing else to read.
 */
export function marketAppraisal(s: GameState, rec: ParcelRecord, bbl: string, grade: Condition | undefined, parcels: Record<string, ParcelRecord>): number {
  const own = s.holdings?.[bbl];
  if (own) return ownedHoldingValueFromRec(s, rec, own, parcels);
  return rawMarketAppraisal(s, rec, bbl, grade, parcels) * marketAdj(s, rec);
}
/** The appraisal before the market check (marketAdj): what the comps and the building's income say. */
export function rawMarketAppraisal(s: GameState, rec: ParcelRecord, bbl: string, grade: Condition | undefined, parcels: Record<string, ParcelRecord>): number {
  const own = s.holdings?.[bbl];
  if (own) return ownedValueParts(s, rec, own, parcels).value;
  const d = rec.class !== "land" && rec.bldgArea > 0 ? disclosureFor(s, bbl) : null;
  const cond = d?.cond ?? grade ?? initialCondition(rec);
  const idx = d?.condIdx ?? condIdxForGrade(s, rec, d?.cond ?? grade);
  if (!d) return assetValue(rec, s.econ, cond, idx);
  const vessel = { ...asIfOwned(s, bbl, 0, d, rec), costBasis: 0, assessed: assetValue(rec, s.econ, cond, idx) } as Holding;
  return holdingValue(rec, s.econ, vessel, s.month);
}

/**
 * THE APPRAISAL CHECKED AGAINST WHAT BUYERS PAY (owner, 2026-12-01:
 * "appraisals are just way too high"; "the appraisal is what's broken").
 * Measured, seed 12007: on every class's listings the best buyer's own number
 * ran 0.75-0.83 of the appraisal (sellers asking 0.97-1.00), so most sales
 * failed and the few that closed were the keenest buyer's; the appraisal
 * credited income a building was not earning (a block of flats at 40% of its
 * stabilised income, a shed with negative income, each appraised on the
 * stabilised figure). An appraiser reconciles its income approach to the
 * sales: a market-conditions adjustment from what buyers actually paid. Each
 * month every marketed, voluntary sale records what was paid against the raw
 * appraisal, and the appraisal is the raw figure times the median of the last
 * year of them, with at least three to go on (Fannie Mae Selling Guide
 * B4-1.3-08: three closed comparables) [D: the market's own record; no
 * constant]. It moves with the market both ways: over 1 when buyers pay over
 * the appraisal. Land is read off its own tape.
 *
 * CLOSED SALES ONLY (2026-12-08). It also read each failed round's best
 * buyer's walk-away, which is a bound on value, not a price (propmarket.ts
 * noteRoundFailed): measured, seed 12007, ten years, the walk-aways were 96%
 * of the evidence, one unsold listing counted once a month it stood, and the
 * flats' factor sat at 0.78-0.89 while the flats' marketed trades paid a
 * median 0.92 of the raw figure and flats under three years old 1.00 — the
 * as-complete value the build desk prices (planDevelopment). Distress,
 * never-exposed and compelled sales are not market value (USPAP) and are not
 * read either.
 */
export function marketAdj(s: Pick<GameState, "apprCheck" | "month" | "apprLag">, rec: Pick<ParcelRecord, "class" | "bldgArea">): number {
  if (rec.class === "land" || !(rec.bldgArea > 0)) return 1;
  const z = s.apprLag?.[rec.class as BuiltClass]?.z;
  return z !== undefined && z > 0 ? z : salesEvidence(s, rec.class as BuiltClass);
}
/** The year's sales evidence for a class: the median of what the market paid over the raw appraisal, at least three (Fannie Mae B4-1.3-08); 1 with fewer. */
function salesEvidence(s: Pick<GameState, "apprCheck" | "month">, k: BuiltClass): number {
  const xs = (s.apprCheck?.[k] ?? []).filter((x) => x.m > s.month - 12).map((x) => x.r).sort((a, b) => a - b);
  if (xs.length < 3) return 1;
  return xs[Math.floor(xs.length / 2)];
}

/**
 * THE APPRAISAL TRAILS THE SALES (owner, 2026-12-04: "the appraisal becomes a
 * real appraisal"). An appraiser does not re-read the whole market every
 * month: it updates last period's opinion by part of what the new sales say,
 * V*_t = α V_t + (1 − α) V*_{t−1} (Quan & Quigley 1991; Geltner 1993, who
 * puts the quarterly confidence factor of appraisal-based indices near 0.4;
 * appraisal indices lag transaction indices by two to four quarters: Fisher,
 * Geltner & Webb 1994) [S~]. Monthly, α = 1 − 0.6^(1/3) ≈ 0.157, a mean lag
 * of (1 − α)/α ≈ 5.4 months, the survey lag beliefs.ts reads [D].
 *
 * Kept per class as the appraisal over the raw income figure, z: the raw
 * figure moves with the class's market rent over its cap (the index
 * i = rentIdx / capRate), so last month's appraisal carried to this month's
 * raw figure is z·i_{t−1}/i_t, and this month's evidence (salesEvidence) gets
 * weight α. In a market that moves fast the appraisal is stale both ways —
 * over the sales in a fall, under them in a rise — which is what lenders, the
 * assessor and the book marks read. No firm reads it as its own value (plans.ts
 * ownRead). Once a month, before anyone deals (sim.ts). Mutates `s`.
 */
export const APPR_ALPHA_Q = 0.4;
const APPR_ALPHA_M = 1 - Math.pow(1 - APPR_ALPHA_Q, 1 / 3);
export function tickApprLag(s: GameState): void {
  const e = s.econ;
  for (const k of BUILT_CLASSES) {
    const cap = e.capRate?.[k], rent = e.rentIdx?.[k];
    if (!(cap !== undefined && cap > 0 && rent !== undefined && rent > 0)) continue;
    const i = rent / cap;
    const ev = salesEvidence(s, k);
    const prev = s.apprLag?.[k];
    const z = prev && prev.i > 0 && prev.z > 0 ? APPR_ALPHA_M * ev + (1 - APPR_ALPHA_M) * prev.z * prev.i / i : ev;
    (s.apprLag ??= {})[k] = { z: +z.toFixed(5), i: +i.toPrecision(8) };
  }
}
/** Record one closed sale's evidence: what was paid over the raw appraisal (marketed, voluntary sales only: propmarket.ts printTrade). */
export function noteApprCheck(s: GameState, rec: ParcelRecord, paid: number, raw: number): void {
  if (rec.class === "land" || !(rec.bldgArea > 0) || !(paid > 0) || !(raw > 0)) return;
  const k = rec.class as BuiltClass;
  const list = ((s.apprCheck ??= {})[k] ??= []);
  list.push({ m: s.month, r: +(paid / raw).toFixed(4) });
  while (list.length && list[0].m <= s.month - 12) list.shift();
}

/**
 * THE SIZE OF A BUILDING IN THIS TOWN, for the desks' minimum cheques. The
 * median value of the built stock over a $4M reference — the city the
 * product sheet's minimums were written against — clamped 0.25 to 4. Every
 * third parcel is enough for a median and keeps a yearly pass cheap.
 */
export function cityLoanScale(s: GameState, parcels: Record<string, ParcelRecord>): number {
  const vals: number[] = [];
  let i = 0;
  for (const bbl of Object.keys(parcels)) {
    if (i++ % 3 !== 0) continue;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    const v = assetValue(rec, s.econ, streetCondition(s, rec), streetCondIdxAt(s, rec));
    if (v > 0) vals.push(v);
  }
  if (vals.length < 20) return 1;
  vals.sort((a, b) => a - b);
  const med = vals[Math.floor(vals.length / 2)];
  return +Math.max(0.25, Math.min(4, med / 4_000_000)).toFixed(3);
}

/** The disclosure on a building the player could buy today, or null. */
export function disclosureFor(s: GameState, bbl: string): Disclosure | null {
  const li = s.listings?.find((l) => l.bbl === bbl);
  if (li && (li.roll !== undefined || li.occ !== undefined)) return { roll: li.roll, occ: li.occ, cond: li.cond, condIdx: li.condIdx, resRentPsf: li.resRentPsf };
  // A conversation that was refused is not a disclosure — there is no
  // conversation. Everything else that is open has had the paper sent over.
  const a = s.approaches?.[bbl];
  if (a && !a.refused && (a.roll !== undefined || a.occ !== undefined)) return { roll: a.roll, occ: a.occ, cond: a.cond, condIdx: a.condIdx, resRentPsf: a.resRentPsf };
  return null;
}

/**
 * THE DISCLOSED BUILDING, SHAPED LIKE ONE YOU ALREADY OWN.
 *
 * Every function in this engine that prices a building you own — holdingNOIYr,
 * operatingStatement, heldOccupancy, physicalOcc — walks a `Holding`. So the
 * way to guarantee that the number on the screen before the closing is the
 * number the deed hands over is not to write a second pricing path that agrees
 * with the first; it is to put the disclosed facts in the shape the first one
 * already reads. Two implementations of one quantity is how the gap opened in
 * the first place.
 *
 * The vessel is built exactly the way `executePurchase` builds the real
 * holding: `assessed` at the price you would pay, because a sale reassesses at
 * the deal price; the ops policy you close on, because `opexPsf` reads it; and
 * the grade the memorandum was priced at, distress knock already applied.
 */
export function asIfOwned(s: GameState, bbl: string, price: number, d: Disclosure, rec?: ParcelRecord): Holding {
  return {
    bbl,
    boughtM: s.month,
    costBasis: price,
    assessed: price,
    loan: null,
    condition: d.cond ?? (rec ? initialCondition(rec) : "standard"),
    condIdx: d.condIdx ?? (rec ? condIdxForGrade(s, rec, d.cond) : undefined),
    tenants: (d.roll ?? []) as Tenant[],
    cfHistory: [],
    // IT CLOSES ON THE HOUSE POLICY — the same two lines executePurchase
    // writes. They are not cosmetic: `opexPsf` reads `service`, so a vessel
    // without them prices the building at a different operating cost from the
    // one it will be run at the day after the deed moves. Measured on 37
    // listings by dropping the field back out: worth nothing at the default
    // stance, $5,909 of NOI a building on the high-service policy and $4,924
    // on the lean one. Inert until the player touches the dial, and a silent
    // gap at the closing table the moment they do.
    service: s.opsPolicy?.service ?? 0,
    stance: s.opsPolicy?.stance ?? 0,
    plan: s.opsPolicy?.plan ?? 1,
    ...(d.occ !== undefined ? { occ: d.occ } : {}),
    ...(d.resRentPsf !== undefined ? { resRentPsf: d.resRentPsf } : {}),
    ...(s.landmarks?.[bbl] !== undefined ? { landmarked: true } : {}),
  } as unknown as Holding;
}

/**
 * IN-PLACE INCOME AND IN-PLACE OCCUPANCY — the going-in numbers, off the
 * disclosed roll, and there is nothing to guess.
 *
 * The owner's instruction, verbatim: "there will be no hidden or guessing work
 * in the noi or occupancy when buying a property. You need to know exactly what
 * you are buying." That is also how the business works — a seller hands over a
 * rent roll and a trailing twelve, and in-place income is a disclosed fact.
 *
 * It was being guessed. Every going-in cap the player saw came out of
 * `noiAfterTaxYr`, which takes a ParcelRecord and therefore STRUCTURALLY cannot
 * see a rent roll; inside it, `useOccupancy` — documented as "the market read
 * on a building" — stood in for the roll. Measured over 3,195 listings across
 * twelve seeds: the read ran 89% median against an actual roll of 69%, and the
 * roll was below the read in 88% of them. Worse, it was ADVERSELY SELECTED.
 * Quartiled by the quoted going-in cap the read was flat — 93/90/87/87 — while
 * the roll collapsed 83/80/67/46, because a quoted cap is high precisely when
 * the estimate underneath it is wrong. A buyer screening the tape on yield
 * bought a median 44%-let building against an 86% read and earned $35K where
 * $152K was underwritten.
 *
 * `disclosed` is the flag a panel needs: TRUE means this is the offering
 * memorandum and the number is a fact. FALSE means nobody has shown you
 * anything — an unlisted building you have not rung about — and the number is
 * the class model's estimate, which is honest as long as it is LABELLED as one.
 * You cannot buy a building in that state, so it never prices a decision.
 */
/**
 * IS AN UNSOLICITED PITCH WORTH THE PHONE CALL?
 *
 * The owner's rule, and it is a rule about respect for the player's time:
 * never ring a principal about a building priced ABOVE its own appraisal
 * unless the yield is in the best quarter of what is publicly for sale. Paying
 * up is allowed — an off-market building that never comes to market is worth
 * hearing about — but paying up for an ordinary yield is not, and somebody who
 * takes that call twice stops taking the call.
 *
 * It lives here, in one function, because TWO channels ring the player and they
 * must not drift apart: `tickBrokerCalls` in actions.ts, and the grudge payoff
 * in rivals.ts where a firm that beat you to a corner offers it back before the
 * tape. Two copies of one rule is the third kind of fake number by this
 * codebase's own definition.
 *
 * The comparison set is the LIVE TAPE because that is the alternative the
 * player literally has — not a constant, not a class average. A tape too thin
 * to support a quartile cannot refuse anything, and on a tape that thin an
 * off-market file is worth hearing anyway.
 */
export function worthTheCall(
  s: GameState, parcels: Record<string, ParcelRecord>, rec: ParcelRecord, bbl: string, ask: number, value: number,
): boolean {
  // A discount to appraisal needs no defence — the discount is the reason.
  if (!(ask > value)) return true;
  const yieldOf = (r: ParcelRecord, price: number, at: string): number => {
    if (!(price > 0) || r.class === "land" || !r.bldgArea) return -1;
    const noi = inPlace(r, s, at, price).noi;
    return noi > 0 ? noi / price : -1;
  };
  const mine = yieldOf(rec, ask, bbl);
  if (!(mine > 0)) return false;
  const tape: number[] = [];
  for (const l of s.listings ?? []) {
    const r = resolveRec(parcels, s, l.bbl);
    if (!r) continue;
    const y = yieldOf(r, l.ask, l.bbl);
    if (y > 0) tape.push(y);
  }
  if (tape.length < 6) return true;
  tape.sort((a, b) => a - b);
  return mine >= tape[Math.floor(0.75 * (tape.length - 1))];
}

/**
 * A FIRM LOOKING AT YOUR DEED FROM THE STREET (COMPETITOR_AUDIT.md Q4,
 * 2026-12-10). `inPlace` and `dealView` answer "you own it, the roll is the
 * roll" for any deed in `s.holdings`, whoever asks, so a firm pricing an
 * unsolicited call on your building read your true rent roll and your true
 * condition before you had sent it any paper. A holder's or a firm's deed is
 * read from the street until it discloses (disclosureFor). Yours now is too:
 * inside `asOutsider`, a deed of yours that is not in a sale (no `h.sale`:
 * no listing, no campaign, no offer you are answering) reads like any
 * undisclosed building — the class's income at the grade the street sees.
 * Once you are selling, the paper has gone over and the roll is the roll.
 * The scope is a counter, set and cleared around a firm's read (as
 * rivalDebt.ts withLoanIndex); it writes nothing on `s`.
 */
let OUTSIDE = 0;
export function asOutsider<T>(fn: () => T): T {
  OUTSIDE++;
  try { return fn(); } finally { OUTSIDE--; }
}
/** Your deed, read by a firm, before you have disclosed it. */
export function hiddenFromStreet(s: Pick<GameState, "holdings">, bbl: string): boolean {
  if (OUTSIDE <= 0) return false;
  const h = s.holdings?.[bbl];
  return !!h && !h.sale;
}

export function inPlace(
  rec: ParcelRecord, s: GameState, bbl: string, price: number,
  /** the roll its owner holds (leasing.ts ownerDisclosure): an owner reads its own paper, listed or not */
  ownPaper?: Disclosure | null,
): { noi: number; occ: number; disclosed: boolean; h: Holding | null } {
  const own = hiddenFromStreet(s, bbl) ? undefined : s.holdings?.[bbl];
  if (own) {
    // You own it. The roll IS the roll; nothing is disclosed to you because
    // nothing is hidden from you.
    // `physicalOcc`, not `heldOccupancy`: on a mixed-use building the latter
    // divides the commercial roll by the WHOLE building and never sees the
    // flats, so a full block of shops over full flats read as a third let.
    // A leased fee has no roll of yours — the going-in figure is the ground
    // coupon, not a vacant shell's zero NOI.
    if (own.groundLeased) {
      return { noi: ownedHoldingNoiYrFromRec(s, rec, own), occ: 1, disclosed: true, h: own };
    }
    return { noi: contractNoiYr(rec, s.econ, own, s.month), occ: physicalOcc(rec, own), disclosed: true, h: own };
  }
  if (rec.class === "land" || !rec.bldgArea) {
    return { noi: noiAfterTaxYr(rec, s.econ, "standard", price), occ: 0, disclosed: true, h: null };
  }
  const d = disclosureFor(s, bbl) ?? ownPaper ?? null;
  if (!d) {
    const cond = initialCondition(rec);
    return { noi: noiAfterTaxYr(rec, s.econ, cond, price), occ: occupancy(rec, s.econ), disclosed: false, h: null };
  }
  const h = asIfOwned(s, bbl, price, d, rec);
  return { noi: contractNoiYr(rec, s.econ, h, s.month), occ: physicalOcc(rec, h), disclosed: true, h };
}

/**
 * IN-PLACE NOI IS THE CONTRACT, NOT THIS MONTH'S CHEQUE.
 *
 * `holdingNOIYr(…, month)` is the cash statement: a tenant inside a free-rent
 * period contributes nothing to it, which is right for the bank balance and
 * wrong for every desk that printed it as "In-place NOI / yr". Measured over
 * three campaigns: 56 one-month NOI moves of more than 50% on buildings over
 * half let — an anchor's two abated months read as the income falling by
 * two thirds and coming back, with the appraisal and the lender's coverage
 * moving with it. An appraiser and a lender both underwrite the contract
 * rent and carry the abatement as a reserve — which is exactly what
 * `holdingValue` already did with its `contractNoi` and `remainingAbatement`.
 * This is that reading, for the desks: every lease counts at its contract
 * rent; a gut renovation still reads as one (nothing is earned while the
 * crews are in). The cash tick keeps `holdingNOIYr(…, month)`.
 */
export function contractNoiYr(rec: ParcelRecord, econ: Econ, h: Holding, month: number): number {
  const inGut = h.renovatingUntilM !== undefined && month < h.renovatingUntilM;
  return holdingNOIYr(rec, econ, h, inGut ? month : Number.POSITIVE_INFINITY);
}

/** The canonical deed NOI on the contract basis — ground coupon on a leased fee, contract rent on a building. */
export function ownedContractNoiYr(
  s: GameState, parcels: Record<string, ParcelRecord>, h: Holding,
): number {
  const rec = resolveRec(parcels, s, h.bbl);
  if (!rec) return 0;
  if (h.groundLeased) return ownedHoldingNoiYrFromRec(s, rec, h);
  return contractNoiYr(rec, s.econ, h, s.month);
}

// The landlord's share of the property-tax bill: net leases reimburse it,
// so you pay on the vacant + gross-leased fraction of the building.
/** The gross property-tax bill, before anyone reimburses anything. */
export function grossTaxYr(rec: ParcelRecord, h: Holding, econ?: { taxMult?: number; m?: number }): number {
  const roll = h.assessed ?? h.costBasis;
  if (rec.class === "land" || !rec.bldgArea) return 0; // land carry already covers it
  // roll value x assessment ratio x mill rate (x the council's levy): the
  // value on the roll since the last revaluation, not today's price.
  const bill = roll * ASSESS_RATIO * MILL_RATE * (econ?.taxMult ?? 1);
  // An abated building is assessed at full value and billed less (citygov.ts).
  const ab = abatedShare(h, econ);
  return ab ? bill * (1 - ab) : bill;
}

/**
 * The landlord's net share of the tax bill after recoveries. NNN tenants pay
 * their pro-rata share in full; base-year tenants pay only the growth above
 * their stop; gross tenants and vacant space are the owner's problem.
 */
export function propertyTaxYr(rec: ParcelRecord, h: Holding, econ?: Econ): number {
  const bill = grossTaxYr(rec, h, econ);
  if (!bill) return 0;
  if (rec.class === "multifamily") return bill;   // residential leases are gross
  // PER RENTABLE FOOT (REAL_ECONOMY_PLAN 2.6): recoveries bill t.sf, which is rentable; on gross feet a fully let NNN building recovered only rentable/gross (~83-90%) of its tax (BOMA Z65.1 pro-rata share).
  const taxPsf = bill / Math.max(1, rentableSf(rec));
  const opexNowPsf = econ ? opexPsf(rec.class as BuiltClass, econ, plantSave(rec, h), recoverableService(h.service)) * locOpexMult(rec, econ, rec.class as BuiltClass) : taxPsf;
  let recovered = 0;
  for (const t of h.tenants) recovered += recoveryFor(t, opexNowPsf, taxPsf).tax;
  return Math.max(0, bill - recovered);
}

// in-place NOI from the actual rent roll (owned assets, Phase 3 onward)
export function holdingNOIYr(rec: ParcelRecord, econ: Econ, h: Holding, currentQ: number): number {
  if (h.renovatingUntilM !== undefined && currentQ < h.renovatingUntilM) {
    return -Math.max(0, rec.bldgArea) * 1.2 - (h.groundRentOut?.rentYr ?? 0); // dark during the gut; the ground rent is not
  }
  // A ground-leased lot does not carry: the lessee pays the taxes and the
  // insurance, which is what "absolutely net" means. Its income arrives
  // separately as ground rent, so charging carry here would bill it twice.
  //
  // This must be checked BEFORE the resolved parcel class. Once the lessee's
  // improvement opened, resolveRec correctly returned a building instead of
  // land — and this function then charged the fee owner that building's tax,
  // insurance, operating cost and vacancy despite the ground lease explicitly
  // putting every one of them on the lessee.
  if (h.groundLeased) return 0;
  if (rec.class === "land" || !rec.bldgArea) return lotStatementYr(rec, econ).noi;
  return operatingStatement(rec, econ, h, currentQ).noi;
}

/**
 * The operating statement, line by line, the way it would be presented in an
 * offering memorandum. The number that matters and never gets shown anywhere
 * is `leakage` — the share of the expense bill that no lease reimburses. On a
 * building full of triple-net paper it is nearly nothing; on a gross-leased
 * building in year twelve of an inflation run it is the whole margin.
 */
/**
 * HOW FULL THIS BUILDING ACTUALLY IS.
 *
 * `h.occ` is only maintained for apartments — a commercial building's
 * occupancy IS its rent roll, and there is no field carrying it. So every
 * caller that reached for `h.occ ?? occupancy(rec, econ)` on an office
 * building silently got the CITYWIDE market number instead of the truth about
 * this asset: a tower with two tenants in it read as 84% let, and an empty new
 * one read the same. One accessor, one answer, both classes.
 */
export function heldOccupancy(rec: ParcelRecord, econ: Econ, h: Holding): number {
  if (!rec.bldgArea) return 0;
  // Every leg: the flats at their occupancy, the commercial legs at their
  // leases. (Flats used to answer for the whole building whenever they were
  // the biggest use, and count for nothing when they were not.)
  const resSf = useRentableSf(rec, "multifamily");
  let leased = resSf > 0 ? resSf * (h.occ ?? occupancy(rec, econ)) : 0;
  for (const t of h.tenants ?? []) leased += t.sf;
  return clamp(leased / Math.max(1, rentableSf(rec)), 0, 1);
}

export function operatingStatement(rec: ParcelRecord, econ: Econ, h: Holding, month: number) {
  // Fee owner is not the landlord — `holdingNOIYr` already returns 0. Callers
  // that reach for this statement on a leased fee must not invent vacant-shell
  // tax/opex fiction against the lessee's tower.
  if (h.groundLeased) {
    return {
      baseRent: 0, freeRent: 0, recoveredOpex: 0, recoveredTax: 0, egi: 0,
      opex: 0, mgmt: 0, reserve: 0, tax: 0, noi: 0, groundRent: 0,
      leasedSf: 0, vacantSf: 0, leakage: 0, opexPsf: 0, taxPsf: 0,
    };
  }
  // ONE STATEMENT FOR EVERY BUILDING, BY LEG (2026-10-13). This was two: a
  // flats statement (all rentable feet x the flats' rent x the flats'
  // occupancy) whenever flats were the biggest use, and a rent-roll statement
  // otherwise. So a tower of flats over a shop booked the shop floor as flats
  // and never counted the shop's lease, and an office over flats collected
  // nothing from the flats. Each leg now earns what it earns: flats their roll
  // at their occupancy (gross leases, a 7% reserve for turns and roofs), the
  // commercial legs their leases and recoveries. Expenses run per leg at that
  // use's cost. A single-use building reads exactly as before.
  const groundRent = h.groundRentOut?.rentYr ?? 0;
  const cls = rec.class as BuiltClass;
  const save = plantSave(rec, h);
  const opexAt = (u: BuiltClass, svc?: -1 | 0 | 1) => managedOpexPsf(u, econ, save, svc) * locOpexMult(rec, econ, u);
  const legs = uses(rec);
  const resSf = useRentableSf(rec, "multifamily");
  const occ = resSf > 0 ? (h.occ ?? occupancy(rec, econ)) : 0;
  // the rent its households' free weeks let them off this month (FLATS_SEARCH_PLAN.md step 6), a year's rate as the rest
  const resFree = h.flats?.frM === month ? 12 * (h.flats.fr ?? 0) : 0;
  const resEgi = resSf * occ * (resSf > 0 ? flatsRollPsf(rec, econ, h) : 0) - resFree;
  let opexBill = 0;
  for (const u of legs) opexBill += useRentableSf(rec, u) * opexAt(u, h.service);
  const taxBill = grossTaxYr(rec, h, econ);
  const taxNowPsf = taxBill / Math.max(1, rentableSf(rec));   // per rentable foot, as billed (see above)
  let baseRent = 0, leasedSf = 0, recOpex = 0, recTax = 0, free = resFree;
  for (const t of h.tenants) {
    leasedSf += t.sf;
    // Recoveries keep running through a free-rent period — free rent is a
    // concession on BASE rent, not on the tenant's share of the boiler.
    const r = recoveryFor(t, opexAt(t.use ?? cls, recoverableService(h.service)), taxNowPsf);
    recOpex += r.opex; recTax += r.tax;
    if (t.freeUntilM !== undefined && month < t.freeUntilM) { free += t.rentPsf * t.sf; continue; }
    baseRent += t.rentPsf * t.sf;
  }
  const egi = resEgi + baseRent + recOpex + recTax;
  const mgmt = egi * MGMT_FEE;
  const reserve = resEgi * APT_RESERVE;
  // A LEASEHOLD PAYS ITS GROUND RENT BEFORE ANYTHING ELSE. It is an operating
  // cost of the building, not a financing cost, so every reader of NOI — the
  // month's cash, the DSCR test, the lender's sizing — sees it.
  const noi = egi - opexBill - mgmt - reserve - taxBill - groundRent;
  const billed = opexBill + taxBill;
  const letSf = rentableSf(rec);
  const resLet = resSf * occ;
  return {
    baseRent: baseRent + resEgi, freeRent: free, recoveredOpex: recOpex, recoveredTax: recTax, egi,
    opex: opexBill, mgmt, reserve, tax: taxBill, noi, groundRent,
    leasedSf: Math.round(leasedSf + resLet), vacantSf: Math.max(0, Math.round(letSf - leasedSf - resLet)),
    // what you pay and never bill back, as a share of the whole expense stack
    // (flats' leases are gross: they bill nothing back)
    leakage: billed > 0 ? Math.max(0, billed - recOpex - recTax) / billed : 0,
    opexPsf: opexBill / Math.max(1, letSf), taxPsf: resSf >= letSf - 1 ? taxBill / Math.max(1, letSf) : taxNowPsf,
  };
}

/** The street's value of a parcel: the site whole (excess land is the owner's option to split, holdingValue). */
export function assetValue(rec: ParcelRecord, econ: Econ, condition: Condition, condIdx?: number): number {
  const land = landValue(rec, econ);
  if (rec.class === "land" || !rec.bldgArea) return land;
  const sinceM = rec.yearBuilt && econ.m !== undefined
    ? Math.round((START_YEAR + econ.m / 12 - rec.yearBuilt) * 12) : 999;
  // an underbuilt lot is worth the greater of its income or its dirt.
  // A building still in lease-up is never worth less than the lot. The weight
  // is the same fade holdingValue applies; here it is 1 whenever there is a
  // mark at all, because a record read off the market's own lease-up curve
  // reaches its stabilised occupancy exactly when the curve ends.
  return Math.max(incomeValueAsIs(rec, econ, condition, condIdx), landAppraisalFloor(rec, econ, leaseUpWeight(rec, sinceM)));
}

/**
 * TODAY'S VACANCY IS NOT CAPITALISED FOREVER (2026-10-11).
 *
 * `noiYr` reads the building's occupancy off this month's market, and
 * dividing it by a cap rate says this month's market lasts forever. In a bust
 * that is a second charge on top of the one the cap rate already makes for
 * vacancy (`CAP_VAC_BETA`, the vacancy premium in the cap — Sivitanides,
 * Southard, Torto & Wheaton 2001), and it turned every rise in citywide
 * vacancy into a permanent cut in every building's income value.
 *
 * The appraiser's answer is the as-is value: capitalise the income at
 * STABILISED occupancy, then subtract the rent lost while the market leases
 * back up (Appraisal Institute, The Appraisal of Real Estate, ch. 22, "as is"
 * vs "as stabilized"). Stabilised here is this building at its tier's
 * vacancy today — its location kept, its own roll and calendar taken out
 * (useOccupancy, stabilised): no-normal-vacancy step 7, 2026-11-08; it was
 * the market's "natural" vacancy, a yardstick no market publishes. The
 * lease-up runs on the market's own clock for space of this building's
 * quality (`leaseUpLossPv`: proforma.ts leaseUpMonthsOf, the clock the held
 * mark and every bidder read).
 *
 * The other side is the same rule: occupancy above the market's is held
 * by leases, not by the market, and it is worth its excess for the half-term
 * the average lease has left — then the building is a stabilised building.
 */
function stabilisedIncome(rec: ParcelRecord, econ: Econ, condition: Condition, capY: number, condIdx?: number): number {
  const noiNow = noiYr(rec, econ, condition, false, condIdx);
  if (!econ.cityVac) return noiNow / capY;
  // THE BUILDING AT ITS TIER'S OCCUPANCY (REAL_ECONOMY_PLAN 2.1,
  // 2026-11-05; the market's own, not a "natural" one, since 2026-11-08). This
  // swapped the city's vacancy for a normal rate — but a
  // street building's as-is occupancy is its own roll (useOccupancy), which
  // that swap never touched: noiNat equalled noiNow on 292 of 292 sampled
  // buildings (seed 11, year 10), so every street building was valued as if
  // today's roll lasted forever — a 60%-let office (the street's p10) at 60%.
  const noiNat = noiYr(rec, econ, condition, true, condIdx);
  const gap = noiNat - noiNow;
  if (!(Math.abs(gap) > 0)) return noiNow / capY;
  const rc = Math.log(1 + capY);
  const use = (rec.class === "land" ? "office" : rec.class) as BuiltClass;
  if (gap < 0) {
    const yrs = LEASE_TERM_M[use] / 24;
    return noiNat / capY - gap * (1 - Math.exp(-rc * yrs)) / rc;
  }
  // THE LEASE-UP IS THIS BUILDING'S, at the pace the market lets space: its
  // own shortfall from its tier's occupancy over the share of the class's stock
  // the market absorbs a year (`landQueue.absYr`, five trailing years of gross
  // absorption). It was the CITY's excess over the city's absorption, so a
  // half-empty building in a market at its normal rate had no lease-up to
  // deduct, and one full building in a glut was charged the glut's.
  return noiNat / capY - leaseUpLossPv(rec, econ, use, gap, condIdx);
}

/**
 * THE RENT LOST LEASING BACK UP: `gap` a year of rent (the building's NOI at
 * its tier's occupancy less its NOI today) for as long as this market takes
 * to let space of this building's quality — proforma.ts leaseUpMonthsOf on
 * the building's tier vacancy (scoreVacOf), the months the empty feet's
 * decay at the market's gross lettings takes, which is also the months of
 * full rent the lease-up loses (the integral of the decay). It is the same
 * clock and the same charge the owner's mark (`leaseUpMark`: gapNoi x
 * toLetM / 12) and every bidder (propmarket.ts valueTo: vacGap x toLetY)
 * read, so the index, the appraiser and the buyer give one answer.
 *
 * (2026-11-30) It was the building's shortfall over the market's NET take-up
 * (`landQueue.absYr`, net absorption plus the stock wearing out, a share of
 * the stock a year) with the loss falling linearly. Net take-up is new
 * demand, a few per cent of the stock a year; the tenants an empty building
 * actually wins come out of the gross lettings, most of which are tenants
 * moving between buildings (grossLettingsMo: turnover plus net take-up).
 * An empty building's lease-up read 15-45 years, the loss swallowed its whole
 * stabilised value and the index fell to the dirt less the wreck — seed
 * 12007 month 1, an empty 6,593 sf shed (stabilised NOI $25,374 at a 7.3%
 * cap) indexed at $34,646 and sold for $280,000; 10% of the year-1-5 tape
 * printed under half or over twice its index.
 */
function leaseUpLossPv(rec: ParcelRecord, econ: Econ, use: BuiltClass, gap: number, condIdx?: number): number {
  if (!(gap > 0)) return 0;
  const toLetM = leaseUpMonthsOf(econ, use, 0, 0, scoreVacOf(econ, use, overallScore(rec, econ, use, condIdx)), false);
  return gap * toLetM / 12;
}

/**
 * WHAT THE BUILDING IS WORTH AS A BUILDING — its income capitalised, with no
 * floor at the land under it. `assetValue` is this or the dirt, whichever is
 * more, which is the right price for a buyer; it is the wrong cost for a
 * redevelopment, because the dirt's residual IS the redevelopment.
 */
export function incomeValueAsIs(rec: ParcelRecord, econ: Econ, condition: Condition, condIdx?: number): number {
  if (rec.class === "land" || !rec.bldgArea) return 0;
  // Pre-tax NOI capitalised at the cap plus the tax the OWNER carries. A
  // triple-net building bills its tax bill to its tenants, so loading the full
  // rate onto every class priced net-leased retail as if it paid its own taxes.
  const capY = capRateFor(rec, econ, condition, condIdx) / 100 + taxRate(econ) * taxBorneShare(rec);
  // ...AT MARKET, PLUS OR MINUS THE LEASES IT ACTUALLY HAS (2026-10-11).
  //
  // A building you own is marked on its rent roll — contract rent, lease by
  // lease (`holdingValue`). Every other building in town was marked as if its
  // whole roll re-signed at this month's effective rent, every month: the
  // same quantity with two answers, and the one ninety-five per cent of the
  // stock got turned every rent cycle straight into a value cycle. Measured
  // over five 100-year towns on income value alone (no land in it): office
  // fell 81% peak to trough in real terms against a 58% fall in effective
  // rent, industrial 76% against 53%.
  //
  // An appraiser capitalises market rent and then adds or subtracts what the
  // leases in place are worth above or below it over their remaining term —
  // the above/below-market lease adjustment of the income approach
  // (Appraisal Institute, The Appraisal of Real Estate, ch. 22). The roll's
  // rent is the market's own in-place index (`inPlaceReal`, effective rent
  // rolled at the class's lease term, carrying the price level); the average
  // lease has half a term to run; the gap is discounted at the asset's yield.
  // Housing re-lets every year and barely moves; a ten-year office roll
  // signed below the peak keeps a boom's value below the hype, and one signed
  // above the trough holds a bust's value up while it runs.
  let leaseAdj = 0;
  // A STREET BUILDING'S OWN LEASES (streetRolls.ts). Where the building
  // carries a real roll, the adjustment is the appraiser's own: each lease's
  // contract rent against today's market for this building, over the months
  // it actually has left — not the city's average lease at half a term —
  // less the free rent it has still to give (`remainingAbatement`'s rule). So
  // a lease signed at today's market adds nothing: its face over the market's
  // effective rent, over the term, is the free rent it gives back. Benchmarked
  // at the market itself, as a disclosed roll is (holdingValueParts). It was
  // benchmarked at 95% of a market rent that is already effective
  // (useRentPsfYr: the read-out's effective index), a second discount, while
  // the free months still to run were not deducted at all: deep packages
  // (street office face ~25% over effective) put the class model 13-21% over
  // its own stabilised leg (seed 12007, leas/sv.mjs).
  const street = econ.streetRolls?.[rec.bbl];
  if (street && econ.m !== undefined) {
    const mkt: Partial<Record<BuiltClass, number>> = {};
    for (const t of street.t) {
      const use = (t.use ?? "office") as BuiltClass;
      const m = (mkt[use] ??= apprRentPsfYr(rec, econ, condition, use, condIdx));
      const yrs = Math.max(0, (t.endM - econ.m) / 12);
      if (!(yrs > 0) || !(m > 0)) continue;
      const annuity = (1 - Math.pow(1 + capY, -yrs)) / capY;
      leaseAdj += t.sf * (t.rentPsf - m) * annuity;
      if (t.freeUntilM !== undefined && t.freeUntilM > econ.m) leaseAdj -= t.rentPsf * t.sf * ((t.freeUntilM - econ.m) / 12);
    }
  } else if (econ.inPlaceReal) {
    const cpiNow = Math.max(0.35, econ.cpi ?? 1);
    for (const use of uses(rec)) {
      const sf = useRentableSf(rec, use);
      const spot = econ.effRentIdx?.[use] ?? econ.rentIdx[use];
      const roll = (econ.inPlaceReal[use] ?? 0) * cpiNow;
      if (!(sf > 0) || !(spot > 0) || !(roll > 0)) continue;
      const gapPsf = apprRentPsfYr(rec, econ, condition, use, condIdx) * (roll / spot - 1);
      const yrs = LEASE_TERM_M[use] / 24;
      const annuity = (1 - Math.pow(1 + capY, -yrs)) / capY;
      leaseAdj += sf * useOccupancy(rec, econ, use) * gapPsf * annuity;
    }
  }
  const income = Math.max(0, stabilisedIncome(rec, econ, condition, capY, condIdx) + leaseAdj);
  // A BUILDING STILL FILLING IS NOT PRICED OFF THE MONTH IT IS HAVING.
  //
  // Capitalising a lease-up roll at a stabilised cap rate counts the same risk
  // twice — once in a numerator that is a fifth of where it is going, and
  // again in a cap rate meant for an asset that has already arrived. The
  // result is that anything under about four years old marks below its dirt.
  // Priced properly it is the stabilised value less the cost and the risk of
  // getting there, which is both lower than a full building and higher than a
  // hole in the ground.
  const sinceM = rec.yearBuilt && econ.m !== undefined
    ? Math.round((START_YEAR + econ.m / 12 - rec.yearBuilt) * 12) : 999;
  const asIs = leaseUpMarkAt(
    rec, econ, condition, sinceM, occupancy(rec, econ),
    capRateFor(rec, econ, condition, condIdx) / 100, undefined, condIdx,
  );
  return asIs === null ? income : income + leaseUpWeight(rec, sinceM) * Math.max(0, asIs - income);
}

/**
 * Appraisal-facing value — adds the hedonic location premium on the land
 * component only. Sim paths (acquisition, development, order book) use
 * `assetValue`; panels and vs-appraisal readouts use this.
 */
export function appraisalAssetValue(rec: ParcelRecord, econ: Econ, condition: Condition): number {
  const base = assetValue(rec, econ, condition);
  const prem = rec.locPremium ?? 1;
  if (prem <= 1.001) return base;
  const land = landValue(rec, econ);
  return Math.round(base + land * (prem - 1));
}

/** Panel/appraisal readout — location premium on the land slice, sim unchanged. */
export function displayValue(rec: ParcelRecord, econ: Econ, simValue: number): number {
  const prem = rec.locPremium ?? 1;
  if (prem <= 1.001) return simValue;
  return Math.round(simValue + landValue(rec, econ) * (prem - 1));
}

// owned assets appraise on a blend of in-place income and stabilized market —
// an empty building isn't worthless, but it isn't stabilized either
/**
 * What a BUYER pays for this specific rent roll, expressed as a spread to the
 * class cap. Two buildings with identical NOI are not worth the same money:
 * one let to investment-grade covenants on ten-year paper is bond-like, and
 * one rolling forty per cent of its income next year is a leasing project. The
 * market prices that difference in basis points, and so should this.
 */
/**
 * THE LARGEST *TRADE'S* SHARE OF THE RENT ROLL, and how much trouble it is in.
 *
 * A building let to five different law firms is concentrated in exactly one
 * way that matters and the single-tenant measure below cannot see it: five
 * names, one industry, one cycle. When that cycle turns they do not fail one
 * at a time. This is what a buyer is actually asking when they ask who the
 * tenants are.
 */
export function industryConcentration(h: Holding, econ?: Econ): { share: number; sector: Sector | null; stressed: number } {
  let total = 0;
  const by = new Map<Sector, number>();
  for (const t of h.tenants) {
    const annual = t.rentPsf * t.sf;
    total += annual;
    by.set(t.sector, (by.get(t.sector) ?? 0) + annual);
  }
  if (total <= 0) return { share: 0, sector: null, stressed: 0 };
  let top: Sector | null = null, topV = 0, stressed = 0;
  for (const [k, v] of by) {
    if (v > topV) { topV = v; top = k; }
    if (econ) stressed += v * industryStress(econ, k);
  }
  return { share: topV / total, sector: top, stressed: stressed / total };
}

/** The largest tenant's share of the rent roll. */
export function concentration(h: Holding): number {
  let top = 0, total = 0;
  for (const t of h.tenants) {
    const annual = t.rentPsf * t.sf;
    total += annual;
    if (annual > top) top = annual;
  }
  return total > 0 ? top / total : 0;
}

/**
 * The abatement a buyer still has to fund: months of free rent already granted
 * to the sitting roll that have not yet burned off, at contract rent.
 *
 * This is a line BELOW the net operating income, not a hole in it. Nobody
 * capitalises a free-rent period — the building is not worth ten times less
 * because six months of concession are running. The buyer takes the contract
 * rent roll, capitalises it, and knocks the remaining abatement off the price
 * as a dollar-for-dollar credit at closing, because that is what it costs.
 */
export function remainingAbatement(h: Holding, month: number): number {
  let owed = 0;
  for (const t of h.tenants) {
    if (t.freeUntilM === undefined || t.freeUntilM <= month) continue;
    owed += t.rentPsf * t.sf * ((t.freeUntilM - month) / 12);
  }
  return owed;
}

/**
 * WHAT A BUILDING IS WORTH THE MONTH IT OPENS.
 *
 * Nothing in this engine hurt a developer more than this, and the number was
 * not a judgement — it was an accident of arithmetic. holdingValue capitalises
 * in-place NOI. A building that opened last month has no tenants, so its
 * in-place NOI is *negative* — it pays the boiler, the insurance and the tax
 * bill and collects nothing — and dividing a negative income by a cap rate
 * produces a negative capital value. Measured on a 174,300 sf tower on the best
 * corner in New Alden, delivered on programme: basis $158.7M, debt $94.1M,
 * in-place leg −$69.9M, blended mark −$27.6M, and the only thing standing
 * between the developer and a negative balance sheet was the floor under the
 * dirt. It carried at $23.0M. Every single job in `pnpm devyield` marked
 * between 0.07x and 0.26x of cost the day the scaffolding came down.
 *
 * That is not a valuation. The mark sets the revolver (locLimit: gross asset value less debt), the revolver
 * funds the carry through lease-up, and the mark sets every LTV test the loan
 * has to pass — so finishing a building on time and on budget triggered a
 * margin call on the sponsor, in the exact month their costs peaked and their
 * income was still zero. Ground-up development could not be made to pay,
 * however good the site, because the accounting took the building away.
 *
 * The trade has a standard answer and this is it: a completed building in
 * lease-up is worth its AS-IF-STABILISED value, less what it costs to fill,
 * less the income given up while it fills, less a discount for the risk that it
 * does not. That is the appraiser's "as-is on completion", and it lands where
 * it should — a shade under cost for a good building on a good corner, well
 * under for a bad one. Nobody capitalises an empty building's negative NOI,
 * because nobody would sell it for less than nothing.
 *
 * IT ENDS WHEN THE BUILDING STABILISES, NOT ON A DATE. This used to switch
 * off at a fixed 19 / 38 months after delivery whatever the roll looked like,
 * and the ordinary blend took over the next month. Measured on a player office
 * delivered on programme and 87% let at month 37: the mark fell 26% between
 * month 37 and month 38 with nothing about the building changed; a block of
 * flats 65% let fell 44% at month 19. And the calendar ran the wrong way
 * inside the window too: an office still EMPTY at month 37 marked 13% above
 * the day it opened, because the forgone income was measured against the time
 * left on the clock rather than the space left to let.
 *
 * So the mark is struck against the roll: it applies while the building is
 * short of the occupancy its corner stabilises at, the years still to run are
 * read off the market's own lease-up curve from where the roll actually is,
 * and the value it is struck from is THIS building's ordinary mark with the
 * missing space let at market — so as the gap closes the deductions go to
 * zero and the mark lands exactly on the ordinary blend. There is no step to
 * fall off.
 *
 * A building that is still well short twice the market's lease-up time after
 * it opened is no longer new; its vacancy is information about the asset, which
 * is what the in-place leg is there to price. The as-is premium over the blend
 * fades out linearly between one and two market spans (see leaseUpWeight).
 */
/**
 * HOW FAST AN IN-PLACE INCOME GAP CLOSES: rent and vacancy gaps close about a
 * quarter a year (Wheaton & Torto; the same REVERT_PER_YR builders read in
 * rivals.ts) [S~]. One law for every reader of a rent roll: the street's
 * bidders (propmarket.ts valueTo) and the appraiser (holdingValue).
 */
export const GAP_CLOSE_YR = 0.25;
/** Years of an income gap a buyer pays for: the gap decaying at `kappa` a year, discounted at `r` (a geometric sum). */
export function gapDuration(r: number, kappa = GAP_CLOSE_YR): number {
  return 1 / Math.max(0.05, 1 - (1 - kappa) / (1 + r));
}

/**
 * HOW LONG THE ROLL IN PLACE HOLDS ITS GAP (2026-11-28). GAP_CLOSE_YR is the
 * speed at which a MARKET's rent gap closes. A rent roll's gap closes when
 * its own contracts do: a lease pays its differential to market until it
 * ends, and a block of flats turns its roll the way leasing.ts turns it. The
 * appraiser and the street's bidders both held every gap for ~3.1 years
 * whatever the leases said — a fully let shed on a 9.2-year lease at market
 * was paid its occupancy and face-rent surplus for a third of its term
 * (F20), and a block of flats above its market was paid the surplus for
 * twice as long as its twelve-month leases let it last (F8). Plain data, so
 * the street's view of a deal (propmarket.ts dealView) can carry it.
 *
 * - `leases`: each live commercial lease's annual rent (the weight) and the
 *   years it has left.
 * - `flatGap`: the let flats' rent against their own market, on the owner's
 *   statement (management fee and the flats' reserve off, as holdingNOIYr
 *   charges them). Only the rent differential: an occupancy gap stays in the
 *   other legs, so nothing is counted twice.
 * - `flatK`: the share of the flats' gap the roll closes in a year — twelve
 *   months of flatRollStep, the engine's own monthly turn of the roll, rent
 *   stabilisation included [D: leasing.ts tickLeasing / citygov.ts
 *   flatRollStep].
 */
export interface RollTerms { leases: { w: number; yrs: number }[]; flatGap: number; flatK: number }
export function rollTerms(rec: ParcelRecord, econ: Econ, h: Holding, month: number): RollTerms {
  const leases: { w: number; yrs: number }[] = [];
  for (const t of h.tenants ?? []) {
    if (t.defaulted) continue;
    leases.push({ w: t.rentPsf * t.sf, yrs: Math.max(0, (t.endM - month) / 12) });
  }
  const resSf = useRentableSf(rec, "multifamily");
  if (!(resSf > 0)) return { leases, flatGap: 0, flatK: 0 };
  const mk = flatsMarkPsf(rec, econ, h), ip = flatsRollPsf(rec, econ, h);
  const occ = h.occ ?? occupancy(rec, econ);   // the occupancy holdingNOIYr bills the flats at
  const flatGap = resSf * occ * (ip - mk) * (1 - MGMT_FEE - APT_RESERVE);
  // the month's step as a share of the gap; at no gap, the step a gap would take
  const km = Math.abs(mk - ip) > 1e-9
    ? (flatRollStep(econ, rec.yearBuilt, ip, mk) - ip) / (mk - ip)
    : (flatRollStep(econ, rec.yearBuilt, ip, ip + 1) - ip);
  return { leases, flatGap, flatK: 1 - Math.pow(1 - km, 12) };
}

/**
 * The years of each leg's gap a buyer pays for, discounted at `r`:
 * - flats: the roll's own turn (gapDuration at flatK);
 * - leases: each lease's differential over its remaining term, an annuity
 *   (1 − (1 + r)^−yrs) / r, weighted by rent — null with no live lease
 *   [S: Appraisal Institute, The Appraisal of Real Estate, 14th ed., ch. 22:
 *   an above- or below-market lease is worth its rent differential over the
 *   remaining term; the method incomeValueAsIs already uses; REAL_ECONOMY_PLAN
 *   2.3].
 */
export function rollDurations(t: RollTerms, r: number): { flats: number; leases: number | null } {
  let w = 0, wd = 0;
  for (const l of t.leases) {
    w += l.w;
    wd += l.w * (l.yrs > 0 ? (r > 1e-9 ? (1 - Math.pow(1 + r, -l.yrs)) / r : l.yrs) : 0);
  }
  return { flats: gapDuration(r, t.flatK), leases: w > 0 ? wd / w : null };
}
/**
 * TERM AND REVERSION: the stabilised value plus what the roll in place pays
 * over or under it while the gap lasts. `noiAfterTax` is the owner's NOI
 * after its tax bill; at stabilised that is `cap × stabilised`, so the gap is
 * the difference. The same arithmetic the street's bidders use (valueTo),
 * discounted at the appraiser's yield plus the growth it capitalises.
 *
 * EACH PART OF THE GAP FOR AS LONG AS IT LASTS (2026-11-28). The whole gap
 * was held for gapDuration at the market's speed (~3.1 years): a shed let
 * whole on a 9.2-year lease at market marked 23% under its NOI over the cap
 * index (F20), and a block of flats whose market fell under its roll was
 * paid the surplus for twice as long as its twelve-month leases keep it
 * (F8). The gap is now split the way valueTo splits it:
 *   gapF  the let flats' rent against their market, for the roll's own turn
 *         (rollTerms flatK: a twelfth of the leases a month);
 *   vacN  empty space, what letting it adds (leaseUpGapNoiYr), on the
 *         market's clock as before — capped at the shortfall left once the
 *         flats' rent is set aside, so a rent surplus does not hide a vacancy;
 *   gapC  the rest — rent over or under market, occupancy above or below the
 *         stabilised level, face over effective rent — paid until the leases
 *         that carry it end (rollDurations), or on the market's clock where
 *         there is no lease (a block of flats' occupancy, an empty building).
 * Without a month there is no roll to read: the one-line form stands.
 */
function termAndReversionParts(
  econ: Econ, rec: ParcelRecord, h: Holding, month: number | undefined,
  stabilised: number, noiAfterTax: number, cap: number, yAll: number,
) {
  const r = yAll + underwrittenGrowthPct(econ) / 100;
  const gapT = noiAfterTax - cap * stabilised;
  const Dm = gapDuration(r);
  if (month === undefined) return { value: stabilised + gapT * Dm, gapF: 0, gapC: gapT, vacN: 0, Df: 0, Dc: Dm, Dm };
  const terms = rollTerms(rec, econ, h, month);
  const D = rollDurations(terms, r);
  const gapF = terms.flatGap;
  const vacSf = Math.max(0, stabilisedOccupancy(rec, econ) - physicalOcc(rec, h)) * rentableSf(rec);
  const vacN = vacSf > 0 ? Math.min(leaseUpGapNoiYr(rec, econ, h, vacSf), Math.max(0, gapF - gapT)) : 0;
  const gapC = gapT - gapF + vacN;
  const Df = D.flats, Dc = D.leases ?? Dm;
  // THE EMPTY SPACE IS EMPTY FOR AS LONG AS THIS MARKET TAKES TO LET IT
  // (2026-12-11), the months to let of the building's own tier
  // (proforma.ts leaseUpMonthsOf on scoreVacOf): the clock every bidder
  // reads for the same shortfall (propmarket.ts valueTo: vacGap x toLetY),
  // the first lease-up's mark (leaseUpMark) and the index (leaseUpLossPv).
  // It was held for Dm, the market's rent-gap duration (~3.1 years) whatever
  // the market: measured, seed 12007 month 93, the player's under-let flats
  // and empty shops appraised at 0.62-0.86 of a neutral buyer's own number
  // and 0.58-0.66 of the street's best bid (one quantity, two answers).
  const cls = rec.class as BuiltClass;
  const vacY = vacN > 0 ? leaseUpMonthsOf(econ, cls, 0, 0, scoreVacOf(econ, cls, overallScore(rec, econ, cls, h.condIdx)), false) / 12 : 0;
  // ...AND LETTING IT COSTS ITS COMMISSION (letGapCommission), once, as every bidder charges it
  const vacFee = vacN > 0 ? letGapCommission(rec, econ, h, vacSf) : 0;
  // ...AND THE LEASES IN PLACE AGAINST AN ORDINARY ROLL (contractPremiumValue), as every bidder reads them
  const signed = contractPremiumValue(econ, cls, terms.leases, ordinaryRollRent(rec, econ, h.condition, h.condIdx), r);
  return { value: stabilised + gapF * Df + gapC * Dc - vacN * vacY - vacFee + signed, gapF, gapC, vacN, Df, Dc, Dm };
}

function leaseUpMark(
  rec: ParcelRecord, econ: Econ, h: Holding, month: number,
  cap: number, contractNoi: number, stabNoi: number,
  /** Any vacancy, not only a first lease-up: see VACANCY IS A LEASE-UP TOO. */
  anyVacancy = false,
): { mark: number; weight: number } | null {
  if (!rec.bldgArea) return null;
  if (!anyVacancy && h.deliveredM === undefined) return null;
  const sinceM = anyVacancy ? 0 : month - h.deliveredM!;
  const weight = leaseUpWeight(rec, sinceM);
  if (!(weight > 0)) return null;
  const letShare = heldOccupancy(rec, econ, h);
  const stabOcc = stabilisedOccupancy(rec, econ);
  const gap = clamp(stabOcc - letShare, 0, 1);
  if (!(gap > 0)) return null;
  // THE SAME BUILDING, WITH THE GAP LET AT MARKET, marked the ordinary way —
  // both legs of holdingValue's blend, on the owner's own operating statement
  // (its own tax bill, its own opex, the leases it has actually signed), at
  // the building's own cap.
  //
  // ONE CAP, LET OR FILLED (2026-11-28). This read a cap with the roll-quality
  // spread on it, shed in proportion to the gap (and from 2026-11-19 re-graded
  // with the gap let on a fresh lease), because the let building carried the
  // spread and the filled one had to match it or an emptied one-tenant shed
  // marked 0.96 of let. The spread is gone from valuation (see
  // holdingValueParts), from the let building and the filled one alike, so
  // the mismatch it patched cannot recur: what the 2026-11-19 fix measured —
  // a one-tenant building re-let is still a one-tenant building — is now read
  // by term and reversion on the filled roll below, a lease of the class's
  // ordinary term, not by a spread.
  const gapSf = gap * rentableSf(rec);
  const flats = clamp(1 - commercialShare(rec), 0, 1) > 0.5;
  const capFilled = cap;
  const gapNoi = leaseUpGapNoiYr(rec, econ, h, gapSf);
  const filledNoi = contractNoi + gapNoi;
  const yFilled = capFilled + taxRate(econ) * taxBorneShare(rec);
  // ...ON THE FILLED ROLL (2026-11-28). Term and reversion reads the roll's
  // own leases and vacancy, so the building it marks here is the one with
  // the gap let: the flats at the higher occupancy, or the commercial space
  // on one fresh lease at market for the class's ordinary term (market.ts
  // LEASE_TERM_M). Read off the roll as it stands, the empty feet would be
  // charged a second time inside the "filled" value (measured: the
  // empty-flats fixture in test/leaseup-mark rose 1185K -> 1479K), and as
  // the gap closes the filled roll becomes the roll, so the mark still lands
  // exactly on the blend.
  const resSf = useRentableSf(rec, "multifamily");
  const hFilled: Holding = flats && resSf > 0
    ? { ...h, occ: Math.min(1, (h.occ ?? 0) + gapSf / resSf) }
    : { ...h, tenants: [...h.tenants, {
      sf: gapSf, rentPsf: managedRentPsfYr(rec, econ, h, rec.class as BuiltClass),
      startM: month, endM: month + LEASE_TERM_M[rec.class as BuiltClass],
    } as Tenant] };
  const filled = termAndReversionParts(econ, rec, hFilled, month, stabNoi / yFilled, filledNoi, capFilled, yFilled).value;
  // THE INCOME GIVEN UP IS WHAT THE GAP WOULD EARN, FOR AS LONG AS THIS MARKET
  // TAKES TO LET IT (2026-11-19): the months to let of the building's own
  // tier today (proforma.ts leaseUpMonthsOf on value.ts scoreVacOf — the clock
  // a developer's lease-up, a construction lender's takeout and an office
  // landlord's ask all read). It was half of what is left of a fixed 3.2-year
  // span (1.6 for flats) whatever the market: at month 300 of the same run the
  // market's clock read 32 months for office, 14 for shops, 3.5 for sheds and
  // 1.8 for flats. Empty feet falling at the market's rate lose its time
  // constant in months of their rent (the integral of the decay), and that
  // rent is the whole of what letting them adds to the owner's statement —
  // the costs the owner carries on dark space included.
  const cls = rec.class as BuiltClass;
  const toLetM = leaseUpMonthsOf(econ, cls, 0, 0, scoreVacOf(econ, cls, overallScore(rec, econ, cls, h.condIdx)), false);
  const forgone = gapNoi * toLetM / 12;
  const mark = leaseUpMarkAt(rec, econ, h.condition, sinceM, letShare, cap, filled, h.condIdx, forgone);
  return mark === null ? null : { mark, weight };
}

/**
 * The owner's NOI on `gapSf` more feet let at market — the same line items
 * holdingNOIYr runs the real roll through, on a lease of the class's typical
 * recovery. After tax, like holdingNOIYr, because it is added to it.
 */
export function leaseUpGapNoiYr(rec: ParcelRecord, econ: Econ, h: Holding, gapSf: number): number {
  if (!(gapSf > 0)) return 0;
  const cls = rec.class as BuiltClass;
  // the building's own read on its class (apprRentPsfYr), as its stabilised income reads it
  const rent = marketRentPsfYr(rec, econ, h.condition, h.condIdx) * subjectRentMult(econ, rec, cls, econ.m);
  if (cls === "multifamily") return gapSf * rent * (1 - MGMT_FEE - APT_RESERVE);
  const opexRecoverPsf = managedOpexPsf(cls, econ, plantSave(rec, h), recoverableService(h.service)) * locOpexMult(rec, econ, cls);
  const taxNowPsf = grossTaxYr(rec, h, econ) / Math.max(1, rentableSf(rec));   // per rentable foot, as billed
  return gapSf * (rent + RECOVERY_RATE[cls] * (opexRecoverPsf + taxNowPsf)) * (1 - MGMT_FEE);
}

/**
 * THE COMMISSION TO LET `gapSf` OF EMPTY SPACE IN THIS BUILDING, $, once
 * (proforma.ts letCommissionPsf, the developer's own reserve): on the rent the
 * gap is valued at (leaseUpGapNoiYr's — the building's own read on its class).
 * Whoever owns the empty feet pays it when they let, so every reader of an
 * empty building deducts it: the street's bidders (propmarket.ts dealView
 * `fill`), the firms' plans (plans.ts streamOf) and the appraiser
 * (termAndReversionParts, leaseUpMarkAt).
 */
export function letGapCommission(rec: ParcelRecord, econ: Econ, h: Pick<Holding, "condition" | "condIdx">, gapSf: number): number {
  if (!(gapSf > 0)) return 0;
  const cls = rec.class as BuiltClass;
  const rent = marketRentPsfYr(rec, econ, h.condition, h.condIdx) * subjectRentMult(econ, rec, cls, econ.m);
  return gapSf * letCommissionPsf(econ, cls, rent);
}

/**
 * The occupancy this building runs at once it is no longer the new one, on
 * this corner, in this market — `occupancy` without the calendar. It is the
 * level a lease-up is heading for, and the level at which it has arrived.
 */
export function stabilisedOccupancy(rec: ParcelRecord, econ: Econ): number {
  if (rec.class === "land") return 0;
  return blendBy(rec, (u) => useOccupancy(rec, econ, u, true));
}

/**
 * How much of the as-is lease-up premium an appraiser still gives a building
 * `sinceM` months after it opened: all of it for the market's lease-up span
 * (LEASE_UP_YEARS), fading linearly to none at twice that. SHAPE PARAMETER,
 * not calibrated: the outer bound is a judgement that a building still far
 * short of stabilised after twice the time the market takes to fill one is
 * telling you something about itself, and the linear fade exists only so that
 * judgement does not arrive as a one-month step in the mark.
 */
export function leaseUpWeight(rec: ParcelRecord, sinceM: number): number {
  if (sinceM < 0) return 0;
  const spanM = Math.round(LEASE_UP_YEARS((rec.class as BuiltClass) === "multifamily") * 12);
  return clamp(2 - sinceM / spanM, 0, 1);
}

/**
 * The same mark for a building NOBODY OWNS — the tape, a rival's book, an
 * appraisal on a lot you are only looking at. `leaseUpMark` needs a rent roll
 * and a delivery date, and an unowned record has neither; what it has is a
 * year built and the market's own read of how full a building that age is. So
 * the arithmetic lives here once, and both callers bring their own answer to
 * "how new is it" and "how much of it is let".
 *
 * Without this, `assetValue` still capitalised a lease-up roll at a stabilised
 * cap rate — the same double count, on every new building in town except the
 * ones the player happened to have built themselves.
 */
export function leaseUpMarkAt(
  rec: ParcelRecord, econ: Econ, condition: Condition,
  sinceM: number, letShare: number, capNoRoll: number,
  /** This building's ordinary mark with the gap let at market. Defaults to the
   *  as-if-stabilised value below, which is exactly that for a record with no
   *  rent roll of its own. */
  filled?: number,
  /** the exact condition, so a thousandth of it is a thousandth of value */
  condIdx?: number,
  /** The income given up while it lets, when the caller has the owner's statement and the market's clock (`leaseUpMark`). */
  forgoneIn?: number,
): number | null {
  if (!rec.bldgArea || sinceM < 0 || !(leaseUpWeight(rec, sinceM) > 0)) return null;
  const apt = (rec.class as BuiltClass) === "multifamily";
  // HOW FAR IT HAS TO GO, not how long it has been open. The gap is to the
  // occupancy this corner stabilises at — the market's structural vacancy is
  // already in the stabilised NOI, and charging fit-out, forgone income and
  // risk on it as well priced the same empty floor twice. A building let to
  // its stabilised level has arrived and leaves the lease-up mark, whatever
  // the calendar says.
  const stabOcc = stabilisedOccupancy(rec, econ);
  const gap = clamp(stabOcc - letShare, 0, 1);
  if (!(gap > 0) || !(stabOcc > 0)) return null;
  const gapFrac = gap / stabOcc;                  // share of the stabilised roll still to sign
  // YEARS STILL TO RUN, from the roll. Read off the same curve leaseUpFactor
  // draws (a fifth let on opening, climbing on a 0.75 power to stabilised over
  // LEASE_UP_YEARS): find where on it a building this full sits, and the time
  // left is the rest of the curve. For a record priced off the market's own
  // read of its age this is exactly the calendar; for a building that let
  // slower than the market it is longer, and for one that let faster, shorter.
  const spanY = LEASE_UP_YEARS(apt);
  const f = clamp(letShare / stabOcc, 0, 1);
  const along = f <= 0.2 ? 0 : spanY * Math.pow((f - 0.2) / 0.8, 1 / 0.75);
  const left = Math.max(0, spanY - along);   // years still to run

  // AS IF STABILISED. Not "as if full" — at the occupancy this building runs
  // at when it is no longer the new one, on this corner, in this market. The
  // cap is the one WITHOUT the empty-roll penalty, because a stabilised
  // building by definition has a roll; charging that spread here would price
  // the vacancy a second time, which is the mistake this whole function exists
  // to undo.
  // The tax the OWNER carries, not the statutory rate — a net-leased roll
  // bills its tax to the tenants. assetValue and planDevelopment's exit yield
  // both load the cap this way (taxBorneShare); this leg loading the FULL rate
  // was the third answer to one question, worth ~14% on stabilised retail.
  const taxLoad = taxRate(econ) * taxBorneShare(rec);
  const stab = noiYr(rec, econ, condition, true, condIdx) / (capNoRoll + taxLoad);
  if (!(stab > 0)) return null;

  // THE CHEQUE IS ON RENTABLE FEET. planDevelopment reserves TI and LC on
  // rentable, and this used `bldgArea` — the core, the risers and the lobby
  // being fitted out as if they were suites. On a 400k sf tower that is
  // another 15–25% of fill cost, and it is how a just-delivered building
  // marked below its own dirt.
  const vacantSf = gap * rentableSf(rec);

  // THE TWO DEDUCTIONS.
  // 1. The cheque to fill it: fit-out and the commissions on the space still
  //    to let. Same money planDevelopment reserves, on the part still empty.
  // THE COMMISSION, AND NO SECOND FIT-OUT (2026-12-14). This charged a typed
  // fit-out sheet ($32 office, $22 shops, $5 sheds, $7 flats, unsourced) and
  // 4.5% of six years' rent: the pro forma retired that sheet as the fit-out
  // paid twice (the stabilised value is struck on the effective rent, the
  // allowance already out of it; proforma.ts lcPsf), and its commission is
  // the leasing exclusive's on the face over the market's term. One law for
  // the developer, the street's bidders and this mark: letGapCommission.
  const fill = letGapCommission(rec, econ, { condition, condIdx }, vacantSf);
  // 2. The income it does not earn on the way there. Space lets in over the
  //    window rather than all at the end, so on average half of what is empty
  //    today is empty for the time that is left.
  const forgone = forgoneIn ?? stab * (capNoRoll + taxLoad) * gapFrac * left * 0.5;
  // NO THIRD, "IT MAY NOT LET" (2026-12-08). This charged `stab x 0.08 x
  // gapFrac` on top, its 0.08 unsourced: $448K on a 26k sf block of flats
  // delivered empty (seed 12007, lot 1000100008), against $171K of fill and
  // forgone income, so the delivery-day mark sat $0.45M under both the build
  // desk's as-complete figure (proforma.ts: TI/LC and the income lost on the
  // same clock, nothing else) and the street's bid for an empty building
  // (propmarket.ts valueTo: the vacancy's income for the market's time to
  // let, nothing else). That the space may let slower than expected is
  // already priced twice over without it: the time to let is the market's
  // own clock for this tier, the expectation of how long it sits; and the
  // cap the stabilised value is struck at is the market's required return on
  // the class, risk included. One quantity, one answer (CLAUDE.md fake #3).
  // A COMPLETED BUILDING IS NOT WORTH LESS THAN THE LOT. The residual already
  // prices the dirt as what a builder would pay to put this tower up; the
  // tower, empty, is that lot plus a shell. The deductions can eat the
  // improvement. They cannot eat the land.
  return Math.max(landValue(rec, econ), (filled ?? stab) - fill - forgone);
}

/**
 * The lot under a ground lease, stripped of the lessee's improvement so land
 * value is the dirt — not an empty building's failed NOI.
 */
export function bareLandRec(
  parcels: Record<string, ParcelRecord>, s: GameState, bbl: string,
): ParcelRecord | null {
  const base = parcels[bbl];
  if (!base) return null;
  const r = resolveRec(parcels, s, bbl);
  if (!r) return null;
  return { ...r, class: "land", bldgArea: 0, floors: 0, unitsRes: 0, mix: undefined };
}

/**
 * THE GROUND-LEASE YIELD — what a ground rent is capitalised at, as a cap rate
 * on the rent in force, for a rent that grows at the rate a buyer underwrites
 * (market.ts `underwrittenGrowthPct`). A ground rent is the most senior claim
 * on a building (it is paid before the mortgage, and the fee owner takes the
 * improvements if it is not), so it prices like a long bond with a small
 * spread: about half the policy rate plus two points, never under 3.2%. One
 * number for every ground lease in the game: the leased fee you own
 * (`leasedFeeValue`), the fee you sold (`leaseholdGroundPv`), and the rent a
 * new lease opens at (`groundRentRate`).
 */
export function groundYieldPct(econ: Econ): number {
  return Math.max(3.2, econ.indexRate * 0.55 + 2.1);
}

/**
 * THE GROUND YIELD'S DISCOUNT RATE, AND THE LAND'S GROWTH. A cap rate quoted
 * on a growing income is the discount rate less the growth — the identity the
 * building appraisal already uses (termAndReversion: r = yAll +
 * underwrittenGrowthPct) — so the ground yield implies r = y + g. The dirt is
 * expected to grow at that same g: land here is the residual of rents a buyer
 * underwrites at g, and what a buyer expects the rent to do has one answer.
 */
function groundRates(econ: Econ): { r: number; g: number } {
  const g = underwrittenGrowthPct(econ) / 100;
  return { r: groundYieldPct(econ) / 100 + g, g };
}

/**
 * A CPI GROUND LEASE'S ANNUAL STEP: expected inflation inside the 2% floor and
 * 4% cap the contract carries (the terms the desk quotes, "Annual CPI (2%
 * floor, 4% cap)"). One reading for the step the rent takes (stepGroundRent)
 * and the step the leased fee is valued on (groundLeasePv).
 */
export function cpiGroundStep(econ: Econ): number {
  return Math.max(0.02, Math.min(0.04, econ.inflExp ?? econ.nat?.inflExp ?? 0.025));
}

/**
 * HOW OFTEN A LONG GROUND LEASE RESETS TO MARKET: every twenty years, upward
 * only. Fair-market ground-rent reappraisals come "generally after 10-20
 * years" (UNC School of Government CED, "On Borrowed Ground: A Ground Lease
 * Primer, Part 2", 2018); a clause resetting every 25 years to 6% of the
 * land's fair market value is in Paul Weiss, NYLJ 30 Dec 2009 [S~]. Twenty is
 * the middle of that range and was already this engine's FMV review interval.
 * The reset never cuts the rent — the standard no-decrease clause in
 * value-based resets (Morrison Cohen, "Value Based Rent Resets") — and the
 * land is valued as if vacant and unencumbered, the basis the NYLJ (2019,
 * "Considerations for ground rent reset provisions") calls the main point of
 * dispute. One interval for the city's FMV paper and the sale-leaseback's own
 * lease.
 */
export const GROUND_FMV_RESET_M = 240;

/** What a ground lease's valuation needs to know, read off whichever record carries it. */
export interface GroundTerms {
  /** The rent in force. */
  rentYr: number;
  /** Fractional step each step period (0.02 = 2%). */
  stepFrac: number;
  stepEveryYrs: number;
  /** Years to the next step, from now. */
  yrsToStep: number;
  /** Years to the end of the term. */
  yrsLeft: number;
  /** Years between market resets; null when the rent never resets. */
  resetEveryYrs: number | null;
  /** Years to the next market reset, from now. */
  yrsToReset: number;
  /** The contract's ceiling on a reset rent, `t` years from now (the city's capped FMV paper). */
  capRentAt?: (t: number) => number;
  /** The lessee's building, which reverts with the land. */
  improvementSf?: number;
}

/** An annual income of 1 for `p` years, paid in arrears, at `r`. */
function annuityYrs(p: number, r: number): number {
  return p > 0 ? (1 - Math.pow(1 + r, -p)) / r : 0;
}

/**
 * A stepped rent from now to `H` years, discounted at `r`: the rent `R` until
 * the first step, then `R × (1 + step)` every `every` years. The exact steps,
 * not a smoothed growth rate — smoothing a 12%-every-ten-years lease to
 * 1.14% a year overstates it by about 5%. Returns the rent in force after
 * the segment, including a step due on its last day (the tick steps the rent
 * before it resets it, tickLeaseholds).
 */
function steppedRentPv(R: number, step: number, every: number, toStep: number, H: number, r: number): { pv: number; rentAtEnd: number } {
  const per = Math.max(1 / 12, every);
  let pv = 0, t = 0, next = Math.max(0, toStep);
  while (next < H - 1e-6) {
    pv += R * annuityYrs(next - t, r) * Math.pow(1 + r, -t);
    t = next; R *= 1 + step; next += per;
  }
  pv += R * annuityYrs(H - t, r) * Math.pow(1 + r, -t);
  if (Math.abs(next - H) < 1e-6) R *= 1 + step;
  return { pv, rentAtEnd: R };
}

/**
 * THE OPENING GROUND RENT, AS A FRACTION OF THE LAND, THAT MAKES A NEW LEASE
 * WORTH EXACTLY THE LAND: the stepped rent to the horizon `N` (the term, or
 * the next market reset) plus the land at that horizon, grown at g and
 * discounted at r, equals the land today. Signing a ground lease, or selling
 * the fee and leasing it back, then moves value only by its costs.
 *
 * Exact while the contract steps no faster than g, which holds for every lease
 * this engine writes: the sale-leaseback's 2% (= g at target inflation, when
 * this reduces to the ground yield itself), the city's fixed +12-16% a decade,
 * CPI inside its 2-4% collar (g follows inflation above 2%), and FMV paper
 * with no step. A lease that stepped faster would outrun the land, the
 * upward-only reset would bind in expectation, and the opening rent would be
 * slightly rich. A reset the contract caps (the city's FMV paper) is the
 * other exception: see neutralGroundRent.
 */
export function groundRentRate(econ: Econ, stepFrac: number, stepEveryYrs: number, horizonYrs: number): number {
  const { r, g } = groundRates(econ);
  const N = Math.max(1 / 12, horizonYrs);
  return (1 - Math.pow((1 + g) / (1 + r), N)) / steppedRentPv(1, stepFrac, stepEveryYrs, stepEveryYrs, N, r).pv;
}

/**
 * THE LEASED FEE — a bond with a deed attached, and ONE function for it.
 *
 * What a ground lease is worth to whoever owns the fee: the stepped rent to
 * the next market reset; at each reset the rent goes to the land then
 * standing (grown at g) times the opening rate for the stretch ahead, never
 * down and never above the contract's cap; and at the end of the term the
 * dirt, plus — near reversion — the lessee's building that comes back with
 * it. Discounted at the ground yield plus g. No floor: the old 0.55 × land
 * clamp bound whenever the land outran a stepped rent, and the growth and
 * resets now carry what it was standing in for.
 *
 * It is what trades when you sell a ground-leased lot, what net worth reads
 * while you hold one, what comes off a leasehold's value, and what the fee
 * costs to buy back — the city's leased fees and the player's sale-leaseback
 * on the same arithmetic. It used to be two: the leasehold's liability was the
 * rent over today's yield, a flat perpetuity with no land in it, so once the
 * rent was fixed the buyback never saw the land again — measured on seed
 * 12007, $6.26M of land bought back for $1.24M after fifteen years.
 */
export function groundLeasePv(t: GroundTerms, land: number, econ: Econ): number {
  const { r, g } = groundRates(econ);
  const T = Math.max(0, t.yrsLeft);
  const every = t.resetEveryYrs && t.resetEveryYrs > 0 ? t.resetEveryYrs : null;
  let pv = 0, at = 0, R = t.rentYr, toStep = t.yrsToStep;
  let nextReset = every ? Math.max(0, t.yrsToReset) : Infinity;
  for (;;) {
    const end = Math.min(nextReset, T);
    const seg = steppedRentPv(R, t.stepFrac, t.stepEveryYrs, toStep, end - at, r);
    pv += seg.pv * Math.pow(1 + r, -at);
    if (end >= T - 1e-6 || !every) break;
    at = end;
    const market = land * Math.pow(1 + g, at) * groundRentRate(econ, t.stepFrac, t.stepEveryYrs, Math.min(every, T - at));
    R = Math.max(seg.rentAtEnd, t.capRentAt ? Math.min(market, t.capRentAt(at)) : market);
    toStep = t.stepEveryYrs;
    nextReset = at + every;
  }
  // Near reversion the bones start to matter; far out they are a rounding
  // error. The 0.35-over-30-years share is the convention the leased fee has
  // always carried, unchanged here and still to be sourced.
  const bldgFrac = (t.improvementSf ?? 0) > 0 && T < 30 ? ((30 - T) / 30) * 0.35 : 0;
  return pv + land * Math.pow(1 + g, T) * (1 + bldgFrac) * Math.pow(1 + r, -T);
}

/**
 * THE NEUTRAL OPENING RENT WHEN THE CONTRACT CAPS ITS OWN RESETS. FMV paper
 * resets to market but never above the opening rent compounded at its cap
 * (3.5% a year). groundRentRate's closed form assumes the reset reaches the
 * market; once the growth a buyer underwrites outruns the cap (expected
 * inflation above about 3.5%, the Great-Inflation regime the economy can
 * reach), the cap binds in expectation and a lease opened at that rate is
 * worth less than the land — measured 0.87 × land on 99-year FMV paper at 5%
 * expected inflation. Then the rent is solved on groundLeasePv itself, which
 * rises with the opening rent (the rent, and the cap struck on it), so the
 * lease signs at the land's value on the one function. `guess` is the closed
 * form, which is exact whenever the cap does not bind.
 */
export function neutralGroundRent(
  land: number, econ: Econ, termsFor: (rentYr: number) => GroundTerms, guess: number,
): number {
  const pv = (R: number) => groundLeasePv(termsFor(R), land, econ);
  if (!(land > 0) || !(guess > 0) || pv(guess) >= land) return guess;
  let lo = guess, hi = guess * 2;
  for (let i = 0; i < 40 && pv(hi) < land; i++) { lo = hi; hi *= 2; }
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (pv(mid) < land) lo = mid; else hi = mid;
  }
  return hi;
}

/** A city / player ground lease's terms, as `groundLeasePv` reads them. */
export function groundLeaseTerms(
  gl: import("./types").GroundLease, econ: Econ, month: number, improvementSf = 0,
): GroundTerms {
  const review = gl.review ?? "fixed";
  const yrsLeft = Math.max(0, (gl.endM - month) / 12);
  const everyYrs = gl.stepEveryM / 12;
  const toNext = Math.max(0, (gl.lastStepM + gl.stepEveryM - month) / 12);
  if (review === "fmv") {
    const open = gl.openRentYr ?? gl.rentYr;
    const capPct = gl.fmvCapPct ?? 3.5;
    const sinceStart = (month - gl.startM) / 12;
    return {
      rentYr: gl.rentYr, stepFrac: 0, stepEveryYrs: 1, yrsToStep: 1, yrsLeft,
      resetEveryYrs: everyYrs, yrsToReset: toNext,
      capRentAt: (t) => open * Math.pow(1 + capPct / 100, sinceStart + t),
      improvementSf,
    };
  }
  return {
    rentYr: gl.rentYr,
    stepFrac: review === "cpi" ? cpiGroundStep(econ) : gl.stepPct / 100,
    stepEveryYrs: everyYrs, yrsToStep: Math.min(everyYrs, toNext), yrsLeft,
    resetEveryYrs: null, yrsToReset: 0, improvementSf,
  };
}

/** The sale-leaseback's own ground lease (Holding.groundRentOut), as `groundLeasePv` reads it. */
export function leaseholdTerms(
  g: NonNullable<Holding["groundRentOut"]>, month: number, improvementSf = 0,
): GroundTerms {
  const resetM = g.resetEveryM ?? GROUND_FMV_RESET_M;
  return {
    rentYr: g.rentYr, stepFrac: g.stepPct, stepEveryYrs: 1,
    yrsToStep: Math.min(1, Math.max(0, (g.lastStepM + 12 - month) / 12)),
    yrsLeft: Math.max(0, (g.endM - month) / 12),
    resetEveryYrs: resetM / 12,
    yrsToReset: Math.max(0, ((g.lastResetM ?? g.startM) + resetM - month) / 12),
    improvementSf,
  };
}

/**
 * WHAT THE GROUND RENT UNDER A LEASEHOLD IS WORTH — to the fee owner, and so
 * what comes off the building's value and what buying the fee back costs. The
 * leased fee (groundLeasePv) on the land as if vacant, so selling the dirt is
 * value-neutral before costs (the opening rent is solved for it,
 * groundRentRate) and from then the liability carries the land: the lessee is
 * short the dirt until the next reset hands its growth to the fee owner.
 */
export function leaseholdGroundPv(h: Holding, econ: Econ, land: number, month: number, improvementSf = 0): number {
  const g = h.groundRentOut;
  return g ? Math.round(groundLeasePv(leaseholdTerms(g, month, improvementSf), land, econ)) : 0;
}

/** The leased fee of a city / player ground lease — `groundLeasePv` on the bare lot. */
export function leasedFeeValue(
  gl: import("./types").GroundLease,
  bare: ParcelRecord,
  econ: Econ,
  month: number,
  improvementSf = 0,
): number {
  return Math.round(groundLeasePv(groundLeaseTerms(gl, econ, month, improvementSf), landValue(bare, econ), econ));
}

/**
 * ONE VALUE FOR A DEED THE PLAYER OWNS.
 *
 * A ground-leased parcel is the leased fee (coupon + reversion), not bare dirt
 * and not the lessee's building. Every balance sheet, lender and player-facing
 * panel should call this when GameState is available.
 */
export function ownedHoldingValue(
  s: GameState, parcels: Record<string, ParcelRecord>, h: Holding,
): number {
  const rec = resolveRec(parcels, s, h.bbl);
  if (!rec) return 0;
  return ownedHoldingValueFromRec(s, rec, h, parcels);
}

/**
 * THE FEE OWNER IS NOT THE LANDLORD.
 *
 * Once a ground lease is live the improvement — LOIs, renewals, capital plan,
 * demolish, renovation, staff load — belongs to the lessee. `resolveRec` still
 * overlays `s.built` so the parcel reads as a building (correct for appraisal
 * of the bones / neighbour competition); every landlord path has to ask this
 * before treating the holding like one you operate.
 */
export function isLeasedFee(h: Holding | null | undefined): boolean {
  return !!h?.groundLeased;
}

/**
 * ONE NOI FOR A DEED THE PLAYER OWNS.
 *
 * `holdingNOIYr` correctly returns 0 on a ground-leased fee so the fee owner
 * is not billed the lessee's tax, insurance and vacancy. Cash still arrives as
 * the absolutely-net ground coupon (`tickGroundLeases`). Debt, DSCR and every
 * player-facing cash-flow figure have to count that coupon — otherwise a
 * performing leased fee is vacant dirt to First Harbor and the header CF / yr
 * pretends the income does not exist. Mirrors `ownedHoldingValue`.
 */
export function ownedHoldingNoiYr(
  s: GameState, parcels: Record<string, ParcelRecord>, h: Holding,
): number {
  const rec = resolveRec(parcels, s, h.bbl);
  if (!rec) return 0;
  return ownedHoldingNoiYrFromRec(s, rec, h);
}

/** Same canonical deed NOI when the caller already resolved the parcel. */
export function ownedHoldingNoiYrFromRec(
  s: GameState, rec: ParcelRecord, h: Holding,
): number {
  if (h.groundLeased) {
    const gl = s.groundLeases?.[h.bbl];
    return gl ? Math.max(0, gl.rentYr) : 0;
  }
  // a lot with ground broken on it: the tax and the insurance, no car park (siteAtWork)
  if ((rec.class === "land" || !rec.bldgArea) && !(h.renovatingUntilM !== undefined && s.month < h.renovatingUntilM) && siteAtWork(s, h.bbl)) {
    return lotStatementYr(rec, s.econ, true).noi;
  }
  return holdingNOIYr(rec, s.econ, h, s.month);
}

/** Monthly deed NOI — ground coupon or building NOI, never vacant-dirt zero on a leased fee. */
export function ownedMonthlyNoi(
  s: GameState, parcels: Record<string, ParcelRecord>, h: Holding,
): number {
  return ownedHoldingNoiYr(s, parcels, h) / 12;
}

/**
 * Vacant dirt with no income — the only collateral First Harbor's land loan
 * is for. A leased fee with a coupon is not vacant dirt, even when the
 * resolved class is still "land" before the lessee tops out.
 */
export function isVacantLandLoanCollateral(
  s: GameState, h: Holding, rec: ParcelRecord,
): boolean {
  if (h.groundLeased && (s.groundLeases?.[h.bbl]?.rentYr ?? 0) > 0) return false;
  return rec.class === "land" || !rec.bldgArea;
}

/** Same canonical deed value when the caller already resolved the parcel. */
export function ownedHoldingValueFromRec(
  s: GameState, rec: ParcelRecord, h: Holding, parcels: Record<string, ParcelRecord>,
): number {
  // THE YEAR'S APPRAISAL (owner, 2026-12-01: "all appraisals should
  // recalculate in December-January, no other time"): struck in January and
  // held; a deed acquired since carries what it cost until its first January.
  const y = Math.floor(s.month / 12);
  if (h.yrApprY === y && h.yrApprV !== undefined) return h.yrApprV;
  if (h.yrApprY === undefined && (h.costBasis ?? 0) > 0) return h.costBasis;
  return liveHoldingValue(s, rec, h, parcels);
}
/**
 * A NEW BUILDING IS APPRAISED THE DAY IT CHANGES (playtest 2026-12-07). The
 * year's appraisal is struck in January and held (above); a deed whose
 * improvement changes mid-year -- a certificate of occupancy, a demolition, a
 * lessee's building reverting -- is a different property, and is appraised as
 * one on the day, the way a replat is (actions.ts). The as-complete appraisal
 * at a C of O is the one the takeout lender orders [S: Appraisal Institute,
 * The Appraisal of Real Estate 15th ed., ch. 7: "as complete" and "as
 * stabilized" values are struck at completion]. Without it a job delivered in
 * any month but January netted its whole takeout loan against the January
 * land-only figure, and net worth fell by the job's sunk equity until the next
 * January (measured: $904K -> -$399K).
 */
export function restrikeAppraisal(
  s: GameState, parcels: Record<string, ParcelRecord>, bbl: string,
): void {
  const h = s.holdings?.[bbl];
  if (!h) return;
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) return;
  h.yrApprV = Math.round(liveHoldingValue(s, rec, h, parcels));
  h.yrApprY = Math.floor(s.month / 12);
}
/**
 * THE APPRAISAL A NEW LOAN IS SIZED ON (LENDER_APPRAISAL_PLAN.md step 1,
 * owner 2026-12-12). The year's appraisal (ownedHoldingValueFromRec) stays
 * the book mark, the statement and the covenant test, struck in January as
 * the owner set it (2026-12-01). New money is different: a lender orders an
 * appraisal for every new extension of credit, dated near the closing
 * [S: 12 CFR 34.43(a) (OCC) and 323.3 (FDIC), FIRREA Title XI; Interagency
 * Appraisal and Evaluation Guidelines 2010, "the appraisal ... as of a date
 * near the transaction"]. Without it a building leased up in March
 * refinanced on January's figure until the next January (lease-mark-probe,
 * playtest 2026-12-12: +40% signed rent moved the live value 6-7% and refi
 * proceeds 0 to 0.5%). One function for every borrower: the player's
 * refinance, balloon, mezz and quotes (debt.ts debtCollateral) and, as the
 * plan proceeds, the street's (rivals.ts markAsset).
 *
 * Seasoning is the caller's (debt.ts REFI_SEASON_M): inside it the desk lends
 * on the lesser of cost and this appraisal.
 */
export function loanAppraisal(
  s: GameState, rec: ParcelRecord, h: Holding, parcels: Record<string, ParcelRecord>,
): number {
  return liveHoldingValue(s, rec, h, parcels);
}
/** The deed's value on today's market (what January's appraisal strikes). */
export function liveHoldingValue(
  s: GameState, rec: ParcelRecord, h: Holding, parcels: Record<string, ParcelRecord>,
): number {
  return ownedValueParts(s, rec, h, parcels).value * (h.groundLeased ? 1 : marketAdj(s, rec));
}

/**
 * JANUARY: THE YEAR'S APPRAISALS (owner, 2026-12-01). Every deed of the
 * player's is appraised on the day's market and holds that figure all year
 * (ownedHoldingValueFromRec), and the county strikes its assessment roll for
 * the street's buildings, the value its property tax is levied on all year
 * (leasing.ts expenseLoadPsf) — the way an annual assessment date and an
 * annual appraisal work [S: assessment dates are annual in every US state].
 * The street's buildings were re-valued every month for their tax bill alone.
 */
/**
 * THE ASSESSOR'S VALUE OF A BUILDING (2026-12-05): mass appraisal — the class
 * model's market rent, vacancy and expenses at the condition its age shows,
 * capitalised (assetValue: IAAO Standard on Mass Appraisal of Real Property
 * 2017, the income approach on market rent) — brought to the sales by the
 * appraisal's own trailing market-conditions factor (marketAdj: the year's
 * sales, smoothed as appraisers smooth them). An assessor calibrates its model
 * to the sales by ratio study, on sales of the year or two before the roll
 * date [S: IAAO Standard on Ratio Studies 2013, §§ 3-4: the median ratio of
 * assessments to sale prices is held to 0.90-1.10], so the roll lags the
 * market and never sees the owner's leases. Built lots only.
 */
export function assessedValue(s: Pick<GameState, "econ" | "apprCheck" | "month" | "apprLag">, rec: ParcelRecord, cond?: Condition, condIdx?: number): number {
  return assetValue(rec, s.econ, cond ?? initialCondition(rec), condIdx) * marketAdj(s, rec);
}

export function annualAppraisals(s: GameState, parcels: Record<string, ParcelRecord>): void {
  const y = Math.floor(s.month / 12);
  for (const h of Object.values(s.holdings ?? {})) {
    // A DEED BOUGHT THIS JANUARY IS NOT RE-APPRAISED THIS JANUARY (playtest
    // B1, 2026-12-12). The tick that strikes the year's appraisals runs at the
    // end of the purchase month, so a January buy was marked to the live model
    // a month after closing (+36% on one deed the month its only shop tenant
    // left) while the file promised "carried at what it cost until January".
    // The price just paid is the year's evidence of value; it holds until the
    // next January, as for a deed bought in any other month.
    if (h.yrApprY === undefined && (h.costBasis ?? 0) > 0 && (h.boughtM ?? -1) >= y * 12) continue;
    const rec = resolveRec(parcels, s, h.bbl);
    if (!rec) continue;
    h.yrApprV = Math.round(liveHoldingValue(s, rec, h, parcels));
    h.yrApprY = y;
  }
  const roll: Record<string, number> = {};
  for (const bbl of Object.keys(s.econ.streetRolls ?? {})) {
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    roll[bbl] = Math.round(assessedValue(s, rec));
  }
  s.econ.assessRoll = roll;
}

/**
 * The deed's mark with its terms: the building's own (HoldingValueParts;
 * null for a leased fee, a job in the ground or a plat going in, each carried
 * on a basis of its own), what tenants who served notice take off it, and the
 * re-letting reserve on leases about to roll. `value` is ownedHoldingValue.
 */
export interface OwnedValueParts { value: number; parts: HoldingValueParts | null; leavingAdj: number; rollAdj: number }
export function ownedValueParts(
  s: GameState, rec: ParcelRecord, h: Holding, parcels: Record<string, ParcelRecord>,
): OwnedValueParts {
  // The mark reads the street (the rollover reserve's renewal odds), so it is
  // handed the parcel table; a caller that forgot it fails here instead of
  // being given a street-blind number (a JS harness on the old arity).
  if (!parcels) throw new Error("ownedValueParts: the parcel table is required (a valuation reads the street)");
  const only = (value: number): OwnedValueParts => ({ value, parts: null, leavingAdj: 0, rollAdj: 0 });
  const gl = s.groundLeases?.[h.bbl];
  if (h.groundLeased && gl) {
    const bare = {
      ...rec, class: "land" as const, bldgArea: 0, floors: 0, unitsRes: 0, mix: undefined,
    };
    return only(leasedFeeValue(gl, bare, s.econ, s.month, gl.sf ?? s.built?.[h.bbl]?.bldgArea ?? 0));
  }
  // A SITE UNDER CONSTRUCTION IS CARRIED AT COST, LAND INCLUDED (2026-10-14).
  // The works are carried at money sunk (portfolioMark), and the dirt under
  // them was carried at the land residual — the most levered number in the
  // model, re-read every month — so a Great City career showed sites mid-build
  // marking -34%, +37%, -30% with nothing about them changed. An accountant
  // and a construction lender both carry the land in a live job at what was
  // paid for it (the basis does not move until delivery, dev.ts), and the
  // building's value is recognised once, when it stands.
  //
  // FROZEN AT THE GROUNDBREAK'S MARK, NOT RESET TO COST (2026-10-15). Carried
  // at cost, a site bought above the land mark marked DOWN the day it was
  // bought and back UP the day ground broke: on one test lot net worth rose
  // $0.25M at a groundbreaking that cleared 0.74 of its hurdle, with nothing
  // built and nothing earned. The mark the dirt carried the moment before is
  // held instead, which keeps the job still through construction (the point
  // of the cost carry) without a step at either end. Older jobs, recorded
  // before `landMark` existed, keep the cost carry.
  const dev = s.developments?.[h.bbl];
  if (dev && (rec.class === "land" || !rec.bldgArea) && h.costBasis > 0) return only(dev.landMark ?? h.costBasis);
  const parts = holdingValueParts(rec, s.econ, h, s.month);
  let v = parts.value;
  const v0 = v;
  // A TENANT WHO HAS SAID THEY ARE GOING IS GONE (2026-10-15). The notice
  // lands six months out, and from then the space is known to go dark; the
  // mark carried the ordinary renewal odds (66-96%) to the last day and then
  // fell 23-33% in one month the morning they left — measured on single-tenant
  // offices, every time. A buyer reading a rent roll with a notice on it pays
  // for the building as it will stand empty, plus the rent still owed. That
  // is the engine's own mark without them, so the mark arrives at the empty
  // building's value on the day they leave instead of falling to it.
  const leaving = (t: Holding["tenants"][number]) =>
    (t.nonRenewM !== undefined || !!t.leavingFor) && t.endM > s.month && !t.defaulted;
  if (rec.class !== "land" && rec.bldgArea > 0 && h.tenants?.some(leaving)) {
    const stay = { ...h, tenants: h.tenants.filter((t) => !leaving(t)) };
    const dark = holdingValue(rec, s.econ, stay, s.month);
    const owed = h.tenants.filter(leaving).reduce((a, t) => a + t.rentPsf * t.sf * (t.endM - s.month) / 12, 0);
    v = Math.min(v, dark + owed);
  }
  const v1 = v;
  // The roll that is about to roll — see leasing.ts rolloverReserve. Registered
  // rather than imported because leasing.ts imports this file.
  // Capped at a quarter of the mark: a re-tenanting bill bigger than that is
  // a project, and projects are priced by the lease-up mark, not by a reserve.
  // (Measured without the cap: a one-tenant shop worth $110 a foot carried a
  // third of its value in reserve and sold at 148% of its own listing mark
  // three months later when the tenant renewed.)
  // renewal odds at the market's ask, as the appraiser reads the roll (appraisalView)
  const roll = rolloverReader && rec.class !== "land" && rec.bldgArea > 0 ? Math.min(rolloverReader(s, rec, appraisalView(h), parcels), v * 0.25) : 0;
  // A leasehold owns no dirt, so there is no land floor under its mark.
  const out = h.groundRentOut
    ? (roll > 0 ? Math.max(0, v - roll) : v)
    : (roll > 0 ? Math.max(landAppraisalFloor(rec, s.econ, true), v - roll) : v);
  return { value: out, parts, leavingAdj: v1 - v0, rollAdj: out - v1 };
}

/**
 * THE ROLLOVER READER, supplied by leasing.ts at module load. The reserve a
 * buyer takes off the price for commercial leases inside twelve months that
 * the renewal read says are leaving needs `renewalIntent`, which lives in the
 * leasing engine; that module imports this one, so the reader is registered
 * rather than imported. Absent (a bundle that never loaded leasing.ts) the
 * mark is the plain capitalised contract, as before.
 */
// `var` with no initialiser, not `let ... = null` (2026-11-08): leasing.ts
// registers the reader as it loads, and when the bundle's import cycle loads
// leasing.ts before this line has run, a `let` is still in its temporal dead
// zone and the registration throws ("Cannot access 'rolloverReader' before
// initialization"). That killed the sim worker on load (#678 moved the load
// order), and every month then ran on the page's thread: the game froze while
// playing. A hoisted `var` is undefined until registered, and this line never
// resets it.
// eslint-disable-next-line no-var
var rolloverReader: ((s: GameState, rec: ParcelRecord, h: Holding, parcels: Record<string, ParcelRecord>) => number) | undefined;
export function registerRolloverReader(fn: (s: GameState, rec: ParcelRecord, h: Holding, parcels: Record<string, ParcelRecord>) => number): void {
  rolloverReader = fn;
}

/**
 * THE VALUE BRIDGE: from in-place NOI over the market's cap to the appraisal,
 * one named adjustment at a time (owner, 2026-11-27: a stabilised, fully let
 * building appraises at in-place NOI ÷ the market's own cap unless a named,
 * sourced adjustment explains the gap, and the screen says which). Every
 * step is a difference of two terms of the mark itself (HoldingValueParts,
 * OwnedValueParts), so the steps sum to the appraisal's centre exactly —
 * nothing here is computed a second way.
 *
 *   anchor        noi / capIdx — the class's cap index (the street's survey)
 *   buildingCap   noi / cap − anchor — this building's own cap (capRateFor)
 *   flatsRoll     the let flats' rent against their market, for as long as
 *                 the roll takes to turn (gapF × Df), less its share of noi/cap
 *   leaseRoll     the leases' gap to a stabilised roll, until they end
 *   vacancy       the empty space's shortfall, on the market's clock
 *     (the three sum to stab − noi / cap: the term-and-reversion adjustment)
 *   firstLeaseUp · vacancyFloor · freeRent · landFloor · taxAbatement ·
 *   groundRent · leaving · rollover — the later terms of the mark, in order
 *   appraiser     appraise()'s fixed per-parcel read around the mark
 *
 * With no positive in-place NOI there is nothing to divide: the bridge starts
 * at the stabilised value and adds the gap legs whole. A step smaller than
 * the larger of $1,000 and half a per cent of the mark is folded into
 * "other" so a screen shows what matters and the sum stays exact — except
 * the anchor, this building's cap and the appraiser's read, which always
 * show. [M: a display threshold, not a quantity.]
 */
export type BridgeKey = "anchor" | "stabilised" | "buildingCap" | "flatsRoll" | "leaseRoll" | "vacancy"
  | "firstLeaseUp" | "vacancyFloor" | "freeRent" | "landFloor" | "taxAbatement" | "groundRent"
  | "leaving" | "rollover" | "appraiser" | "other";
export interface ValueBridge {
  steps: { key: BridgeKey; v: number }[];
  /** the engine's mark (ownedHoldingValue, or marketAppraisal for a building you do not own) */
  mark: number;
  /** what the steps sum to: the centre of the appraisal band the screen shows */
  total: number;
  band: { lo: number; mid: number; hi: number };
  parts: HoldingValueParts;
  /** the facts the lines quote */
  info: {
    cls: string; occ: number; stabOcc: number; walt: number;
    /** live commercial leases: with none, the roll's gap rides the market's clock (no lease to hold it) */
    leases: number;
    /** the stabilised NOI after tax the building's cap is struck on (cap × stab) */
    stabNoi: number;
    /** the flats' roll against their market (a share), and the months the roll takes to turn; null without flats */
    flatsVsMkt: number | null; flatsMonths: number | null;
  };
}

function buildBridge(
  rec: ParcelRecord, econ: Econ, h: Holding, month: number, bbl: string,
  p: HoldingValueParts, leavingAdj: number, rollAdj: number, mark: number,
): ValueBridge | null {
  if (!p.building) return null;
  const raw: { key: BridgeKey; v: number }[] = [];
  if (p.noi > 0) {
    raw.push({ key: "anchor", v: p.noi / p.capIdx });
    raw.push({ key: "buildingCap", v: p.noi / p.cap - p.noi / p.capIdx });
    raw.push({ key: "flatsRoll", v: p.gapF * p.Df - p.gapF / p.cap });
    raw.push({ key: "leaseRoll", v: p.gapC * p.Dc - p.gapC / p.cap });
    raw.push({ key: "vacancy", v: p.vacN / p.cap - p.vacN * p.Dm });
  } else {
    raw.push({ key: "stabilised", v: p.stab });
    raw.push({ key: "flatsRoll", v: p.gapF * p.Df });
    raw.push({ key: "leaseRoll", v: p.gapC * p.Dc });
    raw.push({ key: "vacancy", v: -p.vacN * p.Dm });
  }
  const net = p.marked - p.abate;
  const freehold = Math.max(p.floor, net) + p.tAbPv;
  raw.push({ key: "firstLeaseUp", v: p.firstUp - p.blended });
  raw.push({ key: "vacancyFloor", v: p.marked - p.firstUp });
  raw.push({ key: "freeRent", v: -p.abate });
  raw.push({ key: "landFloor", v: Math.max(p.floor, net) - net });
  raw.push({ key: "taxAbatement", v: p.tAbPv });
  raw.push({ key: "groundRent", v: p.value - freehold });
  raw.push({ key: "leaving", v: leavingAdj });
  raw.push({ key: "rollover", v: rollAdj });
  const band = appraise(bbl, mark);
  raw.push({ key: "appraiser", v: band.mid - mark });
  const small = Math.max(1000, Math.abs(mark) * 0.005);
  const steps: { key: BridgeKey; v: number }[] = [];
  let other = 0;
  for (const st of raw) {
    // the anchor, this building's cap against the index, and the appraiser's
    // own read always show (the first two are the cap the screen quotes)
    const start = st.key === "anchor" || st.key === "stabilised";
    const named = st.key === "buildingCap" || st.key === "appraiser";
    if (start || (named && st.v !== 0) || Math.abs(st.v) >= small) steps.push(st);
    else other += st.v;
  }
  if (Math.abs(other) >= 0.5) steps.push({ key: "other", v: other });
  else if (other !== 0) steps[0] = { ...steps[0], v: steps[0].v + other };   // keep the sum exact
  const resSf = useRentableSf(rec, "multifamily");
  let flatsVsMkt: number | null = null, flatsMonths: number | null = null;
  if (resSf > 0) {
    const mk = flatsMarkPsf(rec, econ, h);
    flatsVsMkt = mk > 0 ? flatsRollPsf(rec, econ, h) / mk - 1 : 0;
    const km = 1 - Math.pow(1 - rollTerms(rec, econ, h, month).flatK, 1 / 12);
    flatsMonths = km > 0 ? 1 / km : null;
  }
  const sfTot = h.tenants.reduce((a, t) => a + t.sf, 0);
  return {
    steps, mark, total: steps.reduce((a, st) => a + st.v, 0), band, parts: p,
    info: {
      cls: rec.class, occ: physicalOcc(rec, h), stabOcc: stabilisedOccupancy(rec, econ),
      leases: h.tenants.filter((t) => !t.defaulted).length,
      walt: sfTot > 0 ? h.tenants.reduce((a, t) => a + ((t.endM - month) / 12) * t.sf, 0) / sfTot : 0,
      stabNoi: p.cap * p.stab, flatsVsMkt, flatsMonths,
    },
  };
}

/** The bridge for a deed you own, to its mark (ownedHoldingValue). Null for dirt, a leased fee, a job in the ground or a plat. */
export function valueBridge(s: GameState, rec: ParcelRecord, h: Holding, parcels: Record<string, ParcelRecord>): ValueBridge | null {
  const o = ownedValueParts(s, rec, h, parcels);
  if (!o.parts) return null;
  return buildBridge(rec, s.econ, h, s.month, h.bbl, o.parts, o.leavingAdj, o.rollAdj, o.value);
}

/**
 * The bridge for any building, to the appraisal every desk quotes
 * (marketAppraisal): yours through valueBridge, a disclosed one on the same
 * vessel marketAppraisal marks. Null where the appraisal is the class model
 * (nothing disclosed, so no roll to bridge) or not a building.
 */
export function marketValueBridge(s: GameState, rec: ParcelRecord, bbl: string, grade: Condition | undefined, parcels: Record<string, ParcelRecord>): ValueBridge | null {
  const own = s.holdings?.[bbl];
  if (own) return valueBridge(s, rec, own, parcels);
  if (rec.class === "land" || !(rec.bldgArea > 0)) return null;
  const d = disclosureFor(s, bbl);
  if (!d) return null;
  // the same vessel marketAppraisal marks, grade fallback included
  const cond = d.cond ?? grade ?? initialCondition(rec);
  const idx = d.condIdx ?? condIdxForGrade(s, rec, d.cond ?? grade);
  const vessel = { ...asIfOwned(s, bbl, 0, d, rec), costBasis: 0, assessed: assetValue(rec, s.econ, cond, idx) } as Holding;
  const p = holdingValueParts(rec, s.econ, vessel, s.month);
  return buildBridge(rec, s.econ, vessel, s.month, bbl, p, 0, 0, p.value);
}

/**
 * ONE VALUE FOR ONE BUILDING, WHOEVER OWNS IT (2026-11-17). Your deeds used
 * to add the land a building does not need, priced as a lot of its own
 * (excessLand), because only you could split it off — a value no buyer on the
 * street paid, so a book sold whole came in under its marks. Lot splitting is
 * gone (owner, 2026-11-17), and with it the only way to realise that land.
 */
export function holdingValue(rec: ParcelRecord, econ: Econ, h: Holding, month?: number): number {
  return holdingValueParts(rec, econ, h, month).value;
}

/**
 * EVERY TERM OF ONE BUILDING'S MARK, so a screen can say which adjustment
 * separates the appraisal from in-place NOI over the market's cap (owner,
 * 2026-11-27: "the screen must say which adjustment"). `holdingValue` is this
 * function's `value`; nothing here is a second opinion. `building` is false
 * for dirt and a leased fee, where `value` is the land and nothing else is
 * read. All incomes are after the owner's property tax, the basis the class
 * cap index is quoted on (propmarket.ts impliedCap).
 */
export interface HoldingValueParts {
  value: number;
  building: boolean;
  /** contract NOI after tax, before any ground rent paid, abatement saving taken out ($/yr) */
  noi: number;
  /** the class's cap index (econ.capRate, blended by use), and this building's own (capRateFor) — shares */
  capIdx: number; cap: number;
  /** the location risk premium inside `cap` (locRiskPremium), a share: what the market charges for this band's income swing */
  locPrem: number;
  /** the all-in yield the stabilised income is capitalised at (cap + the owner's tax), share */
  yAll: number;
  /** the building at a stabilised roll: stabilised NOI / yAll */
  stab: number;
  /**
   * The in-place gap to stabilised (noi − cap × stab), split by what it is
   * made of: the let flats' rent against their market (gapF), the leases'
   * gap (gapC: rent, occupancy above or below stabilised, face over
   * effective), and the empty space's share (vacN, carried as a positive
   * shortfall) — each with the years a buyer pays it for (Df, Dc, Dm).
   */
  gapF: number; gapC: number; vacN: number; Df: number; Dc: number; Dm: number;
  /** stabilised plus term and reversion */
  blended: number;
  /** after the first lease-up's as-is mark, and after the vacancy lease-up floor */
  firstUp: number; marked: number;
  /** free rent still owed, the land floor, the abatement's PV, the ground rent's PV (a leasehold) */
  abate: number; floor: number; tAbPv: number; groundPv: number;
}

/** The holding as an appraiser reads it: the owner's ask (stance) at the market. See holdingValueParts. */
function appraisalView(h: Holding): Holding {
  return h.stance || h.stanceBy ? { ...h, stance: 0, stanceBy: undefined } : h;
}
function holdingValueParts(rec: ParcelRecord, econ: Econ, hOwn: Holding, month?: number): HoldingValueParts {
  // THE APPRAISER READS THE MARKET, NOT THE OWNER'S ASK (LENDER_APPRAISAL_PLAN.md
  // step 2, 2026-12-12). Vacant space is let at market rent after the market's
  // lease-up time, and a roll reverts to market rent, whatever the owner
  // posts: market rent is "the rental income that a property would most
  // probably command in the open market" [S: Appraisal Institute, The
  // Appraisal of Real Estate 15th ed., ch. 23; USPAP Advisory Opinion 30]. The
  // owner's posture (stance, askPremium) moved the lease-up leg and the flats'
  // reversion here; the landmark premium stays, because it is what the market
  // pays for that building. The roll's signed leases are read as they are.
  const h = appraisalView(hOwn);
  const dirt = (value: number): HoldingValueParts => ({
    value, building: false, noi: 0, capIdx: 0, cap: 0, locPrem: 0, yAll: 0, stab: 0, gapF: 0, gapC: 0, vacN: 0, Df: 0, Dc: 0, Dm: 0,
    blended: value, firstUp: value, marked: value, abate: 0, floor: value, tAbPv: 0, groundPv: 0,
  });
  // Ground-leased fee: callers with the lease record should use leasedFeeValue.
  // Without it, never appraise the lessee's building as if it were yours.
  if (h.groundLeased) {
    const bare = { ...rec, class: "land" as const, bldgArea: 0, floors: 0, unitsRes: 0, mix: undefined };
    return dirt(landValue(bare, econ));
  }
  if (rec.class === "land" || !rec.bldgArea) return dirt(landValue(rec, econ));
  // THE BUILDING'S OWN CAP, AND NOTHING ADDED (2026-11-28). A roll-quality
  // spread (rollQualitySpread: single name +0.75 pt, one trade +0.40, short
  // WALT up to +0.45, unrated credit +0.18, occupancy, a flats-occupancy
  // term) was added to this cap. It is retired from valuation:
  //   - the street's bidders, whose closed trades set the cap index
  //     (propmarket.ts valueTo and the survey), never priced it, so the
  //     appraiser alone discounted what no buyer did — measured on let
  //     listings (seed 12007, months 1, 6, 12), the second-best street bid ran
  //     1.24x the appraisal on one-tenant buildings, 1.20x on multi-tenant,
  //     1.16x on flats;
  //   - none of its constants carried a source;
  //   - it counted risks twice: the industry term re-charged a one-tenant
  //     building's single-name charge (+1.15 points on every such building),
  //     and its occupancy terms charged vacancy the term-and-reversion gap and
  //     the vacancy floor already price — on gross feet, so a full building
  //     read 89% (F18);
  //   - term is now priced in dollars, lease by lease (termAndReversionParts).
  // Measured on the F20 shed (one tenant, credit B, 9.2 years at market): the
  // mark was 23% under NOI over the cap index, 12 points of it this spread.
  // Concentration still matters to a LENDER: debt.ts collateralHaircut keeps
  // reading concentration and industryConcentration. If credit quality
  // should move value, the right term is a sourced credit-loss line in both
  // valueTo and here, not a spread on one side.
  const cap = capRateFor(rec, econ, h.condition, h.condIdx) / 100;
  // CONTRACT rent, not the rent that happens to be arriving this month.
  //
  // This line used to read `h.renovatingUntilM ?? -1`, and month −1 is inside
  // every free-rent period ever granted — so an appraisal ran the rent roll
  // with the base rent of every tenant the player had ever signed switched
  // off, permanently, while their expense recoveries kept billing. In-place
  // NOI came out at or below zero on a full building, the value collapsed to
  // 45% of the stabilised mark, and it never came back: the concession never
  // "expired", because the clock never moved. Ground-up development wore it
  // worst, because a developer's whole roll is leases they signed themselves.
  const inGut = month !== undefined && h.renovatingUntilM !== undefined && month < h.renovatingUntilM;
  // A leasehold is marked as the freehold less the ground rent's value, so the
  // in-place leg is struck on the NOI before the ground rent and the rent is
  // taken off once, at the end, at the yield it trades at.
  // A TAX ABATEMENT IS NOT INCOME FOREVER (citygov.ts). The roll pays the
  // abated bill this year; a buyer capitalises the full bill and adds what is
  // left of the abatement as the present value it is — the pro forma's
  // exit-value identity, read on a standing building.
  const tAb = month !== undefined ? taxAbatementTerms(rec, econ, h, month) : null;
  const contractNoi = holdingNOIYr(rec, econ, h, inGut ? month : Number.POSITIVE_INFINITY) + (h.groundRentOut?.rentYr ?? 0) - (tAb?.saveYr ?? 0);
  // AND YOU CANNOT DIVIDE A NEGATIVE NOI BY A CAP RATE AT ALL.
  //
  // A building with no tenants pays operating costs and taxes and bills
  // nobody, so its in-place NOI is negative — and $-315k over a 5.7% cap is
  // "minus five and a half million dollars", which is not a conservative
  // opinion of value, it is a category error with a decimal point. Fifty-five
  // per cent of it then dragged the blend below the land floor on every empty
  // building in town.
  //
  // The lease-up window above is one place that happens and it is now handled.
  // This is the other, and the general one: a building that empties out in
  // year twenty is not new, gets no lease-up mark, and hits exactly the same
  // arithmetic. A negative income stream contributes NOTHING to value — the
  // asset is then worth its stabilised mark less what it costs to get there,
  // which is what the other leg already measures. It is never worth less than
  // nothing, because nobody would pay to give it away.
  const inPlace = Math.max(0, contractNoi) / cap;                       // after-tax NOI, plain cap
  // THE STABILISED LEG HAS TO BE STABILISED. This read noiYr's default, which
  // runs occupancy through leaseUpFactor — so for a building under four years
  // old the "stabilised" mark was itself cut to as little as 12% of stabilised
  // NOI, and the blend then applied the in-place penalty for the same vacancy
  // on top of it. One lease-up, counted twice, in the two legs that were
  // supposed to be measuring different things. Nothing older than four years
  // moves by a cent: leaseUpFactor is already 1 there.
  // Pre-tax NOI over the cap plus the tax the OWNER carries — the same
  // taxBorneShare load assetValue uses at its own capitalisation line. This
  // read the FULL rate while the street's answer read the pass-through share,
  // so an identical stabilised net-leased building had two values ~14% apart
  // depending on which desk was asked (one quantity, two answers — CLAUDE.md).
  const stabNoi = noiYr(rec, econ, h.condition, true, h.condIdx);
  const yAll = cap + taxRate(econ) * taxBorneShare(rec);
  const stabilized = stabNoi / yAll;
  // THE ROLL, VALUED THE WAY A BUYER VALUES IT (2026-11-10): the stabilised
  // building plus the in-place gap — rent over or under market, space let or
  // dark — for as long as such gaps last (termAndReversion). It was 55% of the
  // in-place income capitalised forever and 45% of the stabilised mark, with
  // the roll's distance from market priced again as a cap spread: a held
  // office let 40% over market marked ~15% above what the street would bid,
  // because the appraisal capitalised rent the leases' expiry takes away.
  void inPlace;
  const tr = termAndReversionParts(econ, rec, h, month, stabilized, contractNoi, cap, yAll);
  const blended = tr.value;
  const abate = month === undefined ? 0 : remainingAbatement(h, month);
  // A BUILDING IN ITS FIRST LEASE-UP IS NOT A BUILDING WITH A VACANCY PROBLEM.
  // Until it stabilises the as-is-on-completion mark governs, and it retires
  // on its own as the space lets — see leaseUpMark. It never marks BELOW the
  // ordinary blend, so a job that fills fast keeps the upside the roll has
  // earned it. And it never marks below the clear site: landAppraisalFloor.
  const asIs = month === undefined ? null : leaseUpMark(rec, econ, h, month, cap, contractNoi, stabNoi);
  // The dirt floor follows the age of the fabric, not the roll: a new tower
  // that let fast is no more a demolition candidate than one still filling.
  const floor = landAppraisalFloor(rec, econ,
    h.deliveredM !== undefined && month !== undefined ? leaseUpWeight(rec, month - h.deliveredM) : 0,
    month === undefined ? 0 : vacantPossessionCost(rec, econ, h, month));
  // VACANCY IS A LEASE-UP TOO (2026-10-14). A stabilised office that lost one
  // of its three tenants marked down 41% the month the suite emptied and back
  // up 51% when it let again two months later — the in-place leg is the rent
  // roll with the fixed costs still on it, so a vacancy cost far more than the
  // space it left. An appraiser values a building with an empty floor the way
  // the first lease-up is valued: stabilised, less the fit-out and the
  // commissions to fill it, the income it forgoes while it does, and the risk
  // that it does not (leaseUpMarkAt). That is a floor under the blend, not a
  // replacement for it: a roll above market still marks above it.
  // ...RETIRED AS A FLOOR (2026-12-01). The floor was written against the old
  // in-place leg (55% of the roll capitalised forever), which a vacancy sank.
  // Since 2026-11-10 the blend is the stabilised building plus the roll's gap
  // for as long as it lasts (termAndReversion), which already prices an empty
  // floor as income missing until it lets; the floor then lifted every
  // under-let building back toward full on a light charge (fit-out by class
  // typed in, an 8% "may not let", half the gap's income undiscounted).
  // Measured (seed 12007, month 13): a block of flats at 40% of its
  // stabilised income and a shed with negative income appraised at 1.3-1.6x
  // the best buyer's own number (owner: "under-let buildings are still
  // appraised too high"). A building in its first lease-up keeps its as-is
  // mark (asIs, above).
  void leaseUpMark; void inGut;
  const firstUp = asIs !== null ? blended + asIs.weight * Math.max(0, asIs.mark - blended) : blended;
  const marked = firstUp;
  // THE AS-IS VALUE IS NET OF THE COST TO CURE (playtest 2026-12-12,
  // PLAYTEST_STRATEGY.md). A building below the standard grade owes its
  // deferred maintenance (dev.ts catchUpCapex: the programmes' own prices, the
  // cheque its owner writes), and every bid on the street already deducted it
  // (propmarket.ts dealView catchUp, plans.ts ownRead) while this mark did
  // not: a worn 1943 walk-up appraised at $180K where every buyer and its own
  // holder read $28K, the same building with two answers. An appraiser's
  // as-is value is the stabilised value less the cost to cure, the immediate
  // and short-term needs of the property condition assessment the lender
  // orders [S: Appraisal Institute, The Appraisal of Real Estate 15th ed.,
  // ch. 29 (depreciation: deferred maintenance, cost to cure); ASTM E2018].
  // Not while a programme or a renovation is on site: that cheque is being
  // written, and its condition arrives when the work is done.
  const working = !!h.program || (month !== undefined && h.renovatingUntilM !== undefined && month < h.renovatingUntilM);
  const cure = working ? 0 : catchUpCapex(rec, h.condIdx ?? COND_CENTRE[h.condition] ?? 0.65, econ.costIdx ?? 1, econ.m ?? month ?? 0, h.parts);
  const freehold = Math.max(floor, marked - abate - cure) + (tAb?.pv ?? 0);
  // The fee under it is the leased fee on the lot as if vacant — the same
  // bare record the sale was priced on (bareLandRec), so the sale is neutral.
  const bareLot = { ...rec, class: "land" as const, bldgArea: 0, floors: 0, unitsRes: 0, mix: undefined };
  const groundPv = h.groundRentOut
    ? leaseholdGroundPv(h, econ, landValue(bareLot, econ), month ?? h.groundRentOut.lastStepM, rec.bldgArea)
    : 0;
  return {
    value: h.groundRentOut ? Math.max(0, freehold - groundPv) : freehold,
    building: true, noi: contractNoi, capIdx: (blend(rec, econ.capRate) || 6) / 100, cap,
    locPrem: locRiskPremium(econ, rec, rec.class as BuiltClass, h.condIdx ?? COND_CENTRE[h.condition] ?? 0.65).prem / 100,
    yAll, stab: stabilized,
    gapF: tr.gapF, gapC: tr.gapC, vacN: tr.vacN, Df: tr.Df, Dc: tr.Dc, Dm: tr.Dm,
    blended, firstUp, marked, abate, floor, tAbPv: tAb?.pv ?? 0, groundPv,
  };
}

/** What an abatement still saves the owner a year, and its present value at the building's all-in yield. */
export function taxAbatementTerms(rec: ParcelRecord, econ: Econ, h: Holding, month: number): { saveYr: number; pv: number } | null {
  const a = h.taxAbate;
  if (!a || month >= a.untilM || !(a.pct > 0)) return null;
  const full = propertyTaxYr(rec, { ...h, taxAbate: undefined }, econ);
  const saveYr = Math.max(0, full - propertyTaxYr(rec, h, econ));
  if (!(saveYr > 0)) return null;
  const y = Math.max(0.01, capRateFor(rec, econ, h.condition, h.condIdx) / 100 + taxRate(econ) * taxBorneShare(rec));
  const yrs = (a.untilM - month) / 12;
  return { saveYr, pv: saveYr * (1 - Math.pow(1 + y, -yrs)) / y };
}

export function monthlyNOI(rec: ParcelRecord, econ: Econ, h: Holding, currentQ: number): number {
  return holdingNOIYr(rec, econ, h, currentQ) / 12;
}

// Office: JLL's average office renovation cost runs $297-303/sf in the dearest
// markets (San Francisco, New York, San Jose; CoStar, "Here's what it costs to
// build the office tenants say they want") and mid-range remodels $70-150/sf
// (Atlanta, swivl cost guide); $210 sits between [S~]. Retail, flats and
// industrial are still judgements [K].
export const RENO_COST_PSF: Record<BuiltClass, number> = { office: 210, retail: 150, multifamily: 165, industrial: 90 };
// [K: renovation time is a judgement, no schedule survey checked.]
export const RENO_MONTHS = 6;

export function renovationCost(rec: ParcelRecord, econ: Econ): number {
  if (rec.class === "land" || !rec.bldgArea) return 0;
  return Math.round(rec.bldgArea * RENO_COST_PSF[rec.class as BuiltClass] * econ.costIdx);
}

/**
 * WHAT A BUILDING IS WORTH THE DAY YOU TAKE IT OFF A RECEIVER — the
 * appraiser's as-is value of a worn building holding `occ` of its feet.
 *
 * Not assetValue. A building whose owner stopped paying the mortgage is
 * neither at market occupancy nor in stated condition — he stopped leasing a
 * year before he stopped paying, and he stopped fixing the roof a year before
 * that. So: the worn building's income at its tier's occupancy today,
 * capitalised, less the rent lost while it leases from `occ` back up at the
 * market's own clock for letting space (leaseUpLossPv, the same rule every as-is
 * value in the engine uses — The Appraisal of Real Estate, ch. 22). A
 * building fuller than its tier is worth its stabilised value: the excess is
 * held by leases a distressed roll does not carry far. Never below what the
 * dirt appraises at.
 *
 * This replaced assetValue(worn) x min(0.72, 0.18 + 0.74 x occ), a line
 * fitted to marks (n=400, month 120) that sat at its 0.72 cap in 94% of
 * calls, so most collateral was 72% of the worn mark whatever the roll.
 * The receiver's time and costs are the note buyer's (its own discount and
 * the sale's costs), not the building's value.
 */
export function collateralAsIs(rec: ParcelRecord, econ: Econ, occ: number): number {
  const cond: Condition = "worn";
  if (rec.class === "land" || !rec.bldgArea) return assetValue(rec, econ, cond);
  const capY = capRateFor(rec, econ, cond) / 100 + taxRate(econ) * taxBorneShare(rec);
  const noiNat = noiYr(rec, econ, cond, true);
  const o = Math.max(0, Math.min(1, occ));
  let gap = 0;
  for (const use of uses(rec)) {
    const sf = useRentableSf(rec, use);
    const nat = useOccupancy(rec, econ, use, true);
    const short = Math.max(0, nat - o);
    gap += sf * short * apprRentPsfYr(rec, econ, cond, use);
  }
  const use = (rec.class as BuiltClass);
  const income = noiNat / capY - leaseUpLossPv(rec, econ, use, gap);
  return Math.max(Math.max(0, income), landAppraisalFloor(rec, econ, 0));
}

/**
 * One walk of the book: net worth AND gross asset value.
 *
 * The month tick used to call `holdingValue` once for overhead (GAV) and again
 * inside `netWorth` — two full appraisals of every deed, every month. Year
 * advance pays that twelve times.
 */
/** A job in the ground at money sunk less its loan — the carry portfolioMark gives it. */
export function cipEquity(s: GameState, bbl: string): number {
  const d = s.developments?.[bbl];
  if (!d) return 0;
  return Math.max(0, (d.equitySpent ?? 0) + (d.drawn ?? 0) - (d.reserveUsed ?? 0) - d.loanBalance);
}

export function portfolioMark(s: GameState, parcels: Record<string, ParcelRecord>): { nw: number; gav: number } {
  let nw = s.cash;
  let gav = 0;
  // ONE LOAN AGAINST MANY DEEDS IS STILL A LOAN. Every building's own mortgage
  // is netted off its value below; a facility has no single building to be
  // netted against, so it comes off here or it does not come off at all — and
  // a borrower whose net worth ignores their largest liability is being shown
  // a number that would let them borrow against it twice.
  nw -= s.facility?.balance ?? 0;
  // Commissions owed to leasing brokers (leasing.ts settleLeasingPayables).
  nw -= (s.leasingPayables ?? []).reduce((a, p) => a + p.amount, 0);
  // THE FUND IS MOSTLY THE LPs' MONEY. Vehicle deeds used to count at 100%
  // here while the vehicle's cash counted at nothing, so the co-invest left
  // net worth at the raise and the LPs' capital arrived in it the day it
  // bought a building. The sponsor owns what the waterfall would pay them.
  const liveFund = s.fund && !s.fund.settled ? s.fund : undefined;
  // The vehicle holds its own tenants' deposits (moveDeposit), so they are
  // its liability against its cash, not the sponsor's.
  let fundNav = liveFund ? liveFund.cash - fundDepositsHeld(s) : 0;
  for (const h of Object.values(s.holdings)) {
    const v = ownedHoldingValue(s, parcels, h);
    gav += v;
    const eq = v - (h.loan?.balance ?? 0) - (h.mezz?.balance ?? 0);
    if (purseOf(s, h) === "fund") { fundNav += eq; continue; }
    // A DEED THE FUND CO-OWNS: its share in the vehicle's NAV (read through
    // the waterfall below), the sponsor's own share directly.
    const co = coShareOn(s, h);
    if (co > 0) { fundNav += eq * co; nw += eq * (1 - co); continue; }
    // A SYNDICATED DEED counts at what the waterfall would pay the sponsor
    // on the deal's equity, a job in the ground included at money sunk.
    const deal = s.syndications?.[h.bbl];
    if (deal) { nw += sponsorPosition(deal, eq + cipEquity(s, h.bbl), s.month, true); continue; }
    // A JV partner owns its share of the equity, not of the building.
    nw += eq * (1 - partnerShare(s, h));
  }
  // A JOB THE FUND IS BUILDING IS THE FUND'S. Its sunk equity is in the
  // vehicle's NAV, read through the waterfall, not in the sponsor's own net
  // worth — the fund paid for it (startDevelopment, groundbreakPurse).
  for (const d of Object.values(s.developments ?? {})) {
    const share = !liveFund ? 0 : purseOf(s, s.holdings[d.bbl]) === "fund" ? 1 : coShareOn(s, s.holdings[d.bbl]);
    if (!(share > 0)) continue;
    fundNav += share * Math.max(0, (d.equitySpent ?? 0) + (d.drawn ?? 0) - (d.reserveUsed ?? 0) - d.loanBalance);
  }
  if (liveFund) nw += gpInterestInFund(liveFund, fundNav);
  // A syndicate whose deed has gone and whose last settlement has not run:
  // the sponsor's account holds the investors' share of the proceeds.
  for (const deal of Object.values(s.syndications ?? {})) {
    if (!s.holdings[deal.bbl]) nw += sponsorPosition(deal, 0, s.month, false);
  }
  // The note on a wound-down fund's liquidating trust — see fund.ts TrustNote.
  nw += s.trustNote?.balance ?? 0;
  // A CLAIM ON A FAILED BANK'S RECEIVER IS AN ASSET, at its expected recovery:
  // the frozen deposit is not gone, only the haircut is (seizeDeposits). Only
  // claims booked as an asset count — an old save's claims were expensed whole
  // and come back as income, and counting them here too would count them twice.
  for (const r of s.receivership ?? []) if (r.seizedM !== undefined) nw += r.amount;
  // EARNEST MONEY IS A CLAIM, NOT A LOSS (2026-11-28). The deposit on a signed
  // contract (acquire.ts strikeDeal) leaves the bank the day it is posted,
  // and it is hard — but it is credited against the price at the table
  // (closeAgreed) or handed back (voidContract). Until the money is
  // forfeited (walkAway, an unfunded close — each books it to `ga`) it is an
  // asset the firm owns. Net worth used to drop by
  // the deposit at signing and rise again at closing with nothing about the
  // firm changed: measured on a $6.50M ask, net worth fell exactly $97K the
  // month the contract was signed. Not real estate, so not in `gav` (the LTV
  // covenants read that); no money moves here, so no ledger line.
  for (const t of Object.values(s.talks ?? {})) if (t.agreed) nw += t.deposit ?? 0;
  // CONSTRUCTION IN PROGRESS CARRIES AT MONEY SUNK, NOT AT THE BUDGET.
  //
  // This booked `costTotal` — the WHOLE build budget — the instant a shovel
  // moved, against a loan balance that starts at zero. Measured on one
  // groundbreaking: a $16.78M cheque lifted reported net worth $62.25M and the
  // line of credit $41.16M. Over a run that develops continuously the worst
  // overstatement was $1.35 BILLION, forty-five per cent of reported net
  // worth — and because locLimit sized the revolver off it (now off gross asset value less debt) and
  // startDevelopment counts locAvailable toward its funding test, the phantom
  // equity partly authorised the NEXT job.
  //
  // A half-built building is worth what has been put into it. That is what an
  // accountant carries and it is what a lender lends against.
  for (const d of Object.values(s.developments ?? {})) {
    const sunk = (d.equitySpent ?? 0) + (d.drawn ?? 0) - (d.reserveUsed ?? 0);
    if (!(liveFund && purseOf(s, s.holdings[d.bbl]) === "fund") && !s.syndications?.[d.bbl]) nw += (1 - coShareOn(s, s.holdings[d.bbl])) * Math.max(0, sunk - d.loanBalance);
    // Overhead still sizes against the committed budget — same as before.
    gav += d.costTotal;
  }
  // PAPER YOU OWN, AT THE LOWER OF COST AND COLLATERAL.
  //
  // A performing note carries at what you paid. A defaulted one carries at the
  // lesser of that and what the building behind it is actually worth today —
  // so a note whose collateral has fallen through it writes itself down, and a
  // note bought at a discount never writes itself UP. The gain shows up when
  // you collect or when you take the deed, which is where it belongs.
  for (const n of s.notes ?? []) {
    if (n.perf === "performing") { nw += n.basis; continue; }
    const rec = resolveRec(parcels, s, n.bbl);
    if (!rec) continue;
    const r = s.rivals?.find((x) => x.id === n.obligorId);
    nw += Math.min(n.basis, Math.round(collateralAsIs(rec, s.econ, r?.occ ?? 0.5)));
  }
  nw -= s.loc?.balance ?? 0;   // the line is real money owed
  // SECURITY DEPOSITS ARE NOT YOUR MONEY. They arrive as cash at signing and
  // sit in the bank looking exactly like equity until the day the tenant leaves
  // and takes them back. A landlord with a large roll is holding a real
  // liability here, and counting it as net worth is the oldest flattering
  // mistake in the business.
  for (const h of Object.values(s.holdings)) {
    if (liveFund && h.fundOwned) continue; // the vehicle's — netted in fundNav above
    for (const t of h.tenants) nw -= t.deposit ?? 0;
  }
  return { nw, gav };
}

export function netWorth(s: GameState, parcels: Record<string, ParcelRecord>): number {
  return portfolioMark(s, parcels).nw;
}
