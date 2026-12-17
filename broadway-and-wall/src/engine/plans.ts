// THE PLAN LIBRARY — HOW A FIRM VALUES A BUILDING (COMPETITORS_DATA_MODEL.md
// §4; step 3 of COMPETITORS_REBUILD_PLAN.md §14).
//
// A buyer does not price a building, it prices what it would DO with it: hold
// it for the income, let the empty floors and sell, put a facade on it and
// re-let at the better grade, turn the offices into flats, knock it down and
// build, move its own company in, or sit on the dirt until a builder wants it.
// Each plan is a cash-flow model the engine already knows how to write — the
// leases' own roll, the market's months to let, the capital plan, the tax, the
// desk's loan, the residual scheme on the lot — run on THIS firm's numbers:
//
//   its required return, on its own basis    (mind: unlevered, levered IRR, or its cost of space)
//   its leverage                              (mind: target LTV, the desk's coupon at that size, its file)
//   its horizon                               (mind: a closed-end fund sells by its end; a pension never does)
//   its growth and exit-cap view              (beliefs.ts: what it has seen; mind: optimism and how it extrapolates)
//   its edge                                  (mind: its own crews, its leasing team)
//
// A firm's number for a building is its best allowed plan's value: the most it
// could pay, after its closing costs and the loan's points, and still earn its
// target. Different firms, different best plans, different numbers, for reasons
// the player can read on the bid ("lease up and sell in 2029 at 6.4%").
//
// Every price a firm puts on a deed comes from here (step 4): its bids in a
// sealed round and on land, its walk-away when the player counters, what its
// own building is worth to it when it weighs a sale, the broker's surveys of
// what the street would pay, and the margin it needs to build. One answer.
// It draws nothing and writes nothing.
import { forecastLambda } from "./forecastRecord";
import { lookbackAdj } from "./dealReview";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { BuiltClass, Condition, GameState, Rival, DevUse } from "./types";
import { START_YEAR, memoCheck } from "./types";
import { mindOf, planWord, capitalRow, type FirmMind, type PlanKind, type TargetBasis } from "./firmMind";
import { dealView, CAP_REF_X, rdAt, bentIndex, BUY_CLOSING, LOAN_POINTS, GROWTH_DECAY, holdValueFor, streetPermRatePct, schemeUpkeep, equityRoom, type DealView, type Underwriting, type Upkeep } from "./propmarket";
import {
  landReadAsIf,
  resolveRec,
  type ResidualScheme,
  capRateFor,
  condCeiling, partNew,
  condGrade,
  landRead,
  noiYr,
  rentableSf,
  stabilisedOccupancy,
  REVAL_YEARS,
  SOFT_COST,
  CONTINGENCY,
  GAP_CLOSE_YR,
  marketAppraisal,
  assetValue,
  initialCondition,
  demandLinear,
  locRiskPremium,
  landValue,
  streetCondition,
  initialCondIdx, condIdxForGrade,
  taxRate,
  taxBorneShare,
  disclosureFor,
  type Disclosure,
  contractRiskPrice, contractPremiumAt,
} from "./value";
import { underwrittenGrowthPct } from "./market";
import { leaseUpMonthsOf, landCarryFactor, constructionRatePct } from "./proforma";
import { PROGRAMS, programCost, demolitionCost, planReuseAt, MARKET_QUOTE, expectedHolderPrice, openConstructionDesks } from "./dev";
import { TI_ASK, ownerDisclosure } from "./leasing";
import { beliefOf, capReversionLn, shopOf, SURVEY_LAG_M } from "./beliefs";
import { brokerIdFor } from "./broker";
import { spreadAdj, streetSaleCost, dealLtvCap, ownerOf, sponsorShareOf, assetGrade, deedCondIdx } from "./rivals";
import type { ProductKey } from "./products";

// ------------------------------------------------------------------ types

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
  owner?: boolean; room?: Room;
  /**
   * AN OWNER'S CLOCK ON THE DEED (step 6.06, D4): the months it has already
   * held it (firmMind.ts deedHeldM) and the month its own fund's term ends
   * (deedEndM; undefined for evergreen money). A plan that sells then sells
   * at the end of what is LEFT of the hold, not a fresh one. A bid passes
   * neither: a buyer starts its hold the day it buys, on its current fund.
   */
  heldM?: number; endM?: number;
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
export const INCOME_PLANS: ReadonlySet<PlanKind> = new Set<PlanKind>(["hold", "lease_up_hold", "lease_up_sell"]);

/**
 * WHAT EVERY FIRM PRICING ONE DEED READS THE SAME (perf): the street's
 * permanent coupon at a kind's usual leverage (assetRate) and the lot's best
 * scheme (schemeOnSite). A caller pricing one deed for a room of firms, with
 * nothing in the state moving between them, makes one (newRoom) and passes
 * it on every firm's call; each firm reads the numbers it would have read
 * alone, once for the room instead of once a firm.
 */
export interface Room { bbl: string; perm: Map<number, number>; scheme?: { sc: ReturnType<typeof landRead>["scheme"] } }
export const newRoom = (bbl: string): Room => ({ bbl, perm: new Map() });
const closingOf = (o?: PlanOpts) => (o?.owner ? 0 : BUY_CLOSING);
const pointsOf = (o?: PlanOpts) => (o?.owner ? 0 : LOAN_POINTS);

// ------------------------------------------------------- the firm's numbers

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
export const FORECAST_SD_G = 0.01;
export const FORECAST_SD_CAP = 0.005;
/** A firm that keeps a building underwrites ten years of explicit flows and a terminal value (the industry's standard DCF horizon) [S: PwC / RERC survey practice]. */
const KEEP_YEARS = 10;

interface Rates { r: number; rE: number; rd: number; a: number; debtCap: number; target: number }

/** Re-levering an asset's return (Modigliani & Miller 1958, proposition II): the equity's return at a share `a` of the capital borrowed at `rd`. */
const relever = (rA: number, rd: number, a: number) => rA + (rA - rd) * a / (1 - a);

/**
 * THE FIRM'S RETURN ON A BUILDING'S OWN CASH FLOWS, decimal. An unlevered
 * target (a pension, a core fund, a REIT, a family office) and an occupier's
 * cost of space already are one. A levered target (a fund, a syndicator, a
 * builder) is a return on equity at its kind's usual leverage (the row's
 * mid-range): with the street's permanent coupon at that leverage and the
 * firm's own file, it de-levers to the asset's return (Modigliani & Miller
 * 1958, proposition II). One rate for the firm, whatever the building, and it
 * does not jump when a deal can carry no loan.
 */
function assetRate(s: GameState, r: Rival, m: FirmMind, room?: Room): number {
  return assetRateOf(s, m.capital, m.basis, m.premiumPp, () => spreadAdj(s, r), room);
}
/** The firm's own rate (assetRate) on its own mind: the off-market desk's napkin (offmarket.ts, step 6.14). */
export function firmAssetRate(s: GameState, r: Rival): number {
  return assetRate(s, r, mindOf(s, r));
}
/**
 * The same law for any owner with a kind of money (firmMind.ts CAPITAL): a
 * private holder reads it too (holderFloor.ts), with no file of its own at
 * the desk (`spreadPp` 0). `spreadPp` is asked only for a levered target.
 */
export function assetRateOf(s: GameState, capital: FirmMind["capital"], basis: TargetBasis, premiumPp: number, spreadPp: () => number, room?: Room): number {
  const target = (bentIndex(s.econ.indexRate ?? 5) + premiumPp) / 100;
  if (basis !== "levered_irr") return target;
  const row = capitalRow(capital);
  const lRow = (row.ltv[0] + row.ltv[1]) / 2;
  if (!(lRow > 0 && lRow < 1)) return target;
  let perm = room?.perm.get(lRow);
  if (perm === undefined) { perm = streetPermRatePct(s, lRow); room?.perm.set(lRow, perm); }
  const rdRow = (perm + spreadPp()) / 100;
  return (1 - lRow) * target + lRow * rdRow;
}

/**
 * THE FIRM'S DISCOUNT RATE AND DEBT ON THIS BUILDING. Every firm values the
 * building's own cash flows at its asset rate (assetRate); how it finances
 * them does not change what they are worth to it. A firm whose target is a
 * return on equity also prices the deal levered: the desk's loan at its own
 * leverage (no more than the desk writes), its equity's return re-levered
 * from the asset rate at the leverage it really carries (solve). A loan at or
 * above what the asset earns lowers value (negative leverage); a firm does
 * not take one.
 */
function ratesOf(s: GameState, r: Rival, m: FirmMind, v: Pick<DealView, "debtA" | "debtCap" | "rd" | "rdCurve"> | null, room?: Room): Rates {
  const rA = assetRate(s, r, m, room);
  const none: Rates = { r: rA, rE: rA, rd: rA, a: 0, debtCap: 0, target: rA };
  if (m.basis !== "levered_irr" || !v || !(v.debtA > 0)) return none;
  const a = Math.min(v.debtA, m.ltvTarget);
  const rd = (rdAt(v, a) + spreadAdj(s, r)) / 100;
  if (!(a > 0 && a < 1) || !(rd < rA)) return none;
  const rE = relever(rA, rd, a);
  return { r: rA, rE, rd, a, debtCap: v.debtCap, target: rE };
}

