// ONE DEVELOPMENT PRO FORMA.
//
// The land residual (value.ts `residualScheme`, which `landRead` prices every
// lot from) and the Develop desk (dev.ts `planDevelopment`, which the player,
// the named firms' `claimJob` and build-to-suit all underwrite with) are the
// same calculation asked from two ends: the desk takes the price of the dirt
// and asks what the building yields; the residual takes the yield the trade
// requires and asks what the dirt can cost. At breakeven they must cross
// together — a lot whose ask equals its builder residual must read a hurdle of
// exactly 1.0 at the desk, for the residual's own scheme.
//
// They did not. Each had its own stack and every term was written out twice,
// and measured across three seeds and four dates (867 lots with a positive
// residual, planned at the residual's own use/floors/coverage with the land
// bought at exactly the residual) the desk's hurdle ran p05 0.81 / p50 1.10 /
// p95 1.54, with only 13% of lots inside ±3% of breakeven. The tape said
// PENCILS on lots the desk scored 0.71, and said no on lots the desk passed.
// The differences, term by term, and which side was the fact:
//
//   massing      the residual assumed 70% coverage and priced a plate the
//                desk's structure clamp would not draw (53 floors priced, 40
//                buildable); the desk opened at 60% coverage. One massing
//                function now, and the scheme carries its coverage.
//   programme    the desk puts shops at grade under offices and flats where
//                the street carries them (`withStreetRetail`); the residual
//                priced a building with no shops. What gets built is what the
//                desk draws, so the residual prices that.
//   hard cost    the desk carries the GMP contract premium the trade builds
//                under; the residual did not.
//   rent         the desk divided effective rent by asking rent TWICE for its
//                lease-up and commissions (marketRentPsfYr is already
//                effective), and read spot; the residual read `rentExp`.
//   income       the residual used a flat 90/95% occupancy on a plate-blind
//                rent; the desk used `noiYr(..., stabilised)` — the stack the
//                street marks the finished building with. The desk was right:
//                one valuation identity.
//   exit         the residual capitalised at a through-cycle cap with a
//                (1 − recovery) tax load; the desk at the spot cap with
//                `taxBorneShare`. Same tax load now, and the same cap: the
//                market's (2026-11-28; see UNDERWRITING below).
//   lease-up     the desk carried the operating-deficit reserve and the
//                residual did not; the residual's carry grew with scheme size
//                and the desk's did not. Both are real costs: both sides pay
//                both now.
//   finance      the residual used a flat 65% LTC at index + 2.1 for 2.5
//                years and no points; the desk used the construction desk's
//                actual advance, coupon, schedule and origination. The
//                residual now borrows from the market's volume desk on the
//                same terms the desk quotes.
//   time         the residual discounted the surplus at 12% for a fixed 2.5
//                years; the desk charged the dirt nothing for the months it
//                sits earning nothing while the building goes up. Land carry
//                at the land rate for the scheme's own schedule, on both.
//
// Everything below is the desk's pro forma, moved here so that value.ts can
// solve it for land. There is no second copy. After: 1,095 lots on the same
// probe, every one at hurdle 1.000; `test/residual-recon.mjs` holds it.
import { bankRatePct, liveSpread } from "./pricing";
import type { BuildGrades, ParcelRecord } from "@/data/types";
import type { BtsCommitment, BuiltClass, Contract, DevUse, Econ, UseMix } from "./types";
import { BUILT_CLASSES, CONSTRUCTION_LENDER } from "./types";
import { productOf, productCapSpread, layoutProduct, productHardCostBase, productBuildMonths, anchorShare, type ProductKey, type ProductSite } from "./products";
import { openingVac, CITY_STOCK, BUILD_MONTHS, PLAN_LEAD_M, forwardVacancy, turnoverYr, reletMonths, betweenTenantsSf, LEASE_TERM_M } from "./market";
import { packageOf } from "./space";
import { expectedTenderRatio } from "./contractors";
import { EXCLUSIVE_FEE } from "./leasing";
import {
  HARD_COST_PSF, SOFT_COST, CONTINGENCY, RETAIL_FLOORS_MAX, INDUSTRIAL_FLOORS_MAX, heightPremium, constructionTypeMult,
  rentableRatio, marketRentPsfYr, useRentPsfYr, opexPsf, locOpexMult, RECOVERY_RATE, MGMT_FEE, noiYr, noiLines, devNoiTriple, capRateFor, useRentableSf,
  taxRate, taxBorneShare, physicalMaxFloors, scoreVacOf, overallScore, openingCondIdx, locationRentMult, DEV_MARGIN, idleLandCarryRate,
  legMemoOpen, legMemoClose, legMemoNow,
  GRADE_KEYS, GRADE_SHARE,
} from "./value";

const clampP = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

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
export const LENDER_MIN_UW_VACANCY = 0.05;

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
export function wreckCost(bldgArea: number, costIdx: number): number {
  return bldgArea > 0 ? Math.round(Math.max(60_000, bldgArea * 14 * costIdx)) : 0;
}

export const MIXED_STACK: UseMix = { retail: 0.15, office: 0.45, multifamily: 0.40 };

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
export const MAX_COVERAGE: Record<BuiltClass, number> = {
  multifamily: 0.70, office: 0.80, retail: 0.85, industrial: 0.85,
};
/**
 * AND THE LEAST: 60% of the lot (owner, Oct 2026, repeatedly). The desk let a
 * new building take 8%, and its "Tower" preset drew 32% — a shaft on an empty
 * lot that New York does not build: its towers stand on bases brought out to
 * the street (the street-wall rules of the contextual and tower-on-base
 * districts), and the tower-in-a-plaza of the 1961 bonus was retired in 1975.
 * There is no minimum by that name in the Zoning Resolution; this is the base
 * those rules produce. A slender tower is a FORM on top of such a base
 * (citygen/forms.mjs), not a narrow plate. A structure already standing
 * (a reuse, a takeover) keeps the footprint it has.
 */
export const MIN_COVERAGE = 0.6;
/** The site coverage a new building of this programme may take. */
export function maxCoverageFor(use: DevUse, mix?: UseMix): number {
  // A single-use programme is a mix of one: its own limit, without building the mix.
  if (use !== "mixed") return Math.min(1, MAX_COVERAGE[use] ?? 1);
  const m = devMix(use, mix);
  let cap = 1;
  for (const k of Object.keys(m) as BuiltClass[]) if ((m[k] ?? 0) > 0) cap = Math.min(cap, MAX_COVERAGE[k] ?? 1);
  return cap;
}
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
export function normalizeMix(m: UseMix): UseMix {
  const keys = (Object.keys(m) as BuiltClass[]).filter((k) => (m[k] ?? 0) >= 0.03);
  const tot = keys.reduce((a, k) => a + (m[k] ?? 0), 0);
  if (!keys.length || tot <= 0) return { ...MIXED_STACK };
  const out: UseMix = {};
  for (const k of keys) out[k] = +((m[k] ?? 0) / tot).toFixed(4);
  return out;
}
export function devMix(use: DevUse, custom?: UseMix): UseMix {
  // The same one-key object as `{ [use]: 1 }`, as a literal shape (a computed key is the slow path).
  switch (use) {
    case "office": return { office: 1 };
    case "retail": return { retail: 1 };
    case "multifamily": return { multifamily: 1 };
    case "industrial": return { industrial: 1 };
  }
  if (use !== "mixed") return { [use]: 1 };
  return custom ? normalizeMix(custom) : { ...MIXED_STACK };
}
export function dominantOf(mix: UseMix): BuiltClass {
  // One pass, not a sort: the first key holding the largest share, which is
  // exactly what a stable descending sort put first. Called on every pro forma.
  let best: BuiltClass | undefined, bv = -Infinity;
  for (const k in mix) { const v = mix[k as BuiltClass] ?? 0; if (best === undefined || v > bv) { best = k as BuiltClass; bv = v; } }
  return best ?? "office";
}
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
export function grossLettingsMo(e: Econ, u: BuiltClass): number {
  const stk = e.stock?.[u] ?? CITY_STOCK[u];
  const occ = e.occupied?.[u] ?? stk * (1 - (e.cityVac?.[u] ?? openingVac(u)));
  return Math.max(0, (occ * turnoverYr(e, u) + (e.absorb12?.[u] ?? 0)) / 12);
}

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
export function leaseUpMonthsOf(
  e: Econ, u: BuiltClass, ownSf: number, preLet: number, vac: number, ahead = true,
): number {
  const stk = Math.max(1, e.stock?.[u] ?? CITY_STOCK[u]);
  const own = Math.max(0, ownSf);
  const base = ahead ? stk + Math.max(0, e.pipeline?.[u] ?? 0) + own : stk;
  // Sublet space is on offer to a building being underwritten (the city's
  // demand nets off it first, market.ts `unmet`), but not to a standing
  // building's clock: no street firm leases a sublet, so counting it made the
  // market's months to let 3-6 months too long at office (2026-11-10).
  const avail = Math.max(0, vac * base + (ahead ? Math.max(0, e.sublet?.[u] ?? 0) - own * clamp01(preLet) : 0));
  const L = grossLettingsMo(e, u);
  const floor = reletMonths(u);
  // (240: a guard — twenty years of empty floors is a building nobody
  // underwrites; it also stands for a market with space and no lettings.)
  if (!(L > 0)) return avail > 0 ? 240 : floor;
  return Math.max(floor, Math.min(240, avail / L));
}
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
export function letCommissionPsf(econ: Econ, u: BuiltClass, effRentPsf: number): number {
  return u === "multifamily" ? 0 : effRentPsf * (LEASE_TERM_M[u] / 12) * EXCLUSIVE_FEE / Math.max(0.05, 1 - packageOf(econ, u));
}
/** The same clock across a programme: each use lets in its own market (`ownSf` is the whole building's rentable feet). */
export function leaseUpMonths(
  e: Econ, mix: UseMix, ownSf: number, preLet: number, vacOf: (u: BuiltClass) => number, ahead = true,
): number {
  return overMix(mix, (u) => leaseUpMonthsOf(e, u, ownSf * (mix[u] ?? 0), preLet, vacOf(u), ahead));
}

/**
 * THE SHARE OF A STABILISED BUILDING THAT IS BETWEEN TENANTS: its own movers
 * times how long a turned suite sits dark (market.ts `betweenTenantsSf`, per
 * occupied foot). A building at fair share runs at its market's vacancy, and
 * never fuller than its own turnover allows — `forwardVacancy` is floored at
 * zero, a queue's arithmetic, not a building.
 */
export function stabilisedVacancy(e: Econ, u: BuiltClass, fwd: number): number {
  const f = betweenTenantsSf(1, u, e);
  return Math.max(fwd, f / (1 + f));
}

