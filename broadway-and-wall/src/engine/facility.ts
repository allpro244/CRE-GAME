/**
 * THE PORTFOLIO FACILITY — one loan, many deeds, cross-collateralised and
 * cross-defaulted.
 *
 * Everything else in this game lends against ONE building. That is how a
 * first-time buyer borrows and it is not how anybody with a book borrows. Past
 * a handful of assets an owner stops financing buildings and starts financing a
 * BALANCE SHEET: they pledge a pool, the lender sizes a borrowing base against
 * the pool, and one facility replaces a drawer full of mortgages with different
 * maturities, different lenders and different covenants.
 *
 * WHY A LENDER PAYS UP FOR A POOL, which is the whole reason the instrument
 * exists. A single-asset loan is exposed to one building's tenant, one roof and
 * one submarket; the lender prices the tail. Twelve buildings across four
 * classes cannot all go dark in the same quarter, so the same coverage carries
 * more debt at the same risk of loss. That is not a bonus for being big — it is
 * the arithmetic of a narrower loss distribution, and this file computes it from
 * the pool the player actually pledges rather than asserting it:
 *
 *   `poolQuality` measures concentration the same way `collateralHaircut`
 *   measures tenant concentration one level down — a Herfindahl index over
 *   value by building, and a second one over class. A pool of one is a
 *   mortgage with extra paperwork and gets nothing. A pool of fifteen across
 *   four classes gets the full premium.
 *
 * WHAT IT COSTS, and every one of these is a real term in a real facility:
 *
 *   CROSS-DEFAULT      the covenants are tested on the POOL. One building
 *                      going dark cannot breach anything on its own — that is
 *                      the point — but a pool-wide breach traps the cash flow
 *                      of every building in it at once. You have swapped a
 *                      series of small, separable failures for one large,
 *                      simultaneous one.
 *   RELEASE PREMIUM    to sell a pledged building you must repay more than its
 *                      share of the loan — 115% here, which is the market
 *                      convention for a release price on a crossed pool. The
 *                      lender is protecting the quality of what is left, and
 *                      the effect on you is that your portfolio has become
 *                      harder to take apart than it was to put together.
 *   RECOURSE           a bank facility is signed personally. There is no
 *                      handing back the keys on this one.
 *   THE PAYOFF         pledging a mortgaged building repays that mortgage out
 *                      of the proceeds, prepayment penalties and all. On paper
 *                      that is often what kills the deal, and it should.
 *
 * WHERE THE MONEY IS BOOKED. Fees, points and prepayment penalties are an
 * expense and go to `debtSvc` like every other financing cost. Principal that
 * merely replaces the mortgages paid off at the table is a wash. Principal
 * that lands in the operating account (a cash-out draw) is booked to
 * `borrowed`, the same inflow bucket a cash-out refinance uses — so
 * conserve's identity can see it. Voluntary paydowns (release, repay, a
 * smaller refinance) are the same bucket, negative: principal repaid is not an
 * expense (types.ts logPrincipal). Monthly amortisation stays in `debtSvc`.
 *
 * SO THE DECISION IS A REAL ONE. More proceeds, a lower coupon, one maturity
 * and one payment — against illiquidity, a single point of failure and your
 * own signature. That is the trade every owner who has ever signed one has
 * made, and it is why the ones who signed it in 2006 are a cautionary tale and
 * the ones who signed it in 2011 are a case study.
 */
import type { ParcelTable } from "@/data/types";
import type { ParcelRecord } from "@/data/types";
import type { BuiltClass, Exit, GameState, Holding } from "./types";
import { logBooks, logPrincipal, monthLabel, cloneState, poolDeedLedger, moveDeposit, closeDeedLedger } from "./types";
import { depositsOn, settleDeedPayablesAtExit } from "./leasing";
import { transferGroundLeaseOffBook } from "./actions";
import { leaveDeedCond, ownedHoldingNoiYr, ownedHoldingValue, ownedMonthlyNoi, resolveRec } from "./value";
import { PRODUCTS, productById, bumpLenderRel, noteLoanClosed, windowOpen, quote, statedLtv, stackPayoff } from "./debt";
import { shortIndexOf } from "./market";
import { sponsorStanding, markSponsor } from "./sponsor";
import { foreclosureSale } from "./propmarket";
import { conveyForeclosed } from "./rivals";
import { chargeLenderLoss } from "./lenders";
import { firmShort } from "./firm";
import { fundCashNeed, fundableNow, spendable } from "./credit";
import { money } from "./money";
import { monthlyPayment, scheduledPayment } from "./amortize";
import { consentFor } from "./vehicles";

