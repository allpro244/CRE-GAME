// Structured debt: fixed or floating at origination, IO periods, balloon
// maturities that must refinance or repay, DSCR/LTV covenants tested every
// quarter, and cash sweeps on breach. Proceeds gate on DSCR at underwriting,
// not just LTV — a lender lends against income, not hope.
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { resolveRec, concentration, industryConcentration, netWorth, buildTier } from "./value";
import { commercialShare } from "./mix";
import type { Condition, CreditRecord, Econ, GameState, Holding, Loan, LoanCompete, StreetLoan } from "./types";
import { logBooks, logPrincipal, monthLabel, cloneState, memoCheck } from "./types";
import { openWorkout, balloonCure } from "./workout";
import { lenderAppetite, PRIOR_EL, deskPxOf, parentOf } from "./lenders";
import {
  ownedHoldingNoiYrFromRec, ownedContractNoiYr,
  ownedHoldingValueFromRec, proFormaNOIYr, capRateFor, loanAppraisal,
  isVacantLandLoanCollateral,
} from "./value";
import { walt } from "./leasing";
import { INDUSTRY_LABEL, shortIndexOf, natUnempRise12, CAP_BASE } from "./market";
import { sponsorStanding } from "./sponsor";
import { fundCashNeed, fundableNow, coverCashShortfall, sweepLocIdleCash, spendable, fundAndBook } from "./credit";
import { sizeAreaScale } from "./cityscale";
import { money } from "./money";
import { monthlyPayment, scheduledPayment, recastPayment, CAP_PREMIUM_PCT, capPremiumOn } from "./amortize";
import { appetiteAdvance, bankRatePct, costFloor, economicCost, liveSpread, lossClassOf } from "./pricing";
import { CONSTRUCTION_LENDER } from "./types";
import { NumMemo } from "./numMemo";
export { monthlyPayment, scheduledPayment, recastPayment, CAP_PREMIUM_PCT, capPremiumOn };
import { releaseCost, FACILITY_MIN_ASSETS } from "./facility";
import { consentFor, purseOf, partnerShare } from "./vehicles";
// Circular (fund -> rivals -> ...); called only at runtime, after both modules load.
import { withinAdvanceCap } from "./fund";

export type PrepayKind = "open" | "stepdown" | "yieldmaint";

export interface LoanProduct {
  /**
   * A TRANSITIONAL LENDER. Sizes on the stabilised business plan as well as on
   * the income in place, and takes the larger — see sizeRest. Only the debt
   * fund carries it, which is what a debt fund IS: the life company needs
   * stabilised income in hand and the conduit needs a rated pool, and neither
   * of them writes a lease-up. "They will lend on anything, at a price."
   */
  bridge?: boolean;
  id: string;
  label: string;
  lender: string;      // the institution behind the sheet
  blurb: string;       // what this money is FOR, in one line
  floating: boolean;
  ioM: number;
  amortYears: number;
  termM: number;       // balloon
  debtYield: number;   // minimum NOI ÷ loan proceeds — the post-2009 backstop
  points: number;      // origination fee, as a share of principal
  recourse: boolean;   // a personal guarantee, and a cheaper coupon for it
  prepay: PrepayKind;
  prepayM: number;     // months the penalty runs
  mezz?: boolean;      // sits behind a senior loan rather than replacing it
  kicker?: number;     // participating paper: the lender's share of the gain
  minDSCR: number;     // the covenant
  maxLTV: number;
  /**
   * WHETHER THE LENDER TESTS LOAN-TO-VALUE DURING THE TERM. Banks and
   * transitional lenders re-appraise and test it; permanent life-company,
   * conduit (CMBS) and agency paper tests LTV at origination only and polices
   * the term with coverage / debt-yield cash-management triggers. Without it
   * every perm loan carried a bank's LTV maintenance test against the lender's
   * annual appraisal (playtest 2026-11-27, F1: an agency loan swept on "LTV
   * 95%" with coverage at 1.49x). Required, so a new desk has to say which.
   */
  ltvMaintenance: boolean;
  minLoan?: number;    // below this they do not underwrite anything
  maxLoan?: number;    // above this is past the desk's hold size
  minCondition?: "good" | "standard";  // the life company does not finance tired buildings
  /** Only these asset classes — the agency program lends on apartments and nothing else. */
  classes?: string[];
  window?: boolean;    // a desk that CLOSES with the cycle instead of tightening
}

// THE DESKS, WITH NAMES ON THE DOORS.
//
// The old sheet was eight abstract products — "agency fixed", "floating IO" —
// which is how a spreadsheet thinks about debt and not how anybody borrows.
// You do not call a product; you call a PERSON at an institution with a
// balance sheet, a lending limit, a house view and a memory. Groundwork got
// this right and this desk is rebuilt on its pattern: five named lenders, each
// with a personality, a check size, standards, and a posture that moves with
// the cycle. The hometown bank answers the phone in a crunch — for friends.
// The life company writes the cheapest paper in town and will not look at a
// tired building. The conduit has the sharpest big-loan pricing on the street
// and the window slams shut the day markets wobble. The debt fund will lend on
// anything, at a price, in any market. The price is the point.
//
// Amortization is a choice, not a property of the product: the banks quote a
// 25-year schedule 25bps inside their 30-year sheet (faster paydown, less
// cash flow, safer loan — priced accordingly), and IO periods cost real
// THE MORTGAGE CONSTANT IS WHAT DECIDES WHETHER LEVERAGE PAYS, not the coupon,
// and every senior product here amortised from day one. At a 6.4% coupon over
// twenty-five years the constant is about 8.0%; against a going-in cap rate
// near 7% that is negative cash-on-cash even though the interest rate is
// comfortably BELOW the cap rate. The strategy tournament measured the
// consequence twice: maximum leverage returned -$0.1M with two wipeouts in
// four seeds while all-cash returned $117M, and raising cap rates alone did
// not touch it, because the gap was never the coupon.
//
// Real senior debt carries interest-only. One to three years is standard on a
// five-to-seven year term, a life company will write two, and the 2005-07
// conduit vintage was famously interest-only for its whole term. These are
// conservative against that.
//
// spread. Both are listed as separate lines because that is how a term sheet
// arrives.
//
// NO SPREADS ON THIS TABLE (2026-11-11): each desk prices every loan off its
// own costs and a competitive margin — pricing.ts liveSpread, debt.ts
// productSpread — and nothing here says what money costs.
//
// [K: judgement, no source found for the table as a whole — each desk's
// advance, IO, term, coverage and debt-yield floor are set by eye
// against general term-sheet practice, not read off one published survey.
// The 1.25x coverage test matches agency term sheets, but the rest is not
// checked row by row.]
/**
 * A BRIDGE LENDER'S LOAN IS SIZED ON THE BUSINESS PLAN, NOT ON TODAY'S RENT
 * (2026-12-02). Transitional paper funds a building through its lease-up: the
 * coupon is carried by the plan (an interest reserve, the sponsor's equity),
 * and income under the coupon during the term is the plan working, not a loan
 * in trouble. A bridge desk watch-lists a loan when the plan slips — the term
 * extended, or a payment missed — the way debt funds grade their books
 * (criticised = behind business plan) [S~: CRE CLO servicer watch-list
 * criteria, CREFC IRP]. The desk's other paper is graded on coverage as
 * before. Without it, Cordage counted ~30% of its book as troubled in a quiet
 * year and its appetite fell to 0.52 with its capital over target and no
 * defaults (test/advance.mjs).
 */
export function bridgeDesk(lender: string): boolean {
  return PRODUCTS.some((p) => p.bridge && p.lender === lender);
}

export const PRODUCTS: LoanProduct[] = [
  {
    id: "harbor", label: "First Harbor Bank · 5 yr, 25-yr am", lender: "First Harbor Bank",
    blurb: "The hometown bank. Small checks, honest spreads, recourse — and they answer the phone in a crunch, for their friends.",
    floating: false, ioM: 12, amortYears: 25, termM: 60,
    debtYield: 0.09, points: 0.006, recourse: true, prepay: "stepdown", prepayM: 36,
    // The loose ongoing covenant is the community bank's real product: they do
    // not re-appraise you every quarter, they watch the payment arrive. The
    // sizing tests above are unchanged — this is the leash, not the cheque.
    minDSCR: 1.15, maxLTV: 0.82, maxLoan: 6_000_000,
    // bank balance-sheet paper: periodic collateral re-evaluation and an LTV test (OCC Comptroller's Handbook, Commercial Real Estate Lending) [S~]
    ltvMaintenance: true,
  },
  /**
   * WHY THE REGIONAL NO LONGER STRICTLY DOMINATES THE HOMETOWN BANK.
   *
   * Measured at game start over 1,464 real listings: First Harbor won the
   * financing pick on ZERO of them, in every size band. The 25-year Alden
   * sheet beat it on rate, interest-only, advance, term, hold size AND
   * recourse simultaneously — a strictly dominated product, which is why the
   * lender choice never felt like a choice. Two facts about the actual market
   * were missing, and both are restored below rather than any number tuned:
   *
   * 1. BANK PAPER IS RECOURSE. A bank's portfolio CRE loan carries a personal
   *    guarantee — community and regional alike. Non-recourse money is
   *    institutional money: the life company, the conduit, the debt fund.
   *    Alden was writing $2M non-recourse at 72%, which is a product that
   *    does not exist anywhere. Now both banks sign you personally, and the
   *    way to keep your name off the paper is the way it is in life — good
   *    product to Pelican, $10M+ to the conduit, or Cordage's spread.
   *
   * 2. A REGIONAL'S CRE DESK HAS A MINIMUM. They will not get out of bed for
   *    a loan under a couple of million — the underwriting costs the same and
   *    the yield does not cover it. $1-3M minimums are standard; $2.5M is the
   *    middle of that band. Under it, the hometown bank IS the market, which
   *    is what "small checks" on its blurb has claimed all along.
   *
   * And the covenants now say what the blurb says. Alden was described as
   * "covenant-happy" while carrying the same 1.25 ongoing DSCR trigger as
   * Harbor; it now trips its sweep at 1.30. Harbor drops to 1.15 — a
   * community bank does not mark you to market, it cares whether the payment
   * arrives, and forbearance for its friends is already in the engine
   * (crunchEase). So the bank choice is now the real one: more proceeds on a
   * tighter leash, or fewer on a looser one.
   */
  {
    id: "savings", label: "Alden Savings & Trust · 7 yr, 30-yr am", lender: "Alden Savings & Trust",
    blurb: "The regional. Bigger checks, covenant-happy, recourse like every bank — and they tighten fast when the cycle turns.",
    floating: false, ioM: 24, amortYears: 30, termM: 84,
    debtYield: 0.085, points: 0.008, recourse: true, prepay: "stepdown", prepayM: 48,
    minDSCR: 1.30, maxLTV: 0.85, minLoan: 2_500_000, maxLoan: 25_000_000,
    // bank balance-sheet paper: periodic collateral re-evaluation and an LTV test (OCC Comptroller's Handbook, Commercial Real Estate Lending) [S~]
    ltvMaintenance: true,
  },
  {
    // the 25-year sheet: same desk, sharper rate, faster paydown
    id: "savings25", label: "Alden Savings & Trust · 7 yr, 25-yr am · −25bps", lender: "Alden Savings & Trust",
    blurb: "Faster paydown buys a sharper rate. Less cash flow, more equity, and the bank sleeps better than you do.",
    floating: false, ioM: 36, amortYears: 25, termM: 84,
    debtYield: 0.085, points: 0.008, recourse: true, prepay: "stepdown", prepayM: 48,
    minDSCR: 1.30, maxLTV: 0.85, minLoan: 2_500_000, maxLoan: 25_000_000,
    // bank balance-sheet paper: periodic collateral re-evaluation and an LTV test (OCC Comptroller's Handbook, Commercial Real Estate Lending) [S~]
    ltvMaintenance: true,
  },
  {
    id: "pelican", label: "Pelican Life Insurance · 15 yr, 30-yr am", lender: "Pelican Life Insurance",
    blurb: "Life-company money: the cheapest debt in town, for well-kept product only. Low leverage, long memory, brutal to leave early.",
    floating: false, ioM: 24, amortYears: 30, termM: 180,
    debtYield: 0.095, points: 0.008, recourse: false, prepay: "yieldmaint", prepayM: 144,
    // WELL-KEPT, NOT NEW. Life-company money wants quality — a good building,
    // or a standard one kept up, at a quarter point more. "Good only" made
    // the desk furniture: 5% of a generated city's stock grades good.
    // LOW LEVERAGE IS THE LIFE COMPANY'S WHOLE BOOK (2026-11-18). Its sheet
    // read 0.80, so with desks lending to policy (#813) Pelican wrote 62-74%
    // of value — a bank's leverage at an insurer's coupon. Life companies'
    // new commercial mortgage commitments average ~55-62% loan-to-value
    // (ACLI quarterly commercial mortgage commitment survey, 1990s-2020s
    // range), with program maximums of 65-70% on the best paper [S~]. The
    // ceiling the desk writes to is this less three points: 65%.
    minDSCR: 1.30, maxLTV: 0.68, minLoan: 4_000_000, minCondition: "standard",
    // life-company mortgages carry no ongoing financial maintenance covenant; LTV is an underwriting test (ACLI commercial mortgage practice) [S~]
    ltvMaintenance: false,
  },
  {
    id: "conduit", label: "Meridian Street conduit · 10 yr, 5 yr IO", lender: "Meridian Street Capital",
    blurb: "The CMBS desk. Sharp pricing on big loans, five interest-only years — and the window slams shut the day markets wobble.",
    floating: false, ioM: 60, amortYears: 30, termM: 120,
    debtYield: 0.08, points: 0.010, recourse: false, prepay: "yieldmaint", prepayM: 108,
    minDSCR: 1.15, maxLTV: 0.85, minLoan: 10_000_000, window: true,
    // CMBS loan agreements test DSCR / debt yield as cash-management triggers, not an LTV maintenance covenant (Moody's / Trepp CMBS primers) [S~]
    ltvMaintenance: false,
  },
  /**
   * FLOATING PAPER ON STABILISED BUILDINGS — the bank floater and the agency
   * ARM. Floating is not only bridge money: a bank's balance-sheet CRE book is
   * mostly floating (SOFR plus a spread, often swapped), and the agencies run
   * floating-rate programs for apartments. What the borrower buys is the
   * short index instead of the loan index — no term premium (see
   * Econ.shortIndex) — and the freedom to leave: bank floaters prepay at par.
   * What they pay for it is the rate risk: the loan is SIZED at the cap
   * strike rather than today's coupon (every floating desk underwrites the
   * stressed rate — see sizeRest), and the agency requires a cap at closing.
   * The spread is the desk's own cost, matched to the short rate (pricing.ts
   * liveSpread): whether floating pays is the path of the policy rate, which
   * is the point of the choice.
   */
  {
    id: "harborFloat", label: "First Harbor Bank · 5 yr floating, 25-yr am", lender: "First Harbor Bank",
    blurb: "The hometown bank's floater: the short index plus a spread, prepay at par, recourse. Cheaper when rates fall, dearer when they don't.",
    floating: true, ioM: 12, amortYears: 25, termM: 60,
    debtYield: 0.09, points: 0.006, recourse: true, prepay: "open", prepayM: 0,
    minDSCR: 1.15, maxLTV: 0.82, maxLoan: 6_000_000,
    // bank balance-sheet paper: periodic collateral re-evaluation and an LTV test (OCC Comptroller's Handbook, Commercial Real Estate Lending) [S~]
    ltvMaintenance: true,
  },
  {
    id: "savingsFloat", label: "Alden Savings & Trust · 5 yr floating, 30-yr am", lender: "Alden Savings & Trust",
    blurb: "The regional's floater. Bigger checks off the short index, open to prepay, the same tight covenant — and the same rate risk.",
    floating: true, ioM: 24, amortYears: 30, termM: 60,
    debtYield: 0.085, points: 0.008, recourse: true, prepay: "open", prepayM: 0,
    minDSCR: 1.30, maxLTV: 0.85, minLoan: 2_500_000, maxLoan: 25_000_000,
    // bank balance-sheet paper: periodic collateral re-evaluation and an LTV test (OCC Comptroller's Handbook, Commercial Real Estate Lending) [S~]
    ltvMaintenance: true,
  },
  {
    // Written through Meridian's licensed agency desk (a DUS/Optigo seller-
    // servicer is a bank's agency shop, not the agency itself) and sold on.
    // Unlike the conduit it does not close in a crunch: the agencies are the
    // apartment market's lender of last resort, which is why they wrote most
    // of the multifamily paper in 2009-10.
    id: "agencyArm", label: "Keystone agency ARM · 10 yr floating, apartments", lender: "Keystone Agency Finance",
    blurb: "Agency floating money for apartments only: non-recourse, ten years, a cap at closing, 1% to leave after year one.",
    floating: true, ioM: 12, amortYears: 30, termM: 120,
    debtYield: 0.075, points: 0.010, recourse: false, prepay: "stepdown", prepayM: 12,
    minDSCR: 1.15, maxLTV: 0.85, minLoan: 1_000_000, classes: ["multifamily"],
    // Fannie Mae DUS / Freddie Optigo: LTV is an origination and supplemental-loan test (Fannie Mae Multifamily Selling & Servicing Guide) [S~]
    ltvMaintenance: false,
  },
  {
    // The agency's fixed program — the 10-year DUS/Optigo loan, the most
    // common apartment mortgage in the country. Priced inside the conduit,
    // sized to coverage, yield maintenance to nearly the end.
    id: "agencyFixed", label: "Keystone agency fixed · 10 yr, 30-yr am, apartments", lender: "Keystone Agency Finance",
    blurb: "The agency's ten-year fixed loan for apartments: non-recourse, the cheapest long money a flats owner can get, and open through a crunch.",
    floating: false, ioM: 24, amortYears: 30, termM: 120,
    debtYield: 0.07, points: 0.010, recourse: false, prepay: "yieldmaint", prepayM: 114,
    minDSCR: 1.15, maxLTV: 0.85, minLoan: 1_000_000, classes: ["multifamily"],
    // Fannie Mae DUS / Freddie Optigo: LTV is an origination and supplemental-loan test (Fannie Mae Multifamily Selling & Servicing Guide) [S~]
    ltvMaintenance: false,
  },
  {
    // The second insurer: a little more leverage than Pelican, a shorter
    // term, the same appetite for well-kept buildings only.
    id: "ashford", label: "Ashford Life & Annuity · 10 yr, 30-yr am", lender: "Ashford Life & Annuity",
    blurb: "A second life company's money: long, fixed and cheap, for buildings that are kept up. A shade more leverage than Pelican, ten years instead of fifteen.",
    floating: false, ioM: 24, amortYears: 30, termM: 120,
    debtYield: 0.09, points: 0.008, recourse: false, prepay: "yieldmaint", prepayM: 108,
    // A shade more leverage than Pelican, still an insurer's: a 70% ceiling,
    // the top of the life companies' program range (see Pelican) [S~].
    minDSCR: 1.25, maxLTV: 0.73, minLoan: 3_000_000, minCondition: "standard",
    // life-company mortgages carry no ongoing financial maintenance covenant; LTV is an underwriting test (ACLI commercial mortgage practice) [S~]
    ltvMaintenance: false,
  },
  {
    // The money-centre bank's balance-sheet loan: big tickets, non-recourse
    // for size, five years fixed. Its hold is the biggest any bank here has.
    id: "bowline", label: "Bowline National Bank · 5 yr, 30-yr am", lender: "Bowline National Bank",
    blurb: "The out-of-town money-centre bank: the biggest bank check in the city, non-recourse on size, priced off its own funding — and gone the week the money markets lock.",
    floating: false, ioM: 24, amortYears: 30, termM: 60,
    debtYield: 0.085, points: 0.0075, recourse: false, prepay: "stepdown", prepayM: 36,
    minDSCR: 1.20, maxLTV: 0.80, minLoan: 8_000_000, maxLoan: 120_000_000,
    // bank balance-sheet paper: periodic collateral re-evaluation and an LTV test (OCC Comptroller's Handbook, Commercial Real Estate Lending) [S~]
    ltvMaintenance: true,
  },
  {
    id: "cordage", label: "Cordage Debt Partners · 3 yr, floating IO", lender: "Cordage Debt Partners",
    blurb: "The debt fund. They will lend on anything, at a price, in any market. The price is the point.",
    floating: true, ioM: 36, amortYears: 30, termM: 36,
    debtYield: 0.055, points: 0.020, recourse: false, prepay: "open", prepayM: 0,
    minDSCR: 0.90, maxLTV: 0.92, bridge: true,
    // transitional lender: re-margins against value during the term — the loan is sized on a business plan it watches (debt-fund bridge practice) [S~]
    ltvMaintenance: true,
  },
  {
    id: "mezz", label: "Cordage mezzanine · behind the senior", lender: "Cordage Debt Partners",
    blurb: "Stacks to 85%. The coupon is why nobody does this twice.",
    floating: false, ioM: 120, amortYears: 30, termM: 84,
    debtYield: 0.055, points: 0.025, recourse: false, prepay: "stepdown", prepayM: 48,
    // stated for completeness — no h.loan covenant test runs on a junior note (serviceMezz) [M]
    ltvMaintenance: true,
    mezz: true, minDSCR: 1.00, maxLTV: 0.95,
  },
  {
    // Land has no income, so nobody else on this street will touch it. Small,
    // short, recourse — the hometown bank doing a favor it expects returned.
    id: "land", label: "First Harbor land loan · 3 yr, recourse", lender: "First Harbor Bank",
    blurb: "The only money that will look at dirt. Half the price, and you sign for it.",
    floating: true, ioM: 36, amortYears: 30, termM: 36,
    debtYield: 0, points: 0.015, recourse: true, prepay: "open", prepayM: 0,
    minDSCR: 0, maxLTV: 0.70,
    // dirt's only covenant: no income to cover, so value is the test (see the land-loan note in tickLoan) [S~]
    ltvMaintenance: true,
  },
  {
    // The community bank that grew on construction: further on dirt than the
    // hometown bank, a shorter leash, and it wants to fund the building too.
    id: "tideLand", label: "Tidewater land & development loan · 2 yr, recourse", lender: "Tidewater Community Bank",
    blurb: "Further on dirt than anyone else in town, and cheaper than it should be. They want the construction loan next.",
    floating: true, ioM: 24, amortYears: 30, termM: 24,
    debtYield: 0, points: 0.012, recourse: true, prepay: "open", prepayM: 0,
    minDSCR: 0, maxLTV: 0.75,
    // dirt's only covenant: no income to cover, so value is the test (see the land-loan note in tickLoan) [S~]
    ltvMaintenance: true,
  },
];

/**
 * WHAT THE MONEY COSTS A YEAR, ALL IN. The coupon is not the price of a
 * loan: two points at the table on three-year paper is 67bp a year, a cap
 * on floating paper is another 40, and a sheet that reads 4.10 over is not
 * cheaper than one at 1.70 over because it advances more. The refinance
 * table sorted by "what reaches your account", so the debt fund — which
 * advances the most and costs the most — sat on top of every list, and a
 * player who read the top line took bridge money on a stabilised building.
 * Points and the cap premium are spread over the hold the paper actually
 * runs (its term, or seven years, whichever is shorter).
 */
export function allInCostPct(p: LoanProduct, ratePct: number): number {
  const holdYrs = Math.max(1, Math.min(7, p.termM / 12));
  const capPrem = p.floating ? CAP_PREMIUM_PCT : 0;
  return +(ratePct + (p.points + capPrem) * 100 / holdYrs).toFixed(2);
}

/**
 * THE DESK'S OWN ADVICE, in a line. Given every quote on a building and what
 * the borrower needs (the payoff on a refinance; nothing on a purchase), the
 * cheapest permanent desk that reaches it — and when the most money on the
 * table is bridge money on a building that is already let, what that costs.
 */
export function deskAdvice(
  quotes: { id: string; label: string; lender: string; maxProceeds: number; allInPct: number; bridge?: boolean; available: boolean }[],
  need: number, stabilised: boolean,
): string | undefined {
  const live = quotes.filter((q) => q.available && q.maxProceeds > 0);
  if (!live.length) return undefined;
  const perm = live.filter((q) => !q.bridge).sort((a, b) => a.allInPct - b.allInPct);
  const reach = perm.find((q) => q.maxProceeds >= need);
  const most = [...live].sort((a, b) => b.maxProceeds - a.maxProceeds)[0];
  const parts: string[] = [];
  if (reach) parts.push(`Cheapest money that ${need > 0 ? "clears the payoff" : "will write it"}: ${reach.lender} at ${reach.allInPct.toFixed(2)}% all in.`);
  else if (perm.length) parts.push(`No permanent desk reaches ${need > 0 ? "the payoff" : "it"}; ${perm[0].lender} is the cheapest at ${perm[0].allInPct.toFixed(2)}% all in.`);
  if (most.bridge && stabilised && reach && most.id !== reach.id) {
    const extra = most.maxProceeds - reach.maxProceeds;
    parts.push(`${most.lender} offers ${usdM(extra)} more — bridge money on a building that is already let, at ${(most.allInPct - reach.allInPct).toFixed(2)} points a year more for all of it, with a balloon in ${Math.round((PRODUCTS.find((p) => p.id === most.id)?.termM ?? 36) / 12)} years.`);
  }
  return parts.length ? parts.join(" ") : undefined;
}

/**
 * WILL THIS DESK LOOK AT A BUILDING IN THIS STATE? A gate of "good" admits
 * good; a gate of "standard" admits good and standard. Worn and obsolete
 * buildings go to the banks and the debt fund, as they do in life.
 */
export function conditionOk(p: LoanProduct, condition: string | undefined, spec?: number): boolean {
  if (!p.minCondition) return true;
  // ...NOR A VALUE-ENGINEERED ONE, however new. A life company is buying a
  // fifteen-year stream and underwrites the building it will still be lending
  // on in year fifteen: short-life plant and a weak tenant pool are exactly
  // what it is paid not to hold. Value bones go to the banks, the conduit and
  // the debt funds, as institutional-grade-only lending works in life.
  // BUILD_CLASS_PLAN.md.
  if (spec !== undefined && buildTier(spec).key === "value") return false;
  if (condition === undefined) return true;
  if (p.minCondition === "good") return condition === "good";
  return condition === "good" || condition === "standard";
}

/**
 * THE MINIMUM CHEQUE, IN THIS TOWN'S MONEY. A desk's minimum is a fact about
 * its cost of underwriting against the yield on the loan, and it is written
 * for the buildings the desk actually sees: a regional in a city of $1M
 * buildings writes $750K loans or writes nothing. Scaled by the town's
 * median built value over the reference (`loanScale`), floored so a desk
 * never underwrites a loan smaller than the file costs.
 */
/**
 * THE HOLD SIZE, IN THIS TOWN'S MONEY. The $6M/$25M constants were written for
 * the standard City in its opening year: scaled by island area (a Great City
 * desk holds more) and carried at the town's inflation since — a desk whose
 * limit was $25M when the building was $30M does not still say $25M when the
 * same building is $150M eighty years later.
 */
export function holdMaxOf(s: GameState, p: LoanProduct): number | undefined {
  return p.maxLoan ? Math.round(p.maxLoan * sizeAreaScale(s) * (s.econ?.cpi ?? 1)) : undefined;
}

export function loanMin(s: GameState, p: LoanProduct): number {
  if (!p.minLoan) return 0;
  const scale = s.loanScale ?? 1;
  const floor = p.window ? 1_000_000 : p.lender === "Pelican Life Insurance" || p.lender === "Ashford Life & Annuity" ? 750_000 : 500_000;
  return Math.max(floor, Math.round(p.minLoan * scale / 50_000) * 50_000);
}

/**
 * Is this desk's window open at all today? The conduit is the one that closes
 * outright: securitization needs buyers for the bonds, and in a crunch or a
 * recession there are none, at any price. Banks tighten instead of closing —
 * the existing credit-cycle machinery already cuts their advance rates.
 */
