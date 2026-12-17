// THE PROPERTY MARKET (ONE_ECONOMY_PLAN.md step 7).
//
// Owner: "cap rates come from what named bidders will actually pay ... a real
// simulated, transactional market"; "everyone is trying to buy the best deal
// they can and sell at the best price they can; that's where the market should
// be created."
//
// So there is no cap-rate equation left. What is here:
//
//   BUYERS. Every firm on the Players list underwrites a building itself: the
//   income in place and the income it settles at, the re-letting capital its
//   leases will eat, the capital plan its plant needs, a loan quoted by the
//   town's own desks for THIS building (lenders.ts / debt.ts — so a crunch is
//   a smaller loan at a wider spread), its own equity target from its strategy,
//   and its own read of where rent is going. That gives the most it would pay.
//   It bids under that by how much competition the broker says is in the room,
//   and never over what it can fund.
//
//   SELLERS. A named firm's reservation comes from its own situation: the loan
//   a sale has to clear, the tax a sale crystallises, what the building is
//   worth to it to keep, and whether it has to sell at all (a fund at the end
//   of its life, a book over its covenant, a firm in arrears).
//
//   DEALS. A price exists only when a bid clears a reservation.
//
//   READ-OUTS. Every closed building, and the best bid on every round that did
//   not close, goes on the cap tape as the cap rate it implies on the
//   appraiser's own income. A class's cap rate is the appraisers' index of
//   that tape — every print restated to a reference building through a
//   time-dummy hedonic grid, and weighed against what they already knew as it
//   arrives (Quan & Quigley 1991) — simply stale when nothing has traded; the
//   grid's location, condition and spec slopes are the appraiser's
//   per-building adjustments. Appraisals (value.ts
//   capRateFor), lenders' sizing and every mark in the game follow.
//
// What a crunch does to prices it does through the bidders: the desks cut the
// advance, widen the spread and tighten coverage, so each buyer's capital
// stack carries more of its own expensive equity, so it pays less. Nothing
// here says "spreads widen in a crunch".
import { landMemoGen, noteApprCheck, rawMarketAppraisal, assetValue, capRateFor, initialCondIdx, demandLinear, incomeValueAsIs, initialCondition, inPlace, landValue, noiYr, resolveRec, specWearMult, taxBorneShare, taxRate, interimUsePsfYr, useOccupancy, useRentableSf, useRentPsfYr, apprRentPsfYr, COND_DECAY, COND_WEAR_REF, overallScore, landRead, residualSchemeLive, hiddenFromStreet, GAP_CLOSE_YR, gapDuration, rollTerms, rollDurations, type RollTerms, ordinaryRollRent, contractPremiumValue, COND_BANDS, condGrade, noiAfterTaxYr, leaseUpGapNoiYr, letGapCommission, stabilisedOccupancy, rentableSf, scoreVacOf, locRiskPremium, locRiskTable, locFill, locBandCounts, LOC_MEMORY_M, LOC_YEAR_M, vacantPossessionCost, remainingAbatement, BUYOUT_PREMIUM, occupancy, streetCondition, streetCondIdxAt, condIdxForGrade, type Disclosure } from "./value";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { ApprIndex, BuiltClass, CapPrint, CapRead, Condition, Econ, GameState, Listing, Rival } from "./types";
import { CAP_PLAN_RATE, START_YEAR } from "./types";
import { underwrittenGrowthPct, RENT_BASE, CAP_BASE, LEASE_TERM_M } from "./market";
import { leaseUpMonthsOf } from "./proforma";
import { uses } from "./mix";
import { catchUpCapex, replacementCost } from "./dev";
import { productCapSpread } from "./products";
import { productById, stabViewFor, streetRateAt, streetRefiProceeds } from "./debt";
import { TI_ASK, renewalRefreshShare, ownerDisclosure } from "./leasing";
import { livingRivals, ownerOf, deployDiscountPp, contractedEquity, dealLtvCap, ltvCeiling, lineRoom, dealCallable, callForShort, ticketOf, withTicketMemo, dealRoom, inHandCounts, packageRoom, gainsTaxOn, streetSaleCost, firmMaxPrice, landBanker, buildsByMandate, reserveOf, exiting, staffOf, gradeOf, spreadAdj, deedCondIdx } from "./rivals";
import { firmLimit, buildEquityOf, boxAdmits, newRoom, firmAssetRate, INCOME_PLANS, ownRead, type Room, type PlanOpts } from "./plans";
import { mindOf, deedEndM, deedHeldM, capitalRow, type PlanKind } from "./firmMind";
export { VALUATION_SD };
import { rowOn, deskWithRoom, withLoanIndex, withLoanIndexHeld } from "./rivalDebt";
import { NOTICE_M, FORECLOSE_M } from "./workout";
import { why, whyGet, whyNation } from "./why";
import { beliefSignals, whyBelief, hearsOfListing, shopOf, VALUATION_SD } from "./beliefs";
import { brokerIdFor } from "./broker";
import { money } from "./money";
import { propertyTimeline } from "./history";

const K: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

// ---------------------------------------------------------------- the buyer's capital

/**
 * THE LAND FUND THAT WOULD RAISE (entrantBankerView): a land fund not yet
 * founded wants the middle of its kind of money's required return, the
 * land_fund row's premium band (firmMind.ts CAPITAL [S]) at its midpoint [M].
 * It was a private-equity style's 9.5 points (step 10.26 deleted the style
 * table).
 */
const entrantPremiumPp = () => (capitalRow("land_fund").premium[0] + capitalRow("land_fund").premium[1]) / 2;
/**
 * RISK PREMIA RUN HIGH WHEN RISK-FREE YIELDS ARE LOW (Duarte & Rosa 2015): a
 * buyer does not take its equity target down point for point with the last
 * points of a falling rate. The index a buyer adds its premium to is the loan
 * index bent toward ~2% as it approaches zero: i + 2(e^(-i/2) - e^(-5.4/2)),
 * which is the index itself above ~5. A shape parameter carried over from the
 * record of real yields against the ten-year (1990-2021: a slope of 0.6-0.75
 * from 1990 to 2007, 0.0-0.4 after).
 */
const BEND = 2, BEND_REF = 5.4;
export const bentIndex = (i: number) => i + BEND * (Math.exp(-i / BEND) - Math.exp(-BEND_REF / BEND));
/** Closing costs a buyer carries on top of the price: legal, title, diligence (closingFinance). */
export const BUY_CLOSING = 0.02;
/** Points on the acquisition loan (streetLoanCost charges about one).
 *  [S~] Commercial origination fees run 0.5-1% of the loan amount (CommLoan,
 *  "Loan origination fees"; commercialrealestate.loans glossary); one point is
 *  the top of that range. */
export const LOAN_POINTS = 0.01;
/**
 * RENT GROWTH MEAN-REVERTS: annual rent-growth autocorrelation runs 0.5-0.7 in
 * US office and industrial series, so a growth surprise decays at
 * -ln(0.6) a year, and a Gordon buyer capitalises g0 x y/(y + kappa) of it.
 */
export const GROWTH_DECAY = -Math.log(0.6);
/**
 * FIRST-PRICE SHADING, FROM THE AUCTION ITSELF. In a sealed first-price sale
 * with independent private values spread evenly (uniform, standard deviation
 * VALUATION_SD of value, so a half-width of sqrt(3) x that), the equilibrium
 * bid is v - (v - v_low) / n (Vickrey 1961; Krishna, Auction Theory, ch. 2):
 * a bidder at the middle of the spread shades by sqrt(3) x VALUATION_SD / n.
 * So a lone bidder bids about a tenth under its own number and a room of five
 * about 2% — which is what marketed sales show (winning bids within a few per
 * cent of the cover bid). It was 0.10 asserted as "a shape parameter"; the
 * derivation lands at 0.104 from a sourced dispersion.
 */
// A function, not a module constant: the worker bundles run this module before beliefs.ts.
const shade = () => Math.sqrt(3) * VALUATION_SD;
/** A firm's sealed bid in a room of `n`: its own number shaded for the competition (the derivation above). */
export const shadedBid = (max: number, n: number) => max * (1 - shade() / Math.max(1, n));
/** A bid with nobody else in the room: a private approach to an owner who has not listed. */
export const loneBid = (max: number) => shadedBid(max, 1);

/**
 * RE-LETTING CAPITAL. A commercial lease costs an allowance and a commission
 * every time it rolls — below NOI, so a buyer reserves for it. Renewal odds
 * underwritten in the investor surveys (PwC Real Estate Investor Survey):
 * office ~60%, retail ~65%, industrial ~70%. A new letter: the market's
 * allowance (TI_ASK, per foot per year of term) and a 4.5% commission
 * (rolloverReserve); a renewal: a refresh of a five-year-old fit-out
 * (renewalRefreshShare) and the 2% renewal commission.
 * [S~] office checked 2026-11: Altus Group ("The Darwinian evolution of the NYC
 * office market") reports overall office renewal probability recently below
 * 65% (older stock) and ~75% for newer buildings; an MIT thesis on 15,000+
 * leases (DSpace 1721.1/26714) finds realised renewal under the industry's
 * conventional 75%. The PwC attribution and the retail/industrial figures were
 * not re-checked.
 */
const RENEW_P: Partial<Record<BuiltClass, number>> = { office: 0.60, retail: 0.65, industrial: 0.70 };
const LC_NEW = 0.045, LC_RENEW = 0.02;
/** For the Rust port's table generator (tools/rs-tables.mjs); export only. */
export const PROPMARKET_K = { RENEW_P, LC_NEW, LC_RENEW, BEND, BEND_REF };

/** One building on the table, the parts of the underwriting that do not depend on who is bidding. */
export interface DealView {
  rec: ParcelRecord; bbl: string; k: BuiltClass;
  cond: Condition; condIdx: number;
  /** in-place contract NOI before property tax, $/yr */
  noiPre: number;
  /** stabilised NOI before property tax, $/yr */
  stabPre: number;
  /** of the shortfall to stabilised, the part that is space standing empty: what letting it adds, $/yr (value.ts leaseUpGapNoiYr) */
  vacGap?: number;
  /** the years this market takes to let space of the building's quality (proforma.ts leaseUpMonthsOf on its tier's vacancy) */
  toLetY?: number;
  /** the commission to let that empty space, $, once (value.ts letGapCommission): present with vacGap */
  fill?: number;
  /** the disclosed roll's leases and flats, for how long its gap lasts (value.ts rollTerms); absent where no roll is read (the steps, an undisclosed building) */
  roll?: RollTerms;
  /** the building's rent roll if it were ordinary, $/yr of face rent, read with `roll` (value.ts ordinaryRollRent) */
  ordRent?: number;
  /** the owner-borne property tax, as a share of value a year */
  tau: number;
  /** re-letting capital, $/yr */
  leaseCap: number;
  /** the capital plan the plant needs, $/yr (upkeepOf: on the building's replacement cost) */
  cx: number;
  /** deferred maintenance the buyer pays to bring the plant back to standard, $ once (dev.ts catchUpCapex) */
  catchUp: number;
  /**
   * the free rent the sitting roll has still to give, $ once (value.ts
   * remainingAbatement): the income above counts every lease at its contract
   * rent, so a buyer that keeps the tenants credits the months not yet burned
   * off, dollar for dollar, as the appraiser does (holdingValue). 0 where no
   * roll is read (the street's class income, the courthouse steps, a
   * stabilised reference building).
   */
  abate?: number;
  /** the street's loan: min(a x price, cap); the desk's rate, % */
  debtA: number; debtCap: number; rd: number;
  /** the desk's coupon at a share of the price, [ltv, rate %] rising to debtA — what a buyer borrowing less pays (streetRateAt) */
  rdCurve?: [number, number][];
  /** a special product's thinner buyer pool, points (products.ts capSpread) */
  prod: number;
  /** the dirt, for a buyer who builds */
  land: number;
  /** what buyers have seen of this building's submarket (tickLocBeliefs): a risk premium in points, and income growth against the class, a share a year */
  locPrem: number; locG: number;
  /** the share of its rentable feet let (value.ts inPlace; on the courthouse steps, what a building of its kind there lets) */
  occ: number;
  /**
   * WHAT HANDING IT OVER EMPTY WOULD COST: every lease bought out and the flats
   * emptied (value.ts vacantPossessionCost) on the roll the buyer has seen; on
   * a roll it has not seen, the let feet at the going rent for half the
   * class's lease term (a staggered roll's average remaining term), at the
   * same premium. A builder that would knock it down or convert it pays this
   * or waits for the leases to run off.
   */
  clearing: number;
}

/**
 * What the street's desks would lend against this building at a price, and at
 * what rate. A buyer takes the banks' permanent money (the regional and the
 * hometown bank) when they will write it, and the bridge desk's dearer
 * floating paper only for a building the banks will not size — a lease-up
 * whose in-place income covers nothing. Sizing on whichever desk wrote the
 * biggest cheque priced every stabilised building on hard money.
 */
const BANK_DESKS = ["savings", "harbor"], BRIDGE_DESKS = ["cordage"];
/** dealView's loan when it asks no desk (noLoan). */
const NO_LOAN: { principal: number; ratePct: number; product?: string } = { principal: 0, ratePct: 0 }; // [M] the no-loan case: nothing borrowed
function streetLoan(s: GameState, rec: ParcelRecord, cond: Condition, condIdx: number, price: number, noi: number, desks: string[]) {
  const stab = stabViewFor(rec, s.econ, cond, price, condIdx);
  return streetRefiProceeds(s, price, noi, 0.95, stab, desks);
}

/**
 * WHAT OWNING A BUILDING COSTS BEYOND ITS TAX, AS A BUYER DEDUCTS IT
 * (dealView, and a builder that keeps what it builds, plans.ts): the
 * re-letting capital its leases need, $/yr — the fit-out and commissions on
 * each lease that rolls, new and renewing, at the class's renewal odds — and
 * the capital plan that holds the line, $/yr (CAP_PLAN_RATE of the building's
 * replacement cost, scaled by how fast it wears; capPlanBillMo). `month` dates the
 * building's age. One reading for a standing building and a finished scheme.
 */
export function upkeepOf(rec: ParcelRecord, e: Econ, c: Condition, q: number | undefined, month: number,
  /** a standing building reads its own rent (apprRentPsfYr); a scheme not yet built, the model's */
  standing = true): { leaseCap: number; cx: number } {
  const k = rec.class as BuiltClass;
  let leaseCap = 0;
  for (const u of uses(rec)) {
    const p = RENEW_P[u];
    if (p === undefined) continue;
    const sf = useRentableSf(rec, u);
    if (!(sf > 0)) continue;
    const rent = (standing ? apprRentPsfYr : useRentPsfYr)(rec, e, c, u, q);
    const [lo, hi] = TI_ASK[u] ?? TI_ASK.office;
    const ci = e.costIdx ?? 1;
    const base = RENT_BASE[u];
    const ti = rent > 0 ? (Math.min(lo * ci, (lo / base) * rent) + Math.min(hi * ci, (hi / base) * rent)) / 2 : ((lo + hi) / 2) * ci;
    const perSf = (1 - p) * (ti + LC_NEW * rent) + p * (renewalRefreshShare(5) * ti + LC_RENEW * rent);
    leaseCap += perSf * sf * useOccupancy(rec, e, u, true);
  }
  // The capital plan that holds the line, $/yr (CAP_PLAN_RATE of what the
  // building would cost to build again, scaled by how fast it wears —
  // capPlanBillMo), which every owner in this engine pays monthly. The buyer
  // deducts it before it pays. ON THE BUILDING, NOT THE ADDRESS (2026-12-14):
  // a roof costs what a roof costs; it was a share of value, land and all, so
  // a prime building paid for plant it does not have and the cheapest one
  // for less than its plant needs, and a prime address could not lower a cap
  // rate (tools/mdga/cap-location.mjs).
  const age = Math.max(0, START_YEAR + Math.floor(month / 12) - (rec.yearBuilt || START_YEAR));
  const wear = (COND_DECAY[k] ?? 0.0024) * (1 + Math.min(0.5, age / 220)) * specWearMult(rec.buildSpec);
  const cx = CAP_PLAN_RATE * replacementCost(rec, e) * wear / COND_WEAR_REF;
  return { leaseCap, cx };
}

/**
 * WHAT KEEPING A FINISHED SCHEME COSTS BEYOND ITS TAX, the same for every firm
 * (dealView's reading of a new building, `asBuilt` on delivery): its
 * re-letting capital as a share of its stabilised income; the capital plan,
 * the product's cap spread and the location's risk premium, a share of value
 * a year; and its submarket's income growth against the class. A firm that
 * keeps what it builds values it on these (plans.ts builderMargin), as it
 * values every building it holds.
 */
export interface Upkeep { leaseShare: number; load: number; locG: number; /** the capital plan alone, $/yr (in `leaseShare`, with the re-letting capital) */ cx?: number }
export function schemeUpkeep(e: Econ, asBuilt: ParcelRecord, stabNoi: number, month: number): Upkeep {
  const rec = { ...asBuilt, yearBuilt: START_YEAR + Math.floor(month / 12) } as ParcelRecord;
  const k = rec.class as BuiltClass;
  const { leaseCap, cx } = upkeepOf(rec, e, "good", undefined, month, false);
  const loc = locRiskPremium(e, rec, k);
  return {
    leaseShare: stabNoi > 0 ? Math.min(1, (leaseCap + cx) / stabNoi) : 0,
    load: productCapSpread(rec.product) / 100 + loc.prem / 100,
    locG: loc.g,
    cx,
  };
}

/** The street's permanent coupon at a share of the price, %: the bank desk's sheet (BANK_DESKS) at that leverage (debt.ts streetRateAt). */
export function streetPermRatePct(s: GameState, ltv: number): number {
  return streetRateAt(s, productById(BANK_DESKS[0]), ltv);
}

export function dealView(
  s: GameState, rec: ParcelRecord, bbl: string, pRef: number, cond?: Condition, condIdx?: number, steps = false,
  stabilised = false,
  /** the roll its owner holds (leasing.ts ownerDisclosure): an owner reads its own paper where nothing is disclosed */
  own?: Disclosure | null,
  /**
   * A READ THAT NEVER LOOKS AT THE LOAN (perf, 2026-12-07): a party's own read
   * of value (plans.ts ownRead) reads the income, the roll and the plant, never
   * the desks' loan, so a view struck only for it asks no desk: debtA, debtCap
   * and rd are 0 and there is no rdCurve. Never for a view a bid, a cheque or a
   * plan reads.
   */
  noLoan = false,
): DealView | null {
  if (rec.class === "land" || !(rec.bldgArea > 0) || !(pRef > 0)) return null;
  const e = s.econ;
  const li = s.listings?.find((l) => l.bbl === bbl);
  const c = li?.cond ?? cond ?? streetCondition(s, rec);
  // the building as it stands — the same reading the appraiser takes (marketAppraisal);
  // a street deed some work left in this grade, on that work's index (step 8 8.20)
  const qStreet = streetCondIdxAt(s, rec);
  // your deed's own condition is yours until you disclose it (value.ts hiddenFromStreet)
  const qOwn = hiddenFromStreet(s, bbl) ? undefined : s.holdings?.[bbl]?.condIdx;
  const qSeen = li?.condIdx ?? condIdx ?? qOwn ?? (condGrade(qStreet) === c ? qStreet : condIdxForGrade(s, rec, c));
  // ON THE COURTHOUSE STEPS THE BUYER SEES ONLY THE OUTSIDE (2026-11-11). A
  // foreclosure sells as-is: no access to inspect, no estoppels, no rent roll,
  // cash at the hammer. So a bidder there underwrites the worst the building
  // could be and still look as it does from the street — the bottom of its
  // grade band (COND_BANDS) — and the income a building of its class earns
  // where it stands, not a roll it has not seen. That is where the foreclosure
  // discount comes from (homes sell about 27% under market on the steps:
  // Campbell, Giglio & Pathak 2011, AER): what the buyer cannot know, priced
  // at its worst, not a haircut. It is why a loan worth more than its building
  // is so rarely cleared by a stranger.
  const q = steps ? Math.min(qSeen, COND_BANDS.find(([, lo]) => qSeen >= lo)?.[1] ?? qSeen) : qSeen;
  const k = rec.class as BuiltClass;
  const tau = taxRate(e) * taxBorneShare(rec);
  const inP = steps ? { noi: noiAfterTaxYr(rec, e, condGrade(q), pRef) } : inPlace(rec, s, bbl, pRef, own);
  const stabPre = noiYr(rec, e, c, true, q);
  // THE REFERENCE BUILDING, STABILISED (`stabilised`, the broker's survey,
  // 2026-11-29): its in-place income IS its stabilised income — no roll, no
  // empty space to let, no deferred maintenance — and its loan is sized on
  // that income. An investor survey's going-in rate is quoted on a
  // stabilised, at-market asset (PwC / RERC / CBRE survey definitions) [S].
  const noiAT = stabilised ? stabPre - tau * pRef : inP.noi;
  const noiPre = noiAT + tau * pRef;
  const { leaseCap, cx } = upkeepOf(rec, e, c, q, e.m ?? s.month);
  // ...and the plan holds a line, it does not restore one: a building that
  // has slipped below standard carries its deferred maintenance into the bid
  // (catchUpCapex — the programmes' own prices, the cheque the player writes).
  const catchUp = stabilised ? 0 : catchUpCapex(rec, q, e.costIdx ?? 1, e.m ?? s.month);
  // THE LOAN, from the desks, for this building. Sized twice to learn its
  // shape: on the advance it grows with the price, on coverage or debt yield
  // it does not.
  // ON THE COURTHOUSE STEPS THE MONEY IS CASH (2026-11-06). A foreclosure
  // auction sells as-is for 10% down at the hammer and the balance in about
  // thirty days, with no financing contingency — a permanent lender cannot
  // underwrite, appraise and close in that time, so the buyer's money is its
  // own and a bridge desk's (the hard-money lenders who fund these closings),
  // refinanced onto permanent paper later. `steps` sizes the bid on the bridge
  // sheet only.
  let desks = steps ? BRIDGE_DESKS : BANK_DESKS;
  let q1 = noLoan ? NO_LOAN : streetLoan(s, rec, c, q, pRef, noiAT, desks);
  if (!noLoan && !(q1.principal > 0)) { desks = BRIDGE_DESKS; q1 = streetLoan(s, rec, c, q, pRef, noiAT, desks); }
  let debtA = 0, debtCap = 0;
  if (q1.principal > 0) {
    debtA = q1.principal / pRef;
    const q2 = streetLoan(s, rec, c, q, pRef * 1.5, noiAT - tau * pRef * 0.5, desks);
    debtCap = q2.principal >= q1.principal * 1.45 ? Infinity : Math.max(q1.principal, q2.principal);
  }
  // THE COUPON AT EACH SIZE (2026-11-18): a firm whose own covenant holds it
  // to half the price borrows half, at the coupon for half, not at the one
  // for the most the desk would write.
  let rdCurve: [number, number][] | undefined;
  const deskP = q1.product ? productById(q1.product) : undefined;
  if (debtA > 0 && deskP) {
    rdCurve = [];
    for (const l of [0.2, 0.35, 0.5, 0.65]) if (l < debtA - 0.01) rdCurve.push([l, Math.min(q1.ratePct, streetRateAt(s, deskP, l))]);
    rdCurve.push([debtA, q1.ratePct]);
  }
  const prod = productCapSpread(rec.product);
  const loc = locRiskPremium(e, rec, k, q);
  // HOW LONG THE ROLL HOLDS ITS GAP: the leases' own terms and the flats'
  // own turn (value.ts rollTerms), the reading the appraiser takes.
  const roll = !steps && !stabilised && "h" in inP && inP.h && !inP.h.groundLeased ? rollTerms(rec, e, inP.h, s.month) : undefined;
  const ordRent = roll ? ordinaryRollRent(rec, e, c, q) : undefined;
  // THE EMPTY SPACE, AND HOW LONG THIS MARKET TAKES TO LET IT (see valueTo):
  // a shortfall once the flats' rent differential is set aside, as the
  // appraiser reads it (value.ts termAndReversionParts).
  const gF = roll?.flatGap ?? 0;
  let vacGap: number | undefined, toLetY: number | undefined, fill: number | undefined;
  if (!steps && !stabilised && "h" in inP && inP.h && noiPre - gF < stabPre) {
    const gap = Math.max(0, stabilisedOccupancy(rec, e) - inP.occ);
    if (gap > 0) {
      vacGap = Math.min(stabPre - noiPre + gF, leaseUpGapNoiYr(rec, e, inP.h, gap * rentableSf(rec)));
      toLetY = leaseUpMonthsOf(e, k, 0, 0, scoreVacOf(e, k, overallScore(rec, e, k, q)), false) / 12;
      fill = letGapCommission(rec, e, inP.h, gap * rentableSf(rec));
    }
  }
  const h = !steps && "h" in inP ? inP.h : null;
  // THE FREE RENT STILL TO RUN (2026-12-11). The income is the contract
  // (contractNoiYr), so a tenant inside its free months reads as paying; the
  // months it has not yet burned off are cash the buyer never collects. The
  // appraisal took them off the price (holdingValue: remainingAbatement) and
  // every bidder did not, so a building sold mid-abatement drew bids over its
  // own mark by the abatement. One law for both: the buyer credits it.
  const abate = h && !stabilised && !h.groundLeased ? remainingAbatement(h, s.month) : 0;
  let clearing = 0;
  if (h) clearing = vacantPossessionCost(rec, e, h, s.month);
  else {
    for (const u of uses(rec)) {
      const sfU = useRentableSf(rec, u);
      if (!(sfU > 0)) continue;
      const occU = "occ" in inP ? inP.occ : useOccupancy(rec, e, u, true);
      clearing += sfU * occU * apprRentPsfYr(rec, e, c, u, q) * (LEASE_TERM_M[u] / 2 / 12) * BUYOUT_PREMIUM;
    }
  }
  return { rec, bbl, k, cond: c, condIdx: q, noiPre, stabPre, vacGap, toLetY, fill, roll, ordRent, tau, leaseCap, cx, catchUp, debtA, debtCap, rd: q1.ratePct, rdCurve, prod, land: landValue(rec, e), locPrem: loc.prem, locG: loc.g, occ: "occ" in inP ? inP.occ : occupancy(rec, e), clearing, ...(abate > 0 ? { abate } : {}) };
}

