import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { BuiltClass, Condition, GameState, Rival, DevUse } from "./types";
import { type FirmMind, type PlanKind, type TargetBasis } from "./firmMind";
import { type DealView, type Underwriting, type Upkeep } from "./propmarket";
import { landRead, type Disclosure } from "./value";
import type { ProductKey } from "./products";
export interface PlanInputs {
    /** Its required return, % a year, and on what basis. */
    target: number;
    basis: TargetBasis;
    /** The loan it would put on: a share of the price, and the coupon, %. */
    ltv: number;
    rate: number;
    /** Years until it sells; null = it keeps the building. */
    years: number | null;
    /** The rent growth it underwrites in the first year, % (inflation and real). */
    growth: number;
    /** Months it believes the empty space takes to let. */
    letMonths: number;
    /** The cap rate it believes it sells at, %. */
    exitCap?: number;
    /** What it spends up front, $: deferred maintenance, programmes, the conversion, the demolition, its own fit-out. */
    capex: number;
    /** The stabilised income it underwrites, $/yr before property tax. */
    noi: number;
    /** A scheme it would build or convert to: use and size, and the margin on value its money needs over the months it is out. */
    scheme?: string;
    margin?: number;
    /** A scheme's cost past the price, $: the clearing and the building, which the firm funds after it buys (firmLimit's funding test). */
    build?: number;
}
export interface PlanValue {
    plan: PlanKind;
    /** What the building is worth to this firm under this plan, $: the most it could pay and still earn its target. */
    value: number;
    /** One line: "lease up and sell in 2029 at 6.4%". */
    label: string;
    inputs: PlanInputs;
}
/**
 * WHO IS ASKING. A buyer's number is net of what buying costs it: the closing
 * (legal, title, diligence) and the new loan's points. An owner weighing its
 * own building pays neither to keep it, so the same plan is worth that much
 * more to it in use (sellerTerms) — the round trip's cost is why a building
 * does not change hands on a small difference of opinion.
 */
export interface PlanOpts {
    owner?: boolean;
    room?: Room;
    /**
     * AN OWNER'S CLOCK ON THE DEED (step 6.06, D4): the months it has already
     * held it (firmMind.ts deedHeldM) and the month its own fund's term ends
     * (deedEndM; undefined for evergreen money). A plan that sells then sells
     * at the end of what is LEFT of the hold, not a fresh one. A bid passes
     * neither: a buyer starts its hold the day it buys, on its current fund.
     */
    heldM?: number;
    endM?: number;
    /** Income plans only (INCOME_PLANS): what the building is worth let, as a cap-rate survey asks it (propmarket.ts capSurvey). */
    income?: boolean;
    /**
     * A SALE IT CANNOT PUT OFF (step 6.11): the price its plan's exit fetches,
     * in place of a buyer at the cap it believes. A fund in its extension keeps
     * a building only until the extension ends, and what it sells for then is
     * what a forced seller fetches (propmarket.ts forcedSalePrice), not what a
     * patient one would. An owner whose balloon it cannot refinance or pay
     * keeps it only to the balloon, and sells then at the duress outcome (step
     * 6.12, rivals.ts maturityWindow). With `endM`, the sale is at `endM` even
     * for a mind with no planned exit (sellYears). Read only by the plans that
     * sell.
     */
    exitPx?: number;
}
/**
 * THE PLANS THAT PRICE A BUILDING AS INCOME: keep it let, or let its empty
 * space. A price set by any other plan — tearing it down, converting it, a
 * company moving its own staff in, or putting it right first — is a price for
 * a different building or a different use, and is not evidence of what this
 * building's rent is worth. An appraiser does not use it as an income
 * comparable, and a cap-rate survey does not report it: a sale bought for
 * redevelopment is a land comparable, an owner-user's purchase prices the
 * cost of its own space, and a buyer that will spend on the building prices
 * the building as it will be — the comparable must share the highest and
 * best use and the physical characteristics, and what a buyer spends right
 * after buying is an element of comparison of its own (Appraisal Institute,
 * The Appraisal of Real Estate, 15th ed.); investor surveys report going-in
 * rates for stabilised buildings (PwC, RERC); MSCI RCA reports cap rates only
 * on income-producing sales, not development sites or vacant owner-user
 * buildings [S~]. Measured before this:
 * - teardowns and conversions (town, seed 7919, six years): trades won on
 *   them printed caps of 5.0-6.0% against 8.1-8.5% for those won to hold,
 *   and the cap read averaged the two;
 * - repositioning (city 4, 2026-12-03): from year four the value-add funds'
 *   reposition numbers led the broker's survey of office, at 7.0-7.9% on the
 *   building's income today against 8.0-8.7% for keeping it let. Each such
 *   print lowered the read, the read is the cap those funds sell at, and a
 *   lower exit cap raised their next number: the office read fell to
 *   0.3-0.6 points over the long rate by years 13-26 (2.5 on main), under
 *   every other class.
 */