/** Facility money in news copy — never "$0.03M" for a $30k shortfall. */
function dollars(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return `${money(n)}`;
  if (a >= 1_000) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n).toLocaleString()}`;
}


/**
 * THE FACILITY PAYMENT — one function, four callers.
 *
 * The quote card solved its borrowing base off one expression of this, the
 * closing wrote another, and the monthly tick a third. Three copies of one
 * quantity is how a card and a close come to disagree, and on a pool the
 * disagreement is the whole decision: the coverage covenant is struck against
 * this number the month after you sign it.
 *
 * `ioMLeft` is months of interest-only REMAINING — the tick passes what is left
 * of the IO window, the quote passes the product's whole IO period, and both
 * mean the same thing: is this month's cheque interest, or interest and
 * principal.
 */
export function facilityPmt(principal: number, ratePct: number, ioMLeft: number, amortYears: number): number {
  return scheduledPayment(principal, ratePct, ioMLeft > 0, amortYears);
}

/** The same payment per dollar of balance, unrounded — what the coverage test solves against. */
export function facilityPmtPerDollar(ratePct: number, ioMLeft: number, amortYears: number): number {
  return ioMLeft > 0 ? ratePct / 100 / 12 : monthlyPayment(1, ratePct, amortYears);
}

/**
 * WHAT A GIVEN DRAW WOULD ACTUALLY COST AND COVER — the two facts a borrower
 * needs before signing a pool, and the two the desk never printed.
 *
 * Coverage is struck here exactly as `facilityMetrics` strikes the live covenant
 * — today's pool NOI over twelve of this month's cheques — so the number on the
 * card before you sign and the number the lender tests you against afterwards
 * are the same arithmetic. Anything else and the borrower is being shown a
 * decision that is not the decision they are taking.
 */
export function facilityDrawTerms(
  draw: number, ratePct: number, ioMLeft: number, amortYears: number, noi: number, value: number,
): { monthlyPmt: number; annualDs: number; dscr: number; ltv: number } {
  const monthlyPmt = facilityPmt(draw, ratePct, ioMLeft, amortYears);
  const annualDs = monthlyPmt * 12;
  return {
    monthlyPmt, annualDs,
    dscr: annualDs > 0 ? noi / annualDs : 0,
    ltv: value > 0 ? draw / value : 0,
  };
}

/**
 * WHAT A RELEASE COSTS, as a multiple of the released building's allocated
 * share of the balance. 115% is the ordinary release price on a crossed pool —
 * the lender takes back more than the asset's share so that every sale
 * IMPROVES the coverage on what remains, which is the entire reason the clause
 * exists. It is also the number that makes a facility a decision rather than a
 * free upgrade: your book is no longer something you can sell one building at
 * a time without thinking about it.
 *
 * [S~: release prices run 110-125% of the allocated loan amount — CMBS
 * portfolio loans tier 105-125% (Academy Securities CMBS credit note), land
 * and construction loans 115-125%. 1.15 is the middle.]
 */
export const RELEASE_PREMIUM = 1.15;

/** How long a breach can run before the facility is accelerated. */
export const FACILITY_CURE_M = 12;

/**
 * The smallest pool anybody will paper as a facility: two buildings. There
 * is no dollar minimum (owner, 2026-11-12): it was a flat $5M for every desk,
 * from no source, and shut every small sponsor out of pooling (ten
 * buildings, a $2.9M base, no quote).
 */
export const FACILITY_MIN_ASSETS = 2;

/**
 * HOW CONCENTRATED THE POOL IS, and therefore how much of the pooling benefit
 * the borrower has actually earned.
 *
 * Two Herfindahl indices, because there are two ways a "portfolio" can fail to
 * be one. `hhiValue` over the buildings catches a pool that is one tower and
 * four sheds — sell the tower's tenant and the pool is gone. `hhiClass` over
 * office/retail/industrial/flats catches four office towers, which is one bet
 * spelled four times. Both run 0..1, where 1 is everything in one place.
 *
 * The score is the average of the two complements, so a pool has to be spread
 * BOTH ways to earn the whole premium — which is what a credit committee
 * actually asks and why nobody gets a portfolio advance rate on four identical
 * buildings on the same street.
 */
export function poolQuality(
  s: GameState, parcels: ParcelTable, bbls: string[],
): { score: number; hhiValue: number; hhiClass: number; classes: number; value: number; noi: number; why: string } {
  let value = 0, noi = 0;
  const byBldg: number[] = [];
  const byClass = new Map<string, number>();
  for (const bbl of bbls) {
    const h = s.holdings[bbl];
    const rec = resolveRec(parcels, s, bbl);
    if (!h || !rec) continue;
    const v = ownedHoldingValue(s, parcels, h);
    if (v <= 0) continue;
    value += v;
    noi += ownedHoldingNoiYr(s, parcels, h);
    byBldg.push(v);
    const cls = (rec.class as BuiltClass) ?? "office";
    byClass.set(cls, (byClass.get(cls) ?? 0) + v);
  }
  if (value <= 0) {
    return { score: 0, hhiValue: 1, hhiClass: 1, classes: 0, value: 0, noi: 0, why: "nothing to pledge" };
  }
  const hhiValue = byBldg.reduce((a, v) => a + Math.pow(v / value, 2), 0);
  const hhiClass = [...byClass.values()].reduce((a, v) => a + Math.pow(v / value, 2), 0);
  const score = Math.max(0, Math.min(1, ((1 - hhiValue) + (1 - hhiClass)) / 2));
  const top = Math.max(...byBldg) / value;
  const why = byBldg.length < FACILITY_MIN_ASSETS
    ? `a pool of ${byBldg.length} is not a pool`
    : top > 0.45 ? `one building is ${(top * 100).toFixed(0)}% of the collateral`
    : byClass.size === 1 ? `every building in it is ${[...byClass.keys()][0]}`
    : `${byBldg.length} buildings across ${byClass.size} class${byClass.size === 1 ? "" : "es"}`;
  return { score, hhiValue, hhiClass, classes: byClass.size, value, noi, why };
}

export interface FacilityQuote {
  lender: string;
  /** The product as the single-building desk names it, so two quotes from one bank are told apart. */
  label: string;
  productId: string;
  floating: boolean;
  bench: "short" | "long";
  /** Over the bench, for floating paper's monthly reset. */
  spread: number;
  recourse: boolean;
  ratePct: number;
  /** The borrowing base: the most this desk will advance against this pool. */
  base: number;
  /** ...and which of the three tests produced it. */
  binding: string;
  maxLTV: number;
  minDSCR: number;
  advance: number;          // the pool advance rate actually applied
  spreadCut: number;        // basis points off the single-asset coupon
  amortYears: number;
  termM: number;
  ioM: number;
  points: number;
  /**
   * WHAT IT COSTS TO CARRY, per dollar drawn — the number the coverage test was
   * solved from, handed to the screen so the debt service and the DSCR a
   * borrower is shown before signing are the ones the covenant will use after.
   * They were computed here and thrown away, which is why the pool's payment
   * and its coverage were the two facts a facility never told you.
   */
  pmtPerDollar: number;
  /** …and the monthly cheque at the full borrowing base, for the card. */
  monthlyPmtAtBase: number;
  /** Pool coverage at the full base. Below `minDSCR` the loan opens in breach. */
  dscrAtBase: number;
  /** What has to be repaid out of the proceeds before a penny reaches you. */
  payoff: number;
  penalties: number;
  fees: number;
  netToYou: number;
  quality: ReturnType<typeof poolQuality>;
  available: boolean;
  why?: string;
}

/**
 * The desks that will write a facility at all. A conduit securitises single
 * assets and a mezzanine desk sits behind somebody; a POOL is balance-sheet
 * lending and it is the banks and the life company who do it.
 */
// THE SAME MENU A BUILDING GETS, LESS WHAT DOES NOT WRITE A POOL. This read
// ["savings", "harbor", "life"] — and there is no product "life" (the life
// company's id is "pelican"), so a pool got two fixed bank loans while one of
// its own buildings could choose from eleven. A portfolio is written by the
// banks (fixed or floating), by the life company, by CMBS as a single-borrower
// pool, and by the agencies when every building is apartments. The debt fund's
// bridge, mezzanine and land loans stay single-asset.
const FACILITY_DESKS = ["harbor", "savings", "savings25", "pelican", "ashford", "bowline", "conduit", "harborFloat", "savingsFloat", "agencyArm", "agencyFixed"];

/**
 * THE BORROWING BASE. Three tests on the POOL, and the smallest one binds —
 * exactly the three a single-asset desk runs, one level up:
 *
 *   ADVANCE RATE   the desk's own maxLTV, plus up to six points for a pool
 *                  that is genuinely diversified. Six is the observed spread
 *                  between a one-off mortgage and a pool facility on the same
 *                  collateral, and it is scaled by `poolQuality` so it is
 *                  earned rather than granted.
 *   COVERAGE       pool NOI against the payment the loan would carry, at the
 *                  desk's minimum DSCR. Solved on the actual annuity rather
 *                  than a coupon approximation, because a 25-year amortisation
 *                  costs a great deal more than its interest.
 *   DEBT YIELD     pool NOI over the loan. The test that does not care what
 *                  anybody thinks the buildings are worth, which is why it is
 *                  the one that binds at the top of a cycle.
 */
export function facilityQuotes(s: GameState, parcels: ParcelTable, bbls: string[]): FacilityQuote[] {
  const q = poolQuality(s, parcels, bbls);
  const out: FacilityQuote[] = [];
  // What it costs to clear the existing paper off the pledged deeds. A
  // facility takes a first lien on everything in the pool, so anything already
  // mortgaged gets repaid at the closing — penalty and all.
  let payoff = 0, penalties = 0;
  for (const bbl of bbls) {
    const h = s.holdings[bbl];
    if (!h) continue;
    const stack = stackPayoff(h, s.month, s.econ);
    payoff += stack.balance;
    penalties += stack.penalty;
  }
  // Replacing a live facility pays the whole pool off at the table, then the
  // new paper attaches. Allocated shares would double-count nothing — pledged
  // deeds have no mortgage — but omitting the facility balance would quote a
  // cash-out that is not there.
  if (s.facility) payoff += s.facility.balance;
  const st = sponsorStanding(s);
  for (const id of FACILITY_DESKS) {
    const p = PRODUCTS.find((x) => x.id === id);
    if (!p) continue;
    const open = windowOpen(s, p);
    // ONE UNDERWRITING MODEL. The coupon comes from `quote` — the same
    // function that prices every other loan in the game, carrying the index,
    // the credit window, this desk's own balance sheet, your record and your
    // relationship with them — and the pool discount comes off the top of it.
    // Recomputing a rate here would be the second answer to a quantity that
    // already has one.
    const single = quote(s, p, q.value, q.noi, undefined);
    // a program that lends on one class lends on a pool only if every
    // building in it is that class (the agencies: apartments)
    const offClass = p.classes
      ? bbls.find((b) => { const r = resolveRec(parcels, s, b); return !!r && !p.classes!.includes(r.class); })
      : undefined;
    const bench = p.floating ? shortIndexOf(s.econ) : s.econ.indexRate;
    const spreadCut = 0.35 * q.score;                       // up to 35bp, earned
    const ratePct = +Math.max(0.5, single.ratePct - spreadCut).toFixed(2);
    // The pool premium, earned, on the ADVANCE RATE — which is the desk's
    // `ltv`, not its covenant `maxLTV`, and it is cut by the cycle and by your
    // own record exactly as it is on a single building. At score 0 this is a
    // mortgage with extra paperwork and gets nothing.
    const advance = Math.min(0.85,
      statedLtv(s, p).ltv * (1 - st.advanceCut) + 0.06 * q.score);
    const byLtv = advance * q.value;
    // Coverage: the balance whose level payment pool NOI covers minDSCR times.
    const pmtPerDollar = facilityPmtPerDollar(ratePct, p.ioM, p.amortYears);
    const byDscr = q.noi > 0 ? q.noi / 12 / (p.minDSCR * pmtPerDollar) : 0;
    // Debt yield. A facility is underwritten to a floor on income per dollar
    // lent, and a pool does not get a better one than a building — the
    // diversification shows up in the advance rate, not in the income test.
    const MIN_DY = 0.085;
    const byDy = q.noi > 0 ? q.noi / MIN_DY : 0;
    const base = Math.max(0, Math.floor(Math.min(byLtv, byDscr, byDy)));
    const binding = base === Math.floor(byLtv) ? "advance rate"
      : base === Math.floor(byDscr) ? "coverage" : "debt yield";
    const points = Math.round(base * p.points);
    const fees = Math.round(base * 0.01) + points;
    const n = bbls.filter((b) => s.holdings[b]).length;
    // The desk that accelerated has called its money; it does not write a
    // take-out of its own default. Every other desk can, right up to the sale.
    const caller = s.facility?.accelM !== undefined && s.facility.lender === p.lender;
    const why = caller ? `${p.lender} accelerated this facility and will not rewrite it — another desk has to take it out.`
      : n < FACILITY_MIN_ASSETS
      ? `${p.label} will not paper a pool of ${n}. Pledge at least ${FACILITY_MIN_ASSETS} buildings.`
      : offClass ? `${p.label.split(" · ")[0]} lends on ${p.classes!.join(", ")} only, and this pool is not all ${p.classes!.join(", ")}.`
      : !open ? `${p.label} has stopped writing new paper this cycle.`
      : undefined;
    const atBase = facilityDrawTerms(base, ratePct, p.ioM, p.amortYears, q.noi, q.value);
    out.push({
      lender: p.lender, label: p.label, productId: p.id, ratePct, base, binding,
      floating: !!p.floating, bench: p.floating ? "short" : "long", spread: +(ratePct - bench).toFixed(2), recourse: p.recourse ?? true,
      maxLTV: p.maxLTV, minDSCR: p.minDSCR, advance, spreadCut,
      amortYears: p.amortYears, termM: p.termM, ioM: p.ioM, points: p.points,
      pmtPerDollar,
      monthlyPmtAtBase: atBase.monthlyPmt,
      dscrAtBase: atBase.dscr,
      payoff, penalties, fees,
      netToYou: base - payoff - penalties - fees,
      quality: q,
      available: !why,
      why,
    });
  }
  return out.sort((a, b) => b.netToYou - a.netToYou);
}

/**
 * SIGN IT. The proceeds clear every mortgage on the pledged deeds, the fees
 * and the prepayment penalties come off the top, and whatever is left is
 * yours.
 *
 * `lev` is the dial: a borrower is not obliged to draw the whole base, and on
 * a facility the sensible ones do not — the covenant is tested against what
 * you drew, so the room you leave is the room you have when the market turns.
 */
export function openFacility(
  s: GameState, parcels: ParcelTable, bbls: string[], productId: string, lev = 1,
): { s: GameState; err?: string } {
  // A live facility is not a wall — the player refinances the book: keep the
  // crossed deeds, add free-and-clear or separately mortgaged ones, and the
  // old paper is repaid at the table. That is how a portfolio refinance works.
  const pool = bbls.filter((b) => s.holdings[b]);
  if (pool.length < FACILITY_MIN_ASSETS) return { s, err: `Pledge at least ${FACILITY_MIN_ASSETS} buildings.` };
  const quotes = facilityQuotes(s, parcels, pool);
  const qt = quotes.find((x) => x.productId === productId);
  if (!qt) return { s, err: "That lender does not offer facilities." };
  if (!qt.available) return { s, err: qt.why ?? "That desk will not quote this pool." };
  const draw = Math.floor(qt.base * Math.max(0.1, Math.min(1, lev)));
  if (!(draw > 0)) return { s, err: "The pool supports no draw." };
  const points = Math.round(draw * qt.points);
  const fees = Math.round(draw * 0.01) + points;
  const cost = qt.payoff + qt.penalties + fees;
  // The proceeds pay the old loans, penalties and fees at the table; only a
  // shortfall is the borrower's, and the revolver funds it like any cheque.
  if (cost > draw && spendable(s, parcels).total < cost - draw) {
    return { s, err: `Proceeds do not repay existing loans: ${money((cost - draw))} short after ${money(qt.penalties)} prepayment penalties.` };
  }
  const next: GameState = cloneState(s);
  // Settle the table before the pledges move, so the revolver's room is the
  // room the refusal above was tested against.
  if (draw >= cost) next.cash += draw - cost;
  else fundCashNeed(next, parcels, cost - draw);
  const replacing = !!next.facility;
  if (next.facility) next.facility = undefined;
  // Clear the deeds. The mortgages are repaid at the closing table out of the
  // facility's proceeds, which is why the principal does not touch the ledger:
  // it is one lender's balance replacing another's, and no expense happens.
  for (const bbl of pool) {
    const h = next.holdings[bbl];
    if (h?.loan) {
      bumpLenderRel(next, productById(h.loan.product).lender, 0.4);
      h.loan = null;
    }
    // Mezz is repaid at the same closing — a facility is a first lien on the
    // pool and will not sit behind Cordage junior.
    if (h?.mezz) {
      bumpLenderRel(next, h.mezz.holder ?? "Cordage Debt Partners", 0.3);
      h.mezz = null;
    }
    // A building cannot be in a workout and in a facility: the file is settled
    // by the payoff, because the loan it was filed against no longer exists.
    if (next.workouts?.[bbl]) delete next.workouts[bbl];
  }
  const io = qt.ioM;
  const pmt = facilityPmt(draw, qt.ratePct, io, qt.amortYears);
  next.facility = {
    bbls: [...pool],
    balance: draw,
    ratePct: qt.ratePct,
    ...(qt.floating ? { floating: true, spread: qt.spread, bench: qt.bench } : {}),
    lender: qt.lender,
    productId: qt.productId,
    originM: next.month,
    maturityM: next.month + qt.termM,
    ioUntilM: next.month + io,
    amortYears: qt.amortYears,
    monthlyPmt: pmt,
    minDSCR: qt.minDSCR,
    maxLTV: qt.advance,
    recourse: qt.recourse,
    drawn: draw,
  };
  // A crossed pool's debt is not any one building's debt, so from here on no
  // deed in it can report its own equity multiple — see DeedLedger.pooled.
  for (const b of pool) poolDeedLedger(next, b);
  // Fees and prepayment penalties are an expense. Principal that replaces
  // old mortgages is a wash on cash once those mortgages are paid off at the
  // table; any surplus that lands in the operating account is a cash-out
  // draw and belongs in `borrowed`, the same bucket a cash-out refinance uses.
  // conserve's identity used to be blind to both.
  logBooks(next, "debtSvc", fees + qt.penalties);
  // Signed: a cash-out is +, a facility smaller than the loans it repays is −.
  logPrincipal(next, draw - qt.payoff);
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Facility ${replacing ? "refinanced" : "closed"} · ${qt.lender} · $${(draw / 1e6).toFixed(1)}M across ${pool.length} buildings at `
      + `${qt.ratePct.toFixed(2)}% — ${qt.quality.why}. `
      + (qt.payoff > 0 ? `$${(qt.payoff / 1e6).toFixed(1)}M of existing loans repaid` + (qt.penalties > 0 ? `, ${money(qt.penalties)} prepayment penalties. ` : ". ") : "")
      + `Cross-collateralized, with your personal guarantee.`,
  });
  return { s: next };
}

