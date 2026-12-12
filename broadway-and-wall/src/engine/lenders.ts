// THE BANKS ARE FIRMS TOO.
//
// Six lenders have had names, spreads and covenants since the beginning, and
// behind the names there was nothing: an infinite balance sheet that quoted
// the same terms in 2003 and 2009 except for a credit index nobody could see
// the inside of. So "the window slams shut" was a sentence in a blurb rather
// than something happening to somebody.
//
// A lender here now carries a book. It has capital behind it, loans out in
// front of it, borrowers who stop paying, and a capital ratio that decides
// whether it is lending this quarter or apologising. When the cycle turns and
// the delinquencies come, the ratio falls, the appetite goes with it, and the
// desk that was quoting 75% last year will not answer the phone — not because
// a global index moved, but because THAT BANK is in trouble, and you can open
// its books and see it coming.
//
// Which is the whole point: a credit crunch you can read a quarter early is a
// decision. One that arrives as a number going down is weather.
import type { GameState } from "./types";
import { logBooks, BUILT_CLASSES, billYield, sweepApy, mleg } from "./types";
import { PRODUCTS, underwritingStandards, windowOpen, BANK_CRE_SHARE } from "./debt";
import { rng, rrange, RENT_BASE, OPENING_VAC, CAP_BASE, shortIndexOf, windowOfAppetite, corpSpreadNew } from "./market";
import type { DeskPx, LossClass } from "./pricing";
import { why } from "./why";
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export type LenderKind = "bank" | "life" | "conduit" | "fund";

/**
 * WHOSE DEPOSITS THESE ARE — the liability side, which this model did not have.
 *
 * A bank in this game had a loan book and no depositors. It failed AT NOBODY:
 * the regulator walked in on a Friday, the paper went to a receiver, and not
 * one person in the city noticed. That is the half that was missing, and it is
 * the half the owner asked for.
 *
 * `uninsuredShare` is the fact that decides how much a failure hurts, and it is
 * a fact about WHO BANKS THERE rather than about the bank's size. A thrift full
 * of household savings is almost entirely insured and its failure travels by
 * the credit channel — the small businesses who cannot get a working-capital
 * line. A commercial bank full of business operating accounts is badly
 * uninsured, and when it fails payroll does not get made. Silicon Valley Bank
 * was ~94% uninsured in 2023, which is why a bank nobody had heard of nearly
 * took the payroll of half an industry with it; a community thrift runs nearer
 * a third.
 */
export interface Deposits {
  /** Household and business money on the books, in today's dollars. */
  total: number;
  /** Share of it above the insurance limit — see insuredLimit. */
  uninsuredShare: number;
  /** The rate this bank posts for deposits, % a year — what it competes on. See tickDeposits. */
  rate?: number;
  /** Borrowed money funding what deposits do not: FHLB advances, brokered CDs, repo. */
  wholesale?: number;
  /** Cash and securities held against withdrawals. */
  liquid?: number;
  /** Net deposit flow over the last twelve months, as a share of deposits a year ago. */
  flowYr?: number;
  /** Deposits twelve months ago, for flowYr. */
  hist?: number[];
}

/** One charge-off: whose loan, on what, and how it ended. */
export interface LossEntry {
  m: number;
  /** The borrower's name ("You" for the player). */
  borrower: string;
  /** "player", a firm's id, "h:<holder>" for a private owner. */
  id?: string;
  bbl?: string;
  cls: LossClass;
  amount: number;
  how?: string;
}

export interface LenderIncome {
  interest: number; funding: number; losses: number; opex: number; tax: number;
  /** Named loans resolved at a loss (a deed in lieu, the auction, a street failure) — straight to capital. */
  writeOffs?: number;
}

export interface Lender {
  id: string;
  name: string;
  kind: LenderKind;
  /**
   * Everything they have lent, to you and to everyone else: every loan on
   * the record (loanbook.ts — yours, the firms', the private owners', the
   * cranes). Recomputed every month as their sum.
   */
  book: number;
  /**
   * THE OLD ANONYMOUS BOOK, on saves from before the private owners'
   * mortgages were on the record (streetLoans.ts). Retired on the first tick
   * that has them; nothing reads it after.
   */
  anonBook?: number;
  anonDelinq?: number;
  /** The book is the named loans and nothing else (set on the first tick with the private mortgages on the record). */
  namedOnly?: boolean;
  /**
   * LOSS EXPERIENCE BY LOAN TYPE, for pricing: smoothed losses and smoothed
   * balance (36-month), so the rate is losses over balance across a cycle
   * rather than one bad month over a thin book. `lossM` collects this
   * month's charge-offs as they are booked.
   */
  lossEw?: Partial<Record<LossClass, number>>;
  balEw?: Partial<Record<LossClass, number>>;
  lossM?: Partial<Record<LossClass, number>>;
  /** Every charge-off, against whom, newest first (the last forty). */
  lossLog?: LossEntry[];
  /** The book by loan type, last month: balance, in default, on watch, count. */
  typeBook?: Partial<Record<LossClass, { bal: number; def: number; watch: number; n: number }>>;
  /** Its share of the town's new term lending over the last twelve months (a reading, not a price input). */
  wonShare?: number;
  /** This desk's live pricing, as published on econ.deskPx. */
  px?: DeskPx;
  /** The pitch (its price over its sheet) last written to the cause ledger, and that event. */
  pitchNoted?: number;
  pitchWhy?: number;
  /** The cause-ledger event of its most recent charge-off. */
  lossWhy?: number;
  /** Named dollars out, and of them not paying — last month's count, for the statement. */
  namedBook?: number;
  namedDefault?: number;
  /** The equity behind it. Losses come out of here. */
  capital: number;
  /** Share of the book that has stopped paying. */
  delinquent: number;
  /** Realised losses this year, and over the life of the firm. */
  chargeOffsYr: number;
  chargeOffsTotal: number;
  /** Interest earned less funding cost less losses, this year. */
  netIncomeYr: number;
  /** How much they want to lend right now, 0-1. Everything above decides it. */
  appetite: number;
  /** It has been reported as having stopped lending (appetite under 0.15), until it lends again. */
  shutNoted?: boolean;
  /** Out of the market entirely, and the month it happened. */
  /**
   * The panic surcharge on this desk's funding today, in points, while another
   * desk in town is in receivership. Zero the rest of the time. Stored rather
   * than recomputed so the Research page can show a player exactly what a
   * neighbour's failure is costing the desk they borrow from.
   */
  panicBps?: number;
  failedM?: number;
  /** Months until the franchise lends again under new owners (a bank: a P&A, days to weeks). */
  reopenM?: number;
  /** The month a bank first read critically undercapitalised (12 CFR 6.4: tangible equity 2% of assets or less); cleared when it recovers. */
  criticalM?: number;
  /** The receiver keeps the failed desk's bad paper and sells it down until this month (notes.ts). */
  receiverUntilM?: number;
  /** What they have lent to YOU — the part of the book you are. */
  yours: number;
  /** What the standing book yields — written over years, repricing only as loans roll. */
  bookYield?: number;
  /** What the money costs THIS month. Deposits lag the index; hot money does not. */
  fundCost?: number;
  /** Capital returned to the owners this year — a bank manages to a ratio, not a pile. */
  divYr?: number;
  /**
   * A NATIONAL DESK'S CALL ON ITS PARENT (parentOf): this month's loans it
   * quoted under the winner's coupon for the whole amount and lost only for
   * want of room, in dollars short. Cleared when the parent answers.
   */
  parentCall?: number;
  /** Capital the parent put in this year. */
  parentYr?: number;
  /**
   * THE INCOME STATEMENT, line by line, this calendar year and the last full
   * one — what the Banks page prints. Net income alone said whether a desk
   * was earning; these say why: interest on the performing book, what the
   * money cost, the losses it booked, the cost of running it, and the tax.
   */
  incYr?: LenderIncome;
  incPrevYr?: LenderIncome & { netIncome: number; dividends: number; chargeOffs: number };
  /** Capital ratio, sampled quarterly. The statement's history. */
  capHist?: number[];
  /** What this desk holds against this town, by asset class. Rebuilt monthly by ledger.ts. */
  classBook?: Record<string, number>;
  /** The liability side. See Deposits. */
  dep?: Deposits;
  /** Where the PLAYER's cash sits, if it sits here. */
  playerDeposits?: number;
}

/**
 * Who each desk is, structurally. The kind decides how they are funded and
 * therefore how they behave when it goes wrong: a bank funded by deposits
 * takes losses slowly and survives; a conduit funded by selling paper into a
 * market stops existing the day that market closes.
 */
/**
 * `wholesale` is the share of the funding that is hot money — brokered CDs,
 * repo, bonds that must be rolled. Core deposits sleep through a rate shock;
 * wholesale money reprices the week the index moves, which is the S&L
 * mechanism and the reason the regional dies in a hiking cycle while the
 * hometown bank merely has a bad year.
 */
/**
 * `adc` is the share of the desk's book in acquisition, development and
 * construction loans — land and buildings that do not yet earn. It is the
 * book that went bad in 2008-10: noncurrent construction loans at US banks
 * reached ~16% (FDIC QBP, 2009-10) as land values fell 20-30% a year, against
 * ~4% on income property, and the banks that failed were the ones that held
 * it at three to five times capital. A typical bank carried 5-10% of its
 * book there; the 2008-10 failures carried 30-50%.
 */
// LIFE AND AGENCY CAPITAL IS WHAT THEIR REGULATORS CHARGE A MORTGAGE
// (2026-11-12). They carried 17-20% of the mortgage book (unsourced), so the
// equity charge in their break-even margin was ~1.9 points against a normal
// 1.7-point margin and they rationed in every month of every run (appetite
// 0.08-0.28 measured). [S: NAIC life RBC charges commercial mortgages 0.90%
// (CM1) to 1.75% (CM2) pre-tax; the industry holds ~400% of that (ACLI), so
// ~4-7% of the loan — 0.07, the conservative end. The agency desk: FHFA's
// Enterprise Regulatory Capital Framework (2020) risk-weights performing
// multifamily near 4-6% of exposure — 0.05.]
const KIND: Record<string, { kind: LenderKind; capitalRatio: number; brittle: number; wholesale: number; adc: number; uninsured?: number; parent?: string; blurb: string }> = {
  "First Harbor Bank": {
    kind: "bank", capitalRatio: 0.11, brittle: 0.5, wholesale: 0.2, adc: 0.08, uninsured: 0.30,
    blurb: "Deposits fund the book, so the losses have to be very bad before the lights go out. Small, local, and they remember who paid them in the bad years.",
  },
  "Alden Savings & Trust": {
    kind: "bank", capitalRatio: 0.095, brittle: 0.8, wholesale: 0.65, adc: 0.15, uninsured: 0.40,
    blurb: "A regional with a regional's problem: big enough to have made every mistake in the cycle, small enough that three of them matter.",
  },
  "Pelican Life Insurance": {
    kind: "life", capitalRatio: 0.07, brittle: 0.25, wholesale: 0.1, adc: 0, parent: "x:generalAccount",
    blurb: "Insurance float against long paper. The most patient money in the city and the most conservative — they are never the reason a crunch happens and never the ones who end it.",
  },
  "Meridian Street Capital": {
    kind: "conduit", capitalRatio: 0.04, brittle: 2.4, wholesale: 1.0, adc: 0, parent: "x:bondMarket",
    blurb: "They do not hold the loan; they sell it. Which is fine until nobody is buying, and then this desk is not tightening — it is closed.",
  },
  // THE BANK THAT GREW ON CRANES (2026-10-13). A small community bank whose
  // book is mostly construction and land — the profile of the ~500 US banks
  // that failed in 2008-12 (FDIC OIG material loss reviews: ADC loans at
  // several times capital, growth funded with brokered deposits, capital
  // managed to the regulatory line). It prices construction a shade under
  // the regional to win the business, lends further on dirt than the
  // hometown bank will, and holds a large share of each job. In a boom it is
  // the cheapest crane in town; in a land-price collapse it is the first
  // name on the receiver's list.
  "Tidewater Community Bank": {
    kind: "bank", capitalRatio: 0.09, brittle: 1.4, wholesale: 0.5, adc: 0.45, uninsured: 0.25,
    blurb: "A small bank that grew fast on construction and land loans, funded by brokered deposits. The cheapest construction money in a boom — and the first desk the regulator visits when land stops selling.",
  },
  // A THICKER MARKET (2026-10-14). Six desks were the whole lending market of
  // a city — one life company, so one allocation committee's mood was the
  // market's. A metro is lent into by dozens; three more of the kinds that
  // actually carry it:
  //   a money-centre bank — national, wholesale-funded, writes the big
  //   tickets the local banks cannot hold, and is the first to pull back in
  //   a panic because its funding is the market's;
  "Bowline National Bank": {
    // A MONEY-CENTRE BANK IS MOSTLY DEPOSITS (2026-12-05). Its borrowed-money
    // share was 0.8, a wholesale-funded shell; the two largest US banks fund
    // about two-thirds of their liabilities with deposits (JPMorgan Chase,
    // deposits $2.41T of $3.66T of liabilities; Bank of America $1.97T of
    // $2.97T; 2024 10-Ks) [S], so a third is borrowed. Its 12% target is a
    // G-SIB's CET1 requirement (4.5% minimum + stress buffer + G-SIB
    // surcharge, ~12% at the largest banks, Federal Reserve 2024) [S].
    kind: "bank", capitalRatio: 0.12, brittle: 0.9, wholesale: 0.35, adc: 0.10, uninsured: 0.55, parent: "x:parent",
    blurb: "A money-centre bank lending into the city from out of town: the biggest checks a bank will write here, funded in the money markets — so when those markets seize, so does Bowline.",
  },
  //   a second life company, so the insurers are a market and not a mood;
  "Ashford Life & Annuity": {
    kind: "life", capitalRatio: 0.07, brittle: 0.3, wholesale: 0.1, adc: 0, parent: "x:generalAccount",
    blurb: "A second insurer's general account: long fixed money for well-kept buildings, a little more leverage than Pelican and a little less patience.",
  },
  //   and the agency desk — the government-sponsored apartment lender, which
  //   kept writing when everybody else stopped (it wrote most multifamily
  //   paper in 2009-10). It cannot fail in this game for the reason it did
  //   not in that one: the guarantee behind its bonds is the Treasury's.
  "Keystone Agency Finance": {
    kind: "life", capitalRatio: 0.05, brittle: 0.05, wholesale: 0, adc: 0, parent: "x:agencyMbs",
    blurb: "The agency apartment desk: fixed and floating money for flats only, non-recourse, and still writing in a crisis — that is what it is for.",
  },
  "Cordage Debt Partners": {
    kind: "fund", capitalRatio: 0.22, brittle: 1.1, wholesale: 0.3, adc: 0, parent: "x:lp",   // bridge and mezz; no sourced ADC share
    blurb: "A fund with committed capital and no depositors to answer to. They lend into a crisis at crisis prices, which is the entire business model.",
  },
};

/**
 * What each kind's standing book is written at, over the index, and the
 * margin it ordinarily earns over its own funding (`baseFund` in
 * `tickLenders`: deposits at index − 2.2, the general account at index − 0.3, the bond
 * market at index + 0.3, committed capital at index + 1.1). The banks and the
 * insurer keep the number every desk used to carry; the conduit's book is a
 * warehouse of the same paper; the fund's is bridge and mezz.
 */