/**
 * THE FIRM'S OWN TILT on the class's growth, before its optimism and the
 * range guard: how far its read of its own evidence moves it off the street's
 * `cls`. Today's belief is cls + tilt, an equal-weight blend of the street's
 * view and the firm's raw own view cls + 2·tilt (step 9 §4.1 scores both).
 */
export function ownTilt(m: FirmMind, own: { g: number; dev: number }, cls: number): number {
  const x = m.outlook.extrapolation;
  if (x > 0) return x * (own.g - cls);
  if (x < 0) return -x * (1 / (1 + own.dev) - 1) * GAP_CLOSE_YR;
  return 0;
}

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
export function growthBelief(s: GameState, r: Rival, m: FirmMind, k: BuiltClass, locG: number): number {
  const e = s.econ;
  const cls = e.growthExp?.[k] ?? 0;
  let b = cls + locG;
  // its own tilt, weighted by how its own reads have scored against the
  // street's (forecastRecord.ts forecastLambda, step 9.05; 1 is the old
  // equal-weight blend)
  if (m.outlook.extrapolation !== 0) b += forecastLambda(r, k) * ownTilt(m, beliefOf(s, r, k), cls);
  b += m.outlook.optimism * FORECAST_SD_G;
  // the beliefs' own range (beliefs.ts G_RANGE), a bound on what a read can say
  b = Math.max(-0.06, Math.min(0.06, b));
  const siteH = e.siteHurdle?.[k];
  if (b > 0 && siteH !== undefined && siteH > 0) b = Math.min(b, GROWTH_DECAY * Math.max(0, -Math.log(siteH)));
  return b;
}

// ------------------------------------------------------------ the cash flows

interface Stream {
  /** in-place and stabilised NOI before property tax, $/yr */
  noiPre: number; stabPre: number;
  /** the empty space's share of the shortfall, $/yr, and the years this firm takes to let it */
  vac: number; letY: number;
  /** the roll's gap and how it closes: lease terms (weights, years) or the market's pace */
  leases: { w: number; yrs: number }[] | null; flatGap: number; flatK: number;
  /** re-letting capital, $/yr */
  leaseCap: number;
  /** what the owner is billed on value (property tax, the capital plan), and the risk premia a buyer adds (product, location), shares of value a year */
  bills: number; prem: number;
  /** the owner-borne property tax alone, a share of value a year (a buyer's cap is quoted net of it) */
  tau: number;
  /** the building's stabilised value as the assessor reads it today, $, and the years until the roll is next revalued: from then the bills are on it, not on the price */
  vs: number; tR: number;
  /** up-front spend, $ */
  upfront: number;
  /** the sitting roll's free rent still to run, $ once: cash the contract income counts and the buyer never collects (value.ts remainingAbatement) */
  abate: number;
  /** growth: inflation and the real belief in year one */
  gBase: number; b0: number;
  /**
   * the roll's leases against an ordinary roll (value.ts contractPremiumAt):
   * the class, the price of the market risk a lease does not carry, the
   * leases and the ordinary roll's rent; null where no roll is read or the
   * plan does not keep it (an occupier moving in)
   */
  cp: { k: BuiltClass; p: number; leases: { w: number; yrs: number }[]; ordRent: number } | null;
}

function streamOf(s: GameState, rec: ParcelRecord, v: DealView, gBase: number, b0: number, letY: number, q: number, over?: { stabPre?: number; upfront?: number; vac?: number }, leaseRent = 1,
  /** its look-backs' correction to the income it reads (dealReview.ts lookbackAdj; 1 = none) */
  inc = 1): Stream {
  const stab0 = over?.stabPre ?? v.stabPre;
  const stabPre = stab0 * inc;
  const gF = v.roll?.flatGap ?? 0;
  // the empty space lets at the rent this firm's own lettings have signed
  // against the market's (edge.leaseRent, its leasing record; step 9.07)
  const vacRaw = v.vacGap !== undefined && v.toLetY !== undefined ? Math.min(v.vacGap, Math.max(0, v.stabPre - v.noiPre + gF)) : 0;
  const vac0 = leaseRent * vacRaw;
  const vac = over?.vac ?? vac0;
  // THE COMMISSION TO LET THE EMPTY SPACE (2026-12-14), paid once as it lets
  // (propmarket.ts dealView `fill`, value.ts letGapCommission): in proportion
  // to the rent this plan lets it at — its own record's (leaseRent), or the
  // repositioned building's — and only where the plan lets it over time.
  const fill = letY > 0 && vac > 0 && vacRaw > 0 ? (v.fill ?? 0) * vac / vacRaw : 0;
  const capNow = capRateFor(rec, s.econ, condGrade(q), q) / 100 + v.prod / 100;
  const per = 12 * REVAL_YEARS;
  return {
    noiPre: v.noiPre * inc, stabPre,
    vac: vac * inc, letY,
    leases: v.roll?.leases?.length ? v.roll.leases : null, flatGap: gF * inc, flatK: v.roll?.flatK ?? GAP_CLOSE_YR,
    leaseCap: v.leaseCap + v.cx, bills: v.tau, prem: v.prod / 100 + v.locPrem / 100, tau: v.tau,
    vs: stab0 / Math.max(0.01, capNow + v.tau), tR: (Math.ceil((s.month + 1) / per) * per - s.month) / 12,
    upfront: (over?.upfront ?? v.catchUp) + fill,
    // every plan on this stream keeps the sitting roll, so it funds the free
    // rent that roll has still to give (dealView's abate), beside its works
    abate: v.abate ?? 0,
    gBase, b0,
    // the leases kept: holding the roll as it stands, or repositioning around it
    cp: v.roll && (!over || over.stabPre !== undefined)
      ? { k: v.k, p: contractRiskPrice(s.econ, v.k), leases: v.roll.leases, ordRent: v.ordRent ?? 0 } : null,
  };
}
/** What the leases in place are worth over an ordinary roll at `r` (value.ts contractPremiumAt), $: 0 with none read. */
function signedOf(st: Stream, r: number): number {
  return st.cp ? contractPremiumAt(st.cp.k, st.cp.p, st.cp.leases, st.cp.ordRent, r) : 0;
}

/** Year t's NOI before property tax (t = 1 .. years), and the growth index G_t (1 in year one). */
function noiPath(st: Stream, years: number): { noi: number[]; G: number[] } {
  const noi: number[] = [0], G: number[] = [0];
  let g = 1;
  // the gap the roll carries (in place against stabilised, the empty space set aside)
  const gC = st.noiPre - st.stabPre + st.vac - st.flatGap;
  const wSum = st.leases ? st.leases.reduce((a, l) => a + l.w, 0) : 0;
  for (let t = 1; t <= years; t++) {
    if (t > 1) g *= 1 + st.gBase + st.b0 * Math.exp(-GROWTH_DECAY * (t - 2));
    const fLet = Math.max(0, Math.min(1, st.letY - (t - 1)));
    const fLease = st.leases && wSum > 0
      ? st.leases.reduce((a, l) => a + l.w * Math.max(0, Math.min(1, l.yrs - (t - 1))), 0) / wSum
      : Math.pow(1 - GAP_CLOSE_YR, t - 1);
    const fFlat = Math.pow(1 - st.flatK, t - 1);
    noi.push(g * (st.stabPre - st.vac * fLet + gC * fLease + st.flatGap * fFlat));
    G.push(g);
  }
  return { noi, G };
}

/**
 * How many years the roll's gaps run past year N: the longest lease, the
 * lease-up, and the flats' and the market's turn until under 1% of the gap is
 * left. The terminal prices the stabilised income as a perpetuity and these
 * years of gap as what they are.
 */
function gapYears(st: Stream, N: number): number {
  const turn = (k: number) => (k > 0 && k < 1 ? Math.log(0.01) / Math.log(1 - k) : 0);
  let H = Math.max(st.letY, st.leases ? Math.max(0, ...st.leases.map((l) => l.yrs)) : turn(GAP_CLOSE_YR), st.flatGap !== 0 ? turn(st.flatK) : 0) - N;
  H = Math.ceil(Math.max(0, H));
  return Math.min(H, 60);
}

/**
 * THE PRICE THAT EARNS ITS TARGET. Equity in at the close is the price plus
 * closing plus the loan's points, less the loan; out come the years' income
 * less re-letting capital and the owner's bills (tax and the capital plan, on
 * the price until the roll is revalued, then on the building's stabilised
 * value as the assessor reads it — value.ts REVAL_YEARS) and the buyer's risk
 * premia, less interest; at the end the building's value less the loan. Solved
 * for the price that makes that worth exactly zero at the equity's rate
 * (interest-only paper, the balloon at the end):
 *
 *   P (1 + c + B) = A + L (1 - k - pts),   L = min(a P, debtCap)
 *
 * with A the income and terminal value, B the price-linked costs and k the
 * loan's own flows, each discounted at the equity's rate. The equity's rate is
 * the asset rate re-levered at the leverage the deal really carries — the loan
 * over everything the equity and the loan pay in — which is less than the
 * firm's target when the desk caps the loan or the plan spends up front, so
 * it is solved to a fixed point.
 *
 * THE TERMINAL prices the stabilised income at year N+1 as a perpetuity (a
 * buyer at the cap it is believed to sell at; a keeper at its own Gordon,
 * propmarket valueTo's law) and the roll's remaining gaps — an above- or
 * below-market lease, space not yet let — for the years they really run.
 */
