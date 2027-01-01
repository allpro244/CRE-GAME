import { DEV_MARGIN, BUYOUT_PREMIUM, BUILD_TIERS, BUILDING_WEIGHTS, GRADE_KEYS, GRADE_SHARE, PART_IDS, PART_WEIGHT, PART_LABEL, ASK_STEP, ASK_MIN_PCT, RECOVERY_RATE, LEASE_BASIS, ASSESS_RATIO, REVAL_YEARS, COMMERCIAL_EFFECTIVE, GROUND_FMV_RESET_M, MILL_RATE, TAX_RATE, RETAIL_FLOORS_MAX, INDUSTRIAL_FLOORS_MAX } from "@/shared/value";
export { DEV_MARGIN, BUYOUT_PREMIUM, BUILD_TIERS, BUILDING_WEIGHTS, GRADE_KEYS, GRADE_SHARE, PART_IDS, PART_WEIGHT, PART_LABEL, ASK_STEP, ASK_MIN_PCT, RECOVERY_RATE, LEASE_BASIS, ASSESS_RATIO, REVAL_YEARS, COMMERCIAL_EFFECTIVE, GROUND_FMV_RESET_M, RETAIL_FLOORS_MAX, INDUSTRIAL_FLOORS_MAX };
import type { ParcelRecord, ParcelTable, BuildGrades } from "@/data/types";
import type { BuildingParts, Condition, Econ, GameState, Holding, Sector, Tenant } from "./types";
import { START_YEAR } from "./types";
export { START_YEAR };
import type { BuiltClass, UseMix } from "./types";
import type { ConstructionQuote } from "./proforma";
import { developmentProForma } from "./proforma";
import { type ProductKey } from "./products";
/**
 * WHAT A LOT MAY HOST: ANYTHING (2026-10-10). This town has no zoning, like
 * Houston — the owner's call, and a real regime (Houston has never adopted
 * use zoning; voters rejected it in 1948, 1962 and 1993). What a lot becomes
 * is what pays there. The plat's district letters survive as a record of what
 * the generator drew and what the neighbourhood was; nothing reads them as
 * law. Kept as one function because every reader — the pencil, the shovel,
 * the residual, the desk — asks it, and one answer is what keeps them agreed.
 */
export declare function zonePermits(zone: string | undefined, use: BuiltClass, demand?: number, econ?: Econ): boolean;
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
export declare function zoneUseBar(rec: {
    zoneDist?: string;
    demandScore?: number;
}, use: BuiltClass | "mixed", econ?: Econ, mix?: UseMix, floors?: number): string | null;
/** DEMAND_GAMMA under its own name (lotcode.ts exports one too, and the bundle keeps neither) */
export declare const VALUE_DEMAND_GAMMA = 1.05;
export declare function demandIdx(demandScore: number): number;
/** The reshaped score expressed back on the old 0-100 economic scale. */
export declare function demandLinear(demandScore: number): number;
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
 * lands at 64.6 instead of 65; 80 + 20 lands at 89.9 instead of 100. An address
 * that opens at 99.5 or less never reaches 100, and one that opens there stays. The floor is treated the same way, for the
 * same reason.
 *
 * Only the EMERGENT part bends. `blockA` is the generator's permanent day-one
 * reconciliation — part of where the parcel starts, not something that has
 * happened to it — so it is added in points as before, and day one is
 * bit-for-bit what it was. Measured after: parcels at 100 from ~1.2% to none,
 * 90+ from ~3.5% to ~1.3%, the 99th percentile from ~97 to ~90, median
 * unmoved (three seeds, years 20-50).
 */
export declare const DRIFT_LOGIT_PER_PT: number;
export declare function liveDemand(s: {
    blockD?: Record<string, number>;
    blockA?: Record<string, number>;
} | null | undefined, base: number, block: string): number;
export declare function demandBeta(demandScore: number): number;
export { physicalMaxFloors } from "./structure";
import { type Upkeep } from "./propmarket";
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
export declare const REF_PLATE_SF = 4300;
/** The median lot, for the same reason. [D: measured off the generated city] */
export declare const REF_LOT_SF = 4950;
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
export declare const CORE_STAIRS_SF = 360;
export declare const CORE_LIFT_SF = 60;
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
export declare function rentableRatio(plateSf: number, floors?: number): number;
export declare function rentableSf(rec: {
    bldgArea: number;
    floors: number;
}): number;
/** Rentable feet of a planned shell — same identity, no parcel yet. */
export declare function rentableFromSpec(gsf: number, floors: number): number;
export declare function useRentableSf(rec: ParcelRecord, use: BuiltClass): number;
/**
 * Plate quality against the median plate — an INDEX, not the rentable ratio.
 *
 * The true ratio is `rentableRatio`. This stays relative so a median new
 * building still reads 1.0 for land-quality and assemblage comparisons
 * (`siteQualityMult` divides by `REF_SITE_Q`). Capped at 1.0: rentable
 * cannot exceed gross, and the old un-capped form stored big-plate offices
 * with more area than they were zoned for.
 */
export declare function plateEfficiency(plateSf: number): number;
export declare const PLATE_RENT_BETA: Partial<Record<BuiltClass, number>>;
export declare function plateOf(rec: {
    bldgArea: number;
    floors: number;
}): number;
export declare const REF_SHOP_DEPTH_FT = 38;
export declare function shopFrontMult(rec: {
    bldgArea: number;
    floors: number;
    lotFront?: number;
    lotDepth?: number;
}): number | null;
export declare function plateRentMult(rec: {
    bldgArea: number;
    floors: number;
    lotFront?: number;
    lotDepth?: number;
    product?: string;
}, use: BuiltClass): number;
/**
 * How much of its own zoning envelope this dirt can physically carry, at the
 * best coverage available to it. A 2,500 ft lot zoned for ten FAR cannot build
 * ten FAR — the plate will not carry the floors — so it is not worth ten FAR.
 */
export declare function envelopeRealisation(rec: {
    lotArea: number;
    farMaxComm: number;
    farMaxRes: number;
    lotFront?: number;
    lotDepth?: number;
}): number;
/**
 * What a foot of THIS dirt is worth against a foot of median dirt, before the
 * cycle and before location. A site that can reach its envelope and carry a
 * good building is worth more per foot than one that cannot — which is the
 * entire economics of assemblage, stated once, in the one place land is priced.
 * Three narrow lots stuck at 70% of their envelope are each discounted; folded
 * into one site that reaches 100%, all three lots' worth of dirt reprices.
 */
export declare function siteQualityMult(rec: {
    lotArea: number;
    farMaxComm: number;
    farMaxRes: number;
}): number;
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
export declare const HARD_COST_PSF: Record<BuiltClass, number>;
/** What a gross foot of an office costs at this height against 4 floors (land/value.rs height_cost). */
export declare function heightPremium(floors: number): number;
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
export declare function constructionTypeMult(use: BuiltClass, floors: number): number;
export declare const SOFT_COST = 0.16;
export declare const CONTINGENCY = 0.06;
/** One mathematical hurdle for class orders, parcel plans and land residuals. */
export declare function developmentHurdle(yieldOnCost: number, exitCap: number): {
    requiredYield: number;
    hurdleRatio: number;
    clears: boolean;
};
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
    v: number;
    k: number;
    vStar: number;
    beta: number;
    sigma: number;
    delta: number;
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
export declare function optionBeta(sigma: number, r: number, delta: number, tau?: number): number;
/**
 * THE HEIGHTS A BUILDER CONSIDERS on a lot whose envelope reaches `envelopeFl`
 * storeys — the land residual's ladder, exported so every reader that asks
 * "does anything pencil here" asks it of the same buildings (dev.ts's site
 * sampler did not, and priced only the envelope).
 */
export declare function schemeFloorLadder(use: BuiltClass, envelopeFl: number): readonly number[];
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
    all: {
        use: BuiltClass;
        psf: number;
        scheme?: UseScheme;
    }[];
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
        stabNoi: number;
        exitYieldPct: number;
        taxPct: number;
        forgone: number;
        carry: number;
        queue: number;
        months: number;
        upkeep?: Upkeep;
    };
};
export declare function residualLandPsf(rec: ParcelRecord, econ: Econ, rentMult?: number): number;
export declare function residualScheme(rec: ParcelRecord, econ: Econ, rentMult?: number): ResidualScheme | null;
/**
 * `residualScheme` on the live market, through the land memo (perf, 2026-12-01):
 * at today's rents the scheme `readLand` already solved for this lot is handed
 * back, and at any other rent the market's shared underwriting and quotes are
 * reused (`LandCtx`). The same numbers as `residualScheme` — the cache carries
 * only work that is a function of the market and the lot, cleared with them.
 * For readers on the live econ only: a hypothetical econ (refreshLandQueue's
 * `bare`) would clear the memo on every call, and stays on `residualScheme`.
 */
