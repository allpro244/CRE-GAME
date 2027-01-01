import { BTS_TERM_MIN_Y, BTS_TERM_MAX_Y, MINI_PERM_IO_M, MINI_PERM_TERM_M, PROGRAMS } from "@/shared/dev";
export { BTS_TERM_MIN_Y, BTS_TERM_MAX_Y, MINI_PERM_IO_M, MINI_PERM_TERM_M, PROGRAMS };
import { resolveRec, type PartId, zoneUseBar } from "./value";
import type { ParcelTable, ParcelRecord, BuildGrades } from "@/data/types";
import type { BtsCommitment, Builder, BuildingDesign, BuildingParts, BuiltClass, Contract, Holding, DevUse, Econ, GameState, Rival, UseMix } from "./types";
import { type RngChannel } from "./market";
import { type ProductKey, type ProductSite } from "./products";
export { zoneUseBar };
export { blockDatumFloors, heightCapFloors, townMaturity, type DatumMemo } from "./value";
export { physicalMaxFloors, plateEfficiency } from "./value";
import { type CapitalSource } from "./firmMind";
import { type Upkeep } from "./propmarket";
/**
 * Hard cost per square foot, before the height premium and the contract.
 *
 * These must be read against RENT_BASE, because the ratio between them decides
 * whether a class is buildable at all — and it was wildly out. Retail cost 3.4
 * times its annual rent to build and penciled on literally every site in the
 * city; industrial cost 10.3 times its rent and penciled on none. Real
 * construction runs roughly seven times stabilised rent across the board, and
 * the differences between classes should come from cap rates and location, not
 * from one class being free to build.
 */
/**
 * Calibrated against NET stabilised rent, not gross.
 *
 * The old table was set at roughly seven times each class's headline rent,
 * which sounds disciplined and is not: the classes do not carry remotely the
 * same expense load, and they do not recover it the same way. Triple-net
 * retail keeps almost every dollar it bills; an apartment building keeps
 * fifty-five cents on the dollar after payroll, turns and utilities. Pricing
 * both at seven times the number on the sign made retail free money to build
 * — a sixteen per cent yield on cost against a six per cent exit — while
 * apartments barely cleared.
 *
 * These are solved instead: the cost at which a NEW building on a MEDIAN site
 * yields about 150bp over its own exit cap, after operating cost, after what
 * a typical lease bills back, and after the property tax the owner carries.
 * A better corner still beats the hurdle comfortably; a poor one does not
 * pencil, which is why most land in a real city stays empty.
 */
export { HARD_COST_PSF, SOFT_COST, CONTINGENCY } from "./value";
export { MIXED_STACK, normalizeMix, devMix, dominantOf, CONTRACT_PREMIUM, reserveFor, specCostMult, farMaxFor, maxRetailShare, withStreetRetail, capRetail, maxFloorsFor, MAX_COVERAGE, MIN_COVERAGE, maxCoverageFor, zoningEnvelope, wreckCost, } from "./proforma";
export type { ConstructionQuote } from "./proforma";
import type { ConstructionQuote, LtcSizedBy } from "./proforma";
/**
 * THE PLATE THE CITY DRAWS — the site coverage an autonomous start (the
 * anonymous city, a named rival, a teardown) and the order book's pencil
 * sampler put a new building of this programme on. It is the use's own
 * coverage limit (`MAX_COVERAGE`, proforma.ts), which is exactly the plate the
 * land residual prices the dirt at (`residualFloorChoices`, value.ts).
 *
 * It was a flat 0.62 for every use, while the residual struck land at 0.70 for
 * flats, 0.80 for offices and 0.85 for shops and sheds. So every autonomous
 * scheme paid for dirt priced on a building a fifth to a third bigger than the
 * one it drew, and the pencil that gates the order book could not find a
 * clearing site even on lots where that use IS the highest and best use and
 * its own residual scheme plans at 1.00 by construction. Measured (seeds 9001,
 * 9005, 9006, years 18-21, every vacant lot): at 0.62, 0 of 54 / 0 of 22
 * office-HBU lots cleared, 0 of 116 industrial, 0 of 5 retail, 1-4 of 94
 * flats; at the use's plate, 7/54 and 11/22 office, 54/116 industrial, 5/5
 * retail, 7-24 flats. `sitePencil` read zero for office, retail and industrial
 * in every annual sample on all six orderbook seeds, so `startOwed` never
 * formed for them and those markets sat welded to their frictional vacancy
 * for decades with a structural shortage and rising rents. One quantity —
 * what gets built on this lot — now has one answer. The player's desk is
 * untouched: it chooses its own footprint up to the same limit.
 */
/**
 * Whether a design's shape is priced (BuildingDesign.formRetained / formSkin):
 * a form, or the player's own steps on a landmark (a landmark alone is priced
 * as the block; its steps are measured against it, RealCity.stackOn).
 */
export declare function designShaped(d: BuildingDesign): boolean;
export declare function cityCoverage(use: DevUse): number;
/**
 * WHICH DESK WROTE THE PAPER, for a job the player did not underwrite.
 *
 * Rival and city jobs never named a lender, which was fine while nothing ever
 * asked — and stopped being fine the moment a bank failure had to know whose
 * borrowers had just lost their funding. A developer on this street borrows
 * from one of the same three desks the player does, and they go where the
 * money is: a desk with no appetite is not writing the loan.
 *
 * THE DRAW IS PRIVATE, keyed off the site. The shared PRNG drives every other
 * outcome in the world, so one extra call to it from every groundbreaking
 * would have re-rolled fifty years of history for a change that is supposed to
 * be additive. Same technique, and the same reason, as genRentRoll.
 */
export declare function openConstructionDesks(s: GameState): {
    name: string;
    cap: number;
    appetite: number;
}[];
export declare function pickConstructionDesk(s: GameState, key: string): string | undefined;
/**
 * SQUARE FEET UNDER CONSTRUCTION PER DEVELOPMENT ESTABLISHMENT (step 7 PR
 * 7.18, design D14) [D from S~]: units of 5+ unit housing under construction
 * (Census New Residential Construction, FRED UNDCON5USA, mean 2000-2024,
 * about 470 thousand units) over establishments in CBP NAICS 236116, new
 * multifamily housing construction (about 4,500 a year over the same years)
 * — about 105 units each [S~] — times the gross floor area of a new unit in a
 * 5+ building: the Census Characteristics of New Housing median finished
 * area of new multifamily units, about 1,100 sf, grossed up for corridors,
 * lobbies and walls to about 1,300 sf [S~ the median; the gross-up is the
 * net-to-gross of a double-loaded corridor building, about 0.85]. Square
 * feet, not projects of a typical size.
 */
export declare const UNITS_UC_PER_ESTAB = 105;
export declare const GROSS_SF_PER_NEW_UNIT = 1300;
export declare const SF_UC_PER_ESTAB: number;
/**
 * THE TOWN'S BUILDERS ON THE DAY IT OPENS (7.18) [D]: the floor area its
 * pipeline carries at the reference share of each class (market.ts
 * refPipeShare's terms: stock x COMPLETION_SHARE x the middle of BUILD_MONTHS
 * over twelve) over the square feet one establishment has under
 * construction, rounded up; at least one. After the opening, how many
 * builders there are is entry on openings and exit on no work (7.17).
 */
export declare function openingBuilders(e: Econ): number;
export declare function builderById(s: GameState, id: string | undefined): Builder | undefined;
/**
 * A BUILDER'S RECORD, FROM ITS KIND OF MONEY (step 7 PR 7.17): what was a
 * draw from a population of shops (drawDeveloper) is now its row. Since
 * 7.22 nothing reads these fields to decide: the record marks the firm as a
 * builder, and its mind (firmHurdle, devScheme) carries its margin, beliefs
 * and leverage. The values are the neutral ones (bar 1, outlook 1, momentum
 * 0, the row's typical leverage [S~ capitalRow]) so an old reader sees no tilt.
 */
export declare function builderProfOf(row: CapitalSource): Builder["prof"];
/**
 * THE PUBLIC OPENINGS (step 7 PR 7.17, design D14 b): a land or teardown
 * listing withdrawn unsold last month (sim.ts refreshListings, s.withdrawn)
 * whose scheme, priced by a merchant builder of no record (the Unknown band),
 * clears its last ask on terms a construction desk would lend on. It keeps
 * entry alive when the roster is empty. It replaced the "nobody" look.
 */
export declare function publicOpenings(s: GameState, parcels: ParcelTable): void;
/**
 * THE ROSTER, ONCE A MONTH (`tickBuilderFirms`). A save from before the
 * town's builders were firms (GameState.builderFirms off) still carries the
 * old register: each living register builder becomes a firm on the street
 * with its free money (step 7 PR 7.13), its unstarted plans become the
 * firm's, and the register keeps only what its jobs in flight still owe
 * (settleBuilder), so those settle as they always did.
 */
