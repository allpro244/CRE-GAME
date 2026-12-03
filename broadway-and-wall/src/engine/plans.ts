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
// Step 3 is READ-ONLY: nothing in the engine bids from this yet (step 4 does).
// It draws nothing and writes nothing.
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { BuiltClass, GameState, Rival } from "./types";
import { CAP_PLAN_RATE, START_YEAR } from "./types";
import { mindOf, planWord, capitalRow, type FirmMind, type PlanKind, type TargetBasis } from "./firmMind";
import { dealView, rdAt, bentIndex, BUY_CLOSING, LOAN_POINTS, GROWTH_DECAY, holdValueFor, type DealView } from "./propmarket";
import {
  capRateFor, condCeiling, condGrade, landRead, noiYr, rentableSf, taxBorneShare, taxRate, DEV_MARGIN,
  SOFT_COST, CONTINGENCY, GAP_CLOSE_YR, marketAppraisal,
} from "./value";
import { underwrittenGrowthPct, BUILD_MONTHS } from "./market";
import { leaseUpMonthsOf } from "./proforma";
import { PROGRAMS, PROGRAM_LIFT, CATCHUP_TO, programCost, demolitionCost, planReuseAt } from "./dev";
import { TI_ASK } from "./leasing";
import { beliefOf } from "./beliefs";
import { spreadAdj, streetSaleCost } from "./rivals";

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
}

export interface PlanValue {
  plan: PlanKind;
  /** What the building is worth to this firm under this plan, $: the most it could pay and still earn its target. */
  value: number;
  /** One line: "lease up and sell in 2029 at 6.4%". */
  label: string;
  inputs: PlanInputs;
}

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
const FORECAST_SD_G = 0.01;
const FORECAST_SD_CAP = 0.005;
/** The pace a market's rent gap closes, a share a year (value.ts GAP_CLOSE_YR, the appraiser's). */
const MKT_KAPPA = GAP_CLOSE_YR;
/** A firm that keeps a building underwrites ten years of explicit flows and a terminal value (the industry's standard DCF horizon) [S: PwC / RERC survey practice]. */
const KEEP_YEARS = 10;

interface Rates { r: number; rE: number; rd: number; a: number; debtCap: number; target: number }

/**
 * THE FIRM'S DISCOUNT RATE AND DEBT ON THIS BUILDING. An unlevered target (a
 * pension, a core fund, a REIT, a family office) discounts the building's own
 * cash flows at the target; how the firm finances it does not change what it
 * is worth to it. A levered target (a fund, a syndicator, a builder) is a
 * return on equity at its kind's usual leverage (the row's mid-range). A firm
 * that runs lighter or heavier than that asks its equity for less or more,
 * the way leverage moves the cost of equity (Modigliani & Miller 1958,
 * proposition II): the row's target and the desk's coupon at the row's
 * leverage give the asset's return, re-levered at this firm's own.
 */
function ratesOf(s: GameState, r: Rival, m: FirmMind, v: Pick<DealView, "debtA" | "debtCap" | "rd" | "rdCurve"> | null): Rates {
  const i = s.econ.indexRate ?? 5;
  const target = (bentIndex(i) + m.premiumPp) / 100;
  if (m.basis !== "levered_irr" || !v || !(v.debtA > 0)) return { r: target, rE: target, rd: target, a: 0, debtCap: 0, target };
  const row = capitalRow(m.capital);
  const lRow = (row.ltv[0] + row.ltv[1]) / 2;
  const spread = spreadAdj(r);
  const rdRow = (rdAt(v, lRow) + spread) / 100;
  const rA = (1 - lRow) * target + lRow * rdRow;
  const a = Math.min(v.debtA, m.ltvTarget);
  const rd = (rdAt(v, a) + spread) / 100;
  // a firm does not borrow at a coupon at or above what the asset earns: that loan lowers its value (negative leverage)
  if (!(rd < rA) || !(a > 0)) return { r: rA, rE: rA, rd, a: 0, debtCap: 0, target: rA };
  const rE = rA + (rA - rd) * a / (1 - a);
  return { r: a * rd + (1 - a) * rE, rE, rd, a, debtCap: v.debtCap, target: rE };
}