export function windowOpen(s: GameState, p: LoanProduct): boolean {
  // A desk with no capital behind it is not "tightening" — it is shut, and a
  // failed one is a receiver with a phone that nobody answers. This is the
  // difference between a credit crunch that happens TO the city and one that
  // happens AT a named institution you could have watched coming.
  if (lenderAppetite(s, p.lender) < 0.12) return false;
  if (!p.window) return true;
  // A NATIONAL MARKET, NOT A LOCAL ONE (2026-10-13). This also shut whenever
  // the town's own phase read "recession", so a city with a busy local cycle
  // had no CMBS for 63% of a century — securitisation closed in 2008-09 and
  // for a few months of 2020, not when one metro's payrolls dipped. The
  // credit window already reads local payrolls and the national labour
  // market; it alone decides.
  // ...AND IT HAS TO BE THE NATIONAL WINDOW (2026-10-14). `creditIdx` is the
  // town's, read off the town's payrolls, so the "national market" above was
  // still a local one: measured over four 100-year towns the conduit was shut
  // 10-58% of all months. The bond buyers read the country (`creditNat`,
  // tickNation), and they leave only in a crisis: securitisation shut in
  // 2008Q4-2010 and for a quarter of 2020, briefly in 1998 — about one month
  // in twenty over three decades — and stayed open through 1991 and 2001.
  // 0.6 on the national window is unemployment up about three points in a
  // year (2008, 2020, 1974-75, 1982), or a panic.
  return (s.econ.nat?.creditNat ?? s.econ.creditIdx ?? 1) >= 0.6;
}

// ------------------------------------------------------- lender relationships
/**
 * THE FILE AT EACH DESK: a score by desk, 0-100, that quiet performing paper
 * builds and a tripped covenant or a notice sours. A desk that has never seen
 * the borrower reads 20. It no longer prices the coupon (competitor rebuild
 * step 9.08b: the record below does, for every borrower); it still earns the
 * advance (`relAdvance`), the hometown bank's slack in a crunch, and the
 * desk's patience with an extension (`deskWillExtend`).
 *
 * ONE FILE, WHOEVER THE BORROWER (step 9.08a). The player's lives on
 * `s.lenderRel`, a firm's on `r.lenderRel` (rivalDebt.ts rivalRelOf); both
 * are read and moved by the functions below.
 */
export function relOn(file: Record<string, number> | undefined, lender: string): number {
  return file?.[lender] ?? 20;
}
export function lenderRelOf(s: GameState, lender: string): number {
  return relOn(s.lenderRel, lender);
}

// ------------------------------------------------- the borrower's credit record
/**
 * THE RECORD PRICES THE NAME (competitor rebuild step 9.08b; BANKING.md §5).
 * A desk's sheet already carries the expected loss of its average borrower
 * (lenders.ts deskPricing, `el`). What a borrower's name adds or takes off is
 * the expected loss of THIS borrower against that average — the standard
 * expected-loss price, a year's default probability times the loss given
 * default (Basel II, BCBS 2006, the IRB expected loss: EL = PD × LGD) [S]:
 *
 *   adj  = (PD_b − PD̄) · LGD̂ / T̄          points a year, + is wider
 *   PD_b = (d_b + 2·PD̄) / (n_b + 2)        the borrower's loans that defaulted,
 *                                           shrunk to the book by two
 *                                           pseudo-loans at its rate (Laplace) [D]
 *
 *  - PD̄ is the town's book: loans that defaulted over loans closed, every
 *    named borrower's (the player's, the firms', the private owners'), so the
 *    sheet's average borrower is the book's [D];
 *  - LGD̂ is the book's realised loss given default: what the desks charged
 *    off over what was owed when the defaults were resolved, the cures at no
 *    loss (Basel's workout LGD), shrunk the same way to LGD_PRIOR [D];
 *  - T̄ is the book's average term at closing, years: a loan's default
 *    probability is over its life, the coupon is a year's [D].
 *
 * A stranger (no loans) pays the sheet; a long clean record earns up to the
 * book's own expected loss a year back (n·PD̄/(n+2) → PD̄); a default prices
 * as the loss it was. It replaces the relationship curve (REL_MAX, a cap by
 * desk kind set by eye [K]): a name is priced for the losses it brings, the
 * same at every desk, because every desk reads the same disclosures — the
 * sponsor's schedule of past defaults, deeds in lieu and foreclosures that
 * every commercial loan application asks for.
 */
/**
 * The loss given default the book is shrunk to before it has resolved any:
 * the Foundation IRB's minimum LGD for an exposure secured by commercial real
 * estate, 35% (Basel II, BCBS 2006, ¶295; 20% after the 2017 revision) [S].
 */
export const LGD_PRIOR = 0.35;
/** Laplace's two pseudo-observations at the prior (the rule of succession) [D]. */
const PSEUDO = 2;
/**
 * WHAT COUNTS AS A DEFAULT: ninety days past due on a payment the loan owes
 * (a coupon, or the balloon), or a loan the desk resolves at a loss — a deed
 * handed back, a foreclosure, a short sale, a discounted payoff — whatever
 * came first (Basel II ¶452-453: 90 days past due, or "unlikely to pay",
 * which includes a sale of the credit at a material loss) [S]. A tripped
 * covenant with the payments current is not one.
 */
export const DEFAULT_DPD_M = 3;
export function creditBookOf(s: GameState): NonNullable<GameState["creditBook"]> {
  return (s.creditBook ??= { loans: 0, termM: 0, defaults: 0, resolved: 0, ead: 0, loss: 0 });
}
/** A loan closed: on the borrower's record (made if absent; none for a borrower nobody prices) and the town's. */
export function noteLoanClosed(s: GameState, rec: CreditRecord | undefined, termM: number): CreditRecord {
  const r = rec ?? { loans: 0, defaults: 0 };
  r.loans += 1;
  const b = creditBookOf(s);
  b.loans += 1;
  b.termM += Math.max(1, termM);
  return r;
}
/** A loan defaulted (once until it cures): the loan's flag, the borrower's record and the town's. */
export function noteLoanDefault(s: GameState, rec: CreditRecord | undefined, loan: { dflt?: true }): CreditRecord | undefined {
  if (loan.dflt) return rec;
  loan.dflt = true;
  const r = rec ?? { loans: 0, defaults: 0 };
  r.defaults += 1;
  creditBookOf(s).defaults += 1;
  return r;
}
/**
 * A default resolved: what was owed (the desk's share of it) and what the
 * desk lost on it. A cure resolves at no loss and clears the loan's flag, so
 * a loan that defaults again counts again; a loan resolved at a loss that
 * had not yet counted as a default counts now.
 */
export function noteResolved(s: GameState, rec: CreditRecord | undefined, loan: { dflt?: true }, ead: number, loss: number, cure = false): CreditRecord | undefined {
  let r = rec;
  if (!cure) r = noteLoanDefault(s, rec, loan);
  else if (!loan.dflt) return rec;
  else delete loan.dflt;
  if (!(ead > 0)) return r;
  const b = creditBookOf(s);
  b.resolved += 1;
  b.ead += ead;
  b.loss += Math.max(0, Math.min(ead, loss));
  return r;
}
/** The book's realised loss given default, shrunk to LGD_PRIOR by two pseudo-defaults of its average size. */
export function bookLgd(s: GameState): number {
  const b = s.creditBook;
  if (!b || !(b.resolved > 0) || !(b.ead > 0)) return LGD_PRIOR;
  const avg = b.ead / b.resolved;
  return (b.loss + PSEUDO * LGD_PRIOR * avg) / (b.ead + PSEUDO * avg);
}
/** The record's price, points a year: + is wider than the sheet, − inside it. */
export function recordSpread(s: GameState, rec: CreditRecord | undefined): number {
  const b = s.creditBook;
  if (!rec || !(rec.loans > 0) || !b || !(b.loans > 0)) return 0;
  const pdBar = b.defaults / b.loans;
  const pd = (rec.defaults + PSEUDO * pdBar) / (rec.loans + PSEUDO);
  const T = b.termM / b.loans / 12;
  return +(100 * (pd - pdBar) * bookLgd(s) / Math.max(1 / 12, T)).toFixed(4);
}
/** The same, as a discount (points off the sheet; negative is a surcharge) — the player's by default. */
export function creditDiscount(s: GameState, rec: CreditRecord | undefined = s.creditRec): number {
  const v = recordSpread(s, rec);
  return v === 0 ? 0 : -v;
}
export function relDiscount(s: GameState, p: LoanProduct): number {
  return relDiscountAt(s, p, s.creditRec);
}
/**
 * The record's discount on one sheet, for a borrower whose record is `rec`:
 * nothing on window paper, the private sheet or mezz (which price the deal,
 * not the name).
 */
export function relDiscountAt(s: GameState, p: LoanProduct, rec: CreditRecord | undefined): number {
  if (p.window || p.id === "cordage" || p.id === "mezz") return 0;
  // THE BORROWER'S OWN RECORD, OR NONE (2026-12-12). This called
  // creditDiscount(s, rec), whose `rec` defaults to the player's record, so a
  // firm with no record of its own (one that had never borrowed: `rec`
  // undefined) was priced on the player's: a player with a clean record
  // handed a first-time firm its discount. A borrower with no record pays the
  // sheet (recordSpread of none is 0), as recordSpreadOf says.
  const v = recordSpread(s, rec);
  return v === 0 ? 0 : -v;
}
export function bumpLenderRel(s: GameState, lender: string | undefined, amt: number) {
  if (!lender) return;
  s.lenderRel = bumpFile(s.lenderRel, lender, amt);
}
/** Move one borrower's file at one desk, inside 0-100; returns the file (made if absent). */
export function bumpFile(file: Record<string, number> | undefined, lender: string, amt: number): Record<string, number> {
  const f = file ?? {};
  f[lender] = Math.max(0, Math.min(100, relOn(f, lender) + amt));
  return f;
}

/**
 * FULL ON A NAME, FULL ON A CLASS.
 *
 * A credit committee runs two concentration tests that no amount of coverage
 * can argue with. The single-name test: one borrower cannot be more than a
 * fixed share of the book, so a desk that already holds a tenth of its book
 * against you has almost nothing left to write you regardless of the deal.
 * The class test, read off the mortgage record ledger.ts keeps: a bank whose
 * paper in this town is already half office does not want your office loan at
 * par, however good it is. Neither is a wall — proceeds taper, the quote says
 * why, and the answer is what it is in life: go to the desk that is NOT full.
 */
/**
 * THE SINGLE-NAME LIMIT, as a share of the desk's book — one borrower, every
 * loan. A bank's house limit sits inside its legal lending limit; a life
 * company's allocation committee is tighter still; a conduit sells the loans
 * and a fund raised its money to make big bets. The same limit applies to
 * every borrower the engine runs — the player's quotes (`concentrationRoom`)
 * and the street's mortgage record (ledger.ts) — because a credit committee
 * does not ask whose name it is before asking how much of the book it is.
 */
export function singleNameCap(kind: string | undefined): number {
  // A NATIONAL BOOK IS NOT A TOWN BOOK (2026-10-14). The life company and the
  // conduit lend into this town out of balance sheets the size of the country;
  // what the game carries for them is their slice of this market. Their
  // single-name limits bind against the whole general account — a life
  // company writes a $150M loan on one tower without its committee blinking —
  // so measured against the slice they are generous, like the fund's. A bank
  // is local, and its limit is its own book.
  return kind === "bank" ? 0.12 : kind === "life" ? 0.30 : kind === "conduit" ? 0.30 : 0.35;
}

/**
 * THE MOST ONE DESK MAY HOLD AGAINST ONE BORROWER, in dollars — every loan,
 * the mortgages, the line and the construction loans together.
 *
 * A BANK'S LIMIT IS ITS CAPITAL'S, NOT ITS BOOK'S (2026-11-06). The legal
 * lending limit (12 CFR 32.3(a)(1), and the state rules modelled on it) is
 * 15% of the bank's capital and surplus to one borrower; the further 10% of
 * 32.3(a)(2) needs readily marketable collateral, which real estate is not.
 * The limit had been 12% of the BOOK: at an 11% capital ratio that is more
 * than a whole bank's capital on one name, and measured on main (seed 11)
 * the hometown bank held 0.6-1.4x its capital against single firms from year
 * three, until one firm's failure wrote off $262M against $149M of capital.
 * A bank whose capital is impaired has no limit left, which is the law too.
 * The national books (life, conduit, fund) are limited against balance
 * sheets the game does not carry, so theirs stays a share of their slice.
 *
 * [S: 12 U.S.C. 84(a)(1) and 12 CFR 32.3(a) — loans to one borrower "may not
 * exceed 15 percent of the bank's or savings association's capital and
 * surplus", plus 10 percent more only if fully secured by readily marketable
 * collateral.]
 */
export const LEGAL_LENDING_LIMIT = 0.15;
/**
 * A BANK IS MORE THAN ITS CRE BOOK (2026-11-12). A desk's `capital` here is
 * what stands behind its commercial real estate loans in this town; the
 * legal limit is on the WHOLE bank's capital, which also stands behind its
 * home mortgages, business loans and securities. Community banks held
 * nonfarm nonresidential ($571.4B) and construction ($156.2B) loans against
 * $2,698.3B of total assets at the end of 2023 — 27% (FDIC Quarterly 2024
 * vol. 18 no. 1, Table II-B) [S]. The whole bank's capital is the CRE desk's
 * over that share. Read on its CRE capital the hometown bank's limit was
 * ~$0.9M a borrower, and its CRE book 900% of its capital, three times the
 * 300% at which the 2006 interagency guidance flags a concentration; read
 * on the whole bank, ~245%. (Losses still fall on the CRE desk's capital.)
 */
export const BANK_CRE_SHARE = 0.27;
export function nameLimit(l: { name?: string; kind?: string; book: number; capital: number }, book = l.book): number {
  // A NATIONAL DESK'S LIMIT IS ITS PARENT'S (parentOf, 2026-12-05): the legal
  // limit is 15% of the whole national bank's capital, and a CMBS pool's
  // largest loans run to a tenth of a $1B pool — both far past any one
  // borrower in this town. What binds such a desk here is the capital its
  // parent allocates (lenders.ts), not its slice.
  if (l.name && parentOf(l.name)) return Infinity;
  if (l.kind === "bank") return LEGAL_LENDING_LIMIT * Math.max(0, l.capital) / BANK_CRE_SHARE;
  return Math.max(0, book) * singleNameCap(l.kind);
}

export function concentrationRoom(s: GameState, p: LoanProduct, klass?: string): { mult: number; capRoom: number; why?: string } {
  const l = lenderByNameLocal(s, p.lender);
  if (!l || l.book <= 0) return { mult: 1, capRoom: Infinity };
  const capRoom = Math.max(0, nameLimit(l) - l.yours);
  let mult = 1; let why: string | undefined;
  // The class test is a local balance sheet's: a national lender's property-
  // type allocation is set across the country, where this town's office
  // paper is a rounding error (see singleNameCap).
  if (klass && klass !== "land" && l.classBook && l.kind === "bank") {
    const tot = Object.values(l.classBook).reduce((a, b) => a + b, 0);
    // A DESK IN AN APARTMENT TOWN IS AN APARTMENT LENDER. The cap was a flat
    // 45% of the book in one class, and in a city whose stock is half flats
    // every bank sat over it from the first month and took a slice off every
    // apartment loan for ever — "First Harbor is already 48% multifamily
    // against a 45% limit", on a town that is 48% multifamily. A
    // concentration is a book that leans further into a class than the town
    // it lends to; the cap is the kind's floor or a quarter over the town's
    // own mix, whichever is higher.
    const stock = s.econ.stock;
    const stockTot = stock ? Object.values(stock).reduce((a, b) => a + b, 0) : 0;
    const townShare = stock && stockTot > 0 ? (stock[klass as keyof typeof stock] ?? 0) / stockTot : 0;
    const kindCap = l.kind === "bank" ? 0.45 : l.kind === "life" ? 0.55 : l.kind === "conduit" ? 0.65 : 1;
    const classCap = Math.min(0.95, Math.max(kindCap, townShare * 1.25));
    const share = tot > 0 ? (l.classBook[klass] ?? 0) / tot : 0;
    if (tot > 40_000_000 && classCap < 1 && share > classCap) {
      const over = (share - classCap) / Math.max(0.05, 1 - classCap);
      mult = Math.max(0.35, 1 - 0.8 * over);
      why = `${p.lender} is already ${(share * 100).toFixed(0)}% ${klass} in this town against a `
        + `${(classCap * 100).toFixed(0)}% concentration limit — they are full, and new ${klass} paper gets a haircut`;
    }
  }
  return { mult, capRoom, why };
}
// lenders.ts imports PRODUCTS from this file; resolve the lender locally to
// keep the existing one-way import for data and functions both.
function lenderByNameLocal(s: GameState, name: string) {
  return s.lenders?.find((l) => l.name === name);
}

/**
 * PAPER NOBODY QUOTES YOU, BUT WHICH EXISTS. Two kinds of loan were written on
 * the Cordage bridge sheet because there was nowhere else to put them: the
 * construction lender's mini-perm at delivery, and private paper from a firm
 * on the street. Both carried `product: "cordage"` with a different holder, so
 * a mini-perm held by Alden read as "already on private paper" to the private
 * borrow desk (and was never offered a private takeout), and every reader of
 * the product's terms saw a 4.10 bridge spread on a loan written at 2.10.
 * They are named for what they are now. Not on any desk's sheet — `PRODUCTS`
 * is what a borrower can ask for — but `productById` knows them.
 *
 * [K: judgement, no source found — terms set by eye, as for PRODUCTS.]
 */
export const INTERNAL_PRODUCTS: LoanProduct[] = [
  {
    id: "miniperm", label: "Construction takeout · 5 yr mini-perm", lender: CONSTRUCTION_LENDER,
    blurb: "The construction lender rolling its own facility at delivery: interest-only while it fills, five years to stabilise it.",
    floating: true, ioM: 24, amortYears: 30, termM: 60,
    debtYield: 0.07, points: 0, recourse: false, prepay: "open", prepayM: 0,
    minDSCR: 1.05, maxLTV: 0.9,
    // the construction bank rolling its own facility: bank paper, re-appraised and tested (OCC Comptroller's Handbook, Commercial Real Estate Lending) [S~]
    ltvMaintenance: true,
  },
  {
    id: "private", label: "Private paper · a firm on the street", lender: "Cordage Debt Partners",
    blurb: "Short, expensive, interest-only money from a named firm — the cheque that clears when the desks will not.",
    floating: true, ioM: 18, amortYears: 30, termM: 18,
    debtYield: 0.05, points: 0.02, recourse: false, prepay: "open", prepayM: 0,
    minDSCR: 0.9, maxLTV: 0.92, bridge: true,
    // transitional lender: re-margins against value during the term — the loan is sized on a business plan it watches (debt-fund bridge practice) [S~]
    ltvMaintenance: true,
  },
];
/** Paper underwritten on a building's income — everything but the land loans, which lend on the dirt. */
export const onIncome = (p: LoanProduct): boolean => lossClassOf(p) !== "land";
export const productById = (id: string): LoanProduct =>
  PRODUCTS.find((p) => p.id === id) ?? INTERNAL_PRODUCTS.find((p) => p.id === id) ?? PRODUCTS[0];

/** Paper written by a firm on the street rather than a desk — today's id, or the old Cordage-sheet form. */
export function isPrivatePaper(l: { product: string; holder?: string }): boolean {
  if (l.product === "private") return true;
  return l.product === "cordage" && !!l.holder && !PRODUCTS.some((p) => p.lender === l.holder);
}
/**
 * WHO HOLDS THIS PAPER. A loan's product names a desk, but the balance can sit
 * elsewhere: a construction takeout is written on the "cordage" mini-perm
 * terms while the construction lender that carried the job keeps it. Reading
 * the product's desk named one lender in the arrears notice and another in
 * the workout filing for the same loan, and credited the relationship to a
 * desk that never lent.
 */
export const loanLender = (l: { holder?: string; product: string }): string => l.holder ?? productById(l.product).lender;

/**
 * DOES THIS NOTE CARRY AN LTV TEST DURING ITS TERM — the paper's own terms
 * (LoanProduct.ltvMaintenance), read through productById so an old save needs
 * no migration; an unknown id falls back to the bank sheet, which tests.
 */
export const ltvTested = (loan: { product: string }): boolean => productById(loan.product).ltvMaintenance;

/**
 * THE BALLOON NOTICE WINDOW — the last year before maturity, the window the
 * attention list already calls "balloon due" (sim.ts, cycleDigest.ts, nextDue.ts).
 * Inside it a desk renews its own paper as a matter of course.
 */
export const BALLOON_NOTICE_M = 12;

/**
 * The cost of closing a refinancing, as a share of the balance, charged on
 * top of the desk's points.
 * [S~] All-in commercial closing costs run 2-6% of the loan (biz2credit,
 * "Commercial refinance hidden costs"), of which origination is 0.25-5% and title
 * about 0.5% (StackSource 2020, "Typical closing costs for a commercial
 * mortgage"). Net of the points the desk already charges, about one point.
 */
export const REFI_FEE = 0.01;

/**
 * WHAT TODAY'S MARKET DOES TO A DESK'S STATED ADVANCE RATE.
 *
 * Two things move it and they move together: the credit window (spreads widen,
 * advance rates come down) and THIS desk's own capital, which is the reason a
 * crunch has a name on it rather than being weather. Both were already in
 * `quote`; they are lifted out here because the street's refinancings have to
 * be underwritten by the same rule the player's are, and a second copy of this
 * arithmetic living in rivals.ts would be the same quantity with two answers.
 */
function usdM(x: number): string {
  return x >= 1e6 ? `$${(x / 1e6).toFixed(x >= 1e7 ? 0 : 1)}M` : `$${Math.round(x / 1e3)}K`;
}

export function advanceFactor(s: GameState, lender: string): number {
  // THE WINDOW IS COUNTED ONCE. This carried `(1 − 0.30 × tight)` as well as
  // the desk's appetite, and when the standards band arrived (the same
  // credit index, moving the sheet itself) a shut window cut the hometown
  // bank twice: 68 − 10 on the sheet, then × 0.86 on the factor, to 50% —
  // against the 58% the band was written to produce, and measured on a full
  // apartment building at 49% of the mark and 2.1x coverage. The window now
  // lives in `statedLtv` (with `ease` for the hometown bank's friends) and
  // this is what its name says: this desk's own balance sheet, as a
  // multiplier on whatever the sheet reads today.
  return appetiteAdvance(lenderAppetite(s, lender));
}

/**
 * UNDERWRITING STANDARDS — the number the Fed's loan-officer survey has been
 * measuring since 1990, as a signed index: −1 is the tightest the market gets,
 * 0 is an ordinary year, +1 is the top of the cycle.
 *
 * WHY IT EXISTS. Measured over six seeds and thirty years of live listings
 * (`pnpm ltvdist`), the best senior advance any desk in town would write sat
 * at 53-62% between the first and third quartile IN EVERY CUT — credit window
 * open or shut, expansion or recession, every era, every class, full or half
 * empty. A stated rate was a constant on a term sheet; the only things that
 * moved it were `advanceFactor` (which can only ever CUT — a credit index
 * above one did nothing) and the coverage tests, which are also constants.
 * So the sheet a borrower was quoted in 2006 was the sheet they were quoted
 * in 2009, and the owner's complaint — "you always get to borrow the same
 * LTV" — was arithmetically exact.
 *
 * WHAT ACTUALLY MOVES A SHEET. Two things, and both are already in the engine
 * as state: whether the capital markets are open (`creditIdx`, which the
 * phase machine drives and the banks' own books drag), and whether the
 * desks in town have capital and margin to lend (`bankApp`, the
 * book-weighted appetite of the live lenders). When both are strong, every
 * desk competes for the same paper by loosening — five points on the advance,
 * a notch off the coverage, a point off the debt-yield floor — which is
 * exactly what 1986, 2006 and 2021 looked like. When either goes, the same
 * desks pull ten to fifteen points and a coverage notch back, and the ones
 * that sell their paper on close outright (`windowOpen`).
 *
 * The cut on the way down is bigger than the stretch on the way up, in every
 * band below, because that asymmetry is the measured shape of the survey:
 * standards tighten in a quarter and loosen over years.
 */
const clampSigned = (x: number) => Math.max(-1, Math.min(1, x));
export function underwritingStandards(s: GameState): number {
  const ci = s.econ.creditIdx ?? 1;
  // CENTRED ON AN ORDINARY YEAR. The index means 1 = an ordinary year
  // (pricing.ts), and in this economy it sits at ~1.06 through an expansion;
  // centring the window at 0.90 read "loose" in three months of four and
  // only got back to "ordinary" in a recession, so the quotes barely moved
  // over the cycle (regional bank 171bp / 72% in expansions, 194bp / 69% in
  // recessions, measured by tools/bankplay.mjs). The Fed's loan-officer
  // survey reads near zero through an ordinary expansion and swings hard at
  // the turns, and that is the shape this now has.
  // ...AND THE ORDINARY YEAR IS THE LENDERS' OWN DECADE (2026-11-11). Read
  // against 1.0, a credit index that settled near 0.86 read "tight" in nearly
  // every month: banks' advances sat at 55-60% with 2-3x coverage in
  // ordinary years. Now the window is the index against its trailing mean.
  const window = clampSigned((ci - (s.econ.creditIdxMean ?? 1.0)) / 0.22);
  // appetite runs 0-1 (an ordinary year's credit at 1, lenders.ts): the whole
  // street at its ordinary is +1, the street at half of it −1 — the shape it
  // had over 0.65-1.15, moved with the appetite's top (1, not the old 1.15
  // rail; LENDER_APPRAISAL_PLAN.md step 6)
  const app = s.bankApp ?? 0.9;
  const balance = clampSigned((app - 0.75) / 0.25);
  // AND THE OUTLOOK, which is the reason loan officers give most. Asked why
  // they tightened, banks in the Fed's survey cite "a less favorable or more
  // uncertain economic outlook" ahead of their own capital or the market's
  // liquidity — standards tighten as unemployment starts rising, before the
  // losses arrive. A recession here moved the credit window to ~0.95 and left
  // standards at "ordinary" (measured: the regional's advance held at 71-74%
  // through a whole recession). One point of national unemployment added in a
  // year reads fully pessimistic; a falling rate eases, half as hard. The
  // weights are a shape — the outlook leads, the window and the desks' own
  // balance sheets follow — not fitted to a number.
  const rise = natUnempRise12(s.econ);
  const outlook = clampSigned(rise > 0 ? -rise / 0.01 : -rise / 0.02);
  return clampSigned(0.45 * window + 0.25 * balance + 0.30 * outlook);
}

/** One word for the standards index, for a card or a docket. */
export function standardsWord(st: number): string {
  return st > 0.5 ? "loose" : st > 0.15 ? "easing" : st > -0.15 ? "ordinary" : st > -0.5 ? "tight" : "shut";
}

/**
 * THE ENGINEER'S REPORT. A worn building closes with an immediate-repairs
 * holdback — the desk funds the loan and keeps back the cost of the work it
 * saw on the property condition assessment. Three points of advance is what
 * that comes to on an ordinary tired building; an obsolete one, the same, and
 * the life company will not look at either.
 *
 * [K: judgement, no source found — agency guides size a repair escrow off the
 * property condition report's own estimate, not as a share of value.]
 */
const REPAIRS_HOLDBACK = 0.03;

/**
 * A FILE EARNS ADVANCE. Years of quiet, performing paper with one desk are
 * worth up to four points of proceeds there and nothing anywhere else, on a
 * convex curve of the file. (The coupon is the record's price, the same at
 * every desk: `relDiscount`, step 9.08b.)
 */
export function relAdvance(s: GameState, p: LoanProduct): number {
  if (p.window || p.id === "cordage" || p.id === "mezz") return 0;
  const t = Math.max(0, Math.min(1, (lenderRelOf(s, p.lender) - 20) / 80));
  return +(0.04 * Math.pow(t, 1.35)).toFixed(4);
}