export declare function tickBuilders(s: GameState, parcels: ParcelTable): void;
export declare function constructionQuotes(s: GameState, mix: UseMix, costTotal: number): ConstructionQuote[];
export interface DevPlan {
    use: DevUse;
    mix: UseMix;
    floors: number;
    coverage: number;
    contract: Contract;
    sf: number;
    /** Rentable feet of the shell (proforma's `rentable`) — what a tenant signs for; `sf` is gross. */
    rentable: number;
    far: number;
    farMax: number;
    hardCost: number;
    /**
     * THE TENDER THE HARD COST IS STRUCK ON (contractors.ts tenderQuote): the
     * contractor that would win this job today and its markup over direct
     * cost. The job that breaks ground on this plan signs with that contractor
     * at that markup (signContract), so the budget and the contract are one
     * number. Absent only before the town's contractors have a book.
     */
    bid?: {
        gc: number;
        name: string;
        markup: number;
    };
    softCost: number;
    contingency: number;
    demo: number;
    landBasis: number;
    /** Holding the dirt at the land rate while the building goes up — in the basis, not the budget. */
    landCarry: number;
    basisTotal: number;
    /** Income not earned while it lets (proforma.ts leaseUpForgone): with `basisTotal`, the denominator of yield on cost. */
    leaseUpForgone?: number;
    /** For a pro forma on the player's own market view (yourStudy.ts): proforma.ts useLines, marketShare, leaseUpCovered. */
    useLines?: import("./proforma").ProForma["useLines"];
    marketShare?: number;
    leaseUpCovered?: number;
    /** The lease-up clock's e-folding months (proforma `leaseUpTauM`); a large building is about 95% let at three of them. */
    leaseUpTauM?: number;
    /** The building as whole spaces (engine month/devplan.rs let_by): how many, the clock's months to 95% let, and the middle half, each a multiple of `leaseUpTauM`. */
    letBy?: { spaces: number; mean: number; lo: number; hi: number };
    leaseUp: number;
    costTotal: number;
    ltc: number;
    ltcMax: number;
    /** Which of the desk's tests set `ltcMax` (proforma.ts LtcSizedBy) — what the build desk tells the borrower. */
    ltcSizedBy?: LtcSizedBy;
    commitment: number;
    interestReserve: number;
    ratePct: number;
    /** The lender's price over the ten-year once the building opens (engine month/devdesk.rs construction_spreads). */
    openSpread: number;
    lender: string;
    points: number;
    pointsCost: number;
    equity: number;
    equityAtClose: number;
    months: number;
    yieldOnCost: number;
    yieldOnCostExLand: number;
    exitCap: number;
    /** Exit yield grossed up by the same developer margin the land residual uses. */
    requiredYield: number;
    /** YoC / requiredYield. Below 1 destroys value; above 1 clears the hurdle. */
    hurdleRatio: number;
    /** Stabilised NOI, $/yr — the numerator of yield on cost. */
    stabNoi: number;
    /** The stabilised income stack line by line (proforma noiLines), for the desk's pro forma; absent on a conversion. */
    noiLines?: {
        rentable: number;
        gpr: number;
        vacancy: number;
        recovered: number;
        egi: number;
        opex: number;
        mgmt: number;
        noi: number;
    };
    /** The tax-loaded exit yield the mark uses (the hurdle's own), %. Value on completion = stabNoi ÷ this. */
    exitYield: number;
    /**
     * THE EXIT YIELD'S TWO PARTS (proforma.ts developmentProForma), so a screen
     * can say what it is made of: `exitYield == marketCap + taxLoadPct` exactly.
     * `marketCap` is the market's cap for this finished building, net of tax,
     * the cap every builder and the land residual exit at, %; `capToday` the
     * same building on today's index, %, equal to it since the exit is the
     * market's cap (2026-11-28); `taxLoadPct` the property tax the owner bears, as a share
     * of value, after any abatement, %. So worth = stabNoi ÷ exitYield =
     * (stabNoi − tax) ÷ marketCap when nothing is abated.
     */
    marketCap: number;
    capToday: number;
    taxLoadPct: number;
    /** The first stabilised year's tax after any abatement, and the abatement priced (citygov.ts). */
    taxYr1?: number;
    taxAbate?: {
        pct: number;
        years: number;
    } | null;
    /** 0..1, 0.5 = market standard. What you chose to build to. */
    spec: number;
    /** built part by part (phase 5): the grades `spec` is the mean of */
    grades?: BuildGrades;
    bts?: BtsCommitment;
    btsShare?: number;
    lenderNote?: string;
    /** A product scheme: its type, its site plan (parking and court land), and the tenants signed before the slab. */
    product?: {
        key: ProductKey;
        site: ProductSite;
        anchors: BtsCommitment[];
        draw?: number;
    };
    /** What keeping the finished building costs beyond its tax (propmarket.ts schemeUpkeep): how a firm that keeps what it builds values it (plans.ts builderMargin). */
    upkeep?: Upkeep;
}
/**
 * THE ANCHORS GET NAMES WHEN THE LEASES ARE SIGNED, at groundbreak. Picked by
 * a hash of the site, the month and the slot, so naming them draws nothing
 * from the world's random stream.
 */
export declare function nameAnchors(bbl: string, month: number, key: ProductKey, anchors: BtsCommitment[]): BtsCommitment[];
/**
 * How high a building can PHYSICALLY go on this floor plate — zoning is one
 * limit, engineering is the other, and the old code only knew about zoning,
 * which is how a 216-storey needle ended up permitted on a 414 sf lot.
 *
 * Real New York numbers: an ordinary residential tower runs a 7-12k sf plate;
 * an office tower 20-40k; the pencil towers on 57th Street stand on ~6k sf
 * plates at about 1:15 slenderness with hundred-million-dollar damping
 * systems, and they are the outer limit of what money can do. So:
 *
 *   - anything needs ~600 sf of plate to be a building at all
 *   - a walk-up (≤6 floors) needs 1,200 sf — a Manhattan townhouse plate
 *   - going past 6 floors takes a 4,000 sf plate — you need a core
 *   - past that, slenderness governs: height ≈ 12.5 ft/floor against a plate
 *     ~sqrt(plate) wide at ~15:1 gives floors ≤ 1.2·√plate
 *   - and 90 floors is the ceiling money has actually reached
 */
/** Floor to floor, feet. CTBUH Height Calculator assumes 3.9 m (12.8 ft) office,
 *  3.5 m (11.5 ft) mixed-use, 3.1 m residential; 12.5 ft = 3.81 m [S~]. */
export declare const FLOOR_HEIGHT_FT = 12.5;
/** Height : plate width. 432 Park Avenue is 1:15 (Skyscraper Museum, "Super
 *  Slenders"; STRUCTURE magazine, 2018) [S]; 1:10-1:12 is where engineers start
 *  calling a tower slender. (111 W 57th reaches ~1:24, an outlier.) */
export declare const MAX_SLENDERNESS = 15;
/** Central Park Tower, the tallest residential building, has 98 floors above
 *  ground (CTBUH Skyscraper Center) [S]. Was 90, unsourced. */
export declare const ABS_MAX_FLOORS = 98;
/**
 * HOW TALL THE STRUCTURE WILL GO, and why it was a cliff.
 *
 * This was a staircase — under 600 ft², one floor; under 1,200, three; under
 * 4,000, six; and then, at 4,000 exactly, `1.2·√plate`. On a 6,170 ft² lot the
 * footprint dial crosses 4,000 ft² of plate at 65% coverage, and one
 * percentage point of the slider took the building from six floors to
 * forty-five: 7.5x the floors, 7.6x the area, an $18.6M job becoming a $177.7M
 * one. The player noticed, and they were right.
 *
 * Two real constraints, both smooth, both INCREASING in plate size:
 *
 *   SLENDERNESS. A square-equivalent plate is √plate feet wide, and a tower
 *   stops being buildable past a height-to-width ratio of about fifteen. That
 *   is 15·√plate feet of height, or 1.2·√plate floors — the old formula was
 *   right, it was just fenced off behind a step.
 *
 *   THE CORE. Lifts, stairs, risers and a second means of egress take a fixed
 *   bite out of every floor. A very small plate cannot carry enough of them to
 *   serve height at all, which is what the staircase was standing in for. It
 *   belongs as a ramp, not a step.
 *
 * Zoning (farMax/coverage) is the third constraint and it DECREASES in
 * footprint. The minimum of one falling curve and two rising ones is
 * continuous and unimodal: floors climb while the plate is still too small to
 * build tall on, peak where the curves cross, then fall away as the envelope
 * spreads out. No cliffs anywhere on the dial.
 */
/**
 * SHOPS DO NOT STACK.
 *
 * Zoning and structure were the only two things limiting height, and neither
 * of them knows what the building is FOR. Retail does: a shop needs the street
 * to walk into it, the second floor already trades at a discount to the first,
 * and above that nobody goes. There is no such thing as a sixty-storey shop —
 * and the planner was happily approving one, at a 6.89% yield on cost, on the
 * best corner in the city. The city's own growth loop was building them at
 * fifty and forty-eight floors, and every retail job it started in a fifty
 * year run came out over two storeys.
 *
 * What DOES stack is retail underneath something else, and the game already
 * models that as the mixed-use programme: shops at grade, offices and flats
 * above. So the cap belongs on the pure-retail programme only, and a site that
 * can carry more than two floors should be getting a mixed building rather
 * than a squashed one — see `useForZone` and `retailWantsMixed`.
 */
export { RETAIL_FLOORS_MAX } from "./value";
/**
 * AND A SHED IS NOT A TOWER EITHER.
 *
 * Industrial had no cap at all: the envelope allowed 66 storeys and the
 * planner's optimum on a median vacant lot came out at 13, which is a
 * thirteen-storey warehouse. Modern distribution is single-storey with 32-40ft
 * clear heights because forklifts do not use lifts; multi-storey industrial
 * exists only where land is so dear that nothing else pencils, and even then it
 * is two or three levels with ramps. Two floors is the same allowance retail
 * gets and for the same reason — the use has a shape, and the shape is flat.
 */