/** One bidder's temperament, as the underwriting reads it. */
export interface Bidder {
  id: string;
  /** -1 contrarian .. +1 extrapolator (a firm's mind.outlook.extrapolation) */
  lean: number;
  /** leasing effort, 1 = market: how much sooner than the market it lets (1 / mind.edge.leaseMonths) */
  lease: number;
  /** the most of the price it will borrow (its own covenant) */
  ltvCap: number;
  /** its equity premium over the bent index, points, after dry powder */
  eqPrem: number;
  /** what its credit record does to its coupon, points (rivals.ts spreadAdj: the expected-loss price of its record, step 9.08b) */
  fileSpread: number;
  /** a builder can always tear down: the dirt is its floor */
  builds: boolean;
}

/**
 * A FIRM AT THE BID DESK reads its own mind (step 10.13b): its required
 * return over the index (mind.premiumPp, the CAPITAL row's sourced range),
 * how it carries the trend it has seen (mind.outlook — which already prices
 * the cycle, so a contrarian's extra appetite when credit shuts is not added
 * again), its leasing team's record (mind.edge) and whether it builds. Its
 * local knowledge lives in its edge and in what its broker shows it
 * (beliefs.ts), not in a home-turf factor; and its valuation differs from
 * the next firm's through what it has seen and believes (beliefs.ts, plans
 * growthBelief) — not through a second, hashed error on top.
 */
export function bidderOf(s: GameState, r: Rival, _rec: ParcelRecord): Bidder {
  const m = mindOf(s, r);
  // DRY POWDER BURNS A HOLE (deployDiscountPp): a fund paid to deploy takes up
  // to its management fee less as the LPs' review it would lose nears.
  return {
    id: r.id,
    lean: m.outlook.extrapolation,
    lease: 1 / Math.max(0.25, m.edge.leaseMonths),
    ltvCap: dealLtvCap(s, r),
    eqPrem: m.premiumPp - deployDiscountPp(s, r),
    fileSpread: spreadAdj(s, r),
    builds: m.build !== "none",
  };
}

export interface Underwriting {
  /** what the building is worth to this bidder, $ */
  V: number;
  /** its blended cost of capital, its equity target, its debt rate, the debt share, the growth it underwrites — all shares a year */
  r: number; rE: number; rd: number; w: number; g: number;
}

/**
 * WHAT THE BUILDING IS WORTH TO THIS BIDDER.
 *
 *   V (r - g + tau + cx) = stabilised NOI - re-letting capital      (Gordon, on the capital stack)
 *   r = w rd + (1 - w) rE,   w = loan / V,   loan = min(a V, cap)
 *
 * plus the in-place income's gap to stabilised, held for as long as such gaps
 * last (GAP_CLOSE_YR, discounted at r). `g` is the contractual bump and
 * expected inflation over it (underwrittenGrowthPct), plus the share of real
 * growth a yield can capitalise when growth mean-reverts (GROWTH_DECAY) — its
 * class's ten-year record as buyers watched it, tilted by the firm's own lean
 * — and no more growth than the rent at which a rival would build next door
 * allows (siteHurdle; DiPasquale & Wheaton ch. 10).
 */
/** The desk's coupon on a loan of `ltv` of the price, read off the deal's curve (linear between its points). */
export function rdAt(v: Pick<DealView, "rd" | "rdCurve">, ltv: number): number {
  const c = v.rdCurve;
  if (!c?.length) return v.rd;
  if (ltv <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) {
    if (ltv <= c[i][0]) { const [l0, r0] = c[i - 1], [l1, r1] = c[i]; return r0 + (r1 - r0) * (ltv - l0) / Math.max(1e-9, l1 - l0); }
  }
  return c[c.length - 1][1];
}

export function valueTo(e: Econ, v: DealView, b: Bidder, rentSig?: ReturnType<typeof beliefSignals>): Underwriting {
  const i = e.indexRate ?? 5;
  const rE = (bentIndex(i) + b.eqPrem) / 100;
  const a = Math.min(v.debtA, b.ltvCap);
  const rd = v.debtA > 0 ? (rdAt(v, a) + b.fileSpread) / 100 : rE;
  const gBase = underwrittenGrowthPct(e) / 100;
  // the class's record, and this submarket's own record against it (tickLocBeliefs)
  let belief = (e.growthExp?.[v.k] ?? 0) + v.locG;
  // ...and its own forecast, from what IT has seen (beliefs.ts): its broker's
  // comps, its own rolls and a survey two quarters old — not the town's true
  // rent history, which no buyer has.
  if (rentSig && b.lean !== 0) {
    const sig = rentSig[v.k];
    belief += b.lean > 0 ? b.lean * sig.g : -b.lean * (1 / (1 + sig.dev) - 1) * GAP_CLOSE_YR;
  }
  belief = clamp(belief, -0.06, 0.06);
  const y0 = Math.max(0.01, a * rd + (1 - a) * rE - gBase);
  let gr = (y0 / (y0 + GROWTH_DECAY)) * belief;
  const siteH = e.siteHurdle?.[v.k];
  if (gr > 0 && siteH !== undefined && siteH > 0) gr = Math.min(gr, y0 * (1 - Math.exp(-Math.max(0, -Math.log(siteH)))));
  const g = gBase + gr;
  const load = v.tau + v.prod / 100 + v.locPrem / 100;
  // the income a buyer keeps: less the re-letting capital and the capital plan, both $/yr
  const X = v.stabPre - v.leaseCap - v.cx;
  // a guard on the denominator, not a price: a required yield under one per
  // cent would be a cost of capital this engine cannot produce
  const den = (x: number) => Math.max(0.01, x);
  let V = X / den(a * rd + (1 - a) * rE - g + load);
  let w = a;
  if (a > 0 && a * V > v.debtCap) {
    const D = v.debtCap;
    V = (X + D * (rE - rd)) / den(rE - g + load);
    w = V > 0 ? D / V : 0;
  }
  const r = w * rd + (1 - w) * rE;
  // the gap closes at the market's pace (value.ts GAP_CLOSE_YR, the appraiser's
  // too); a lease-up buyer with harder leasing (CARE.lease) closes it faster,
  // which is the value-add trade
  const durMkt = gapDuration(r, GAP_CLOSE_YR * (v.noiPre < v.stabPre ? b.lease : 1));
  // ...BUT A CONTRACT CLOSES ITS GAP WHEN IT ENDS (2026-11-28). The part of
  // the gap the roll carries — the leases' rent and occupancy against a
  // stabilised roll, the let flats' rent against their market — lasts as long
  // as the leases do and as the flats' roll takes to turn (value.ts
  // rollTerms / rollDurations: the appraiser's own reading, one law for both).
  // No buyer's leasing skill shortens a signed lease, so CARE.lease reads only
  // the market's clock: the vacancy, and a gap with no lease behind it.
  const D = v.roll ? rollDurations(v.roll, r) : null;
  const gF = v.roll?.flatGap ?? 0;
  // ...AND EMPTY SPACE IS A LEASE-UP, ON THE MARKET'S CLOCK (2026-11-20). The
  // whole shortfall was held for `dur`, about 3.3 years, whatever it was made
  // of and whatever the market: a lease under market does last until it
  // rolls, but a dark floor is dark for as long as this market takes to let
  // one. The appraiser charges exactly that for it (value.ts leaseUpMark:
  // what letting the gap adds, for the months to let of the building's own
  // tier), so the two disagreed on every empty building: measured on 32
  // emptied buildings, month 300, the street bid 0.57-0.66 of an appraisal
  // that had the sheds letting in 3.5 months and the shops in 14. The part
  // of the shortfall that is empty space is held for the market's years to
  // let (a harder-leasing buyer, CARE.lease, lets it that much sooner); the
  // rest for as long as the roll that carries it (D above), or `durMkt`
  // where no roll was read.
  // (The vacancy's share is capped at the shortfall left once the flats' rent
  // differential is set aside, as the appraiser caps it, so a rent surplus
  // does not hide empty space.)
  const vac = v.vacGap !== undefined && v.toLetY !== undefined ? Math.min(v.vacGap, Math.max(0, v.stabPre - v.noiPre + gF)) : 0;
  const gC = v.noiPre - v.stabPre + vac - gF;
  V += gF * (D ? D.flats : durMkt) + gC * (D?.leases ?? durMkt) - vac * (v.toLetY ?? 0) / Math.max(0.25, b.lease);
  // A SIGNED LEASE IS WORTH MORE THAN THE MARKET'S RENT (2026-12-14): the
  // roll's leases at this buyer's rate less the market risk they do not
  // carry, against an ordinary roll of the building's size (value.ts
  // contractPremiumValue) — a building let long gains, an empty one loses
  // what its missing leases would have been worth
  if (v.roll) V += contractPremiumValue(e, v.k, v.roll.leases, v.ordRent ?? 0, r);
  V -= v.catchUp + (v.abate ?? 0);   // a buyer that keeps the roll credits its free rent still to run
  // ...AND PAYS THE COMMISSION TO LET THE EMPTY SPACE (2026-12-14): the
  // developer reserved it on every open foot (proforma.ts letCommissionPsf)
  // and every bidder took the building as if that cheque were already
  // written — measured (tools/mdga/empty-flip.mjs, year 20), an office that
  // did not clear its own hurdle sold empty on delivery at 1.30x its cost.
  // Its leasing skill (CARE.lease) shortens the wait, not the broker's fee.
  if (vac > 0) V -= v.fill ?? 0;
  if (b.builds) V = Math.max(V, v.land);
  return { V: Math.max(0, V), r, rE, rd, w, g };
}

/** The most this bidder pays: its value less the closing and the loan's points. */
export function maxPrice(e: Econ, v: DealView, b: Bidder, rentSig?: ReturnType<typeof beliefSignals>): { max: number; uw: Underwriting } {
  const uw = valueTo(e, v, b, rentSig);
  return { max: uw.V / (1 + BUY_CLOSING + LOAN_POINTS * uw.w), uw };
}

/**
 * WHAT A FIRM CAN FUND: the price at which the equity, the 2% closing and its
 * working reserve use up the account and the corporate line — the same tests
 * closingFinance puts it through at the table.
 */
/**
 * A firm's room on its line (rivals.ts lineRoom), read once per firm while the
 * street's rooms are only being asked (perf, 2026-12-01). The month's review
 * of the tape (firmDeals.ts reviewTape) builds every listing's room before any
 * deal closes, and a room reads the books and writes none — so the line a firm
 * could draw is the same number at every listing, and was being worked out
 * (two lender quotes and a bank's book) once per listing per firm. Outside
 * that scope (withRoomMemo) it is asked fresh, as before.
 */
let ROOM_MEMO: Map<Rival, number> | null = null;
/** Run `fn` with each firm's line room read once (ROOM_MEMO). Only for passes that write no books. */
export function withRoomMemo<T>(fn: () => T): T {
  const outer = ROOM_MEMO;
  ROOM_MEMO = outer ?? new Map();
  // ...and its ticket, on the same ground (rivals.ts withTicketMemo)
  try { return withTicketMemo(fn); } finally { ROOM_MEMO = outer; }
}
function roomOf(s: GameState, r: Rival): number {
  const hit = ROOM_MEMO?.get(r);
  if (hit !== undefined) return hit;
  const v = lineRoom(s, r, r.aum ?? 0, r.markNoi ?? 0, r.markLand ?? 0);
  ROOM_MEMO?.set(r, v);
  return v;
}

export function affordable(s: GameState, parcels: ParcelTable, r: Rival, v: DealView, b: Pick<Bidder, "ltvCap">, keep = 0): number {
  // `keep`: equity it must still hold after the closing (a scheme's, plans.ts buildEquityOf)
  const avail = equityRoom(s, parcels, r, v.bbl) - keep;
  if (!(avail > 0)) return 0;
  const a = Math.min(v.debtA, b.ltvCap);
  const p1 = avail / Math.max(0.05, 1 + BUY_CLOSING - a);
  return a * p1 <= v.debtCap ? p1 : (avail + v.debtCap) / (1 + BUY_CLOSING);
}

/**
 * THE EQUITY A FIRM HAS FOR ONE MORE CLOSING (affordable's own sum, as a
 * function): its cash less what its standing contracts already hold, what
 * its fund can call, and its line's room, less the reserve it keeps.
 * `exceptBbl` leaves that deed's own contract out. May be negative.
 */
export function equityRoom(s: GameState, parcels: ParcelTable, r: Rival, exceptBbl?: string): number {
  const reserve = reserveOf(s, parcels, r);
  const room = Math.max(0, roomOf(s, r));
  // a fund in its investment period calls its commitments to close (rivals.ts dealCallable)
  return r.cash - contractedEquity(s, parcels, r, exceptBbl) + dealCallable(s, r) + room - reserve;
}

/**
 * THE EQUITY ONE CLOSING TAKES at `price`: what `affordable` inverts. The
 * price and its closing costs, less the loan the deal carries — the lower of
 * its desk's advance and the firm's own leverage cap, or the desk's dollar
 * cap where that binds. [M: the inverse of affordable]
 */
export function equityNeed(s: Pick<GameState, "seed" | "month">, v: Pick<DealView, "debtA" | "debtCap">, r: Rival, price: number): number {
  const a = Math.min(v.debtA, dealLtvCap(s, r));
  return a * price <= v.debtCap ? price * Math.max(0.05, 1 + BUY_CLOSING - a) : price * (1 + BUY_CLOSING) - v.debtCap;
}

/** `afford`: the most the firm can fund at the table (affordable) — with `max`, its walk-away is the lower of the two. */
/**
 * THE STREET'S BEST BID TODAY (the property file's key figure): the top bid of a round at the ask, as a number, 0 where
 * no firm has one. The file reads only this of the round, so the interface asks Rust for the number, not for the
 * firms' whole records and underwriting.
 */
export function streetBestBid(s: GameState, parcels: ParcelTable, rec: ParcelRecord, li: { bbl: string; ask: number; cond?: Condition; condIdx?: number }): number {
  return bidRound(s, parcels, rec, { bbl: li.bbl, ask: li.ask, reserve: 0, cond: li.cond, condIdx: li.condIdx }).bids[0]?.bid ?? 0;
}
export interface Bid { r: Rival; max: number; bid: number; uw: Underwriting; afford?: number; /** its plan, as it says on the bid (plans.ts) */ plan?: string; /** ...and which plan it is */ kind?: PlanKind }
/** A bid priced as income (plans.ts INCOME_PLANS): only these are evidence of what a building's rent is worth. */
const incomeBid = (b: Bid) => !b.kind || INCOME_PLANS.has(b.kind);
/**
 * A BID ROUND: every firm on the street that would and could buy this,
 * underwriting it on its own books. Sorted best first. `n` is how many were
 * in the room — the broker's read the bidders shade against.
 */
/**
 * `open`: an open-outcry sale (the courthouse steps), where nobody shades —
 * each bidder stays in up to what it can pay, so its "bid" is its limit and
 * the price is set by the runner-up, not by a sealed guess.
 */
/**
 * `cond` / `condIdx`: the building's grade when the seller is not on the tape
 * (the player's own deed — the holding's grade, which the tape cannot know).
 * `opening`: the round is struck before the first month has run, so the
 * desks' room is the opening's (rivalDebt.ts deskWithRoom).
 * `floor`: the least a firm that cannot fund its own number must still be
 * able to fund to bid at all (see the bid below). It is the listing's own
 * reserve, or the tape's floor when the seller names none or takes any bid
 * (purseFloor), unless the sale has another: the credit bid on the
 * courthouse steps, a note buyer's face; forcedSaleAsk passes 0 because it
 * reads what firms think a deed is worth, not what they would bid.
 */
/**
 * THE MONTH'S READS, HANDED OUT BY THE LISTING BROKERS (2026-12-11,
 * BUYER_SCREEN_PLAN.md; owner-approved). Once a month, at the first tape room:
 *  1. EACH FIRM SCREENS THE TAPE off the teaser (class against its box, the ask
 *     against its minimum ticket, whether it has heard of the deed yet, room
 *     for another deal, a plan its mandate has for the deed) and
 *     ranks what passes by its napkin (in-place income over the ask, less its
 *     own rate; dirt its mandate builds or banks first). No underwriting yet.
 *  2. EACH LISTING'S BROKER SENDS THE OFFERING MEMORANDUM ROUND BY ROUND: in
 *     each round every listing (fresh memoranda and price cuts first) gets one
 *     read from the best-placed firm still interested with a look left — the
 *     shop's own clients first, then the firm whose napkin it fits best. A
 *     broker canvasses until its buyers are spent; it does not let the town's
 *     reads pile onto the same few deeds. (The cap's first cut let every firm
 *     rank the tape alone, in the same order: 58-65% of rooms went unbid,
 *     seed 12007, 2026-12-04.) Real marketed sales: an OM to dozens, a handful
 *     of underwritings, 3-6 bids [S~: capital-markets practice].
 * Sticky deals (read at this ask or lower and still pursued) and deals the
 * firm read and passed on are not offered again until the ask is cut.
 * Mutates every sheeted firm's look record. No draw.
 */
