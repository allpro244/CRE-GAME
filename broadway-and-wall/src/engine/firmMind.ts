// THE FIRM'S MIND — WHAT IT IS (COMPETITORS_DATA_MODEL.md §1-§3, step 2 of
// COMPETITORS_REBUILD_PLAN.md §14).
//
// A firm is a business with somebody's money, not a sheet of 1-100 traits:
//
//   MANDATE   whose money (its capital source), the return it prices plans at
//             and on what basis, its leverage policy, how long the money can
//             stay, and what it may buy (its box);
//   EDGE      what it does better or cheaper — its own crews, its leasing
//             team's record, cheap money. It starts at the market and then
//             follows the firm's record;
//   OUTLOOK   how it reads what it has seen (beliefs.ts forms the view itself):
//             optimist or pessimist, trend-follower or contrarian;
//   PEOPLE    who runs it. The story, never the behaviour.
//
// Every number here is either a sourced range for its kind of money (the rows
// below) or the firm's own place in that range, DRAWN ONCE WHEN IT IS FOUNDED
// (`founding`): an agent's own character, which CLAUDE.md allows ("a firm's
// own character is drawn once when it is founded"). Nothing here draws from
// the game's RNG stream, so founding a mind cannot re-roll a campaign.
//
// Step 2 is the record only: nothing in the engine reads a mind to decide
// anything yet; the firm's card shows it. Steps 3-6 move the decisions onto
// it (the plan library, bids, negotiation, the firm's month) and step 10
// removes the trait sheet and the style tables it replaces.
import type { BuiltClass, GameState, Rival, RivalStyle } from "./types";
import { START_YEAR } from "./types";
import { hash01 } from "./hash";
import { normCdf } from "./negotiation";
import { logFirm } from "./firmLog";
import { deathAgeAfter, lifeU, type Sex } from "./life";

// ------------------------------------------------------------------- types

/** Whose money it is. Each row of CAPITAL is one of these. */
export type CapitalSource =
  | "pension_sma"      // a separate account run for a pension fund or an insurer
  | "core_open_end"    // an open-end core fund (NCREIF ODCE type)
  | "reit_listed"
  | "reit_nontraded"
  | "value_add_fund"   // closed-end
  | "opportunity_fund" // closed-end; distress and heavy repositioning
  | "family_office"
  | "syndicator"       // deal-by-deal money raised from private LPs
  | "private_operator" // a private owner-operator with staff, local or national (CBP 5311);
                       // a lone landlord or a one-building LLC is a holder, not a firm
  | "owner_user"       // a company buying its own premises
  | "merchant_builder" // builds to sell (never houses)
  | "developer_owner"  // builds to hold
  | "land_fund"        // banks dirt for the builders
  | "cross_border";    // sovereign or offshore pension money

/** What a firm's committee prices a plan at. */
export type TargetBasis = "unlevered" | "levered_irr" | "cost_of_space";

/** The plans a mandate may run (COMPETITORS_DATA_MODEL.md §4). */
export type PlanKind = "hold" | "lease_up_hold" | "lease_up_sell" | "reposition" | "convert"
  | "redevelop" | "assemble" | "occupy" | "land_bank" | "buy_debt";

export type BuildMode = "none" | "to_sell" | "to_hold" | "own_use";

export interface Box {
  /** The classes it may own; null = any. */
  classes: BuiltClass[] | null;
  /** Dirt: never, only to build on, or to bank for the builders. */
  land: "never" | "to_build" | "to_bank";
  /** The plans its mandate allows. */
  plans: PlanKind[];
  /** Whether it will buy a worn or obsolete building (a repositioning mandate), or only standard and better. */
  worn: boolean;
}

export type Horizon =
  | { kind: "indefinite" }
  | { kind: "closed_end"; vintageM: number; investEndM: number; endM: number };

export interface Person {
  name: string;
  role: string;
  born: number;   // calendar year
  /** One line: where they came from. Display only. */
  from: string;
  /**
   * The month they took the seat, when it was after the firm's founding: a
   * successor (corporate.ts succession). Unset for a founding principal.
   */
  joinedM?: number;
  /**
   * The month this person dies (step 9.17), drawn once from the life table
   * (life.ts) conditional on their being alive when they took the seat, and
   * kept. Unset until first read (principalDiesM).
   */
  diesM?: number;
}

/**
 * THE AGE A PRINCIPAL LEAVES AT: 67 [S~: SSA full retirement age for people
 * born 1960 or later; a proxy for a principal's exit, not a measured
 * retirement age for real-estate principals]. When the last of a firm's
 * founding principals reaches it, the firm faces its succession case
 * (corporate.ts). Shared with step 8's people.
 */
export const RETIRE_AGE = 67;

/**
 * HOW OLD A FOUNDER IS (competitor rebuild step 9.10): the age at founding of
 * the people who start US firms with employees, mean 41.9 [S: Azoulay, Jones,
 * Kim & Miranda 2020, "Age and High-Growth Entrepreneurship", AER: Insights
 * 2(1), the headline mean over 2.7 million founders, 2007-2014; the design's
 * New York row, 41.4, was not verified and the national figure is used], with
 * a spread of 11.6 years [S~: the design's reading of the same paper's age
 * distribution, not verified here]. A normal law truncated below at 21, the
 * youngest a principal of a firm that raises or borrows is taken to be
 * [K: the age of majority plus a first job; the truncation cuts 3.6% of the
 * law's mass and lifts its mean to 42.85], by inverse CDF from one founding draw [M].
 */
