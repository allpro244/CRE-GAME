import { MIN_COVERAGE, maxRetailShare } from "@/shared/proforma";
export { MIN_COVERAGE, maxRetailShare };
import type { BuildGrades, ParcelRecord } from "@/data/types";
import type { BtsCommitment, BuiltClass, Contract, DevUse, Econ, UseMix } from "./types";
import { type ProductKey, type ProductSite } from "./products";
import { noiLines } from "./value";
/**
 * THE LENDER'S MINIMUM UNDERWRITING VACANCY [S], flats. A multifamily loan
 * is sized on the greatest of a floor, the property's actual vacancy, the
 * appraiser's and the submarket's: "physical vacancy should generally be
 * underwritten to the greatest of: 5%; the subject's current actual physical
 * vacancy; the physical vacancy as determined by the appraiser; REIS vacancy
 * (submarket or vintage support)" (Freddie Mac Multifamily, SBL Update, send
 * date 28 June 2024, "Underwritten Vacancy Rates"; read 2026-11-08). An
 * institutional convention of the desk, not a market's norm: it sizes a loan
 * (the advance's value test in `developmentProForma`) and nothing else — no
 * rent, concession, appraisal, land bid or decision to build reads it. The
 * cited rule is the agencies' multifamily one, so only the flats' share of a
 * scheme is sized on it; no commercial floor is applied (none verified).
 */
export declare const LENDER_MIN_UW_VACANCY = 0.05;
/**
 * A PROGRAMME, not a class. You do not build "mixed use" — you build shops at
 * grade with offices and flats above, and the budget is the sum of those three
 * jobs. "mixed" here is shorthand for a canonical stack, and the whole of what
 * it means is the mix below: cost, rent, lease-up, lender appetite and
 * neighbourhood effect all follow from the components.
 */
/**
 * WHAT IT COSTS TO TAKE A BUILDING DOWN to clean dirt: about $14/sf of
 * standing floor area at the cost index (abatement, demolition, haul-off;
 * NYC interior-demolition-and-wreck bids run $10-20/sf), and never less than
 * a mobilisation of $60,000. One number for everyone: the player clearing a
 * site (dev.ts demolish) and a pro forma that knocks down what stands on its
 * lot (rivals redeveloping) used to price the same wreck at $14 and $12.
 */
export declare function wreckCost(bldgArea: number, costIdx: number): number;
export declare const MIXED_STACK: UseMix;
/**
 * HOW MUCH OF THE LOT A NEW BUILDING MAY COVER, BY USE — one limit, read by the
 * Develop desk and the land residual alike.
 *
 * The desk let every use cover 90% of the lot and the residual held offices
 * and flats to 70%, so the desk's land value ran 1.2-1.9x the market's and a
 * lot bought at the residual planned at 1.02-1.07 instead of 1.00 (ECONOMY.md,
 * small-lot diagnosis). One quantity, two answers. The plate here is one
 * footprint carried the full height, so each limit is the share of the lot a
 * typical building of that use actually covers, not the ground floor alone.
 * Facts about codes, with the reading taken stated:
 *
 *   flats       0.70  NYC Quality Housing maximum lot coverage for an interior
 *                     lot is 60-70% (R6 60, R7 65, R8-R10 70; ZR 23-153 as it
 *                     stood before 2024); light-and-air and rear-yard rules hold most
 *                     codes to 60-80%. The top of the interior range.
 *   offices     0.80  Commercial districts carry no coverage cap on a
 *                     commercial building, but above the first storey a 20 ft
 *                     rear yard is required (ZR 33-26): 80% of a 100 ft deep
 *                     standard lot. Full-lot is a base, not a building — a
 *                     tower over it sets back further (C5/C6 tower coverage
 *                     40-50%, ZR 33-45), and the player can draw that lower.
 *   shops       0.85  One and two storeys. The ground floor may run to the lot
 *   sheds       0.85  line (rear-yard permitted obstruction, ZR 33-23 / 43-23)
 *                     and the second storey takes the rear yard; sheds give
 *                     up yard to loading berths (ZR 44-50) rather than light.
 *                     A judgement between the two, the residual's long-standing
 *                     figure.
 *
 * A programme is held to the strictest use in it that stacks: one plate runs
 * the full height, so flats over shops take the flats' rear yard.
 */