function planTapeLooks(s: GameState, parcels: ParcelTable): void {
  type Offer = { b: string; ask: number; fresh: boolean; cands: { r: Rival; again: boolean; client: boolean; nap: number }[]; i: number; owner?: Rival | null };
  const offers: Offer[] = [];
  const byBbl = new Map<string, Offer>();
  const listed = new Set<string>();
  const add = (b: string, ask: number, listedM: number | undefined) => {
    listed.add(b);
    if (byBbl.has(b)) return;
    const o: Offer = { b, ask, fresh: (listedM ?? s.month) >= s.month - 1, cands: [], i: 0 };
    byBbl.set(b, o); offers.push(o);
  };
  for (const l of s.listings) add(l.bbl, l.ask, l.listedM);
  for (const h of Object.values(s.holdings)) if (h.sale) add(h.bbl, h.sale.ask, h.sale.listedM);
  const facts = new Map<string, { rec: ParcelRecord; land: boolean; noi: number; listedM?: number; broker: string; view: DealView | null; inHand: Map<string, number> } | null>();
  const condOf = new Map<string, { cond?: Condition; condIdx?: number }>();
  for (const h of Object.values(s.holdings)) if (h.sale) condOf.set(h.bbl, { cond: h.condition, condIdx: h.condIdx });
  const factOf = (o: Offer, listedM: number | undefined) => {
    let f = facts.get(o.b);
    if (f === undefined) {
      const x = resolveRec(parcels, s, o.b);
      f = x ? { rec: x, land: x.class === "land" || !(x.bldgArea > 0), noi: 0, listedM, broker: brokerIdFor(s, o.b), view: null, inHand: inHandCounts(s, o.b) } : null;
      if (f && !f.land) {
        f.noi = noiYr(x!, s.econ, gradeOf(s, x!));
        const h = condOf.get(o.b);
        f.view = dealView(s, x!, o.b, o.ask, h?.cond, h?.condIdx, false);
      }
      facts.set(o.b, f);
    }
    return f;
  };
  const listedMOf = new Map<string, number | undefined>();
  for (const l of s.listings) if (!listedMOf.has(l.bbl)) listedMOf.set(l.bbl, l.listedM);
  for (const h of Object.values(s.holdings)) if (h.sale && !listedMOf.has(h.bbl)) listedMOf.set(h.bbl, h.sale.listedM);
  const left = new Map<Rival, number>();
  withLoanIndexHeld(s, () => withRoomMemo(() => {
    for (const r of s.rivals ?? []) {
      const k = (r.looks ??= { m: -1, used: 0, plan: [], seen: {} });
      k.m = s.month; k.used = 0; k.plan = []; k.L = Math.max(1, Math.floor(staffOf(s, r).L));
      for (const b of Object.keys(k.seen)) if (!listed.has(b)) delete k.seen[b];
      if (k.pass) for (const b of Object.keys(k.pass)) if (!listed.has(b)) delete k.pass[b];
      if (r.failedM !== undefined || r.stressMs || exiting(r)) continue;
      left.set(r, k.L);
      const m = mindOf(s, r), rate = firmAssetRate(s, r), ticket = ticketOf(s, parcels, r), shop = shopOf(s, r.id);
      for (const o of offers) {
        if (o.ask < ticket) continue;
        const was = k.seen[o.b], passed = k.pass?.[o.b];
        if (was !== undefined && o.ask >= was) continue;
        // a firm that passed at this ask is called again only after the buyers who have not seen it
        const again = passed !== undefined && o.ask >= passed;
        if (o.owner === undefined) o.owner = ownerOf(s, o.b) ?? null;
        if (o.owner === r) continue;
        const listedM = listedMOf.get(o.b);
        if (!hearsOfListing(s, r, { bbl: o.b, listedM })) continue;
        const f = factOf(o, listedM);
        if (!f) continue;
        if (f.land ? m.box.land === "never" : m.box.classes && !m.box.classes.includes(f.rec.class as BuiltClass)) continue;
        if (!f.land && !f.view) continue;
        // a plan its mandate has for the deed (plans.ts boxAdmits) and room for another deal: both read off the teaser
        if (!boxAdmits(s, parcels, r, f.rec, f.view ?? undefined)) continue;
        if (dealRoom(s, r, o.b, f.inHand) <= 0) continue;
        o.cands.push({ r, again, client: shop === f.broker, nap: f.land ? 1 : f.noi / Math.max(1, o.ask) - rate });
        // a price cut on one it has read is a new memorandum: fresh to it
        if (was !== undefined || (passed !== undefined && !again)) o.fresh = true;
      }
    }
  }));
  for (const o of offers) o.cands.sort((x, y) => Number(x.again) - Number(y.again) || Number(y.client) - Number(x.client) || y.nap - x.nap || (x.r.id < y.r.id ? -1 : x.r.id > y.r.id ? 1 : 0));
  // fresh memoranda first; among them, the deed with the fewest interested buyers is placed first,
  // so a firm that is one of few buyers for a deed is not spent on a deed with many
  offers.sort((x, y) => Number(y.fresh) - Number(x.fresh) || x.cands.length - y.cands.length || (x.b < y.b ? -1 : x.b > y.b ? 1 : 0));
  // round by round: each listing's broker places one memorandum a round
  for (let placed = true; placed;) {
    placed = false;
    for (const o of offers) {
      while (o.i < o.cands.length) {
        const c = o.cands[o.i++];
        const n = left.get(c.r) ?? 0;
        if (n <= 0) continue;
        left.set(c.r, n - 1);
        c.r.looks!.plan.push(o.b);
        placed = true;
        break;
      }
    }
  }
}

/**
 * A FIRM'S TEAM LOOKS AT SO MANY DEALS A MONTH (step 6.25; §5 teamOf L:
 * LOOKS_PER_CLOSE opportunities considered per close, Gompers, Kaplan &
 * Mukharlyamov 2016, at N closes a year), builders included (their L is sized
 * from their slots, dev.ts). A marketed listing is underwritten only on a
 * look: one the brokers sent it this month (planTapeLooks), one it is already
 * pursuing at this ask or lower (sticky), or, for a listing that comes to
 * market after the month's plan, a look left unplanned. A listing it read and
 * passed on is not re-read until the ask is cut (noteTapePass).
 * `peek`: asks without spending a look. Mutates the firm's look record
 * (r.looks). No draw.
 */
export const tapeLooks = { on: true };
export function tapeLook(s: GameState, parcels: ParcelTable, r: Rival, li: { bbl: string; ask: number }, peek = false): boolean {
  const k = (r.looks ??= { m: -1, used: 0, plan: [], seen: {} });
  if (k.m !== s.month) { planTapeLooks(s, parcels); k.m = s.month; }
  const passed = k.pass?.[li.bbl];
  if (passed !== undefined && li.ask >= passed && !k.plan.includes(li.bbl)) return false;
  const seenAsk = k.seen[li.bbl];
  if (seenAsk !== undefined && li.ask >= seenAsk) return true;
  const i = k.plan.indexOf(li.bbl);
  if (i < 0 && k.used + k.plan.length >= (k.L ??= Math.max(1, Math.floor(staffOf(s, r).L)))) return false;
  if (peek) return true;
  if (i >= 0) k.plan.splice(i, 1);
  k.used++;
  k.seen[li.bbl] = li.ask;
  if (k.pass) delete k.pass[li.bbl];
  return true;
}
/** A firm that read a marketed listing and did not bid has passed at this ask (tapeLook). */
function noteTapePass(r: Rival, li: { bbl: string; ask: number }): void {
  const k = r.looks;
  if (!k) return;
  delete k.seen[li.bbl];
  (k.pass ??= {})[li.bbl] = li.ask;
}

export function bidRound(s: GameState, parcels: ParcelTable, rec: ParcelRecord, li: Pick<Listing, "bbl" | "ask" | "distress" | "reserve" | "reason" | "receiverFor" | "loanBasis"> & { listedM?: number; open?: boolean; cond?: Condition; condIdx?: number; opening?: boolean; floor?: number; tape?: boolean }): { bids: Bid[]; n: number; view: DealView | null } {
  const view = dealView(s, rec, li.bbl, li.ask, li.cond, li.condIdx, !!li.open);
  if (!view) return { bids: [], n: 0, view };
  const floor = li.floor ?? purseFloor(li);
  const seller = ownerOf(s, rec.bbl);
  const room: Rival[] = [];
  // every firm's deals in hand, walked once for the room (rivals.ts inHandCounts)
  let inHand: Map<string, number> | undefined;
  // WHO IS IN THE ROOM IS THE FIRMS' OWN MANDATES (competitor rebuild step 4,
  // 2026-12-03). The style's class list, the trait sheet's taste for distress
  // and its site fit (feuds, copycats, theses) kept firms out of rooms by
  // character; now a firm is in when its broker calls it, the deal is over its
  // minimum ticket, it has room for another deal, and its mandate has a plan
  // for the deed — a core fund none for a worn building, a pension none for a
  // teardown (plans.ts planValues; a firm with no plan bids nothing below).
  // A seller in trouble is no longer a filter: its broker markets the deed to
  // the whole street, and the building's own state decides who can price it
  // (2026-11-18: read off the seller, a good, 96%-let block of flats from an
  // estate was offered only to the town's distress funds and listed 42-45%
  // under its own appraisal — invariants, seed 4000).
  const bids: Bid[] = [];
  let n = 0;
  // The room and the bids read the loan record and write none: one walk of it
  // serves both (rivalDebt.ts withLoanIndex). The room's tickets read each
  // firm's position, whose line asks its bank's room (deskRoom), and each ask
  // outside the index walked the whole record again (perf, 2026-12-11).
  const looks = !!li.tape && tapeLooks.on;
  const read: Rival[] = [];
  withLoanIndex(s, () => withRoomMemo(() => {
  for (const r of livingRivals(s)) {
    if (r === seller || r.stressMs || r.failedM !== undefined || exiting(r)) continue;
    // a marketed listing is in the room of the firms with a look for it (tapeLook): asked first, it is the cheapest test
    if (looks && !tapeLook(s, parcels, r, li, true)) continue;
    // THE LISTING BROKER CALLS ITS OWN BUYERS FIRST (beliefs.ts hearsOfListing).
    if (!hearsOfListing(s, r, li)) continue;
    if (dealRoom(s, r, rec.bbl, (inHand ??= inHandCounts(s, rec.bbl))) <= 0) continue;
    // ON THE COURTHOUSE STEPS (open outcry, as-is, no inspection, cash at the
    // hammer) only a mandate that buys physical risk as it stands bids: the
    // opportunity and value-add funds, the private operators, the builders.
    // A fiduciary core vehicle buys nothing it cannot inspect (box.worn false).
    // (Asked before the ticket, which reads the firm's whole position: both only read.)
    if (li.open && !mindOf(s, r).box.worn) continue;
    if (li.ask < ticketOf(s, parcels, r)) continue;
    room.push(r);
  }
  n = room.length;
  const shared = newRoom(rec.bbl);
  for (const r of room) {
    // a mandate with no plan for the building has no number: asked first (plans.ts boxAdmits)
    if (!boxAdmits(s, parcels, r, rec, view)) continue;
    // a marketed listing is valued only on one of its team's looks (tapeLook, step 6.25)
    if (looks) { if (!tapeLook(s, parcels, r, li)) continue; read.push(r); }
    // ITS NUMBER IS ITS BEST PLAN'S VALUE (plans.ts firmLimit): what it would
    // do with the building, on its own return, leverage, horizon and views.
    const lim = firmLimit(s, parcels, r, rec, view, { room: shared });
    if (!lim) continue;
    const { max, uw } = lim;
    const b = { ltvCap: dealLtvCap(s, r) };
    // a site it means to build: the scheme's equity stays in hand past the closing (plans.ts fundablePlan)
    const afford = affordable(s, parcels, r, view, b, buildEquityOf(s, r, lim.plan.inputs.build ?? 0));
    // A FIRM BIDS ITS OWN NUMBER, OR WHAT IT CAN FUND AT A PRICE THE SELLER
    // TAKES — NEVER ITS BANK BALANCE (owner, 2026-11-27, playtest F7). The bid
    // was min(its shaded number, what it can fund), so a firm whose purse was
    // below its number bid its purse however small. Measured, seed 12007:
    // five firms valuing 673 State St (the player's listing, ask $5.66M) at
    // $3.7-5.0M bid $46K-1.05M, and the seller was told "offer $123K; next
    // best $47K from Garrison Mutual Life"; on the town's own tape, 62 of 283
    // bids in a year were such purses under the seller's reserve, 18 of them
    // the top bid (seed 4242: 23 of 86, 6 top), feeding the failed-round cap
    // prints, the asks' cuts and the foreclosure price. A buyer who cannot
    // fund a deal at a price the seller would take does not bid. So: its
    // number if it can fund it; else what it can fund, if that clears the
    // seller's floor (a closable bid that only its cash holds down); else no
    // bid. A firm that values the deed UNDER the floor still bids its own
    // number: that bid is evidence of what the street pays (noteRoundFailed)
    // and closes if the seller comes down to it; a purse under the floor can
    // never close and says nothing about the building. packageBids and
    // forcedSaleAsk already worked to this rule; this round and
    // landBidRound never did. No new constant: the floor is the seller's own
    // (listingReserve), and "near the reserve" is read as "at or above it".
    const want = li.open ? max : overFloor(shadedBid(max, n), max, floor);
    let bid = afford >= want ? want : afford >= floor ? afford : 0;
    bid = Math.round(bid / 1000) * 1000;
    if (!(bid > 0)) continue;
    // A firm already at its covenant, or with no desk that will take more of
    // its paper, does not get a term sheet and does not bid (rivalBuys).
    const debt = Math.min(view.debtA, b.ltvCap) * bid;
    const aumAfter = (r.aum ?? 0) + bid;
    // WHAT IT DRAWS ON ITS LINE TO CLOSE IS DEBT TOO (2026-11-20). The equity
    // the account and a capital call do not cover comes off the corporate line
    // (`affordable`), and the closing counts that draw against the firm's own
    // limit (rivals.ts rivalBuys: debtAfter = debt + loan + draw). This test
    // counted the loan alone, so a firm bid on a deal that took it past the
    // cushion its Discipline keeps. Measured on main (seed 12007): family
    // houses with a 20-27% target ended their first year at 55-65% on line
    // draws, and by month 24 nineteen of forty firms had shelved their plans
    // to pay debt down — selling, not buying.
    const reserve = reserveOf(s, parcels, r);
    const short = Math.max(0, bid * (1 + BUY_CLOSING) - debt + reserve - (r.cash - contractedEquity(s, parcels, r, rec.bbl)));
    const draw = Math.max(0, short - callForShort(s, r, short));
    // its mandate's ceiling (step 6.13: mind.ltvMax, no cushion under it), and
    // no debt-financed bid while its book is over it
    const ceiling = ltvCeiling(s, r);
    if (aumAfter > 0 && (r.debt + debt + draw) / aumAfter > ceiling) continue;
    if (debt + draw > 0 && (r.aum ?? 0) > 0 && r.debt / r.aum! > ceiling) continue;
    if (debt > 0 && !deskWithRoom(s, r.id, debt, !!li.opening)) continue;
    bids.push({ r, max, bid, uw, afford, plan: lim.plan.label, kind: lim.plan.plan });
  }
  }));
  // a firm that read it and put no bid in has passed at this ask (tapeLook)
  if (read.length) { const bid = new Set(bids.map((b) => b.r)); for (const r of read) if (!bid.has(r)) noteTapePass(r, li); }
  // EACH BIDDER SHADES AGAINST THE BIDDERS, NOT THE ROOM (2026-12-01). The
  // first-price shade (SHADE / n, Vickrey 1961) counts the bidders in the
  // sale; it was read off `room` — every firm that heard of the deed and whose
  // mandate allows it, ~25 in a town — while only the 3-10 that value it and
  // can fund it bid. Shading against 25 put each bid 0.3-0.7% under the firm's
  // own walk-away (measured on the player's listings, seed 12007), so a
  // seller's counter one per cent over a bid was past every buyer's number
  // and was never taken (owner: "they pretty much never accept counters").
  // The firms that bid are the competition each one is told about; the bids
  // are re-shaded for that count, and each stays one the firm can fund. A
  // lower bid keeps every test above (the covenant, the desk's room), so the
  // set of bidders does not change. Open outcry
  // does not shade. [D: the same derivation, its n read correctly.]
  // ...AND EACH SHADES BY WHERE ITS OWN NUMBER SITS IN THE ROOM (2026-12-01).
  // The equilibrium first-price bid with values spread evenly on [vL, vH] is
  // b(v) = v - (v - vL) / n (Vickrey 1961; Krishna ch. 2): a bidder high in
  // the spread shades most, and the winner — the highest number in the room —
  // keeps about (vH - vL) / n of it. SHADE / n is that shade for a bidder in
  // the middle of the spread, so it gave the winner about half its surplus
  // back: measured, seed 12007 months 12-18, 219 rooms of 7 bidders (median),
  // the top bidder's walk-away sat a median 1.5% over its bid, and a seller's
  // counter of 1-2% was past every buyer (owner: "nobody will accept any sort
  // of counter, not even 1% higher"). The low end of the spread is the lower
  // of the room's lowest number and the dispersion's own (VALUATION_SD
  // either side of the room's mean, uniform: mean x (1 - SHADE)).
  // [D: the same derivation, each bidder's v read where it sits.]
  const nb = bids.length;
  if (!li.open && nb > 1) {
    let lo = Infinity, sum = 0;
    for (const b of bids) { lo = Math.min(lo, b.max); sum += b.max; }
    const vL = Math.min(lo, (sum / nb) * (1 - shade()));
    for (const b of bids) {
      // a bidder whose number clears the seller's floor shades from the floor,
      // not from under it: its values are spread on [floor, vH] (overFloor)
      const lo = b.max >= floor ? Math.max(vL, floor) : vL;
      const want = b.max - Math.max(0, b.max - lo) / nb;
      const aff = b.afford ?? want;
      const bid = overFloor(Math.round((aff >= want ? want : Math.min(b.bid, aff)) / 1000) * 1000, Math.min(b.max, aff), floor);
      if (bid > 0 && bid < b.bid) b.bid = bid;
    }
  } else if (!li.open && nb > 0 && nb < n) {
    for (const b of bids) {
      const want = overFloor(shadedBid(b.max, nb), b.max, floor);
      const aff = b.afford ?? want;
      const bid = overFloor(Math.round((aff >= want ? want : Math.min(b.bid, aff)) / 1000) * 1000, Math.min(b.max, aff), floor);
      if (bid > 0 && bid < b.bid) b.bid = bid;
    }
  }
  bids.sort((x, y) => y.bid - x.bid);
  return { bids, n: li.open ? n : Math.max(1, nb), view };
}

/**
 * NO BIDDER WHO CLEARS THE FLOOR SHADES UNDER IT (2026-12-11). A first-price
 * bid is shaded under the bidder's own number to keep some of its surplus
 * (shadedBid; the room's spread, bidRound). With a reserve, a bidder whose
 * number clears it never bids under it: a bid under the reserve cannot win,
 * so it gives up the whole surplus to save nothing, and the equilibrium bid
 * of every value over the reserve is at least the reserve (Riley & Samuelson
 * 1981, AER; Krishna, Auction Theory, ch. 2.5). The round shaded from the
 * room's low end whatever the floor, so a firm valuing a building over the
 * seller's floor, and able to fund the floor, bid under it: a bid that can
 * never close and that the tape still read as the street's number (seed
 * 12007, test/no-purse-bids). `cap` is what the bidder can pay (its number,
 * and its purse where that is lower); a bidder whose cap is under the floor
 * keeps its bid — its own number under the floor is evidence of what the
 * street pays, and the purse rule drops a purse under it.
 */
function overFloor(bid: number, cap: number, floor: number): number {
  return cap >= floor && bid < floor ? floor : bid;
}

/**
 * WHAT A FORCED SALE WOULD FETCH TODAY: the best bid the street would put on
 * it as a distress listing (a building), or the best builder's residual (a
 * lot), never above the mark. Zero when nobody in town would bid — which in a
 * shut credit market is the answer. This replaced a fixed 78 cents on the
 * dollar (DURESS_MID) wherever a firm under pressure weighs a sale against
 * handing back the keys.
 */
export function forcedSalePrice(s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string, mark: number): number {
  return forcedSaleBid(s, parcels, rec, bbl, mark).px;
}

/** The forced sale's best bid (forcedSalePrice) and the firm that made it — the buyer a foreclosure conveys to. */
export function forcedSaleBid(s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string, mark: number): { px: number; r?: Rival } {
  if (!(mark > 0)) return { px: 0 };
  if (rec.class === "land" || !(rec.bldgArea > 0)) {
    const seller = ownerOf(s, bbl);
    let best = 0, who: Rival | undefined;
    for (const r of livingRivals(s)) {
      if (r === seller || r.stressMs) continue;
      const v = firmMaxPrice(s, r, rec, parcels);
      if (v > best) { best = v; who = r; }
    }
    return { px: Math.min(mark, best), r: who };
  }
  const round = bidRound(s, parcels, rec, { bbl, ask: mark, distress: true });
  const top = round.bids[0];
  return { px: Math.min(mark, top?.bid ?? 0), r: top?.r };
}

/**
 * WHAT A DISTRESSED OWNER'S BROKER TELLS IT TO ASK: what the best buyer in the
 * room thinks the building is worth (its `max`, shaded for the competition
 * the way a sealed bid is), never above the mark. NOT what that buyer can
 * pay today: a bid is the lesser of the two, and in a cash-poor street that
 * made the ask what the richest firm had in the bank — three firms valuing a
 * $3.4M block of flats at $2.6-3.6M bid $74K-194K, it listed at $194K, and the
 * tape read caps of 100-1,000% (measured, seed 7919). Cash decides who can
 * close (the listing still needs a bid at its reserve); it does not decide
 * what the building is worth. Zero when nobody in town values it at all.
 */
export function forcedSaleAsk(s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string, mark: number): number {
  if (!(mark > 0)) return 0;
  if (rec.class === "land" || !(rec.bldgArea > 0)) return forcedSalePrice(s, parcels, rec, bbl, mark);
  // floor 0: this reads each firm's worth (`max`), not what it can fund, for a
  // seller under duress (reserve 0) — every firm that values it is heard
  const round = bidRound(s, parcels, rec, { bbl, ask: mark, distress: true, floor: 0 });
  let best = 0;
  for (const b of round.bids) best = Math.max(best, shadedBid(b.max, round.n));
  return Math.min(mark, best);
}

/**
 * A FORECLOSURE SALE: the receiver or the creditors put the deed to the room,
 * and it goes for the courthouse room's bid (below) — the named firms who
 * can close, against a seller who must sell today. This replaced a formula
 * (sponsor.ts distressPrice: 90 cents, less up to 22 for a credit crunch and
 * 8 for the cycle, floored at 62), which priced a fire sale without asking
 * whether anyone in town had the money.
 *
 * THE FORECLOSING CREDITOR BIDS ITS CLAIM (2026-11-28, playtest wave 2). At
 * a foreclosure sale the creditor may bid what it is owed without putting up
 * cash — a credit bid — and it takes the deed whenever nobody bids more. It
 * bids at most its claim (a bid over the debt is cash out of its own pocket)
 * and no more than the property is worth (the fair-value rule credits the
 * borrower that much against any deficiency in any case: a deficiency is the
 * debt less the GREATER of the sale price and fair market value [S: NY RPAPL
 * §1371(2); most states have a fair-value rule]). So the sale goes to a third
 * party only for a bid over min(mark, claim), and the borrower's surplus
 * exists only above the claim. With nobody over it the creditor takes title
 * at its credit bid: there is no surplus, and no comp, because nothing traded
 * at arm's length.
 *
 * This read the rule backwards: an empty room cleared at the full mark, paid
 * to the borrower, while a room with one low bid cleared at the bid — an empty
 * courthouse beat a bidder (seed 12007 month 8: 29 of 60 buildings cleared at
 * 100% of the mark, the 31 with a bid at 58-65%), and a low third-party bid
 * under the creditor's claim was taken although the creditor would have
 * outbid it. The rivals' foreclosure already paid surplus only over a third
 * party's bid (rivals.ts); now every foreclosure runs this one function.
 * `claim` is what the foreclosing creditors are owed, grossed up for the sale's
 * costs where the caller nets them (sim.ts, facility.ts). No new constant.
 */
export function foreclosureSale(s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string, mark: number, claim: number): { px: number; bid: boolean; winner?: Rival } {
  const credit = Math.min(Math.max(0, mark), Math.max(0, claim));
  if (rec.class === "land" || !(rec.bldgArea > 0)) {
    const best = forcedSaleBid(s, parcels, rec, bbl, mark);
    if (best.px > credit) return { px: Math.round(best.px), bid: true, winner: best.r };
    return { px: Math.round(credit), bid: false };
  }
  // ON THE COURTHOUSE STEPS (2026-11-30): the room the player's own
  // foreclosure is sold in (auction.ts) — open outcry, as-is, cash at the
  // hammer, the distress specialists who work the steps (bidRound `open`:
  // dealView's steps underwriting) — with the credit bid as the floor a firm
  // short of its number must fund. An English auction: the top firm takes it
  // at the runner-up's limit or the credit bid, whichever is higher, and only
  // if it bids over the credit bid. The street's foreclosures went to the
  // sealed room of an ordinary marketed sale instead (forcedSaleBid), its
  // whole street and their full underwriting, the best sealed bid capped at
  // the mark: seed 12007's town over 240 months printed its 13 foreclosure
  // sales at a median 1.06 of the index while its ordinary sales printed at
  // 1.01 — a sale on the steps above a marketed one.
  const cb = courthouseBid(s, parcels, rec, bbl, mark, credit);
  if (cb.r && cb.top > credit) return { px: Math.max(cb.px, Math.round(credit)), bid: true, winner: cb.r };
  return { px: Math.round(credit), bid: false };
}