export declare const INCOME_PLANS: ReadonlySet<PlanKind>;
/**
 * WHAT EVERY FIRM PRICING ONE DEED READS THE SAME (perf): the street's
 * permanent coupon at a kind's usual leverage (assetRate) and the lot's best
 * scheme (schemeOnSite). A caller pricing one deed for a room of firms, with
 * nothing in the state moving between them, makes one (newRoom) and passes
 * it on every firm's call; each firm reads the numbers it would have read
 * alone, once for the room instead of once a firm.
 */
export interface Room {
    bbl: string;
    perm: Map<number, number>;
    scheme?: {
        sc: ReturnType<typeof landRead>["scheme"];
    };
}
export declare const newRoom: (bbl: string) => Room;
/**
 * HOW FAR APART FORECASTERS ARE. The firm's optimism (a z-score drawn once at
 * founding, firmMind.ts) is its place in the spread of professional
 * forecasts; these are that spread's standard deviations.
 *  - Rent growth, one year out: across the IPF UK consensus panel the SD was
 *    0.3-1.3 points in calm years and 0.7 in Winter 2026; PwC's untrimmed
 *    respondent ranges (0-5% around 2.6% for CBD office, 4Q2017) imply 1.4-1.7
 *    at a range of about 3.3 SDs. One point [S].
 *  - Exit cap: two independent valuations of the same building differ by
 *    8.6% on average (Crosby, Lavers & Murdoch 1998), an SD of about 7.6% for
 *    one; MSCI's sale price against the last valuation, 7.6-9.7% (2023-25).
 *    7.6% of a 6.5% cap is half a point [D].
 */
export declare const FORECAST_SD_G = 0.01;
export declare const FORECAST_SD_CAP = 0.005;
/** The firm's own rate (assetRate) on its own mind: the off-market desk's napkin (offmarket.ts, step 6.14). */
export declare function firmAssetRate(s: GameState, r: Rival): number;
/**
 * The same law for any owner with a kind of money (firmMind.ts CAPITAL): a
 * private holder reads it too (holderFloor.ts), with no file of its own at
 * the desk (`spreadPp` 0). `spreadPp` is asked only for a levered target.
 */
export declare function assetRateOf(s: GameState, capital: FirmMind["capital"], basis: TargetBasis, premiumPp: number, spreadPp: () => number, room?: Room): number;
/**
 * THE FIRM'S OWN TILT on the class's growth, before its optimism and the
 * range guard: how far its read of its own evidence moves it off the street's
 * `cls`. Today's belief is cls + tilt, an equal-weight blend of the street's
 * view and the firm's raw own view cls + 2·tilt (step 9 §4.1 scores both).
 */
export declare function ownTilt(m: FirmMind, own: {
    g: number;
    dev: number;
}, cls: number): number;
/**
 * THE REAL RENT GROWTH IT BELIEVES, a share a year in year one, decaying at
 * GROWTH_DECAY (rent growth mean-reverts; propmarket.ts). The street's read
 * of the class and the submarket, moved by how the firm reads its own
 * evidence: a trend-follower (extrapolation > 0) leans the class's part
 * toward the growth it has seen in its broker's comps and its own rolls (what
 * it has seen says nothing different about the submarket, so that part
 * stays); a contrarian leans against today's rent level relative to its own
 * ten-year memory (beliefs.ts `dev`). Its optimism shifts the level by its
 * place in the forecasters' spread. No more growth than the rent at which a
 * rival would build next door allows (siteHurdle; DiPasquale & Wheaton ch.
 * 10): the whole real rise, b0 / kappa, is held under -ln(siteHurdle), which
 * is none at all where a builder already clears (siteHurdle >= 1) — the
 * same law valueTo reads.
 */