function solve(st: Stream, R: Rates, years: number, terminal: { sell: true; cap: number; cost: number; px?: number } | { sell: false }, o?: PlanOpts): { P: number; tv: number } {
  const H = gapYears(st, years);
  const { noi, G } = noiPath(st, years + 1 + H);
  const gLong = st.gBase + st.b0 * Math.exp(-GROWTH_DECAY * years);
  const gapPV = (rate: number) => {
    let x = 0;
    for (let j = 1; j <= H + 1; j++) x += (noi[years + j] - st.stabPre * G[years + j]) / Math.pow(1 + rate, j);
    return x;
  };
  let tv: number;
  if (terminal.sell && terminal.px !== undefined) {
    // a sale it cannot put off fetches what a forced seller does (PlanOpts.exitPx), net of selling
    tv = Math.max(0, terminal.px) * (1 - terminal.cost);
  } else if (terminal.sell) {
    // a buyer then prices the stabilised income at the cap it believes, before property tax (propmarket surveyCap)
    tv = (st.stabPre * G[years + 1] / Math.max(0.01, terminal.cap + st.tau) + gapPV(Math.max(0.01, terminal.cap + gLong))) * (1 - terminal.cost);
  } else {
    // it keeps it: what the building is worth to IT then, its own Gordon (propmarket valueTo's law)
    tv = (st.stabPre - st.leaseCap) * G[years + 1] / Math.max(0.01, R.r - gLong + st.bills + st.prem) + gapPV(Math.max(0.01, R.r));
  }
  const c = closingOf(o), pts = pointsOf(o);
  // A SIGNED LEASE IS WORTH MORE THAN THE MARKET'S RENT (value.ts
  // contractPremiumValue), at the asset's own rate: a value today, as a
  // credit beside the up-front spend
  const signed = signedOf(st, R.r);
  const sums = (rDisc: number) => {
    let A = -st.upfront - st.abate + signed, B = 0, k = 0;
    for (let t = 1; t <= years; t++) {
      const d = Math.pow(1 + rDisc, -t);
      A += (noi[t] - st.leaseCap * G[t]) * d;
      // the bills on the price until the roll is revalued (period t ends at year t), then on the stabilised value
      if (t - 1 < st.tR) B += st.bills * G[t] * d;
      else A -= st.bills * st.vs * G[t] * d;
      B += st.prem * G[t] * d;
      k += R.rd * d;
    }
    const dN = Math.pow(1 + rDisc, -years);
    return { A: A + tv * dN, B, k: k + dN };
  };
  const unlev = () => { const u = sums(R.r); return u.A / (1 + c + u.B); };
  if (!(R.a > 0)) return { P: unlev(), tv };
  let a = R.a, P = 0;
  for (let it = 0; it < 8; it++) {
    const { A, B, k } = sums(relever(R.r, R.rd, a));
    const lev = 1 - k - pts;
    if (!(lev > 0)) return { P: unlev(), tv };
    P = A / (1 + c + B - R.a * lev);
    let L = R.a * P;
    if (L > R.debtCap) { L = R.debtCap; P = (A + L * lev) / (1 + c + B); }
    const aEff = Math.max(0, Math.min(R.a, L / Math.max(1, P * (1 + c) + st.upfront + st.abate + pts * L)));
    if (Math.abs(aEff - a) < 1e-4) break;
    a = aEff;
  }
  return { P, tv };
}

// ------------------------------------------------ the comps it has seen
//
// FIRMS VALUE FOR THEMSELVES (owner, 2026-12-04: "firms should not give a
// rat's ass about the game's appraisal system"). A firm's cap read is the
// street's published grid as its own survey and broker read it (beliefs.ts),
// updated by the closed sales it has actually seen: the trades its own house
// shop brokered (beliefs.ts shopOf / broker.ts brokerIdFor: a shop knows the
// income on its own deals) and the ones it was a party to. Each print is the
// cap its price implies (propmarket.ts impliedCap), taken back to the class's
// reference building on the published hedonic grid (econ.capFit; the location
// premium the print carried, `lp`, taken out) — the appraiser's adjustment
// grid, run by the firm on its own comps — then weighted by how recent it is
// and by its own evidence weight (a distress or never-marketed print counts
// half, propmarket.ts printTrade). The two reads are pooled in inverse
// proportion to their variances (Bates & Granger 1969, as forecastRecord.ts
// pools growth views): the published read at the spread of informed
// valuations (FORECAST_SD_CAP, sourced above), the comps at their own scatter
// over how many effective prints there are. A firm with a busy shop and a
// long record reads the market off its own deals; a newcomer reads the survey.

/** Months a comparable sale is read for [S: Fannie Mae Selling Guide B4-1.3-08, closed comparables within the last twelve months; value.ts marketAdj reads the same window]. */
export const COMP_WINDOW_M = 12;
/** Months for a print's weight to halve: the survey's own lag (beliefs.ts SURVEY_LAG_M), the months over which a read is taken to go stale [D]. */
const compHalfM = (): number => SURVEY_LAG_M;

interface CompsCap { n: number; mean: number; varMean: number }
/** The memo's entry and what it was read from: the tape and the comps sheet by identity and length (a print pushed
 *  grows the array; the tape's trim replaces it), and the class's grid row by identity (replaced, never edited). */
interface CompsMemo { tape: readonly unknown[]; len: number; last: unknown; comps: readonly unknown[] | undefined; compsLen: number; compsLast: unknown; fit: unknown; out: CompsCap | null }
const compsMemo = new WeakMap<object, Map<string, CompsMemo>>();

/** The hedonic grid's adjustment for features x, off the class's reference building (value.ts capRateFor's own law). */
function gridAdj(b: readonly [number, number, number] | undefined, x: readonly [number, number, number]): number {
  if (!b) return 0;
  return b[0] * (x[0] - CAP_REF_X[0]) + b[1] * (x[1] - CAP_REF_X[1]) + b[2] * (x[2] - CAP_REF_X[2]);
}

/**
 * THE CLASS'S REFERENCE CAP ON THE COMPS THIS PARTY HAS SEEN, % — its mean,
 * the effective number of prints and the variance of the mean; null with
 * fewer than two effective prints. Once per party, class and month (memo on
 * the state object and the tape's length).
 */
export function compsCapRead(s: GameState, who: Pick<Rival, "id"> & { name?: string }, k: BuiltClass): CompsCap | null {
  const tape = s.capTape ?? [];
  let memo = compsMemo.get(s);
  if (!memo) { memo = new Map(); compsMemo.set(s, memo); }
  // STALE KEY FIXED (TS_RETIRE_PLAN.md, 2026-12-17): the key was the tape's length and last BBL, and a full tape
  // (TAPE_MAX) trimmed from the front keeps both while its prints change, so a firm read comps that had aged out
  // (seed 22, month 37). Engine-rs reads afresh every call; this now answers the same.
  const key = `${who.id}|${who.name ?? ""}|${k}|${s.month}`;
  const comps = s.comps, fit = s.econ.capFit?.[k];
  const hit = memo.get(key);
  if (hit && !memoCheck.on && hit.tape === tape && hit.len === tape.length && hit.last === tape[tape.length - 1]
    && hit.comps === comps && hit.compsLen === (comps?.length ?? 0) && hit.compsLast === comps?.[comps.length - 1] && hit.fit === fit) return hit.out;
  const shop = shopOf(s, who.id);
  // its own trades: the comps sheet names the parties
  const mine = new Set<string>();
  if (who.name) for (const c of s.comps ?? []) if (c.m >= s.month - COMP_WINDOW_M && (c.buyer === who.name || c.seller === who.name)) mine.add(`${c.bbl}|${c.m}`);
  const b = s.econ.capFit?.[k];
  let W = 0, W2 = 0, S = 0, SS = 0;
  for (let i = tape.length - 1; i >= 0; i--) {
    const p = tape[i];
    if (s.month - p.m > COMP_WINDOW_M) break;
    if (p.k !== k || p.kind !== "t" || !(p.c > 0)) continue;
    if (brokerIdFor(s, p.bbl) !== shop && !mine.has(`${p.bbl}|${p.m}`)) continue;
    const base = (p.c - (p.lp ?? 0)) * Math.exp(-gridAdj(b, p.x));
    if (!(base > 0)) continue;
    const w = p.w * Math.pow(0.5, (s.month - p.m) / compHalfM());
    W += w; W2 += w * w; S += w * base; SS += w * base * base;
  }
  let out: CompsCap | null = null;
  const n = W2 > 0 ? (W * W) / W2 : 0;
  if (n >= 2) {
    const mean = S / W;
    const v = Math.max(0, SS / W - mean * mean) * n / Math.max(1, n - 1);
    out = { n, mean, varMean: v / n };
  }
  memo.set(key, { tape, len: tape.length, last: tape[tape.length - 1], comps, compsLen: comps?.length ?? 0, compsLast: comps?.[comps.length - 1], fit, out });
  return out;
}

/**
 * THIS PARTY'S CAP FOR THIS BUILDING AT GRADE q, decimal (on the income before
 * property tax, as the broker's survey reads it). The published read moved by
 * its own read of the class (its survey and broker, beliefs.ts) pooled with
 * the comps it has seen, at the building's own place on the grid. No product
 * premium and no optimism: those are the bidder's (exitCapOf).
 */
