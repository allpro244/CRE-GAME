// Player actions: buy listed or off-market (cash / fixed / floating IO),
// approach owners with assemblage pressure, sell, renovate. Pure — each
// returns a new state or an error string, never mutates the input.
import { settleReoSale, chargeLenderLoss } from "./lenders";
import { settleReoSurplus } from "./auction";
import { FILE_COST } from "./notes";
import type { Adjacency, ParcelRecord, ParcelTable } from "@/data/types";
import type { Bid, BuiltClass, Condition, DevUse, Econ, Exchange1031, Exit, GameState, GroundLease, GroundReview, Holding, Rival, SaleInstructions } from "./types";
import { coShareOn, logBooks, moveDeposit, moveFundCash, vehiclePay, monthLabel, raiseAlert, SVC_START, START_YEAR, cloneState, closeDeedLedger, mergeDeedLedger, autoLeaseOnClose, nextJulyAfter, madopt, mleg, rk } from "./types";
import { closeOdds, sellerOf, strikeDeal, approachLive, sellerNeeds, concessionRead } from "./acquire";
import { creditBrokerFee, tickEarlyLooks } from "./broker";
import { firmShort, describeFirm } from "./firm";
import { dollarLevel, rng, rrange, newsChance, BUILD_MONTHS, cycleHot, cycleDown, labourSlack, type RngChannel } from "./market";
import { asOutsider, leaveDeedCond, streetCondIdxAt, condIdxForGrade, liveHoldingValue, restrikeAppraisal, mergedTouched, ownedHoldingNoiYr, assetValue, marketAppraisal, netWorth, condGrade, initialCondition, initialCondIdx, ownedHoldingValue, landValue, renovationCost, RENO_MONTHS, resolveRec, inPlace, demandLinear, landPsfNow, landRead, ownerAskPsf, worthTheCall, bareLandRec, rentableFromSpec, cpiGroundStep, groundRentRate, groundLeaseTerms, neutralGroundRent, GROUND_FMV_RESET_M } from "./value";
import { locAvailable, sweepLocIdleCash, spendable, fundableNow, fundCashNeed, fundAndBook } from "./credit";
import { hash01 } from "./hash";
import { clearRivalClaims, marketAppetite, ownerOf, rivalAsk, rivalBuys, livingRivals, rivalCanClose, rivalsWhoCanClose, gradeOf, tie, firmSells, forgetDeed, firmMaxPrice, dealRoom, dealLtvCap, CONTRACT_CLOSE_M } from "./rivals";
import { ownerSells, noteRegisterBuy } from "./streetLoans";
import { BUY_CLOSING, sellerTerms, bidRound, listingReserve, loneBid, shadedBid, landBidRound, dealView, affordable } from "./propmarket";
import { OWNER_ROOM, VALUATION_SD } from "./beliefs";
import { buildEquityOf, firmLimit, ownReadOf } from "./plans";
import { mindOf, deedHeldM, deedEndM } from "./firmMind";
import { holderFloor, holderView } from "./holderFloor";
import { bidAt, buyerAnswer, deadlineRound, postedOpening, tickDown, PRICE_TICK, type BuyerBook, type BuyerMove } from "./negotiation";
import { chaseEnds, classHazard, firmW, forgoneOf, limitToday, reviewTape, standingTop, walkToday } from "./firmDeals";
import { genRentRoll, isCommercial, depositsOn, stampApproach, settleDeedPayablesAtExit, takeStreetListing } from "./leasing";
import { releaseCost, RELEASE_PREMIUM, FACILITY_MIN_ASSETS } from "./facility";
import { holderOf, offend, credit, isCold, relOf, relMult, coldOnDeed, coldRefuseMsg, holderTemper, type Holder } from "./owners";
import { payOffDue, payOffLoan, loanLender, statedLtv, requiredDscr, noteResolved } from "./debt";
import { originate, playerRate, quote, productById, stabViewFor, recastPayment, capPremiumOn, stackPayoff, conditionOk, allInCostPct, productOpen, windowOpen, loanMin } from "./debt";
import { takeoverDevelopment, takeoverEquityNeed, buildClimate, farMaxFor, replacementCost, MAX_FLOORS_BY_USE, demolitionCost } from "./dev";
import { demandNow, isCivicLand } from "./demand";
import { recordComp } from "./comps";
import { cancelSupplyProject, queueSupplyProject } from "./supply";
import { recordPropertyEvent } from "./history";
import { money } from "./money";
import { consentFor, purseOf, partnerShare, routeProceeds, taxShare, exchangeMinPrice, vehicleOf } from "./vehicles";
import { investorsTakeOfExit } from "./waterfall";
import { heldByRaises } from "./investors";

// One closing cost for every buyer, the player and the street alike: propmarket's
// BUY_CLOSING, read where it is used. NOT copied into a module constant —
// actions.ts and propmarket.ts import each other, so at load time BUY_CLOSING
// can still be undefined, and a copy taken then made every player purchase's
// closing cost NaN (caught by conserve, 2026-11-06; the state-hash check had
// no player purchases in it).
export const SALE_FRICTION = 0.012;  // legal, title, diligence — the unavoidable rest

/**
 * In-place deposits that settle onto the buyer at this closing — the same
 * paper `executePurchase` will take over. They are cash in / liability up,
 * so they shrink the cheque without shrinking the basis. Leaving them off
 * `buyQuote.equity` printed a number ~$4–5k above what actually left the
 * account on every occupied close.
 */
export function incomingDeposits(s: GameState, bbl: string): number {
  const listing = s.listings.find((l) => l.bbl === bbl);
  const ap = s.approaches[bbl];
  const paper = listing && (listing.roll !== undefined || listing.occ !== undefined) ? listing
    : ap && !ap.refused && (ap.roll !== undefined || ap.occ !== undefined) ? ap
    : null;
  if (!paper?.roll?.length) return 0;
  return paper.roll.reduce((a, t) => a + (t.deposit ?? 0), 0);
}

// EXIT TAX IS PERSONAL TAX. These are the SPONSOR'S rates, not a firm's:
// the deed sits in a pass-through, so a sale lands on the owner's own return
// and there is no entity-level layer to reorganise away. Same footing as the
// blended operating rate in tax.ts — different rates because the code taxes
// different things, not because a different taxpayer is writing the cheque.
// [S] IRC §1(h)(1)(D): top long-term capital-gains rate 20% (in force since
// the American Taxpayer Relief Act of 2012).
export const CAP_GAINS_RATE = 0.2;    // long-term rate on true appreciation
// [S] IRC §1(h)(1)(E): "unrecaptured section 1250 gain" taxed at up to 25%
// (Taxpayer Relief Act of 1997).
export const RECAPTURE_RATE = 0.25;   // §1250: depreciation comes back at 25%
export const SALE_BROKERAGE = 0.015;  // the sell-side fee
// deed stamps, paid at the closing table — the statutory rate; the council
// sets the rate in force (citygov.ts transferTaxRate)
export { TRANSFER_TAX } from "./citygov";
import { transferTaxRate } from "./citygov";
// Circular (fund -> rivals -> ...); called only at runtime, after both modules load.
import { withinAdvanceCap, fundSplitOf, splitCheques, recordAllocation } from "./fund";
// [S~] IRC §1031(a)(3): replacement identified within 45 days and received
// within 180 days of the sale — 180 days is 5.9 months, rounded to six.
export const EXCHANGE_WINDOW_M = 6;  // 1031: redeploy within six months or the tax comes due

export type BuyProduct = string;   // "cash", or any id from debt.PRODUCTS

function clone(s: GameState): GameState {
  return cloneState(s);
}

/**
 * THE GRADE THE DEED ACTUALLY CONVEYS AT — the one the lender's desk sees at
 * the closing. `executePurchase` takes the paper's grade verbatim when a roll
 * was disclosed, and knocks a distressed listing down a step when it was not;
 * the term sheet has to be struck at the same grade or it quotes a loan the
 * closing cannot write (a life company quoting a "standard" building that
 * conveys "worn").
 */
export function conveyedGrade(s: GameState, rec: ParcelRecord, bbl: string): Condition {
  const listing = s.listings.find((l) => l.bbl === bbl);
  const ap = s.approaches?.[bbl];
  const paper = listing && (listing.roll !== undefined || listing.occ !== undefined) ? listing
    : ap && !ap.refused && (ap.roll !== undefined || ap.occ !== undefined) ? ap
    : null;
  if (paper?.cond) return paper.cond;
  const g = gradeOf(s, rec);
  if (listing?.distress && rec.class !== "land" && rec.bldgArea > 0) {
    return condGrade(Math.max(0.30, (ownerOf(s, rec.bbl) ? initialCondIdx(rec, s.month, g) : condIdxForGrade(s, rec, g)) - 0.10));
  }
  return g;
}

/** Minimum cheque any desk writes — the same floor `originate` applies. */
export const MIN_ACQ_LOAN = 100_000;

/** The sizing pass-throughs of a quote that sized nothing (cash, or a desk that would not lend). */
const noSizing = { uwNoi: 0, modelBound: false, reqDscr: 0, stabValue: 0, stabNoi: 0, sheetPct: undefined as number | undefined };

export function buyQuote(s: GameState, parcels: ParcelTable, bbl: string, price: number, product: BuyProduct, lev = 1) {
  // THE RESOLVED RECORD, ALWAYS. The static table is what the lot looked like
  // at generation; `resolveRec` is what is standing on it today, after
  // deliveries, rezonings, variances and assemblage. Sizing a loan against the
  // static one underwrote a delivered tower as the vacant lot it used to be.
  const rec = resolveRec(parcels, s, bbl);
  const closing = Math.round(price * BUY_CLOSING);
  const deposits = incomingDeposits(s, bbl);
  if (product === "cash" || !rec) {
    return { principal: 0, ratePct: 0, equity: price + closing - deposits, deposits, capPremium: 0, pointsFee: 0, bind: "none" as const, ltvCap: 0, uwDscr: 0, appraised: 0, uwBasis: price, overpay: 0, allInPct: 0, ...noSizing };
  }
  const prod = productById(product);
  // THE SAME GATES `originate` APPLIES AT THE CLOSING, in the same order, on
  // the grade the deed conveys at. A quote that passes here and a closing that
  // refuses there used to leave the buyer paying only the equity on a quoted
  // principal nobody lent — see executePurchase.
  const grade = conveyedGrade(s, rec, bbl);
  const noLoan = (bind: "condition" | "closed" | "minloan" | "income", ratePct = 0) => ({ principal: 0, ratePct, equity: price + closing - deposits, deposits, capPremium: 0, pointsFee: 0, bind, ltvCap: statedLtv(s, prod).ltv, uwDscr: 0, appraised: 0, uwBasis: price, overpay: 0, allInPct: 0, sheetWhy: undefined as string | undefined, advanceWhy: undefined as string | undefined, guarantorWhy: undefined as string | undefined, ...noSizing });
  if (!productOpen(s, prod) || !windowOpen(s, prod)) return noLoan("closed");
  // the life company will not finance a tired building, and the quote screen
  // has to say so before the closing table does
  if (!conditionOk(prod, grade, rec.buildSpec)) return noLoan("condition");
  // THE LESSER OF COST OR VALUE — the single most important rule in
  // acquisition underwriting, and it was entirely absent.
  //
  // This sized the loan on the PRICE PAID and nothing else, so overpaying by
  // forty per cent borrowed forty per cent more. That is exactly backwards. A
  // lender orders their OWN appraisal and advances against the LESSER of that
  // appraisal and the purchase price, because their collateral is the
  // building, not your enthusiasm for it. Every dollar above the appraisal is
  // funded with equity — which is what makes overpaying hurt at the closing
  // table rather than five years later, and is the reason a bidding war is a
  // real decision instead of a free one.
  //
  // The NOI is underwritten off the same basis for the same reason: a
  // coverage test struck against a price nobody but you believes in is not a
  // test. And it cuts only one way — pay UNDER the appraisal and the lender
  // still only lends against what you paid, because the deal is the best
  // evidence of value there is. That asymmetry is the rule, not a penalty.
  // THE LENDER'S APPRAISER READS THE ROLL — see marketAppraisal. The class
  // model's opinion of a building like this one is not an appraisal of this
  // one, and the desk sizing the loan is the desk that will hold the roll.
  const appraised = marketAppraisal(s, rec, bbl, grade, parcels);
  const uwBasis = appraised > 0 ? Math.min(price, appraised) : price;
  const overpay = Math.max(0, price - uwBasis);
  // A LENDER UNDERWRITES THE INCOME THE BUILDING ACTUALLY EARNS.
  //
  // This sized coverage and debt yield off `noiAfterTaxYr` — the class model's
  // opinion of what a building like this one ought to make, computed from a
  // ParcelRecord that structurally cannot see a rent roll. Measured over 3,195
  // listings, that estimate ran 89% occupancy against a real roll of 69%, and
  // the gap was WIDEST on the highest quoted yields. So every credit committee
  // in the city was advancing against income that did not exist, hardest on
  // exactly the deals where it existed least.
  //
  // A real desk underwrites T-12 and in-place rent roll, takes the stabilised
  // pro-forma as a separate schedule, and haircuts it. `inPlace` is the roll
  // the seller disclosed — the same number the panel quotes and the same number
  // the deed conveys. When nothing has been disclosed (a building nobody has
  // listed and nobody has rung about) it falls back to the model, which is
  // correct, because there is also no loan to size: you cannot buy it.
  // AND THE PLAN, FOR THE ONE DESK THAT LENDS ON PLANS. The pro forma at the
  // class's own natural occupancy — the engine's `noiYr(stabilised)`, not a
  // second opinion about what this building could do — capitalised at the
  // building's own cap rate. `quote` ignores it for every product but the debt
  // fund, and even there it only binds when the income in place cannot support
  // more, which is the definition of a lease-up. See sizeRest.
  const stab = stabViewFor(rec, s.econ, grade, uwBasis);
  const uwNoi = inPlace(rec, s, bbl, uwBasis).noi;
  const q = quote(s, prod, uwBasis, uwNoi, rec.class, false, stab, grade, { nw: netWorth(s, parcels) }, appraised);
  const levered = Math.round(q.principal * Math.max(0, Math.min(1, lev)));
  // Under the minimum cheque the desk writes nothing — `originate` returns no
  // loan below it, so the quote must not promise one.
  if (levered < MIN_ACQ_LOAN) return { ...noLoan(levered > 0 ? "minloan" : "income", q.ratePct), appraised, uwBasis, overpay };
  const principal = levered;
  // ...AT THE RATE THE OTHER DESKS' OFFERS HOLD IT TO: the coupon `originate`
  // signs (debt.ts playerRate, BANKING_COMPETITION_PLAN.md step 4)
  const matched = playerRate(s, prod, q.ratePct, principal, uwBasis, uwNoi, grade, rec.class, stab, { nw: netWorth(s, parcels) }, rec.buildSpec, appraised);
  // WHAT ACTUALLY LIMITED THE LOAN. The desk sizes on three tests and takes
  // the smallest: the advance rate, the coverage ratio, and the debt yield.
  // The engine has always known which one bound and never told anybody, which
  // is why a 72% lender quoting 47% looked arbitrary rather than arithmetical.
  // TODAY'S SHEET, not the brochure's — standards, class, condition and your
  // file with the desk have already moved it (statedLtv). "ltv" below means
  // the loan sits at that number; "credit" means the window, the desk's
  // appetite or your standing cut it further.
  const ltvCap = q.statedLtv ?? statedLtv(s, prod).ltv;
  const capped = ltvCap * uwBasis;
  // Floating paper closes with a rate cap the lender insists on, and the
  // premium is part of the equity cheque — the cheaper coupon is not free.
  const prod2 = productById(product);
  const capPremium = prod2.floating ? capPremiumOn(principal) : 0;
  // Origination points — refi and facility already charge them; acquisition
  // used to leave 0.6–2% of principal uncharged at the table.
  const pointsFee = Math.round(principal * prod2.points);
  return {
    principal, ratePct: matched.ratePct, sheetPct: matched.sheetPct,
    equity: price - principal + closing + capPremium + pointsFee - deposits,
    deposits, capPremium, pointsFee,
    // APPRAISAL OUTRANKS THE THREE UNDERWRITING TESTS when it is what bound,
    // because it is not a fact about the building — it is a fact about what
    // you agreed to pay. Telling somebody "advance rate" when the truth is
    // "you are over the appraisal" sends them off to fix the wrong thing.
    bind: q.guarantorConstrained ? "guarantor"
      : overpay > price * 0.005 ? "appraisal"
      : q.stabConstrained ? "stab"
      : q.dscrConstrained ? "dscr"
      : q.dyConstrained ? "dy"
      : q.principal < capped * 0.995 ? "credit"
      : "ltv",
    ltvCap, uwDscr: q.uwDscr ?? 0,
    /** How today's sheet was built, and why the loan is under it when it is. */
    sheetWhy: q.sheetWhy, advanceWhy: q.advanceWhy,
    /** What the money costs a year, all in — see allInCostPct. */
    allInPct: allInCostPct(prod, matched.ratePct),
    guarantorWhy: q.guarantorWhy,
    /** What the lender underwrote, and how far over it you are going. */
    appraised, uwBasis, overpay,
    // WHAT THE SIZING READ, passed through so the card can name it (playtest
    // F17, 2026-11-27). The card printed "DSCR-constrained" beside a 3.73
    // coverage and a 2.72x "risk model" figure and never said which income or
    // which payment either one was on. None of these is a new opinion: they
    // are the inputs and flags `quote` already sized with.
    /** The in-place NOI the desk sized on (inPlace at the underwriting basis). */
    uwNoi,
    /** A coverage-bound loan set by the desk's loss model, not the DSCR minimum. Bridge paper's coverage leg IS the loss model (sizeRest: `byDscr = byModel` on a bridge product), so a coverage-bound bridge quote is always this. */
    modelBound: !!q.modelConstrained || (!!prod.bridge && !!q.dscrConstrained),
    /** The coverage minimum the desk tested today — requiredDscr on the grade sizeRest was given. */
    reqDscr: requiredDscr(s, prod, grade),
    /** The plan a bridge desk sized on when bind is "stab": stabilised value and pro-forma NOI (0 when there is no plan). */
    stabValue: stab?.value ?? 0, stabNoi: stab?.noiYr ?? 0,
  };
}

/**
 * THE TAX A LIVE 1031 STILL OWES IF THE WINDOW CLOSED TODAY: the deferred tax
 * on the gain not yet rolled into replacement property. Proportional to the
 * gain, so the boot pays the sale's own blended rate — it does not order the
 * §1250 recapture first, a refinement this engine does not draw.
 */
export function exchangeTaxAtRisk(ex: Exchange1031): number {
  const G = ex.rolledGain;
  return G > 0 ? Math.round(ex.deferredTax * Math.max(0, G - (ex.rolled ?? 0)) / G) : 0;
}

/** The live exchanges, earliest deadline first. Empty when none is open. */
export function liveExchanges(s: GameState): Exchange1031[] {
  return s.exchanges ?? [];
}

/** What every live exchange still owes if its window closed today. */
export function exchangesTaxAtRisk(s: GameState): number {
  return liveExchanges(s).reduce((a, ex) => a + exchangeTaxAtRisk(ex), 0);
}

/** Replacement still to buy, across every live exchange, to defer all of it. */
export function exchangesStillToBuy(s: GameState): number {
  return liveExchanges(s).reduce((a, ex) => a + Math.max(0, ex.minPrice - (ex.replaced ?? 0)), 0);
}

/**
 * EVERY TAXABLE SALE OPENS ITS OWN 1031, with no election to make. The firm
 * keeps a standing qualified-intermediary arrangement, which is how an active
 * buyer runs its sales (the exchange has to be set up before the closing, so
 * a firm that might buy again sets it up on every one), and an exchange that
 * finds no replacement costs nothing but the tax that was due anyway, paid
 * when the window closes (sim.ts). Returns the exchange opened.
 */
export function openExchange(
  next: GameState, ex: Omit<Exchange1031, "deadlineM" | "replaced" | "rolled">,
  /** the deeds this sale relinquishes: never their own replacement */
  sold: string[] = [],
): Exchange1031 {
  const e: Exchange1031 = { ...ex, deadlineM: next.month + EXCHANGE_WINDOW_M, replaced: 0, rolled: 0 };
  next.exchanges = [...liveExchanges(next), e].sort((a, b) => a.deadlineM - b.deadlineM);
  // A BUILDING BOUGHT EARLIER THE SAME MONTH IS REPLACEMENT PROPERTY TOO. The
  // order two closings fall in inside one month is the order the desk happened
  // to process them, not a decision: a buy and a sale in the same month are
  // one exchange whichever signed first. (A buy before the sale is a reverse
  // exchange in life — the replacement parked with an accommodation
  // titleholder until the sale closes, Rev. Proc. 2000-37 — and the firm's
  // standing intermediary arrangement covers it.) The price those purchases
  // did not already put into an earlier exchange applies now.
  const pend = (next.exchangeBuys ?? []).filter((b) => b.m === next.month && b.price > 0 && !sold.includes(b.bbl) && next.holdings[b.bbl]);
  next.exchangeBuys = (next.exchangeBuys ?? []).filter((b) => b.m === next.month && !pend.includes(b));
  if (pend.length) {
    applyExchangeReplacement(next, pend.map((b) => ({ h: next.holdings[b.bbl], price: b.price })),
      pend.length === 1 ? "the building bought earlier this month" : `${pend.length} buildings bought earlier this month`);
  }
  return e;
}

/**
 * A REPLACEMENT PURCHASE AGAINST A LIVE 1031, and the boot when it falls short.
 *
 * Under IRC §1031(b) gain is recognised to the extent of boot, and a
 * replacement worth less than what was relinquished leaves the shortfall as
 * boot: deferred gain = realised gain − min(realised gain, relinquished price
 * − replacement price). Several replacement properties bought inside the
 * 180-day window count together (Treas. Reg. §1.1031(k)-1(c)(4), the
 * three-property identification rule) [S~]. So this applies each purchase to
 * the running total: the gain the new price covers rolls into the new deeds'
 * basis (spread by price), and the rest stays at risk until the window
 * closes, when it is taxed as boot (sim.ts). The deferral never exceeds the
 * price bought, so a basis cannot go below its closing costs. Purchases made
 * one at a time each take the deferral their own price added (the regulations
 * spread the total over the properties by value; the total is the same, and
 * an earlier deed's basis is not reopened).
 *
 * Several exchanges can be open at once (one per sale). A purchase is applied
 * to the earliest deadline first, up to what that exchange still needs, and
 * the rest of its price carries to the next one: identification is per
 * relinquished property, and the oldest clock is the one about to cost tax.
 *
 * This replaced "a purchase of 80% of the sale price completes the exchange
 * and defers all of it": a 20% trade-down sheltered the whole gain, and a
 * fully depreciated sale rolled into a smaller deed left a negative basis
 * (playtest F5, 2026-11-27). Cash and mortgage boot are not modelled: there is
 * no qualified intermediary and the seller keeps the proceeds.
 */
export function applyExchangeReplacement(next: GameState, deeds: { h: Holding; price: number }[], what: string): void {
  let q = deeds.reduce((a, d) => a + Math.max(0, d.price), 0);
  if (q <= 0) return;
  const qAll = q;
  // Whatever price no live exchange takes waits out the month: a sale that
  // closes later this month opens an exchange it counts toward (openExchange).
  const remember = (left: number) => {
    const keep = (next.exchangeBuys ?? []).filter((b) => b.m === next.month);
    if (left > 0) {
      let rest = left;
      deeds.forEach((x, i) => {
        const share = i === deeds.length - 1 ? rest : Math.round(left * Math.max(0, x.price) / qAll);
        rest -= share;
        if (share > 0 && x.h.bbl) keep.push({ bbl: x.h.bbl, price: share, m: next.month });
      });
    }
    if (keep.length || next.exchangeBuys) next.exchangeBuys = keep;
  };
  if (!liveExchanges(next).length) { remember(q); return; }
  const keep: Exchange1031[] = [];
  for (const ex of liveExchanges(next)) {
    const P = ex.minPrice, G = Math.max(0, ex.rolledGain), Q0 = ex.replaced ?? 0;
    const need = Math.max(0, P - Q0);
    const qi = Math.min(q, need);
    if (qi <= 0) { keep.push(ex); continue; }
    q -= qi;
    const deferredAt = (Q: number) => Math.max(0, G - Math.max(0, P - Q));
    const d = Math.round(deferredAt(Q0 + qi) - deferredAt(Q0));
    let left = d;
    deeds.forEach((x, i) => {
      const share = i === deeds.length - 1 ? left : Math.round(d * Math.max(0, x.price) / qAll);
      x.h.costBasis = Math.max(0, x.h.costBasis - share);
      left -= share;
    });
    ex.replaced = Q0 + qi;
    ex.rolled = (ex.rolled ?? 0) + d;
    const sale = ex.what ? ` for ${ex.what}` : "";
    if (ex.replaced >= P) {
      next.news.unshift({
        q: next.month, kind: "deal",
        text: `1031 completed${sale} · ${what} · ${money(ex.rolled)} gain rolled · ${money(ex.deferredTax)} tax deferred.`,
      });
      continue;
    }
    keep.push(ex);
    next.news.unshift({
      q: next.month, kind: "deal",
      text: `1031${sale} · ${what}: ${money(qi)} of replacement applied, ${money(d)} of gain rolled. Buy ${money(P - ex.replaced)} more by `
        + `${monthLabel(ex.deadlineM)} or ${money(exchangeTaxAtRisk(ex))} of tax falls due on the shortfall (boot).`,
    });
  }
  next.exchanges = keep;
  remember(q);
}