export function overMix(mix: UseMix, f: (u: BuiltClass) => number): number {
  let sum = 0, w = 0;
  // for..in walks a plain object's own keys in Object.keys order, without
  // allocating the array — this runs hundreds of thousands of times a month.
  for (const k in mix) { const u = k as BuiltClass; const s = mix[u] ?? 0; sum += f(u) * s; w += s; }
  return w > 0 ? sum / w : 0;
}
/** How much of a programme carries genuine leasing risk before it is built. */
/** Share of the job that can take a named commercial pre-let. Industrial is
 *  named-tenant space too — excluding it made every shed open empty no matter
 *  how tight the market was while the shell went up. Flats still lease after
 *  C of O, not off a hole in the ground. */
export function specShare(mix: UseMix): number {
  return (mix.office ?? 0) + (mix.retail ?? 0) + (mix.industrial ?? 0);
}
const CONSTR_SPREAD = 2.4;     // over the index, interest-only. Trepp: construction loan spreads peaked near 310 bp late 2024, 237.5 bp by Q3 2025 (CRE Daily) [S]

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
export const CONTRACT_PREMIUM: Record<Contract, number> = { gmp: 0.04, costplus: 0 };

/**
 * Construction lenders underwrite lease risk, not blueprints, and they
 * underwrite it in a straight line: the more of the building that is already
 * spoken for, the more of the cost they will fund. Spec commercial in a
 * recession gets nothing at all. Residential and industrial carry less lease
 * risk because the space is fungible.
 */
// EVERYTHING IS BUILT ON SPEC.
//
// The old model made you buy anchors before a slab was poured, and paid you
// for it in leverage and punished you for it in months. That is a real thing
// that happens on a minority of large single-tenant jobs, and it was wrong as
// the universal precondition for putting up a building: the overwhelming
// majority of commercial development is started empty, on the developer's read
// of the market, and let while it is going up. Leasing during construction is
// now the mechanic — see tickConstructionLeasing — which is both what actually
// happens and a far more interesting decision, because the market can turn
// underneath you while the steel is going in.
//
// Credit tightens the ceiling in a downturn, and industrial and housing carry
// more than offices and shops, because they always have.
export function constructionLtc(mix: UseMix, phase: string, creditIdx: number, appetite = 1): number {
  const spec = specShare(mix);
  // flats and sheds are the financeable end of the market
  const safeLtc = 0.70;
  const specLtc = 0.70;
  const base = specLtc * spec + safeLtc * (1 - spec);
  // The label multiplier (0.72 in a recession) priced the credit window a
  // second time: `creditIdx` below already is the window. `phase` is unread.
  void phase;
  const tight = 1;
  // Construction paper in this town is written by the regional bank, and the
  // regional bank has a balance sheet you can read on Research. When it is
  // eating losses it does not tighten the market's terms — it tightens YOURS,
  // and a bank that has stopped lending stops financing buildings first,
  // because a half-built tower is the worst collateral there is.
  const app = 0.5 + 0.5 * appetite;
  // NO SPACE-MARKET BOOST (2026-11-07). The advance used to rise up to 12%
  // when a class's vacancy ran under its "natural" rate — a norm, and a
  // second count of the space market: the bank already reads it through the
  // appraisal it lends against (75% of stabilised value, `developmentProForma`)
  // and through any pre-let the scheme carries. A lender funds more into a
  // shortage because the building is worth more and lets sooner, not because
  // vacancy is under a number.
  // THE LEGAL CEILING, NOT A HOUSE ONE (2026-10-13). This stacked four caps
  // (appetite 1.05, space 0.9-1.12, window 0.55-1.12, and 0.72 on the lot)
  // and the 0.72 bound 41% of the time: construction leverage could not
  // loosen in a boom, which is half of how real overbuilding happens. What
  // actually stops a bank is the supervisory loan-to-value limit for
  // construction — 80% for commercial and multifamily (Interagency
  // Guidelines for Real Estate Lending Policies, 12 CFR 365 App. A) — so
  // that is the ceiling, and the desk's balance sheet, the space market and
  // the credit window move the advance freely underneath it.
  return Math.max(0, Math.min(0.80, base * tight * app * creditIdx));
}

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
  points: number;   // origination, as a share of the commitment — cash at close
  open: boolean;
  why?: string;
}

export type ConstructionDesk = { name: string; spread: number; points: number; scale: number; cap: number; holdShare?: number; fund?: boolean };
// Built on first use rather than at module load: this module sits in the
// import cycle under value.ts, and CONSTRUCTION_LENDER is not initialised yet
// when it is evaluated.
let DESKS: ConstructionDesk[] | null = null;
export function constructionDesks(): ConstructionDesk[] {
  return DESKS ??= makeConstructionDesks();
}
const makeConstructionDesks = (): ConstructionDesk[] => [
  // Small, cheap, and they remember you: the hometown bank's hold stops at
  // $9M, so on anything bigger it funds its piece and no more.
  // A HOLD LIMIT IS A SHARE OF A BALANCE SHEET, not a number of dollars.
  // This was a flat $9M, which is right for a small local desk in the town
  // that shipped and meaningless in a town four times the size — the same
  // hometown bank, still the hometown bank, but a $9M hold against jobs that
  // cost ten times that is not "they only fund their piece", it is a desk that
  // never appears. 6.4% of its own book is what $9M was against the $140M it
  // used to carry, and the book is now derived from the city (see initLenders),
  // so this follows the town without being told about it.
  { name: "First Harbor Bank", spread: 2.15, points: 0.008, scale: 0.92, cap: 0.65, holdShare: 0.064 },
  // The regional — the historical monopoly desk, and still the volume quote.
  { name: CONSTRUCTION_LENDER, spread: CONSTR_SPREAD, points: 0.010, scale: 1, cap: 0.70 },
  // Committed capital and no depositors: they quote through the cycle, and the
  // coupon is why nobody borrows from them twice unless they have to.
  // The construction-heavy community bank: under the regional on price to win
  // the job, and it keeps a big piece of every one — a fifth of its own book
  // on a single job is the concentration that failed banks carried.
  { name: "Tidewater Community Bank", spread: 2.05, points: 0.009, scale: 1, cap: 0.75, holdShare: 0.20 },
  { name: "Cordage Debt Partners", spread: 4.00, points: 0.020, scale: 1.05, cap: 0.75, fund: true },
];

/**
 * What a lender sets aside to carry a construction loan to delivery.
 *
 * Average outstanding across an S-curve draw is a bit over half the
 * commitment; the 1.16 gross-up covers interest compounding on itself and the
 * schedule contingency every lender builds in, because a job that opens four
 * months late still has to be carried for those four months.
 */
export function reserveFor(commitment: number, ratePct: number, months: number): number {
  return commitment * 0.58 * (ratePct / 100) * (months / 12) * 1.16;
}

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
export const specCostMult = (spec: number) => 1 + 0.62 * (clamp01(spec) - 0.5);
/**
 * A BUILDING BUILT PART BY PART (BUILDING_QUALITY_PLAN.md PR 12): each part's
 * share of hard cost (value.ts GRADE_SHARE, UNIFORMAT splits [S~]) at its own
 * grade's multiplier. Five equal grades are exactly `specCostMult`: all
 * Premium +15.5%, all Trophy +27.9%, as before.
 */
export function gradesCostMult(g: BuildGrades): number {
  if (g.bones === g.roof && g.roof === g.facade && g.facade === g.mech && g.mech === g.lobby) return specCostMult(g.bones);
  let a = 0;
  for (const k of GRADE_KEYS) a += GRADE_SHARE[k] * specCostMult(g[k]);
  return a;
}
export const clamp01 = (x: number) => Math.max(0, Math.min(1, x ?? 0.5));

// The buildable envelope, and nothing else. Ashport has no use districts —
// any class on any lot — so the only limit is how much floor area the FAR
// allows, and how much of the lot you choose to cover with it. Every town lot
// carries at least FAR 2 (a walk-up).
export function farMaxFor(rec: { farMaxComm: number; farMaxRes: number; zoneDist?: string }): number {
  return Math.max(rec.farMaxComm, rec.farMaxRes, 2);
}

/**
 * THE SAME CAP, STATED AS A SHARE, so the dial and the planner cannot hold
 * two opinions about it. Two floor plates of shops is the whole allowance, so
 * in a building of any height the shops are 2/n of it — a quarter of an eight
 * storey stack, eight per cent of a twenty-five storey one. `capRetail`
 * enforces it on the programme after the fact; the development card reads it
 * to bound the dial before the fact, because a slider that offered 95% shops
 * on a twenty-five storey stack was describing a building — 88,730 sf of
 * retail on a 4,218 sf lot, twenty-one FAR of shops — that the planner then
 * quietly rebuilt as 7,472 sf under an office tower.
 */
export function maxRetailShare(floors: number): number {
  return floors > 0 ? Math.min(1, RETAIL_FLOORS_MAX / floors) : 1;
}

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
export function withStreetRetail(mix: UseMix, floors: number, rec: ParcelRecord, econ: Econ, force = false): UseMix {
  const lead = dominantOf(mix);
  if (lead !== "office" && lead !== "multifamily") return mix;
  if ((mix.retail ?? 0) > 0) return mix;                 // already a mixed programme
  if (floors < 2) return mix;
  const share = Math.min(maxRetailShare(floors), 1.25 / floors);
  // THE OWNER'S CALL. A developer can programme shops on a quiet street or
  // into a glutted retail market; the market then decides whether they let.
  // `force` is that choice (DevDraft.groundRetail = "on").
  if (force) return restOfMix(mix, share);
  // The alternative is the lead use where it lets at grade — a flat on the
  // ground floor is an ordinary flat — and a lobby where it does not: office
  // tenants take the floors above the street, and an office tower's ground
  // floor is its lobby and amenity space if it is not shops [K].
  const alt = lead === "office" ? 0 : groundFloorResidualPsf(rec, econ, lead, floors);
  if (!(groundFloorResidualPsf(rec, econ, "retail", floors) > alt)) return mix;
  return restOfMix(mix, share);
}
/**
 * What a foot of ground floor built and let as `u` leaves over: its value
 * (below) after the developer's margin, less what the foot costs to build
 * (the class's hard cost for the building's construction type at the town's
 * cost index, with soft cost and
 * contingency) — the residual, per foot, the land is priced on.
 */
function groundFloorResidualPsf(rec: ParcelRecord, econ: Econ, u: BuiltClass, floors: number): number {
  const cost = HARD_COST_PSF[u] * constructionTypeMult(u, floors) * (econ.costIdx ?? 1) * (1 + SOFT_COST) * (1 + CONTINGENCY);
  return groundFloorValuePsf(rec, econ, u) / (1 + DEV_MARGIN) - cost;
}
/** A foot of ground floor let as `u` here: effective rent at the address x stabilised occupancy, capitalised, less the income its lease-up gives up. */
function groundFloorValuePsf(rec: ParcelRecord, econ: Econ, u: BuiltClass): number {
  const sc = RESIDUAL_SCOPE;
  if (sc && sc.rec === rec && sc.econ === econ) return (sc.gf[u] ??= groundFloorValuePsfOf(rec, econ, u));
  return groundFloorValuePsfOf(rec, econ, u);
}
/**
 * ONE LOT'S RESIDUAL, HELD STILL (perf, 2026-12-01). The land residual
 * (value.ts residualCore) runs this pro forma for every height of every use
 * on one lot against one market, and nothing in it writes either. A few of
 * its terms are functions of the lot and the market alone — what a foot of
 * ground floor is worth here, the land desk's carry rate — and were worked
 * out again for every scheme. Inside the scope they are worked out once, on
 * the same objects, by the same code: the same numbers.
 */