export declare const MAX_COVERAGE: Record<BuiltClass, number>;
/** The site coverage a new building of this programme may take. */
export declare function maxCoverageFor(use: DevUse, mix?: UseMix): number;
/**
 * YOU DECIDE THE STACK.
 *
 * "Mixed use" used to mean one canonical 15/45/40 building and nothing else,
 * which is not a programme — it is a preset. A developer picking mixed use is
 * making the most consequential decision on the site: how much retail the
 * frontage will actually carry, whether the middle is offices or flats, and
 * what that does to the cost, the exit cap and the lender's appetite. All of
 * which already fall out of the mix; there was simply no way to choose it.
 *
 * The custom split is normalised and floored — a leg under three per cent is
 * not a use, it is a lobby — and the canonical stack remains the default so
 * the decision is opt-in rather than homework.
 */
export declare function normalizeMix(m: UseMix): UseMix;
export declare function devMix(use: DevUse, custom?: UseMix): UseMix;
export declare function dominantOf(mix: UseMix): BuiltClass;
/** Weighted average of a per-use number across a programme. */
/**
 * WHAT THE MARKET LETS IN A MONTH, sf: every foot a tenant moved into, new
 * leases only. By the flow identity, move-ins = move-outs + net absorption:
 * the occupied stock times the share its tenants actually handed back over
 * the last two years (`turnoverYr`, streetRolls `turnMeas`), plus the
 * trailing year's net take-up (`absorb12`), a twelfth of each. Both are what
 * the market did, not what it usually does. (Why not the comp books: for
 * offices and shops they agree — seed 11, years 1-8, office new-lease comps
 * 50-71k sf a month against 36-69k by the identity, shops 14-28k against
 * 16-25k — but the flats' book keeps only its last 400 lettings, which binds
 * every year (28k sf a month recorded against ~90k moving in), and the sheds'
 * comps miss the off-map half of the class that lets too.)
 */
export declare function grossLettingsMo(e: Econ, u: BuiltClass): number;
/**
 * HOW LONG A NEW BUILDING TAKES TO LET, months, read off the market's own
 * lettings (no "ordinary" market to scale from). A tenant shopping picks among
 * the space on offer, so a building wins lettings in proportion to its share
 * of it — fair share, capture 1 — and its empty feet fall as
 * dV/dt = -L V / A: they decay with time constant A / L, which is also the
 * months of full rent the lease-up loses (the integral of the decay).
 *   A — the space on offer when it opens: `vacOf(u)` (the vacancy it opens
 *       into) over the stock then — with `ahead`, the pipeline and this
 *       building's own feet, which `forwardVacancy` already counts as vacant,
 *       less the share of them pre-let; without (a building already standing
 *       in the stock) the stock as it is; for a building ahead, plus space
 *       offered for sublet (no street firm takes a sublet, so a standing
 *       building's clock leaves it out).
 *   L — gross lettings a month (`grossLettingsMo`).
 * Never shorter than one turn of a suite (`reletMonths`: make-ready and a
 * tenant's search): the physical minimum.
 */
export declare function leaseUpMonthsOf(e: Econ, u: BuiltClass, ownSf: number, preLet: number, vac: number, ahead?: boolean): number;
/**
 * THE COMMISSION ON LETTING ONE FOOT OF EMPTY SPACE, $/sf (2026-12-14), at an
 * effective rent of `effRentPsf` a year: a leasing exclusive's EXCLUSIVE_FEE
 * (leasing.ts, sourced there: the top of the 4-6% of aggregate base rent the
 * trade charges) on the FACE rent — the effective rent grossed up by the
 * market's package (space.ts packageOf) — over the market's lease term for
 * the use (market.ts LEASE_TERM_M). Flats let on a year's lease without a
 * broker. The fit-out is not here: the effective rent is what the street's
 * leases net after the package, so the allowance is already out of the rent
 * the space is valued on (see the lease-up reserve below).
 *
 * ONE LAW FOR WHOEVER LETS THE SPACE. A developer's pro forma reserved it on
 * every open foot; the street's bidders (propmarket.ts valueTo), the firms'
 * plans (plans.ts streamOf) and the appraiser (value.ts) charged nothing for
 * the same empty feet once the building stood — so a building delivered
 * empty sold for its stabilised value less only the rent lost while it let,
 * and the commission its buyer would pay was nobody's (tools/mdga/empty-flip.mjs).
 */