/** A pledged building's share of the balance, allocated by value. */
export function allocatedAmount(s: GameState, parcels: ParcelTable, bbl: string): number {
  const f = s.facility;
  if (!f || !f.bbls.includes(bbl)) return 0;
  let tot = 0, mine = 0;
  for (const b of f.bbls) {
    const h = s.holdings[b];
    const rec = resolveRec(parcels, s, b);
    if (!h || !rec) continue;
    const v = ownedHoldingValue(s, parcels, h);
    tot += v;
    if (b === bbl) mine = v;
  }
  return tot > 0 ? Math.round(f.balance * (mine / tot)) : 0;
}

/**
 * WHAT IT COSTS TO TAKE A BUILDING BACK OUT. The allocated share at the
 * release premium — and the balance comes down by what you pay, so a release
 * is a paydown and not a fee. The premium is the part that hurts: you are
 * repaying more than the building was carrying, so every release deleverages
 * the pool and leaves you with less debt than you wanted on the buildings you
 * kept. That asymmetry is the clause working as intended.
 */
export function releaseCost(s: GameState, parcels: ParcelTable, bbl: string): number {
  const alloc = allocatedAmount(s, parcels, bbl);
  return Math.min(s.facility?.balance ?? 0, Math.round(alloc * RELEASE_PREMIUM));
}