type ResidualScope = { rec: ParcelRecord; econ: Econ; gf: Partial<Record<BuiltClass, number>>; carryOn: unknown; carry: number };
let RESIDUAL_SCOPE: ResidualScope | null = null;
export function inResidualScope<T>(rec: ParcelRecord, econ: Econ, fn: () => T): T {
  const outer = RESIDUAL_SCOPE;
  RESIDUAL_SCOPE = { rec, econ, gf: {}, carryOn: undefined, carry: 0 };
  try { return fn(); } finally { RESIDUAL_SCOPE = outer; }
}
function groundFloorValuePsfOf(rec: ParcelRecord, econ: Econ, u: BuiltClass): number {
  const rent = (econ.effRentIdx?.[u] ?? econ.rentIdx?.[u] ?? 0) * locationRentMult(rec, econ, u);
  // A builder buying this ground reads the market at its delivery: its lead to
  // the start and a typical build (step 7 PR 7.07).
  const fwd = forwardVacancy(econ, u, 0, PLAN_LEAD_M[u] + (BUILD_MONTHS[u][0] + BUILD_MONTHS[u][1]) / 2, undefined, rec.bbl);
  const noi = rent * (1 - stabilisedVacancy(econ, u, fwd));
  const cap = Math.max(0.5, econ.capRate?.[u] ?? 7) / 100;
  const tau = econ.stock?.[u] ? leaseUpMonthsOf(econ, u, 0, 0, fwd) : 0;
  return noi > 0 ? Math.max(0, noi * (1 / cap - tau / 12)) : 0;
}
/**
 * Shops at grade take `share`; the other legs share the rest pro rata. Walks
 * the mix in key order without building entry arrays (pure performance;
 * changes no number: the same sums, in the same order, into the same keys).
 */
function restOfMix(mix: UseMix, share: number): UseMix {
  const out: UseMix = { retail: +share.toFixed(4) };
  const rest = 1 - share;
  let tot = 0;
  for (const k in mix) if (k !== "retail") tot = tot + (mix[k as BuiltClass] as number);
  tot = tot || 1;
  for (const k in mix) if (k !== "retail") out[k as BuiltClass] = +(((mix[k as BuiltClass] as number) / tot) * rest).toFixed(4);
  return out;
}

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
export function capRetail(mix: UseMix, floors: number): UseMix {
  const share = mix.retail ?? 0;
  if (share <= 0 || floors <= 0) return mix;
  const maxShare = maxRetailShare(floors);
  if (share <= maxShare) return mix;
  // (key-order loops, no entry arrays — pure performance; changes no number)
  let rest = 0;
  for (const k in mix) if (k !== "retail") rest = rest + (mix[k as BuiltClass] as number);
  // A programme that is nothing BUT shops has nowhere to put the overflow —
  // that is a two-storey shop building, and the caller caps the floors.
  if (rest <= 0) return { retail: 1 };
  const out: UseMix = { retail: +maxShare.toFixed(4) };
  const scale = (1 - maxShare) / rest;
  for (const k in mix) if (k !== "retail") out[k as BuiltClass] = +((mix[k as BuiltClass] as number) * scale).toFixed(4);
  return out;
}

export function maxFloorsFor(
  rec: { farMaxComm: number; farMaxRes: number; lotArea?: number; lotFront?: number; lotDepth?: number }, coverage: number, use?: DevUse,
): number {
  // THE TOP FLOOR DOES NOT HAVE TO BE A FULL PLATE, AND ROUNDING IT AWAY MADE A
  // BIGGER FOOTPRINT BUILD A SMALLER BUILDING.
  //
  // This was `floor(FAR / coverage)`, which discards the fractional top floor.
  // The floor count then multiplies the footprint, so the loss lands on the
  // area — and because the discarded fraction depends on how coverage divides
  // into FAR, the area is not monotone in coverage at all. On a 10,000 sf lot
  // at FAR 4 it went:
  //
  //     coverage 0.50  ->  8 floors  ->  40,000 sf
  //     coverage 0.60  ->  6 floors  ->  36,000 sf
  //     coverage 0.70  ->  5 floors  ->  35,000 sf
  //     coverage 0.80  ->  5 floors  ->  40,000 sf
  //
  // Widening the footprint from half the lot to seven tenths cost 5,000 sf of
  // building. That is not a trade-off anybody chose; it is a rounding artefact
  // wearing the costume of a design decision, and it is what the owner reported
  // as "the higher of a footprint you use, the smaller the building will be".
  //
  // Zoning caps AREA, not floors. A builder allowed 4.0 FAR who wants a plate
  // covering 70% of the site puts up five full floors and a sixth that is
  // partially set back — which is what the top of a real building looks like
  // and why setbacks exist. So the storey allowance rounds UP, and
  // `planDevelopment` caps the resulting area at the envelope, so the last
  // floor is the part that gives way rather than the whole building.
  const zoning = Math.max(1, Math.ceil(farMaxFor(rec) / Math.max(0.08, coverage)));
  const plate = (rec.lotArea ?? 0) * Math.max(0.08, coverage);
  const physical = rec.lotArea ? Math.max(1, Math.min(zoning, physicalMaxFloors(plate, rec))) : zoning;
  // MAX_FLOORS_BY_USE (dev.ts) is these two, read at call time for the same
  // import-cycle reason as constructionDesks.
  const byUse = use === "retail" ? RETAIL_FLOORS_MAX : use === "industrial" ? INDUSTRIAL_FLOORS_MAX : undefined;
  return byUse === undefined ? physical : Math.min(physical, byUse);
}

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
export function zoningEnvelope(rec: Parameters<typeof maxFloorsFor>[0], use: DevUse): { c: number; f: number }[] {
  const out: { c: number; f: number }[] = [];
  for (let i = Math.round(maxCoverageFor(use) * 100), lo = Math.round(MIN_COVERAGE * 100); i >= lo; i--) out.push({ c: i / 100, f: maxFloorsFor(rec, i / 100, use) });
  return out;
}

// The parcel as it will exist once the building is up — what the rent, the
// cap rate and the leasing costs all have to be read against.
// ...AS IT WILL BE DELIVERED. This took `devMix(use)` and ignored the
// programme actually planned, so the desk charged the shops at grade in hard
// cost and then valued a building without them — and a custom mixed stack was
// valued as the canonical one. The delivered record carries `plan.mix`; so
// does the pro forma now.
export function asBuiltRec(rec: unknown, use: DevUse, sf: number, floors: number, spec = 0.5, mix: UseMix = devMix(use)): ParcelRecord {
  return { ...(rec as object), class: dominantOf(mix), mix, bldgArea: sf, floors, buildSpec: spec } as never;
}


/**
 * THE MARKET'S CONSTRUCTION TERMS — the volume desk, to a borrower it has no
 * history with. This is what a land buyer who is not you can borrow on, and so
 * what the dirt is priced against. It is `constructionQuotes`' regional row:
 * the bank's appetite is the one tickLenders publishes on econ, and the
 * relationship discount — which is yours, not the market's — is held at zero.
 * The credit cycle reaches it through `phase` and `creditIdx`, the space
 * market through the appraisal it lends against, and the rate through the index.
 */
export function marketConstructionQuote(econ: Econ, mix: UseMix, costTotal = 0): ConstructionQuote {
  const d = constructionDesks().find((x) => x.name === CONSTRUCTION_LENDER)!;
  return deskQuote(econ, d, mix, costTotal, econ.constructionAppetite ?? 1, 0);
}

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
export function constructionRatePct(e: Pick<Econ, "indexRate"> & Partial<Pick<Econ, "deskPx">>, lender?: string, rel = 0, cls: "construction" | "land" = "construction"): number {
  const desks = constructionDesks();
  const d = desks.find((x) => x.name === lender) ?? desks.find((x) => x.name === CONSTRUCTION_LENDER) ?? desks[0];
  // A desk that has published no price (an econ carried without the desks'
  // prices) quotes its sheet: a guard for harness states, not an anchor.
  const px = e.deskPx?.[d.name];
  return bankRatePct(e.indexRate ?? 5.4, px ? liveSpread(px, cls) : d.spread, { rel });
}