export declare function residualSchemeLive(rec: ParcelRecord, econ: Econ, rentMult?: number): ResidualScheme | null;
/** The development option on this lot (see `LandOption`); null where nothing can be built. */
export declare function landOption(rec: ParcelRecord, econ: Econ): LandOption | null;
type ResidualCore = {
    best: ResidualScheme | null;
    opt: LandOption | null;
    picks?: ResidualPick[];
};
/** A scheme the residual found best for its use (or a product it priced): the programme a rent sensitivity re-runs. */
type ResidualPick = {
    use: BuiltClass;
    product?: ProductKey;
    o: Omit<DevProFormaOpts, "rentMult" | "uw" | "quote">;
};
type DevProFormaOpts = Parameters<typeof developmentProForma>[2];
/**
 * EACH USE'S OWN BEST SCHEME ON THE LOT, KEPT BESIDE ITS BID (step 7 PR 7.08):
 * the same working as the winner's (`work`), with its building, so a firm
 * whose box is not the market's winning use can price the scheme it would
 * build (plans.ts devScheme) instead of only the winner. Carried in the land
 * memo; it changes no number the residual reports. The upkeep is read by the
 * firm that asks (propmarket.ts schemeUpkeep on `built`).
 */
export type UseScheme = {
    costPsf: number;
    usable: number;
    floors: number;
    coverage: number;
    work: NonNullable<ResidualScheme["work"]>;
    built: ParcelRecord;
    product?: ProductKey;
};
/** Schemes whose pro forma lines came from Rust, and lots where Rust tried another scheme (each a parity fault). */
export declare const landSchemeStats: {
    rs: number;
    miss: number;
};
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
export declare function queueFactor(econ: Econ, use: BuiltClass, psf: number): number;
/**
 * MEASURE THE QUEUE, every month. The residuals are struck WITHOUT the queue
 * (it is what the market would build if it could), on a deterministic sample
 * of lots scaled to the town. A standing building joins only where its dirt
 * beats the building on it — that is the stock the wrecking ball is pointed
 * at — and only for the floor area its scheme would ADD in that use.
 */
export declare function refreshLandQueue(s: GameState, parcels: Record<string, ParcelRecord>, bbls: string[]): void;
export declare const OWNER_ERR_SIGMA = 0.15;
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
export declare const SITE_COST_SIGMA = 0.15;
export declare const SITE_COST_TERM_M = 60;
/** The site's season: which control period of SITE_COST_TERM_M months, staggered by lot, `month` falls in. The site's cost draw and its bidders' estimates (contractors.ts) turn over with it. */
export declare function siteSeason(bbl: string, month: number): number;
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
export declare const SITE_FILL: {
    premium: number;
    reachM: number;
};
/** The ground's part of a site's cost: the lot's own, persistent, priced into its land (see above). */
export declare function siteGroundMult(parcels: Record<string, ParcelRecord>, bbl: string): number;
export declare function siteCostMult(bbl: string, use: string, month: number, seed: number, ground: number): number;
/** A standard normal hashed off a key: deterministic, persistent, never the RNG. */
export declare function hashNormal(key: string): number;
export declare function ownerAskPsf(rec: ParcelRecord, econ: Econ): number;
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
    /** The building that pays an owner best if it is started now, and what it leaves for the land, $/sf (engine month/screens.rs built_now). `scheme` is the one the
     *  price was struck on: started once a builder's plans are ready, each use discounted for the lots that would be built before this one. */
    best?: { psf: number; use: BuiltClass; usable: number; floors: number; coverage: number; product?: ProductKey } | null;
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
export declare function devPencils(e: Econ, k?: BuiltClass, 
/**
 * Charge the lease-up (the developer's pencil, default). False reads the
 * finished building's Tobin's q — stabilised value against replacement
 * cost, which is how q is defined: the opening's rent solve (market.ts)
 * reads it so, and the lease-up does not move an opening rent.
 */
leaseUp?: boolean, 
/**
 * Where the pro forma stands. "dev" (default): the ninth decile of the
 * buildable lots, where a city's supply decision is taken. "ordinary": the
 * class's own mean address (location multiplier 1), the building the class
 * rent index describes — what the opening's q solve reads (market.ts).
 */
at?: "dev" | "ordinary"): number;
export declare function landPsfNow(rec: ParcelRecord, econ: Econ): number;
/**
 * ONE ENTRY PER LOT for everything the land read works out: the price, the
 * whole read, and the two residuals both are built from (today's rents, and
 * the holder's peak). The price and the read share their residuals — the
 * read used to run today's residual again for a lot whose price had just
 * been struck on it. Valid on the same read-set as before; an entry whose lot
 * fields have moved is replaced whole.
 */
type LandMemoEntry = {
    lotArea: number;
    farMaxComm: number;
    farMaxRes: number;
    zoneDist: unknown;
    demandScore: number;
    landPsf: number;
    district: unknown;
    yearBuilt: number;
    cornice: number | undefined;
    maturity: number | undefined;
    /** whether a building stands (the car park, interimValuePsf, is only a vacant lot's), its product and its ground */
    class: unknown;
    bldgArea: number;
    product: string | undefined;
    ground: number | undefined;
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
type ResidualGate = {
    tierCtx: unknown;
    bandStamp: unknown;
    queuePrev: unknown;
    queueW: unknown;
};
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
    pfs: {
        use: BuiltClass;
        floors: number;
        coverage: number;
        far: number;
        product: string | undefined;
        costMult: number | undefined;
        pf: ReturnType<typeof developmentProForma>;
        on: ParcelRecord;
    }[];
};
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
export declare function landPricesFor(recs: readonly ParcelRecord[], econ: Econ): Float64Array;
/**
 * Month side: the helpers' prices into the live memo, on the live market, for
 * the lots that have none yet (a lot whose fields have moved since is a new
 * entry and is priced when read). Under MEMO_CHECK every seeded price is
 * struck again here and must be the same number.
 */
export declare function seedLandPrices(recs: readonly ParcelRecord[], econ: Econ, psf: Float64Array): number;
/**
 * The market a helper needs: the econ without the three registers no land
 * read touches (the street's and the flats' rent rolls, and the history),
 * ~0.45 MB of a ~7.7 MB econ on a late giant town.
 */
export declare function landMarketCopy(econ: Econ): Econ;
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
export type LandMemoState = {
    memo: Map<string, LandMemoEntry>;
    mkt: unknown[] | null;
    ctx: LandCtx | null;
    gate: ResidualGate | null;
    schemes: Map<string, SchemeMemoEntry>;
};
/** Install `next` (a fresh, empty memo when null) and return the one it replaces. */
export declare function swapLandMemo(next: LandMemoState | null): LandMemoState;
/** The land memo synced to `econ`, and its generation (LAND_GEN). */
export declare function landMemoGen(econ: Econ): number;
/**
 * Whether the unrolled compare is in use. When a field is added to the lists
 * and not to `landMarketSame` (or the positions drift), LAND_FAST quietly goes
 * false and every land read takes the loop: the same prices, slower. It did,
 * from the commit that added `tenderExp` until 2026-12-12 (~2% of a late
 * month). test/land-fast.mjs, in CI, fails when it is off.
 */
export declare const landFastOn: () => boolean;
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
    quotes: {
        o: number;
        r: number;
        m: number;
        i: number;
        q: ConstructionQuote;
    }[];
};
export declare function landRead(rec: ParcelRecord, econ: Econ): LandRead;
/**
 * THE LAND READ FOR A RECORD THAT IS NOT THE LOT'S OWN — a hypothetical
 * envelope (zoning.ts varianceUse asks "what would a builder pay here at the
 * FAR I am applying for?"). landRead's arithmetic without the lot memo: the
 * memo is keyed by bbl, so feeding it a what-if record would evict the lot's
 * real read and recompute it on the next map paint. LAND_CTX caches only
 * market-level underwriting and construction quotes, so the numbers are the
 * ones landRead would give the same record.
 */
export declare function landReadAsIf(rec: ParcelRecord, econ: Econ): LandRead;
/**
 * HOW MUCH EVIDENCE THE INCOME APPROACH IS WORTH, in land prints: three.
 * An appraiser reconciling a residual against comparable sales gives the
 * comps the governing weight once there is a market of them, and the
 * residual the governing weight when there is not; three recent arm's-length
 * prints in a district are where the two weigh the same. Three is the
 * comps desk's own line between a market and an anecdote ("one sale is an
 * anecdote, two is a coincidence", comps.ts) — a stated shape, not fitted.
 */
export declare const LAND_CREDIBILITY = 3;
export declare function landValue(rec: ParcelRecord, econ: Econ): number;
/**
 * WHAT IT COSTS TO HAND OVER A STANDING BUILDING AS A CLEAR SITE: the leases
 * bought out (the remaining rent on each and the premium, leasing.ts
 * buyOutTenants) and the flats emptied (a year of their rent at the same
 * premium), at today's roll. The demolition is landAppraisalFloor's.
 */