export function ownCapRead(s: GameState, who: Pick<Rival, "id"> & { name?: string }, rec: ParcelRecord, k: BuiltClass, q: number): number {
  const street = beliefOf(s, null, k).cap;
  const own = beliefOf(s, who, k).cap;
  const ratio = street > 0 && own > 0 ? own / street : 1;
  const prior = capRateFor(rec, s.econ, condGrade(q), q) * ratio;
  const cc = compsCapRead(s, who, k);
  if (!cc) return prior / 100;
  const x: [number, number, number] = [
    Math.max(0, Math.min(1, demandLinear(rec.demandScore) / 100)), Math.max(0, Math.min(1, q)), Math.max(0, Math.min(1, rec.buildSpec ?? 0.5)),
  ];
  const lp = locRiskPremium(s.econ, rec, k, q).prem;
  const comps = Math.max(2, Math.min(20, cc.mean * Math.exp(gridAdj(s.econ.capFit?.[k], x)) + lp));
  // the published read's variance: the spread of informed valuations of one building, in cap points (FORECAST_SD_CAP)
  const vP = Math.pow(100 * FORECAST_SD_CAP, 2);
  const vC = Math.max(1e-6, cc.varMean);
  return ((prior / vP + comps / vC) / (1 / vP + 1 / vC)) / 100;
}

/**
 * THE CAP A BUYER WILL PAY WHEN THIS FIRM SELLS, as it believes it, decimal
 * (on the income before property tax, as the broker's survey reads it): its
 * own cap read for the building (ownCapRead: the street's grid as its survey
 * and broker read it, pooled with the comps it has seen) with the product's
 * own buyer pool (proforma's exit, dealView's `prod`), at the condition the
 * building can still reach by then: the capital plan holds the line, but a
 * building's ceiling falls with its age (value.ts condCeiling). That is the
 * residual cap's spread over the going-in that surveys report, 40-50 bp (PwC
 * 4Q2017: 43 bp; Situs RERC 1Q2024; Nathanson 2026), here from the
 * building's own age, not a constant.
 */
function exitCapOf(s: GameState, r: Rival, m: FirmMind, rec: ParcelRecord, v: DealView, q: number, years: number): number {
  const qExit = Math.min(q, condCeiling(rec, s.month + Math.round(12 * years)));
  // ...pulled toward the survey's ten-year cap level as its own record says
  // caps revert (beliefs.ts capCycle), so a firm leans in when caps are high
  // against their history and pays less when they are tight (2026-12-05)
  const own = ownCapRead(s, r, rec, v.k, qExit);
  const bc = beliefOf(s, r, v.k).cap, sc = beliefOf(s, null, v.k).cap;
  const cyc = Math.exp(capReversionLn(s, v.k, bc > 0 ? bc : sc, years));
  return Math.max(0.01, own * cyc + v.prod / 100 - m.outlook.optimism * FORECAST_SD_CAP);
}

/**
 * YEARS UNTIL A FIRM THAT SELLS MUST HAVE SOLD (step 6.06, D4): what is left
 * of its planned hold — the hold less the years it has already held the deed
 * (`heldM`; 0 on a deed it is bidding for) — inside what is left of the term
 * of the fund that owns it (`endM`: the deed's own fund's end for an owner,
 * firmMind.ts deedEndM; the current fund's for a buyer). It used to price
 * every hold an owner weighed as a fresh one, so a fund five years into a
 * six-year hold valued keeping a building as six more years of it [D]. At
 * least a year: the plan's step is the year.
 */
function sellYears(s: GameState, m: FirmMind, heldM = 0, endM = m.horizon.kind === "closed_end" ? m.horizon.endM : undefined, forced = false): number | null {
  // A SALE IT CANNOT PUT OFF (PlanOpts.exitPx) at `endM` ends a hold that
  // has no planned exit too: a balloon its owner cannot refinance or pay
  // (rivals.ts maturityWindow, step 6.12) or money its investors called home
  // (windDown, 6.11) sells the building then, whatever the mandate [D].
  if (m.holdYears === null) return forced && endM !== undefined ? Math.max(1, Math.floor((endM - s.month) / 12)) : null;
  let y = Math.round(m.holdYears - Math.max(0, heldM) / 12);
  if (endM !== undefined) y = Math.min(y, Math.floor((endM - s.month) / 12));
  return Math.max(1, y);
}

/**
 * THE MARGIN ON COST A BUILD NEEDS, FROM THE FIRM'S OWN RETURN. A developer's
 * profit on cost is what its equity needs over the years the money is out
 * building (the lease-up's lost rent is costed in the scheme): the equity's share of the cost compounding at its return
 * (the loan's interest is already in the scheme's cost). The equity's return
 * is the firm's asset rate re-levered at its loan-to-cost on the construction
 * desk's coupon (Modigliani & Miller), so the margin plus the interest in the
 * cost is the asset rate on the whole cost, however the job is financed. A
 * merchant builder at a 12.6% asset rate, 70% of cost at 9%, two years
 * building: 0.3 x (1.21^2 - 1) = 14%, and with the lease-up's lost rent and
 * the cost of selling on top, the 15-25% profit on cost the trade quotes
 * (NAIOP). [D: the firm's own rate and leverage.]
 */
function buildMargin(s: GameState, r: Rival, m: FirmMind, rA: number, years: number): number {
  const ltc = Math.max(0, Math.min(m.ltvTarget, 0.9));
  const rdC = (constructionRatePct(s.econ) + spreadAdj(s, r)) / 100;
  const rE = ltc > 0 ? Math.max(0, relever(rA, rdC, ltc)) : rA;
  return (1 - ltc) * (Math.pow(1 + rE, Math.max(0, years)) - 1);
}

/** Share of a scheme's all-in non-land cost that is hard cost a contractor marks up (value.ts SOFT_COST and CONTINGENCY sit on top of it). */
const hardShare = () => 1 / ((1 + SOFT_COST) * (1 + CONTINGENCY));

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
  exitYield: number; tax: number;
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
export function builderMargin(s: GameState, r: Rival, f: Finished): number {
  const m = mindOf(s, r);
  return marginAt(s, r, m, assetRate(s, r, m), f);
}
function marginAt(s: GameState, r: Rival, m: FirmMind, rA: number, f: Finished): number {
  const margin = buildMargin(s, r, m, rA, f.years);
  if (m.build === "to_sell") {
    const saleCost = streetSaleCost(1_000_000, s) / 1_000_000;
    return (1 + margin) / Math.max(0.01, 1 - saleCost) - 1;
  }
  const k: BuiltClass = f.use === "mixed" ? "multifamily" : (f.use as BuiltClass);
  const gBase = underwrittenGrowthPct(s.econ) / 100;
  // the decaying belief as the level growth that gives the same Gordon value (first order in the decay)
  const y0 = Math.max(0.01, rA - gBase);
  const g = gBase + (y0 / (y0 + GROWTH_DECAY)) * growthBelief(s, r, m, k, f.upkeep.locG);
  const own = Math.max(0.01, rA - g + f.tax + f.upkeep.load) / Math.max(0.01, 1 - f.upkeep.leaseShare);
  return (1 + margin) * own / Math.max(0.01, f.exitYield) - 1;
}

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
export function heldGrowth(s: GameState, r: Rival, rec: ParcelRecord, yieldNow: number): number {
  const gBase = underwrittenGrowthPct(s.econ) / 100;
  if (rec.class === "land" || rec.class === "house") return gBase;
  const k: BuiltClass = rec.class;
  const m = mindOf(s, r);
  const y0 = Math.max(0.01, yieldNow);
  return gBase + (y0 / (y0 + GROWTH_DECAY)) * growthBelief(s, r, m, k, locRiskPremium(s.econ, rec, k).g);
}

// --------------------------------------------------------------- the plans

function label(plan: PlanKind, s: GameState, inp: PlanInputs): string {
  const yr = inp.years !== null ? ` in ${START_YEAR + Math.floor((s.month + 12 * inp.years) / 12)}` : "";
  const at = inp.exitCap !== undefined && inp.years !== null ? ` at ${inp.exitCap.toFixed(1)}%` : "";
  const tgt = ` · ${inp.target.toFixed(1)}% ${inp.basis === "unlevered" ? "unlevered" : inp.basis === "levered_irr" ? "levered" : "cost of space"}`;
  switch (plan) {
    case "hold": return (inp.years !== null ? `hold and sell${yr}${at}` : "hold for income") + tgt;
    case "lease_up_hold": return `let the empty space in ${Math.round(inp.letMonths)} months and hold` + tgt;
    case "lease_up_sell": return `lease up and sell${yr}${at}` + tgt;
    case "reposition": return `reposition ($${(inp.capex / 1e6).toFixed(1)}M of work)${inp.years !== null ? `, sell${yr}${at}` : ", hold"}` + tgt;
    case "convert": return `convert to ${inp.scheme ?? "flats"}` + tgt;
    case "redevelop": return `tear down and build ${inp.scheme ?? ""}`.trim() + tgt;
    case "occupy": return "move its own business in" + tgt;
    case "land_bank": return "bank the land for a builder" + tgt;
    default: return planWord(plan) + tgt;
  }
}