export function deskQuote(
  e: Econ, d: ConstructionDesk, mix: UseMix, costTotal: number, app: number, rel: number, maxCommit?: number,
): ConstructionQuote & { held: boolean } {
  const tight = Math.max(0, 1 - (e.creditIdx ?? 1));
  // THE FUND IS FUNDED BY BANKS TOO (2026-11-06). Its advance read a
  // recession as an expansion, the credit window at no worse than 0.85 and
  // its own appetite at no less than half — floors at their bound in 56-69%
  // of 1.6M calls, so a crunch barely reached construction (the plan's 4.6:
  // halving construction loans moved three-year starts inside the noise).
  // A debt fund lends its LPs' equity levered on back-leverage — repo and
  // warehouse lines from the banks — and the window cuts those first: the
  // banks pulled them in 2008-09, and the margin calls of March 2020 hit the
  // mortgage REITs and credit funds before anyone. So it reads the window and
  // its own book like any desk; what sets it apart is its price (liveSpread).
  const base = constructionLtc(mix, e.phase, e.creditIdx ?? 1, app);
  const uncapped = Math.min(d.cap, base * d.scale);
  // The 1.1 approximates the interest-reserve gross-up, so the solved
  // commitment lands at the hold size rather than a tenth over it.
  const ltcMax = maxCommit && costTotal > 0 ? Math.min(uncapped, maxCommit / (costTotal * 1.1)) : uncapped;
  // THE SAME PRICE LAW AS THE PERM DESKS (pricing.ts). The fund passes none
  // of the window on — committed capital that prices the cycle into its
  // spread instead of re-pricing with it, which is the whole reason a
  // developer calls them in a crunch — and charges its own thin appetite like
  // anybody else. This desk used to run a private version of the law with a
  // smaller window term and a third of the appetite charge for the fund.
  //
  // AND NOW THE DESK'S OWN COSTS (pricing.ts liveSpread, 2026-10-28): its
  // funding, its loss experience on construction paper, its rationing and its
  // pitch against the other desks, published by tickLenders on econ.deskPx so
  // this file never imports the banks. The fund's ease is its own now: it
  // prices off its own book like every other desk.
  void tight;
  const ratePct = constructionRatePct(e, d.name, rel);
  const open = app >= 0.12 && ltcMax > 0.02;
  return {
    lender: d.name, ratePct, ltcMax: +Math.max(0, ltcMax).toFixed(3), points: d.points, open,
    held: !!maxCommit && ltcMax < uncapped - 0.005,
  };
}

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
export function underwritingEcon(econ: Econ, rentMult = 1): Econ {
  // An overlay, not a copy: the two rent indices are replaced and every other
  // field — the cap index among them — reads through to the live econ.
  // Spreading the whole econ object here was 60% of the land market's run time.
  const rentIdx = { ...econ.rentIdx };
  const effRentIdx = econ.effRentIdx ? { ...econ.effRentIdx } : undefined;
  for (const u of BUILT_CLASSES) {
    const belief = econ.rentExp?.[u] && econ.rentIdx?.[u]
      ? clampP(econ.rentExp[u] / econ.rentIdx[u], 0.55, 1.75) : 1;
    // NO PACKAGE FORECAST (2026-11-07). The effective index is what the comps
    // signed at — today's package — and it is underwritten as it stands, like
    // the rent. This multiplied in the package a "natural" vacancy schedule
    // gave at delivery vacancy over the one it gave today; what the pipeline
    // and the scheme's own floors do to it is in the lease-up clock
    // (`leaseUpMonths`): a landlord's free months buy down the time its space
    // would sit, and the reserve carries that time at full rent.
    // THE RENT IS TODAY'S MARKET RENT, UNTRENDED (2026-11-07). The rent
    // belief above (rentExp) is the market's own adaptive expectation, and
    // the lease-up clock carries the supply side forward. A
    // developer's yield on cost is quoted untrended — at today's rent, not at
    // a rent projected from last year's move — which is how a scheme is
    // judged in practice. This used to multiply in the last twelve months'
    // effective-rent change carried half the 30 months to mid-lease-up and
    // clamped at +/-25%, a market study's extrapolation [K: half]. In this
    // town rents revert: the trailing twelve months' change predicts the next
    // fifteen with correlation -0.29 to -0.54 (office -0.39, retail -0.54,
    // industrial -0.29, flats -0.45; the shock suite's control and placebo
    // twins, three seeds, 180 months), so the extrapolation doubled the noise
    // in every builder's residual (flats' underwritten rent sd 0.235 against
    // the market's 0.108; the drift sat on its clamp 6 months in 37) and was
    // most of the land panel's quarterly swing (58% in the diagnosis probe).
    const k = belief * rentMult;
    if (rentIdx[u] !== undefined) rentIdx[u] = rentIdx[u] * k;
    if (effRentIdx && effRentIdx[u] !== undefined) effRentIdx[u] = effRentIdx[u] * k;
  }
  const uw = Object.create(econ) as Econ;
  uw.rentIdx = rentIdx;
  uw.effRentIdx = effRentIdx;
  return uw;
}

/**
 * `underwritingEcon` behind a one-entry memo, for the desk's pro formas (the
 * land residual keeps its own). The overlay prototypes the econ it was built
 * on, so it is reused only for that same object, and only while every field
 * the overlay copies or reads — the two indices it rewrites, whole and in
 * key order, and each class's rent expectation — is identical to what it was
 * built from. (The cap index is not copied: the overlay reads it through.)
 */
const UW_COPIED = ["rentIdx", "effRentIdx"] as const;
const UW_READ = ["rentExp"] as const;
let UW_MEMO: { econ: Econ; rentMult: number; snap: unknown[]; uw: Econ } | null = null;
function underwritingSnap(econ: Econ): unknown[] {
  const e = econ as unknown as Record<string, Record<string, unknown> | undefined>;
  const out: unknown[] = [];
  for (const f of UW_COPIED) {
    const d = e[f];
    out.push(d);
    if (d) for (const k in d) out.push(k, d[k]);
    out.push("|");
  }
  for (const f of UW_READ) {
    const d = e[f];
    out.push(!!d);
    for (const u of BUILT_CLASSES) out.push(d?.[u]);
  }
  return out;
}
/** `underwritingSnap(econ)` equals `snap`, walked in place without building a new one. */
function snapHolds(econ: Econ, snap: unknown[]): boolean {
  const e = econ as unknown as Record<string, Record<string, unknown> | undefined>;
  let i = 0;
  for (const f of UW_COPIED) {
    const d = e[f];
    if (snap[i++] !== d) return false;
    if (d) for (const k in d) { if (snap[i++] !== k || !Object.is(snap[i++], d[k])) return false; }
    if (snap[i++] !== "|") return false;
  }
  for (const f of UW_READ) {
    const d = e[f];
    if (snap[i++] !== !!d) return false;
    for (const u of BUILT_CLASSES) if (!Object.is(snap[i++], d?.[u])) return false;
  }
  return i === snap.length;
}
function underwritingEconOf(econ: Econ, rentMult: number): Econ {
  const m = UW_MEMO;
  if (m && m.econ === econ && Object.is(m.rentMult, rentMult) && snapHolds(econ, m.snap)) return m.uw;
  const uw = underwritingEcon(econ, rentMult);
  UW_MEMO = { econ, rentMult, snap: underwritingSnap(econ), uw };
  return uw;
}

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
export function landCarryRatePa(econ: Pick<Econ, "indexRate"> & Partial<Pick<Econ, "deskPx" | "taxMult">>): number {
  const sc = RESIDUAL_SCOPE;
  if (sc && sc.econ === econ) {
    if (sc.carryOn !== econ) { sc.carry = landCarryRatePaOf(econ); sc.carryOn = econ; }
    return sc.carry;
  }
  return landCarryRatePaOf(econ);
}
function landCarryRatePaOf(econ: Pick<Econ, "indexRate"> & Partial<Pick<Econ, "deskPx" | "taxMult">>): number {
  const idx = (econ.indexRate ?? 5.4) / 100;
  const land = constructionRatePct(econ, undefined, 0, "land") / 100;
  return LAND_ADVANCE * land + (1 - LAND_ADVANCE) * idx + idleLandCarryRate(econ);
}
/**
 * THE SHARE OF A SITE'S PRICE A LAND DESK ADVANCES: half. Land loans run 50-65%
 * of value at most, far under income property, because dirt has no cash flow
 * to service them (the federal supervisory LTV limit for raw land is 65%,
 * Interagency Guidelines for Real Estate Lending, 12 CFR 365 App. A; community
 * banks quote 50% on unentitled land in practice). The town's land desk quotes
 * "half the price" (debt.ts "land") [S].
 */
const LAND_ADVANCE = 0.5;
/** A food retailer's total occupancy cost as a share of sales, median (Karabus survey: 2.43-4.88%, median 3.16%) [S]. */
export const GROCER_OCCUPANCY = 0.0316;
export function landCarryFactor(months: number, econ: Parameters<typeof landCarryRatePa>[0]): number {
  return Math.pow(1 + landCarryRatePa(econ), Math.max(0, months) / 12) - 1;
}


/**
 * The exterior closure's share of a building's hard cost (RSMeans square-foot
 * models, division B20 "exterior enclosure": about 12-18% for mid- and
 * high-rise; 15% taken). A form with more wall per square foot pays for the
 * extra wall in proportion; the rest of the building does not change.
 */
export const EXTERIOR_CLOSURE_SHARE = 0.15;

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
    mix?: UseMix; bts?: BtsCommitment; groundRetail?: "auto" | "on" | "off";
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
    bidOf?: (gsf: number) => { gc: number; name: string; markup: number; ratio: number } | null;
    /** A chosen building form (BuildingDesign.form): floor area kept and facade per sf, against the plain block. */
    form?: { retained: number; skin: number };
    /**
     * A PRODUCT TYPE (products.ts): the scheme is that product's building on
     * its own site plan — one storey, the coverage its car park and truck
     * court leave, its own cost, lease, anchors and cap. `draw` is the demand
     * score of the anchor's trade area (dev.ts tradeAreaDemand), the address
     * an anchored centre's inline shops trade at.
     */
    product?: { key: ProductKey; draw?: number };
  };
  /**
   * The floor area the scheme may reach, as FAR. The desk plans against the
   * legal envelope; the residual against what the city will actually permit
   * (value.ts, `infillShare`). A scheme the residual reports always sits
   * inside both, so the desk draws the same building from it.
   */
  envelopeFar?: number;
  /** The tax abatement to price (citygov.ts); omitted = the council's current one, null = none. */
  abate?: { pct: number; years: number } | null;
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
  bid?: { gc: number; name: string; markup: number };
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
  useLines?: Partial<Record<BuiltClass, { sf: number; opex: number; recovery: number; street: number }>>;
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
  abate: { pct: number; years: number } | null;
  /** Land carry to completion, as a share of the land basis. */
  landCarryRate: number;
  bts?: BtsCommitment;
  btsShare: number;
  /** A product scheme: the type, its site plan, and the tenants signed before ground breaks (unnamed; dev.ts names them). */
  product?: { key: ProductKey; site: ProductSite; anchors: BtsCommitment[]; draw?: number };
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
export type LtcSizedBy =
  | { test: "cost" } | { test: "lease" }
  | { test: "value"; value: number }
  | { test: "takeout"; letShare: number; leaseUpM: number; afterM: number; dscr: number };
/**
 * MONTHS A NEW BUILDING HAS TO LET BEFORE ITS CONSTRUCTION LOAN MUST BE TAKEN
 * OUT. A construction loan's initial term runs 24-36 months against an
 * 18-24-month build, which leaves about a year; and it carries extension
 * options, six months or a year each and commonly 12-24 months in all, given
 * on a coverage or debt-yield test (lender programme sheets and term-sheet
 * guides, 2025-26: e.g. initial terms of 12-36 months with 6- or 12-month
 * extensions; "often by 12 to 24 months after the initial term") [S~]. So
 * the roll has about two years from delivery, not one: the year the initial
 * term leaves and one extension. It read 12 (2026-11-18), the initial term
 * alone, which at an ordinary 18-month office lease-up clock expects 49% let
 * and lent 20% of cost; at 24 it expects 74%. Measured with the developer's
 * own cost of the wait in the pro forma (leaseUpForgone), three towns x 25
 * years: office stock at year 25 +18% / +21% / +32% at 24 months against
 * +12% / +26% / +36% at 12 — no more building for it, inside what a re-roll
 * moves.
 */