export const AGE_MEAN = 41.9;
export const AGE_SD = 11.6;
const AGE_MIN = 21;
/** A founder's age at founding from a uniform u in [0, 1) (inverse CDF of the truncated law) [M]. */
export function foundingAge(u: number): number {
  const lo = normCdf((AGE_MIN - AGE_MEAN) / AGE_SD);
  return AGE_MEAN + AGE_SD * z(lo + u * (1 - lo));
}

export interface FirmMind {
  /** 1: founded before step 10 (checked once against its record on load, mindMigrate.ts); 2: founded or checked since. */
  v: 1 | 2;
  capital: CapitalSource;
  basis: TargetBasis;
  /** Its own required return over the loan index, points a year, on `basis`. */
  premiumPp: number;
  /** The leverage it runs at and the most it will ever carry (LTV, or LTC for a builder). */
  ltvTarget: number;
  ltvMax: number;
  /** How long it means to hold a deal, years; null = no planned exit. */
  holdYears: number | null;
  horizon: Horizon;
  build: BuildMode;
  box: Box;
  edge: Edge;
  outlook: { optimism: number; extrapolation: number };
  people: Person[];
  foundedM: number;
}

export interface Edge {
  /** Its own crews: its hard cost against a general contractor's quote (1 = the GC's price). */
  buildCost: number;
  /** Its leasing team's record against the market: months to let and the rent it signs (1 = market). Moves with its leasing record each quarter (letRecord.ts, step 9.07). */
  leaseMonths: number;
  leaseRent: number;
}

// -------------------------------------------------------- the sourced rows

interface CapitalRow {
  label: string;
  basis: TargetBasis;
  /**
   * The required return over the loan index, points [lo, hi]. The industry
   * quotes targets as returns; this is the quoted target less the ten-year
   * Treasury when the survey was taken, so a firm's hurdle moves with rates
   * (risk premia, not absolute returns, are the stable quantity: Duarte &
   * Rosa 2015). [D: the targets in each row's comment less a 2.5-4% ten-year,
   * 2015-2023.]
   */
  premium: [number, number];
  /** LTV (LTC for builders): the target range and the ceiling. */
  ltv: [number, number, number];
  /** Planned hold, years; null = indefinite. */
  hold: [number, number] | null;
  /** A closed-end vehicle: [investment period, life], years; null = evergreen. */
  life: [number, number] | null;
  build: BuildMode;
  plans: PlanKind[];
  land: Box["land"];
  worn: boolean;
  /** How its money is pooled (CapitalPool). */
  pool: CapitalPool;
}

/**
 * HOW A KIND OF MONEY IS POOLED (step 10.07) [D: each row's vehicle
 * definition, above]:
 *   principal — the money is the principal's own (a family, an operator, an
 *               occupier's company);
 *   single    — one investor's mandate (a pension's or an insurer's separate
 *               account, a sovereign's or an offshore pension's direct book);
 *   pooled    — a commingled vehicle with many investors (an open-end fund, a
 *               REIT's shareholders, a closed-end fund's LPs);
 *   deal      — raised deal by deal from that deal's own investors and paid
 *               out at its sale (a syndicator, a merchant builder's or a
 *               developer's joint venture per job).
 */
export type CapitalPool = "principal" | "single" | "pooled" | "deal";