/** Take a deed out of the pool by paying the release price in cash. */
export function releaseFromFacility(s: GameState, parcels: ParcelTable, bbl: string): { s: GameState; err?: string } {
  const f = s.facility;
  if (!f || !f.bbls.includes(bbl)) return { s, err: "That building is not pledged." };
  if (f.bbls.length <= FACILITY_MIN_ASSETS && f.balance > 0) {
    return { s, err: `A facility needs at least ${FACILITY_MIN_ASSETS} deeds behind it. Repay the balance to unwind it.` };
  }
  const price = releaseCost(s, parcels, bbl);
  // A release is what a sponsor pays at a closing table to hand over clean
  // title, and no sponsor lets that closing fail over a thin operating account
  // while the revolver is open — the sale proceeds land the same month. The
  // premium, the three-deed floor and the deleveraging are all untouched: this
  // only stops the refusal that no principal would accept.
  const room = spendable(s, parcels);
  if (room.total < price) {
    return {
      s,
      err: `Facility release price is ${money(price)}; available `
        + `${money(room.total)} (${money(room.cash)} cash, `
        + `${money(room.line)} on the line).`,
    };
  }
  const next: GameState = cloneState(s);
  const nf = next.facility!;
  // Every dollar of the release price comes off the facility's balance:
  // principal repaid, not a cost of the debt (logPrincipal).
  const paid = fundCashNeed(next, parcels, price);
  logPrincipal(next, -paid);
  nf.balance = Math.max(0, nf.balance - paid);
  nf.bbls = nf.bbls.filter((b) => b !== bbl);
  const rec = resolveRec(parcels, next, bbl);
  next.news.unshift({
    q: next.month, kind: "info",
    text: `Facility release · ${rec?.address ?? bbl} · ${money(paid)} `
      + `(allocated share + ${Math.round((RELEASE_PREMIUM - 1) * 100)}%). Balance $${(nf.balance / 1e6).toFixed(1)}M.`,
  });
  if (nf.balance <= 0) {
    delete next.facility;
    next.news.unshift({ q: next.month, kind: "deal", text: "The facility is repaid and the deeds are unencumbered." });
  }
  return { s: next };
}

/**
 * ORIGINATION COST AT A GIVEN DRAW — one point of fee plus the desk's points.
 * The card quotes this at the base, the close charges it at the draw, and the
 * refinancing charges it again on the rolled balance. Same formula every time.
 */
function facilityFees(draw: number, points: number): number {
  return Math.round(draw * 0.01) + Math.round(draw * points);
}

/**
 * ROLL THE POOL ONTO NEW PAPER. Same deeds, same cross-default, new terms.
 *
 * Returns the dollars taken out of liquidity (fees, plus any paydown when the
 * new base is smaller than the old balance) WITHOUT booking them, because the
 * two callers book on different lines: the monthly tick reports its cash to
 * `sim` which puts it on `debtSvc`, and the player action books it here. A
 * cash-out above the old balance is an inflow either way and is booked to
 * `borrowed` on the spot — the same bucket `openFacility` uses, so conserve's
 * identity can see it.
 */
function takeFacilityRoll(
  s: GameState, parcels: ParcelTable, qt: FacilityQuote, draw: number,
): { spent: number; cashOut: number; oldBal: number; oldRate: number; oldLender: string } {
  const f = s.facility!;
  const q = s.month;
  const oldBal = f.balance, oldRate = f.ratePct, oldLender = f.lender;
  const fees = facilityFees(draw, qt.points);
  // CLOSING COSTS COME OUT OF THE PROCEEDS. At a real closing the settlement
  // statement nets the new loan against the old payoff and the fees and points,
  // and only the difference changes hands: the borrower wires in a shortfall or
  // receives the surplus. Charging the fee to the operating account first, and
  // crediting the cash-out after, refused a cash-out refinance to a firm with
  // millions of new proceeds on the table because it could not front the fee
  // (owner report, 2026-12-04). `spent` is the borrower's cheque, `cashOut`
  // what lands in the account; at most one is non-zero. Booking is the
  // caller's: fees to debtSvc, `draw - oldBal` to borrowed.
  const net = draw - oldBal - fees;
  const cashOut = Math.max(0, net);
  const spent = net < 0 ? fundCashNeed(s, parcels, -net) : 0;
  if (cashOut > 0) s.cash += cashOut;
  // The old desk is repaid in full and remembers it; the new one opens a file.
  bumpLenderRel(s, oldLender, 0.4);
  bumpLenderRel(s, qt.lender, 2);
  s.creditRec = noteLoanClosed(s, s.creditRec, qt.termM);   // new paper is a loan closed (step 9.08b)
  // The new lender takes a lien on what is actually there. A deed that left the
  // book by any route cannot stand behind the new paper — the same sweep
  // `tickFacility` runs at the top of every month.
  f.bbls = f.bbls.filter((b) => s.holdings[b]);
  f.balance = draw;
  f.drawn = draw;
  f.ratePct = qt.ratePct;
  f.floating = qt.floating || undefined; f.spread = qt.floating ? qt.spread : undefined; f.bench = qt.floating ? qt.bench : undefined;
  f.lender = qt.lender;
  f.productId = qt.productId;
  f.originM = q;
  f.maturityM = q + qt.termM;
  f.ioUntilM = q + qt.ioM;
  f.amortYears = qt.amortYears;
  f.monthlyPmt = facilityPmt(draw, qt.ratePct, qt.ioM, qt.amortYears);
  f.minDSCR = qt.minDSCR;
  // The covenant ceiling is the ADVANCE RATE, exactly as `openFacility` stores
  // it — retesting a refinanced pool against `product.maxLTV` instead would
  // silently move the wall the moment the paper rolled.
  f.maxLTV = qt.advance;
  f.recourse = qt.recourse;
  // New paper, and the defaults on the old paper died with it: the balance the
  // new desk underwrote is the balance it just funded. Anything unresolved would
  // have stopped the underwriting above.
  f.arrearsMs = 0;
  delete f.breachedSince;
  delete f.sweep;
  delete f.accelM;
  delete f.noticedM;
  // Stamped so the inbox says the pool renewed, once, in the month it happened.
  (f as { renewedM?: number }).renewedM = q;
  return { spent, cashOut, oldBal, oldRate, oldLender };
}

/**
 * THE POOL'S OWN REFINANCING DESK.
 *
 * There was none. `openFacility` refuses while a facility exists and
 * `refiQuotes` marks every product unavailable on a pledged deed, so the only
 * exit from a crossed pool was paying the whole balance in cash — and at
 * maturity the engine accelerated in the tick the loan came due. A borrower
 * with a performing pool and a lender who will write it is not in default, and
 * that is what this function is: re-underwrite the SAME pool at today's rates
 * and values through `facilityQuotes`, so the three tests the new balance must
 * clear are the same three the original close cleared.
 *
 * `lev` scales the new draw off the base the way the opening slider does. Below
 * the old balance it is a paydown out of liquidity; above it, cash out.
 */
