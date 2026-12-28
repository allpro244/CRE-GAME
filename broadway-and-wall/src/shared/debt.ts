// Moved from src/engine/debt.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.
import type { LoanProduct } from "@/shared/engineTypes";

export const PRODUCTS: LoanProduct[] = [
  {
    id: "harbor", label: "First Harbor Bank · 5 years, paid down over 25", lender: "First Harbor Bank",
    blurb: "The hometown bank. Small loans, fair rates, recourse. They answer the phone in a crunch, for their friends.",
    floating: false, ioM: 12, amortYears: 25, termM: 60,
    debtYield: 0.09, points: 0.006, recourse: true, prepay: "stepdown", prepayM: 36,
    // The loose ongoing covenant is the community bank's real product: they do
    // not re-appraise you every quarter, they watch the payment arrive. The
    // sizing tests above are unchanged — this is the leash, not the cheque.
    minDSCR: 1.15, maxLTV: 0.82,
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
   *    product to Pelican, $2M+ to the conduit, or Cordage's spread.
   *
   * 2. A REGIONAL'S CRE DESK HAS A MINIMUM: the underwriting costs the same on
   *    a small loan and the yield does not cover it. It is tested on the loan
   *    asked and moves in steps with prices (month/quote.rs loan_min). Under
   *    it, the hometown bank is the market.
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
    id: "savings", label: "Alden Savings & Trust · 7 years, paid down over 30", lender: "Alden Savings & Trust",
    blurb: "The regional. Bigger loans, strict covenants, recourse. They tighten fast when the cycle turns.",
    floating: false, ioM: 24, amortYears: 30, termM: 84,
    debtYield: 0.085, points: 0.008, recourse: true, prepay: "stepdown", prepayM: 48,
    minDSCR: 1.30, maxLTV: 0.85, minLoan: 1_000_000,
    // bank balance-sheet paper: periodic collateral re-evaluation and an LTV test (OCC Comptroller's Handbook, Commercial Real Estate Lending) [S~]
    ltvMaintenance: true,
  },
  {
    // the 25-year sheet: same desk, sharper rate, faster paydown
    id: "savings25", label: "Alden Savings & Trust · 7 years, paid down over 25, rate 0.25 points lower", lender: "Alden Savings & Trust",
    blurb: "Faster paydown buys a sharper rate. Less cash flow, more equity, and the bank sleeps better than you do.",
    floating: false, ioM: 36, amortYears: 25, termM: 84,
    debtYield: 0.085, points: 0.008, recourse: true, prepay: "stepdown", prepayM: 48,
    minDSCR: 1.30, maxLTV: 0.85, minLoan: 1_000_000,
    // bank balance-sheet paper: periodic collateral re-evaluation and an LTV test (OCC Comptroller's Handbook, Commercial Real Estate Lending) [S~]
    ltvMaintenance: true,
  },
  {
    id: "pelican", label: "Pelican Life Insurance · 15 years, paid down over 30", lender: "Pelican Life Insurance",
    blurb: "Life-company money: the cheapest debt in town, for well-kept buildings only. Low leverage, long memory, brutal to leave early.",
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
    minDSCR: 1.30, maxLTV: 0.68, minLoan: 2_000_000, minCondition: "standard",
    // life-company mortgages carry no ongoing financial maintenance covenant; LTV is an underwriting test (ACLI commercial mortgage practice) [S~]
    ltvMaintenance: false,
  },
  {
    id: "conduit", label: "Meridian Street (sold to bond buyers) · 10 years, interest-only for 5", lender: "Meridian Street Capital",
    blurb: "The CMBS lender. Sharp pricing on big loans and five interest-only years, but it closes the day markets wobble.",
    floating: false, ioM: 60, amortYears: 30, termM: 120,
    debtYield: 0.08, points: 0.010, recourse: false, prepay: "yieldmaint", prepayM: 108,
    minDSCR: 1.15, maxLTV: 0.85, minLoan: 2_000_000, window: true,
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
    id: "harborFloat", label: "First Harbor Bank · 5 years, floating, paid down over 25", lender: "First Harbor Bank",
    blurb: "The hometown bank's floating loan: SOFR plus a spread, no penalty to repay early, recourse. Cheaper when rates fall, dearer when they don't.",
    floating: true, ioM: 12, amortYears: 25, termM: 60,
    debtYield: 0.09, points: 0.006, recourse: true, prepay: "open", prepayM: 0,
    minDSCR: 1.15, maxLTV: 0.82,
    // bank balance-sheet paper: periodic collateral re-evaluation and an LTV test (OCC Comptroller's Handbook, Commercial Real Estate Lending) [S~]
    ltvMaintenance: true,
  },
  {
    id: "savingsFloat", label: "Alden Savings & Trust · 5 years, floating, paid down over 30", lender: "Alden Savings & Trust",
    blurb: "The regional's floating loan. Bigger loans priced off SOFR, no penalty to repay early, the same tight covenant and the same rate risk.",
    floating: true, ioM: 24, amortYears: 30, termM: 60,
    debtYield: 0.085, points: 0.008, recourse: true, prepay: "open", prepayM: 0,
    minDSCR: 1.30, maxLTV: 0.85, minLoan: 1_000_000,
    // bank balance-sheet paper: periodic collateral re-evaluation and an LTV test (OCC Comptroller's Handbook, Commercial Real Estate Lending) [S~]
    ltvMaintenance: true,
  },
  {
    // Written through Meridian's licensed agency desk (a DUS/Optigo seller-
    // servicer is a bank's agency shop, not the agency itself) and sold on.
    // Unlike the conduit it does not close in a crunch: the agencies are the
    // apartment market's lender of last resort, which is why they wrote most
    // of the multifamily paper in 2009-10.
    id: "agencyArm", label: "Keystone agency · 10 years, floating, apartments", lender: "Keystone Agency Finance",
    blurb: "Agency floating money for apartments only: non-recourse, ten years, a cap at closing, 1% to leave after year one.",
    floating: true, ioM: 12, amortYears: 30, termM: 120,
    debtYield: 0.075, points: 0.010, recourse: false, prepay: "stepdown", prepayM: 12,
    minDSCR: 1.15, maxLTV: 0.85, minLoan: 2_000_000, classes: ["multifamily"],
    // Fannie Mae DUS / Freddie Optigo: LTV is an origination and supplemental-loan test (Fannie Mae Multifamily Selling & Servicing Guide) [S~]
    ltvMaintenance: false,
  },
  {
    // The agency's fixed program — the 10-year DUS/Optigo loan, the most
    // common apartment mortgage in the country. Priced inside the conduit,
    // sized to coverage, yield maintenance to nearly the end.
    id: "agencyFixed", label: "Keystone agency · 10 years, fixed, paid down over 30, apartments", lender: "Keystone Agency Finance",
    blurb: "The agency's ten-year fixed loan for apartments: non-recourse, the cheapest long money an apartment owner can get, and open through a crunch.",
    floating: false, ioM: 24, amortYears: 30, termM: 120,
    debtYield: 0.07, points: 0.010, recourse: false, prepay: "yieldmaint", prepayM: 114,
    minDSCR: 1.15, maxLTV: 0.85, minLoan: 2_000_000, classes: ["multifamily"],
    // Fannie Mae DUS / Freddie Optigo: LTV is an origination and supplemental-loan test (Fannie Mae Multifamily Selling & Servicing Guide) [S~]
    ltvMaintenance: false,
  },
  {
    // The second insurer: a little more leverage than Pelican, a shorter
    // term, the same appetite for well-kept buildings only.
    id: "ashford", label: "Ashford Life & Annuity · 10 years, paid down over 30", lender: "Ashford Life & Annuity",
    blurb: "A second life company's money: long, fixed and cheap, for buildings that are kept up. A shade more leverage than Pelican, ten years instead of fifteen.",
    floating: false, ioM: 24, amortYears: 30, termM: 120,
    debtYield: 0.09, points: 0.008, recourse: false, prepay: "yieldmaint", prepayM: 108,
    // A shade more leverage than Pelican, still an insurer's: a 70% ceiling,
    // the top of the life companies' program range (see Pelican) [S~].
    minDSCR: 1.25, maxLTV: 0.73, minLoan: 2_000_000, minCondition: "standard",
    // life-company mortgages carry no ongoing financial maintenance covenant; LTV is an underwriting test (ACLI commercial mortgage practice) [S~]
    ltvMaintenance: false,
  },
  {
    // The money-centre bank's balance-sheet loan: big tickets, non-recourse
    // for size, five years fixed. Its hold is the biggest any bank here has.
    id: "bowline", label: "Bowline National Bank · 5 years, paid down over 30", lender: "Bowline National Bank",
    blurb: "The out-of-town money-centre bank: the biggest bank loan in the city, non-recourse on size, priced off its own funding, and gone the week the money markets lock.",
    floating: false, ioM: 24, amortYears: 30, termM: 60,
    debtYield: 0.085, points: 0.0075, recourse: false, prepay: "stepdown", prepayM: 36,
    minDSCR: 1.20, maxLTV: 0.80, minLoan: 1_000_000, maxLoan: 120_000_000,
    // bank balance-sheet paper: periodic collateral re-evaluation and an LTV test (OCC Comptroller's Handbook, Commercial Real Estate Lending) [S~]
    ltvMaintenance: true,
  },
  {
    id: "cordage", label: "Cordage Debt Partners · 3 years, floating, interest-only", lender: "Cordage Debt Partners",
    blurb: "The debt fund. They will lend on anything, at a price, in any market. The price is the point.",
    floating: true, ioM: 36, amortYears: 30, termM: 36,
    debtYield: 0.055, points: 0.020, recourse: false, prepay: "open", prepayM: 0,
    minDSCR: 0.90, maxLTV: 0.92, bridge: true,
    // transitional lender: re-margins against value during the term — the loan is sized on a business plan it watches (debt-fund bridge practice) [S~]
    ltvMaintenance: true,
  },
  {
    id: "mezz", label: "Cordage mezzanine · paid after the first loan", lender: "Cordage Debt Partners",
    blurb: "Sits behind your first loan. The rate is why nobody does this twice.",
    floating: false, ioM: 120, amortYears: 30, termM: 84,
    debtYield: 0.055, points: 0.025, recourse: false, prepay: "stepdown", prepayM: 48,
    // stated for completeness — no h.loan covenant test runs on a junior note (serviceMezz) [M]
    ltvMaintenance: true,
    mezz: true, minDSCR: 1.00, maxLTV: 0.95,
  },
  {
    // Land has no income, so nobody else on this street will touch it. Small,
    // short, recourse — the hometown bank doing a favor it expects returned.
    id: "land", label: "First Harbor land loan · 3 years, you guarantee it", lender: "First Harbor Bank",
    blurb: "Lends on vacant land, which few will. Half the price, and you sign for it.",
    floating: true, ioM: 36, amortYears: 30, termM: 36,
    debtYield: 0, points: 0.015, recourse: true, prepay: "open", prepayM: 0,
    minDSCR: 0, maxLTV: 0.65,   // the most a US bank lends on raw land (Interagency Guidelines for Real Estate Lending, 12 CFR 365, appendix A)
    // dirt's only covenant: no income to cover, so value is the test (see the land-loan note in tickLoan) [S~]
    ltvMaintenance: true,
  },
  {
    // The community bank that grew on construction: cheaper on dirt than the
    // hometown bank, a shorter leash, and it wants to fund the building too.
    id: "tideLand", label: "Tidewater land & development loan · 2 years, you guarantee it", lender: "Tidewater Community Bank",
    blurb: "Lends on vacant land, and cheaper than it should. They want the construction loan next.",
    floating: true, ioM: 24, amortYears: 30, termM: 24,
    debtYield: 0, points: 0.012, recourse: true, prepay: "open", prepayM: 0,
    minDSCR: 0, maxLTV: 0.65,   // as above
    // dirt's only covenant: no income to cover, so value is the test (see the land-loan note in tickLoan) [S~]
    ltvMaintenance: true,
  },
];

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