// Refused when it would take a fund past its LPA's borrowing cap (fund.ts withinAdvanceCap); the action itself is `executePurchaseUncapped`.
export function executePurchase(...a: Parameters<typeof executePurchaseUncapped>): ReturnType<typeof executePurchaseUncapped> {
  return withinAdvanceCap(a[0], executePurchaseUncapped(...a));
}
function executePurchaseUncapped(
  s: GameState, parcels: ParcelTable, bbl: string, price: number, product: BuyProduct, offMarket: boolean, lev = 1,
  // ONE DEED OF AN ENTITY DEAL (takeprivate.ts). The deed, the roll, the loan
  // and the ledger are exactly an ordinary closing's; what is not is the
  // paperwork around it. No broker introduced it, no newspaper prints a
  // per-building price for it (the entity desk writes one line for the whole
  // firm), an allocation out of a company purchase is not an arm's-length comp
  // for the tape, and a partnership interest is not like-kind property, so it
  // cannot complete a 1031. The vehicle's cash is not a source for it either —
  // buying a competitor is the sponsor's balance sheet, not the LPs' deal.
  // `noExchange`: one deed of a package the caller applies to a live 1031 as
  // a whole once every deed has conveyed (portfoliosale.ts).
  // `receiverFor`: the desk that holds the deed, for one deed of its REO
  // package (portfoliosale.ts buyPortfolio). The package took the deed off the
  // tape, so no listing names the desk; the seller is still the desk.
  opts?: { entity?: boolean; noExchange?: boolean; receiverFor?: string },
): { s: GameState; err?: string } {
  const entity = !!opts?.entity;
  if (s.cityGroundLeases?.[bbl]) {
    return { s, err: "That land is under a ground lease. Not for sale as freehold." };
  }
  if (isCivicLand(s, bbl)) {
    return { s, err: "The city took that lot for a public project. Not for sale." };
  }
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) return { s, err: "Unknown parcel." };
  if (s.holdings[bbl]) return { s, err: "You already own it." };
  // see refreshListings: a live city job is somebody else's construction site
  if ((s.cityJobs ?? []).some((j) => j.bbl === bbl && !j.orphaned)) {
    return { s, err: "Crane on site: another owner is building. Not for sale until it completes or goes to a receiver." };
  }
  const bq = buyQuote(s, parcels, bbl, price, product, lev);
  // THE SPLIT (coinvest, 2026-12): the fund's share of the equity, set on the
  // buy screen, offered only while the vehicle is live and investing
  // (fundSplitOf). 100% is a fund deed — `fund.cash`, then a call; 0% the
  // balance sheet — GP cash and line; anything between a deed the two co-own
  // pari passu, each writing its own cheque from its own purse.
  const split = entity ? 0 : fundSplitOf(s);
  const fromFund = split >= 1;
  const coShare = split > 0 && split < 1 ? split : 0;
  // CLOSING EQUITY COMES OFF THE BALANCE SHEET, NOT OFF THE CURRENT ACCOUNT.
  // This is the refusal the owner walked into: agree a price, come to the
  // table, get told you are short, go to the Debt page, draw, come back. A
  // sponsor closes on the revolver and terms it out afterwards — that is the
  // ordinary sequence, and the earnest money in `strikeDeal` is already down
  // on the same principle. Nothing about the deal gets cheaper: the equity is
  // the same equity, the loan is the same loan, and a book bought on the line
  // is a book with no room left when the next balloon lands.
  //
  // THE VEHICLE IS THE EXCEPTION AND STAYS ONE. `fund.cash` is the LPs' money
  // in a separate account; the GP's corporate line is not a source for it, and
  // letting it be would have the GP silently guaranteeing fund deals. A
  // vehicle short of capital calls capital.
  // A vehicle short of capital calls capital — from the LPs' uncalled
  // commitment, as the deal closes.
  // A DESK THAT WILL NOT LEND IS A REFUSAL, NOT AN ALL-CASH CLOSING. With a
  // zero quote (under the desk's minimum cheque, a shut window, a coverage
  // test the building cannot pass) the closing below skipped the loan and
  // conveyed the building for the whole price out of the account — "Bought
  // at $217K" on a deal the buyer had asked a bank to finance. A buyer who
  // means all cash says so; anyone else is told why the desk said no.
  if (product !== "cash" && !(bq.principal > 0)) {
    const prod = productById(product);
    const min = loanMin(s, prod);
    return {
      s,
      err: `${prod.lender} will not write a loan on this. `
        + (min > 0 && price * statedLtv(s, prod).ltv < min
          ? `Their minimum loan is ${money(min)}; this building is too small. `
          : !windowOpen(s, prod) ? `They are not lending this month. `
          : `The building fails their underwriting. `)
        + `Close all cash or try another lender.`,
    };
  }
  // Each source is refused only when it cannot fund its own part.
  const sq = splitCheques(s, bq.equity, split, fromFund ? 0 : fundableNow(s, parcels));
  if (sq.fundShort) {
    return { s, err: coShare
      ? `The fund's ${Math.round(coShare * 100)}% of this deal is ${money(sq.fundPart)} — more than its cash and uncalled commitments.`
      : `This deal needs ${money(bq.equity)} from the vehicle — you're short.` };
  }
  if (sq.sponsorShort) {
    const purse = fundableNow(s, parcels);
    return {
      s,
      err: coShare
        ? `Your ${Math.round((1 - coShare) * 100)}% of this deal is ${money(sq.sponsorPart)} and you can raise ${money(purse)} of cash and line.`
        : `This deal needs ${money(bq.equity)} ${product === "cash" ? "all-cash" : "of equity"} `
          + `and you can raise ${money(purse)} of cash and line.`,
    };
  }
  const next = clone(s);
  // `fundCashNeed` rather than `fundAndBook`, because the entry here is not a
  // single number: the cheque books to `bought` NET of the financing points
  // and GROSS of deposits that never moved in cash (see below). Drawing and
  // booking are still paired — they are just paired across three lines.
  if (sq.fundPart > 0 && next.fund) {
    const call = Math.max(0, Math.min(next.fund.uncalled, sq.fundPart - next.fund.cash));
    if (call > 0) {
      next.fund.uncalled -= call;
      next.fund.called += call;
      moveFundCash(next.fund, call, "call");
      logBooks(next, "lpCalled", call); // LP equity in for this deal — not income
    }
    moveFundCash(next.fund, -sq.fundPart, "purchase");
  }
  if (!fromFund) fundCashNeed(next, parcels, sq.sponsorPart);
  // Points are a financing cost, not purchase consideration — same split
  // refinance and the facility use (debtSvc vs borrowed/bought). Deposits
  // netted out of the cheque are a liability transfer, not a cheaper building.
  const pointsFee = bq.pointsFee ?? 0;
  if (coShare) {
    // Two cheques, booked to the deed apiece: the vehicle's share of the
    // points is its own financing cost. The tenants' deposits come across to
    // the sponsor's account (the managing owner holds them, moveDeposit), so
    // the consideration they settle is the sponsor's leg.
    const fundPts = Math.round(pointsFee * coShare);
    logBooks(next, "bought", sq.fundPart - fundPts, bbl, true);
    logBooks(next, "bought", sq.sponsorPart + (bq.deposits ?? 0) - (pointsFee - fundPts), bbl, false);
    if (!entity) creditBrokerFee(next, bbl);
    if (fundPts > 0) logBooks(next, "debtSvc", fundPts, bbl, true);
    if (pointsFee - fundPts > 0) logBooks(next, "debtSvc", pointsFee - fundPts, bbl, false);
  } else {
    logBooks(next, "bought", bq.equity + (bq.deposits ?? 0) - pointsFee, bbl, fromFund);
    // the fee found its way to a named shop, and the shop will remember
    if (!entity) creditBrokerFee(next, bbl);
    if (pointsFee > 0) logBooks(next, "debtSvc", pointsFee, bbl, fromFund);
  }
  // The vehicle took the tenants' deposits on as a liability rather than in
  // cash: `bought` above is gross of them, so they are consideration the
  // vehicle settled without a cheque (the right-purse identity, invariants.ts).
  if (fromFund && next.fund && (bq.deposits ?? 0) > 0) next.fund.deedSettled = (next.fund.deedSettled ?? 0) - (bq.deposits ?? 0);
  // If a named firm owned it, they are the seller — the money and the deed
  // both move, and their balance sheet is one building lighter.
  {
    const seller = ownerOf(next, bbl);
    // A failed sponsor's deed in the desk's package is still on its book the
    // month the desk took the relationship, but it is the desk's to sell: the
    // deed leaves the dead firm's book and the estate is not paid for it
    // (portfoliosale.ts tickPortfolios, the same deed bought by a firm).
    const deskTook = !!opts?.receiverFor && !!seller && seller.failedM !== undefined;
    if (deskTook) { seller.bbls = seller.bbls.filter((b) => b !== bbl); forgetDeed(seller, bbl, next); }
    // The seller's side of the closing is every buyer's (rivals.ts firmSells).
    if (seller && !deskTook) { firmSells(next, seller, bbl, price, "player", rec); mleg(next, "player", "cash", -price, "purchase", rk(seller)); }
    // A DESK'S REO, sold by its receiver (a single REO listing, or one deed of
    // its package): the price is the desk's. It swaps the deed for cash on the
    // desk's balance sheet, which moves its capital only by the gap to its
    // book (lenders.ts settleReoSale, at the closing). The buyer's leg is the
    // one every firm books for the same purchase (rivals.ts sellerKey,
    // portfoliosale.ts tickPortfolios: "x:receiver"). A package's deed is on
    // no listing, so it used to fall through to the private owner below and
    // was paid to "x:owner", or to whichever holder the register last read
    // on it (2026-12-04, test/reo-package-payee.mjs).
    else if (opts?.receiverFor || next.listings.some((l) => l.bbl === bbl && l.receiverFor)) {
      mleg(next, "player", "cash", -price, "purchase", "x:receiver");
    }
    // ...and a private owner is paid into its own account, its note paid off
    // out of the price (streetLoans.ts ownerSells).
    else {
      const to = ownerSells(next, parcels, bbl, price, "player");
      mleg(next, "player", "cash", -price, "purchase", to);
    }
  }
  clearRivalClaims(next, bbl);
  // A DEAL IS A RELATIONSHIP. You closed with a name, they got paid, and both
  // of you will remember it the next time either of you picks up the phone.
  { const seller = ownerOf(s, bbl); if (seller) tie(next, seller.id).deals++; }
  // the street's record of the deed's condition is yours now, on the holding (step 8 8.20)
  if (next.deedCond?.[bbl]) delete next.deedCond[bbl];
  if (next.deedWorks?.[bbl]) delete next.deedWorks[bbl];
  const holding: Holding = {
    bbl,
    boughtM: next.month,
    costBasis: price + Math.round(price * BUY_CLOSING),
    assessed: price, // the sale reassesses the property at the deal price
    loan: null,
    condition: gradeOf(s, rec),
    // The bricks, as a number, from the day the deed moves — the age of the
    // building plus what the last owner did about it. From here it is on you.
    // (a street deed some work left in its grade carries that work's index: step 8 8.20)
    condIdx: ownerOf(s, bbl) ? initialCondIdx(rec, next.month, gradeOf(s, rec)) : streetCondIdxAt(s, rec),
    // IT CLOSES ON THE HOUSE POLICY. A principal decides how they run buildings
    // once; a building that needs different treatment gets it on the panel.
    service: s.opsPolicy?.service ?? 0,
    stance: s.opsPolicy?.stance ?? 0,
    plan: s.opsPolicy?.plan ?? 1,
    // ...on auto-lease when the firm runs its book on auto
    ...(autoLeaseOnClose(s) ? { autoLease: true } : {}),
    // ...and the house minimum new lease, when one is set
    ...(s.minLeaseDefault ? { minLeaseSf: s.minLeaseDefault } : {}),
    svcIdx: SVC_START,
    tenants: [],
    cfHistory: [],
    // Vehicle deed — NOI and sale proceeds stay in fund.cash.
    ...(fromFund ? { fundOwned: true } : {}),
    // ...or a deed the fund co-owns at its share (vehicles.ts kind "co").
    ...(coShare ? { fundShare: coShare } : {}),
    // A landmark stays a landmark when the deed moves.
    ...(s.landmarks?.[bbl] !== undefined ? { landmarked: true } : {}),
  };
  // Whatever diligence did not find, you now own. It does not appear on the
  // closing statement; it appears eighteen months later as a roof.
  if (product !== "cash" && bq.principal > 0) {
    const prod = productById(product);
    // Same underwriting buyQuote used for the term sheet — lesser of cost or
    // value, in-place NOI on that basis, and the bridge stabilised view.
    // Originating on full `price` (and inPlace(..., price) which reassesses
    // tax off the deal) wrote a smaller loan than the card promised and left
    // free equity in the deal.
    const uwBasis = bq.uwBasis ?? price;
    // The grade the deed conveys at, not the pre-paper guess — the paper
    // and the distress knock are applied to `holding` further down, and the
    // desk underwrites the building it is actually lending on.
    const grade = conveyedGrade(s, rec, bbl);
    const stab = stabViewFor(rec, next.econ, grade, uwBasis);
    // ...and the SAME SPONSOR. buyQuote struck the sheet on the buyer's net
    // worth before the cheque left (a strong name is a tenth off on recourse
    // paper, a thin one is capped); sizing the closing without it wrote a
    // different coupon than the card and, on a loan near the $100K floor,
    // refused one the desk had just quoted (test/levered-close: a $182K shop
    // quoted $100,570 and closed at $99,724).
    holding.loan = originate(
      next, prod, uwBasis, inPlace(rec, next, bbl, uwBasis).noi, lev,
      grade, rec.class, stab, { nw: netWorth(s, parcels) }, rec.buildSpec, marketAppraisal(next, rec, bbl, grade, parcels),
    );
    // NO LOAN, NO CLOSING. The cheque above was the EQUITY on a quoted
    // principal; if the desk will not write that principal, closing anyway
    // conveys the building for the equity alone and the lender's money is a
    // gift from nobody. buyQuote applies originate's gates, so this should
    // not fire — it is the guard that refuses rather than pumps if they ever
    // drift apart again.
    if (!holding.loan) {
      return { s, err: `${prod.lender} will not fund the ${money(bq.principal)} it quoted. `
        + `Close with another lender or all cash.` };
    }
    // Belt: if float still drifts a dollar, the written balance is the quoted one.
    if (holding.loan && bq.principal > 0 && holding.loan.balance !== bq.principal) {
      holding.loan.balance = holding.loan.principal = bq.principal;
      recastPayment(holding.loan, next.month);
    }
  }
  // A live 1031: this purchase is replacement property, and the gain it can
  // carry is the part its price covers (applyExchangeReplacement). Not on a
  // fund deed: the vehicle's purchase cannot complete the sponsor's own
  // exchange (its basis is the LPs' too). A package applies its deeds as one
  // replacement, after all of them have conveyed (portfoliosale.ts).
  // A co-owned deed is replacement property at the sponsor's own share of the
  // price (§1031 runs taxpayer by taxpayer — vehicles.ts exchangeMinPrice).
  if (!entity && !fromFund && !opts?.noExchange) {
    applyExchangeReplacement(next, [{ h: holding, price: coShare ? Math.round(price * (1 - coShare)) : price }], rec.address);
  }
  // A DISTRESSED DEED ARRIVES DISTRESSED. The seller's urgency was priced in
  // the ask; what the buyer takes over is the reason for it — empty floors and
  // deferred plant. See genRentRoll for the measurement that forced this.
  const wasListing = s.listings.find((l) => l.bbl === bbl);
  const wasDistress = !!wasListing?.distress;
  if (wasDistress && rec.class !== "land" && rec.bldgArea > 0) {
    holding.condIdx = Math.max(0.30, (holding.condIdx ?? 0.7) - 0.10);
    holding.condition = condGrade(holding.condIdx);
  }
  // WHAT THE OFFERING MEMORANDUM SHOWED IS WHAT THE DEED CONVEYS.
  //
  // This used to call genRentRoll at the CLOSING, so the tape quoted market
  // occupancy, the player bought against that, and the deed handed over
  // whatever roll the dice then wrote. Both numbers were honest; they were not
  // the same number; and the one on screen at the moment of decision was the
  // wrong one. That is the whole of the "my building loses half its value the
  // second I buy it" complaint.
  //
  // A marketed building now carries its roll from the day it is listed (see
  // refreshListings), and the closing takes it over verbatim.
  //
  // SO DOES AN OFF-MARKET ONE. That used to be the exception here — "there is
  // no offering memorandum on a lot you cold-called about" — and it is not
  // true of this business. An off-market approach is made subject to
  // diligence: the roll and the operating statements arrive before anybody
  // signs, and if they are not what you were told you retrade or you walk.
  // Leaving it out meant the panel wrote a preview roll off today's `s.month`
  // and today's `s.econ` and the deed wrote a different one three months later
  // — the same fault the listing path fixed, still live on every door the
  // player knocked on. See Approach.roll and stampApproach.
  // A CLOSED DEAL IS THE OTHER HALF OF THE RELATIONSHIP, and it is filed
  // against the person you bought from before the deed changes hands and they
  // stop being that person. See owners.credit: a holder who has sold to you
  // once picks up the phone the next time, which is most of what a track
  // record buys anybody in this business.
  {
    const held = holderOf(next, parcels, bbl);
    if (held) credit(next, held.id);
  }
  const wasApproach = next.approaches[bbl];
  const paper = wasListing?.roll !== undefined || wasListing?.occ !== undefined ? wasListing
    : wasApproach && !wasApproach.refused && (wasApproach.roll !== undefined || wasApproach.occ !== undefined) ? wasApproach
    : null;
  if (paper) {
    holding.tenants = paper.roll ?? [];
    if (paper.occ !== undefined) holding.occ = paper.occ;
    if (paper.resRentPsf !== undefined) holding.resRentPsf = paper.resRentPsf;
    // ...and the grade the memorandum was priced at. The distress knock above
    // has already been applied to this value at listing time, so taking it
    // verbatim is what makes the NOI on the tape the NOI on the deed.
    // THE INDEX THE PAPER CARRIED, not month zero's. `initialCondIdx(rec)`
    // read the building's age at the START of the game whatever the closing
    // month, so a deed bought in year twenty closed newer than it was listed.
    if (paper.cond) { holding.condition = paper.cond; holding.condIdx = paper.condIdx ?? initialCondIdx(rec, next.month, paper.cond); }
    // THE DEPOSITS SETTLE HERE INSTEAD. genRentRoll normally credits them as it
    // writes the roll, because that is a closing; a roll written for a listing
    // passes settle=false, so the money moves at the deed rather than at the
    // advertisement. Cash in, liability up, no change in net worth.
    // Vehicle deed: deposits sit with the vehicle — same purse as the equity.
    // buyQuote already netted the disclosed roll out of the cheque — only the
    // remainder (a preview that grew, or a quote that missed the paper) moves.
    const extra = depositsOn(holding) - (bq.deposits ?? 0);
    // A roll that shrank owes the seller the difference: from the vehicle's
    // cash, a call, or a GP advance (vehiclePay) — never an overdraft.
    if (fromFund && next.fund) {
      if (extra >= 0) moveFundCash(next.fund, extra, "deposit");
      else vehiclePay(next, -extra, "deposit");
    } else next.cash += extra;
  } else {
    // genRentRoll settles the deposits through moveDeposit, which already puts
    // a vehicle deed's into fund.cash.
    genRentRoll(next, rec, holding, wasDistress);
  }
  // THE LISTING COMES WITH THE DEED (2026-12-11): the seller's asking-rent
  // book and the age of its space on offer, read off the street's roll that
  // is still standing at the closing (leasing.ts genRentRoll does the same on
  // the other conveyances; streetRolls.ts carries the player's to the street
  // on a sale). Without it the new owner's dark clock restarted here and its
  // book opened at the street's asking, whatever the space had sat at.
  // (the paper's roll path above does not run genRentRoll, which does it on the other)
  if (paper) takeStreetListing(next, rec, holding);
  next.holdings[bbl] = holding;
  // A RECEIVER'S SITE MAY HAVE A BUILDING HALF ON IT. If it does, what you
  // just bought is a job, not a lot, and you take it on at the closing.
  const soldLi = next.listings.find((l) => l.bbl === bbl);
  const halfBuilt = soldLi?.halfBuilt;
  if (!entity) { settleReoSale(next, soldLi, price); settleReoSurplus(next, soldLi, price); }
  next.listings = next.listings.filter((l) => l.bbl !== bbl);
  delete next.approaches[bbl];
  if (!entity) next.news.unshift({
    q: next.month, kind: "deal",
    // REPORTED, NOT NARRATED. This said "Deed recorded" in the passive voice of
    // a clerk. The same trade by a rival reads like a newspaper — name, an
    // appositive clause about who they are, and the number. The player got a
    // filing receipt. Now the paper covers them too, and the clause is earned:
    // every epithet behind it is a fact the player could have looked up.
    text: `${describeFirm(s)} has taken ${rec.address} at ${money(price)}`
      + `${holding.loan ? ` with a $${(holding.loan.principal / 1e6).toFixed(1)}M ${productById(holding.loan.product).lender} loan at ${holding.loan.ratePct}%` : ", all cash"}`
      + `${offMarket ? ", off-market" : ""}.`,
  });
  // THE PLAN A PURCHASE IS JUDGED AGAINST (reputation.ts): its going-in yield
  // on the price — what an income buyer underwrites first. Land and a husk
  // with no income have no going-in yield; their plan is the job built on them.
  {
    const noi = ownedHoldingNoiYr(next, parcels, holding);
    const l = next.deedCf?.[bbl];
    if (l && noi > 0 && price > 0) l.plan = { irr: noi / price };
  }
  if (halfBuilt) {
    // BUYING THE SITE IS TAKING THE JOB ON, and the job has to be fundable:
    // a $23M site with a half-built 32-storey tower on it carried $64M of
    // equity to finish that nothing checked, and a $40M firm bought it and
    // was bankrupt inside two years.
    const need = takeoverEquityNeed(next, parcels, bbl, halfBuilt);
    const have = fundableNow(next, parcels) - heldByRaises(next);
    if (!entity && need > have) {
      return { s, err: `Half-built site: needs ${money(need)} of equity to finish; you could fund ${money(Math.max(0, have))} after the purchase.` };
    }
    takeoverDevelopment(next, parcels, bbl, halfBuilt);
  }
  // THE LPs SEE THE ALLOCATION (fund.ts recordAllocation): a consequence,
  // never a refusal. The entitlement is read before the closing moved money.
  if (!entity) recordAllocation(next, bbl, rec.address, bq.equity, split, sq.entitled);
  if (!entity) {
    recordComp(next, parcels, rec, price, firmShort(s), ownerOf(s, bbl)?.name ?? (offMarket ? "a private owner" : "a listed seller"),
      s.listings.find((l) => l.bbl === bbl)?.distress, holding.condition, offMarket);
  }
  return { s: next };
}

// Nobody pays the ask without asking. `bid` is what you're offering against
// the asking price; the seller weighs it against how motivated they are and
// how hot the market is. Push too far and the deal dies rather than merely
// being refused — a listing you blew up goes to somebody else.
/**
 * WHAT THE SELLER DOES WITH YOUR NUMBER (PARITY_PLAN.md P1, 2026-11-06).
 *
 * An offer under the ask on the tape used to be a dice roll: a logistic curve
 * centred on a table of seller kinds (`reserveMidOf`), shifted by the street's
 * appetite index. The firms bidding on the same listing faced something else
 * entirely: the seller's own floor (`listingReserve`: a named firm's hold value
 * plus the tax and costs of selling, or the loan it must clear; an anonymous
 * holder's belief of value) and each other, in the month's bid round. One
 * building, two sellers, depending on who rang.
 *
 * Now there is one seller. Your offer goes into the same round as theirs: it
 * is taken when it clears the seller's own floor and beats every bid from a
 * firm that can close (`bidRound`, `landBidRound`). Under the floor it is a
 * no; under a better bid it is a no with the reason. The appetite index is
 * gone from this path because the appetite is the bids themselves.
 *
 * THE STREET'S NUMBERS ARE STANDING OFFERS (step 5 PR12b). The firms bid
 * on the tape in talks of their own (firmDeals.ts reviewTape): each has a
 * standing offer the seller holds, and the best of them (`O`) is what your
 * number must beat by a tick, wherever it binds (sellerNeeds: the seller's
 * walk-away max(F, O + tick)). There is no sealed round to run on your
 * offer, no best and final and no signed number left on the listing for the
 * next month: a number under what the seller would take hears that number,
 * and a firm's standing offer over yours is named. One offer a month
 * (`offeredM`), as the seller reads offers once a month.
 */
export function buyListing(
  s: GameState, parcels: ParcelTable, bbl: string, product: BuyProduct, lev = 1, bid?: number,
): { s: GameState; err?: string; msg?: string; refused?: boolean } {
  const listing = s.listings.find((l) => l.bbl === bbl);
  if (!listing) return { s, err: "That property is no longer on the market." };
  const cold = coldOnDeed(s, parcels, bbl);
  if (cold) return { s, err: coldRefuseMsg(cold) };
  // A TYPO IS NOT AN OFFER (playtest F3). A bid of zero, a negative or a
  // non-number fell through every test below to the insult branch, and the
  // seller pulled the listing. negotiate() asks for a real number; so does this.
  if (bid !== undefined && (!Number.isFinite(bid) || bid <= 0)) return { s, err: "Name a real number." };
  const price = Math.round(bid ?? listing.ask);
  // THE FULL ASK IS AN OFFER LIKE ANY OTHER. It used to skip the round and
  // close at the ask whatever the street was bidding, so the player bought at
  // the ask what a firm had bid ten per cent over. At or over the ask the
  // seller's floor is met; a better bid from a firm that can close still wins.
  // A number over the ask is paid in full, as a firm's is.
  // check the money is there before spending a negotiation on it
  const q = buyQuote(s, parcels, bbl, price, product, lev);
  // Same purse the closing uses — an offer you could fund at the table is an
  // offer worth making, and testing it against cash alone stopped bids the
  // firm could plainly have honoured.
  if (fundableNow(s, parcels) < q.equity) return { s, err: `That bid needs ${money(q.equity)} of equity; you are short.` };
  // A SELLER READS OFFERS ONCE A MONTH, as it reviews the street's once a
  // month. A second number the same month is not a new bid, it is a probe of
  // the first answer.
  if (listing.offeredM === s.month) return { s, err: "The seller has your offer for this month. Try again next month." };

  const next = clone(s);
  const rec = resolveRec(parcels, next, bbl);
  if (!rec) return { s, err: "Unknown parcel." };
  const floor = listingReserve(listing);
  // ONE RULEBOOK (step 5 PR6, PR12b): the seller takes a sealed number on the
  // same line it answers a negotiation on (acquire.ts sellerNeeds) — its next
  // ask to you, or in its last month its walk-away — and that line already
  // carries the best standing offer a firm has made this month (`O`): you
  // must beat it by a tick wherever it binds.
  const O = standingTop(next, bbl).price;
  const need = sellerNeeds(next, parcels, listing, rec, O).need;
  if (price >= need && price >= floor) {
    const done = executePurchase(next, parcels, bbl, price, product, false, lev);
    if (done.err) return { s, err: done.err };
    return { s: done.s, msg: `They took ${money(price)}.` };
  }
  const li = next.listings.find((l) => l.bbl === bbl);
  if (li) li.offeredM = next.month;
  // Refusal is not a purchase. Callers (and the toast path) used to treat a
  // missing `err` as "deed recorded," so a lowball that the seller waved off
  // still printed as a closing. `refused` carries the news without pretending
  // the deed changed hands — same shape as approachOwner.
  // NO NUMBER IS AN INSULT (step 5 PR5-6): a seller does not walk because an
  // offer is low, nor pull the listing; it says what it would take.
  const theirs = need > price ? ` The seller would take ${money(Math.max(need, floor))}.` : "";
  // the broker says other offers exist, not what they are (NAR SoP 1-15; firmDeals.ts streetView)
  const nIn = standingTop(next, bbl).n;
  const street = nIn > 0 ? ` ${nIn} firm${nIn === 1 ? " has an offer" : "s have offers"} in.` : "";
  next.news.unshift({ q: next.month, kind: "info", text: `Offer refused · ${parcels[bbl]?.address} · ${money(price)}.${theirs}${street} Ask unchanged.` });
  return { s: next, msg: `Refused.${theirs}${street} The ask stands.`, refused: true };
}

// ---- off-market: approach the owner ---------------------------------------
// Not everything is for sale. Refusal odds and premiums rise with assemblage
// pressure: the more neighbors you own, the harder the holdout squeezes.
// `owner`: the same squeeze on a firm that calls (firmDeals.ts) — the share of
// the neighbours that firm owns. Without it, the player's.
export function assemblagePressure(s: GameState, adjacency: Adjacency, bbl: string, owner?: Rival): number {
  const nbrs = adjacency[bbl] ?? [];
  if (!nbrs.length) return 0;
  return nbrs.filter((n) => owner ? ownerOf(s, n) === owner : s.holdings[n]).length / nbrs.length;
}

/**
 * MERGE THE LOTS YOU HAVE BEEN BUYING.
 *
 * Assemblage pressure has been in this file since the beginning: the more of a
 * block you own, the harder the last holdout squeezes, and every approach you
 * make gets dearer. That was a tax with no payoff — you could pay the premium
 * and still only ever build on one lot at a time.
 *
 * This is the payoff, and it is the whole reason anyone assembles: three lots
 * that carry six floors each carry one building of eighteen, on a plate three
 * times the size, with one core and one lobby instead of three. The envelope
 * is the sum of the deeds; the address is the biggest of them.
 *
 * Cost is real but small — survey, title, the lawyers who write it — because
 * the expensive part already happened at the closing table.
 */
export function mergeCost(s: GameState, lots: number): number {
  return Math.round((45_000 + 30_000 * lots) * s.econ.costIdx);
}

/** The parent of an assemblage, or the deed itself if it stands alone. */
export function siteRoot(s: GameState, bbl: string): string {
  return s.merged?.[bbl] ?? bbl;
}

/** Children folded into each parent — one scan of `merged`, not per call. */
function childrenIndex(s: GameState): Map<string, string[]> {
  const idx = new Map<string, string[]>();
  for (const [child, parent] of Object.entries(s.merged ?? {})) {
    const arr = idx.get(parent);
    if (arr) arr.push(child);
    else idx.set(parent, [child]);
  }
  return idx;
}

/** Every deed in a site — the root plus every child folded into it. */
export function siteDeeds(s: GameState, bbl: string, kids?: Map<string, string[]>): string[] {
  const root = siteRoot(s, bbl);
  return [root, ...(kids ?? childrenIndex(s)).get(root) ?? []];
}

/** Static lot area of an entire site (root + every child's original dirt). */
export function siteLotArea(
  s: GameState, parcels: ParcelTable, bbl: string, kids?: Map<string, string[]>,
): number {
  return siteDeeds(s, bbl, kids).reduce((a, d) => a + (parcels[d]?.lotArea ?? 0), 0);
}

/**
 * Cheap gate for the land desk: is there ANY owned site touching this one?
 * O(neighbours of this site), not a walk of the whole owned block. The desk
 * used to BFS the contiguous component on every render of every selected
 * parcel — including buildings with nothing to assemble — and every click
 * hitching on that walk is what the player felt.
 */
export function hasOwnedSiteNeighbor(
  s: GameState, adjacency: Adjacency, bbl: string,
): boolean {
  if (!s.holdings[bbl]) return false;
  const root = siteRoot(s, bbl);
  const touch = (d: string): boolean => {
    for (const n of adjacency[d] ?? []) {
      if (!s.holdings[n]) continue;
      if ((s.merged?.[n] ?? n) !== root) return true;
    }
    return false;
  };
  if (touch(root)) return true;
  for (const [child, parent] of Object.entries(s.merged ?? {})) {
    if (parent === root && touch(child)) return true;
  }
  return false;
}

/**
 * Site roots that share a property line with this site — adjacency walks
 * every deed in the assemblage, so a neighbour that only touches a folded
 * child still counts as contiguous. Roots, not children, so the caller can
 * treat already-assembled sites as single nodes.
 */
export function siteNeighborRoots(
  s: GameState, adjacency: Adjacency, bbl: string, kids?: Map<string, string[]>,
): string[] {
  const index = kids ?? childrenIndex(s);
  const mine = new Set(siteDeeds(s, bbl, index));
  const roots = new Set<string>();
  for (const d of mine) {
    for (const n of adjacency[d] ?? []) {
      if (mine.has(n)) continue;
      if (!s.holdings[n]) continue;
      roots.add(siteRoot(s, n));
    }
  }
  return [...roots];
}

/**
 * Owned contiguous sites reachable from `bbl` — the whole block of dirt you
 * can legally fold into one assemblage from this corner, as site roots.
 */
export function contiguousOwnedRoots(
  s: GameState, adjacency: Adjacency, bbl: string,
): string[] {
  if (!s.holdings[bbl]) return [];
  const kids = childrenIndex(s);
  const start = siteRoot(s, bbl);
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of siteNeighborRoots(s, adjacency, cur, kids)) {
      if (seen.has(n)) continue;
      seen.add(n);
      queue.push(n);
    }
  }
  return [...seen];
}

function assembleBlocker(
  s: GameState, parcels: ParcelTable, bbl: string, payoff = false,
): string | null {
  const root = siteRoot(s, bbl);
  for (const d of siteDeeds(s, root)) {
    // A lot a firm folded into this site before you bought it is part of the
    // site, not a deed of its own (rivals.ts tickRivalAssembly).
    if (!s.holdings[d] && d !== root && s.merged?.[d] === root && s.holdings[root]) continue;
    if (!s.holdings[d]) return "You have to own every lot in the assemblage.";
    const rec = resolveRec(parcels, s, d);
    // Children already have lotArea 0 on the resolved record — vacancy is
    // judged on the ROOT of each site being folded in. A child of another
    // assemblage is reached via its root, never alone.
    if (d !== root) continue;
    if (!rec) return "Unknown parcel.";
    if (rec.class !== "land" || rec.bldgArea > 0) {
      return `${rec.address} still has a building on it. Clear the site before folding the deeds together.`;
    }
    if (s.landmarks?.[d] !== undefined) {
      return `${rec.address} is landmarked. Its envelope is frozen and it cannot be folded into a bigger site.`;
    }
    if (s.developments[d]) return `Construction is already underway at ${rec.address}.`;
    if (s.holdings[d].sale) return `${rec.address} is on the market — pull the listing first.`;
    if (s.groundLeases?.[d]) return `${rec.address} is under a ground lease. It is not yours to build on.`;
    if (!payoff && (s.holdings[d].loan || (s.holdings[d].mezz?.balance ?? 0) > 0)) {
      return `${rec.address} still has a mortgage. Pay it off before you fold the title.`;
    }
    // A lot in the portfolio facility can be folded: the pool lender holds the
    // lien and consents to the replat, and the merged site stays in its pool
    // (see assembleLots). Only the pool's minimum size is checked there.
  }
  return null;
}

/**
 * What retiring the paper on an assemblage costs: every deed's senior and mezz
 * balance plus any break fee. A merger re-papers the title, and no lender
 * keeps a lien on a lot that has just become part of somebody else's site,
 * so the loans come off at the filing (payOffLoan, deed by deed).
 */
export function assemblyPayoff(s: GameState, bbls: string[]): { due: number; balance: number; penalty: number; deeds: string[] } {
  let due = 0, balance = 0, penalty = 0;
  const deeds: string[] = [];
  for (const d of [...new Set(bbls.flatMap((b) => siteDeeds(s, siteRoot(s, b))))]) {
    const h = s.holdings[d];
    if (!h) continue;
    const parts = [h.loan ? payOffDue(h.loan, s.month, s.econ) : null, h.mezz && h.mezz.balance > 0 ? payOffDue(h.mezz, s.month, s.econ) : null];
    let any = false;
    for (const p of parts) if (p && p.due > 0) { due += p.due; balance += p.balance; penalty += p.penalty; any = true; }
    if (any || h.loan) deeds.push(d);
  }
  return { due, balance, penalty, deeds };
}