// A LIFE COMPANY EARNS A LIFE COMPANY'S SPREAD. Its book was carried at a
// bank's yield (index + 1.9, against Pelican's own 1.15 sheet) and funded at
// index − 1.4 like deposits, so it earned 3.2 points and returned ~2% on
// assets, twice what an insurer's mortgage portfolio does. Its sheet plus
// points and the quarter it charges standard buildings is ~1.4 over; its
// money is the general account, credited near the Treasury curve (annuity
// and GIC crediting rates) — index − 0.3. A 1.7-point margin is the ACLI
// portfolio-spread band (1.5-2.5).
const BOOK_SPREAD: Record<LenderKind, number> = { bank: 1.9, life: 1.4, conduit: 1.9, fund: 4.5 };
// A DEBT FUND'S PAPER FLOATS AND SO DOES ITS MONEY (2026-10-28). Its book
// earns the coupons its borrowers pay now — bridge loans at the short index
// plus ~4.1 (the Cordage sheet) — and it is levered with CLO and repo money
// that floats off the same short rate (~1.1 over, with the equity's hurdle in
// it). Funded off the long index it read a 0.7-point margin on a 3-point
// business whenever the curve was steep. Its ordinary margin is the sheet
// less that: 3.0.
// A BANK'S ORDINARY MARGIN is a community bank's: 3.77% in Q4 2025, the
// industry's 3.39% (FDIC Quarterly Banking Profile, Q4 2025) [S]. It was 4.1
// with no source (2026-11-26). For a bank it is the "normal" the bank profile
// reads its margin against; it does not price a loan.
const NORMAL_NIM: Record<LenderKind, number> = { bank: 3.77, life: 1.7, conduit: 1.6, fund: 3.0 };
/**
 * WHAT IT COSTS TO RUN THE DESK, % of book a year, and what the government
 * takes (2026-10-13). Net income was interest less funding less charge-offs,
 * so the banks earned 3.3-3.8% on assets and 24-26% on capital, against a
 * real community bank's ~1.0-1.2% and 10-12% — which is most of why no bank
 * in a century of play ever failed. Sources: FDIC Quarterly Banking Profile,
 * community banks (non-interest expense ~2.8% of assets, non-interest income
 * ~0.7%: net ~2.0%); life companies' mortgage operations run on ~15bp
 * (ACLI; investment-expense ratios); a conduit's warehouse and servicing
 * ~20bp; a debt fund's management fee and expenses ~1% of assets. Tax: 21%
 * federal plus state, ~25%, on the taxable desks; a fund passes through.
 */
const OPEX_PCT: Record<LenderKind, number> = { bank: 2.0, life: 0.15, conduit: 0.20, fund: 1.0 };
/**
 * WHAT IT COSTS TO MAKE AND KEEP A LOAN, % of the loan a year — the running
 * cost a loan's PRICE carries (2026-11-12). A desk prices a new loan on what
 * new money costs it at the margin (`deskPricing` fund: the deposit rate it
 * posts, and wholesale), which is matched-maturity funds-transfer pricing; a
 * bank's branch network is what buys its cheap deposits, and under transfer
 * pricing that cost is the deposits', not the loan's. Loading the whole
 * bank's net running cost (OPEX_PCT, 2.0%) onto a loan already charged
 * market-rate money charged the branches twice: community bank CRE rates ran
 * ~3.4 points over the ten-year (real: ~1.7-2.2). Commercial and other real
 * estate loans carried total non-interest expense of 0.65% of balances at
 * banks up to $200M and 0.46% above (Federal Reserve Functional Cost and
 * Profit Analysis, 1998, national averages) [S]. The desk's income statement
 * still carries its whole running cost against its actual funding (OPEX_PCT).
 * Life, conduit and fund costs are already the lending operation's.
 */
const LENDING_OPEX_PCT: Record<LenderKind, number> = { bank: 0.65, life: 0.15, conduit: 0.20, fund: 1.0 };
const TAX_RATE: Record<LenderKind, number> = { bank: 0.25, life: 0.25, conduit: 0.25, fund: 0 };
/**
 * WHAT THE DESK'S EQUITY COSTS (2026-11-10): CAPM on the ten-year, with each
 * kind's industry beta from Damodaran's US cost-of-capital table (January
 * 2026, wacc.html): Banks (Regional) 0.40, Insurance (Life) 0.64, Financial
 * Svcs. (Non-bank & Insurance) 0.97 for a conduit shelf, Investments & Asset
 * Management 0.66 for a debt fund [S]. The equity risk premium is the one the
 * same table implies: Total Market 8.02% at beta 0.91 against Regional Banks
 * 5.73% at 0.40 is 4.49 points a unit of beta [D].
 */
const EQUITY_BETA: Record<LenderKind, number> = { bank: 0.40, life: 0.64, conduit: 0.97, fund: 0.66 };
const EQUITY_PREMIUM_PTS = 4.49;

/** Who writes construction paper in this town. Defined in types.ts, which
 * imports nothing, so the pro forma (proforma.ts, under value.ts) can name the
 * volume desk without pulling this module into its import cycle. */
import { CONSTRUCTION_LENDER } from "./types";
import { money } from "./money";
import { cityLoanBook, deskTotals } from "./loanbook";
import type { DeskTotals } from "./loanbook";
export { CONSTRUCTION_LENDER };

/**
 * WHAT KIND OF INSTITUTION THIS IS — the constants behind its behaviour, for
 * the Banks page: how it is funded, how much hot money it carries, what it
 * runs at, what it costs to run, what it is taxed, and what it normally earns.
 * Nothing here is new; it is the table every tick already reads, shown.
 */
export function lenderConstitution(l: Lender): {
  target: number; wholesale: number; brittle: number; adc: number; opexPct: number; taxRate: number; bookSpread: number; normalNim: number;
} {
  const k = KIND[l.name] ?? { capitalRatio: 0.1, brittle: 1, wholesale: 0.5, adc: 0 };
  return {
    target: k.capitalRatio, wholesale: k.wholesale, brittle: k.brittle, adc: k.adc ?? 0,
    opexPct: OPEX_PCT[l.kind] ?? 0, taxRate: TAX_RATE[l.kind] ?? 0,
    bookSpread: BOOK_SPREAD[l.kind] ?? 1.9, normalNim: NORMAL_NIM[l.kind] ?? NORMAL_NIM.bank,
  };
}

export function lenderBlurb(name: string): string {
  return KIND[name]?.blurb ?? "";
}

/** Every distinct lender named on a loan product, in the order they appear. */
export function lenderNames(): string[] {
  return [...new Set(PRODUCTS.map((p) => p.lender))];
}

/**
 * THE SHARE OF THIS TOWN'S PROPERTY DEBT EACH DESK HOLDS.
 *
 * A conduit is enormous and fragile; a hometown bank is neither. These are the
 * relative weights the five original absolute books were in, kept because the
 * SHAPE of the lending market — one dominant securitiser, a patient life
 * company, a regional, a small local, a fund — is a fact about the business.
 * What is no longer asserted is how big the market is; see initLenders.
 */
const BOOK_SHARE_BY_NAME: Record<string, number> = {
  // The conduit's agency apartment paper moves to the agency desk, and the
  // insurers' share is split between two; the money-centre bank is ADDED
  // capacity, like Tidewater — national money that was not in this town's
  // books before.
  "Meridian Street Capital": 650 / 2410, "Keystone Agency Finance": 250 / 2410,
  "Pelican Life Insurance": 400 / 2410, "Ashford Life & Annuity": 240 / 2410,
  "Bowline National Bank": 250 / 2410,
};
const BOOK_SHARE: Record<LenderKind | "firstharbor" | "tidewater", number> = {
  // Tidewater's book is ADDED (+70, ~3% more property debt), not carved out of
  // the regional: shrinking the regional pushed the street's loans past its
  // single-name limits onto the hometown bank, which then failed of
  // concentration in two of four measured centuries — a side effect, not the
  // mechanism this desk exists to add.
  conduit: 900 / 2410, life: 640 / 2410, fund: 310 / 2410, bank: 420 / 2410, firstharbor: 140 / 2410, tidewater: 70 / 2410,
};

/** A desk's ordinary share of the town's property debt (the weights above). */
export function bookShareOf(name: string, kind: LenderKind): number {
  return BOOK_SHARE_BY_NAME[name] ?? (name === "First Harbor Bank" ? BOOK_SHARE.firstharbor
    : name === "Tidewater Community Bank" ? BOOK_SHARE.tidewater : BOOK_SHARE[kind]);
}

/**
 * WHAT THE PROPERTY IN THIS TOWN IS WORTH, roughly, from its own rents.
 *
 * Income capitalised — the same way every other price in this engine is
 * discovered. Stock by class, at that class's opening rent net of a typical
 * operating load and its opening vacancy (OPENING_VAC), divided by that class's opening cap
 * rate. It is an order-of-magnitude figure and it only ever has to be one:
 * nothing is priced off it, it only sets how big the banks are.
 */
function cityPropertyValue(stock: Record<string, number>, priceLevel = 1): number {
  let v = 0;
  for (const k of BUILT_CLASSES) {
    const sf = stock[k] ?? 0;
    if (sf <= 0) continue;
    // ~35% of gross goes out as opex and non-recovered costs across classes.
    const noiPsf = RENT_BASE[k] * priceLevel * (1 - OPENING_VAC[k]) * 0.65;
    v += (sf * noiPsf) / (CAP_BASE[k] / 100);
  }
  return v;
}

export function initLenders(stock?: Record<string, number>, priceLevel = 1): Lender[] {
  // A CITY'S BANKS ARE THE SIZE OF THE CITY, AND THEY DERIVE IT.
  //
  // These five books were absolute numbers, which was fine while there was one
  // island at one size. The first fix was a scale factor against a reference
  // island — which worked, and was still an asserted number: it said "the
  // standard town has 15.35M sf" in a constant, so the engine only knew how
  // big a city was by comparing it to one particular city that happened to
  // ship. That is a label, not a mechanism, and it would have gone stale the
  // first time anybody retuned the generator.
  //
  // A property lender's book is a share of the property debt in its market,
  // and the property debt is a share of what the property is worth. So: value
  // the town from its own rents and cap rates, lend against it at a normal
  // system-wide loan-to-value, and split that between the desks in the
  // proportions their names imply. No reference city, nothing to keep in sync,
  // and a map the generator has never produced before still gets banks the
  // right size for it.
  //
  // 55% is the aggregate loan-to-value of a whole commercial property market
  // rather than of one deal — individual loans are written at 60-75%, plenty
  // of buildings are owned free and clear, and the two together land near
  // here. It reproduces the original $2.41bn on the standard island to within
  // a few per cent, which is the check that it is a restatement and not a
  // rebalance.
  const SYSTEM_LTV = 0.55;
  const total = stock ? cityPropertyValue(stock, priceLevel) * SYSTEM_LTV : 2_410_000_000 * priceLevel;
  return lenderNames().map((name, i) => {
    const k = KIND[name] ?? { kind: "bank" as LenderKind, capitalRatio: 0.10, brittle: 1, adc: 0.08 };
    const share = bookShareOf(name, k.kind);
    const book = Math.max(capitalFloor(name, k.kind, priceLevel) / k.capitalRatio, Math.round(total * share));
    return {
      id: "L" + i, name, kind: k.kind,
      book, capital: Math.round(book * k.capitalRatio),
      delinquent: 0.008, chargeOffsYr: 0, chargeOffsTotal: 0, netIncomeYr: 0,
      appetite: 1, yours: 0,
    };
  });
}

/**
 * The capital ratio this kind of institution is supposed to run at. A life
 * company at 12% is in trouble and a conduit at 12% is having its best year —
 * so "is this desk impaired" is only answerable against its own target.
 */
export function targetCapital(name: string): number {
  return KIND[name]?.capitalRatio ?? 0.1;
}

/**
 * WHO STANDS BEHIND A NATIONAL DESK (2026-12-05), or undefined for a desk
 * whose capital is all there is. The money-centre bank's town desk is one
 * line of a national bank, and the conduit's is a shelf the bond market
 * funds; the game carries only their slice of this town. A slice measured on
 * its own fell into a state it could never leave — its capital paid down with
 * a running-off book until it had no room for one loan, so it wrote none, so
 * its book ran off further (Bowline from month 1, the conduit from year 16,
 * BANKING_COMPETITION_PLAN.md). A parent does not run a line that way: it
 * allocates capital to the loans the line can write at its hurdle and takes
 * back what the line is not using (risk-based capital allocation, RAROC
 * practice at US money-centre banks; CMBS shelves are funded deal by deal).
 * The money-audit counterparty for that capital.
 */
export function parentOf(name: string): string | undefined {
  return KIND[name]?.parent;
}
// (The insurers' parent is their national general account, the agency desk's
// the agency MBS market behind the Treasury's guarantee, the debt fund's its
// limited partners, who commit to new vintages while the national credit
// window is open, as the conduit's bond buyers do. Only the town's own three
// banks stand on their own capital.)

/**
 * THE LEAST CAPITAL A DESK WITH NO PARENT KEEPS (2026-12-05). A local bank's
 * CRE desk is 27% of a bank (BANK_CRE_SHARE), and a bank is not run below
 * what it took to open one: regulators require about $20M of initial capital
 * of a de novo bank (de novo advisers and charter approvals, 2018-2024:
 * Cornerstone Community Bank, $20M required; "New Community Banks Face a $20
 * Million Starting Line", PYMNTS 2024) [S]. So the desk keeps $20M x 27% of
 * the bank's capital whatever its book, in today's money. This replaces a
 * floor of $20M of BOOK at every desk, which had no source; a desk with a
 * parent has none (its parent funds the loans it can win, below).
 */
const DE_NOVO_CAPITAL = 20_000_000;
export function capitalFloor(name: string, kind: LenderKind, priceLevel: number): number {
  if (parentOf(name) || kind !== "bank") return 0;
  return DE_NOVO_CAPITAL * BANK_CRE_SHARE * priceLevel;
}

/**
 * HOW BADLY THIS DESK NEEDS THE MONEY, 0 to 1.
 *
 * Zero at 1.15x their target — comfortable, and they will sell you nothing at
 * a price worth paying. One at 0.30x — the regulator is in the building and
 * they are shrinking the book by any means available, which is where the note
 * desk gets its inventory. Measured over 24,000 lender-months: below target
 * 25.4% of the time, below 0.7x target 5.5%, in receivership 3.1%.
 */
export function lenderPressure(l: Lender | undefined): number {
  if (!l) return 0;
  if (l.failedM !== undefined) return 1;   // a receiver is a forced seller by definition
  const t = targetCapital(l.name);
  return Math.max(0, Math.min(1, (t * 1.15 - capitalRatio(l)) / (t * 0.85)));
}

/**
 * A DESK'S PRICE PARTS, published or worked out now: what priceDesks wrote
 * this month, or — for a desk that has not priced yet (a save from before the
 * desks published, a state built without them) — its costs read off its
 * books today with no competitive margin. A desk this town does not have is
 * read off the reference island's.
 */
export function deskPxOf(s: GameState, name: string): DeskPx {
  const pub = s.econ.deskPx?.[name];
  if (pub) return pub;
  const l = lenderByName(s, name) ?? initLenders().find((x) => x.name === name) ?? initLenders()[0];
  return deskPricing(s, l);
}

export function lenderByName(s: GameState, name: string): Lender | undefined {
  return s.lenders?.find((l) => l.name === name);
}

/**
 * WHAT A LENDER ASKS FOR A BUILDING IT DID NOT WANT.
 *
 * It markets at the mark, and the room's bids find what a forced sale fetches
 * (`bidRound`, a distress listing). It used to interpolate, by the desk's
 * pressure, from the mark toward the LOAN BASIS — which only ever moved the
 * ask when the loan was smaller than the building: an underwater loan's
 * basis is above the mark, so it asked the mark anyway, while a desk owed
 * $128K on an $8.5M block of flats listed it at $128K (measured: lender
 * listings at caps of 39-483%, below the land under them). A lender is owed
 * its debt, not a discount to it; what a building fetches is the buyers'
 * call. (`basis` and `lender` are kept for the callers' loss accounting.)
 */
export function reoAsk(_s: GameState, mark: number, _basis: number, _lender: string): number {
  return Math.max(0, Math.round(mark / 1000) * 1000);
}

/** Capital over book — the one number that decides whether a desk is open. */
/**
 * WHERE YOUR MONEY SITS, AND WHAT HAPPENS WHEN THE DOOR IS PADLOCKED.
 *
 * The firm's cash used to be one abstract number that lived nowhere. It sits
 * at a bank now, and a bank is a thing that can fail — which turns "who do I
 * bank with" from flavour into a decision a real treasurer makes every week.
 *
 * Above the insurance limit you are an UNSECURED CREDITOR of the receiver.
 * You do not lose it all: the receiver sells the assets and pays out over a
 * year or two, historically 60-90 cents on the dollar for uninsured
 * depositors, with an advance dividend early and the rest when the book is
 * cleared. What you lose immediately is the USE of it, which for a developer
 * with a capital call due next month is frequently worse than the haircut.
 *
 * THE REWARD FOR SPREADING DEPOSITS IS AVOIDED LOSS, NEVER YIELD. Every desk
 * pays the same operating-account rate (`depositApy`: the policy rate less
 * DEPOSIT_SPREAD_PCT, the earnings-credit gap commercial balances actually
 * get), so splitting your balance across desks earns nothing extra; it only
 * means a Friday afternoon does not take all of it. That is exactly the trade a real treasurer makes, and it is
 * free until the one week it is not.
 */