export function refinanceFacility(
  s: GameState, parcels: ParcelTable, productId: string, lev = 1,
): { s: GameState; err?: string; msg?: string } {
  const f = s.facility;
  if (!f) return { s, err: "No facility to refinance." };
  const pool = f.bbls.filter((b) => s.holdings[b]);
  const quotes = facilityQuotes(s, parcels, pool);
  const qt = quotes.find((x) => x.productId === productId);
  if (!qt) return { s, err: "That lender does not offer facilities." };
  if (!qt.available) return { s, err: qt.why ?? "That desk will not quote this pool today." };
  const draw = Math.floor(qt.base * Math.max(0.1, Math.min(1, lev)));
  if (!(draw > 0)) return { s, err: "The pool supports no draw." };
  const fees = facilityFees(draw, qt.points);
  // Only the shortfall after the new proceeds is the borrower's to fund
  // (takeFacilityRoll nets the fees against the draw).
  const need = Math.max(0, f.balance + fees - draw);
  const room = spendable(s, parcels);
  if (room.total < need) {
    return {
      s,
      err: `Closing needs ${money(need)} from you — ${money(fees)} of fees and points`
        + (f.balance > draw ? ` plus a ${money((f.balance - draw))} paydown (${qt.lender} sizes $${(draw / 1e6).toFixed(1)}M vs $${(f.balance / 1e6).toFixed(1)}M balance)` : ` less ${money(draw - f.balance)} of new proceeds`)
        + `. Available ${money(room.total)}.`,
    };
  }
  const terms = facilityDrawTerms(draw, qt.ratePct, qt.ioM, qt.amortYears, qt.quality.noi, qt.quality.value);
  const next: GameState = cloneState(s);
  const r = takeFacilityRoll(next, parcels, qt, draw);
  // Fees are the cost; the change in the balance is principal (+ cash out,
  // - paydown). Cash moved by r.cashOut - r.spent = draw - oldBal - fees when
  // the shortfall cleared in full; any part that did not clear is fee unpaid.
  const unfunded = Math.max(0, (r.oldBal + fees - draw) - r.spent);
  const feeBooked = Math.max(0, fees - unfunded);
  if (feeBooked > 0) logBooks(next, "debtSvc", feeBooked);
  logPrincipal(next, draw - r.oldBal);
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Facility refinanced · ${qt.lender} · $${(draw / 1e6).toFixed(1)}M across ${pool.length} buildings at `
      + `${qt.ratePct.toFixed(2)}% for ${Math.round(qt.termM / 12)} years (was ${r.oldRate.toFixed(2)}%). `
      + `$${Math.round(terms.monthlyPmt / 1000)}K/month, ${terms.dscr.toFixed(2)}x DSCR vs ${qt.minDSCR.toFixed(2)}x covenant`
      + (r.cashOut > 0 ? `, ${money(r.cashOut)} cash out.` : ".")
      + ` Still cross-collateralized and guaranteed.`,
  });
  return {
    s: next,
    msg: r.cashOut > 0
      ? `Refinanced at ${qt.ratePct.toFixed(2)}% — ${money(r.cashOut)} out.`
      : `Refinanced at ${qt.ratePct.toFixed(2)}%, due ${monthLabel(next.month + qt.termM)}.`,
  };
}

/**
 * THE LENDER'S OWN RENEWAL TEST, at the full outstanding balance.
 *
 * A performing loan renewing at maturity is what happens in life — the desk has
 * twelve years of payment history and would rather roll it than take the
 * collateral. A desk renewing a loan that FAILS its coverage and leverage tests
 * is not; that is the refinancing cliff, and it is one of the named reasons this
 * business is hard. So the split is exactly that and nothing softer: if some
 * desk's borrowing base covers the whole balance plus the closing costs, take
 * the cheapest of them automatically and say so. If none does, the pool does not
 * quietly renew at a fake number — it gets the cure window below.
 *
 * `facilityQuotes` is the underwriting; nothing here bypasses it.
 */
function renewalMarket(s: GameState, parcels: ParcelTable): { best: FacilityQuote | null; base: number } {
  const f = s.facility!;
  const pool = f.bbls.filter((b) => s.holdings[b]);
  // A pool that has shrunk below the smallest anybody papers is not a facility
  // any more, and no desk will re-document it at any price.
  if (pool.length < FACILITY_MIN_ASSETS) return { best: null, base: 0 };
  const open = facilityQuotes(s, parcels, pool).filter((x) => x.available);
  // What today's market will advance against this pool at all — the number the
  // gap is named against when nothing clears.
  const base = open.length ? Math.max(...open.map((x) => x.base)) : 0;
  // A ROLL IS SIZED ON THE BALANCE, NOT ON THE BALANCE PLUS THE FEE.
  //
  // This asked each desk to advance the outstanding balance AND the cost of
  // writing it, and refused the renewal when it could only manage the balance.
  // But the fee is not advanced — the borrower writes that cheque, which is
  // exactly what `takeFacilityRoll` does two lines later. So the test failed by
  // its own fee on the commonest case there is: a pool whose balance was sized
  // off this same underwriting, which therefore quotes at exactly the balance
  // and never a dollar more.
  //
  // What that cost the owner was not a missed renewal, it was the whole firm.
  // The refusal fell through to "retire it out of liquidity", so a performing
  // pool with two desks bidding 4.74% and 4.93% against it emptied the
  // operating account and drew the revolver to the floor — measured on a
  // $5.631M facility: cash $2.000M to zero, $3.643M drawn on the line, term
  // debt in the fives swapped for a callable line at index + 400. The owner
  // reported it as "it draws my line of credit and the debt is still there",
  // and from where they were sitting that is precisely what happened.
  const clears = open.filter((x) => x.base >= f.balance);
  // Best-priced, not first-on-a-list: the borrower takes the lowest coupon that
  // will actually write the whole balance.
  return { best: clears.length ? clears.reduce((a, b) => (b.ratePct < a.ratePct ? b : a)) : null, base };
}

/**
 * Pay the balance down — out of cash first, then the line if the owner says so.
 *
 * This used to refuse the line outright, on the argument that the facility is
 * term debt in the fives and the line is index plus 400, so drawing it to
 * repay the facility is worse money. That is usually true and it is the
 * owner's call, not the engine's: a sponsor whose pool is swept and short of
 * its covenant, or accelerated with a receiver three months out, is exactly
 * the sponsor who should be drawing the revolver, and refusing it left them
 * watching the pool go with the line untouched. The automatic cure in
 * `tickFacility` still pays from cash only.
 */
export function repayFacility(
  s: GameState, amount: number, parcels?: ParcelTable, useLine = false,
): { s: GameState; err?: string } {
  const f = s.facility;
  if (!f) return { s, err: "No facility." };
  const want = Math.min(Math.floor(Math.max(0, amount)), f.balance);
  const room = parcels ? spendable(s, parcels, { allowLoc: useLine }).total : Math.floor(Math.max(0, s.cash));
  if (want <= 0 || room <= 0) return { s, err: "Nothing to pay with." };
  if (f.accelM !== undefined && want < f.balance) {
    return { s, err: "Accelerated facility: repay the full balance or refinance with another lender." };
  }
  if (room < want) return { s, err: `Needs ${money(want)}; available ${money(room)}.` };
  const next: GameState = cloneState(s);
  let pay: number;
  if (parcels) {
    pay = fundCashNeed(next, parcels, want, { allowLoc: useLine });
  } else {
    pay = want;
    next.cash -= pay;
  }
  logPrincipal(next, -pay);   // principal repaid, not debt service
  next.facility!.balance -= pay;
  if (next.facility!.balance <= 0) {
    const wasAccel = next.facility!.accelM !== undefined;
    delete next.facility;
    next.news.unshift({
      q: next.month, kind: "deal",
      text: wasAccel
        ? "Accelerated facility repaid before the receiver sale. All pledged buildings unencumbered."
        : "Facility repaid in full. All pledged buildings unencumbered.",
    });
  } else {
    // Re-test now: a paydown that clears the covenant should say so this
    // month, not after the next tick.
    const m = parcels ? facilityMetrics(next, parcels) : null;
    const f2 = next.facility!;
    if (m && f2.breachedSince !== undefined && (f2.arrearsMs ?? 0) === 0
      && (m.dscr === null || m.dscr >= f2.minDSCR) && (m.ltv === null || m.ltv <= f2.maxLTV)) {
      delete f2.breachedSince;
      if (f2.noticedM === undefined) delete f2.sweep;
      next.news.unshift({ q: next.month, kind: "deal", text: `Facility paydown ${money(pay)}; covenants restored, cash sweep lifted.` });
    }
  }
  return { s: next };
}

/** Pool coverage and leverage as the lender tests them, for the covenant and the screen. */
export function facilityMetrics(s: GameState, parcels: ParcelTable): {
  value: number; noi: number; dscr: number | null; ltv: number | null; debtYield: number | null; annualDs: number;
} {
  const f = s.facility;
  if (!f) return { value: 0, noi: 0, dscr: null, ltv: null, debtYield: null, annualDs: 0 };
  let value = 0, noi = 0;
  for (const bbl of f.bbls) {
    const h = s.holdings[bbl];
    const rec = resolveRec(parcels, s, bbl);
    if (!h || !rec) continue;
    value += ownedHoldingValue(s, parcels, h);
    noi += ownedHoldingNoiYr(s, parcels, h);
  }
  const annualDs = f.monthlyPmt * 12;
  return {
    value, noi,
    dscr: annualDs > 0 ? noi / annualDs : null,
    ltv: value > 0 ? f.balance / value : null,
    debtYield: f.balance > 0 ? noi / f.balance : null,
    annualDs,
  };
}

/**
 * ONE MONTH OF THE FACILITY. The same shape as `tickLoan` and deliberately so —
 * a payment, a covenant test, an equity cure, a sweep, and an acceleration at
 * the end of the road — because a borrower should not have to learn two sets of
 * rules, and because the pool version of each of those is the interesting half
 * of what a facility does to you.
 */
export function tickFacility(s: GameState, parcels: ParcelTable): number {
  const f = s.facility;
  if (!f) return 0;
  const q = s.month;
  // A deed that has left the book cannot stand behind anything. `acceptSaleOffer`
  // settles the release at the closing table; this is the sweep for every other
  // way a building can leave — a deed in lieu, a receiver, an exchange.
  f.bbls = f.bbls.filter((b: string) => s.holdings[b]);

  // A COVENANT MISS ACCELERATED A CURRENT POOL, AND IT NEVER SHOULD HAVE.
  // Saves from before `accelWhy` carry accelerations the old covenant clock set
  // on pools that were paying every dollar on time and had not matured. No
  // lender files on a current loan over a coverage test (`tickLoan` has said so
  // for single mortgages for a long time); withdraw those before the receiver
  // sells, and leave the sweep on — the breach itself was real.
  if (f.accelM !== undefined && f.accelWhy === undefined
    && (f.arrearsMs ?? 0) < 3 && f.noticedM === undefined && q < f.maturityM) {
    delete f.accelM;
    f.sweep = true;
    f.breachedSince ??= q;
    s.news.unshift({
      q, kind: "info",
      text: `${f.lender} withdrew the acceleration; payments are current. `
        + `Cash sweep stays on until the covenant is cured.`,
    });
  }
  if (f.accelM !== undefined) return accelerate(s, parcels);

  // floating pool paper reprices off its index every month, as a single loan does
  if (f.floating && f.spread !== undefined) {
    const idx = f.bench === "short" ? shortIndexOf(s.econ) : s.econ.indexRate;
    f.ratePct = +(idx + f.spread).toFixed(2);
  }
  const io = q < f.ioUntilM;
  const yearsLeft = Math.max(1, f.amortYears - (q - f.originM) / 12);
  f.monthlyPmt = facilityPmt(f.balance, f.ratePct, io ? f.ioUntilM - q : 0, yearsLeft);
  const interest = (f.balance * f.ratePct) / 100 / 12;
  const principalWanted = io ? 0 : Math.max(0, Math.min(f.balance, f.monthlyPmt - interest));
  // Cash first, then the line — same stack as a single-asset loan. Going
  // straight to `s.cash -=` left the revolver unused while the facility
  // breached on a temporary cash hole.
  //
  // AND ONLY FUNDED DOLLARS AMORTIZE. This used to cut principal and return
  // the full coupon even when fundCashNeed paid $0 — free delever and a
  // Books line that lied about debt service. Amortize and book the dollars
  // that actually cleared.
  const funded = fundCashNeed(s, parcels, f.monthlyPmt);
  const principalPay = f.monthlyPmt > 0
    ? Math.round(principalWanted * (funded / f.monthlyPmt))
    : 0;
  f.balance = Math.max(0, f.balance - principalPay);
  let out = funded;
  // MISSED COUPON. Partial payment used to end here with no clock — covenants
  // could still clear and the unpaid interest vanished. Accrue what was not
  // funded onto the balance and count consecutive short months toward a
  // payment default (same shape as single-asset arrears, pool-wide).
  const unpaid = Math.max(0, f.monthlyPmt - funded);
  if (unpaid > 0) {
    const unpaidInterest = Math.min(unpaid, Math.max(0, interest));
    f.balance = Math.round(f.balance + unpaidInterest);
    f.arrearsMs = (f.arrearsMs ?? 0) + 1;
    if ((f.arrearsMs ?? 0) >= 3) {
      f.breachedSince ??= q;
      f.sweep = true;
      if ((f.arrearsMs ?? 0) >= FACILITY_CURE_M && f.accelM === undefined) {
        f.accelM = q;
        f.accelWhy = "arrears";
        s.news.unshift({
          q, kind: "warn",
          text: `${f.lender} has accelerated the facility after ${f.arrearsMs} months of unpaid debt service. `
            + `The whole balance is due over all ${f.bbls.length} buildings.`,
        });
        return out;
      }
      if (f.arrearsMs === 3) {
        s.news.unshift({
          q, kind: "warn",
          text: `Facility default · ${f.lender}: three months of short payments. `
            + `Cash flow swept; ${FACILITY_CURE_M} months to cure before acceleration.`,
        });
      }
    } else {
      // MONTHS ONE AND TWO USED TO BE SILENT. The clock that ends with a
      // receiver selling every building in the pool started with nothing on the
      // screen at all — no news, no inbox row — and the player first heard about
      // it in month three. The runway is unchanged; what changes is that it is
      // now audible from the first missed dollar.
      s.news.unshift({
        q, kind: "warn",
        text: `The facility payment came up ${dollars(unpaid)} short — month ${f.arrearsMs} of `
          + `arrears to ${f.lender}; shortfall added to the balance at ${f.ratePct.toFixed(2)}%. `
          + `A third month defaults all ${f.bbls.length} buildings with a cash sweep.`,
      });
    }
  } else {
    f.arrearsMs = 0;
  }

  const m = facilityMetrics(s, parcels);
  const holiday = q < f.originM + 12;
  let breached = !holiday && ((m.dscr !== null && m.dscr < f.minDSCR) || (m.ltv !== null && m.ltv > f.maxLTV));

  // THE EQUITY CURE, POOL-WIDE. Identical in kind to the one on a single loan —
  // pay principal down to the covenant out of CASH (not the revolver). Single-
  // asset cures already refuse the line (`allowLoc: false`) so a thin sponsor
  // cannot immortalize a breach by drawing; the facility used to let them.
  // What is different is the SIZE: a covenant struck against a whole book
  // needs a whole book's worth of cure, and that is the honest reason a
  // facility is dangerous. There is no cure small enough to be painless.
  if (breached && fundableNow(s, parcels, { allowLoc: false }) > 0) {
    let target = f.balance;
    if (m.dscr !== null && m.dscr < f.minDSCR) target = Math.min(target, f.balance * (m.dscr / f.minDSCR));
    if (m.ltv !== null && m.ltv > f.maxLTV && m.value > 0) target = Math.min(target, f.maxLTV * m.value);
    // A CURE PAYS DOWN TO THE COVENANT, NEVER PAST ZERO. A pool earning
    // negative NOI has a negative coverage ratio, and balance × (dscr / min)
    // is then a negative target — the cure was writing a cheque for more
    // than the loan and `pnpm facility` counted the months the balance sat
    // below zero. The most any cure can do is repay the facility in full.
    target = Math.max(0, target);
    const need = Math.min(f.balance, Math.ceil(f.balance - target));
    const pay = Math.min(f.balance, fundCashNeed(s, parcels, need, { allowLoc: false }));
    if (pay > 0) {
      f.balance -= pay;
      // PRINCIPAL, NOT DEBT SERVICE: an equity cure is a prepayment.
      logPrincipal(s, -pay);
      if (pay >= need) {
        breached = false;
        delete f.breachedSince;
        delete f.sweep;
        s.news.unshift({
          q, kind: "info",
          text: `Cured the facility covenant with a ${money(pay)} paydown. Balance $${(f.balance / 1e6).toFixed(1)}M.`,
        });
      }
      // ...and a cure that repaid the whole line is a repayment: the pool is
      // unencumbered, same as `repayFacility` says it is.
      if (f.balance <= 0) {
        delete s.facility;
        s.news.unshift({ q, kind: "deal", text: "Facility repaid in full. All pledged buildings unencumbered." });
        return out;
      }
    }
  }

  if (breached) {
    if (f.breachedSince === undefined) {
      f.breachedSince = q;
      f.sweep = true;
      s.news.unshift({
        q, kind: "warn",
        text: `Facility covenant default · ${f.lender}: `
          + (m.dscr !== null && m.dscr < f.minDSCR
            ? `DSCR ${m.dscr.toFixed(2)}x vs ${f.minDSCR.toFixed(2)}x covenant. `
            : `LTV ${((m.ltv ?? 0) * 100).toFixed(0)}% vs ${(f.maxLTV * 100).toFixed(0)}% covenant. `)
          + `All pledged buildings' surplus cash swept to principal until it passes. `
          + `Pay down to cure.`,
      });
    } else if (q - f.breachedSince === FACILITY_CURE_M) {
      // A COVENANT MISS ON A CURRENT POOL DOES NOT ACCELERATE IT. This used to
      // hand every building to a receiver twelve months after a coverage test
      // failed — on a pool paying every dollar on time, at whatever leverage.
      // A 1.25x pool against a 1.30x covenant at 58% loan-to-value was sold
      // out from under a sponsor with the line to cover it. That is not what a
      // lender does with a technical default and it is not what the single
      // mortgage does (`tickLoan`: "They will not file while the note stays
      // current"). The trap is the sweep: every dollar over debt service goes
      // to principal until the test passes, which is the cure the lender is
      // actually after. Missed payments and an unpaid maturity still
      // accelerate; those are defaults, not tests.
      s.news.unshift({
        q, kind: "warn",
        text: `Facility in breach for a year; ${f.lender} still sweeping cash flow to principal. `
          + `No acceleration while payments are current. Cure with a paydown or refinance.`,
      });
    }
  } else if (f.breachedSince !== undefined && (f.arrearsMs ?? 0) === 0) {
    delete f.breachedSince;
    // A called maturity keeps the sweep on its own account — clearing a
    // covenant test does not un-mature the loan.
    if (f.noticedM === undefined) delete f.sweep;
    s.news.unshift({
      q, kind: "deal",
      text: f.noticedM === undefined
        ? "Facility back within covenants; cash sweep lifted."
        : "Facility back within covenants; maturity still called and cash still swept.",
    });
  }

  // THE SWEEP IS A TRAP, NOT A FLAG. Single-asset loans skim surplus NOI into
  // principal (`tickLoan`); the facility used to announce a pool-wide sweep
  // and still let every building's cash flow reach the sponsor.
  if (f.sweep && f.balance > 0) {
    let poolNoi = 0;
    for (const bbl of f.bbls) {
      const h = s.holdings[bbl];
      if (!h) continue;
      poolNoi += ownedMonthlyNoi(s, parcels, h);
    }
    const surplus = Math.max(0, Math.floor(poolNoi - funded));
    const skim = Math.min(surplus, Math.max(0, Math.floor(s.cash)), f.balance);
    if (skim > 0) {
      s.cash -= skim;
      f.balance = Math.max(0, f.balance - skim);
      logPrincipal(s, -skim);   // the trapped cash retires principal; it is not a payment
    }
  }

  // THE BALLOON. A facility matures like any other term loan and it matures
  // ALL AT ONCE — the single maturity that made the paperwork simple is a
  // single maturity to refinance in whatever market happens to be open that
  // year. Pay it, refinance it, or it is accelerated.
  //
  // AND IT IS A LADDER, NOT A CLIFF EDGE. This used to set `accelM` in the same
  // tick the loan came due whenever liquidity fell short of the balance: no
  // notice, no desk, no extension, and three months later a receiver sold every
  // building in the pool. A single mortgage has walked a whole ladder at its
  // balloon for as long as the engine has had one (tickLoan) — renew it, retire
  // it, write the gap cheque, or open a file with six months' notice. A crossed
  // pool, the biggest loan on the book, had nothing. The steps below are that
  // same ladder, pool-wide:
  //
  //   1  liquidity covers it        pay it off, deeds clear
  //   2  a desk underwrites it      renew automatically at the best price
  //   3  nobody will write it all   CALL the maturity and open the cure window
  //   4  the window runs out        accelerate, receiver, distress sale
  //
  // Step 3 is the refinancing cliff and it still kills the pool. What it no
  // longer does is kill it silently and instantly: for FACILITY_CURE_M months —
  // the same window a covenant breach and a payment default get — the borrower
  // can refinance (the market reopens, values recover), pay the balance down
  // below what somebody will write, or sell into it. The lender keeps collecting
  // the coupon and sweeping the surplus the whole time, which is what a real
  // standstill looks like.
  if (q >= f.maturityM && f.balance > 0) {
    // THE MARKET IS ASKED FIRST, AND IT USED NOT TO BE.
    //
    // This block opened with "can the firm raise the balance?" — counting the
    // REVOLVER — and if it could, the pool was retired on the spot out of every
    // dollar of cash and line the firm had. Nobody ever asked whether a lender
    // would have rolled it. So a performing pool at maturity emptied the
    // operating account, drew the line to the floor, and handed back deeds the
    // bank would happily have kept lending against; from the owner's seat the
    // liquidity simply vanished at maturity and the reason given was that it
    // had been "paid off".
    //
    // It is also backwards on price. The revolver is index + 400 and callable;
    // facility paper is term debt at a spread over the index. Retiring the
    // cheap loan with the expensive one is the single worst trade available at
    // a maturity, and the engine was making it automatically.
    //
    // The order is the ladder a sponsor actually walks: roll it if anyone will
    // write it, retire it out of liquidity only if nobody will, and call the
    // maturity when neither is possible. The renewal branch's own closing line
    // — "a pool that covers its debt service gets renewed; that is what the
    // payment history is for" — could not print at all before this, because
    // solvency short-circuited it.
    const market = renewalMarket(s, parcels);
    // THE RENEWAL'S FEE IS PAID, ONE WAY OR THE OTHER. A desk whose advance
    // covers the balance and its own fee and points writes them into the new
    // loan (financed closing costs: the settlement nets them against the
    // proceeds); otherwise the borrower wires the fee at closing. A borrower
    // who can do neither does not close the renewal — it falls through to the
    // ladder below. It used to close anyway and `fundCashNeed` paid what it
    // could, so an unpaid fee was silently forgiven.
    // The advance pays as much of the fee as it reaches (the loan written up
    // to the balance plus its own fees, never past the desk's base); the
    // borrower wires the rest.
    let feeShort = 0;
    const roll = (() => {
      const best = market.best;
      if (!best) return null;
      const grossUp = Math.ceil(f.balance / Math.max(0.5, 1 - 0.01 - best.points));
      const rolled = Math.max(f.balance, Math.min(grossUp, Math.floor(best.base)));
      const wire = Math.max(0, facilityFees(rolled, best.points) - (rolled - f.balance));
      if (wire <= 0 || fundableNow(s, parcels) >= wire) return { renewal: best, rolled };
      feeShort = wire;
      return null;
    })();
    if (roll) {
      const { renewal, rolled } = roll;
      const wasCalled = f.noticedM !== undefined;
      const r = takeFacilityRoll(s, parcels, renewal, rolled);
      // The fee goes out on the same line as the rest of the month's facility
      // cash — `sim` books what this function returns to debtSvc, so booking it
      // here as well would charge the ledger twice for one cheque.
      // Financed fees come out of the proceeds instead: the cheque moved is
      // (rolled − old balance) − fees, booked as principal and fee.
      const fees = rolled - r.oldBal - r.cashOut + r.spent;
      if (rolled !== r.oldBal) logPrincipal(s, rolled - r.oldBal);
      out += fees;
      const terms = facilityDrawTerms(rolled, renewal.ratePct, renewal.ioM, renewal.amortYears, renewal.quality.noi, renewal.quality.value);
      s.news.unshift({
        q, kind: "deal",
        text: `Facility renewed · ${renewal.lender} · ${dollars(rolled)} across `
          + `${f.bbls.length} buildings at ${renewal.ratePct.toFixed(2)}% for ${Math.round(renewal.termM / 12)} years `
          + `(was ${r.oldRate.toFixed(2)}%), ${dollars(fees)} of fees and points${r.spent > 0 ? "" : " financed in the loan"}. `
          + `${dollars(terms.monthlyPmt)}/month, ${terms.dscr.toFixed(2)}x DSCR vs `
          + `${renewal.minDSCR.toFixed(2)}x covenant, due ${monthLabel(f.maturityM)}. `
          + (wasCalled
            ? "Maturity call withdrawn; sweep lifted."
            : ""),
      });
      return out;
    }
    // NOBODY WILL WRITE IT. Now liquidity is the question, and now spending it
    // is the right answer rather than a reflex: paying the pool off here is what
    // stops a called maturity, a swept pool and a receiver. The line is in scope
    // for exactly that reason — it is a last resort against default, which is
    // the one job it should be doing at a maturity.
    if (fundableNow(s, parcels) >= f.balance) {
      const paid = fundCashNeed(s, parcels, f.balance);
      logPrincipal(s, -paid);   // the pool retired out of liquidity: principal repaid
      const cleared = f.balance;
      f.balance = 0;
      delete s.facility;
      s.news.unshift({
        q, kind: "deal",
        text: `Facility matured with no refinance; repaid `
          + `${dollars(cleared)} from firm liquidity. Buildings unencumbered.`,
      });
      return out;
    }

    // NOBODY WILL WRITE THE WHOLE BALANCE. Call the maturity and start the clock.
    const base = market.base;
    const gap = Math.max(0, f.balance - base);
    if (f.noticedM === undefined) {
      f.noticedM = q;
      // A matured, unpaid loan is in default whatever the covenants say, and a
      // defaulted crossed pool is swept. Cash flow stops reaching the sponsor
      // here rather than at the receiver's sale.
      f.sweep = true;
      s.news.unshift({
        q, kind: "warn",
        text: `Facility matured · ${dollars(f.balance)} outstanding, no full refinance — `
          + (feeShort > 0
            ? `${market.best?.lender ?? "a desk"} would renew it, but its fees run ${dollars(feeShort)} past what its advance covers and the firm cannot pay them. `
            : base > 0
              ? `market sizes ${dollars(base)}, ${dollars(gap)} short. `
              : `no lender quoting. `)
          + `${f.lender} called the maturity and is sweeping cash flow. ${FACILITY_CURE_M} months `
          + `to refinance, `
          + (base > 0 ? `pay down below ${dollars(base)}` : "repay")
          + `, or sell buildings; then a receiver sells all ${f.bbls.length}. `
          + `Recourse.`,
      });
    } else if (q - f.noticedM >= FACILITY_CURE_M) {
      f.accelM = q;
      f.accelWhy = "maturity";
      s.news.unshift({
        q, kind: "warn",
        text: `Facility accelerated · ${f.lender} · ${dollars(f.balance)} `
          + `outstanding ${FACILITY_CURE_M} months after the maturity call`
          + (base > 0 ? ` (market sizes ${dollars(base)})` : ", no lender quoting")
          + `. Receiver appointed over all ${f.bbls.length} buildings.`,
      });
      return out;
    }
  }
  return out;
}