/**
 * THE REAL RENT GROWTH IT BELIEVES, a share a year in year one, decaying at
 * GROWTH_DECAY (rent growth mean-reverts; propmarket.ts). The street's read
 * of the class and the submarket, moved by how the firm reads its own
 * evidence: a trend-follower (extrapolation > 0) leans toward the growth it
 * has seen in its broker's comps and its own rolls; a contrarian leans
 * against today's rent level relative to its own ten-year memory (beliefs.ts
 * `dev`). Its optimism shifts the level by its place in the forecasters'
 * spread. No more growth than the rent at which a rival would build next door
 * allows (siteHurdle; DiPasquale & Wheaton ch. 10): the whole real rise,
 * b0 / kappa, is held under -ln(siteHurdle).
 */
function growthBelief(s: GameState, r: Rival, m: FirmMind, k: BuiltClass, locG: number): number {
  const e = s.econ;
  const street = (e.growthExp?.[k] ?? 0) + locG;
  const own = beliefOf(s, r, k);
  const x = m.outlook.extrapolation;
  let b = street;
  if (x > 0) b += x * (own.g - street);
  else if (x < 0) b += -x * (1 / (1 + own.dev) - 1) * MKT_KAPPA;
  b += m.outlook.optimism * FORECAST_SD_G;
  // the beliefs' own range (beliefs.ts G_RANGE), a bound on what a read can say
  b = Math.max(-0.06, Math.min(0.06, b));
  const siteH = e.siteHurdle?.[k];
  if (b > 0 && siteH !== undefined && siteH > 0 && siteH < 1) b = Math.min(b, GROWTH_DECAY * -Math.log(siteH));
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
  /** re-letting capital, $/yr; property tax + capital plan, a share of the price a year */
  leaseCap: number; load: number;
  /** the owner-borne property tax alone, a share of value a year (a buyer's cap is quoted net of it) */
  tau: number;
  /** up-front spend, $ */
  upfront: number;
  /** growth: inflation and the real belief in year one */
  gBase: number; b0: number;
}

function streamOf(v: DealView, gBase: number, b0: number, letY: number, over?: { stabPre?: number; upfront?: number; vac?: number }): Stream {
  const stabPre = over?.stabPre ?? v.stabPre;
  const gF = v.roll?.flatGap ?? 0;
  const vac0 = v.vacGap !== undefined && v.toLetY !== undefined ? Math.min(v.vacGap, Math.max(0, v.stabPre - v.noiPre + gF)) : 0;
  return {
    noiPre: v.noiPre, stabPre,
    vac: over?.vac ?? vac0, letY,
    leases: v.roll?.leases?.length ? v.roll.leases : null, flatGap: gF, flatK: v.roll?.flatK ?? MKT_KAPPA,
    leaseCap: v.leaseCap, load: v.tau + v.cx + v.prod / 100 + v.locPrem / 100, tau: v.tau,
    upfront: over?.upfront ?? v.catchUp,
    gBase, b0,
  };
}

/** Year t's NOI before property tax (t = 1 ..), and the growth index G_t (1 in year one). */
function noiPath(st: Stream, years: number): { noi: number[]; G: number[] } {
  const noi: number[] = [0], G: number[] = [0];
  let g = 1;
  // the gap the roll carries (in place against stabilised, the empty space set aside)
  const gC = st.noiPre - st.stabPre + st.vac - st.flatGap;
  const wSum = st.leases ? st.leases.reduce((a, l) => a + l.w, 0) : 0;
  for (let t = 1; t <= years + 1; t++) {
    if (t > 1) g *= 1 + st.gBase + st.b0 * Math.exp(-GROWTH_DECAY * (t - 2));
    const fLet = Math.max(0, Math.min(1, st.letY - (t - 1)));
    const fLease = st.leases && wSum > 0
      ? st.leases.reduce((a, l) => a + l.w * Math.max(0, Math.min(1, l.yrs - (t - 1))), 0) / wSum
      : Math.pow(1 - MKT_KAPPA, t - 1);
    const fFlat = Math.pow(1 - st.flatK, t - 1);
    noi.push(g * (st.stabPre - st.vac * fLet + gC * fLease + st.flatGap * fFlat));
    G.push(g);
  }
  return { noi, G };
}