export declare function letCommissionPsf(econ: Econ, u: BuiltClass, effRentPsf: number): number;
/** The same clock across a programme: each use lets in its own market (`ownSf` is the whole building's rentable feet). */
export declare function leaseUpMonths(e: Econ, mix: UseMix, ownSf: number, preLet: number, vacOf: (u: BuiltClass) => number, ahead?: boolean): number;
/**
 * THE SHARE OF A STABILISED BUILDING THAT IS BETWEEN TENANTS: its own movers
 * times how long a turned suite sits dark (market.ts `betweenTenantsSf`, per
 * occupied foot). A building at fair share runs at its market's vacancy, and
 * never fuller than its own turnover allows — `forwardVacancy` is floored at
 * zero, a queue's arithmetic, not a building.
 */
export declare function stabilisedVacancy(e: Econ, u: BuiltClass, fwd: number): number;
export declare function overMix(mix: UseMix, f: (u: BuiltClass) => number): number;
/** How much of a programme carries genuine leasing risk before it is built. */
/** Share of the job that can take a named commercial pre-let. Industrial is
 *  named-tenant space too — excluding it made every shed open empty no matter
 *  how tight the market was while the shell went up. Flats still lease after
 *  C of O, not off a hole in the ground. */
export declare function specShare(mix: UseMix): number;
/**
 * THE CONTRACT.
 *
 * Cost-plus is cheaper on paper and leaves you holding the bag: the price
 * moves with the market between groundbreak and topping out, and every change
 * order is yours. A guaranteed maximum price costs four points more and buys
 * the contractor's balance sheet — escalation stops being your problem and
 * most overruns die at the GMP line.
 *
 * In a boom, when costs are running, the GMP premium is the cheapest money on
 * the board. In a flat market it is four points of nothing. Reading which one
 * you are in is the job.
 * [S~] What the GMP buys is chiefly the contractor's contingency, typically 3-5%
 * of contract value (Custom Builder, "Is a GMP contract right for you"; Rabbet,
 * "Cost-plus vs GMP").
 */
export declare const CONTRACT_PREMIUM: Record<Contract, number>;
/**
 * Construction lenders underwrite lease risk, not blueprints, and they
 * underwrite it in a straight line: the more of the building that is already
 * spoken for, the more of the cost they will fund. Spec commercial in a
 * recession gets nothing at all. Residential and industrial carry less lease
 * risk because the space is fungible.
 */
export declare function constructionLtc(mix: UseMix, phase: string, creditIdx: number, appetite?: number): number;
/**
 * THE CONSTRUCTION DESKS.
 *
 * Alden wrote every construction loan in this town by fiat, which made the
 * most dangerous paper in banking the one loan you could not shop. Three desks
 * quote it now, priced off the same balance sheets everything else reads: the
 * hometown bank writes small jobs cheaply for names it knows and stops at its
 * hold size, the regional remains the volume desk, and the debt fund will
 * finance a hole in the ground in any market — at fund prices, which is the
 * whole business model. Personality is not invented here: appetite comes off
 * each desk's capital, the relationship discount off the same file the perm
 * quotes read, and a desk in receivership quotes nothing at all.
 */
export interface ConstructionQuote {
    lender: string;
    ratePct: number;
    ltcMax: number;
    points: number;
    open: boolean;
    why?: string;
}
export type ConstructionDesk = {
    name: string;
    spread: number;
    points: number;
    scale: number;
    cap: number;
    holdShare?: number;
    fund?: boolean;
};
export declare function constructionDesks(): ConstructionDesk[];
/**
 * What a lender sets aside to carry a construction loan to delivery.
 *
 * Average outstanding across an S-curve draw is a bit over half the
 * commitment; the 1.16 gross-up covers interest compounding on itself and the
 * schedule contingency every lender builds in, because a job that opens four
 * months late still has to be carried for those four months.
 */