const INCOME: PlanKind[] = ["hold", "lease_up_hold"];
/**
 * ONE ROW PER KIND OF MONEY. Each premium is the required return the source
 * quotes less the ten-year Treasury when it was quoted. Sources, by row
 * (read 2026-12-02/03):
 *  - pension / insurer separate accounts: NCREIF's appraisal discount rate
 *    for core property, 7.33% (3Q2025, ten-year ~4.1%) and Knight Frank's
 *    Active Capital Survey 2026 required unlevered IRR for core, 7.4% (119
 *    investors): about 3 points [S]. Leverage: a public pension's core
 *    portfolio limit, 40% LTV, actual 32% (Townsend for LAFPP, 2Q2025) [S].
 *  - open-end core funds: the same core return; NFI-ODCE leverage averaged
 *    22.4% since 2000 (range 15-34%), 27.1% in 2Q2026, under the index's 35%
 *    inclusion cap (NCREIF ODCE release 2Q2026; PREA Quarterly 2024) [S].
 *  - listed REITs: implied unlevered cost of capital ~7-8.5% (Green Street
 *    implied caps) [S~]; debt 34.8% of market assets, 3Q2026 (Nareit), bond
 *    covenants at 60% [S]. Non-traded REITs lever more, ~45-50% (Stanger) [S~].
 *  - value-add funds: required levered IRR 16.1% (Knight Frank 2026), fund
 *    targets 14-16% net (New Jersey Division of Investment memos, 2025-26):
 *    10-13 points at Townsend's value-add leverage of 40-65%, under NFI-CEVA's
 *    75% cap; 3-5 year holds, a 2-3 year investment period in a life of 9
 *    years or less (King & Spalding; Pagliari: realised lives 7.5-7.6) [S].
 *  - opportunity funds: required levered IRR 20.1% (Knight Frank 2026); TPG
 *    REP V ~16% net, Cerberus 13-16% net (NJDOI 2026): 14-17 points at 55-80%
 *    leverage; 5-7 year holds (Nash, Intercontinental, 2025) [S].
 *  - family offices: long-hold direct owners (RCA: a 12-year median hold for
 *    direct investors against 6 for funds — Ghent, JFE 2021) priced at the
 *    core-plus return, 9.1% unlevered (Knight Frank 2026) and up. Knight
 *    Frank's family-office survey averages 13.8% unlevered across every
 *    strategy they run, development included [S].
 *  - syndicators: an average LP preferred return of 7.7% plus a 29% sponsor
 *    promote (Realty Mogul, 311 offerings, 2014), a deal IRR of 13-18% at
 *    65-75% LTV, 5-7 year holds [S~].
 *  - private owner-operators: local landlords on bank debt at 60-75% LTV,
 *    levered expectations of 10-14% [S~: community bank CRE lending norms,
 *    FDIC 2019]. Local operators are about half of all buyers of deals under
 *    $10M (MSCI RCA investor mix by deal size) [S].
 *  - owner-users: their own company's cost of capital, ~8-10% nominal
 *    (Damodaran, cost of capital by sector, 2023), on SBA 504 structures to
 *    90% LTV (13 CFR 120.910; at least 10% borrower equity) [S].
 *  - merchant builders: 15-20% profit on cost, 20-25% for riskier sites
 *    (Crosby, Devaney & Wyatt, JPR 2020); opportunistic levered targets ~20%
 *    (Knight Frank 2026); 55-70% of cost borrowed [S].
 *  - developers that hold: a yield on cost 150-250 bp over the market cap
 *    (development spread rule; PropertyMetrics, Wall Street Prep), 12-15%
 *    unlevered on US multifamily development (Peiser & Hamilton, ULI) [S~].
 *  - land funds: 15-20% levered over an 8-12 year life with little debt
 *    (land fund offering terms) [S~].
 *  - cross-border: buying safety in gateway markets below the core return,
 *    lightly levered (MSCI Real Capital Analytics cross-border reports) [S~].
 *
 * A BUY BOX HOLDS THE PLANS THAT ARE THIS MONEY'S BUSINESS. A builder buys
 * sites, a site with an old building on it to clear included: the builders'
 * returns above are profit on a scheme's cost and a yield on cost over the
 * cap, development hurdles, and nothing in those sources prices a let
 * building bought to hold or to resell in 1-3 years [D]. An occupier buys
 * premises it will move into: SBA 504 money, the row's 90% LTV, lends only to
 * a business occupying at least 51% of an existing building (13 CFR 120.131)
 * [S]. A let building bought to hold or flip is value-add, core, family or
 * operator money, and those rows carry it. Holding is what ANY owner does
 * with what it already has (plans.ts planValues, the owner clause), so a
 * builder still values its own delivered building, and an occupier its own
 * premises, as a hold. (Step 4 measured the leak this closes: with hold and
 * lease-up plans in their boxes, developers' development money was the
 * cheapest bid on worn small stock, builders topped half of all building
 * rooms and resold within two years, and trades ran 68% over main.)
 */
const CAPITAL: Record<CapitalSource, CapitalRow> = {
  pension_sma:      { label: "pension and insurance separate account", basis: "unlevered", premium: [2.5, 3.5], ltv: [0.00, 0.32, 0.40], hold: null, life: null, build: "none", plans: INCOME, land: "never", worn: false, pool: "single" },
  core_open_end:    { label: "open-end core fund", basis: "unlevered", premium: [2.7, 3.7], ltv: [0.15, 0.30, 0.35], hold: null, life: null, build: "none", plans: INCOME, land: "never", worn: false, pool: "pooled" },
  reit_listed:      { label: "listed REIT", basis: "unlevered", premium: [3.0, 4.5], ltv: [0.30, 0.40, 0.60], hold: null, life: null, build: "to_hold", plans: [...INCOME, "reposition", "redevelop"], land: "to_build", worn: false, pool: "pooled" },
  reit_nontraded:   { label: "non-traded REIT", basis: "unlevered", premium: [3.0, 4.5], ltv: [0.40, 0.50, 0.60], hold: null, life: null, build: "none", plans: INCOME, land: "never", worn: false, pool: "pooled" },
  value_add_fund:   { label: "value-add fund", basis: "levered_irr", premium: [10.0, 13.0], ltv: [0.45, 0.65, 0.75], hold: [3, 5], life: [3, 9], build: "to_sell", plans: ["lease_up_sell", "reposition", "convert", "hold"], land: "to_build", worn: true, pool: "pooled" },
  opportunity_fund: { label: "opportunity fund", basis: "levered_irr", premium: [14.0, 17.0], ltv: [0.55, 0.75, 0.80], hold: [5, 7], life: [3, 9], build: "to_sell", plans: ["lease_up_sell", "reposition", "convert", "redevelop", "buy_debt"], land: "to_build", worn: true, pool: "pooled" },
  family_office:    { label: "family office", basis: "unlevered", premium: [4.5, 7.0], ltv: [0.00, 0.40, 0.50], hold: null, life: null, build: "to_hold", plans: [...INCOME, "reposition", "redevelop", "land_bank"], land: "to_build", worn: true, pool: "principal" },
  syndicator:       { label: "syndicator", basis: "levered_irr", premium: [10.0, 14.0], ltv: [0.60, 0.75, 0.80], hold: [5, 7], life: null, build: "none", plans: ["lease_up_sell", "reposition", "hold"], land: "never", worn: true, pool: "deal" },
  private_operator: { label: "private owner-operator", basis: "levered_irr", premium: [7.0, 11.0], ltv: [0.50, 0.75, 0.80], hold: null, life: null, build: "none", plans: [...INCOME, "reposition"], land: "never", worn: true, pool: "principal" },
  owner_user:       { label: "owner-occupier", basis: "cost_of_space", premium: [4.0, 6.0], ltv: [0.50, 0.90, 0.90], hold: null, life: null, build: "own_use", plans: ["occupy"], land: "to_build", worn: true, pool: "principal" },
  merchant_builder: { label: "merchant builder", basis: "levered_irr", premium: [14.0, 20.0], ltv: [0.55, 0.70, 0.75], hold: [1, 3], life: null, build: "to_sell", plans: ["redevelop", "assemble"], land: "to_build", worn: true, pool: "deal" },
  developer_owner:  { label: "developer that holds", basis: "unlevered", premium: [4.0, 5.5], ltv: [0.55, 0.65, 0.70], hold: null, life: null, build: "to_hold", plans: ["redevelop", "assemble"], land: "to_build", worn: true, pool: "deal" },
  land_fund:        { label: "land fund", basis: "levered_irr", premium: [12.0, 16.0], ltv: [0.00, 0.35, 0.40], hold: [4, 10], life: [4, 10], build: "none", plans: ["land_bank"], land: "to_bank", worn: false, pool: "pooled" },
  cross_border:     { label: "cross-border investor", basis: "unlevered", premium: [2.0, 3.5], ltv: [0.00, 0.40, 0.50], hold: null, life: null, build: "none", plans: INCOME, land: "never", worn: false, pool: "single" },
};
export const capitalRow = (c: CapitalSource) => CAPITAL[c];
/** How a kind of money is pooled (CapitalPool). */
export const poolOf = (c: CapitalSource): CapitalPool => CAPITAL[c].pool;