export function insuredLimit(s: GameState): number {
  // THE LIMIT ON THE CALENDAR THE GAME OPENS ON. The game's clock starts in
  // START_YEAR (2000), when the FDIC limit was $100,000 (set 1980, raised to
  // $250,000 only in 2008), and every price in the engine is year-2000
  // dollars carried forward by costIdx. It used to be looked up by which of
  // five historical "eras" the seed drew; there are no eras now.
  return 100_000 * (s.depositCover ?? 1) * (s.econ.costIdx ?? 1);
}

/**
 * THE LIMIT MOVES IN A PANIC. The insurance limit was $100,000 from 1980 until
 * a run on the banking system in October 2008, when Congress raised it to
 * $250,000 in the same bill as the bank rescue (EESA, made permanent by
 * Dodd-Frank in 2010) — because the uninsured balances of ordinary businesses
 * were what was running. Here it is the same trigger: the first bank to fail
 * while the economy is in recession, or while another desk is already in
 * receivership, raises the limit two and a half times, once, for good.
 */
function maybeRaiseInsurance(s: GameState, failing: Lender) {
  if ((s.depositCover ?? 1) > 1 || failing.kind !== "bank") return;
  // A national recession, not the town's descriptive label (2026-10-13): the
  // phase is dated from local payrolls for the reader and drives nothing.
  const systemic = (s.econ.nat?.recM ?? 0) > 0
    || (s.lenders ?? []).some((x) => x !== failing && x.failedM !== undefined);
  if (!systemic) return;
  s.depositCover = 2.5;
  s.news.unshift({
    q: s.month, kind: "info",
    text: `Washington has raised the deposit insurance limit to ${usdShort(insuredLimit(s))} a depositor, per bank — `
      + `2.5x the prior limit, permanently, after a bank failure.`,
  });
}

// ---- where the firm's cash actually is -----------------------------------
//
// THE INTEREST RULE AND THE FAILURE RULE DISAGREED. sweepApy pays the firm's
// whole balance the government-money-fund yield because "a treasury desk
// sweeps idle balances into money funds and T-bills nightly" — and then a bank
// failure seized the whole balance as an uninsured deposit. One quantity, two
// answers. A firm's cash is in two places: an operating account at its bank
// (payroll, payables, the next debt service), which is a deposit and is
// exposed above the insurance limit; and everything else, swept into Treasury
// bills, which a bank failure does not touch. The sweep is always on now and
// the operating account is held inside the insurance limit (cashSplit below);
// there is no operating-balance setting and no switch.

/** Commercial operating balances price ~100-200bp under fed funds: commercial MMDA 4.01% against a 5.25-5.50% target in May 2024 (Curinos, "Commercial: How To Deal With Declining NIB Deposits", 2024) [S~: MMDA; operating checking and earnings-credit accounts sit 2-4.5pp under]; 150bp, floored at zero. */
export const DEPOSIT_SPREAD_PCT = 1.5;
export const OPERATING_DISCOUNT_PCT = 0.5;
export function depositApy(econ: { nat?: { policy?: number } } | undefined, bank?: Lender): number {
  // AN OPERATING ACCOUNT EARNS WHAT ITS BANK POSTS, less what a business
  // account gets under the retail rate (earnings credit, analysis fees): the
  // posted rate is ~0.6 of policy, so at a 4% policy rate this is ~1.75%,
  // and more at a bank paying up for money.
  if (bank?.dep?.rate !== undefined) return Math.max(0, (bank.dep.rate - OPERATING_DISCOUNT_PCT) / 100);
  const pol = econ?.nat?.policy;
  if (!Number.isFinite(pol)) return 0.005;
  return Math.max(0, ((pol as number) - DEPOSIT_SPREAD_PCT) / 100);
}
export interface CashSplit { bank?: Lender; sweep: boolean; keep: number; atBank: number; inBills: number; insured: number; exposed: number }
/** Where the firm's cash is today: at the bank (insured / exposed) and in Treasury bills. */
//
// THE CASH IS SAFE, AND THAT IS NOT A SIMPLIFICATION. The owner found the
// bank choice a mess — pick a desk, set an operating balance, toggle a sweep,
// watch capital ratios, and still lose money in every regional crisis — and
// asked for it gone. It goes, and it goes the way a real treasury runs: an
// operating account kept inside the insurance limit (reciprocal-deposit
// networks — ICS, CDARS — exist to do exactly this for every balance over
// it), and everything else in Treasury bills, which no bank failure reaches.
// A firm's cash is therefore never a creditor of a receiver. Lenders still
// fail, and a failure still stops the loans and commitments they wrote
// (repudiateCommitments) — that is where a bank failure actually hurts a
// developer — but it never takes the money in the account. The old fields
// (bankId, cashMgmt) are left on saves and ignored.
export function cashSplit(s: GameState): CashSplit {
  const cash = Math.max(0, s.cash);
  const atBank = Math.min(cash, insuredLimit(s));
  return { bank: bankOf(s), sweep: true, keep: atBank, atBank, inBills: cash - atBank, insured: atBank, exposed: 0 };
}

/**
 * A MONTH'S INTEREST ON A FIRM'S CASH, and it is one rule for every firm: the
 * operating account (up to the insured limit) at its bank's deposit rate, the
 * rest in Treasury bills through a money fund at sweepApy — the split
 * cashSplit draws, priced. The player's tick books it (sim.ts, logBooks
 * "interest") and every competitor's tick pays it (rivals.ts), so neither side
 * holds idle cash on better terms than the other.
 *
 * The cash is the firm's, not any bank's funding: a bank's deposits are sized
 * off its own book (tickDeposits), so where this money sits moves no bank's
 * balance sheet and no ledger but the firm's own.
 */
export function cashInterestMonthly(s: GameState, cash: number, bank: Lender | undefined = bankOf(s)): number {
  const c = Math.max(0, cash);
  const atBank = Math.min(c, insuredLimit(s));
  return (atBank * depositApy(s.econ, bank) + (c - atBank) * sweepApy(s.econ)) / 12;
}

/** Which desk the firm banks with, defaulting to its deepest relationship. */
export function bankOf(s: GameState): Lender | undefined {
  const live = (s.lenders ?? []).filter((l) => l.failedM === undefined && l.kind !== "conduit");
  if (!live.length) return undefined;
  return live.find((l) => l.id === s.bankId) ?? live[0];
}

function seizeDeposits(s: GameState, l: Lender) {
  // only what is AT the bank: swept Treasury bills are not the bank's to lose
  const split = cashSplit(s);
  const here = split.atBank;
  if (here <= 0) return;
  const insured = split.insured;
  const exposed = split.exposed;
  // Always insured now (cashSplit): nothing to seize and nothing to say.
  if (exposed <= 0) return;
  // The receiver's advance dividend lands with the insured money; the rest is
  // a certificate and a wait. Recovery drawn from the real range.
  const recovery = clamp(0.60 + rng(s, "lenders") * 0.30, 0.60, 0.90);
  const eventual = Math.round(exposed * recovery);
  const lost = exposed - eventual;
  s.cash -= exposed;
  // THE WHOLE UNINSURED BALANCE LEAVES THE ACCOUNT TODAY, not just the part
  // that never comes back. Booking only the haircut left the receiver's
  // eventual dividend as cash that walked out with no entry behind it —
  // six months out of balance across 3,546 the first time a seizure ever
  // actually fired, which it never had before the losses on the street
  // started reaching the desks that funded them. The dividend is booked back
  // as it arrives in tickReceivership, so the net expense over the whole
  // episode is exactly the haircut.
  //
  // AND ONLY THE HAIRCUT IS A LOSS. The whole exposed balance leaves the
  // account (above), but what the receiver will pay back is not spent — it is
  // a claim, an asset the firm now holds instead of cash. Booked as the whole
  // exposure under firm overhead, a $226M seizure printed as a $226M overhead
  // year and net worth fell by all of it, when the expected loss was the
  // haircut. Now: the haircut is the expense; the claim is exchanged for the
  // cash (a balance-sheet movement, "bought"), counted in net worth at its
  // expected recovery (portfolioMark), and redeemed as "sold" when the
  // receiver pays — so the cash identity still closes to the dollar.
  logBooks(s, "ga", lost);
  logBooks(s, "bought", eventual);
  (s.receivership ??= []).push({ from: l.name, amount: eventual, payM: s.month + Math.round(rrange(s, 12, 36, "lenders")), seizedM: s.month, lost });
  s.news.unshift({
    q: s.month, kind: "warn",
    text: `Your bank failed: ${l.name} held ${usdShort(here)}. `
      + `${usdShort(insured)} insured, available Monday; ${usdShort(exposed)} uninsured, `
      + `unsecured claim on the receiver. Expected recovery ~${(recovery * 100).toFixed(0)}c on the dollar `
      + `(${usdShort(eventual)}) in one to two years; ${usdShort(lost)} lost. `
      + (split.inBills > 0 ? `${usdShort(split.inBills)} in Treasury bills unaffected.` : `Treasury bills (Banks page) are not exposed to bank failure.`),
  });
}

/**
 * THE RECEIVER REPUDIATES THE UNDRAWN COMMITMENT.
 *
 * Deposits are the loud half of a bank failure and the smaller one. The half
 * that ends firms is this: a construction loan is a promise to advance against
 * work in place, and a receiver does not advance. Every job in the failed
 * desk's pipeline stops funding on the same Friday — not because the job went
 * wrong, but because the lender did.
 *
 * The borrower's position afterwards is genuinely brutal and entirely real.
 * The drawn balance stays outstanding and keeps accruing, and the interest
 * reserve inside the dead commitment is as unfundable as everything else, so
 * carry that was capitalising into the loan becomes cash out of the firm's
 * account every month. The contractor is still on site under a contract the
 * developer signed. And the only way out is a replacement facility, which
 * takes a season to paper because a new desk has to re-underwrite a job it did
 * not originate and the receiver has to sign an intercreditor.
 *
 * This is not applied only to the player's own bank — the desk that holds your
 * deposits and the desk that wrote your construction loan are usually not the
 * same desk, and it is the second one that matters here.
 *
 * IT DOES NOT YET REACH THE CITY'S OWN CRANES. Rival and anonymous jobs live
 * in econ.cityJobs, which carries a balance and a rate but no lender, so there
 * is nothing to match a failed name against. Until that is wired, a bank
 * failure stops the player's sites and not the town's, which understates it:
 * the reason a seizure moved a whole market was that every borrower on that
 * desk's book stopped in the same week. See tickRepudiation in dev.ts for what
 * the borrower can do about it.
 */
function repudiateCommitments(s: GameState, l: Lender) {
  let jobs = 0;
  let exposed = 0;
  let mine = 0;
  for (const d of Object.values(s.developments ?? {})) {
    const desk = d.lender ?? CONSTRUCTION_LENDER;
    if (desk !== l.name || d.repudiatedM !== undefined) continue;
    // A job that has already drawn everything it was ever going to draw is not
    // harmed by the promise dying — there was nothing left in it.
    const room = Math.max(0, d.commitment - d.drawn);
    if (room <= 0) continue;
    d.repudiatedM = s.month;
    d.replaceM = s.month + Math.round(rrange(s, 3, 9, "lenders"));
    jobs++;
    exposed += room;
    if (s.holdings[d.bbl]) mine++;
  }
  // AND THE STREET'S CRANES, WHICH ARE THE MAJORITY OF THEM. A rival's job
  // carries a balance and a rate but no commitment — they are modelled more
  // coarsely than the player's — so repudiation for them means one thing: the
  // draws stop and the sponsor funds it out of their own account or the
  // contractor walks off. See fundJobs in rivals.ts.
  let street = 0;
  for (const j of s.cityJobs ?? []) {
    if (!j.firmId || j.orphaned || j.repudiatedM !== undefined) continue;
    if ((j.lender ?? CONSTRUCTION_LENDER) !== l.name) continue;
    j.repudiatedM = s.month;
    j.replaceM = s.month + Math.round(rrange(s, 3, 9, "lenders"));
    street++;
  }
  if (street) {
    s.news.unshift({
      q: s.month, kind: "info",
      text: `${street} market construction site${street > 1 ? "s" : ""} funded by ${l.name} `
        + `lost their loan draws. Expect stalled projects.`,
    });
  }

  if (!jobs) return;
  s.news.unshift({
    q: s.month, kind: mine > 0 ? "warn" : "info",
    text: mine > 0
      ? `Construction funding stopped on your project${mine > 1 ? "s" : ""}. ${l.name} had ${usdShort(exposed)} of undrawn `
        + `commitment across ${jobs} site${jobs > 1 ? "s" : ""} in this town, ${mine} of them your${mine > 1 ? "s" : " s"}. `
        + `The receiver will not fund further draws. Drawn balance stays outstanding; interest now `
        + `paid from your cash, not the reserve. `
        + `Refinance the construction loan within a season.`
      : `${usdShort(exposed)} of undrawn construction commitment died with ${l.name}. `
        + `${jobs} site${jobs > 1 ? "s" : ""} lost funding.`,
  });
}

/**
 * THE ENGINE SAYING "THIS ONE" — re-exported, not reimplemented.
 *
 * There used to be a copy of this here and a byte-identical private copy in
 * swans.ts, each carrying a comment asking for the other to be deleted. The one
 * implementation now sits next to the `Alert` interface in types.ts, which is
 * where both comments said it belonged. This line keeps the existing importers
 * working and is the only thing left of the duplicate.
 */
export { raiseAlert } from "./types";
import { raiseAlert } from "./types";

const usdShort = (n: number) => (n >= 1e6 ? `${money(n)}` : `$${Math.round(n / 1000)}k`);

/**
 * The receiver pays out, eventually. Called once a month from tickLenders.
 *
 * The haircut was booked as `ga` on the Friday and the claim the receiver
 * owes as `bought` (an asset exchanged for cash — see seizeDeposits), so the
 * dividend arriving here is that claim redeemed: `sold`, a balance-sheet
 * movement, not income. Claims from saves made before the claim was booked as
 * an asset have no `seizedM` and still come back as `interest`, which is how
 * they went out, so those books keep closing.
 */
export function tickReceivership(s: GameState) {
  if (!s.receivership?.length) return;
  const due = s.receivership.filter((r) => s.month >= r.payM);
  if (!due.length) return;
  for (const r of due) {
    s.cash += r.amount;
    // the claim redeemed: an asset turned back into cash, not income earned
    // (claims from saves made before the claim was booked as an asset came in
    // as interest, and still do, so those books keep closing)
    logBooks(s, r.seizedM !== undefined ? "sold" : "interest", r.amount);
    s.news.unshift({
      q: s.month, kind: "deal",
      text: `Receivership distribution · ${r.from} · ${usdShort(r.amount)} returned to you.`,
    });
  }
  s.receivership = s.receivership.filter((r) => s.month < r.payM);
}

export function capitalRatio(l: Lender): number {
  return l.book > 0 ? l.capital / l.book : 1;
}

/** In words, for the panel. `econ` lets a conduit say its bond window is shut. */
export function lenderHealth(l: Lender, econ?: { creditIdx?: number; phase?: string }): { word: string; bad: boolean } {
  if (l.failedM !== undefined) {
    const back = Math.max(0, (l.failedM + (l.reopenM ?? 18)));
    return { word: `in receivership — the franchise is being sold, back around month ${back}`, bad: true };
  }
  const cr = capitalRatio(l);
  const target = KIND[l.name]?.capitalRatio ?? 0.1;
  if (l.kind === "conduit" && econ && ((econ as { nat?: { creditNat?: number } }).nat?.creditNat ?? econ.creditIdx ?? 1) < 0.6) return { word: "the bond window is shut — not writing", bad: true };
  if (cr < target * 0.45) return { word: "undercapitalised — not lending to anybody", bad: true };
  if (cr < target * 0.7) return { word: "impaired — rationing hard", bad: true };
  if (l.delinquent > 0.055) return { word: "working out problem loans", bad: true };
  if (cr > target * 1.25 && l.delinquent < 0.02) return { word: "flush and looking for paper", bad: false };
  return { word: "open for business", bad: false };
}