export declare function reserveFor(commitment: number, ratePct: number, months: number): number;
/**
 * THE SPECIFICATION PREMIUM.
 *
 * A budget building and a trophy building on the same lot are not the same
 * project, and the difference is mostly hard cost: the curtain wall, the
 * floor-to-floor, the lift count, the lobby, the plant. Roughly thirty per cent
 * either side of market standard, which is about the real spread between a
 * value-engineered box and a building people want their name on.
 *
 * What the money buys is in `condCeiling` and it is PERMANENT — the building
 * ages more slowly and keeps a higher ceiling forever — plus a better roll,
 * because the tenants who pay the top of the market will not take space in a
 * building that leaks.
 */
export declare const specCostMult: (spec: number) => number;
/**
 * A BUILDING BUILT PART BY PART (BUILDING_QUALITY_PLAN.md PR 12): each part's
 * share of hard cost (value.ts GRADE_SHARE, UNIFORMAT splits [S~]) at its own
 * grade's multiplier. Five equal grades are exactly `specCostMult`: all
 * Premium +15.5%, all Trophy +27.9%, as before.
 */
export declare function gradesCostMult(g: BuildGrades): number;
export declare const clamp01: (x: number) => number;
export declare function farMaxFor(rec: {
    farMaxComm: number;
    farMaxRes: number;
    zoneDist?: string;
}): number;
/**
 * THE GROUND FLOOR IS SHOPS, AND THAT IS WHERE URBAN RETAIL COMES FROM.
 *
 * Nobody builds a parade of standalone shops in a city with land worth
 * building on — they build the offices and the flats the market wants and put
 * the retail at grade underneath, because the ground floor of a tower is worth
 * more as a shop than as a lobby and the tenants upstairs want somewhere to
 * buy lunch. Almost all the retail floor space added to a dense city in the
 * last century arrived this way.
 *
 * The model had every piece of this and never joined them. `MIXED_STACK` put
 * 15% retail in a building only when a developer explicitly chose "mixed";
 * `capRetail` and `maxRetailShare` already knew retail is a ground-floor thing
 * capped at two plates. But an office or a housing programme carried no retail
 * at all, so the only shops the city ever built were standalone ones — capped
 * at two storeys, and therefore tiny. Measured over fifty years: 27 retail
 * groundbreakings averaging 13,300 sf, against office at 70,200. Retail stock
 * grew 0.04%/yr.
 *
 * MORE LAND DOES NOT FIX THAT, and it was worth checking before building
 * anything, because it was the obvious first idea. The size dial IS more land.
 * Retail stock growth over fifty years: -0.12%/yr on a Hamlet, -0.04% on the
 * standard island, +0.05% on a Great City, and +0.04% on a Great City opened
 * at 42% vacant — four times the island and half again the dirt, and the line
 * does not move. It was never a land constraint. It was a form constraint.
 *
 * THE SHARE IS ONE FLOOR OUT OF N, which is the mechanism rather than a
 * number: a four-storey walk-up is a quarter shops, a forty-storey tower is
 * two and a half per cent, and it falls out of the geometry with nothing to
 * tune. The 1.25 is real — a retail ground floor is taller and deeper than the
 * plates above it, typically 18-22 feet against 11-14, so it is worth more
 * than its share of the stack.
 *
 * IT IS NOT EVERY STREET, AND NOT EVERY MARKET — AND THE DEVELOPER ASKS WHICH
 * PAYS (2026-11-22). The ground floor goes to shops where a shop is worth more
 * there than the alternative (flats at grade, or an office tower's lobby):
 * each valued the way the pro forma values
 * anything — the market's effective rent at this address (`locationRentMult`:
 * retail is the most location-sensitive rent there is, so footfall is in it),
 * let at its stabilised occupancy, capitalised at the class's market cap
 * (`capRate`), less the income the space gives up while it lets (its own
 * lease-up clock, `leaseUpMonthsOf`, a sliver of its market) — and then what
 * the foot leaves after the margin and the cost of building it: the retail
 * residual against the flats', or against nothing for a lobby. This replaced a
 * demand-score cut at 38 (unsourced), a share scaled by how slowly shops let
 * against one turn of a suite, and a share scaled by the retail/lead rent ratio
 * against the two classes' OPENING ratio — a norm, the year-one relationship
 * standing in for what a shop pays today.
 */