export { INDUSTRIAL_FLOORS_MAX } from "./value";
export declare const MAX_FLOORS_BY_USE: Partial<Record<DevUse, number>>;
/**
 * WHAT IT WOULD COST TO BUILD THIS BUILDING AGAIN, TODAY.
 *
 * The single most important number in development economics, and the game did
 * not have it anywhere. It is the hinge of the whole cycle:
 *
 *   When buildings trade ABOVE what it costs to replace them, you build —
 *   because you can create a dollar of value for less than a dollar. Everybody
 *   works that out at once, which is what produces a glut.
 *
 *   When they trade BELOW replacement cost, nobody builds, at any interest
 *   rate, because you would be manufacturing a loss. That is what ENDS a glut,
 *   and it is the only thing that does. Not sentiment, not the cycle turning —
 *   arithmetic.
 *
 * Without it the development cycle had no self-correcting mechanism: a class
 * could sit at 25% vacancy and construction was still governed only by yield
 * on cost against an exit cap. Now the floor is real, and it is readable — a
 * player who can see value at 0.75x replacement knows two things at once: do
 * not build, and every building you buy is worth less than the bricks in it,
 * which is the best moment in the cycle to be an owner.
 *
 * Excludes land, deliberately. Replacement cost is about the BUILDING; land is
 * what you argue about separately, and mixing them is how people talk
 * themselves into bad sites.
 */
export declare function replacementCostPsf(rec: {
    class: string;
    mix?: UseMix;
    floors: number;
}, econ: GameState["econ"]): number;
/** The whole building, to build again from a cleared site. */
export declare function replacementCost(rec: {
    class: string;
    mix?: UseMix;
    floors: number;
    bldgArea: number;
}, econ: GameState["econ"]): number;
/**
 * WHAT IT COSTS TO BUILD A FOOT OF THIS CLASS TODAY, ex land: hard cost on the
 * construction index, soft cost and contingency, for the low-rise reference
 * shell (three floors, so a low-rise apartment is wood frame). Per GROSS foot.
 * One copy: cityValueToReplacement weighs value against exactly this, and the
 * market cards show it.
 */
export declare function classBuildCostPsf(e: GameState["econ"], k: BuiltClass): number;
/** classBuildCostPsf by what it pays for ($/gross sf), and the same foot at each height (offices and apartments). `inputs` and `markup` are null on a save with no contractors' book yet. */
export declare function buildCostRead(e: GameState["econ"], k: BuiltClass): {
    total: number;
    /** Materials and site labour. */
    inputs: number | null;
    /** The contractor's overhead and profit. */
    markup: number | null;
    /** Design, permits, fees and contingency. */
    soft: number;
    heights: {
        floors: number;
        psf: number;
    }[];
};
/** The same cost per RENTABLE foot (the reference shell's BOMA core loss), the foot rents are quoted on. */
export declare function classBuildCostPsfRentable(e: GameState["econ"], k: BuiltClass): number;
/**
 * WHAT THE WHOLE CITY'S FINISHED PRODUCT TRADES AT, against what it would cost
 * to build it. Above 1.0 the town builds; below it, the town stops.
 *
 * Value per foot is derived the way a developer would: rent at the class's
 * current vacancy (value.ts classValuePsf), capitalised at the class's current cap rate. Weighted by
 * how much of the pipeline each class represents, because a glut in offices
 * does not stop anyone building sheds.
 */
export declare function cityValueToReplacement(s: GameState): number;
export declare function buildClimate(s: GameState): number;
/** The building that pays best on a lot at today's rents and costs, `gsf` 0 where nothing does (month/screens.rs max_buildable). */
export declare function maxBuildable(rec: {
    farMaxComm: number;
    farMaxRes: number;
    lotArea: number;
}): {
    gsf: number;
    floors: number;
    coverage: number;
};
/**
 * A site that wants to be taller than a shop can be. Anything the market would
 * put more than two floors on is a mixed building with retail at grade, not a
 * two-storey shop wasting a fifteen-FAR corner.
 */
export declare function retailWantsMixed(rec: {
    farMaxComm: number;
    farMaxRes: number;
    lotArea?: number;
}, coverage?: number): boolean;
export declare function planDevelopment(s: GameState, parcels: ParcelTable, bbl: string, use: DevUse, floors: number, coverage?: number, contract?: Contract, ltcWanted?: number, custom?: {
    mix?: UseMix;
    suites?: Partial<Record<BuiltClass, number>>;
    bts?: BtsCommitment;
    groundRetail?: "auto" | "on" | "off";
    /**
     * A job already out of the ground keeps the use it was permitted under
     * (vested rights) — a takeover finishes the dead sponsor's building even
     * if the district has since been remapped. Nothing else sets this.
     */
    vested?: boolean;
    /** The massing is a structure already standing: no new-build coverage limit (MAX_COVERAGE). */
    shell?: boolean;
    /** This project's hard cost against the market index (`projectCostMult`). */
    costMult?: number;
    /** A chosen building form's measured floor kept and facade per sf (BuildingDesign.form). */
    form?: {
        retained: number;
        skin: number;
    };
    /** A product type (products.ts): a pad, a centre, a flex building, a box, a plant. */
    product?: ProductKey;
    /** Months from the decision to the start on site: the study reads to delivery (proforma.ts `leadM`). */
    leadM?: number;
    /** Built part by part (BUILDING_QUALITY_PLAN.md phase 5): the grades; `spec` is then their cost-weighted mean. */
    grades?: BuildGrades;
}, lender?: string, spec?: number, landBasisOverride?: number): DevPlan | null;
export interface DevelopmentUnderwriting {
    plan: DevPlan;
    clears: boolean;
    financeable: boolean;
    appetite: number;
    why?: string;
}
export declare function adaptiveReuseEligibility(s: GameState, parcels: ParcelTable, bbl: string): {
    ok: boolean;
    /** The first reason it cannot be converted. */
    why?: string;
    /** Every reason. "never" stands alone; the owner can clear the others, so all of them are listed. */
    whys: { key: "never" | "sale" | "loan" | "facility" | "let"; text: string }[];
    occupancy?: number;
};
export declare function reuseMixFor(target: "multifamily" | "mixed", customMix?: UseMix): UseMix;
/** A conversion is a change of use, and the new use has to be one the lot's zoning hosts. */
export declare function reuseZoneBar(s: GameState, parcels: ParcelTable, bbl: string, target?: "multifamily" | "mixed", customMix?: UseMix): string | null;
export declare function planAdaptiveReuse(s: GameState, parcels: ParcelTable, bbl: string, target?: "multifamily" | "mixed", customMix?: UseMix): DevPlan | null;
/**
 * THE CONVERSION, PRICED — the desk's arithmetic without the player's
 * eligibility gates, given the value of the shell being converted (its
 * opportunity cost). `planAdaptiveReuse` calls it for your buildings; a
 * converter competitor calls it for its own (COMPETITORS_PLAN.md #9), so both
 * price a conversion on the same desk and the same exit.
 */
/** planDevelopment's `lender` for a scheme priced on the market's construction terms (proforma.ts marketConstructionQuote) — a firm's, not the player's. */
export declare const MARKET_QUOTE = "@market";
export declare function planReuseAt(s: GameState, parcels: ParcelTable, bbl: string, opportunity: number, target?: "multifamily" | "mixed", customMix?: UseMix, lender?: string): DevPlan | null;
export declare function startAdaptiveReuse(...a: Parameters<typeof startAdaptiveReuseUncapped>): ReturnType<typeof startAdaptiveReuseUncapped>;
/** The building cleared as clearAndDemolish clears it, and its conversion started. */
export declare function clearAndConvert(...a: Parameters<typeof startAdaptiveReuseUncapped>): ReturnType<typeof startAdaptiveReuseUncapped>;
declare function startAdaptiveReuseUncapped(s: GameState, parcels: ParcelTable, bbl: string, target?: "multifamily" | "mixed", customMix?: UseMix): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * THE SAME SITE-LEVEL UNDERWRITING FOR EVERY NON-PLAYER BUILDER.
 *
 * `planDevelopment` is the complete pro forma: site rent and vacancy, hard and
 * soft cost, demolition, lease-up, land basis, construction rate, points,
 * interest reserve, stabilized NOI and exit cap. The player sees it directly;
 * city and rival starts used to substitute class indices and phase labels.
 *
 * The player may deliberately build a bad or all-cash project. Autonomous
 * builders may not: they require both the common economic hurdle and an open
 * construction desk.
 */
/**
 * NOT EVERY BUILDER GETS THE SAME PRICE (2026-10-12).
 *
 * The street's pro forma priced every project in town at the market's cost
 * index, so every site with the same rent crossed its hurdle on the same
 * month: in a 100-year developer run the city built no office for sixty years
 * (89 of 99 years with nothing delivered), then a quarter of the office stock
 * in two decades — peak year 19x the average, against roughly 2-3x in the
 * US completions record (CBRE-EA office completions, 1980s peak to mean). A
 * class sat at 1.3% vacancy for twelve years with no crane, because there was
 * no builder in town for whom the deal penciled until there was one for whom
 * it penciled everywhere at once.
 *
 * Real construction cost is not one number. Comparable buildings of the same
 * type in the same city spread about +/-15% around the median between the
 * quartiles (RSMeans square-foot costs, 25th/75th percentile), i.e. a log
 * spread near 0.2, some of which is specification this engine already models
 * separately — so each project here draws its own hard cost, lognormal with
 * sigma 0.15, a shape parameter set from that spread and stated as such. It
 * is a property of the site and of whoever controls it (ground conditions,
 * assemblage, the builder's own crews and subs), so it persists, and it turns
 * over with control of the site, about every five years, staggered by lot.
 * It is a real cost, not a belief: the job is booked at it, and a project
 * that pencils because it really is cheap really costs less.
 *
 * The player's desk is not drawn — the player gets the desk's real quotes.
 */