/**
 * WHAT THIS DESK WILL DO FOR YOU TODAY, as a multiplier on the advance rate.
 *
 * This is the whole payoff of giving them books. A lender whose capital is
 * intact lends at its stated terms; one that has just eaten losses cuts the
 * advance rate for everybody, and one that is genuinely broken quotes nothing
 * at all. It is not a hidden index — you can read exactly this on Research a
 * quarter before it bites.
 */
/**
 * STAYING POWER, IN ONE WORD — will this desk still be there in a crunch, and
 * still be funding your job when it is half built? Read off the same numbers
 * as lenderHealth (capital against the desk's own target, the share of its
 * book not paying, whether it is quoting at all), collapsed to four words a
 * borrower can choose by. The point is the trade it exposes: the cheapest
 * construction money in a boom often comes from the desk with the least
 * behind it.
 */
export type StayingPower = "solid" | "stretched" | "at risk" | "closed";
export function stayingPower(s: GameState, l: Lender): { word: StayingPower; why: string } {
  if (l.failedM !== undefined) return { word: "closed", why: "In receivership." };
  if (l.appetite < 0.12) return { word: "closed", why: "Not quoting — its capital will not carry new loans." };
  if (l.kind === "conduit" && (s.econ.nat?.creditNat ?? s.econ.creditIdx ?? 1) < 0.6) return { word: "closed", why: "The bond market it sells into is shut." };
  const mult = capitalRatio(l) / Math.max(0.01, KIND[l.name]?.capitalRatio ?? 0.1);
  const adc = KIND[l.name]?.adc ?? 0;
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const base = `Capital at ${mult.toFixed(2)}x its own target; ${pct(l.delinquent)} of its book not paying.`;
  if (mult < 0.7 || l.delinquent > 0.10) return { word: "at risk", why: base + " Examiners close a bank near 0.22x." };
  if (mult < 0.95 || l.delinquent > 0.04 || adc >= 0.3) {
    return { word: "stretched", why: base + (adc >= 0.3 ? ` ${Math.round(adc * 100)}% of its book is construction and land — the first loans to go bad when land prices fall.` : "") };
  }
  return { word: "solid", why: base };
}

export function lenderAppetite(s: GameState, name: string): number {
  const l = lenderByName(s, name);
  if (!l) return 1;
  if (l.failedM !== undefined) return 0;
  return l.appetite;
}

/**
 * One month of being a bank.
 *
 * Interest comes in on the performing book. Borrowers go bad at a rate set by
 * the credit cycle and by how empty the city is — this is a property lender,
 * and its losses are property losses. What goes bad gets charged off against
 * capital over the following year. Capital decides appetite; appetite decides
 * what anybody in this city can borrow, which is what makes a crunch a real
 * event with a cause instead of a slider.
 */

// ---- THE DEPOSIT MARKET (2026-10-14) ---------------------------------------
//
// A bank's funding was a formula: deposits at the index less 2.2 points, the
// same for every bank in town, and no depositor ever moved. So nobody competed
// for money, a bank short of funding paid what a flush one did, and a run was
// a surcharge rather than money leaving. The deposits are now a market.
//
// THE TOWN'S DEPOSITS. Loans create deposits — the money a bank lends lands in
// somebody's account — so the system's deposit base follows the banks' own
// lending (a core-funded share of each book, at a ~85% loan-to-deposit ratio,
// the FDIC aggregate in 2005-07). It DRAINS when the banks' posted rates lag
// the money-market rate by more than usual: the "deposits channel"
// (Drechsler, Savov & Schnabl, QJE 2017 — core deposits shrink a few per cent
// for each point the deposit spread widens; 1980-81, 1994, 2022-23 when money
// funds took in a trillion dollars).
//
// WHO HOLDS THEM. Each bank posts a rate. Depositors drift toward the better
// rate, slowly — deposit relationships are sticky, which is the franchise
// value of a bank (a share moves ~3% of the way to where rates point each
// month) — and AWAY from a bank that looks unsafe, fast, in proportion to how
// much of its money is over the insurance limit: SVB's uninsured deposits
// left at a quarter of the bank in a day; a community bank whose money is
// three-quarters insured barely noticed 2008. What leaves a weak bank lands
// at the strong ones (the flight to quality of March 2023).
//
// WHAT A BANK POSTS. Its rate sits under the policy rate by a spread that
// widens as rates rise (a deposit beta of 0.6: DSS 2017), plus what it
// needs: a bank leaning on borrowed money beyond its usual mix pays up for
// deposits; a bank sitting on idle cash cuts. Rates go up slowly and down
// fast (Neumark & Sharpe, QJE 1992). A bank under its capital target may not
// pay more than 75bp over the market — the brokered-deposit rate cap on
// banks that are not well capitalised (FDIA §29; 12 CFR 337.6).
//
// WHAT FUNDS THE GAP. Whatever the book needs that deposits do not supply is
// borrowed — FHLB advances, brokered CDs, repo — at the short rate plus a
// spread, and it is the borrowed money that a panic reprices. Cash and
// securities, ~12% of deposits, earn the bill rate. A bank's cost of funds is
// therefore what its own deposits, its own borrowing and its own liquidity
// cost it — and differs bank to bank.
const LDR = 0.85;              // loan-to-deposit, core-funded share
const LIQ_TARGET = 0.12;       // cash and securities, share of deposits
const WHOLESALE_SPREAD = 0.2;  // FHLB/brokered over the short rate
/**
 * WHAT BORROWED MONEY COSTS A BANK OVER THE SHORT RATE, TODAY. In an ordinary
 * year FHLB advances and brokered CDs run ~0.2 over; when the national credit
 * market seizes (econ.nat.creditNat, the bond market this town cannot move)
 * the term money market reprices with it — three-month LIBOR over OIS ran
 * ~0.1 before 2007, ~1 point through 2008 and 3.6 at its peak (Sengupta &
 * Tam 2008; Fed H.15). 1.5 points per unit of national window lost puts the
 * 0.4 floor (2008Q4) at +0.9: a cycle average, not the one-week peak.
 */
function wholesaleSpread(e: { nat?: { creditNat?: number } }): number {
  return WHOLESALE_SPREAD + 1.5 * Math.max(0, 1 - (e.nat?.creditNat ?? 1));
}
const RATE_PULL = 0.5;         // share preference per point of rate gap (log)
const STICKY = 0.03;           // monthly share adjustment toward where rates point
// A deposit beta of 0.6: banks pass on about six tenths of a policy move to
// depositors (DSS 2017 measure ~0.5-0.6 across cycles; the average cost of
// interest-bearing deposits was ~3.3% with fed funds at 5.25% in 2007, and
// ~0.3% at the zero bound in 2013).
function postedBase(policy: number): number {
  return Math.max(0.05, 0.6 * policy - 0.15);
}
function fundable(l: Lender): number { return Math.max(0, l.book - Math.max(0, l.capital)); }
/** Deposits a bank's book would carry at its usual funding mix. */
function coreNeed(l: Lender): number {
  const k = KIND[l.name] ?? { wholesale: 0.5 };
  return fundable(l) * (1 - k.wholesale) / LDR;
}
/** The deposit-weighted rate the town's banks are posting — what a depositor shops against. */
export function marketDepositRate(s: GameState): number | undefined {
  const b = (s.lenders ?? []).filter((l) => l.kind === "bank" && l.failedM === undefined && l.dep?.rate !== undefined);
  const T = b.reduce((a, l) => a + (l.dep?.total ?? 0), 0);
  return T > 0 ? b.reduce((a, l) => a + (l.dep!.total * l.dep!.rate!), 0) / T : undefined;
}
function tickDeposits(s: GameState, panic: number) {
  const e = s.econ;
  const policy = e.nat?.policy ?? Math.max(0.05, shortIndexOf(e) - 0.15);
  const banks = (s.lenders ?? []).filter((l) => l.kind === "bank" && l.failedM === undefined);
  if (!banks.length) return;
  for (const l of banks) {
    if (l.dep?.rate !== undefined) continue;
    const k = KIND[l.name] ?? { uninsured: 0.35 };
    const D = coreNeed(l);
    l.dep = { total: Math.round(D), uninsuredShare: k.uninsured ?? 0.35, rate: +postedBase(policy).toFixed(3) };
  }
  const T = banks.reduce((a, l) => a + l.dep!.total, 0);
  const rbar = T > 0 ? banks.reduce((a, l) => a + l.dep!.total * l.dep!.rate!, 0) / T : postedBase(policy);
  // the pool: follows lending, drains when bank rates lag the money funds by more than usual
  const usualGap = policy - postedBase(policy);
  const drain = Math.exp(-0.04 * Math.max(0, (policy - rbar) - usualGap));
  const need = banks.reduce((a, l) => a + coreNeed(l), 0);
  const Tnext = T + (need * drain - T) / 12;
  // the shares
  const safety = new Map<Lender, number>();
  let wsum = 0, nsum = 0;
  for (const l of banks) nsum += coreNeed(l);
  const want = new Map<Lender, number>();
  for (const l of banks) {
    const k = KIND[l.name] ?? { capitalRatio: 0.1 };
    const weak = Math.max(0, Math.min(1, 1 - capitalRatio(l) / Math.max(0.01, k.capitalRatio)));
    const fear = 1.5 * weak + (panic > 0 ? panic * (0.35 + weak) * 0.5 : 0);
    const sf = Math.max(0.15, 1 - l.dep!.uninsuredShare * fear);
    safety.set(l, sf);
    const w = (nsum > 0 ? coreNeed(l) / nsum : 1 / banks.length) * Math.exp(RATE_PULL * (l.dep!.rate! - rbar)) * sf;
    want.set(l, w); wsum += w;
  }
  const share = new Map<Lender, number>();
  let ssum = 0;
  for (const l of banks) {
    const cur = T > 0 ? l.dep!.total / T : 1 / banks.length;
    const tgt = wsum > 0 ? want.get(l)! / wsum : cur;
    // a bank that looks unsafe loses its uninsured money fast; a rate gap moves money slowly
    const speed = tgt < cur ? STICKY + 0.25 * (1 - safety.get(l)!) : STICKY;
    const sh = Math.max(0, cur + speed * (tgt - cur));
    share.set(l, sh); ssum += sh;
  }
  for (const l of banks) {
    const d = l.dep!;
    const D = Math.round(Tnext * (ssum > 0 ? share.get(l)! / ssum : 0));
    d.hist = [...(d.hist ?? []), D].slice(-13);
    d.flowYr = d.hist.length >= 13 && d.hist[0] > 0 ? +(D / d.hist[0] - 1).toFixed(4) : d.flowYr;
    d.total = D;
    const F = fundable(l);
    d.wholesale = Math.round(Math.max(0, F + LIQ_TARGET * D - D));
    d.liquid = Math.round(D + d.wholesale - F);
    // next month's posted rate
    const k = KIND[l.name] ?? { wholesale: 0.5, capitalRatio: 0.1 };
    const lean = F > 0 ? d.wholesale / F - k.wholesale : 0;
    const idle = D > 0 ? Math.max(0, d.liquid / D - 0.2) : 0;
    let adj = Math.max(-0.5, Math.min(1.25, 1.5 * lean - 2 * idle));
    if (capitalRatio(l) < k.capitalRatio * 0.8) adj = Math.min(adj, (rbar - postedBase(policy)) + 0.75);
    const tgt = Math.max(0.05, postedBase(policy) + adj);
    const r = d.rate!;
    d.rate = +(r + (tgt > r ? 0.15 : 0.3) * (tgt - r)).toFixed(3);
  }
}

/** A bank's all-in cost of funds this month, % of its book a year, and the share of the book borrowed (what a panic reprices). */
function bankFunding(s: GameState, l: Lender): { cost: number; borrowed: number } | undefined {
  const d = l.dep;
  if (l.kind !== "bank" || !d || d.rate === undefined || !(l.book > 0)) return undefined;
  const e = s.econ;
  const short = shortIndexOf(e);
  // The same bill a firm's swept cash holds (types.ts billYield), without the money fund's fee: a bank holds its bills directly.
  const bills = billYield(e.nat?.policy ?? short);
  const W = d.wholesale ?? 0, L = d.liquid ?? 0;
  const annual = d.total * d.rate + W * (short + wholesaleSpread(e)) - L * bills;
  return { cost: annual / l.book, borrowed: W / l.book };
}