/**
 * THE RECEIVER. When a crossed facility is accelerated the lender does not take
 * one building — the whole pool is security for the whole balance, so the
 * receiver sells from the pool until the balance and its own costs are paid.
 * What comes back is the distressed price: each deed goes to the room as a
 * foreclosure sale (propmarket.ts foreclosureSale), and where nobody bids over
 * what the lender is still owed, the lender takes the deed by credit bid for
 * that (or for its value, if less). Once the lien is satisfied the rest of the
 * pool is released to the borrower — a satisfied lien is discharged, and a
 * receiver does not sell what the debt no longer reaches (marshalling). It
 * used to sell every deed and pay the borrower each empty room's full mark.
 * The cost of a crossed pool is still that one failure can take everything:
 * a pool worth less than its balance goes entire.
 */
function accelerate(s: GameState, parcels: ParcelTable): number {
  const f = s.facility!;
  const q = s.month;
  // A month of grace between the acceleration and the sale — the receiver has
  // to be appointed and the assets marketed, however briefly.
  if (q - (f.accelM ?? q) < 3) {
    f.balance = Math.round(f.balance + (f.balance * (f.ratePct + 2)) / 100 / 12);   // default rate
    return 0;
  }
  // The receiver's costs come out of the collateral before the lender is paid,
  // which is why a borrower almost never sees a surplus. The lender's claim on
  // the pool is the balance grossed up for them.
  const RECEIVER_COST = 0.06;
  const need = Math.ceil(f.balance / (1 - RECEIVER_COST));
  let gross = 0;
  const taken: string[] = [], released: string[] = [], reo: { bbl: string; px: number }[] = [];
  for (const bbl of [...f.bbls]) {
    const h = s.holdings[bbl];
    const rec = resolveRec(parcels, s, bbl);
    if (!h || !rec) continue;
    if (gross >= need) { released.push(rec.address); continue; }
    const mark = ownedHoldingValue(s, parcels, h);
    const sale = foreclosureSale(s, parcels, rec, bbl, mark, need - gross);
    const px = sale.px;
    gross += px;
    taken.push(rec.address);
    // THE SAME CLOSING AS ANY CREDITORS' SALE (sim.ts insolvency). The pool's
    // deeds used to vanish without one: the tenants' deposits stayed in your
    // account, the sale never reached your exits or the deed ledger, and a
    // leased fee or an open letter outlived the building it was on.
    {
      const ex: Exit = { bbl, address: rec.address, boughtM: h.boughtM, soldM: q, price: px, basis: h.costBasis, gain: px - h.costBasis, forced: true };
      settleDeedPayablesAtExit(s, parcels, bbl, h);
      closeDeedLedger(s, ex);
      s.exits.push(ex);
    }
    if (s.groundLeases?.[bbl]) transferGroundLeaseOffBook(s, bbl);
    moveDeposit(s, h, -depositsOn(h));   // the deposits go with the deed
    (s.lastTradeM ??= {})[bbl] = q;
    s.lois = s.lois.filter((l) => l.bbl !== bbl);
    leaveDeedCond(s, bbl);
    delete s.holdings[bbl];
    if (s.workouts?.[bbl]) delete s.workouts[bbl];
    markSponsor(s, "seized", rec.address);
    // a bid: the bidder takes it; a credit bid: the lender holds it as REO
    conveyForeclosed(s, parcels, rec, sale, {
      seller: firmShort(s), creditors: "a receiver", cond: h.condition, mark,
      reo: { lender: f.lender, loanBasis: Math.min(mark, px), reoLoss: 0 },
    });
    if (!sale.bid) reo.push({ bbl, px });
  }
  const costs = Math.round(gross * RECEIVER_COST);
  const surplus = Math.max(0, gross - costs - f.balance);
  if (surplus > 0) {
    s.cash += surplus;
    logBooks(s, "sold", surplus);
  }
  // What the pool does not cover: yours on recourse paper, the lender's loss
  // on paper without it. The non-recourse shortfall used to be booked nowhere.
  const short = Math.max(0, f.balance - Math.max(0, gross - costs));
  s.news.unshift({
    q, kind: "warn",
    text: `Receiver sale · facility pool · ${taken.length} building${taken.length === 1 ? "" : "s"} for $${(gross / 1e6).toFixed(1)}M vs `
      + `$${(f.balance / 1e6).toFixed(1)}M balance`
      + (reo.length ? ` (${reo.length} taken by ${f.lender}'s credit bid)` : "")
      + (surplus > 0 ? `; surplus to you ${money(surplus)}.` : `; no surplus.`)
      + (released.length ? ` Lien satisfied: ${released.length} building${released.length === 1 ? "" : "s"} released to you.` : "")
      + (short > 0 ? (f.recourse ? ` Recourse: the ${money(short)} deficiency is yours.` : ` Non-recourse: the ${money(short)} shortfall is ${f.lender}'s loss.`) : ""),
  });
  delete s.facility;
  // The deficiency is the balance the sale did not cover — principal the
  // guarantor repays, not a payment on a loan that no longer exists.
  if (short > 0 && f.recourse) {
    s.cash -= short;
    logPrincipal(s, -short);
  } else if (short > 0) {
    chargeLenderLoss(s, f.lender, short, { borrower: "You", id: "player", how: "receiver sale" });
    // the loss it charged is what an REO sale above the book can recover
    // (lenders.ts settleReoSale), shared over the deeds it took by its bid
    const book = reo.reduce((a, x) => a + x.px, 0);
    for (const x of reo) {
      const li = s.listings.find((l) => l.bbl === x.bbl && l.receiverFor === f.lender);
      if (li && book > 0) li.reoLoss = Math.round(short * x.px / book);
    }
  }
  return 0;
}