export declare function growthBelief(s: GameState, r: Rival, m: FirmMind, k: BuiltClass, locG: number): number;
/** Months a comparable sale is read for [S: Fannie Mae Selling Guide B4-1.3-08, closed comparables within the last twelve months; value.ts marketAdj reads the same window]. */
export declare const COMP_WINDOW_M = 12;
interface CompsCap {
    n: number;
    mean: number;
    varMean: number;
}
/**
 * THE CLASS'S REFERENCE CAP ON THE COMPS THIS PARTY HAS SEEN, % — its mean,
 * the effective number of prints and the variance of the mean; null with
 * fewer than two effective prints. Once per party, class and month (memo on
 * the state object and the tape's length).
 */
export declare function compsCapRead(s: GameState, who: Pick<Rival, "id"> & {
    name?: string;
}, k: BuiltClass): CompsCap | null;
/**
 * THIS PARTY'S CAP FOR THIS BUILDING AT GRADE q, decimal (on the income before
 * property tax, as the broker's survey reads it). The published read moved by
 * its own read of the class (its survey and broker, beliefs.ts) pooled with
 * the comps it has seen, at the building's own place on the grid. No product
 * premium and no optimism: those are the bidder's (exitCapOf).
 */
export declare function ownCapRead(s: GameState, who: Pick<Rival, "id"> & {
    name?: string;
}, rec: ParcelRecord, k: BuiltClass, q: number): number;
/** A finished scheme as a builder weighs it. */
export interface Finished {
    use: BuiltClass | DevUse;
    /**
     * years from breaking ground until it is built. The income it gives up while
     * it lets is charged once, where the scheme is costed (proforma.ts
     * leaseUpForgone: the land residual deducts it, the start test's yield on
     * cost carries it), not again as months the margin compounds over.
     */
    years: number;
    /** the market's exit yield on its stabilised income before tax, decimal (the cap, the product's spread and the owner's tax), and that tax alone */
    exitYield: number;
    tax: number;
    /** what keeping it costs beyond the tax (propmarket.ts schemeUpkeep) */
    upkeep: Upkeep;
}
/**
 * THE MARGIN ON MARKET VALUE THIS FIRM NEEDS TO BUILD A SCHEME. A firm that
 * builds to sell is paid the market's price less the cost of selling (the
 * broker and the transfer tax, as its lease-up sale pays): it needs its own
 * margin (buildMargin) on that. A firm that keeps what it builds — a REIT, a
 * developer that holds, a family office, an owner building its premises — is
 * paid the building's worth to IT: the stabilised income less its re-letting
 * capital, over its asset rate less the growth it believes plus the owner's
 * tax, the capital plan and the buyer's premia (propmarket valueTo's law, the
 * terminal every keeper's plan uses), so its margin on market value is that
 * one times the ratio of its own yield to the market's. One answer for every
 * caller: the bid on a lot (buildPlan), the start test (rivals.ts firmHurdle),
 * the frame it would finish (frameBid) and the teardown an owner weighs
 * (dev.ts ownerRedevelopment). A firm whose own yield is under the market's
 * can build for less than the market's price; that is a long-term holder's
 * edge, not a fault.
 */
export declare function builderMargin(s: GameState, r: Rival, f: Finished): number;
/**
 * THE GROWTH A FIRM UNDERWRITES ON A BUILDING IT HOLDS, as a level rate a
 * year: the contract bump and inflation over it (underwrittenGrowthPct) plus
 * its own decaying belief about the class and the submarket (growthBelief),
 * turned into the level growth that gives the same Gordon value at the
 * building's yield — the same reading builderMargin makes of what it builds.
 * The leverage test reads it: borrowed money is put to work at the
 * property's total return, going-in yield plus growth, and leverage is
 * positive when that beats the coupon [S: Geltner & Miller, Commercial Real
 * Estate Analysis and Investments, ch. 13, E[r_E] = E[r_P] + LR(E[r_P] - r_D)].
 */