export declare function vacantPossessionCost(rec: ParcelRecord, econ: Econ, h: Holding, month: number): number;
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
export declare function landAppraisalFloor(rec: ParcelRecord, econ: Econ, inLeaseUp: boolean | number, clearing?: number): number;
/**
 * Rent by grade. good : standard = 1.20 against a Class A premium over lower
 * grades of ~25% (Savills, late 2023; 25.5% over Class B, Q1 2026, ConnectCRE)
 * [S~]. The worn and obsolete steps below standard are still judgements [K].
 */
export declare const CONDITION_RENT_MULT: Record<Condition, number>;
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
export declare function specRentMult(spec?: number, use?: BuiltClass): number;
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
export declare const SPEC_RENT_SLOPE: Record<BuiltClass, number>;
export type BuildTierKey = (typeof BUILD_TIERS)[number]["key"];
/** The tier a spec reads as — the nearest named point, so an odd saved spec still has a word. */
export declare function buildTier(spec?: number): (typeof BUILD_TIERS)[number];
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
export declare function specWearMult(spec?: number): number;
/**
 * WHERE A NEW BUILDING OPENS. New is not the same as good: a value box is new
 * and ordinary on day one — basic finishes, a lobby that is a corridor — and
 * it opens low in the "good" band rather than at the top of it. Standard opens
 * where every delivery used to (0.945); trophy at the top. Capped by the
 * ceiling the bones allow.
 */
export declare function openingCondIdx(spec?: number): number;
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
export interface BuildingScore {
    score: number;
    structure: number;
    condition: number;
    competitiveness: number;
    grade: BuildingGrade;
}
export declare function buildingScore(rec: {
    yearBuilt: number;
    buildSpec?: number;
    grades?: BuildGrades;
    class?: string;
}, h: {
    condIdx?: number;
} | null | undefined, s: {
    month: number;
    stockVintage?: Partial<Record<BuiltClass, number>>;
    deedCond?: Record<string, {
        q: number;
        m: number;
    }>;
}): BuildingScore;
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
export declare const SCORE_LOC_WEIGHT: Record<BuiltClass, number>;
export declare function overallScore(rec: ParcelRecord, econ: Econ, use?: BuiltClass, condIdx?: number): number;
/** The address half of `overallScore`, 0-100: the lot's demand score (a shop's on its walk-in draw). */
export declare function locScoreOf(rec: ParcelRecord, use?: BuiltClass): number;
/** The location band a lot's address sits in (bands.ts `locBands`). */
export declare const locBandOf: (rec: ParcelRecord, use?: BuiltClass) => number;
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
    score: number;
    location: number;
    locWeight: number;
    building: BuildingScore | null;
}
export interface ScoreCard {
    overall: number;
    location: number;
    locWeight: number;
    /** null on a lot or a building the score has no clock for */
    building: null | {
        score: number;
        grade: BuildingGrade;
        bones: number;
        condition: number;
        newness: number;
        /** the year the building went up, and the year the city's average building of its use did */
        built: number;
        stockYear: number | null;
    };
}
/** A condition index (0-1) on the card's 0-100 scale: the score's own reading of it (0.20 reads 0, 0.97 reads 100). */
export declare function condScore100(idx: number): number;
export declare function scoreCard(rec: ParcelRecord, econ: Econ, use?: BuiltClass, condIdx?: number): ScoreCard;
/**
 * WHAT LOWERED NEWNESS (BUILDING_QUALITY_PLAN.md PR 10). Newness is this
 * building's age against the city's stock of its use (sim.ts
 * stampStockVintage, sf-weighted, city-wide), so what moves it down is the
 * newer buildings of the same use that open: here they are by name, newest
 * first, from the deliveries the engine records (s.built). `since` is a year.
 */
export declare function newerStock(s: GameState, parcels: ParcelTable, rec: {
    bbl?: string;
    class: string;
    yearBuilt: number;
}, since: number, limit?: number): {
    n: number;
    sf: number;
    latest: {
        bbl: string;
        address: string;
        year: number;
    }[];
};
export declare function scoreParts(rec: ParcelRecord, econ: Econ, use?: BuiltClass, condIdx?: number): ScoreParts;
/**
 * THE STREET'S STOCK BY SCORE, IN TEN-POINT BANDS — bookkeeping, not tiers:
 * a tenant and a building each carry their exact score, and every reader
 * below interpolates across bands, so a 74 and a 76 are the same market.
 * [M: ten-point bands of a 0-100 score.]
 */
export declare const N_BANDS = 10;
export declare const bandCenter: (b: number) => number;
/** The street's vacancy around a score (kernel over the bands); absent bands, the street's or the city's. */
export declare function scoreVacOf(econ: Econ, use: BuiltClass, score: number): number;
/** The market's swing on rent around a score, around the premium the building always carries; 1 absent bands. */
export declare function scoreRentMult(econ: Econ, use: BuiltClass, score: number): number;
/**
 * THE MARKET'S SWING ON RENT AT AN ADDRESS, net of the quality bands' (bands.ts,
 * 2026-12-05): kernel over the location bands with evidence; 1 absent any.
 * The quality bands are keyed on `overallScore`, which is mostly the address,
 * so on their own they took up whatever the location table mispriced, and a
 * building built better moved up a band and paid for it in its neighbours'
 * mispricing. The address's correction now lives here, and the quality
 * bands read what is left: the price of the building.
 */
export declare function locSwingOf(econ: Econ, use: BuiltClass, loc: number): number;
/** Both market swings on a building's rent: its address's and its quality's. */
export declare function swingOf(econ: Econ, rec: ParcelRecord, use: BuiltClass, score: number): number;
export declare function buildingGrade(score: number): BuildingGrade;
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
export declare const COND_WEAR_REF = 0.0038;
export declare const COND_DECAY: Record<BuiltClass, number>;
/**
 * ONE MONTH OF WEAR on a building — the class's decay, faster on old bones
 * (up to +50% at 110 years) and on cheap plant (specWearMult). The monthly
 * tick in leasing.ts subtracts this from condIdx, and the capital plan bill
 * scales with it, so the Operations panel can quote that bill per plan.
 */
export declare function condWear(rec: ParcelRecord, q: number): number;
/** The capital plan's monthly cheque: CAP_PLAN_RATE a year of `repl`, what
 *  the building would cost to build again (dev.ts replacementCost: the plant,
 *  not the land under it), times the plan's multiplier, scaled by how fast
 *  this building wears. */
export declare function capPlanBillMo(repl: number, wear: number, mult: number): number;
/** Where each grade begins. Condition is a READING of condIdx, not a state. */
export declare const COND_BANDS: [Condition, number][];
export type GradeKey = (typeof GRADE_KEYS)[number];
/** One spec for a building built part by part: the grades at their hard-cost shares. Five equal grades are that grade exactly. */
export declare function specOfGrades(g: BuildGrades): number;
/** What the bones were built to: the structure nothing short of a rebuild replaces. */
export declare function bonesSpec(rec: {
    buildSpec?: number;
    grades?: BuildGrades;
}): number;
/** What a part was built (or last replaced) to. */
export declare function partSpec(rec: {
    buildSpec?: number;
    grades?: BuildGrades;
}, k: PartId): number;
/** Five grades all at one spec. */
export declare function gradesAt(spec: number): BuildGrades;
/**
 * A PART'S SHARE OF THE MONTH'S WEAR at its own grade: the building's wear
 * (condWear, at the building's spec) times the part's share, rescaled from
 * the building's wear multiplier to the part's (specWearMult): a Value roof on
 * a Premium building goes sooner than the rest. One grade throughout: exactly
 * `wear × PART_WEAR[k]`.
 */
export declare function partWear(rec: {
    buildSpec?: number;
    grades?: BuildGrades;
}, k: PartId, wear: number): number;
export type PartId = (typeof PART_IDS)[number];
/**
 * HOW LONG EACH PART LASTS at standard specification, in years: roof 20-25,
 * curtain wall and masonry facade 30-50 (sealants 15-20), HVAC plant and
 * lifts 20-25, lobby and common-area finishes 10-15 (Fannie Mae / Freddie Mac
 * PCA estimated-useful-life tables; BOMA; ASTM E2018 practice) [S~]. Build
 * quality scales every life the way it scales wear (specWearMult).
 */
export declare const PART_LIFE_Y: Record<PartId, number>;
export declare const PART_WEAR: Record<PartId, number>;
/** A part's life in months on this building: its standard life over the build's wear multiplier (a Value roof goes sooner, a Trophy one later). */
export declare function partLifeM(k: PartId, spec?: number): number;
/**
 * WHERE A PART'S LIFE ENDS: the standard grade's floor (COND_BANDS
 * "standard", the same 0.52 a buyer's engineer prices deferred maintenance
 * down to, dev.ts CATCHUP_TO). Below it the part is past its useful life. [D]
 */