export declare function projectCostMult(s: GameState, bbl: string, use: DevUse, ground: number): number;
export declare function underwriteDevelopment(s: GameState, parcels: ParcelTable, bbl: string, use: DevUse, floors: number, coverage?: number, landBasisOverride?: number, spec?: number, ltcWanted?: number, 
/** A product type (products.ts), when the land market priced the lot as one. */
product?: ProductKey, 
/** Months from this decision to the start on site (a site signed for: the contract's 3 months); 0 for a start now. */
leadM?: number): DevelopmentUnderwriting | null;
/**
 * Publish what the order desk can actually build on real parcels.
 *
 * The city examines 36 candidate lots for each crane and takes the best.
 * The expected best observation is therefore about the 36/37 = 97th
 * percentile, so this is not a tuned percentile. It closes the last dual-pencil
 * seam: macro orders now know whether the same full parcel pro forma that will
 * judge the eventual groundbreak clears anywhere the city is likely to find.
 */
export declare function refreshDevelopmentFeasibility(s: GameState, parcels: ParcelTable, bbls: string[]): void;
/**
 * WHAT AN ANCHOR WILL PAY FOR A BUILDING DESIGNED AROUND IT, over generic new
 * space of the same use on the same corner. A build-to-suit is priced off
 * the developer's cost — rent = what the shell needs to clear its hurdle —
 * and the tenant takes it only while that stays near what the open market
 * would charge it for new space: past that it leases something standing, or
 * builds its own. The premium is the fit (a floor plate, a loading court, a
 * data hall drawn to its operation) plus never moving twice. Estimate, not a
 * fit to any test: GlobeSt (2026-04-17, "Build-to-suit gains momentum in tight
 * logistics markets") puts the BTS premium at 10-25% over comparable-spec
 * development; under rent-constant pricing the rent premium follows the cost
 * premium, so this is the low end [S~].
 */
export declare const BTS_FIT_PREMIUM = 0.1;
/**
 * THE OUTSIDE DATE. A build-to-suit lease is signed before there is a
 * building, so it carries a date by which construction has to start, and the
 * tenant may terminate if it has not. Twelve months is the usual length of
 * that clause; a signature held indefinitely is not one any tenant gives.
 */
export declare const BTS_START_WINDOW_M = 12;
export declare const BTS_TERM_DEFAULT_Y = 20;
export declare function btsTermY(y: number | undefined): number;
/**
 * THE RENT A BUILD-TO-SUIT HAS TO CARRY, on the listed shell, today.
 *
 *   market   effective rent for new space of this use on this corner
 *   ceiling  what an anchor will pay at most (market x (1 + BTS_FIT_PREMIUM))
 *   need     the rent at which the anchored scheme clears the development
 *            hurdle on this desk — the same planDevelopment, the same land
 *            basis, the same required yield. Infinity when no rent in reach
 *            of the market does it.
 *
 * Anchors used to sign at 78-88% of market whatever the building cost, so a
 * signed build-to-suit was a lower rent on a job that already did not
 * pencil: measured on a live city, at recovery and at peak, zero of ~420
 * vacant lots cleared the hurdle on those terms for any of the three uses.
 * The listing filled and the deal it delivered was one no developer takes.
 */
export declare function btsRentRead(s: GameState, parcels: ParcelTable, bbl: string, use: BuiltClass, floors: number, coverage: number, credit?: 1 | 2, termY?: number): {
    market: number;
    ceiling: number;
    need: number;
    sf: number;
} | null;
/**
 * LIST THE SITE FOR A BUILD-TO-SUIT OCCUPIER.
 *
 * This used to mint a named tenant on the click — a headquarters for free, any
 * month you wanted one. Real BTS is a listing: you put a shell on the street
 * and wait for an anchor whose programme fits. The counterparty arrives
 * through tickBuildToSuit at odds set by demand, hiring and how much space
 * you are asking someone to take, and signs only at a rent that builds it.
 */