/**
 * THE PRICE THAT EARNS ITS TARGET. Equity in at the close is the price plus
 * closing plus the loan's points, less the loan; out come the years' income
 * less re-letting capital, property tax and the capital plan (both on the
 * price, as the assessor and the plan read value), less interest; at the end
 * the building's value less the loan. Solved for the price that makes that
 * worth exactly zero at the firm's rate (interest-only paper, the balloon at
 * the end):
 *
 *   P (1 + c + B) = A + L (1 - k - pts),   L = min(a P, debtCap)
 *
 * with A the income and terminal value, B the price-linked costs and k the
 * loan's own flows, each discounted at the equity's rate.
 */
function solve(st: Stream, R: Rates, years: number, terminal: { sell: true; cap: number; cost: number } | { sell: false }): { P: number; tv: number } {
  const { noi, G } = noiPath(st, years);
  const rDisc = R.a > 0 ? R.rE : R.r;
  let A = -st.upfront, B = 0, k = 0;
  for (let t = 1; t <= years; t++) {
    const d = Math.pow(1 + rDisc, -t);
    A += (noi[t] - st.leaseCap * G[t]) * d;
    B += st.load * G[t] * d;
    k += R.rd * d;
  }
  const dN = Math.pow(1 + rDisc, -years);
  k += dN;
  let tv: number;
  if (terminal.sell) {
    // a buyer then prices the stabilised income at the cap it believes, before property tax (propmarket surveyCap)
    tv = noi[years + 1] / Math.max(0.01, terminal.cap + st.tau) * (1 - terminal.cost);
  } else {
    // it keeps it: what the building is worth to IT then, its own Gordon (propmarket valueTo's law)
    const gLong = st.gBase + st.b0 * Math.exp(-GROWTH_DECAY * years);
    tv = (noi[years + 1] - st.leaseCap * G[years + 1]) / Math.max(0.01, R.r - gLong + st.load);
  }
  A += tv * dN;
  const c = BUY_CLOSING;
  const lev = 1 - k - LOAN_POINTS;
  if (!(R.a > 0) || !(lev > 0)) return { P: A / (1 + c + B), tv };
  let P = A / (1 + c + B - R.a * lev);
  if (R.a * P > R.debtCap) P = (A + R.debtCap * lev) / (1 + c + B);
  return { P, tv };
}

/**
 * THE CAP A BUYER WILL PAY WHEN THIS FIRM SELLS, as it believes it, decimal
 * (on the income before property tax, as the broker's survey reads it). Its
 * broker's read of the class against the street's, today's cap for this
 * building — at the condition the building can still reach by then: the
 * capital plan holds the line, but a building's ceiling falls with its age
 * (value.ts condCeiling). That is the residual cap's spread over the going-in
 * that surveys report, 40-50 bp (PwC 4Q2017: 43 bp; Situs RERC 1Q2024;
 * Nathanson 2026), here from the building's own age, not a constant.
 */
function exitCapOf(s: GameState, r: Rival, m: FirmMind, rec: ParcelRecord, v: DealView, q: number, years: number): number {
  const k = v.k;
  const street = s.econ.capRate?.[k];
  const own = beliefOf(s, r, k).cap;
  const ratio = street && street > 0 && own > 0 ? own / street : 1;
  const qExit = Math.min(q, condCeiling(rec, s.month + Math.round(12 * years)));
  return Math.max(0.01, capRateFor(rec, s.econ, condGrade(qExit), qExit) / 100 * ratio - m.outlook.optimism * FORECAST_SD_CAP);
}

/** Years until a firm that sells must have sold: its planned hold, inside its fund's life. */
function sellYears(s: GameState, m: FirmMind): number | null {
  if (m.holdYears === null) return null;
  let y = m.holdYears;
  if (m.horizon.kind === "closed_end") y = Math.min(y, Math.max(1, (m.horizon.endM - s.month) / 12));
  return Math.max(1, Math.round(y));
}