/** Every building the facility has a lien on, for the panels that need to say so. */
export function pledged(s: GameState, bbl: string): boolean {
  return !!s.facility?.bbls.includes(bbl);
}

/** Which buildings can go into a pool today: owned, standing, and not in a workout. */
export function pledgeable(s: GameState, parcels: ParcelTable): { bbl: string; rec: ParcelRecord; h: Holding; value: number; loan: number }[] {
  const out: { bbl: string; rec: ParcelRecord; h: Holding; value: number; loan: number }[] = [];
  for (const h of Object.values(s.holdings)) {
    const rec = resolveRec(parcels, s, h.bbl);
    // A performing leased fee is income collateral — not vacant dirt — even
    // when resolveRec still says "land" before the lessee tops out.
    const glIncome = h.groundLeased && (s.groundLeases?.[h.bbl]?.rentYr ?? 0) > 0;
    if (!rec || (!glIncome && (rec.class === "land" || !rec.bldgArea))) continue;
    if (s.workouts?.[h.bbl]) continue;
    if (h.sale) continue;
    if (consentFor(s, h, "pledge") || h.groundRentOut) continue;   // a partner's or investors' consent, or land you do not own, is not a crossed lien's collateral
    out.push({
      bbl: h.bbl, rec, h,
      value: ownedHoldingValue(s, parcels, h),
      loan: h.loan?.balance ?? 0,
    });
  }
  return out.sort((a, b) => b.value - a.value);
}