export declare function heldGrowth(s: GameState, r: Rival, rec: ParcelRecord, yieldNow: number): number;
/**
 * `site`: the lot's worth to the firm as the land market prices it, waiting
 * its turn in the build queue (value.ts queueFactor); `start`: the same
 * scheme started by this firm now, with no queue to wait in — what a builder
 * committing to the lot can pay for it (dev.ts firmDevReview, step 7 PR 7.10).
 */
type SchemeOnSite = {
    site: number;
    start: number;
    margin: number;
    years: number;
    use: BuiltClass;
    gsf: number;
    noi: number;
    letM: number; /** What building it costs past the ground, on its own crews, $. */
    nonLand: number;
};
/**
 * THE FIRM'S OWN SCHEME ON A LOT (step 7 PR 7.08, read only: nothing acts on
 * it yet). `schemeOnSite` takes the market's winning use and gives up when
 * that use is outside the firm's box; a developer asks instead what it
 * would build here. For each use in its box that the zoning hosts, the
 * residual's own best scheme for that use (value.ts ResidualScheme.all
 * `scheme`, carried in the land memo) is priced on the firm's numbers — its
 * margin (marginAt), its beliefs, its crews' cost (edge.buildCost) — and the
 * best is its scheme. Heights are the residual's per-use envelope: no ladder
 * search.
 *
 * ASSEMBLY AS A PLAN. With the map (`parcels`, `adjacency`), each vacant
 * neighbour nobody holds is tried in bbl order: the merged site's own scheme
 * (value.ts landReadAsIf on the merged envelope) less the neighbour's
 * expected price (dev.ts expectedHolderPrice; the holders' floors once step 5
 * PR4 is live) and its wreck cost. A neighbour joins while its marginal
 * surplus is positive [D]; a bound skips it when the lot's own worth a foot
 * times the neighbour's area cannot cover its price.
 */
export type DevScheme = SchemeOnSite & {
    /** The market's winning use on the lot (landRead), for the agreement report. */
    winner: BuiltClass | null;
    floors: number;
    product?: ProductKey;
    /** Neighbours the scheme would assemble, and what each added net of its price and clearing, $. */
    kids: {
        bbl: string;
        price: number;
        surplus: number;
    }[];
};
export declare function devScheme(s: GameState, r: Rival, rec: ParcelRecord, map?: {
    parcels: ParcelTable;
    adjacency: Record<string, string[]> | null;
}): DevScheme | null;
/**
 * THE REPOSITIONING WORK ON A BUILDING (planValues' reposition plan, and the
 * work a firm then commissions, rivals.ts repositionDeed, step 6.19): every
 * part replaced (dev.ts PROGRAMS, BUILDING_QUALITY_PLAN.md PR 8), landing the
 * building where it opens under its ceiling (value.ts partNew), at the jobs'
 * own prices. The jobs run one after another, as a player's do (dev.ts
 * startProgram: one at a time), so the work takes the sum of their months [D].
 */
export declare function repositionWork(s: GameState, rec: ParcelRecord, condIdx: number, _catchUp: number): {
    q: number;
    spend: number;
    months: number;
};
/** The leased share NCREIF's NFI-ODCE counts a property as stabilised at [S: NCREIF Fund Index, ODCE inclusion criteria]. */
export declare const CORE_LEASED_MIN = 0.75;
/**
 * WHETHER THE FIRM'S MANDATE HAS ANY PLAN FOR THIS DEED (competitor rebuild
 * step 6.01): planValues' own gate (landGate, buildingGate), read off the
 * mind, the deed and the deal's view, before anything is priced. A firm it
 * turns away has no number — planValues returns no plan — so a round asks it
 * first and skips the pricing (propmarket.ts bidRound, landBidRound), with
 * the same answer. A building with no view given is not screened (the view
 * is planValues' own to work out).
 */