export function assembleLots(
  s: GameState, parcels: ParcelTable, adjacency: Adjacency, bbls: string[],
  opts: { payoff?: boolean } = {},
): { s: GameState; err?: string; msg?: string } {
  // Normalise to site roots. Passing a child, or the same site twice, or two
  // already-assembled parents that touch, all collapse to one node per site.
  const roots = [...new Set(bbls.map((b) => siteRoot(s, b)))];
  if (roots.length < 2) return { s, err: "Assemblage takes at least two lots." };
  for (const r of roots) {
    if (!s.holdings[r]) return { s, err: "You have to own every lot in the assemblage." };
    { const why = consentFor(s, s.holdings[r], "assemble"); if (why) return { s, err: why }; }
    if (s.holdings[r].groundRentOut) return { s, err: "You sold the land under this building. Buy the land back first." };
    const why = assembleBlocker(s, parcels, r, !!opts.payoff);
    if (why) return { s, err: why };
  }

  // CONTIGUOUS across site footprints — a neighbour that only touches a
  // folded child of an existing assemblage still joins the site. Walk the
  // root graph with site-aware adjacency.
  const set = new Set(roots);
  const seen = new Set([roots[0]]);
  const queue = [roots[0]];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of siteNeighborRoots(s, adjacency, cur)) {
      if (set.has(n) && !seen.has(n)) { seen.add(n); queue.push(n); }
    }
  }
  if (seen.size !== roots.length) {
    return { s, err: "Lots are not contiguous. An assemblage must be one site." };
  }

  // THE POOL LENDER CONSENTS TO A REPLAT OF ITS OWN COLLATERAL. Lots pledged
  // to the facility merge like any others and the new site takes their place
  // in the pool (an unpledged lot folded in joins the lender's collateral).
  // What the lender will not do is let the pool fall under its minimum.
  const fac = s.facility;
  const pooled = fac ? roots.flatMap((r) => siteDeeds(s, r)).filter((d) => fac.bbls.includes(d)) : [];
  if (fac && pooled.length && fac.balance > 0) {
    const after = fac.bbls.length - pooled.length + 1;
    if (after < FACILITY_MIN_ASSETS) {
      return { s, err: `Merge would leave the facility with ${after} assets; it needs at least ${FACILITY_MIN_ASSETS}. Pledge another building or repay the balance first.` };
    }
  }

  // Fee is on the number of DEEDS changing hands in the filing, not just the
  // number of already-assembled sites — three lots already folded once still
  // cost three when you pull in a fourth.
  const allDeeds = roots.flatMap((r) => siteDeeds(s, r));
  const cost = mergeCost(s, allDeeds.length);
  // Survey, title and counsel on dirt you already own — pre-development legal
  // spend, and it comes off the line like every other professional fee. The
  // per-deed price and the contiguity rule above are untouched.
  // the paper on the lots, retired at the filing if asked (payOffLoan's rules)
  const debt = opts.payoff ? assemblyPayoff(s, roots) : { due: 0, balance: 0, penalty: 0, deeds: [] as string[] };
  if (fundableNow(s, parcels) < cost + debt.due) {
    return {
      s, err: debt.due > 0
        ? `The filing ($${(cost / 1e3).toFixed(0)}K) and retiring the loans on the lots ($${(debt.due / 1e3).toFixed(0)}K) need $${((cost + debt.due) / 1e3).toFixed(0)}K — you're short.`
        : `The survey, the title work and the lawyers run $${(cost / 1e3).toFixed(0)}K — you're short.`,
    };
  }
  if (debt.deeds.length) {
    let cur = s;
    for (const d of debt.deeds) {
      const r = payOffLoan(cur, parcels, d);
      if (r.err) return { s, err: r.err };
      cur = r.s;
    }
    s = cur;
  }

  // Parent = largest site by total dirt (not just the root's original lot),
  // so growing a strip does not keep demoting a carefully built assemblage
  // to a child of a newly attached scrap.
  const sorted = [...roots].sort((a, b) => siteLotArea(s, parcels, b) - siteLotArea(s, parcels, a));
  const parent = sorted[0];
  const next = clone(s);
  fundAndBook(next, parcels, cost, "dev", { bbl: parent });
  if (!next.merged) next.merged = {};

  for (const root of sorted.slice(1)) {
    // Fold every deed of the demoted site onto the new parent — including
    // the root itself and any children it already had. Leaving children
    // pointed at a demoted parent was the chain-merge bug: invariants
    // forbade parent-of-parent, and resolveRec dropped the orphaned area.
    for (const d of siteDeeds(next, root)) {
      if (d === parent) continue;
      // The site's equity is every lot's equity: fold the lot's ledger in. A
      // lot that was already a child had its ledger folded into its old root,
      // which is one of the deeds being folded here.
      if (!next.merged[d]) mergeDeedLedger(next, d, parent, next.holdings[d].boughtM);
      next.merged[d] = parent;
      mergedTouched();
      // an absorbed lot (a firm's site you bought) has no deed of its own
      if (next.holdings[d]) {
        next.holdings[parent].costBasis += next.holdings[d].costBasis;
        next.holdings[d].costBasis = 0;
      }
    }
  }

  // the merged site replaces its lots in the facility's collateral
  if (pooled.length && next.facility) {
    const nb = next.facility.bbls.map((b) => (next.merged?.[b] ? parent : b));
    if (!nb.includes(parent)) nb.push(parent);
    next.facility.bbls = [...new Set(nb)];
  }

  const rec = resolveRec(parcels, next, parent)!;
  const deedsN = siteDeeds(next, parent).length;
  // A NEW PARCEL IS APPRAISED AS ONE (2026-12-02). The site held the year's
  // appraisal of the lot it grew from (value.ts annualAppraisals: struck each
  // January) until the next January, and each folded lot kept its own, so the
  // owner saw the old lot's number on the new site (owner: "I assembled 5 lots
  // and it's still the same value as the one I used to assemble it"). A replat
  // is a new legal parcel and is appraised as one on the day it is recorded.
  {
    const ph = next.holdings[parent];
    if (ph) { ph.yrApprV = Math.round(liveHoldingValue(next, rec, ph, parcels)); ph.yrApprY = Math.floor(next.month / 12); }
    for (const d of siteDeeds(next, parent)) {
      if (d === parent || !next.holdings[d]) continue;
      next.holdings[d].yrApprV = 0; next.holdings[d].yrApprY = Math.floor(next.month / 12);
    }
  }
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Assembled · ${rec.address} · ${deedsN} lots merged into one ${Math.round(rec.lotArea).toLocaleString()} sf site, `
      + `${(rec.lotArea * Math.max(rec.farMaxComm, rec.farMaxRes) / 1000).toFixed(0)}k sf buildable, `
      + `${Math.round(rec.lotArea * 0.7).toLocaleString()} sf floor plate. `
      + `Land now marked at $${landPsfNow(rec, next.econ).toFixed(0)}/sf.`
      + (pooled.length ? ` The merged site stays pledged to the facility.` : ""),
  });
  return { s: next, msg: `${deedsN} lots merged into one site at ${rec.address}.` };
}

/**
 * GRANT A GROUND LEASE ON A LOT YOU ARE NOT GOING TO BUILD ON.
 *
 * Land costs 1.2% a year to hold vacant. A ground lease is the real answer:
 * somebody else puts a building on your dirt, you take a coupon with a chosen
 * review structure and no operating risk, and you do not get the site back
 * for a very long time. The trade is income now against every cycle you will
 * sit through unable to build on it — and against the improvement reverting
 * to you at the end, aged.
 */
export const GROUND_REVIEW_LABEL: Record<GroundReview, string> = {
  fixed: "Fixed bumps",
  cpi: "CPI indexed",
  fmv: "FMV reappraisal",
};

/**
 * HOW LONG A GROUND LEASE HAS TO BE.
 *
 * Pads (shops, storage, dealerships) clear from 49 years — still a generation,
 * not a construction loan horizon. Full office / multifamily towers need 75+,
 * which is what leasehold lenders actually underwrite. Shorter paper used to
 * plant a max-FAR tower on $2M of dirt and hand the bones back for free.
 */
export const GROUND_TERM_MIN = 49;
/**
 * Minimum term before a tower-scale lessee program is allowed.
 * [S≠] "What leasehold lenders underwrite" is not 75 years: Freddie Mac's
 * Multifamily Seller/Servicer Guide ch. 30 (§30.2, 2026) asks for the ground
 * lease to run 10 years past maturity on a fully amortising loan, the longer
 * of amortisation + IO or 20 years past maturity on a subordinated one, and
 * 30 years past maturity on an unsubordinated one — 40-60 years on a 10-30
 * year loan. Still to be reconciled; left as a game floor.
 */
export const GROUND_TOWER_TERM_MIN = 75;

function isTowerGroundUse(use: BuiltClass): boolean {
  return use === "office" || use === "multifamily";
}

/**
 * THE FEE OWNER'S CASH FLOW ON AN ABSOLUTELY-NET GROUND LEASE.
 *
 * This game's form puts every property-level and transaction-level obligation
 * on the lessee: taxes, insurance, operation, construction, TI and the brokers
 * and lawyers who paper their leasehold. That is a specific deal structure,
 * not a claim that every ground lease in the world closes for free. It is the
 * structure quoted by this desk, and the player must be able to audit it.
 */
export function groundLeaseExpenseBreakdown(rentYr: number) {
  return {
    grossRentYr: Math.max(0, Math.round(rentYr)),
    propertyTaxYr: 0,
    insuranceYr: 0,
    operatingYr: 0,
    tiAtSigning: 0,
    brokerageAtSigning: 0,
    legalAtSigning: 0,
    netRentYr: Math.max(0, Math.round(rentYr)),
  };
}

export function groundLeaseQuote(
  s: GameState, parcels: ParcelTable, bbl: string, years: number, review: GroundReview = "fixed",
) {
  const raw = parcels[bbl];
  if (!raw || raw.class !== "land" || (raw.bldgArea ?? 0) > 0) return null;
  if ((s.built?.[bbl]?.bldgArea ?? 0) > 0) return null;
  if (years < GROUND_TERM_MIN) return null;
  const bare = bareLandRec(parcels, s, bbl);
  if (!bare || !bare.lotArea) return null;
  const land = landValue(bare, s.econ);
  // How hard the structure is to place: FMV paper is the hardest for a lessee
  // to finance, fixed the easiest, and short pad paper has fewer takers. This
  // sets the arrival odds (tickGroundLeases), not the price.
  let takeMult = review === "fmv" ? 0.55 : review === "cpi" ? 0.85 : 1.0;
  if (years < GROUND_TOWER_TERM_MIN) {
    takeMult *= 0.45 + 0.55 * ((years - GROUND_TERM_MIN) / (GROUND_TOWER_TERM_MIN - GROUND_TERM_MIN));
  }
  // Short fixed paper steps harder — two polite +10%s over a pad life never
  // tracked the residual the fee owner was giving up.
  const stepPct = review === "fixed"
    ? (years >= GROUND_TOWER_TERM_MIN ? 12 : years >= 60 ? 14 : 16)
    : 0;
  const stepEveryM = review === "fixed" ? 120 : review === "cpi" ? 12 : GROUND_FMV_RESET_M;
  // THE OPENING COUPON IS THE ONE THAT MAKES THE LEASE WORTH THE LAND (value.ts
  // groundRentRate): the stepped rent to the term's end (or, on FMV paper, to
  // the first reset) plus the land then, on the one leased-fee arithmetic
  // every ground lease is marked with. The structure moves the coupon because
  // it moves what the fee owner gets later — a slow fixed step or no step
  // leaves more of the land's growth to the reversion or the reset, so it
  // opens dearer. It was the index × 0.62 + 2.5 with term, review and
  // residual multipliers that cited nothing, on a yield no other reader used,
  // so a lease marked 0.85-1.04 × land the day it was signed.
  const stepFrac = review === "fixed" ? stepPct / 100 : review === "cpi" ? cpiGroundStep(s.econ) : 0;
  let capPct = 100 * groundRentRate(s.econ, stepFrac, stepEveryM / 12,
    review === "fmv" ? Math.min(stepEveryM / 12, years) : years);
  // FMV paper caps its resets at fmvCapPct a year from the opening rent; when
  // the growth a buyer underwrites outruns that cap the closed form above
  // opens below the land, so solve the rent on the leased fee itself
  // (value.ts neutralGroundRent; unchanged whenever the cap does not bind).
  const fmvCapPct = 3.5;
  if (review === "fmv" && land > 0) {
    const termsFor = (R: number) => groundLeaseTerms({
      bbl, startM: s.month, endM: s.month + years * 12, rentYr: R, openRentYr: R,
      stepPct: 0, stepEveryM, lastStepM: s.month, tenant: "", review, fmvCapPct,
    } as GroundLease, s.econ, s.month);
    capPct = 100 * neutralGroundRent(land, s.econ, termsFor, land * capPct / 100) / land;
  }
  const rentYr = Math.round(land * (capPct / 100));
  const padOnly = years < GROUND_TOWER_TERM_MIN;
  return {
    land, rentYr, capPct: +capPct.toFixed(2), years, review,
    stepPct, stepEveryM, takeMult, fmvCapPct,
    /** Shorter than tower term: only pad uses will take. */
    padOnly,
    cashFlow: groundLeaseExpenseBreakdown(rentYr),
    reviewNote: review === "fixed"
      ? `+${stepPct}% every ten years (preferred by leasehold lenders)`
      : review === "cpi"
        ? "Annual CPI (2% floor, 4% cap); tracks inflation, not land value"
        : "FMV reset every 20 years, capped at 3.5%/yr compounded; shares land appreciation",
    termNote: padOnly
      ? `Under ${GROUND_TOWER_TERM_MIN} years: pad sites only (shops, storage, dealerships). Towers need a longer term; improvements do not revert free.`
      : `${GROUND_TOWER_TERM_MIN}+ years: towers allowed; improvements revert with the land.`,
  };
}

/**
 * OFFERING IS A LISTING, NOT A CLOSING. The offer sits on the holding; the
 * counterparty arrives through tickGroundLeases at odds set by demand, the
 * build climate, and how hard the review structure is to underwrite.
 */
export function offerGroundLease(
  s: GameState, parcels: ParcelTable, bbl: string, years: number, review: GroundReview = "fixed",
): { s: GameState; err?: string; msg?: string } {
  if (!s.holdings[bbl]) return { s, err: "You don't own that." };
  { const why = consentFor(s, s.holdings[bbl], "groundLease"); if (why) return { s, err: why }; }
  if (s.holdings[bbl].groundRentOut) return { s, err: "You are the ground lessee; you do not own the land." };
  if (s.groundLeases?.[bbl]) return { s, err: "It is already ground-leased." };
  if (s.holdings[bbl].groundOffer) return { s, err: "Already offered for ground lease." };
  if (s.holdings[bbl].btsOffer || s.btsProspects?.[bbl]) {
    return { s, err: "It is marketed for a build-to-suit. Withdraw that before offering a ground lease." };
  }
  if (s.holdings[bbl].sale) return { s, err: "It is listed for sale. Withdraw the listing first." };
  if (s.developments[bbl]) return { s, err: "Construction is already under way." };
  if (s.merged?.[bbl]) return { s, err: "That lot is part of an assemblage. Ground-lease the whole site." };
  // A land loan and a ground lease cannot share the same dirt: the land desk
  // underwrites vacant carry, and the moment a coupon appears the collateral
  // is income paper. Clear the lien before you encumber the fee.
  if (s.holdings[bbl].loan || (s.holdings[bbl].mezz?.balance ?? 0) > 0) {
    const bal = Math.round(
      (s.holdings[bbl].loan?.balance ?? 0) + (s.holdings[bbl].mezz?.balance ?? 0),
    );
    return {
      s,
      err: `Pay off the mortgage first ($${bal.toLocaleString()} left, Debt → Pay off). A lender will not sit under a ground lease.`,
    };
  }
  if (s.facility?.bbls?.includes(bbl)) {
    return { s, err: "Release it from the facility first. The facility does not lend against a leased fee." };
  }
  const term = Math.round(years);
  if (term < GROUND_TERM_MIN) {
    return {
      s,
      err: `A ground lease must run at least ${GROUND_TERM_MIN} years.`,
    };
  }
  const q = groundLeaseQuote(s, parcels, bbl, term, review);
  if (!q || q.rentYr <= 0) return { s, err: "No ground tenant will take that site." };
  const next = clone(s);
  next.holdings[bbl].groundOffer = { years: term, sinceM: next.month, review };
  return {
    s: next,
    msg: `Offered a ${term}-year ground lease (${GROUND_REVIEW_LABEL[review]})`
      + (q.padOnly
        ? `. Pad sites only until year ${GROUND_TOWER_TERM_MIN}; improvements do not revert free.`
        : `. Long enough for a tower; improvements revert with the land.`)
      + ` Awaiting a ground tenant.`,
  };
}

/**
 * THE LEASED FEE LEFT YOUR BOOK.
 *
 * Selling or losing a leased fee does not cancel the lease. The coupon and
 * the reversion go with the deed. We keep the encumbrance on
 * `cityGroundLeases` so the site cannot reappear as freehold inventory (or get
 * torn down under the lessee) until the term ends.
 */
export function transferGroundLeaseOffBook(s: GameState, bbl: string): void {
  const gl = s.groundLeases?.[bbl];
  if (!gl) return;
  (s.cityGroundLeases ??= {})[bbl] = { ...gl };
  delete s.groundLeases![bbl];
  if (s.groundLeases && !Object.keys(s.groundLeases).length) delete s.groundLeases;
  const h = s.holdings[bbl];
  if (h) delete h.groundLeased;
}

/** Live ground lease on a parcel — yours, or one that left with a sold fee. */
export function liveGroundLease(s: GameState, bbl: string): GroundLease | undefined {
  return s.groundLeases?.[bbl] ?? s.cityGroundLeases?.[bbl];
}

/** Withdraw the offer. Nothing has signed, so nothing unwinds. */
export function pullGroundOffer(s: GameState, bbl: string): { s: GameState; err?: string; msg?: string } {
  if (!s.holdings[bbl]?.groundOffer) return { s, err: "It is not offered for ground lease." };
  const next = clone(s);
  delete next.holdings[bbl].groundOffer;
  return { s: next, msg: "Ground lease offer withdrawn." };
}

const GROUND_TENANTS: { name: string; use: BuiltClass; lead: "fast" | "mid" | "slow" }[] = [
  { name: "a hotel operator", use: "multifamily", lead: "mid" },
  { name: "a grocery chain", use: "retail", lead: "fast" },
  { name: "a self-storage operator", use: "industrial", lead: "fast" },
  { name: "a hospital system", use: "office", lead: "slow" },
  { name: "a car dealership group", use: "retail", lead: "fast" },
  { name: "a data-centre developer", use: "industrial", lead: "mid" },
  { name: "a church", use: "office", lead: "mid" },
  { name: "a university", use: "office", lead: "slow" },
];

/** Weight lessees by whether their product fits the envelope and the term. */
function pickGroundTenant(s: GameState, parcels: ParcelTable, bbl: string, years: number) {
  const bare = bareLandRec(parcels, s, bbl);
  const far = bare ? farMaxFor(bare) : 3;
  const demand = parcels[bbl]?.demandScore ?? 50;
  const padOnly = years < GROUND_TOWER_TERM_MIN;
  let total = 0;
  const weights = GROUND_TENANTS.map((t) => {
    let w = 1;
    // Short paper: shops and sheds only. Hotels / hospitals / universities
    // need a leasehold a lender will amortise — that is the tower floor.
    if (padOnly && isTowerGroundUse(t.use)) w = 0;
    if (t.use === "industrial") w *= far > 6 ? 0.25 : far > 3.5 ? 0.55 : 1.15;
    if (t.use === "retail") w *= far > 8 ? 0.35 : demand < 35 ? 0.55 : 1.1;
    if (t.use === "office") w *= far < 2 ? 0.35 : far >= 4 ? 1.15 : 0.9;
    if (t.use === "multifamily") w *= far < 2.5 ? 0.4 : far >= 4 ? 1.2 : 1;
    if (t.name.includes("hotel")) w *= far < 3 || demand < 40 ? 0.25 : 1.1;
    if (t.name.includes("church")) w *= far > 5 || demand > 70 ? 0.3 : 1;
    if (t.name.includes("university") || t.name.includes("hospital")) w *= far < 2.5 ? 0.4 : 1;
    total += w;
    return w;
  });
  if (total <= 0) {
    // Degenerate lot under a short term — force a pad use that can still build.
    return GROUND_TENANTS.find((t) => t.use === "retail" || t.use === "industrial") ?? GROUND_TENANTS[1]!;
  }
  let r = rng(s, "sales") * Math.max(1e-9, total);
  for (let i = 0; i < GROUND_TENANTS.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return GROUND_TENANTS[i]!;
  }
  return GROUND_TENANTS[GROUND_TENANTS.length - 1]!;
}

/**
 * Gross SF a ground lessee may build under zoning — same envelope clamp as
 * `planDevelopment`. Exported so the harness can lock the FAR bug closed.
 */
export function groundLesseeBuildableSf(
  s: GameState, parcels: ParcelTable, bbl: string, use: BuiltClass,
): { sf: number; floors: number; far: number; envelope: number } | null {
  const bare = bareLandRec(parcels, s, bbl);
  if (!bare || !bare.lotArea) return null;
  const far = farMaxFor(bare);
  const cov = use === "industrial" ? 0.72 : use === "retail" ? 0.55 : 0.62;
  // THE SAME CAP THE PLANNER AND THE CITY OBEY. This desk carried its own
  // table — four storeys of industrial — while dev.ts caps sheds at two, and
  // the invariant that polices massing caught a lessee putting up a
  // four-storey warehouse the city itself is not allowed to build.
  const useCap = MAX_FLOORS_BY_USE[use as DevUse] ?? 18;
  const floors = Math.max(1, Math.min(useCap, Math.ceil(far / Math.max(0.08, cov))));
  // SAME ENVELOPE CAP AS PLAYER DEVELOPMENT. Coverage × floors used to overrun
  // legal FAR whenever the top storey was a partial plate — the lessee planted
  // a bigger building than zoning allowed. Cap gross area at lot × FAR.
  // Do NOT floor at 4,000 sf afterward: on a small lot that punched back
  // through the envelope and recreated the bug.
  const envelope = bare.lotArea * far;
  const gsf = Math.min(bare.lotArea * cov * floors, envelope);
  if (gsf < 2000) return null;
  const sf = Math.round(gsf / 100) * 100;
  return { sf, floors, far, envelope };
}

function lesseeProgram(
  s: GameState, parcels: ParcelTable, bbl: string, use: BuiltClass, lead: "fast" | "mid" | "slow", years: number,
) {
  // Tower programs refuse short paper — caller should have filtered, but belt.
  if (years < GROUND_TOWER_TERM_MIN && isTowerGroundUse(use)) return null;
  const built = groundLesseeBuildableSf(s, parcels, bbl, use);
  if (!built) return null;
  const [bLo, bHi] = BUILD_MONTHS[use];
  const stretch = lead === "slow" ? 1.2 : lead === "mid" ? 1.05 : 1;
  // [D] The middle of the class's sourced build range (BUILD_MONTHS, market.ts),
  // the mean of the uniform draw this replaced (step 7 PR 7.01, design D16).
  // A lessee's schedule is its own plan, set by its use and its lead, not
  // dice. The draw was on "dev", the player's own construction stream, so
  // every lessee that built re-rolled the player's overruns and delays.
  const months = Math.round(((bLo + bHi) / 2) * stretch);
  return { sf: built.sf, floors: built.floors, months, use };
}

/**
 * What it costs the fee owner to TAKE the leasehold improvement on short paper.
 * Depreciated replacement, haircut for leasehold buyout — not a free skyline.
 */
export function groundLeaseImprovementBuyout(
  s: GameState, parcels: ParcelTable, bbl: string,
  standing: { class: BuiltClass; bldgArea: number; floors: number; yearBuilt: number; mix?: ParcelRecord["mix"] },
): number {
  const raw = parcels[bbl];
  if (!raw || standing.bldgArea <= 0) return 0;
  const asRec = { ...raw, ...standing, yearBuilt: standing.yearBuilt };
  const repl = replacementCost(asRec, s.econ);
  const ageYrs = Math.max(0, START_YEAR + Math.floor(s.month / 12) - standing.yearBuilt);
  const life = standing.class === "industrial" ? 40 : standing.class === "retail" ? 35 : 50;
  const remaining = Math.max(0.18, 1 - ageYrs / life);
  // Leasehold buyout, not a freehold construction invoice.
  return Math.max(0, Math.round(repl * remaining * 0.55));
}

/** Long paper earns free reversion; shorter paper does not. */
export function groundLeaseFreeReversion(gl: GroundLease): boolean {
  const years = (gl.endM - gl.startM) / 12;
  return years + 1e-6 >= GROUND_TOWER_TERM_MIN;
}

function startLesseeJob(s: GameState, bbl: string, use: BuiltClass, sf: number, floors: number, months: number) {
  const deliverM = s.month + months;
  (s.cityJobs ??= []).push({
    bbl, use, sf, floors, startM: s.month, deliverM, groundLease: true,
    mix: { [use]: 1 } as never,
  });
  queueSupplyProject(s, {
    bbl,
    source: "ground-lease",
    deliverM,
    sfByUse: { [use]: rentableFromSpec(sf, floors) },
  });
}

/**
 * Hand a standing lessee improvement back to the fee owner — vacant, aged from
 * when it actually opened, not marked as a delivery that just topped out.
 */
function revertLesseeImprovement(
  s: GameState, parcels: ParcelTable, bbl: string, h: Holding,
  standing: { class: BuiltClass; bldgArea: number; floors: number; yearBuilt: number; mix?: ParcelRecord["mix"] },
  gl: GroundLease,
) {
  const raw = parcels[bbl];
  const asRec = { ...(raw!), ...standing, yearBuilt: standing.yearBuilt };
  h.condIdx = initialCondIdx(asRec, s.month);
  delete h.parts;   // a building it never had: its parts start from this condition (value.ts syncParts)
  h.condition = condGrade(h.condIdx);
  // Opened when the lessee topped out — not today. An aged shell is vacant
  // work, not a brand-new delivery with a four-year lease-up mark.
  h.deliveredM = gl.builtM ?? Math.max(0, (standing.yearBuilt - START_YEAR) * 12);
  h.tenants = [];
  h.occ = 0;
  h.service = h.service ?? 0;
  h.stance = h.stance ?? 0;
  h.plan = h.plan ?? 1;
}

/**
 * TERMINATE A DEFAULTED GROUND LEASE.
 *
 * Long paper (≥75y): the leasehold is the fee owner's security — dirt and
 * standing bones revert vacant, free. Short paper: default is not a free
 * tower. Mid-build always clears to dirt. Opened short leases clear the
 * improvement unless the fee owner can fund a leasehold buyout this month.
 */
export function defaultGroundLease(
  s: GameState, parcels: ParcelTable, bbl: string,
): boolean {
  const gl = s.groundLeases?.[bbl];
  const h = s.holdings[bbl];
  if (!gl || !h) return false;
  const standing = s.built?.[bbl];
  const address = parcels[bbl]?.address ?? bbl;
  const duringBuild = gl.builtM === undefined
    && (s.cityJobs ?? []).some((j) => j.bbl === bbl && j.groundLease);
  const freeBones = groundLeaseFreeReversion(gl);

  delete s.groundLeases![bbl];
  if (s.groundLeases && !Object.keys(s.groundLeases).length) delete s.groundLeases;
  delete h.groundLeased;
  // A default after opening should have no live frame, but cancelling here
  // makes the ownership transition correct for old saves and edge cases too.
  s.cityJobs = (s.cityJobs ?? []).filter((j) => !(j.bbl === bbl && j.groundLease));
  cancelSupplyProject(s, bbl);

  if (standing && standing.bldgArea > 0) {
    if (freeBones) {
      revertLesseeImprovement(s, parcels, bbl, h, standing, gl);
      recordPropertyEvent(s, bbl, {
        kind: "default",
        party: gl.tenant,
        outcome: `Ground lease terminated; ${Math.round(standing.bldgArea).toLocaleString()} sf improvement reverted vacant`,
      });
      raiseAlert(s, {
        kind: "ground",
        tone: "bad",
        stops: true,
        title: `${gl.tenant} defaulted at ${address}`,
        body: `Ground rent stopped and the lease terminated. The land and the `
          + `${standing.floors}-floor ${standing.class} building revert to you.`,
        detail: `${Math.round(standing.bldgArea).toLocaleString()} sf reverted vacant`
          + ` (${standing.yearBuilt} building).`,
      });
    } else {
      const buyout = groundLeaseImprovementBuyout(s, parcels, bbl, standing);
      // A landlord taking a tower back off short paper writes an acquisition
      // cheque for the leasehold residual, and no fee owner lets a building
      // they are entitled to buy get cleared because the operating account was
      // light the month the lease died. The residual is priced as it was; miss
      // it on cash AND line and the improvement still goes, which is the
      // penalty for writing short ground paper in the first place.
      if (buyout > 0 && (s.cash >= buyout || fundableNow(s, parcels) >= buyout)) {
        fundAndBook(s, parcels, buyout, "bought", { bbl });
        revertLesseeImprovement(s, parcels, bbl, h, standing, gl);
        recordPropertyEvent(s, bbl, {
          kind: "default",
          party: gl.tenant,
          outcome: `Short ground lease terminated; paid ${Math.round(buyout).toLocaleString()} leasehold buyout for vacant shell`,
        });
        raiseAlert(s, {
          kind: "ground",
          tone: "bad",
          stops: true,
          title: `${gl.tenant} defaulted at ${address}`,
          body: `Short-term ground lease: paid a ${money(buyout)} leasehold buyout `
            + `for the ${standing.floors}-floor ${standing.class}, now vacant.`,
          detail: `${Math.round(standing.bldgArea).toLocaleString()} sf at depreciated replacement cost.`,
        });
      } else {
        delete s.built[bbl];
        recordPropertyEvent(s, bbl, {
          kind: "default",
          party: gl.tenant,
          outcome: buyout > 0
            ? `Short ground lease terminated; improvement cleared (buyout $${Math.round(buyout).toLocaleString()} unaffordable)`
            : "Short ground lease terminated; improvement cleared",
        });
        raiseAlert(s, {
          kind: "ground",
          tone: "bad",
          stops: true,
          title: `${gl.tenant} defaulted at ${address}`,
          body: buyout > 0
            ? `Ground rent stopped. The ${money(buyout)} `
              + `leasehold buyout went unfunded; the building is removed and the land reverts vacant.`
            : "Ground rent stopped. Short-term lease: the building does not revert; the land reverts vacant.",
          detail: "Land carry resumes. A longer term gets the building at expiry.",
        });
      }
    }
  } else {
    if (s.built?.[bbl]) delete s.built[bbl];
    recordPropertyEvent(s, bbl, {
      kind: "default",
      party: gl.tenant,
      outcome: duringBuild
        ? "Ground lease terminated mid-build; vacant land returned to fee-owner control"
        : "Ground lease terminated; vacant land returned to fee-owner control",
    });
    raiseAlert(s, {
      kind: "ground",
      tone: "bad",
      stops: true,
      title: `${gl.tenant} defaulted at ${address}`,
      body: duringBuild
        ? "Construction abandoned. Ground rent stopped and the lease terminated; the site reverts to you."
        : "Ground rent stopped and the lease terminated; the site reverts to you.",
      detail: duringBuild
        ? "No completed building. Vacant land; carry resumes."
        : "No completed building. Vacant land.",
    });
  }
  // The fee is a different property once the leasehold is gone: appraised on
  // the day (value.ts restrikeAppraisal), not at January's leased-fee figure.
  restrikeAppraisal(s, parcels, bbl);
  return true;
}

/** End a city-held ground lease (fee sold off-book). Building stays as city fabric. */
function defaultCityGroundLease(s: GameState, bbl: string, gl: GroundLease): void {
  delete s.cityGroundLeases![bbl];
  if (s.cityGroundLeases && !Object.keys(s.cityGroundLeases).length) delete s.cityGroundLeases;
  s.cityJobs = (s.cityJobs ?? []).filter((j) => !(j.bbl === bbl && j.groundLease));
  cancelSupplyProject(s, bbl);
  const standing = s.built?.[bbl];
  if (!(standing && standing.bldgArea > 0)) {
    if (s.built?.[bbl]) delete s.built[bbl];
  }
  recordPropertyEvent(s, bbl, {
    kind: "default",
    party: gl.tenant,
    outcome: standing && standing.bldgArea > 0
      ? "Off-book ground lease terminated; improvement remains as city fabric"
      : "Off-book ground lease terminated mid-build; site cleared",
  });
}

function groundDefaultOdds(s: GameState, duringBuild: boolean): number {
  const cycle = Math.max(0.5, Math.min(3.5, Math.exp(35 * labourSlack(s.econ))));
  const credit = Math.max(0.75, Math.min(2, 1 / Math.max(0.5, s.econ.creditIdx ?? 1)));
  // Construction is riskier than a stabilised leasehold; operating defaults
  // stay rare because losing the improvement is catastrophic for the lessee.
  const annual = duringBuild ? 0.018 : 0.006;
  return (annual * cycle * credit) / 12;
}

function stepGroundRent(s: GameState, parcels: ParcelTable, bbl: string, gl: GroundLease, announce: boolean) {
  if (gl.openRentYr === undefined) gl.openRentYr = gl.rentYr;
  const review: GroundReview = gl.review ?? "fixed";
  if (s.month - gl.lastStepM < gl.stepEveryM) return;
  const prev = gl.rentYr;
  if (review === "cpi") {
    gl.rentYr = Math.round(gl.rentYr * (1 + cpiGroundStep(s.econ)));
  } else if (review === "fmv") {
    // The market rent at the reset: the land as if vacant times the rate that
    // makes the next stretch worth the land — what a new lease would open at,
    // and what the leased fee is valued as reaching (groundLeasePv).
    const bare = bareLandRec(parcels, s, bbl);
    const land = bare ? landValue(bare, s.econ) : 0;
    const uncapped = Math.round(land * groundRentRate(s.econ, 0, 1, Math.min(gl.stepEveryM / 12, (gl.endM - s.month) / 12)));
    const yrs = (s.month - gl.startM) / 12;
    const cap = Math.round((gl.openRentYr ?? gl.rentYr) * Math.pow(1 + (gl.fmvCapPct ?? 3.5) / 100, yrs));
    // Ratchet: FMV can lift the coupon, never cut a performing lease.
    gl.rentYr = Math.max(gl.rentYr, Math.min(uncapped, cap));
  } else {
    gl.rentYr = Math.round(gl.rentYr * (1 + gl.stepPct / 100));
  }
  gl.lastStepM = s.month;
  if (announce && gl.rentYr !== prev) {
    const rec = parcels[bbl];
    const word = review === "cpi" ? "CPI review" : review === "fmv" ? "FMV reappraisal" : "Rent review";
    s.news.unshift({
      q: s.month, kind: "info",
      text: `${word} · ${rec?.address ?? bbl} · ground rent now ${money(gl.rentYr)}`
        + (gl.rentYr > prev ? ` (+${(((gl.rentYr / prev) - 1) * 100).toFixed(1)}%)` : "") + `.`,
    });
  }
}

/**
 * Offer book, then construction, then coupons and reviews. Called once a month.
 */
export function tickGroundLeases(s: GameState, parcels: ParcelTable) {
  for (const h of Object.values(s.holdings)) {
    const offer = h.groundOffer;
    if (!offer) continue;
    const rec = parcels[h.bbl];
    // The offer dies quietly when the lot stops being offerable.
    if (!rec || rec.class !== "land" || rec.bldgArea > 0 || s.developments[h.bbl]
      || s.merged?.[h.bbl] || h.sale || s.groundLeases?.[h.bbl] || h.loan
      || s.facility?.bbls?.includes(h.bbl)
      || (s.built?.[h.bbl]?.bldgArea ?? 0) > 0) { delete h.groundOffer; continue; }
    const review: GroundReview = offer.review ?? "fixed";
    const q = groundLeaseQuote(s, parcels, h.bbl, offer.years, review);
    if (!q) { delete h.groundOffer; continue; }
    const climate = buildClimate(s);
    const p = Math.min(0.14, (0.006 + 0.075 * (demandNow(s, rec) / 100) * climate) * q.takeMult);
    // Lessees arrive at that monthly rate, accumulated on the offer, and one
    // takes when a whole one is owed (2026-11-11). It was a coin on p each
    // month; now the wait is the expected one, 1/p months at a steady rate,
    // and it moves with demand and the build climate month by month.
    offer.takeAcc = (offer.takeAcc ?? 0) + p;
    if (offer.takeAcc < 1) continue;
    offer.takeAcc -= 1;
    const who = pickGroundTenant(s, parcels, h.bbl, offer.years);
    const prog = lesseeProgram(s, parcels, h.bbl, who.use, who.lead, offer.years);
    if (!prog) continue;
    delete h.groundOffer;
    h.groundLeased = true;
    // You are no longer the landlord — drop every operating attachment that
    // would otherwise keep firing LOIs, exclusives, capital-plan cuts, etc.
    delete h.broker;
    delete h.leasingHold;
    delete h.specSuites;
    delete h.makeReady;
    delete h.planCutM;
    delete h.program;
    h.tenants = [];
    delete h.occ;
    s.lois = (s.lois ?? []).filter((l) => l.bbl !== h.bbl);
    if (s.asks) s.asks = s.asks.filter((a) => a.bbl !== h.bbl);
    if (!s.groundLeases) s.groundLeases = {};
    s.groundLeases[h.bbl] = {
      bbl: h.bbl, startM: s.month, endM: s.month + offer.years * 12,
      rentYr: q.rentYr, openRentYr: q.rentYr,
      stepPct: q.stepPct, stepEveryM: q.stepEveryM, lastStepM: s.month,
      tenant: who.name, review, fmvCapPct: q.fmvCapPct,
      use: prog.use, sf: prog.sf, floors: prog.floors,
    };
    startLesseeJob(s, h.bbl, prog.use, prog.sf, prog.floors, prog.months);
    const waited = Math.max(1, s.month - offer.sinceM);
    const revWord = review === "fixed" ? `+${q.stepPct}% every ten`
      : review === "cpi" ? "CPI each year (2–4%)"
      : "FMV every twenty, capped";
    // A CARD, NOT A LINE IN THE PAPER (owner, Oct 2026): "I got offered a
    // ground lease but thought it was a regular lease." This signs itself off
    // the offer book and hands the land away for decades, and it used to land
    // as one news line in the same voice as every suite lease. It takes the
    // screen now, as a ground default already does, and the card says in plain
    // words what kind of paper it is (modals.tsx, the ground-lease card).
    raiseAlert(s, {
      kind: "ground",
      tone: "good",
      bbl: h.bbl,
      title: `${who.name} has ground-leased the land at ${rec.address}`,
      body: `Ground lease (not a space lease): whole lot for ${offer.years} years; `
        + `they build and run a ${prog.floors}-floor ${prog.use} (${Math.round(prog.sf).toLocaleString()} sf). `
        + `Ground rent ${money(q.rentYr)}/yr (${revWord}) through `
        + `${monthLabel(s.month + offer.years * 12)}. Signed after `
        + `${waited >= 24 ? `${Math.round(waited / 12)} years` : `${waited} month${waited === 1 ? "" : "s"}`} on offer.`,
      detail: groundLeaseFreeReversion(s.groundLeases[h.bbl])
        ? `${offer.years}-year term: at expiry the building reverts to you with the land.`
        : `${offer.years}-year term: at expiry you buy out the building, or it is removed and the land reverts.`,
    });
  }

  for (const [bbl, gl] of Object.entries(s.groundLeases ?? {})) {
    if (!s.holdings[bbl]) {
      // Safety net: a deed that left without going through the sale helper
      // still carries its encumbrance off-book instead of vanishing.
      transferGroundLeaseOffBook(s, bbl);
      continue;
    }
    const h = s.holdings[bbl]!;

    if (s.month >= gl.endM) {
      const rec = parcels[bbl];
      delete s.groundLeases![bbl];
      if (s.groundLeases && !Object.keys(s.groundLeases).length) delete s.groundLeases;
      delete h.groundLeased;
      // Cancel any unfinished lessee frame — the term ran out on a hole.
      s.cityJobs = (s.cityJobs ?? []).filter((j) => !(j.bbl === bbl && j.groundLease));
      cancelSupplyProject(s, bbl);
      const standing = s.built?.[bbl];
      if (standing && standing.bldgArea > 0) {
        const ageYrs = Math.max(0, START_YEAR + Math.floor(s.month / 12) - standing.yearBuilt);
        if (groundLeaseFreeReversion(gl)) {
          // Long paper: aged vacant reversion — the ground-lease fantasy.
          revertLesseeImprovement(s, parcels, bbl, h, standing, gl);
          s.news.unshift({
            q: s.month, kind: "event",
            text: `Ground lease expired · ${rec?.address ?? bbl}. `
              + `${standing.floors} floors of ${standing.class} (${Math.round(standing.bldgArea).toLocaleString()} sf`
              + (ageYrs >= 1 ? `, ${ageYrs}-year-old` : "")
              + `) revert to you vacant.`,
          });
        } else {
          // Short paper: residual is not a gift. Fund the leasehold buyout or
          // the improvement clears and you get the dirt back alone.
          const buyout = groundLeaseImprovementBuyout(s, parcels, bbl, standing);
          // Same cheque at expiry as on default above, funded the same way.
          if (buyout > 0 && (s.cash >= buyout || fundableNow(s, parcels) >= buyout)) {
            fundAndBook(s, parcels, buyout, "bought", { bbl });
            revertLesseeImprovement(s, parcels, bbl, h, standing, gl);
            s.news.unshift({
              q: s.month, kind: "event",
              text: `Ground lease expired · ${rec?.address ?? bbl}. `
                + `Paid ${money(buyout)} leasehold buyout; `
                + `${standing.floors} floors of ${standing.class} revert vacant`
                + (ageYrs >= 1 ? ` (${ageYrs}-year-old)` : "")
                + `.`,
            });
          } else {
            delete s.built[bbl];
            s.news.unshift({
              q: s.month, kind: "event",
              text: `Ground lease expired · ${rec?.address ?? bbl}. `
                + (buyout > 0
                  ? `The ${money(buyout)} leasehold buyout went unfunded; `
                    + `the building is removed and the land reverts vacant.`
                  : `The building does not revert; the land reverts vacant.`),
            });
          }
        }
      } else {
        if (s.built?.[bbl]) delete s.built[bbl];
        s.news.unshift({
          q: s.month, kind: "event",
          text: `Ground lease expired · ${rec?.address ?? bbl}. Land reverts; no building was completed.`,
        });
      }
      // The fee comes back a different property: appraised on the day.
      restrikeAppraisal(s, parcels, bbl);
      continue;
    }

    // LEASEHOLD DEFAULT — mid-build walkaways, then rare operating defaults
    // after the improvement has been open a year. Hash randomness
    // (`newsChance`) avoids changing any economic RNG stream.
    const duringBuild = gl.builtM === undefined;
    const canDefault = duringBuild || (gl.builtM !== undefined && s.month - gl.builtM >= 12);
    if (canDefault && newsChance(s, `ground-default:${bbl}`, groundDefaultOdds(s, duringBuild))) {
      defaultGroundLease(s, parcels, bbl);
      continue;
    }

    stepGroundRent(s, parcels, bbl, gl, true);
    // Rent is booked in the holdings loop via ownedMonthlyNoi — same path as
    // every other deed — so a performing leased fee cannot vanish from CF / yr,
    // cfHistory, or the debt page while still hitting the cash ledger here.
  }

  // Off-book leased fees: no cash to you, but the encumbrance and the lessee
  // keep running until term, default, or (if you somehow reacquire) reattach.
  for (const [bbl, gl] of Object.entries(s.cityGroundLeases ?? {})) {
    if (s.holdings[bbl]) {
      (s.groundLeases ??= {})[bbl] = gl;
      s.holdings[bbl].groundLeased = true;
      delete s.cityGroundLeases![bbl];
      continue;
    }
    if (s.month >= gl.endM) {
      delete s.cityGroundLeases![bbl];
      s.cityJobs = (s.cityJobs ?? []).filter((j) => !(j.bbl === bbl && j.groundLease));
      cancelSupplyProject(s, bbl);
      // Improvement stays as ordinary city fabric once the fee term ends.
      continue;
    }
    const duringBuild = gl.builtM === undefined;
    const canDefault = duringBuild || (gl.builtM !== undefined && s.month - gl.builtM >= 12);
    if (canDefault && newsChance(s, `city-ground-default:${bbl}`, groundDefaultOdds(s, duringBuild))) {
      defaultCityGroundLease(s, bbl, gl);
      continue;
    }
    stepGroundRent(s, parcels, bbl, gl, false);
  }
  if (s.cityGroundLeases && !Object.keys(s.cityGroundLeases).length) delete s.cityGroundLeases;
}

/**
 * HOW OLD THE OWNER'S OPINION OF VALUE IS, in months.
 *
 * One number, deciding both halves of an off-market conversation, and it is
 * one number on purpose. An owner who marks their book has a figure to give
 * you AND that figure is current. An owner who never has to value anything has
 * neither: they ask YOU for a number, and the anchor in their head is whatever
 * the building was worth the last time they had a reason to care. Rolling
 * "do they quote" and "is the quote stale" separately would let a family trust
 * hand you a crisp, current, defensible figure, which is the one thing that
 * kind of owner never does.
 *
 * A FIRM ON THE DEED READS ITS OWN MARK (the competitor rebuild, step 10
 * 10.11a). Every firm keeps a book (rivals.ts appraiseBooks): each deed's
 * mark is struck the month it is bought, delivered or changed, and again
 * every January — the annual third-party appraisal a fund's auditors and
 * lenders ask for [S~ NCREIF/ODCE and closed-end LPAs: an external appraisal
 * at least once a year]. So the age of its opinion is not a draw by
 * temperament (it was a per-style mean, core 3 … family 168 months, with an
 * exponential roll on top, none of it sourced): it is the months since that
 * mark was struck [D], and a deed with no mark yet reads the months since the
 * last January, when it would have been [D]. A firm in trouble is re-tested
 * every quarter, because its lenders' covenant tests are quarterly and a
 * breach brings a broker through the building whether it wants one or not
 * [S~ quarterly DSCR/LTV covenant tests in CMBS and bank term loans]: its
 * figure is never older than the quarter.
 */
function firmValuationAgeM(s: GameState, r: Rival, bbl: string, stressed: boolean): number {
  const m = r.marks?.[bbl]?.m;
  const age = m !== undefined ? Math.max(0, s.month - m) : s.month % 12;
  return stressed ? Math.min(age, s.month % 3) : age;
}
/**
 * And the owner with no name on this street — which is most of the map. A
 * private holder of a small building is not an institution and does not behave
 * like one: private and individual CRE owners hold for a decade and more, and
 * the last time they had a professional opinion of value was the day they
 * signed for it. Eleven years is the middle of the reported private-investor
 * hold [S~]: Ghent, "What's Wrong with Pittsburgh? Delegated Investors and
 * Liquidity Concentration" (2019, RCA and CBRE data), Table 4 — direct
 * (non-delegated) buyers of 2001-03 held a median 12 years and a mean 9.9
 * (the mean censored at 15 years, so a floor). And it is a MEAN, not a constant — the draw below is exponential,
 * which is the right shape for "time since the last event" and puts plenty of
 * owners at two years and a long tail at thirty.
 */
export const PRIVATE_VALUATION_AGE_M = 132;

/** Box-Muller, the same way demand.ts draws its normals. */
function gauss(s: GameState, ch: RngChannel = "sales"): number {
  const u1 = Math.max(1e-9, rng(s, ch));
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rng(s, ch));
}

/** A holder off the register: an exponential draw about PRIVATE_VALUATION_AGE_M. */
function holderValuationAgeM(s: GameState, ch: RngChannel = "sales"): number {
  return -PRIVATE_VALUATION_AGE_M * Math.log(Math.max(1e-9, rng(s, ch)));
}

/**
 * WHAT THE MARKET DID SINCE THEY LAST LOOKED, as a ratio of the value level
 * then to the value level now. Above 1 means the market has FALLEN since —
 * their memory is of a better day.
 *
 * Built stock reads rent over cap, which is the market half of every appraisal
 * in this engine; dirt reads the land index. Both series are already recorded
 * every month by recordHistory, so this is a reading of the city's own record
 * rather than a second opinion about it.
 *
 * THE LIMIT, said out loud: the record starts at month zero and the buildings
 * do not. An owner in year three cannot be anchored on year minus twelve
 * because that year was never simulated, so staleness ramps in over the first
 * decade of a run and the early game leans on the dispersion term below
 * instead. Inventing a pre-game price series to fix that would be inventing
 * prices, which is the thing this codebase does not do.
 */
function levelRatioSinceLooking(econ: Econ, rec: ParcelRecord, ageM: number): number {
  const hist = econ.history;
  if (!hist || hist.length < 13) return 1;
  const now = hist.length - 1;
  const then = Math.max(0, now - Math.round(ageM));
  if (then >= now) return 1;
  const level = (i: number): number => {
    const h = hist[i];
    if (!h) return NaN;
    if (rec.class === "land" || rec.class === "house" || !rec.bldgArea) return h.landIdx;
    const rent = h.effRent?.[rec.class] ?? h.rent?.[rec.class];
    const cap = h.cap?.[rec.class];
    return rent && cap ? rent / cap : h.landIdx;
  };
  const a = level(then), b = level(now);
  if (!(a > 0) || !(b > 0)) return 1;
  return a / b;
}

/**
 * WHAT THE OWNER PRIVATELY THINKS IT IS WORTH — before any premium for the
 * trouble of selling it to you. Two things move it off the appraisal and both
 * are documented behaviour rather than flavour.
 *
 * ANCHORING, ASYMMETRICALLY. An owner updates a stale opinion upward readily
 * and downward barely: the neighbour's closing price and the assessor's notice
 * both arrive uninvited when the market runs, and neither arrives when it
 * falls. This engine already carries the same asymmetry one file over — sim.ts
 * moves an assessment 32% of the way up and 9% of the way down each January.
 *
 * The DOWNWARD exponent is not a feel. Genesove & Mayer (QJE 2001) measured it
 * on sellers carrying a nominal loss: they set asking prices 25-35% of that
 * loss above market. Halve a market and the loss is the whole of today's
 * value, so the ask lands near 1.30x — and 2^0.38 = 1.30, which is where the
 * exponent comes from. At 0.55, where this first landed, the same halving
 * produced 1.46x and the median named ask in a thirty-year run came out at
 * 1.40x appraisal against 1.20x before the rewrite: the asymmetry was doing
 * more work than the study it was borrowed from supports. Caveat worth
 * knowing: G&M measured people who WERE selling, so the extra premium for an
 * owner who was not selling at all lives in `markup` below, not in here.
 *
 * DISPERSION. An owner with no broker is not merely biased, they are noisy:
 * self-assessed values run a few points above appraisal on average with a
 * standard deviation in the mid-teens (Goodman & Ittner, JHE 1992, measured on
 * owner-occupiers; the dispersion is the part that carries over). That noise
 * is where a genuinely cheap number comes from, and it is why the man who
 * names one is the man who does not know what he has.
 *
 * Note that staleness cuts both ways at once and is supposed to: an owner who
 * has not looked in twenty years both thinks it is worth less than it is AND
 * wants a bigger premium to part with it (see DREAM_MAX). Which of those wins
 * depends on what the city did in the meantime, and that is the whole reason a
 * below-market number is rare rather than impossible.
 */
const ANCHOR_STICKY_DOWN = 0.38;   // of a stale HIGH view survives the news
const ANCHOR_STICKY_UP = 0.25;     // of a stale LOW view does
const OPINION_SD = 0.16;           // lognormal sigma, from the self-assessment spread

function ownersView(s: GameState, rec: ParcelRecord, value: number, ageM: number, ch: RngChannel = "sales"): number {
  const r = levelRatioSinceLooking(s.econ, rec, ageM);
  const anchored = value * Math.pow(r, r > 1 ? ANCHOR_STICKY_DOWN : ANCHOR_STICKY_UP);
  return anchored * Math.exp(OPINION_SD * gauss(s, ch));
}

/**
 * WHETHER THEY SAY IT OUT LOUD. Same draw, other half: a number that came out
 * of a file gets named, and a number that came out of somebody's head does
 * not, because its owner knows it will not survive being written down. That is
 * the whole difference between "we'd take nine-two" and "make me an offer",
 * and it is why the two outcomes cannot be a coin flip layered on top — the
 * kind of owner who deflects is the same kind whose private number is wild.
 *
 * The line is five years of not having looked: an owner whose last opinion of
 * value is younger than that has a figure it can defend and names it; one
 * whose opinion predates the last cycle deflects. That is a judgement about
 * how people negotiate when they cannot defend their figure, not a
 * measurement, and it is stated as one [K].
 *
 * It was a coin (2026-11-10): rng < 1 / (1 + (ageM / 60)^1.2), so two owners
 * with the same file answered differently. Now the owner's own file decides —
 * the age of its valuation: a firm's mark, or a private holder's own draw
 * (firmValuationAgeM, holderValuationAgeM).
 */
export const QUOTE_HALF_M = 60;

/**
 * HOW FAR OFF A PROFESSIONAL LEASH THE NUMBER IS, 0 to 1.
 *
 * A figure that has to be justified to an investment committee, a lender or an
 * auditor is disciplined by having to be justified. A figure nobody has ever
 * asked about is disciplined by nothing, and this is the term that lets it run
 * — mostly a little, occasionally to somewhere no buyer will follow. The cubed
 * draw is the shape of a holdout price: negligible for most of the range and
 * enormous in the tail, the same reason assemblage pressure is cubed sixty
 * lines below.
 */
const DREAM_MAX = 1.5;
/**
 * And the extra rope an UNSAID number gets. Saying a figure to a professional
 * is a discipline all by itself — you have to hear yourself say it, and a
 * broker's face does the rest. Keep it in your head and nothing edits it. This
 * is why the silly numbers in this game live behind "make me an offer" rather
 * than being sprayed across both outcomes: it is a property of not having said
 * it, so it belongs to the channel where nothing was said.
 */
const BLIND_LICENCE = 0.6;

/**
 * AND THE FLOOR UNDER ALL OF IT, which is the one this function had before and
 * for the same reason. Nobody in this city is unaware to an unlimited degree:
 * the tax bill arrives every January with the city's own opinion of value
 * printed on it, and sim.ts moves that opinion a third of the way up to market
 * every year. An owner can be years behind. They cannot be lost.
 */
const OWNER_FLOOR = 0.80;

/**
 * HOW LONG A DOOR STAYS SHUT, by how it was shut.
 *
 * `offence` is 0 for a conversation that simply ended and 1 for one you blew
 * up — the engine computes it at each refusal from what it already knows, and
 * nothing new is measured to produce it.
 *
 * Six months is the floor and it is the number that was already here: the
 * uniform cooldown every refusal used to get. Thirty months is the ceiling, and
 * it is a shape parameter rather than a fact about the business — there is no
 * industry figure for how long a seller stays annoyed. What is a fact is the
 * SHAPE: a polite no is not a closed door and an insult is, and a model where
 * both reopen on the same morning is wrong about the only thing that separates
 * them. Calibrated so that a merely-low bid costs you a year and a genuinely
 * insulting one costs you most of a cycle, which is when a seller's
 * circumstances have changed enough for it not to be the same conversation.
 */
const DOOR_MIN_M = 6;
const DOOR_MAX_M = 30;
function shutDoor(na: { refused: boolean; coldUntilM?: number }, month: number, offence: number) {
  const o = Math.max(0, Math.min(1, offence));
  na.refused = true;
  na.coldUntilM = month + Math.round(DOOR_MIN_M + (DOOR_MAX_M - DOOR_MIN_M) * o);
}

/**
 * ...AND THE PERSON REMEMBERS IT, NOT JUST THE BUILDING.
 *
 * `shutDoor` closes one conversation about one address. A family that has just
 * been lowballed does not carefully file that opinion under the street number:
 * they have a view about YOU now, and it applies to the other three corners
 * they own. This is what the register in owners.ts is for, and it is the
 * difference between a market of buildings and a market of people.
 *
 * Both are recorded because both are real and they run on different clocks: the
 * building is shut for a stated period, and the relationship is a standing fact
 * that hardens with repetition and softens with deals closed.
 */
function shutDoorWithOwner(
  s: GameState, parcels: ParcelTable, bbl: string,
  na: { refused: boolean; coldUntilM?: number }, offence: number,
) {
  shutDoor(na, s.month, offence);
  const held = holderOf(s, parcels, bbl);
  if (held) {
    offend(
      s, held.id,
      Math.round(DOOR_MIN_M + (DOOR_MAX_M - DOOR_MIN_M) * Math.max(0, Math.min(1, offence))),
      parcels,
    );
  }
}

const REFUSE_BASE = 0.26;
/** What a private holder of each kind wants on top for the trouble. See approachOwner. */
const HOLDER_ASK: Record<string, number> = {
  local: 0.13, estate: -0.08, institution: 0.05, partnership: 0.07, developer: 0.02, lender: -0.04,
};

/**
 * THE SAME OWNER, RUNG BY A FIRM (2026-10-10).
 *
 * Firms bought only what was listed; the off-market call was the player's
 * alone, though in a small or mid-sized market something like a third to a
 * half of trades never reach a listing. A firm's acquisitions desk rings the
 * same private holders, and the holder answers it the way it answers the
 * player: the same refusal (less the player's own assemblage pressure and
 * standing, which are the player's), the same stale private valuation, the
 * same premium for a holder of that kind, the same chance of "make me an
 * offer". Draws come from the stream the caller names, so the player's own
 * conversations keep theirs.
 */
/**
 * HOW FAR OVER ITS OWN FLOOR AN OWNER OPENS. An owner who names a price does
 * not know what you would pay; it knows the building and that buyers' values
 * of it spread about its own. Facing a buyer whose value is spread evenly
 * over its floor with the measured dispersion of informed valuations
 * (VALUATION_SD, uniform, half-width sqrt(3) x that), the price that does
 * best for it — (p - r) x P(buyer's value > p) — is half-way up the spread:
 * r x (1 + sqrt(3) x sd). An owner whose last valuation is stale is less sure
 * where the market is (`unadvised`, the same staleness that lets its number
 * drift), so its spread, and its opening, are wider: up to twice as wide for
 * a file nobody has looked at in decades. About 10-14% over the floor for the
 * owners who quote at all, which is the room a negotiated sale shows off its
 * ask. It replaced three dice: a slope on how far under the ask you came,
 * soft-counter odds on rails, and a die on how much of the gap they gave.
 */
export { OWNER_ROOM };
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ownerRoom = (unadvised: number) => OWNER_ROOM * (1 + clamp01(unadvised));
/** What an owner with a quoted ask will take: its stored floor, or — an ask from an older save, or one rung in by the owner — the ask less the narrowest room. */
export function ownerFloor(a: { ask?: number; reserve?: number }): number {
  return a.reserve ?? (a.ask ?? 0) / (1 + OWNER_ROOM);
}

/**
 * A VACANT LOT IS NO GOING CONCERN, AND ITS OWNER HAS ONE NUMBER (2026-11-28).
 *
 * A private owner of empty dirt (no firm on the deed, not the city's) has a
 * reservation already: `ownerAskPsf` — the land price, read through the
 * owners' slowly learned belief and the owner's own persistent misread
 * (value.ts OWNER_ERR_SIGMA). The listing stamps it as the floor (sim.ts
 * "NO OWNER LISTS UNDER ITS OWN RESERVATION") and every builder in town
 * underwrites the lot at it (dev.ts planDevelopment's land basis). The
 * player's call and a firm's call built a second number for the same owner:
 * a fresh misread drawn per call, a 1.06-1.56x premium for disturbing a going
 * concern there is none of, the holder's kind premium and the dream, floored
 * at 0.8 of value. One owner, two reservations (CLAUDE.md fake #3; PARITY_PLAN:
 * one rulebook). A "ripe" exemption (MDGA phase 3) took the going-concern
 * markup off dirt a builder could pay for, but "ripe" was the option trigger
 * (landRead winner "builder", V >= V*), which 0-1 private lots meet at any
 * date while the town's builders build at value/cost 1.05-1.15 (dev.ts
 * spreadFloor). Measured, seed 12007, months 1-40, on the 56 lots the town's
 * builders decided to build: the approach floor ran p50 2.56x (p25 1.93,
 * p75 3.53) what those builders paid, the desk read hurdle 0.80 there (3 of
 * 39 >= 1) against 0.99 at the builders' price (23 of 56); in year 3, 23
 * private lots cleared the desk's hurdle at the owner's reservation and 0 at
 * the player's approach floor. Firm-held and civic land keep the old path.
 */
function vacantPrivateLot(s: GameState, rec: ParcelRecord): boolean {
  return rec.class === "land" && !(rec.bldgArea > 0) && !ownerOf(s, rec.bbl) && !isCivicLand(s, rec.bbl);
}

/**
 * THE OWNER'S NUMBER, from its base (a holder's floor, or a vacant lot's one
 * reservation), the holdout the caller's own assemblage earns, and the age
 * of the owner's file: the figure it will take, whether it names a price
 * (QUOTE_HALF_M) and the ask it opens with (its room, OWNER_ROOM, wider the
 * staler its file). One rule for the player's call and a firm's.
 */
export function ownerNumber(base: number, holdout: number, ageM: number): { reserve: number; unadvised: number; quotes: boolean; ask?: number } {
  const reserve = Math.round(base * (1 + holdout) / 1000) * 1000;
  const unadvised = 1 - 1 / (1 + ageM / 24);
  const quotes = ageM < QUOTE_HALF_M;
  return quotes ? { reserve, unadvised, quotes, ask: Math.round(reserve * (1 + ownerRoom(unadvised)) / 1000) * 1000 } : { reserve, unadvised, quotes };
}

/**
 * A FIRM RINGS AN OWNER WHO HAS NOT LISTED (step 5 PR12a; firmDeals.ts): the
 * owner answers it on the player's rule (approachOwner). A private holder on
 * the register names its own floor (holderFloor.ts), on the roll that goes
 * out with the call; a vacant lot its one reservation (vacantPrivateLot);
 * and on top, only the holdout the caller's own assemblage earns
 * (assemblagePressure with the caller), the player's 0.22p + 0.55p³. The age
 * of its file decides whether it names a price and how much room it opens
 * with: the one draw. No coin: an owner with a floor takes the call — a
 * seller does not refuse a buyer, it prices it. A lender's deed reaches the
 * tape by REO, and an owner with no floor (a deed the register cannot price)
 * has nothing to say; neither draws.
 */
export function ownerAnswersCall(
  s: GameState, parcels: ParcelTable, adjacency: Adjacency, rec: ParcelRecord,
  held: Holder | null, caller: Rival, ch: RngChannel,
): { refused: true; why: "no-floor" } | { refused: false; reserve: number; quotes: boolean; ask?: number; value: number; unadvised: number } {
  const no = { refused: true as const, why: "no-floor" as const };
  if (!held || held.kind === "lender") return no;
  const bbl = rec.bbl;
  const value = assetValue(rec, s.econ, initialCondition(rec));
  let base: number;
  if (vacantPrivateLot(s, rec)) base = ownerAskPsf(rec, s.econ) * rec.lotArea;
  else if (rec.class !== "land" && rec.bldgArea > 0 && !ownerOf(s, bbl)) {
    // the paper: the player's own record if it carries the roll, else the
    // roll that goes out with this call, read and withdrawn (s.approaches is
    // the player's map; tickBrokerCalls does the same)
    const prior = s.approaches?.[bbl];
    const own = prior && (prior.roll !== undefined || prior.occ !== undefined);
    if (!own) s.approaches[bbl] = stampApproach(s, rec, { q: s.month, refused: false });
    const hv = holderView(s, rec, bbl, held.id);
    const hf = hv ? holderFloor(s, parcels, held, rec, bbl, hv.view, hv.value) : null;
    if (!own) { if (prior) s.approaches[bbl] = prior; else delete s.approaches[bbl]; }
    if (!hf || !(hf.F > 0)) return no;
    base = hf.F;
  } else return no;
  const p = assemblagePressure(s, adjacency, bbl, caller);
  const holdout = 0.22 * p + 0.55 * Math.pow(p, 3);
  const ageM = holderValuationAgeM(s, ch);
  const n = ownerNumber(base, holdout, ageM);
  return { refused: false, reserve: n.reserve, quotes: n.quotes, ...(n.ask !== undefined ? { ask: n.ask } : {}), value, unadvised: n.unadvised };
}

export function approachOwner(
  s: GameState, parcels: ParcelTable, adjacency: Adjacency, bbl: string,
): { s: GameState; err?: string; refused?: boolean; ask?: number; blind?: boolean } {
  // THE LIVE RECORD. Pricing an owner's ask off the STATIC table is what
  // produced asks at a fraction of the appraisal on this panel: a lot that has
  // had a building delivered on it, or that was reclassified, was quoted as
  // the dirt it used to be while the card beside it appraised the building.
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) return { s, err: "Unknown parcel." };
  if (s.holdings[bbl]) return { s, err: "You own it." };
  if (s.listings.some((l) => l.bbl === bbl)) return { s, err: "Already listed. See the Market tab." };
  // the closing refuses a lot with somebody's live job on it (buy, above), so
  // the owner does not get to quote one: a quote that cannot close is a
  // negotiation that wastes the player's month
  if ((s.cityJobs ?? []).some((j) => j.bbl === bbl && !j.orphaned)) {
    return { s, err: "Crane on site: another owner is building. Not for sale until it completes or goes to a receiver." };
  }
  const prior = s.approaches[bbl];
  // A refusal runs its OWN clock when it recorded one; everything else, and
  // every save written before doors had lengths, keeps the flat six months.
  const shutUntil = prior?.refused && prior.coldUntilM !== undefined ? prior.coldUntilM : (prior?.q ?? 0) + 6;
  if (prior && s.month < Math.max(shutUntil, prior.q + 6)) {
    const yrs = (shutUntil - s.month) / 12;
    return {
      s,
      err: prior.refused
        ? yrs > 1.5
          ? "That conversation ended badly and they have not forgotten it. This one is shut for years, not months."
          : "You knocked recently — the owner hasn't changed their mind."
        // Ringing again does not get you a number they already declined to
        // give. The conversation is open; the move is a bid, not another call.
        : prior.ask === undefined ? "You already have them. They are waiting on YOUR number, not another call."
        : "You already have their number — it's good for a while.",
    };
  }
  const next = clone(s);
  const pressure = assemblagePressure(next, adjacency, bbl);
  // WHO OWNS IT DECIDES THE ANSWER, and this function never asked.
  //
  // Refusal was a flat 0.34 and the premium a flat 1.06-1.78x whether the lot
  // belonged to a family trust at 12% leverage that has held it for two
  // generations, to an opportunistic shop three months from a margin call, or
  // to nobody at all. The four styles behave measurably differently — family
  // firms sit at 0.12 LTV and never fail, opportunistic shops at 0.71 and fail
  // 70% of the time — and none of that reached the one table where the player
  // meets them.
  //
  // Now it does, and the holdout is real: a family firm that knows what you
  // are assembling will not sell at any sane price, for years. That is the
  // single most interesting thing a competitor can do, and it is only fair
  // because there are three ways out of it that already exist — build the
  // L-shaped site, wait for their cycle to break, or buy their whole position
  // as a bundle.
  //
  // The holdout since MOVED, from the gate to the number, and it is stronger
  // for it. A family trust used to be a 96% refusal — a closed door with
  // nothing behind it. Now they take your call 62% of the time, decline to
  // name a price in 63% of those, and the figure they are sitting on runs a
  // median 1.78x appraisal with three quarters of it over 1.35x. You get to
  // have the conversation. You still do not get the building.
  const owner = ownerOf(next, bbl);
  const stressed = (owner?.stressMs ?? 0) > 4;
  // WHERE YOU STAND WITH THESE PEOPLE, which until the register existed was
  // nowhere: every approach was a cold call to a stranger, however many of
  // their buildings you had already been thrown out of. A holder you have
  // insulted will not take the call at all while the memory is fresh, and one
  // who has sold to you cleanly is materially easier to reach — which is what
  // a track record is actually worth in this business, and the reason a
  // careful buyer works a relationship instead of a listing.
  const held = holderOf(next, parcels, bbl);
  if (held && isCold(next, held.id)) {
    const yrs = ((relOf(next, held.id).coldUntilM ?? 0) - next.month) / 12;
    return {
      s,
      err: yrs > 1.5
        ? `${held.name} will not take your call. Whatever happened between you, they own more than this one building and they have not forgotten it.`
        : `${held.name} are not taking your call at the moment.`,
    };
  }
  // ANSWERING THE PHONE AND NAMING A WORKABLE NUMBER ARE DIFFERENT EVENTS, and
  // this gate was doing the work of both.
  //
  // The history is worth keeping straight because it looks like a reversal and
  // is not. The base was 0.34, measured at 67.3% get-through, and it went to
  // 0.78 — a measured 23.2% get-through — against the industry figure that
  // brokers get through on single digits to about 20% of cold approaches. It
  // is now 0.26, which is a third of the refusals, and that is the same
  // instruction the 0.78 came from, aimed at the right event this time.
  //
  // What the 0.78 bought was the RIGHT HEADLINE AND THE WRONG WORLD. Measured
  // across 8,519 approaches over six seeds and thirty years each, 23.2% got
  // through — and 0.3% of approaches ended with a number a rational buyer
  // would take. Not 10%, not 5%: three in a thousand, because the ask could
  // not be priced under 1.06x appraisal unless the owner was in distress. The
  // gate was rationing conversations that were worthless anyway: two hundred
  // cold calls bought you a hundred and fifty-four flat no's, forty-six
  // numbers, and — on the measured rate — less than one number worth taking.
  // Same six seeds after the rewrite: a hundred and fifty conversations, and
  // eighteen numbers at or inside appraisal.
  //
  // So the door opens and the numbers behind it do the rationing, which is
  // what happens in life: owners take the call, and most of them say something
  // silly. Refusal is now the narrow case — someone who genuinely will not
  // discuss it — and the useful-contact rate is measured downstream of the
  // whole conversation rather than asserted at its door.
  //
  // THE MODIFIERS ARE RATIOS NOW, NOT POINTS. Each was calibrated as a
  // probability shift against a 0.78 base; subtracting the same points from a
  // 0.26 base drives half of them into the clamp, and a clamp that binds in
  // normal play is holding up the model. Each multiplier below is the old
  // additive term expressed as what it did to the old base — stressed took
  // 0.78 to 0.36, so it is 0.46 — which preserves every modifier's meaning and
  // makes all of them matter more against a smaller base, not less.
  const refuseP = Math.min(0.92, Math.max(0.02,
    REFUSE_BASE
    * (1 + 0.449 * pressure)                              // was +0.35 x pressure
    // (a firm on the deed no longer reaches this coin: it names its floor, step 10.11b)
    * (rec.class === "land" ? 0.85 : 1)                   // was -0.12
    * (1 - 0.13 * cycleDown(next.econ))                   // was a recession-label 0.87
    * (1 + (demandLinear(rec.demandScore) - 50) / 390)    // was +(d-50)/500
    // ...and who you are to THEM. Above 1 is harder. See owners.relMult: it
    // takes several clean closings to undo one bad conversation, which is the
    // honest exchange rate and the reason the register has a memory at all.
    * (held ? relMult(next, held.id) : 1)
    // ATTACHMENT (owners.ts KIND_TEMPER): how unwilling this holder is to sell at all.
    * (held ? holderTemper(held).attachment : 1),
  ));
  // A HOLDER WITH A FLOOR PRICES THE CALL, IT DOES NOT REFUSE IT (step 5 12d;
  // the firm's rule, ownerAnswersCall). A private holder on the register
  // (not a lender, no firm on the deed) has a floor of its own: a building's
  // holderFloor on the roll that goes out with the call, a vacant lot's one
  // reservation. A seller with a number does not hang up on a buyer; it names
  // the number, and the holdout, the stale file and the relationship are in
  // it. The coin is kept only for owners with no floor of their own (a firm
  // on the deed, a deed the register cannot price), which keep the old path.
  const paper = !owner && held && held.kind !== "lender" && rec.class !== "land" && rec.bldgArea > 0
    ? stampApproach(next, rec, { q: next.month, refused: false }) : null;
  if (paper) next.approaches[bbl] = paper;
  const hv = paper && held ? holderView(next, rec, bbl, held.id) : null;
  const hf = hv && held ? holderFloor(next, parcels, held, rec, bbl, hv.view, hv.value) : null;
  const vacant = vacantPrivateLot(next, rec);
  // A FIRM ON THE DEED NAMES ITS OWN FLOOR (step 10.11b): what keeping the
  // building is worth to it (propmarket.ts sellerTerms, the same terms it
  // lists at and answers a firm's call with); a firm over its covenant takes
  // what clears its loan (rivalAsk's duress rule). It does not toss a coin
  // over the call, and its style no longer adds a hold-out or a premium: its
  // number is its situation, and the negotiation (L* = max(F, O+d)) does the rest.
  const firmF = owner ? (() => {
    const t = sellerTerms(next, parcels, owner, rec, bbl, Math.max(1, assetValue(rec, next.econ, gradeOf(next, rec))), stressed ? "duress" : "voluntary", gradeOf(next, rec));
    return stressed ? Math.max(t.reserve, Math.min(t.ask, t.inUse)) : t.reserve;
  })() : null;
  const floorF = hf ? hf.F : firmF;
  const holds = !!held && held.kind !== "lender" && !owner && (hf ? hf.F > 0 : vacant);
  if (!holds && !owner && rng(next) < refuseP) {
    next.approaches[bbl] = { q: next.month, refused: true };
    next.news.unshift({
      q: next.month, kind: "info",
      text: held
          ? `${rec.address}: ${held.name} is not selling`
            + (pressure > 0.4 ? " — aware of your assemblage." : ".")
            + (held.kind === "local" ? ` Local owner since ${held.since}.` : "")
          : `${rec.address}: owner not selling${pressure > 0.4 ? " — aware of your assemblage" : ""}.`,
    });
    return { s: next, refused: true };
  }
  // THEY ARE WILLING TO TALK. Now: what is in their head, and will they say it.
  //
  // One draw decides both, because in life it is one fact about the owner. How
  // long since anybody valued this building tells you how far their number has
  // drifted from the market, how far off any professional leash it has run,
  // and whether they have anything they are prepared to put a figure on.
  const value = assetValue(rec, next.econ, initialCondition(rec));
  // A firm reads its own mark and draws nothing (player path: re-roll
  // accepted, no keeper); anyone else keeps the private holder's draw.
  const ageM = owner ? firmValuationAgeM(next, owner, bbl, stressed) : holderValuationAgeM(next);
  // A PRIVATE HOLDER'S NUMBER IS ITS OWN FLOOR (the competitor rebuild, step
  // 5 PR10; holderFloor.ts): what keeping the building is worth to it on its
  // own kind of money, grossed up for the tax a sale would owe on its basis,
  // the exchange it could run instead, or an estate's bill — the floor it
  // lists at and the tape holds it to. It was the owner's stale view times a
  // drawn going-concern markup, a kind premium (HOLDER_ASK) and a cubed
  // "dream" draw, floored at 0.8 of value. A firm on the deed and an owner
  // with no file on the register keep the old reading until they have a
  // floor of their own (PR12, firm parity); dirt keeps its one reservation.
  // It reads its own building: the roll that goes out with the call
  // (stampApproach), not the class average a stranger would assume.
  // (paper, hv and hf were read above, before the door: see 12d)
  const view = floorF !== null ? 0 : ownersView(next, rec, value, ageM);
  // What they want ON TOP for the trouble, and who they are is most of it. A
  // family firm that has finally decided to sell names a number that reflects
  // two generations of not needing to; a stressed shop takes what clears the
  // loan.
  // WHAT THEY WANT ON TOP, AND WHO THEY ARE IS MOST OF IT. A named firm's
  // style did this and a private holder's got a flat zero, because there was
  // no private holder — only an archetype re-derived per building. There is
  // one now, with a nature that does not change between their four corners, so
  // the premium is theirs: a family that does not need the money asks for two
  // generations of not needing it, and an estate with executors and a clock
  // asks for less than the market because what they want is a closing date.
  const styleAsk = held && !owner ? (HOLDER_ASK[held.kind] ?? 0) : 0;
  // A PRIVATE OWNER OF EMPTY DIRT HAS ONE NUMBER: `ownerAskPsf`, the
  // reservation the listing stamps and every builder in town pays (see
  // vacantPrivateLot for the reason and the measurement). There is no going
  // concern to disturb, so no going-concern premium, no fresh misread on top
  // of the persistent one, no holder premium and no dream. Their draws are
  // still made, so the player's stream does not re-roll. What stays is the
  // player's own doing: the assemblage holdout below, and the owner's file
  // (`quotes`, `unadvised`), which decides whether it names a price and how
  // much room it opens with. A ripe-dirt exemption (MDGA phase 3) used to
  // carry this, but "ripe" was the option trigger, which almost no lot meets;
  // it is kept for firm-held and civic dirt, which keep the old path.
  const ripeLand = !vacant && rec.class === "land" && landRead(rec, next.econ).winner === "builder";
  // The LAST deed is the expensive one. A linear premium is a toll; a holdout
  // is a wall, and the difference is entirely in the tail. Cubed, this is
  // negligible while you are buying the first neighbours on a block and
  // ruinous on the one that completes the site — which is the only thing
  // stopping assemblage from being free money now that it pays.
  // (summed term by term below, in the order it always was, so a building's
  // number is unchanged to the last bit)
  const holdout = 0.22 * pressure + 0.55 * Math.pow(pressure, 3);
  const markup = floorF !== null ? 0
    : (ripeLand ? 1.0 + 0.15 * Math.pow(rng(next), 2) : 1.06 + 0.5 * Math.pow(rng(next), 2)) + 0.22 * pressure + 0.55 * Math.pow(pressure, 3) + styleAsk;
  const unadvised = 1 - 1 / (1 + ageM / 24);
  const quotes = ageM < QUOTE_HALF_M;    // its own file, not a coin: see QUOTE_HALF_M
  const dream = floorF !== null ? 1 : 1 + DREAM_MAX * unadvised * (quotes ? 1 : 1 + BLIND_LICENCE) * Math.pow(rng(next), 3);
  // the holder's floor, and on top of it only what your own assemblage tells it
  const number = floorF !== null
    ? ownerNumber(floorF, holdout, ageM).reserve
    : vacant
      ? ownerNumber(ownerAskPsf(rec, next.econ) * rec.lotArea, holdout, ageM).reserve
      : Math.round(Math.max(value * OWNER_FLOOR, view * markup * dream) / 1000) * 1000;

  if (!quotes) {
    // MAKE ME AN OFFER. They will trade and they will not anchor, so the number
    // above stays in their head and the player's only instrument is a bid. The
    // record deliberately carries no ask: everything downstream keys off that
    // absence, and there is nothing here for a panel to leak.
    // THE PAPER GOES OUT WITH THE CONVERSATION. An owner who will not name a
    // price will still send the roll — refusing to anchor is a negotiating
    // position, not a refusal of diligence. See stampApproach.
    next.approaches[bbl] = stampApproach(next, rec, { ...paper, q: next.month, refused: false, mode: "offer", reserve: number, ...(holds ? { holds: true } : {}) });
    next.news.unshift({
      q: next.month, kind: "info",
      text: `${rec.address}: ${(owner?.name ?? held?.name ?? "the owner")} will take offers; no asking price. `
        + (ageM > 120 ? "No appraisal in over ten years. " : "")
        + `Open for six months.`,
    });
    return { s: next, blind: true };
  }
  // `number` is the figure in their head — the same one a "make me an offer"
  // owner keeps — and what they say out loud opens over it by their room
  // (OWNER_ROOM). The floor is stored: it is what they will take, and every
  // answer to a bid or a counter is a comparison against it.
  const asked = Math.round(number * (1 + ownerRoom(unadvised)) / 1000) * 1000;
  next.approaches[bbl] = stampApproach(next, rec, { ...paper, q: next.month, refused: false, mode: "ask", ask: asked, reserve: number, ...(holds ? { holds: true } : {}) });
  next.news.unshift({
    q: next.month, kind: "info",
    text: `${rec.address}: ${(owner?.name ?? held?.name ?? "the owner")} asks ${money(asked)}`
      + (stressed ? " (motivated seller)."
        : asked > value * 1.5 ? " (over 1.5x value)."
        : ".")
      + " Good for six months.",
  });
  return { s: next, ask: asked };
}

/**
 * BIDDING AGAINST A NUMBER YOU CANNOT SEE.
 *
 * The owner said "make me an offer", which means the only instrument the
 * player has is the offer itself, and the only feedback is what the owner does
 * with it. That is the mechanic, and it is worth being careful about what each
 * outcome tells them:
 *
 *   OVER THE RESERVE  — done, at YOUR number, not theirs. This is the honest
 *     cost of bidding blind and it is the reason the mechanic has teeth: bid
 *     over a low reserve and you have overpaid and nobody will say so. What
 *     the game gives you instead is the tell every buyer in this business
 *     knows — an owner who takes the first number without a murmur was never
 *     going to hold out — plus the comp, which recordComp files at the close
 *     like any other trade, for you to look at against the ones beside it.
 *
 *   UNDER IT, CLOSE     — they name their figure. A bid that lands near the
 *     reserve proves you are a real buyer, and at that point deflecting costs
 *     them the deal. This is how the hidden number becomes a visible one, and
 *     it is not free: they know now that you want it, and the figure that
 *     comes back has that in it.
 *
 *   UNDER IT, WELL UNDER — they say no and do not say what yes is. You have
 *     learned almost nothing and spent one of a small number of goes.
 *
 *   INSULTING            — they end the conversation, same as the named-ask
 *     path has always done.
 *
 * Patience runs down with every bid, which is what stops the whole thing being
 * a free binary search for the reserve. Measured over 1,403 blind
 * conversations, a player who opens at 0.9x appraisal and escalates until
 * something happens gets the number out of 13.5% of them, gets hung up on in
 * 30.7%, and buys 28.1% — at a median of 1.60x appraisal, because escalating
 * blind is how you find the top of somebody's range and then pay it. Against
 * that, one honest bid at appraisal and no more buys 7.4% at exactly
 * appraisal. The search works and it is not free, which is the whole design.
 */
/**
 * BLIND BID — a number, and nothing else.
 *
 * The stack used to sit in front of this: Thesis → Structure → Commit before
 * the seller ever saw a figure. Nobody bids that way. You name a price; if
 * they take it you go under contract and then find the money. Probing a soft
 * "no" never required a loan product.
 */
export function submitBlindBid(
  s: GameState, parcels: ParcelTable, bbl: string, bid: number,
): { s: GameState; err?: string; msg?: string } {
  const cold = coldOnDeed(s, parcels, bbl);
  if (cold) return { s, err: coldRefuseMsg(cold) };
  const a = s.approaches[bbl];
  if (!a || a.refused || a.ask !== undefined || a.reserve === undefined) {
    return { s, err: "No open offer request on that building." };
  }
  if (!approachLive(a, s.month)) return { s, err: "That offer request has expired." };
  return bidBlind(s, parcels, bbl, bid);
}

function bidBlind(
  s: GameState, parcels: ParcelTable, bbl: string, bid: number,
): { s: GameState; err?: string; msg?: string } {
  const a = s.approaches[bbl]!;
  const reserve = a.reserve!;
  const price = Math.round(bid ?? 0);
  if (!Number.isFinite(price) || price <= 0) return { s, err: "Enter a price." };
  const next = clone(s);
  const na = next.approaches[bbl];
  na.lastBid = price;
  na.probes = (na.probes ?? 0) + 1;
  const addr = parcels[bbl]?.address ?? bbl;
  const rec = resolveRec(parcels, next, bbl);

  if (price >= reserve) {
    // Handshake first — earnest money only. The capital stack is a later act,
    // the same way a listed Offer desk works. Instant deed+loan here was what
    // forced Structure-the-stack before the seller had even accepted a number.
    if (!rec) return { s, err: "Unknown parcel." };
    const seller = sellerOf(next, parcels, bbl);
    const struck = strikeDeal(next, parcels, bbl, price, { kind: seller.kind, name: seller.name }, rec.address, { offMarket: true });
    if (struck.err) return { s, err: struck.err };
    delete struck.s.approaches[bbl];
    const eager = price >= reserve * 1.15;
    struck.s.news.unshift({
      q: struck.s.month, kind: eager ? "warn" : "deal",
      text: eager
        ? `${addr}: offer accepted same day, no counter. Possible overpay. Under contract; arrange financing and close.`
        : `${addr}: offer accepted. Under contract; fund it.`,
    });
    return {
      s: struck.s,
      msg: `Under contract at ${money(price)}. Structure the stack and close.`,
    };
  }

  const gap = 1 - price / reserve;
  const probes = na.probes;
  // THE ANSWER IS THE BID AGAINST THEIR FLOOR, NOT A DIE. Within a room of it
  // (OWNER_ROOM, the narrowest opening an owner who quotes would make) the bid
  // reads as a buyer, and they name their number: the opening they would have
  // made had they quoted — the floor and the room over it. Further under, it
  // is declined with nothing said; further than two rooms under, or on a third
  // bid that still has not reached them, they end it — by the third number
  // you have stopped being a buyer and started being a process. Each was a
  // slope and a die (the naming odds 0.86 - 2.2 x gap, x0.55 a probe; the walk
  // 0.05 + 1.4 x gap; the named figure the floor x a die of 1.01-1.05).
  // A HOLDER PRICING ON ITS OWN FLOOR (na.holds, step 5 12d) never ends it
  // for a low number: it names its figure to any bid within its room, however
  // many came before, and declines the rest. The firm's rule (firmDeals.ts):
  // a seller prices a buyer, it does not walk from one. The window is the
  // clock (approachLive), and escalating blind still pays your own number.
  const named = gap <= OWNER_ROOM && (na.holds || probes < 3);
  const ends = !na.holds && (gap > 2 * OWNER_ROOM || probes >= 3);
  if (named) {
    // THEY NAME IT. Their opening over the floor is what showing your hand
    // costs — they are answering a bid, not a survey.
    na.ask = Math.round(reserve * (1 + OWNER_ROOM) / 1000) * 1000;
    na.askM = next.month;
    // A NUMBER IS A NUMBER, AND YOU MAY ANSWER IT (counterOffMarket, against
    // the floor kept on the record).
    na.named = true;
    next.news.unshift({
      q: next.month, kind: "info",
      text: `${addr}: owner answered your ${money(price)} bid with an ask of ${money(na.ask)}.`,
    });
    return { s: next, msg: "Owner named a price." };
  }
  if (!ends) {
    next.news.unshift({
      q: next.month, kind: "info",
      text: `${addr}: bid declined, no counter.`,
    });
    return { s: next, msg: "Owner declined." };
  }
  // HOW BADLY IT ENDED, out of the two numbers this branch already has: how
  // far under their reserve the bid was, and how many times you had been back.
  // A bid a fifth under closes the door for a year; one at half their number
  // after three visits closes it for most of a cycle.
  shutDoorWithOwner(next, parcels, bbl, na, Math.max(0, gap - 0.10) * 2.0 + 0.15 * (probes - 1));
  delete na.reserve;
  delete na.ask;
  next.news.unshift({
    q: next.month, kind: "warn",
    text: `${addr}: owner ended talks`
      + ((na.coldUntilM ?? 0) - next.month > 18 ? " for 18+ months." : "."),
  });
  return { s: next, msg: "Owner ended talks." };
}

export function buyOffMarket(
  s: GameState, parcels: ParcelTable, bbl: string, product: BuyProduct, lev = 1, bid?: number,
): { s: GameState; err?: string; msg?: string } {
  const cold = coldOnDeed(s, parcels, bbl);
  if (cold) return { s, err: coldRefuseMsg(cold) };
  const a = s.approaches[bbl];
  if (!a || a.refused) return { s, err: "No asking price. Approach the owner first." };
  // Blind "make me an offer" is a bid, not a financed close. The stack comes
  // after they take a number (under contract → closeDeal).
  if (a.ask === undefined && a.reserve !== undefined) {
    return submitBlindBid(s, parcels, bbl, bid ?? 0);
  }
  if (!a.ask) return { s, err: "No asking price. Approach the owner first." };
  if (!approachLive(a, s.month)) return { s, err: "That price has expired." };
  if (bid !== undefined && (!Number.isFinite(bid) || bid <= 0)) return { s, err: "Name a real number." };
  const price = Math.round(bid ?? a.ask);
  if (price >= a.ask) return executePurchase(s, parcels, bbl, a.ask, product, true, lev);

  const q = buyQuote(s, parcels, bbl, price, product, lev);
  // Same purse the closing uses — an offer you could fund at the table is an
  // offer worth making, and testing it against cash alone stopped bids the
  // firm could plainly have honoured.
  if (fundableNow(s, parcels) < q.equity) return { s, err: `That bid needs ${money(q.equity)} of equity; you are short.` };
  const next = clone(s);
  // an owner who wasn't selling in the first place has no reason to bend:
  // off-market discounts come much harder than they do on the open tape
  const disc = 1 - price / Math.max(1, a.ask);
  // THEIR FLOOR DECIDES (ownerFloor): at or over it, done; within a room
  // under it, they hold their ask; further, they end it. It was a slope on
  // how far under the ask you came (0.92 - 11 x disc, on rails) and a die.
  const floor = ownerFloor(a);
  const under = 1 - price / Math.max(1, floor);
  if (price >= floor) {
    const done = executePurchase(next, parcels, bbl, price, product, true, lev);
    if (done.err) return { s, err: done.err };
    return { s: done.s, msg: `Done at ${money(price)}, off-market.` };
  }
  // A holder pricing on its own floor (12d) holds its ask however far under
  // you came; it does not end the talk.
  if (under <= OWNER_ROOM || a.holds) {
    next.news.unshift({ q: next.month, kind: "info", text: `${parcels[bbl]?.address}: owner held at ${money(a.ask)}.` });
    return { s: next, msg: "Owner held the ask." };
  }
  const na = next.approaches[bbl];
  // `disc` is how far under their own stated number you came, which is the
  // whole of the offence when they have already told you what they want.
  shutDoorWithOwner(next, parcels, bbl, na, Math.max(0, disc - 0.10) * 2.2);
  delete na.ask;
  next.news.unshift({
    q: next.month, kind: "warn",
    text: `${parcels[bbl]?.address}: owner ended talks`
      + ((na.coldUntilM ?? 0) - next.month > 18 ? " for 18+ months." : "."),
  });
  return { s: next, msg: "Owner ended talks." };
}

/**
 * WHAT THE PLAYER CAN KNOW OF THE CHANCE THE OWNER TAKES A COUNTER at `px`.
 * The owner's answer is not a roll — it takes a counter at or over its floor
 * (counterOffMarket) — but the player does not see the floor, only the ask,
 * and an owner opens over its floor by a room it alone knows (OWNER_ROOM, up
 * to twice as wide for an owner whose valuation is stale). So the chance, from
 * where the player sits, is the share of that range of rooms that puts the
 * floor at or under `px`. A number named in answer to a bid opened by the
 * narrowest room. The negotiation panel draws this.
 */
export function counterTakeOdds(
  _s: GameState, _adjacency: Adjacency, _bbl: string, a: { ask?: number; named?: boolean }, px: number,
): number {
  if (!a.ask) return 0;
  if (px >= a.ask) return 1;
  const need = a.ask / Math.max(1, px) - 1;          // the room that puts the floor at px
  if (a.named) return need <= OWNER_ROOM + 1e-9 ? 1 : 0;
  return clamp01((2 * OWNER_ROOM - need) / OWNER_ROOM);
}

export function counterOffMarket(
  s: GameState, parcels: ParcelTable, adjacency: Adjacency, bbl: string, offerPx?: number,
): { s: GameState; err?: string; msg?: string } {
  const cold = coldOnDeed(s, parcels, bbl);
  if (cold) return { s, err: coldRefuseMsg(cold) };
  const a = s.approaches[bbl];
  const rec = resolveRec(parcels, s, bbl);
  // YOU CANNOT COUNTER A NUMBER NOBODY GAVE YOU. An owner who deflected is
  // waiting for a bid, and the bid is the whole negotiation — routing them
  // through here would quietly invent an ask for the counter to cut against.
  if (a && !a.refused && a.ask === undefined && a.reserve !== undefined) {
    return { s, err: "Nothing to counter. The owner wants a bid from you." };
  }
  if (!a || a.refused || !a.ask || !rec) return { s, err: "No asking price to counter." };
  if (a.countered) return { s, err: "You already countered. The current price is final." };
  if (!approachLive(a, s.month)) return { s, err: "That price has expired." };
  if (offerPx !== undefined && (!Number.isFinite(offerPx) || offerPx <= 0)) return { s, err: "Name a real number." };
  const next = clone(s);
  const na = next.approaches[bbl];
  na.countered = true;
  const px = Math.round(offerPx ?? a.ask * 0.88);
  const cut = Math.max(0, 1 - px / a.ask);                     // how deep you went
  // A NUMBER DRAGGED OUT OF THEM BY A BID IS NOT AN OPENING ASK.
  //
  // Two things are different about it and they pull opposite ways. It is close
  // to their floor already — bidBlind names it at 1.01-1.05x the reserve — so
  // the room underneath is a few per cent, not the twelve an opening ask
  // carries; and they know you want the building, because you asked first and
  // then bid. So the reference cut tightens and the whole curve comes down.
  // Cutting three per cent off a number they named under pressure is a real
  // negotiation; cutting fifteen is asking them to forget the last six months.
  // THE COUNTER AGAINST THEIR FLOOR, NOT A DIE (ownerFloor). At or over it
  // they take it. Within a room under it they come back once, final, at the
  // middle of your number and their ask — never under their floor. Further
  // under, they end it. It was a take probability on rails, soft-counter and
  // hold odds on rails, and a die on how much of the gap they gave.
  const floor = ownerFloor(a);
  const under = 1 - px / Math.max(1, floor);
  void adjacency;
  if (px >= floor) {
    na.ask = Math.round(px / 1000) * 1000;
    na.askM = next.month;
    next.news.unshift({ q: next.month, kind: "deal", text: `${rec.address}: owner accepted your ${money(na.ask)} counter.` });
    return { s: next, msg: "Owner accepted." };
  }
  if (under <= OWNER_ROOM) {
    const mid = Math.max(floor, (a.ask + px) / 2);
    const softened = Math.round(Math.min(a.ask - 1000, Math.max(px + 1000, mid)) / 1000) * 1000;
    if (softened < a.ask && softened > px) {
      na.ask = softened;
      na.askM = next.month;
      next.news.unshift({
        q: next.month, kind: "info",
        text: `${rec.address}: owner cut ask to ${money(softened)} from ${money(a.ask)}. Final; no further counters.`,
      });
      return { s: next, msg: `Owner came down to ${money(softened)}.` };
    }
    next.news.unshift({ q: next.month, kind: "info", text: `${rec.address}: owner held at ${money(a.ask)}.` });
    return { s: next, msg: "Owner held firm." };
  }
  // A holder pricing on its own floor (12d) holds its ask; the one counter
  // is spent, and the ask stands for the window.
  if (a.holds) {
    next.news.unshift({ q: next.month, kind: "info", text: `${rec.address}: owner held at ${money(a.ask)}. Final.` });
    return { s: next, msg: "Owner held firm." };
  }
  // `cut` is how deep the counter went off their own ask. A shave they will
  // forgive; halving their number in a single counter they will not.
  shutDoorWithOwner(next, parcels, bbl, na, Math.max(0, cut - 0.12) * 2.4);
  delete na.ask;
  const shutFor = (na.coldUntilM ?? 0) - next.month;
  next.news.unshift({
    q: next.month, kind: shutFor > 18 ? "warn" : "info",
    text: `${rec.address}: owner ended talks`
      + (shutFor > 18
        ? " for 18+ months."
        : " for now."),
  });
  return { s: next, msg: "They walked." };
}

// Selling is a process, not a button: list at an ask, wait for offers, and
// decide. Overprice it and the phone stays quiet.
/** A broker campaign's marketing period to the call for offers, months: six to eight weeks (see listForSale) [S~]. */
const MARKETING_M = 2;
export function listForSale(
  s: GameState, parcels: ParcelTable, bbl: string, ask: number, mode: "quiet" | "marketed" = "quiet",
  instructions?: SaleInstructions,
): { s: GameState; err?: string } {
  const instrErr = instructions ? saleInstructionsError(instructions) : null;
  if (instrErr) return { s, err: instrErr };
  const instr = instructions ? cleanInstructions(instructions) : undefined;
  // A merged deed has no land left in it — selling it alone would hand over a
  // piece of paper and keep the dirt. The site sells as a site.
  if (s.merged?.[bbl]) return { s, err: "That lot is part of an assemblage. Sell the whole site." };
  // The leased fee trades — it is a bond with a deed attached. What you cannot
  // do is pretend the lot is free and clear; the ask is against leasedFeeValue.
  const h = s.holdings[bbl];
  if (!h) return { s, err: "You don't own that parcel." };
  if (h.renovatingUntilM !== undefined && s.month < h.renovatingUntilM) {
    return { s, err: "Cannot list during a renovation. Finish the work first." };
  }
  if (s.developments[bbl]) return { s, err: "Cannot sell during construction. Deliver the building first." };
  // It cannot be in two processes at once. A building shown to the market both
  // on its own and inside a bundle is a building whose seller does not know
  // what he is selling, and every buyer works that out in an afternoon.
  if (s.portfolioSale?.bbls.includes(bbl)) {
    // Say whose process it is: an approach is a buyer's idea, not a listing.
    return {
      s,
      err: s.portfolioSale.unsolicited
        ? `${s.portfolioSale.bids?.[0]?.name ?? "A buyer"} has a bid in for it as part of ${s.portfolioSale.bbls.length} of your buildings. Answer or decline that approach first.`
        : "It is part of a portfolio you have listed. Remove it from the portfolio first.",
    };
  }
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) return { s, err: "Unknown parcel." };
  if (!Number.isFinite(ask) || ask <= 0) return { s, err: "Enter a valid price." };
  const next = clone(s);
  if (mode === "marketed") {
    // A campaign takes as long as it takes to get the book in front of
    // everybody who might buy it. Two to four months, then offers are due on a
    // date everyone knows, which is the entire mechanism by which a marketed
    // sale finds a price a quiet one never will.
    // LISTING IS FREE; THE FEE IS PAID WHEN IT TRADES (owner, Oct 2026: "it
    // costs absolutely $0 to sell a property and you only pay if a property
    // transacts, like real life"). An investment-sales broker takes the book,
    // the photography and the mailing on the commission and is paid at
    // closing, out of the proceeds; a seller who pulls the deal owes nothing.
    // This used to charge 35bp of the ask up front, whether or not it traded.
    //
    // What still prices the option is the market's memory, not a fee: a
    // building that has been shown and pulled is a building every buyer has
    // already passed on, so the same process cannot be rerun for two years.
    // (Measured before any up-front fee existed: 557 campaigns, 427 walked
    // away from, 98 sales at a median 1.21x appraisal, because a campaign
    // could be rerun every year. The cooling-off is what stops that.)
    // A WITHDRAWN CAMPAIGN WAITS A QUARTER (owner, 2026-12-01: "you should be
    // able to list again after 3 months"). Twenty-four months held a building
    // off the broker's book for two years after one pulled campaign; a quarter
    // is the time a re-priced or re-positioned building takes to come back
    // out as a new offering [K].
    const since = next.month - (next.holdings[bbl].lastCampaignM ?? -999);
    if (since < 3) {
      return { s, err: `Marketed and withdrawn ${since} months ago. `
        + `A broker campaign is available again in `
        + `${monthLabel((next.holdings[bbl].lastCampaignM ?? 0) + 3)}; list it quietly meanwhile.` };
    }
    // THE CALL FOR OFFERS COMES WHEN THE MARKETING PERIOD ENDS (2026-12-01).
    // It was 2-4 months drawn at random (dice deciding how long a process
    // takes, and named "weeks"). An investment-sales campaign runs the
    // offering memorandum, tours and diligence for about six to eight weeks
    // before the bid date (CBRE / JLL / Newmark marketed-sale practice; NAR
    // commercial: 30-60 days to a call for offers) [S~]: two of the game's
    // months. Owner: "you wait 3 or so months, then you get a bunch of
    // offers at once."
    const weeks = MARKETING_M;
    next.holdings[bbl].sale = {
      ask: Math.round(ask), listedM: next.month, mode: "marketed",
      callM: next.month + weeks, round: 0,
      ...(instr ? { instructions: instr } : {}),
    };
    next.news.unshift({
      q: next.month, kind: "info",
      text: `Listed with broker · ${rec.address} · guidance ${money(ask)} · `
        + `offers due ${monthLabel(next.month + weeks)} · 2.5% fee.`,
    });
    return { s: next };
  }
  next.holdings[bbl].sale = { ask: Math.round(ask), listedM: next.month, mode: "quiet", ...(instr ? { instructions: instr } : {}) };
  next.news.unshift({ q: next.month, kind: "info", text: `Listed quietly · ${rec.address} · ask ${money(ask)} · no broker.` });
  return { s: next };
}

/**
 * THE SELL-SIDE FEE — and the quiet one is what your name is worth.
 *
 * A run process costs two and a half points and gets you every buyer in the
 * city in the same room on the same day. That fee is a fact about the business
 * and it does not move.
 *
 * The quiet sale is a different trade and it was priced as if it were the same
 * one. Selling off-market means somebody already knew you had it and rang you,
 * or you rang them — and if you are the one who found the buyer there is no
 * broker in the room to pay. The owner asked for that to be free, and the
 * condition they attached is exactly right: it should depend on your standing,
 * because standing is the only thing that produces a buyer without a broker.
 * A firm nobody has dealt with cannot sell a building off-market; they have no
 * phone to pick up. They pay the point and a half and get a sign on the door.
 *
 * So the quiet fee runs from the full point and a half down to nothing, on two
 * things that already exist and are already how this game keeps score:
 *
 *   `street`      the named firms who have traded with you. Every one of them
 *                 is somebody who might take the call, and the share of the
 *                 living firms who know you is the cleanest reading of reach
 *                 this engine has.
 *   `lowballs`    the market-wide bill for being the sixty-per-cent guy, which
 *                 `repFloorMult` already charges on the buy side. A reputation
 *                 that raises every seller's floor against you also means
 *                 nobody takes your call when you are the one selling.
 *
 * This is deliberately a HOOK and not a system: when the reputation tab is
 * built, it replaces the body of this function and nothing else changes,
 * because every caller asks the same question — what does this sale cost.
 */
export function quietFeeRate(s: GameState): number {
  // The buyers for a building: investors and operators, not the town's
  // builders (GameState.builderFirms), who buy dirt for their own schemes.
  const firms = livingRivals(s).filter((r) => !r.builderProf);
  if (!firms.length) return SALE_BROKERAGE;
  let known = 0;
  for (const r of firms) if ((s.street?.[r.id]?.deals ?? 0) > 0) known++;
  // Reach is the share of the street that has actually traded with you. Half
  // the firms in town is a name that sells a building without a broker.
  const reach = Math.min(1, (known / firms.length) / 0.5);
  // ...and a name the street does not trust to close takes it straight back
  // off (step 5 PR8: the street's record of you, acquire.ts closeOdds — your
  // chance of closing over the street's; the lowball count it replaces was a
  // threshold of three [K], and nothing is a lowball any more).
  const burnt = 1 - closeOdds(s);
  // No reach: the full point and a half. Full reach and a clean name: nothing.
  // Full reach and a burnt name: the full fee again, because the phone that
  // would have saved it is the phone nobody is answering.
  return SALE_BROKERAGE * (1 - reach * (1 - burnt));
}

export function saleFeeRate(h: Holding, s?: GameState): number {
  if (h.sale?.mode === "marketed") return 0.025;
  return s ? quietFeeRate(s) : SALE_BROKERAGE;
}

/**
 * THE ROOM FOR YOUR BUILDING — the same room every other seller faces.
 *
 * Offers on the player's listings used to arrive on a coin
 * ((0.55 - 0.42 x ask/appraisal) x appetite) and price at a draw of
 * 90-103% of the PLAYER'S OWN APPRAISAL, from a firm picked at random among
 * those that could close; a competing bump was a 12% coin worth 2-6%. A
 * rival's or an anonymous holder's listing meanwhile went to the street's
 * bid round (propmarket.ts bidRound): every firm that would and could buy it
 * underwriting it on its own capital, its desks' loan sizing, its cash and
 * its line. Two rulebooks for the same building, depending on whose name was
 * on the deed (PARITY_PLAN.md).
 *
 * Now the player's listing goes to that round. Each bid is the firm's own
 * number (maxPrice, shaded by how many are in the room); a firm that cannot
 * fund that bids what it can fund only if that clears the seller's floor,
 * and otherwise does not bid at all — never its bank balance (bidRound,
 * owner 2026-11-27: the seller of 673 State St at $5.66M was offered $123K,
 * "next best $47K"). The floor is your standing instruction's "decline
 * below" when you gave one (it is your reserve, said out loud), else the
 * tape's (listingReserve). A firm counts only if it could close at its bid
 * (rivalCanClose, the test acceptSaleOffer applies at the table). `walk` is
 * its walk-away — the lower of its value and its purse — which a counter is
 * read against.
 * `campaign`: a broker campaign reaches every buyer in town; a quiet listing
 * is heard first by the listing broker's own clients (beliefs.ts
 * hearsOfListing), as a tape listing is.
 *
 * Returns null for a leased fee, which is a ground coupon with a deed
 * attached and which the building round cannot price: it keeps the old path.
 */
interface StreetBid { r: Rival; bid: number; walk: number; w: number; afford: number; plan?: string }
function roomForYourSale(s: GameState, parcels: ParcelTable, rec: ParcelRecord, h: Holding, campaign: boolean): StreetBid[] | null {
  const sale = h.sale;
  if (!sale || h.groundLeased) return null;
  const building = rec.class !== "land" && rec.bldgArea > 0;
  const li = { bbl: h.bbl, ask: sale.ask, reserve: sale.instructions?.declineBelow, listedM: campaign ? undefined : sale.listedM, cond: h.condition, condIdx: h.condIdx, tape: true };
  const round = building ? bidRound(s, parcels, rec, li) : landBidRound(s, parcels, rec, li);
  const out: StreetBid[] = [];
  for (const b of round.bids) {
    if (!rivalCanClose(s, parcels, b.r, rec, b.bid)) continue;
    const afford = b.afford ?? b.bid;
    out.push({ r: b.r, bid: b.bid, walk: Math.max(b.bid, Math.round(Math.min(b.max, afford) / 1000) * 1000), w: b.uw.w, afford, plan: b.plan });
  }
  return out;
}

/**
 * A BIDDER RE-RUNS ITS NUMBERS on today's market, the same underwriting its
 * bid came from (propmarket.ts bidRound): `walk` is the lower of what the
 * building is worth to it (firmLimit, read with the map: a scheme it cannot fund is no plan) and what it can
 * fund keeping its scheme's equity (affordable, buildEquityOf), and `canClose` is the test the closing applies
 * (rivalCanClose) at `price`. A firm that has failed walks at 0. null when
 * there is no firm to ask or the round cannot price the deed (a leased
 * fee): the caller keeps the walk-away the bid recorded.
 */
function walkAwayToday(
  s: GameState, parcels: ParcelTable, bbl: string, firmId: string | undefined, price: number,
): { walk: number; canClose: boolean; purse: boolean } | null {
  // a firm's number for your deed, read from the street until you have disclosed it (value.ts asOutsider)
  return asOutsider(() => walkAwayAsOutsider(s, parcels, bbl, firmId, price));
}
function walkAwayAsOutsider(
  s: GameState, parcels: ParcelTable, bbl: string, firmId: string | undefined, price: number,
): { walk: number; canClose: boolean; purse: boolean } | null {
  const h = s.holdings[bbl];
  const rec = h && firmId && !h.groundLeased ? resolveRec(parcels, s, bbl) : null;
  if (!h || !rec) return null;
  const r = (s.rivals ?? []).find((x) => x.id === firmId);
  if (!r || r.failedM !== undefined) return { walk: 0, canClose: false, purse: false };
  const canClose = rivalCanClose(s, parcels, r, rec, price);
  if (rec.class === "land" || !(rec.bldgArea > 0)) {
    // its plan for the lot, read with the map (a scheme it cannot fund is no
    // plan), and what it can fund at it keeping that scheme's equity (firmDeals.ts walkToday)
    const lim = limitToday(s, parcels, r, rec);
    const walk = walkToday(s, parcels, r, rec, bbl, lim, h.sale?.ask ?? price);
    return { walk, canClose, purse: walk < firmW({ max: lim.max }) };
  }
  // the condition you know is on your paper: a firm sees it once you are selling (h.sale), the street's grade before
  const view = dealView(s, rec, bbl, h.sale?.ask ?? price, h.sale ? h.condition : undefined, h.sale ? h.condIdx : undefined);
  if (!view) return null;
  // its best plan's value, re-run on today's market (plans.ts firmLimit) — the number its bid came from
  const lim = firmLimit(s, parcels, r, rec, view);
  const max = lim?.max ?? 0;
  // a plan to clear and build keeps the scheme's equity in hand past the closing (plans.ts fundablePlan, buildEquityOf), as its bid did
  const afford = affordable(s, parcels, r, view, { ltvCap: dealLtvCap(s, r) }, buildEquityOf(s, r, lim?.plan.inputs.build ?? 0));
  return { walk: Math.round(Math.max(0, Math.min(max, afford)) / 1000) * 1000, canClose, purse: afford < max };
}

/**
 * A FIRM'S ANSWER TO YOUR NUMBER (step 5 PR9; negotiation.ts buyerAnswer).
 * Its book is its own: W, what the building is worth to it and what it can
 * fund, re-run on today's market (walkAwayToday): an opening now over it is
 * re-traded down to it (honest limits); ρ_f, its read of the value (the appraisal); its opening
 * b0 in month t0; its private horizon (chaseEnds); and the tape's pace h.
 * It takes your number when it is inside its next bid, or when the surplus
 * of taking it now beats the surplus of its next bid times the chance the
 * building is still there next month (κ = e^-h). Otherwise it comes back on
 * its own line. It walks only at its horizon with your number past W — there
 * is no walk for asking. Null when there is no firm to ask or no round to
 * price the deed (a leased fee): the caller leaves the bid where it stands.
 *
 * IT NAMES ONLY A NUMBER IT CAN CLOSE AT (rivalCanClose, the test the
 * signing puts it through: acceptSaleOffer, acceptBid). A firm that could
 * not close at your number, or at the number its line comes back with,
 * stands at its opening b0 if it can close there, and otherwise where it
 * stands (null). Only the take was tested: seed 777 (test/bid-counter),
 * Prosper Ridge Group, $2,656 short of closing its own $725K offer, came
 * back at $725,541 on the player's counter, and the player who accepted was
 * told it could not fund the close.
 */
function firmAnswer(s: GameState, parcels: ParcelTable, bbl: string, firmId: string, b0: number, t0: number, a: number, cur = 0, others?: number): BuyerMove | null {
  const h = s.holdings[bbl];
  const r = (s.rivals ?? []).find((x) => x.id === firmId);
  const rec = h ? resolveRec(parcels, s, bbl) : null;
  const today = walkAwayToday(s, parcels, bbl, firmId, a);
  if (!h || !r || !rec || !today) return null;
  if (r.failedM !== undefined || !(today.walk > 0)) return { kind: "walk", why: "past-limit" };
  // HONEST LIMITS (2026-12-05; firmDeals.ts firmMove): its walk-away is its
  // number and cheque today. Its counter never falls under the number it has
  // put in unless that number is now over its walk-away: then it re-trades
  // at its walk-away (Restatement (Second) of Contracts §42).
  // an assembler's number is what completing its block is worth to it (offer.asm, tickSales)
  const asmW = h.sale?.offer?.firmId === firmId ? h.sale.offer.asm ?? 0 : 0;
  const W = Math.max(today.walk, asmW);
  // IT CONCEDES FROM WHERE IT STANDS (2026-12-08). The number on your desk
  // (`cur`) is often over its own line already: the room pushed it there (a
  // cover's bid, quietOffer) or its book moved. Its line was still counted
  // from its first opening, so its next step sat under its own standing offer
  // and every counter met "stands" (seed 11 probe: an offer of $288K whose
  // line read $253K). Over its line, it re-anchors on its standing number this
  // month and concedes from there to its limit by its horizon.
  const Tb = chaseEnds(s, r, t0);
  const lineNow = bidAt({ W, b0: Math.min(b0, W), t0, Tb, top: W }, s.month);
  const anchor = cur > lineNow;
  const open = Math.min(anchor ? cur : b0, W);
  if (anchor) t0 = s.month;
  // its own read of what the market pays (plans.ts ownReadOf), never your book's mark
  const rhoF = ownReadOf(s, r, rec, bbl, a, h.condition, h.condIdx);
  // its final offer (negotiation.ts BuyerBook.top): its limit W, reached on its
  // line by its horizon (firmDeals.ts finalOffer, owner 2026-12-08)
  // THE ROOM, YOUR WORD AND ITS PIPELINE (2026-12-05): the other firms that
  // bid on your listing with it (the offer's `rivals`, the count the broker
  // gives); its read of your floor, your number less the concessions on your
  // own record (concessionRead), so waiting is worth only the chance you take
  // its next bid; and the surplus of the pursuit it let go for want of a place
  // this month (forgoneOf), against which a stall is weighed
  const o = h.sale?.offer;
  const cr = concessionRead(s, "player");
  // a bidder on your list is told how many others bid (the broker's count);
  // a standing offer carries the count its room was told (quietOffer)
  const rivals = others ?? o?.rivals ?? 0;
  const bk: BuyerBook = {
    W, rhoF, b0: open, t0, Tb, h: classHazard(s, parcels, rec.class),
    top: W,
    ...(rivals ? { rivals } : {}),
    seller: { Rhat: Math.min(a * Math.exp(-(cr.c ?? 0)), rhoF), sigma: VALUATION_SD * Math.sqrt(Math.max(0, 1 - cr.Z)) },
    ...(forgoneOf(s, r) !== undefined ? { alt: forgoneOf(s, r) } : {}),
  };
  const mv = buyerAnswer(bk, s.month, a);
  if (mv.kind === "walk") return mv;
  // AT ITS LIMIT IT SAYS SO: where it stands is already all the building is
  // worth to it today (or all it can fund), and it tells you that is its best.
  if (mv.kind === "counter" && cur > 0 && cur + PRICE_TICK > W) return { kind: "counter", price: cur, final: true };
  // A COUNTER IS ANSWERED BY A MOVE while there is room under its limit and
  // your number: at least one price tick over where it stands, so its line's
  // first step never rounds away (tickDown) into a "stands".
  const step = mv.kind === "counter" && !mv.final && cur > 0 && mv.price <= cur && cur + PRICE_TICK <= Math.min(W, a) ? cur + PRICE_TICK : 0;
  const px = mv.kind === "accept" ? a : Math.max(open, mv.price, step);
  const canClose = (p: number) => p === a ? today.canClose : rivalCanClose(s, parcels, r, rec, p);
  if (canClose(px)) return mv.kind === "accept" ? mv : { kind: "counter", price: px, ...(mv.final ? { final: true } : {}) };
  return px !== open && canClose(open) ? { kind: "counter", price: open } : null;
}

/** A firm's own read of what your listed building fetches (plans.ts ownReadOf), on the paper you have sent: the ask when it has none. */
function ownReadOnListing(s: GameState, rec: ParcelRecord, ask: number, r: Rival): number {
  const hd = s.holdings[rec.bbl];
  const own = ownReadOf(s, r, rec, rec.bbl, ask, hd?.condition, hd?.condIdx);
  return own > 0 ? own : ask;
}

/**
 * A FIRM'S OPENING ON YOUR LISTING: the posted-price optimum against its read
 * of your floor, the lower of your ask and its own read of the value
 * (negotiation.ts postedOpening; Riley & Zeckhauser 1983, Myerson 1981),
 * never over the ask. From there it concedes on its own line to its
 * walk-away W by its horizon (negotiation.ts bidAt). The quiet listing's offer
 * and the marketed call for offers both open here, as a firm buying from a
 * firm or a holder does (firmDeals.ts readOpening): one rulebook.
 */
function openingOnListing(ask: number, walk: number, rhoF: number): number {
  return Math.min(ask, postedOpening(walk, Math.min(ask, rhoF)));
}

/** Your opening counter on the screen: your own ask when it is over their number, or one tick over it. */
export function counterFrom(ask: number, price: number): number {
  return ask > price ? ask : price + PRICE_TICK;
}

/**
 * THE OFFER ON A QUIET LISTING (step 5 PR9): each firm in the room answers
 * your ask on its own line. A quiet sale shows a firm no campaign to read, so
 * its opening is the posted-price optimum against its read of your floor —
 * the appraisal, under your ask (negotiation.ts postedOpening; Riley &
 * Zeckhauser 1983, Myerson 1981) — never over the ask; from the month it
 * first bid (`sale.firmT0`) it concedes toward its limit by its horizon, and
 * it takes the ask when the ask is inside its next bid or the deed would
 * likely be gone by next month (firmAnswer's test). The best answer from a
 * firm whose number you have not already let go (`sale.passed`) is the
 * offer. Two firms that both take the ask push it up to the cover's own
 * number, never past the leader's walk-away: the second-best bid sets the
 * price, as on the tape.
 */
export function quietOffer(
  s: GameState, parcels: ParcelTable, rec: ParcelRecord, sale: NonNullable<Holding["sale"]>, room: StreetBid[], value: number,
): { top: StreetBid; price: number; cover?: StreetBid; open: number; t0: number; rivals: number } | null {
  const ask = sale.ask, t = s.month, hz = classHazard(s, parcels, rec.class);
  void value;
  const ownOf = (r: Rival) => ownReadOnListing(s, rec, ask, r);
  // each firm hears how many others are bidding (the room, less itself), and
  // reads your floor as your ask less the concessions on your record
  const rivals = Math.max(0, new Set(room.map((b) => b.r.id)).size - 1);
  const cr = concessionRead(s, "player");
  const sellerOf = (rho: number) => ({ Rhat: Math.min(ask * Math.exp(-(cr.c ?? 0)), rho), sigma: VALUATION_SD * Math.sqrt(Math.max(0, 1 - cr.Z)) });
  const answers = room.map((b) => {
    const t0 = sale.firmT0?.[b.r.id] ?? t;
    const rhoF = ownOf(b.r), seller = sellerOf(rhoF);
    // it opens at the posted-price optimum and concedes to its limit by its horizon (firmDeals.ts finalOffer)
    const top = b.walk;
    const bk: BuyerBook = { W: b.walk, rhoF, b0: openingOnListing(ask, b.walk, rhoF), t0, Tb: chaseEnds(s, b.r, t0), h: hz, top, ...(rivals ? { rivals } : {}), seller };
    const mv = buyerAnswer(bk, t, ask);
    return { b, bk, px: mv.kind === "accept" ? ask : mv.kind === "counter" ? mv.price : 0, takes: mv.kind === "accept" };
  }).filter((x) => x.px > 0)
    .sort((x, y) => y.px - x.px || y.b.walk - x.b.walk || (x.b.r.id < y.b.r.id ? -1 : 1));
  const top = answers.find((x) => (sale.passed?.[x.b.r.id] ?? 0) < x.px);
  if (!top) return null;
  const cover = answers.find((x) => x !== top && x.b.r.id !== top.b.r.id);
  const price = top.takes && cover?.takes ? Math.max(ask, Math.min(top.b.walk, cover.b.bid)) : top.px;
  return { top: top.b, price: tickDown(price), open: top.bk.b0, t0: top.bk.t0, rivals, ...(cover ? { cover: { ...cover.b, bid: cover.px } } : {}) };
}

/**
 * OFFERS ARE DUE TODAY.
 *
 * Every buyer who was going to bid, bidding at once. The depth of the list is
 * the market: in a hot cycle with money everywhere you get five names and the
 * top one is well over the whisper; in a crunch you get one, or none, and the
 * whisper was a work of fiction.
 *
 * The spread across the list is the information. A tight list means the market
 * agrees with your number and there is nothing more to get. A wide one means
 * the top bidder wants it much more than the rest — which is exactly when best
 * and final is worth the risk of losing them.
 */
/**
 * `early`: the firms whose acquisitions team gets to the offering before the
 * date (the monthly tick, below): only they bid now, onto the list already on
 * the desk, and the date stands for the rest. Without it this is the offer
 * date: every firm still to bid bids, and a bid already in keeps its place
 * and whatever the seller has done with it (a counter, a best and final).
 */
function runCallForOffers(s: GameState, parcels: ParcelTable, h: Holding, early?: Set<string>) {
  const rec = resolveRec(parcels, s, h.bbl);
  const sale = h.sale;
  if (!rec || !sale) return;
  const already = new Set((sale.bids ?? []).map((b) => b.firmId).filter((x): x is string => !!x));
  const value = ownedHoldingValue(s, parcels, h);
  const ratio = sale.ask / Math.max(1, value);
  const appetite = marketAppetite(s);
  const hotA = cycleHot(s.econ), downA = cycleDown(s.econ);
  const phase = 0.35 + 1.0 * hotA + 0.45 * (1 - hotA) * (1 - downA);
  // how many people actually turned up
  const expected = Math.max(0, 3.4 * phase * Math.max(0.3, appetite) * Math.max(0.25, 2.1 - ratio));
  // The expected turnout, to the nearest whole firm (2026-11-11). It was
  // floor + a coin on the fraction; a turnout is a count, and the count the
  // market's appetite stands for is its nearest whole number. Only the leased
  // fee reads it — every other building's room is the firms themselves.
  let n = Math.round(expected);
  n = Math.min(6, n);
  const bids: Bid[] = [];
  const used = new Set<string>();
  // THE PEOPLE YOU COMPETE WITH ALL CENTURY SHOULD TURN UP WHEN YOU SELL.
  //
  // Measured over six fifty-year runs: rival bids in the player's own sale
  // process, zero. Not rare — zero. The pool was nine anonymous strings and
  // the twelve named firms were not in it, so you could run a best-and-final
  // every year for fifty years and never once see a name you recognised.
  // Losing to "a family office" is a dice roll; losing to Kestrel Capital,
  // who outbid you on the Drydock block in 2009, is a story.
  //
  // Who actually turns up is filtered by who can pay: a firm bids on your
  // building only if it has the cash and is not already in trouble — and only
  // if the building is one its own rules let it own. A firm whose mandate
  // excludes it used to bid, win, and then fail the same rule at the close
  // (rivalBuys), so the deed went to nobody in its name (test/deed-goes.mjs).
  //
  // AND ONLY THE STREET. Half the room used to be nine anonymous strings —
  // "a family office", "a listed REIT" — who bid, won, paid with nobody's
  // money and took the deed into nobody's book. Every bidder is now a firm on
  // the Players list that could actually close at the appraisal (its own
  // cash, or its line), and a market with three such firms has at most three
  // bids however hot the cycle is.
  const room0 = roomForYourSale(s, parcels, rec, h, true);
  const room = room0 && room0.filter((b) => !already.has(b.r.id) && (!early || early.has(b.r.id)));
  if (early && !room) return;
  if (room) {
    // THE BIDS ARE THE STREET'S OWN NUMBERS (see roomForYourSale). The depth
    // of the list is the number of firms that would and could buy it; each
    // bids its own underwriting, shaded by how many are in the room. A
    // broker's shortlist: the best six go to the seller.
    //
    // HOW SURE A BID IS, from the bidder's own position: an all-cash buyer
    // well inside its means is a certain close; one borrowing most of the
    // price at the edge of its purse is the one whose committee or lender
    // finds a reason later. Credibility = 1 - debt share x share of its
    // purse the bid uses — a reading, not a calibrated constant.
    //
    // A CALL FOR OFFERS IS THE OPENING, NOT A SEALED LAST WORD (owner,
    // 2026-12-11: "the most they negotiate is like 1-2%"). Each bid was the
    // round's first-price shade (propmarket.ts bidRound): the equilibrium of a
    // sealed auction with no second round, which leaves a bidder a median
    // 0.6% under its own walk-away (tools/sell-haggle-probe.mjs, seeds
    // 9001/777/1717/4242: 18 bidders, 0.0-4.1%). But your process has a second
    // round (bestAndFinal) and a private call to each bidder (counterBid), so
    // a buyer that put its last word in first would hand you its surplus for
    // nothing. Real offers on a marketed sale are first-round indications,
    // then best and final, then the award [S: CCIM / NAIOP practice: offers
    // due, a shortlist, best and final]. So each firm opens as it does on a
    // quiet listing and on the town's own tape (openingOnListing) and
    // concedes on its line toward its walk-away when you counter; best and
    // final still lifts the finalists to the second-best number in the room
    // (negotiation.ts deadlineRound). A firm that cannot fund its opening
    // does not get here (roomForYourSale tests the close at its bid, which
    // is never under the opening). A bid under a floor you named that a
    // firm's walk-away clears is lifted to the floor: a bid under it cannot
    // win (Riley & Samuelson 1981).
    const floor = sale.instructions?.declineBelow ?? 0;
    for (const b of room.slice(0, 6)) {
      const opening = openingOnListing(sale.ask, b.walk, ownReadOnListing(s, rec, sale.ask, b.r));
      const price = Math.min(b.bid, b.walk >= floor && opening < floor ? floor : opening);
      if (!(price > 0)) continue;
      const credibility = Math.max(0.2, Math.min(0.97, 1 - b.w * (price / Math.max(1, b.afford))));
      bids.push({
        name: b.r.name, firmId: b.r.id, price, credibility, max: b.walk, atM: s.month, open: price, ...(b.plan ? { plan: b.plan } : {}),
        note: b.w <= 0.01 ? "Cash to close, no financing condition."
          : credibility > 0.5 ? "Financed, but the lender is known."
          : "Aggressive number. Read the covenant before you count on it.",
      });
    }
    n = 0;
  }
  const live = room ? [] : rivalsWhoCanClose(s, parcels, rec, value);
  for (let i = 0; i < n; i++) {
    const open = live.filter((r) => !used.has(r.id));
    if (!open.length) break;
    const firm = open[Math.floor(rng(s, "sales") * open.length)];
    used.add(firm.id);
    const name = firm.name;
    // Bids cluster around value with a real tail. The outlier at the top of a
    // good list is the whole reason to run a process.
    // The point of a process is the TOP of the list, not its middle. A single
    // buyer who happens to ring bids around the mark; the best of five bids in
    // a live market bids over it, and that gap — not the fee, not the speed —
    // is the entire reason anyone runs a campaign. Calibrated so a normal
    // three-bid list clears a per cent or two above appraisal and a thin
    // one-bid market clears just under it, which is the honest trade.
    const enthusiasm = rng(s, "sales");
    // CENTRED ON APPRAISAL, NOT ABOVE IT.
    //
    // This ran [0.90, 1.251] at the top of the cycle: the mean single bid was
    // 1.076x appraisal and the expected MAX OF SIX was 1.201x. The comment two
    // lines up claims a normal three-bid list clears "a per cent or two above
    // appraisal" — it was clearing sixteen. Since the tape sells to you at a
    // median 0.951x, that is a structural eighteen-point round trip against
    // appraisal, repeatable, on 29% equity.
    //
    // Measured: bolted onto an ordinary bot it took the 50-year median from
    // $73M to $619M, and with the 1031 to $706M with ZERO failures — the tenth
    // percentile of the exploit beat the disciplined reference median by 40%.
    // Now [0.86, 1.09] at peak: E[max of 3] ~1.03, E[max of 6] ~1.06, which is
    // what the calibration always claimed.
    // BIDS CENTRE ON THE MARK. The mark already carries the cycle — the cap
    // rate compressed in the boom is what `value` is made of — so a bid list
    // drawn from 86% to 109% of it was paying the boom twice: over 36
    // marketed sales in three campaigns the accepted bid ran 108% of the
    // appraisal at the median and 113% at the ninetieth, against a tape where
    // the same player bought at or under the mark. Real marketed processes in
    // rising markets clear a few per cent over a current appraisal, not a
    // tenth; the max of a handful of draws around the mark, plus best and
    // final, is where that few per cent comes from. In a crunch the draw sits
    // under the mark, which is what "the whisper was a work of fiction" means.
    //
    // NO DRAW ON HOW MUCH (owner, 2026-11-27, playtest F7). The price was
    // value x (0.88 + 0.16 x enthusiasm x phase), `enthusiasm` a draw: dice
    // deciding the number. A leased fee has no bidder underwriting of its own
    // yet, so each firm that turned up holds the appraisal as its number (the
    // leased fee: coupon plus reversion at the market's ground yield), less
    // the closing it carries (BUY_CLOSING, as maxPrice nets it), and bids it
    // shaded for the room it is in (shadedBid: the Vickrey shade from the
    // valuation dispersion). The old calibration was centred on the mark to
    // stop the over-appraisal round trip measured above; a shaded bid at or
    // under the mark keeps that without dice. Which firm turns up is still
    // drawn (WHO), and `enthusiasm` still reads into how sure it is (the
    // credibility below), so the stream does not move. `max` is its own
    // number: best and final takes it there and no further.
    const own = value / (1 + BUY_CLOSING);
    const price = Math.round(shadedBid(own, Math.min(n, live.length)) / 1000) * 1000;
    // A buyer stretching past the pack is the one most likely to find a reason
    // to come back to you about it later.
    const credibility = Math.max(0.2, Math.min(0.97, 1.0 - 0.55 * enthusiasm + (rng(s, "sales") - 0.5) * 0.3));
    bids.push({
      name, firmId: firm.id, price, credibility, max: Math.round(own / 1000) * 1000,
      note: credibility > 0.75 ? "Cash to close, no financing condition."
        : credibility > 0.5 ? "Financed, but the lender is known."
        : "Aggressive number. Read the covenant before you count on it.",
    });
  }
  bids.sort((a, b) => b.price - a.price);
  if (early) {
    // the list grows as the bids come in; the date still stands
    if (!bids.length) return;
    sale.bids = rankBids([...(sale.bids ?? []), ...bids]);
    raiseAlert(s, {
      kind: "sale", tone: "good",
      title: `${bids.length === 1 ? `${bids[0].name} has bid` : `${bids.length} early bids`} at ${rec.address}`,
      body: `${money(bids[0].price)}${bids.length > 1 ? ` best of ${bids.length}` : ""}, before the offer date of ${monthLabel(sale.callM ?? s.month)}. `
        + `Take it now, counter, or wait for the rest of the field.`,
      detail: `${money(bids[0].price)}`,
    });
    return;
  }
  const merged = rankBids([...(sale.bids ?? []), ...bids]);
  sale.bids = merged;
  delete sale.callM;
  if (!merged.length) {
    s.news.unshift({
      q: s.month, kind: "warn",
      text: `No bids · ${rec.address}. Offer date passed without a bid; consider the price or the building.`,
    });
    return;
  }
  const top = merged[0].price;
  // A BID LIST IS A DECISION WITH A FUSE. It used to arrive as news only —
  // attention, the Deals badge and the interrupt modal all keyed off quiet
  // `sale.offer`, so a marketed campaign could land three names, sit unread
  // on the property card, and wipe the listing at month 14 with the player
  // still thinking nothing had happened.
  raiseAlert(s, {
    kind: "sale", tone: "good",
    title: `${merged.length} bid${merged.length === 1 ? "" : "s"} in at ${rec.address}`,
    body: `Best is ${money(top)} from ${merged[0].name}`
      + (merged.length > 1 ? `, against ${money(merged[1].price)} second` : "")
      + `. ${top >= sale.ask ? "Over the whisper." : `${Math.round((1 - top / Math.max(1, sale.ask)) * 100)}% under the whisper.`} `
      + `The list is on Deals and on the property — it will not wait forever.`,
    detail: `${money(top)}`,
  });
}

/**
 * THE LIST IS ALWAYS BEST-FIRST. Every "take the best bid" control in the game
 * (the building file's footer, the pipeline, the inbox, the bids-are-in card,
 * the Deals desk) takes index 0, so anything that moves a price or drops a
 * bidder re-ranks: live bids first, highest price first. counterBid used not
 * to, and a bidder who came up past the field on a private call sat second
 * while "Take best" signed the old leader at their first number.
 */
export function rankBids(bids: Bid[]): Bid[] {
  // at one price, the bidder who would have gone further leads (best and final's cover)
  return bids.sort((a, b) => (a.dropped ? 1 : 0) - (b.dropped ? 1 : 0) || b.price - a.price || (b.max ?? 0) - (a.max ?? 0));
}

/**
 * BEST AND FINAL.
 *
 * Go back to the top of the list and tell them there is another number they
 * have to beat. Most of them sharpen. Some of them, correctly, tell you they
 * were at their best the first time and walk — and if the one who walks was
 * your top bid, you have just talked yourself down the list. One round only,
 * because a second is how a seller becomes a story.
 */
export function bestAndFinal(s: GameState, parcels: ParcelTable, bbl: string): { s: GameState; err?: string; msg?: string } {
  const h = s.holdings[bbl];
  const sale = h?.sale;
  if (!sale?.bids?.length) return { s, err: "No bids to go back to." };
  if ((sale.round ?? 0) > 0) return { s, err: "You already called for best and final once." };
  const next = clone(s);
  const ns = next.holdings[bbl].sale!;
  const rec = resolveRec(parcels, next, bbl);
  let walked = 0, lifted = 0;
  // WHO WALKS IS EACH BIDDER'S OWN NUMBER (2026-11-10). This was a coin —
  // rng < 0.30·(1 − credibility) + 0.18·cycleDown. Now each firm re-runs its
  // underwriting on today's market (walkAwayToday): one that could no longer
  // close at its own bid walks; one already at its walk-away was at its best
  // the first time and STANDS on that number (2026-11-28: it used to walk,
  // which no bidder whose numbers still close does, and which on the town's
  // tape would have dropped the leader of a third of the contested rooms —
  // negotiation.ts deadlineRound); the rest sharpen, never past the walk-away.
  // A bid with no walk-away on record (an older save) stands where it is.
  //
  // HOW FAR A FINALIST SHARPENS IS WHAT THE COMPETITION FORCES (owner,
  // 2026-11-27: no draw on HOW MUCH). It was a draw, 0.5-3.5% x its
  // credibility, never past the walk-away. Told there is a number to beat,
  // the finalists are playing each other: each goes as far as it must to
  // stay ahead and no further, and none past its walk-away. So a finalist
  // the room outbids goes to its walk-away and loses; the one with the
  // highest walk-away goes to the most any other bidder in the room would
  // pay (a finalist's walk-away, a standing bid's price) — the second-best
  // number, as on the tape and in a quiet offer's cover (quietOffer), never
  // under its own sealed bid. A lone bidder told "best and final" has nobody
  // to beat and stands. (Each finalist putting in its full walk-away, with
  // or without a rival, handed a seller with one bid the buyer's whole
  // surplus — up to the 10% Vickrey shade — on a bluff.) The old draw, kept
  // once per finalist so the stream did not re-roll, is gone (step 5 PR9):
  // a selling player's econ stream moves from here on, as PR5's did.
  //
  // ONE LAW (2026-11-28): the round is negotiation.ts deadlineRound (it was
  // propmarket.ts finalRound; the town's tape left it for the alternating
  // protocol in step 5 PR12b, and the player's own sale keeps it, moved
  // unchanged). The seller goes back to its top three [K: the player's call,
  // flagged]; a bid outside them is cover at its price and is not lifted.
  const entries = (ns.bids ?? []).filter((b) => !b.dropped).map((b) => {
    const today = walkAwayToday(next, parcels, bbl, b.firmId, b.price);
    const known = today ? (today.canClose ? today.walk : 0) : b.max;
    return { b, price: b.price, walk: known ?? b.price, known: known !== undefined, dropped: false as boolean, finalist: false as boolean };
  });
  for (const e of deadlineRound(entries, 3)) {
    if (!e.finalist) continue;
    if (e.dropped) { e.b.dropped = true; walked++; continue; }
    if (e.price > e.b.price) lifted++;
    e.b.price = e.price;
    if (e.known) e.b.max = e.walk;
  }
  ns.round = 1;
  ns.bids = rankBids(ns.bids ?? []);
  const best = ns.bids.find((b) => !b.dropped);
  next.news.unshift({
    q: next.month, kind: best ? "deal" : "warn",
    text: `Best and final · ${rec?.address ?? bbl}: ${lifted} raised, ${walked} walked. `
      + (best ? `High bid ${money(best.price)} from ${best.name}.`
        : `All bidders withdrew.`),
  });
  return { s: next, msg: best ? "Bids refreshed." : "They all walked." };
}

/**
 * TAKE A BID — and find out whether they meant it.
 *
 * A number on a bid list is not a closing. The weaker the covenant behind it,
 * the likelier the buyer comes back after they have been through the building
 * with a reason the price should be lower. A retrade is not a refusal; it is a
 * new offer at a worse number, and you already have the machinery to accept it,
 * counter it, or tell them to go away.
 */
export function acceptBid(
  s: GameState, parcels: ParcelTable, bbl: string, index: number, name?: string,
): { s: GameState; err?: string; msg?: string } {
  const h = s.holdings[bbl];
  const sale = h?.sale;
  // A screen that names the bidder it is showing gets that bidder, even if the
  // list re-ranked between the render and the click.
  if (name !== undefined && sale?.bids?.[index]?.name !== name) {
    const at = sale?.bids?.findIndex((b) => b.name === name) ?? -1;
    if (at < 0) return { s, err: "That bid is not on the table." };
    index = at;
  }
  const bid = sale?.bids?.[index];
  if (!bid || bid.dropped) return { s, err: "That bid is not on the table." };
  const next = clone(s);
  const ns = next.holdings[bbl].sale!;
  const b = ns.bids![index];
  const rec = resolveRec(parcels, next, bbl);
  // A RETRADE IS THE BUYER'S OWN RE-UNDERWRITING (2026-11-10). This was a
  // coin — rng < 0.42·(1 − credibility) — at a 2-8% cut drawn from the air,
  // with a reason picked from a list. Now the firm runs its numbers again on
  // today's market (walkAwayToday). If it could no longer close at its bid
  // (the closing's own test) or would not buy at any price, it withdraws.
  // If its walk-away has fallen under the bid, it comes back at the
  // walk-away, and the reason is what moved: its purse (the lender sized the
  // loan down) or its value (the committee — or, on a number it already
  // agreed with you, the rent roll read against today's market). A bid that
  // cannot be re-run (a leased fee) is signed as bid.
  const now = walkAwayToday(next, parcels, bbl, b.firmId, b.price);
  if (now && (!now.canClose || now.walk <= 0)) {
    b.dropped = true;
    b.note = "Withdrew: its numbers no longer work.";
    rankBids(ns.bids!);
    next.news.unshift({
      q: next.month, kind: "warn",
      text: `${b.name} withdrew from ${rec?.address ?? bbl} before signing: on today's numbers it would not buy it, or could not fund it.`,
    });
    return { s: next, msg: `${b.name} withdrew.` };
  }
  if (now && now.walk < b.price) {
    const price = now.walk;
    const reason = now.purse ? "their lender resized the loan"
      : b.countered ? "they read the rent roll against today's market and did not like the rollover"
      : "their committee would not approve the number";
    // The retraded number IS its walk-away: a counter past it is read against it.
    ns.offer = { price, expiresM: next.month + 2, from: b.name, firmId: b.firmId, retrade: reason, max: price };
    delete ns.bids;
    next.news.unshift({
      q: next.month, kind: "warn",
      text: `${b.name} has retraded ${rec?.address ?? bbl} — ${reason}. `
        + `Now ${money(price)}, down from ${money(b.price)}. Accept, counter or decline.`,
    });
    return { s: next, msg: "They retraded you." };
  }
  const closeM = next.month + CONTRACT_CLOSE_M;
  ns.offer = { price: b.price, expiresM: closeM, from: b.name, firmId: b.firmId, contract: true };
  delete ns.bids;
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Under contract · ${rec?.address ?? bbl} · ${b.name} · ${money(b.price)}. Closes ${monthLabel(closeM)}; close early or start a 1031 if you want.`,
  });
  return { s: next, msg: `Under contract with ${b.name} at ${money(b.price)} — it closes ${monthLabel(closeM)} on its own.` };
}

/**
 * WHO WANTS IT, AND WHAT THAT IS WORTH.
 *
 * An unsolicited approach is not a random number — it is a specific firm with
 * a specific reason, and the reason is the price. A neighbour assembling a
 * site will pay well over the mark because the lot is worth more to them than
 * it is to the market; a fund adding to a position pays a modest premium for
 * not having to compete for it; an opportunist who noticed your building is
 * half empty is not paying a premium at all.
 *
 * This is the same assemblage logic that has been making YOUR approaches
 * dearer since the first one, pointed back at you — which is exactly how it
 * works from the other side of the table.
 */
/**
 * WHO IS ASSEMBLING AROUND THIS DEED — every firm that holds a lot touching
 * it and whose plan library can build on the merged site: an assembler
 * ("assemble": a merchant builder, a developer that holds) or any firm that
 * redevelops (a listed REIT, an opportunity fund, a family office: the same
 * scheme on a bigger lot; firmMind.ts CAPITAL) [D]. Each prices completing
 * the block on its own plans (assemblageGain), and the one to whom it is
 * worth most is the caller, with what it is worth to it. It was only a
 * firm with the "assemble" mandate holding two or more of the neighbours,
 * the one holding the most: in the red team's runs (the holdout bot, 2026-
 * 12-04) no firm ever rang about a holdout lot. Null when completing the
 * block is worth nothing to any of them.
 */
export function holdoutAssembler(
  s: GameState, parcels: ParcelTable, adjacency: Adjacency | null, rec: ParcelRecord, bbl: string, skip: readonly string[] = [],
): { r: Rival; n: number; gain: number } | null {
  const nbrs = new Set(adjacency?.[bbl] ?? []);
  if (!nbrs.size) return null;
  let best: { r: Rival; n: number; gain: number } | null = null;
  for (const r of livingRivals(s)) {
    if (r.stressMs || skip.includes(r.id)) continue;
    const plans = mindOf(s, r).box.plans;
    if (!plans.includes("assemble") && !plans.includes("redevelop")) continue;
    let n = 0;
    for (const b of r.bbls) if (nbrs.has(b)) n++;
    if (n < 1) continue;
    const gain = assemblageGain(s, parcels, adjacency, r, rec);
    if (!(gain > 0)) continue;
    if (!best || gain > best.gain || (gain === best.gain && r.id < best.r.id)) best = { r, n, gain };
  }
  return best;
}

/**
 * WHAT COMPLETING THE BLOCK IS WORTH TO THE ASSEMBLER (step 10.19b): its own
 * number on the whole block with the holdout in it — the lots merged and
 * cleared, priced on its own plans (plans.ts firmLimit), less the demolition
 * of every building on it — less its own number on each lot it already
 * holds there, as their owner (keep value) [D]. The assemblage gain is the
 * most it can pay for the last lot and still be no worse off; it replaced
 * 1.15 + 0.5 x (1 - Discipline) of appraisal [none sourced].
 */
export function assemblageGain(s: GameState, parcels: ParcelTable, adjacency: Adjacency | null, r: Rival, rec: ParcelRecord): number {
  const nbrs = new Set(adjacency?.[rec.bbl] ?? []);
  let lot = rec.lotArea, demo = rec.bldgArea > 0 ? demolitionCost(rec, s) : 0, held = 0;
  for (const b of r.bbls) {
    if (!nbrs.has(b)) continue;
    const p = resolveRec(parcels, s, b);
    if (!p) continue;
    lot += p.lotArea;
    if (p.bldgArea > 0) demo += demolitionCost(p, s);
    held += firmLimit(s, parcels, r, p, null, { owner: true, heldM: deedHeldM(s, r, b), endM: deedEndM(s, r, b) })?.max ?? 0;
  }
  const block = { ...rec, class: "land", bldgArea: 0, lotArea: lot } as ParcelRecord;
  const whole = firmLimit(s, parcels, r, block, null)?.max ?? 0;
  return whole - demo - held;
}

export function unsolicitedBidder(
  s: GameState, parcels: ParcelTable, adjacency: Adjacency | null, rec: ParcelRecord, h: Holding, value: number,
): { firm: Rival; name: string; why: string; mult?: number } | null {
  // Only a firm on the street that could close at the mark picks up the
  // phone. With none, nobody rings — there is no out-of-town caller.
  const firms = rivalsWhoCanClose(s, parcels, rec, value);
  // Does anybody own the lots around this one?
  const nbrs = new Set(adjacency?.[rec.bbl] ?? []);
  const neighbour = nbrs.size ? firms.find((r) => r.bbls.filter((b) => nbrs.has(b)).length >= 2) : undefined;
  if (neighbour && rec.class === "land") {
    return {
      firm: neighbour, name: neighbour.name,
      why: `They own ${neighbour.bbls.filter((b) => nbrs.has(b)).length} adjacent lots and are assembling a site.`,
      mult: rrange(s, 1.22, 1.55, "sales"),
    };
  }
  if (neighbour) {
    return {
      firm: neighbour, name: neighbour.name,
      why: `They own the adjacent lots; assemblage premium.`,
      mult: rrange(s, 1.12, 1.34, "sales"),
    };
  }
  // Everyone below prices the call on its own book (step 5 PR9): the
  // posted-price opening against its read of your floor (tickSales). Only an
  // assembler's number above is still a premium on the appraisal — the value
  // of a finished site is not in any plan yet (step 7, building).
  //
  // Somebody accumulating this asset class, who would rather not bid against
  // the whole city for the next one.
  const collector = firms
    .map((r) => ({
      r, n: r.bbls.filter((b) => (resolveRec(parcels, s, b)?.class ?? "") === rec.class).length,
    }))
    .filter((x) => x.n >= 3)
    .sort((a, b) => b.n - a.n)[0];
  // THE COLLECTOR RINGS WHEN ITS OWN NUMBER CLEARS THE MARK (2026-11-10).
  // This was a coin (rng < 0.7). Now the firm underwrites the building as the
  // rival desks do when they ring an owner (rivals.ts firmMaxPrice): a firm
  // that would pay the appraisal or more makes the call; one that would not
  // leaves it to the opportunist below.
  if (collector && asOutsider(() => firmMaxPrice(s, collector.r, rec, parcels)) >= value) {
    return { firm: collector.r, name: collector.r.name, why: `They own ${collector.n} similar buildings.` };
  }
  // The opportunist. Reads the rent roll, notices the vacancy, and prices it.
  const occ = rec.bldgArea > 0
    ? Math.min(1, h.tenants.reduce((a, t) => a + t.sf, 0) / rec.bldgArea + (h.occ ?? 0) * 0.5) : 1;
  if (!firms.length) return null;
  const firm = firms[Math.floor(rng(s, "sales") * firms.length)];
  const who = firm.name;
  return occ < 0.7
    ? { firm, name: who, why: "Priced on the vacancy." }
    : { firm, name: who, why: "Strategic buyer." };
}

export function delist(s: GameState, bbl: string): GameState {
  const next = clone(s);
  const h = next.holdings[bbl];
  if (h?.sale) {
    // A pulled campaign is remembered. The market saw the book.
    if (h.sale.mode === "marketed") h.lastCampaignM = next.month;
    delete h.sale;
  }
  return next;
}

// What a sale nets and owes. Friction first — sell-side brokerage, transfer
// tax, legal and title all come off the top before anyone computes a gain.
export function saleTaxQuote(h: Holding, price: number, s?: GameState): { net: number; gain: number; tax: number; recapture: number; appreciation: number } {
  // A run process costs a point more in fees than a sign on the door, and that
  // point is the price of finding out what the market would actually pay.
  const net = Math.round(price * (1 - saleFeeRate(h, s) - transferTaxRate(s) - SALE_FRICTION));
  const depr = h.deprTaken ?? 0;
  const adjBasis = h.costBasis - depr;
  const gain = net - adjBasis;
  // Depreciation is a loan from the government, not a gift. On the way out,
  // every dollar of it comes back at 25% before a cent of the real
  // appreciation is taxed at the long-term rate. A player who levers hard and
  // depreciates fast has been borrowing against this the whole time.
  //
  // `deprTaken` is what January actually allowed on this deed, on the improve-
  // ment share the assessment ratio gave it — so the shelter and the bill it
  // creates are two readings of one allocation, not two allocations.
  const recapture = Math.max(0, Math.min(depr, gain));
  const appreciation = Math.max(0, gain - recapture);
  const tax = Math.round(recapture * RECAPTURE_RATE + appreciation * CAP_GAINS_RATE);
  return { net, gain, tax, recapture, appreciation };
}

/**
 * THE SPONSOR'S TAX ON A SALE — what leaves the sponsor's own account at the
 * closing. A JV deed: each side is taxed on its own share (the basis is
 * already the owner's alone). A live fund's deed: the vehicle is a
 * partnership and pays no entity tax; its gain passes through, and the
 * sponsor owes only its co-invest share of it (gpCapitalShare). The LPs'
 * shares are taxed on the LPs' returns, off this book.
 */
/**
 * THE GAIN ON A JV DEED IS THE OWNER'S SHARE OF THE PRICE OVER THE OWNER'S
 * BASIS. Selling a stake cuts `costBasis` to the owner's share (jv.ts), so the
 * full price over it overstated the gain shown, the 1031 roll and the kicker.
 * `owner` is what the owner is taxed on and rolls; `property` is the whole
 * building's gain, which is what a participating lender takes its cut of.
 */
export function saleGains(s: GameState, h: Holding, price: number): { owner: number; property: number } {
  const ps = partnerShare(s, h);
  if (!(ps > 0)) { const g = saleTaxQuote(h, price, s).gain; return { owner: g, property: g }; }
  const owner = saleTaxQuote(h, Math.round(price * (1 - ps)), s).gain;
  return { owner, property: Math.round(owner / Math.max(1e-6, 1 - ps)) };
}

export function sponsorsSaleTax(s: GameState, h: Holding, price: number): number {
  const ps = partnerShare(s, h);
  const tax = ps > 0 ? saleTaxQuote(h, Math.round(price * (1 - ps)), s).tax : saleTaxQuote(h, price, s).tax;
  // A fund deed, a deed the fund co-owns or a syndicate passes the gain
  // through: the sponsor pays tax on its own share (vehicles.ts taxShare).
  const vk = vehicleOf(s, h)?.kind;
  if (vk === "fund" || vk === "co" || s.syndications?.[h.bbl]) return Math.round(tax * taxShare(s, h));
  return tax;
}

/**
 * WHAT REACHES THE SELLER — one helper for the offer modal and the close.
 *
 * The modal used to show `saleTaxQuote.net − loan − tax` and omit the
 * participating kicker, prepayment break fee, and facility release. Accepting
 * then took those off at the table, so "Net to you" lied by up to the release
 * premium on a crossed deed.
 */
/**
 * A SHORT SALE: THE LENDER TAKES LESS THAN IT IS OWED, IF THAT BEATS FORECLOSING.
 *
 * A borrower in default still owns the building until the sale on the steps,
 * and can sell it — and when the price will not clear the loan, the lender
 * decides whether to release its lien for what the sale brings. It agrees when
 * the sale nets it at least what foreclosing would: the as-is value an auction
 * reads (the docket's own number, `ownedHoldingValue`), sold through the same
 * costs, less the legal of filing (notes.ts FILE_COST) and the coupon it goes
 * without until the July sale. On recourse paper it does not need to — it
 * keeps its claim on the borrower for the rest — and a second lender (mezz)
 * would have to agree too, which nothing here models, so both are excluded.
 * Returns the principal the lender forgives (0 when it does not agree).
 */
export function shortSaleRelief(s: GameState, parcels: ParcelTable, h: Holding, shortBy: number): number {
  if (!(shortBy > 0) || !h.loan || h.loan.recourse || (h.mezz?.balance ?? 0) > 0) return 0;
  if (!s.workouts?.[h.bbl]) return 0;                       // only paper already in default
  const bal = h.loan.balance;
  const asIs = ownedHoldingValue(s, parcels, h);
  const { net: auctionNet } = saleTaxQuote(h, asIs, s);
  const monthsToSale = Math.max(1, nextJulyAfter(s.month, 1) - s.month);
  const recovery = auctionNet - bal * FILE_COST - bal * (h.loan.ratePct / 100) * monthsToSale / 12;
  const toLender = bal - shortBy;                            // what the sale pays it
  return toLender >= recovery ? shortBy : 0;
}

export function saleProceedsToSeller(
  s: GameState, parcels: ParcelTable, h: Holding, price: number,
): {
  net: number; gain: number; tax: number; kick: number; breakFee: number;
  release: number; loanPayoff: number; toSeller: number; partner: number;
  /** A syndicate's investors' share of `toSeller`, paid from it at the month's settlement. */
  investors: number;
  /** Principal the lender releases in a short sale (shortSaleRelief), 0 otherwise. */
  forgiven: number;
} {
  const { net } = saleTaxQuote(h, price, s);
  const { owner: gain, property: propGain } = saleGains(s, h, price);
  const tax = sponsorsSaleTax(s, h, price);
  // The lender's kicker is a share of the BUILDING's gain, partner's half included.
  const kick = h.loan?.kicker && propGain > 0 ? Math.round(propGain * h.loan.kicker) : 0;
  const stack = stackPayoff(h, s.month, s.econ);
  const breakFee = stack.penalty;
  const release = releaseCost(s, parcels, h.bbl);
  let loanPayoff = stack.balance;
  let toOwners = net - loanPayoff - kick - breakFee - release;
  // a short sale the lender agrees to: it takes what the sale nets, and the rest is released
  const forgiven = toOwners < 0 ? shortSaleRelief(s, parcels, h, -toOwners) : 0;
  if (forgiven > 0) { loanPayoff -= forgiven; toOwners = 0; }
  // What reaches the owners' side: the sponsor, or its vehicle (routed below).
  const rp = routeProceeds(s, h, toOwners);
  const toSeller = rp.toSponsor + rp.toVehicle;
  const deal = s.syndications?.[h.bbl];
  const investors = deal ? investorsTakeOfExit(deal, toOwners, s.month) : 0;
  return { net, gain, tax, kick, breakFee, release, loanPayoff, toSeller, partner: toOwners - toSeller, investors, forgiven };
}

/** Cash that lands in the sponsor's own account if `price` closes today —
 *  the offer modal's "net to you", shared with the sale desks. */
/**
 * DOES THIS SALE CLOSE INTO A 1031? Every one with tax to defer does, unless
 * the deed's vehicle has a say in its gain (vehicles.ts consentFor): the one
 * rule acceptSaleOffer runs and the buttons quote.
 */
export function saleClosesIntoExchange(s: GameState, h: Holding, tax: number): boolean {
  return tax > 0 && !consentFor(s, h, "exchange");
}

/** The sentence every sale screen prints about the 1031 a sale at `price` would open, or null when it opens none. */
export function saleExchangeNote(s: GameState, parcels: ParcelTable, h: Holding, price: number): string | null {
  const L = saleExchangeLadder(s, parcels, h, price);
  if (!L) return null;
  const by = monthLabel(s.month + EXCHANGE_WINDOW_M);
  // SAY THE RULE PLAINLY (owner, 2026-12-14: "if you sell for $10MM and have
  // $1MM deferred, if you buy a $1MM property you don't pay that tax?"). The
  // replacement has to match the sale price, not the tax, and a smaller one
  // is not a proportionate cut: the shortfall is taxed first (§1031(b)).
  const floor = L.minPrice - L.gain;
  return `1031, automatic: the ${money(L.tax)} of tax is deferred only if you buy ${money(L.minPrice)} of property by ${by} `
    + `— the sale price, not the tax; a loan on the new building counts. Buy less and the shortfall is taxed first: `
    + (floor > 0
      ? `under ${money(floor)} defers nothing, and each $1M bought above that defers ${money(L.tax / L.gain * 1e6)}.`
      : `every $1 bought defers its share.`);
}

/**
 * WHAT A REPLACEMENT OF EACH SIZE DEFERS, for the sale screen's table: the
 * tax still due if the window closed after buying `buy` of property. The same
 * rule applyExchangeReplacement and exchangeTaxAtRisk run — recognised gain is
 * min(gain, price − replacement) (IRC §1031(b)), taxed at the sale's own
 * blended rate — so the table is the bill, not an estimate of it.
 */
export function saleExchangeLadder(s: GameState, parcels: ParcelTable, h: Holding, price: number): {
  minPrice: number; gain: number; tax: number; byM: number;
  rows: { buy: number; due: number; deferred: number }[];
} | null {
  const tax = saleProceedsToSeller(s, parcels, h, price).tax;
  if (!saleClosesIntoExchange(s, h, tax)) return null;
  const P = exchangeMinPrice(s, h, price), G = Math.max(0, saleGains(s, h, price).owner);
  if (!(G > 0) || !(P > 0)) return null;
  const due = (Q: number) => Math.round(tax * Math.min(G, Math.max(0, P - Q)) / G);
  const floor = Math.max(0, P - G);
  const buys = [...new Set([0, floor, Math.round(floor + (P - floor) / 2), P].map((x) => Math.round(x)))].sort((a, b) => a - b);
  return {
    minPrice: P, gain: G, tax, byM: s.month + EXCHANGE_WINDOW_M,
    rows: buys.map((buy) => ({ buy, due: due(buy), deferred: tax - due(buy) })),
  };
}

export function sellerCashAtClose(s: GameState, parcels: ParcelTable, h: Holding, price: number): number {
  const p = saleProceedsToSeller(s, parcels, h, price);
  const onFund = !!(h.fundOwned && s.fund && !s.fund.settled);
  // A co-owned deed's proceeds land whole and the vehicle's share settles out
  // of the account as the sale is booked: the sponsor keeps its own share.
  const co = coShareOn(s, h);
  const mine = co > 0 ? p.toSeller - Math.round(p.toSeller * co) : p.toSeller;
  // The tax is withheld at the close unless the sale rolls into a 1031
  // (saleClosesIntoExchange): then it is due when the window closes, on
  // whatever the replacement bought does not cover.
  return (onFund ? 0 : mine) - p.investors - (saleClosesIntoExchange(s, h, p.tax) ? 0 : p.tax);
}

/** The street firm behind an offer: by id, or by name on an older save. */
export function streetBuyerOf(s: GameState, offer: { from?: string; firmId?: string }): Rival | undefined {
  const r = offer.firmId
    ? (s.rivals ?? []).find((x) => x.id === offer.firmId)
    : offer.from ? livingRivals(s).find((x) => x.name === offer.from) : undefined;
  return r && r.failedM === undefined ? r : undefined;
}

export function acceptSaleOffer(s: GameState, parcels: ParcelTable, bbl: string): { s: GameState; err?: string } {
  const h = s.holdings[bbl];
  const offer = h?.sale?.offer;
  if (!h || !offer) return { s, err: "No live offer." };
  if (s.month > offer.expiresM) return { s, err: "That offer lapsed." };
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) return { s, err: "Unknown parcel." };
  const gain = saleGains(s, h, offer.price).owner;
  const tax = sponsorsSaleTax(s, h, offer.price);
  // EVERY TAXABLE SALE THE SPONSOR CAN EXCHANGE CLOSES INTO A 1031 (openExchange).
  // The vehicle's gain is the vehicle's: rolling it into the sponsor's own
  // exchange would move the fund's tax bill onto the GP's next purchase, so
  // a deed the vehicle has a say in pays its tax at the close as before.
  const exchange = saleClosesIntoExchange(s, h, tax);
  // THE BUYER IS A FIRM ON THE STREET, AND IT HAS TO BE ABLE TO PAY TODAY.
  // A deal that cannot close does not close: a buyer who has failed, fallen
  // into trouble, or spent the money since it bid walks away from the table
  // rather than leaving the deed to an anonymous stranger. A package close
  // (offer.pkg) books its buyer once for the whole book — see portfoliosale.
  const buyer = offer.pkg ? undefined : streetBuyerOf(s, offer);
  if (!offer.pkg) {
    if (!buyer) return { s, err: `${offer.from ?? "That buyer"} is not on the street any more — there is nobody to close with.` };
    if (dealRoom(s, buyer, bbl) <= 0) {
      return { s, err: `${buyer.name}'s acquisitions team has taken on as many deals as it can work right now; it cannot close yours.` };
    }
    if (!rivalCanClose(s, parcels, buyer, rec, offer.price, false, !!offer.contract)) {
      return { s, err: `${buyer.name} cannot fund the close at ${money(offer.price)} any more.` };
    }
  }
  const next = clone(s);
  // Participating paper takes its cut here, and only here. That is the whole
  // trade: you borrowed at a third of a point over the index for years, and
  // the lender collects on the way out.
  // Same stack maths as saleProceedsToSeller — mezz comes off the table too.
  const px = saleProceedsToSeller(next, parcels, h, offer.price);
  const kick = px.kick;
  const breakFee = px.breakFee;
  const release = px.release;
  const toSeller = px.toSeller;
  // A SHORT SALE: the lender released the rest of its loan (shortSaleRelief) and books the loss.
  if (px.forgiven > 0 && h.loan) {
    chargeLenderLoss(next, loanLender(h.loan), px.forgiven, { borrower: "You", id: "player", bbl, cls: "income", how: "short sale" });
    // a sale the desk took a loss on is a default on the record (step 9.08b)
    const nl = next.holdings[bbl]?.loan;
    if (nl) next.creditRec = noteResolved(next, next.creditRec, nl, h.loan.balance, px.forgiven);
    next.news.unshift({
      q: next.month, kind: "warn",
      text: `Short sale · ${rec.address} · ${loanLender(h.loan)} took ${money(offer.price)} and released the remaining `
        + `${money(px.forgiven)} of its loan rather than foreclose. Nothing to you; nothing owed.`,
    });
  }
  // Vehicle deed: the proceeds sit on fund.cash so the promote has a
  // counterparty. The vehicle pays no tax on them — the sponsor's share of
  // the gain is taxed on the sponsor, below.
  // A sale that nets below its payoffs is a cheque the vehicle writes at the
  // table: its cash, a call, then a GP advance (vehiclePay) — never an overdraft.
  const intoFund = purseOf(next, h) === "fund";
  if (intoFund && next.fund) {
    if (toSeller >= 0) moveFundCash(next.fund, toSeller, "sale");
    else vehiclePay(next, -toSeller, "sale");
  } else next.cash += toSeller;
  // test/money-audit.mjs: the price the buyer pays is the price you are paid
  // (the player's own cash is conserve's; this leg is only for the netting)
  mleg(next, "player", "cash", offer.price, "sale", offer.firmId ? `rival:${offer.firmId}` : "x:buyer");
  // THE FEE COMES OUT OF THE PROCEEDS ONCE, NOT TWICE.
  //
  // The kicker and the break fee are already deducted from `toSeller` — they
  // are settled at the closing table out of the sale price — and they were
  // ALSO booked as debt service. So the ledger deducted them a second time and
  // the conservation identity showed money APPEARING by exactly their amount.
  // Measured at $0.027M on a sale whose news line read "$0.03M to break the
  // loan early", which is the same number twice.
  //
  // Booking the proceeds GROSS of the fee and the fee as the expense it is
  // balances the identity and is the better statement besides: a player who
  // paid a prepayment penalty should see a prepayment penalty, not a smaller
  // sale. The loan PRINCIPAL stays out of both — repaying a balance is a
  // balance-sheet movement, not income and not expense.
  //
  // This survived because conserve's bot never sold anything. It sells now.
  logBooks(next, "sold", toSeller + kick + breakFee, bbl, intoFund);
  if (kick + breakFee > 0) logBooks(next, "debtSvc", kick + breakFee, bbl, intoFund);
  // The release is a repayment of principal, not an expense — it comes out of
  // the proceeds and goes against the balance, so `sold` is struck net of it
  // for the same reason it is struck net of the mortgage payoff.
  if (release > 0 && next.facility) {
    next.facility.balance = Math.max(0, next.facility.balance - release);
    next.facility.bbls = next.facility.bbls.filter((b: string) => b !== bbl);
    next.news.unshift({
      q: next.month, kind: "info",
      text: `Facility release · ${rec.address} · ${money(release)} `
        + `(allocated share + ${Math.round((RELEASE_PREMIUM - 1) * 100)}%). Balance $${(next.facility.balance / 1e6).toFixed(1)}M.`,
    });
    if (next.facility.balance <= 0) delete next.facility;
  }
  if (exchange) {
    // What the owner relinquished is its own share of the deed: the gain
    // rolled is the owner's (saleGains().owner), and so is the price the
    // replacement has to match. A JV partner's share is not the sponsor's to
    // exchange.
    openExchange(next, { deferredTax: tax, rolledGain: gain, minPrice: exchangeMinPrice(s, h, offer.price), what: rec.address }, [bbl]);
  } else if (tax > 0) {
    // The sponsor's own tax — on a fund deed, its co-invest share of the
    // vehicle's gain, from its own account (sponsorsSaleTax).
    next.cash -= tax;
    next.taxesPaid = (next.taxesPaid ?? 0) + tax;
    logBooks(next, "taxes", tax);
  }
  next.exits = next.exits ?? [];
  {
    const ex: Exit = { bbl, address: rec.address, boughtM: h.boughtM, soldM: next.month, price: offer.price, basis: h.costBasis, gain };
    settleDeedPayablesAtExit(next, parcels, bbl, h);   // the brokers, at the closing, out of the proceeds
    closeDeedLedger(next, ex);
    next.exits.push(ex);
  }
  if (next.exits.length > 200) next.exits.shift();
  // AN ASSEMBLED SITE SELLS AS ONE SITE. The child deeds go with it — their
  // land, their basis and their value were folded into this one the day it was
  // assembled, and the buyer is paying for all of it. The lots stay folded
  // into the site the buyer takes (a building, if one stands, stands across
  // them); a lot a firm had already absorbed has no deed of yours to move.
  for (const [child, parent] of Object.entries(next.merged ?? {})) {
    if (parent !== bbl || !next.holdings[child]) continue;
    // ...AND THEIR TENANTS' DEPOSITS GO WITH THEM. This deleted the child deed
    // and left the deposits behind as a liability that simply stopped existing:
    // money the player was holding for somebody else, released with no entry
    // and no cash moving. `pnpm conserve` caught it as a positive residual —
    // "money APPEARED" — on 7 of 3,267 reconciled months, $5K-$49K each, which
    // is exactly the size of a small building's roll. The parent's deposits
    // were handed over correctly a few lines below; the children's were not.
    moveDeposit(next, next.holdings[child], -depositsOn(next.holdings[child]));
    delete next.holdings[child];
    if (next.workouts?.[child]) delete next.workouts[child];
  }
  // The leased fee leaves with the deed, HERE, not on the next tick. The
  // invariant sweep reads the state the moment the sale returns — the lease
  // must not still be keyed as yours for even one call. It continues off-book
  // as the buyer's encumbrance (see transferGroundLeaseOffBook).
  if (next.groundLeases?.[bbl]) transferGroundLeaseOffBook(next, bbl);
  // The security deposits go with the deed — they were the tenants' money and
  // they are the buyer's obligation now.
  {
    moveDeposit(next, next.holdings[bbl], -depositsOn(next.holdings[bbl]));
  }
  // Somebody owns it now, and they will hold it for years — the tape does
  // not get it back next quarter.
  next.lastTradeM = next.lastTradeM ?? {};
  next.lastTradeM[bbl] = next.month;
  leaveDeedCond(next, bbl);
  delete next.holdings[bbl];
  // WHOEVER BOUGHT IT OWNS IT. The deed left the player's book and landed
  // nowhere: `holderOf` hashes an unowned parcel to a registered holder, and
  // the hash is the parcel's, so the desk showed the building back with the
  // firm the player had bought it FROM — "Owned by Abernathy Construction",
  // a month after selling it to a family office. A named firm's bid now
  // puts the deed in that firm's book, on that firm's balance sheet (the
  // same close it does off the tape); an anonymous buyer re-draws the holder
  // with a salt, so the register's memory of the deed starts over with a
  // different name. A package sale books its own buyer — see portfoliosale.
  let took: ReturnType<typeof rivalBuys> = null;
  if (buyer) {
    const named = (next.rivals ?? []).find((r) => r.id === buyer.id);
    took = named ? rivalBuys(next, parcels, rec, offer.price, named, firmShort(next), undefined, "player", true) : null;
    // rivalCanClose passed on this same state; a refusal here is a bug.
    if (!took) return { s, err: `${buyer.name} could not close.` };
  }
  // The comp: `rivalBuys` files its own when a firm takes the deed.
  if (!took) recordComp(next, parcels, rec, offer.price, offer.from ?? "a buyer", firmShort(next), undefined, h.condition);
  // ...and an anonymous buyer is the register's new holder, who pays this
  // price at the next read (streetLoans.ts noteRegisterBuy)
  if (!took) noteRegisterBuy(next, bbl, offer.price, "player");
  // A SALE OUT OF DEFAULT CLOSES THE FILE. It is the best outcome available in
  // a workout — the lender is repaid at closing and nobody takes a loss — and
  // the file has to die with the deed, not linger and foreclose on a building
  // somebody else owns.
  if (next.workouts?.[bbl]) delete next.workouts[bbl];
  next.lois = next.lois.filter((l) => l.bbl !== bbl);
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Closed: ${rec.address} at ${money(offer.price)}${offer.from ? ` to ${offer.from}` : ""} — ${gain >= 0 ? "a gain" : "a loss"} of ${money(Math.abs(gain))} against basis`
      + (kick > 0 ? `. Lender participation ${money(kick)}` : "")
      + (breakFee > 0 ? `, prepayment ${money(breakFee)}` : "")
      + (exchange ? `. 1031 open: buy ${money(exchangeMinPrice(s, h, offer.price))} of property by ${monthLabel(next.month + EXCHANGE_WINDOW_M)} and the ${money(tax)} of tax is deferred; `
          + `whatever you do not replace is taxed then.`
        : tax > 0 ? ` (${money(tax)} capital-gains tax withheld).` : "."),
  });
  // Sale proceeds pay the revolver now — not on the next Advance.
  sweepLocIdleCash(next, { announce: true });
  return { s: next };
}

export function declineSaleOffer(s: GameState, bbl: string): GameState {
  const next = clone(s);
  const sale = next.holdings[bbl]?.sale;
  if (sale?.offer) {
    // They heard no. They do not ring back with the same number (quietOffer).
    if (sale.offer.firmId) (sale.passed ??= {})[sale.offer.firmId] = sale.offer.price;
    delete sale.offer;
  }
  return next;
}

/** Why a set of standing instructions is not one a broker could act on, or null. */
export function saleInstructionsError(ins: SaleInstructions): string | null {
  const { acceptAtOrAbove: a, declineBelow: d } = ins;
  if (a !== undefined && (!Number.isFinite(a) || a <= 0)) return "Name a real number to accept at.";
  if (d !== undefined && (!Number.isFinite(d) || d <= 0)) return "Name a real number to decline below.";
  if (a !== undefined && d !== undefined && d > a) {
    return "The floor is above the number you would take — the broker could not act on both.";
  }
  return null;
}

function cleanInstructions(ins: SaleInstructions): SaleInstructions | undefined {
  const out: SaleInstructions = {};
  if (ins.acceptAtOrAbove !== undefined) out.acceptAtOrAbove = Math.round(ins.acceptAtOrAbove);
  if (ins.declineBelow !== undefined) out.declineBelow = Math.round(ins.declineBelow);
  return out.acceptAtOrAbove === undefined && out.declineBelow === undefined ? undefined : out;
}

/**
 * TELL THE BROKER WHAT YOU WILL TAKE. Pass `{}` (or null) to withdraw the
 * instructions and take every call yourself again. Reads no dice.
 */
export function setSaleInstructions(
  s: GameState, bbl: string, ins: SaleInstructions | null,
): { s: GameState; err?: string } {
  const h = s.holdings[bbl];
  if (!h?.sale) return { s, err: "That is not on the market." };
  if (h.sale.unsolicited) return { s, err: "Unsolicited offer; there is no listing to instruct a broker on." };
  const err = ins ? saleInstructionsError(ins) : null;
  if (err) return { s, err };
  const next = clone(s);
  const sale = next.holdings[bbl].sale!;
  const clean = ins ? cleanInstructions(ins) : undefined;
  if (clean) sale.instructions = clean;
  else delete sale.instructions;
  // A new instruction is a new signature: an offer held for the owner is
  // looked at again under it.
  if (sale.offer?.held) delete sale.offer.held;
  return { s: next };
}

// Replace the working state in place with a successor produced by an action
// (the monthly tick mutates `s`; the actions return a fresh clone). Same move
// as the package close in portfoliosale.ts, plus dropping keys the action
// deleted — `facility` and `exchange` can both go away on a close.
function adoptState(s: GameState, n: GameState) {
  // (this drops the month's noted reserves too, as the clone has none: they were keyed by the firms' objects, which the clone's replace; GameState.monthReserve)
  for (const k of Object.keys(s) as (keyof GameState)[]) if (!(k in n)) delete (s as Partial<GameState>)[k];
  Object.assign(s, n);
  madopt(s, n);
}

/**
 * DID THE CLOSE NEED THE SPONSOR'S MONEY FOR A VEHICLE DEED? A vehicle that
 * cannot pay its side of a closing no longer overdraws: the sponsor advances
 * (types.ts vehiclePay). Either way the broker does not sign for the owner.
 */
function vehicleShortAtClose(before: GameState, after: GameState): boolean {
  const f0 = before.fund, f1 = after.fund;
  if (!f0 || !f1) return false;
  return (f1.gpAdvance ?? 0) > (f0.gpAdvance ?? 0) + 1 || (f1.cash < 0 && f1.cash < f0.cash);
}

/**
 * THE BROKER ACTS ON STANDING INSTRUCTIONS.
 *
 * Runs after the month's offers have landed. An offer at or over the owner's
 * number closes through acceptSaleOffer — the same waterfall, ledger lines,
 * deed-ledger close and exit record (and 1031) as a manual accept. An
 * offer under the floor is passed on through declineSaleOffer. Anything in
 * between is left on the desk as it always was.
 *
 * Draws no dice of its own, and does nothing at all on a listing without
 * instructions, so a game that never sets them runs the same month it did.
 */
export function applySaleInstructions(s: GameState, parcels: ParcelTable) {
  for (const bbl of Object.keys(s.holdings)) {
    const h = s.holdings[bbl];
    const sale = h?.sale;
    const offer = sale?.offer;
    // A CLEAN CONTRACT CLOSES ON ITS DATE. Taking a bid used to put the deed
    // under contract and then ask the owner to accept the same price again
    // two months later — and if they forgot, the buyer walked. Measured over a
    // fifty-year playthrough that was a second decision on every marketed
    // sale with nothing in it to decide. A papered deal closes at the table;
    // the owner's signature is needed only when the closing would leave them
    // short (the same test the standing instruction uses below).
    if (sale && offer?.contract && !offer.held && s.month === offer.expiresM) {
      const address = resolveRec(parcels, s, bbl)?.address ?? bbl;
      const r = acceptSaleOffer(s, parcels, bbl);
      const fundShort = vehicleShortAtClose(s, r.s);
      const cashShort = r.s.cash < 0 && r.s.cash < s.cash;
      if (r.err || fundShort || cashShort) {
        offer.held = true;
        offer.expiresM = s.month + 1;
        s.news.unshift({
          q: s.month, kind: "warn",
          text: `Sale held · ${address} · ${money(offer.price)}: `
            + (r.err ? r.err : "after the payoff and the tax it would leave you short")
            + `. Sign by ${monthLabel(s.month + 1)}.`,
        });
        continue;
      }
      adoptState(s, r.s);
      s.news.unshift({
        q: s.month, kind: "deal",
        text: `Closed: ${address} to ${offer.from ?? "the buyer"} for ${money(offer.price)}, on the contract you signed.`,
      });
      continue;
    }
    const ins = sale?.instructions;
    if (!sale || !offer || !ins || sale.unsolicited || sale.bids?.length) continue;
    if (s.month > offer.expiresM) continue;
    const address = resolveRec(parcels, s, bbl)?.address ?? bbl;
    const px = `${money(offer.price)}`;
    if (ins.acceptAtOrAbove !== undefined && offer.price >= ins.acceptAtOrAbove) {
      if (offer.held) continue;
      const r = acceptSaleOffer(s, parcels, bbl);
      // A SHORT SALE NEEDS THE OWNER. If closing leaves the account (or the
      // fund, for a vehicle deed) below zero after the payoff and the tax, the
      // broker does not sign it — the owner has to find the money first.
      const fundShort = vehicleShortAtClose(s, r.s);
      const cashShort = r.s.cash < 0 && r.s.cash < s.cash;
      if (r.err || fundShort || cashShort) {
        offer.held = true;
        s.news.unshift({
          q: s.month, kind: "warn",
          text: `Offer held · ${address} · ${px} meets your standing price, but `
            + (r.err ? r.err : "after the payoff and the tax it would leave you short.")
            + " Needs your signature.",
        });
        continue;
      }
      adoptState(s, r.s);
      s.news.unshift({
        q: s.month, kind: "deal",
        text: `Your broker accepted ${px} for ${address} on your standing instruction `
          + `(anything at or over ${money(ins.acceptAtOrAbove)}).`,
      });
    } else if (ins.declineBelow !== undefined && offer.price < ins.declineBelow) {
      adoptState(s, declineSaleOffer(s, bbl));
      s.news.unshift({
        q: s.month, kind: "info",
        text: `Your broker turned down ${px} for ${address} on your standing instruction `
          + `(nothing under ${money(ins.declineBelow)}). The listing stays up.`,
      });
    }
  }
}

// Monthly: buyers circle listed assets. Offer flow scales with how honest
// the ask is, the market phase, and how long it has sat. A live offer on a
// well-priced asset sometimes draws a second bidder who pushes the number.
/**
 * INBOUND BROKERAGE.
 *
 * Twenty years of play produced five decisions. Not because the simulation was
 * wrong — a two-tenant building genuinely does not generate much — but because
 * the only deal flow that reached the player was a public tape they had to go
 * and read. That is not how this business works. Brokers call you, unprompted,
 * about a building that is not for sale, because they know what you own and
 * they want the fee.
 *
 * This is the existing off-market channel run in the other direction: it
 * writes an Approach exactly as walking up to an owner would, so the same
 * counter-and-close path applies. Nothing new to learn, and something to
 * think about most quarters instead of most decades.
 */
/**
 * How long the town takes to learn your name. No off-market call reaches a
 * principal before this, whatever the hazard says.
 */
export const FIRST_CALL_M = 24;

export function tickBrokerCalls(s: GameState, parcels: ParcelTable, bbls: string[]) {
  // NOBODY RINGS A STRANGER.
  //
  // An off-market call is a favour, and a favour is something you are owed.
  // A broker sitting on a file they can only show to one buyer shows it to a
  // name they have closed with — not to somebody who arrived in town in
  // January with six million dollars and no record. A record takes a couple of
  // years of closings, of listings walked and lunches taken, before anybody
  // thinks of you when a file lands on their desk — so the first two years are
  // the ones where you work the public tape like everybody else, and the phone
  // starting to ring is the first sign that the street has noticed you exist.
  //
  // The drought clock (quietMs) runs from month one regardless, so the hazard
  // is already sitting at its ceiling when this gate lifts: the first call
  // arrives soon AFTER the second anniversary rather than years later.
  // Measured across ten seeds with an idle desk: earliest month 27, median 36,
  // all ten inside six years. See test/brokercall.mjs, which is the gate.
  if (s.month < FIRST_CALL_M) return;
  // A broker's interest in you scales with what you already own — the first
  // deal is the hard one, and after that the phone does not stop.
  const owned = Object.keys(s.holdings).length;
  const hotB = cycleHot(s.econ);
  // A real broker with a real off-market file calls a few times a YEAR, not
  // most months. The old rate — up to 30% a month — meant the phone rang
  // thirty-odd times a decade and the calls stopped being events. A fifth of
  // that: an occasional knock, worth picking up.
  const base = Math.min(0.06, (0.011 + 0.004 * Math.min(8, owned)) * (0.7 + 0.55 * hotB) * Math.max(0.5, s.econ.creditIdx ?? 1));
  // ...AND HOW QUIET YOUR DESK IS.
  //
  // Every other inbound channel in this engine is gated on the size of your
  // book, which is why owning little means hearing nothing and the first
  // decade of a fifty-year campaign is a solitaire. This one is gated on the
  // opposite, because that is how the business works: a broker with a file and
  // an afternoon rings the principal who has money and time, not the one who
  // is already in three negotiations. The drought is its own trigger, so
  // silence is self-limiting — measured, it takes the longest run of nothing
  // from 41 months to 15 for 1.46 extra calls a year.
  //
  // Dry powder gates it, because a broker rings buyers, not spectators.
  const quiet = s.quietMs ?? 0;
  // WHO A BROKER ACTUALLY SKIPS. This tested cash on hand — and measured over
  // 2,400 months of competent play, a principal sits under two million dollars
  // SEVENTY-FIVE PER CENT of the time, because the money is in buildings,
  // which is the entire point of the game. So the floor that exists to break a
  // drought was being scaled to three tenths in three months out of four, and
  // the drought survived it: 0.72 calls a year against the 1.46 the mechanic
  // was calibrated for.
  //
  // A broker does not ask what is in your current account. They ask whether
  // you can close — and cash, the undrawn line, and the equity you could pull
  // out of what you already own all answer that. A principal with a book has
  // all three, and a principal with nothing has none of them, which is the
  // distinction this was reaching for in the first place.
  let power = s.cash + locAvailable(s, parcels);
  for (const h of Object.values(s.holdings)) {
    const rec = resolveRec(parcels, s, h.bbl);
    if (!rec) continue;
    power += Math.max(0, ownedHoldingValue(s, parcels, h) - (h.loan?.balance ?? 0)) * 0.14;
  }
  const dry = power > 2_000_000 ? 1 : 0.3;
  // A BROKER RINGS THE BUYER WHO CLOSES: your chance of closing over the
  // street's (step 5 PR8, acquire.ts closeOdds; it replaces 18% off per
  // lowball past the first [K]). A blown contract is the story that travels
  // faster than money, and the broker deciding whose afternoon gets the call
  // is the first to act on it.
  const rep = closeOdds(s);
  // FOUR TIMES QUIETER, BY REQUEST. The playtest verdict was that the phone
  // rings too often — and the player can also simply tell the brokers to stop
  // calling, which is a real thing a principal does. The hazard keeps its
  // shape (the drought floor still ramps, reputation still gates); only the
  // level drops. One consistent RNG draw either way, so a save replays the
  // same whether or not the phone is switched on.
  const QUIETER = 0.25;
  // NO DROUGHT FLOOR (owner, 2026-10-14: "the player should have less of
  // their hand held"). The phone rang MORE the longer the desk sat idle — a
  // pity timer no firm on the street was ever given. A broker calls the buyer
  // with the book, the money and the name, at the rate above; a principal who
  // does nothing hears nothing, and the public tape is where they go to work.
  void quiet;
  const p = base * dry * rep * QUIETER;
  const roll = rng(s, "sales");
  if (s.brokersOff) return;
  if (roll >= p) return;

  // they pitch near what you already buy: same class, similar size, better corner
  const ref = Object.values(s.holdings).map((h) => resolveRec(parcels, s, h.bbl)).filter(Boolean) as ParcelRecord[];
  // THE BROKER PITCHES WHAT YOU BUY (2026-11-10): the class you hold most of.
  // It was a coin (rng < 0.65) and then a random building of yours.
  const held0 = new Map<string, number>();
  for (const r of ref) held0.set(r.class, (held0.get(r.class) ?? 0) + 1);
  const wantClass = [...held0].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  // WHOSE BUILDINGS THE PHONE RINGS ABOUT.
  //
  // Measured: sixteen off-market calls a fifty-year run and 2% of them on a
  // building anybody could name, because this drew uniformly from sixteen
  // hundred lots and the named firms own about three per cent of them. That is
  // not how an off-market call works. A broker with a file he can show to one
  // buyer shows it to the buyer who has closed with that seller before — so
  // most of the time the pool is the stock of the firms you actually know, and
  // the rest of the time it is the whole town.
  const known = Object.keys(s.street ?? {});
  const insidePool: string[] = [];
  if (known.length) {
    for (const r of s.rivals ?? []) {
      if (r.failedM !== undefined || !s.street?.[r.id]) continue;
      for (const b of r.bbls) insidePool.push(b);
    }
  }
  // PRIVATE RELATIONSHIPS ARE AN ASSET TOO. A family or partnership you have
  // closed with before is exactly who gives your broker the first look at the
  // next deed in their book. The register and relationship memory already
  // existed; broker calls ignored both and made decades of clean closings
  // irrelevant outside the original approach.
  const related: string[] = [];
  for (const bbl of bbls) {
    // BUILDINGS ONLY, and the filter is not an optimisation. The pitch loop
    // below already refuses to ring anybody about dirt, so a vacant lot in
    // this pool is a draw that can only be thrown away — and worse, it is a
    // draw that lands on a DIFFERENT building than it would have. The
    // register covers land now (engine/ownership.ts), so without this line
    // closing one deal with a family that also owns a car park would quietly
    // change which of their buildings your broker rang you about. Matching
    // the pitch loop's own test keeps the channel about what it is about.
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea) continue;
    const held = holderOf(s, parcels, bbl);
    if (!held || isCold(s, held.id) || (relOf(s, held.id).deals ?? 0) <= 0) continue;
    related.push(bbl);
  }
  const relationshipPool = [...new Set([...insidePool, ...related])];
  // WHICH FILE, IN THE BROKER'S OWN ORDER (2026-11-10). Two coins chose this
  // — the relationship pool 65% of the time, and a building of another class
  // passed 30% of the time. Now the broker works its list in the order a
  // broker would: your class from the sellers it knows, your class anywhere,
  // then anything from the sellers it knows, then anything. The first pass
  // that turns up a file is the call.
  const pools = relationshipPool.length ? [relationshipPool, bbls] : [bbls];
  const passes: { pool: string[]; strict: boolean }[] = [];
  for (const strict of wantClass ? [true, false] : [false]) for (const pool of pools) passes.push({ pool, strict });
  let best: ParcelRecord | null = null;
  for (const { pool, strict } of passes) {
    if (best) break;
    for (let i = 0; i < 90; i++) {
      const bbl = pool[Math.floor(rng(s, "sales") * pool.length)];
      if (s.holdings[bbl] || approachLive(s.approaches[bbl], s.month) || s.listings.some((l) => l.bbl === bbl)) continue;
      const rec = resolveRec(parcels, s, bbl);
      if (!rec || rec.class === "land" || !rec.bldgArea) continue;
      const pitchHeld = holderOf(s, parcels, bbl);
      if (pitchHeld && isCold(s, pitchHeld.id)) continue;
      if (strict && rec.class !== wantClass) continue;
      const v = assetValue(rec, s.econ, gradeOf(s, rec));
      // THE FLOOR MOVES WITH YOUR BOOK.
      //
      // There was a ceiling here and no floor, so a firm running a hundred
      // million kept getting rung about three-million-dollar walk-ups. No broker
      // does that twice: the file you get shown is the file that matches the
      // cheque you can write, and pitching a principal a deal that would move
      // their net worth by three per cent is how you stop being called back.
      // Roughly a twentieth of net worth at the bottom, capped so it never
      // filters out the whole city early on.
      const nw = netWorthLike(s);
      const floor = Math.min(20_000_000, Math.max(0, nw * 0.05));
      if (v <= 0 || v < floor || v > Math.max(6_000_000 * dollarLevel(s.econ), nw * 1.6)) continue;
      best = rec;
      break;
    }
  }
  if (!best) return;

  // An unsolicited pitch is rarely cheap — you are paying for not competing.
  // In a soft market the whisper number gets a good deal more reasonable. And
  // if the building belongs to a firm you can name, the number is THEIR
  // number: a family trust that owns it outright quotes a silly price, and a
  // shop that is three months from a margin call quotes inside appraisal.
  // A BROKER'S CALL IS A FILTER, NOT A FIREHOSE. The reason to pick up the
  // phone for an off-market pitch is that it is priced to move — an owner who
  // wants retail-plus for their building lists it like everybody else. So the
  // broker only rings when the whisper number is a real discount to value:
  // an estate that wants out, a fund past its hold period, a rival that needs
  // the cash. If today's file has nothing under 92 cents on the dollar, the
  // phone stays quiet.
  const owner = ownerOf(s, best.bbl);
  const held = owner ? null : holderOf(s, parcels, best.bbl);
  const value = assetValue(best, s.econ, gradeOf(s, best));
  let ask: number;
  let who: string;
  let reserve: number | undefined;
  // A HOLDER ON THE REGISTER WHISPERS ITS OWN NUMBER (step 5 PR10): its floor
  // (holderFloor.ts) and the narrowest room an owner who quotes opens with
  // (OWNER_ROOM). The broker rings only when that is a real discount to value
  // — an estate with a bill to pay, a holder whose money wants out — so the
  // motivation is the holder's own, not a draw. The record keeps the floor.
  // It reads its own building, on the roll the broker sends (stampApproach;
  // withdrawn below if the call is not made).
  const paper = held && held.kind !== "lender" ? stampApproach(s, best, { q: s.month, refused: false, inbound: true }) : null;
  if (paper) s.approaches[best.bbl] = paper;
  const hv = paper && held ? holderView(s, best, best.bbl, held.id) : null;
  const hf = hv && held ? holderFloor(s, parcels, held, best, best.bbl, hv.view, hv.value) : null;
  if (owner) {
    const q = rivalAsk(s, parcels, owner, best.bbl);
    ask = Math.round(q.ask / 1000) * 1000;
    who = q.note;
  } else if (hf && held) {
    reserve = Math.round(hf.F / 1000) * 1000;
    ask = Math.round(hf.F * (1 + OWNER_ROOM) / 1000) * 1000;
    who = (relOf(s, held.id).deals ?? 0) > 0
      ? `First look from ${held.name}: prior deals together.`
      : hf.route === "estate" ? `${held.name}: an estate with a bill to pay.` : `${held.name} wants out.`;
  } else {
    // A CALL YOU EARNED BY BEING FREE IS NOT A CALL YOU EARNED BY BEING RIGHT.
    //
    // When the phone rings because your desk was empty rather than because the
    // file was hot, the broker is filling an afternoon, not clearing a fire,
    // and the whisper number is correspondingly nearer the mark. Without this
    // the quiet-desk hazard would be a free seven-point discount handed to
    // whoever does the least.
    const idle = (s.quietMs ?? 0) > 2 ? 0.07 : 0;
    const dnM = cycleDown(s.econ);
    const motivated = rrange(s, 0.84 - 0.06 * dnM, 0.92 - 0.02 * dnM, "sales") + idle;
    ask = Math.round(value * motivated / 1000) * 1000;
    who = held && (relOf(s, held.id).deals ?? 0) > 0
      ? `First look from ${held.name}: prior deals together.`
      : "Seller needs to close this quarter.";
  }
  // A GATE THAT REJECTED EVERYTHING. This asked for a price under 92% of
  // appraisal, and measured across 150 live rival-owned buildings the asks
  // came in at 1.10x to 1.29x — so it passed ZERO of them, ever. rivalAsk is
  // the only function in the codebase that gives a firm a personality at a
  // negotiating table, and it was unreachable.
  //
  // A broker calling about somebody's building is not necessarily calling
  // with a bargain — they are calling because it is AVAILABLE, which is worth
  // hearing on a building that never comes to market. An owner's number is
  // where the conversation starts, not where it ends. Only a genuinely silly
  // ask gets filtered, and a stressed seller still has to be a real discount
  // to be worth the call.
  const cap = owner ? (owner.stressMs ? 0.97 : 1.34) : 0.92;
  if (ask > value * cap) { if (paper) delete s.approaches[best.bbl]; return; }
  // A broker with a file has the file. tickBrokerCalls runs AFTER tickLeasing,
  // so the sweep there would not catch this record until next month — and the
  // player can read it tonight. Stamped where it is written. See stampApproach.
  //
  // ...AND THE STAMP HAS TO COME FIRST, which is the whole reason this is
  // written in this order. The yield gate below underwrites the building, and
  // `inPlace` reads the DISCLOSED rent roll when there is one and falls back to
  // the class model when there is not. Testing before stamping meant the gate
  // underwrote the class model — measured across 3,195 listings elsewhere in
  // this file, the model reads ~89% occupancy where real rolls run ~69% — and
  // then handed the player a file with the real roll on it. Same building, two
  // answers, and the optimistic one doing the deciding. So the roll is
  // generated, the pitch is judged on it, and a pitch that fails is withdrawn.
  // `genRentRoll` runs on a private stream keyed to the parcel, so writing and
  // withdrawing costs nothing and moves no other dice.
  s.approaches[best.bbl] = stampApproach(s, best, { ...paper, q: s.month, refused: false, ask, inbound: true, ...(reserve !== undefined ? { reserve, holds: true as const } : {}) });
  // IF IT IS OVER APPRAISAL IT HAS TO EARN THE CALL ON YIELD. The rule and the
  // reason are in `worthTheCall`; it is shared with the grudge payoff in
  // rivals.ts so the two channels that ring the player cannot drift apart.
  if (!worthTheCall(s, parcels, best, best.bbl, ask, value)) {
    delete s.approaches[best.bbl];
    return;
  }
  s.news.unshift({
    q: s.month, kind: "deal",
    text: `Off-market · ${best.address} · ${best.bldgArea.toLocaleString()} sf · ask ${money(ask)} vs ~${money(value)} value. ${who}`,
  });
}

// net worth without importing the whole valuation graph — cash plus equity
function netWorthLike(s: GameState): number {
  let n = s.cash;
  for (const h of Object.values(s.holdings)) n += Math.max(0, h.costBasis - (h.loan?.balance ?? 0));
  return n;
}

/**
 * COUNTER A BID ON YOUR OWN BUILDING (step 5 PR9: one rulebook, negotiation.ts).
 *
 * The buyer answers on its own book (firmAnswer): it takes your number when
 * it is inside its next bid, or when waiting a month for a lower one is worth
 * less than the chance the building goes to someone else; otherwise it comes
 * back on its own line, up from where it stood. One counter a month. Asking
 * high does not lose the buyer — it walks only at its own horizon with your
 * number past what the building is worth to it, which no screen shows. A
 * number it took is agreed (`countered`) and good for two months.
 *
 * A retrade is the buyer's number after diligence — it priced what it found —
 * and stands; so does an offer with no firm to ask (a leased fee).
 */
export function counterSale(
  s: GameState, parcels: ParcelTable, bbl: string, price: number,
): { s: GameState; err?: string; msg?: string } {
  const h0 = s.holdings[bbl];
  if (!h0?.sale?.offer) return { s, err: "There is no offer to counter." };
  if (h0.sale.offer.countered) return { s, err: "They already took your number. Accept it." };
  if (h0.sale.offer.contract) return { s, err: "That is a signed contract." };
  if (h0.sale.offer.counterM === s.month) return { s, err: `${h0.sale.offer.from ?? "The buyer"} has your number for this month. It answers again next month.` };
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) return { s, err: "Unknown parcel." };
  if (!Number.isFinite(price) || price <= 0) return { s, err: "Name a real number." };
  const px = Math.round(price);
  const next = clone(s);
  const h = next.holdings[bbl]!;
  const sale = h.sale!;
  const offer = sale.offer!;
  if (px <= offer.price) return { s, err: "A counter must be above the offer. Accept it instead." };
  const who = offer.from ?? "The buyer";
  offer.open ??= offer.price;
  offer.atM ??= sale.listedM;
  offer.counterM = next.month;
  const mv = offer.firmId && !offer.retrade ? firmAnswer(next, parcels, bbl, offer.firmId, offer.open, offer.atM, px, offer.price) : null;
  if (!mv || (mv.kind === "counter" && mv.price <= offer.price)) {
    const best = mv?.kind === "counter" && mv.final;
    next.news.unshift({ q: next.month, kind: "info", text: best
      ? `${who} says ${money(offer.price)} is its best · ${rec.address}.`
      : `${who} stands at ${money(offer.price)} this month · ${rec.address}. Buyers come up slowly, a little each month they wait.` });
    return { s: next, msg: best ? `They say ${money(offer.price)} is their best.` : `They stand at ${money(offer.price)} this month. Try again next month.` };
  }
  if (mv.kind === "accept") {
    const was = offer.price;
    offer.price = px;
    offer.countered = true;
    offer.expiresM = next.month + 2;
    next.news.unshift({
      q: next.month, kind: "deal",
      text: `They took your counter at ${rec.address}: ${money(px)}, up from ${money(was)}. Good until ${monthLabel(offer.expiresM)}.`,
    });
    return { s: next, msg: `Counter accepted · ${money(px)}` };
  }
  if (mv.kind === "counter") {
    const was = offer.price;
    offer.price = mv.price;
    offer.expiresM = next.month + 2;
    if (mv.final) offer.final = true;
    next.news.unshift({
      q: next.month, kind: "deal",
      text: `${who} came back at ${money(mv.price)}${mv.final ? ", final" : ""} · ${rec.address} · up from ${money(was)}. Good until ${monthLabel(offer.expiresM)}.`,
    });
    return { s: next, msg: `They came back at ${money(mv.price)}${mv.final ? ", final" : ""}.` };
  }
  // past what the building is worth to them, or a better use for the place your deal holds on their team
  const wasUnsolicited = sale.unsolicited;
  delete sale.offer;
  if (wasUnsolicited) delete h.sale;
  next.news.unshift({
    q: next.month, kind: "warn",
    text: `${who} walked · ${rec.address} · `
      + (mv.why === "pursuit" ? `they have better deals waiting than another month at your ${money(px)}.` : `your ${money(px)} is past what the building is worth to them.`)
      + (wasUnsolicited ? " Unsolicited offer withdrawn." : ""),
  });
  return { s: next, msg: "They walked." };
}

export function tickSales(s: GameState, parcels: ParcelTable, adjacency: Adjacency | null = null) {
  for (const h of Object.values(s.holdings)) {
    // UNSOLICITED APPROACHES. Nobody in this business only sells when they
    // decide to — the phone rings on the building you were not thinking about,
    // usually at a number that is almost enough. Holding becomes a decision
    // rather than the absence of one.
    if (!h.sale && !s.developments[h.bbl]) {
      const rec0 = resolveRec(parcels, s, h.bbl);
      // RARE, AND RARE ACROSS THE WHOLE BOOK. The per-building odds were 1% a
      // month in a boom, which sounds small until you own twenty buildings and
      // it becomes a call every three months, then every six weeks as the book
      // grows — the phone ringing constantly is not the feeling. It should be
      // the unusual event it is in life: a handful of times in a career, on the
      // building you were not thinking about.
      //
      // So: a fifth of the old per-building rate, only one live approach at a
      // time across the portfolio, and a cooling-off period afterwards. The
      // odds no longer scale with how much you own.
      const anyLive = Object.values(s.holdings).some((x) => x.sale?.unsolicited)
        || (s.portfolioSale?.bbls.includes(h.bbl) ?? false);
      // THE HOLDOUT (COMPETITORS_PLAN.md §2.5). An assembler that owns lots
      // around yours is not pricing your deed — it is pricing the SITE your
      // deed completes, and it will pay up to what completing it is worth to
      // it (assemblageGain, step 10.19b). It rings only when that is at least
      // what your building is worth: an assembler whose block adds less than
      // your lot's own value builds around you rather than overpay [D].
      if (rec0 && !anyLive && !s.noUnsolicited && s.month - h.boughtM > 6) {
        const asm = holdoutAssembler(s, parcels, adjacency, rec0, h.bbl, h.holdoutRung ?? []);
        const v = asm ? ownedHoldingValue(s, parcels, h) : 0;
        const gain = asm?.gain ?? 0;
        // ITS OPENING IS ITS OWN, ITS LIMIT THE BLOCK'S VALUE TO IT (2026-12-05).
        // It offered the whole assemblage gain at once, every dollar of surplus
        // on the first call. Now it opens at the posted-price optimum against
        // its read of your floor, your building's value (negotiation.ts
        // postedOpening; Riley & Zeckhauser 1983), under what completing the
        // block is worth to it, and that is its walk-away when you counter
        // (offer.asm: firmAnswer) — it pays up to the assembled plan's value
        // and not beyond.
        const px = asm && gain >= v && v > 0 ? Math.max(Math.round(v), postedOpening(tickDown(gain), v)) : 0;
        const prem = v > 0 ? px / v : 1;
        // ...and it rings only if it could write the cheque it is offering.
        // ONCE, AND WHEN IT CAN PAY (2026-11-11). This was a hashed 5% coin
        // each month, so the same assembler rang again and again after a no.
        // Now it rings the first month its own cash and line clear the cheque
        // (rivalCanClose), and a firm you have turned down builds around you,
        // as the paragraph above says: it does not ring about this deed again.
        if (asm && px > 0 && rivalCanClose(s, parcels, asm.r, rec0, px)) {
          (h.holdoutRung ??= []).push(asm.r.id);
          s.lastUnsolicitedM = s.month;
          h.sale = { ask: px, listedM: s.month, unsolicited: true };
          h.sale.offer = { price: px, expiresM: s.month + 3, from: asm.r.name, firmId: asm.r.id, atM: s.month, open: px, asm: tickDown(gain) };
          s.news.unshift({
            q: s.month, kind: "deal",
            text: `Assemblage offer · ${rec0.address} · ${asm.r.name} · ${money(px)} (${Math.round((prem - 1) * 100)}% over appraisal). `
              + `They own ${asm.n} adjacent lot${asm.n === 1 ? "" : "s"}. Good for three months.`,
          });
          continue;
        }
      }
      const quiet = s.month - (s.lastUnsolicitedM ?? -60) > 30;
      if (rec0 && s.month - h.boughtM > 18 && !anyLive && quiet) {
        const creditEase = Math.max(0.4, s.econ.creditIdx ?? 1);
        const p = (0.0006 + 0.0014 * cycleHot(s.econ)) * creditEase * (1 + rec0.demandScore / 140);
        // Callers accrue on the deed at that monthly rate while one may ring,
        // and the phone rings when a whole one is owed (2026-11-11; it was a
        // coin on p). Each deed starts at its own hashed point in the count,
        // so a book bought together does not ring together, and the book-wide
        // pace is the old one: rate x eligible building-months.
        h.unsolAcc = (h.unsolAcc ?? hash01(`${s.seed}:unsol:${h.bbl}`)) + p;
        if (h.unsolAcc >= 1) {
          h.unsolAcc -= 1;
          s.lastUnsolicitedM = s.month;
          const v = ownedHoldingValue(s, parcels, h);
          // WHO IS CALLING, AND WHY.
          //
          // "An unsolicited offer" arrived from nobody, for no reason, at a
          // number drawn out of the phase. That is a dice roll wearing a
          // sentence. Every real approach has a name attached and a motive
          // behind it, and the motive is the whole content of the call: the
          // firm that owns the two lots either side of you is not paying the
          // same number as a fund rebalancing into your asset class, because
          // they are not buying the same thing. They are buying the block.
          const bidder = unsolicitedBidder(s, parcels, adjacency, rec0, h, v);
          // THE CALLER'S NUMBER IS ITS OWN (step 5 PR9). It was the appraisal
          // times a drawn multiple times a drawn phase. A caller with no sign
          // to read opens at the posted-price optimum: the most surplus it
          // expects against its read of your floor, the appraisal
          // (negotiation.ts postedOpening; Riley & Zeckhauser 1983, Myerson
          // 1981), on its own limit (walkAwayToday). An assembler keeps its
          // premium until a site has a value of its own (step 7).
          let px = 0;
          if (bidder?.mult !== undefined) {
            const hw = cycleHot(s.econ);
            px = Math.round(v * bidder.mult * rrange(s, 0.86 + 0.14 * hw, 0.98 + 0.12 * hw, "sales"));
          } else if (bidder) {
            const w = walkAwayToday(s, parcels, h.bbl, bidder.firm.id, v);
            px = w ? postedOpening(w.walk, v) : 0;
          }
          // Declined at the switchboard: the draws above still run so no
          // stream shifts with the setting.
          if (s.noUnsolicited) continue;
          // Nobody on the street can pay it: the phone does not ring.
          if (!bidder || !(px > 0) || !rivalCanClose(s, parcels, bidder.firm, rec0, px)) continue;
          h.sale = { ask: px, listedM: s.month, unsolicited: true };
          h.sale.offer = { price: px, expiresM: s.month + 2, from: bidder.name, firmId: bidder.firm.id, atM: s.month, open: px };
          s.news.unshift({
            q: s.month, kind: "deal",
            text: `Unsolicited offer · ${rec0.address} · ${bidder.name} · ${money(px)}, `
              + `${px >= v ? `${Math.round((px / Math.max(1, v) - 1) * 100)}% over` : `${Math.round((1 - px / Math.max(1, v)) * 100)}% under`} appraisal. `
              + `${bidder.why} Good for two months.`,
          });
        }
      }
    }
    const sale = h.sale;
    if (!sale) continue;
    // A BUYER AT THE GUIDANCE DOES NOT WAIT FOR THE DATE (2026-12-01). A
    // firm whose own number already reaches the asking price tells the broker
    // it will pay it, and the broker calls the offers in early so the others
    // have to answer it: a pre-emptive bid (owner: "you wait 3 or so months,
    // then you get a bunch of offers at once"). Read off the same room the
    // call reads (roomForYourSale): a walk-away at or over the ask.
    if (sale.callM !== undefined && s.month < sale.callM) {
      const rec = resolveRec(parcels, s, h.bbl);
      const room = rec ? roomForYourSale(s, parcels, rec, h, true) : null;
      const pre = room?.find((b) => b.walk >= sale.ask);
      if (rec && pre) {
        s.news.unshift({ q: s.month, kind: "deal", text: `Pre-emptive interest · ${rec.address} · ${pre.r.name} will pay your guidance; the broker has called offers early.` });
        runCallForOffers(s, parcels, h);
      } else if (rec && room) {
        // THE BIDS COME IN AS EACH FIRM GETS TO IT (owner, 2026-12-01: "some
        // sales come in right away, some never come in, some trickle in").
        // A firm with room on its acquisitions team for more than this deal
        // (dealRoom: its team against the deals it is already closing) works
        // the offering up at once and bids before the date; one with room for
        // just this one bids on the date; one with none does not bid at all
        // (roomForYourSale already leaves it out). The firms' own books, no draw.
        const ready = new Set(room.filter((b) => dealRoom(s, b.r, h.bbl) >= 2).map((b) => b.r.id));
        if (ready.size) runCallForOffers(s, parcels, h, ready);
      }
    }
    // The date everybody was told about arrives and the bids land at once.
    if (sale.callM !== undefined && s.month >= sale.callM) runCallForOffers(s, parcels, h);
    // A bid list is a decision sitting on your desk, not a queue to be topped
    // up: while it is live nothing else happens to this building.
    if (sale.bids && !sale.bids.length) {
      // Nobody bid. The campaign is over; the building stays on the market the
      // quiet way, because a late call from somebody who missed the date is a
      // real thing and the alternative is a listing that can never sell.
      delete sale.bids;
      sale.mode = "quiet";
    }
    if (sale.bids?.length) {
      // …but it goes stale. Nobody holds a number open forever.
      if (s.month - sale.listedM > 14) {
        const rec0 = resolveRec(parcels, s, h.bbl);
        delete sale.bids;
        delete h.sale;
        s.news.unshift({
          q: s.month, kind: "warn",
          text: `Bids expired · ${rec0?.address ?? h.bbl}. Left unanswered too long.`,
        });
      }
      continue;
    }
    if (sale.offer && s.month > sale.offer.expiresM) {
      const rec0 = resolveRec(parcels, s, h.bbl);
      const px = sale.offer.price;
      if (sale.offer.firmId) (sale.passed ??= {})[sale.offer.firmId] = px;
      delete sale.offer;
      if (sale.unsolicited) delete h.sale;      // they were never on the market
      // A LAPSE USED TO BE SILENT. Deferred the card, or pop-ups off, and the
      // offer vanished with no tape line — so "I never got an offer" and
      // "I got one and it expired unread" were the same experience.
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `The ${money(px)} offer on ${rec0?.address ?? h.bbl} lapsed unanswered.`
          + (sale.unsolicited || !h.sale
            ? " Unsolicited; no listing."
            : " Listing still active."),
      });
      continue;
    }
    if (sale.unsolicited && !sale.offer) { delete h.sale; continue; }
    const rec = resolveRec(parcels, s, h.bbl);
    if (!rec) continue;
    // THE ROUND RUNS EVERY MONTH THE BUILDING IS ON THE MARKET (roomForYourSale).
    // A campaign's room is called on its date (runCallForOffers), not monthly.
    const room = sale.mode === "marketed" ? null : roomForYourSale(s, parcels, rec, h, false);
    // each firm's line starts the month it first bids on the quiet listing (quietOffer)
    for (const b of room ?? []) (sale.firmT0 ??= {})[b.r.id] ??= s.month;
    const mark = room || sale.offer ? ownedHoldingValue(s, parcels, h) : 0;
    if (room && sale.offer) {
      // A STANDING OFFER MEETS NEXT MONTH'S ROOM. A firm that now bids more
      // than the number on your desk — another firm, or the same one whose
      // underwriting moved — puts in the better offer. A signed contract, a
      // retrade or a counter already agreed is not re-opened.
      const o = sale.offer;
      if (!o.contract && !o.retrade && !o.countered && !o.pkg) {
        const q = quietOffer(s, parcels, rec, sale, room, mark);
        if (q && q.price > o.price) {
          const other = q.top.r.id !== o.firmId;
          sale.offer = {
            price: q.price, expiresM: s.month + 2, from: q.top.r.name, firmId: q.top.r.id, max: q.top.walk, atM: q.t0, open: q.open, ...(q.rivals ? { rivals: q.rivals } : {}),
            ...(q.cover ? { cover: { from: q.cover.r.name, price: q.cover.bid } } : {}),
          };
          s.news.unshift({
            q: s.month, kind: "deal",
            text: other
              ? `${q.top.r.name} tops ${o.from ?? "the standing offer"} · ${rec.address} · ${money(q.price)} against ${money(o.price)}. Good for two months.`
              : `${q.top.r.name} · ${rec.address} · offer raised to ${money(q.price)}.`,
          });
        }
      }
      continue;
    }
    if (sale.offer) {
      // A LATE BIDDER IS ANOTHER FIRM'S OWN NUMBER (2026-11-11). This was a
      // 12% coin worth a 2-6% bump drawn from the air. Now the standing offer
      // after a campaign meets the whole town's round on today's market
      // (roomForYourSale), as a quiet listing's offer does each month: another
      // firm whose own bid beats the number on your desk puts it in, at its
      // bid or the ask, whichever is lower. A signed contract, a retrade, an
      // agreed counter or a package is not re-opened. A leased fee has no
      // round to price it (null), so no late bidder.
      const o = sale.offer;
      const late = !o.contract && !o.retrade && !o.countered && !o.pkg && o.price < sale.ask
        ? roomForYourSale(s, parcels, rec, h, true) : null;
      const q = late
        ? quietOffer(s, parcels, rec, sale, late.filter((b) => b.r.id !== o.firmId && b.r.name !== o.from), mark)
        : null;
      if (q && q.price > o.price) {
        sale.offer = {
          price: q.price, expiresM: s.month + 2, from: q.top.r.name, firmId: q.top.r.id, max: q.top.walk, atM: q.t0, open: q.open, ...(q.rivals ? { rivals: q.rivals } : {}),
          ...(q.cover ? { cover: { from: q.cover.r.name, price: q.cover.bid } } : {}),
        };
        s.news.unshift({
          q: s.month, kind: "deal",
          text: `${q.top.r.name} · ${rec.address} · offer raised to ${money(q.price)}.`,
        });
      }
      continue;
    }
    // THE BOOK IS STILL OUT. ParcelDesk promises nothing happens until offers
    // are due — and a quiet offer landing mid-campaign used to leave both a
    // frozen phone call and a bid list on the same building.
    if (sale.callM !== undefined && s.month < sale.callM) continue;
    if (room) {
      // THE BEST BID IN THE ROOM IS THE OFFER (quietOffer). Nobody who could
      // close bids, or every one of them already showed you its number: the
      // phone stays quiet this month. No coin, no band on your appraisal.
      const q = quietOffer(s, parcels, rec, sale, room, mark);
      if (q) {
        sale.offer = {
          price: q.price, expiresM: s.month + 2, from: q.top.r.name, firmId: q.top.r.id, max: q.top.walk, atM: q.t0, open: q.open, ...(q.rivals ? { rivals: q.rivals } : {}),
          ...(q.cover ? { cover: { from: q.cover.r.name, price: q.cover.bid } } : {}),
        };
        s.news.unshift({
          q: s.month, kind: "deal",
          text: `Offer in from ${q.top.r.name}: ${money(q.price)} for ${rec.address} (ask ${money(sale.ask)})`
            + (q.cover ? `; next best ${money(q.cover.bid)} from ${q.cover.r.name}` : "; the only bid in the room")
            + `. Good for two months.`,
        });
      }
      continue;
    }
    // A LEASED FEE (roomForYourSale returns null): the old arrival path,
    // until the ground coupon has a bidder's underwriting of its own.
    const value = ownedHoldingValue(s, parcels, h);
    const ratio = sale.ask / Math.max(1, value);
    // WHO IS IN THE ROOM, NOT WHICH LABEL THE MONTH CARRIES.
    //
    // This read `expansion ? 1.3 : recession ? 0.5 : 1`, so PEAK AND RECOVERY
    // both fell through to 1.0 — and a market peak is the moment of maximum
    // liquidity in a real cycle, when capital is most abundant and most
    // confident and volume is at its highest.
    //
    // Measured as a HAZARD — offers arriving per building-month on the market,
    // bucketed by that month's phase, which is the only read with no
    // survivorship in it and nothing outliving its own label:
    //
    //                  constants     derived
    //   expansion         3.53%       4.09%   a month
    //   peak              1.88%       3.95%
    //   recession         0.90%       1.91%
    //   recovery          2.45%       2.71%
    //   expansion/recession  3.92x       2.14x
    //
    // Selling into the top of the market drew offers at HALF the rate of the
    // expansion that led to it. And the cyclical swing was 3.92x, against a
    // business where transaction volume roughly halves in a downturn.
    //
    // `marketAppetite` is the quantity this wanted all along: the street's dry
    // powder over its own record (step 10.10: what the firms could deploy, as
    // a share of their money, over the median since the game began), so a
    // normal street reads 1.0 — and `bidOdds` in this same file used (until the bid round replaced it)
    // it for exactly this judgement, which is how much competition a seller
    // faces. Three hand-set constants become one number the engine already
    // computes, the peak stops being punished, and the swing lands at 2.14x.
    //
    // A NOTE ON HOW THIS WAS FOUND, because the first two instruments lied.
    // Timing episodes by the phase they OPENED in said peak was slow, and that
    // is contaminated: the median wait is 16 months and a peak is followed by a
    // bust, so a peak listing rides into it. Timing them by the phase they
    // CLOSED in said every phase was identical, and that is worse — it
    // conditions on success, so the recession column holds only the buildings
    // that managed to sell in a recession. Only the hazard asks the question
    // without answering part of it first. See test/liquidity.mjs.
    const phaseAdj = marketAppetite(s);
    const staleness = Math.min(0.06, (s.month - sale.listedM) * 0.004); // word gets around
    const p = Math.max(0.01, Math.min(0.5, (0.55 - 0.42 * ratio) * phaseAdj + staleness));
    // Callers accrue on the listing at that monthly rate and an offer comes
    // when a whole one is owed (2026-11-11; it was a coin on p): the expected
    // wait, 1/p months at a steady rate, moving with the ask and the street.
    sale.arriveAcc = (sale.arriveAcc ?? 0) + p;
    if (sale.arriveAcc >= 1) {
      sale.arriveAcc -= 1;
      // NO DRAW ON HOW MUCH (owner, 2026-11-27, playtest F7). The number was
      // value x (0.90 + 0.13 x a draw). The caller is one firm with nobody
      // else in the room, holding the leased fee's appraisal as its number
      // (less its closing, as maxPrice nets it): it bids the lone first-price
      // bid on that (loneBid, the Vickrey shade), never over the ask. Which
      // firm rings is still drawn below (WHO).
      const bid = Math.round(Math.min(sale.ask, loneBid(value / (1 + BUY_CLOSING))));
      // THE CALLER IS A FIRM ON THE STREET, one that could close at the
      // number. A quiet listing with nobody in town able to pay for it gets
      // no call, however good the ask.
      const able = rivalsWhoCanClose(s, parcels, rec, bid);
      if (able.length) {
        const who = able[Math.floor(rng(s, "sales") * able.length)];
        sale.offer = { price: bid, expiresM: s.month + 2, from: who.name, firmId: who.id };
        s.news.unshift({
          q: s.month, kind: "deal",
          text: `Offer in from ${who.name}: ${money(sale.offer.price)} for ${rec.address} (ask ${money(sale.ask)}). Good for two months.`,
        });
      }
    }
  }
  // The broker works the offers that just landed before anyone rings you.
  applySaleInstructions(s, parcels);
}

// Monthly: other buyers work the same tape you do. Fairly-priced listings get
// taken out from under you — dawdle and the deal is gone. The tape is the
// step-5 protocol (step 5 PR12b): every firm that would buy a listing is in
// talks with its seller as far as its team can carry them (firmDeals.ts talkRoom), the seller answers every standing offer — yours
// included — once a month, and a deed sells when the best of them reaches
// the seller's line (firmDeals.ts reviewTape). The name stays for its callers.
export function tickListingAbsorption(s: GameState, parcels: ParcelTable) {
  // settle any private windows that closed with nothing to show for them
  tickEarlyLooks(s);
  reviewTape(s, parcels);
}

// Toggle a leasing broker exclusive on an owned commercial building.
export function setBroker(s: GameState, parcels: ParcelTable, bbl: string, on: boolean): { s: GameState; err?: string } {
  const h = s.holdings[bbl];
  const rec = resolveRec(parcels, s, bbl);
  if (!h || !rec) return { s, err: "You don't own that." };
  if (h.groundLeased) return { s, err: "The ground lessee leases that building." };
  if (on && !isCommercial(rec)) return { s, err: "Leasing brokers cover commercial space only." };
  const next = clone(s);
  const nh = next.holdings[bbl];
  if (on) nh.broker = true; else delete nh.broker;
  next.news.unshift({
    q: next.month, kind: "info",
    text: on
      ? `Leasing exclusive · ${rec.address} · every tenant rep hears of the space now; 6% of base rent over the term of each new lease signed. You still negotiate and sign.`
      : `Leasing exclusive ended · ${rec.address}. Back to the tenant's broker's 4% on a new lease, 2% on a renewal.`,
  });
  return { s: next };
}

/**
 * THE EXCLUSIVE, ACROSS THE WHOLE BOOK.
 *
 * The same argument as `setOpsPolicy`: whether the house works your phones is a
 * standing decision about how you run buildings, and a principal with twenty
 * deeds takes it once. Doing it per building meant twenty clicks for one policy,
 * and it is the same fee on every one of them.
 *
 * Multifamily is skipped rather than refused, because a mixed book is the normal
 * case and an error on the one apartment block should not stop the other
 * nineteen — the engine already says a broker does not work flats.
 */
export function setBrokerAll(s: GameState, parcels: ParcelTable, on: boolean): { s: GameState; err?: string; msg?: string } {
  const next = clone(s);
  let n = 0, skipped = 0;
  for (const h of Object.values(next.holdings)) {
    const rec = resolveRec(parcels, next, h.bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea) continue;
    // Ground-leased fees look built after the lessee opens — they are not yours to let.
    if (h.groundLeased) { skipped++; continue; }
    if (!isCommercial(rec)) { skipped++; continue; }
    if (on === !!h.broker) continue;
    if (on) h.broker = true; else delete h.broker;
    n++;
  }
  if (!n) return { s, err: on ? "Every commercial building already has a leasing broker." : "No building has a leasing broker." };
  next.news.unshift({
    q: next.month, kind: "info",
    text: on
      ? `Leasing exclusive · ${n} building${n === 1 ? "" : "s"} · every tenant rep hears of the space now; 6% of base rent over the term of each new lease signed. You still review every LOI.`
        + (skipped ? ` ${skipped} residential building${skipped === 1 ? "" : "s"} excluded.` : "")
      : `Leasing exclusive ended · ${n} building${n === 1 ? "" : "s"}. Back to the tenant's broker's 4% on a new lease, 2% on a renewal.`,
  });
  return { s: next, msg: on ? `${n} listing exclusive${n === 1 ? "" : "s"}. Brokers source; you sign.` : `${n} exclusive${n === 1 ? "" : "s"} ended.` };
}

// Refused when it would take a fund past its LPA's borrowing cap (fund.ts withinAdvanceCap); the action itself is `startRenovationUncapped`.
export function startRenovation(...a: Parameters<typeof startRenovationUncapped>): ReturnType<typeof startRenovationUncapped> {
  return withinAdvanceCap(a[0], startRenovationUncapped(...a));
}
function startRenovationUncapped(s: GameState, parcels: ParcelTable, bbl: string): { s: GameState; err?: string } {
  const h = s.holdings[bbl];
  if (!h) return { s, err: "You don't own that parcel." };
  const rec = resolveRec(parcels, s, bbl);
  if (h.groundLeased || s.groundLeases?.[bbl]) {
    return { s, err: "The ground lessee controls the building." };
  }
  if (!rec || rec.class === "land" || !rec.bldgArea) return { s, err: "Nothing to renovate on this lot." };
  { const why = consentFor(s, h, "redevelop"); if (why) return { s, err: why }; }
  if (h.condition === "good") return { s, err: "Already in top condition." };
  if (h.renovatingUntilM !== undefined) return { s, err: "Renovation already under way." };
  if (isCommercial(rec)) {
    const leased = h.tenants.reduce((sum, t) => sum + t.sf, 0);
    if (leased / rec.bldgArea > 0.35) {
      return { s, err: "Too much of the building is leased to renovate. Occupancy must fall below 35%." };
    }
  }
  const cost = renovationCost(rec, s.econ);
  // A gut is the largest capital cheque an owner writes on a building they
  // keep, and it is financed like one. The 35% roll-burn gate above is what
  // makes this hard, not the state of the current account on the day the
  // scaffolding goes up — and a building emptied for a gut earns nothing for
  // the whole job while the draw accrues, which is the cost that matters.
  const liq = spendable(s, parcels);
  if (liq.total < cost) {
    return {
      s,
      err: `Renovation costs ${money(cost)}; available ${money(liq.total)} (`
        + `${money(liq.cash)} cash, ${money(liq.line)} on the line).`,
    };
  }
  const next = clone(s);
  fundAndBook(next, parcels, cost, "capex", { bbl });
  const nh = next.holdings[bbl];
  nh.renovatingUntilM = next.month + RENO_MONTHS;
  // Their deposits go back with them — out of whichever purse held them.
  moveDeposit(next, nh, -depositsOn(nh));
  nh.tenants = []; // remaining tenants are bought out as part of the job
  if (rec.class === "multifamily") nh.occ = 0;
  next.lois = next.lois.filter((l) => l.bbl !== bbl);
  next.news.unshift({
    q: next.month, kind: "info",
    text: `Renovation started · ${rec.address} · ${money(cost)} · ${RENO_MONTHS} quarters.`,
  });
  return { s: next };
}

export { assetValue };

// ---------------------------------------------------------------- acquisition


/**
 * GOING BACK TO ONE BIDDER (step 5 PR9: one rulebook, negotiation.ts).
 *
 * Best-and-final puts the whole list in the room on the same day; this is the
 * private call to one number. The bidder answers on its own book
 * (firmAnswer): it takes your number, or comes back up its own line, or —
 * only at its horizon with your number past what the building is worth to it
 * — walks. The rest of the list never hears about it. One call a month to
 * each bidder; after a best and final its number is its final.
 */
export function counterBid(
  s: GameState, parcels: ParcelTable, bbl: string, index: number, price: number,
): { s: GameState; err?: string; msg?: string } {
  const h0 = s.holdings[bbl];
  const b0 = h0?.sale?.bids?.[index];
  if (!h0?.sale || !b0) return { s, err: "There is no bid there." };
  if (b0.dropped) return { s, err: "That bidder has withdrawn." };
  if ((h0.sale.round ?? 0) > 0) return { s, err: "That was its best and final." };
  if (b0.counterM === s.month) return { s, err: `${b0.name} has your number for this month. It answers again next month.` };
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) return { s, err: "Unknown parcel." };
  if (!Number.isFinite(price) || price <= 0) return { s, err: "Name a real number." };
  const px = Math.round(price);
  if (px <= b0.price) return { s, err: "A counter must be above the offer. Accept it instead." };

  const next = clone(s);
  const nsale = next.holdings[bbl]!.sale!;
  const bid = nsale.bids![index];
  bid.countered = true;
  bid.counterM = next.month;
  bid.open ??= b0.price;
  bid.atM ??= nsale.callM ?? nsale.listedM;
  const others = nsale.bids!.filter((x) => x !== bid && !x.dropped && x.firmId !== bid.firmId).length;
  const mv = bid.firmId ? firmAnswer(next, parcels, bbl, bid.firmId, bid.open, bid.atM, px, bid.price, others) : null;
  if (!mv || (mv.kind === "counter" && mv.price <= b0.price)) {
    const best = mv?.kind === "counter" && mv.final;
    bid.note = best ? "Says this is its best." : "Stands at its number.";
    next.news.unshift({ q: next.month, kind: "info", text: best
      ? `${b0.name} says ${money(b0.price)} is its best · ${rec.address}.`
      : `${b0.name} stands at ${money(b0.price)} this month · ${rec.address}. Buyers come up slowly, a little each month they wait.` });
    return { s: next, msg: best ? `${b0.name} says ${money(b0.price)} is its best.` : `${b0.name} stands at ${money(b0.price)} this month. Try again next month.` };
  }
  if (mv.kind === "accept") {
    bid.price = px;
    bid.note = "Took your number on a private call.";
    rankBids(nsale.bids!);
    next.news.unshift({
      q: next.month, kind: "deal",
      text: `Bid raised · ${rec.address} · ${b0.name} · ${money(px)} from ${money(b0.price)}.`,
    });
    return { s: next, msg: `They came up — ${money(px)}.` };
  }
  if (mv.kind === "counter") {
    bid.price = mv.price;
    bid.note = `Came back at ${money(mv.price)} on a private call.`;
    rankBids(nsale.bids!);
    next.news.unshift({
      q: next.month, kind: "info",
      text: `Counter · ${rec.address} · ${b0.name} came back at ${money(mv.price)} from ${money(b0.price)}.`,
    });
    return { s: next, msg: `${b0.name} came back at ${money(mv.price)}.` };
  }
  bid.dropped = true;
  bid.note = "Walked: your number is past what the building is worth to it.";
  rankBids(nsale.bids!);
  next.news.unshift({
    q: next.month, kind: "warn",
    text: `${b0.name} walked · ${rec.address} · after your ${money(px)} counter.`,
  });
  return { s: next, msg: `${b0.name} walked.` };
}

/**
 * A NEW NUMBER ON THE SAME SIGN.
 *
 * Repricing used to mean delisting and relisting, which throws away the
 * campaign, the bid list and every month the building has been on the market.
 * No seller does that; they ring the broker. What it costs is what it costs in
 * life: a cut tells every bidder you are motivated, and a raise mid-campaign
 * loses the buyers who were nearly there.
 */
export function repriceListing(
  s: GameState, parcels: ParcelTable, bbl: string, ask: number,
): { s: GameState; err?: string; msg?: string } {
  const h0 = s.holdings[bbl];
  if (!h0?.sale) return { s, err: "That is not on the market." };
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) return { s, err: "Unknown parcel." };
  const px = Math.round(ask);
  if (!Number.isFinite(px) || px <= 0) return { s, err: "Enter a valid price." };
  if (px === h0.sale.ask) return { s, err: "That is already the asking price." };

  const next = clone(s);
  const sale = next.holdings[bbl]!.sale!;
  const was = sale.ask;
  const cut = px < was;
  sale.ask = px;
  // A cut restarts the clock the market judges you on — a repriced listing is
  // a fresher listing, and that is most of why sellers cut.
  if (cut) sale.listedM = next.month;
  // A NEW SIGN DOES NOT WITHDRAW A WRITTEN OFFER (2026-12-05). A bid on the
  // list and the standing offer on your desk are the buyers' offers: each
  // stands until it lapses, until you answer it, or until the buyer
  // withdraws it for its own reasons (its number fell: the re-trade; a better
  // pursuit; its deadline) — never because the seller changed its asking
  // price (Restatement (Second) of Contracts §§36, 42: an offer ends by lapse,
  // rejection or the offeror's revocation). They were dropped the month the
  // new ask passed each firm's walk-away, which read that walk-away out to a
  // seller who raised in steps (red team: the ratchet bot). A raise mid-
  // campaign still costs what it costs in life: the next round prices the
  // building at the new sign, and nobody's bid goes up because of it.
  next.news.unshift({
    q: next.month, kind: cut ? "info" : "warn",
    text: cut
      ? `Ask cut · ${rec.address} · ${money(px)} from ${money(was)}.`
      : `Ask raised · ${rec.address} · ${money(px)} from ${money(was)}.`,
  });
  return { s: next, msg: cut ? "Repriced down." : "Repriced up." };
}