export function tickLenders(s: GameState) {
  // CLOSED IS WHAT LENDERS DO, NOT WHAT THEY HAVE LOST (2026-10-13). This
  // fired when half the town's book sat at desks too impaired to quote, and
  // across 75-year runs it never fired — because 2008-09 was not that. Most
  // banks still had capital; what closed was the market. CMBS issuance went
  // to nearly nothing, and loan officers tightened as hard as the Fed's
  // survey has ever recorded (SLOOS net tightening on CRE ~80%, 2008Q4).
  // So closed is the securitisation window shut AND bank standards on their
  // "shut" reading (`underwritingStandards`, the same index the desks
  // underwrite on); it reopens when the window does. Measured: 4-9 episodes
  // per 75 years, against 1990-91, 2001, 2008-09 and 2020 in the survey's
  // thirty-odd years.
  {
    const e = s.econ;
    const conduit = PRODUCTS.find((p) => p.window);
    const windowShut = conduit ? !windowOpen(s, conduit) : false;
    // In at "shut" standards with the window closed; out when either the
    // window reopens or standards are back to ordinary (standardsWord).
    const st = underwritingStandards(s);
    const shut = e.debtShut ? windowShut && st <= -0.15 : windowShut && st <= -0.5;
    if (shut && !e.debtShut) s.news.unshift({ q: s.month, kind: "warn", text: "Debt markets closed: CMBS buyers gone, banks lending only to existing relationships, term sheets pulled." });
    if (!shut && e.debtShut) s.news.unshift({ q: s.month, kind: "event", text: "Lenders quoting again, selectively and at higher spreads." });
    e.debtShut = shut;
  }

  // The receiver pays out on its own clock, whatever the banks are doing.
  tickReceivership(s);
  // A save from before banks were sized to the city, or a state built without
  // parcels: the econ already knows the stock, so use it.
  if (!s.lenders?.length) {
    s.lenders = initLenders(s.econ?.stock, s.econ?.priceLevel ?? 1);
  }
  const desks = recountYours(s);
  // THE TAPE OF NEW LENDING — who wrote last month's term paper, by dollars,
  // twelve months deep. The competitive half of the price reads it (below).
  {
    const by: Record<string, number> = {};
    for (const [k, t] of Object.entries(desks)) if (t.orig > 0) by[k] = Math.round(t.orig);
    const row: NonNullable<GameState["loanTape"]>[number] = { m: s.month - 1, by };
    // ...and how contested last month's loans were (rivalDebt.ts noteCompetition)
    if (s.loanCompete) { row.cmp = s.loanCompete; delete s.loanCompete; }
    s.loanTape = [...(s.loanTape ?? []), row].slice(-12);
  }
  const e = s.econ;

  // --- CONTAGION: WHAT ONE FRIDAY COSTS EVERYBODY ELSE ----------------------
  //
  // A seizure was a private event between a desk and its regulator. It is not.
  // The morning after a regional property lender is closed, every OTHER
  // regional property lender in the same market discovers that its brokered
  // CDs, its repo and its bond investors have repriced it — not because rates
  // moved, but because the counterparty risk they had been ignoring was just
  // demonstrated on the front page. Comparable institutions paid roughly 50 to
  // 150 basis points more for hot money after a failure nearby, and the ones
  // that looked most like the deceased paid several hundred.
  //
  // Modelled through the two things that already exist and are already
  // justified, rather than as a penalty:
  //
  //   `wholesale` — how much of this desk is hot money at all. First Harbor
  //   funds itself with sleeping deposits and barely notices; the conduit IS
  //   the bond market and closes with it. That distribution is not invented
  //   here, it is the same table that makes a rate shock asymmetric.
  //
  //   capital against target — the market does not reprice everyone equally,
  //   it reprices whoever resembles the failure. A fat desk pays a token; a
  //   desk sitting on its own target pays real money.
  //
  // And it is a LIVE SURCHARGE, not a level fed through fundCost's slow
  // adjustment. Funding reprices up fast and down slowly because depositors
  // are like that; a panic reprices in a week, which is the entire difference
  // between a panic and a trend. It decays with distance from the failure and
  // holds a floor while the receiver is still selling the book, because a
  // receiver liquidating into your market is itself a live signal.
  //
  // The loop this closes: the surcharge lands on net interest margin, nimFac
  // cuts appetite the SAME month, and it eats capital every month it lasts —
  // so a failure genuinely can take the next desk with it, without anything
  // in the model being told to arrange that.
  const PANIC_PEAK = 1.5;      // pp on hot money at the moment of a seizure
  const PANIC_HALFLIFE = 9;    // months; spreads normalised inside a year or two
  const down = s.lenders.filter((l) => l.failedM !== undefined);
  let panic = 0;
  if (down.length) {
    const newest = Math.max(...down.map((l) => l.failedM ?? 0));
    const since = Math.max(0, s.month - newest);
    // A second name going down in the same crisis is worse than the first.
    panic = Math.max(0.25, Math.exp(-since / PANIC_HALFLIFE)) * Math.min(1.6, 0.75 + 0.45 * down.length);
  }
  // ...and a panic from outside the town (blackswans.ts) reprices every
  // desk's hot money the same way a failure next door does.
  panic = Math.max(panic, e.panic?.force ?? 0);
  tickDeposits(s, panic);

  for (const l of s.lenders) {
    // --- RESOLUTION ---------------------------------------------------------
    // A failed bank is not a hole in the market forever. A receiver sells the
    // franchise — the branches, the deposits and the name — and inside a year
    // or two somebody is lending out of the same building under new ownership,
    // recapitalised, smaller, and far more careful than the firm that died.
    // Without this the city loses a desk permanently every crisis and by year
    // forty there is nobody left to borrow from, which is not a hard game, it
    // is a broken one.
    // What the named borrowers owe this desk, counted every month whether it
    // is lending or in receivership — the statement is true either way.
    l.namedBook = Math.round(desks[l.name]?.named ?? 0);
    l.namedDefault = Math.round(desks[l.name]?.defaulted ?? 0);
    if (l.failedM !== undefined && l.namedOnly) l.book = l.namedBook;
    if (l.failedM !== undefined) {
      if (s.month - l.failedM >= (l.reopenM ?? 18)) {
        const k = KIND[l.name] ?? { capitalRatio: 0.1 };
        // The receiver sells the franchise: the named loans that were on it
        // are still the named loans (still paying, or still not), and the
        // acquirer recapitalises it above its target.
        if (l.dep) l.dep.total = Math.round(l.dep.total * 0.55);  // the franchise's deposits, smaller
        l.book = desks[l.name]?.named ?? 0;
        {
          const recap = Math.round(Math.max(l.book * k.capitalRatio, capitalFloor(l.name, l.kind, e.priceLevel ?? 1)) * 1.15);   // a resolved bank opens overcapitalised
          mleg(s, `bank:${l.name}`, "capital", recap - l.capital, "recap", "x:newOwners");
          l.capital = recap;
        }
        l.delinquent = (desks[l.name]?.defaulted ?? 0) / Math.max(1, l.book);
        l.appetite = 0.75;
        l.chargeOffsYr = 0; l.netIncomeYr = 0;
        const rec = [...(s.bankFails ?? [])].reverse().find((b) => b.lender === l.name && b.reopenedM === undefined);
        if (rec) rec.reopenedM = s.month;
        delete l.failedM; delete l.reopenM;
        l.lossM = {};
        s.news.unshift({
          q: s.month, kind: "info",
          text: `${l.name} is lending again after recapitalization by new owners. `
            + `Bad loans stayed with the receiver; smaller book, tighter standards.`,
        });
      }
      // The receiver's losses are the receiver's: nothing carries into the
      // reopened desk's first statement.
      l.lossM = {};
      continue;
    }
    const k = KIND[l.name] ?? { capitalRatio: 0.1, brittle: 1, wholesale: 0.5, adc: 0.08 };
    // --- THE BOOK IS THE LOANS ----------------------------------------------
    // Every loan on the record (loanbook.ts): yours, the firms', the private
    // owners' (streetLoans.ts), the cranes. There is no anonymous book any
    // more: a desk's size is what its borrowers owe it.
    const named = desks[l.name] ?? { named: 0, defaulted: 0, watch: 0, yours: 0, byClass: {}, byCls: {}, couponYr: 0, rated: 0, orig: 0 };
    if (!l.namedOnly && s.streetLoans) {
      // ONCE, on the first tick with the private mortgages on the record: the
      // opening books (initLenders) were sized off a market-wide loan-to-value,
      // and the deeds, counted, come to less (ownership.ts says so in as many
      // words). The desk keeps its capital RATIO, not its capital pile — on a
      // new game that is its own target; on an old save the ratio it had.
      const before = l.book;
      const after = named.named;
      const floor = capitalFloor(l.name, l.kind, e.priceLevel ?? 1);
      if (before > 0) {
        const resized = Math.round(Math.max(floor, l.capital * after / before));
        mleg(s, `bank:${l.name}`, "capital", resized - l.capital, "openingResize", "x:opening");
        l.capital = resized;
      }
      // ...and the deposits that funded the old book shrink with it: loans
      // make deposits, and a bank does not sit on a book's worth of money it
      // has no loans for.
      if (l.dep && before > 0) {
        const f = Math.max(after, 1) / before;
        l.dep.total = Math.round(l.dep.total * f);
        if (l.dep.wholesale !== undefined) l.dep.wholesale = Math.round(l.dep.wholesale * f);
        if (l.dep.liquid !== undefined) l.dep.liquid = Math.round(l.dep.liquid * f);
        if (l.dep.hist) l.dep.hist = l.dep.hist.map((x) => Math.round(x * f));
      }
      delete l.anonBook; delete l.anonDelinq;
      l.namedOnly = true;
    }
    l.book = Math.round(named.named);
    const spread = BOOK_SPREAD[l.kind] ?? 1.9;

    // --- the book earns WHAT ITS BORROWERS PAY -------------------------------
    // Each loan's own coupon, on the loans that are paying: a desk that won
    // its book by sharpening its price earns the sharper price, and one whose
    // borrowers have stopped paying earns nothing on them. Paper that carries
    // no coupon of its own on the record (the firms' lines, the merchants'
    // construction loans) earns the kind's book spread over today's index.
    const performing = Math.max(0, l.book - named.defaulted);
    const unrated = Math.max(0, performing - named.rated);
    const interestYr = named.couponYr + unrated * (e.indexRate + spread) / 100;
    l.bookYield = +(performing > 0 ? (interestYr / performing) * 100 : (l.bookYield ?? e.indexRate + spread)).toFixed(4);
    const interest = interestYr / 12;
    // --- and the funding reprices at the speed of its source -----------------
    // Core deposits sleep. Wholesale money — brokered CDs, repo, the bond
    // market — reprices the week the index moves, and when the index has run
    // up more than a point inside a year, even depositors wake up and chase
    // it. `hot` is that overflow; `wholesale` is how much of this desk is
    // exposed to it. Funding reprices UP fast and DOWN slowly, because that
    // asymmetry is what depositors are like.
    const baseFund = l.kind === "bank" ? Math.max(0, e.indexRate - 2.2)
      : l.kind === "life" ? Math.max(0, e.indexRate - 0.3)
      : l.kind === "conduit" ? e.indexRate + 0.3
      : shortIndexOf(e) + 1.1;
    const then = e.history[e.history.length - 13]?.indexRate ?? e.indexRate;
    const hot = Math.max(0, e.indexRate - then - 0.6);
    // A CONDUIT DOES NOT CARRY A RATE BET. It writes a loan, warehouses it for
    // a few weeks and sells it into a trust priced off the same index, so its
    // margin is the gain on sale — fixed at the kind's normal margin, whatever
    // the index does — for as long as the bond window is open (the same test
    // `windowOpen` puts to the desk). When the window shuts the warehouse is
    // stuck on repo and the old funding law is exactly right.
    const natWin = e.nat?.creditNat ?? e.creditIdx ?? 1;
    const conduitOpen = l.kind === "conduit" && natWin >= 0.6;   // = windowOpen (debt.ts): the national bond market
    const fundTarget = conduitOpen ? (l.bookYield ?? e.indexRate + spread) - (NORMAL_NIM.conduit ?? 1.6) : baseFund + hot * k.wholesale;
    if (l.fundCost === undefined) l.fundCost = baseFund;
    // AN INSURER'S MONEY IS AS LONG AS ITS LOANS: the general account
    // reprices at the speed its book does, both ways. The book used to be
    // modelled as repricing 2.5% a month; it now earns the coupons actually
    // written, and a life company's mortgages are 10-15 year fixed paper, so
    // its liabilities run at the duration it matches them to — ~10 years
    // (ACLI: general-account liability durations 8-12 years), 0.8% a month.
    // At 2.5% a month a twenty-point rate spike made Pelican's annuities
    // cost more than its fixed mortgages earned and the examiners closed a
    // life company with no credit losses at all (seed 73303, year 8).
    const bf = bankFunding(s, l);
    l.fundCost = bf ? +bf.cost.toFixed(4)
      : conduitOpen ? +fundTarget.toFixed(4)
      : l.kind === "life" ? +(l.fundCost + 0.008 * (fundTarget - l.fundCost)).toFixed(4)
      : +(l.fundCost + (fundTarget > l.fundCost ? 0.22 : 0.07) * (fundTarget - l.fundCost)).toFixed(4);
    // The panic surcharge, priced off how much this desk resembles the one in
    // receivership. A desk at its capital target pays the base share; one at
    // half its target pays nearly three times that.
    const weak = Math.max(0, Math.min(1.5, 1 - capitalRatio(l) / Math.max(0.01, k.capitalRatio)));
    // A bank's panic lands on what it actually borrows this month; the others on their structural mix.
    l.panicBps = panic > 0 ? +(PANIC_PEAK * panic * (bf ? bf.borrowed : k.wholesale) * (0.35 + weak)).toFixed(3) : 0;
    const allIn = Math.max(0, l.fundCost + (l.panicBps ?? 0));
    const funding = (l.book * allIn) / 100 / 12;

    // --- and it goes bad: COUNTED -------------------------------------------
    // A loan the engine runs is either being paid or it is not, and the
    // desk's delinquency line is what its own borrowers are actually doing:
    // your arrears, a firm's missed payment, a private owner whose buildings
    // stopped carrying their mortgage, a frame whose sponsor died. Losses are
    // booked when they happen — the deed in lieu, the auction, the short
    // sale, the desk's own foreclosure — at the size the collateral fetched,
    // against the borrower by name (chargeLenderLoss).
    l.delinquent = Math.min(1, named.defaulted / Math.max(1, l.book));
    l.typeBook = named.byCls;
    // This month's charge-offs, as booked against capital by chargeLenderLoss
    // the moment each loan was resolved: through the income statement now,
    // with the tax they save (a loss is deductible; carried back, so a loss
    // month books a tax asset).
    const losses = Object.values(l.lossM ?? {}).reduce((a, v) => a + (v ?? 0), 0);
    trackLosses(l, named);
    // THE RUNNING COST IS THE LENDING PLUS THE BRANCHES THAT GATHER ITS
    // DEPOSITS (2026-11-12). OPEX_PCT is a community bank's whole net running
    // cost, most of it the branch network that buys cheap deposits; the
    // lending operation itself is LENDING_OPEX_PCT. A desk funded in the
    // money markets has no branches to pay for: the money-centre bank, 80%
    // wholesale, was charged the hometown bank's 2.0% on a $22M local book,
    // bled every month and failed in its first recession. So the branch part
    // scales with the share of the book its deposits fund.
    const fundAll = fundable(l);
    const coreSh = l.kind === "bank" && fundAll > 0 ? Math.max(0, Math.min(1, (fundAll - (l.dep?.wholesale ?? 0)) / fundAll)) : 1;
    const opexPct = l.kind === "bank"
      ? (LENDING_OPEX_PCT.bank ?? 0) + ((OPEX_PCT.bank ?? 0) - (LENDING_OPEX_PCT.bank ?? 0)) * coreSh
      : (OPEX_PCT[l.kind] ?? 0);
    const opex = (l.book * opexPct) / 100 / 12;
    const pre = interest - funding - losses - opex;
    const net = Math.round(pre * (1 - (TAX_RATE[l.kind] ?? 0)));
    {
      const y = (l.incYr ??= { interest: 0, funding: 0, losses: 0, opex: 0, tax: 0 });
      y.interest += Math.round(interest); y.funding += Math.round(funding);
      y.losses += Math.round(losses); y.opex += Math.round(opex);
      y.tax += Math.round(pre - net);
    }
    l.netIncomeYr += net;
    // the losses already left capital when they were booked
    {
      const cap1 = Math.round(l.capital + net + losses);
      const bk = `bank:${l.name}`;
      // what the month's statement moved capital by, line by line (the losses
      // already left capital when chargeLenderLoss booked them: net carries
      // them again, and adding them back nets them out). Each leg is the
      // statement's own line, not a residual, so a write the statement does
      // not explain still shows up in the audit.
      //
      // FUNDING IS A FLOW ACROSS THE CITY LINE, AND THE DESK HAS NO CASH
      // ACCOUNT (decided 2026-11-30, BANKING.md "Why a bank has no cash
      // account"). Every question the game asks of a desk reads its capital
      // (room, name limits, failure) or the price of its money (bankFunding:
      // deposits at the posted rate, the rest wholesale, a run repricing it);
      // the liquidity it holds is in that price (LIQ_TARGET, earning the bill
      // rate), so a reserve balance would be a number nothing reads. Its
      // depositors and wholesale lenders are a national market, not the
      // city's agents: deposits ran $88-190M against $148-393M of tracked
      // agents' cash (test/money-audit.mjs, default map, seeds 11 and 22),
      // most of it in bills through money funds paid by "x:treasury". And a
      // loan's principal moves the book, not capital, which is what this
      // ledger reconciles. So the coupon the desk pays its funders leaves
      // the city here, by name.
      mleg(s, bk, "capital", -funding, "funding", "x:funding");
      mleg(s, bk, "capital", -opex, "opex", "x:opex");
      mleg(s, bk, "capital", -(pre - net), "tax", "x:tax");
      mleg(s, bk, "capital", interest, "interest", "x:borrowers");
      l.capital = cap1;
    }

    // --- CAPITAL IS MANAGED, NOT HOARDED -------------------------------------
    // Measured before this existed: retained earnings compounded untouched for
    // a century, the three deposit-funded desks ended every 600-month run at
    // 60-72% capital against 9.5-18% targets, and their appetite sat pinned at
    // the 1.15 cap for an average of 1.15 over 2,400 lender-months — the
    // credit cycle only ever happened to the conduit. A bank above its buffer
    // pays the excess out, which is what keeps a loss in year forty as
    // dangerous as one in year four.
    const target = k.capitalRatio;
    // THE CONDUIT BUSINESS IS RECAPITALISED BY THE BOND MARKET (2026-10-14). A
    // conduit is never seized, so a desk whose thin first-loss capital had
    // been eaten sat at zero appetite for decades while the bond window was
    // open — measured, 48% of all months over fifty years, and with it the one
    // desk with no hold size. That is not the business: after 2009 new sponsors
    // and recapitalised shelves were issuing again inside two years (CMBS 2.0,
    // 2010-12). While the national window is open, the desk is brought back
    // toward its target over about a year. Measured over fifty years: the
    // conduit unable to quote fell from 54% of months to 10%, nearly all of
    // them the national window itself shut (9%).
    if (l.kind === "conduit" && conduitOpen && l.capital < l.book * target) {
      const cap1 = Math.round(l.capital + (l.book * target - Math.max(l.capital, 0)) / 12 + Math.max(0, -l.capital) / 12);
      mleg(s, `bank:${l.name}`, "capital", cap1 - l.capital, "recap", "x:bondMarket");
      l.capital = cap1;
    }
    // THE PARENT FUNDS THE LOANS ITS LINE CAN WIN (parentOf). Each loan a
    // national desk would have written at its own ask — which is its cost
    // plus the hurdle on its capital, so the loan clears the parent's hurdle —
    // and lost only for want of room is a call on the parent, answered the
    // next month with the capital that carries it at the desk's target ratio.
    // The conduit's parent is the bond market, so it answers only while the
    // national window is open. What the line does not use goes back through
    // the dividend below (to the same parent), so capital follows the loans
    // and there is no standing allocation to choose.
    //
    // ...AND IT STANDS BEHIND THE LINE'S LOSSES. A charge-off bigger than the
    // town slice's capital is the national balance sheet's loss, not the
    // end of the line: the parent brings the slice back to its target ratio
    // on its book. The money-centre bank and the debt fund's partners do it
    // while the national credit window is open (in a national crunch the
    // parent is short too, and the slice is closed by its own capital as
    // before); an insurer's general account and the agency's guarantee
    // always do. The conduit keeps its own recapitalisation above (the bond
    // market's, a year to refill) and answers calls only.
    // WHAT THE DESK EARNS ON ITS CAPITAL, against what its parent asks of it
    // (read again below for the appetite): the margin on its book less its
    // running cost and its own expected loss, after tax, over the capital it
    // holds against the book, beside the parent's cost of equity (CAPM). The
    // two are equal exactly where the margin meets the desk's break-even, so
    // a parent's capital follows a desk whose loans pay for it.
    const nim0 = (l.bookYield ?? e.indexRate + spread) - Math.max(0, (l.fundCost ?? 0) + (l.panicBps ?? 0));
    const coe0 = ((e.indexRate ?? 5) + (EQUITY_BETA[l.kind] ?? 0.5) * EQUITY_PREMIUM_PTS) / 100;
    const eqCharge0 = l.kind === "fund" ? 0 : 100 * coe0 * k.capitalRatio / Math.max(0.5, 1 - (TAX_RATE[l.kind] ?? 0));
    const earns = nim0 >= (OPEX_PCT[l.kind] ?? 0) + expectedLoss(l, "income") + eqCharge0;
    let funded = false;
    const par = parentOf(l.name);
    const parentOpen = par !== undefined && (l.kind === "conduit" ? conduitOpen : l.kind === "life" ? true : natWin >= 0.6);
    // A PARENT REFILLS A DESK THAT PAYS FOR ITS CAPITAL (LENDER_APPRAISAL_PLAN.md
    // step 6, 2026-12-12). It topped every line up to target whatever the line
    // earned, so a desk's capital never fell and its appetite never had cause
    // to: banks, life companies and conduits sat on the appetite cap 91-94% of
    // desk-months over fifty years, and parents put in $0.01-0.3M a year
    // against $1.5-4.3M of dividends (PLAYTEST_ECONOMY.md section 3). A group
    // allocates capital to the lines whose return beats its cost of equity
    // (internal capital allocation on risk-adjusted return: Basel Committee,
    // "Range of practices and issues in economic capital frameworks", 2009,
    // sec. 4) [S]: a line whose margin no longer covers its break-even keeps
    // the capital it has, and its own earnings or a better market refill it.
    const under = par && l.kind !== "conduit" && l.capital < target * Math.max(0, l.book) && earns;
    if (parentOpen && ((l.parentCall ?? 0) > 0 || under)) {
      const want = Math.ceil(target * (Math.max(0, l.book) + (l.parentCall ?? 0)) - l.capital);
      if (want > 0) {
        mleg(s, `bank:${l.name}`, "capital", want, "parent", par);
        l.capital += want;
        l.parentYr = (l.parentYr ?? 0) + want;
        funded = true;
      }
    }
    l.parentCall = 0;
    // (A local bank with almost nothing on its book keeps its share of a
    // bank's minimum capital, capitalFloor, rather than paying itself down to
    // nothing and being closed for having no capital.)
    const buffer = Math.max(l.book * target, capitalFloor(l.name, l.kind, e.priceLevel ?? 1)) * 1.15;
    // (not in the month the parent sent capital for a loan not yet written)
    if (l.capital > buffer && !funded) {
      const div = Math.round((l.capital - buffer) * 0.08);
      l.capital -= div;
      mleg(s, `bank:${l.name}`, "capital", -div, "dividend", "x:owners");
      l.divYr = (l.divYr ?? 0) + div;
    }
    const cr = capitalRatio(l);
    // --- appetite ------------------------------------------------------------
    // Above target they lend freely; below it they ration; well below it they
    // stop. A conduit's "appetite" is really whether the bond market is open,
    // which is why it swings furthest.
    const raw = cr / Math.max(0.01, target);
    // A DESK RATIONS ON ITS MARGIN AS WELL AS ITS CAPITAL. Capital is the
    // slow variable — losses take years to eat it — but the margin can be
    // gone in eighteen months of hiking, and a bank earning 1.5 points over
    // funding that used to earn 4 does not write new loans at old advance
    // rates while it waits to find out which. At the normal ~4-point margin
    // this factor is 1 and nothing changes; it only exists for the squeeze.
    // ALL-IN, panic included — otherwise the surcharge eats capital for a year
    // and the desk goes on quoting as if its funding were free. The margin is
    // what it actually costs to hold the book this month, and that is the
    // number a credit committee rations on.
    const nim = nim0;
    // ...AND RATIONS AGAINST ITS OWN NORMAL MARGIN, not a bank's. The curve
    // is the bank's original one expressed as a share of the kind's ordinary
    // margin (a bank's 4.1 points: index + 1.9 on the book against deposits
    // at index − 2.2), so a bank is numerically unchanged, and a conduit
    // earning its whole 1.6-point gain-on-sale margin is at 1, not at half.
    // AGAINST WHAT THE BOOK MUST EARN, NOT A NORMAL MARGIN (2026-11-10). The
    // margin at which this desk's book just pays its running cost, its own
    // expected loss (expectedLoss, its experience weighted with the
    // industry's) and the cost of the equity it holds against each loan
    // (its capital target × CAPM, grossed up for tax) — the break-even a
    // credit committee prices to. A debt fund's equity hurdle is already in
    // its funding (above), so it carries no second charge. The desk lends
    // freely while it earns that, and rations in proportion as the margin
    // falls short of it [shape stated: proportional, floored at a quarter,
    // the old curve's floor]. It was the margin over a "normal" margin for
    // the kind (NORMAL_NIM: bank 3.77, life 1.7 …) through a fitted line.
    const eqCharge = eqCharge0;
    const breakEven = (OPEX_PCT[l.kind] ?? 0) + expectedLoss(l, "income") + eqCharge;
    const nimFac = Math.max(0.25, Math.min(1, nim / Math.max(0.1, breakEven)));
    // ...ON ITS OWN WATCH LIST (2026-10-28). A credit committee does not wait
    // for the charge-offs to tighten: the loans whose buildings no longer
    // cover their coupon, and the ones already not paying, are on its desk
    // every month, and they are the first thing the Fed's loan-officer survey
    // finds behind tightening (SLOOS: "deterioration in the bank's current or
    // expected capital position" and "less favorable outlook for CRE"). Half
    // weight on watch, full on default; nothing below 3% of the book, the
    // ordinary noncurrent-plus-criticised share in a quiet year, and the most
    // it cuts is to 0.4 — a shape stated as such, not fitted.
    const stressed = l.book > 0 ? (named.defaulted + 0.5 * named.watch) / l.book : 0;
    const watchFac = Math.max(0.4, Math.min(1, 1 - 4 * Math.max(0, stressed - 0.03)));
    // ...AND ON ITS DEPOSITS. A bank losing its funding stops growing its
    // loans before it has to sell any: a tenth of its deposits gone in a year
    // takes a fifth off what it will write (shape, stated). Nothing while
    // the money is flat or arriving.
    const flow = l.kind === "bank" ? (l.dep?.flowYr ?? 0) : 0;
    const liqFac = Math.max(0.5, Math.min(1, 1 + 2 * Math.min(0, flow + 0.05)));
    // A desk AT its capital target lends at full appetite (1): the curve read
    // 0.75 there, so a healthy desk underwrote to three quarters of the
    // industry's loss rate and quoted 20-40% LTVs (2026-11-12). Still zero at
    // 55% of target and capped at 1.15 [shape stated, not fitted].
    // CAPITAL OVER TARGET LENDS MORE, NOT WORSE (LENDER_APPRAISAL_PLAN.md step
    // 6, 2026-12-12). The capital term ran on past 1 above target and the
    // appetite was then held at 1.15 — a rail it rested on in 91-94% of
    // desk-months over fifty years (16 seeds), so the desks' standards were
    // the rail, not their books. A bank with capital to spare competes for
    // more loans on its ordinary credit terms; it does not take a worse loss
    // per loan for it (the loss budget this scales, deskAdvance). Excess
    // capital is paid out (the dividend above). So capital rations below its
    // target and is neutral at or over it, and every other factor can only
    // ration: the appetite is a share of an ordinary year's credit, 0..1 by
    // construction, with no cap to rest on. Loosening past ordinary is
    // competition between desks (pricing.ts, BANKING_COMPETITION_PLAN.md).
    const capFac = Math.max(0, Math.min(1, (raw - 0.55) / 0.45));
    l.appetite = capFac * nimFac * watchFac * liqFac * (l.kind === "conduit" ? Math.max(0.25, Math.min(1, natWin)) : 1);

    if (s.month % 12 === 0 && s.month > 0) {
      if (l.incYr) l.incPrevYr = { ...l.incYr, netIncome: l.netIncomeYr, dividends: l.divYr ?? 0, chargeOffs: l.chargeOffsYr };
      l.incYr = { interest: 0, funding: 0, losses: 0, opex: 0, tax: 0 };
      l.chargeOffsYr = 0; l.netIncomeYr = 0; l.divYr = 0; l.parentYr = 0;
    }

    // --- and sometimes it ends, ON A FRIDAY ----------------------------------
    // The regulator does not wait for zero. A desk critically under its own
    // target — a fifth of it — is operating on the examiners' patience, and
    // one Friday afternoon the patience ends. This is what makes failure a
    // cliff you can watch a desk walking toward on Research rather than an
    // asymptote it can hug forever.
    // A CONDUIT IS NEVER SEIZED. It has no depositors and no regulator to
    // close it: when the bonds will not sell it stops writing (windowOpen), and
    // the losses past its retained first-loss piece are the bondholders'
    // (borneLoss). The banks and the life company are closed by examiners; the
    // fund by running out of committed capital.
    //
    // AND THE DATE IS THE LAW'S, NOT A COIN'S (2026-11-06). Closure was a
    // monthly draw: 35% a month once capital was gone, 9% a month below a
    // fifth of target. So an insolvent bank could stay open for a year — one
    // measured run kept First Harbor lending at -$240M of capital while it
    // took three more firm failures. Each charter has its rule:
    //  - a bank is critically undercapitalised at a tangible-equity ratio of
    //    2% or less (12 CFR 6.4), and the regulator must appoint a receiver
    //    within 90 days of it (12 U.S.C. 1831o(h)(3)); at once if its capital
    //    is gone;
    //  - a life company is put under the commissioner's control at the
    //    mandatory control level, 70% of authorised-control RBC (NAIC RBC
    //    Model Act s.6). Insurers hold about four times authorised control
    //    (NAIC aggregate), so that is about 0.7 / 4 = 0.175 of the capital
    //    ratio it runs at;
    //  - a fund that has lost its committed capital is wound up.
    let closes = false;
    if (l.kind === "bank") {
      if (cr <= 0.02) l.criticalM ??= s.month; else delete l.criticalM;
      closes = l.capital <= 0 || (l.criticalM !== undefined && s.month - l.criticalM >= 3);
    } else if (l.kind === "life") closes = cr < target * 0.175;
    else if (l.kind !== "conduit") closes = l.capital <= 0;
    // (a national desk with nothing on its book and nothing lost has nothing
    // to close: its parent has simply put no capital in this town yet)
    if (closes && parentOf(l.name) && l.book <= 0 && l.capital >= 0) closes = false;
    if (closes) {
      delete l.criticalM;
      // ASK WHOSE BANK THIS IS BEFORE YOU CLOSE IT. bankOf() only considers
      // LIVE desks, so calling seizeDeposits after failedM was set meant the
      // failing bank had already been filtered out of its own question and the
      // player's balance was never touched — measured at 8 failures across 8
      // runs and not one cut. Establish it first, then padlock the door.
      const wasOurs = bankOf(s)?.id === l.id;
      l.failedM = s.month;
      maybeRaiseInsurance(s, l);
      // HOW LONG THE DOOR STAYS SHUT DEPENDS ON WHO CLOSED IT. A failed bank is
      // resolved by the deposit insurer in a purchase-and-assumption: an
      // acquirer is lined up before the Friday closing and the branches open
      // under new ownership on Monday — FDIC practice for nearly every failure
      // since the 1990s. The new owner writes loans again within a quarter
      // (one to three months here, while it integrates the book); the BAD
      // paper stays with the receiver, which sells it down over a year or two
      // (receiverUntilM — notes.ts). A life company goes into state
      // rehabilitation, which takes years, and a fund that has lost its
      // committed capital winds down and is raised again as a new vintage.
      l.reopenM = l.kind === "bank" ? Math.round(rrange(s, 1, 3, "lenders"))
        : Math.round(rrange(s, 24, 48, "lenders"));
      l.receiverUntilM = s.month + Math.round(rrange(s, 12, 30, "lenders"));
      l.appetite = 0;
      // WHETHER THE UNINSURED ARE MADE WHOLE IS READ OFF THE BANK'S OWN BOOKS,
      // not a three-in-four coin. The insurer must pick the least-costly
      // resolution (12 U.S.C. 1823(c)(4)): it can only pass every deposit to
      // the acquirer when that costs the fund no more than paying out the
      // insured alone. A bank closed on the 90-day rule with its capital still
      // above zero has assets that cover its deposits — the acquirer takes them
      // all and nobody loses a dollar. One closed with its capital gone has a
      // hole, and covering the uninsured would put that hole on the fund, so
      // they become a claim on the receiver (seizeDeposits).
      if (wasOurs) {
        if (l.kind === "bank" && l.capital > 0) {
          s.news.unshift({
            q: s.month, kind: "info",
            text: `${l.name} failed and was acquired the same weekend. All deposits transferred, `
              + `insured or not; no loss to your account.`,
          });
        } else seizeDeposits(s, l);
      }
      // WHAT TOOK IT DOWN, for the cause ledger: the year's income statement
      // line by line and what drained capital, so a failure can be traced to
      // losses, margin, funding or a shock rather than read as weather.
      const yr = l.incYr ?? { interest: 0, funding: 0, losses: 0, opex: 0, tax: 0 };
      const pv = l.incPrevYr;
      const nii = (yr.interest - yr.funding) + (pv ? pv.interest - pv.funding : 0);
      const lossAll = (yr.losses ?? 0) + (pv?.losses ?? 0) + (yr.writeOffs ?? 0) + (pv?.writeOffs ?? 0);
      const opexAll = yr.opex + (pv?.opex ?? 0);
      const failWhy = why(s, {
        k: "bank.failed", a: "bank", aid: l.id, name: l.name,
        n: {
          capVsTarget: +(cr / Math.max(0.01, target)).toFixed(3), book: Math.round(l.book), delinquent: +l.delinquent.toFixed(4),
          margin: Math.round(nii), losses: Math.round(lossAll), opex: Math.round(opexAll),
          nim: +((l.bookYield ?? 0) - (l.fundCost ?? 0) - (l.panicBps ?? 0)).toFixed(3), panicBps: l.panicBps ?? 0,
          depositFlowYr: +(l.dep?.flowYr ?? 0).toFixed(3), dividendsYr: l.divYr ?? 0,
        },
        t: `${l.name} closed at ${(cr / Math.max(0.01, target)).toFixed(2)}x its capital target · since last January: margin ${usdShort(nii)}, losses ${usdShort(lossAll)}, running costs ${usdShort(opexAll)}`
          + ` · ${(l.delinquent * 100).toFixed(1)}% of its book not paying`,
      }, [l.lossWhy, l.pitchWhy]);
      // The paper's memory of it (stories.ts) — a record, not a mechanism.
      (s.bankFails ??= []).push({
        lender: l.name, kind: l.kind, m: s.month, book: Math.round(l.book),
        delinq: +l.delinquent.toFixed(4), yours: Math.round(l.yours ?? 0), why: failWhy,
      });
      if (s.bankFails.length > 60) s.bankFails.shift();
      // And whether or not you banked with them, their cranes stop.
      repudiateCommitments(s, l);
      // A DESK GOING DOWN IS NOT A LINE IN THE PAPER. Whether or not the
      // player banked here, this is the month their borrowing capacity in this
      // town changed: a receiver does not lend, does not extend, and does not
      // advance against work in place, and it is about to be selling a book at
      // whatever clears. The detail line is the one number that decides what
      // they do about it — what this desk was lending THEM.
      raiseAlert(s, {
        kind: "bank", tone: "bad",
        stops: (l.yours ?? 0) > 0 || wasOurs,
        title: `${l.name} has been closed`,
        body: l.kind === "bank"
          ? `The examiners closed them on Friday and the deposit insurer sold the franchise to an acquirer the same `
            + `weekend. The branches open Monday under new owners, who will be writing loans again in a month or two. `
            + `The bad paper stays with the receiver, which will be selling it for the next year or two — watch the tape. `
            + `Undrawn construction commitments died with the old bank; a job that was drawing on them needs a new desk.`
          : l.kind === "life"
            ? `The insurance commissioner has taken them into rehabilitation. A rehabilitator collects what is owed and `
              + `writes nothing new for years; the loans are with a receiver now, and a receiver does not extend or haggle.`
            : `The fund has burned through its committed capital and is winding down. It will not write or extend a `
              + `loan until a new vintage is raised, and what it holds will be sold as it can be.`,
        detail: l.yours > 0
          ? `They held ${usdShort(l.yours)} of your debt. ${(l.delinquent * 100).toFixed(1)}% of their book had stopped paying.`
          : `${(l.delinquent * 100).toFixed(1)}% of their book had stopped paying, against a ${(targetCapital(l.name) * 100).toFixed(1)}% capital target.`,
      });
      // THE SAME FAILURE, FILED TWICE, IN THE SAME MONTH. `raiseAlert` above
      // already unshifts a warn (types.ts:906) carrying this exact event in
      // more detail — measured, the two counts were identical by construction
      // and identical in fact, 58 and 58 over a passive run. A paper that says
      // the same thing twice is not twice as informative; it is a paper the
      // reader learns to skim.
    } else if (l.appetite < 0.15 && !l.shutNoted) {
      // THE MONTH IT HAPPENS (2026-11-10). This line ran on a 4% monthly coin
      // for as long as a desk sat shut, so the paper reported a closing at a
      // random month of it, or several times, or never. It is reported once,
      // the month the desk's appetite falls under the line, and again only
      // after it has come back to lending at twice it (so a desk dithering at
      // the edge is not news every month).
      l.shutNoted = true;
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `${l.name} stopped lending: ${(l.delinquent * 100).toFixed(1)}% of their book delinquent, capital constrained.`,
      });
    }
    if (l.shutNoted && l.appetite >= 0.30) l.shutNoted = undefined;
  }
  // The statement keeps a history — capital ratio, sampled quarterly, fifty
  // years deep. The chart of a bank walking toward its seizure is the single
  // most readable object in the game.
  if (s.month % 3 === 0) {
    for (const l of s.lenders) {
      (l.capHist ??= []).push(+capitalRatio(l).toFixed(4));
      if (l.capHist.length > 200) l.capHist.shift();
    }
  }
  // --- WHAT EACH DESK CHARGES, AND WHO IS PITCHING AT WHOM -----------------
  priceDesks(s);

  // --- THE CREDIT WINDOW IS WHAT THE BANKS WANT TO LEND (2026-10-28) --------
  // creditIdx was an equation (market.ts stepCredit): payroll growth and the
  // national unemployment rise, with the desks' appetite dragging it at a
  // third of the pull. It is now the desks' appetite and nothing else —
  // capital-weighted, because a desk's capital is what its appetite can
  // actually put to work — read off their books: capital against target,
  // margin, the watch list, the deposits. A desk in receivership wants to
  // lend nothing and still counts at the capital it should have, so a failure
  // shuts the window by exactly the capacity it took out. The field and its
  // scale are unchanged for every reader: 1 is an ordinary year (desks at
  // their targets, margins normal), 0.4 the bottom of 2008-09 (nobody
  // lending). The pace is the one the equation had and the Fed's survey
  // shows: standards slam shut in a quarter or two and loosen over years
  // (SLOOS 2008Q4 vs 2010-12).
  {
    let w = 0, a = 0;
    for (const l of s.lenders) {
      const t = targetCapital(l.name);
      const cap = l.failedM !== undefined ? t * Math.max(0, l.book) : Math.max(0, l.capital);
      w += cap;
      a += cap * (l.failedM !== undefined ? 0 : l.appetite);
    }
    const sysApp = w > 0 ? a / w : 0;
    s.bankApp = +sysApp.toFixed(3);
    // On the window's scale (market.ts windowOfAppetite): nobody lending is
    // CREDIT_SHUT, a definition. The old 0.4..1.25 clamp here could not bind
    // — the window moves part-way toward `want`, which lies in 0.4..1.09.
    const want = windowOfAppetite(sysApp);
    const ci = e.creditIdx ?? 1;
    e.creditIdx = ci + (want < ci ? 0.16 : 0.055) * (want - ci);
    // THE CAUSE LEDGER (why.ts): a window that has shut by a twentieth since it
    // was last written down says which desks shut it and why — capital
    // against target, the watch list, losses, deposits. Records; decides
    // nothing; one event per move, so it stays bounded.
    const noted = s.creditNoted ?? e.creditIdx;
    if (e.creditIdx < noted - 0.05 || e.creditIdx > noted + 0.08) {
      const tight = e.creditIdx < noted;
      const culprits = s.lenders
        .map((l) => ({ l, gap: (l.failedM !== undefined ? targetCapital(l.name) * Math.max(0, l.book) : Math.max(0, l.capital)) * (1 - Math.min(1, l.failedM !== undefined ? 0 : l.appetite)) }))
        .sort((a, b) => b.gap - a.gap).slice(0, 2).filter((x) => x.gap > 0);
      const causes = culprits.map(({ l }) => why(s, {
        k: "bank.appetite", a: "bank", aid: l.id, name: l.name,
        n: { appetite: +l.appetite.toFixed(2), capVsTarget: +(capitalRatio(l) / Math.max(0.01, targetCapital(l.name))).toFixed(2), delinquent: +l.delinquent.toFixed(3), chargeOffsYr: Math.round(l.chargeOffsYr), depositFlowYr: +(l.dep?.flowYr ?? 0).toFixed(3) },
        t: l.failedM !== undefined ? `${l.name} is in receivership and lends nothing`
          : `${l.name} appetite ${l.appetite.toFixed(2)} · capital ${(capitalRatio(l) / Math.max(0.01, targetCapital(l.name))).toFixed(2)}x its target · ${(l.delinquent * 100).toFixed(1)}% of its book not paying`
            + (l.chargeOffsYr > 0 ? ` · ${usdShort(l.chargeOffsYr)} charged off this year` : ""),
      }, [l.lossWhy, l.pitchWhy]));
      const id = why(s, {
        k: tight ? "credit.tighten" : "credit.ease", a: "bank",
        n: { creditIdx: +e.creditIdx.toFixed(3), was: +noted.toFixed(3), bankApp: s.bankApp ?? 0 },
        t: `Credit window ${tight ? "tightens" : "eases"} to ${e.creditIdx.toFixed(2)} (from ${noted.toFixed(2)}) · the desks' appetite ${sysApp.toFixed(2)}`,
      }, causes);
      if (tight) {
        s.news.unshift({
          q: s.month, kind: "info", why: id,
          text: `Lenders tightening: ${culprits.map(({ l }) => l.name).join(" and ") || "the desks"} pulling back — credit window ${noted.toFixed(2)} → ${e.creditIdx.toFixed(2)}.`,
        });
      }
      s.creditNoted = +e.creditIdx.toFixed(3);
    } else if (s.creditNoted === undefined) s.creditNoted = +e.creditIdx.toFixed(3);
  }
  // The volume construction desk's appetite, published for the land market.
  // Every builder in town borrows from the same desks the player does, so the
  // residual (proforma.ts, marketConstructionQuote) prices dirt against this
  // bank's actual terms — a wounded Alden lends less to everybody, not only
  // to you. value.ts is handed only (rec, econ), which is why it travels here.
  e.constructionAppetite = +lenderAppetite(s, CONSTRUCTION_LENDER).toFixed(4);
}