export declare function withStreetRetail(mix: UseMix, floors: number, rec: ParcelRecord, econ: Econ, force?: boolean): UseMix;
export declare function inResidualScope<T>(rec: ParcelRecord, econ: Econ, fn: () => T): T;
/**
 * AND THEY DO NOT STACK INSIDE A MIXED BUILDING EITHER.
 *
 * The two-storey cap was enforced on the pure-retail PROGRAMME — a label —
 * and never on the retail floor AREA. So a mixed-use building dialled to a
 * high retail share sailed straight past it. Measured across 400 vacant lots:
 * at the default 15/45/40 stack, untouched by the player, 55 plans breached
 * the cap and the worst carried nine floors of shops; at a 50% dial every
 * single plan breached; at 100% the worst was a sixty-one storey shop, thirty
 * times over, which delivered as class "retail", 61 floors, and tripped the
 * massing invariant in a live save.
 *
 * The cap belongs on the area: retail floor area may not exceed two floor
 * plates. Anything over that is redistributed to the other uses, because a
 * developer who cannot put shops on the ninth floor puts offices there — they
 * do not shrink the building.
 */
export declare function capRetail(mix: UseMix, floors: number): UseMix;
export declare function maxFloorsFor(rec: {
    farMaxComm: number;
    farMaxRes: number;
    lotArea?: number;
    lotFront?: number;
    lotDepth?: number;
}, coverage: number, use?: DevUse): number;
/** The height that pays best for a use on this lot (land/mod.rs best_heights); null where the use cannot be built. */
export declare function bestFloors(rec: Parameters<typeof maxFloorsFor>[0], use: DevUse): number | null;
/**
 * THE ZONING ENVELOPE OF A USE ON A LOT: every footprint a new building may
 * take, widest first, in whole percents of the lot, and the storeys the lot
 * carries at each (maxFloorsFor). The build desk draws its outline from this,
 * finds the widest plate for a height in it and reads the tallest scheme off
 * it, so the drawing, the dial and the priced plan are one reading.
 *
 * Whole percents are the desk's own unit (a draft stores coverage to two
 * places). Three loops used to walk the range by adding 0.01 or 0.05 in
 * floating point; the sum drifts, so a footprint could pass at 0.6500000001
 * and be stored as 0.65, where one storey fewer fits. The desk then drew nine
 * floors and the engine priced eight (measured 2026-12-08: 135 of 16,387
 * schemes on 400 lots).
 */
export declare function zoningEnvelope(rec: Parameters<typeof maxFloorsFor>[0], use: DevUse): {
    c: number;
    f: number;
}[];
export declare function asBuiltRec(rec: unknown, use: DevUse, sf: number, floors: number, spec?: number, mix?: UseMix): ParcelRecord;
/**
 * THE MARKET'S CONSTRUCTION TERMS — the volume desk, to a borrower it has no
 * history with. This is what a land buyer who is not you can borrow on, and so
 * what the dirt is priced against. It is `constructionQuotes`' regional row:
 * the bank's appetite is the one tickLenders publishes on econ, and the
 * relationship discount — which is yours, not the market's — is held at zero.
 * The credit cycle reaches it through `phase` and `creditIdx`, the space
 * market through the appraisal it lends against, and the rate through the index.
 */
export declare function marketConstructionQuote(econ: Econ, mix: UseMix, costTotal?: number): ConstructionQuote;
/**
 * ONE DESK'S QUOTE. `constructionQuotes` (dev.ts) reads each desk's appetite,
 * relationship and hold off the GameState and asks this; the market quote
 * above asks it with those held at neutral. One formula, two callers.
 */