/**
 * THE SHEET TODAY. The product's `ltv` is its mid-cycle rate; what the desk
 * actually writes on its term sheet this month is that rate moved by
 * standards, by the property type, by the engineer's report and by your file
 * with them, in that order. This is BEFORE `advanceFactor` — the credit
 * window's cut and the desk's own appetite come off this number, and the
 * concentration tests and your standing after that. `quote` reads it; the
 * banks page prints it; `buyQuote` reports it as `ltvCap` so the acquisition
 * card says the number that was actually on the sheet.
 *
 * Clamped a hair under the covenant `maxLTV`: no desk writes a loan that is
 * in breach of its own covenant on the day it closes.
 */
/**
 * HOW FAR A DESK WILL ADVANCE ON INCOME PROPERTY, worked out by the desk
 * (owner, 2026-11-11: "banks need to be simulated and compete without
 * anything hard coded"). Not a sheet: the advance at which the loan's
 * expected loss, a year, comes to the loss the desk is prepared to carry.
 *
 * The loss is the balloon's: value at maturity is lognormal off today's,
 * drifting at the class's MEASURED drift and spreading at its MEASURED
 * volatility (market.ts measurePropertyVol, the town's own tape; the drift
 * is what a loan officer extrapolates). The desk loses what the balance is
 * over what a foreclosure recovers, R times value (Merton 1974; the
 * structural model of mortgage default, Kau, Keenan, Muller & Epperson
 * 1987 / Titman & Torous 1989):
 *
 *   EL = L N(-d2) - R e^{mu T} N(-d1),  d1 = (ln(R/L) + (mu + sigma^2/2) T) / (sigma sqrt T)
 *
 * The budget is the industry's long-run income-property loss rate (PRIOR_EL,
 * Fed/FDIC charge-offs) scaled by the desk's own appetite — a desk with
 * capital to spare and a quiet watch list reaches further, a stretched one
 * pulls in — so desks with different books quote different advances on the
 * same building and compete on it. A volatile or falling market cuts every
 * desk's advance; a calm rising one lifts it. Null where the tape is too
 * short to measure (the town's first two years): the desk's sheet stands.
 */
/** US commercial property price volatility, annual, ~10% (transaction-based indices: MIT/NCREIF TBI, RCA/Green Street CPPI, 1985-2020) [S~]. */
const NATIONAL_PROPERTY_VOL = 0.10;
/** The national record counts as ten years of local evidence [K: a credibility weight]. */
const PRIOR_YEARS = 10;
const RECOVERY = 0.85;   // [K: value net of foreclosure, carry and resale costs; liquidation costs of ~10-20% of value are the range the CMBS loss-severity literature reports]
/**
 * A DESK'S VIEW OF HOW A CLASS'S VALUES MOVE: volatility and drift, a year,
 * in logs. The local tape weighted by its years against the national record
 * as ten years' worth of prior (a credibility weight); the drift is the
 * measured one capped at expected inflation (an underwriter counts on no
 * appreciation beyond inflation, but does believe a falling market). With no
 * class named, or no tape for it yet, the national record alone.
 */
export function deskRiskView(s: GameState, klass?: string): { sigma: number; mu: number; local: boolean } {
  const infl = Math.log(1 + (s.econ.nat?.inflExp ?? 0.02));
  if (klass === "land") return landRiskView(s, infl);
  const sig = klass ? (s.econ.landSigma as Record<string, number> | undefined)?.[klass] : undefined;
  const drift = klass ? (s.econ.landDrift as Record<string, number> | undefined)?.[klass] : undefined;
  if (!(sig !== undefined && sig > 0.005) || drift === undefined) return { sigma: assetVol(NATIONAL_PROPERTY_VOL), mu: infl, local: false };
  const yrs = Math.min(10, (s.econ.history?.length ?? 0) / 12);
  const w = yrs / (yrs + PRIOR_YEARS);
  // THE DRIFT CARRIES THE SAME CREDIBILITY WEIGHT AS THE VOLATILITY
  // (2026-11-12). It was the raw local mean: two years into a town whose
  // opening caps re-priced from ~6% to ~9%, the tape read multifamily values
  // falling 43% a year, every desk extrapolated that over the loan's whole
  // term, and every income advance sat on the 20% floor (measured at month
  // 24: all eleven income desks, both classes) — the owner's "5.14 DSCR at
  // 34% LTV". Two years of one town is not a forecast; the national record
  // (values keeping pace with inflation) is the prior, weighted exactly as
  // the volatility's is. Still capped at inflation: an underwriter counts on
  // no appreciation, but a long local fall does pull the drift down.
  const muLocal = w * drift + (1 - w) * infl;
  return { sigma: assetVol(Math.sqrt(w * sig * sig + (1 - w) * NATIONAL_PROPERTY_VOL * NATIONAL_PROPERTY_VOL)), mu: Math.min(muLocal, infl), local: true };
}

/**
 * ONE BUILDING MOVES MORE THAN THE MARKET. A desk lends on a single asset,
 * whose value carries its own risk — a tenant leaving, a roof, the block
 * turning — on top of the index's. Structural models of commercial-mortgage
 * default put a single property's value volatility near 15% a year (Titman &
 * Torous 1989, J. Finance 44(2), calibrated on commercial mortgage pricing;
 * the CMBS default literature uses 15-20%) against ~10% for the index, which
 * leaves ~11% of building-specific risk, independent of the market's [S~].
 */
const IDIO_VOL = 0.112;
const assetVol = (indexVol: number) => Math.sqrt(indexVol * indexVol + IDIO_VOL * IDIO_VOL);

/**
 * DIRT: the town's land index, read the same way — annual log changes over
 * the last ten years, blended with the national record of land prices as ten
 * years' prior. Land is the levered claim on what can be built, so it moves
 * two to three times as hard as finished property: US land-price indices run
 * an annual volatility of ~20% (Davis & Heathcote 2007, residential land
 * 1975-2006; Nichols, Oliner & Mulhall 2013, commercial land 1990s-2012, which
 * fell by half in 2007-10) [S~].
 */
const NATIONAL_LAND_VOL = 0.20;
// SPEED (2026-11-12): read ~32,000 times a month and it changes only when a
// month is added to the record. Remembered for the last record it read: the
// same array, the same length, the same latest entry and land index, the same
// inflation give the same answer.
let landRiskMemo: { h: unknown; n: number; last: unknown; idx: number | undefined; infl: number; out: { sigma: number; mu: number; local: boolean } } | null = null;
function landRiskView(s: GameState, infl: number): { sigma: number; mu: number; local: boolean } {
  const h = s.econ.history ?? [];
  const last = h[h.length - 1];
  const M = landRiskMemo;
  if (M && M.h === h && M.n === h.length && M.last === last && M.idx === last?.landIdx && M.infl === infl) return M.out;
  const out = landRiskRead(h, infl);
  landRiskMemo = { h, n: h.length, last, idx: last?.landIdx, infl, out };
  return out;
}
function landRiskRead(h: NonNullable<GameState["econ"]["history"]>, infl: number): { sigma: number; mu: number; local: boolean } {
  const xs: number[] = [];
  for (let i = Math.max(12, h.length - 120); i < h.length; i++) {
    const a = h[i - 12]?.landIdx, b = h[i]?.landIdx;
    if (a && b && a > 0 && b > 0) xs.push(Math.log(b / a));
  }
  if (xs.length < 24) return { sigma: assetVol(NATIONAL_LAND_VOL), mu: infl, local: false };
  const m = xs.reduce((x, y) => x + y, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((x, y) => x + (y - m) * (y - m), 0) / Math.max(1, xs.length - 1));
  const yrs = Math.min(10, xs.length / 12);
  const w = yrs / (yrs + PRIOR_YEARS);
  return { sigma: assetVol(Math.sqrt(w * sd * sd + (1 - w) * NATIONAL_LAND_VOL * NATIONAL_LAND_VOL)), mu: Math.min(m, infl), local: true };
}

/** Expected loss a year, as a share of the balance, on a loan at advance L held to a balloon in T years (Merton; see deskAdvance). */
export function balloonEl(L: number, T: number, sigma: number, mu: number): number {
  if (!(L > 0)) return 0;
  const N = (x: number) => 0.5 * (1 + erf(x / Math.SQRT2));
  const sd = sigma * Math.sqrt(T);
  const d1 = (Math.log(RECOVERY / L) + (mu + sigma * sigma / 2) * T) / sd, d2 = d1 - sd;
  return Math.max(0, (L * N(-d2) - RECOVERY * Math.exp(mu * T) * N(-d1)) / (L * T));
}

/**
 * WHAT A LOAN LOSES OVER ITS LIFE, per dollar of value under it, at opening
 * advance L — two ways a commercial mortgage goes bad, both off the desk's
 * view of the building's value (lognormal, deskRiskView):
 *
 *   in the term   the borrower stops paying when the building no longer
 *                 covers its debt service AND the equity is gone — the
 *                 "double trigger" (Goldberg & Capone 2002; Kau et al. 1987).
 *                 With value proportional to income, income falls short of
 *                 debt service once value is under L × k / y (k the mortgage
 *                 constant, y the cap rate), so the default barrier is
 *                 L × min(1, k/y): the first time value touches it (Black &
 *                 Cox 1976 first passage), the desk forecloses and recovers
 *                 R × the barrier on the balance then owed;
 *   at the balloon  a loan that survives the term pays off out of value at
 *                 maturity, or the desk takes R × that value (Merton 1974).
 *
 * The balloon balance is what amortisation has left of it. Land has no
 * income, so it defaults as soon as it is under water. [M: the balloon leg
 * is not conditioned on surviving the term, which overstates it slightly.]
 */
function lossOver(L: number, product: LoanProduct, v: { sigma: number; mu: number }, kOverY: number, left: number): number {
  return lossCurve(product, v, kOverY, left)(L);
}
const normCdf = (x: number) => 0.5 * (1 + erf(x / Math.SQRT2));
/**
 * lossOver at every advance L for one loan's fixed inputs (deskAdvance's
 * search reads it at up to 42 advances): the same arithmetic, operation for
 * operation, with what does not depend on L worked out once — so every value
 * is lossOver's to the last bit. The balloon leg is balloonEl's, inlined.
 */
function lossCurve(product: LoanProduct, v: { sigma: number; mu: number }, kOverY: number, left: number): (L: number) => number {
  const T = Math.max(1, product.termM / 12);
  const kk = Math.min(1, kOverY);
  const sigma = v.sigma, mu = v.mu;
  const nu = mu - sigma * sigma / 2, sd = sigma * Math.sqrt(T);
  const nuT = nu * T, pw = 2 * nu / (sigma * sigma);
  const owedK = 1 + left;
  const d1c = (mu + sigma * sigma / 2) * T, recE = RECOVERY * Math.exp(mu * T);
  return (L: number) => {
    if (!(L > 0)) return 0;
    const bar = L * kk;
    const hit = bar > 0 && bar < 1
      ? Math.min(1, normCdf((Math.log(bar) - nuT) / sd) + Math.pow(bar, pw) * normCdf((Math.log(bar) + nuT) / sd))
      : bar >= 1 ? 1 : 0;
    const owedMid = L * owedK / 2;
    const termLoss = Math.max(0, owedMid - RECOVERY * bar);
    const Lb = L * left;
    let bEl = 0;
    if (Lb > 0) {
      const d1 = (Math.log(RECOVERY / Lb) + d1c) / sd, d2 = d1 - sd;
      bEl = Math.max(0, (Lb * normCdf(-d2) - recE * normCdf(-d1)) / (Lb * T));
    }
    const balloonLoss = Lb * bEl * T;
    return hit * termLoss + (1 - hit) * balloonLoss;
  };
}

/** The town's average going-in cap rate: the classes' sum, in their order, over their count (Object.values' sum, without the copies). */
function capAvgOf(caps: Record<string, number>): number {
  let sum = 0, n = 0;
  for (const k in caps) { sum += caps[k]; n++; }
  return sum / Math.max(1, n);
}
/** The desk's inputs for one loan: its view of the asset, the coverage barrier, the balance left at the balloon. */
/** What the loss model may be told about one building: its own income yield (NOI ÷ value) and the coupon the loan is underwritten at. */
export interface LossAt { yieldPct?: number; ratePct?: number }
function lossInputs(s: GameState, product: LoanProduct, klass?: string, at: LossAt = {}) {
  const land = lossClassOf(product) === "land";
  const v = deskRiskView(s, land ? "land" : klass);
  const coupon = at.ratePct ?? s.econ.indexRate + costFloor(deskPxOf(s, product.lender), "income");
  const left = balloonLeft(product, coupon);
  const k = product.termM <= product.ioM ? coupon / 100 : (12 * monthlyPayment(1, coupon, product.amortYears));
  // The class's going-in cap rate today; with no class named, the town's average.
  const caps = (s.econ.capRate ?? CAP_BASE) as Record<string, number>;
  const capPct = at.yieldPct ?? (klass && caps[klass] ? caps[klass] : capAvgOf(caps));
  const kOverY = land ? Infinity : k / Math.max(0.01, capPct / 100);
  return { v, left, kOverY, k };
}

/** Expected loss a year, as a share of the tranche's balance, on paper from `attach` to `L` of value. */
function trancheEl(s: GameState, product: LoanProduct, L: number, klass?: string, attach = 0, at: LossAt = {}): number {
  const { v, left, kOverY } = lossInputs(s, product, klass, at);
  const T = Math.max(1, product.termM / 12);
  if (attach > 0 && L > attach) return (lossOver(L, product, v, kOverY, left) - lossOver(attach, product, v, kOverY, left)) / ((L - attach) * T);
  return L > 0 ? lossOver(L, product, v, kOverY, left) / (L * T) : 0;
}

/**
 * THE EXPECTED LOSS ON THIS LOAN, a year, in points — what the desk prices:
 * the loss model at the loan's own advance, term and schedule (lossOver),
 * scaled by the desk's own loss experience against the industry's (px.el /
 * PRIOR_EL: a desk that has just written off a year of loans believes the
 * model less kindly). A junior piece takes the slice of the loss between
 * where it attaches and where it detaches. Land and the fund's bridge paper
 * price off the desk's own experience on the class (a business plan, not a
 * rent roll, is what a bridge loan is lending against).
 */
export function loanEl(s: GameState, product: LoanProduct, ltv: number, klass?: string, attach = 0): number | undefined {
  const cls = lossClassOf(product);
  if (cls === "land" || (cls === "junior" && !product.mezz)) return undefined;
  const px = deskPxOf(s, product.lender);
  const exp = Math.max(0.25, (px.el[cls === "junior" ? "income" : cls] ?? PRIOR_EL.income) / PRIOR_EL.income);
  return 100 * exp * trancheEl(s, product, ltv, klass, attach);
}

/** The share of the opening balance still owed at the balloon: interest-only months, then the schedule. */
export function balloonLeft(p: LoanProduct, ratePct: number): number {
  const k = Math.max(0, p.termM - p.ioM), n = Math.max(1, p.amortYears * 12);
  const i = Math.max(1e-6, ratePct / 1200);
  if (k <= 0) return 1;
  return Math.max(0, (Math.pow(1 + i, n) - Math.pow(1 + i, Math.min(n, k))) / (Math.pow(1 + i, n) - 1));
}

/**
 * WHAT THIS DESK CHARGES FOR THIS LOAN TODAY, over the benchmark it is
 * written on: pricing.ts liveSpread with the loan's own expected loss. `ltv`
 * defaults to what the desk would advance on the class today.
 */
export function productSpread(s: GameState, product: LoanProduct, opts: { ltv?: number; klass?: string; attach?: number } = {}): number {
  const ltv = opts.ltv ?? statedLtv(s, product, opts.klass, undefined, true).ltv;
  return liveSpread(deskPxOf(s, product.lender), lossClassOf(product), loanEl(s, product, ltv, opts.klass, opts.attach));
}

/**
 * HOW FAR THIS DESK WILL ADVANCE ON THIS PAPER: the advance at which the
 * loan's expected loss, a year, meets the desk's loss budget — the industry's
 * long-run loss rate on that kind of loan (PRIOR_EL: income property, land,
 * junior) scaled by the desk's own appetite. The same balloon model for every
 * kind of paper, on the risk it actually carries:
 *
 *   senior income   the class's value, at the balance left at the balloon;
 *   land            the town's land index (deskRiskView "land");
 *   bridge          the building's value, on the fund's junior budget — a
 *                   desk that budgets four times the loss reaches further;
 *   mezzanine       the slice between the senior (`attach`) and the top of
 *                   the stack: the stack top whose slice loses the budget.
 *
 * With no local tape the national record stands in (deskRiskView), so no
 * desk ever falls back on a rate card.
 */
/**
 * A DESK LENDS AS FAR AS THE LOAN STILL EARNS ITS KEEP (2026-11-12). Pricing
 * already charges each loan its own expected loss (pricing.ts liveSpread:
 * funding + this loan's loss + running cost + capital + rationing + the
 * competitive margin), so the limit is the marginal loan: the advance at
 * which this loan's priced loss uses up all the room the desk's going price
 * leaves over its full cost — its book's loss allowance (px.el; the sheet
 * carries no competitive margin since BANKING_COMPETITION_PLAN.md step 6).
 * Past it the desk would be lending below the return its own capital asks.
 * Priced loss is the model's loss scaled by the
 * desk's own experience against the industry's (exp, as loanEl prices it), so
 * a desk that has just written off a year of loans believes the model less
 * kindly and pulls in; a desk short of capital pulls in by its appetite.
 *
 * This replaced a budget of twice the industry's average loss (a [K]
 * multiplier, MARGINAL_EL_MULT), which held every bank at 53-70% even on a
 * building covering its debt 2.5 times — where desks write to their policy
 * ceiling (75-80%) in good credit (owner's market read). Regulation and
 * policy are the ceiling above it (product.maxLTV, statedLtv).
 */
export function deskAdvance(s: GameState, product: LoanProduct, klass?: string, attach = 0, at: LossAt = {}, enough?: (lo: number) => boolean): number {
  const cls = lossClassOf(product);
  const px = deskPxOf(s, product.lender);
  const own = px.el[cls] ?? PRIOR_EL[cls];
  const exp = Math.max(0.25, own / PRIOR_EL[cls]);
  const appetite = Math.max(0.2, lenderAppetite(s, product.lender));
  // SPEED (2026-11-12): the search below reads only these numbers, so its
  // answer is remembered on exactly them. It ran ~28,000 times a month for
  // ~1,200 distinct inputs — 38% of a late month — with the loss inputs
  // (the desk's risk view, the balloon) recomputed at every one of its 40 steps.
  const { v, left, kOverY } = lossInputs(s, product, klass, at);
  const T = Math.max(1, product.termM / 12);
  // THE LOSS A DESK PLANS FOR IS THE LOSS AT ITS OWN POLICY LIMIT
  // (2026-11-18). The budget was the class's AVERAGE loss rate (own + chase),
  // and the marginal loan was held to it — but each loan is already priced
  // for its own expected loss at its own advance (productSpread → loanEl →
  // liveSpread), so a loan past the average still pays for its risk; holding
  // it to the average counted that risk twice. Every bank opened lending
  // 49-72% on office whatever the income (Alden Savings: 45% of price on flats
  // covering their debt 1.99x, bound by "credit"), where a bank in good
  // credit writes to its policy ceiling and lets coverage, debt yield and
  // value bind. The budget is now the model's loss on the reference loan —
  // the class's own building at the sheet's policy ceiling (the class's cap,
  // not this building's yield) — so in an ordinary market a desk with an
  // ordinary record lends to policy; it lends less where the building is
  // riskier than the class (thin coverage reads a higher loss at every
  // advance), where its own losses run over the industry's (exp), and where
  // it is short of capital, margin or deposits (appetite).
  const policy = Math.min(0.99, Math.max(attach + 0.02, product.maxLTV - 0.03));
  // ...in an ORDINARY market: the national record's volatility and drift
  // (deskRiskView's prior), so a town that moves more than the nation reads a
  // higher loss than the reference at every advance and is lent less, as
  // desks do in a volatile market.
  const refEl = deskRefEl(s, product, klass, attach, policy, T);
  const budget = (refEl / exp) * appetite;
  const key = DA_KEY;
  key[0] = product.termM; key[1] = attach; key[2] = budget; key[3] = v.sigma; key[4] = v.mu; key[5] = kOverY; key[6] = left;
  // (a caller with `enough` nearly always stops in a few steps, and a
  // remembered answer is rare for one: it does not look)
  if (!enough) { const hit = deskAdvanceMemo.get(key); if (hit !== undefined) return hit; }
  const loss = lossCurve(product, v, kOverY, left);
  const lo0 = attach > 0 ? loss(attach) : 0;
  // trancheEl, with its inputs computed once
  const el = (L: number) => attach > 0 && L > attach
    ? (loss(L) - lo0) / ((L - attach) * T)
    : L > 0 ? loss(L) / (L * T) : 0;
  let lo = Math.max(0.2, attach + 0.01), hi = 0.99;
  // SPEED (2026-12-07): the search only ever raises `lo`, so the answer is
  // never under any `lo` it has passed. A caller that only needs to know the
  // advance is at least some level (`enough`: sizeRest, where coverage binds
  // below the model; quote's street sheet, where the policy ceiling binds)
  // gets the first `lo` that clears it, which decides its min() exactly as
  // the full answer would. A partial answer is not remembered.
  if (enough?.(lo)) return lo;
  if (!(lo >= hi || el(lo) > budget)) {
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2;
      if (el(m) < budget) { lo = m; if (enough?.(lo)) return lo; } else hi = m;
    }
  }
  deskAdvanceMemo.set(key, lo);
  return lo;
}
const deskAdvanceMemo = new NumMemo<number>();
const DA_KEY: number[] = [0, 0, 0, 0, 0, 0, 0]; // [M] a reused key buffer, one slot per input
/**
 * deskAdvance's budget before the desk's own record and appetite: the model's
 * loss on the reference loan at the policy ceiling, in an ordinary market.
 * It reads the product's schedule, the reference coupon (the index plus the
 * desk's cost floor), the class's cap rate and expected inflation — nothing
 * else (lossInputs with no `at`; its risk view is not read) — so it is
 * remembered on exactly those numbers (SPEED 2026-12-07: it was worked out
 * again on every one of ~17,000 calls a month, for a few dozen answers).
 */
const refElMemo = new NumMemo<number>(2_000);
const REF_KEY: unknown[] = [0, 0, 0, 0, 0, 0, 0, 0, 0]; // [M] a reused key buffer, one slot per input
function deskRefEl(s: GameState, product: LoanProduct, klass: string | undefined, attach: number, policy: number, T: number): number {
  const land = lossClassOf(product) === "land";
  const coupon = s.econ.indexRate + costFloor(deskPxOf(s, product.lender), "income");
  const caps = (s.econ.capRate ?? CAP_BASE) as Record<string, number>;
  const capPct = klass && caps[klass] ? caps[klass] : capAvgOf(caps);
  const mu = Math.log(1 + (s.econ.nat?.inflExp ?? 0.02));
  const key = REF_KEY;
  key[0] = product.termM; key[1] = product.ioM; key[2] = product.amortYears; key[3] = land; key[4] = attach;
  key[5] = policy; key[6] = coupon; key[7] = capPct; key[8] = mu;
  const fresh = memoCheck.fresh;
  if (!fresh) { const hit = refElMemo.get(key); if (hit !== undefined) return hit; }
  const ref = lossInputs(s, product, klass, {});
  const refV = { sigma: assetVol(NATIONAL_PROPERTY_VOL), mu, local: false };
  const refEl = attach > 0 && policy > attach
    ? (lossOver(policy, product, refV, ref.kOverY, ref.left) - lossOver(attach, product, refV, ref.kOverY, ref.left)) / ((policy - attach) * T)
    : lossOver(policy, product, refV, ref.kOverY, ref.left) / (policy * T);
  if (!fresh) refElMemo.set(key, refEl);
  return refEl;
}
/** Abramowitz & Stegun 7.1.26 (max error 1.5e-7) [M]. */
function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}

export function statedLtv(
  s: GameState, product: LoanProduct, klass?: string, condition?: string, street = false, attach = 0, at: LossAt = {}, over = 1,
  /** only `ltv` is read (quote for the street): the model's search stops once the policy ceiling binds, and `why` may name that partial advance */
  ltvOnly = false,
): { ltv: number; why: string[]; solved?: boolean } {
  // THE DESK'S OWN ADVANCE (deskAdvance), on every kind of paper — on the
  // building's own income yield when the quote has one (`at`). `over` is the
  // appraisal over the basis the advance is quoted on (quote): the model
  // lends against the appraisal, so its advance on a basis under it is that
  // much more of the basis, up to the desk's policy ceiling.
  const income = onIncome(product);
  const worn = income && (condition === "worn" || condition === "obsolete") ? -REPAIRS_HOLDBACK : 0;
  const rel = street ? 0 : relAdvance(s, product);
  // `ltv` is min(ceiling, own + worn + rel): once the search's lower bound
  // reaches the ceiling, so has the answer (deskAdvance `enough`).
  const model = deskAdvance(s, product, klass, attach, at,
    ltvOnly ? (lo) => lo * Math.max(1, over) + worn + rel >= product.maxLTV - 0.03 : undefined);
  const own = model * Math.max(1, over);
  const ltv = Math.max(0.20, Math.min(product.maxLTV - 0.03, own + worn + rel));
  const on = lossClassOf(product) === "land" ? "dirt" : klass ?? "property";
  const why = [product.mezz ? `their own risk model: the stack to ${Math.round(model * 100)}% on ${on} here`
    : `their own risk model: ${Math.round(model * 100)}% on ${on} here`];
  if (over > 1.005 && own + worn + rel > product.maxLTV - 0.03) why.push(`that is of the appraisal, ${Math.round((over - 1) * 100)}% over the basis they lend on, so their policy ceiling of ${Math.round((product.maxLTV - 0.03) * 100)}% of the basis is what binds`);
  if (worn) why.push(`−${Math.round(-worn * 100)} held back for the repairs on the engineer's report`);
  if (rel >= 0.005) why.push(`+${Math.round(rel * 100)} for your file with them`);
  return { ltv: +ltv.toFixed(4), why, solved: true };
}

/** The desks the street walks for a building with income; a site goes to the land loan alone (streetRefiProceeds, streetInputs). */
const INCOME_DESKS = ["savings", "harbor", "cordage"];
const LAND_DESKS = ["land"];

/**
 * WHAT THE MARKET WILL REFINANCE FOR A BORROWER WHO IS NOT YOU.
 *
 * A firm on this street with a balloon landing walks the same desks your own
 * balloon walks — the regional, the hometown bank, then hard money — and is
 * sized on the same three tests: advance rate against today's value, coverage
 * against today's income, and debt yield. It reads the same live lender
 * appetite, so when a desk is impaired the street cannot refinance either, and
 * that is the whole point of giving the banks books.
 *
 * The two things it does NOT apply are the two that are facts about the PLAYER
 * rather than about lending: `sponsorStanding`, which is your record and not
 * theirs, and the single-name concentration test, which is measured against
 * what this desk has lent to YOU. Hold size is skipped for the same reason — a
 * firm's book is spread across desks and is not one asset.
 *
 * `maxLtv` is the borrower's own covenant, a ceiling on top of whatever the
 * market would otherwise write.
 */