/**
 * A GENERAL CONTRACTOR'S FEE, which a builder with its own crews does not
 * pay: 3-6% of hard cost for the GC's overhead and profit (RSMeans, 2023;
 * AGC surveys of GC fees) [S~]. A firm with its own construction arm prices
 * its own schemes that much cheaper — that is its edge, and its record moves
 * it from there.
 */
const GC_FEE: [number, number] = [0.03, 0.06];

// ------------------------------------------- the roster today, as businesses

/**
 * WHAT EACH OF TODAY'S FIRMS IS, read off what it was cast as (its profile,
 * or its style). Each named profile is a real kind of shop, and this is the
 * kind of money that runs one. A REIT profile also fixes its sector.
 */
const PROFILE_SOURCE: Partial<Record<string, CapitalSource>> = {
  trophy: "developer_owner", ego: "developer_owner", merchant: "merchant_builder", industrialEdge: "developer_owner",
  rentalBuilder: "developer_owner", placemaker: "developer_owner", assembler: "merchant_builder", bts: "developer_owner",
  converter: "opportunity_fund", core: "core_open_end", officeReit: "reit_listed", retailReit: "reit_listed",
  residentialReit: "reit_listed", industrialReit: "reit_listed", dynasty: "family_office", foreignTrophy: "cross_border",
  ownerUser: "owner_user", highStreet: "core_open_end", netLease: "core_open_end", neighbourhood: "family_office",
  expander: "owner_user", vulture: "opportunity_fund", loanToOwn: "opportunity_fund", flipper: "value_add_fund",
  valueAdd: "value_add_fund", contrarian: "core_open_end", landBanker: "land_fund", raider: "opportunity_fund",
  slumlord: "private_operator", preservationist: "family_office", spinout: "value_add_fund",
};
const STYLE_SOURCE: Record<RivalStyle, CapitalSource> = {
  core: "core_open_end", opportunistic: "opportunity_fund", developer: "developer_owner", family: "family_office",
  merchant: "merchant_builder", pe: "value_add_fund", reit: "reit_listed", vulture: "opportunity_fund",
  owneruser: "owner_user", foreign: "cross_border", slumlord: "private_operator",
};
const PROFILE_CLASSES: Partial<Record<string, BuiltClass[]>> = {
  officeReit: ["office"], retailReit: ["retail"], residentialReit: ["multifamily"], industrialReit: ["industrial"],
  industrialEdge: ["industrial"], rentalBuilder: ["multifamily"], highStreet: ["retail"], netLease: ["retail", "industrial", "office"],
  slumlord: ["multifamily", "retail"],
};
/** An insurer or a pension fund by name is a separate account, not a commingled fund. */
export const SMA_NAME = /\b(Mutual|Life|Assurance|Pension|Insurance|Employees)\b/;

// ---------------------------------------------------------------- founding

/**
 * The firm's own place in a range, drawn once at founding (its character, not
 * a decision). A hash of the seed, the firm and the question: it never draws
 * from the game's RNG stream, so calling it cannot re-roll anything.
 */
export const founding = (s: Pick<GameState, "seed">, id: string, what: string) => hash01(`${s.seed}:mind:${id}:${what}`);
const lerp = (u: number, [lo, hi]: [number, number]) => lo + (hi - lo) * u;
const r2 = (x: number) => Math.round(x * 100) / 100;

/**
 * The capital source a firm runs on: the one it was dealt as (Rival.capital),
 * else what today's roster reads as from its profile or style.
 */
export function sourceOf(r: Pick<Rival, "style" | "profile" | "name" | "builderProf" | "capital">): CapitalSource {
  if (r.capital) return r.capital;
  if (r.profile && PROFILE_SOURCE[r.profile]) {
    const c = PROFILE_SOURCE[r.profile]!;
    return c === "core_open_end" && SMA_NAME.test(r.name) ? "pension_sma" : c;
  }
  const c = STYLE_SOURCE[r.style] ?? "private_operator";
  return c === "core_open_end" && SMA_NAME.test(r.name) ? "pension_sma" : c;
}