export declare function proposeBuildToSuit(s: GameState, parcels: ParcelTable, bbl: string, use: DevUse, floors: number, coverage?: number, termYears?: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** Withdraw the BTS listing, or decline signed terms and go back to spec. */
export declare function clearBuildToSuit(s: GameState, bbl: string): GameState;
/**
 * Anchors arrive on BTS listings. Scarce on purpose — a named credit tenant
 * committing before groundbreak is rarer than a speculative lease after delivery,
 * and the button used to pretend otherwise.
 */
export declare function tickBuildToSuit(s: GameState, parcels: ParcelTable): void;
/**
 * WHAT A JOB ASKS OF YOUR PURSE — one rule for the desk and the engine.
 *
 * `whole` is the full equity, the origination points and a 6%-of-cost margin
 * for change orders: overruns past the contingency land on the owner under
 * either contract (see the site-risk roll in tickDevelopment), lender or no
 * lender, so an all-cash job carries it too — and on an all-cash job it is
 * 6% of the whole building, not of a thin equity slice. `dayOne` is the
 * closing instalment plus points. The desk used to enable its button on the
 * equity alone while the engine refused on `whole`, so a sponsor with cash
 * for every dollar on the card was turned away by a number the card never
 * showed — and only when they went light on debt, where the margin is big.
 */
export declare function devFundingNeed(plan: {
    equity: number;
    equityAtClose: number;
    pointsCost: number;
    costTotal: number;
}, hedge?: number): {
    whole: number;
    dayOne: number;
    margin: number;
};
/**
 * THE TAKEOUT, CHOSEN AT THE GROUNDBREAK (MDGA phase 5).
 *
 * The construction loan rolls into a floating mini-perm at index + 2.1 the
 * month the building delivers (see the takeout in tickDevelopment). Measured:
 * a $5.6M fringe apartment job started in a recession met an index that rose
 * from 8% to 13%, paid 10-15% on a $3.9M balance against $0.2M of NOI, could
 * never refinance, and took the firm with it. Nothing on the desk had said
 * the word "floating".
 *
 * Real construction lenders do not leave that to chance: a floating
 * construction loan above modest leverage closes with an interest-rate cap
 * the borrower buys, or with a forward commitment that fixes the takeout.
 * Both are offered here and priced off the desk's own cap premium:
 *
 *   cap    the index capped at today's index + 1.5 from groundbreak to the
 *          mini-perm's maturity (build months + 60). Premium: the 3-year
 *          cap desk's 1.25% of notional (rateCapCost), scaled by tenor, at
 *          60% for a strike a point further out of the money than the
 *          desk's +0.5 — a shape parameter scaled from the desk, not
 *          calibrated to a vol surface, and said so.
 *   fixed  a forward rate lock: the takeout converts at today's index + 2.1
 *          + 0.75 for the lock's optionality, for a 1% commitment fee.
 *          [S~] Fannie Mae forward commitment: 1% of the loan due at
 *          issuance (Lument term sheet) [S]; a rate held past 90 days costs
 *          3-5 bp a month (Northmarq, "Forward Commitments"), about 0.6-1.0
 *          point over a two-year build, so 0.75 [D].
 *   float  naked; allowed only at or below 60% of cost.
 */
export declare const TAKEOUT_LOCK_PREMIUM = 0.75;
export declare const TAKEOUT_LOCK_FEE = 0.01;
export declare const TAKEOUT_CAP_STRIKE_OVER = 1.5;
export declare const TAKEOUT_HEDGE_LTC = 0.6;
export type TakeoutKind = "float" | "cap" | "fixed";
/** Closed commercial mortgage spreads averaged 183 bp in Q2 2024 (CBRE, Q2 2024
 *  lending momentum release); a mini-perm on a fresh building prices a little
 *  over [S~]. */
export declare const MINI_PERM_SPREAD = 2.1;
export declare function takeoutHedgeCost(plan: {
    commitment: number;
    months: number;
}, kind: TakeoutKind): number;
/** Does the construction lender insist on a hedge for this loan? */
export declare function takeoutHedgeRequired(plan: {
    commitment: number;
    ltc: number;
}): boolean;
/**
 * WHAT THE TAKEOUT WILL COST TO CARRY, said before the groundbreak: the
 * mini-perm's rate at today's index under the chosen structure, interest-only
 * debt service on the full commitment, the stabilised DSCR on the plan's NOI,
 * the same with the index 300bp higher, and the plan's finished value over
 * the loan. Read only; the engine's own terms, not a second model.
 */
export declare function takeoutRead(econ: {
    indexRate: number;
}, plan: {
    commitment: number;
    stabNoi: number;
    exitYield: number;
    months: number;
    openSpread: number;
}, kind: TakeoutKind): {
    ratePct: number;
    stressPct: number;
    debtSvc: number;
    dscr: number;
    dscrStress: number;
    valueToLoan: number;
    strike?: number;
};
/**
 * WHAT IS STILL OWED ON THE DIRT, AND WHO TAKES IT OUT AT GROUNDBREAK.
 *
 * The construction loan here is sized on the job's own cost (LTC excludes the
 * land), so the site is the sponsor's equity in the deal — and equity goes in
 * unencumbered: no construction lender closes behind somebody else's first
 * lien on the dirt it is lending against. So a land loan is repaid the day
 * ground breaks, as part of the cheque at close. That is the job a land loan
 * actually does — carry a site until it is built on — and its own three-year
 * term says so.
 *
 * It used to stay on the deed through the build. Its balloon could land mid-
 * construction, and on delivery the mini-perm was written straight over it,
 * so whatever was left of it was never repaid by anybody: a liability gone
 * with no cash moving, which is the one fault `pnpm conserve` cannot see.
 */
export declare function siteDebtAtGroundbreak(s: GameState, bbl: string): {
    due: number;
    balance: number;
    penalty: number;
    lender?: string;
};
/**
 * WHAT THIS JOB IS UNDERWRITTEN TO RETURN, levered, on the desk's own numbers:
 * the site's cost and the equity go in, and the stabilised building is sold
 * at its value on completion (NOI ÷ exit yield), less 2% to sell and the
 * construction loan, a year after delivery (lease-up; a convention, and a
 * shape parameter). All the equity is put in at the start, which understates
 * the IRR a little: the projection a sponsor is judged against is, if
 * anything, conservative. This is the "projected" column of the track-record
 * sheet investors read (reputation.ts) and a syndicate's pitch.
 */
export declare function projectedDevIrr(plan: DevPlan): number;
export declare function groundbreakPurse(s: GameState, parcels: ParcelTable, bbl: string): {
    total: number;
    fund: boolean;
    closed: string | null;
};
export declare function startDevelopment(...a: Parameters<typeof startDevelopmentUncapped>): ReturnType<typeof startDevelopmentUncapped>;
/** The building there cleared as clearAndDemolish clears it, and ground broken on the new one. */
export declare function clearAndBuild(...a: Parameters<typeof startDevelopmentUncapped>): ReturnType<typeof startDevelopmentUncapped>;
declare function startDevelopmentUncapped(s: GameState, parcels: ParcelTable, bbl: string, use: DevUse, floors: number, coverage?: number, contract?: Contract, ltcWanted?: number, custom?: {
    mix?: UseMix;
    suites?: Partial<Record<BuiltClass, number>>;
    bts?: BtsCommitment;
    groundRetail?: "auto" | "on" | "off";
    design?: BuildingDesign;
    takeout?: TakeoutKind;
    /** A product type (products.ts). */
    product?: ProductKey;
    /** Raise `outside` of the job's cash equity from outside investors (syndicate.ts); `sources` says who, when a raise circled it (raise.ts). */
    syndicate?: {
        outside: number;
        sources?: Partial<Record<import("./investors").InvestorSource, number>>;
        clamp?: boolean;
        pitch?: import("./investors").PitchStyle;
    };
}, lender?: string, spec?: number): {
    s: GameState;
    err?: string;
};
/**
 * YOU BOUGHT SOMEBODY ELSE'S HALF-FINISHED BUILDING.
 *
 * The frame is up, the sponsor is gone, and the receiver has taken your money
 * for the site and the steel on it. What you inherit is a job in progress: the
 * schedule that is left, the cost that is left, and a design you did not draw.
 * This is the cheapest way to own a new building and the reason a developer
 * watches the obituaries — and until the street could actually fail mid-job,
 * the game had no way to put one in front of you.
 *
 * Called from the closing, not by the player: buying the site IS taking the
 * job on. Mutates in place; the caller already cloned.
 */
/**
 * WHAT TAKING OVER A STALLED JOB COSTS ITS NEW OWNER IN EQUITY — the cost to
 * finish plus lease-up, less the takeover lender's smaller, dearer
 * commitment, plus the change-order margin any job must be able to fund.
 * The purchase is refused below it (actions.ts executePurchase): no
 * construction lender lets a buyer take the job on without evidence it can
 * finish it, the same test a groundbreaking passes.
 */
export declare function takeoverEquityNeed(s: GameState, parcels: ParcelTable, bbl: string, half: {
    use: string;
    sf: number;
    floors: number;
    progress: number;
    costToComplete: number;
    gcBid?: number;
}): number;
export declare function takeoverDevelopment(s: GameState, parcels: ParcelTable, bbl: string, half: {
    use: string;
    sf: number;
    floors: number;
    progress: number;
    costToComplete: number;
    gcBid?: number;
}): void;
export declare function demolitionCost(rec: {
    bldgArea: number;
}, s: GameState): number;
export declare function demolish(...a: Parameters<typeof demolishUncapped>): ReturnType<typeof demolishUncapped>;
/** The building's loans paid off, its tenants bought out where over a fifth is let, and the building down, in one press. */
export declare function clearAndDemolish(...a: Parameters<typeof demolishUncapped>): ReturnType<typeof demolishUncapped>;
declare function demolishUncapped(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
};
export declare function tickDevelopments(s: GameState, parcels: ParcelTable): void;
/**
 * SITE RISK, ONE MONTH OF IT, for any job in the ground — the player's and a
 * firm's alike (playtest parity, 2026-12-12: a firm's job never had a change
 * order, a weather delay or a failed sub, so the player alone ran this
 * gauntlet). Each is rare; a two-year job runs it twenty-odd times, which is
 * why schedules slip and budgets grow. Between 4% and 97% complete only. A
 * guaranteed maximum price shields most change orders (the GC eats them) but
 * not a sub's default. `frac` is of the job's whole cost.
 */
export declare function siteRisk(s: GameState, progress: number, gmp: boolean, ch: RngChannel): {
    kind: "change" | "delay" | "sub";
    frac: number;
    lateM: number;
} | null;
export declare function tickConstructionLeasing(s: GameState, parcels: ParcelTable): void;
export interface CapProgram {
    id: string;
    label: string;
    /** the part it replaces (value.ts PART_IDS) */
    part: PartId;
    /** $ a foot of the building, or of the roof for the roof (its footprint) */
    costPsf: number;
    months: number;
    blurb: string;
}
export declare function programOfPart(k: PartId): CapProgram;
/** The feet a job is priced on: the roof's own (the footprint) for the roof, the building's for the rest. */
export declare function programArea(rec: {
    bldgArea: number;
    floors?: number;
}, p: Pick<CapProgram, "part">): number;
/** A job at the grade of the part it replaces (PR 12), or at the grade it is replaced with (PR 14): its $/sf times that grade's cost multiplier (proforma.ts specCostMult; Standard is 1). */
export declare function programCost(rec: {
    bldgArea: number;
    floors?: number;
    buildSpec?: number;
    grades?: BuildGrades;
}, s: GameState, p: CapProgram, grade?: number): number;
/**
 * THE GRADES A PART CAN BE REPLACED AT (BUILDING_QUALITY_PLAN.md PR 14): like
 * for like by default, or one named step up or down (value.ts BUILD_TIERS) —
 * a Standard lobby redone to Premium, a Premium roof put back as Standard.
 * One step, because a job replaces the part, not the building around it: the
 * bones and the other parts stay what they are. Like for like comes first.
 */
export declare function partGrades(rec: {
    buildSpec?: number;
    grades?: BuildGrades;
}, k: PartId): {
    spec: number;
    label: string;
    same: boolean;
}[];
/** The record as it reads once part `k` is at grade `g`: the grades with that one changed, and the one spec read from them (value.ts specOfGrades). */
export declare function withPartGrade<R extends {
    buildSpec?: number;
    grades?: BuildGrades;
}>(rec: R, k: PartId, g: number): R;
/**
 * DEFERRED MAINTENANCE: what it costs to bring a building that has slipped
 * below the standard grade back to its floor (COND_BANDS "standard", 0.52) —
 * the "immediate and short-term needs" line of a property condition
 * assessment (ASTM E2018), which every buyer's lender orders and every bid
 * deducts. Priced on the jobs above, the same cheques the player writes:
 * each part below the floor at its job's price per point of its life, at
 * today's cost index. On a standard eight-storey office that is about
 * $160/sf per whole point, so a worn building at 0.45 carries ~$11/sf and an
 * obsolete one at 0.25 ~$43/sf, the range PCA immediate-plus-short-term
 * reserves run on tired Class B/C stock (BOMA/ULI capital-expenditure
 * surveys: $5-40/sf). A part above the standard floor owes nothing.
 */
export declare const CATCHUP_TO = 0.52;
export declare function catchUpCapex(rec: {
    bldgArea: number;
    floors?: number;
    yearBuilt: number;
    buildSpec?: number;
    grades?: BuildGrades;
}, condIdx: number, costIdx: number, month: number, parts?: BuildingParts): number;
/**
 * WHAT A PROGRAMME WOULD DO TO THIS BUILDING, today (BUILDING_QUALITY_PLAN.md
 * PR 2). The blurbs were fixed text ("+4% rents") while the engine lifts
 * condition by PROGRAM_LIFT up to the building's ceiling and rent follows the
 * grade, so a facade read "+8%" and paid up to +22%, and a lobby on an old
 * building near its ceiling read "+4%" and paid 0.4%. This is the engine's own
 * arithmetic: the condition the job lands on, the market rent at it, and for
 * systems the controllable operating cost with and without new plant.
 */
export interface ProgramEffect {
    /** Planning PV of replacement at end of life, excluding prepaid jobs. */
    duePV: number;
    /** Scores on the property card's 0–100 scale. */
    partBefore: number;
    partAfter: number;
    buildingBefore: number;
    buildingAfter: number;
    state: "running" | "fresh" | "due";
    /** the month its part falls due (value.ts partDueM): past or now when due */
    dueM: number;
    /** the part it replaces, before and after (0-1) */
    partFrom: number;
    partTo: number;
    condFrom: number;
    condTo: number;
    /** market rent at the new condition over today's, minus 1 */
    rentPct: number;
    /** operating cost (before tax and fee) after over before, minus 1 (mechanicals only; 0 otherwise) */
    opexPct: number;
    /** the market's rent a year at an ordinary occupancy, today and once done */
    rentNow: number; rent: number;
    /** what is left when the bill is paid, against leaving the building as it stands (engine-rs month/renovation.rs) */
    left: number;
    /** what the finished job adds to the building's appraisal, before its bill: about the bill where the appraisal counts the part already */
    adds: number;
    /** the parts that appraisal counts as replaced, because together they pay: their bill, and what they add over it */
    counted: { ids: string[]; cost: number; gain: number };
}
export declare function programEffect(s: GameState, rec: ParcelRecord, h: Holding, p: CapProgram, grade?: number): ProgramEffect;
export declare function startProgram(...a: Parameters<typeof startProgramUncapped>): ReturnType<typeof startProgramUncapped>;
/** Start a job on a part: like for like, or at `grade`, one named step from its grade (partGrades). */
declare function startProgramUncapped(s: GameState, parcels: ParcelTable, bbl: string, programId: string, grade?: number): {
    s: GameState;
    err?: string;
};
/** Several parts at once, side by side, each at its own price: all of them or none. */
export declare function startPrograms(s: GameState, parcels: ParcelTable, bbl: string, jobs: { id: string; grade?: number }[]): {
    s: GameState;
    err?: string;
};
export declare function tickPrograms(s: GameState, parcels: ParcelTable): void;
/**
 * REPLACE WHEN DUE (BUILDING_QUALITY_PLAN.md PR 9). On a building set to it,
 * every part past its due date gets its job, with the same checks a
 * click gets (the cash and line test, the ledger), so
 * nothing here is cheaper or surer than
 * doing it by hand (programRefusal, beginProgram), in place in the month like
 * the upkeep bill. A month it cannot be paid for, it waits and tries again.
 */
export declare function tickAutoReplace(s: GameState, parcels: ParcelTable): void;
/**
 * A GUT RENOVATION FINISHES (sim.ts tickMonth runs it on each deed whose
 * `renovatingUntilM` has come, before the month's income): the grades lifted
 * a step toward modern, the condition to the building's ceiling, all four
 * parts with it. Mutates the holding and the state.
 */
export declare function finishRenovation(s: GameState, h: Holding, rec: ParcelRecord): void;
export declare function setStance(s: GameState, bbl: string, stance: number, use?: BuiltClass): GameState;
/** How the flats are priced: the leasing office's read of the cards, or the owner's mark (Holding.flatsPricing). */
export declare function setFlatsPricing(s: GameState, bbl: string, mode: "office" | "set"): GameState;
/**
 * THE FLATS' POSTED TERMS BEYOND THE ASK (FLATS_SEARCH_PLAN.md step 6): weeks
 * free on a new lease (0-12; null: none, or the leasing office's own when it
 * prices from the cards) and the renewal offered a sitting tenant. Posted,
 * not negotiated: each household takes them or walks.
 */
export declare function setFlatsTerms(s: GameState, bbl: string, t: {
    freeW?: number | null;
    renew?: "turn" | "ask";
}): GameState;
/**
 * HOW THIS BUILDING IS RUN. Free to change and slow to matter, which is the
 * honest shape: you can switch the service level this afternoon and the
 * tenants will not have noticed for three years.
 */
export declare function setOps(s: GameState, bbl: string, ops: {
    service?: -1 | 0 | 1;
    plan?: 0 | 1;
    autoReplace?: boolean;
}): GameState;
/** The standing orders (engine-rs/src/month/standingorders.rs), set whole: a field left out is off. */
export interface StandingOrders {
    /** Sign a renewal at this share of the market's net effective rent or better... */
    renewAt?: number;
    /** ...under this many square feet. */
    renewMaxSf?: number;
    /** Counter one under that share once, at market. The tenant can walk. */
    renewCounter?: boolean;
    /** Replace a part when it is due... */
    parts?: boolean;
    /** ...where it costs this much or less. */
    partsMax?: number;
    /** Counter every offer under your asking price at that price, and show you the ones within this share of it. */
    counterWithin?: number;
    /** The cash the line of credit's sweep leaves. */
    keep?: number;
}
export interface StandingDid { m: number; k: "renew" | "walked" | "parts" | "bid" | "sweep"; bbl?: string; name?: string; v: number }
export declare function setStanding(s: GameState, orders: StandingOrders): GameState;
/**
 * THE HOUSE POLICY, and it applies to the book you already own.
 *
 * This is the one control that keeps the whole system out of chore territory.
 * Set it once and every deed you close after it arrives configured; set it
 * again and the existing book follows, because a firm that decides to start
 * running its buildings properly does not do it one address at a time. What a
 * building was given of its own stays, unless `exceptions`.
 */
export declare function setOpsPolicy(s: GameState, ops: {
    service: -1 | 0 | 1;
    plan: 0 | 1;
    stance?: number;
}, applyToBook?: boolean, exceptions?: boolean): GameState;
/**
 * THE BLOCK'S CORNICE DATUM, ENGINE SIDE.
 *
 * The citygen has a cornice-datum machine that makes the GENERATED town read
 * as a town; the engine had nothing, so infill was sized off the ZONING
 * envelope. Under the default "village" preset the standing city is p50 3
 * floors, p99 8, max 14 — while vacant-lot farMax is p50 15.6, p90 30.5.
 * Measured over 20 years x 2 seeds: 51 city/rival groundbreaks per run at
 * MEDIAN 15-17 floors, max 32, with 26-35 of them more than twice the tallest
 * standing neighbour. A village sprouted a forest of towers in a decade.
 *
 * No speculative builder does that. Infill is priced off the block's comps,
 * and the comp set is what is standing: a developer builds one increment above
 * the cornice line, because the increment is what the lenders and the tenants
 * have already underwritten. Tall arrives the way it arrives in life — block
 * by block, each cycle ratcheting the datum a few floors, over decades.
 *
 * The PLAYER is deliberately not capped: zoning is their envelope and
 * overbuilding their own market is their risk to take.
 */
/**
 * How high the market will speculatively build on this lot TODAY. The rule is
 * `heightCapFloors` (value.ts), shared with the land residual; this supplies
 * the block's cornice datum and the town's maturity from the state, through
 * the same per-state reads `resolveRec` stamps on the record — so a lot's
 * height and its land price cannot be asked two different questions.
 */
export declare function cityInfillCap(s: GameState, parcels: ParcelTable, rec: {
    block: string;
    lotArea: number;
    farMaxComm?: number;
    farMaxRes?: number;
}, use?: BuiltClass): number;
/**
 * WHAT GETS BUILT HERE — AND THE CITY REZONES WHEN A SECTOR LEAVES.
 *
 * This was five lines of pure zoning, and the first one, `M -> industrial`,
 * was a life sentence: a cleared lot on M-zoned land rebuilt an industrial
 * building forever, however much industry was left in the town.
 *
 * That is the missing half of the sector-exit ratchet in market.ts, and it was
 * the expensive half. The ratchet models tenants being priced out and never
 * coming back — measured over 50 years it takes the demand anchor to 0.63x for
 * office, 0.62x for industrial and 0.78x for retail — while the buildings they
 * left go on standing and the city goes on replacing them in kind. Office stock
 * reached 1.38x against demand of 0.63x. A 2.2x permanent overhang impairs every
 * landlord in the class for good, which is most of why 90% of rival firms died
 * and the street fell from 31 firms to 9.
 *
 * The ratchet's own comment cites the right fact and the code implemented half
 * of it: New York, San Francisco and London each lost more than half their
 * manufacturing FLOOR SPACE between 1970 and 2010. The floor space left. It was
 * converted and rebuilt — Long Island City, Williamsburg, the Brooklyn
 * waterfront, SoMa, the Docklands — because when the industry went, the city
 * rezoned the land it had been sitting on. None of it was kept zoned for
 * manufacturing and held empty for forty years.
 *
 * SO THE REZONED SHARE IS THE SECTOR-EXIT SHARE. Not a new constant: the same
 * quantity the ratchet already wrote down, read back. A sector that has lost a
 * third of its demand has a third of its land rezoned as that land turns over.
 * With nothing shed the weights below reduce to exactly the old thresholds, so
 * this is a strict generalisation of what was here.
 *
 * INDUSTRIAL HAS A SECOND EXIT CHANNEL — and this used to be blind to it.
 * Manufacturing's secular decline is carried by `industComp` in market.ts
 * (NY/SF/London floor-space half-life), not by the price ratchet. Measured on
 * null-player centuries before this wire: `industComp` fell to ~0.42 while
 * `baseStock` stayed at 1.0× forever, because falling demand MADE space cheap
 * and the price ratchet only fires on dear space. `gone()` read only
 * baseStock, so M-land stayed a life sentence, sheds sat at 20–35% vacancy
 * for decades, and real industrial rent ran about −2%/yr. The composition
 * index IS the sector-exit share for sheds; rezoning must read it. Cap and
 * residual floor unchanged — somebody still needs a last-mile bay.
 *
 * WHERE THE REZONED LAND GOES is multifamily, and that is the mechanism being
 * right rather than a preference. Housing is the one class the ratchet exempts,
 * for the reason stated there: people priced out of a city's housing leave and
 * the housing does not — demand for shelter in a place is not a footprint that
 * can relocate. So it is the one demand still standing when a sector goes, and
 * it is what the lofts, the warehouses and the emptied office floors became.
 */
export declare function useForZone(zone: string, demand: number, r: number, e?: Econ): DevUse;
/**
 * A RECORD GOES ON THE TAPE, AND THE TAPE TAKES YOU THERE.
 *
 * A city notices when somebody plans the biggest office building it has ever
 * seen — that is front-page news in any real town, and it is exactly the event
 * a principal wants to fly to and stare at, because the supply it represents is
 * pointed at their rent roll. The record is seeded LAZILY from the standing
 * stock, so the first two-storey shop of a young campaign does not make the
 * tape: a plan is only news when it beats everything built as well as
 * everything planned.
 */
export declare function noteRecordPlan(s: GameState, parcels: ParcelTable, bbl: string, use: BuiltClass, sf: number, floors: number, who: string): void;
/**
 * THE BUILDING TRADES ARE A STOCK, AND IT ANSWERS THE ORDER BOOK.
 *
 * The crew count used to be a fixed function of lots and population, which
 * made it a hard quantity ceiling on everything the city could build. That is
 * a real constraint modelled as the wrong KIND of thing. There genuinely are
 * only so many general contractors in a harbour town — but when they are all
 * booked and there is a queue out the door, two things happen and this engine
 * modelled neither: their price goes up, and more of them show up.
 *
 * What it cost, measured before this existed:
 *
 *   - the town wanted 1.5-2.8x the cranes it could run, in 69-97% of months,
 *     with an order book of ~0.7M sf standing permanently unbuilt;
 *   - stock grew 0.4-0.65%/yr for fifty years against a population growing
 *     24-96%, so square feet per resident fell from 261 to as low as 170;
 *   - and REAL construction cost FELL 0.3-2.2%/yr across half a century in a
 *     town that was desperate to build, because the cost index reads how much
 *     IS being built and the wall made that number nearly constant. Excess
 *     demand accumulated in `startOwed`, sat at its 18-month cap, and was
 *     thrown away without ever touching a price.
 *
 * A market that cannot clear on quantity clears on price, and the price it
 * reached for was rent: real office rent ran a ~30-year cycle with a 40-70%
 * drawdown, against a real office cycle of ~10-12 years. The rent oscillation
 * was the symptom; this was the cause.
 *
 * So the trades migrate. The workforce grows toward the size that would clear
 * the book and shrinks when there is nothing to do, at about a per cent a
 * month per unit of excess utilisation — a workforce that doubles in six years
 * under a sustained doubling of the order book, and sheds 6%/yr when half its
 * men are idle. US construction employment rose 45% over 2011-2019 and fell
 * 30% over 2006-2011, which is that order of speed.
 */
export declare function tickCrews(s: GameState, bbls: string[]): void;
/**
 * WHAT A HOLDER IS EXPECTED TO TAKE FOR A LOT A BUILDER WOULD ADD TO A SITE,
 * $ (plans.ts devScheme's assembly, step 7 PR 7.08): its redevelopment basis,
 * the better of its income as it stands and its own residual, until step 5's
 * holders' floors are live (COMPETITORS_STEP5_NEGOTIATION.md PR4).
 */
export declare function expectedHolderPrice(s: GameState, rec: NonNullable<ReturnType<typeof resolveRec>>): number;
/**
 * AN OWNER WEIGHING ITS OWN BUILDING (2026-10-30): hold it, or knock it down
 * for the building its site now pays for — whatever use that is.
 *
 * Once the town's firms owned most of it, its redevelopment ran through
 * `startOwnJob` (rivals.ts) on rules `tickTeardowns` had retired for the
 * buildings nobody in particular owns: a 35-year birthday, a worn-or-worse
 * grade, a use drawn off the zoning table's programme mix, and the dirt's
 * builder residual charged as the price of a site the owner already holds.
 * Measured on seed 11 over 80 years: by year 50 firms held 12.3M of the 14.0M
 * sf of office, every shed and 3.0M of 3.4M sf of flats, so the street's desk
 * (which skips owned deeds) was sampling a remnant, while the owners' path
 * started 0-5 redevelopments a decade. Vacant lots ran out (312 buildable at
 * year 10, 43 at year 80), office starts fell to ~0.3% of stock a year with
 * real office rent rising 2.3%/yr, and sheds sat 16-21% empty on land that
 * paid for offices, owned by firms whose rule never asked. With this test,
 * same seed: owners started 55-176 replacements a decade from year 50, 59 of
 * them sheds to offices in years 70-80; office stock at year 80 23.8M sf
 * (was 13.9M), shed vacancy 0.7-9% (was 16-21%).
 *
 * The test is the one `tickTeardowns` applied: the best replacement the site
 * takes, every use and every height on the ladder, against what the standing
 * building is worth as a building (`redevelopmentBasis`), on the owner's own
 * margin, beliefs and money (firmHurdle) — a builder firm's the same as any
 * other's (step 7 PR 7.22).
 */
export declare function ownerRedevelopment(s: GameState, parcels: ParcelTable, r: Rival, bbl: string, rec: NonNullable<ReturnType<typeof resolveRec>>): {
    use: BuiltClass;
    plan: DevPlan;
    h: number;
} | null;
export declare function tickIndustrialExit(s: GameState, parcels: ParcelTable, bbls: string[]): void;
/**
 * SURPLUS EXIT FOR EVERY CLASS — the down half of the cycle finally has a door.
 *
 * A building that stops paying its keep leaves the market in life: demolition
 * with no replacement pro forma, abandonment, the land bank. US cities remove
 * roughly half a per cent of stock a year all-cause; a city in genuine decline
 * clears 1–2%/yr for decades (Detroit, Youngstown). This engine had that valve
 * for industrial only (`tickIndustrialExit`), so a secular office or housing
 * glut was an ABSORBING STATE: measured on the 80-year campaign, one seed sat
 * ON the 0.45 cityVac clamp for 23 straight years with true vacancy ~56%,
 * concessions pinned at their cap for 38 years, and the stock fell 3% while
 * the demand pool fell 45%. The 0.45 clamp, the concession cap and the
 * cap-rate ceiling were all load-bearing over exactly this hole (CLAUDE.md
 * fake #5, three times over) — the rails were standing in for the wrecking
 * ball.
 *
 * The decision here is the one an owner of a dead building actually makes —
 * a carrying-cost decision, NOT a development hurdle. Demolition-for-
 * replacement stays in `tickTeardowns`; this clears EMPTY surplus in a market
 * that has been deep over natural for years, one worn old low-demand building
 * at a time, on its own RNG channel so the main dice never re-roll.
 *
 * Gates, in order: the landlords must have CAPITULATED, and for years (the
 * signed package at its deepest for two years, market.ts tickCapitulation —
 * owners wait, then concede); the surplus is the empty floor past the class's
 * own churn (`residenceVac`), so clearance can never cut into space tenants
 * are using; and the building cleared is one worth more as a cleared lot than
 * as a building (`worthMoreCleared`). Until 2026-11-08 the first two read 5
 * points over a "natural" vacancy and the stock past it. The pace scales with how much of the
 * stock is surplus — a 50%-empty market clears ~5–6 buildings a year, a
 * marginally-soft one almost none — which is the historical range, cited
 * above, not a balance choice.
 */
export declare function tickSurplusExit(s: GameState, parcels: ParcelTable, bbls: string[]): void;
/**
 * THE STOCK NOBODY CAN POINT AT LEAVES TOO (2026-10-15).
 *
 * The market's inventory is the island's buildings plus, in a town that opened
 * with a class under 7.8% of its floor space before 2026-12-22 (`stockFromParcels`
 * counts only what stands since), a regional floor: the
 * mainland sheds and strip retail the island's tenants also take. The two exit
 * valves above demolish MAPPED buildings, so the floor's share of a glut had no
 * door: measured on one seed, a town whose logistics and apparel base emptied
 * its sheds sat on the 0.45 vacancy clamp for fifteen years with 482k sf of
 * industrial stock of which 18k stood on the map. Mainland sheds are cleared
 * and converted like any others — SoHo and Tribeca lofts, Brooklyn's
 * waterfront, the Rust Belt's land banks.
 *
 * Same gates as the all-class valve (capitulated for two years) and the same
 * surplus (empty past the class's own churn, never into occupied space), on
 * the off-map share of it only; no building to weigh against its lot. The pace is proportional to how empty the class is: a market 40%
 * empty retires ~5%/yr of its off-map stock, the clearance rate of a city in
 * genuine decline (Detroit, Youngstown); a shallow glut almost none. No dice.
 */
export declare function retireOffMapSurplus(s: GameState, parcels: ParcelTable, bbls: string[]): void;
export declare function tickCityGrowth(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null): void;
/** tickCityGrowth's deliveries: every city job whose month has come opens, and goes to whoever built it. */
export declare function tickDeliveries(s: GameState, parcels: ParcelTable): void;
/** Every living firm with a team reviews its sites (firmDevReview), in turn from a different firm each month. */
export declare function firmDevReviews(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null): void;
/**
 * WHAT AN ASSEMBLED SITE COSTS, AND FOLDS THE LOTS IN (the caller puts
 * `s.merged` back). The site's own owner asks what its lot is worth alone;
 * each neighbour is priced at what its holder is expected to take
 * (`expectedHolderPrice`, the price devScheme's assembly test charged: the
 * better of its income as it stands and its own residual, until step 5's
 * holders' floors are live); then the filing, the same survey, title and
 * counsel the player pays (actions.ts mergeCost). Whatever the bigger site is
 * worth beyond that (the plottage) is the builder's to earn.
 *
 * Step 7 PR 7.14 removed the holdout premium (ASSEMBLY_PREMIUM, a fifth on
 * the neighbours' asks [K]): a holder's price is its own floor, and what the
 * last owners on a block know is in it once the floors price the builder's
 * scheme — not a constant on top. ASSEMBLY_MAX_KIDS and ASSEMBLY_NEAR went
 * with the shop's look that read them: a neighbour joins a firm's scheme
 * while its marginal surplus is positive (devScheme).
 */
export declare function assembledLandBasis(s: GameState, parcels: ParcelTable, bbl: string, kids: string[]): number;
/**
 * WHAT A SCHEME MAKES ITS DEVELOPER — the build desk's profit line
 * (ui/kit/scheme.ts deskScheme reads this): the finished building's value
 * at the exit yield (its stabilised NOI capitalised, as the plan's lender and
 * land residual read it) less the money that goes in, land and all, and the
 * income it forgoes while it lets. A firm ranks one site's tiers on it.
 */
export declare function tierProfit(p: DevPlan): number;
/**
 * SOLD THE DAY IT OPENS: the finished scheme, empty but for a tenant signed before the start, at the appraisal the engine
 * gives a building you own (dev.rs opening_value), on today's market. `leased` its share let that day (0 to 1), `sellPct`
 * what selling takes of a price, %. `site`: what a builder pays for the lot with the finished building on it leased, and
 * `siteShare` how much of the step up to that buyers pay. `reuse`: a conversion.
 */
export declare function openingValue(s: GameState, parcels: ParcelTable, bbl: string, plan: DevPlan, reuse?: boolean): { value: number; leased: number; sellPct: number; site: number; siteShare: number } | null;
/**
 * ...AT WHAT A BUYER PAYS FOR ITS PLANT (2026-12-04). The exit yield is the
 * cap index's, read off trades of the market spec; a buyer of this building
 * deducts its own capital plan (propmarket.ts valueTo, `cx`), which runs with
 * how fast its plant wears (specWearMult). So the scheme is worth its NOI
 * over the exit yield plus the plan it needs beyond the market spec's —
 * dearer for a Value box, cheaper for Trophy bones — the same deduction
 * every bidder makes, read once. Zero at the market spec.
 */
export declare function reserveGap(p: DevPlan): number;
export declare function canvass(s: GameState, parcels: ParcelTable, bbls: string[], r: Rival, n: number): string[];
/**
 * THE PLANS ON FILE, AS THE MONTH'S PUBLIC RECORD SHOWS THEM (step 7 PR
 * 7.06). A scheme decided and not yet started is a site under contract, its
 * building to start the month the contract closes (Dodge's planning reports
 * list them), and every study counts "proposed" beside "under construction". This
 * reverses 2026-10-13, which hid them (see developerLook).
 *   filed_k   = the town's `cityPlans` by lead class, plus the player's open
 *               offerings (an offering is a filing: parity)
 *   filedAt   = the same by lot, so a study leaves its own scheme out
 *   planRho_k = (started + 1) / (started + walked + 1) over the plans of
 *               class k resolved in the trailing lead window [D]: the prior
 *               that a permit counts in full (1 before any has resolved) kept
 *               as ONE observation beside the town's own record, not thrown
 *               away at the first [K: one pseudo-count, the least weight a
 *               prior can carry]. As a bare ratio it flipped from 1 to 0 on a
 *               single walk-away: seed 7919 month 21, five industrial plans
 *               walked at once and 314k sf still on file stopped counting,
 *               the class's forward vacancy fell 14.3% -> 5.7% in a month and
 *               every shed residual's NOI rose 11-12% with it.
 * A snapshot once a month, like `econ.pipeline` (supply.ts syncSupplyViews):
 * a plan decided this month reaches the others' studies next month, so no
 * look depends on the order the month's looks ran in.
 */
export declare function syncFiledPlans(s: GameState): void;
/**
 * THE COMMITTED SCHEMES COME DUE (step 7 PR 7.12). A plan's commitment is a
 * land contract with the lot's holder closing at the start (developerLook).
 * At its closing, 3 months on, the firm re-reads the scheme on today's numbers:
 *   B = its own residual for the land at its bar (its limit, as at signing),
 *       or nothing if no desk will lend and it cannot fund it alone;
 *   W = the lot's worth to it held for a later start (propmarket.ts
 *       bankerHoldValue, waiting only: Titman 1985);
 *   S = what the lot fetches today (its land basis).
 * It closes iff max(B, W, S) >= price - deposit: the deposit is sunk, so it is
 * the rest of the price that has to be worth paying; otherwise it walks and the
 * deposit stays with the holder. Once the lot is its own it starts iff
 * B >= max(W, S); otherwise it keeps the lot, which joins its own book (and
 * its own reviews). A plan with no contract (no holder on record, an
 * assemblage, or a save from before 7.12) starts on the same test and is
 * otherwise dropped. This replaces SHELVE_AT 0.97 [K] and its stretch term:
 * the deposit and the price are what a squeeze is measured against.
 */
export declare function breakCommittedPlans(s: GameState, parcels: ParcelTable, adjacency: Record<string, string[]> | null): void;
export declare function equityStretch(s: GameState): number;
/**
 * `equityStretch` WITHOUT TOUCHING THE MEMORY — for a screen. The monthly
 * memory lives on the econ and is written the first time a builder asks each
 * month, so a desk that asked first would move it (at month 0 it would start
 * the memory a month early) and every later start in town would depend on
 * whether the player had opened a desk. This returns the same number and
 * writes nothing.
 */
export declare function equityStretchPeek(s: GameState): number;
/**
 * WOULD ANYBODY IN THIS TOWN BUILD THIS PLAN? (F9, 2026-11-28; PARITY_PLAN:
 * one rulebook.) The Build desk's verdict is the merchant's 17% margin
 * (`developmentHurdle`, DEV_MARGIN) — but no city builder decides on that
 * margin alone. Each reads the same `planDevelopment` numbers at its OWN
 * margin (step 7 PR 7.13: no anonymous merchants any more; only firms with
 * a free place in their development team, devTeam.ts hasFreeSlot): each
 * named firm at its style's (firmHurdle —
 * an owner-user 0-5%, a REIT a 100-200bp spread, a vulture 25-35%). A
 * builder firm reads it on the same test (step 7 PR 7.22: the shop habits —
 * value/cost floor, bar, outlook — and its own screens are gone).
 * Measured on seed 12007 (months 1-18), six of seven city starts planned at
 * a desk hurdle of 0.85-0.98: buildings the desk called "Does not pencil"
 * that a builder in town broke ground on.
 *
 * So this asks the city's own test of the player's plan, with nothing new:
 * the street, `streetRead` (rivals.ts streetHurdle), beliefs included.
 * `h` is the best read (>= 1: somebody builds it; -Infinity: no builder
 * here could take it), `who` that builder (null when none would), `vc` the
 * plan's value over its basis.
 *
 * Pass the plan at the desk's full advance — what a builder on the desk's
 * money underwrites. It judges the player's massing, spec and land; a shop
 * would plan its own (risk stated, F9 design: the basis ran within 4%).
 * It writes nothing (equityStretchPeek; no rng; no cache on the state), so
 * a screen may call it; it is a dozen hurdles, not a pro forma, but it is
 * still one call per scheme on screen, never inside a sweep.
 */
export declare function townBuilderRead(s: GameState, parcels: ParcelTable, _bbl: string, plan: DevPlan, use: DevUse): {
    h: number;
    who: string | null;
    vc: number;
};
export declare function seedOpeningPipeline(s: GameState, parcels: ParcelTable, bbls: string[]): void;
/**
 * HOW SMALL AND HOW LARGE A SPACE CAN BE.
 *
 * Setting the unit count is a real programming decision and it has physical
 * bounds. You cannot put ten shops in three thousand square feet — a shop
 * needs frontage, a lavatory, a back of house and a door onto the street, and
 * two thousand feet is the floor for any commercial tenancy. Nor can you sell a single
 * "unit" that is an entire two-hundred-thousand-foot tower and call it a
 * building of one: at the top end you are describing a single-tenant
 * headquarters, which is a real product and a rare one.
 *
 * Flats are the tightest band in the book, because a flat is a flat: a studio
 * is about four hundred and fifty feet and anything past two thousand is a
 * penthouse, not a unit type you programme a whole building around.
 */
export declare const SUITE_BOUNDS: Record<BuiltClass, {
    min: number;
    max: number;
    typical: number;
}>;
/** The legal range of unit counts for a given amount of floor area in a use. */
export declare function unitRange(useSfArea: number, use: BuiltClass): {
    min: number;
    max: number;
    typical: number;
};
/**
 * A unit count, turned back into the sf-per-space the engine actually uses,
 * clamped to what is physically possible.
 */
export declare function suiteSfForUnits(useSfArea: number, use: BuiltClass, units: number): number;