/**
 * ONE PRICE FOR A CONSTRUCTION LOAN, %/yr: the desk's own live spread on
 * construction paper over the loan index (pricing.ts liveSpread — its
 * funding, its loss experience on construction loans, its rationing and its
 * pitch, published on econ.deskPx), the same law the player's quotes are
 * priced on (`deskQuote`). A named desk, or the regional volume desk. Every
 * construction coupon in the engine is this: rival takeovers of a stalled job
 * (rivals.ts) once carried a private flat spread (2.4, or 2.6 + 0.6).
 */
export declare function constructionRatePct(e: Pick<Econ, "indexRate"> & Partial<Pick<Econ, "deskPx">>, lender?: string, rel?: number, cls?: "construction" | "land"): number;
export declare function deskQuote(e: Econ, d: ConstructionDesk, mix: UseMix, costTotal: number, app: number, rel: number, maxCommit?: number): ConstructionQuote & {
    held: boolean;
};
/**
 * UNDERWRITING IS A FORECAST, NOT A MARK.
 *
 * A building planned today is let three or four years from now and sold
 * after that, so what it is underwritten on is the rent the trade expects then
 * and the yield it expects to exit at — not this month's print. `market.ts`
 * made that correction to the start decision first ("DEVELOPERS UNDERWRITE THE
 * RENT THEY EXPECT, NOT THE RENT THAT EXISTS"), and the land residual made it
 * next, with a measurement: underwriting dirt on spot rent capitalised at the
 * spot cap drew every seed down 83-93% over 50 years. The desk still read spot
 * — so at a peak the desk passed deals the tape priced as dear, and in a slump
 * the reverse, and the two disagreed by exactly the cycle.
 *
 * `rentExp` (a 21-month adaptive belief) is that expectation. It enters as a
 * ratio on the effective-rent index, so every per-parcel adjustment —
 * location, plate, condition, spec, corner — survives untouched and the NOI
 * stack is exactly `noiYr`'s. The bound is a guard on a ratio of two indices
 * that track each other; it is not meant to bind. COUNTED, NOT ASSUMED
 * (2026-11-22): every class every month, six runs (seed 12007 over ten years on
 * main, seeds 550991 and 12007 on each of the two pro forma changes, and 550991
 * over twenty-five years on main), 3,600 class-months — the rent belief never
 * left 0.83-1.16 against bounds of 0.55-1.75: zero binds. Guard, kept.
 * `rentMult` is the holder's peak scenario (value.ts).
 *
 * THE CAP IS THE MARKET'S (2026-11-28). A second belief, `capExp`, a
 * four-year memory of the cap, entered here as a ratio on the cap index. It
 * is retired (market.ts, "THE EXIT CAP A DEVELOPER UNDERWRITES IS THE
 * MARKET'S CAP", for the measurement): the cap index is already the deal
 * index read through a filter, and the owner's F9 rule is that the exit is
 * the market cap plus the tax load. So the overlay passes the cap through.
 */
export declare function underwritingEcon(econ: Econ, rentMult?: number): Econ;
/**
 * THE DIRT EARNS NOTHING WHILE THE BUILDING GOES UP.
 *
 * Land is paid for at the start and the building it carries is worth
 * something at the end, so the site's money is tied up for the whole
 * schedule. This used to be a flat 12% "the trade applies to land" with no
 * source, the same in 1981 and in 2021. It is now what holding the dirt
 * actually costs the developer, a year (2026-11-22):
 *
 *   - THE LAND LOAN on the share of the price a land desk advances: the land
 *     desk's own coupon (`constructionRatePct(…, "land")`: the loan index plus
 *     the desk's live spread on land paper, the same price the street's land
 *     loans carry) on the land loan's advance (`LAND_ADVANCE`).
 *   - THE DEVELOPER'S OWN CASH on the rest, at the loan index: what that cash
 *     would have earned in the safe asset. The risk of the scheme is not
 *     charged here — it is the developer's margin (DEV_MARGIN), which the
 *     residual already takes, and charging an equity hurdle on the dirt as
 *     well would count the same reward twice.
 *   - THE TAX AND INSURANCE on the dirt (`idleLandCarryRate`, value.ts): the
 *     lot is on the roll while the building goes up, as it is while it waits.
 *
 * So the carry moves with rates and credit, and with the council's levy.
 * It is not cash — the site is already paid for — so like the land itself it
 * sits in the basis the yield is measured on, not in the budget.
 */