const TAKEOUT_LEASE_M = 24;
/** The coverage a mini-perm converts on, on income in place (1.20-1.30x on construction and mini-perm term sheets) [S~]. */
const DSCR_TAKEOUT = 1.25;
function useLinesOf(asBuilt: ParcelRecord, econ: Econ, mix: UseMix, condIdx?: number): NonNullable<ProForma["useLines"]> {
  const out: NonNullable<ProForma["useLines"]> = {};
  for (const k in mix) {
    const u = k as BuiltClass;
    if (!((mix[u] ?? 0) > 0)) continue;
    const sf = useRentableSf(asBuilt, u);
    // `street`: today's asking rent for this use in a building like this one
    // (new, its quality, its location; value.ts useRentPsfYr at today's
    // rents, not the underwritten forward ones): what the "street rents"
    // button writes into the player's study, to change as it likes.
    out[u] = { sf, opex: sf * opexPsf(u, econ, false) * locOpexMult(asBuilt, econ, u), recovery: RECOVERY_RATE[u], street: useRentPsfYr(asBuilt, econ, "good", u, condIdx) };
  }
  return out;
}
export function developmentProForma(rec: ParcelRecord, econ: Econ, o: ProFormaInput): ProForma | null {
  // (the rent legs of this pro forma's own building are read once: value.ts legMemoOpen)
  const outer = legMemoNow();
  try { return developmentProFormaOf(rec, econ, o); } finally { legMemoClose(outer); }
}
function developmentProFormaOf(rec: ParcelRecord, econ: Econ, o: ProFormaInput): ProForma | null {
  if (!rec || !rec.lotArea) return null;
  const spec = o.spec ?? 0.5;
  const contract: Contract = o.contract ?? "gmp";
  if (!Number.isFinite(o.floors) || !Number.isFinite(o.coverage) || !Number.isFinite(spec)) return null;
  const custom = o.custom;
  // A PRODUCT IS ITS OWN SITE PLAN (products.ts). One storey on the coverage
  // its car park, truck court and open ground leave — the downtown massing
  // rules below (the 60% street-wall base, the plate ladder) are about a
  // building on a street, and a centre or a distribution box is not one.
  const prod = custom?.product && !custom.shell ? productOf(custom.product.key) : undefined;
  // the grocer's own store is underwritten on its sales, which no lot here knows: there is no such scheme
  if (prod?.key === "grocery") return null;
  if (custom?.product && (!prod || prod.use !== o.use)) return null;
  const site = prod ? layoutProduct(prod, rec.lotArea, o.coverage) : null;
  if (prod && !site) return null;
  // The mix has to be known before the height, because a programme that is
  // all shops is a two-storey building whatever the envelope allows.
  const raw = prod ? devMix(prod.use) : devMix(o.use, custom?.mix);
  // ...and before the footprint: the coverage limit is the use's (MAX_COVERAGE).
  // A shell that already stands keeps the footprint it has — a conversion or a
  // half-built takeover is not a new building's massing.
  const cov = site ? site.coverage : Math.max(custom?.shell ? 0.08 : MIN_COVERAGE, Math.min(custom?.shell ? 0.9 : maxCoverageFor(o.use, raw), o.coverage));
  let retailOnly = true;
  for (const k in raw) if (k !== "retail" && raw[k as BuiltClass]) { retailOnly = false; break; }
  const fl = site ? 1 : Math.max(1, Math.min(Math.round(o.floors), maxFloorsFor(rec, cov, retailOnly ? "retail" : o.use)));
  // GROSS AND RENTABLE ARE NOT THE SAME NUMBER, and treating them as one was
  // why assembling paid nothing. Zoning counts gross and the contractor bills
  // gross; you let rentable. The core, the two stairs, the risers and the
  // corridor take a bite out of every floor that is mostly FIXED — so a big
  // plate gives up a tenth of itself and a narrow one gives up a third.
  // A FORM keeps less floor than the block it is cut from (a court, a
  // setback's terraces) and wraps it in more wall: both measured on the
  // form's own tiers (citygen/forms.mjs formMetrics), 1 for the plain block.
  // NEVER ABOVE 1, and the bound is a definition, not a rail: every form is
  // cut from the block on the scheme's footprint (forms.mjs onFootprint,
  // heldIn), because the coverage limit is the ground floor's too. It was a
  // rail until 2026-12-08: the retail base and the podium were drawn to the
  // lot line and measured up to 1.75, on all 10,527 of their offers across
  // the reference town's vacant lots (0 since; test/build-studio.mjs fails
  // on the first). A design saved before that still carries its old measure
  // and is priced, and drawn (RealCity buildItem), as the block.
  // (a product's form is its site plan: no form, no facade multiplier)
  // The low bound is a guard against a bad number, not a floor on the form:
  // a steep pyramid of the player's own steps keeps a fifth of the block or
  // less, and a 0.3 rail there priced floors the drawing does not have.
  const formKept = custom?.form && !site ? clampP(custom.form.retained, 0.05, 1) : 1;
  const formSkin = custom?.form && !site ? clampP(custom.form.skin, 0.8, 3) : 1;
  const plate = rec.lotArea * cov * formKept;
  // GROSS is what we store and what zoning/cost read. Rentable is what you
  // let — `rentableRatio`, not the plate-efficiency INDEX (median = 1.0),
  // which is why every new building's income used to be struck on cores.
  const envelope = rec.lotArea * (o.envelopeFar ?? farMaxFor(rec));
  // A product inside its envelope draws its site plan; one the envelope cannot
  // hold is not offered — shrinking it would be another building.
  if (site && site.gsf > envelope + 1) return null;
  const gsf = site ? site.gsf : Math.round(Math.min(rec.lotArea * cov * fl * formKept, envelope) / 100) * 100;
  const rentable = Math.round((gsf * rentableRatio(plate, fl)) / 100) * 100;
  if (rentable < 2000) return null;

  // Shops at grade wherever the street will carry them — see withStreetRetail —
  // or wherever the owner says: "on" programmes them regardless, "off" is a
  // lobby. Applied before the cap, so the cap still has the last word.
  // (A product is single-use by definition: nothing is stapled to its ground floor.)
  const groundRetail = custom?.groundRetail ?? "auto";
  const mix = prod ? raw : capRetail(groundRetail === "off" ? raw : withStreetRetail(raw, fl, rec, econ, groundRetail === "on"), fl);
  const proposedBts = prod?.anchors.length ? undefined : custom?.bts;
  const bts = proposedBts
    && proposedBts.use !== "multifamily"
    && proposedBts.use in mix
    && proposedBts.sf > 0
    ? { ...proposedBts, sf: Math.min(rentable * (mix[proposedBts.use] ?? 0), proposedBts.sf) }
    : undefined;
  // A product's anchors (or its one tenant) are let before the slab, at the
  // product's own share of the building (products.ts).
  const preLet = prod ? Math.max(0, Math.min(1, anchorShare(prod))) : 0;
  const btsShare = bts ? Math.max(0, Math.min(1, bts.sf / Math.max(1, rentable))) : preLet;

  // the budget is the sum of the jobs, not a number attached to a label
  // ...priced on GROSS. You pay for the core; you do not let it.
  const specK = o.grades ? gradesCostMult(o.grades) : specCostMult(spec);
  // A product is priced as its own job — shell, power, the paved acres and the
  // landscaped ones (products.ts) — and then exactly as every other building:
  // the cost index, the contract, the spec, this site's own bid.
  // ...and at THIS JOB'S OWN BID, not the town's average one: the tender is
  // run for the feet the scheme came to, and the hard cost is direct cost
  // times one plus the bid that won it (contractors.ts tenderQuote).
  // With no tender of its own (the land market's residual, a firm pricing a
  // frame, a plan before the contractors have a book) a job is priced at the
  // tender a typical builder expects for its size (contractors.ts
  // expectedTenderRatio), not at the town's average bid.
  const bid = custom?.bidOf?.(gsf) ?? null;
  const bidK = bid ? bid.ratio : expectedTenderRatio(econ, gsf);
  const hardCost = site && prod
    ? Math.round(productHardCostBase(prod, site) * econ.costIdx * bidK * (1 + CONTRACT_PREMIUM[contract]) * specK * (custom?.costMult ?? 1))
    : Math.round(gsf * overMix(mix, (u) => HARD_COST_PSF[u] * constructionTypeMult(u, fl)) * econ.costIdx * bidK * heightPremium(fl) * (1 + CONTRACT_PREMIUM[contract]) * specK * (custom?.costMult ?? 1) * (1 + EXTERIOR_CLOSURE_SHARE * (formSkin - 1)));
  const softCost = Math.round(hardCost * SOFT_COST);
  const demo = !o.asIfVacant ? wreckCost(rec.bldgArea, econ.costIdx) : 0;
  const contingency = Math.round((hardCost + softCost) * CONTINGENCY);

  // What the finished building will be underwritten on — see underwritingEcon.
  const uw = o.uw ?? underwritingEconOf(econ, o.rentMult ?? 1);
  const asBuilt0 = asBuiltRec(rec, o.use, gsf, fl, spec, mix);
  // The product travels on the record, as it will on the delivered building
  // (value.ts reads it for the shop depth and the cap), and so does the
  // anchor's draw: an anchored centre's inline shops trade at its trade
  // area's address (value.ts retailDemandOf).
  const draw = prod?.tradeRadiusM && prod.anchors.length ? custom?.product?.draw : undefined;
  const asBuilt = prod
    ? ({ ...asBuilt0, product: prod.key, ...(draw !== undefined ? { retailDraw: draw } : {}) } as ParcelRecord)
    : asBuilt0;
  legMemoOpen(asBuilt);
  // THE BUILDING AS IT OPENS (2026-12-11). Every read of the finished
  // building below — its rent, its score in the market, its cap — is at the
  // condition it opens in, the index delivery stamps on the deed (dev.ts:
  // openingCondIdx of its spec, under its ceiling, which a new building's
  // never binds). The desk read the grade's WORD ("good") with no index, so
  // the cap read the grade's centre (0.865) and the rent read the score of
  // the record it was handed — a bare lot's, yearBuilt 0, which the street's
  // condition curve takes for a worn building (0.43, grade B) — under the
  // good grade's rent multiplier. Measured on test/delivery-networth (seed
  // 12007, 7-floor flats): rent $20.79/sf on the desk against $18.84 on the
  // delivered deed, the cap 6.98% against 6.66%: one building, two answers.
  const openIdx = openingCondIdx(spec);

  // THE LEASE-UP RESERVE.
  //
  // A building is not finished when the scaffolding comes down; it is finished
  // when it is full, and getting there costs money that never appears in the
  // headline budget: fit-out for every tenant, commissions to the brokers who
  // found them, and the carry on an empty building for months. Every job is
  // spec, so the whole building carries this — letting it during construction
  // is what claws it back.
  // AND THE OPERATING DEFICIT, WHICH IS THE PART THAT KILLED PEOPLE.
  //
  // The old reserve carried TEN MONTHS of operating cost. A commercial
  // building takes thirty-eight months to fill — that is the lease-up curve
  // the space market itself runs — and for every one of those months the
  // mini-perm charges interest on the whole balance. Ten months of opex on a
  // job carrying a $620k-a-year coupon is not a reserve, it is a down payment
  // on one.
  //
  // Traced end to end: a $11.5M office job delivered on programme, on budget,
  // with $0.6M of contingency handed back. Its reserve ran dry sixteen months
  // later, with the building 65% empty and still filling exactly as the model
  // said it would. The lender took it. Nothing had gone wrong — the budget
  // simply did not contain the cost of owning the thing until it earned.
  //
  // A real development budget carries an operating deficit reserve sized to
  // the gap between debt service and income across the whole absorption
  // period. It is expensive, it is financed, and it is the single biggest
  // reason a marginal deal does not pencil. That is the point.
  const openSf = rentable;
  // THE FIT-OUT IS IN THE EFFECTIVE RENT ALREADY (2026-11-22). The rent below
  // is the market's EFFECTIVE rent (`marketRentPsfYr` reads `effRentIdx`), and
  // the effective index is what the street's leases net after the package: a
  // letting's allowance IS the suite's fit-out and the free months carry the
  // rest, so what the landlord keeps is the effective rent and nothing more
  // (leasing.ts letterTerms / streetRolls signAt; #844). A fixed sheet of TI
  // on top — $32 office, $22 shops, $5 sheds, $7 flats, unsourced, the same in
  // a glut and a shortage — paid the fit-out twice, once out of the rent and
  // once out of the budget. One quantity, one answer: a new building's space
  // lets at the market's effective rent, fit-out inside it. A product keeps
  // its own sheet (products.ts), which is struck on its own lease terms.
  const tiPsf = prod ? prod.tiPsf : 0;
  // Underwrite the rent tenants actually pay after market-wide concessions —
  // `marketRentPsfYr` already reads the EFFECTIVE index. This used to be
  // multiplied by effRentIdx/rentIdx a second time, so the desk's commissions
  // and its deficit were struck on a rent with the concessions taken off twice.
  const rentPsf0 = marketRentPsfYr(asBuilt, uw, "good", openIdx);
  // A product's spec space pays its own commission on its own term (products.ts lcPct x termY).
  // THE COMMISSION IS THE STREET'S (2026-11-22): a new building is let by a
  // leasing exclusive, paid EXCLUSIVE_FEE (6%, the top of the 4-6% of aggregate
  // base rent the trade charges; leasing.ts, sourced there) on the FACE rent
  // over the market's lease term for the use (LEASE_TERM_M, sourced in
  // market.ts) — the same law the player's exclusive pays. The face is the
  // effective rent grossed up by the market's package (space.ts packageOf).
  // This was 4.5% of the effective rent over six years for every use, both
  // numbers unsourced. Flats let on a year's lease without a broker.
  const lcPsf = prod
    ? rentPsf0 * prod.lease.termY * prod.lcPct
    : rentPsf0 * overMix(mix, (u) => letCommissionPsf(econ, u, 1));
  // LEASE-UP DURATION IS WHAT THE MARKET LETS (2026-11-07). A new building
  // lets from every tenant shopping — growth and every tenant whose lease is
  // up (flight to quality) — and wins them in proportion to its share of the
  // space on offer (`leaseUpMonths`): the vacancy it opens into, with the
  // pipeline already in the ground and its own floors in it (`forwardVacancy`),
  // over the market's gross lettings a month. A tower the size of half the
  // town's office stock is half the space on offer and waits for the market
  // to let it, years of empty floors; a shed on a big lot barely moves it.
  // This replaces four pieces that each needed a yardstick: an observed base
  // (19 months for flats, 38 for commercial, a product's own) scaled by
  // availability against "natural" vacancy, a size factor against a typical
  // 45k sf scheme, a floor at the whole market's take-up, and the concession
  // package at delivery against a natural schedule (`ownConc`).
  //
  // The clock is the time constant of the building's empty feet, and so the
  // months of full rent the lease-up loses; the reserve below runs the
  // market's absorption curve (0.2 + 0.8 t^0.75), whose mean occupancy is
  // 0.657 of stabilised, over the span that loses the same rent:
  // carry = clock x the unlet share / (1 - 0.657). (A product's anchors sign
  // before the slab: their share loses nothing.)
  // THE MARKET IT OPENS INTO IS ITS OWN TIER (2026-11-19). The appraiser
  // reads a building's occupancy off the vacancy of its own quality tier
  // (value.ts useOccupancy, `scoreVacOf`: a Class C building reads the C
  // market), and this read the whole class's. A new building lets against
  // the new buildings: measured, seed 12007, the top two office tiers went
  // 22% and 1% vacant to 32% and 29% in five years of starts while the class
  // read 13-22%, and the developers kept underwriting the class's vacancy
  // and building into their own glut — one quantity with two answers. So the
  // scheme's study starts from its tier's vacancy today (at the score the
  // finished building will carry) and moves it by what the class study says
  // the pipeline and its own feet do between now and delivery.
  // Foundations, core, facade and fit-out: use the same class schedule the
  // market's delivery controls are calibrated to, then move toward its slow
  // end as height rises. The old player-only `10 + floors*0.85` made a
  // fourteen-storey office a 22-month job while every other office builder
  // took 30–44; after unifying the hurdle that split showed up immediately as
  // a 21-month breaks→deliveries cycle.
  const scheduleClass = dominantOf(mix);
  // (indexed, not destructured: array destructuring walks the iterator — pure performance; changes no number)
  const buildM = BUILD_MONTHS[scheduleClass];
  const monthsLo = buildM[0], monthsHi = buildM[1];
  const heightShare = Math.max(0, Math.min(1, (fl - 1) / 20));
  // (A product keeps its own schedule [BUILD]: a tilt-up box is not a tower.)
  const months = prod ? productBuildMonths(prod, gsf) : Math.round(monthsLo + (monthsHi - monthsLo) * heightShare);

  const tierVacOf = (u: BuiltClass) => {
    if (!econ.bands?.[u]) return undefined;
    return scoreVacOf(econ, u, overallScore(asBuilt, econ, u, openIdx));
  };
  const fwdMemo: Partial<Record<BuiltClass, number>> = {};
  const fwdOf = (u: BuiltClass) => (fwdMemo[u] ??= fwdOfRaw(u));
  const fwdOfRaw = (u: BuiltClass) => {
    // TO ITS OWN DELIVERY DATE (step 7 PR 7.07): the lead to the start plus
    // the build, as market.ts forwardVacancy's note says a developer reads.
    // Until 7.07 every caller read the default 18 months.
    const fwd = forwardVacancy(econ, u, rentable * (mix[u] ?? 0), (o.leadM ?? 0) + months, undefined, rec.bbl);
    const tier = tierVacOf(u);
    if (tier === undefined) return fwd;
    const now = econ.cityVac?.[u] ?? openingVac(u);
    return Math.max(0, Math.min(1, 1 - (1 - tier) * (1 - fwd) / Math.max(1e-6, 1 - now)));
  };
  const leaseUpClock = leaseUpMonths(econ, mix, rentable, preLet, fwdOf);
  // ONE SHAPE FOR ONE LEASE-UP (2026-11-22). The clock above is the market's
  // own: a building wins lettings in proportion to its share of the space on
  // offer, so its empty feet decay as e^(-t/tau) with tau = the clock
  // (leaseUpMonthsOf), and the takeout test below reads the same exponential.
  // The deficit and the forgone income used to integrate a second shape — a
  // power curve, 0.2 + 0.8 (t/N)^0.75, opening 20% let whatever was pre-let,
  // its constants unsourced. Now both read the clock's: the share of the
  // building still to let at month t is (1 - preLet) e^(-t/tau), and the
  // months of full emptiness it adds up to, summed month by month, is
  // (1 - preLet) / (1 - e^(-1/tau)).
  const tauM = Math.max(1e-6, leaseUpClock);
  const decayM = Math.exp(-1 / tauM);
  const emptyMonths = (1 - clampP(preLet, 0, 1)) / (1 - decayM);
  const opex0 = overMix(mix, (u) => opexPsf(u, econ, false) * locOpexMult(rec, econ, u));
  const recovery0 = overMix(mix, (u) => RECOVERY_RATE[u]);
  // STABILISED AT FAIR SHARE: the vacancy of the market it opens into, its
  // own floors in it — never fuller than its own turnover allows. The reserve
  // used 0.90 (0.95 for flats) whatever the market was doing, and the NOI the
  // appraisal's stabilised occupancy (value.ts `useOccupancy`: a pull toward a
  // "natural" vacancy, plus a location premium) — so a prime retail lot
  // underwrote 94% let in a market 15% empty. The scheme's own forecast is
  // the developer's question: what its market will let, its own feet in it.
  // (Memoised by use for this call — pure performance; changes no number: the
  // same pure read of the same econ, asked four or five times per use by the
  // NOI stacks below.)
  const stabMemo: Partial<Record<BuiltClass, number>> = {};
  const stabOccOf = (u: BuiltClass) => (stabMemo[u] ??= 1 - stabilisedVacancy(econ, u, fwdOf(u)));
  const stabOcc0 = overMix(mix, stabOccOf);
  // Debt service during lease-up is interest-only on the takeout, which is
  // sized off construction cost — a circular reference resolved the honest
  // way, by estimating it off the cost known so far rather than pretending it
  // is zero.
  const preReserve = hardCost + softCost + demo + contingency;

  // The construction lender funds construction. It does not refinance the
  // equity you already sank into the ground.
  // The lender's max is the ceiling; how much of it you TAKE is your call.
  // Less debt is a slower clock and a smaller reserve; more is more building
  // per dollar of equity and a harder landing if lease-up runs long.
  //
  // Quoted on the construction cost before the reserves, because the reserves
  // are sized off the leverage and the leverage cannot wait for them. The
  // difference to the desk's own sizing is a rounding error; the difference to
  // the borrower of getting the reserve wrong is the building.
  // ONE VALUATION IDENTITY. Stabilised NOI is the same stack the street marks
  // with (`noiYr(..., true)`), and the exit yield is the same tax-loaded
  // capitalisation `assetValue` uses — read at the underwritten market (see
  // underwritingEcon). BTS overlays the committed share on top of that read.
  // (What this building does to its own market — a fifth of the town's
  // office stock lets into the glut it creates — is its feet in the space on
  // offer: the lease-up clock and the stabilised occupancy above.)
  // the underwritten, the lender's and the lender's floored NOI, one pass (value.ts devNoiTriple)
  const lenderOcc = (u: BuiltClass) => u === "multifamily" ? Math.min(stabOccOf(u), 1 - LENDER_MIN_UW_VACANCY) : stabOccOf(u);
  const noi3 = asBuilt.class !== "land" && asBuilt.bldgArea ? devNoiTriple(asBuilt, uw, econ, stabOccOf, lenderOcc, openIdx) : null;
  const marketStabNoi = noi3 ? noi3.uw : noiYr(asBuilt, uw, "good", true, openIdx, stabOccOf);
  const stabLines = (o.lean ? undefined : noi3 ? noi3.lines : noiLines(asBuilt, uw, "good", true, openIdx, stabOccOf)) as ReturnType<typeof noiLines>;
  let stabNoi = marketStabNoi;
  let marketShare = 1;
  if (btsShare > 0 && bts) {
    marketShare = 1 - btsShare;
    const opex = overMix(mix, (u) => opexPsf(u, econ, false) * locOpexMult(asBuilt, econ, u));
    const recovery = overMix(mix, (u) => RECOVERY_RATE[u]);
    const egiPsf = bts.rentPsf + opex * recovery;
    const btsNoi = rentable * (egiPsf - opex - egiPsf * MGMT_FEE);
    stabNoi = marketStabNoi * (1 - btsShare) + btsNoi * btsShare;
  }
  // THE ANCHORS SIGN BEFORE THE SLAB, AT THEIR OWN RENT (products.ts). A
  // grocer pays about half what the shops behind it pay, for twenty years; a
  // pad's one tenant pays the market for fifteen. Each is a lease like a
  // build-to-suit's (the same NOI stack), and delivery hands each one its
  // space (dev.ts deliver). The inline shops are let at the market — at the
  // address the anchor gives them, which is the co-tenancy (asBuilt.retailDraw).
  const anchors: BtsCommitment[] = [];
  let anchorFree = 0;   // the fixturing months the anchors occupy rent-free, $
  if (prod && site) {
    for (const a of prod.anchors) {
      const each = Math.floor((rentable * a.share) / a.n);
      if (each <= 0) continue;
      // an anchor's rent is the inline rent times the product's ratio
      const rentRaw = rentPsf0 * a.rentRatio;
      for (let i = 0; i < a.n; i++) {
        anchors.push({
          name: "", sector: prod.use === "industrial" ? "logistics" : a.label === "big box" ? "apparel" : "food",
          credit: a.credit, use: prod.use, sf: each, rentPsf: +rentRaw.toFixed(2),
          termM: a.termY * 12, tiPsf: a.tiPsf, recovery: "nnn", signedM: econ.m ?? 0, bumpPct: a.bumpPct,
          floors: 1, coverage: cov,
        });
        anchorFree += rentRaw * each * a.freeM / 12;
      }
    }
  }
  const anchorSf = anchors.reduce((t, x) => t + x.sf, 0);
  if (anchorSf > 0) {
    const opex = overMix(mix, (u) => opexPsf(u, econ, false) * locOpexMult(asBuilt, econ, u));
    const recovery = overMix(mix, (u) => RECOVERY_RATE[u]);
    let aNoi = 0;
    for (const x of anchors) {
      const egiPsf = x.rentPsf + opex * recovery;
      aNoi += x.sf * (egiPsf - opex - egiPsf * MGMT_FEE);
    }
    const inlineShare = Math.max(0, 1 - anchorSf / Math.max(1, rentable));
    stabNoi = marketStabNoi * inlineShare + aNoi;
    marketShare = inlineShare;
  }
  // THE EXIT YIELD IS THE MARKET'S CAP PLUS THE PROPERTY TAX, and nothing is
  // counted twice. `stabNoi` is NOI BEFORE property tax (value.ts noiYr: the
  // operating stack carries no tax line), and the cap index is defined NET of
  // tax (propmarket.ts impliedCap backs the tax out of every trade). So the
  // value is pre-tax NOI over cap + the owner's effective tax rate — the
  // appraiser's tax-loaded capitalisation rate (Appraisal Institute, The
  // Appraisal of Real Estate) — which is exactly after-tax NOI over the cap.
  // The tax is the bill's own rate (taxRate: COMMERCIAL_EFFECTIVE [S] times
  // the council's levy) times the share the owner bears (taxBorneShare: flats
  // all of it, offices less their recoveries, triple-net shops and sheds
  // none). The cap is this building's on the market's cap index — the exit
  // every builder in town and the land residual underwrite (`uw` passes the
  // cap through); `capToday`, the same building on the live econ, is the same
  // number, kept for the desk to show.
  // A PRODUCT'S OWN BUYER POOL (products.ts capSpread): a pad's net-lease
  // buyers pay a thinner cap than a power centre's, a bulk shed's than a
  // plant's. The standing building's buyer reads the same spread
  // (propmarket.ts dealView `prod`), so the scheme exits at the cap it would
  // trade at once built — one quantity, one answer.
  const prodSpread = productCapSpread(asBuilt.product);
  const exitCap = capRateFor(asBuilt, uw, "good", openIdx) + prodSpread;
  // (`uw` overrides only the rent indices and capRateFor reads none of them, so
  // the live econ's cap is this one; read once)
  const capToday = exitCap;
  const taxLoad = taxRate(uw) * taxBorneShare(asBuilt);
  const fullYieldPct = exitCap + taxLoad * 100;
  // AN ABATEMENT IS WORTH WHAT IT FORGIVES (citygov.ts: 421-a / ICAP). The
  // building is assessed at full value and billed `1 - pct` of the tax for
  // `years`; a buyer pays the full-tax value plus the present value of the
  // tax not charged, discounted at the building's own all-in yield:
  //   V' = V (1 + t·pct·a(years, y))  =>  y' = y / (1 + t·pct·a)
  // so every reader of the exit yield — the desk's hurdle, the lender's 75%
  // of value, the land residual — sees the same abated value. A job carries
  // the abatement in force when it was planned (`o.abate`, else the
  // council's current one).
  const abate = o.abate !== undefined ? o.abate : econ.gov?.policy.abate ?? null;
  let exitYieldPct = fullYieldPct;
  if (abate && abate.pct > 0 && abate.years > 0 && taxLoad > 0) {
    const y = fullYieldPct / 100;
    const ann = y > 0 ? (1 - Math.pow(1 + y, -abate.years)) / y : abate.years;
    exitYieldPct = fullYieldPct / (1 + taxLoad * abate.pct * ann);
  }
  // The tax the finished building pays in its first stabilised year, after any abatement.
  const taxYr1 = fullYieldPct > 0 ? (stabNoi / (fullYieldPct / 100)) * taxLoad * (1 - (abate?.pct ?? 0)) : 0;

  const cq = o.quote(mix, preReserve);
  let ltcMax = cq.open ? cq.ltcMax : 0;
  // WHICH TEST SIZED THE ADVANCE, said to the borrower (the build desk prints
  // it): the desk's loan-to-cost, the appraisal, or the takeout.
  let ltcSizedBy: LtcSizedBy = { test: "cost" };
  // THE BANK APPRAISES THE BUILDING, NOT THE DEVELOPER'S HOPES (2026-10-14).
  // The supervisory ceiling cited in constructionLtc is a loan-to-VALUE limit
  // on the as-completed appraisal (80% for commercial construction, Interagency
  // Guidelines, 12 CFR 365 App. A), and a bank's house limit sits inside it —
  // 65-75% of as-stabilised value is the common term sheet. This desk lent up
  // to 80% of COST whatever the building would be worth, so a scheme worth
  // nine-tenths of its cost borrowed like a good one: measured, 68% of the
  // street's starts were worth less than they cost on their own pro forma
  // the day they broke ground, and half opened under water. The advance is
  // now the lesser of the cost test and 75% of the stabilised value.
  // On the cost the advance is quoted on (before the reserves, as above).
  // ...ON THE LENDER'S OWN VACANCY FLOOR. A desk sizes the loan on the
  // greater of the vacancy the building is underwritten at and its own
  // minimum (LENDER_MIN_UW_VACANCY, flats): the spec space's occupancy above that
  // floor is taken out of the NOI the advance is sized on — never out of the
  // rent, the value, the land or the decision to build.
  const contracted = Math.max(btsShare > 0 && bts ? btsShare : 0, anchorSf / Math.max(1, rentable));
  // ...AT TODAY'S RENTS, NOT THE DEVELOPER'S FORECAST (2026-11-18). `uw` is the
  // developer's read of the market at delivery — today's rents moved by the
  // market's own adaptive expectation (underwritingEcon: up to 1.75x) — and
  // the loan was sized on it, so in a run-up the bank lent on the boom the
  // developers were extrapolating. An appraisal for a construction loan
  // values the building at the market's rents as they are (the as-stabilised
  // value on current market rent; a forecast is the sponsor's equity risk).
  // A contracted lease (the build-to-suit overlay, stabNoi over the market's)
  // is income the bank does lend on.
  const bankMarketNoi = noi3 ? noi3.bank : noiYr(asBuilt, econ, "good", true, openIdx, stabOccOf);
  // The lender's floor binds only on flats (`lenderOcc`). Where the building
  // has none, or its flats already underwrite below the floor, `lenderOcc` IS
  // `stabOccOf` and the second NOI stack is the first one again — pure
  // performance; changes no number.
  const lenderFloorBinds = mix.multifamily !== undefined && !(stabOccOf("multifamily") <= 1 - LENDER_MIN_UW_VACANCY);
  const bankSpecNoi = lenderFloorBinds ? (noi3 ? noi3.spec : noiYr(asBuilt, econ, "good", true, openIdx, lenderOcc)) : bankMarketNoi;
  const loanNoi = (stabNoi - marketStabNoi) + bankMarketNoi - (bankMarketNoi - bankSpecNoi) * (1 - contracted);
  if (preReserve > 0 && exitYieldPct > 0) {
    const ltvCap = 0.75 * (loanNoi / (exitYieldPct / 100)) / preReserve;
    if (ltvCap < ltcMax) ltcSizedBy = { test: "value", value: loanNoi / (exitYieldPct / 100) };
    ltcMax = Math.max(0, Math.min(ltcMax, ltvCap));
  }
  // ...AND ON WHAT WILL PAY IT OFF (2026-11-18). A construction loan is repaid
  // by its takeout, and the takeout lends on income in place, not on the
  // building as if full: a mini-perm converts on the coverage the rent roll
  // actually throws off when the construction term runs out. Construction
  // loans run 24-36 months against an 18-24-month build, so the building has
  // about a year to let before it must carry its permanent debt
  // (TAKEOUT_LEASE_M; DSCR_TAKEOUT, the common mini-perm conversion test) [S~:
  // construction and mini-perm term sheets]. What it has let by then is the
  // market's own lease-up clock (above: the time constant of its empty feet,
  // its own floors and the pipeline in the space on offer), from the share
  // contracted at the slab. Sized on the stabilised value alone, the desk lent
  // into any glut — measured, the town's developers started 92-225k sf of
  // office a year while its vacancy climbed 9% to 22%, and office lost 30-60%
  // of its real rent in the decade that followed.
  if (preReserve > 0 && cq.ratePct > 0) {
    const letAtTakeout = contracted + (1 - contracted) * (1 - Math.exp(-TAKEOUT_LEASE_M / Math.max(1, leaseUpClock)));
    const takeoutCap = (loanNoi * letAtTakeout) / (DSCR_TAKEOUT * cq.ratePct / 100) / preReserve;
    if (takeoutCap < ltcMax) ltcSizedBy = { test: "takeout", letShare: letAtTakeout, leaseUpM: leaseUpClock, afterM: TAKEOUT_LEASE_M, dscr: DSCR_TAKEOUT };
    ltcMax = Math.max(0, Math.min(ltcMax, takeoutCap));
  }
  // A bankable lease turns speculative construction into contracted credit.
  // The boost is bounded by anchor share and covenant; it cannot exceed an
  // ordinary senior construction advance.
  // The let share borrows at the credit-lease advance; the rest of the
  // building (shops at grade under an anchored office, say) at what the desk
  // would lend on it spec. Taking the let share alone, as this used to, lent
  // nothing at all against the unlet floors — so an 85%-let office borrowed
  // less than the same building bare.
  if (bts && bts.credit >= 1) {
    const btsAdvance = (bts.credit === 2 ? 0.68 : 0.58) * btsShare + ltcMax * (1 - btsShare);
    if (btsAdvance > ltcMax) ltcSizedBy = { test: "lease" };
    ltcMax = Math.max(ltcMax, btsAdvance);
  }
  // ...and so does a product's signed anchor paper, share by share.
  const anchorLet = anchorSf / Math.max(1, rentable);
  if (anchorSf > 0) {
    let adv = 0;
    for (const x of anchors) adv += (x.credit === 2 ? 0.68 : 0.58) * (x.sf / Math.max(1, rentable));
    if (adv + ltcMax * (1 - anchorLet) > ltcMax) ltcSizedBy = { test: "lease" };
    ltcMax = Math.max(ltcMax, adv + ltcMax * (1 - anchorLet));
  }
  // Math.min(x, undefined) is NaN, and a NaN here does not throw — it becomes
  // the commitment, then the equity, then the firm's cash, and the first thing
  // anyone sees is a balance sheet reading NaN twenty months later. Anything
  // that is not a real number is simply not a request.
  const wanted = Number.isFinite(o.ltcWanted as number) ? (o.ltcWanted as number) : ltcMax;
  const ltc = Math.max(0, Math.min(ltcMax, wanted));
  // ...AND IT PRICES TIGHTER. A construction loan against a signed credit
  // lease is underwritten to the tenant, not to lease-up: pre-leased credit
  // deals are commonly quoted 50-100bp inside spec. Estimate, scaled by how
  // much of the building is let and how good the name is.
  const anchorCut = anchors.reduce((t, x) => t + (x.credit === 2 ? 0.75 : 0.5) * (x.sf / Math.max(1, rentable)), 0);
  const ratePct = bts && bts.credit >= 1
    ? +(cq.ratePct - (bts.credit === 2 ? 0.75 : 0.5) * btsShare).toFixed(3)
    : anchorSf > 0 ? +(cq.ratePct - anchorCut).toFixed(3)
    : cq.ratePct;

  // THE DEFICIT IS AN INTEGRAL, NOT AN AVERAGE.
  //
  // Averaging income across the whole lease-up and comparing it to average
  // debt service reserves nothing, because the stream is deeply negative for
  // eighteen months and positive for twenty, and the two cancel. A reserve
  // sized that way is exactly zero on a job that needs half a million dollars
  // — which is the arithmetic that took the first building. What the reserve
  // has to cover is the SHORTFALL WHILE THERE IS ONE: sum the months the
  // building cannot pay its own coupon, and ignore the months it can, because
  // by then the money has already been spent.
  // at the loan's own coupon (`ratePct`, the desk's quote above); it read the index + 2.1, a private price
  const dsMonthly = (preReserve * ltc * (ratePct / 100)) / 12;
  // THE SHORTFALL AND THE FORGONE INCOME, ON THE CLOCK'S EXPONENTIAL. The
  // income the lease-up gives up is the stabilised income times the empty
  // share, month by month: in closed form, the months of full emptiness
  // (`emptyMonths`) times a month's income on the feet still to let. The
  // reserve funds the months the roll cannot pay the construction coupon,
  // walked month by month until it can — and no longer than the loan's own
  // life after delivery (TAKEOUT_LEASE_M): past that the loan converts on the
  // income in place, and a coupon the building still cannot pay is the
  // takeout test's question (below), not the construction reserve's.
  let deficit = 0;
  const lostM = (openSf * stabOcc0 * (rentPsf0 + opex0 * recovery0)) / 12;
  const forgoneNoi = lostM * emptyMonths;
  if (dsMonthly > 0) {
    let emptyT = 1 - clampP(preLet, 0, 1);
    for (let t = 0; t < TAKEOUT_LEASE_M; t++, emptyT *= decayM) {
      const occT = stabOcc0 * (1 - emptyT);
      const noiT = (openSf * (rentPsf0 * occT - opex0 * (1 - recovery0 * occT))) / 12;
      // income only rises with the lettings, so the first month the roll
      // covers its coupon is the last the reserve has to fund
      if (noiT >= dsMonthly) break;
      deficit += dsMonthly - noiT;
    }
  }
  deficit = Math.round(deficit);
  // the running cost of the floors still to let, over the same months (the
  // turnover vacancy of a stabilised building is in its stabilised income)
  const carry = Math.round(openSf * opex0 * stabOcc0 * (emptyMonths / 12));
  // WHAT THE BUILDING DOES NOT EARN WHILE IT LETS (2026-11-20). The yield on
  // cost divides the STABILISED income by the cost, as if the income began
  // the day the building opened. The lease-up above charged the months to
  // let only two ways: the running costs of the empty floors (`carry`) and
  // the coupon the rent roll cannot yet pay (`deficit`) — on the loan taken.
  // So money in an empty building cost something only if it was borrowed:
  // an equity builder's five-year lease-up cost it nothing, and since a desk
  // cuts its advance when space lets slowly (the takeout test below), the
  // slower the market the SMALLER the charge. Measured, seed 4000, years 1-3
  // (main after #828): twenty firms each started one ~24k sf office at
  // 10-12% vacancy and falling rents, the pipeline at 15% of the stock, on
  // pro formas whose lease-up line was 1.8 years of income against a clock
  // reading 48-60 months; the town went to 25% vacant.
  //
  // What the wait costs is the income not earned over it, whoever's money is
  // in the building: each month of the lease-up, the stabilised income less
  // what the roll pays at that month's occupancy. Summed over the clock's
  // exponential that is the clock's months of full income (the integral
  // of the building's empty feet, `leaseUpMonths`). It is the appraiser's
  // deduction for a building in lease-up (value.ts leaseUpMark `forgone`),
  // read by the developer before it builds instead of by the valuer after.
  // It goes in the denominator the yield and the land are struck on, not in
  // the budget: nobody writes a cheque for income they did not receive. The
  // running costs and the unpaid coupon above are part of the same
  // shortfall, so only what they do not already cover is added.
  // (`forgoneNoi` is summed above, on the clock's exponential.)
  // TI tracks construction cost. Lease commissions are already a fraction of
  // today's rent (months × rate) — multiplying them by costIdx double-counts
  // a century of rent inflation and made lease-up reserves larger than hard
  // cost late-century, so densify could not clear a structural office short
  // even when stab NOI / build cost cleared the hurdle. Same split
  // `leaseUpValue` already uses for the vacant-building fill cheque.
  const specLeaseUp = Math.round(openSf * (tiPsf * econ.costIdx + lcPsf)) + carry + deficit;
  // The commission on the anchor's lease steps down with the term, as
  // landlord schedules do: the full 2% of rent on the first ten years, half
  // that on the next ten, nothing past twenty. Charged flat on every year, a
  // fifty-year lease paid a whole year's rent to the broker and the longest,
  // best paper on the desk penciled worst.
  const commissionYears = bts ? Math.min(bts.termM / 12, 10) + 0.5 * Math.max(0, Math.min(bts.termM / 12, 20) - 10) : 0;
  // A product's anchors: the same allowance and stepped commission, and the
  // fixturing months they occupy rent-free [LEASE].
  const anchorYears = (termM: number) => Math.min(termM / 12, 10) + 0.5 * Math.max(0, Math.min(termM / 12, 20) - 10);
  const anchorCost = bts
    ? Math.round(bts.sf * bts.tiPsf * econ.costIdx
      + bts.rentPsf * bts.sf * commissionYears * 0.02)
    : anchors.length && prod
      ? Math.round(anchorFree + anchors.reduce((t, x) => t + x.sf * x.tiPsf * econ.costIdx + x.rentPsf * x.sf * anchorYears(x.termM) * 0.02, 0))
      : 0;
  const leaseUp = Math.round(specLeaseUp * (1 - btsShare));
  const leaseUpForgone = Math.round(Math.max(0, forgoneNoi - carry - deficit) * (1 - btsShare));
  const costTotal = hardCost + softCost + demo + contingency + leaseUp + anchorCost;


  // THE INTEREST RESERVE, SIZED TO ACTUALLY DO ITS JOB.
  //
  // A construction lender does not send the borrower a bill. It sizes a pot
  // inside its own commitment, advances the interest to itself out of that pot
  // every month, and takes the whole thing out — principal and capitalised
  // interest together — when the perm lender refinances it at delivery. The
  // borrower's cash goes into the building, not into carry.
  //
  // Sized on the average outstanding balance, grossed up for compounding and
  // for a schedule that runs long. Anything left over is released at delivery.
  // The commitment has to cover its own carry as well as the building, and
  // since the reserve is a function of the commitment and the commitment is a
  // function of the reserve, solve it rather than iterate:
  //     C = ltc * (cost + rC)  =>  C = ltc*cost / (1 - ltc*r)
  const rFrac = costTotal > 0 ? reserveFor(1, ratePct, months) : 0;
  const commitment = Math.round((ltc * costTotal) / Math.max(0.35, 1 - ltc * rFrac));
  const interestReserve = Math.round(reserveFor(commitment, ratePct, months));
  // ORIGINATION IS A COST OF THE PROJECT, not a fee that happens next to it —
  // paid in cash at close and capitalised into project cost by every developer
  // who has ever filled one in. Computed here rather than added to costTotal
  // because the commitment is sized off costTotal.
  const pointsCost = commitment > 0 ? Math.round(commitment * cq.points) : 0;


  return {
    asBuilt, mix, floors: fl, coverage: cov, gsf, rentable,
    hardCost, softCost, demo, contingency, leaseUp, anchorCost, costTotal, months,
    ...(bid ? { bid: { gc: bid.gc, name: bid.name, markup: bid.markup } } : {}),
    ltc, ltcMax, ltcSizedBy, ratePct, lender: cq.lender, points: cq.points, commitment, interestReserve, pointsCost,
    leaseUpForgone, leaseUpTauM: leaseUpClock,
    nonLandBasis: costTotal + interestReserve + pointsCost,
    marketShare, leaseUpCovered: Math.round((carry + deficit) * (1 - btsShare)),
    ...(o.lean ? {} : { useLines: useLinesOf(asBuilt, econ, mix, openIdx) }),
    stabNoi, noiLines: stabLines, exitCap, capToday, exitYieldPct, taxYr1, abate,
    landCarryRate: landCarryFactor(months, econ),
    bts, btsShare,
    ...(prod && site ? { product: { key: prod.key, site, anchors, ...(draw !== undefined ? { draw } : {}) } } : {}),
  };
}