export declare const PART_END = 0.52;
/** What a part is when it is new on this building today: where the building opens, under the ceiling its age leaves (condCeiling). A job lands its part here. [D] */
export declare function partNew(rec: {
    yearBuilt: number;
    buildSpec?: number;
    grades?: BuildGrades;
}, month: number, k?: PartId): number;
/**
 * A PART'S EFFECTIVE AGE, in months: where its condition sits between new
 * (where this building opens) and the end of its life, read in years of that
 * life — the appraiser's "effective age", which is condition read as years
 * (The Appraisal of Real Estate, depreciation by the age-life method) [S~].
 * Read off the part's condition, so age and score can never disagree: a
 * neglected part is older than the calendar says, a well-kept one younger.
 */
export declare function partEffAgeM(rec: ParcelRecord, k: PartId, idx: number, month: number): number;
/** The month a part falls due: now, plus what is left of its life (now or earlier when it is past it). */
export declare function partDueM(rec: ParcelRecord, k: PartId, idx: number, month: number): number;
/**
 * ONE MONTH OF A PART'S WEAR UNDER MAINTAIN (BUILDING_QUALITY_PLAN.md §4.3):
 * its rated pace, new to the end of its life over its life (so its effective
 * age above runs one month a month), or the building's own wear share if that
 * is slower (a young building wears less than the tables). Defer is the full
 * share, `wear × PART_WEAR[k]`. No new number: lives and wear are both above.
 */
export declare function partMaintainedWear(rec: ParcelRecord, k: PartId, wear: number, month: number): number;
/**
 * A ROOF PAST ITS LIFE LEAKS (BUILDING_QUALITY_PLAN.md PR 7). Water through
 * the roof is what routine upkeep cannot keep up with: once the roof is past
 * its life, the three parts under it wear at the unmaintained rate however
 * the building is kept (the roof itself is still maintained). No new number:
 * the leak is the gap between the two rates this file already has. [D]
 */
export declare function roofLeaking(p: BuildingParts): boolean;
/** What a month of Maintain gives back to one part against the full wear: zero on Defer, and zero below a leaking roof. */
export declare function partUpkeepBack(rec: ParcelRecord, k: PartId, wear: number, month: number, leaking: boolean): number;
/**
 * ONE MONTH OF THE PARTS, as the monthly tick runs it (leasing.ts) and as the
 * capital plan's forecast runs it (capplan.ts): each part loses its share of
 * the month's wear; kept up, it gets back the difference to its rated pace,
 * unless the roof leaks. Clamped to [0.20, ceiling]. Mutates `p`.
 */
export declare function stepParts(rec: ParcelRecord, p: BuildingParts, wear: number, month: number, kept: boolean, ceil: number): void;
/** The building's month of wear under Maintain: the parts' maintained wear at their weights (for a book that carries one condition). */
export declare function maintainedWear(rec: ParcelRecord, wear: number, month: number): number;
/** Condition as the parts' weighted mean. Four equal parts are that number exactly, not its float re-sum. */
export declare function partsMean(p: BuildingParts): number;
/**
 * KEEP THE PARTS AND THE CONDITION NUMBER AS ONE. A holding without parts (an
 * old save, a new purchase, a delivery) gets all four at its condition. A
 * write to condIdx from elsewhere (a gut, a programme, a delivery) moves every
 * part by the same amount, inside [0.20, the building's ceiling]; then condIdx
 * is the parts' mean again. Returns the parts.
 */
export declare function syncParts(h: Pick<Holding, "condIdx" | "parts">, ceil: number, rec?: ParcelRecord, month?: number): BuildingParts;
export declare function condGrade(condIdx: number): Condition;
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
export declare function condCeiling(rec: {
    yearBuilt: number;
    buildSpec?: number;
    grades?: BuildGrades;
}, month?: number): number;
/**
 * What the bricks are worth on the day the deed moves: the age of the building,
 * adjusted by what the last owner did about it. `grade` is the seller's
 * stewardship as rivals.gradeOf reads it, so a corner bought out of a well-run
 * core fund arrives in better order than the same corner bought out of a
 * levered shop that deferred the roof. Nothing starts obsolete.
 */
export declare function initialCondIdx(rec: ParcelRecord, month?: number, grade?: Condition): number;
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
export declare const COND_CENTRE: Record<Condition, number>;
/** The rent multiplier at a condition index — the grade table, read continuously. */
export declare function condMultAt(idx: number): number;
/** The cap-rate spread for the state of the building, read continuously. */
export declare function qualSpreadAt(idx: number): number;
/**
 * The index a reader should price at: the holding's own where there is one,
 * else the age-derived index the grade would have been read from. A grade
 * with no index prices at that grade's centre, which is the table value —
 * so every reader that only knows the word gets exactly what it got before.
 */
export declare function condIdxOf(rec: ParcelRecord, month: number, condition?: Condition, h?: {
    condIdx?: number;
} | null): number;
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
export declare function leaveDeedCond(s: GameState, bbl: string): void;
export declare function streetCondIdx(s: {
    month: number;
    deedCond?: Record<string, {
        q: number;
        m: number;
    }>;
}, rec: ParcelRecord): number | null;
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
export declare function unrecordedCondIdx(rec: ParcelRecord, month: number): number;
/**
 * THE INDEX A STREET BUILDING IS PRICED AT, given the grade a caller holds:
 * the street's own (streetCondIdxAt) where the grade is the street's, else the
 * curve under that grade's notch (a disclosed or a firm's grade). A street
 * grade is now a reading of the index, so its notch must not be added again.
 */
export declare function condIdxForGrade(s: {
    month: number;
    deedCond?: Record<string, {
        q: number;
        m: number;
    }>;
}, rec: ParcelRecord, grade?: Condition): number;
/** A street deed's index: its work's (streetCondIdx), else its age's from the opening (unrecordedCondIdx). */
export declare function streetCondIdxAt(s: {
    month: number;
    deedCond?: Record<string, {
        q: number;
        m: number;
    }>;
}, rec: ParcelRecord): number;
/** The grade a street deed is in: its work's (streetCondIdx), else its age's. */
export declare function streetCondition(s: {
    month: number;
    deedCond?: Record<string, {
        q: number;
        m: number;
    }>;
}, rec: ParcelRecord): Condition;
/**
 * The grade of a building no work is on record for: the reading of its index
 * (unrecordedCondIdx) the month the record was read in — resolveRec stamps it
 * (`siteAt.m`); a raw record reads the opening's.
 */
export declare function initialCondition(rec: ParcelRecord): Condition;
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
export declare function locationRentMult(rec: ParcelRecord, econ?: Econ, use?: BuiltClass): number;
/** LOC_SPREAD under its own name (credit.ts exports a LOC_SPREAD too, and the bundle keeps neither) */
export declare const LOC_RENT_SPREAD: Record<BuiltClass, {
    exp: number;
    max: number;
    min: number;
}>;
export declare function marketRentPsfYr(rec: ParcelRecord, econ: Econ, condition: Condition, condIdx?: number): number;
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
export type LegMemo = {
    rec: ParcelRecord;
    es: Econ[];
    us: BuiltClass[];
    vs: number[];
} | null;
/** Open the leg memo on `rec`; returns the memo it replaces, for `legMemoClose`. */
export declare function legMemoOpen(rec: ParcelRecord): LegMemo;
export declare function legMemoClose(outer: LegMemo): void;
export declare function legMemoNow(): LegMemo;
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
export declare function apprRentPsfYr(rec: ParcelRecord, econ: Econ, condition: Condition, use: BuiltClass, condIdx?: number): number;
/** What one component of a building rents for, in its own market. */
export declare function useRentPsfYr(rec: ParcelRecord, econ: Econ, condition: Condition, use: BuiltClass, condIdx?: number): number;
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
export declare const COMP_RADIUS_M = 300;
export declare const M_PER_DEG_LAT = 111320;
/**
 * THE LOTS WITHIN A FEW STREETS OF A BLOCK, each with its distance weight
 * (1 on the block itself, falling to 0 at COMP_RADIUS_M): the same
 * neighbourhood the cornice datum reads. The variance board reads a site's
 * context from it (zoning.ts varianceFindings).
 */
export declare function nearbyLots(parcels: Record<string, ParcelRecord>, block: string): {
    bbl: string;
    w: number;
}[];
export declare function blockDatumFloors(s: GameState, parcels: Record<string, ParcelRecord>, block: string, memo?: Map<string, number>): number;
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
export declare function townMaturity(s: {
    month: number;
}): number;
/** Forget this state's skyline: a copy ticked in place reads the new month's (sim.ts freshMonthViews). */
export declare function forgetSkyline(s: GameState): void;
export declare function corniceDatum(s: GameState, parcels: Record<string, ParcelRecord>, block: string): number;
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
export declare function heightCapFloors(datum: number, maturity: number, econ: Econ, rec: {
    lotArea: number;
    farMaxComm?: number;
    farMaxRes?: number;
    lotFront?: number;
    lotDepth?: number;
}, use?: BuiltClass): number;
/** A map lens's value for every lot at once (value, land, zoning, vacancy): engine-rs actions/valuereads.rs lensValues. */
export declare function lensValues(s: GameState, lens: string): Record<string, number>;
export declare function resolveRec(parcels: Record<string, ParcelRecord>, s: GameState, bbl: string): ParcelRecord | null;
export declare function mergedTouched(): void;
/**
 * THE RECORD WITHOUT ITS STAMPS: what stands on the lot, its envelope and its
 * live demand, but not the cornice datum, the town's maturity or an anchor's
 * trade-area draw that resolveRec adds. For a reader that only asks WHAT the
 * lot is (its class, its floor area, its mix) on every lot every month — the
 * street's roll-call (streetRolls.ts) — and so must not pay for the trade-area
 * walk resolveRec runs on every big vacant lot. Same object resolveRec starts
 * from; nothing it returns differs in a field this reader is allowed to read.
 */