/**
 * THE COURTHOUSE ROOM'S PRICE (foreclosureSale; auction.ts runs the same room
 * for the player's lots): an open-outcry round over a building as the steps
 * see it, where each firm stays in up to its limit (`top` is the best one's)
 * and the winner pays the runner-up's limit or the `floor` (the credit bid),
 * whichever is higher (`px`). Nobody in the room: zeros.
 */
export function courthouseBid(s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string, mark: number, floor: number): { px: number; top: number; r?: Rival } {
  const round = bidRound(s, parcels, rec, { bbl, ask: mark, distress: true, open: true, floor });
  const top = round.bids[0];
  if (!top) return { px: 0, top: 0 };
  return { px: Math.round(Math.max(round.bids[1]?.bid ?? 0, Math.min(floor, top.bid))), top: top.bid, r: top.r };
}

// ---------------------------------------------------------------- the seller

/** Why a named firm is selling — what sets how low it will go. */
export type SaleWhy = "duress" | "forced" | "voluntary";

/**
 * A NAMED SELLER'S TERMS, from its own situation.
 *
 *   duress     in arrears or over its covenant: it takes the best bid in the
 *              room (reserve 0) and lists at the appraisal.
 *   forced     a fund at the end of its life, a merchant exit, a book being
 *              cut back to its covenant: it must sell, but not for less than
 *              clears the loan on the building and the cost of selling.
 *   voluntary  it sells only at what the building is worth to it to keep, plus
 *              the gains tax a sale crystallises and the cost of selling —
 *              and lists at that number (step 10.19a).
 *
 * `keeping` narrows what keeping means: a fund in its extension (rivals.ts
 * windDown, step 6.11) keeps a building only on its income, until the
 * extension's end, and then sells at a forced seller's price.
 */
export function sellerTerms(
  s: GameState, parcels: ParcelTable | undefined, r: Rival, rec: ParcelRecord, bbl: string, mark: number, why: SaleWhy, grade?: Condition, keeping?: PlanOpts,
): { reserve: number; ask: number; inUse: number; read: number } {
  // THE OWNER'S VIEW IS STRUCK AT ITS OWN READ, NOT THE APPRAISAL (owner,
  // 2026-12-04). The view's tax and loan scale with the price it is struck
  // at, so a view at the appraisal moved the owner's keep whenever the
  // appraisal moved — measured on iq-hold: the appraisal of a deed jumped to
  // about 1.08x its price the month after the buy (the buyer's own grade),
  // and the keep with it. `mark` only seeds the first view the read is taken on.
  // ...AND ON ITS OWN ROLL (leasing.ts ownerDisclosure): an owner knows its tenants before it lists them,
  // so its keep and its read are struck on the paper the buyers will be handed, not the class model.
  const listed = s.listings?.some((l) => l.bbl === bbl);
  const qOwn = ownerOf(s, bbl)?.id === r.id ? deedCondIdx(s, r, rec) : undefined;
  const own = listed ? null : ownerDisclosure(s, rec, bbl, grade, qOwn);
  // the first view is read for its income only (ownRead), so no desk is asked (dealView noLoan); where
  // it is kept (no read), it is struck again with its loan
  const view0 = dealView(s, rec, bbl, Math.max(1, mark), grade, qOwn, false, false, own, true);
  const read = view0 ? Math.max(landValue(rec, s.econ), ownRead(s, r, rec, view0)) : mark;
  const view = view0 && read > 0 ? dealView(s, rec, bbl, read, grade, qOwn, false, false, own) : view0 && dealView(s, rec, bbl, Math.max(1, mark), grade, qOwn, false, false, own);
  // WHAT IT IS WORTH TO KEEP: its own best plan for the building, as its
  // owner — no buyer's closing, no new loan's points (plans.ts firmLimit,
  // owner). The same plans it bids from, so a firm does not buy at one
  // number and hold at another. On the town's parcels, so a mandate that
  // converts prices converting what it owns, as it would a building it bid
  // for (it was asked with no parcels, so an owner's number never carried
  // the conversion; step 6.06, D5). On the owner's own clock (step 6.06,
  // D4): the hold it has left, inside the term of the fund that bought the
  // deed, not a fresh hold on its newest fund.
  const inUse = view
    ? firmLimit(s, parcels, r, rec, view, { heldM: deedHeldM(s, r, bbl), endM: deedEndM(s, r, bbl), ...keeping, owner: true })?.max ?? mark
    : mark;
  const payoff = rowOn(s, r, bbl)?.balance ?? 0;
  const sellCost = streetSaleCost(1_000_000, s) / 1_000_000;
  // the loan's payoff, grossed up for the cost of selling — or, on a loan the
  // building no longer covers, what its lender takes instead of foreclosing
  const clear = Math.min(payoff / Math.max(0.5, 1 - sellCost), shortSaleFloor(s, r, rec, bbl, mark, view?.noiPre) ?? Infinity);
  const round = (x: number) => Math.round(Math.max(0, x) / 1000) * 1000;
  // A SELLER THAT MUST SELL ASKS WHAT IT READS THE MARKET PAYING (plans.ts
  // ownRead: its own comps and income), never the appraisal (owner, 2026-12-04).
  if (why === "duress") return { reserve: 0, ask: round(Math.max(read, clear)), inUse, read };
  if (why === "forced") return { reserve: round(clear), ask: round(Math.max(clear, read)), inUse, read };
  // WHAT THE REVENUE WOULD TAKE, WITHOUT TAKING IT (rivals.ts gainsTaxOn).
  // This called `gainsTax`, the half that settles: every quote of a
  // voluntary seller's terms took one building's share off the firm's basis
  // and added the tax to its lifetime tally, with no sale. The next real sale
  // was then taxed on a basis that had been quoted away. Measured, seed
  // 31337: two apartment owners earning $0.6M and $1.7M a year showed $17M
  // and $33M of tax paid by year nine.
  // WHAT HOLDING COSTS IT: a building whose loan's interest runs over its
  // income is a cheque the firm writes every year until the loan comes due,
  // and its own number for keeping it is lower by that bill, discounted at the
  // loan's coupon (the equity's negative carry; nothing on an unlevered deed).
  const row = rowOn(s, r, bbl);
  let carryCost = 0;
  if (row && row.balance > 0 && view) {
    const rate = Math.max(0, row.ratePct ?? 0) / 100;
    const bleed = row.balance * rate - view.noiPre;
    const yrs = Math.max(0, ((row.maturityM ?? s.month) - s.month) / 12);
    if (bleed > 0 && yrs > 0) carryCost = rate > 0 ? bleed * (1 - Math.pow(1 + rate, -yrs)) / rate : bleed * yrs;
  }
  const keep = Math.max(0, inUse - carryCost) + gainsTaxOn(s, r, bbl, rec, inUse) + streetSaleCost(inUse, s) + redeployCost(s, r, inUse);
  const reserve = round(Math.max(clear, keep));
  // IT LISTS AT ITS OWN NUMBER (step 10.19a): the higher of what clears its
  // loan and what keeping is worth to it. A style's patience (1.02-1.28 x
  // keep [none sourced]) used to set how far above that it listed; the room
  // over a firm's floor is now the negotiation's (negotiation.ts: a rival's
  // bid lifts its walk-away, L* = max(F, O + tick)), as a holder's is [D].
  return { reserve, ask: round(Math.max(reserve, keep)), inUse, read };
}

/**
 * WHAT PUTTING THE MONEY BACK TO WORK COSTS (2026-12-05). Money with no
 * planned exit (mind.holdYears null: a pension's or insurer's account, an
 * open-end fund, a REIT, a family, an operator, an occupier, a developer
 * that holds, offshore money) does not hand a sale's proceeds back to
 * anyone: it buys again, and the replacement costs it a buyer's closing
 * (BUY_CLOSING: legal, title, diligence) and the new loan's points at its
 * own leverage (LOAN_POINTS x mind.ltvTarget) on a building of the same
 * size. A sale is worth that much less to it than its price net of the
 * broker, the transfer tax and the revenue, so a long-hold owner does not
 * sell on a small difference of opinion [D: the round trip; S: Ghent, JFE
 * 2021 (RCA): direct and core owners hold a median ~12 years; Collett,
 * Lizieri & Ward 2003: holding periods lengthen with transaction costs].
 * Money that sells to pay its investors out (a closed-end fund, a
 * syndicator's deal, a merchant builder) or is winding down (exiting) does
 * not reinvest, and pays none of it. Measured before (tools/firm-iq.mjs,
 * three towns, 20 years): private operators sold 62% of their buys inside
 * three years and listed REITs 42%, each review listing a deed the month the
 * appraisal ran a few points over its own number plus the sale's costs.
 */
export function redeployCost(s: GameState, r: Rival, gross: number): number {
  const m = mindOf(s, r);
  if (m.holdYears !== null || exiting(r) || !(gross > 0)) return 0;
  return gross * (BUY_CLOSING + LOAN_POINTS * Math.max(0, m.ltvTarget));
}

/**
 * A SHORT SALE: WHAT AN UNDERWATER OWNER'S LENDER TAKES (owner, 2026-12-01:
 * "a group in crippling debt, asking a 5 cap on a building underwater, and
 * they refuse to negotiate"). A firm whose building no longer covers its loan
 * cannot clear the loan from a sale, and the street's income paper is
 * non-recourse (rivalDebt.ts settleSale): the shortfall is the lender's. So
 * the least the deed sells for is not the payoff but what the lender would
 * accept — and the lender accepts any price that beats its own alternative,
 * foreclosing: the cure period and the court (NOTICE_M + FORECLOSE_M, 20
 * months [S: Trepp]), the receiver's and lawyers' bill and the REO sale's
 * cost, the building's income collected meanwhile, all discounted at the
 * loan's own coupon [S: short-sale consent is granted when net proceeds beat
 * the lender's REO recovery; FDIC, Fannie Mae servicing guides]. Undefined
 * where the building covers its loan, or carries none.
 */
export const FORECLOSURE_COST = 0.06;   // [S] receiver, legal and REO disposition, 5-8% of value (FDIC loss-share; facility.ts RECEIVER_COST)
export function shortSaleFloor(
  s: GameState, r: Rival, rec: ParcelRecord, bbl: string, mark: number, noiYrPre?: number,
): number | undefined {
  return recoveryFloor(s, rowOn(s, r, bbl), rec, mark, noiYrPre);
}
/**
 * THE SAME FLOOR FOR ANY DEBTOR (step 5, holderFloor.ts): `row` is the loan
 * on the deed — a firm's row (rowOn), a private owner's street loan, a city
 * loan in workout — whoever owes it. One formula, no new numbers.
 */
export function recoveryFloor(
  s: GameState, row: { balance: number; ratePct?: number } | null | undefined, rec: ParcelRecord, mark: number, noiYrPre?: number,
): number | undefined {
  if (!row || !(row.balance > 0) || !(mark > 0)) return undefined;
  const sellCost = streetSaleCost(1_000_000, s) / 1_000_000;
  if (row.balance <= mark * (1 - sellCost)) return undefined;
  return Math.max(0, Math.min(row.balance, courtRecovery(s, row, rec, mark, noiYrPre)));
}
/**
 * WHAT THE COURT'S SALE RECOVERS, today: the building sold at its mark less
 * the sale's and the receiver's costs, plus the income collected over the
 * cure period and the court's calendar, discounted at the loan's coupon.
 * The lender takes its balance from it and the owner keeps any surplus.
 */
export function courtRecovery(
  s: GameState, row: { ratePct?: number }, rec: ParcelRecord, mark: number, noiYrPre?: number,
): number {
  const sellCost = streetSaleCost(1_000_000, s) / 1_000_000;
  const T = (NOTICE_M + FORECLOSE_M) / 12;
  const rate = Math.max(0, row.ratePct ?? 0) / 100;
  const noi = rec.class !== "land" && rec.bldgArea > 0 ? noiYrPre ?? 0 : 0;
  return (mark * (1 - sellCost - FORECLOSURE_COST) + noi * T) / Math.pow(1 + rate, T);
}

/**
 * A HOLDER UNDER NO PRESSURE ASKS ITS ANCHOR, AND ITS ANCHOR IS WHAT IT PAID.
 * A seller who would book a nominal loss against its own purchase price
 * lists above the expected price by a share of that loss: 25-35% of the gap
 * for owner-occupants, about half that for investors (Genesove & Mayer 2001,
 * QJE 116(4), Boston condominiums 1990-97) — 0.15 here, the investors' half
 * of the middle [S]. A seller with a gain asks the expected price. So in a
 * falling market the asks of recent buyers hold up and the bid-ask gap opens
 * from the holders who bought near the top, as the record shows (Bokhari &
 * Geltner 2011 find the same in commercial deals).
 *
 * The basis is the last price the deed traded at in this town (the property
 * log, `history.ts propertyTimeline`, which every recorded sale writes). A holder whose deed
 * has not traded since the record began has no nominal loss to avoid: it
 * bought decades ago, below any value the town now prints.
 *
 * It was the higher of today's appraisal and today's value restated at last
 * year's cap read: a market-wide anchor every holder shared, whatever it had
 * paid (FORMULA_LEDGER #23's first fix).
 */
export const LOSS_AVERSION = 0.15;
export function sellerBasis(s: GameState, bbl: string): number | undefined {
  // newest first, the comps tape folded in for saves older than the log
  for (const ev of propertyTimeline(s, bbl)) if (ev.kind === "trade" && (ev.amount ?? 0) > 0) return ev.amount;
  return undefined;
}
export function anchoredAsk(s: GameState, rec: ParcelRecord, value: number): number {
  if (rec.class === "land" || !(rec.bldgArea > 0)) return value;
  const basis = sellerBasis(s, rec.bbl);
  return basis !== undefined && basis > value ? value + LOSS_AVERSION * (basis - value) : value;
}

/**
 * THE LEAST A FIRM SHORT OF ITS OWN NUMBER MAY BID (bidRound, landBidRound;
 * owner 2026-11-27, playtest F7: "no bid may be its bank balance"): the
 * seller's own reserve — or, when the seller names none or takes any bid
 * (reserve 0: a firm under duress, propmarket.ts sellerTerms, rivals.ts
 * listUnderDuress; a round struck for a deed that is not listed), 92% of the
 * ask (88% on a lender's sale) [K: the tape's old floor, kept here only for
 * the purse rule]. A duress seller still takes a firm's OWN number however
 * low, since that is what the building is worth to the room; what it is
 * never offered is a purse. With the zero reserve read literally, a firm with
 * $47K could still bid $47K on a $5M building whose seller was under duress
 * — the one place the bank-balance bid survived.
 * A FIRM UNDER DURESS NAMES A RESERVE (rivals.ts duressReserve): the least
 * price at which the sale raises it cash. A purse is still never offered it
 * under the tape's floor — the higher of the two. Its listing is the
 * motivated seller's with no other reason given and no lender behind it.
 *
 * (Step 5 P1 took this rule out of listingReserve, where it priced every
 * listing that stamped no reserve; it bounds only purse bids now.)
 *
 * A FIRM UNDER DURESS NAMES A RESERVE (2026-12-04, rivals.ts duressReserve):
 * the least price at which the sale raises it cash, over which it takes any
 * bid. A purse is still never offered it under the tape's floor — the higher
 * of the two. Its listing is the motivated seller's with no other reason
 * given and no lender behind it.
 */
export function purseFloor(li: Pick<Listing, "ask" | "reserve" | "distress" | "reason" | "receiverFor" | "loanBasis">): number {
  const lenderSale = !!li.distress && (li.reason === "receiver" || !!li.receiverFor || !!li.loanBasis);
  const tape = li.ask * (lenderSale ? 0.88 : 0.92);
  if (li.distress && li.reason === undefined && !li.receiverFor && !li.loanBasis) return Math.max(li.reserve ?? 0, tape);
  return li.reserve ? li.reserve : tape;
}

/**
 * The least the seller of a listing takes: the reservation every listing
 * stamps from its seller's own situation (step 5 P1; tools/reserve-sources.mjs
 * counts them by source) — a named firm's terms (sellerTerms), a private
 * holder's floor (holderFloor.ts), an owner in default's court floor
 * (defaultFloor), a lender's recovery on its claim (lenderReserve,
 * reoReserve), a lot owner's own belief, or 0 for a seller under duress who
 * takes the room's best bid. There is no fallback: the tape's 92% of the ask
 * (a lender's 88%) [K] that priced every unstamped listing is gone; a save
 * from before it stamps its listings in flight on load (save.ts
 * migrateListingReserves).
 */
export function listingReserve(li: Pick<Listing, "reserve">): number {
  return li.reserve ?? 0;
}

/**
 * A VOLUNTARY SELLER AT ITS FLOOR (step 6.09). A firm's voluntary listing whose
 * ask already stands at its reserve: the ask comes toward the room's best bid
 * a round at a time and never under the reserve, so here it can come no
 * further. When a round fails with the ask here, the market has answered and
 * the seller withdraws (firmDeals.ts reviewTape), as a willing seller
 * whose broker brings nothing at its price does, rather than sitting out the
 * rest of its LISTING_TERM_M. Compelled listings (fund life, merchant,
 * deleverage, receivers) are not voluntary and run to their term. The ask is
 * quoted to the $1,000, so at its floor it is the reserve or the reserve so
 * rounded [M].
 */
export function voluntaryAtReserve(li: Pick<Listing, "ask" | "reserve" | "reason" | "sellerId">): boolean {
  if (li.sellerId === undefined || li.reason !== "voluntary" || li.reserve === undefined) return false;
  return li.ask <= Math.max(li.reserve, Math.round(li.reserve / 1000) * 1000);
}

// ---------------------------------------------------------------- the tape

export const TAPE_MONTHS = 36;
export const TAPE_MAX = 600;
/** The reference building a class's cap is quoted for: mid location, standard condition, market spec. */
export const CAP_REF_X: [number, number, number] = [0.5, 0.6, 0.5];

/** A deed's index at a grade: a firm's reads the age curve under its grade (rivals.ts assetIdx), a street deed the street's (condIdxForGrade). */
function deedIdx(s: GameState, rec: ParcelRecord, cond: Condition): number {
  return ownerOf(s, rec.bbl) ? initialCondIdx(rec, s.month, cond) : condIdxForGrade(s, rec, cond);
}

function features(s: GameState, rec: ParcelRecord, cond: Condition, condIdx?: number): [number, number, number] {
  return [
    clamp(demandLinear(rec.demandScore) / 100, 0, 1),
    clamp(condIdx ?? deedIdx(s, rec, cond), 0, 1),
    clamp(rec.buildSpec ?? 0.5, 0, 1),
  ];
}

/**
 * THE CAP RATE A PRICE IMPLIES ON THE APPRAISER'S OWN INCOME. The appraiser
 * values the building at `mv` by capitalising its income at capRateFor plus
 * the owner's tax; a price that differs says the market's yield on that same
 * income is (cap + tau) x mv / price - tau. Null where the appraisal is the
 * dirt rather than the income (a teardown is not a cap-rate print).
 *
 * `mv` IS THE INCOME APPROACH, BEFORE THE MARKET CHECK (2026-12-02). Since
 * the appraisal was reconciled to what buyers pay (value.ts marketAdj, the
 * median of price over the raw appraisal), `marketAppraisal` is the raw
 * figure times that median, and a print read through it came out as
 * cap x median / (this price over raw): how a deal compared with the other
 * deals, never what it paid for the income. Every cap was then a fixed point
 * and the class read wandered with nothing holding it to price over income:
 * measured (tools/rent-collapse.mjs, metro run 2, years 31-33) the policy
 * rate at 6-7.5% with the flats' cap at 1.6% and the sheds' at 1.07%, and
 * (metro run 1) the flats' cap at 1.3-2% for eight years
 * (RENT_COLLAPSE_HANDOFF.md). The yield is read off the
 * income, so it is read off the raw appraisal.
 */
export function impliedCap(s: GameState, rec: ParcelRecord, bbl: string, price: number, cond: Condition, condIdx: number | undefined, parcels: ParcelTable): number | null {
  if (!(price > 0) || rec.class === "land" || !(rec.bldgArea > 0)) return null;
  const e = s.econ;
  // the condition the appraisal reads (marketAppraisal) when the deal did not say
  condIdx ??= s.holdings?.[bbl]?.condIdx ?? deedIdx(s, rec, cond);
  const income = incomeValueAsIs(rec, e, cond, condIdx);
  if (!(income > landValue(rec, e) * 1.02)) return null;
  const mv = rawMarketAppraisal(s, rec, bbl, cond, parcels);
  if (!(mv > 0)) return null;
  const tau = taxRate(e) * taxBorneShare(rec);
  const cap = capRateFor(rec, e, cond, condIdx) / 100;
  const c = ((cap + tau) * mv / price - tau) * 100;
  return c > 0.5 && c < 40 ? +c.toFixed(3) : null;
}

/**
 * THE CAP RATE A PRICE IMPLIES ON A STABILISED BUILDING (the broker's survey):
 * its stabilised income before the owner's tax over the price, less that tax,
 * with impliedCap's guards (the income must be worth more than the dirt; a
 * print outside 0.5-40% is no print).
 */
export function surveyCap(s: GameState, rec: ParcelRecord, view: DealView, price: number): number | null {
  if (!(price > 0) || rec.class === "land" || !(rec.bldgArea > 0)) return null;
  const e = s.econ;
  if (!(incomeValueAsIs(rec, e, view.cond, view.condIdx) > landValue(rec, e) * 1.02)) return null;
  const c = (view.stabPre / price - view.tau) * 100;
  return c > 0.5 && c < 40 ? +c.toFixed(3) : null;
}

function pushPrint(s: GameState, p: CapPrint) {
  const t = (s.capTape ??= []);
  t.push(p);
  capSee(s, p);
  const cut = s.month - TAPE_MONTHS;
  let i = 0;
  while (i < t.length && (t[i].m < cut || t.length - i > TAPE_MAX)) i++;
  if (i > 0) s.capTape = t.slice(i);
}

/**
 * A BUILDING CLOSED (comps.ts recordComp calls this for every deed that moves:
 * the street, the player, the courthouse, the quiet treaty). Distress and
 * never-exposed sales are evidence at half weight, as an appraiser weights
 * them. Writes the trade to the cause ledger.
 */