/**
 * THE MIND_FLAT PLACEBO (step 9.00; step 9 design §11, item 8): a measuring
 * tool's switch, off in every game and in every save. Set on before a game
 * starts (tools read MIND_FLAT=1), every firm founds at the median of its
 * kind of money's ranges — its own place in each is 0.5, the median of the
 * uniform founding draw [M], and the leverage the roster dealt it is read at
 * that median too — so firms of one kind of money differ only by luck and
 * history. If the spread of firms' returns and its persistence do not
 * collapse toward the shuffled-label placebo with it on, the spread was luck,
 * not minds. The people keep their own draws: they are the story, never the
 * behaviour. Nothing reads it but foundMind.
 */
export const mindFlat = { on: false };

/** Found a mind for a firm: its kind of money's row, and its own place in each range. */
export function foundMind(s: Pick<GameState, "seed" | "month">, r: Rival): FirmMind {
  const capital = sourceOf(r);
  const row = CAPITAL[capital];
  const u = (k: string) => mindFlat.on ? 0.5 : founding(s, r.id, k);
  const dealtLtv = mindFlat.on ? undefined : r.targetLtv;
  // the classes it was dealt (a REIT's sector), else its profile's
  const classes = r.classes?.slice() ?? (r.profile && PROFILE_CLASSES[r.profile]) ?? null;
  const ownCrews = row.build === "to_sell" || row.build === "to_hold";
  return {
    v: 2,
    capital,
    basis: row.basis,
    premiumPp: r2(lerp(u("premium"), row.premium)),
    // its leverage today is what it carries; the ceiling is its kind's
    ltvTarget: r2(Math.min(row.ltv[2], dealtLtv ?? lerp(u("ltv"), [row.ltv[0], row.ltv[1]]))),
    ltvMax: row.ltv[2],
    holdYears: row.hold ? Math.round(lerp(u("hold"), row.hold)) : null,
    horizon: horizonOf(s, r, capital),
    build: row.build,
    box: { classes, land: row.land, plans: row.plans.slice(), worn: row.worn },
    edge: {
      buildCost: ownCrews ? r2(1 - lerp(u("crews"), GC_FEE)) : 1,
      leaseMonths: 1,
      leaseRent: 1,
    },
    outlook: {
      // its disposition, drawn once: optimism shifts the level of the rent it
      // believes (points of rent), extrapolation is how much of the trend it
      // has seen it carries forward (-1 contrarian .. +1 trend-follower).
      // Sized in step 4 from the spread of forecasters (PwC/RERC survey
      // dispersion); stored here as the firm's place in that spread, a z-score.
      optimism: r2(z(u("optimism"))),
      extrapolation: r2(Math.max(-1, Math.min(1, u("extrapolation") * 2 - 1))),
    },
    people: principals(s, r, capital),
    foundedM: r.bornM ?? s.month,
  };
}

/** A standard normal from a uniform, by the inverse CDF (Acklam's rational approximation) [M]. */
function z(u: number): number {
  const p = Math.min(1 - 1e-9, Math.max(1e-9, u));
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const q0 = Math.sqrt(-2 * Math.log(Math.min(p, 1 - p)));
  if (p < 0.02425) return (((((c[0] * q0 + c[1]) * q0 + c[2]) * q0 + c[3]) * q0 + c[4]) * q0 + c[5]) / ((((d[0] * q0 + d[1]) * q0 + d[2]) * q0 + d[3]) * q0 + 1);
  if (p > 1 - 0.02425) return -(((((c[0] * q0 + c[1]) * q0 + c[2]) * q0 + c[3]) * q0 + c[4]) * q0 + c[5]) / ((((d[0] * q0 + d[1]) * q0 + d[2]) * q0 + d[3]) * q0 + 1);
  const q = p - 0.5, t = q * q;
  return (((((a[0] * t + a[1]) * t + a[2]) * t + a[3]) * t + a[4]) * t + a[5]) * q / (((((b[0] * t + b[1]) * t + b[2]) * t + b[3]) * t + b[4]) * t + 1);
}

/** Every living firm has a mind: founded the first time it is seen (a new firm, or one from an older save). No RNG. */
export function ensureMinds(s: GameState): void {
  for (const r of s.rivals ?? []) {
    if (!r.mind) { r.mind = foundMind(s, r); continue; }
    // A closed-end mind's clock is its current fund's, read afresh: a mind
    // founded before a successor fund closed, or saved with the old horizon
    // (the investment period's end read as the fund's), is put right here.
    if (r.mind.horizon.kind === "closed_end") refreshHorizon(s, r);
  }
}

// ---------------------------------------------------------- the fund's clock

/**
 * THE MONTH THE FIRM'S CURRENT FUND CLOSED: its latest close on this street
 * (rivals.ts closeSponsorFund stamps `fundM`), else the month the firm opened,
 * else the month its mind was founded. A vintage, in the industry's word: the
 * month a closed-end fund closes and its term starts running [S~: the
 * vintage-year convention of Preqin and Cambridge Associates, the year of a
 * fund's first close or first call].
 */
export const fundVintageM = (s: Pick<GameState, "month">, r: Rival): number => r.fundM ?? r.bornM ?? r.mind?.foundedM ?? s.month;

/**
 * THE FIRM'S FUND CLOCK (step 6.05, defect D1). A closed-end vehicle runs
 * from its vintage through its investment period, life[0] years, to the end
 * of its term, life[1] years (the CAPITAL rows [S]); an evergreen one has no
 * end. Pure: a function of the firm's vintage and its kind of money.
 *
 * It never reads `fundEndM`. That is the month the LPs voted the investment
 * period off (tickRivals' review), and the old horizon took it for the end of
 * the fund's life: a fund whose period was cut at month 40 read as one that
 * must be sold out by month 40, and sellYears floored every hold it priced to
 * a year. The period's end does not move the term's end: an agreement's term
 * runs from the fund's closing, whatever ends its investment period early
 * [S: ILPA Model LPA (2020), "Term" and "Investment Period" are separate
 * clauses; an early end of the period, for cause or by LP vote, leaves the
 * term as written].
 */