export declare function resolveRecBare(parcels: Record<string, ParcelRecord>, s: GameState, bbl: string): ParcelRecord | null;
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
export declare function assembledDemand(pieces: Array<Pick<ParcelRecord, "demandScore">>): number;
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
export declare function retailDemandOf(rec: {
    demandScore: number;
    retailDraw?: number;
}): number;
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
export declare const CELL_DEG = 0.003;
export declare function tradeAreaDemand(s: GameState, parcels: Record<string, ParcelRecord>, bbl: string, radiusM: number): number;
/**
 * The smallest lot an anchored centre fits on: a 30,000 sf neighbourhood
 * centre at its solved site plan (products.ts) needs about 100,000 sf. Only
 * vacant lots this big carry the trade-area reads, so the reader is never
 * asked of an ordinary town lot. [D: the products.ts site plan]
 */
export declare const ANCHORED_LOT_MIN_SF = 100000;
export declare const ANCHOR_RADII: number[];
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
export declare function faceGrossUp(econ: Econ, use: BuiltClass): number;
export declare function managedRentPsfYr(rec: ParcelRecord, econ: Econ, h: Holding, use?: BuiltClass): number;
/** The owner's ask on one use: its own where set (a mixed-use building priced by use), else the building's. */
export declare function stanceOf(h: Holding, use?: BuiltClass): number;
/** The owner's asking posture and the landmark premium, on top of the market (managedRentPsfYr, absorption.ts currentAskPsfYr). */
export declare function askPremium(h: Holding, use?: BuiltClass): number;
/** A stance as whole points of ask against the market (+3 = 3% over). */
export declare function askPctOfStance(stance: number | undefined): number;
/** Whole points of ask against the market, as a stance. */
export declare function askStanceOfPct(pct: number): number;
/**
 * WHERE THE FLATS' ROLL IS HEADED: their own market, your asking posture and
 * the landmark premium — the same number the flats' lease-up is scored
 * against (leasing.ts), net of the concession gross-up because a flat's roll
 * is what it collects. The roll walked toward the BUILDING's blended market
 * rent with no posture in it, so Push +8% on flats slowed the letting and
 * collected nothing more, and flats over shops re-let at the shop rent.
 */
export declare function flatsMarkPsf(rec: ParcelRecord, econ: Econ, h: Holding): number;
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
export declare function flatsAskPsf(rec: ParcelRecord, econ: Econ, h: Holding): number;
/** What the flats pay now: the roll in place (Holding.resRentPsf), at the mark until one is written. */
export declare function flatsRollPsf(rec: ParcelRecord, econ: Econ, h: Holding): number;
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
export declare const LEASE_UP_YEARS: (apt: boolean) => 1.6 | 3.2;
/**
 * The market's lease-up curve: the share of its stabilised occupancy a
 * building `ageYears` old is let at. Opens at a fifth let and climbs — the
 * shape of a real lease-up curve — to stabilised at LEASE_UP_YEARS. Exported
 * so a building with a real roll (tickLeasing's apartment walk) can be read
 * against the same curve the market reads every other new building on.
 */
export declare function leaseUpCurve(ageYears: number, apt: boolean): number;
/** Share of a use's rentable space let on a street building's own roll (streetRolls.ts), or undefined. */
export declare function streetLetShare(rec: ParcelRecord, econ: Econ, use: BuiltClass): number | undefined;
/**
 * `stabilised`: false — as is (a street building's own roll; else the model's read with the lease-up);
 * true — the occupancy it runs at once no longer new: its tier's vacancy today, its location kept, its
 * own roll and calendar out — what an appraiser capitalises before deducting the lease-up
 * (stabilisedIncome). There is no "natural" mode: no market publishes a vacancy norm.
 */
export declare function useOccupancy(rec: ParcelRecord, econ: Econ, use: BuiltClass, stabilised?: boolean): number;
export declare function occupancy(rec: ParcelRecord, econ: Econ): number;
/**
 * PHYSICAL OCCUPANCY OF A BUILDING YOU ACTUALLY OWN — commercial square feet
 * under lease plus residential square feet occupied, over the building.
 * `occupancy` above is the market's read on a building; this is the roll.
 *
 * It lived in the panel, which meant the number on screen and any number the
 * engine wanted to record were two implementations of one quantity. It is here
 * now, and the panel imports it.
 */
export declare function physicalOcc(rec: ParcelRecord, h: Holding): number;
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
export declare const OPEX_CONTROLLABLE: Record<BuiltClass, number>;
export declare const OPEX_FIXED: Record<BuiltClass, number>;
export declare const MGMT_FEE = 0.04;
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
export declare const APT_RESERVE = 0.03;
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
export declare const OPEX_MIX: Record<BuiltClass, {
    labour: number;
    energy: number;
    repairs: number;
}>;
/** The controllable stack's index for a class: its inputs, weighted. */
export declare function opexCtrlIdx(cls: BuiltClass, econ: Econ): number;
/** The fixed stack's index: the cost index (replacement cost insured) times the insurance market's rate. */
export declare function opexFixedIdx(econ: Econ): number;
/** Total operating cost per sf/yr before management fee and property tax. */
/**
 * WHAT NEW PLANT SAVES ON THE CONTROLLABLE BILL: 18%, at the plant's first day
 * (the systems programme's saving since it was written; energy and repair
 * savings from replacing HVAC and controls run 15-30% of those lines, DOE /
 * ENERGY STAR retrofit studies) [S~]. It is `plantSave` of that, a share that
 * fades as the mechanicals age to the end of their life (value.ts plantSave).
 */
export declare const PLANT_SAVING = 0.18;
/**
 * HOW MUCH OF THE NEW-PLANT SAVING A BUILDING STILL HAS (BUILDING_QUALITY_PLAN.md
 * PR 5): none unless you replaced the plant (the systems programme); then the
 * mechanicals' place between new (where the building opens) and the end of
 * their life (PART_END). It was a flat 0.82 forever: a 1990 chiller still
 * saving in 2050. [D]
 */
export declare function plantSave(rec: {
    buildSpec?: number;
    grades?: BuildGrades;
}, h: Pick<Holding, "programsDone" | "parts" | "condIdx">): number;
/** `save`: the share of PLANT_SAVING the building has (plantSave); `true` is all of it, `false` none. */
export declare function opexPsf(cls: BuiltClass, econ: Econ, save: boolean | number, service?: -1 | 0 | 1): number;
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
export declare const OPEX_LOC_ELASTICITY = 0.5;
export declare function locOpexMult(rec: ParcelRecord, econ: Econ | undefined, cls: BuiltClass): number;
/**
 * THE CLASS'S AVERAGE BILL, $/sf a year: the market operating bill for the
 * class and the tax on an average building of it (its value read as the NOI
 * at the class cap, tax left out of that NOI: a one-pass estimate) [D]. What
 * a triple-net tenant pays on top of its rent, and what a full-service rent
 * carries inside it.
 */
export declare function classExpensePsf(econ: Econ, k: BuiltClass, rent?: number): {
    opex: number;
    tax: number;
    total: number;
};
export declare function netEquivalentRent(econ: Econ, k: BuiltClass, rent?: number): number;
/** What the market pays gross, $/sf a year: a triple-net rent plus the class's average bill; a full-service or gross rent is already gross. */
export declare function grossRent(econ: Econ, k: BuiltClass, rent?: number): number;
/** The share of the property-tax bill this building's owner actually eats. */
export declare function taxBorneShare(rec: ParcelRecord): number;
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
export declare function recoveryOf(t: {
    recovery?: Recovery;
    net?: boolean;
}): Recovery;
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
export declare function recoverableService(service?: -1 | 0 | 1): -1 | 0 | 1;
export declare function recoveryFor(t: {
    sf: number;
    recovery?: Recovery;
    net?: boolean;
    baseStopPsf?: number;
}, opexNowPsf: number, taxNowPsf: number): {
    opex: number;
    tax: number;
};
/** The statutory rate on the taxable assessment (2.584%, 25.84 mills) — derived, not chosen [D]. */
export { MILL_RATE, TAX_RATE };
/**
 * IS THIS JANUARY A REVALUATION? Every REVAL_YEARS years from the town's
 * founding (which opens on a fresh roll). One schedule for the whole town:
 * the city's grand list (citygov.ts) and every deed on it (sim.ts) are
 * re-marked the same January, the player's and everyone else's.
 */