export function streetRefiProceeds(
  s: GameState, value: number, noiYr: number, maxLtv: number, stab?: StabView, only?: string[],
): { principal: number; binding: string; lender: string; ratePct: number; product?: string } {
  let best = 0, binding = "advance rate", lender = "", ratePct = 0, product: string | undefined;
  // WHICH DESKS EVEN LOOK AT IT. The three income desks — the regional, the
  // hometown bank, then hard money — walk any building. A SITE has no income,
  // so all three size it at zero on coverage, and the only money in this town
  // that will look at dirt is the land loan: half leverage, short, recourse.
  // That is not a special case invented for the street; it is the same split
  // `quote` already makes on `uwDscr <= 0`, read from the same product sheet.
  //
  // `stab` is the bridge leg the player's buyQuote already feeds Cordage. The
  // street used to call quote() without it, so a lease-up sized to nearly
  // nothing on in-place income while the player could finance the plan — an
  // asymmetry in the player's favour that nobody asked for.
  const desks = noiYr > 0 ? (only ?? INCOME_DESKS) : LAND_DESKS;
  let town: unknown[] | undefined;
  for (const p of desks.map(productById)) {
    if (!windowOpen(s, p)) continue;
    town ??= streetTownKey(s);
    const q = streetQuote(s, p, value, noiYr, p.bridge ? stab : undefined, town);
    const pr = Math.min(q.principal, Math.round(maxLtv * value));
    if (pr > best) {
      best = pr;
      binding = pr < q.principal ? "their own covenant"
        : q.stabConstrained ? "stab"
        : q.dyConstrained ? "debt yield" : q.modelConstrained ? "risk model" : q.dscrConstrained ? "coverage" : "advance rate";
      lender = p.lender;
      ratePct = q.ratePct;
      product = p.id;
    }
  }
  return { principal: Math.round(Math.max(0, best)), binding, lender, ratePct, product };
}

/**
 * SPEED (2026-12-01): the street's quote, remembered on exactly what it reads.
 * `quote` for a borrower who is not the player (street, no class, no
 * condition, no guarantor, no appraisal) reads from the state only: the
 * desk's published price parts (deskPxOf) and appetite (lenderAppetite), the
 * loan and short indexes, expected inflation (deskRiskView with no class; the
 * land view for the land loan), the town's average cap rate (lossInputs with
 * no class), the national and local credit windows (windowOpen), the
 * underwriting standards (sizeRest, requiredDscr) and the loan scale
 * (loanMin). Products are constants. Of the desk's price parts the quote
 * reads funding, running cost, rationing, the competitive margin, and the
 * loss and capital charges on the three classes these desks lend in (income,
 * land, junior: lossClassOf); costFloor, liveSpread, loanEl and deskAdvance
 * read nothing else. The key is those numbers, so a state
 * that moved any of them mid-month misses, and a hit returns the quote the
 * same arithmetic would have produced. Asked ~10,000 times a month, mostly the
 * same firms' books (lineRoom from every bid round) at the same terms.
 */
// The key is the numbers themselves (numMemo.ts), not a string of them.
const streetQuoteMemo = new NumMemo<Quote>();
function streetTownKey(s: GameState): unknown[] {
  const e = s.econ;
  const caps = (e.capRate ?? CAP_BASE) as Record<string, number>;
  const capAvg = capAvgOf(caps);
  return [e.indexRate, shortIndexOf(e), e.nat?.inflExp, capAvg, e.nat?.creditNat, e.creditIdx, underwritingStandards(s), s.loanScale];
}
function streetQuote(s: GameState, p: LoanProduct, value: number, noiYr: number, stab: StabView | undefined, town: unknown[]): Quote {
  // the harness's check works the quote out again too, and leaves the memo as the game left it (types.ts memoCheck)
  if (memoCheck.fresh) return quote(s, p, value, noiYr, undefined, true, stab);
  const px = deskPxOf(s, p.lender);
  const land = lossClassOf(p) === "land" ? deskRiskView(s, "land") : undefined;
  // a fresh array: quote may ask the street again before this key is stored
  const key: unknown[] = [p.id, value, noiYr, !!stab, stab?.noiYr, stab?.value, lenderAppetite(s, p.lender), !!land, land?.sigma, land?.mu];
  for (const x of town) key.push(x);
  key.push(px.fund, px.opex, px.el.income, px.el.land, px.el.junior, px.cap.income, px.cap.land, px.cap.junior);
  const hit = streetQuoteMemo.get(key);
  if (hit) return hit;
  const q = quote(s, p, value, noiYr, undefined, true, stab);
  streetQuoteMemo.set(key, q);
  return q;
}

/**
 * WHAT `streetRefiProceeds` READS OFF THE STATE, BY VALUE (competitor rebuild
 * step 6.01): for each desk it can walk — the three income desks and the land
 * loan — whether its window is open and the numbers its quote reads (the
 * streetQuote key above: the desk's appetite and price parts, the land view
 * for the land loan), then the town's (streetTownKey's). Pushed onto `out`
 * for a memo of a street read (rivals.ts lineRoom), which is exact when its
 * key also holds the call's own numbers (value, income, covenant) and no
 * `stab` or `only`. Numbers, not a string: building the string is most of
 * what the memo saves. Not the hold size (holdMaxOf: the town's area and
 * prices): quote skips it for the street.
 */
const STREET_DESKS = INCOME_DESKS.concat(LAND_DESKS).map(productById);
export function streetInputs(s: GameState, out: unknown[]): void {
  for (const p of STREET_DESKS) {
    const open = windowOpen(s, p);
    out.push(open);
    if (!open) continue;
    const px = deskPxOf(s, p.lender);
    out.push(lenderAppetite(s, p.lender), px.fund, px.opex,
      px.el.income, px.el.land, px.el.junior, px.cap.income, px.cap.land, px.cap.junior);
    if (lossClassOf(p) === "land") { const v = deskRiskView(s, "land"); out.push(v.sigma, v.mu); }
  }
  const e = s.econ;
  const caps = (e.capRate ?? CAP_BASE) as Record<string, number>;
  let capSum = 0, capN = 0;
  for (const k in caps) { capSum += caps[k]; capN++; }
  out.push(e.indexRate, shortIndexOf(e), e.nat?.inflExp, capSum, capN, e.nat?.creditNat, e.creditIdx, underwritingStandards(s), s.loanScale);
}

/**
 * WHAT A DESK CHARGES A BORROWER WHO IS NOT YOU FOR A LOAN OF THIS SIZE: its
 * coupon at `ltv` of the basis (the loss at that advance, loanEl, through its
 * live spread). A buyer who borrows half the price pays for half the price's
 * risk, not for the most the desk would have written (2026-11-18).
 */
export function streetRateAt(s: GameState, product: LoanProduct, ltv: number, klass?: string): number {
  const bench = product.floating ? shortIndexOf(s.econ) : s.econ.indexRate;
  return bankRatePct(bench, productSpread(s, product, { ltv: Math.max(0.05, ltv), klass }));
}

/** Whether this desk will look at you at all today. */
export function productOpen(s: GameState, p: LoanProduct): boolean {
  if (sponsorStanding(s).institutional) return true;
  // hard money does not care about your history; it prices it
  return p.id === "cordage" || p.id === "mezz" || !onIncome(p);   // land money lends on the dirt, not the file
}

/**
 * What it costs to get out of a loan early.
 *  open        — nothing, walk away
 *  stepdown    — 5% of the balance, falling a point a year
 *  yieldmaint  — the lender is made whole on the coupon it was promised, which
 *                is brutal early in the term and the reason long money is a
 *                commitment rather than a preference
 *
 * YIELD MAINTENANCE IS PRICED OFF TODAY'S RATES, because that is what it is.
 * The lender is not owed its coupon; it is owed the DIFFERENCE between the
 * coupon and what the returned money earns reinvested today, every month to
 * the end of the protection period, discounted at that reinvestment rate —
 * the standard CMBS/life-company clause, with the usual 1% floor. The old
 * form (balance x coupon x years x 0.62) ignored the market entirely: it
 * charged a 7% note's full coupon whether rates had fallen to 4% or risen to
 * 9%, so breaking a loan in a rising market cost millions when the real
 * clause costs the floor. The reinvestment yield is the loan index — the
 * expected policy path plus term premium, what fixed paper prices off here, i.e. the Treasury the
 * clause names; a floater is measured against the short index it resets on.
 */
export const YM_FLOOR = 0.01;   // the customary 1%-of-balance minimum in a yield-maintenance clause
export function prepayPenalty(loan: Loan, month: number, econ: Pick<Econ, "indexRate" | "shortIndex">): number {
  const p = loan.prepay ?? "open";
  const left = Math.max(0, (loan.prepayUntilM ?? 0) - month);
  if (p === "open" || left <= 0) return 0;
  if (p === "stepdown") {
    const yearsLeft = Math.ceil(left / 12);
    return Math.round(loan.balance * Math.min(0.05, 0.01 * yearsLeft));
  }
  const reinvest = Math.max(0, (loan.floating ? (econ.shortIndex ?? econ.indexRate) : econ.indexRate) / 100);
  const lostMo = (loan.balance * Math.max(0, loan.ratePct / 100 - reinvest)) / 12;
  const r = reinvest / 12;
  const annuity = r > 0 ? (1 - Math.pow(1 + r, -left)) / r : left;
  return Math.round(Math.max(loan.balance * YM_FLOOR, lostMo * annuity));
}

/**
 * A PRIVATE HOLDER'S NOTE PAID OFF BEFORE ITS TIME (step 8 8.14): the
 * penalty its product's terms charge (prepay kind and window from the
 * product, counted from the note's origination), by the same law as the
 * player's (prepayPenalty) [S: the product's terms]. A note the register's
 * opening book seeded part-way into its term carries the window from its
 * back-dated origination. The last three months before the balloon are
 * open whatever the window [S~: a CMBS or life-company note's open period,
 * the final three to six months of the term].
 */
export const OPEN_BEFORE_MATURITY_M = 3;
export function streetPrepayPenalty(
  x: Pick<StreetLoan, "product" | "originM" | "maturityM" | "balance" | "ratePct" | "spread">, month: number, econ: Pick<Econ, "indexRate" | "shortIndex">,
): number {
  const p = productById(x.product);
  if (!p || p.prepay === "open" || !(p.prepayM > 0) || !(x.balance > 0)) return 0;
  return prepayPenalty({
    prepay: p.prepay, prepayUntilM: Math.min(x.originM + p.prepayM, x.maturityM - OPEN_BEFORE_MATURITY_M), balance: x.balance, ratePct: x.ratePct,
    floating: x.spread !== undefined || !!p.floating,
  } as Loan, month, econ);
}

/** Balance + break cost to retire a mortgage today. */
/**
 * SENIOR + MEZZ AT THE CLOSING TABLE. Sale, seizure, facility, private
 * takeout and payoff all need the same stack maths — using only `h.loan`
 * left Cordage junior unpaid and leaked conserve.
 */
export function stackPayoff(h: Holding, month: number, econ: Pick<Econ, "indexRate" | "shortIndex">): {
  seniorBal: number; mezzBal: number; balance: number;
  seniorPenalty: number; mezzPenalty: number; penalty: number; due: number;
} {
  const senior = h.loan ? payOffDue(h.loan, month, econ) : { balance: 0, penalty: 0, due: 0 };
  const mezz = h.mezz && h.mezz.balance > 0 ? payOffDue(h.mezz, month, econ) : { balance: 0, penalty: 0, due: 0 };
  return {
    seniorBal: senior.balance,
    mezzBal: mezz.balance,
    balance: senior.balance + mezz.balance,
    seniorPenalty: senior.penalty,
    mezzPenalty: mezz.penalty,
    penalty: senior.penalty + mezz.penalty,
    due: senior.due + mezz.due,
  };
}

export function payOffDue(loan: Loan, month: number, econ: Pick<Econ, "indexRate" | "shortIndex">): { balance: number; penalty: number; due: number } {
  const balance = Math.max(0, Math.round(loan.balance));
  if (balance <= 0) return { balance: 0, penalty: 0, due: 0 };
  const penalty = prepayPenalty({ ...loan, balance }, month, econ);
  return { balance, penalty, due: balance + penalty };
}

/**
 * RETIRE A MORTGAGE WITH CASH (and the line, if needed).
 *
 * The Debt page only offered Refi — so a vacant site with a crumb of land-loan
 * balance left ($26 on a $150M lot) could not be ground-leased, and the error
 * said "pay off the mortgage first" with no button that did it. This is that
 * button: balance plus any prepayment penalty, lien released, fee free and
 * clear for a ground lease or a clean sale.
 */
// Refused when it would take a fund past its LPA's borrowing cap (fund.ts withinAdvanceCap); the action itself is `payOffLoanUncapped`.
export function payOffLoan(...a: Parameters<typeof payOffLoanUncapped>): ReturnType<typeof payOffLoanUncapped> {
  return withinAdvanceCap(a[0], payOffLoanUncapped(...a));
}
function payOffLoanUncapped(
  s: GameState, parcels: ParcelTable, bbl: string,
): { s: GameState; err?: string; msg?: string } {
  const next = cloneState(s);
  const h = next.holdings[bbl];
  const rec = resolveRec(parcels, next, bbl);
  if (!h?.loan) return { s, err: "Nothing to pay off on that deed." };
  if (!rec) return { s, err: "Unknown parcel." };
  { const why = consentFor(s, h, "debt"); if (why) return { s, err: why }; }
  if (next.facility?.bbls.includes(bbl)) {
    return { s, err: "Pledged to your facility. Release it or repay the facility first." };
  }
  const senior = payOffDue(h.loan, next.month, next.econ);
  const mezz = h.mezz && h.mezz.balance > 0 ? payOffDue(h.mezz, next.month, next.econ) : null;
  const balance = senior.balance + (mezz?.balance ?? 0);
  const penalty = senior.penalty + (mezz?.penalty ?? 0);
  const due = senior.due + (mezz?.due ?? 0);
  if (balance <= 0) {
    h.loan = null;
    if (h.mezz) h.mezz = null;
    if (next.workouts?.[bbl]) delete next.workouts[bbl];
    return { s: next, msg: "Loan cleared; balance was zero." };
  }
  if (fundableNow(next, parcels) < due) {
    const short = due - fundableNow(next, parcels);
    return {
      s,
      err: penalty > 0
        ? `Need $${due.toLocaleString()} to retire this ($${balance.toLocaleString()} balance + $${penalty.toLocaleString()} prepayment) — short $${short.toLocaleString()}.`
        : `Need $${due.toLocaleString()} cash to retire this loan — short $${short.toLocaleString()}.`,
    };
  }
  const lender = loanLender(h.loan);
  const paid = fundCashNeed(next, parcels, due);
  if (paid < due) {
    return { s, err: `Could not raise the $${due.toLocaleString()} payoff.` };
  }
  // The balance is principal repaid (logPrincipal); the break fee is the cost.
  logPrincipal(next, -balance, bbl);
  if (penalty > 0) logBooks(next, "debtSvc", penalty, bbl);
  h.loan = null;
  if (h.mezz) h.mezz = null;
  if (next.workouts?.[bbl]) delete next.workouts[bbl];
  // Paying as agreed is the quiet good file — not a celebration, not a ding.
  bumpLenderRel(next, lender, 0.5);
  if (mezz) bumpLenderRel(next, "Cordage Debt Partners", 0.5);
  const addr = rec.address ?? bbl;
  next.news.unshift({
    q: next.month, kind: "deal",
    text: penalty > 0
      ? `Paid off ${addr}: $${balance.toLocaleString()} to ${lender}`
        + (mezz ? " and Cordage mezz" : "")
        + ` plus $${penalty.toLocaleString()} prepayment penalty. Free and clear.`
      : `Paid off ${addr}: $${balance.toLocaleString()} to ${lender}`
        + (mezz ? " and Cordage mezz" : "")
        + `. Free and clear.`,
  });
  return {
    s: next,
    msg: penalty > 0
      ? `Paid off — $${due.toLocaleString()} (incl. $${penalty.toLocaleString()} break fee).`
      : `Paid off — $${due.toLocaleString()}.`,
  };
}

/**
 * PAY A MORTGAGE DOWN WITHOUT RETIRING IT.
 *
 * Payoff was all or nothing, so an owner facing a DSCR test, a refinance
 * sized to a lower number, or simply a coupon dearer than their cash earns
 * had to find the whole balance or do nothing — and the number a covenant
 * cure needs is usually a fraction of it. This is the ordinary partial
 * prepayment: the principal comes down, the paper's own prepayment terms
 * apply to the amount prepaid (open paper free, a step-down or yield
 * maintenance on the dollars that leave early), and the payment is re-cut on
 * the remaining amortisation — the same recast `tickLoan` performs every month
 * and the equity cure performs when it sweeps. Cash only: drawing the revolver
 * to prepay a mortgage swaps one lender for a dearer one.
 */
// Refused when it would take a fund past its LPA's borrowing cap (fund.ts withinAdvanceCap); the action itself is `paydownLoanUncapped`.
export function paydownLoan(...a: Parameters<typeof paydownLoanUncapped>): ReturnType<typeof paydownLoanUncapped> {
  return withinAdvanceCap(a[0], paydownLoanUncapped(...a));
}
function paydownLoanUncapped(
  s: GameState, parcels: ParcelTable, bbl: string, amount: number,
): { s: GameState; err?: string; msg?: string } {
  const h0 = s.holdings[bbl];
  if (!h0?.loan) return { s, err: "Nothing to pay down on that deed." };
  { const why = consentFor(s, h0, "debt"); if (why) return { s, err: why }; }
  if (!resolveRec(parcels, s, bbl)) return { s, err: "Unknown parcel." };
  if (s.facility?.bbls.includes(bbl)) {
    return { s, err: "Pledged to your facility. Pay down the facility instead." };
  }
  const amt = Math.round(amount);
  if (!Number.isFinite(amt) || amt <= 0) return { s, err: "Pay down a positive amount." };
  const bal = Math.round(h0.loan.balance);
  if (amt >= bal) return { s, err: "That is the full balance. Use Pay off." };
  const next = cloneState(s);
  const h = next.holdings[bbl]!;
  const loan = h.loan!;
  const penalty = prepayPenalty({ ...loan, balance: amt }, next.month, next.econ);
  const due = amt + penalty;
  // CASH OR THE LINE (2026-11-10). A paydown is paid like any other cheque:
  // operating cash first, then the revolver. Firms draw their lines to pay
  // down term debt, and payoff, refinance and balloon gaps already fund this
  // way. It took cash only, so a firm with $50K in the account and an open
  // line was told it could not pay down a mortgage.
  const room = fundableNow(next, parcels);
  if (room < due) {
    return { s, err: `Need $${due.toLocaleString()}${penalty > 0 ? ` ($${amt.toLocaleString()} + $${penalty.toLocaleString()} to prepay early)` : ""} — you have $${Math.max(0, Math.round(room)).toLocaleString()} in cash and on your line.` };
  }
  const paid = fundCashNeed(next, parcels, due);
  if (paid < due) return { s, err: `Could not raise the $${due.toLocaleString()} from cash and the line.` };
  // PRINCIPAL IS NOT AN EXPENSE: the prepaid dollars come off the balance sheet
  // (logPrincipal); only the prepayment penalty is a cost of the debt.
  logPrincipal(next, -amt, bbl);
  if (penalty > 0) logBooks(next, "debtSvc", penalty, bbl);
  loan.balance = Math.max(0, loan.balance - amt);
  recastPayment(loan, next.month);
  const lender = loan.holder ?? loanLender(loan);
  const addr = resolveRec(parcels, next, bbl)?.address ?? bbl;
  // A PAYDOWN THAT PUTS THE COVENANTS BACK ONSIDE IS A CURE. Coverage is struck
  // at quarter ends and a trap otherwise lifts after two passing quarters
  // (tickLoan), but an agreement's cash trap also ends when the sponsor makes
  // a cure payment sized to the shortfall (UBS 2017-C1, cited at
  // COVENANT_TRAIL_M) — the cheque the automatic cure writes, and the one the
  // owner can write here by hand. Without this a hand-written cure left the
  // trap standing for up to nine months.
  const recNow = resolveRec(parcels, next, bbl);
  let cured = false;
  if (recNow && (loan.dscrFail || (loan.breachMs ?? 0) > 0)) {
    // Coverage is in breach only on the record of a failed quarter-end test
    // (dscrFail). An LTV-only breach is cured by an LTV cheque, the same rule
    // tickLoan's automatic cure applies (equityCureNeed `coverage: false`, its
    // re-test reads coverage only when dFail): reading today's T-12 here left a
    // hand-written LTV cure trapped where the automatic one was released.
    const d2 = loan.minDSCR > 0 && loan.dscrFail ? dscr(recNow, next, h) : null;
    const l2 = ltvTested(loan) ? ltv(recNow, next, h, parcels) : null;
    if ((d2 === null || d2 >= loan.minDSCR) && (l2 === null || l2 <= loan.maxLTV)) {
      loan.sweep = false;
      loan.cleanQs = 0;
      loan.breachMs = 0;
      delete loan.dscrFail;
      cured = true;
    }
  }
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Paid $${amt.toLocaleString()} off the ${lender} note on ${addr}`
      + (penalty > 0 ? `, plus $${penalty.toLocaleString()} to prepay early` : "")
      + `. $${Math.round(loan.balance).toLocaleString()} left; the payment is now $${loan.monthlyPmt.toLocaleString()} a month.`
      + (cured ? " The covenants are back onside: the cash sweep is lifted." : ""),
  });
  return {
    s: next,
    msg: `Paid down $${amt.toLocaleString()}${penalty > 0 ? ` (+$${penalty.toLocaleString()} prepayment)` : ""} — payment now $${loan.monthlyPmt.toLocaleString()}/mo.`,
  };
}

/**
 * DRAW THE LEASE-UP RESERVE — up to `want`, no further than the room left.
 * The advance goes on the loan's balance (tickLoan re-prices the payment from
 * the balance every month) and is booked as borrowing, so the reserve is
 * financed, never minted. With `toCash` false the caller carries the dollars
 * into the month's cash flow itself. Returns what was drawn.
 */
export function drawLeaseUpReserve(s: GameState, h: Holding, want: number, toCash = true): number {
  const loan = h.loan;
  const room = loan?.leaseUpRoom ?? 0;
  if (!loan || !(room > 0) || !(want > 0) || purseOf(s, h) === "fund") return 0;
  const draw = Math.min(room, Math.round(want));
  if (draw <= 0) return 0;
  loan.leaseUpRoom = room - draw;
  if (loan.leaseUpRoom < 1) delete loan.leaseUpRoom;
  // funded principal: the commitment is advanced, so the note's principal
  // grows with it (a balance over principal is an invariant breach)
  loan.balance += draw;
  loan.principal += draw;
  // re-price the cheque on the new balance now, the way tickLoan does monthly
  recastPayment(loan, s.month);
  if (toCash) s.cash += draw;
  logBooks(s, "borrowed", draw, h.bbl);
  return draw;
}

/** What the lease-up reserve can still fund on this deed, $. */
export function leaseUpRoom(h: Holding | undefined): number {
  return h && !h.fundOwned ? Math.max(0, h.loan?.leaseUpRoom ?? 0) : 0;
}

/** What a desk will actually write, and — as of the hold-size fix — why not more. */
export interface Quote {
  principal: number;
  ratePct: number;
  dscrConstrained: boolean;
  /** Of a coverage-bound quote, whether the desk's own loss model (deskAdvance on this building's yield) set the size rather than the DSCR test itself. */
  modelConstrained?: boolean;
  dyConstrained: boolean;
  debtYield: number;
  concWhy?: string;
  /** The advance was truncated by the DESK's limit, not by anything about the building. */
  holdCapped?: boolean;
  /** Sized on the business plan rather than on the income the building earns today. */
  stabConstrained?: boolean;
  /** The advance the desk actually sized at today, as a share of value — the stated rate after the credit window, appetite, standing and book. */
  advanceLtvToday?: number;
  /** Why that is not the stated rate, when it is not. */
  advanceWhy?: string;
  /** The desk's sheet TODAY — its mid-cycle advance moved by standards, class, condition and your file. */
  statedLtv?: number;
  /** How today's sheet was built from the mid-cycle rate, in the order the moves were made. */
  sheetWhy?: string;
  /** Recourse paper: the loan was capped at what the guarantor's balance sheet will carry. */
  guarantorConstrained?: boolean;
  guarantorWhy?: string;
  /** The three sizing legs, in dollars, before min(). Instrumentation — the panel and the harness read these. */
  byLtv?: number;
  byDscr?: number;
  /** The coverage leg alone: income over the payment at the desk's required DSCR (requiredDscr), before the risk model's cap. */
  byCover?: number;
  /** The coverage the loan closes at (sizeRest). */
  uwDscr?: number;
  byDebtYield?: number;
}

/**
 * WHAT A TRANSITIONAL ASSET IS WORTH WHEN THE PLAN IS DONE.
 *
 * The caller computes this because it is the only one holding the ParcelRecord.
 * `noiYr` is the pro-forma stabilised NOI — the engine's own `noiYr(stabilised)`
 * at market rents and the class's natural occupancy — and `value` is that
 * capitalised at the building's own cap rate.
 */
export interface StabView { noiYr: number; value: number }

/**
 * THE STABILISED VIEW a bridge desk underwrites — one place, so buyQuote and
 * the street's acquisition loan cannot invent two answers for the plan.
 */
export function stabViewFor(
  rec: ParcelRecord, econ: Econ, condition: Condition, basis: number, condIdx?: number,
): StabView | undefined {
  const stabNoi = proFormaNOIYr(rec, econ, condition, basis);
  const stabCap = capRateFor(rec, econ, condition, condIdx);
  if (!(stabCap > 0 && stabNoi > 0)) return undefined;
  return { noiYr: stabNoi, value: (stabNoi / stabCap) * 100 };
}

/**
 * `street` sizes the loan for a borrower who is not the player: the sponsor
 * record and the single-name concentration test both drop out, because both
 * are measured against YOU. See streetRefiProceeds, the only caller that sets
 * it. Everything else — the window, the desk's appetite, the three tests — is
 * the same arithmetic, because it is the same credit market.
 */
/**
 * WHO IS SIGNING FOR THIS. Bank paper is recourse (see PRODUCTS): the desk
 * has your signature as well as the deed, and it wants the signature to be
 * worth something. A guarantor covenant is standard on every community and
 * regional CRE loan — net worth at some multiple of the loan, liquidity at
 * some share of it — and it is the thing that stops a $2M sponsor buying a
 * $20M building on a bank's balance sheet. Half the loan is the middle of
 * practice for a small sponsor; the cap grows as you do, which is the
 * mid-game the sponsor record never had a positive side to.
 *
 * Freddie Mac Small Balance Loan term sheets: guarantor net worth at least
 * equal to the loan amount, with liquidity of 9 months' principal and
 * interest — a multiple of 1.0 [S]. It read 2.0, which no source gave.
 */
const GUARANTOR_NW_MULT = 1.0;
export interface Guarantor { nw: number }
export function guarantorCap(g: Guarantor | undefined, p: LoanProduct): number {
  if (!g || !p.recourse) return Infinity;
  return Math.max(0, Math.round(g.nw * GUARANTOR_NW_MULT));
}

export function quote(s: GameState, product: LoanProduct, price: number, noiYr: number, klass?: string, street = false, stab?: StabView, condition?: string, guarantor?: Guarantor, appraisal?: number): Quote {
  // WHAT THE DESK WOULD RECOVER ON IS THE BUILDING, NOT THE PRICE (2026-11-13).
  // `price` is the basis its policy advance is struck on — the lesser of cost
  // and appraisal on a purchase or an unseasoned refinance (the supervisory
  // loan-to-value definition, 12 CFR 34 Subpart D App. A) [S]. `appraisal` is
  // what its appraiser says the building is worth, and that is what its loss
  // model lends against: a building bought at a third of its value is not a
  // riskier loan at 79% of the price than one bought at par at 26%. The model
  // read the price as the value, so a cheap purchase covering its debt 4.5
  // times sized at 64% of cost at the hometown bank (seed 11, month 1; the
  // owner's worked example: $1M paid, $216K of income, ~$3M of value). Now
  // the model's advance is on the appraisal, the policy ceiling on the basis,
  // and the loan is the lesser.
  const worth = Math.max(price, appraisal ?? 0);
  const over = price > 0 ? worth / price : 1;
  // Capital availability moves the terms, not just the index. When the credit
  // window closes, spreads widen, advance rates come down and the desk
  // underwrites to a fatter coverage — all at once, which is what makes a
  // crunch a crunch rather than a slightly worse quote.
  const ci = s.econ.creditIdx ?? 1;
  const tight = Math.max(0, 1 - ci);
  // Your name moves the price twice: the marks on the sponsor's record (a
  // foreclosure follows you everywhere, sponsor.ts) and the expected loss of
  // your credit record against the book's (recordSpread, step 9.08b) — a
  // long clean record is worth up to the book's own loss rate off the sheet,
  // a default prices as the loss it was. The file at THIS desk earns advance
  // (relAdvance) and the hometown bank's slack in a crunch, below.
  const st = street ? { advanceCut: 0, spreadAdd: 0 } : sponsorStanding(s);
  const rel = street ? 0 : relDiscount(s, product);
  // THIS DESK'S OWN BALANCE SHEET, not the city's. A lender that has just
  // charged off a year of bad property loans rations everybody — including
  // the borrower who did nothing wrong — and a flush one stretches. Read it
  // on Research: the appetite number here is the same number shown there, a
  // quarter before it shows up in a quote.
  const app = lenderAppetite(s, product.lender);
  const conc = street ? { mult: 1, capRoom: Infinity, why: undefined as string | undefined } : concentrationRoom(s, product, klass);
  // the life company prices a standard building a quarter point over its good-building sheet
  const qualityAdd = product.minCondition === "standard" && condition === "standard" ? 0.25 : 0;
  // and a guarantor worth three times the paper is worth a tenth of a point on recourse paper
  const strongNameAt = (ltv: number) => !street && guarantor && product.recourse && guarantor.nw >= 3 * ltv * price ? 0.10 : 0;
  // Fixed paper prices off the loan index; floating off the short index.
  const bench = product.floating ? shortIndexOf(s.econ) : s.econ.indexRate;
  // THE DESK'S OWN PRICE (pricing.ts liveSpread): its sheet, moved by its
  // own funding, its own loss experience on this kind of loan, what a desk
  // short of capital charges, and where it is pitching against its rivals.
  // `app` still sizes the advance (advanceFactor) below; it prices through
  // the rationing charge inside the live spread.
  void app;
  // THE SHEET TODAY, not the sheet on the brochure — see statedLtv. A desk
  // that solved its own advance has its appetite in it already (deskAdvance).
  // THE ADVANCE IS SIZED ON THIS BUILDING, NOT THE CLASS (2026-11-12). The
  // sheet read the class's average cap rate, so a building covering its debt
  // 2.5 times got the same advance as an average one — 60% where a desk
  // today writes to its policy ceiling (75-80%) once coverage is not the
  // constraint (owner's market read). The loss model already takes the
  // building's own yield (lossInputs `at`); coverage sizing used it, the
  // advance did not.
  const ownYield = onIncome(product) && worth > 0 && noiYr > 0 ? { yieldPct: 100 * noiYr / worth } : {};
  const sheet = statedLtv(s, product, klass, condition, street, 0, ownYield, over, street);
  // Priced on the loss at the advance it writes (loanEl).
  const ratePct = bankRatePct(bench, productSpread(s, product, { ltv: sheet.ltv, klass }), {
    standingAdd: st.spreadAdd, rel, dealAdd: qualityAdd - strongNameAt(sheet.ltv),
  });
  // The desk's appetite is in its own advance already (deskAdvance's budget).
  const adv = 1;
  const byLtv = Math.min(conc.capRoom,
    sheet.ltv * adv * (1 - st.advanceCut) * conc.mult * price);
  // WHAT "ADVANCE RATE" MEANS TODAY. The desk's stated advance is a number on
  // a term sheet; what it writes is that number after the credit window, the
  // lender's own appetite, the borrower's standing and the desk's book have
  // each taken their cut. A quote labelled "advance rate" at 23% of value
  // against a 65% stated rate — the owner's complaint, verbatim — is not
  // wrong, it is unexplained, and an unexplained wall reads as a broken
  // button. So the leg carries its effective rate and the reason it is not
  // the stated one, in the order the cuts were taken.
  const advanceLtvToday = price > 0 ? byLtv / price : 0;
  const sheetWhy = street ? undefined : sheet.why.join(", ");
  const advanceWhy = (() => {
    if (street || price <= 0) return undefined;
    const parts: string[] = [];
    if (adv < 0.97) {
      parts.push(`${product.lender} is short of appetite — they advance ${Math.round(adv * 100)}% of today's sheet`);
    }
    if (st.advanceCut > 0.005) parts.push(`your standing takes ${Math.round(st.advanceCut * 100)}% off the advance`);
    if (conc.mult < 0.995 && conc.why) parts.push(conc.why);
    if (Number.isFinite(conc.capRoom) && conc.capRoom < sheet.ltv * adv * (1 - st.advanceCut) * conc.mult * price) {
      parts.push(`${product.lender} already holds enough of your paper — ${usdM(conc.capRoom)} is all the single-name room they have`);
    }
    return parts.length ? parts.join("; ") : undefined;
  })();
  // a desk that is not in the market for this deal quotes nothing at all
  if (!windowOpen(s, product)) return { principal: 0, ratePct, dscrConstrained: false, dyConstrained: false, debtYield: 0, concWhy: conc.why };
  // a program that lends on one asset class writes nothing on another
  // A class-restricted program asked about a building of unknown class does
  // not lend on it — the agency writes flats, and only what it can see is flats.
  if (product.classes && (!klass || !product.classes.includes(klass))) {
    return { principal: 0, ratePct, dscrConstrained: false, dyConstrained: false, debtYield: 0, concWhy: `${product.label.split(" · ")[0]} lends on ${product.classes.join(", ")} only` };
  }
  // A HOLD SIZE IS A LIMIT ON ONE ASSET. The street's books are spread across
  // desks and are not one asset, so the size tests are skipped for them.
  // Hold dollars scale with island area (k²) — the $6M/$25M constants were
  // written for the standard City; a Great City desk that will not hold past
  // $6M while its book is four times larger is a constant wearing a mechanism's
  // clothes.
  const holdMax = holdMaxOf(s, product);
  if (!street && holdMax && byLtv > holdMax) {
    // they participate up to the hold size rather than walking — a smaller
    // check from a lender who wants the file is still a real quote.
    //
    // AND IT HAS TO SAY SO. This branch silently truncated the advance and
    // then reported whichever of DSCR/debt-yield/LTV happened to bind the
    // stub, so a $700M tower asking First Harbor for money got a $6.0M quote
    // labelled "advance rate" — which is not the reason and is not fixable by
    // anything the player can do to the building. Three different walls
    // (standing, hold size, window) all read to the borrower as "pay money
    // in", and that is the whole defect: a quote with no reason is a dead
    // button. `holdCapped` carries the fact up to the panel.
    const hq: Quote = {
      ...sizeRest(s, product, Math.min(byLtv, holdMax), worth, noiYr, ratePct, tight, product.bridge ? stab : undefined, klass, condition),
      concWhy: conc.why,
      holdCapped: true,
      advanceLtvToday,
      advanceWhy,
      statedLtv: sheet.ltv,
      sheetWhy,
    };
    const gcap = street ? Infinity : guarantorCap(guarantor, product);
    return hq.principal > gcap
      ? { ...hq, principal: Math.round(gcap), guarantorConstrained: true, guarantorWhy: `${product.lender} wants a guarantor worth at least the loan — your balance sheet carries ${usdM(guarantor!.nw)}, so they will sign ${usdM(gcap)}` }
      : hq;
  }
  if (!street && product.minLoan && byLtv < loanMin(s, product)) return { principal: 0, ratePct, dscrConstrained: false, dyConstrained: false, debtYield: 0, concWhy: conc.why };
  // A site produces no income, so a coverage test would size every land loan
  // at zero. This one is underwritten on the dirt alone, which is why it is
  // half-leverage, short, and comes with a guarantee.
  const withGuarantor = (q: Quote): Quote => {
    const cap = street ? Infinity : guarantorCap(guarantor, product);
    if (!(q.principal > cap)) return q;
    return { ...q, principal: Math.round(cap), guarantorConstrained: true,
      guarantorWhy: `${product.lender} wants a guarantor worth at least the loan — your balance sheet carries ${usdM(guarantor!.nw)}, so they will sign ${usdM(cap)}` };
  };
  if (!onIncome(product)) {
    return withGuarantor({ principal: Math.max(0, Math.round(byLtv)), ratePct, dscrConstrained: false, dyConstrained: false, debtYield: 0, concWhy: conc.why, advanceLtvToday, advanceWhy, statedLtv: sheet.ltv, sheetWhy });
  }
  // PRICED ON THE LOAN IT WRITES (2026-11-18). The coupon was the loss at
  // the sheet's advance whatever the loan came to, so a building that
  // coverage held to 60% paid the coupon of a 76% loan — a desk charging for
  // risk it was not taking. Each loan is priced on its own advance (the
  // written principal over the basis): a lower coupon lets coverage carry a
  // little more, which moves the advance, so the two are solved together
  // (two passes settle it to a few basis points), and the final coupon is
  // the one at the advance actually written.
  let sized = sizeRest(s, product, byLtv, worth, noiYr, ratePct, tight, product.bridge ? stab : undefined, klass, condition);
  const priceAt = (ltv: number) => bankRatePct(bench, productSpread(s, product, { ltv, klass }), {
    standingAdd: st.spreadAdd, rel, dealAdd: qualityAdd - strongNameAt(ltv),
  });
  for (let pass = 0; pass < 2 && price > 0; pass++) {
    const at = sized.principal / price;
    if (!(at > 0) || at >= sheet.ltv - 0.005) break;
    const r = priceAt(at);
    if (Math.abs(r - sized.ratePct) < 0.005) break;
    const next = sizeRest(s, product, byLtv, worth, noiYr, r, tight, product.bridge ? stab : undefined, klass, condition);
    const atNext = next.principal / price;
    // the coupon at the advance this pass writes, never under it
    const rFinal = atNext > at + 0.0005 ? priceAt(Math.min(sheet.ltv, atNext)) : r;
    sized = rFinal > r + 0.0005
      ? sizeRest(s, product, Math.min(byLtv, next.principal), worth, noiYr, rFinal, tight, product.bridge ? stab : undefined, klass, condition)
      : next;
  }
  return withGuarantor({ ...sized, concWhy: conc.why, advanceLtvToday, advanceWhy, statedLtv: sheet.ltv, sheetWhy });
}