function inputsOf(R: Rates, m: FirmMind, years: number | null, st: Stream | null, extra: Partial<PlanInputs>): PlanInputs {
  return {
    // a firm that prices a deal levered but can put no loan on this one prices it on the asset's own return
    target: R.target * 100, basis: m.basis === "levered_irr" && !(R.a > 0) ? "unlevered" : m.basis, ltv: R.a, rate: R.rd * 100, years,
    growth: st ? (st.gBase + st.b0) * 100 : 0,
    letMonths: st ? st.letY * 12 : 0,
    capex: st?.upfront ?? 0,
    noi: st?.stabPre ?? 0,
    ...extra,
  };
}

/**
 * A conversion's scheme on this shell (planReuseAt is the desk's arithmetic, on the market's construction terms),
 * READ WHEN IT IS ASKED (2026-12-15). It was remembered for the month from the first time it was asked (REUSE_MEMO),
 * which is in the firms' own month (tickRivals); later steps move what it reads, and the tape's review (reviewTape)
 * then priced a firm's walk-away on the scheme of hours before: seed 12007, month 16, a talk on 1001340006 walked at
 * $590,000 where the scheme read then gives $591,000 (found by the Rust port's driven month, test/rs-drive.mjs,
 * which reads it fresh; a fresh instance of this engine handed the same state agrees with it). Unmemoised the month
 * is no slower (seed 12007, 16 months: 907 ms a month against 942).
 */
function reuseScheme(s: GameState, parcels: ParcelTable, bbl: string): ReturnType<typeof planReuseAt> {
  try { return planReuseAt(s, parcels, bbl, 0, "multifamily", undefined, MARKET_QUOTE); } catch { return null; }
}

/**
 * THE SHARE OF ITS FEET A BUILDING MAY STILL HAVE LET AND BE TAKEN DOWN OR
 * CONVERTED: the engine's own rule (dev.ts demolish and
 * adaptiveReuseEligibility refuse past it) [D].
 */
const CLEAR_LET_MAX = 0.2;

/**
 * WHAT A SITE UNDER A LET BUILDING IS WORTH TO A FIRM THAT WOULD CLEAR IT, $:
 * `site` is the cleared site's worth to it today. It either buys the leases
 * out now (dealView `clearing`: the rent left on each and the premium,
 * value.ts vacantPossessionCost) or lets them run off — collecting their rent
 * meanwhile, letting nothing new — until no more than CLEAR_LET_MAX of the
 * feet are let, and clears then. The better of the two, as a developer
 * weighs a let building (the sites that get redeveloped are the ones whose
 * leases are about to roll). On a roll it has not seen, it can only price the
 * buyout it would expect.
 */
function clearedSite(v: DealView, rA: number, site: number): number {
  if (!(v.occ > CLEAR_LET_MAX)) return site;
  const buyout = site - v.clearing;
  const ls = v.roll?.leases;
  if (!ls?.length) return buyout;
  const wSum = ls.reduce((a, l) => a + l.w, 0);
  if (!(wSum > 0)) return buyout;
  // the leased share left at year t, the leases running off and nothing re-let (the flats turn within the year)
  const leftAt = (t: number) => v.occ * ls.reduce((a, l) => a + (l.yrs > t ? l.w : 0), 0) / wSum;
  const yrsSorted = [...new Set(ls.map((l) => l.yrs))].sort((a, b) => a - b);
  let Tw = 1;
  for (const y of yrsSorted) { if (leftAt(y) <= CLEAR_LET_MAX) { Tw = Math.max(1, y); break; } Tw = Math.max(1, y); }
  let income = 0;
  for (let t = 1; t <= Math.ceil(Tw); t++) {
    const share = ls.reduce((a, l) => a + l.w * Math.max(0, Math.min(1, l.yrs - (t - 1))), 0) / wSum;
    income += v.noiPre * share / Math.pow(1 + rA, t);
  }
  return Math.max(buyout, income + site / Math.pow(1 + rA, Tw));
}

/** Whether nobody may knock it down or convert it: a landmark (or one calendared for a vote), or an improvement on ground somebody else owns (dev.ts demolish refuses both). */
function locked(s: GameState, bbl: string): boolean {
  return s.landmarks?.[bbl] !== undefined || !!s.landmarkCalendar?.[bbl] || !!s.groundLeases?.[bbl] || !!s.holdings?.[bbl]?.groundLeased;
}

/**
 * THE LOT'S BEST SCHEME, BUILT ON THIS FIRM'S NUMBERS, $ for the cleared site
 * today: the scheme's own income, exit, months to build, lease-up and wait
 * (value.ts ResidualScheme.work — the market's residual, re-run), at the
 * firm's own margin (builderMargin) and its crews' cost: the dirt is worth
 * what is left of the building's value at that margin, less the cost to
 * build, less the income given up while it lets, carried at the land rate over
 * the schedule and waiting its turn in the queue. Null when the scheme is not
 * one this firm builds, or does not pay at its margin.
 */
function schemeOnSite(s: GameState, r: Rival, m: FirmMind, rA: number, rec: ParcelRecord, room?: Room): SchemeOnSite | null {
  if (m.build === "none") return null;
  const shared = room?.bbl === rec.bbl ? room : undefined;
  const sc = shared ? (shared.scheme ??= { sc: landRead(rec, s.econ).scheme }).sc : landRead(rec, s.econ).scheme;
  const w = sc?.work;
  if (!sc || !w?.upkeep || !(sc.psf > 0) || !(rec.lotArea > 0) || !(w.exitYieldPct > 0)) return null;
  const use = sc.use as BuiltClass;
  if (m.box.classes && !m.box.classes.includes(use)) return null;
  // an occupier builds its own premises, not flats or shops (rivals.ts boxBuilds)
  if (m.build === "own_use" && use !== "office" && use !== "industrial") return null;
  return schemeAt(s, r, m, rA, rec, use, sc.usable, sc.costPsf, w, w.upkeep);
}

/** One scheme's worth to this firm on the cleared site today (schemeOnSite's arithmetic, for any use's working). */
function schemeAt(
  s: GameState, r: Rival, m: FirmMind, rA: number, rec: ParcelRecord, use: BuiltClass,
  usable: number, costPsf: number, w: NonNullable<ResidualScheme["work"]>, upkeep: Upkeep,
): SchemeOnSite | null {
  const gsf = usable * rec.lotArea;
  const mkt = w.stabNoi / (w.exitYieldPct / 100);
  const letM = leaseUpMonthsOf(s.econ, use, gsf, 0, s.econ.cityVac?.[use] ?? 0.08);
  const years = w.months / 12;
  const margin = marginAt(s, r, m, rA, { use, years, exitYield: w.exitYieldPct / 100, tax: w.taxPct / 100, upkeep });
  const nonLand = costPsf * gsf * (1 - hardShare() * (1 - m.edge.buildCost));
  const now = mkt / (1 + margin) - nonLand - w.forgone;
  if (!(now > 0)) return null;
  return { site: w.queue * now / (1 + w.carry), start: now / (1 + w.carry), margin, years, use, gsf, noi: w.stabNoi, letM, nonLand };
}
/**
 * `site`: the lot's worth to the firm as the land market prices it, waiting
 * its turn in the build queue (value.ts queueFactor); `start`: the same
 * scheme started by this firm now, with no queue to wait in — what a builder
 * committing to the lot can pay for it (dev.ts firmDevReview, step 7 PR 7.10).
 */
type SchemeOnSite = { site: number; start: number; margin: number; years: number; use: BuiltClass; gsf: number; noi: number; letM: number; /** What building it costs past the ground, on its own crews, $. */ nonLand: number };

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
  kids: { bbl: string; price: number; surplus: number }[];
};
export function devScheme(
  s: GameState, r: Rival, rec: ParcelRecord,
  map?: { parcels: ParcelTable; adjacency: Record<string, string[]> | null },
): DevScheme | null {
  const m = mindOf(s, r);
  if (m.build === "none" || !(rec.lotArea > 0)) return null;
  const rA = ratesOf(s, r, m, null).r;
  const bestOn = (site: ParcelRecord, sc: ResidualScheme | null) => {
    let best: (SchemeOnSite & { floors: number; product?: ProductKey }) | null = null;
    for (const row of sc?.all ?? []) {
      const u = row.scheme;
      if (!u || !(u.work.exitYieldPct > 0)) continue;
      if (m.box.classes && !m.box.classes.includes(row.use)) continue;
      if (m.build === "own_use" && row.use !== "office" && row.use !== "industrial") continue;
      const upkeep = schemeUpkeep(s.econ, u.built, u.work.stabNoi, s.econ.m ?? 0);
      const b = schemeAt(s, r, m, rA, site, row.use, u.usable, u.costPsf, u.work, upkeep);
      if (b && (!best || b.site > best.site)) best = { ...b, floors: u.floors, ...(u.product ? { product: u.product } : {}) };
    }
    return best;
  };
  const sc = landRead(rec, s.econ).scheme;
  const own = bestOn(rec, sc);
  if (!own) return null;
  let cur: ParcelRecord = rec;
  let best = own;
  const kids: DevScheme["kids"] = [];
  if (map?.adjacency) {
    for (const n of [...(map.adjacency[rec.bbl] ?? [])].sort()) {
      if (n === rec.bbl || s.holdings[n] || s.merged?.[n] || ownerOf(s, n) || s.developments[n]) continue;
      if ((s.cityJobs ?? []).some((j) => j.bbl === n) || (s.cityPlans ?? []).some((p) => p.bbl === n || p.assemble?.includes(n))) continue;
      const kr = resolveRec(map.parcels, s, n);
      if (!kr || kr.class !== "land" || !(kr.lotArea > 0)) continue;
      const price = expectedHolderPrice(s, kr);
      const wreck = kr.bldgArea > 0 ? demolitionCost(kr, s) : 0;
      // the bound: the site's own worth a foot over the neighbour's ground cannot pay for it
      if (best.site / cur.lotArea * kr.lotArea - price - wreck < 0) continue;
      const merged = { ...cur, lotArea: cur.lotArea + kr.lotArea } as ParcelRecord;
      const b = bestOn(merged, landReadAsIf(merged, s.econ).scheme);
      if (!b) continue;
      const surplus = b.site - best.site - price - wreck;
      if (!(surplus > 0)) continue;
      kids.push({ bbl: n, price: Math.round(price), surplus: Math.round(surplus) });
      cur = merged; best = b;
    }
  }
  return { ...best, winner: sc?.use ?? null, kids };
}