export declare const isRevaluation: (m: number) => boolean;
/**
 * The rate this year: the statutory one times what City Hall levies against
 * it (`taxMult`, set every month by citygov.ts from the rate the council
 * adopted — a budget, a mayor's platform, a control board's surcharge). One
 * where no government has been seated, so an old save reads as before.
 */
export declare const taxRate: (econ?: {
    taxMult?: number;
}) => number;
export declare const idleLandCarryRate: (econ?: {
    taxMult?: number;
}) => number;
export declare function interimUsePsfYr(rec: ParcelRecord, econ: Econ): number;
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
export declare function lotStatementYr(rec: ParcelRecord, econ: Econ, site?: boolean): {
    park: number;
    carry: number;
    noi: number;
};
/**
 * IS THIS LOT A BUILDING SITE THIS MONTH (2026-12-08)? Ground has broken on
 * it: the player's job (`developments`), or a firm's or a private builder's
 * (`cityJobs`, once its start month has come; a stalled frame is still a
 * site). A lot that is being dug cannot park cars, so its owner's statement
 * drops the car park's takings (lotStatementYr `site`). Before this a lot kept
 * its full car park income through the whole build, for the player and for a
 * firm alike. One rule for every owner.
 */
export declare function siteAtWork(s: Pick<GameState, "developments" | "cityJobs" | "month">, bbl: string): boolean;
/**
 * WHAT THE CAR PARK IS WORTH, $/sf of land: its net income capitalised the
 * way this engine capitalises any income — at the market's cap rate, with the
 * property tax the owner pays on the value solved in (V = NOI / (cap + t),
 * as `classValuePsf`), plus the liability policy (`idleLandCarryRate`). The
 * cap is the office market's: the car park is priced off the same commuters'
 * demand as the offices (interimUsePsfYr), so it carries the same risk.
 * The market's cap, like every residual (2026-11-28: the exit is the market cap).
 */
export declare function interimValuePsf(rec: ParcelRecord, econ: Econ): number;
/**
 * WHAT A FOOT OF EACH CLASS IS WORTH, citywide: NOI at the class's occupancy
 * today (or at `occ`) the way this engine computes NOI, capitalised at the class's cap
 * rate with the tax solve V = NOI / (cap + t(1 - recovery)). One copy, read by
 * the build brake (dev.ts cityValueToReplacement) and by the assessor's roll
 * (citygov.ts) — the city taxes the same value the market builds against.
 */
export declare function classValuePsf(e: Econ, k: BuiltClass, occ?: number): number;
/**
 * THE SHARE OF A HOLDING'S TAX BILL AN ABATEMENT STILL FORGIVES (421-a, ICAP —
 * citygov.ts): the abatement the job was started under, for its years from
 * delivery. Zero once it has run out, or for a building that never had one.
 */
export declare function abatedShare(h: {
    taxAbate?: {
        pct: number;
        untilM: number;
    };
}, econ?: {
    m?: number;
}): number;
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
export declare const RISK_PRICE = 0.4;
/** A ten-year memory, as `growthExp`: what a submarket has done over a cycle, not a season. */
export declare const LOC_MEMORY_M = 120;
/** A year of months: the horizon the volatility RISK_PRICE prices is measured over. [M] */
export declare const LOC_YEAR_M = 12;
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
export declare function locFill(n: number): number;
/** Each band's count of annual changes, for a record kept before `nb`: the class's count where the band has a variance, else none. */
export declare function locBandCounts(seen: {
    v: number[];
    na: number;
}): number[];
/**
 * HOW MANY MONTHS OF NEWS A BAND'S RECORD HOLDS, after `n` monthly entries
 * in an exponential memory: the memory's effective sample size,
 * (sum w)^2 / sum w^2 (Kish 1965) — n while it is young, 2M - 1 once it is
 * full. Each entry is a year's change taken every month, so neighbours
 * share eleven months of it: what that is worth in independent years
 * depends on what is read off it (locRiskTable).
 */
export declare function locMonths(n: number): number;
export declare function locRiskTable(e: Econ, k: BuiltClass): {
    prem: number[];
    g: number[];
} | null;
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
export declare function locRiskPremium(e: Econ, rec: ParcelRecord, k: BuiltClass, condIdx?: number): {
    prem: number;
    g: number;
};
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
export declare function contractRiskPrice(econ: Econ, k: BuiltClass): number;
/**
 * THE BUILDING'S RENT ROLL IF IT WERE ORDINARY, $/yr of face rent: its
 * commercial feet at the occupancy its tier stabilises at, at the face rent
 * its own read gives (the effective rent grossed up by the market's package,
 * space.ts packageOf) — the units a lease's `w` is in (rollTerms). Flats are
 * let on a year's lease and carry no term to speak of: none.
 */
export declare function ordinaryRollRent(rec: ParcelRecord, econ: Econ, condition: Condition, condIdx?: number): number;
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
export declare function contractPremiumValue(econ: Econ, k: BuiltClass, leases: readonly {
    w: number;
    yrs: number;
}[], ordRent: number, r: number): number;
/** contractPremiumValue at a given price of the market's risk `p` (contractRiskPrice), for a reader that carries it (plans.ts Stream). */
export declare function contractPremiumAt(k: BuiltClass, p: number, leases: readonly {
    w: number;
    yrs: number;
}[], ordRent: number, r: number): number;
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
export declare function capRateFor(rec: ParcelRecord, econ: Econ, condition: Condition, condIdx?: number): number;
export declare function appraise(bbl: string, value: number): {
    lo: number;
    mid: number;
    hi: number;
};
export declare function noiYr(rec: ParcelRecord, econ: Econ, condition: Condition, stabilised?: boolean, condIdx?: number, 
/** A forecast occupancy by use in place of the market read (a pro forma's: proforma.ts `developmentProForma`). */
occOf?: (use: BuiltClass) => number): number;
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
export declare function noiLines(rec: ParcelRecord, econ: Econ, condition: Condition, stabilised?: boolean, condIdx?: number, occOf?: (use: BuiltClass) => number): {
    rentable: number;
    gpr: number;
    vacancy: number;
    recovered: number;
    egi: number;
    opex: number;
    mgmt: number;
    noi: number;
};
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
export declare function devNoiTriple(rec: ParcelRecord, uw: Econ, econ: Econ, occOf: (use: BuiltClass) => number, lenderOcc: (use: BuiltClass) => number, 
/** The condition it opens in (openingCondIdx): see proforma.ts THE BUILDING AS IT OPENS. */
condIdx?: number): {
    uw: number;
    bank: number;
    spec: number;
    lines: ReturnType<typeof noiLines>;
};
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
export declare function noiAfterTaxYr(rec: ParcelRecord, econ: Econ, condition: Condition, price: number): number;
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
export declare function proFormaNOIYr(rec: ParcelRecord, econ: Econ, condition: Condition, price: number): number;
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
/**
 * A PROPERTY'S APPRAISAL AS EVERY PAGE SHOWS IT (engine-rs month/cityappr.rs): the city's of last January, kept until the
 * next, or your own deed's (`cost`: at what you paid, until its first January). `m` is the month it was struck, `land` its
 * land a foot of lot, appraised by the city in `landM`; `use` and `usable` (feet of building a foot of lot) are what a vacant lot was priced on. marketAppraisal is a lender's, today.
 */
export declare function cityAppraisal(s: GameState, bbl: string): { v: number; land: number; m: number; landM: number; cost: boolean; use?: string; usable?: number };
export declare function marketAppraisal(s: GameState, rec: ParcelRecord, bbl: string, grade: Condition | undefined, parcels: Record<string, ParcelRecord>): number;
/** The appraisal before the market check (marketAdj): what the comps and the building's income say. */
export declare function rawMarketAppraisal(s: GameState, rec: ParcelRecord, bbl: string, grade: Condition | undefined, parcels: Record<string, ParcelRecord>): number;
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
export declare function marketAdj(s: Pick<GameState, "apprCheck" | "month" | "apprLag">, rec: Pick<ParcelRecord, "class" | "bldgArea">): number;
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
export declare const APPR_ALPHA_Q = 0.4;
export declare function tickApprLag(s: GameState): void;
/** Record one closed sale's evidence: what was paid over the raw appraisal (marketed, voluntary sales only: propmarket.ts printTrade). */
export declare function noteApprCheck(s: GameState, rec: ParcelRecord, paid: number, raw: number): void;
/** The disclosure on a building the player could buy today, or null. */
export declare function disclosureFor(s: GameState, bbl: string): Disclosure | null;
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
export declare function asIfOwned(s: GameState, bbl: string, price: number, d: Disclosure, rec?: ParcelRecord): Holding;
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
export declare function worthTheCall(s: GameState, parcels: Record<string, ParcelRecord>, rec: ParcelRecord, bbl: string, ask: number, value: number): boolean;
export declare function asOutsider<T>(fn: () => T): T;
/** Your deed, read by a firm, before you have disclosed it. */
export declare function hiddenFromStreet(s: Pick<GameState, "holdings">, bbl: string): boolean;
export declare function inPlace(rec: ParcelRecord, s: GameState, bbl: string, price: number, 
/** the roll its owner holds (leasing.ts ownerDisclosure): an owner reads its own paper, listed or not */
ownPaper?: Disclosure | null): {
    noi: number;
    occ: number;
    disclosed: boolean;
    h: Holding | null;
};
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
export declare function contractNoiYr(rec: ParcelRecord, econ: Econ, h: Holding, month: number): number;
/** The canonical deed NOI on the contract basis — ground coupon on a leased fee, contract rent on a building. */
export declare function ownedContractNoiYr(s: GameState, parcels: Record<string, ParcelRecord>, h: Holding): number;
/** The gross property-tax bill, before anyone reimburses anything. */
export declare function grossTaxYr(rec: ParcelRecord, h: Holding, econ?: {
    taxMult?: number;
    m?: number;
}): number;
/**
 * The landlord's net share of the tax bill after recoveries. NNN tenants pay
 * their pro-rata share in full; base-year tenants pay only the growth above
 * their stop; gross tenants and vacant space are the owner's problem.
 */