export function printTrade(
  s: GameState, parcels: ParcelTable, rec: ParcelRecord, price: number, buyer: string, seller: string,
  cond: Condition, distress?: boolean, offMarket?: boolean,
  /** the plan the buyer bought it for, where a firm says (rivals.ts rivalBuys); only an income plan is a cap print */
  plan?: PlanKind,
): void {
  if (rec.class === "land" || !(rec.bldgArea > 0)) return;
  // A PRICE FOR ANOTHER USE IS NOT AN INCOME COMPARABLE (plans.ts INCOME_PLANS):
  // it is on the comps sheet and the deed's history, but neither the cap read
  // nor the appraisers' check on their own numbers reads it.
  if (plan && !INCOME_PLANS.has(plan)) return;
  const li = s.listings?.find((l) => l.bbl === rec.bbl);
  const condIdx = li?.condIdx ?? s.holdings?.[rec.bbl]?.condIdx;
  const c = impliedCap(s, rec, rec.bbl, price, cond, condIdx, parcels);
  if (c === null) return;
  // the market check on the appraisal (value.ts marketAdj): what was paid against the raw appraisal,
  // on a sale that is evidence of market value — marketed, and no seller under compulsion (USPAP: no
  // undue stimulus), the same sales the cap grid's columns set apart from the survey's level (zCap)
  if (!distress && !offMarket && !(li?.reason && li.reason !== "voluntary")) noteApprCheck(s, rec, price, rawMarketAppraisal(s, rec, rec.bbl, cond, parcels));
  const k = rec.class as BuiltClass;
  const id = why(s, {
    k: "market.trade", a: "rival", name: buyer, bbl: rec.bbl,
    n: { price: Math.round(price), cap: c },
    t: `${buyer} paid ${money(price)} for ${rec.address} · cap ${c.toFixed(2)}%${distress ? " · distress sale" : offMarket ? " · never listed" : ""} · from ${seller}`,
  }, [li?.whyId]);
  // the location risk premium the price carried, on the condition the appraisal read (impliedCap)
  const lp = locRiskPremium(s.econ, rec, k, condIdx ?? deedIdx(s, rec, cond)).prem;
  pushPrint(s, {
    m: s.month, k, bbl: rec.bbl, kind: "t", c, x: features(s, rec, cond, condIdx),
    w: distress || offMarket ? 0.5 : 1, why: id,
    ...(li?.reason && li.reason !== "voluntary" ? { f: 1 as const } : {}),
    ...(lp !== 0 ? { lp: +lp.toFixed(3) } : {}),
  });
}

/** The round that closed: who was in the room and what the winner paid for its debt. */
export function noteRoundClosed(s: GameState, bbl: string, round: { bids: Bid[]; n: number }, askCap: number | null): void {
  const t = s.capTape ?? [];
  const p = t[t.length - 1];
  if (!p || p.bbl !== bbl || p.m !== s.month || p.kind !== "t") return;
  const top = round.bids[0];
  if (top) p.rd = +(top.uw.rd * 100).toFixed(2);
  p.nb = round.n;
  if (askCap !== null) p.ca = askCap;
  const ev = p.why !== undefined ? whyGet(s, p.why) : undefined;
  if (ev && top) {
    ev.n = { ...(ev.n ?? {}), bidders: round.bids.length, debtRate: p.rd ?? 0, ltv: +top.uw.w.toFixed(2) };
    const second = round.bids[1];
    ev.t += ` · ${round.bids.length} bid${round.bids.length === 1 ? "" : "s"}${second ? `, next ${money(second.bid)}` : ""} · debt ${(top.uw.rd * 100).toFixed(1)}% on ${Math.round(top.uw.w * 100)}%`;
    // what the winner believed when it priced the building
    (ev.c ??= []).push(whyBelief(s, top.r, p.k));
  }
}

/** A round that did not close: the best bid is evidence, at half weight; no bid at all is counted. */
export function noteRoundFailed(s: GameState, parcels: ParcelTable, rec: ParcelRecord, li: Listing, round: { bids: Bid[]; n: number; view: DealView | null }): void {
  const k = rec.class as BuiltClass;
  if (!K.includes(k)) return;
  const v = round.view;
  if (!v) return;
  if (!round.bids[0]) {
    const rd = (s.econ.capRead ??= {})[k];
    if (rd) rd.noBid++;
    return;
  }
  // the best bid priced as income (INCOME_PLANS): a builder's number for the
  // site is not a floor under what the building is worth let
  const top = round.bids.find(incomeBid);
  if (!top) return;
  // NOT THE APPRAISAL'S MARKET CHECK (2026-12-08). A refused bid only bounds
  // market value (zCap), and it was read there as a price: measured, seed
  // 12007 over ten years, walk-aways were 96% of the check's evidence, one
  // unsold listing entered once a month it stood (12-22 rounds a building),
  // and its median (0.86-0.88 of the raw appraisal) sat under the marketed
  // trades' (0.92-0.97) because a round fails when the room is low. The
  // check reads closed sales only (value.ts marketAdj).
  const cb = impliedCap(s, rec, li.bbl, top.bid, v.cond, v.condIdx, parcels);
  const ca = impliedCap(s, rec, li.bbl, li.ask, v.cond, v.condIdx, parcels);
  if (cb === null || ca === null) return;
  // THE BID IS A FLOOR AND THE ASK A CEILING. A round that did not close says
  // the price lies between them, so the evidence is their midpoint — the bid
  // alone would be the low side of every failed round, read as the market.
  const c = +((cb + ca) / 2).toFixed(3);
  pushPrint(s, {
    m: s.month, k, bbl: li.bbl, kind: "b", c, ca,
    x: features(s, rec, v.cond, v.condIdx), w: 0.5, rd: +(top.uw.rd * 100).toFixed(2), nb: round.n,
    ...(li.reason && li.reason !== "voluntary" ? { f: 1 as const } : {}),
    ...(v.locPrem !== 0 ? { lp: +v.locPrem.toFixed(3) } : {}),
  });
}

// ---------------------------------------------------------------- the read-out

function wMedian(xs: { v: number; w: number }[], q = 0.5): number {
  const a = xs.filter((x) => Number.isFinite(x.v) && x.w > 0).sort((p, r) => p.v - r.v);
  if (!a.length) return NaN;
  const tot = a.reduce((s, x) => s + x.w, 0);
  let acc = 0;
  for (const x of a) { acc += x.w; if (acc >= q * tot) return x.v; }
  return a[a.length - 1].v;
}

/**
 * THE APPRAISERS' INDEX: A TIME-DUMMY HEDONIC GRID, READ BY AN APPRAISER WHO
 * WEIGHS EACH NEW COMP AGAINST WHAT IT ALREADY KNEW (PROOF.md #6).
 *
 * WHAT WAS WRONG. A class's cap was the weighted median of a year of prints
 * restated through a ridge fit on the same three years of tape. With 3-13
 * prints a class a year and a print's own scatter about the grid measured at
 * 0.26-0.34 in log cap (2 seeds x 50 years), that median moves ~0.13 in log a
 * year on noise alone — 0.7-1.9 points a year against 0.2-0.5 in NCREIF/RCA —
 * while the market under it moved 0.05-0.12 (method of moments on the year
 * means, same runs). And a grid fitted to 30-odd prints with condition's
 * spread at 0.13 has a standard error on its condition slope of ~0.4: its
 * sign was a coin (econ.capFit "better buildings get higher caps").
 *
 * THE GRID is the time-dummy hedonic regression transaction indices use
 * (Fisher, Geltner & Pollakowski 2007, the MIT/NCREIF TBI; MSCI/RCA's hedonic
 * series): log cap on location, condition and spec, with a free level every
 * calendar year so the characteristics are priced within years and never by
 * a market that moved, fitted on the whole record (the TBI's full sample),
 * kept as running sums. It also prices WHAT KIND of evidence a print is — an
 * unclosed round's bid-ask midpoint, a broker's indication, a distress or
 * never-listed sale, a seller under compulsion (a fund at the end of its
 * life, a merchant builder's exit, a non-core trim, an estate, a receiver —
 * sellerTerms "forced") — so a year rich in failed rounds or forced sellers
 * does not read as a market that moved, and a slope is not a seller's
 * situation (the selection the median could not see). Measured on that grid
 * (2 seeds x 50 years): condition's slope is near zero for office, retail
 * and flats in the prints themselves — bidders priced condition only through
 * the income the appraiser already capitalises (dealView's capital plan read
 * age and spec, not condition; it now also deducts the deferred maintenance a
 * building below standard carries, dev.ts catchUpCapex) — and clearly
 * negative for industrial.
 * The ridge (RIDGE, a shape parameter: about ten prints spread across the town
 * to trust a slope halfway) is the prior that there is no adjustment until
 * the prints show one; +/-2 is a guard only.
 *
 * THE READ is the appraiser's own updating (Quan & Quigley 1991, "Price
 * formation and the appraisal function in real estate markets", JREFE 4;
 * Geltner 1993, JRER 8): each comp, restated to the reference building, moves
 * the read by its reliability against how far the market can have moved since
 * the read was last informed — gain = P / (P + s2/w) — and an outlying comp is
 * weighed at the edge of what is plausible rather than taken at face value
 * (Huber's k = 1.345, the robust Kalman filter of Masreliez & Martin 1977).
 * This IS appraisal smoothing, and it is the appraisers' behaviour, not a dial
 * on the number: s2 is the prints' measured scatter about the grid, and how
 * far the market moves in a year is measured off the appraisers' own record —
 * the year means' squared changes less their sampling noise — starting from a
 * prior worth Q_PRIOR_YRS years of record. The windows (12/24/36 months) say
 * how thin the evidence is and give the raw median the read is compared with.
 */
export const RIDGE = 0.4;
/**
 * The prior on a class's true year-on-year move in log cap: about 0.10, the
 * order of the transaction-based (unsmoothed) commercial index's annual
 * volatility (Geltner, Miller, Clayton & Eichholtz, Commercial Real Estate
 * Analysis and Investments, ch. 25: the TBI ~10%/yr against NCREIF's ~5-6%).
 * Worth Q_PRIOR_YRS years of the appraisers' own record (a shape parameter);
 * after that the record speaks.
 */
export const CAP_Q0 = 0.10;
/** Land's: commercial land prices swing about twice as hard (Nichols, Oliner & Mulhall 2013, JUE 73: US commercial land prices fell about half in three years after 2007). */
export const LAND_Q0 = 0.20;
export const Q_PRIOR_YRS = 5;
/** Huber's tuning constant (Huber 1964): 95% efficiency at the normal. A statistical constant, not a fit. */
export const HUBER_K = 1.345;
/** E[psi(Z)^2] for Huber's psi at HUBER_K, Z standard normal: the consistency factor of the Huber scale (a statistical constant).
 *  [M] = 2Φ(k) - 1 - 2kφ(k) + 2k²(1 - Φ(k)) at k = 1.345 ≈ 0.710. */
export const HUBER_PSI2 = 0.7102;
/** Closed years' means kept for the volatility record. */
export const YRS_KEPT = 40;
/** The standard lot a land read is quoted for: 25 x 100 ft, the Manhattan standard lot.
 *  [S~] the 25 x 100 ft city lot laid out under the Commissioners' Plan of 1811. */
export const LAND_REF_LOT = 2500;

const dot = (a: number[], b: number[]) => a.reduce((t, v, i) => t + v * b[i], 0);

function newIndex(nz: number, x: number, s0: number, n0: number, P: number): ApprIndex {
  return { nYr: 0, W: 0, Szz: Array(nz * nz).fill(0), Szy: Array(nz).fill(0), Syy: 0, yrs: [], x, P, s0, n0 };
}

function closeYear(ix: ApprIndex): void {
  const c = ix.cur;
  if (!c || !(c.W > 0)) { ix.cur = undefined; return; }
  const n = c.sz.length;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) ix.Szz[i * n + j] += c.szz[i * n + j] - c.sz[i] * c.sz[j] / c.W;
    ix.Szy[i] += c.szy[i] - c.sz[i] * c.sy / c.W;
  }
  ix.Syy += c.syy - c.sy * c.sy / c.W;
  ix.W += c.W; ix.nYr++;
  ix.yrs.push({ yr: c.yr, W: c.W, sz: [...c.sz], sy: c.sy });
  if (ix.yrs.length > YRS_KEPT) ix.yrs.shift();
  ix.cur = undefined;
}

function gridAdd(ix: ApprIndex, yr: number, z: number[], y: number, w: number): void {
  if (!(w > 0) || !Number.isFinite(y) || z.some((v) => !Number.isFinite(v))) return;
  if (ix.cur && ix.cur.yr !== yr) closeYear(ix);
  const n = z.length;
  const c = (ix.cur ??= { yr, W: 0, sz: Array(n).fill(0), sy: 0, szz: Array(n * n).fill(0), szy: Array(n).fill(0), syy: 0 });
  c.W += w; c.sy += w * y; c.syy += w * y * y;
  for (let i = 0; i < n; i++) {
    c.sz[i] += w * z[i]; c.szy[i] += w * z[i] * y;
    for (let j = 0; j < n; j++) c.szz[i * n + j] += w * z[i] * z[j];
  }
}

/** The within-year sums, the open year included. */
function within(ix: ApprIndex): { A: number[]; b: number[]; syy: number; W: number; nYr: number } {
  const n = ix.Szy.length;
  const A = [...ix.Szz], b = [...ix.Szy];
  let syy = ix.Syy, W = ix.W, nYr = ix.nYr;
  const c = ix.cur;
  if (c && c.W > 0) {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) A[i * n + j] += c.szz[i * n + j] - c.sz[i] * c.sz[j] / c.W;
      b[i] += c.szy[i] - c.sz[i] * c.sy / c.W;
    }
    syy += c.syy - c.sy * c.sy / c.W; W += c.W; nYr++;
  }
  return { A, b, syy, W, nYr };
}

/** The grid: the ridge solution of the within-year normal equations. */
function gridBeta(ix: ApprIndex): number[] {
  const n = ix.Szy.length;
  const { A, b } = within(ix);
  const M = Array.from({ length: n }, (_, i) => [...A.slice(i * n, i * n + n), b[i]]);
  for (let i = 0; i < n; i++) M[i][i] += RIDGE;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) return Array(n).fill(0);
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let j = c; j <= n; j++) M[r][j] -= f * M[c][j];
    }
  }
  return M.map((row, i) => +clamp(row[n] / row[i], -2, 2).toFixed(4));
}

/** A print's scatter about the grid (log, variance per unit weight), the opening survey's dispersion as its prior. */
function gridS2(ix: ApprIndex, beta: number[]): number {
  const { A, b, syy, W, nYr } = within(ix);
  const n = beta.length;
  let quad = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) quad += beta[i] * A[i * n + j] * beta[j];
  const ss = Math.max(0, syy - 2 * dot(beta, b) + quad);
  const dof = Math.max(0, W - nYr - n);
  const s2 = (ix.s0 * ix.n0 + (dof > 0 ? ss : 0)) / (ix.n0 + dof);
  return Number.isFinite(s2) && s2 > 0 ? s2 : NaN;
}

/**
 * How far the market moves in a year (variance, log): the appraisers' record
 * of year means, net of their sampling noise. Only years that each carried an
 * appraiser's worth of evidence (MIN_EVIDENCE) count: a year "mean" of one
 * comp is that comp, and one 38% industrial print against a 9.8% read
 * (measured, seed 55) taught the appraiser that the market moves a hundred
 * per cent a year.
 */
function gridQ(ix: ApprIndex, beta: number[], s2: number, q0: number): number {
  let acc = 0, n = 0;
  const ys = ix.yrs;
  for (let i = 1; i < ys.length; i++) {
    const a = ys[i - 1], c = ys[i];
    if (c.yr !== a.yr + 1 || !(a.W >= MIN_EVIDENCE) || !(c.W >= MIN_EVIDENCE)) continue;
    const ya = (a.sy - dot(beta, a.sz)) / a.W, yc = (c.sy - dot(beta, c.sz)) / c.W;
    acc += (yc - ya) ** 2 - (Number.isFinite(s2) ? s2 / a.W + s2 / c.W : 0);
    n++;
  }
  return (Q_PRIOR_YRS * q0 * q0 + Math.max(0, acc)) / (Q_PRIOR_YRS + n);
}

/** One comp, restated to the reference (log level y, weight w), weighed by the appraiser. */
function apprSee(ix: ApprIndex, y: number, w: number, s2: number): void {
  if (!Number.isFinite(y) || !(w > 0)) return;
  // no idea yet of how far one comp strays: a level is not read off one or two (it waits for the grid)
  if (!Number.isFinite(s2)) return;
  const S = ix.P + s2 / w;
  const lim = HUBER_K * Math.sqrt(S);
  const v = clamp(y - ix.x, -lim, lim);
  const g = ix.P / S;
  ix.x += g * v;
  ix.P *= 1 - g;
}

/**
 * A cap print's columns: location, condition and spec against the reference
 * building; and what kind of evidence it is, against the BROKERS' SURVEY.
 *
 * THE READ IS THE SURVEY'S LEVEL (2026-11-12). The reference was a
 * voluntary, marketed trade — and a town's apartments can go three years
 * without one: seed 31337, years 7-10, 108 apartment prints, of which 3
 * marketed trades, 16 forced or distress sales (median 9-12%) and 47 rounds
 * the seller refused (median 14-17%), against 42 survey indications at a
 * 6.95% median. With its reference cell empty the grid's intercept sat
 * among the forced sales and refusals and printed 8.7%, which every
 * appraisal, loan and bid then read. The cap rate the trade quotes is the
 * survey's (CBRE's cap rate survey, PwC/RERC investor surveys [S]): what the
 * bidders who can fund a stabilised building would pay for it — here the
 * second-best fundable bid (surveyClass). Market value excludes the forced
 * sale (USPAP's definition: no undue stimulus) and a refused bid only bounds
 * it. So the survey is the reference and every other kind of print carries
 * its own column: a marketed trade, a distressed or unexposed trade, a
 * refused round, a seller under compulsion. Each still moves the read
 * through the grid; none of them sets its level.
 */
function zCap(p: Pick<CapPrint, "x" | "kind" | "w" | "f">): number[] {
  return [
    p.x[0] - CAP_REF_X[0], p.x[1] - CAP_REF_X[1], p.x[2] - CAP_REF_X[2],
    p.kind === "b" ? 1 : 0, p.kind === "t" && p.w >= 1 ? 1 : 0, p.kind === "t" && p.w < 1 ? 1 : 0, p.f ? 1 : 0,
  ];
}
const yrOf = (m: number) => Math.floor(m / 12);

function logVar(xs: number[]): { v: number; n: number; mean: number } {
  const ls = xs.filter((x) => x > 0).map(Math.log);
  const n = ls.length;
  if (n < 2) return { v: 0, n: 0, mean: n ? ls[0] : NaN };
  const mean = ls.reduce((a, x) => a + x, 0) / n;
  return { v: ls.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1), n: n - 1, mean };
}

/** A class's index, started from the read it stands at (an old save, or a class the opening survey missed). */
function capIndex(s: GameState, k: BuiltClass): ApprIndex {
  const e = s.econ;
  const all = (e.capIdx ??= {});
  let ix = all[k];
  if (!ix) {
    const lv = logVar((s.capTape ?? []).filter((p) => p.k === k).map(netCap));
    ix = all[k] = newIndex(7, Math.log(e.capRate[k]), lv.v, lv.n, lv.n ? lv.v / (lv.n + 1) : CAP_Q0 * CAP_Q0);
  }
  return ix;
}

/**
 * A PRINT NET OF ITS OWN LOCATION RISK (2026-11-29): its cap less the premium
 * the market charged for the place it traded (CapPrint.lp, value.ts
 * locRiskPremium) — the comp adjusted to a building at the class's average
 * risk, before it enters the grid; the appraiser adds the subject's own
 * premium back (capRateFor). NaN where that leaves less than a print can be
 * (impliedCap's 0.5% floor), which is no evidence.
 */
function netCap(p: { c: number; lp?: number }): number {
  const c = p.c - (p.lp ?? 0);
  return c > 0.5 ? c : NaN;
}

/** A print reaches the appraisers: net of its location risk, restated through the grid as it stands, weighed, then added to the grid. */
function capSee(s: GameState, p: CapPrint): void {
  const ix = capIndex(s, p.k);
  const z = zCap(p), y = Math.log(netCap(p));
  const beta = gridBeta(ix);
  apprSee(ix, y - dot(beta, z), p.w, gridS2(ix, beta));
  gridAdd(ix, yrOf(p.m), z, y, p.w);
}

/** A print restated to the reference building through a grid, net of its location risk (NaN: no evidence). */
const toRef = (p: CapPrint, beta: number[]) => netCap(p) * Math.exp(-dot(beta, zCap(p)));

/** A print restated to the reference building through the grid the class's last read used (for the screens and the tests). */
export function capPrintAtRef(e: Econ, p: CapPrint): number {
  const adj = e.capRead?.[p.k]?.adj;
  return adj ? toRef(p, adj) : netCap(p);
}

export const CLASS_WORD: Record<BuiltClass, string> = { office: "office", retail: "retail", multifamily: "apartment", industrial: "industrial" };

/**
 * EACH CLASS'S CAP RATE, READ OFF THE TAPE, monthly (tickEcon). The read is
 * the appraisers' index (above: every print restated through the hedonic grid
 * and weighed as it arrived); the window says how thin the evidence behind it
 * is. The window is a year; with fewer than MIN_EVIDENCE prints' worth of
 * evidence it widens to two years, then three, and the window's own median
 * restated to the reference is published beside the read (`raw`); with none
 * in three years the read stands where the last evidence left it, and says
 * so. A cap rate is never set here — only read.
 *
 * MIN_EVIDENCE is five: an appraiser wants three to five comparable sales
 * (Appraisal Institute practice), and a median of three implied caps that
 * each carry a bidder's own idiosyncrasy moved office two and a half points in
 * a year in a measured run. Widening the window instead trades that noise for
 * lag, which is what a thin market is.
 * [S~] Fannie Mae Selling Guide B4-1.3-08: an appraisal must report at least
 * three closed comparable sales; five sits at the top of the usual 3-5.
 */
export const MIN_EVIDENCE = 5;
export function tickCapRead(s: GameState): void {
  tickLocBeliefs(s.econ);
  tickCapReadInner(s);
}

// ---------------------------------------------------------------- what buyers have seen of a submarket

// The price of a submarket's risk (RISK_PRICE), the memory (LOC_MEMORY_M) and
// the year the swing is measured over (LOC_YEAR_M) live with the one reader of
// this record, value.ts locRiskTable / locRiskPremium.