/** The scheme as a plan: the site's worth to this firm, less clearing it and the demolition, net of what buying it costs. */
function buildPlan(s: GameState, r: Rival, m: FirmMind, rec: ParcelRecord, R: Rates, v: DealView | null, demo: number, o?: PlanOpts): PlanValue | null {
  const b = schemeOnSite(s, r, m, R.r, rec, o?.room);
  if (!b) return null;
  const site = v ? clearedSite(v, R.r, b.site) : b.site;
  const value = (site - demo) / (1 + closingOf(o));
  if (!(value > 0)) return null;
  const inputs = inputsOf(R, m, m.build === "to_sell" ? b.years : null, null, {
    scheme: `${b.use === "multifamily" ? "flats" : b.use}, ${Math.round(b.gsf / 1000)}k sf`, margin: b.margin, capex: demo + (v && v.occ > CLEAR_LET_MAX ? b.site - site : 0), letMonths: b.letM,
    build: demo + b.nonLand,
    noi: b.noi,
  });
  return { plan: "redevelop", value, label: label("redevelop", s, inputs), inputs };
}

/** The plans the mandate allows; an owner can always hold what it has. */
const hasPlan = (m: FirmMind, o?: PlanOpts) => (p: PlanKind) => m.box.plans.includes(p) || (!!o?.owner && p === "hold");
/** WHICH PLANS IT CAN HAVE ON A LOT: build the lot's scheme, or bank it for a builder. Dirt a fund never buys has neither. */
function landGate(m: FirmMind, o?: PlanOpts): { build: boolean; bank: boolean } {
  if (m.box.land === "never") return { build: false, bank: false };
  const has = hasPlan(m, o);
  return { build: m.box.land === "to_build" && (has("redevelop") || m.build === "own_use"), bank: m.box.land === "to_bank" || has("land_bank") };
}
/**
 * THE REPOSITIONING WORK ON A BUILDING (planValues' reposition plan, and the
 * work a firm then commissions, rivals.ts repositionDeed, step 6.19): every
 * part replaced (dev.ts PROGRAMS, BUILDING_QUALITY_PLAN.md PR 8), landing the
 * building where it opens under its ceiling (value.ts partNew), at the jobs'
 * own prices. The jobs run one after another, as a player's do (dev.ts
 * startProgram: one at a time), so the work takes the sum of their months [D].
 */
export function repositionWork(s: GameState, rec: ParcelRecord, condIdx: number, _catchUp: number): { q: number; spend: number; months: number } {
  // A book that carries one condition has four equal parts: all four are
  // replaced, which also clears the deferred maintenance (a replaced part owes
  // nothing), so the catch-up is inside the spend, not on top of it.
  const q = partNew(rec, s.month);
  if (!(q > condIdx + 1e-9)) return { q: condIdx, spend: 0, months: 0 };
  let spend = 0, months = 0;
  for (const p of PROGRAMS) { spend += programCost(rec, s, p); months += p.months; }
  return { q, spend, months };
}
/** The capital whose mandate is core: stabilised, let property (firmMind.ts CAPITAL). */
const CORE_CAPITAL: ReadonlySet<string> = new Set(["pension_sma", "core_open_end", "reit_nontraded", "cross_border"]);
/** The leased share NCREIF's NFI-ODCE counts a property as stabilised at [S: NCREIF Fund Index, ODCE inclusion criteria]. */
export const CORE_LEASED_MIN = 0.75;
/**
 * WHICH PLANS IT CAN HAVE ON A BUILDING, asked before anything is priced: a
 * firm with none (a class or a condition its mandate does not buy, and
 * nothing it would build or convert) has no number.
 */
function buildingGate(s: GameState, parcels: ParcelTable | undefined, m: FirmMind, rec: ParcelRecord, v: DealView, o?: PlanOpts) {
  const k = rec.class as BuiltClass;
  const has = hasPlan(m, o);
  // AN OWNER VALUES WHAT IT ALREADY HOLDS: its box says what it would BUY; a
  // building it owns that has worn out of the box is still worth its income
  // to it until it sells (it can always hold it).
  const worn = v.cond === "worn" || v.cond === "obsolete";
  const standing = !!o?.owner || ((!m.box.classes || m.box.classes.includes(k)) && (m.box.worn || !worn));
  // space standing empty: feet unlet beyond what the market keeps empty (dealView's letting gap)
  const empty = (v.vacGap ?? 0) > 0;
  // CORE MONEY BUYS LET BUILDINGS (2026-12-14). A core fund's mandate is
  // stabilised property: NCREIF's NFI-ODCE inclusion test holds at least 75%
  // of a fund's gross assets in direct properties at least 75% leased [S:
  // NCREIF Fund Index, Open End Diversified Core Equity, inclusion criteria].
  // A building under that is value-add business and core money does not buy
  // it — measured (tools/mdga/empty-flip.mjs, year 20), two mutual life
  // companies and a pension fund bought offices delivered empty, at core
  // returns, one at 1.34x its builder's cost. Deal by deal, the fund-level
  // test reads as: a core buyer passes on a building under 75% let. What it
  // already owns it still values (`o.owner`).
  const coreOff = !o?.owner && CORE_CAPITAL.has(m.capital) && !(v.occ >= CORE_LEASED_MIN);
  const holds = standing && !coreOff && (has("hold") || ((has("lease_up_hold") || has("lease_up_sell")) && empty));
  const use = !o?.income;
  const repos = use && standing && has("reposition");
  const converts = use && has("convert") && !!parcels && k !== "multifamily" && !locked(s, rec.bbl) && !(v.occ > CLEAR_LET_MAX)
    && (!m.box.classes || m.box.classes.includes("multifamily"));
  const builds = use && has("redevelop") && !locked(s, rec.bbl);
  const occupies = use && standing && has("occupy") && (k === "office" || k === "industrial") && empty;
  return { holds, repos, converts, builds, occupies, empty };
}
/**
 * WHETHER THE FIRM'S MANDATE HAS ANY PLAN FOR THIS DEED (competitor rebuild
 * step 6.01): planValues' own gate (landGate, buildingGate), read off the
 * mind, the deed and the deal's view, before anything is priced. A firm it
 * turns away has no number — planValues returns no plan — so a round asks it
 * first and skips the pricing (propmarket.ts bidRound, landBidRound), with
 * the same answer. A building with no view given is not screened (the view
 * is planValues' own to work out).
 */
export function boxAdmits(s: GameState, parcels: ParcelTable | undefined, r: Rival, rec: ParcelRecord, view?: DealView | null, o?: PlanOpts): boolean {
  const m = mindOf(s, r);
  let yes: boolean;
  if (rec.class === "land" || !(rec.bldgArea > 0)) { const g = landGate(m, o); yes = g.build || g.bank; }
  else if (!view) return true;
  else { const g = buildingGate(s, parcels, m, rec, view, o); yes = g.holds || g.repos || g.converts || g.builds || g.occupies; }
  // the harness's check: a firm turned away has no plan when priced (types.ts memoCheck)
  if (!yes && memoCheck.on && planValues(s, parcels, r, rec, view, o).length) throw new Error(`MEMO_CHECK boxAdmits ${r.id} ${rec.bbl} month ${s.month}: turned away a firm with a plan`);
  return yes;
}

/**
 * EVERY PLAN THIS FIRM'S MANDATE ALLOWS ON THIS BUILDING OR LOT, valued at its
 * own numbers, best first. Each plan asks its own question of the mandate: a
 * class it does not own, or a worn building a core fund would not touch, has
 * no hold, lease-up, reposition or occupy plan — but a builder may still
 * knock it down for a scheme it does build, and a converter turn it into
 * flats. Dirt a fund never buys has none. `view` is the deal's shared view
 * (bidRound's), or the building at its appraisal when none is given.
 */