export declare function propertyTaxYr(rec: ParcelRecord, h: Holding, econ?: Econ): number;
export declare function holdingNOIYr(rec: ParcelRecord, econ: Econ, h: Holding, currentQ: number): number;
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
export declare function heldOccupancy(rec: ParcelRecord, econ: Econ, h: Holding): number;
/** A month shows cash rents. "contract" shows the in-place roll before abatements, or the actual carry during a gut. */
export declare function operatingStatement(rec: ParcelRecord, econ: Econ, h: Holding, month: number | "contract"): {
    baseRent: number;
    freeRent: number;
    recoveredOpex: number;
    recoveredTax: number;
    egi: number;
    opex: number;
    mgmt: number;
    reserve: number;
    tax: number;
    noi: number;
    groundRent: number;
    leasedSf: number;
    vacantSf: number;
    leakage: number;
    opexPsf: number;
    taxPsf: number;
};
/** The street's value of a parcel: the site whole (excess land is the owner's option to split, holdingValue). */
export declare function assetValue(rec: ParcelRecord, econ: Econ, condition: Condition, condIdx?: number): number;
/**
 * WHAT THE BUILDING IS WORTH AS A BUILDING — its income capitalised, with no
 * floor at the land under it. `assetValue` is this or the dirt, whichever is
 * more, which is the right price for a buyer; it is the wrong cost for a
 * redevelopment, because the dirt's residual IS the redevelopment.
 */
export declare function incomeValueAsIs(rec: ParcelRecord, econ: Econ, condition: Condition, condIdx?: number): number;
/**
 * Appraisal-facing value — adds the hedonic location premium on the land
 * component only. Sim paths (acquisition, development, order book) use
 * `assetValue`; panels and vs-appraisal readouts use this.
 */
export declare function appraisalAssetValue(rec: ParcelRecord, econ: Econ, condition: Condition): number;
/** Panel/appraisal readout — location premium on the land slice, sim unchanged. */
export declare function displayValue(rec: ParcelRecord, econ: Econ, simValue: number): number;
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
export declare function industryConcentration(h: Holding, econ?: Econ): {
    share: number;
    sector: Sector | null;
    stressed: number;
};
/** The largest tenant's share of the rent roll. */
export declare function concentration(h: Holding): number;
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
export declare function remainingAbatement(h: Holding, month: number): number;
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
export declare const GAP_CLOSE_YR = 0.25;
/** Years of an income gap a buyer pays for: the gap decaying at `kappa` a year, discounted at `r` (a geometric sum). */
export declare function gapDuration(r: number, kappa?: number): number;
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
export interface RollTerms {
    leases: {
        w: number;
        yrs: number;
    }[];
    flatGap: number;
    flatK: number;
}
export declare function rollTerms(rec: ParcelRecord, econ: Econ, h: Holding, month: number): RollTerms;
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
export declare function rollDurations(t: RollTerms, r: number): {
    flats: number;
    leases: number | null;
};
/**
 * The owner's NOI on `gapSf` more feet let at market — the same line items
 * holdingNOIYr runs the real roll through, on a lease of the class's typical
 * recovery. After tax, like holdingNOIYr, because it is added to it.
 */
export declare function leaseUpGapNoiYr(rec: ParcelRecord, econ: Econ, h: Holding, gapSf: number): number;
/**
 * THE COMMISSION TO LET `gapSf` OF EMPTY SPACE IN THIS BUILDING, $, once
 * (proforma.ts letCommissionPsf, the developer's own reserve): on the rent the
 * gap is valued at (leaseUpGapNoiYr's — the building's own read on its class).
 * Whoever owns the empty feet pays it when they let, so every reader of an
 * empty building deducts it: the street's bidders (propmarket.ts dealView
 * `fill`), the firms' plans (plans.ts streamOf) and the appraiser
 * (termAndReversionParts, leaseUpMarkAt).
 */
export declare function letGapCommission(rec: ParcelRecord, econ: Econ, h: Pick<Holding, "condition" | "condIdx">, gapSf: number): number;
/**
 * The occupancy this building runs at once it is no longer the new one, on
 * this corner, in this market — `occupancy` without the calendar. It is the
 * level a lease-up is heading for, and the level at which it has arrived.
 */
export declare function stabilisedOccupancy(rec: ParcelRecord, econ: Econ): number;
/**
 * How much of the as-is lease-up premium an appraiser still gives a building
 * `sinceM` months after it opened: all of it for the market's lease-up span
 * (LEASE_UP_YEARS), fading linearly to none at twice that. SHAPE PARAMETER,
 * not calibrated: the outer bound is a judgement that a building still far
 * short of stabilised after twice the time the market takes to fill one is
 * telling you something about itself, and the linear fade exists only so that
 * judgement does not arrive as a one-month step in the mark.
 */
export declare function leaseUpWeight(rec: ParcelRecord, sinceM: number): number;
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
export declare function leaseUpMarkAt(rec: ParcelRecord, econ: Econ, condition: Condition, sinceM: number, letShare: number, capNoRoll: number, 
/** This building's ordinary mark with the gap let at market. Defaults to the
 *  as-if-stabilised value below, which is exactly that for a record with no
 *  rent roll of its own. */
filled?: number, 
/** the exact condition, so a thousandth of it is a thousandth of value */
condIdx?: number, 
/** The income given up while it lets, when the caller has the owner's statement and the market's clock (`leaseUpMark`). */
forgoneIn?: number): number | null;
/**
 * The lot under a ground lease, stripped of the lessee's improvement so land
 * value is the dirt — not an empty building's failed NOI.
 */
export declare function bareLandRec(parcels: Record<string, ParcelRecord>, s: GameState, bbl: string): ParcelRecord | null;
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
export declare function groundYieldPct(econ: Econ): number;
/**
 * A CPI GROUND LEASE'S ANNUAL STEP: expected inflation inside the 2% floor and
 * 4% cap the contract carries (the terms the desk quotes, "Annual CPI (2%
 * floor, 4% cap)"). One reading for the step the rent takes (stepGroundRent)
 * and the step the leased fee is valued on (groundLeasePv).
 */
export declare function cpiGroundStep(econ: Econ): number;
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
export declare function groundRentRate(econ: Econ, stepFrac: number, stepEveryYrs: number, horizonYrs: number): number;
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
export declare function groundLeasePv(t: GroundTerms, land: number, econ: Econ): number;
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
export declare function neutralGroundRent(land: number, econ: Econ, termsFor: (rentYr: number) => GroundTerms, guess: number): number;
/** A city / player ground lease's terms, as `groundLeasePv` reads them. */
export declare function groundLeaseTerms(gl: import("./types").GroundLease, econ: Econ, month: number, improvementSf?: number): GroundTerms;
/** The sale-leaseback's own ground lease (Holding.groundRentOut), as `groundLeasePv` reads it. */
export declare function leaseholdTerms(g: NonNullable<Holding["groundRentOut"]>, month: number, improvementSf?: number): GroundTerms;
/**
 * WHAT THE GROUND RENT UNDER A LEASEHOLD IS WORTH — to the fee owner, and so
 * what comes off the building's value and what buying the fee back costs. The
 * leased fee (groundLeasePv) on the land as if vacant, so selling the dirt is
 * value-neutral before costs (the opening rent is solved for it,
 * groundRentRate) and from then the liability carries the land: the lessee is
 * short the dirt until the next reset hands its growth to the fee owner.
 */
export declare function leaseholdGroundPv(h: Holding, econ: Econ, land: number, month: number, improvementSf?: number): number;
/** The leased fee of a city / player ground lease — `groundLeasePv` on the bare lot. */
export declare function leasedFeeValue(gl: import("./types").GroundLease, bare: ParcelRecord, econ: Econ, month: number, improvementSf?: number): number;
/**
 * ONE VALUE FOR A DEED THE PLAYER OWNS.
 *
 * A ground-leased parcel is the leased fee (coupon + reversion), not bare dirt
 * and not the lessee's building. Every balance sheet, lender and player-facing
 * panel should call this when GameState is available.
 */