export declare function landCarryRatePa(econ: Pick<Econ, "indexRate"> & Partial<Pick<Econ, "deskPx" | "taxMult">>): number;
/** A food retailer's total occupancy cost as a share of sales, median (Karabus survey: 2.43-4.88%, median 3.16%) [S]. */
export declare const GROCER_OCCUPANCY = 0.0316;
export declare function landCarryFactor(months: number, econ: Parameters<typeof landCarryRatePa>[0]): number;
/**
 * The exterior closure's share of a building's hard cost (RSMeans square-foot
 * models, division B20 "exterior enclosure": about 12-18% for mid- and
 * high-rise; 15% taken). A form with more wall per square foot pays for the
 * extra wall in proportion; the rest of the building does not change.
 */
export declare const EXTERIOR_CLOSURE_SHARE = 0.15;
export interface ProFormaInput {
    /**
     * The land residual's call (value.ts residualCore): it reads the totals and
     * not the NOI's line items, so those are not drawn (perf; `noiLines` on the
     * result is then undefined). Changes no number the residual reads.
     */
    lean?: boolean;
    use: DevUse;
    floors: number;
    coverage: number;
    contract?: Contract;
    spec?: number;
    /** grades by part (phase 5); `spec` is then their cost-weighted mean and the hard cost is priced part by part (gradesCostMult) */
    grades?: BuildGrades;
    custom?: {
        mix?: UseMix;
        bts?: BtsCommitment;
        groundRetail?: "auto" | "on" | "off";
        /** The massing is a structure already standing (a conversion, a takeover): no new-build coverage limit. */
        shell?: boolean;
        /** This project's hard cost against the market index — see `projectCostMult` (dev.ts). */
        costMult?: number;
        /**
         * This job's own tender, for the gross feet the scheme comes to
         * (contractors.ts tenderQuote, bound to the state by dev.ts
         * planDevelopment): the bid it would be let at today against the index
         * `econ.costIdx` carries. Absent, the job is priced at the tender a
         * typical builder expects for its size (contractors.ts
         * expectedTenderRatio: the land market's residual, which prices a typical
         * builder and not this one).
         */
        bidOf?: (gsf: number) => {
            gc: number;
            name: string;
            markup: number;
            ratio: number;
        } | null;
        /** A chosen building form (BuildingDesign.form): floor area kept and facade per sf, against the plain block. */
        form?: {
            retained: number;
            skin: number;
        };
        /**
         * A PRODUCT TYPE (products.ts): the scheme is that product's building on
         * its own site plan — one storey, the coverage its car park and truck
         * court leave, its own cost, lease, anchors and cap. `draw` is the demand
         * score of the anchor's trade area (dev.ts tradeAreaDemand), the address
         * an anchored centre's inline shops trade at.
         */
        product?: {
            key: ProductKey;
            draw?: number;
        };
    };
    /**
     * The floor area the scheme may reach, as FAR. The desk plans against the
     * legal envelope; the residual against what the city will actually permit
     * (value.ts, `infillShare`). A scheme the residual reports always sits
     * inside both, so the desk draws the same building from it.
     */
    envelopeFar?: number;
    /** The tax abatement to price (citygov.ts); omitted = the council's current one, null = none. */
    abate?: {
        pct: number;
        years: number;
    } | null;
    /** The construction desk's quote, sized on the pre-reserve cost. */
    quote: (mix: UseMix, preReserve: number) => ConstructionQuote;
    ltcWanted?: number;
    /** Land is priced as if vacant (appraisal practice): the residual skips demolition. */
    asIfVacant?: boolean;
    /**
     * Months from the decision to the start on site: a city developer's lead
     * (market.ts PLAN_LEAD_M), the land residual's buyer's; 0 (default) for a
     * start now. The market study reads to delivery, this plus the build
     * (step 7 PR 7.07).
     */
    leadM?: number;
    /** The holder's peak-rent scenario; 1 everywhere else. */
    rentMult?: number;
    /** underwritingEcon(econ, rentMult), when the caller prices many schemes on one lot. */
    uw?: Econ;
}
export interface ProForma {
    asBuilt: ParcelRecord;
    mix: UseMix;
    floors: number;
    coverage: number;
    gsf: number;
    rentable: number;
    hardCost: number;
    /** The tender the hard cost was struck on (custom.bidOf): the contractor and its markup over direct cost. */
    bid?: {
        gc: number;
        name: string;
        markup: number;
    };
    softCost: number;
    demo: number;
    contingency: number;
    leaseUp: number;
    anchorCost: number;
    costTotal: number;
    months: number;
    ltc: number;
    ltcMax: number;
    /** Which of the desk's tests set `ltcMax` (see LtcSizedBy). */
    ltcSizedBy: LtcSizedBy;
    ratePct: number;
    lender: string;
    points: number;
    commitment: number;
    interestReserve: number;
    pointsCost: number;
    /** Income not earned while the building lets, beyond what `leaseUp` already carries: in the denominator of the yield and the land's residual, not in the budget. */
    leaseUpForgone: number;
    /** Everything in the basis except the dirt: build, reserves, points. */
    nonLandBasis: number;
    /**
     * THE FACTS UNDER THE INCOME, BY USE, for a pro forma the player fills in
     * with its own market view (engine/yourStudy.ts): each use's rentable
     * feet, its operating cost a year and the share of it tenants pay back.
     * The same stack `noiLines` reads. Absent on a lean pricing.
     */
    useLines?: Partial<Record<BuiltClass, {
        sf: number;
        opex: number;
        recovery: number;
        street: number;
    }>>;
    /** The share of the building whose income is the market's (the rest is a signed build-to-suit or anchor lease). */
    marketShare: number;
    /** The empty floors' running cost and the unpaid coupon, already in the lease-up budget (`leaseUp`): not counted again in the income forgone. */
    leaseUpCovered: number;
    stabNoi: number;
    /** The market share's income stack, line by line (value.ts noiLines): adds up to the market part of `stabNoi`; a build-to-suit share is the difference. */
    noiLines: ReturnType<typeof noiLines>;
    /** The lease-up clock's e-folding months (`leaseUpMonths`): the building's empty feet decay as e^(-t/this). About 95% let at three of them. */
    leaseUpTauM: number;
    /** Bare exit cap, % — and the tax-loaded yield the mark and the hurdle use. */
    exitCap: number;
    /**
     * The same building's cap on TODAY's index, %. Equal to `exitCap` since the
     * exit is the market's cap (2026-11-28: `underwritingEcon` passes the cap
     * index through); kept on the plan so a screen can show which cap it is.
     */
    capToday: number;
    exitYieldPct: number;
    /** The landlord's tax in the first stabilised year after any abatement, and the abatement priced (citygov.ts). */
    taxYr1: number;
    abate: {
        pct: number;
        years: number;
    } | null;
    /** Land carry to completion, as a share of the land basis. */
    landCarryRate: number;
    bts?: BtsCommitment;
    btsShare: number;
    /** A product scheme: the type, its site plan, and the tenants signed before ground breaks (unnamed; dev.ts names them). */
    product?: {
        key: ProductKey;
        site: ProductSite;
        anchors: BtsCommitment[];
        draw?: number;
    };
}
/**
 * WHICH TEST SET THE MOST A CONSTRUCTION DESK WILL ADVANCE: its loan-to-cost
 * for the market and the borrower ("cost"), 75% of its appraisal of the
 * finished building at today's rents ("value", with that appraisal), what the
 * rent roll will cover when the loan has to be taken out ("takeout": the
 * share it expects let `afterM` months after delivery on the market's
 * lease-up clock `leaseUpM`, at `dscr`), or a signed lease it lends against
 * ("lease"). Nothing is computed from it; it is what the desk tells you.
 */
export type LtcSizedBy = {
    test: "cost";
} | {
    test: "lease";
} | {
    test: "value";
    value: number;
} | {
    test: "takeout";
    letShare: number;
    leaseUpM: number;
    afterM: number;
    dscr: number;
};
export declare function developmentProForma(rec: ParcelRecord, econ: Econ, o: ProFormaInput): ProForma | null;