export declare function boxAdmits(s: GameState, parcels: ParcelTable | undefined, r: Rival, rec: ParcelRecord, view?: DealView | null, o?: PlanOpts): boolean;
/**
 * EVERY PLAN THIS FIRM'S MANDATE ALLOWS ON THIS BUILDING OR LOT, valued at its
 * own numbers, best first. Each plan asks its own question of the mandate: a
 * class it does not own, or a worn building a core fund would not touch, has
 * no hold, lease-up, reposition or occupy plan — but a builder may still
 * knock it down for a scheme it does build, and a converter turn it into
 * flats. Dirt a fund never buys has none. `view` is the deal's shared view
 * (bidRound's), or the building at its appraisal when none is given.
 */
export declare function planValues(s: GameState, parcels: ParcelTable | undefined, r: Rival, rec: ParcelRecord, view?: DealView | null, o?: PlanOpts): PlanValue[];
/**
 * A PRIVATE HOLDER'S OWN PLANS (competitor rebuild step 8, design D3): the
 * same library a firm prices with, run on the holder's kind of money
 * (firmMind.ts CAPITAL, mapped by holderLife.ts holderMind) and its own place
 * in that row (its founded premium and leverage). A holder is an owner, so
 * holding is always open to it (the owner clause), and its plans are its
 * row's income plans and repositioning: a family or a fund that already owns
 * a building keeps it let or puts it right; it does not buy sites or build.
 * It reads the street's view of rents and caps (no forecast of its own, no
 * outlook) and has no file of its own at the desk. Read only: nothing in the
 * month calls it yet (8.03); K_h is its best plan's value.
 */
export interface HolderMindView {
    capital: FirmMind["capital"];
    premiumPp: number;
    ltvTarget: number;
    ltvMax: number;
    plans: PlanKind[];
}
export declare function holderPlanValues(s: GameState, parcels: ParcelTable | undefined, holderId: string, hm: HolderMindView, rec: ParcelRecord, view?: DealView | null): PlanValue[];
/** The firm's best plan for a building, or null when its mandate has none. */
export declare function bestPlan(s: GameState, parcels: ParcelTable | undefined, r: Rival, rec: ParcelRecord, view?: DealView | null, o?: PlanOpts): PlanValue | null;
/**
 * A BUILDER DOES NOT BUY A SITE IT CANNOT BUILD (2026-12-05). A buyer's plan
 * to clear and build (inputs.build) needs the scheme's equity after the
 * price: the cost past the ground, less what a construction desk open today
 * advances on it (dev.ts openConstructionDesks, the best desk's loan-to-cost;
 * none open, none advanced), at the firm's own share of the equity
 * (sponsorShareOf, as devTeam.ts prices a scheme's equity). A construction
 * lender wants that equity in first and proven at the closing; a firm whose
 * money (propmarket.ts equityRoom: cash, calls and line, less what its
 * contracts and its year's bills hold) cannot show it has no such plan, and
 * its number is its next plan's, if its mandate has one [D: the desks' own
 * advance and the firm's own position; no new constant]. Measured before:
 * merchant builders bought sites with all they had and then never broke
 * ground (seed 550991: 22 deeds handed back in 20 years, every one bought,
 * none built; the account run down on the office until the lender took
 * them). An owner weighing its own deed is not buying: its plans stand.
 */
export declare function buildEquityOf(s: GameState, r: Rival, build: number): number;
/** A firm's number on a deed: its best plan's value, and the underwriting a bid carries (its debt, its rates). */
export interface Limit {
    max: number;
    uw: Underwriting;
    plan: PlanValue;
}
/**
 * THE MOST THIS FIRM WOULD PAY FOR THIS DEED — its best plan's value — with
 * the loan it would put on it and the rates it priced at (the bid's
 * underwriting: the tape prints the buyer's debt rate and leverage, a note
 * buyer discounts at its rate). A firm prices a deal levered or not by its
 * mandate; it borrows what its own policy and the desk allow either way
 * (dealLtvCap), at the desk's coupon on that size and its file. null when
 * its mandate has no plan for the deed.
 */