/**
 * THE MARGIN ON VALUE A BUILD NEEDS, FROM THE FIRM'S OWN TARGET. A developer's
 * profit on cost is the return its equity needs over the months the money is
 * out: the equity's share of the cost compounding at its target for the
 * build and the lease-up (the loan's interest is already in the scheme's
 * cost). A merchant builder at a 22% levered target, 70% of cost borrowed,
 * two and a half years out: 0.3 x (1.22^2.5 - 1) = 19% — the 15-25% profit
 * on cost the trade quotes (NAIOP). [D: the firm's own target and leverage.]
 */
function marginFor(m: FirmMind, R: Rates, years: number): number {
  const ltc = Math.min(m.ltvTarget, 0.9);
  return (1 - ltc) * (Math.pow(1 + R.target, years) - 1);
}

/** Share of a scheme's all-in non-land cost that is hard cost a contractor marks up (value.ts SOFT_COST and CONTINGENCY sit on top of it). */
const HARD_SHARE = 1 / ((1 + SOFT_COST) * (1 + CONTINGENCY));

/** What a finished building is worth to this firm: the market's price if it sells it, its own Gordon if it keeps it. */
function finishedValueTo(s: GameState, m: FirmMind, R: Rates, rec: ParcelRecord, mktValue: number, exitYield: number, b0: number): number {
  if (m.build === "to_sell" || m.build === "none") return mktValue;
  const tau = taxRate(s.econ) * taxBorneShare(rec);
  const gBase = underwrittenGrowthPct(s.econ) / 100;
  const y0 = Math.max(0.01, R.r - gBase);
  const g = gBase + (y0 / (y0 + GROWTH_DECAY)) * b0;
  const own = Math.max(0.01, R.r - g + tau + CAP_PLAN_RATE);
  return mktValue * exitYield / own;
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
    target: R.target * 100, basis: m.basis, ltv: R.a, rate: R.rd * 100, years,
    growth: st ? (st.gBase + st.b0) * 100 : 0,
    letMonths: st ? st.letY * 12 : 0,
    capex: st?.upfront ?? 0,
    noi: st?.stabPre ?? 0,
    ...extra,
  };
}

/** A conversion's scheme on this shell, the same for every firm this month (planReuseAt is the desk's arithmetic). */
const REUSE_MEMO = new WeakMap<GameState, Map<string, ReturnType<typeof planReuseAt>>>();
function reuseScheme(s: GameState, parcels: ParcelTable, bbl: string): ReturnType<typeof planReuseAt> {
  let mm = REUSE_MEMO.get(s);
  if (!mm) { mm = new Map(); REUSE_MEMO.set(s, mm); }
  if (mm.has(bbl)) return mm.get(bbl)!;
  let p: ReturnType<typeof planReuseAt> = null;
  try { p = planReuseAt(s, parcels, bbl, 0); } catch { p = null; }
  mm.set(bbl, p);
  return p;
}

/** The teardown or ground-up scheme a firm would build on this lot, valued at its own numbers. */
function buildPlan(s: GameState, r: Rival, m: FirmMind, rec: ParcelRecord, R: Rates, demo: number): PlanValue | null {
  if (m.build === "none") return null;
  const sc = landRead(rec, s.econ).scheme;
  if (!sc || !(sc.psf > 0) || !(rec.lotArea > 0)) return null;
  const use = sc.use as BuiltClass;
  if (m.box.classes && !m.box.classes.includes(use)) return null;
  const gsf = sc.usable * rec.lotArea;
  const mkt = sc.valuePsf * gsf, nonLandMkt = sc.costPsf * gsf;
  const atTrade = mkt / (1 + DEV_MARGIN) - nonLandMkt;
  if (!(atTrade > 0)) return null;
  // the scheme's wait and carry, per dollar of residual (propmarket landMaxPrice)
  const f = (sc.psf * rec.lotArea) / atTrade;
  const [b0m, b1m] = BUILD_MONTHS[use];
  const letM = leaseUpMonthsOf(s.econ, use, gsf, 0, s.econ.cityVac?.[use] ?? 0.08);
  const years = ((b0m + b1m) / 2 + letM) / 12;
  const margin = marginFor(m, R, years);
  const b0 = growthBelief(s, r, m, use, 0);
  const tau = taxRate(s.econ) * taxBorneShare(rec);
  const exitYield = (s.econ.capRate?.[use] ?? 6.5) / 100 + tau;
  const V = finishedValueTo(s, m, R, rec, mkt, exitYield, b0);
  const nonLand = nonLandMkt * (1 - HARD_SHARE * (1 - m.edge.buildCost));
  const value = f * (V / (1 + margin) - nonLand) - demo;
  if (!(value > 0)) return null;
  const inputs = inputsOf(R, m, m.build === "to_sell" ? years : null, null, {
    scheme: `${use === "multifamily" ? "flats" : use}, ${Math.round(gsf / 1000)}k sf`, margin, capex: demo, letMonths: letM,
    noi: mkt * exitYield,
  });
  return { plan: "redevelop", value, label: label("redevelop", s, inputs), inputs };
}