/**
 * WHAT A RATE CAP COSTS AT CLOSING, as a share of the notional. A
 * three-year cap struck about a point over the index on SOFR paper priced
 * around 1-1.5% of notional through the 2010s; 1.25% is the middle of that.
 * A calibrated market fact, not a tuning knob — it lived as a bare 0.0125 in
 * eight places (the close, the refi, the cap desk, the purchase card and three
 * UI cells), which is how a card and a close come to disagree.
 */
// [S~ for 2022-23 only: a 2-year cap at a 4% strike cost 0.39% of a $25M loan
// in Feb 2022 and 2.28% in Mar 2023 (Chatham data, Commercial Observer,
// 7 Mar 2023); 0.23% -> 1.04% on a $337.5M loan (Derivative Logic, Commercial
// Observer, 27 Mar 2023). A cap is an option on the rate: its price moves with
// the rate's level and volatility, which this constant does not — open.]
export const CAP_PREMIUM_PCT = 0.0125;
export const capPremiumOn = (notional: number): number => Math.round(notional * CAP_PREMIUM_PCT);

/** The coverage a loan on this quote must keep if it closes at `dscr`; 0 where the lender never tests. A bond loan's level
 * follows the coverage it closes at (engine-rs playerloans.rs coverage_test). */
export function coverageKept(q: { id: string; keepsDSCR: number }, dscr: number | null): number {
  return q.id === "conduit" && dscr !== null ? +Math.min(1.2, Math.max(1.1, dscr - 0.25)).toFixed(2) : q.keepsDSCR;
}
/** The coverage a loan must keep and when it is tested, in words. */
export function coverageNeedWords(l: { minDSCR: number; testM?: number }): string {
  return l.minDSCR > 0 ? `min ${l.minDSCR.toFixed(2)}x, tested ${l.testM ? "each December" : "quarterly"}` : "not tested";
}
/** What a coverage test does and how often, in words. */
export function coverageTestWords(q: { id: string; keepsDSCR: number; testM?: number }, dscr: number | null): string {
  const at = coverageKept(q, dscr);
  if (!(at > 0)) return "DSCR not tested";
  return q.id === "conduit" ? `DSCR min ${at.toFixed(2)}x, tested quarterly, breach sweeps cash but is not a default`
    : `DSCR min ${at.toFixed(2)}x, tested ${q.testM ? "each December" : "quarterly"}`;
}