/**
 * How much of each book is YOU, counted rather than tracked.
 *
 * Deltas drift — a payoff missed here, a deed handed back there, and by year
 * thirty the number is fiction. This walks the holdings every month, which is
 * cheap and cannot be wrong, and it is the number that tells you whether you
 * are a customer of this desk or a concentration on it.
 */
function recountYours(s: GameState): Record<string, DeskTotals> {
  // ...and counts last month's new term paper for the competitive tape.
  // ONE COUNT, FROM THE LOAN BOOK. This walked first mortgages and
  // construction only, so a borrower could put $40M on a desk through its
  // portfolio facility, stack mezzanine behind every senior and draw the
  // line, and still read as a stranger to the single-name test in
  // `concentrationRoom` — the one test whose whole purpose is to see that.
  const by = deskTotals(cityLoanBook(s), s.month - 1);
  for (const l of s.lenders ?? []) l.yours = Math.round(by[l.name]?.yours ?? 0);
  return by;
}

/**
 * WHAT A LOSS COSTS THE DESK THAT WROTE THE LOAN. Everyone but the conduit
 * holds its loans and eats all of it. A conduit sold the loan into a trust and
 * kept only the first-loss slice (the B-piece, and since 2016 the 5% risk
 * retention): losses come out of its capital until that is gone, and past it
 * they belong to the bondholders, not to the desk.
 */