/**
 * A LENDER WHO SIZES A LEASE-UP ON ITS IN-PLACE INCOME IS NOT LENDING ON IT.
 *
 * Every desk here underwrote the rent roll the building has today, which is
 * right for permanent debt and wrong for a transitional asset. A 40%-let block
 * throws off almost no NOI, so coverage and debt yield both size to nearly
 * nothing and the quote comes back at a fraction of the price — while in life
 * that is precisely the deal a bridge lender writes, because they are lending
 * against the BUSINESS PLAN and pricing the risk that it fails.
 *
 * So a `bridge` product sizes a second way and takes whichever is larger:
 *
 *   in place    min(advance x basis, DSCR, debt yield)     — what it earns now
 *   stabilised  min(advance x basis, STAB_LTV x stab value) — what it will earn
 *
 * The larger of the two needs no occupancy threshold to decide which applies,
 * and that is why it is written this way rather than with a test for "is this
 * transitional": on a stabilised building the stabilised value is the value,
 * STAB_LTV is below the advance rate, and the in-place leg wins on its own. The
 * bridge leg can only ever bind on an asset whose income is below its potential,
 * which is the definition of the thing it exists for.
 *
 * The as-is advance still caps it. A lender lends against the lesser of cost and
 * appraisal whatever the plan says — you cannot borrow the upside twice.
 */
/**
 * THE COVERAGE A DESK UNDERWRITES TO TODAY: its normal minimum (product.minDSCR)
 * moved by the same underwriting standards that move its debt-yield floor —
 * a quarter more when credit is shut, an eighth less when it is loose — and a
 * tenth of a turn more on a worn or obsolete building, whose income a lender
 * trusts less. Conduit underwriting ran ~1.2x in 2006-07 and ~1.4-1.5x in
 * 2010-11 [S~: Trepp / Moody's CMBS underwritten-DSCR series]; Class B/C
 * assets carry minimums ~0.05-0.15x above Class A on lender term sheets [S~].
 */
export function requiredDscr(s: GameState, product: LoanProduct, condition?: string): number {
  const st = underwritingStandards(s);
  const loose = Math.max(0, st), shut = Math.max(0, -st);
  const worn = condition === "worn" || condition === "obsolete" ? 0.10 : 0;
  return Math.max(1, product.minDSCR * (1 + 0.25 * shut - 0.12 * loose) + worn);
}

function sizeRest(s: GameState, product: LoanProduct, byLtv: number, price: number, noiYr: number, ratePct: number, tight: number, stab?: StabView, klass?: string, condition?: string) {
  void price; void tight;
  // The debt-yield floor still moves with standards (below).
  const st = underwritingStandards(s);
  const loose = Math.max(0, st), shut = Math.max(0, -st);
  // A FLOATER IS SIZED AT THE STRESSED RATE. Every floating desk underwrites
  // coverage at the rate the loan could reach, not the one it starts at —
  // in practice the cap strike, which here is a point over the index at
  // closing (originate). Sizing at today's coupon would hand a floating
  // borrower more proceeds than a fixed one for the same building, which is
  // not a product anyone writes.
  // ...AND NEVER UNDER WHAT THE SAME SPREAD COSTS ON THE LONG INDEX. With a
  // steep curve (short rates far under long ones, as after a slump) a point
  // over today's floating coupon is still well under fixed money, and desks
  // stress to the higher of the cap strike and a long-rate floor — so a
  // floater never sizes larger than fixed paper on the same building.
  const uwRate = product.floating
    ? Math.max(ratePct + 1.0, ratePct - shortIndexOf(s.econ) + s.econ.indexRate)
    : ratePct;
  // COVERAGE IS THE DESK'S OWN LOSS MODEL ON THIS BUILDING'S INCOME
  // (2026-11-11). Not a ratio off a sheet: the advance at which the loan's
  // expected loss meets the desk's budget (deskAdvance), with the default
  // barrier set by THIS building's yield and the coupon the loan is
  // underwritten at — so a building yielding under its mortgage constant
  // sizes small because it would default the first year its value slipped,
  // and one yielding well over it sizes on value alone. The coverage the loan
  // closes at is an outcome, reported as `uwDscr`.
  //
  // And a permanent loan is repaid out of the building's income: a desk does
  // not write paper the rent roll cannot pay on the day it closes (the
  // repayment-capacity test of the Interagency Guidelines for Real Estate
  // Lending Policies, 12 CFR 34 Subpart D App. A) — coverage of at least one,
  // a definition rather than a cushion; the cushion over it is the model's.
  // Bridge money lends on the plan, not the rent roll, and is exempt.
  const yieldPct = price > 0 ? 100 * Math.max(0, noiYr) / price : 0;
  const kUw = product.termM <= product.ioM ? uwRate / 100 : 12 * monthlyPayment(1, uwRate, product.amortYears);
  // Coverage is sized AT THE LOAN'S OWN COVENANT (minDSCR): a desk does not
  // write a loan that is in breach of the coverage test the day it closes. It
  // sized to 1.00x and tested the covenant only afterwards — hidden while the
  // advance was held low, exposed once desks lent to their ceilings.
  const byCover = Math.max(0, noiYr) / Math.max(1e-6, kUw * requiredDscr(s, product, condition));
  // Off a bridge desk byModel is read only through min(byModel, byCover) and
  // byModel < byCover, so the search stops once the model is past coverage
  // (deskAdvance `enough`): both read the same as on the exact advance.
  const byModel = noiYr > 0 && price > 0
    ? deskAdvance(s, product, klass, 0, { yieldPct, ratePct: uwRate }, product.bridge ? undefined : (lo) => lo * price >= byCover) * price
    : 0;
  const byDscr = product.bridge ? byModel : Math.min(byModel, byCover);
  // DEBT YIELD. Coverage flatters a loan when rates are low and cap rates are
  // lower — you can cover 1.25x on a building yielding four points, and the
  // lender still has no equity underneath them. Since 2009 the desk also
  // sizes on NOI ÷ proceeds, and in a cheap-money market this is the binding
  // constraint far more often than LTV is.
  // THE DEBT-YIELD FLOOR IS LOWER ON APARTMENTS. The agencies write flats at
  // a seven-to-eight per cent debt yield where an office desk wants nine,
  // because a hundred households do not go dark on one date. A bank in an
  // apartment town sizes to the same fact or writes nothing. Fifteen per
  // cent off the floor is that gap.
  const dyFloor = product.debtYield * (klass === "multifamily" ? 0.85 : 1) * (1 + 0.25 * shut - 0.12 * loose);
  const byDebtYield = dyFloor > 0 ? Math.max(0, noiYr) / dyFloor : Infinity;
  const inPlace = Math.max(0, Math.round(Math.min(byLtv, byDscr, byDebtYield)));
  // THE STABILISED LEG. Capped by the as-is advance as well, because the
  // collateral today is still the collateral.
  const byStab = stab && stab.value > 0
    ? Math.max(0, Math.round(Math.min(byLtv, STAB_LTV * stab.value)))
    : 0;
  const principal = Math.max(inPlace, byStab);
  const onPlan = byStab > inPlace;
  return {
    principal: product.minLoan && principal < loanMin(s, product) ? 0 : principal,
    ratePct,
    // When the plan is what sized it, the in-place tests did not bind and
    // saying they did would send the borrower off to fix the wrong thing.
    dscrConstrained: !onPlan && byDscr < byLtv && byDscr <= byDebtYield,
    // ...and which half of it: the desk's loss model on this building's own
    // income, or the coverage test. A quote at 2.6x coverage labelled
    // "coverage" (Pelican, seed 31337) sends a borrower to fix income that
    // is not the problem (2026-11-18).
    modelConstrained: !onPlan && byDscr < byLtv && byDscr <= byDebtYield && byModel < byCover,
    dyConstrained: !onPlan && byDebtYield < byLtv && byDebtYield < byDscr,
    stabConstrained: onPlan,
    debtYield: principal > 0 ? Math.max(0, noiYr) / principal : 0,
    /** The coverage the loan closes at, at its underwriting coupon — an outcome of the sizing, not a sheet number. */
    uwDscr: principal > 0 ? Math.max(0, noiYr) / (principal * kUw) : 0,
    byLtv: Math.round(byLtv),
    byDscr: Math.round(byDscr),
    byCover: Math.round(byCover),
    byDebtYield: Math.round(byDebtYield),
  };
}

/**
 * HOW FAR A BRIDGE LENDER WILL GO AGAINST A STABILISED VALUE.
 *
 * Sixty to sixty-five per cent of the value the building reaches when the plan
 * is done, against a pro forma struck at the class's natural occupancy. That is
 * the transitional/bridge market as it is actually quoted, and it is the number
 * a value-add borrower solves their equity cheque from. It sits BELOW the
 * as-is advance rate on purpose and by fact: a lender advances less against a
 * number that has not happened yet than against one that has.
 *
 * A fact about the business, in the same register as the advance rates above.
 * The upside it buys is bought at a price the engine already models — floating,
 * three years, interest-only, two points, and a balloon that lands whether or
 * not the building ever let.
 *
 * [S~] Lender guides cap CRE bridge loans at 70% of stabilised value (Private
 * Lender Link, "Maximum LTV for CRE bridge loans", 2022; multifamily.loans),
 * Arbor at 75%; 65-75% of as-is is the common quote (rets.ai, 2026). 0.65 is
 * the conservative end of that range.
 */
export const STAB_LTV = 0.65;


type Contest = { lender: string; product: string; ratePct: number; principal: number; room?: number };

/** A quote's spread over its own benchmark: the ten-year for fixed paper, the short index for floating. */
function spreadOf(s: GameState, q: { product: string; ratePct: number }): number {
  const qp = productById(q.product);
  return q.ratePct - (qp?.floating ? shortIndexOf(s.econ) : s.econ.indexRate);
}

/**
 * THE BEST OTHER OFFER the borrower holds against the winner: the cheapest
 * spread among desks other than the winner's that would write the amount and
 * have room for this borrower (shopLoan's `writes`) — a cheaper desk that is
 * full is not an offer the borrower could have taken. Infinity when no other
 * desk would do the loan.
 */
function runnerUpSpread(s: GameState, won: { lender: string }, quotes: Contest[], amount: number): number {
  let best = Infinity;
  for (const q of quotes) {
    if (q.lender !== won.lender && q.principal >= amount * 0.98 && !(q.room !== undefined && q.room < amount)) best = Math.min(best, spreadOf(s, q));
  }
  return best;
}

/**
 * THE WINNER IS HELD TO THE RUNNER-UP (BANKING_COMPETITION_PLAN.md step 4).
 * A borrower with two term sheets takes the cheaper one back to the favourite
 * and asks it to match: the winning desk writes at the runner-up's spread less
 * one quote tick (0.01 pt, the precision every coupon is quoted to,
 * bankRatePct), never over its own quote and never under its own economic cost
 * on this loan (funding + this loan's expected loss + running cost + capital ×
 * hurdle, pricing.ts economicCost) — a desk does not lend below what the loan
 * costs it. A loan no other desk would write pays the winner's own quote. The
 * margin is then set deal by deal by the contest, not by a desk-wide dial.
 */
export function matchedRate(
  s: GameState, won: { lender: string; product: string; ratePct: number },
  quotes: Contest[], amount: number, value: number, klass?: string,
): number {
  const p = productById(won.product);
  if (!p || !(amount > 0)) return won.ratePct;
  const runner = runnerUpSpread(s, won, quotes, amount);
  const mine = spreadOf(s, won);
  if (!Number.isFinite(runner) || runner - 0.01 >= mine) return won.ratePct;
  const el = value > 0 ? loanEl(s, p, Math.max(0.05, Math.min(1, amount / value)), klass) : undefined;
  const cost = economicCost(deskPxOf(s, won.lender), lossClassOf(p), el);
  const spr = Math.min(mine, Math.max(cost, runner - 0.01));
  return +Math.max(0.05, won.ratePct - mine + spr).toFixed(2);
}

/**
 * WHAT THE COMPETITION FOR ONE NEW LOAN LOOKED LIKE (BANKING_COMPETITION_PLAN.md
 * step 2): the winning quote, the best quote from any OTHER desk that would
 * write the same amount and has room for it, and the winner's own economic
 * cost on the loan.
 * Spreads, not coupons — each over the benchmark its paper is written on — so
 * a floater beside a fixed loan does not read the yield curve as a margin.
 * Recorded on `s.loanCompete` by segment; changes nothing.
 */
/**
 * A NATIONAL DESK SHUT OUT FOR ROOM (lenders.ts parentOf): every desk with a
 * parent behind it that quoted the whole loan under the winner's coupon and
 * had no room for it is a call on that parent for the shortfall.
 */
export function noteShutOut(
  s: GameState, won: { lender: string; ratePct: number },
  quotes: { lender: string; ratePct: number; principal: number; room?: number }[], amount: number,
): void {
  for (const q of quotes) {
    if (q.lender === won.lender || q.room === undefined || q.room >= amount) continue;
    if (q.principal < amount * 0.98 || !(q.ratePct < won.ratePct) || !parentOf(q.lender)) continue;
    const l = (s.lenders ?? []).find((x) => x.name === q.lender);
    if (!l || l.failedM !== undefined) continue;
    l.parentCall = (l.parentCall ?? 0) + Math.round(amount - Math.max(0, q.room));
  }
}

export function noteCompetition(
  s: GameState, won: { lender: string; product: string; ratePct: number },
  quotes: { lender: string; product: string; ratePct: number; principal: number; room?: number }[],
  amount: number, value: number, klass?: string,
): void {
  const p = productById(won.product);
  if (!p || !(amount > 0)) return;
  const sprOf = (q: { product: string; ratePct: number }) => spreadOf(s, q);
  const cls = lossClassOf(p);
  const mine = sprOf(won);
  const best = runnerUpSpread(s, won, quotes, amount);
  const el = value > 0 ? loanEl(s, p, Math.max(0.05, Math.min(1, amount / value)), klass) : undefined;
  const margin = mine - economicCost(deskPxOf(s, won.lender), cls, el);
  const book = (s.loanCompete ??= {});
  const c: LoanCompete = (book[cls] ??= { n: 0, sole: 0, gapSum: 0, marginSum: 0 });
  noteShutOut(s, won, quotes, amount);
  c.n++;
  c.marginSum = +(c.marginSum + margin).toFixed(4);
  if (Number.isFinite(best)) c.gapSum = +(c.gapSum + (best - mine)).toFixed(4);
  else c.sole++;
}



/**
 * EVERY OTHER DESK'S OFFER TO YOU ON THIS BUILDING TODAY: the sheets open to
 * you that lend on what it is (income paper on a building with income, the
 * land desks on dirt), each quoted at your file as `quote` prices it for the
 * player. Only what a different desk would write — the contest a closing is
 * recorded against (noteCompetition).
 */
export function playerOffers(
  s: GameState, chosen: LoanProduct, price: number, noiYr: number,
  condition?: string, klass?: string, stab?: StabView, guarantor?: Guarantor, spec?: number, appraisal?: number,
): { lender: string; product: string; ratePct: number; principal: number }[] {
  const land = !(noiYr > 0);
  const out: { lender: string; product: string; ratePct: number; principal: number }[] = [];
  for (const p of PRODUCTS) {
    if (p.lender === chosen.lender) continue;
    if ((lossClassOf(p) === "land") !== land) continue;
    if (!productOpen(s, p) || !windowOpen(s, p) || !conditionOk(p, condition, spec)) continue;
    const q = quote(s, p, price, noiYr, klass, false, p.bridge ? stab : undefined, condition, guarantor, appraisal);
    if (q.principal > 0) out.push({ lender: p.lender, product: p.id, ratePct: q.ratePct, principal: q.principal });
  }
  return out;
}

/**
 * YOUR COUPON, MATCHED (BANKING_COMPETITION_PLAN.md step 4): the desk's sheet
 * rate for this loan held to just under the best other desk's offer to you on
 * the same building (matchedRate) — the term sheets a borrower circulates, the
 * same rule the firms and the private owners close at. What the quote screens
 * show and what `originate` signs; `sheetPct` is the desk's own ask.
 */
export function playerRate(
  s: GameState, product: LoanProduct, sheetPct: number, amount: number, price: number, noiYr: number,
  condition?: string, klass?: string, stab?: StabView, guarantor?: Guarantor, spec?: number, appraisal?: number,
): { ratePct: number; sheetPct: number; offers: ReturnType<typeof playerOffers> } {
  const offers = playerOffers(s, product, price, noiYr, condition, klass, stab, guarantor, spec, appraisal);
  const ratePct = matchedRate(s, { lender: product.lender, product: product.id, ratePct: sheetPct }, offers, amount, price, klass);
  return { ratePct, sheetPct, offers };
}