export function planValues(s: GameState, parcels: ParcelTable | undefined, r: Rival, rec: ParcelRecord, view?: DealView | null, o?: PlanOpts): PlanValue[] {
  const m = mindOf(s, r);
  const out: PlanValue[] = [];
  const isLand = rec.class === "land" || !(rec.bldgArea > 0);
  if (isLand) {
    const g = landGate(m, o);
    if (!g.build && !g.bank) return out;
    const R = ratesOf(s, r, m, null, o?.room);
    if (g.build) {
      const b = buildPlan(s, r, m, rec, R, null, 0, o);
      if (b) out.push(b);
    }
    if (g.bank) {
      // the option to wait for a builder (Titman 1985) on this firm's own rate, growth view and horizon, net of what buying the lot costs
      const N = sellYears(s, m, o?.heldM, o?.endM, o?.exitPx !== undefined);
      const v = holdValueFor(s, {
        id: `${r.id}:mind`, lean: 0, eqPrem: m.premiumPp, ltvCap: 0, fileSpread: spreadAdj(s, r),
        own: { rate: R.r, growth: (k) => growthBelief(s, r, m, k, 0), maxT: N },
      }, rec) / (1 + closingOf(o));
      if (v > 0) {
        const inputs = inputsOf(R, m, N, null, {});
        out.push({ plan: "land_bank", value: v, label: label("land_bank", s, inputs), inputs });
      }
    }
    return out.sort((a, b) => b.value - a.value);
  }
  const k = rec.class as BuiltClass;
  let v = view ?? null;
  if (!v) {
    const mark = parcels ? marketAppraisal(s, rec, rec.bbl, undefined, parcels) : assetValue(rec, s.econ, initialCondition(rec));
    v = dealView(s, rec, rec.bbl, mark);
  }
  if (!v) return out;
  const { holds, repos, converts, builds, occupies, empty } = buildingGate(s, parcels, m, rec, v, o);
  if (!holds && !repos && !converts && !builds && !occupies) return out;
  const has = hasPlan(m, o);
  const R = ratesOf(s, r, m, v, o?.room);
  const gBase = underwrittenGrowthPct(s.econ) / 100;
  const b0 = growthBelief(s, r, m, k, v.locG);
  const letY = (v.toLetY ?? 0) * m.edge.leaseMonths;
  // what its own look-backs say its pro formas miss by in this class (dealReview.ts)
  const inc = lookbackAdj(r, k, s.month);
  const N = sellYears(s, m, o?.heldM, o?.endM, o?.exitPx !== undefined);
  const sells = N !== null;
  const years = N ?? KEEP_YEARS;
  const saleCost = streetSaleCost(1_000_000, s) / 1_000_000;

  // HOLD / LEASE UP: the building as it is, let at this firm's pace. A
  // mandate with no hold plan (an opportunity fund) buys a building only for
  // what it can change: empty space to let. A builder buys a building only to
  // redevelop it, an occupier only to occupy it; each still holds what it
  // owns (the owner clause in `has`).
  if (holds) {
    const st = streamOf(s, rec, v, gBase, b0, letY, v.condIdx, undefined, m.edge.leaseRent, inc);
    const cap = exitCapOf(s, r, m, rec, v, v.condIdx, years);
    const { P } = solve(st, R, years, sells ? { sell: true, cap, cost: saleCost, px: o?.exitPx } : { sell: false }, o);
    const plan: PlanKind = sells ? (has("lease_up_sell") && (empty || !has("hold")) ? "lease_up_sell" : "hold") : (empty && has("lease_up_hold") ? "lease_up_hold" : "hold");
    if (P > 0) {
      const inputs = inputsOf(R, m, N, st, { exitCap: sells ? cap * 100 : undefined });
      out.push({ plan, value: P, label: label(plan, s, inputs), inputs });
    }
  }

  // REPOSITION: catch up the deferred maintenance, then the programmes the plant can still take, and re-let at the better grade
  if (repos) {
    const { q, spend } = repositionWork(s, rec, v.condIdx, v.catchUp);
    if (q > v.condIdx + 0.05) {
      const stabNew = noiYr(rec, s.econ, condGrade(q), true, q);
      if (stabNew > v.stabPre) {
        // the empty space is let at the new grade; the let space reaches it as its leases roll
        const vac0 = v.vacGap !== undefined && v.toLetY !== undefined ? Math.min(v.vacGap, Math.max(0, v.stabPre - v.noiPre + (v.roll?.flatGap ?? 0))) : 0;
        const st = streamOf(s, rec, v, gBase, b0, letY, q, { stabPre: stabNew, upfront: spend, vac: m.edge.leaseRent * vac0 * stabNew / Math.max(1, v.stabPre) }, 1, inc);
        const cap = exitCapOf(s, r, m, rec, v, q, years);
        const { P } = solve(st, R, years, sells ? { sell: true, cap, cost: saleCost, px: o?.exitPx } : { sell: false }, o);
        if (P > 0) {
          const inputs = inputsOf(R, m, N, st, { exitCap: sells ? cap * 100 : undefined });
          out.push({ plan: "reposition", value: P, label: label("reposition", s, inputs), inputs });
        }
      }
    }
  }

  // CONVERT: an empty office, shop or shed shell turned into flats (the desk's own conversion, planReuseAt), only where the desk would let it start
  if (converts) {
    const p = reuseScheme(s, parcels!, rec.bbl);
    if (p && p.stabNoi > 0 && p.exitYield > 0 && p.upkeep) {
      const yrs = p.months / 12;
      const margin = marginAt(s, r, m, R.r, { use: "multifamily", years: yrs, exitYield: p.exitYield / 100, tax: p.taxLoadPct / 100, upkeep: p.upkeep });
      const mkt = p.stabNoi / (p.exitYield / 100);
      const cost = p.costTotal + p.interestReserve + p.pointsCost;
      const save = p.hardCost * (1 - m.edge.buildCost);
      // the shell is held through the conversion at the land rate, as dirt is through a build (dev.ts planReuseAt)
      const shell = (mkt / (1 + margin) - (cost - save) - (p.leaseUpForgone ?? 0)) / (1 + landCarryFactor(p.months, s.econ));
      const value = shell / (1 + closingOf(o));
      if (value > 0) {
        const inputs = inputsOf(R, m, m.build === "to_sell" || sells ? yrs : null, null, { scheme: "flats", margin, capex: cost - save, noi: p.stabNoi });
        out.push({ plan: "convert", value, label: label("convert", s, inputs), inputs });
      }
    }
  }

  // TEAR DOWN AND BUILD: the lot's best scheme, its own margin, less clearing the building and the demolition
  if (builds) {
    const b = buildPlan(s, r, m, rec, R, v, demolitionCost(rec, s), o);
    if (b) out.push(b);
  }

  // OCCUPY: an owner-occupier takes the empty floors itself (no lease-up; its
  // own fit-out at the allowance a landlord pays per year of term, for the
  // years it underwrites) and keeps the let space's income
  if (occupies) {
    const vacSf = rentableSf(rec) * Math.max(0, stabilisedOccupancy(rec, s.econ) - v.occ);
    const [lo, hi] = TI_ASK[k] ?? TI_ASK.office;
    const fitOut = vacSf * ((lo + hi) / 2) * KEEP_YEARS * (s.econ.costIdx ?? 1);
    const st = streamOf(s, rec, v, gBase, b0, 0, v.condIdx, { upfront: v.catchUp + fitOut });
    const { P } = solve(st, R, KEEP_YEARS, { sell: false }, o);
    if (P > 0) {
      const inputs = inputsOf(R, m, null, st, {});
      out.push({ plan: "occupy", value: P, label: label("occupy", s, inputs), inputs });
    }
  }
  return out.sort((a, b) => b.value - a.value);
}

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
export interface HolderMindView { capital: FirmMind["capital"]; premiumPp: number; ltvTarget: number; ltvMax: number; plans: PlanKind[] }
export function holderPlanValues(s: GameState, parcels: ParcelTable | undefined, holderId: string, hm: HolderMindView, rec: ParcelRecord, view?: DealView | null): PlanValue[] {
  const row = capitalRow(hm.capital);
  const mind: FirmMind = {
    v: 1, capital: hm.capital, basis: row.basis, premiumPp: hm.premiumPp, ltvTarget: hm.ltvTarget, ltvMax: hm.ltvMax,
    holdYears: null, horizon: { kind: "indefinite" }, build: "none",
    box: { classes: null, land: "never", plans: hm.plans.slice(), worn: true },
    edge: { buildCost: 1, leaseMonths: 1, leaseRent: 1 }, outlook: { optimism: 0, extrapolation: 0 }, people: [], foundedM: 0,
  };
  const r = { id: `holder:${holderId}`, name: holderId, mind, quirks: [] } as unknown as Rival;
  return planValues(s, parcels, r, rec, view, { owner: true });
}

/** The firm's best plan for a building, or null when its mandate has none. */
export function bestPlan(s: GameState, parcels: ParcelTable | undefined, r: Rival, rec: ParcelRecord, view?: DealView | null, o?: PlanOpts): PlanValue | null {
  return planValues(s, parcels, r, rec, view, o)[0] ?? null;
}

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
export function buildEquityOf(s: GameState, r: Rival, build: number): number {
  if (!(build > 0)) return 0;
  let ltc = 0;
  for (const d of openConstructionDesks(s)) ltc = Math.max(ltc, d.cap);
  return build * (1 - ltc) * sponsorShareOf(s, r);
}
function fundablePlan(s: GameState, parcels: ParcelTable | undefined, r: Rival, rec: ParcelRecord, view?: DealView | null, o?: PlanOpts): PlanValue | null {
  const pv = planValues(s, parcels, r, rec, view, o);
  if (o?.owner || !parcels) return pv[0] ?? null;
  let room: number | undefined;
  for (const p of pv) {
    if (!((p.inputs.build ?? 0) > 0)) return p;
    room ??= equityRoom(s, parcels, r, rec.bbl);
    if (room >= buildEquityOf(s, r, p.inputs.build!)) return p;
  }
  return null;
}