export function horizonOf(s: Pick<GameState, "month">, r: Rival, capital: CapitalSource = r.mind?.capital ?? sourceOf(r)): Horizon {
  const life = CAPITAL[capital].life;
  if (!life) return { kind: "indefinite" };
  const vintageM = fundVintageM(s, r);
  return { kind: "closed_end", vintageM, investEndM: vintageM + Math.round(12 * life[0]), endM: vintageM + Math.round(12 * life[1]) };
}

/**
 * Put the firm's mind on its current fund's clock (ensureMinds each month, and
 * closeSponsorFund the month a successor closes). Mutates the mind only when
 * the clock moved.
 */
export function refreshHorizon(s: Pick<GameState, "month">, r: Rival): void {
  const m = r.mind;
  if (!m) return;
  const h = horizonOf(s, r, m.capital), o = m.horizon;
  if (h.kind !== o.kind || (h.kind === "closed_end" && o.kind === "closed_end" && (h.vintageM !== o.vintageM || h.investEndM !== o.investEndM || h.endM !== o.endM))) m.horizon = h;
}

/**
 * THE FUND THAT BOUGHT THIS DEED (step 6.05, defect D2): its vintage. A
 * successor fund restarts the firm's clock for what it buys next, not for
 * what the old fund owns: each fund is its own partnership with its own
 * term and its own LPs, so the old fund's buildings are still sold by the old
 * fund's end [S: ILPA Model LPA (2020), "Term": a fund's term runs from its
 * own initial closing, extended only with its own LPs' consent]. The stamp (`deedFundM`) is the old fund's vintage, pinned on every
 * deed it holds when the successor closes (rivals.ts closeSponsorFund), or
 * the opening roster's backdated vintage (rivals.ts initRivals). A deed with
 * no stamp was bought by the fund the firm runs now.
 */
export const deedVintageM = (s: Pick<GameState, "month">, r: Rival, bbl: string): number => r.deedFundM?.[bbl] ?? fundVintageM(s, r);

/** The month this deed's fund reaches the end of its term, before extensions; undefined for evergreen money. */
export function deedEndM(s: Pick<GameState, "month">, r: Rival, bbl: string): number | undefined {
  const life = CAPITAL[r.mind?.capital ?? sourceOf(r)].life;
  return life ? deedVintageM(s, r, bbl) + Math.round(12 * life[1]) : undefined;
}

/**
 * HOW LONG THE FIRM HAS HELD THIS DEED, months (step 6.06, D4): since it
 * bought it (`heldSince`, which every purchase and transfer stamps), or, for
 * a deed with no purchase on the record (the opening book), since the firm
 * opened (bornM), as the engine's other hold clocks read it.
 */
export const deedHeldM = (s: Pick<GameState, "month">, r: Rival, bbl: string): number =>
  Math.max(0, s.month - (r.heldSince?.[bbl] ?? r.bornM ?? s.month));

export const mindOf = (s: Pick<GameState, "seed" | "month">, r: Rival): FirmMind => r.mind ?? foundMind(s, r);

/**
 * A PRIVATE HOLDER'S PLACE IN ITS KIND OF MONEY'S RANGE (step 5,
 * holderFloor.ts): drawn once, as a firm's is at founding, off the holder's
 * own register id — its character, not a decision. Namespaced so a holder
 * never shares a firm's draw.
 */
export function holderPremiumPp(s: Pick<GameState, "seed">, holderId: string, c: CapitalSource): number {
  return r2(lerp(founding(s, `holder:${holderId}`, "premium"), CAPITAL[c].premium));
}

// ------------------------------------------------------------------ people

const GIVEN = ["Mara", "Dev", "Ruth", "Tomas", "Anika", "Colm", "Iris", "Jonah", "Lucia", "Henrik", "Nadia", "Owen",
  "Priya", "Samir", "Theo", "Vera", "Will", "Yara", "Elias", "Greta", "Imran", "Joan", "Kofi", "Lena", "Marcus", "Noor"];
const SURNAME = ["Ellison", "Shah", "Okafor", "Lindqvist", "Marchetti", "Brennan", "Castillo", "Draper", "Ferreira",
  "Galbraith", "Holm", "Ibarra", "Kowalski", "Lachance", "Moreau", "Nakamura", "Osei", "Pryor", "Quint", "Rasmussen",
  "Sato", "Thorne", "Underhill", "Varga", "Whitlock", "Zeller"];