/**
 * WHAT BUYERS SEE OF EACH SUBMARKET, monthly. The street's stock is kept in
 * ten quality bands per class (bands.ts — the address and the building
 * blended), each with its own occupancy and its own rent swing. A buyer
 * watching the town sees each band's income (rent swing x occupancy) move,
 * and remembers two things: how it has grown against the class, and how
 * much it has swung. Nobody tells it that the edge of town is risky; it has
 * watched the edge of town empty first in every glut (bands.ts: absorption
 * leaves from the bottom of the scale).
 *
 * WHAT IS MEASURED IS A YEAR'S CHANGE (2026-11-29). This read each band's
 * month-on-month change in log income against the class and called its
 * variance x 12 the annual volatility, which is the annual figure only for a
 * random walk. A band's income is not one: its occupancy flickers as single
 * tenants move and comes back, so most of a month's change undoes itself
 * within the year. Measured on seed 12007 (144 months), the variance of the
 * annual change over 12 x the monthly one — the variance ratio of Lo &
 * MacKinlay (1988, RFS 1) — ran 0.32-0.65 in the office and industrial bands
 * that hold most of the stock: the volatility RISK_PRICE prices was read
 * 1.2-1.8x too high. Each band's change against the class is now the change
 * over twelve months, taken every month (the overlapping annual change), and
 * its square is the annual variance with no scaling at all.
 *
 * ...AS A SYMMETRIC GROWTH RATE, NOT A LOG (2026-11-29). A band with stock
 * and none of it let has no log income; it was logged at the 1e-6 guard, a
 * fall of 13.8, and on the first month — with no scale yet to weigh it
 * against — that entered whole: one thin industrial band (2% of the stock)
 * remembered a swing of 3,322 points a year at month 3 and still 286 at
 * month 144, charging its buildings 18.7 points of yield and moving every
 * other band's centre with it (seed 12007). The change is now Davis,
 * Haltiwanger & Schuh's growth rate (Job Creation and Destruction, 1996):
 * (x1 - x0) / ((x1 + x0) / 2), the log change to second order, bounded at
 * +/-2 where a band empties or fills from nothing — a fact about the band,
 * with no guard constant in it. And no change enters without a scale to
 * weigh it against: before a band has one, the class's own spread of
 * annual changes that month is the scale.
 */
export function tickLocBeliefs(e: Econ): void {
  if (!e.bands) return;
  const seen = (e.locSeen ??= {});
  const a = 1 / LOC_MEMORY_M;
  for (const k of K) {
    const bk = e.bands[k];
    if (!bk) continue;
    let incC = 0, stC = 0;
    for (let b = 0; b < bk.stock.length; b++) if (bk.stock[b] > 0) { incC += bk.rent[b] * bk.occ[b]; stC += bk.stock[b]; }
    if (!(stC > 0) || !(incC > 0)) continue;
    const per = incC / stC;
    // THE CLASS'S OWN SWING (2026-12-14): a year's log change in its income a
    // foot, remembered as the bands' records are (value.ts contractRiskPrice)
    const cs = ((e.classSeen ??= {})[k] ??= { r: [], g: 0, v: 0, n: 0 });
    cs.r.push(per);
    if (cs.r.length > LOC_YEAR_M) {
      const then = cs.r.shift()!;
      const d = Math.log(per / then);
      if (Number.isFinite(d)) {
        cs.n++;
        cs.g += a * (d - cs.g);
        const dev = d - cs.g / locFill(cs.n);
        cs.v += a * (dev * dev - cs.v);
      }
    }
    // each band's income a foot against the class's; a band too thin to be a
    // market (under half a per cent of the stock) says nothing: null, which a
    // save keeps as null
    const rel: (number | null)[] = bk.stock.map((st, b) => st >= 0.005 * stC ? Math.max(0, bk.rent[b] * bk.occ[b] / st) / per : null);
    let prev = seen[k];
    // a record kept the old way (monthly log changes, no year of history) is
    // a different measurement: start the year's record afresh
    if (!prev || !Array.isArray(prev.r)) prev = seen[k] = { r: [], g: rel.map(() => 0), v: rel.map(() => 0), n: 0, na: 0, nb: rel.map(() => 0) };
    const nb = (prev.nb ??= locBandCounts(prev));
    prev.n++;
    prev.r.push(rel);
    if (prev.r.length <= LOC_YEAR_M) continue;
    const then = prev.r.shift()!;
    const d: (number | null)[] = rel.map((x1, b) => {
      const x0 = then[b];
      if (typeof x1 !== "number" || typeof x0 !== "number") return null;
      const mid = (x1 + x0) / 2;
      return mid > 0 ? (x1 - x0) / mid : 0;
    });
    // A YEAR THAT IS ONE BUILDING, NOT THE SUBMARKET, IS WEIGHED AS AN OUTLIER.
    // A band of one or two sheds goes from let to empty and back as a single
    // tenant moves. A buyer reading a submarket's record weighs a year against
    // how far that submarket usually moves, as the appraisers weigh a comp
    // (apprSee): Huber's psi at k = 1.345 on the band's own scale (or the
    // class's, where the band's own is calmer or not yet known), the robust
    // recursive estimate of Masreliez & Martin (1977), with the variance
    // divided by E[psi(Z)^2] = 0.7102 so a normal record reads at its true
    // size. Measured on seed 11 at year 13 (#572's engine), two industrial
    // bands holding 7% of the stock had remembered swings of 640 and 890
    // points a year before this weighing.
    // each band's memory has run for the changes IT has entered, not the
    // class's: a band that grew into a market later is corrected for its own
    // shorter fill (locFill)
    let vPool = 0, wPool = 0, vX = 0, wX = 0;
    for (let b = 0; b < rel.length; b++) {
      if (!(bk.stock[b] > 0)) continue;
      const fb = locFill(nb[b]);
      if (prev.v[b] > 0) { vPool += prev.v[b] / fb * bk.stock[b]; wPool += bk.stock[b]; }
      const db = d[b];
      if (typeof db === "number") { vX += (db - prev.g[b] / fb) ** 2 * bk.stock[b]; wX += bk.stock[b]; }
    }
    // the scale: the band's own record, the class's pooled record, or — before
    // either exists — the class's spread of annual changes this year
    vPool = wPool > 0 ? vPool / wPool : wX > 0 ? vX / wX : 0;
    for (let b = 0; b < rel.length; b++) {
      const db = d[b];
      if (typeof db !== "number") continue;
      const fb = locFill(nb[b]);
      const eb = db - (nb[b] > 0 ? prev.g[b] / fb : 0);
      const sc = Math.sqrt(Math.max(prev.v[b] / fb, vPool));
      const ec = sc > 0 ? clamp(eb, -HUBER_K * sc, HUBER_K * sc) : eb;
      prev.g[b] += a * ((nb[b] > 0 ? prev.g[b] / fb : 0) + ec - prev.g[b]);
      prev.v[b] += a * ((sc > 0 ? ec * ec / HUBER_PSI2 : ec * ec) - prev.v[b]);
      nb[b]++;
    }
    prev.na++;
  }
  // THE MONTH'S PRICE OF EACH BAND'S RISK, read by every buyer and the
  // appraiser alike (value.ts locRiskPremium): a fresh object each month
  const risk: NonNullable<Econ["locRisk"]> = {};
  for (const k of K) { const t = locRiskTable(e, k); if (t) risk[k] = t; }
  e.locRisk = risk;
}

function tickCapReadInner(s: GameState): void {
  const e = s.econ;
  const tape = s.capTape ?? [];
  const reads = (e.capRead ??= {});
  const fits = (e.capFit ??= {});
  for (const k of K) {
    const all = tape.filter((p) => p.k === k && p.m >= s.month - TAPE_MONTHS);
    const ix = capIndex(s, k);
    const beta = gridBeta(ix);
    fits[k] = [beta[0], beta[1], beta[2]];
    // a month passes: the market may have moved by as much as the record says it does
    const s2 = gridS2(ix, beta);
    ix.P += gridQ(ix, beta, s2, CAP_Q0) / 12;
    const idx = +Math.exp(ix.x).toFixed(3);
    let win = 0, sel: CapPrint[] = [];
    for (const w of [12, 24, 36]) {
      sel = all.filter((p) => p.m > s.month - w);
      if (sel.reduce((a, p) => a + p.w, 0) >= MIN_EVIDENCE) { win = w; break; }
    }
    if (!win && sel.length) win = 36;
    const prev = reads[k];
    if (!win) {
      if (Number.isFinite(idx) && idx > 0) e.capRate[k] = idx;
      reads[k] = { n: 0, win: 0, med: e.capRate[k], p25: e.capRate[k], p75: e.capRate[k], ageM: prev ? prev.ageM + 1 : 0, noBid: decay(prev?.noBid), trades: 0, why: prev?.why, adj: beta };
      continue;
    }
    const pts = sel.map((p) => ({ v: toRef(p, beta), w: p.w }));
    const raw = wMedian(pts);
    const med = idx;
    if (!Number.isFinite(med) || !(med > 0)) continue;
    const trades = sel.filter((p) => p.kind === "t");
    const rdNow = wMedian(sel.filter((p) => p.rd !== undefined).map((p) => ({ v: p.rd!, w: 1 })));
    const before = all.filter((p) => p.rd !== undefined && p.m <= s.month - win && p.m > s.month - win - 12);
    const rdThen = wMedian(before.map((p) => ({ v: p.rd!, w: 1 })));
    const ba = sel.filter((p) => p.ca !== undefined);
    const read: CapRead = {
      n: +sel.reduce((a, p) => a + p.w, 0).toFixed(1), win,
      med: +med.toFixed(3), p25: +wMedian(pts, 0.25).toFixed(3), p75: +wMedian(pts, 0.75).toFixed(3),
      ...(Number.isFinite(raw) ? { raw: +raw.toFixed(3) } : {}), se: +(med * Math.sqrt(ix.P)).toFixed(3), adj: beta,
      ageM: Math.round(wMedian(sel.map((p) => ({ v: s.month - p.m, w: 1 })))),
      // a closed round's gap is price against ask; an open one's is the best
      // bid against the ask (twice its midpoint's distance from the ask)
      ...(ba.length ? { bidAsk: +wMedian(ba.map((p) => ({ v: (p.kind === "b" ? 2 : 1) * (p.c - p.ca!), w: 1 }))).toFixed(2) } : {}),
      ...(Number.isFinite(rdNow) ? { debt: +rdNow.toFixed(2) } : {}),
      ...(Number.isFinite(rdNow) && Number.isFinite(rdThen) ? { dDebt: +(rdNow - rdThen).toFixed(2) } : {}),
      noBid: decay(prev?.noBid), trades: trades.length,
    };
    const moved = Math.abs(med - e.capRate[k]) >= 0.05 || !prev?.why || s.month % 12 === 0;
    e.capRate[k] = read.med;
    if (moved) {
      const tradeIds = trades.slice(-3).reverse().map((p) => p.why);
      const debtBit = read.dDebt !== undefined && Math.abs(read.dDebt) >= 0.05
        ? `, buyers' debt cost ${read.dDebt >= 0 ? "+" : ""}${read.dDebt.toFixed(1)}pp` : read.debt !== undefined ? `, buyers' debt ${read.debt.toFixed(1)}%` : "";
      const evidence = trades.length
        ? `${trades.length} ${CLASS_WORD[k]} trade${trades.length === 1 ? "" : "s"} in ${win} months`
        : `no ${CLASS_WORD[k]} trade in ${win} months; ${[
          sel.some((p) => p.kind === "b") ? `${sel.filter((p) => p.kind === "b").length} round(s) bid but not closed` : "",
          sel.some((p) => p.kind === "s") ? `${sel.filter((p) => p.kind === "s").length} broker indications` : "",
        ].filter(Boolean).join(", ")}`;
      read.why = why(s, {
        k: "market.cap", a: "trade", aid: k,
        n: { cap: read.med, n: read.n, win, trades: trades.length, ...(read.debt !== undefined ? { debt: read.debt } : {}), ...(read.bidAsk !== undefined ? { bidAsk: read.bidAsk } : {}) },
        t: `${CLASS_WORD[k]} cap ${read.med.toFixed(2)}%: ${evidence}, appraisers read ${read.med.toFixed(1)}%${read.raw !== undefined ? ` (the deals alone ${read.raw.toFixed(1)}%)` : ""}${debtBit}`
          + (read.bidAsk !== undefined ? `, bid-ask ${read.bidAsk.toFixed(1)}pp` : "")
          + (win > 12 ? " — a thin market, the evidence is old" : ""),
      }, [...tradeIds, whyNation(s)]);
    } else read.why = prev?.why;
    reads[k] = read;
  }
}
/** Rounds with no bid fade over about a year. */
const decay = (x?: number) => Math.round((x ?? 0) * 0.92 * 100) / 100;

// ---------------------------------------------------------------- the broker's survey

/**
 * WHAT THE STREET SAYS IT WOULD PAY, for a spread of a class's buildings: for
 * each, every firm that buys the class gives its own number, and the second
 * best — where a competitive sale clears — is read through the appraiser's
 * income as a cap rate. The cap-rate surveys brokers publish are exactly this
 * (CBRE, the RERC and PwC surveys: indications from active investors).
 */
function surveyClass(s: GameState, parcels: ParcelTable, k: BuiltClass, want: number): { c: number; x: [number, number, number]; bbl: string; lp: number }[] {
  const e = s.econ;
  const firms = livingRivals(s).filter((r) => !r.stressMs && r.failedM === undefined);
  if (!firms.length) return [];
  const recs: ParcelRecord[] = [];
  for (const bbl of Object.keys(parcels)) {
    const rec = resolveRec(parcels, s, bbl);
    if (rec && rec.class === k && rec.bldgArea > 0) recs.push(rec);
  }
  recs.sort((a, b) => a.demandScore - b.demandScore || (a.bbl < b.bbl ? -1 : 1));
  if (!recs.length) return [];
  const step = Math.max(1, Math.floor(recs.length / want));
  const out: { c: number; x: [number, number, number]; bbl: string; lp: number }[] = [];
  // the survey only prices: each firm's ticket is read once for it (rivals.ts
  // withTicketMemo), and the loan record summed once (rivalDebt.ts withLoanIndexHeld)
  withLoanIndexHeld(s, () => withRoomMemo(() => { for (let i = Math.floor(step / 2); i < recs.length; i += step) {
    const rec = recs[i];
    const cond = initialCondition(rec);
    const mark = assetValue(rec, e, cond);
    // BOTH SIDES READ THE SAME, STABILISED BUILDING (2026-11-29). The bidders
    // priced the undisclosed building on the class model's in-place income,
    // while the print divided their price by the appraisal (impliedCap ->
    // marketAppraisal = assetValue), which carried the street roll's
    // above-market adjustment (leaseAdj): every street lease's FACE against
    // an effective market rent discounted again by 0.95, with deep packages
    // (office face/effective ~25%). So the appraisal ran 13-21% over its own
    // stabilised leg on office, shops and sheds, the prints about a point
    // over what the bidders required, and the index followed: seed 12007 m1
    // medians office 9.59 / retail 8.07 / sheds 8.37 against the bids'
    // 8.31 / 7.51 / 7.65, and every disclosed-roll appraisal sat ~9% under
    // the street's second-best bid (leas/sb.mjs). Now the bidders price the
    // reference building stabilised (dealView `stabilised`) and the print is
    // their price read through that same income: (cap + tau) = stabPre / px,
    // impliedCap's own algebra with mv = stabPre / (cap + tau).
    const view = dealView(s, rec, rec.bbl, mark, cond, undefined, false, true);
    if (!view) continue;
    // WHAT THE FIRMS WOULD PAY (2026-11-16). This was capped at what each
    // could fund this month (`affordable`, the street's own bid limit),
    // because reading willingness alone had opened every class's cap under
    // the loan index (seed 7919, 2026-11-12). Since then the opening and its
    // firms rest where they will (#776-#790), and re-measured on willingness
    // alone no class in twelve towns opens under the loan index (office
    // 0.6-2.2 points over, flats 0.0-1.8). Capped, the survey read the
    // roster's bank balances: the opening's firms spent 75-80% of their cash
    // in two years buying from the street, and every class's cap rose
    // 1.2-2 points in three years while the loan rate fell, then fell back
    // over the decade. An investor survey reports what buyers would pay for
    // the class (PwC/RERC going-in rates), not whether this month's local
    // buyers hold the cash; a deal that cannot be funded still fails at the
    // table (bidRound keeps `affordable`).
    // ...and the firms it asks are the ones that would buy THIS building: its
    // mandate has a plan for it (plans.ts) and it is over the firm's minimum
    // ticket, the same two tests that put a firm in a sale's room (bidRound).
    // It asks what the building is worth let (INCOME_PLANS): a survey of cap
    // rates does not record what a builder would pay to knock it down.
    const shared = newRoom(rec.bbl);
    const maxes = firms.filter((r) => mark >= ticketOf(s, parcels, r)).map((r) => firmLimit(s, parcels, r, rec, view, { room: shared, income: true })?.max ?? 0)
      .filter((m) => m > 0).sort((a, b) => b - a);
    const px = maxes[1] ?? maxes[0];
    if (!px) continue;
    const c = surveyCap(s, rec, view, px);
    if (c !== null) out.push({ c, x: features(s, rec, cond, view.condIdx), bbl: rec.bbl, lp: +view.locPrem.toFixed(3) });
  } }));
  return out;
}

/**
 * THE SURVEY READ AT THE REFERENCE BUILDING (CAP_REF_X: mid location,
 * standard condition, market spec), the building a class's cap is quoted for.
 * Each kind of money now bids only what its mandate buys (step 4): core,
 * pension and REIT money bid for standard and good buildings, while a worn
 * one is priced by costlier money (family offices, value-add funds, local
 * operators) about two points higher. So the panel is two groups, and its
 * plain median flipped between them with the panel's share of worn
 * buildings: seed 7777 opened flats at 7.69% (main 6.44) and sheds at 5.76%
 * (main 6.66), flats schemes stopped clearing the spread test, and the
 * opening pipeline fell from 22 frames to 5. Each indication is restated to
 * the reference through the same within-year grid the monthly read fits
 * (gridBeta on these rows: what tickCapRead's first month would find), and
 * the level is their mean there (the grid's own least-squares intercept).
 * The grid's slopes seed capFit, so a building's condition and location
 * price from the first day rather than from the first month's tick [D].
 */
function surveyAtRef(pts: { c: number; x: [number, number, number]; lp: number }[]): { level: number; fit: [number, number, number]; atRef: number[] } | null {
  const rows = pts.map((p) => ({ z: zCap({ x: p.x, kind: "s", w: 0.5 }), y: Math.log(netCap(p)) })).filter((r) => Number.isFinite(r.y));
  if (!rows.length) return null;
  const ix = newIndex(7, 0, 0, 0, 1);
  for (const r of rows) gridAdd(ix, 0, r.z, r.y, 0.5);
  const beta = gridBeta(ix);
  const at = rows.map((r) => r.y - dot(beta, r.z));
  const level = at.reduce((a, v) => a + v, 0) / at.length;
  return { level, fit: [beta[0], beta[1], beta[2]], atRef: at.map(Math.exp) };
}

/**
 * THE OPENING, BEFORE ANYTHING HAS TRADED: the broker's survey of every class,
 * run at newGame once the street exists (sim.ts). The provisional rates it
 * replaces (CAP_BASE) are only the appraiser's guess for the opening books the
 * firms bring with them. Two passes, because the appraiser's income the
 * survey reads through depends on the rate it is reading.
 */
export function openingCapSurvey(s: GameState, parcels: ParcelTable): void {
  const e = s.econ;
  if (!livingRivals(s).length) return;
  const last: Partial<Record<BuiltClass, ReturnType<typeof surveyClass>>> = {};
  const fits = (e.capFit ??= {});
  for (let pass = 0; pass < 2; pass++) {
    for (const k of K) {
      const pts = (last[k] = surveyClass(s, parcels, k, 16));
      const ref = surveyAtRef(pts);
      if (!ref) continue;
      e.capRate[k] = +Math.exp(ref.level).toFixed(3);
      fits[k] = ref.fit;
    }
  }
  for (const k of K) if (!(e.capRate[k] > 0)) e.capRate[k] = CAP_BASE[k];
  // THE APPRAISERS START FROM THE SURVEY: its level at the reference building
  // is their read, the indications' spread about the grid their first idea of
  // how far one strays (the prior on a comp's scatter, and the read's own
  // uncertainty, s2 / n), and its indications the grid's first rows (a
  // broker's indication, half weight).
  const idx = (e.capIdx = {} as Partial<Record<BuiltClass, ApprIndex>>);
  for (const k of K) {
    const pts = last[k] ?? [];
    const lv = logVar(surveyAtRef(pts)?.atRef ?? pts.map(netCap));
    const ix = (idx[k] = newIndex(7, Math.log(e.capRate[k]), lv.v, lv.n, lv.n ? lv.v / (lv.n + 1) : CAP_Q0 * CAP_Q0));
    for (const p of pts) gridAdd(ix, yrOf(s.month), zCap({ x: p.x, kind: "s", w: 0.5 }), Math.log(netCap(p)), 0.5);
  }
  // (The opening land texture level: openingLandSurvey, run right after.)
  const reads = (e.capRead ??= {});
  for (const k of K) reads[k] = { n: 0, win: 0, med: e.capRate[k], p25: e.capRate[k], p75: e.capRate[k], ageM: 0, noBid: 0, trades: 0 };
}

/**
 * THE BROKERS' SURVEY, EVERY QUARTER, EVERY CLASS (sim.ts, monthly; each
 * class on its own month of the quarter): six indications, half weight each
 * — about one and a half trades' worth of evidence. The investor surveys the
 * appraisers read (PwC Real Estate Investor Survey, RERC, CBRE's cap rate
 * survey) are quarterly or half-yearly and cover every major class whether
 * or not it traded [S]. The prints are the bidders' own numbers; nothing
 * here is a formula for a cap.
 * WHY EVERY CLASS (2026-11-07): the survey ran only for a class with no
 * print in a year, so a class that traded read only its tape — the closed
 * trades cut off at the sellers' reserves (the high-bid tail) and the failed
 * rounds printed at the midpoint of bid and the seller's ask, which is the
 * read itself. Held at +1.85pp on the ten-year, the bidders' prices fell
 * 19-20% while the office read fell 0.4-0.6pp over three years (seeds
 * 11/22): backwards. With the survey every quarter the read moves +0.5-1.1pp,
 * about 0.3-0.6 of the ten-year's move (Chervachidze & Wheaton 2013).
 */
export function tickBrokerSurvey(s: GameState, parcels: ParcelTable): void {
  K.forEach((k, i) => {
    if ((s.month + i) % 3 !== 0) return;
    for (const p of surveyClass(s, parcels, k, 6)) {
      pushPrint(s, { m: s.month, k, bbl: p.bbl, kind: "s", c: p.c, x: p.x, w: 0.5, ...(p.lp !== 0 ? { lp: p.lp } : {}) });
    }
  });
}

// ---------------------------------------------------------------- big books (step 7b)

/**
 * A NEW FIRM DOES NOT BUY A BOOK (owner's rule: newcomers enter small, low on
 * the list, with cash and no buildings, and never arrive as the biggest). A
 * firm bids on a package once it has run a book of its own for three years —
 * long enough to have the investors, the desks and the staff a portfolio
 * closing needs. A shape parameter for "a track record".
 */
const PACKAGE_TRACK_M = 36;

export interface PackageBid {
  r: Rival;
  /** the firm's own number for the whole book, and its bid */
  max: number; bid: number;
}