/** A firm's number on a deed: its best plan's value, and the underwriting a bid carries (its debt, its rates). */
export interface Limit { max: number; uw: Underwriting; plan: PlanValue }

/**
 * THE MOST THIS FIRM WOULD PAY FOR THIS DEED — its best plan's value — with
 * the loan it would put on it and the rates it priced at (the bid's
 * underwriting: the tape prints the buyer's debt rate and leverage, a note
 * buyer discounts at its rate). A firm prices a deal levered or not by its
 * mandate; it borrows what its own policy and the desk allow either way
 * (dealLtvCap), at the desk's coupon on that size and its file. null when
 * its mandate has no plan for the deed.
 */
export function firmLimit(s: GameState, parcels: ParcelTable | undefined, r: Rival, rec: ParcelRecord, view?: DealView | null, o?: PlanOpts): Limit | null {
  const p = fundablePlan(s, parcels, r, rec, view, o);
  if (!p || !(p.value > 0)) return null;
  const inp = p.inputs;
  const g = inp.growth / 100;
  if (inp.basis === "levered_irr" && inp.ltv > 0) {
    const w = inp.ltv, rd = inp.rate / 100, rE = inp.target / 100;
    return { max: p.value, plan: p, uw: { V: p.value * (1 + closingOf(o) + pointsOf(o) * w), r: w * rd + (1 - w) * rE, rE, rd, w, g } };
  }
  const tgt = inp.target / 100;
  const v = view ?? null;
  const w = v && v.debtA > 0 ? Math.min(v.debtA, dealLtvCap(s, r)) : 0;
  const rd = v && w > 0 ? (rdAt(v, w) + spreadAdj(s, r)) / 100 : tgt;
  return { max: p.value, plan: p, uw: { V: p.value * (1 + closingOf(o) + pointsOf(o) * w), r: tgt, rE: tgt, rd, w, g } };
}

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
export function ownRead(s: GameState, r: Rival, rec: ParcelRecord, v: DealView | null): number {
  if (!v) return 0;
  const m = mindOf(s, r);
  const gBase = underwrittenGrowthPct(s.econ) / 100;
  const b0 = growthBelief(s, r, m, v.k, v.locG);
  const letY = (v.toLetY ?? 0) * m.edge.leaseMonths;
  const st = streamOf(s, rec, v, gBase, b0, letY, v.condIdx, undefined, m.edge.leaseRent, lookbackAdj(r, v.k, s.month));
  const c = exitCapOf(s, r, m, rec, v, v.condIdx, 0);
  const H = gapYears(st, 0);
  const { noi, G } = noiPath(st, H + 1);
  const y = Math.max(0.01, c + gBase + b0);
  let gap = 0;
  for (let t = 1; t <= H + 1; t++) gap += (noi[t] - st.stabPre * G[t]) / Math.pow(1 + y, t);
  return Math.max(0, st.stabPre / Math.max(0.01, c + st.tau) + gap - st.upfront - st.abate + signedOf(st, y));
}

/**
 * A PARTY'S READ OF ONE DEED, $: ownRead on the deal view at `pRef` (a price
 * in hand — the ask, an offer, the last print — that sizes the view's loan and
 * tax, never the read itself; a deed with no price in hand passes 0 and is
 * viewed at its stabilised income over the party's own cap). Dirt, and a
 * building whose income reads under its dirt, reads at the land tape's index
 * (value.ts landValue: the town's own land prints) [D: highest and best use].
 */
export function ownReadOf(s: GameState, r: Rival, rec: ParcelRecord, bbl: string, pRef: number, cond?: Condition, condIdx?: number,
  /** the roll an owner holds (leasing.ts ownerDisclosure): an owner reads its own paper, a stranger what was disclosed */
  own?: Disclosure | null): number {
  const land = landValue(rec, s.econ);
  if (rec.class === "land" || !(rec.bldgArea > 0)) return land;
  let ref = pRef;
  if (!(ref > 0)) {
    const c = cond ?? streetCondition(s, rec);
    const q = condIdx ?? (ownerOf(s, rec.bbl) ? initialCondIdx(rec, s.month, c) : condIdxForGrade(s, rec, c));
    ref = noiYr(rec, s.econ, c, true, q) / Math.max(0.01, ownCapRead(s, r, rec, rec.class as BuiltClass, q) + taxRate(s.econ) * taxBorneShare(rec));
  }
  // the view is read for its income only (ownRead): no desk is asked (dealView noLoan)
  const v = ref > 0 ? dealView(s, rec, bbl, ref, cond, condIdx, false, false, own, true) : null;
  return Math.max(land, ownRead(s, r, rec, v));
}

/**
 * WHAT A BUYER UNDERWRITES A DEED TO COLLECT IN ITS FIRST YEAR, $/yr after
 * property tax (dealReview.ts: the number its look-back sets the collected
 * year against): its own read's first-year income (ownRead's stream, at its
 * own leasing pace and rent, on the roll the seller disclosed) before any
 * look-back correction, less the owner's tax on the price it paid. 0 for dirt.
 */
export function underwrittenNoi1(s: GameState, r: Rival, rec: ParcelRecord, bbl: string, price: number, cond?: Condition, condIdx?: number): number {
  if (rec.class === "land" || !(rec.bldgArea > 0) || !(price > 0)) return 0;
  const v = dealView(s, rec, bbl, price, cond, condIdx);
  if (!v) return 0;
  const m = mindOf(s, r);
  const gBase = underwrittenGrowthPct(s.econ) / 100;
  const b0 = growthBelief(s, r, m, v.k, v.locG);
  const st = streamOf(s, rec, v, gBase, b0, (v.toLetY ?? 0) * m.edge.leaseMonths, v.condIdx, undefined, m.edge.leaseRent);
  return noiPath(st, 1).noi[1] - st.tau * price;
}

/**
 * THE SELLER'S OWN READ OF ITS LISTING (ρ, Listing.read): a firm's own
 * (ownRead on its own mind and comps), a private holder's or anyone else's
 * the street's (streetReader, through its own shop). Never the appraisal.
 */
export function sellerReadOf(s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string, pRef: number, holder?: string): number {
  const firm = ownerOf(s, bbl);
  const who = firm ?? streetReader(holder ? `holder:${holder}` : "street");
  const li = s.listings?.find((l) => l.bbl === bbl);
  void parcels;
  // the seller reads its own roll (ownerDisclosure) where nothing is on the table yet
  const own = disclosureFor(s, bbl) ? null : ownerDisclosure(s, rec, bbl, firm ? assetGrade(firm, rec) : undefined, firm ? deedCondIdx(s, firm, rec) : undefined);
  return ownReadOf(s, who, rec, bbl, pRef, li?.cond ?? own?.cond, li?.condIdx ?? own?.condIdx, own);
}

/**
 * A READER WHO IS NOT A FIRM: a private holder or the player's counterparty
 * with no mind of its own. It reads the street's survey and growth view (no
 * outlook, no edge), through the house shop its name hashes to, and the deals
 * it was a party to by `name` (none for an anonymous holder).
 */
export function streetReader(id: string, name?: string): Rival {
  const mind: FirmMind = {
    v: 1, capital: "family_office", basis: "unlevered", premiumPp: 0, ltvTarget: 0, ltvMax: 0,
    holdYears: null, horizon: { kind: "indefinite" }, build: "none",
    box: { classes: null, land: "never", plans: ["hold"], worn: true },
    edge: { buildCost: 1, leaseMonths: 1, leaseRent: 1 }, outlook: { optimism: 0, extrapolation: 0 }, people: [], foundedM: 0,
  };
  return { id, name: name ?? id, mind, quirks: [] } as unknown as Rival;
}

/**
 * WHAT A FIRM SAYS IT IS DOING, in a line (moved from strategy.ts in step
 * 10.25, which deleted the old thesis): its best plan on the biggest building
 * it owns that its mandate has a plan for (floor area; dirt by its lot), or
 * null when it owns nothing it has a plan for — the business plan it reports
 * to its investors for the asset that matters most to them. Read-only; no
 * draw, no hash.
 */
export function firmPlanLine(s: GameState, parcels: ParcelTable, r: Rival): string | null {
  if (r.failedM !== undefined || !r.bbls.length) return null;
  // biggest first; a deed its mandate has no plan for (bought before a change of hands) is passed over
  const order = r.bbls.filter((b) => parcels[b])
    .map((b) => ({ b, sf: parcels[b].bldgArea > 0 ? parcels[b].bldgArea : parcels[b].lotArea ?? 0 }))
    .sort((x, y) => y.sf - x.sf || (x.b < y.b ? -1 : x.b > y.b ? 1 : 0));
  for (const { b } of order) {
    const rec = resolveRec(parcels, s, b);
    const p = rec ? bestPlan(s, parcels, r, rec) : null;
    if (rec && p) return `At ${rec.address ?? b}: ${p.label}`;
  }
  return null;
}