const ROLES: Record<CapitalSource, [string, string]> = {
  pension_sma: ["Head of Real Estate", "Portfolio Manager"],
  core_open_end: ["Fund Manager", "Head of Acquisitions"],
  reit_listed: ["Chief Executive", "Chief Investment Officer"],
  reit_nontraded: ["Chief Executive", "Head of Acquisitions"],
  value_add_fund: ["Managing Partner", "Head of Acquisitions"],
  opportunity_fund: ["Managing Partner", "Head of Workouts"],
  family_office: ["Principal", "Chief Investment Officer"],
  syndicator: ["Sponsor", "Head of Asset Management"],
  private_operator: ["Owner", "Property Manager"],
  owner_user: ["Chief Financial Officer", "Head of Facilities"],
  merchant_builder: ["Founder", "Head of Construction"],
  developer_owner: ["Founder", "Head of Development"],
  land_fund: ["Managing Partner", "Head of Entitlements"],
  cross_border: ["Head of US Real Estate", "Asset Manager"],
};
const FROM: Record<CapitalSource, string[]> = {
  pension_sma: ["ran a state pension's property book", "came up through an insurer's mortgage desk", "an appraiser before the fund hired them"],
  core_open_end: ["a portfolio manager at a larger core fund", "came from an investment bank's real estate group", "a leasing director turned fund manager"],
  reit_listed: ["ran a REIT's acquisitions", "an equity analyst covering REITs", "built the company's first portfolio"],
  reit_nontraded: ["sold the shares before running the buying", "ran a sponsor's acquisitions", "came from a broker-dealer"],
  value_add_fund: ["left a large fund to start this one", "a turnaround specialist", "came from a brokerage's capital markets team"],
  opportunity_fund: ["worked out loans in the last bust", "a distressed-debt trader", "bought from receivers for a decade"],
  family_office: ["second generation in the family firm", "ran the family's operating business before its property", "married into the family that founded it"],
  syndicator: ["a broker who started raising money from clients", "built a following of local investors", "an operator who went into syndication"],
  private_operator: ["bought a first building with a partner's loan", "inherited two buildings and kept buying", "a contractor who kept what they built"],
  owner_user: ["runs the company's finances", "came up through the operating business", "brought the company's first owned premises"],
  merchant_builder: ["a site superintendent who went out alone", "ran a contractor's estimating desk", "built for others before building to sell"],
  developer_owner: ["a planner who crossed to the private side", "built the family's first tower", "a project manager for a larger developer"],
  land_fund: ["an entitlement lawyer", "assembled sites for builders", "a planner who knows every board"],
  cross_border: ["sent from the home office to buy", "ran the fund's European buying", "came from a sovereign fund's direct team"],
};

/**
 * The firm's two principals: its founders, or (`seatM` given) the team that
 * takes the seats at a succession (corporate.ts), drawn the same way under
 * their own key. A family's next generation carries the family's name.
 */
function principals(s: Pick<GameState, "seed" | "month">, r: Rival, c: CapitalSource, seatM?: number): Person[] {
  const yr = START_YEAR + Math.floor(Math.max(0, seatM ?? r.bornM ?? s.month) / 12);
  // THE OPENING ROSTER was founded before the game: in a stationary
  // population the time since a principal founded is uniform over the career
  // they will have, so today's age is the founding age plus a uniform share
  // of the years to RETIRE_AGE [D: step 9 §7.1].
  const opening = seatM === undefined && (r.bornM ?? 0) <= 0;
  const out: Person[] = [];
  const founderSur = r.founder?.split(" ").slice(-1)[0];
  const heir = seatM !== undefined && c === "family_office";
  for (let i = 0; i < 2; i++) {
    const u = (k: string) => founding(s, r.id, seatM === undefined ? `p${i}:${k}` : `seat${seatM}:p${i}:${k}`);
    const given = r.founder && i === 0 && seatM === undefined ? r.founder.split(" ")[0] : GIVEN[Math.floor(u("g") * GIVEN.length)];
    const sur = founderSur && i === 0 && (seatM === undefined || heir) ? founderSur : SURNAME[Math.floor(u("s") * SURNAME.length)];
    // the founding-age law (foundingAge, step 9.10); a hire who takes a seat
    // later is drawn from the same law under the seat's own key
    const af = foundingAge(u("a"));
    const age = Math.round(opening && af < RETIRE_AGE ? af + u("t") * (RETIRE_AGE - af) : af);
    const fr = FROM[c];
    out.push({
      name: `${given} ${sur}`, role: ROLES[c][i], born: yr - age, from: fr[Math.floor(u("f") * fr.length)],
      ...(seatM !== undefined ? { joinedM: seatM } : {}),
    });
  }
  return out;
}

/** The team that takes over a firm's seats at its succession, this month (corporate.ts). No RNG. */
export const successorTeam = (s: Pick<GameState, "seed" | "month">, r: Rival, c: CapitalSource): Person[] => principals(s, r, c, s.month);

/**
 * RETIREMENTS (competitor rebuild step 9.10), each January and at each fund
 * close: every principal who has reached RETIRE_AGE leaves. The second
 * principal steps up to a departed lead's seat (and role); a hire fills each
 * empty seat, drawn under the seat's own key this month (no RNG). When the
 * lead leaves, the fund-growth law's sequence starts again: the next close is
 * the new lead's first (`record.fund.n` = 1) [S: key-person clauses in LPAs;
 * Chung, Sensoy, Stern & Weisbach 2012 count n under the same team]. Returns
 * the people who left and whether the lead was one of them. Mutates the mind.
 */
export function retirePrincipals(s: Pick<GameState, "seed" | "month">, r: Rival): { left: Person[]; leadLeft: boolean } {
  const m = (r.mind ??= foundMind(s, r));
  const yr = START_YEAR + Math.floor(s.month / 12);
  return principalsLeave(s, r, m.people.filter((p) => yr - p.born >= RETIRE_AGE));
}

/**
 * THE SEX A PRINCIPAL'S LIFE IS READ ON: their given name's (the name lists
 * here are each one sex); a founder named outside the lists reads the male
 * table [K: the shorter-lived table, the conservative read for a key-person
 * clause].
 */
const FEMALE = new Set(["Mara", "Ruth", "Anika", "Iris", "Lucia", "Nadia", "Priya", "Vera", "Yara", "Greta", "Joan", "Lena", "Noor"]);
const sexOf = (p: Person): Sex => (FEMALE.has(p.name.split(" ")[0]) ? "f" : "m");