/**
 * WHO CAN BUY A WHOLE BOOK, AND FOR WHAT (step 7b). Every firm with a track
 * record values the package building by building on its own underwriting
 * (the same numbers it bids on the tape) and shades for the room — and then
 * has to write the cheque itself: its account, its corporate line and the
 * desks' loan on the book (owner's decision: no fund raise, no joint venture
 * for now). When nobody can, there is no bid; that is the market.
 *
 * There is no size discount. A book trades back from the sum of its parts
 * only because the list of people who can write the cheque is short, and
 * shorter in a bad year, when the desks cut the advance.
 */
export function packageBids(s: GameState, parcels: ParcelTable, bbls: string[], sellerId?: string, _distress = false): PackageBid[] {
  const recs = bbls.map((b) => resolveRec(parcels, s, b)).filter((r): r is ParcelRecord => !!r);
  if (recs.length < 2) return [];
  const views = recs.map((rec) => rec.class === "land" || !(rec.bldgArea > 0)
    ? null : dealView(s, rec, rec.bbl, Math.max(1, assetValue(rec, s.econ, initialCondition(rec)))));
  const rooms = recs.map((rec) => newRoom(rec.bbl));
  const firms = livingRivals(s).filter((r) => r.id !== sellerId && !r.stressMs && r.failedM === undefined
    // the opening roster (born month 0) is the town's established trade, with
    // years of record before the game began: only a firm founded since waits
    // out its three years (it was every firm, so no book had a buyer until year four)
    && ((r.bornM ?? 0) <= 0 || s.month - r.bornM! >= PACKAGE_TRACK_M)
    && !bbls.some((b) => ownerOf(s, b) === r)
    // ONE TRANSACTION, EVERY BUILDING'S DILIGENCE: a team with room for the book (rivals.ts packageRoom)
    && packageRoom(s, r, recs.length));
  const n = firms.length;
  const out: PackageBid[] = [];
  for (const r of firms) {
    // its own number, deed by deed, and the desks' loan on each at its own leverage
    let max = 0, debtShare = 0, ok = true;
    for (let i = 0; i < recs.length; i++) {
      const v = views[i];
      // its own plan for each deed (plans.ts); a deed its mandate has no plan for sinks the package
      const m = v ? firmLimit(s, parcels, r, recs[i], v, { room: rooms[i] })?.max ?? 0 : landMaxPrice(s, parcels, r, recs[i], rooms[i]);
      if (!(m > 0)) { ok = false; break; }
      max += m;
      if (v) debtShare += Math.min(v.debtA, dealLtvCap(s, r)) * m;
    }
    if (!ok || !(max > 0)) continue;
    const bid = Math.round(shadedBid(max, n) / 1000) * 1000;
    const debt = bid * (debtShare / max);
    const reserve = reserveOf(s, parcels, r);
    const room = Math.max(0, lineRoom(s, r, r.aum ?? 0, r.markNoi ?? 0, r.markLand ?? 0));
    if (bid * (1 + BUY_CLOSING) - debt > r.cash - contractedEquity(s, parcels, r) + dealCallable(s, r) + room - reserve) continue;
    out.push({ r, max, bid });
  }
  return out.sort((a, b) => b.bid - a.bid);
}


// ---------------------------------------------------------------- land (FORMULA_LEDGER #24)

/**
 * WHAT A FIRM WOULD PAY FOR A LOT, ON ITS OWN BOOKS.
 *
 *   A BUILDER bids its own residual: the street's best scheme for the lot
 *   (landRead — highest and best use, the envelope, the queue it waits in),
 *   with the margin taken at THIS firm's number (plans.ts builderMargin) instead of the
 *   trade's. The scheme's own wait and carry are kept: they are facts about
 *   the lot, not the firm.
 *   A LAND BANKER, whether or not it also builds, bids the option: the residual at the
 *   rents a holder expects at the next peak, discounted for the wait
 *   (landRead's holder bid), or the builder's residual where that is higher.
 *
 * Nobody here bids the map's texture: that number is the appraiser's, and it
 * is what the prints test.
 */
export function landMaxPrice(s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord, room?: Room): number {
  if (!(rec.lotArea > 0)) return 0;
  // ITS OWN PLAN FOR THE LOT (plans.ts, competitor rebuild step 4): the scheme
  // the lot takes, built at the margin its own money needs (builderMargin) —
  // the residual on the day its turn comes, as the street's (the wait is
  // every bidder's cost: Titman 1985, Capozza & Helsley 1990) — or, for a
  // mandate that banks land, the option to wait for a builder, whichever is
  // worth more to it. A firm that does not build the lot's use and does not
  // bank land has no number. Read with the map, so a plan to build the lot
  // stands only if the firm can put up the scheme's equity after the price
  // (plans.ts fundablePlan, buildEquityOf): the rule its land round bids on.
  return firmLimit(s, parcels, r, rec, undefined, room ? { room } : undefined)?.max ?? 0;
}

// ---------------------------------------------------------------- the land banker's number

/**
 * THE YEARS A LAND BANKER LOOKS AHEAD. Land funds run seven-to-ten-year lives
 * with extensions (closed-end real estate vehicles; NCREIF / Preqin fund
 * terms); a lot that only pencils past fifteen years is not in any fund's
 * plan. The banker takes the best year inside that to sell to a builder.
 */
const BANK_HORIZONS = [0, 1, 2, 3, 5, 7, 10, 15];

/** What a land fund prices off: its rent view, its equity target, its leverage, its file. */
export interface BankerView {
  id: string; lean: number; eqPrem: number; ltvCap: number; fileSpread: number;
  /**
   * A FIRM PRICING THE WAIT ON ITS OWN NUMBERS (plans.ts land_bank): its rate
   * on the lot's own cash flows (decimal, nominal; no debt blended in — how it
   * finances the dirt does not change what the dirt is worth to it), its
   * year-one real rent growth for a class, and the latest it can sell, years
   * (a closed-end fund's remaining life; null = it can wait). Read in place
   * of eqPrem, ltvCap and lean.
   */
  own?: { rate: number; growth: (k: BuiltClass) => number; maxT: number | null };
}

export function bankerViewOf(s: GameState, r: Rival, rec: ParcelRecord): BankerView {
  const b = bidderOf(s, r, rec);
  return { id: r.id, lean: b.lean, eqPrem: b.eqPrem, ltvCap: b.ltvCap, fileSpread: b.fileSpread };
}

/** A fund being raised, before it has a sheet: the land banker's equity target, no lean, its leverage. */
export function entrantBankerView(): BankerView {
  return { id: "entrant", lean: 0, eqPrem: entrantPremiumPp(), ltvCap: 0.15, fileSpread: 0 };
}

/**
 * Three-point Gauss-Hermite nodes and weights for a standard normal (0, ±sqrt 3;
 * 2/3, 1/6, 1/6 — Abramowitz & Stegun Table 25.10, rescaled to N(0,1)) [M]:
 * exact to the fifth moment. Five points (exact to the ninth) cost 36
 * residuals a lot for each fund; the two outer nodes carry 2% of the weight
 * between them (perf, 2026-12-01: 22 residuals a lot).
 */
const GH_Z = [0, -1.7320508, 1.7320508];
const GH_W = [2 / 3, 1 / 6, 1 / 6];
/**
 * WHAT A CLASS'S REAL RENT DOES IN A YEAR, sd of the twelve-month log change,
 * off the town's own record once it has three years of it. Before that, the
 * national record: CBRE-EA / NCREIF real rent growth 1990-2019 runs about 6%
 * a year sd for office, 5% industrial, 4% retail, 3% apartments.
 */
const RENT_VOL_PRIOR: Record<BuiltClass, number> = { office: 0.06, industrial: 0.05, retail: 0.04, multifamily: 0.03 };
function rentVol(e: Econ, k: BuiltClass): number {
  const h = e.history ?? [];
  const real = (p: (typeof h)[number] | undefined) => p?.rent?.[k] && (p.cpi ?? 1) > 0 ? p.rent[k] / (p.cpi ?? 1) : NaN;
  const xs: number[] = [];
  for (let i = Math.max(12, h.length - 240); i < h.length; i++) {
    const a = real(h[i]), b = real(h[i - 12]);
    if (a > 0 && b > 0) xs.push(Math.log(a / b));
  }
  if (xs.length < 36) return RENT_VOL_PRIOR[k];
  const m = xs.reduce((a, x) => a + x, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length);
}

/**
 * THE BANKER'S MEMO IS KEYED ON THE LAND MARKET IT READ (2026-12-15). It was keyed on the econ object and the month,
 * so a value struck in the firms' turn was served for the rest of the month after the council's tax rate
 * (tickCityGov, econ.taxMult) and the comps (tickLandComps) moved in place: a later reader (tickDevelopments,
 * reviewTape's land rounds, tickLandSurvey) got a number a fresh read would not give, and Rust, which reads fresh,
 * could not match it. It now also keys on the land memo's generation (value.ts landMemoGen), cleared with it.
 */
let bankMemo: { e: Econ | null; m: number; g: number; scheme: Map<string, number>; val: Map<string, number>; vol: Map<BuiltClass, number> } = { e: null, m: -1, g: -1, scheme: new Map(), val: new Map(), vol: new Map() };

/**
 * WHAT A LOT IS WORTH TO SOMEBODY WHO WILL HOLD IT FOR A BUILDER.
 *
 * A land banker does not build. It buys dirt today and sells it to the builder
 * who will put a building on it — this year if one would pay more than it is
 * worth held, or in some later year when rents have grown into it. So its
 * number is the best, over the years it can wait, of:
 *
 *   the builder's residual in year T, at the rents the banker expects then
 *   (the street's own residual scheme for the lot, residualScheme, at today's
 *   costs and caps with rents grown by the banker's view), discounted at the
 *   banker's own cost of capital in real terms,
 *   less the property tax it pays on the lot while it waits.
 *
 * The rent view is the class's record as the street watched it (growthExp,
 * real), tilted by the firm's own lean on the last three years' rents, as in
 * valueTo, and decaying the way rent growth mean-reverts (GROWTH_DECAY): a
 * growth surprise is not carried for fifteen years. The cost of capital is the
 * firm's equity target over the bent index (entrantPremiumPp: a land fund is
 * private equity), with the land desk's half-advance at the firm's own
 * leverage. Nothing here reads the land level: when builders' prospects rise,
 * this number rises, and the dirt it buys prints it (tickLandRead).
 */
export function bankerHoldValue(s: GameState, r: Rival, rec: ParcelRecord, waitOnly = false): number {
  return holdValueFor(s, bankerViewOf(s, r, rec), rec, waitOnly);
}

/** `waitOnly`: the lot's worth to a holder who does NOT sell this year — what a builder's bid has to beat for a banker to let it go. */
export function holdValueFor(s: GameState, bv: BankerView, rec: ParcelRecord, waitOnly = false): number {
  if (!(rec.lotArea > 0)) return 0;
  const e = s.econ;
  const g = landMemoGen(e);
  if (bankMemo.e !== e || bankMemo.m !== s.month || bankMemo.g !== g) bankMemo = { e, m: s.month, g, scheme: new Map(), val: new Map(), vol: new Map() };
  // KEYED ON THE RENT MULTIPLE ITSELF (2026-12-12): it was keyed on the
  // multiple to three decimals, so a firm whose belief put a node within half
  // a thousandth of another's was handed the other's scheme, by which asked
  // first. Found by the Rust port's replay (RUST_PORT_PLAN.md).
  const schemeAt = (mult: number): { psf: number; use?: BuiltClass } => {
    const sk = `${rec.bbl}|${mult}`;
    const c = bankMemo.scheme.get(sk);
    if (c !== undefined) return { psf: c };
    const sc = residualSchemeLive(rec, e, mult);
    const psf = sc?.psf ?? 0;
    bankMemo.scheme.set(sk, psf);
    return { psf, use: sc?.use as BuiltClass | undefined };
  };
  // the lot's natural use: today's best scheme, or the use closest to covering its cost
  const now = residualSchemeLive(rec, e, 1);
  let use: BuiltClass | undefined = now?.psf && now.psf > 0 ? now.use as BuiltClass : undefined;
  if (!use && now?.all?.length) use = [...now.all].sort((a, b) => b.psf - a.psf)[0].use;
  const k: BuiltClass = use && (K as string[]).includes(use) ? use : "multifamily";
  let belief = e.growthExp?.[k] ?? 0;
  if (bv.own) belief = bv.own.growth(k);
  else if (bv.lean !== 0) {
    const sig = beliefSignals(s, { id: bv.id })[k]; // the fund's own belief (beliefs.ts), not the town's true trend
    belief += bv.lean > 0 ? bv.lean * sig.g : -bv.lean * (1 / (1 + sig.dev) - 1) * GAP_CLOSE_YR;
  }
  belief = clamp(belief, -0.06, 0.06);
  // its cost of capital, real: the equity target and the land desk's loan at its leverage
  const i = e.indexRate ?? 5;
  const rE = (bentIndex(i) + bv.eqPrem) / 100;
  let k$: number;
  if (bv.own) k$ = bv.own.rate;
  else {
    const land = streetRefiProceeds(s, 1_000_000, 0, 0.95);
    const w = Math.min(bv.ltvCap, land.principal / 1_000_000);
    const rd = (land.ratePct + bv.fileSpread) / 100;
    k$ = w * rd + (1 - w) * rE;
  }
  const infl = e.nat?.inflExp ?? 0.02;
  const kr = Math.max(0.01, (1 + k$) / (1 + infl) - 1);
  // THE VALUE IS KEYED ON WHAT IT READS (2026-12-12): the lot, the belief, the
  // rate and the horizon. It was keyed on the banker's id and file, so a firm
  // that priced the same lot as a buyer and then as an owner part-way through
  // its fund's life (plans.ts land_bank's `maxT`) was handed the first answer.
  // Found by the Rust port's replay.
  const maxT = bv.own?.maxT ?? null;
  const vk = `${rec.bbl}|${waitOnly ? 1 : 0}|${belief}|${kr}|${maxT}`;
  const hit = bankMemo.val.get(vk);
  if (hit !== undefined) return hit;
  const taxYr = taxRate(e) * landValue(rec, e);
  // AND WHAT IT EARNS WHILE IT WAITS: the car park on it (value.ts
  // interimUsePsfYr), the option's dividend — the holder collects it every
  // year until it sells to the builder, and for ever if it never does.
  const dividendYr = interimUsePsfYr(rec, e) * rec.lotArea;
  // RENTS ARE UNCERTAIN, AND THAT IS WHAT DIRT NOBODY CAN BUILD ON IS WORTH.
  // A lot that pencils only if rents rise a third is worth something even to a
  // holder who expects them flat, because it is sold to the builder only in
  // the years they did rise (Titman 1985; Capozza & Helsley 1990; Quigg 1993
  // measured the option premium on Seattle land at ~6% of its value). The
  // rent level in year T is lognormal about the banker's expectation, its
  // spread the class's own year-on-year real rent volatility (rentVol),
  // about the holder's drift. Expected residual by five-point Gauss-Hermite
  // quadrature.
  //
  // THE RENT LEVEL REVERTS; IT DOES NOT WANDER (2026-11-08). The spread was
  // sd(T) = sigma sqrt(T) / (1 - rho): the year-on-year volatility applied as
  // a growth innovation, so the level had a unit root and its spread grew
  // without bound — sd 1.04 at fifteen years for flats (vol 0.08-0.10), the
  // top node twenty times today's rent, carrying about half of a fringe lot's
  // value. Real rents do not do that: a rent away from what it costs to build
  // and let closes about a quarter of the gap a year (Wheaton & Torto 1988;
  // GAP_CLOSE_YR, the same speed every buyer and builder here reads), and a
  // century of real values has no trend to wander on (Wheaton, Baranski &
  // Templeton 2009, Manhattan 1899-1999; Eichholtz 1997, the Herengracht).
  // So the deviation of log real rent from the holder's expected path is
  // AR(1) with phi = 1 - GAP_CLOSE_YR a year. Its year-on-year change has
  // variance 2 sigma_x^2 (1 - phi), which is the measured vol^2, so
  // sigma_x^2 = vol^2 / (2 (1 - phi)) and the spread at T years is
  // sd(T) = sigma_x sqrt(1 - phi^(2T)): for flats at 0.10, 0.09 at one year
  // and 0.14 at fifteen.
  let vol = bankMemo.vol.get(k);
  if (vol === undefined) { vol = rentVol(e, k); bankMemo.vol.set(k, vol); }
  const phi = 1 - GAP_CLOSE_YR;
  const sigX = vol / Math.sqrt(2 * (1 - phi));
  // the lot kept as a car park for good: what it earns, less its tax, for ever
  let best = (dividendYr - taxYr) / kr;
  for (const T of BANK_HORIZONS) {
    if (waitOnly && T === 0) continue;
    if (maxT !== null && T > maxT) break;
    const G = T === 0 ? 0 : belief * (1 - Math.exp(-GROWTH_DECAY * T)) / GROWTH_DECAY;
    const sd = sigX * Math.sqrt(1 - Math.pow(phi, 2 * T));
    let ev = 0;
    for (let q = 0; q < GH_Z.length; q++) {
      if (T === 0 && q > 0) break;
      const psf = schemeAt(Math.exp(G - 0.5 * sd * sd + sd * GH_Z[q])).psf;
      if (psf > 0) ev += (T === 0 ? 1 : GH_W[q]) * psf;
    }
    if (!(ev > 0)) continue;
    const carry = T === 0 ? 0 : (taxYr - dividendYr) * (1 - Math.pow(1 + kr, -T)) / kr;
    const v = ev * rec.lotArea / Math.pow(1 + kr, T) - carry;
    if (v > best) best = v;
  }
  best = Math.max(0, Math.round(best));
  bankMemo.val.set(vk, best);
  return best;
}

/**
 * A land bid round: builders and land bankers, each on its own number, shaded
 * by the room — or, short of that, what it can fund if that clears the
 * seller's floor; never its bank balance (bidRound, owner 2026-11-27).
 */
export function landBidRound(s: GameState, parcels: ParcelTable, rec: ParcelRecord, li: Pick<Listing, "bbl" | "ask" | "distress" | "reserve" | "reason" | "receiverFor" | "loanBasis"> & { floor?: number; tape?: boolean }): { bids: Bid[]; n: number } {
  const seller = ownerOf(s, rec.bbl);
  const room: Rival[] = [];
  let inHand: Map<string, number> | undefined;
  const bids: Bid[] = [];
  let n = 0;
  // The room and the bids read the loan record and write none: one walk of it
  // serves every firm's line (rivalDebt.ts withLoanIndex), as in bidRound
  // (perf, 2026-12-11: each firm's line walked the whole record again).
  const looks = !!li.tape && tapeLooks.on;
  const read: Rival[] = [];
  withLoanIndex(s, () => withRoomMemo(() => {
  for (const r of livingRivals(s)) {
    if (r === seller || r.stressMs || r.failedM !== undefined || exiting(r)) continue;
    if (looks && !tapeLook(s, parcels, r, li, true)) continue;
    // a firm whose mandate never buys dirt (a pension, a core fund, a
    // syndicator) is not in a land room; a builder or a land fund is, and its
    // number is its own plan for the lot (plans.ts: build now, or bank it)
    if (mindOf(s, r).box.land === "never") continue;
    if (dealRoom(s, r, rec.bbl, (inHand ??= inHandCounts(s, rec.bbl))) <= 0) continue;
    room.push(r);
  }
  n = room.length;
  const floor = li.floor ?? purseFloor(li);
  // a lot is bought with equity and the land desk's half-advance (debt.ts "land")
  const land = streetRefiProceeds(s, li.ask, 0, 0.95);
  const a = li.ask > 0 ? land.principal / li.ask : 0;
  const shared = newRoom(rec.bbl);
  for (const r of room) {
    // a mandate that neither builds the lot nor banks it has no number (plans.ts boxAdmits)
    if (!boxAdmits(s, parcels, r, rec)) continue;
    if (looks) { if (!tapeLook(s, parcels, r, li)) continue; read.push(r); }
    // landMaxPrice's number, read with the map so a lot it means to build must
    // leave it the scheme's equity (plans.ts fundablePlan, buildEquityOf)
    const lim = rec.lotArea > 0 ? firmLimit(s, parcels, r, rec, undefined, { room: shared }) : null;
    const max = lim?.max ?? 0;
    if (!(max > 0)) continue;
    const reserve = reserveOf(s, parcels, r);
    const room$ = Math.max(0, roomOf(s, r));
    const avail = r.cash - contractedEquity(s, parcels, r, rec.bbl) + room$ - reserve - buildEquityOf(s, r, lim!.plan.inputs.build ?? 0);
    if (!(avail > 0)) continue;
    const want = overFloor(shadedBid(max, n), max, floor), aff = avail / Math.max(0.05, 1 + BUY_CLOSING - a);
    const bid = Math.round((aff >= want ? want : aff >= floor ? aff : 0) / 1000) * 1000;
    if (!(bid > 0)) continue;
    bids.push({ r, max, bid, uw: { V: max, r: 0, rE: 0, rd: land.ratePct / 100, w: a, g: 0 }, afford: aff });
  }
  }));
  if (read.length) { const bid = new Set(bids.map((b) => b.r)); for (const r of read) if (!bid.has(r)) noteTapePass(r, li); }
  bids.sort((x, y) => y.bid - x.bid);
  return { bids, n };
}

/*
 * Which lots a price is evidence about the land level on: every lot, whoever
 * buys it and whatever priced it (2026-11-21).
 *
 * It used to be only the lots the texture FLOOR priced, because a builder's
 * purchase of a lot its residual priced sat above the floor by construction
 * and ratcheted the level (measured, six seeds: 2-15x on five). The floor is
 * gone (value.ts readLand, #853): no lot is priced off this level any more
 * except through the opening seed, which ages out, so a print cannot feed
 * back into the price it is read against, and leaving the builders' prints
 * out left the index reading only the broker survey and unclosed rounds while
 * the comps desk (comps.ts) read every sale. One tape now: the same prints,
 * at the same weights (comps.ts landEvidenceWeight).
 */

/** A lot's columns: location against mid-town, lot size against the standard lot (plottage), and what kind of evidence it is. */
function landX(rec: ParcelRecord): [number, number] {
  return [+clamp(demandLinear(rec.demandScore) / 100, 0, 1).toFixed(4), +Math.log(Math.max(1, rec.lotArea) / LAND_REF_LOT).toFixed(4)];
}
/**
 * WHICH EVIDENCE IS THE REFERENCE: THE BROKER'S PANEL, NOT THE LOTS THAT SOLD.
 *
 * A texture-priced lot sells only when a bid clears its owner's ask, and the
 * ask is the appraisal itself, times the owner's belief and a 15% per-lot
 * misread (value.ts ownerAskPsf). So a sale is drawn from the top of the bids
 * (a lot whose room happens to pay over the book), and an unclosed round
 * prints halfway to an ask that sits on the book. Neither can print far below
 * the level being read; both can print far above it. The grid used to take
 * the sale as its reference and restate the broker's indications UP to it,
 * by a gap fitted on the few years that had both, so the selection set the
 * level for every lot in town. Measured (seed 550991, 25 years, on #568's
 * engine): seventeen sales of texture-priced lots, every one at or above the
 * level of its day (L 1.1, 1.3 ... 7.4, 13.4); the level ratcheted 1.07 ->
 * 7.96 in twenty years, and the grid restated each survey by e^0.77 (x2.2)
 * while that year's survey alone read a median of 0.6-1.8.
 *
 * Market value is the most probable price of a lot EXPOSED to the market:
 * any lot, not the ones whose owners guessed low (USPAP's definition; on the
 * sample selection of transaction-based indices, Fisher, Gatzlaff, Geltner &
 * Haurin 2003, Real Estate Economics 31). The broker's survey is exactly
 * that: what the room would bid on a panel of lots chosen by location, not
 * by who sold. So the survey is the reference (its kind carries no column),
 * and a sale or an unclosed round carries the premium the grid measures for
 * it against the panel in the same years.
 */