export declare function ownedHoldingValue(s: GameState, parcels: Record<string, ParcelRecord>, h: Holding): number;
/** January's appraisal of each of your buildings as it would be struck today (`to`), beside what it is carried at, for those it would change. */
export declare function nextAppraisals(s: GameState, parcels: Record<string, ParcelRecord>): {
    bbl: string;
    from: number;
    to: number;
    why: import("./types").ApprMove | null;
}[];
/**
 * THE FEE OWNER IS NOT THE LANDLORD.
 *
 * Once a ground lease is live the improvement — LOIs, renewals, capital plan,
 * demolish, renovation, staff load — belongs to the lessee. `resolveRec` still
 * overlays `s.built` so the parcel reads as a building (correct for appraisal
 * of the bones / neighbour competition); every landlord path has to ask this
 * before treating the holding like one you operate.
 */
export declare function isLeasedFee(h: Holding | null | undefined): boolean;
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
export declare function ownedHoldingNoiYr(s: GameState, parcels: Record<string, ParcelRecord>, h: Holding): number;
/** Same canonical deed NOI when the caller already resolved the parcel. */
export declare function ownedHoldingNoiYrFromRec(s: GameState, rec: ParcelRecord, h: Holding): number;
/** Monthly deed NOI — ground coupon or building NOI, never vacant-dirt zero on a leased fee. */
export declare function ownedMonthlyNoi(s: GameState, parcels: Record<string, ParcelRecord>, h: Holding): number;
/**
 * Vacant dirt with no income — the only collateral First Harbor's land loan
 * is for. A leased fee with a coupon is not vacant dirt, even when the
 * resolved class is still "land" before the lessee tops out.
 */
export declare function isVacantLandLoanCollateral(s: GameState, h: Holding, rec: ParcelRecord): boolean;
/** Same canonical deed value when the caller already resolved the parcel. */
export declare function ownedHoldingValueFromRec(s: GameState, rec: ParcelRecord, h: Holding, parcels: Record<string, ParcelRecord>): number;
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
export declare function restrikeAppraisal(s: GameState, parcels: Record<string, ParcelRecord>, bbl: string): void;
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
export declare function loanAppraisal(s: GameState, rec: ParcelRecord, h: Holding, parcels: Record<string, ParcelRecord>): number;
/** The deed's value on today's market (what January's appraisal strikes). */
export declare function liveHoldingValue(s: GameState, rec: ParcelRecord, h: Holding, parcels: Record<string, ParcelRecord>): number;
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
export declare function assessedValue(s: Pick<GameState, "econ" | "apprCheck" | "month" | "apprLag">, rec: ParcelRecord, cond?: Condition, condIdx?: number): number;
export declare function annualAppraisals(s: GameState, parcels: Record<string, ParcelRecord>): void;
/**
 * The deed's mark with its terms: the building's own (HoldingValueParts;
 * null for a leased fee, a job in the ground or a plat going in, each carried
 * on a basis of its own), what tenants who served notice take off it, and the
 * re-letting reserve on leases about to roll. `value` is ownedHoldingValue.
 */
export interface OwnedValueParts {
    value: number;
    parts: HoldingValueParts | null;
    leavingAdj: number;
    rollAdj: number;
}
export declare function ownedValueParts(s: GameState, rec: ParcelRecord, h: Holding, parcels: Record<string, ParcelRecord>): OwnedValueParts;
export declare function registerRolloverReader(fn: (s: GameState, rec: ParcelRecord, h: Holding, parcels: Record<string, ParcelRecord>) => number): void;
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
 *   firstLeaseUp · unlet · freeRent · landFloor · taxAbatement ·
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
export type BridgeKey = "anchor" | "stabilised" | "buildingCap" | "flatsRoll" | "leaseRoll" | "vacancy" | "firstLeaseUp" | "unlet" | "freeRent" | "landFloor" | "taxAbatement" | "works" | "catchUp" | "noResidual" | "runOff" | "groundRent" | "leaving" | "rollover" | "sales" | "other";
export interface ValueBridge {
    steps: {
        key: BridgeKey;
        v: number;
    }[];
    /** the engine's mark (ownedHoldingValue, or marketAppraisal for a building you do not own) */
    mark: number;
    /** what the steps sum to: the centre of the appraisal band the screen shows */
    total: number;
    band: {
        lo: number;
        mid: number;
        hi: number;
    };
    parts: HoldingValueParts;
    /** the facts the lines quote */
    info: {
        cls: string;
        occ: number;
        stabOcc: number;
        walt: number;
        /** live commercial leases: with none, the roll's gap rides the market's clock (no lease to hold it) */
        leases: number;
        /** the stabilised NOI after tax the building's cap is struck on (cap × stab) */
        stabNoi: number;
        /** the flats' roll against their market (a share), and the months the roll takes to turn; null without flats */
        flatsVsMkt: number | null;
        flatsMonths: number | null;
        /** the deferred maintenance today, whether or not the mark takes it off */
        repairs: number;
    };
}
/** The bridge for a deed you own, to its mark (ownedHoldingValue). Null for dirt, a leased fee, a job in the ground or a plat. */
export declare function valueBridge(s: GameState, rec: ParcelRecord, h: Holding, parcels: Record<string, ParcelRecord>): ValueBridge | null;
/**
 * The bridge for any building, to the appraisal every desk quotes
 * (marketAppraisal): yours through valueBridge, a disclosed one on the same
 * vessel marketAppraisal marks. Null where the appraisal is the class model
 * (nothing disclosed, so no roll to bridge) or not a building.
 */
export declare function marketValueBridge(s: GameState, rec: ParcelRecord, bbl: string, grade: Condition | undefined, parcels: Record<string, ParcelRecord>): ValueBridge | null;
/**
 * ONE VALUE FOR ONE BUILDING, WHOEVER OWNS IT (2026-11-17). Your deeds used
 * to add the land a building does not need, priced as a lot of its own
 * (excessLand), because only you could split it off — a value no buyer on the
 * street paid, so a book sold whole came in under its marks. Lot splitting is
 * gone (owner, 2026-11-17), and with it the only way to realise that land.
 */
export declare function holdingValue(rec: ParcelRecord, econ: Econ, h: Holding, month?: number): number;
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
    capIdx: number;
    cap: number;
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
     * vacCost is the rent the empty space gives up while it lets, and its
     * commission; signed is what the leases add over an ordinary roll.
     */
    gapF: number;
    gapC: number;
    vacN: number;
    Df: number;
    Dc: number;
    Dm: number;
    vacCost: number;
    signed: number;
    /** stabilised plus term and reversion */
    blended: number;
    /** after the first lease-up's as-is mark, and after what buyers ask for filling its empty space (econ.unletCut) */
    firstUp: number;
    marked: number;
    /** free rent still owed, the land floor, the abatement's PV, the ground rent's PV (a leasehold) */
    abate: number;
    floor: number;
    tAbPv: number;
    groundPv: number;
    /** the overdue repairs the mark takes off, when the building is valued with all of them done */
    catchUp: number;
    /** the rest of the bill for the parts the mark has replaced because that pays, already off `marked` */
    works: number;
    runOff: number;
    /** the deferred maintenance today, whether or not the mark takes it off */
    repairs: number;
}
/** What an abatement still saves the owner a year, and its present value at the building's all-in yield. */
export declare function taxAbatementTerms(rec: ParcelRecord, econ: Econ, h: Holding, month: number): {
    saveYr: number;
    pv: number;
} | null;
export declare function monthlyNOI(rec: ParcelRecord, econ: Econ, h: Holding, currentQ: number): number;
export declare function renovationCost(rec: ParcelRecord, econ: Econ): number;
export declare function renovationFunding(rec: ParcelRecord, s: GameState): {
    work: number; buyout: number; refunds: number; total: number;
    /** the months it stands empty */
    months: number;
    /** the market's rent a year at an ordinary occupancy, today and once done */
    rentNow: number; rent: number;
    /** its appraisal left as it stands, with no works counted */
    now: number;
    /** what is left when the bill is paid, against leaving it as it stands (engine-rs month/renovation.rs) */
    left: number;
} | null;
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
export declare function collateralAsIs(rec: ParcelRecord, econ: Econ, occ: number): number;
/**
 * One walk of the book: net worth AND gross asset value.
 *
 * The month tick used to call `holdingValue` once for overhead (GAV) and again
 * inside `netWorth` — two full appraisals of every deed, every month. Year
 * advance pays that twelve times.
 */
/** A job in the ground at money sunk less its loan — the carry portfolioMark gives it. */
export declare function cipEquity(s: GameState, bbl: string): number;
export declare function portfolioMark(s: GameState, parcels: Record<string, ParcelRecord>): {
    nw: number;
    gav: number;
};
export declare function netWorth(s: GameState, parcels: Record<string, ParcelRecord>): number;