// `lev` scales the loan down from the lender's maximum — the player's dial.
// Pass the same `stab` the quote screen used — without it, bridge paper sizes
// on in-place income at close after showing a stabilised takeout on the card.
// `guarantor` is the sponsor the term sheet was struck on: a recourse desk
// prices a strong name a tenth under and caps a thin one, so a closing that
// sizes without it writes a different coupon and principal than it quoted.
export function originate(
  s: GameState, product: LoanProduct, price: number, noiYr: number, lev = 1,
  condition?: string, klass?: string, stab?: StabView, guarantor?: Guarantor, spec?: number, appraisal?: number,
): Loan | null {
  if (!productOpen(s, product)) return null;
  if (!windowOpen(s, product)) return null;
  if (!conditionOk(product, condition, spec)) return null;
  const full = quote(s, product, price, noiYr, klass, false, stab, condition, guarantor, appraisal);
  const qd = { ...full, principal: Math.round(full.principal * Math.max(0, Math.min(1, lev))) };
  if (qd.principal < 100_000) return null;
  // ...at the rate the other desks' offers hold it to (playerRate)
  const matched = playerRate(s, product, full.ratePct, qd.principal, price, noiYr, condition, klass, stab, guarantor, spec, appraisal);
  qd.ratePct = matched.ratePct;
  const pmt = scheduledPayment(qd.principal, qd.ratePct, product.ioM > 0, product.amortYears);
  // No lender writes floating paper without a cap in place at closing. The
  // premium is a real cost of choosing the cheaper coupon, and it comes out of
  // the same equity cheque — which is the honest way to compare a floater to a
  // fixed loan rather than pretending the coupon is the whole story.
  const capStrike = product.floating ? +(shortIndexOf(s.econ) + 1.0).toFixed(2) : undefined;
  const loanOut: Loan = {
    product: product.id,
    floating: product.floating,
    ...(product.floating ? { bench: "short" as const } : {}),
    cap: capStrike !== undefined ? { strike: capStrike, expiresM: s.month + Math.min(product.termM, CAP_TERM_M) } : undefined,
    capPremium: capStrike !== undefined ? capPremiumOn(qd.principal) : undefined,
    points: product.points,
    recourse: product.recourse,
    prepay: product.prepay,
    prepayUntilM: s.month + product.prepayM,
    kicker: product.kicker,
    principal: qd.principal,
    balance: qd.principal,
    ratePct: qd.ratePct,
    // THE MARGIN IS LOCKED AT SIGNING; ONLY THE INDEX MOVES. A floater resets
    // to index + spread every month (serviceLoan), and the spread it resets
    // to is the one it was signed at — the sheet spread plus that day's
    // credit-window premium, the desk's appetite, the borrower's standing and
    // relationship (deskRatePct) — as facility.ts already does. Storing the
    // bare sheet spread dropped every one of those the month after closing:
    // a floater signed in a crunch fell a point or more the next month while
    // the fixed loan beside it stayed at the crunch price.
    spread: +(qd.ratePct - (product.floating ? shortIndexOf(s.econ) : s.econ.indexRate)).toFixed(2),
    ioUntilM: s.month + product.ioM,
    amortYears: product.amortYears,
    maturityM: s.month + product.termM,
    monthlyPmt: pmt,
    // The covenant is what the loan was underwritten to, never tighter than
    // the desk's normal: a loan signed in loose credit is not in breach the
    // month after it closes.
    minDSCR: +Math.min(product.minDSCR, requiredDscr(s, product, condition)).toFixed(2),
    maxLTV: product.maxLTV,
    sweep: false,
    cleanQs: 0,
    originM: s.month,
    origValue: Math.round(price),   // what it appraised for the day the desk signed — the statement's "LTV then"
  };
  // YOUR LOAN IS IN THE SAME CONTEST AS THE STREET'S (BANKING_COMPETITION_PLAN.md
  // step 3): what every other desk would have written you today on the same
  // building, at your file, recorded beside the firms' and the owners' loans.
  noteCompetition(s, { lender: product.lender, product: product.id, ratePct: qd.ratePct }, matched.offers, qd.principal, price, klass);
  bumpLenderRel(s, product.lender, 2);   // a closed loan starts a file
  s.creditRec = noteLoanClosed(s, s.creditRec, product.termM);   // ...and a line on the record (step 9.08b)
  return loanOut;
}

/**
 * THE COVERAGE COVENANT TESTS A YEAR, AT EACH QUARTER END.
 *
 * It was tested every month on this month's rent roll annualised, so one lease
 * rolling over made a cure, the next month's stub another, and the one after a
 * third — a playtest replay (seed 12007, a Harbor loan) paid four covenant
 * cures in four consecutive months, each with its own news line, two of them
 * $6-8K top-ups. That is not how the paper reads. A commercial loan agreement
 * tests debt service coverage on the property's trailing-twelve-month NOI and
 * tests it quarterly; the cash trap it springs is lifted after two consecutive
 * passing quarters (the sources on the two constants below). One lumpy month
 * is a twelfth of the test, and the trap sits for a quarter at a time.
 *
 * The history is the deed's own booked NOI (Holding.noi12, pushed in sim.ts
 * from the same dollars `logBooks("noi")` books): one quantity, one answer.
 * With under a year of it (a fresh purchase, an old save) the months there are
 * are annualised, the convention an agreement uses for a loan younger than its
 * test period; with none, today's run-rate stands in, which is what the test
 * read before.
 */
export const COVENANT_TRAIL_M = 12;      // [S] trailing-twelve-month DSCR: UBS Commercial Mortgage Securitization Corp. 424B2, CCUBS 2017-C1 (Yorkshire & Lexington Towers: cash management trigger on "the debt service coverage ratio ... based on the trailing twelve-month period"); Barclays Commercial Mortgage Securities 424B2 (2026), Embassy Suites San Luis Obispo ("the trailing 12-month period DSCR falling below 1.20x")
export const COVENANT_TEST_EVERY_M = 3;  // [S] tested at each calendar quarter end; the trap is lifted once T-12 DSCR passes "for two consecutive quarters" (UBS 2017-C1, ibid.; Barclays 2026: "for one calendar quarter")
/** Mar, Jun, Sep, Dec (month 0 is January). */
export function covenantTestMonth(m: number): boolean {
  return m % COVENANT_TEST_EVERY_M === COVENANT_TEST_EVERY_M - 1;
}

/** The NOI the coverage covenant reads: the deed's trailing twelve months as booked. */
export function covenantNoiYr(s: GameState, rec: ParcelRecord, h: Holding): number {
  const hist = h.noi12;
  if (!hist || !hist.length) return ownedHoldingNoiYrFromRec(s, rec, h);
  const last = hist.slice(-COVENANT_TRAIL_M);
  const sum = last.reduce((a, b) => a + b, 0);
  // Under a year of history: the months there are, annualised (12 a year).
  return last.length >= COVENANT_TRAIL_M ? sum : (sum * 12) / last.length;
}

export function dscr(rec: ParcelRecord, s: GameState, h: Holding): number | null {
  if (!h.loan) return null;
  const ds = h.loan.monthlyPmt * 12;
  if (ds <= 0) return null;
  return covenantNoiYr(s, rec, h) / ds;
}

/**
 * WHAT THE LENDER THINKS THE BUILDING IS WORTH. A covenant is tested against
 * an appraisal, and a lender orders one a year, not every month; an appraiser
 * anchors on last year's figure and the comps behind it, so the appraisal
 * trails the market. Geltner (1993, "Estimating Market Values from Appraised
 * Values without Assuming an Efficient Market", JRER) puts the weight an
 * annual appraisal gives the current year's market value at about 0.4 [S~].
 * Below the market in a rise, above it in a fall: one bad quarter no longer
 * trips every LTV covenant at once.
 */
const APPRAISAL_ALPHA = 0.4;   // [S~] Geltner 1993, annual appraisal smoothing parameter
export function lenderValue(s: GameState, rec: ParcelRecord, h: Holding, parcels: ParcelTable): number {
  return h.apprV ?? ownedHoldingValueFromRec(s, rec, h, parcels);
}
function reappraise(s: GameState, rec: ParcelRecord, h: Holding, parcels: ParcelTable): void {
  // A LENDER ORDERS AN APPRAISAL AT EVERY CLOSING. The appraisal was only ever
  // re-struck on its own annual clock, never at a refinance, a renewal or a
  // delivery, so a new loan's covenant could read a year-old appraisal of a
  // different loan's collateral — a land loan's dirt behind the mini-perm that
  // replaced it. The note's own closing value is its first appraisal (the mark
  // when the paper recorded none), and the annual clock runs from the closing.
  if (h.loan && (h.apprM === undefined || h.apprM < h.loan.originM)) {
    h.apprV = Math.round(h.loan.origValue ?? ownedHoldingValueFromRec(s, rec, h, parcels));
    h.apprM = h.loan.originM;
    return;
  }
  if (h.apprM !== undefined && s.month - h.apprM < 12) return;
  const mark = ownedHoldingValueFromRec(s, rec, h, parcels);
  h.apprV = Math.round(h.apprV === undefined ? mark : APPRAISAL_ALPHA * mark + (1 - APPRAISAL_ALPHA) * h.apprV);
  h.apprM = s.month;
}

export function ltv(rec: ParcelRecord, s: GameState, h: Holding, parcels: ParcelTable): number | null {
  if (!h.loan) return null;
  const v = lenderValue(s, rec, h, parcels);
  return v > 0 ? h.loan.balance / v : null;
}

/**
 * Principal a sponsor must inject to put covenants back onside — the named
 * equity-cure amount. Same maths the monthly cure cheque uses, so a workout
 * file never asks for a flat "12% of balance" when the real gap is smaller
 * (or larger).
 */
export function equityCureNeed(rec: ParcelRecord, s: GameState, h: Holding, parcels: ParcelTable, opts?: { coverage?: boolean }): number {
  const loan = h.loan;
  if (!loan) return 0;
  // No coverage covenant, no coverage cure (see the covenant test in tickLoan).
  // `coverage: false` — the coverage test is not in breach on the record (it is
  // struck at quarter ends, tickLoan), so a cheque this month cures only the
  // loan-to-value leg.
  const d = loan.minDSCR > 0 && opts?.coverage !== false ? dscr(rec, s, h) : null;
  // No LTV covenant during the term, no LTV cure (LoanProduct.ltvMaintenance).
  const l = ltvTested(loan) ? ltv(rec, s, h, parcels) : null;
  // THE CURE IS SIZED AGAINST THE VALUE THE TEST READS — the lender's
  // appraisal (lenderValue), not this month's mark. One quantity, one answer:
  // sized on the mark while the covenant read the appraisal, a $121K cure on a
  // Harbor loan left LTV at 0.844 against 0.82 and the sweep running (debt/
  // ltv.mjs, 2026-11-27); in a rising market the same split overpaid.
  const value = lenderValue(s, rec, h, parcels);
  let target = loan.balance;
  if (d !== null && d < loan.minDSCR && d > 0) {
    target = Math.min(target, loan.balance * (d / loan.minDSCR));
  }
  // NO INCOME, NO COVERAGE CURE (2026-11-20). With nothing coming in there is
  // no balance at which the rent roll covers the payment, so no paydown puts
  // the coverage test back onside. This asked for 12% of the balance anyway
  // ("a meaningful paydown"), and the monthly cure below took it again every
  // month the building stayed empty: measured on a replay, a non-recourse
  // loan paid from $1.74M to $0.81M in six months out of the firm's cash,
  // with no choice offered, after its one tenant left. The coverage breach
  // stands (the sweep, then the workout desk after two years); what the
  // sponsor can be asked to cure with a cheque is the loan-to-value test
  // below, which has an answer.
  if (l !== null && l > loan.maxLTV && value > 0) {
    target = Math.min(target, loan.maxLTV * value);
  }
  return Math.max(0, Math.ceil(loan.balance - target));
}

// One month of debt life for a holding. Returns the cash the loan takes this
// month (debt service, plus any sweep of surplus cash flow). `paid.principal`
// reports how much of that cash was PRINCIPAL beyond the schedule — the swept
// surplus — so the caller books it as principal repaid (logPrincipal), not as
// debt service: the cash leaves the deed the same way, but the Books page's
// debt service is interest, scheduled amortisation and fees, and a prepayment
// is none of those.
export function tickLoan(
  s: GameState, parcels: ParcelTable, rec: ParcelRecord | null, h: Holding, assetCF: number,
  paid: { principal: number } = { principal: 0 },
): number {
  const loan = h.loan;
  if (!rec) return 0;
  // A MEZZ THAT OUTLIVES ITS SENIOR IS STILL A NOTE. This returned before the
  // junior was looked at whenever the first mortgage was gone (paid off, cured,
  // retired at its own balloon), so a mezz with no senior in front of it paid
  // no coupon and never reached its maturity: free money for as long as the
  // deed was held. The junior is serviced on its own when it stands alone.
  if (!loan) return h.mezz && h.mezz.balance > 0 ? serviceMezz(s, parcels, rec, h) : 0;
  const q = s.month;
  reappraise(s, rec, h, parcels);

  // AN ACCELERATED LOAN IS NOT SERVICED. Once the lender has filed, the whole
  // balance is due and nobody sends the monthly cheque any more — the meter
  // runs at the default rate against the COLLATERAL instead, which is why the
  // credit bid at the July sale is always bigger than the balance you
  // remember. Cash stops leaving; the hole grows where the building is.
  //
  // …unless the firm can still write the cure cheque. A foreclosure filing is
  // not a deed: until the hammer falls the arrears are payable, and a sponsor
  // with cash or an open line does not sit on both while the auction calendar
  // runs. Auto-cure lives in tickWorkouts; here we only accrue when the file
  // is still open after that desk has had its chance.
  // Only the SENIOR's filing accelerates the senior. A mezz holder's filing is
  // the junior's remedy: the intercreditor agreement keeps the two notes apart,
  // and the first mortgage stays current while the junior's meter runs
  // (serviceMezz).
  const wFcl = s.workouts?.[h.bbl];
  if (wFcl?.stage === "foreclosure" && !wFcl.junior) {
    wFcl.accrued = Math.round((wFcl.accrued ?? 0) + (loan.balance * (loan.ratePct + 2)) / 100 / 12);
    return 0;
  }

  // floating: reprice off the live index — through the cap, if one was bought
  if (loan.floating ?? loan.product === "float") {
    if (loan.cap && q >= loan.cap.expiresM) {
      delete loan.cap;
      s.news.unshift({ q, kind: "info", text: `Rate cap expired · ${rec.address}. Loan floating unhedged.` });
    }
    const idx = loan.bench === "short" ? shortIndexOf(s.econ) : s.econ.indexRate;
    const effIndex = loan.cap ? Math.min(idx, loan.cap.strike) : idx;
    loan.ratePct = +(effIndex + loan.spread).toFixed(2);
  }
  // The payment is re-cut every month, and it has to be: a loan that leaves
  // its interest-only period must start amortising. This used to recompute
  // only for floating paper, so every FIXED loan with an IO period — the bank
  // five-year, the participating paper, the mezzanine — quietly stayed
  // interest-only for its whole term, understating debt service for years.
  // Worse, the IO payment was rounded down, so the balance crept UPWARD a few
  // cents a month forever. Recomputing over the remaining amortisation term
  // reproduces the same schedule a level-payment loan would follow, and it
  // cannot drift below the interest.
  const io = q < loan.ioUntilM;
  recastPayment(loan, q);

  const interest = (loan.balance * loan.ratePct) / 100 / 12;
  const principalPay = io ? 0 : Math.max(0, Math.min(loan.balance, loan.monthlyPmt - interest));
  if (!loan.sweep && s.month % 12 === 0) bumpLenderRel(s, loanLender(loan), 0.6);
  loan.balance = Math.max(0, loan.balance - principalPay);
  let cashOut = loan.monthlyPmt;

  // covenants — after a 12-month stabilization holiday, so a building you
  // just bought with honest vacancy isn't in default before the ink dries
  const holiday = q < (loan.holidayUntilM ?? loan.originM + 12);
  // A LOAN WITH NO COVERAGE COVENANT HAS NO COVERAGE TEST. The land loan is
  // written at minDSCR 0 because dirt has no income to cover anything; but a
  // lot carries its property tax, so its NOI is a small negative number, and
  // `d < 0` read as a breach of a covenant the paper does not have. Every land
  // loan then "breached" the month its holiday ended and the equity cure below
  // demanded 12% of the balance — every month — from a developer whose loan
  // sat at 11% LTV. Measured on one 26-month build: $4.3M of cash forced into
  // the land loan before delivery. The LTV covenant (70%) still applies.
  const d = loan.minDSCR > 0 ? dscr(rec, s, h) : null;
  // AND A NOTE WITH NO LTV MAINTENANCE TEST HAS NO LTV TEST. Life-company,
  // conduit and agency paper test loan-to-value at the closing table and
  // police the term on coverage (LoanProduct.ltvMaintenance); bank and bridge
  // paper re-appraise and test it.
  const l = ltvTested(loan) ? ltv(rec, s, h, parcels) : null;
  // COVERAGE IS STRUCK AT THE QUARTER END, ON THE TRAILING TWELVE MONTHS
  // (dscr, covenantTestMonth), and the result stands until the next test: a
  // breach found in March traps cash through May, and a pass in March is not
  // undone by April's rent roll. The LTV leg still reads the lender's annual
  // appraisal every month, as before.
  const dTest = loan.minDSCR > 0 && covenantTestMonth(q);
  if (holiday || !(loan.minDSCR > 0)) delete loan.dscrFail;
  else if (dTest) loan.dscrFail = d !== null && d < loan.minDSCR;
  const dFail = !!loan.dscrFail;
  const lFail = !holiday && l !== null && l > loan.maxLTV;
  let breached = dFail || lFail;

  /**
   * THE EQUITY CURE — a sponsor with the money does not lose a building.
   *
   * The fault this fixes was the worst one in the game. A covenant breach on
   * ONE property walked to the workout desk after 24 months and on to
   * foreclosure, and nothing on that path ever looked at the firm. Measured
   * before this existed: 21 of 21 workout files opened while the firm was
   * holding more than $20M of cash, every one of them a covenant cause, and
   * files sat at stage=foreclosure for 321 months with the money in the bank.
   * The worst case was a firm with $221M losing a building whose loan payment
   * was $6,741 a month over a $90,000 cure.
   *
   * That is not a hard game, it is a wrong one. The payment was being made
   * every month — `cashOut` leaves whatever the covenants say — so the loan was
   * CURRENT, and no lender forecloses a current loan. What a lender does with a
   * technical default is trap the cash flow and demand a cure; what a sponsor
   * with capital does is write the cheque. It is a named clause in commercial
   * loan agreements — an equity cure right — and its absence here meant the
   * game modelled the trap without modelling the obvious answer to it.
   *
   * So: pay down principal to the covenant out of cash the firm actually has.
   * An equity cure is a sponsor cheque — paid-in capital, not a revolver draw;
   * the line is for operations and keeping other loans current, and cross-
   * default freezes using it to paper over a mortgage covenant. Rich firms
   * with cash still cure; thin levered firms must feel leverage. It is not free
   * and it is not a rail. It costs real money in the month it happens, it is
   * bounded by fundable cash, and a firm that cannot afford it breaches
   * exactly as before — sweep, workout desk, foreclosure.
   *
   * NO NEW CONSTANT. The cure target is the covenant itself. Debt service is
   * proportional to balance at a fixed rate and term — exactly so while
   * interest-only — so scaling the balance by `d / minDSCR` scales the payment
   * by the same factor and lands DSCR on its minimum; the LTV leg is
   * `maxLTV x value` by definition. Whichever binds, binds.
   */
  // ...AND IT IS A RIGHT, NOT AN OBLIGATION (2026-11-20): an owner who has
  // told the firm not to cure by itself (`noAutoCure`, the Debt page) keeps
  // the cash; the breach stands, the sweep and the two-year clock run, and
  // the cheque is the owner's to write by hand (paydownLoan) or not at all.
  //
  // ONLY WHAT A CHEQUE CAN CURE (2026-11-28). With no income (DSCR at or under
  // zero) there is no balance at which the building covers its payment, so no
  // paydown ends a coverage breach (the NO INCOME note in equityCureNeed). The
  // cure used to pay the LTV gap anyway — sponsor cash into a default that
  // stood regardless: a playtest's emptied building took $746K of principal
  // from the firm in one month on a $1.52M Pelican note and stayed in breach.
  // The breach, the sweep and the two-year clock run exactly as before; the
  // owner can still pay down by hand.
  //
  // ONE CURE A QUARTER FOR COVERAGE. The cheque for a coverage breach is
  // written in the month the test finds it; a partial one leaves the trap on
  // until the next quarter's test, not a top-up every month in between. An LTV
  // breach is still cured the month the appraisal shows it.
  // (The no-income rule above reads the same trailing twelve months: with no
  // income over a year, no cheque passes the next quarter's test either.)
  const uncurable = d !== null && d < loan.minDSCR && d <= 0;
  let announced = false;
  if (((dTest && dFail) || lFail) && !uncurable && !s.noAutoCure && fundableNow(s, parcels, { allowLoc: false }) > 0) {
    const need = equityCureNeed(rec, s, h, parcels, { coverage: dFail });
    // Cash only — sponsor cheque, not a line draw. Taken immediately so two
    // breached buildings in the same month cannot both spend the same dollar.
    const pay = fundCashNeed(s, parcels, need, { allowLoc: false });
    if (pay > 0) {
      loan.balance = Math.max(0, loan.balance - pay);
      // PRINCIPAL, NOT DEBT SERVICE: the cheque is a prepayment (logPrincipal).
      logPrincipal(s, -pay, h.bbl);
      loan.curedPaid = (loan.curedPaid ?? 0) + pay;
      recastPayment(loan, q);
      // Re-test against the loan as it now stands. A cure that covered the
      // whole gap ends the breach this month; a partial one does not, and the
      // sweep and the clock go on exactly as they did.
      const d2 = dFail ? dscr(rec, s, h) : null;
      const l2 = ltvTested(loan) ? ltv(rec, s, h, parcels) : null;
      const still = (d2 !== null && d2 < loan.minDSCR) || (l2 !== null && l2 > loan.maxLTV);
      // EVERY CURE IS ANNOUNCED WITH ITS AMOUNT (owner, 2026-11-27). The line
      // used to be written only when the loan was already swept, so a breach
      // cured in the month it happened took the cash in silence — $115K,
      // $248K and $284K of one Harbor loan's principal in a year with nothing
      // on the news but the cash balance (playtest F1).
      const amt = pay >= 1e6 ? money(pay) : `$${Math.round(pay / 1000)}K`;
      const legs: string[] = [], tests: string[] = [];
      if (dFail && d !== null) { legs.push(`DSCR (last 12 months) ${d.toFixed(2)}`); tests.push(`${loan.minDSCR.toFixed(2)}x`); }
      if (lFail && l !== null) { legs.push(`LTV ${Math.round(100 * l)}%`); tests.push(`${Math.round(100 * loan.maxLTV)}%`); }
      const leg = legs.join(" and "), test = tests.join(" and ");
      if (!still) {
        s.news.unshift({
          q, kind: "warn",
          text: `Covenant cure · ${rec.address}: paid ${amt} of principal to ${loanLender(loan)} from cash — `
            + `${leg} against the ${test} test${tests.length > 1 ? "s" : ""}. Balance ${money(loan.balance)}, payment now `
            + `$${loan.monthlyPmt.toLocaleString()}/mo. (Cures are automatic; turn them off on the Debt page.)`,
        });
        loan.sweep = false;
        loan.breachMs = 0;
        loan.cleanQs = 0;
        loan.dscrFail = false;   // the cheque put coverage back onside: the breach is off the record
        breached = false;
      } else {
        s.news.unshift({
          q, kind: "warn",
          text: `Covenant breach · ${rec.address} (${leg}): paid ${amt} of principal from cash toward a `
            + `${money(need)} cure — not enough; cash flow trapped.`,
        });
      }
      announced = true;
    }
  }

  if (breached) {
    if (!loan.sweep && !announced) {
      s.news.unshift({
        q, kind: "warn",
        text: `Covenant breach at ${rec.address} (${dFail && d !== null ? `DSCR (last 12 months) ${d.toFixed(2)}` : `LTV ${(100 * (l ?? 0)).toFixed(0)}%`}) — cash flow trapped.`,
      });
    }
    if (!loan.sweep) bumpLenderRel(s, loanLender(loan), -3);  // a tripped covenant sours the coffee
    loan.sweep = true;
    loan.cleanQs = 0;
    loan.breachMs = (loan.breachMs ?? 0) + 1;
    // A SWEEP THAT NEVER CURES IS A DEFAULT.
    //
    // The breach counter reset to zero every month it was still broken, so a
    // building could sit in permanent breach for forty years, cash trapped,
    // and nothing further ever happened to it. That is not what a lender does.
    // Two clean quarters lifts the sweep; two straight YEARS of breach and the
    // file goes to the workout desk, which is where the covenant cause
    // declared in types.ts was always supposed to come from.
    if ((loan.breachMs ?? 0) >= 24 && !s.workouts?.[h.bbl]) {
      // Ask for the real equity-cure dollars, not a flat 12% of balance — a
      // file that demanded more cash than the covenant gap is how solvent
      // books were walked to foreclosure over a technical default.
      const cure = Math.max(equityCureNeed(rec, s, h, parcels), Math.round(loan.balance * 0.03));
      openWorkout(s, h.bbl, "covenant", cure);
      s.news.unshift({
        q, kind: "warn",
        text: `Workout · ${rec.address}: covenants broken for two years. `
          + `${loanLender(loan)} options: inject `
          + `${cure >= 1e6 ? `${money(cure)}` : `$${Math.round(cure / 1000)}K`} of equity, `
          + `restructure, or hand back the deed. No filing while payments are current.`,
      });
    }
  } else if (loan.sweep && covenantTestMonth(q)) {
    // TWO CLEAN QUARTERS, NOT TWO CLEAN MONTHS. This counted every month, so
    // "two clean quarters lifts the sweep" lifted it after two months. The
    // count runs on the quarter-end tests the agreement strikes (UBS 2017-C1:
    // two consecutive quarters).
    loan.cleanQs++;
    bumpLenderRel(s, loanLender(loan), 0.1);
    if (loan.cleanQs >= 2) {
      loan.sweep = false;
      loan.breachMs = 0;
      s.news.unshift({ q, kind: "info", text: `Covenants cured at ${rec.address}; cash sweep lifted after two passing quarters.` });
    }
  }
  // sweep: surplus asset cash flow pays down principal instead of reaching you
  if (loan.sweep) {
    // The trap takes the surplus, never more than the note: a sweep that
    // outran the balance booked principal that no longer existed.
    const surplus = Math.min(Math.max(0, assetCF - loan.monthlyPmt), loan.balance);
    if (surplus > 0) {
      loan.balance = Math.max(0, loan.balance - surplus);
      cashOut += surplus;
      paid.principal += surplus;   // a prepayment, booked as principal by the caller
    }
  }
  // ARREARS. The building does not cover its own debt service and the firm
  // cannot make up the difference from cash OR the undrawn line — so the
  // payment will not arrive. The monthly cheque still leaves via monthCF
  // (portfolio accounting); this clock only asks whether the sponsor could
  // fund it. One bad month is a timing problem; a quarter of them is a file.
  const gap = Math.max(0, Math.ceil(loan.monthlyPmt - assetCF));
  // the lease-up reserve funds the gap before the sponsor is asked to (sim.ts)
  const short = gap > 0 && gap > leaseUpRoom(h) && s.cash < 0 && fundableNow(s, parcels) < gap - leaseUpRoom(h);
  loan.arrearsMs = short ? (loan.arrearsMs ?? 0) + 1 : 0;
  // MONTHS ONE AND TWO USED TO SAY NOTHING AT ALL. The three-month clock that
  // ends with a lender's file, a notice period and a July auction started in
  // total silence — the first the owner heard of it was the file being opened,
  // by which time two thirds of the runway was gone. The clock is unchanged;
  // only the silence is.
  if (short && (loan.arrearsMs ?? 0) < 3) {
    s.news.unshift({
      q, kind: "warn",
      text: `Missed payment · ${rec.address}: debt service not covered and no cash to fund it — `
        + `$${Math.round(gap / 1000)}K short, month ${loan.arrearsMs}. `
        + `${loanLender(loan)} files at three months, then notice and auction.`,
    });
  }
  // ninety days past due is a default on the record, whatever file is open (step 9.08b)
  if ((loan.arrearsMs ?? 0) >= DEFAULT_DPD_M) s.creditRec = noteLoanDefault(s, s.creditRec, loan);
  if ((loan.arrearsMs ?? 0) >= 3 && !s.workouts?.[h.bbl]) {
    openWorkout(s, h.bbl, "arrears", Math.round(loan.monthlyPmt * (loan.arrearsMs ?? 3)));
    s.news.unshift({
      q, kind: "warn",
      text: `Three months of missed payments at ${rec.address}. ${loanLender(loan)} has `
        + `opened a default file; arrears ${Math.round(loan.monthlyPmt * (loan.arrearsMs ?? 3) / 1000)}K `
        + `due or foreclosure follows.`,
    });
  }

  // Crumb balances from float math used to sit forever (IO land loans at a
  // dollar a month never amortise to exact zero). Under a dollar is noise —
  // clear the lien so a ground lease or sale is not blocked by rounding.
  if (loan.balance > 0 && loan.balance < 1) loan.balance = 0;
  if (loan.balance === 0) {
    h.loan = null;
    // Senior gone — mezz is still a claim; it does not vanish with the first lien.
    cashOut += serviceMezz(s, parcels, rec, h);
    return cashOut;
  }

  // the balloon. An automatic refi rolls the SAME balance — the bank isn't
  // in the business of handing you equity unasked. Cash-out is a choice you
  // make with the Refi button.
  // A loan already in workout is past its maturity by definition. The file is
  // the process now; the refinancing ladder does not get to run again every
  // month underneath it.
  if (q >= loan.maturityM && !s.workouts?.[h.bbl]) {
    const coll = debtCollateral(s, parcels, h, rec);
    const { value, noi, quoteClass, hair, stab } = coll;
    // Walk DOWN the desk, not off a cliff. A maturing loan is refinanced by
    // whoever will write it: the agency first, then the bank, and if neither
    // will, hard money at hard-money prices. That last one is not a rescue —
    // it is a coupon that eats the building's cash flow — but it is what
    // actually happens, and it turns "you got unlucky at the balloon" into
    // "you are now paying for how you financed this".
    // A leased fee with a coupon walks the income desks; vacant dirt keeps
    // the land loan as its only takeout. Bridge gets the stabilised view the
    // same way the Refi card does — one underwriting, not two.
    //
    // EVERY DESK THAT WRITES INCOME PAPER, not three of them. The ladder used to
    // read savings → harbor → cordage, which left out the life company, the
    // conduit and the 25-year bank sheet — so a building that Pelican or
    // Meridian Street would have refinanced at a point and a half over the index
    // fell to Cordage bridge at spread 4.10 instead, and the borrower could not
    // tell the difference between "the market will not renew this" and "the
    // ladder did not ask". A maturing performing loan is renewed by whoever will
    // write it, and a borrower takes the cheapest of them.
    const { fee, product, qd, guarantor } = balloonLadder(s, parcels, h, rec, loan.balance);
    let renewed = false;
    // The desk has to advance the balance; the fee is paid from the account,
    // or added to the note when the desk's sizing has room for it too.
    if (qd.principal >= loan.balance && (qd.principal >= loan.balance + fee || fundableNow(s, parcels) >= fee)) {
      const rolled = loan.balance;
      // ORIGINATE CAN REFUSE. It returns null on a shut window, a failed
      // condition test or a sub-$100k cheque, and this used to assume it never
      // did: the deed came out free and clear, the 1% fee was paid anyway, and
      // the lender's paper simply evaporated. Guard it and walk the rest of the
      // ladder's answers — retire it, write the gap, or open a file.
      const fresh = originate(s, product, value, noi, hair.mult, h.condition, quoteClass, stab, guarantor, rec.buildSpec);
      if (fresh) {
        h.loan = fresh;
        fresh.balance = fresh.principal = rolled;
        // AND IT RESPECTS THE IO PERIOD. Recutting the rolled balance as a
        // level annuity regardless of `product.ioM` overstated the payment for
        // the whole interest-only run — the same quantity the partial-refi
        // branch below already computes correctly, with two answers.
        const feePaid = fundCashNeed(s, parcels, fee);
        logBooks(s, "debtSvc", feePaid, h.bbl);
        // A FEE THE ACCOUNT CANNOT WRITE IS ADDED TO THE NOTE — the desk sized
        // the balance plus the fee for exactly this (the test above), and it
        // is what the holdover extension already does. Taking a partial
        // payment and booking only what arrived let the rest of the fee
        // simply not exist.
        if (feePaid < fee) {
          fresh.balance = fresh.principal = rolled + (fee - feePaid);
        }
        recastPayment(fresh, q);
        renewed = true;
        // THE DOCKET HAS TO SAY IT RENEWED. A balloon rolling onto new paper at
        // a new rate for a new term is one of the largest events in a levered
        // book, and a news line alone is a line the player scrolls past. Stamped
        // with the month so the inbox row appears once and cannot stop the clock
        // twice, and so it is distinguishable from a purchase or a chosen refi,
        // which also open paper this month and are not surprises.
        (fresh as { renewedM?: number }).renewedM = q;
        s.news.unshift({
          q, kind: "deal",
          text: `Balloon renewed · ${rec.address} · ${product.lender} · `
            + `${money(rolled)} at ${qd.ratePct.toFixed(2)}% for ${Math.round(product.termM / 12)} years, `
            + `$${fresh.monthlyPmt.toLocaleString()}/month, $${(fee / 1000).toFixed(0)}K fee. `
            + `No cash out; refinance separately for that.`,
        });
      }
    }
    if (!renewed) {
      const payoff = loan.balance + fee;
      const shortfall = payoff - qd.principal;
      // Prefer retiring the note when liquidity covers the whole balloon —
      // cleaner than papering a scrap takeout. Then bridge a partial refi.
      // Only open a workout file when the firm cannot fund either path.
      const mezzDue = h.mezz?.balance ?? 0;
      if (fundableNow(s, parcels) >= payoff + mezzDue) {
        const paid = fundCashNeed(s, parcels, payoff + mezzDue);
        // The fee is the cost; the senior and the mezz are principal repaid.
        const feePaid = Math.min(fee, paid);
        if (feePaid > 0) logBooks(s, "debtSvc", feePaid, h.bbl);
        logPrincipal(s, -(paid - feePaid), h.bbl);
        h.loan = null;
        if (h.mezz) h.mezz = null;
        s.news.unshift({
          q, kind: "deal",
          text: `Balloon at ${rec.address}: no refinance available; repaid the `
            + `${money(payoff)} loan${mezzDue ? ` and ${money((mezzDue))} of mezz` : ""} from firm liquidity. Free and clear.`,
        });
      } else if (fundableNow(s, parcels) >= shortfall) {
        const paid = fundCashNeed(s, parcels, shortfall);
        // AND IT GOES ON THE BOOKS. The branch above books its fee; this one
        // took the money and said nothing, so the largest single cheque a
        // levered owner ever writes — the gap at a balloon, when the market
        // will not refinance what it lent you — was invisible on the Books
        // page. Cash simply dropped. Found by reconciling cash against the
        // ledger month by month over fifty years: three of the four
        // unexplained movements in the sample were this line, matching the
        // news item to the penny, and it cost one seed $1.17M of silence.
        // The fee is the cost; the rest is principal the smaller takeout did
        // not refinance — repaid, not spent (logPrincipal).
        const feePaid = Math.min(fee, paid);
        if (feePaid > 0) logBooks(s, "debtSvc", feePaid, h.bbl);
        logPrincipal(s, -(paid - feePaid), h.bbl);
        // Size at the haircut quote the shortfall maths used — originating at
        // lev=1 with no hair (and the wrong class on land) used to write a
        // bigger loan than "today's market only refinances $X" claimed.
        h.loan = qd.principal > 100_000
          ? originate(s, product, value, noi, hair.mult, h.condition, quoteClass, stab, guarantor, rec.buildSpec)
          : null;
        if (h.loan && h.loan.balance !== qd.principal) {
          h.loan.balance = h.loan.principal = qd.principal;
          recastPayment(h.loan, q);
        }
        s.news.unshift({
          q, kind: "warn",
          text: `Balloon at ${rec.address}: refinanced $${(qd.principal / 1e6).toFixed(1)}M; paid ${money(shortfall)} to close the gap.`,
        });
      } else {
        // NOT A SALE — A DEFAULT, WHICH IS A CONVERSATION.
        //
        // And the conversation has to name the number. "There is no refinancing"
        // is not a decision a principal can act on; "$4.10M against a $5.62M
        // balance, $1.62M short, and here is what each way out costs" is. The
        // gap has been in scope here all along and was never said out loud.
        openWorkout(s, h.bbl, "balloon", payoff);
        const room = fundableNow(s, parcels);
        s.news.unshift({
          q, kind: "warn",
          text: `Balloon due · ${rec.address}: no full refinance. Market sizes `
            + `${money(qd.principal)} vs ${money(loan.balance)} balance plus `
            + `$${(fee / 1000).toFixed(0)}K fee: ${money(shortfall)} short; available `
            + `${money(room)} (cash and line). `
            + `${loanLender(loan)} put it in workout. By ${monthLabel(s.month + 6)}: `
            + `pay the gap, request an extension, sell, or hand back the deed.`,
        });
      }
    }
  }
  cashOut += serviceMezz(s, parcels, rec, h);
  return cashOut;
}