export const yearsWord = (m: number) => m % 12 ? `${m} mo` : `${m / 12} yr`;
/** What repaying early costs, in words. */
export const prepayWords = (q: { prepay: string; prepayM: number }): string => {
  if (q.prepay === "open") return "Open";
  if (q.prepay === "yieldmaint") return `Yield maintenance, ${yearsWord(q.prepayM)}`;
  const top = Math.min(5, Math.ceil(q.prepayM / 12));
  return top > 1 ? `${top}% in year 1, 1 point less each year, open after ${yearsWord(q.prepayM)}` : `${top}% for ${yearsWord(q.prepayM)}`;
};

/** The next month a loan's coverage is tested, after the month on screen (whose tests are done), matching playerloans::tested_in (January = 0): each
 * quarter end, or each December on a bank's loan that passed its last test, and none before the loan's test-free
 * months are over (its first year, or longer on a construction takeout).
 * Rendering cannot loop on a native read. A cache miss returns false until the page yields. */
export function nextCovenantTestMonth(month: number, l?: { testM?: number; sweep: boolean; dscrFail?: boolean; originM: number; holidayUntilM?: number }): number {
  const every = l?.testM && !l.sweep && !l.dscrFail ? l.testM : 3;
  const from = l ? Math.max(month + 1, Math.ceil(l.holidayUntilM ?? l.originM + 12)) : month + 1;
  return from + every - 1 - from % every;
}