function zLand(p: { x?: [number, number]; kind: "t" | "b" | "s" }): number[] {
  const x = p.x ?? [0.5, 0];
  return [x[0] - 0.5, x[1], p.kind === "b" ? 1 : 0, p.kind === "t" ? 1 : 0];
}

/**
 * THE LAND INDEX: the same appraisers' index as a class's cap (above), on
 * the texture level each lot's price implies. The texture already adjusts for
 * the map's location; the grid prices what it leaves — location the texture
 * did not capture, and plottage (a big lot sells for less a foot: Colwell &
 * Sirmans 1978, Haughwout, Orr & Bedoll 2008 for New York) — and the kind of
 * evidence. A level read off five lots swung x3 a year (PROOF.md #6).
 */
function landIndex(s: GameState): ApprIndex {
  const e = s.econ;
  // (a grid kept before the survey became the reference has its fourth column
  // on the other kind of evidence: it starts again at the level it had reached)
  if (!e.landIx || e.landIx.ref !== "s") {
    const lv = logVar((s.landTape ?? []).map((p) => p.L));
    e.landIx = { ...newIndex(4, Math.log(Math.max(1e-9, e.landIdx)), lv.v, lv.n, LAND_Q0 * LAND_Q0), ref: "s" };
  }
  return e.landIx;
}

/**
 * HOW FAR ONE LAND PRINT STRAYS, READ OFF TODAY'S EVIDENCE (2026-11-18). The
 * grid's scatter (gridS2) is pooled over every year the index has kept — up
 * to forty — and a town's dirt does not scatter the same way at forty as at
 * four: on seed 31337 the survey's 24 indications sat within x1.5 of each
 * other in the first decade (sd of log 0.25-0.5) and ranged x1,000 by year
 * 25 (sd 1.2-2.2) as a few lots ripened for towers and most did not. Read
 * through the early years' scatter, each of a late year's two-a-month
 * indications was taken for a precise reading, the year-to-year noise in
 * their means was taken for the market moving (gridQ), and the level chased
 * them: 4.81 -> 2.94 -> 1.85 -> 0.95 in five years, a hundred months in fifty
 * years moving it more than 10%. An appraiser judges a comp against the comps
 * in front of it: the scatter is the tape's own — the window the read itself
 * uses (TAPE_MONTHS), restated through the grid — as a robust scale (the
 * median absolute deviation x 1.4826, the normal's consistency factor: a
 * statistical constant), so the lots that ripened do not set it by
 * themselves. Per unit of weight, as gridS2 states it. With less than an
 * appraiser's worth of evidence on the tape (MIN_EVIDENCE) the grid's stands.
 */
function landS2(s: GameState, ix: ApprIndex, beta: number[]): number {
  const pooled = gridS2(ix, beta);
  const tape = (s.landTape ?? []).filter((p) => p.m > s.month - TAPE_MONTHS);
  if (tape.reduce((a, p) => a + p.w, 0) < MIN_EVIDENCE) return pooled;
  const r = tape.map((p) => ({ v: Math.log(p.L) - dot(beta, zLand(p)), w: p.w }));
  const mid = wMedian(r);
  const mad = wMedian(r.map((q) => ({ v: Math.abs(q.v - mid), w: q.w })));
  const wTyp = wMedian(tape.map((p) => ({ v: p.w, w: 1 })));
  const s2 = (1.4826 * mad) ** 2 * wTyp;
  return Number.isFinite(s2) && s2 > 0 ? s2 : pooled;
}

/** The scatter the land index weighs a print by now (log variance per unit weight: landS2), for the UI and the tests. */
export function landPrintScatter(s: GameState): number {
  const ix = landIndex(s);
  return landS2(s, ix, gridBeta(ix));
}

function pushLandPrint(s: GameState, p: { m: number; L: number; w: number; kind: "t" | "b" | "s"; x?: [number, number] }) {
  const t = (s.landTape ??= []);
  t.push(p);
  const ix = landIndex(s);
  const z = zLand(p), y = Math.log(p.L);
  const beta = gridBeta(ix);
  apprSee(ix, y - dot(beta, z), p.w, landS2(s, ix, beta));
  gridAdd(ix, yrOf(p.m), z, y, p.w);
  const cut = s.month - TAPE_MONTHS;
  let i = 0;
  while (i < t.length && (t[i].m < cut || t.length - i > TAPE_MAX)) i++;
  if (i > 0) s.landTape = t.slice(i);
}

/**
 * THE LEVEL A PRICE IMPLIES: what the lot fetched per unit of the map's
 * texture (the sales-comparison floor, `landRead().texture`, at the level of
 * the day), times that level. The texture adjusts for location the way an
 * appraiser adjusts a comparable; what is left is what dirt in this town
 * sells for. Each print is a level in its own right — the floor is
 * proportional to the level, so the print does not depend on the level it was
 * struck at. (Which lots count: every lot, see above.)
 */
function impliedLandLevel(s: GameState, rec: ParcelRecord, price: number): number | null {
  if (!(price > 0) || !(rec.lotArea > 0)) return null;
  const mark = landRead(rec, s.econ).texture * rec.lotArea;
  if (!(mark > 0)) return null;
  const L = s.econ.landIdx * price / mark;
  return Number.isFinite(L) && L > 0 ? L : null;
}

/**
 * A lot closed (comps.ts recordComp). `w` is its weight as evidence, by the
 * comps desk's own rule (comps.ts landEvidenceWeight): 0 for a distress sale,
 * less than 1 for a deed never exposed to the market, 1 for a marketed sale —
 * so the index and the comps desk read one tape at one set of weights.
 *
 * Two exclusions this used to make on its own are gone with the split: an
 * off-market deed was dropped outright (when only land bankers printed, at
 * half weight they took the level down 87% in 25 years), and so was a seller
 * against a deadline (a fund's exit, an estate: lots at 1-13% of appraisal
 * to a thin builder residual took the level 1.22 -> 0.04 in three years,
 * seed 1). Both measurements were made while this level set the floor under
 * every lot; it now sets nothing but the opening seed (value.ts readLand), so
 * the comps desk's rule, which already counts them, is the one rule.
 */
export function printLandTrade(s: GameState, rec: ParcelRecord, price: number, _buyer: string, w: number): void {
  if (!(w > 0)) return;
  const L = impliedLandLevel(s, rec, price);
  if (L !== null) pushLandPrint(s, { m: s.month, L, w, kind: "t", x: landX(rec) });
}

/** A land round that did not close: the best bid and the ask met halfway, at half weight — read only when sales are thin. */
export function noteLandRoundFailed(s: GameState, rec: ParcelRecord, li: Listing, round: { bids: Bid[] }): void {
  const top = round.bids[0];
  if (!top || li.distress || (li.reason && li.reason !== "voluntary")) return;
  const L = impliedLandLevel(s, rec, (top.bid + li.ask) / 2);
  if (L !== null) pushLandPrint(s, { m: s.month, L, w: 0.5, kind: "b", x: landX(rec) });
}

/**
 * THE TEXTURE LEVEL, READ OFF THE LAND TAPE, monthly (market.ts) — the same
 * rules as a cap rate: a year of prints, two or three when thin, stale when
 * there are none. It used to be set: rent against construction cost to the
 * 1.15, times the cycle, a vacancy discount and a bidders' term, closed 4% a
 * month (FORMULA_LEDGER #24, Removed).
 */
export function tickLandRead(s: GameState): void {
  const e = s.econ;
  // WHAT EVERY ARM'S-LENGTH BUYER PAID for texture-priced dirt, builders and
  // land bankers alike. The level is the land index (landIndex):
  // closed sales at full weight (USPAP: the sales comparison), a round that
  // did not close and a broker's indication at half, each restated through
  // the grid's own measure of how such evidence sits against a sale. The
  // window below says how thin that evidence is; its median (sales alone
  // where they make the evidence, as before) is published beside the read.
  const tape = (s.landTape ?? []).filter((p) => p.m >= s.month - TAPE_MONTHS && p.m < s.month + 1);
  let win = 0, sel: typeof tape = [];
  const evidence = (xs: typeof tape) => xs.reduce((a, p) => a + p.w, 0) >= MIN_EVIDENCE;
  for (const w of [12, 24, 36]) {
    const inW = tape.filter((p) => p.m > s.month - w);
    const sales = inW.filter((p) => p.kind === "t");
    if (evidence(sales)) { sel = sales; win = w; break; }
    if (evidence(inW)) { sel = inW; win = w; break; }
  }
  // A LEVEL IS NOT READ OFF ONE OR TWO LOTS: with less than MIN_EVIDENCE in
  // three years the read stands where it was (a stale appraisal says so).
  // a month passes for the land index too (the appraisers' read: landIndex)
  const ix = landIndex(s);
  const beta = gridBeta(ix);
  ix.P += gridQ(ix, beta, landS2(s, ix, beta), LAND_Q0) / 12;
  const prev = e.landReadOut;
  if (!win) {
    if (Number.isFinite(ix.x)) e.landIdx = Math.exp(ix.x);
    e.landReadOut = { n: 0, win: 0, ageM: (prev?.ageM ?? 0) + 1, why: prev?.why };
    return;
  }
  const raw = wMedian(sel.map((p) => ({ v: p.L * Math.exp(-dot(beta, zLand(p))), w: p.w })));
  const med = Math.exp(ix.x);
  if (!(med > 0) || !Number.isFinite(med)) return;
  const moved = Math.abs(Math.log(med / Math.max(1e-9, e.landIdx))) >= 0.02 || s.month % 12 === 0;
  e.landIdx = med;
  const trades = sel.filter((p) => p.kind === "t").length;
  const bids = sel.filter((p) => p.kind === "b").length, surveyed = sel.filter((p) => p.kind === "s").length;
  const out = { n: +sel.reduce((a, p) => a + p.w, 0).toFixed(1), win, ageM: Math.round(wMedian(sel.map((p) => ({ v: s.month - p.m, w: 1 })))), why: prev?.why, ...(Number.isFinite(raw) ? { raw: +raw.toFixed(4) } : {}) };
  if (moved) {
    out.why = why(s, {
      k: "market.land", a: "trade", aid: "land",
      n: { level: +med.toFixed(4), n: out.n, win, trades, bids, surveyed },
      t: `land: ${trades} lot sale${trades === 1 ? "" : "s"} in ${win} months`
        + `${bids ? `, ${bids} unclosed bid${bids === 1 ? "" : "s"} at half weight` : ""}`
        + `${surveyed ? `, ${surveyed} broker's indication${surveyed === 1 ? "" : "s"} of what land funds and builders would pay` : ""}`
        + ` — appraisers read dirt at ${med.toFixed(2)}x the map's opening texture`
        + (Number.isFinite(raw) ? ` (the window's median ${raw.toFixed(2)}x)` : ""),
    }, [whyNation(s)]);
  }
  e.landReadOut = out;
}

/**
 * THE BROKER'S LAND SURVEY, once a year (it began as the rule a cap rate
 * with no print gets, tickBrokerSurvey): a panel of vacant lots across the
 * town's range of locations, each priced at
 * what the room would pay — the best of the land funds' and builders' own
 * numbers (landMaxPrice), shaded for the room exactly as a land round bids —
 * at half weight. Without it a land level nobody tests stands at the appraiser's
 * opening number for decades: the lots it prices are the ones nobody can
 * build on, their owners list only when somebody would pay their
 * reservation, and the only other sales are forced. The prints are the
 * bidders' own numbers; nothing here is a formula for land.
 *
 * The sample is every vacant town lot, not only the texture-priced ones, and
 * that was measured: surveyed on texture-priced lots alone, each lower level
 * moved the better lots out of the texture set (their builders' residuals now
 * cleared the lower floor), the lots left were worse, and the next survey
 * read lower again — 1.31 to 0.06 in nine years (seed 3). A fixed sample has
 * no such selection: the funds' and builders' numbers do not read the level.
 *
 * EVERY YEAR, AND ON ENOUGH LOTS TO BE A PANEL. It used to run only when
 * nothing else had printed for a year, on six lots. The survey is now the
 * reference the grid reads every other kind of evidence against (zLand), so
 * it has to be there in the years the sales are, or the sale's premium over
 * it cannot be measured; and six lots do not make a level: one lot's
 * indication strays from the grid by about 0.75 in log (measured, seed
 * 550991, year 25: s2 0.56), so six read the year to +/-0.31 and the level
 * swung x3-10 at five-year steps (PROOF.md #2). LAND_SURVEY_LOTS is set
 * from that scatter: 24 lots read a year to about +/-0.15, inside the 0.20 a
 * year commercial land prices actually move (LAND_Q0). A shape parameter
 * placed on the measured scatter, not on any outcome.
 */
const LAND_SURVEY_LOTS = 24;
export function tickLandSurvey(s: GameState, parcels: ParcelTable): void {
  // A PANEL READ ROUND THE YEAR, NOT IN ONE DAY (2026-11-17). The whole panel
  // used to be surveyed in one month, and the appraisers took a year's
  // evidence in one step: over fifty years in four towns the land level stood
  // exactly still in 72-82% of months, and 25-37 of each town's 30-44 moves of
  // more than 10% came in the month after the survey — every lot in town
  // repriced at once, by as much as x0.46 or x2.17. The cap rates' brokers
  // report round the year (tickBrokerSurvey, each class on its own month).
  // Now the same 24-lot panel is read two lots a month, each at the same half
  // weight: the same evidence a year, arriving as it would.
  const slice = s.month % 12;
  const got = landSurveyPrints(s, parcels, slice);
  if (!got) return;
  // ...and the censoring rule over the panel's last twelve months, as it was
  // over the one-day panel: unbid lots rank below every bid, so a stretch in
  // which fewer than half the lots drew a bid prints nothing (Kaplan & Meier).
  const e = s.econ;
  const tally = (e.landSurveyTally ?? []).filter((t) => t[0] > s.month - 12);
  tally.push([s.month, got.tried, got.prints.length]);
  e.landSurveyTally = tally;
  const tried = tally.reduce((a, t) => a + t[1], 0), drew = tally.reduce((a, t) => a + t[2], 0);
  if (2 * drew < tried) return;
  for (const p of got.prints) pushLandPrint(s, { m: s.month, L: p.L, w: 0.5, kind: "s", x: p.x });
}

/**
 * THE OPENING, BEFORE ANY DIRT HAS TRADED: the same survey, run at newGame
 * once the street exists (sim.ts), as the cap rates already are
 * (openingCapSurvey). The land level used to open at a formula — the opening
 * office rent over the construction cost, to the 1.15 — and the first
 * survey, six months in, then pulled it to what the street's builders and
 * land funds would actually bid: the town's land fell by about half in two
 * years in both towns measured (seed 99: $537M -> $254M; seed 20261: $453M ->
 * $274M) with nothing about the dirt changed, and every building marked at
 * its land fell with it. The survey's level is what every later read is
 * referenced to (zLand); now the opening is too. Where fewer than half the
 * sampled lots draw a bid the survey is not a level (as each year), and the
 * provisional opening stands.
 */
export function openingLandSurvey(s: GameState, parcels: ParcelTable): void {
  const e = s.econ;
  const panel = landSurveyPrints(s, parcels);
  if (!panel || 2 * panel.prints.length < panel.tried || !panel.prints.length) return;
  const got = panel.prints;
  const med = wMedian(got.map((p) => ({ v: p.L, w: 1 })));
  if (!(med > 0) || !Number.isFinite(med)) return;
  e.landIdx = med;
  const lv = logVar(got.map((p) => p.L));
  const ix = { ...newIndex(4, Math.log(med), lv.v, lv.n, lv.n ? lv.v / (lv.n + 1) : LAND_Q0 * LAND_Q0), ref: "s" as const };
  e.landIx = ix;
  // The indications are the grid's first rows and the tape's first prints, as
  // the cap survey's are (openingCapSurvey) — not fed through the appraiser's
  // update as well: the read already IS their median. (Each is a level in its
  // own right: L does not depend on the level it was struck at —
  // impliedLandLevel — so the provisional opening drops out.)
  const t = (s.landTape ??= []);
  for (const p of got) {
    const print = { m: s.month, L: p.L, w: 0.5, kind: "s" as const, x: p.x };
    t.push(print);
    gridAdd(ix, yrOf(s.month), zLand(print), Math.log(p.L), 0.5);
  }
}

/** The survey's indications on the panel (or, with `slice`, the panel's lots for that month of the year), and how many lots were tried. */
function landSurveyPrints(s: GameState, parcels: ParcelTable, slice?: number): { prints: { L: number; x: ReturnType<typeof landX> }[]; tried: number } | null {
  // A SURVEY ASKS WHAT DIRT IS WORTH, NOT WHO CAN BUY IT THIS MONTH
  // (2026-11-18). A firm under stress was left out, and a town runs three to
  // six land funds: when two were stressed at once the street's second-best
  // number on most lots fell to a builder's residual — nothing, on dirt
  // nobody builds on — and the panel's median moved -81% one year and +250%
  // the next on the same lots (seed 31337, years 24-25), the land level with
  // it. A broker's panel asks principals for an opinion of value; a fund that
  // cannot close this quarter still knows what the lot is worth, and says so.
  // Only a firm that has failed is off the panel. (Who can actually bid —
  // the land round, landBidRound — still leaves the stressed firm out.)
  const firms = livingRivals(s).filter((r) => r.failedM === undefined && (buildsByMandate(s, r) || landBanker(s, r)));
  // NO LAND FUND IN TOWN, AND THE SURVEY STILL ASKS WHAT PATIENT MONEY WOULD
  // PAY (step 2b). The opening seats the building lessors Census counts and
  // no land fund (rivals.ts initRivals); its builders bid only where a scheme
  // pencils now, so on the dirt in between nobody had a number and the
  // opening survey printed nothing (0 of 24 lots, seeds 99 and 20261): the
  // land level opened at the formula, 2.2-2.3 against the street's 0.7-1.0.
  // An appraiser values land held for later building at what its typical
  // buyer, a patient holder, would pay for the wait; with no land fund on the
  // street that is the fund a sponsor would raise to buy it, priced on the
  // view maybeLandFund already raises on (entrantBankerView, holdValueFor).
  // Once a land fund is here, it answers for itself.
  const entrant = firms.some((r) => landBanker(s, r) && !buildsByMandate(s, r)) ? null : entrantBankerView();
  if (!firms.length && !entrant) return null;
  const recs: ParcelRecord[] = [];
  for (const bbl of Object.keys(parcels)) {
    const rec = resolveRec(parcels, s, bbl);
    if (rec && (rec.class === "land" || !(rec.bldgArea > 0)) && rec.lotArea > 0) recs.push(rec);
  }
  if (!recs.length) return null;
  recs.sort((a, b) => a.demandScore - b.demandScore || (a.bbl < b.bbl ? -1 : 1));
  const want = LAND_SURVEY_LOTS;
  const step = Math.max(1, Math.floor(recs.length / want));
  // A LOT NOBODY BIDS ON IS A PRICE BELOW EVERY BID, NOT A LOT LEFT OUT
  // (2026-11-07). The survey skipped it, so when the street's land banker was
  // stressed or gone (one firm in sixty; 21 of 37 years on seed 11) the year
  // printed only the 1-7 lots with a positive builder residual — a sample
  // censored from below, reading +0.3 to +1.75 log over the years the banker
  // bid on all 24 — and the town's land level jumped up in those years and
  // back when a banker returned (landIdx Δlog sd 0.31, corr −0.30 with
  // property). With the unbid lots ranked below the lowest bid, the sample's
  // centre is identified only while at least half the lots drew one (a median
  // under left-censoring: Kaplan & Meier 1958); a year with fewer prints
  // nothing, and the land read goes stale as it does on a thin tape.
  const prints: { L: number; x: ReturnType<typeof landX> }[] = [];
  let tried = 0;
  for (let i = Math.floor(step / 2), j = 0; i < recs.length && j < want; i += step, j++) {
    if (slice !== undefined && j % 12 !== slice) continue;
    const rec = recs[i];
    tried++;
    const shared = newRoom(rec.bbl);
    const asked = firms.map((r) => landMaxPrice(s, parcels, r, rec, shared));
    if (entrant) asked.push(holdValueFor(s, entrant, rec));
    const maxes = asked.filter((m) => m > 0).sort((a, b) => b - a);
    if (!maxes.length) continue;
    // WHAT THE LOT WOULD CLEAR AT: the second-best number, as the cap survey
    // reads its room (capSurvey, `maxes[1] ?? maxes[0]`) — in an open round the
    // best bidder pays what it takes to beat the runner-up (Vickrey 1961), not
    // its own maximum. This printed the top of 40-60 firms' maxima shaded by
    // 0.1/N, the extreme order statistic of the whole street, as the price of
    // land (REAL_ECONOMY_PLAN 2.7; SHOCK_TESTS_PLAN run 2: land bids ~1.7x the
    // residual). Two surveys of the same street, two rules: one answer now.
    const px = maxes[1] ?? maxes[0];
    // per unit of the map's texture, whoever's number it is (a fixed sample,
    // not the lots the level itself makes texture-priced: see below)
    const mark = landRead(rec, s.econ).texture * rec.lotArea;
    const L = mark > 0 ? s.econ.landIdx * px / mark : NaN;
    if (Number.isFinite(L) && L > 0) prints.push({ L, x: landX(rec) });
  }
  return { prints, tried };
}

/** For the UI: the read's line, numbers first. */
export function capReadLine(e: Econ, k: BuiltClass): string | null {
  const r = e.capRead?.[k];
  if (!r) return null;
  if (!r.win) return `${CLASS_WORD[k]} cap ${e.capRate[k].toFixed(2)}%: no ${CLASS_WORD[k]} sale or bid in three years — the read is stale`;
  return `${CLASS_WORD[k]} cap ${r.med.toFixed(2)}%: ${r.trades} trade${r.trades === 1 ? "" : "s"} in ${r.win} months (${r.p25.toFixed(1)}-${r.p75.toFixed(1)}%)`
    + (r.debt !== undefined ? `, buyers' debt ${r.debt.toFixed(1)}%` : "")
    + (r.bidAsk !== undefined ? `, bid-ask ${r.bidAsk.toFixed(1)}pp` : "");
}