/** Bank seniors that can carry Cordage mezz behind them — not bridge / private. */
const MEZZ_SENIOR_OK = new Set(["savings", "harbor", "pelican", "conduit"]);

/**
 * ONE MONTH OF MEZZ. Senior has already taken its coupon. Mezz is IO to the
 * balloon; miss → Cordage marks the file (workout on the deed if none open).
 */
function serviceMezz(
  s: GameState, parcels: ParcelTable, rec: ParcelRecord, h: Holding,
): number {
  const m = h.mezz;
  if (!m || m.balance <= 0) {
    if (m && m.balance <= 0) h.mezz = null;
    return 0;
  }
  // AN ACCELERATED MEZZ IS NOT SERVICED. Once the junior holder has filed, the
  // coupon stops and default interest runs against the collateral — the same
  // meter the senior runs in tickLoan (rate + 2 points), on the junior's own
  // file.
  const wj = s.workouts?.[h.bbl];
  if (wj?.junior && wj.stage === "foreclosure") {
    wj.accrued = Math.round((wj.accrued ?? 0) + (m.balance * (m.ratePct + 2)) / 100 / 12);
    return 0;
  }
  if (m.floating) {
    m.ratePct = +(s.econ.indexRate + m.spread).toFixed(2);
  }
  m.monthlyPmt = Math.ceil((m.balance * m.ratePct) / 100 / 12);
  const pmt = m.monthlyPmt;
  // THE COUPON IS PAID ONCE, THROUGH THE SAME DOOR AS THE SENIOR'S. This paid
  // and booked it here AND returned it into the holding's debt cash, which the
  // month then paid and booked again — every mezz deed carried its junior
  // coupon twice (the ledger balanced, because both halves were booked). The
  // returned figure is now the only payment, so it comes out of the deed's
  // own month (fund cash for a vehicle deed, split with a JV partner) exactly
  // as the senior's does.
  let coupon = 0;
  if (fundableNow(s, parcels) >= pmt) {
    coupon = pmt;
    m.arrearsMs = 0;
  } else {
    m.arrearsMs = (m.arrearsMs ?? 0) + 1;
    if ((m.arrearsMs ?? 0) >= DEFAULT_DPD_M) s.creditRec = noteLoanDefault(s, s.creditRec, m);
    if ((m.arrearsMs ?? 0) >= 3 && !s.workouts?.[h.bbl]) {
      openWorkout(s, h.bbl, "arrears", pmt * (m.arrearsMs ?? 3), true);
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `Mezz at ${rec.address} has missed three coupons. ${m.holder ?? "Cordage Debt Partners"} `
          + `opened a default file; senior loan still current.`,
      });
    }
  }
  if (s.month >= m.maturityM && !s.workouts?.[h.bbl]) {
    if (fundableNow(s, parcels) >= m.balance) {
      const paid = fundCashNeed(s, parcels, m.balance);
      logPrincipal(s, -paid, h.bbl);
      h.mezz = null;
      s.news.unshift({
        q: s.month, kind: "deal",
        text: `Mezz balloon at ${rec.address} retired — ${money(m.balance)} back to `
          + `${m.holder ?? "Cordage Debt Partners"}.`,
      });
    } else {
      // THE JUNIOR'S FILE (junior=true). Opened without the flag, the file
      // named the SENIOR's bank, priced the senior's balance as the cure, put
      // the performing first mortgage up for sale as a defaulted loan, and a
      // cure then retired the senior and left the matured mezz on the deed
      // (probe wo/mezzballoon.mjs, seed 12007).
      openWorkout(s, h.bbl, "balloon", balloonCure(m, {}), true);
      const holder = m.holder ?? "Cordage Debt Partners";
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `Mezz balloon due at ${rec.address}; cannot repay `
          + `${money(m.balance)}. ${holder} put the mezz in workout; the senior loan is not a party to it.`,
      });
    }
  }
  return coupon;
}

export interface MezzQuote {
  available: boolean;
  principal: number;
  ratePct: number;
  points: number;
  termM: number;
  ltvCombined: number;
  why?: string;
}

/**
 * Cordage mezz behind YOUR bank senior only. Not a refinance replace — a
 * second lien on Holding.mezz. Refuses private/Cordage seniors, facility
 * pledges, workouts, and a second stack.
 */
export function mezzQuote(s: GameState, parcels: ParcelTable, bbl: string): MezzQuote {
  const h = s.holdings[bbl];
  const rec = resolveRec(parcels, s, bbl);
  const empty: MezzQuote = { available: false, principal: 0, ratePct: 0, points: 0.025, termM: 84, ltvCombined: 0 };
  if (!h || !rec) return { ...empty, why: "You don't own that." };
  if (!h.loan) return { ...empty, why: "Mezzanine sits behind a senior — put a first mortgage on first." };
  if (h.mezz && h.mezz.balance > 0) return { ...empty, why: "There is already mezz on this deed." };
  if (s.facility?.bbls.includes(bbl)) {
    return { ...empty, why: "This deed is pledged to your facility." };
  }
  if (s.workouts?.[bbl]) return { ...empty, why: "A workout file is open — nobody stacks behind a problem." };
  if (!MEZZ_SENIOR_OK.has(h.loan.product) || h.loan.holder) {
    return { ...empty, why: "Mezz only stacks behind clean bank seniors — not Cordage, not private holders." };
  }
  const product = productById("mezz");
  if (!productOpen(s, product) || !windowOpen(s, product)) {
    return { ...empty, why: "Cordage will not look at mezz for you right now." };
  }
  const value = loanAppraisal(s, rec, h, parcels);   // new money: the day's appraisal
  // the stack tops out where the slice behind this senior loses what the fund budgets (deskAdvance)
  const room = Math.max(0, value * statedLtv(s, product, rec.class, h.condition, false, value > 0 ? h.loan.balance / value : 0).ltv - h.loan.balance);
  const principal = Math.floor(room / 25_000) * 25_000;
  if (principal < 250_000) {
    return { ...empty, why: "No room behind the senior to the top of the stack Cordage will write — pay down the first lien or wait for value." };
  }
  // THE SAME PRICE LAW AS EVERY OTHER DESK. This was index + 8 in a boom and
  // index + 8 in a panic, so in a crunch — when the senior desks widen by
  // half again — the junior got relatively cheaper, which is backwards: mezz
  // spreads roughly doubled in 2008-09 while senior spreads widened by half.
  // A desk's spread widens in proportion to itself, so the junior moves most.
  // Priced on the slice of the loss between the senior and the top of the stack.
  const stackTop = value > 0 ? (h.loan.balance + principal) / value : 0;
  const attach = value > 0 ? h.loan.balance / value : 0;
  const ratePct = bankRatePct(s.econ.indexRate, productSpread(s, product, { ltv: stackTop, klass: rec.class, attach }), {
    standingAdd: sponsorStanding(s).spreadAdd,
  });
  return {
    available: true,
    principal,
    ratePct,
    points: product.points,
    termM: product.termM,
    ltvCombined: (h.loan.balance + principal) / Math.max(1, value),
  };
}

// Refused when it would take a fund past its LPA's borrowing cap (fund.ts withinAdvanceCap); the action itself is `placeMezzUncapped`.
export function placeMezz(...a: Parameters<typeof placeMezzUncapped>): ReturnType<typeof placeMezzUncapped> {
  return withinAdvanceCap(a[0], placeMezzUncapped(...a));
}
function placeMezzUncapped(
  s: GameState, parcels: ParcelTable, bbl: string,
): { s: GameState; err?: string; msg?: string } {
  { const why = consentFor(s, s.holdings[bbl], "debt"); if (why) return { s, err: why }; }
  const q = mezzQuote(s, parcels, bbl);
  if (!q.available || q.principal < 250_000) {
    return { s, err: q.why ?? "No mezz quote." };
  }
  const next = cloneState(s);
  const h = next.holdings[bbl]!;
  const rec = resolveRec(parcels, next, bbl)!;
  const points = Math.round(q.principal * q.points);
  const net = q.principal - points;
  next.cash += net;
  logBooks(next, "borrowed", q.principal, bbl);
  logBooks(next, "debtSvc", points, bbl);
  h.mezz = {
    product: "mezz",
    holder: "Cordage Debt Partners",
    floating: false,
    points: q.points,
    recourse: false,
    prepay: "stepdown",
    prepayUntilM: next.month + 48,
    principal: q.principal,
    balance: q.principal,
    ratePct: q.ratePct,
    spread: +(q.ratePct - next.econ.indexRate).toFixed(2),
    ioUntilM: next.month + productById("mezz").ioM,
    amortYears: 30,
    maturityM: next.month + q.termM,
    monthlyPmt: Math.round((q.principal * q.ratePct) / 100 / 12),
    minDSCR: productById("mezz").minDSCR,
    maxLTV: productById("mezz").maxLTV,
    sweep: false,
    cleanQs: 0,
    originM: next.month,
    origValue: Math.round(loanAppraisal(next, rec, h, parcels)),
  };
  bumpLenderRel(next, "Cordage Debt Partners", 2);
  next.creditRec = noteLoanClosed(next, next.creditRec, q.termM);
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Mezz closed · ${rec.address} · Cordage · ${money(q.principal)} — `
      + `${q.ratePct.toFixed(2)}%, ${(q.points * 100).toFixed(1)} points, due ${monthLabel(next.month + q.termM)}. `
      + `Net proceeds ${money(net)}.`,
  });
  sweepLocIdleCash(next, { announce: true });
  return { s: next, msg: `Mezz closed — ${money(q.principal)}.` };
}
/**
 * The term of the rate cap a floating borrower buys, months.
 * [S~] Chatham Financial ("What is an interest rate cap"; "Springing interest
 * rate cap requirements"): the cap is matched to the bridge loan's initial term,
 * typically two or three years; 36 months is the three-year case.
 */
export const CAP_TERM_M = 36;
export function rateCapCost(loan: Loan): number {
  return capPremiumOn(loan.balance);
}

export function buyRateCap(s: GameState, parcels: ParcelTable, bbl: string): { s: GameState; err?: string } {
  const next: GameState = cloneState(s);
  const h = next.holdings[bbl];
  const rec = resolveRec(parcels, next, bbl);
  if (!h || !rec) return { s, err: "You don't own that." };
  if (!h.loan || !(h.loan.floating ?? h.loan.product === "float")) return { s, err: "Fixed-rate loan; a cap only hedges floating debt." };
  if (h.loan.cap) return { s, err: "This loan already has a rate cap." };
  const cost = rateCapCost(h.loan);
  // A cap premium is a financing cost on paper the firm already owns, and the
  // revolver is what a sponsor funds financing costs with. Refusing it for want
  // of cash on hand left floating debt naked in exactly the month a borrower
  // most wants the hedge.
  const room = spendable(next, parcels);
  if (room.total < cost) {
    return {
      s,
      err: `Rate cap premium is ${money(cost)}; available `
        + `${money(room.total)} (${money(room.cash)} cash, ${money(room.line)} on the line).`,
    };
  }
  const strike = capStrikeFor(next, h.loan);
  fundAndBook(next, parcels, cost, "debtSvc", { bbl });
  h.loan.cap = { strike, expiresM: next.month + CAP_TERM_M };
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Rate cap bought at ${rec.address}: index capped at ${strike.toFixed(2)}% for three years (${money(cost)} premium).`,
  });
  return { s: next };
}

// What the desk will actually quote you today, per product, so the refinance
// screen can show real choices instead of two buttons.
export interface RefiQuote {
  id: string;
  label: string;
  blurb: string;
  ratePct: number;
  /** The desk's own ask before the other desks' offers held it down (playerRate); equal to ratePct when nobody undercut it. */
  sheetPct?: number;
  maxProceeds: number;
  ltvAtMax: number;
  /** Coverage at the lender's maximum, on the payment the desk sized to (amortising where the product amortises inside its term). */
  dscrAtMax: number;
  /** The same during the interest-only period, where there is one. */
  dscrIoAtMax: number;
  /** Coupon plus points and cap premium spread over the hold — see allInCostPct. */
  allInPct: number;
  /** The guarantee sized it: the loan is capped at what your balance sheet will carry. */
  guarantorConstrained?: boolean;
  guarantorWhy?: string;
  /** The lender behind the sheet, for the advice line. */
  lender: string;
  bridge?: boolean;
  debtYieldAtMax: number;
  /**
   * `maxLTV` is the covenant ceiling (breach test). `advanceLtv` is the sizing
   * advance rate — they are not the same number, and the panel used to label
   * the covenant as the advance. `noiUw` is the in-place income this quote was
   * sized against; bridge paper may still advance on a stabilised plan via
   * `binding: "stabilised plan"` without rewriting this NOI.
   */
  maxLTV: number;
  /** Whether `maxLTV` is tested during the term, or only at the closing (LoanProduct.ltvMaintenance). */
  ltvMaintenance: boolean;
  advanceLtv: number;
  noiUw: number;
  /** The coverage covenant this paper carries — what the ratio has to stay above. */
  minDSCR: number;
  binding: string;      // which of the three tests actually capped the loan
  /**
   * The rest of the sentence. `binding` names the test; this says why that
   * test landed where it did — the credit window that cut a 65% advance to
   * 25%, or the rent-roll haircut that took the sized loan down again after
   * the test. Without it the card told the borrower to fix the building when
   * the building was fine.
   */
  bindingWhy?: string;
  /** The advance-rate half of that sentence on its own — the credit window, appetite, standing or book — so a desk whose `why` already names the haircut does not lose it. */
  advanceWhy?: string;
  /** How today's sheet was built from the mid-cycle rate. */
  sheetWhy?: string;
  /** What the desk advanced today as a share of value, after every cut. */
  advanceToday: number;
  /** The rent-roll haircut applied after sizing (concentration, rollover, one trade), 1 when none. */
  haircut: number;
  ioM: number;
  termM: number;
  amortYears: number;
  points: number;
  recourse: boolean;
  prepay: PrepayKind;
  prepayM: number;
  kicker?: number;
  floating: boolean;
  available: boolean;
  why?: string;
}

/**
 * The haircut a lender takes for concentration and rollover.
 *
 * A credit committee does not lend against a rent roll — it lends against the
 * covenants in it. One tenant at eighty per cent of the income with three
 * years to run is a bullet loan against that tenant's credit, and it gets
 * sized like one. Long paper from a strong name earns most of it back, which
 * is why single-tenant net-lease deals can be financed to the eyebrows and
 * multi-tenant buildings with the same NOI cannot.
 */
export function collateralHaircut(h: Holding, month: number, econ?: Econ, rec?: ParcelRecord): { mult: number; why?: string } {
  if (!h.tenants.length) return { mult: 1 };
  // WHAT THIS IS, AND WHAT IT WAS. A desk that sees one tenant paying most of
  // the roll, or most of the roll expiring inside the term, or every tenant
  // in one contracting trade, does not walk — it sizes to a notch more
  // coverage and holds a re-leasing reserve. That is worth a few points of
  // proceeds. This used to take up to HALF the loan (floor 0.5): a full
  // office building let to law firms was "100% of the income is the law
  // firms" and borrowed 24% of its mark at 7.5x coverage; a 97%-let block
  // of flats was "the biggest tenant is 71% of the roll" because its two
  // shops at grade were graded as if they were the building, and lost 24%.
  // A single tenant with credit on a long lease is the MOST financeable
  // income there is, not the least.
  //
  // So: the flats are never graded (a hundred twelve-month leases to
  // households are not a concentration), the commercial tests are weighted
  // by the share of the income that is commercial, each test is capped at
  // the points a committee actually takes, and the floor is 0.75.
  const commSf = rec && rec.bldgArea > 0 ? Math.max(0, Math.min(1, commercialShare(rec))) : 1;
  if (commSf <= 0.02) return { mult: 1 };
  const conc = concentration(h);
  const w = walt(h, month);
  let sfTot = 0, wCredit = 0, rollSf = 0;
  for (const t of h.tenants) {
    sfTot += t.sf;
    wCredit += t.credit * t.sf;
    if (t.endM - month <= 24) rollSf += t.sf;
  }
  const credit = sfTot ? wCredit / sfTot : 0;
  const rollShare = sfTot ? rollSf / sfTot : 0;
  // Concentration past a third of the roll: up to ten points for weak,
  // short paper; five if the covenant is strong OR the term is long; nothing
  // for strong paper with a long term, which is a credit-tenant lease.
  const concHit = Math.max(0, conc - 0.35) / 0.65
    * (credit >= 1.6 && w >= 8 ? 0 : credit >= 1.6 || w >= 5 ? 0.05 : 0.10);
  // Income that walks out inside two years: up to ten points once more than
  // half of it does — the re-leasing reserve, in proceeds.
  const rollHit = Math.max(0, rollShare - 0.5) / 0.5 * 0.10;
  // One trade: a small building let to two firms in the same line is every
  // small building in town, so this needs a roll of four or more names to
  // say anything — and a trade that is contracting says it whatever the
  // count.
  const ind = econ ? industryConcentration(h, econ) : { share: 0, sector: null, stressed: 0 };
  const indHit = (h.tenants.length >= 4 ? Math.max(0, ind.share - 0.5) / 0.5 * 0.06 : 0) + ind.stressed * 0.15;
  const mult = Math.max(0.75, 1 - commSf * (concHit + rollHit + indHit));
  const why = mult >= 0.995 ? undefined
    : indHit > 0.05 && ind.sector
    ? `${(ind.share * 100).toFixed(0)}% of the income is ${INDUSTRY_LABEL[ind.sector].toLowerCase()}${ind.stressed > 0.25 ? ", and that trade is contracting" : ""}`
    : concHit > 0.03 && rollHit > 0.03
    ? `the biggest tenant is ${(conc * 100).toFixed(0)}% of the roll and ${(rollShare * 100).toFixed(0)}% of it rolls inside two years`
    : concHit > 0.03 ? `the biggest tenant is ${(conc * 100).toFixed(0)}% of the roll`
    : rollHit > 0.03 ? `${(rollShare * 100).toFixed(0)}% of the roll expires inside two years`
    : undefined;
  return { mult, why };
}

/**
 * ONE UNDERWRITING for the quote card, the close, and the balloon ladder.
 *
 * The Refi panel used to invent a lease-up "trust" schedule that inflated NOI
 * and value for every desk, while `refinance` sized on in-place income alone —
 * so a takeout that looked fat on the card failed at the button. Bridge paper
 * already has the real stabilised leg (`stabViewFor` → `sizeRest`); permanent
 * desks underwrite the roll you have. Both paths share this collateral view.
 */
/**
 * Months of ownership before a refinance is sized on the appraisal rather than
 * on cost. [S~: six months is the common floor for investment-property
 * cash-out refinances; banks range 6-24 months (lender guides and investor
 * reports, 2024-26); short-hold value increases must be documented by
 * improvements and income growth (Berkadia, Freddie Mac SBL case study).]
 */
export const REFI_SEASON_M = 6;
/**
 * WHO WAITS FOR THE SEASONING. Banks, life companies and the agencies value an
 * unseasoned refinance at what was paid; transitional and private paper (the
 * debt fund's bridge, mezzanine, hard money) lends on the appraisal the next
 * month — it underwrites the business plan, and charges for it in its own
 * advance and coupon [S~: "no-seasoning" cash-out refinances are offered by
 * private and DSCR lenders, typically at lower LTV and higher rates (lender
 * guides, 2024-26)].
 */