function borneLoss(l: Lender, loss: number): number {
  if (l.kind !== "conduit") return loss;
  return Math.max(0, Math.min(loss, l.capital));
}

/**
 * YOUR DEFAULT IS THEIR LOSS.
 *
 * Handing back a building is not a private event — it lands on a specific
 * desk, eats a specific pot of capital, and that desk remembers. A big enough
 * hole moves their capital, their appetite and, if you are large enough
 * relative to them, whether they are still in business.
 *
 * It no longer bumps the delinquency line: a named loan's delinquency is
 * COUNTED off the loan book every month (loanbook.ts) — it was delinquent
 * while it sat in workout, and once it is resolved it is a realised loss,
 * not a delinquent loan. Adding a guessed share on top counted it twice.
 */
export function chargeLenderLoss(
  s: GameState, lender: string, loss: number,
  who?: { borrower: string; id?: string; bbl?: string; cls?: LossClass; how?: string; why?: number },
) {
  const l = lenderByName(s, lender);
  if (!l || loss <= 0) return;
  const borne = borneLoss(l, loss);
  // A BANK EATS A LOSS WITH ALL ITS CAPITAL (2026-11-12). A bank's `capital`
  // is the slice of its capital behind its CRE book here; a loan loss comes
  // out of the whole bank's, of which that slice is BANK_CRE_SHARE (FDIC: CRE
  // 27% of community banks' assets — the same whole bank the legal lending
  // limit reads). Charged in full to the slice, one $3.3M default failed the
  // money-centre bank's $2.5M local desk in its first recession. The loss
  // still counts in full in the desk's experience (lossM, below).
  {
    const cap1 = Math.round(l.capital - (l.kind === "bank" ? borne * BANK_CRE_SHARE : borne));
    mleg(s, `bank:${l.name}`, "capital", cap1 - l.capital, "chargeOff", who?.id ? (who.id === "player" ? "player" : who.id.startsWith("h:") ? `holder:${who.id.slice(2)}` : `rival:${who.id}`) : "x:unattributed");
    l.capital = cap1;
  }
  l.chargeOffsYr += loss;
  l.chargeOffsTotal += loss;
  // THE PLAYER'S share of the book comes down only for a loss on the
  // player's own paper; a private owner's foreclosure is not yours.
  if (!who || who.id === "player") l.yours = Math.max(0, l.yours - loss);
  // ...and it is EXPERIENCE: the loss rate this desk prices the next loan of
  // the kind off (trackLosses), and a line on its statement with a name on it.
  const cls = who?.cls ?? "income";
  (l.lossM ??= {})[cls] = (l.lossM[cls] ?? 0) + borne;
  (l.lossLog ??= []).unshift({
    m: s.month, borrower: who?.borrower ?? "unattributed", id: who?.id, bbl: who?.bbl, cls,
    amount: Math.round(loss), how: who?.how,
  });
  // ...and the cause ledger: this charge-off, caused by the default behind it.
  if (who) {
    l.lossWhy = why(s, {
      k: "bank.chargeoff", a: "bank", aid: l.id, name: l.name, bbl: who.bbl,
      n: { loss: Math.round(loss) },
      t: `${l.name} charges off ${usdShort(loss)} on ${who.borrower}${who.how ? ` (${who.how})` : ""}`,
    }, [who.why]);
  }
  if (l.lossLog.length > 40) l.lossLog.length = 40;
}

/**
 * A RECOVERY ON A LOSS ALREADY CHARGED (2026-11-30): money a failed
 * borrower's estate pays a desk after the desk charged the loan off. It comes
 * back into capital the way the loss went out of it (a bank's CRE slice is
 * BANK_CRE_SHARE of the whole bank, as in chargeLenderLoss), and the desk's
 * loss experience is net of it: net charge-offs are what the FDIC reports and
 * what a desk prices against. Returns what the desk took.
 */
export function creditLenderRecovery(s: GameState, lender: string, amt: number, from: string, cls: LossClass = "income"): number {
  const l = lenderByName(s, lender);
  if (!l || !(amt > 0)) return 0;
  const cap1 = Math.round(l.capital + (l.kind === "bank" ? amt * BANK_CRE_SHARE : amt));
  mleg(s, `bank:${l.name}`, "capital", cap1 - l.capital, "recovery", from);
  l.capital = cap1;
  if (l.lossM?.[cls] !== undefined) l.lossM[cls] = Math.max(0, l.lossM[cls]! - amt);
  return Math.round(amt);
}

/**
 * THE REO SALE TRUES UP THE CHARGE-OFF (2026-11-07). A desk that takes a
 * building books it at its ask and charges off the rest of the loan; what the
 * building then fetches, less the closing costs of selling it, is what the
 * desk actually recovers. It sells at down to 88% of the ask (propmarket.ts
 * listingReserve), and that shortfall was booked nowhere: every foreclosure's
 * loss was struck at the listing price. Severity is what the sale realises
 * (Trepp: CMBS loss severities on liquidated loans ran about 40-60% in
 * 2010-12, liquidation costs included), so a sale under the book is a further
 * charge-off and one over it a recovery, up to the loss charged.
 */
const SELL_COSTS = 0.03;   // broker and closing, the same 3% a private sale nets (streetLoans.ts retire) [S~]
export function settleReoSale(s: GameState, li: { bbl: string; receiverFor?: string; reoBook?: number; reoLoss?: number; reoShare?: number } | undefined, price: number): void {
  if (!li?.receiverFor || !(li.reoBook && li.reoBook > 0)) return;
  const l = lenderByName(s, li.receiverFor);
  if (!l) return;
  const share = li.reoShare ?? 1;
  const gap = (li.reoBook - price * (1 - SELL_COSTS)) * share;
  if (gap > 0) chargeLenderLoss(s, li.receiverFor, Math.round(gap), { borrower: `its own REO at ${li.bbl}`, bbl: li.bbl, how: "REO sale under the book" });
  else if (gap < 0) {
    const cap1 = Math.round(l.capital + Math.min(-gap, (li.reoLoss ?? 0) * share));
    mleg(s, `bank:${l.name}`, "capital", cap1 - l.capital, "reoRecovery", "x:market");
    l.capital = cap1;
  }
}

// ---- WHAT A DESK CHARGES (2026-10-28) --------------------------------------
//
// pricing.ts says what the parts are; these are the facts behind them.

/**
 * THE LONG-RUN LOSS RATE BY LOAN TYPE, % of balance a year — what a desk
 * with no experience of its own prices against, and a third of what every
 * desk prices against. Federal Reserve charge-off rates on bank CRE loans
 * (1991-2019) and FDIC Quarterly Banking Profile series by type: income
 * property ~0.3-0.4% a year through the cycle (peaks near 2% in 1991 and
 * 2010); construction and development ~1% (peak ~5-6% in 2009-10); land worse
 * than construction; mezzanine and transitional bridge paper behind or
 * ahead of the senior book ~1.5% (Trepp/CRE CLO loss histories).
 */