export declare function firmLimit(s: GameState, parcels: ParcelTable | undefined, r: Rival, rec: ParcelRecord, view?: DealView | null, o?: PlanOpts): Limit | null;
/**
 * WHAT THIS PARTY BELIEVES THE MARKET PAYS FOR A BUILDING, $ (ρ in the
 * negotiation: negotiation.ts BuyerBook.rhoF, SellerBook.rho). Its own read,
 * never the appraiser's: the income it can read off the building — the
 * stabilised income, the roll the seller disclosed and how it closes, the
 * empty space let at its own team's pace and rent (mind.edge), its own view
 * of rent growth (growthBelief) — capitalised at its own cap read
 * (ownCapRead: its survey and broker, pooled with the comps it has seen), the
 * way a buyer's underwriter takes a price to the market: the stabilised
 * income over the cap and the owner's tax (the survey's own definition,
 * propmarket.ts surveyCap), plus the roll's gaps for the years they run,
 * discounted at the cap plus growth (Gordon; plans.ts solve's own terminal
 * law), less the deferred work the buyer inherits. Different firms read the
 * same building differently because they have seen different deals, let at
 * different paces and believe different rents; that is the market. What it
 * would pay itself (its target return, its plan) is firmLimit, not this.
 * A building with no view (dirt) has no income read: 0.
 */
export declare function ownRead(s: GameState, r: Rival, rec: ParcelRecord, v: DealView | null): number;
/**
 * A PARTY'S READ OF ONE DEED, $: ownRead on the deal view at `pRef` (a price
 * in hand — the ask, an offer, the last print — that sizes the view's loan and
 * tax, never the read itself; a deed with no price in hand passes 0 and is
 * viewed at its stabilised income over the party's own cap). Dirt, and a
 * building whose income reads under its dirt, reads at the land tape's index
 * (value.ts landValue: the town's own land prints) [D: highest and best use].
 */
export declare function ownReadOf(s: GameState, r: Rival, rec: ParcelRecord, bbl: string, pRef: number, cond?: Condition, condIdx?: number, 
/** the roll an owner holds (leasing.ts ownerDisclosure): an owner reads its own paper, a stranger what was disclosed */
own?: Disclosure | null): number;
/**
 * WHAT A BUYER UNDERWRITES A DEED TO COLLECT IN ITS FIRST YEAR, $/yr after
 * property tax (dealReview.ts: the number its look-back sets the collected
 * year against): its own read's first-year income (ownRead's stream, at its
 * own leasing pace and rent, on the roll the seller disclosed) before any
 * look-back correction, less the owner's tax on the price it paid. 0 for dirt.
 */
export declare function underwrittenNoi1(s: GameState, r: Rival, rec: ParcelRecord, bbl: string, price: number, cond?: Condition, condIdx?: number): number;
/**
 * THE SELLER'S OWN READ OF ITS LISTING (ρ, Listing.read): a firm's own
 * (ownRead on its own mind and comps), a private holder's or anyone else's
 * the street's (streetReader, through its own shop). Never the appraisal.
 */
export declare function sellerReadOf(s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string, pRef: number, holder?: string): number;
/**
 * A READER WHO IS NOT A FIRM: a private holder or the player's counterparty
 * with no mind of its own. It reads the street's survey and growth view (no
 * outlook, no edge), through the house shop its name hashes to, and the deals
 * it was a party to by `name` (none for an anonymous holder).
 */
export declare function streetReader(id: string, name?: string): Rival;
/**
 * WHAT A FIRM SAYS IT IS DOING, in a line (moved from strategy.ts in step
 * 10.25, which deleted the old thesis): its best plan on the biggest building
 * it owns that its mandate has a plan for (floor area; dirt by its lot), or
 * null when it owns nothing it has a plan for — the business plan it reports
 * to its investors for the asset that matters most to them. Read-only; no
 * draw, no hash.
 */
export declare function firmPlanLine(s: GameState, parcels: ParcelTable, r: Rival): string | null;
export {};