export function collateralFor(p: LoanProduct, c: { value: number; costCap?: number }): number {
  return c.costCap === undefined || lossClassOf(p) === "junior" ? c.value : Math.min(c.value, c.costCap);
}
export function debtCollateral(
  s: GameState, parcels: ParcelTable, h: Holding, rec: ParcelRecord,
): {
  value: number; noi: number; vacantDirt: boolean; quoteClass: string;
  hair: { mult: number; why?: string }; stab: StabView | undefined;
  /** Inside REFI_SEASON_M of a purchase: what the owner paid, the most a seasoning desk will value it at (collateralFor). */
  costCap?: number;
} {
  const vacantDirt = isVacantLandLoanCollateral(s, h, rec);
  // NEW MONEY IS SIZED ON AN APPRAISAL OF THE DAY (value.ts loanAppraisal);
  // every caller here sizes a loan: the balloon's ladder and its forecast, the
  // Refi card's quotes, the refinance itself.
  const appraised = loanAppraisal(s, rec, h, parcels);
  // SEASONING. A desk asked to refinance a building bought months ago at well
  // under its appraisal lends on what the borrower paid until the hold has
  // seasoned: the value jump on a short hold has to be proved by income and
  // improvements, not asserted by an appraiser. Inside REFI_SEASON_M the
  // collateral is the lesser of cost (price, closing, improvements:
  // costBasis) and the appraisal; after it, the appraisal. A building the
  // owner delivered is lent on as completed, the way a construction
  // take-out is.
  const fresh = h.deliveredM === undefined || h.deliveredM < (h.boughtM ?? 0);
  const costCap = fresh && s.month - (h.boughtM ?? -Infinity) < REFI_SEASON_M && h.costBasis > 0 ? h.costBasis : undefined;
  const value = appraised;
  // Contract rent, abatements as a reserve — how a desk underwrites a roll.
  // The cash reading zeroed an anchor for its free months and the whole
  // sheet moved with it (see value.ts contractNoiYr).
  const noi = ownedContractNoiYr(s, parcels, h);
  const quoteClass = vacantDirt ? "land" : (rec.class === "land" ? "office" : rec.class);
  const hair = collateralHaircut(h, s.month, s.econ, rec);
  const plan = (!vacantDirt && !h.groundLeased && rec.bldgArea > 0)
    ? stabViewFor(rec, s.econ, h.condition, value, h.condIdx)
    : undefined;
  const stab = plan ? seasonPlan(plan, s.month - planStartM(h)) : undefined;
  return { value, noi, vacantDirt, quoteClass, hair, stab, costCap };
}

/**
 * A BUSINESS PLAN HAS A DATE ON IT.
 *
 * The bridge desk lends against the stabilised plan (sizeRest) — right for a
 * transitional asset, and the plan never expired. Measured on a Great City
 * developer run (seed 760449): a walk-up delivered in 2012 that never got
 * past 66% let was refinanced on its "stabilised" value four times over
 * sixteen years, three of them for cash out, at a 0.30x coverage — a new
 * lease-up advance on the same lease-up, every time the last one fell due.
 *
 * A bridge loan is a bet that the plan arrives inside its term. When the
 * term is up and it has not, the lender is no longer looking at a plan; it is
 * looking at a building that earns what it earns. Practice is an extension or
 * two on the original paper, at in-place sizing or near it, and no cash out:
 * a refinance of a missed plan is sized on the trailing number.
 *
 * So the plan carries full credit for one bridge term (36 months, the
 * Cordage paper's own termM) from the last thing that reset it — delivery,
 * purchase or the end of a renovation — and the plan leg then fades out over
 * the two twelve-month extensions a bridge lender customarily writes. Past
 * that there is no plan leg and the in-place tests size the loan, as they do
 * for every other desk. It fades to NOTHING, not to the as-is mark: the mark
 * on a building in lease-up still carries the lease-up (a 3.5% implied cap
 * on the walk-up above), so lending 65% of it is lending on the plan by
 * another name. Shape, not calibration: the 36 is the product's term; the
 * 24-month fade is the extension practice.
 */
export const PLAN_CREDIT_M = 36;
export const PLAN_FADE_M = 24;
export function planStartM(h: Holding): number {
  return Math.max(h.boughtM ?? 0, h.deliveredM ?? -Infinity, h.renovatingUntilM ?? -Infinity);
}
export function seasonPlan(plan: StabView, ageM: number): StabView | undefined {
  if (!(ageM > PLAN_CREDIT_M)) return plan;
  const w = Math.max(0, 1 - (ageM - PLAN_CREDIT_M) / PLAN_FADE_M);
  return w > 0 ? { noiYr: plan.noiYr, value: plan.value * w } : undefined;
}

/**
 * WHO RENEWS THIS BALLOON, AND AT WHAT. The ladder the monthly tick walks at
 * maturity, lifted out so the docket can ask the same question a year early:
 * "if nothing changes, does this roll on its own?". Pure — `quote` draws no
 * dice — so reading it from attentionItems moves no stream.
 *
 * `clears` is the tick's own test (a desk sizes the whole balance; the fee is
 * funded separately). The forecast is at TODAY's value and income: a building
 * that loses a tenant between notice and maturity can stop clearing, and the
 * docket key carries the answer so that flip stops the clock when it happens.
 */
export function balloonLadder(
  s: GameState, parcels: ParcelTable, h: Holding, rec: ParcelRecord, balance: number,
) {
  const coll = debtCollateral(s, parcels, h, rec);
  const { value, noi, vacantDirt, quoteClass, hair, stab } = coll;
    // The sponsor signs the renewal the way it signs a refinance: recourse
    // desks size against its balance sheet, so the ladder must quote that too.
    const guarantor: Guarantor = { nw: netWorth(s, parcels) };
    const ladder = (vacantDirt ? ["land"] : ["pelican", "ashford", "agencyFixed", "conduit", "bowline", "savings25", "savings", "harbor", "cordage"])
      .map(productById)
      .filter((p) => productOpen(s, p) && windowOpen(s, p)
        // A desk that cannot close on this building must not be chosen as its
        // renewal: the life company only writes well-kept product, and
        // `originate` refuses at the table after the ladder has already picked.
        && conditionOk(p, h.condition, rec.buildSpec));
    const sized = ladder.map((p) => {
      const raw = quote(s, p, collateralFor(p, coll), noi, quoteClass, false, stab, h.condition, guarantor, coll.value);
      return { p, qd: { ...raw, principal: Math.round(raw.principal * hair.mult) } };
    });
    // THE LENDER'S OWN UNDERWRITING DECIDES, NOT A PREFERENCE ORDER. A quote
    // "clears" only when this desk's advance, coverage, debt-yield and hold
    // tests size the WHOLE outstanding balance plus the fee — `quote` is that
    // test and nothing here goes around it. Among the desks that clear, take the
    // lowest coupon: that is what "renew with whoever writes a normal loan"
    // means, and it is why this is realistic while a lender renewing paper that
    // fails coverage would not be. When none clears, carry the BIGGEST cheque
    // anybody will write, because that is the number the gap is measured
    // against and the number the borrower is told.
    // ON THE BALANCE, NOT THE BALANCE PLUS THE FEE — the same fault the facility
    // had, in the same shape. The fee is funded separately a few lines below by
    // `fundCashNeed`, so a desk that can advance the outstanding balance CAN
    // renew this loan; asking it to advance the fee as well refuses the roll on
    // any building whose debt was sized off the same underwriting, and drops it
    // into retire-or-workout for want of one per cent.
    const clears = sized.filter((x) => x.qd.principal >= balance);
    const pick = clears.length
      ? clears.reduce((a, b) => (b.qd.ratePct < a.qd.ratePct ? b : a))
      : sized.length
        ? sized.reduce((a, b) => (b.qd.principal > a.qd.principal ? b : a))
        : null;
    // No desk open at all is still an answer: a zero-proceeds quote, which walks
    // straight into the gap-cheque and workout branches below.
    const product = pick?.p ?? PRODUCTS[0];
    const qd = pick?.qd ?? { ...quote(s, product, value, noi, quoteClass, false, stab, h.condition), principal: 0 };
    // WHAT RENEWING COSTS AT THE TABLE — the same closing costs a refinance
    // you choose pays (`refinance`): the 1% fee, the new desk's points, and a
    // cap on floating paper, which no desk writes without. A renewal used to
    // cost the fee alone, so letting a balloon roll was cheaper than choosing
    // the same desk at the same rate on the Refi screen the month before.
    const fee = Math.round(balance * (REFI_FEE + product.points))
      + (product.floating ? capPremiumOn(balance) : 0);
  return { ladder, fee, pick, product, qd, guarantor, clears: qd.principal >= balance && (qd.principal >= balance + fee || fundableNow(s, parcels) >= fee), value, noi, vacantDirt, quoteClass, hair, stab };
}

/** The strike a cap bought today carries: half a point over the index the loan floats on. */
export function capStrikeFor(s: GameState, loan: Loan): number {
  return +((loan.bench === "short" ? shortIndexOf(s.econ) : s.econ.indexRate) + 0.5).toFixed(2);
}

/**
 * A PLEDGED DEED IS REFINANCED OUT OF THE POOL AT THE CLOSING (2026-10-12).
 * The new lender's proceeds pay the facility its release price at the same
 * table, the way a sale of a pledged deed already does — a sponsor does not
 * need the release cheque in the bank first. At the pool's minimum a single
 * release would leave the facility under-collateralised, so the takeout has to
 * repay the whole line, which frees every deed in it.
 */
export function refiFacilityRelease(s: GameState, parcels: ParcelTable, bbl: string): { price: number; unwind: boolean } | null {
  const f = s.facility;
  if (!f || !f.bbls.includes(bbl)) return null;
  const unwind = f.bbls.length <= FACILITY_MIN_ASSETS;
  return { price: unwind ? Math.max(0, f.balance) : releaseCost(s, parcels, bbl), unwind };
}

/**
 * WHAT A REFINANCE COSTS AT THE TABLE — one sum for the card and the closing.
 * The closing fee runs on the larger of the new loan and the stack it retires;
 * points and the rate cap on the new principal; prepayment on the old paper.
 */
export function refiCost(s: GameState, h: Holding, product: LoanProduct, principal: number): { fee: number; points: number; penalty: number; capPremium: number } {
  const oldBal = (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0);
  const penalty = (h.loan ? prepayPenalty(h.loan, s.month, s.econ) : 0)
    + (h.mezz ? prepayPenalty(h.mezz, s.month, s.econ) : 0);
  const points = Math.round(principal * product.points);
  const capPremium = product.floating ? capPremiumOn(principal) : 0;
  const fee = Math.round(Math.max(principal, oldBal) * REFI_FEE) + points + penalty + capPremium;
  return { fee, points, penalty, capPremium };
}

/**
 * A REFINANCE THAT CHANGES NOTHING IS REFUSED (playtest 2026-11-27, F2).
 * Refinancing a building into the desk that already holds its note, for the
 * same money at no better price, closed again and again in one month — $67K
 * of points, closing costs and a step-down penalty on a note written that
 * month, every time — and each closing restarted the covenant holiday. No
 * lender closes the same loan twice; this is the desk saying so. It binds
 * anyone who asks (rivals never re-originate their own paper).
 *
 * It refuses only when every one of these holds: the same desk holds the note
 * and nothing junior or pledged rides on it; the balloon is outside the
 * notice window (inside it the desk renews as a matter of course); the new
 * paper adds less than that window of term; the principal moves by less than
 * the closing costs; and the price saves less than the closing costs over the
 * term left (the coupon on fixed paper, the spread on floating). A real rate
 * refinance, a cash-out, a paydown that moves more than it costs, a term
 * extension or any other desk still closes.
 * [M: every test is a quantity the closing already computes; the window is
 * the balloon notice the attention list uses.]
 */
export function noOpRefi(s: GameState, parcels: ParcelTable, h: Holding, product: LoanProduct, principal: number, ratePct: number): string | null {
  const loan = h.loan;
  if (!loan || loan.product !== product.id) return null;
  if (loan.holder && loan.holder !== product.lender) return null;
  if ((h.mezz?.balance ?? 0) > 0) return null;
  if (refiFacilityRelease(s, parcels, h.bbl)) return null;
  if (loan.maturityM - s.month <= BALLOON_NOTICE_M) return null;
  if (s.month + product.termM - loan.maturityM >= BALLOON_NOTICE_M) return null;
  const { fee, penalty } = refiCost(s, h, product, principal);
  if (Math.abs(principal - loan.balance) > fee) return null;
  // A BETTER PRICE IS ONE THAT PAYS FOR THE CLOSING: the coupon (on floating
  // paper, the spread) saved on the new principal over the term the note has
  // left must beat the cost of closing again — the recoupment test of a
  // refinance (the "net tangible benefit" rule lenders apply against loan
  // flipping). A sheet two basis points sharper only because the last closing
  // warmed the relationship is still the same loan.
  const cutPts = product.floating && loan.bench !== "long"
    ? loan.spread - +(ratePct - shortIndexOf(s.econ)).toFixed(2)
    : loan.ratePct - ratePct;
  const saving = (cutPts / 100) * principal * (Math.max(0, loan.maturityM - s.month) / 12);
  if (saving > fee) return null;
  const age = s.month - loan.originM;
  const ago = age <= 0 ? "this month" : `${age} month${age === 1 ? "" : "s"} ago`;
  return `Nothing to refinance: ${product.lender} wrote this note ${ago} on the same sheet, and today's quote is the same loan — `
    + `${money(principal)} against ${money(loan.balance)}, ${ratePct.toFixed(2)}% against ${loan.ratePct.toFixed(2)}%. `
    + `Closing it again would only cost ${money(fee)}${penalty > 0 ? ` (${money(penalty)} of it to prepay the note you have)` : ""}. `
    + `Pay down, borrow more on another desk, or wait for a better rate; the desk renews in the last ${BALLOON_NOTICE_M} months before the balloon.`;
}

export function refiQuotes(s: GameState, parcels: ParcelTable, bbl: string): { quotes: RefiQuote[]; value: number; payoff: number } {
  const h = s.holdings[bbl];
  const rec = resolveRec(parcels, s, bbl);
  if (!h || !rec) return { quotes: [], value: 0, payoff: 0 };
  const coll = debtCollateral(s, parcels, h, rec);
  const { value, noi, vacantDirt, quoteClass, hair, stab } = coll;
  const release = refiFacilityRelease(s, parcels, bbl);
  const guarantor: Guarantor = { nw: netWorth(s, parcels) };
  const quotes = PRODUCTS.map((p) => {
    const raw = quote(s, p, collateralFor(p, coll), noi, quoteClass, false, stab, h.condition, guarantor, coll.value);
    const q = { ...raw, principal: Math.round(raw.principal * hair.mult) };
    // ...at the coupon `originate` signs: the sheet held to the other desks'
    // offers on this building (playerRate, BANKING_COMPETITION_PLAN.md step 4)
    const sheetPct = q.ratePct;
    if (q.principal > 0) q.ratePct = playerRate(s, p, sheetPct, q.principal, collateralFor(p, coll), noi, h.condition, quoteClass, stab, guarantor, rec.buildSpec, coll.value).ratePct;
    // The same loan from the desk that holds it is no quote at all (noOpRefi).
    const noop = q.principal > 0 ? noOpRefi(s, parcels, h, p, q.principal, q.ratePct) : null;
    // COVERAGE ON THE PAYMENT THE DESK SIZED TO. The card printed coverage on
    // the interest-only year's payment (1.71x) beside "binds coverage" from a
    // desk that had sized to 1.40x on the amortising payment — the screen
    // contradicting itself, and the owner reading the bigger number as the
    // desk being stingy. A product that amortises inside its term is
    // underwritten on the amortising payment; the IO year is a holiday, and
    // it is reported as one.
    const amortises = p.amortYears > 0 && p.ioM < p.termM;
    const annualDsIo = (q.principal * q.ratePct) / 100;
    const annualDs = amortises
      ? monthlyPayment(Math.max(1, q.principal), q.ratePct, p.amortYears) * 12
      : annualDsIo;
    // Mezz is labeled as sitting behind a senior, but refinance replaces
    // `h.loan` — there is no junior lien. Do not offer a product the close
    // cannot actually stack.
    return {
      id: p.id,
      label: p.label,
      blurb: p.blurb,
      ratePct: q.ratePct, sheetPct,
      maxProceeds: q.principal,
      ltvAtMax: value > 0 ? q.principal / value : 0,
      dscrAtMax: annualDs > 0 ? noi / annualDs : 0,
      dscrIoAtMax: annualDsIo > 0 ? noi / annualDsIo : 0,
      allInPct: allInCostPct(p, q.ratePct),
      lender: p.lender,
      bridge: p.bridge,
      debtYieldAtMax: q.principal > 0 ? noi / q.principal : 0,
      // Covenant max LTV (breach test), not the advance rate used to size.
      maxLTV: p.maxLTV,
      ltvMaintenance: p.ltvMaintenance,
      // The sheet TODAY — standards, class, condition and your file — not the brochure.
      advanceLtv: raw.statedLtv ?? statedLtv(s, p).ltv,
      sheetWhy: raw.sheetWhy,
      noiUw: noi,
      minDSCR: p.minDSCR,
      // HOLD SIZE OUTRANKS THE THREE UNDERWRITING TESTS, because it is not one
      // of them. DSCR, debt yield and advance rate are all things about the
      // BUILDING; a hold size is a thing about the LENDER, and telling a
      // borrower "advance rate" when the truth is "we don't write cheques that
      // big" sends them off to fix a building that is not broken.
      binding: q.guarantorConstrained ? "your guarantee"
        : q.holdCapped ? "their hold size"
        : q.stabConstrained ? "stabilised plan"
        : q.dyConstrained ? "debt yield"
        : q.modelConstrained ? "their risk model"
        : q.dscrConstrained ? "coverage"
        : "advance rate",
      bindingWhy: (() => {
        const parts: string[] = [];
        const onAdvance = !q.holdCapped && !q.stabConstrained && !q.dyConstrained && !q.dscrConstrained && !q.guarantorConstrained;
        if (q.guarantorConstrained && q.guarantorWhy) parts.push(q.guarantorWhy);
        if (q.modelConstrained && !q.guarantorConstrained && !q.holdCapped) {
          parts.push(`${p.lender}'s own loss model on this building's income, in this town's market, lends ${Math.round((value > 0 ? q.principal / value : 0) * 100)}% — under its ${Math.round((p.maxLTV - 0.03) * 100)}% ceiling and its ${p.minDSCR.toFixed(2)}x coverage test`);
        }
        if (onAdvance && q.advanceWhy) parts.push(q.advanceWhy);
        if (hair.mult < 0.995 && raw.principal > 0) {
          parts.push(`then the desk takes ${Math.round((1 - hair.mult) * 100)}% off for the roll`
            + (hair.why ? `: ${hair.why}` : ""));
        }
        return parts.length ? parts.join("; ") : undefined;
      })(),
      advanceWhy: q.advanceWhy,
      advanceToday: value > 0 ? q.principal / value : 0,
      haircut: hair.mult,
      ioM: p.ioM,
      termM: p.termM,
      amortYears: p.amortYears,
      points: p.points,
      recourse: p.recourse,
      prepay: p.prepay,
      prepayM: p.prepayM,
      kicker: p.kicker,
      floating: p.floating,
      available: !productOpen(s, p) || !windowOpen(s, p) ? false
        : !conditionOk(p, h.condition, rec.buildSpec) ? false
        : p.mezz ? false
        : noop ? false
        : !onIncome(p) ? vacantDirt
        : !vacantDirt && q.principal > 0,
      why: !productOpen(s, p)
        ? `This desk won't look at you — ${sponsorStanding(s).label}. It recovers with clean payments; bridge money will still talk in the meantime.`
        : !windowOpen(s, p)
        ? "The securitization window is closed — nobody is buying the bonds until markets reopen. Nothing about this building will change that."
        : !conditionOk(p, h.condition, rec.buildSpec)
        ? (buildTier(rec.buildSpec).key === "value" ? "Life-company money does not lend on value-engineered buildings, however new." : "Life-company money wants a well-kept building. Renovate first.")
        : p.mezz
        ? "Mezzanine sits behind a senior — use Place mezz on the refinance desk, do not replace the first lien."
        : noop
        ? noop
        : p.minLoan && q.principal === 0 && !vacantDirt
        ? `Below their minimum check — ${p.lender} doesn't underwrite anything under $${(loanMin(s, p) / 1e6).toFixed(loanMin(s, p) >= 1e6 ? 1 : 2)}M in this town.`
        /* THE WALL THAT USED TO BE INVISIBLE. A desk's hold size is the most
           common reason a large, perfectly good building gets a small quote,
           and it was the one wall with nothing written on it. It also names
           the way out, because there is one: a bigger balance sheet, or a
           syndicate, or several desks at once. */
        : q.holdCapped
        ? `${p.lender} won't hold more than $${((holdMaxOf(s, p) ?? 0) / 1e6).toFixed(0)}M on one asset — that is their limit, not this building's. `
          + `A building this size needs a balance-sheet lender, a conduit, or the debt split across desks.`
        : raw.concWhy && !p.mezz
        ? `${raw.concWhy}.`
        : hair.why && hair.mult < 0.95 && !p.mezz
        ? `Proceeds cut ${((1 - hair.mult) * 100).toFixed(0)}% — ${hair.why}.`
        : !onIncome(p) && !vacantDirt
        ? (h.groundLeased
          ? "Land loans are for vacant land. This site has ground rent; use an income lender."
          : "Land loans are for vacant land. This site has a building.")
        : onIncome(p) && vacantDirt ? "No income to underwrite — a vacant site only gets a land loan."
        : release
        ? (release.unwind
          ? `Pledged to your facility, which is at its ${FACILITY_MIN_ASSETS}-deed minimum: the proceeds repay the whole line (${money(release.price)}) and every deed in the pool comes free.`
          : `Pledged to your facility: the proceeds first pay its release, ${money(release.price)} (allocated share plus the premium).`)
        : undefined,
    } satisfies RefiQuote;
  });
  return { quotes, value, payoff: (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0) + (release?.price ?? 0) };
}

// Player-initiated refinance at current rates and value. `lev` scales the new
// loan down from the lender's maximum — the dial on the refinance screen.
// Refused when it would take a fund past its LPA's borrowing cap (fund.ts withinAdvanceCap); the action itself is `refinanceUncapped`.
export function refinance(...a: Parameters<typeof refinanceUncapped>): ReturnType<typeof refinanceUncapped> {
  return withinAdvanceCap(a[0], refinanceUncapped(...a));
}
function refinanceUncapped(s: GameState, parcels: ParcelTable, bbl: string, productId: string, lev = 1): { s: GameState; err?: string } {
  const next: GameState = cloneState(s);
  const h = next.holdings[bbl];
  const rec = resolveRec(parcels, next, bbl);
  if (!h || !rec) return { s, err: "You don't own that." };
  const release = refiFacilityRelease(next, parcels, bbl);
  const product = productById(productId);
  if (product.mezz) {
    return { s, err: "Mezz is subordinate. Use Place mezz instead." };
  }
  if (!productOpen(next, product)) {
    return { s, err: `${product.label} declined: ${sponsorStanding(next).label}. Bridge lenders may still quote.` };
  }
  const coll = debtCollateral(next, parcels, h, rec);
  const { noi, vacantDirt, quoteClass, hair, stab } = coll;
  const value = collateralFor(product, coll);
  if (!onIncome(product) && !vacantDirt) {
    return { s, err: h.groundLeased
      ? "Land loans are for vacant land. This site has ground rent; use an income lender."
      : "Land loans are for vacant land. This site has a building." };
  }
  if (onIncome(product) && vacantDirt) {
    return { s, err: "No income to underwrite. Vacant land qualifies only for a land loan." };
  }
  // Same quote the card showed — haircut, stabilised bridge leg, and all.
  const full = quote(next, product, value, noi, quoteClass, false, stab, h.condition, { nw: netWorth(next, parcels) }, coll.value);
  const qd = { ...full, principal: Math.round(full.principal * hair.mult * Math.max(0, Math.min(1, lev))) };
  if (qd.principal > 0) qd.ratePct = playerRate(next, product, full.ratePct, qd.principal, value, noi, h.condition, quoteClass, stab, { nw: netWorth(next, parcels) }, rec.buildSpec, coll.value).ratePct;
  const seniorBal = h.loan?.balance ?? 0;
  const mezzBal = h.mezz?.balance ?? 0;
  const oldBal = seniorBal + mezzBal;
  const { fee, penalty, capPremium } = refiCost(next, h, product, qd.principal);
  if (qd.principal < 100_000) return { s, err: "No lender will size a loan against this income." };
  { const noop = noOpRefi(next, parcels, h, product, qd.principal, qd.ratePct); if (noop) return { s, err: noop }; }
  // Cash-in (and fees) can draw the line the same way a balloon gap does — a
  // firm with an undrawn revolver is not underwater on a takeout it can fund.
  const releasePrice = release?.price ?? 0;
  const need = Math.max(0, oldBal + releasePrice + fee - qd.principal);
  if (need > 0 && fundableNow(next, parcels) < need) {
    return {
      s,
      err: penalty > 0
        ? `Proceeds don't cover the payoff. Breaking the old loan early costs ${money(penalty)} in ${h.loan?.prepay === "yieldmaint" ? "yield maintenance" : "prepayment"}.`
        : mezzBal > 0
          ? "Proceeds don't cover the senior and the mezz — you're underwater on this refi."
          : releasePrice > 0
            ? `Proceeds don't cover the payoff and the facility's ${money(releasePrice)} release, and you can't fund the gap.`
            : "Proceeds don't cover the payoff — you're underwater on this refi.",
    };
  }
  const newLoan = originate(next, product, value, noi, lev * hair.mult, h.condition, quoteClass, stab, { nw: netWorth(next, parcels) }, rec.buildSpec, coll.value);
  if (!newLoan) return { s, err: "No lender will size a loan against this income." };
  // PRINCIPAL INTO CASH IS A LEDGER EVENT. Fees stay in debtSvc; net
  // principal through the account is `borrowed`, signed (logPrincipal): a
  // cash-out is + and paying the old balance down with cash is −. Neither is
  // income or expense.
  const netDraw = qd.principal - oldBal;
  next.cash += netDraw - fee;
  // A JV partner shares the refinance both ways: its share of a cash-out is
  // distributed, its share of a pay-down (and the fee) is called.
  const ps = partnerShare(s, h);
  if (ps > 0) {
    const part = Math.round((netDraw - fee) * ps);
    if (part > 0) { next.cash -= part; logBooks(next, "lpDistributed", part, bbl); }
    else if (part < 0) { next.cash -= part; logBooks(next, "lpCalled", -part, bbl); }
  }
  // The facility is paid its release at the same closing.
  if (release && next.facility) {
    next.cash -= releasePrice;
    logPrincipal(next, -releasePrice, bbl);   // facility principal, repaid at the table
    if (release.unwind) delete next.facility;
    else {
      next.facility.balance = Math.max(0, next.facility.balance - releasePrice);
      next.facility.bbls = next.facility.bbls.filter((b) => b !== bbl);
      if (next.facility.balance <= 0) delete next.facility;
    }
  }
  coverCashShortfall(next, parcels);
  logBooks(next, "debtSvc", fee, bbl);
  logPrincipal(next, netDraw, bbl);
  h.loan = newLoan;
  // A takeout retires the stack — mezz does not survive a senior refinance.
  if (h.mezz) h.mezz = null;
  // A takeout is a cure. Leaving the workout file open made the desk keep
  // asking for a refinancing after you had just closed one — and refreshed
  // the cure against the NEW balance.
  if (next.workouts?.[bbl]) delete next.workouts[bbl];
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Refinanced ${rec.address}: ${money(qd.principal)} at ${qd.ratePct.toFixed(2)}% (${product.label})`
      + (mezzBal > 0 ? `, retiring ${money(mezzBal)} of mezz` : "")
      + (penalty > 0 ? `, ${money(penalty)} prepayment penalty` : "")
      + (capPremium > 0 ? `, plus ${money(capPremium)} for the rate cap` : "")
      + (release ? (release.unwind ? `, repaying the facility in full (${money(releasePrice)})` : `, facility release ${money(releasePrice)}`) : "")
      + ".",
  });
  // Cash-out proceeds pay the revolver before they sit idle.
  sweepLocIdleCash(next, { announce: true });
  return { s: next };
}

/** For the Rust port (tools/rs-tables.mjs): the desks' risk model's constants, read where they are defined. */
export const DEBT_K = { NATIONAL_PROPERTY_VOL, PRIOR_YEARS, RECOVERY, IDIO_VOL, NATIONAL_LAND_VOL, REPAIRS_HOLDBACK, PSEUDO };
