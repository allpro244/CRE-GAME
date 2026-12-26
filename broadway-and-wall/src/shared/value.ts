// Moved from src/engine/value.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.
import type { GradeKey, Holding, PartId } from "@/shared/engineTypes";
import type { BuiltClass } from "@/shared/engineTypes";

  // held against change orders; unspent is yours

/**
 * Who pays a lease's OpEx and taxes, off the lease itself (engine-rs month/leasedesk.rs recovery_of). The page asked the
 * engine, which finds a lease only in a building you own: a seller's roll and every LOI got no answer and read as NNN.
 */
export const recoveryOf = (t: { recovery?: "nnn" | "base" | "gross"; net?: boolean }): "nnn" | "base" | "gross" => t.recovery ?? (t.net ? "nnn" : "gross");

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
 * THE FOUR WAYS TO BUILD. The spec number stays 0..1 underneath — saves,
 * gut renovations and every reader keep working on it — and the desk offers
 * four named points on it. Cost is `specCostMult` at each point, untouched.
 * BUILD_CLASS_PLAN.md. [K: the four points are a design choice.]
 */
export const BUILD_TIERS = [
  { key: "value" as const, label: "Value", spec: 0.15,
    blurb: "Lowest cost. Wears out sooner." },
  { key: "standard" as const, label: "Standard", spec: 0.5,
    blurb: "Typical new construction." },
  { key: "premium" as const, label: "Premium", spec: 0.75,
    blurb: "Stronger tenants, longer leases." },
  { key: "trophy" as const, label: "Trophy", spec: 0.95,
    blurb: "Highest cost. Best tenant retention." },
];

/**
 * THE SCORE CARD, EVERY LINE OUT OF 100 (BUILDING_QUALITY_PLAN.md §4.1). The
 * same arithmetic as `overallScore` and `buildingScore`, read so a player can
 * follow it: each line 0-100 beside its weight. Bones 0-40, condition 0-35 and
 * newness 0-25 points are the same numbers as 0-100 x 40/35/25%. Nothing here
 * is a second opinion; the weights are the score's own.
 * [D: buildingScore's 40 / 35 / 25 points over 100.]
 */
export const BUILDING_WEIGHTS = { bones: 0.40, condition: 0.35, newness: 0.25 } as const;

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

export const GRADE_SHARE: Record<GradeKey, number> = { bones: 0.37, roof: 0.03, facade: 0.16, mech: 0.32, lobby: 0.12 };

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

export const PART_WEIGHT: Record<PartId, number> = { roof: 0.15, facade: 0.25, mech: 0.35, lobby: 0.25 };

export const PART_LABEL: Record<PartId, string> = { roof: "Roof", facade: "Facade", mech: "Systems", lobby: "Lobby" };

/**
 * One unit of `Holding.stance` on the ask: 8%. The stance was Fill / Market /
 * Push (−1 / 0 / +1) and is now any number — the owner's ask over or under
 * the market, as far as they like — kept in the old unit so a save's Push is
 * still +8%. [M: a unit, not a quantity.]
 */
export const ASK_STEP = 0.08;

/** The lowest ask an owner can post, in points against the market: −99, all but free (owner, 2026-12-07: "100% on each side"). Not −100: a tenant bids as a share of the post (leasing.ts offerForPlayer/tourOpen), so a $0 post draws no letter at all — a lease is a rent. [M: a definition, not a rail: nothing rests on it.] */
export const ASK_MIN_PCT = -99;
/**
 * THE ASK AN OWNER SET, BETWEEN THE STATE'S STEPS AND THE SCREEN'S PERCENT (engine-rs month/holding.rs stance_of,
 * ask_pct_of_stance, ask_stance_of_pct; test/ask-steps.mjs holds the two together). Worked out here, not read from the
 * engine: on the desktop a read answers a moment later, with an empty 0 until then, and 0 is a real ask (the market's).
 * A button that sent that 0 put the rent back to the market.
 */
export const stanceOf = (h: Pick<Holding, "stance" | "stanceBy">, use?: BuiltClass): number =>
  (use === undefined ? undefined : h.stanceBy?.[use]) ?? h.stance ?? 0;
export const askPctOfStance = (stance: number | undefined): number => Math.round((stance ?? 0) * ASK_STEP * 100);
export const askStanceOfPct = (pct: number): number =>
  (Number.isFinite(pct) ? Math.max(ASK_MIN_PCT, Math.round(pct)) : 0) / (ASK_STEP * 100);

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
  office: { short: "full-service", long: "full service, base-year stop: tenant pays OpEx and tax growth above year 1" },
  retail: { short: "NNN", long: "NNN: tenant pays its share of OpEx and taxes on top of rent" },
  industrial: { short: "NNN", long: "NNN: tenant pays its share of OpEx and taxes on top of rent" },
  multifamily: { short: "gross", long: "gross: landlord pays OpEx and taxes" },
};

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

// [K: renovation time is a judgement, no schedule survey checked.]
export const RENO_MONTHS = 6;

export const MILL_RATE = COMMERCIAL_EFFECTIVE / ASSESS_RATIO;
/** The bill per dollar of ROLL value at the adopted rate: mill rate x assessment ratio [D]. */
export const TAX_RATE = MILL_RATE * ASSESS_RATIO;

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

/** What you paid for a building: its cost for tax and the gain a 1031 exchange took off that (engine-rs credit.rs cost_paid). */
export const costPaid = (h: { costBasis: number; swapGain?: number }): number => h.costBasis + (h.swapGain ?? 0);