export const PRIOR_EL: Record<LossClass, number> = { income: 0.35, construction: 1.0, land: 1.5, junior: 1.5 };
/**
 * CAPITAL HELD PER DOLLAR, as a multiple of the desk's own target: income
 * property at 100% risk weight, construction and land at 150% (the HVCRE
 * weight, 12 CFR 324.32(j)) [S: US Basel III standardized-approach rule, 2013,
 * for income, construction and land]; subordinate and bridge paper at 150% is
 * [K: judgement — the rule weights a non-HVCRE junior CRE loan at 100%].
 */
const RISK_WEIGHT: Record<LossClass, number> = { income: 1, construction: 1.5, land: 1.5, junior: 1.5 };
/**
 * THE RETURN ITS OWNERS WANT on that capital, after tax: banks ~11% (cost of
 * equity, Damodaran's bank sector 2000-2024 ~9-12%), life companies' general
 * accounts ~10%, the conduit's first-loss buyers ~15% (B-piece yields), the
 * debt fund's LPs ~12% net. Shown on the Banks page as the capital line.
 */
const HURDLE: Record<LenderKind, number> = { bank: 11, life: 10, conduit: 15, fund: 12 };
/**
 * CAPITAL HELD AGAINST ONE MORE DOLLAR OF MORTGAGE — not the desk's whole
 * capital ratio, which for an insurer covers everything its general account
 * insures. A bank holds its target ratio against a 100%-weighted CRE loan
 * (Basel; well-capitalised ~10%); a life company holds risk-based capital on
 * a commercial mortgage of ~1.75% (NAIC RBC, CM2 class) at the ~300% of
 * minimum insurers run at, ~5%; the agency desk ~4% (the GSEs' credit-risk
 * capital under FHFA's framework); the conduit the 5% it must retain (Reg
 * RR, 2016). A debt fund's equity hurdle is already in its funding cost
 * (short + 1.1: levered CLO and repo money with the LPs' return blended in),
 * so it holds nothing on top here.
 */
function capitalPerDollar(l: Lender, k: { capitalRatio: number }): number {
  if (l.name === "Keystone Agency Finance") return 0.04;
  return l.kind === "bank" ? k.capitalRatio : l.kind === "life" ? 0.05 : l.kind === "conduit" ? 0.05 : 0;
}
const CLASSES: LossClass[] = ["income", "construction", "land", "junior"];

/** Fold this month's losses and balances into the desk's 36-month experience. */
function trackLosses(l: Lender, named: DeskTotals) {
  const lossEw = (l.lossEw ??= {}), balEw = (l.balEw ??= {});
  for (const c of CLASSES) {
    const bal = named.byCls[c]?.bal ?? 0;
    if (balEw[c] === undefined) { balEw[c] = bal; lossEw[c] = bal * PRIOR_EL[c] / 100; }
    balEw[c] = balEw[c]! + (bal - balEw[c]!) / 36;
    lossEw[c] = lossEw[c]! + (((l.lossM?.[c] ?? 0) * 12) - lossEw[c]!) / 36;
  }
  l.lossM = {};
}

/** Expected loss by class: two-thirds this desk's own experience, a third the industry's long-run rate. */
function expectedLoss(l: Lender, c: LossClass): number {
  const b = l.balEw?.[c] ?? 0;
  const own = b > 1 ? 100 * (l.lossEw?.[c] ?? 0) / b : PRIOR_EL[c];
  // CREDIBILITY: a desk's experience on a kind of loan counts in proportion to
  // how much of that paper it has carried (Bühlmann credibility, the actuarial
  // rule for exactly this). Two-thirds weight at most; a class that is a tenth
  // of its book gets half of that. One loss on a book that has since run off
  // is not a loss rate.
  let tot = 0;
  for (const k of CLASSES) tot += l.balEw?.[k] ?? 0;
  const w = (2 / 3) * (b / Math.max(1, b + 0.1 * tot));
  return (1 - w) * PRIOR_EL[c] + w * own;
}

/** For the Rust port (tools/rs-tables.mjs): the desks' constants, read where they are defined. */
export const LENDERS_K = { KIND, LENDING_OPEX_PCT, TAX_RATE, WHOLESALE_SPREAD, RISK_WEIGHT, HURDLE, BOOK_SPREAD, NORMAL_NIM, OPEX_PCT, EQUITY_BETA, EQUITY_PREMIUM_PTS, LDR, LIQ_TARGET, RATE_PULL, STICKY, DE_NOVO_CAPITAL };

/**
 * ONE DESK'S PRICE PARTS. Funding is measured against the market rate the
 * desk's money is priced off — the short index for a deposit bank (its
 * transfer price: what a dollar of its own funding costs against what the
 * money market charges), the long index for the insurers and the fund — and
 * the part that passes into the quote is its funding against what its OWN
 * mix costs when nothing is wrong, so the rate cycle's effect on every
 * bank's deposits is not a reason for one bank to quote differently from
 * another, and paying up for money, leaning on brokered CDs or a panic
 * surcharge is.
 */
export function deskPricing(s: GameState, l: Lender): DeskPx {
  const e = s.econ;
  const k = KIND[l.name] ?? { capitalRatio: 0.1, wholesale: 0.5 };
  const short = shortIndexOf(e);
  const panic = l.panicBps ?? 0;
  let fund: number, dFund: number;
  if (l.kind === "bank" && l.dep?.rate !== undefined && l.book > 0) {
    const d = l.dep;
    // THE MARGINAL DOLLAR, not the average one: a new loan is funded at the
    // rate this bank posts for deposits and, for the share it borrows, at
    // what borrowed money costs it today — at its usual mix, or at the mix it
    // is actually running if it is leaning on borrowed money harder than that.
    const F = fundable(l);
    const W = d.wholesale ?? 0;
    const wsh = Math.max(k.wholesale, F > 0 ? Math.min(1, W / F) : k.wholesale);
    const ws = short + wholesaleSpread(e);
    const marg = (1 - wsh) * d.rate! + wsh * ws + panic;
    // THE LOAN IS CHARGED THE MARKET'S MONEY, NOT THE BRANCHES' (2026-11-18).
    // Under funds-transfer pricing — the method this desk's own comments cite
    // (LENDING_OPEX_PCT, pricing.ts) — a loan is charged what the money market
    // would charge the bank for funds of its term: the benchmark plus the
    // bank's own premium on borrowed money (FHLB advances, brokered CDs). The
    // deposit franchise — deposits posted ~0.6 of the policy rate — is the
    // deposit side's earnings, credited to the branches that gather them, not
    // passed to borrowers (Drechsler, Savov & Schnabl 2017, "The Deposits
    // Channel of Monetary Policy", QJE: banks earn the deposit spread and
    // their loan rates track market rates) [S]. Charged the posted deposit
    // rate, every bank priced loans at funding 2.2 points under the short
    // index, and its CRE spread came to ~0 over the ten-year at 60% (real
    // ~1.7-2.2, Fed FCA 1998 / community-bank term sheets, as cited at
    // LENDING_OPEX_PCT). A bank paying ABOVE the market for deposits, or
    // leaning on borrowed money in a panic, still prices that in: the charge
    // is the dearer of the market's money and its own marginal mix.
    const usual = short + WHOLESALE_SPREAD;
    const ftp = Math.max(ws + panic, marg);
    fund = ftp - short;
    dFund = ftp - usual;
  } else {
    // THE MARGINAL DOLLAR again: an insurer credits new annuity money at
    // today's rates, a fund levers at today's repo and CLO spreads, a conduit
    // sells today's bonds (or, with the window shut, warehouses on repo) —
    // whatever its old book cost. Priced off the lagged average, a life
    // company quoted nine points under the market after a rate spike because
    // its general account had not caught up (measured, seed 73303).
    const then = e.history[e.history.length - 13]?.indexRate ?? e.indexRate;
    const hot = Math.max(0, e.indexRate - then - 0.6) * k.wholesale;
    // (a bank with no deposit book yet is charged the market's money, as above: FHLB/brokered over the short)
    // AN INSURER'S MORTGAGE IS CHARGED THE BOND IT DISPLACES (2026-12-05). A
    // life company's general account chooses between a commercial mortgage
    // and a public corporate bond of the same term; the mortgage desk is
    // charged what that bond would earn, and the mortgage must beat it after
    // its own loss, running cost and capital (life-company portfolio practice:
    // commercial mortgage spreads are quoted against, and track, investment-
    // grade corporate spreads — ACLI / Giliberto-Levy CML index). It was
    // charged the ten-year less 0.3 (the general account's annuity credit,
    // unsourced), so an insurer's ask on a 65% office loan came to 0.5-0.6
    // over the ten-year against the banks' 2.4-2.7: the insurers took ~90% of
    // the private owners' paper by year 30 and the banks almost none (seed
    // 1001), where banks hold about half of US commercial real estate debt.
    // The general account's own cost (the P&L, `fundCost`) is still what it
    // credits its annuitants; this is the price of the marginal dollar.
    const ref = l.kind === "life" ? corpSpreadNew(e) : l.kind === "fund" ? 1.1 : l.kind === "conduit" ? 0.3 : WHOLESALE_SPREAD;
    const shut = l.kind === "conduit" && (e.nat?.creditNat ?? e.creditIdx ?? 1) < 0.6;
    fund = ref + (l.kind === "conduit" && !shut ? 0 : hot) + panic;
    dFund = fund - ref;
  }
  const el: DeskPx["el"] = {}, dEl: DeskPx["dEl"] = {}, cap: DeskPx["cap"] = {};
  const tax = TAX_RATE[l.kind] ?? 0;
  // THE CAPITAL CHARGE IS THE HURDLE OVER THE MONEY IT REPLACES. A dollar of
  // the desk's own equity in a loan is a dollar it does not borrow, so what
  // the capital costs on top of funding is its pre-tax hurdle less the rate
  // the desk's money costs it (RAROC's credit for capital funding: Zaik,
  // Walter, Kelling & James 1996, "RAROC at Bank of America") [S]. Charging
  // the whole hurdle counted the equity's dollar as funded twice.
  const money = (l.kind === "bank" || l.kind === "fund" ? short : e.indexRate) + fund;
  for (const c of CLASSES) {
    el[c] = +expectedLoss(l, c).toFixed(3);
    dEl[c] = +(el[c]! - PRIOR_EL[c]).toFixed(3);
    cap[c] = +(capitalPerDollar(l, k) * RISK_WEIGHT[c] * Math.max(0, (HURDLE[l.kind] ?? 11) / (1 - tax) - money)).toFixed(3);
  }
  // One funding spread, charged against whichever benchmark the loan is
  // written on (matched-maturity funds-transfer pricing: pricing.ts
  // liveSpread).
  return {
    fund: +fund.toFixed(3), dFund: +dFund.toFixed(3), el, dEl, cap,
    opex: LENDING_OPEX_PCT[l.kind] ?? 0,
  };
}

/**
 * THE COMPETITIVE HALF OF THE PRICE. Each desk has a share of the town's new
 * term lending it is built to write — its usual share of the market
 * (bookShareOf), which is its origination budget — and it reads two things
 * every month: the share it has actually won over the last twelve months
 * (s.loanTape, counted off the record), and where its rivals are pitching
 * (their price against their sheets, their own costs included).
 *
 *   behind its share  it prices under its rivals, by up to a quarter point
 *                     the further behind it is — the 2005-07 pencil
 *                     sharpening, when every desk was behind on volume —
 *                     BUT ONLY FOR THE LOANS IT CAN CARRY: the undercut is
 *                     scaled by how much of the volume it is short of its
 *                     capital headroom would fund (capital over target, less
 *                     the book it has). Winning uses the headroom up, so the
 *                     undercut fades on its own as the desk fills;
 *   ahead of it       it prices over them as its headroom runs out — a desk
 *                     with capital to spare is happy to grow, one that is
 *                     filling its balance sheet slows itself down;
 *   in between        it holds.
 *
 * And it never pitches below its own ECONOMIC cost on its flagship paper:
 * funding, expected loss, the return its capital needs and its running cost.
 * A desk with dear money cannot buy share with somebody else's cheap money;
 * its pitch stops where its own costs do. (pricing.ts's floor — cash cost
 * without the return on capital — is the harder limit underneath, for a
 * desk rationing its way out of trouble.)
 *
 * A desk short of capital or deposits rations by QUANTITY, not by a price
 * surcharge: its room (capital at target less its book) runs out, it writes
 * nothing it has no room for, and the borrower pays the next desk's price
 * (BANKING_COMPETITION_PLAN.md, "the last dial").
 */
/**
 * THE OPENING PRICES: each desk's costs read off its books, no competitive
 * margin yet — nobody has lent, so nobody is ahead or behind. newGame calls
 * this so the opening's own deals are priced off the desks; it must not touch
 * the usual shares, which are set once the opening book is named (below).
 */
export function publishOpeningPrices(s: GameState) {
  const out: Record<string, DeskPx> = {};
  for (const l of s.lenders ?? []) out[l.name] = deskPricing(s, l);
  s.econ.deskPx = out;
}

export function priceDesks(s: GameState) {
  const lenders = s.lenders ?? [];
  const live = lenders.filter((l) => l.failedM === undefined);
  // WHO IS WINNING THE TOWN'S LENDING — a reading for the bank's page and
  // the cause ledger, no longer a price input. Each desk's price is its own
  // cost and the normal return on its capital (deskPricing); what it wins it
  // wins at the contest's price, deal by deal (debt.ts matchedRate). The
  // desk-wide competitive margin that stood here (`chase`: a desk behind its
  // share of the opening book priced a quarter-point step under its rivals,
  // ahead of it a step over, gliding a sixth of the way each month) was a
  // rule of thumb on [K] steps and thresholds; it pumped (owner's May-2054
  // save: 1.5-3.5 points on the cheapest money in town) and is deleted
  // (BANKING_COMPETITION_PLAN.md step 6).
  const won: Record<string, number> = {};
  let tot = 0;
  for (const t of s.loanTape ?? []) for (const [k, v] of Object.entries(t.by)) { won[k] = (won[k] ?? 0) + v; tot += v; }
  const px = new Map<Lender, DeskPx>();
  for (const l of lenders) px.set(l, deskPricing(s, l));
  for (const l of live) l.wonShare = tot > 0 ? +((won[l.name] ?? 0) / tot).toFixed(4) : undefined;
  const out: Record<string, DeskPx> = {};
  for (const l of lenders) { l.px = px.get(l)!; out[l.name] = l.px; }
  // THE CAUSE LEDGER: a desk whose price over its sheet has moved a quarter
  // point since it was last written down says why, part by part. Bounded by
  // the threshold; records only.
  for (const l of live) {
    const q = l.px!;
    const pitch = q.dFund + (q.dEl.income ?? 0);
    if (l.pitchNoted === undefined) { l.pitchNoted = +pitch.toFixed(3); continue; }
    const d = pitch - l.pitchNoted;
    if (Math.abs(d) < 0.25) continue;
    const parts: [string, number][] = [["its funding", q.dFund], ["its losses", q.dEl.income ?? 0]];
    const top = [...parts].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
    const id = why(s, {
      k: d > 0 ? "bank.widen" : "bank.sharpen", a: "bank", aid: l.id, name: l.name,
      n: { delta: +d.toFixed(2), fund: q.dFund, loss: q.dEl.income ?? 0, won: l.wonShare ?? 0 },
      t: `${l.name} ${d > 0 ? "widens" : "sharpens"} its loan pricing ${Math.abs(d).toFixed(2)} pts · funding ${q.dFund >= 0 ? "+" : ""}${q.dFund.toFixed(2)} · losses ${(q.dEl.income ?? 0) >= 0 ? "+" : ""}${(q.dEl.income ?? 0).toFixed(2)}`,
    }, [Math.abs(q.dEl.income ?? 0) > 0.05 ? l.lossWhy : undefined]);
    s.news.unshift({
      q: s.month, kind: "info", why: id,
      text: `${l.name} ${d > 0 ? "widens" : "cuts"} its loan pricing by ${Math.abs(d).toFixed(2)} points — mostly ${top[0]}.`,
    });
    l.pitchNoted = +pitch.toFixed(3);
    l.pitchWhy = id;
  }
  s.econ.deskPx = out;
}