/** A one-line description of where the facility stands, for the top of the page. */
export function facilityStatus(s: GameState, parcels: ParcelTable): string {
  const f = s.facility;
  if (!f) return "";
  const m = facilityMetrics(s, parcels);
  if (f.accelM !== undefined) {
    const left = Math.max(0, 3 - (s.month - f.accelM));
    return `ACCELERATED — the receiver sells the pool in ${left} month${left === 1 ? "" : "s"} unless it is repaid or refinanced`;
  }
  if (f.noticedM !== undefined) {
    const left = FACILITY_CURE_M - (s.month - f.noticedM);
    return `MATURITY CALLED — swept, ${left} month${left === 1 ? "" : "s"} to refinance or pay it down`;
  }
  if ((f.arrearsMs ?? 0) >= 3) {
    const left = FACILITY_CURE_M - (f.arrearsMs ?? 0);
    return `PAYMENT DEFAULT — swept, ${left} month${left === 1 ? "" : "s"} to bring it current before they accelerate`;
  }
  if (f.breachedSince !== undefined) return "COVENANT BREACH — every building swept into principal until the test passes";
  if (f.maturityM - s.month <= 24) return `matures ${monthLabel(f.maturityM)} — start refinancing`;
  return `${(m.dscr ?? 0).toFixed(2)}x covered, ${((m.ltv ?? 0) * 100).toFixed(0)}% levered`;
}