/**
 * WHEN A PRINCIPAL DIES (competitor rebuild step 9.17): drawn once, from the
 * life table of the people who own investment property (life.ts: the SSA
 * period table scaled to Chetty's top decile) [S~: SSA OACT period life
 * table 2022; Chetty et al. 2016], conditional on their being alive at the
 * age they took the seat (the firm's founding for a founder, the opening for
 * the opening roster), on a key of the seed, the firm and the person: the
 * outside world's own draw (tools/mechanism-audit.mjs OUTSIDE_FILES life.ts),
 * so no stream of the town's moves. Kept on the person.
 */
export function principalDiesM(s: Pick<GameState, "seed" | "month">, r: Rival, p: Person): number {
  if (p.diesM !== undefined) return p.diesM;
  const startM = Math.max(0, p.joinedM ?? r.mind?.foundedM ?? r.bornM ?? 0);
  const startAge = Math.max(0, START_YEAR + startM / 12 - p.born);
  const T = deathAgeAfter(sexOf(p), startAge, lifeU(s.seed, `firm:${r.id}`, 0, `${p.name}:${p.born}`));
  return (p.diesM = Math.max(startM + 1, Math.round(12 * (p.born - START_YEAR + T))));
}

/**
 * THIS MONTH'S DEATHS AT ONE FIRM (step 9.17): every principal whose month
 * has come leaves the seat as a retirement does (principalsLeave): the second
 * steps up, a hire fills the seat, and a lead's death restarts the fund
 * sequence (the key-person clause reads a death as it reads a departure).
 * Returns who died. Mutates the mind.
 */
export function principalDeaths(s: Pick<GameState, "seed" | "month">, r: Rival): { left: Person[]; leadLeft: boolean } {
  const m = (r.mind ??= foundMind(s, r));
  return principalsLeave(s, r, m.people.filter((p) => principalDiesM(s, r, p) <= s.month));
}

/** Principals `left` leave their seats (a retirement or a death): see retirePrincipals. */
function principalsLeave(s: Pick<GameState, "seed" | "month">, r: Rival, left: Person[]): { left: Person[]; leadLeft: boolean } {
  const m = r.mind!;
  if (!left.length) return { left, leadLeft: false };
  const leadLeft = !!m.people[0] && left.includes(m.people[0]);
  const stay = m.people.filter((p) => !left.includes(p));
  const hires = successorTeam(s, r, m.capital);
  const people: Person[] = [];
  for (let i = 0; i < Math.max(2, m.people.length); i++) {
    const p = stay[i];
    people.push(p ? (p.role === ROLES[m.capital][i] || !ROLES[m.capital][i] ? p : { ...p, role: ROLES[m.capital][i] }) : hires[i] ?? hires[hires.length - 1]);
  }
  r.mind = { ...m, people };
  if (leadLeft && r.record?.fund) r.record.fund.n = 1;
  return { left, leadLeft };
}

/**
 * THIS YEAR'S RETIREMENTS AT ONE FIRM (step 9.10): who left, who stepped up,
 * who was hired, written to its log; and the fund-growth law's sequence
 * restarted when the lead left (firmMind.ts retirePrincipals).
 */
export function retireAndLog(s: GameState, r: Rival): void {
  const before = (r.mind ??= foundMind(s, r)).people[0]?.name;
  const { left, leadLeft } = retirePrincipals(s, r);
  if (!left.length) return;
  const now = r.mind!.people;
  const names = left.map((p) => p.name).join(" and ");
  const text = `${names} retired in ${START_YEAR + Math.floor(s.month / 12)}`
    + (leadLeft && now[0] && now[0].name !== before ? `; ${now[0].name} now leads the firm` : "")
    + (now.some((p) => p.joinedM === s.month) ? `; hired ${now.filter((p) => p.joinedM === s.month).map((p) => p.name).join(" and ")}` : "");
  logFirm(s, r, "event", text);
}

// ----------------------------------------------------------------- reading

const CLASS_WORD: Record<BuiltClass, string> = { office: "office", retail: "retail", multifamily: "apartments", industrial: "industrial" };
const PLAN_WORD: Record<PlanKind, string> = {
  hold: "hold for income", lease_up_hold: "lease up and hold", lease_up_sell: "lease up and sell", reposition: "reposition",
  convert: "convert to another use", redevelop: "tear down and build", assemble: "assemble sites", occupy: "occupy",
  land_bank: "bank land", buy_debt: "buy debt and distress",
};
export const planWord = (p: PlanKind) => PLAN_WORD[p];
export const capitalLabel = (c: CapitalSource) => CAPITAL[c].label;

/** "Core-plus fund · targets 3.4 points over the loan index unlevered · 25% LTV, 35% at most · holds indefinitely" */
export function mandateLine(m: FirmMind, indexRate?: number): string {
  const row = CAPITAL[m.capital];
  const what = m.box.classes ? m.box.classes.map((k) => CLASS_WORD[k]).join(" and ") : "any class";
  const tgt = indexRate !== undefined ? `${(indexRate + m.premiumPp).toFixed(1)}%` : `${m.premiumPp.toFixed(1)} points over the loan index`;
  const basis = m.basis === "unlevered" ? "unlevered" : m.basis === "levered_irr" ? "levered IRR" : "its cost of space";
  const hold = m.holdYears === null ? "no planned exit" : `${m.holdYears}-year holds`;
  return `${row.label[0].toUpperCase()}${row.label.slice(1)} · ${what} · targets ${tgt} ${basis} · ${Math.round(m.ltvTarget * 100)}% LTV, ${Math.round(m.ltvMax * 100)}% at most · ${hold}`;
}