/**
 * EVERY PLAN THIS FIRM'S MANDATE ALLOWS ON THIS BUILDING OR LOT, valued at its
 * own numbers, best first. Empty when the building is outside its box (a
 * class it does not own, a worn building a core fund would not touch, dirt a
 * fund never buys). `view` is the deal's shared view (bidRound's), or the
 * building at its appraisal when none is given.
 */
export function planValues(s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord, view?: DealView | null): PlanValue[] {
  const m = mindOf(s, r);
  const out: PlanValue[] = [];
  const isLand = rec.class === "land" || !(rec.bldgArea > 0);
  if (isLand) {
    if (m.box.land === "never") return out;
    const R = ratesOf(s, r, m, null);
    const b = buildPlan(s, r, m, rec, R, 0);
    if (b) out.push(b);
    if (m.box.land === "to_bank" || m.box.plans.includes("land_bank")) {
      const v = holdValueFor(s, { id: `${r.id}:mind`, lean: m.outlook.extrapolation, eqPrem: m.premiumPp, ltvCap: m.ltvTarget, fileSpread: spreadAdj(r) }, rec);
      if (v > 0) {
        const inputs = inputsOf(R, m, sellYears(s, m), null, {});
        out.push({ plan: "land_bank", value: v, label: label("land_bank", s, inputs), inputs });
      }
    }
    return out.sort((a, b) => b.value - a.value);
  }
  const k = rec.class as BuiltClass;
  if (m.box.classes && !m.box.classes.includes(k)) return out;
  let v = view ?? null;
  if (!v) {
    const mark = marketAppraisal(s, rec, rec.bbl, undefined, parcels);
    v = dealView(s, rec, rec.bbl, mark);
  }
  if (!v) return out;
  if (!m.box.worn && (v.cond === "worn" || v.cond === "obsolete")) return out;
  const R = ratesOf(s, r, m, v);
  const gBase = underwrittenGrowthPct(s.econ) / 100;
  const b0 = growthBelief(s, r, m, k, v.locG);
  const letY = (v.toLetY ?? 0) * m.edge.leaseMonths;
  const N = sellYears(s, m);
  const sells = N !== null;
  const years = N ?? KEEP_YEARS;
  const saleCost = streetSaleCost(1_000_000, s) / 1_000_000;
  const has = (p: PlanKind) => m.box.plans.includes(p);
  const empty = (v.vacGap ?? 0) > 0.05 * v.stabPre;

  // HOLD / LEASE UP: the building as it is, let at this firm's pace. A
  // mandate with no hold plan (a merchant builder, an opportunity fund) buys
  // a building only for what it can change: empty space to let.
  if (has("hold") || ((has("lease_up_hold") || has("lease_up_sell")) && empty)) {
    const st = streamOf(v, gBase, b0, letY);
    const cap = exitCapOf(s, r, m, rec, v, v.condIdx, years);
    const { P } = solve(st, R, years, sells ? { sell: true, cap, cost: saleCost } : { sell: false });
    const plan: PlanKind = sells ? (has("lease_up_sell") && (empty || !has("hold")) ? "lease_up_sell" : "hold") : (empty && has("lease_up_hold") ? "lease_up_hold" : "hold");
    if (P > 0) {
      const inputs = inputsOf(R, m, N, st, { exitCap: sells ? cap * 100 : undefined });
      out.push({ plan, value: P, label: label(plan, s, inputs), inputs });
    }
  }

  // REPOSITION: catch up the deferred maintenance, then the programmes the plant can still take, and re-let at the better grade
  if (has("reposition")) {
    const ceil = condCeiling(rec, s.month);
    let q = Math.max(v.condIdx, Math.min(CATCHUP_TO, ceil));
    let spend = v.catchUp;
    for (const p of PROGRAMS) {
      const lift = PROGRAM_LIFT[p.id] ?? 0;
      if (!(lift > 0) || q + lift > ceil + 1e-9) continue;
      q += lift;
      spend += programCost(rec, s, p);
    }
    if (q > v.condIdx + 0.05) {
      const stabNew = noiYr(rec, s.econ, condGrade(q), true, q);
      if (stabNew > v.stabPre) {
        const st = streamOf(v, gBase, b0, letY, { stabPre: stabNew, upfront: spend });
        const cap = exitCapOf(s, r, m, rec, v, q, years);
        const { P } = solve(st, R, years, sells ? { sell: true, cap, cost: saleCost } : { sell: false });
        if (P > 0) {
          const inputs = inputsOf(R, m, N, st, { exitCap: sells ? cap * 100 : undefined });
          out.push({ plan: "reposition", value: P, label: label("reposition", s, inputs), inputs });
        }
      }
    }
  }

  // CONVERT: an empty office, shop or shed shell turned into flats (the desk's own conversion, planReuseAt)
  if (has("convert") && k !== "multifamily" && v.noiPre <= 0.25 * v.stabPre) {
    const p = reuseScheme(s, parcels, rec.bbl);
    if (p && p.stabNoi > 0 && p.exitYield > 0) {
      const yrs = p.months / 12;
      const margin = marginFor(m, R, yrs);
      const mkt = p.stabNoi / (p.exitYield / 100);
      const V = finishedValueTo(s, m, R, rec, mkt, p.exitYield / 100, growthBelief(s, r, m, "multifamily", v.locG));
      const cost = p.costTotal + p.interestReserve + p.pointsCost;
      const save = p.hardCost * (1 - m.edge.buildCost);
      const value = V / (1 + margin) - (cost - save);
      if (value > 0) {
        const inputs = inputsOf(R, m, m.build === "to_sell" || sells ? yrs : null, null, { scheme: "flats", margin, capex: cost - save, noi: p.stabNoi });
        out.push({ plan: "convert", value, label: label("convert", s, inputs), inputs });
      }
    }
  }

  // TEAR DOWN AND BUILD: the lot's best scheme, its own margin, less the demolition
  if (has("redevelop")) {
    const b = buildPlan(s, r, m, rec, R, demolitionCost(rec, s));
    if (b) out.push(b);
  }

  // OCCUPY: an owner-occupier takes the empty floors itself (no lease-up, its own fit-out) and keeps the let space's income
  if (has("occupy") && (k === "office" || k === "industrial") && empty) {
    const vacSf = rentableSf(rec) * Math.min(1, (v.vacGap ?? 0) / Math.max(1, v.stabPre));
    const [lo, hi] = TI_ASK[k] ?? TI_ASK.office;
    const fitOut = vacSf * ((lo + hi) / 2) * (s.econ.costIdx ?? 1);
    const st = streamOf(v, gBase, b0, 0, { upfront: v.catchUp + fitOut });
    const { P } = solve(st, R, KEEP_YEARS, { sell: false });
    if (P > 0) {
      const inputs = inputsOf(R, m, null, st, {});
      out.push({ plan: "occupy", value: P, label: label("occupy", s, inputs), inputs });
    }
  }
  return out.sort((a, b) => b.value - a.value);
}

/** The firm's best plan for a building, or null when its mandate has none. */
export function bestPlan(s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord, view?: DealView | null): PlanValue | null {
  return planValues(s, parcels, r, rec, view)[0] ?? null;
}
