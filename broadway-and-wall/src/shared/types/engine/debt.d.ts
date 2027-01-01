import { PRODUCTS, STAB_LTV } from "@/shared/debt";
export { PRODUCTS, STAB_LTV };
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { Condition, CreditRecord, Econ, GameState, Holding, LenderFile, Loan, StreetLoan } from "./types";
import { monthlyPayment, scheduledPayment, recastPayment } from "./amortize";
export { monthlyPayment, scheduledPayment, recastPayment };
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
    lender: string;
    blurb: string;
    floating: boolean;
    ioM: number;
    amortYears: number;
    termM: number;
    debtYield: number;
    points: number;
    recourse: boolean;
    prepay: PrepayKind;
    prepayM: number;
    mezz?: boolean;
    kicker?: number;
    minDSCR: number;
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
    minLoan?: number;
    maxLoan?: number;
    minCondition?: "good" | "standard";
    /** Only these asset classes — the agency program lends on apartments and nothing else. */
    classes?: string[];
    window?: boolean;
}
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
export declare function bridgeDesk(lender: string): boolean;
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
export declare function allInCostPct(p: LoanProduct, ratePct: number): number;
/**
 * THE DESK'S OWN ADVICE, in a line. Given every quote on a building and what
 * the borrower needs (the payoff on a refinance; nothing on a purchase), the
 * cheapest permanent desk that reaches it — and when the most money on the
 * table is bridge money on a building that is already let, what that costs.
 */
/** What a loan costs a year besides its rate, in points. `floating`: a floating rate counts at the base rate and its spread. */
export interface LoanOver { fees: number; principal: number; guarantee: number; floating: number }
export declare function deskAdvice(quotes: {
    id: string;
    label: string;
    lender: string;
    maxProceeds: number;
    allInPct: number;
    bridge?: boolean;
    available: boolean;
}[], need: number, stabilised: boolean): string | undefined;
/**
 * WILL THIS DESK LOOK AT A BUILDING IN THIS STATE? A gate of "good" admits
 * good; a gate of "standard" admits good and standard. Worn and obsolete
 * buildings go to the banks and the debt fund, as they do in life.
 */
export declare function conditionOk(p: LoanProduct, condition: string | undefined, spec?: number): boolean;
/**
 * THE MINIMUM CHEQUE. A desk's minimum is a fact about its cost of
 * underwriting against the yield on the loan. It moves with prices in general,
 * in steps, and not with what this town's buildings are worth.
 */
/**
 * THE HOLD SIZE, IN THIS TOWN'S MONEY. The $6M/$25M constants were written for
 * the standard City in its opening year: scaled by island area (a Great City
 * desk holds more) and carried at the town's inflation since — a desk whose
 * limit was $25M when the building was $30M does not still say $25M when the
 * same building is $150M eighty years later.
 */
export declare function holdMaxOf(s: GameState, p: LoanProduct): number | undefined;
export declare function loanMin(s: GameState, p: LoanProduct): number;
/**
 * Is this desk's window open at all today? The conduit is the one that closes
 * outright: securitization needs buyers for the bonds, and in a crunch or a
 * recession there are none, at any price. Banks tighten instead of closing —
 * the existing credit-cycle machinery already cuts their advance rates.
 */
export declare function windowOpen(s: GameState, p: LoanProduct): boolean;
/** Your history with a lender, null where you never borrowed there: its record, the part of your borrowing over five years that was there (0 to 1), and the points it takes off your rate for it. */
export declare function lenderFile(s: GameState, lender: string): (LenderFile & { share: number; off: number }) | null;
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
export declare const LGD_PRIOR = 0.35;
/**
 * WHAT COUNTS AS A DEFAULT: ninety days past due on a payment the loan owes
 * (a coupon, or the balloon), or a loan the desk resolves at a loss — a deed
 * handed back, a foreclosure, a short sale, a discounted payoff — whatever
 * came first (Basel II ¶452-453: 90 days past due, or "unlikely to pay",
 * which includes a sale of the credit at a material loss) [S]. A tripped
 * covenant with the payments current is not one.
 */
export declare const DEFAULT_DPD_M = 3;
export declare function creditBookOf(s: GameState): NonNullable<GameState["creditBook"]>;
/** A loan closed: on the borrower's record (made if absent; none for a borrower nobody prices) and the town's. */
export declare function noteLoanClosed(s: GameState, rec: CreditRecord | undefined, termM: number): CreditRecord;
/** A loan defaulted (once until it cures): the loan's flag, the borrower's record and the town's. */
export declare function noteLoanDefault(s: GameState, rec: CreditRecord | undefined, loan: {
    dflt?: true;
}): CreditRecord | undefined;
/**
 * A default resolved: what was owed (the desk's share of it) and what the
 * desk lost on it. A cure resolves at no loss and clears the loan's flag, so
 * a loan that defaults again counts again; a loan resolved at a loss that
 * had not yet counted as a default counts now.
 */
export declare function noteResolved(s: GameState, rec: CreditRecord | undefined, loan: {
    dflt?: true;
}, ead: number, loss: number, cure?: boolean): CreditRecord | undefined;
/** The book's realised loss given default, shrunk to LGD_PRIOR by two pseudo-defaults of its average size. */
export declare function bookLgd(s: GameState): number;
/** The record's price, points a year: + is wider than the sheet, − inside it. */
export declare function recordSpread(s: GameState, rec: CreditRecord | undefined): number;
/** The same, as a discount (points off the sheet; negative is a surcharge) — the player's by default. */
export declare function creditDiscount(s: GameState, rec?: CreditRecord | undefined): number;
export declare function relDiscount(s: GameState, p: LoanProduct): number;
/**
 * The record's discount on one sheet, for a borrower whose record is `rec`: nothing on mezz.
 */
export declare function relDiscountAt(s: GameState, p: LoanProduct, rec: CreditRecord | undefined): number;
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
export declare const LEGAL_LENDING_LIMIT = 0.15;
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
export declare const BANK_CRE_SHARE = 0.27;
/** null: no limit of its own (a lender whose parent, bond buyers or investors supply the money). */
export declare function nameLimit(l: {
    name?: string;
    kind?: string;
    book: number;
    capital: number;
}): number | null;
/** What this lender has left to lend you: that limit less what you owe it, its own spare capital or its year's limit, whichever is less.
 * null: none of them holds it (the first month), or it sells other banks what it cannot keep. */
export declare function lenderRoom(l: { name?: string }): number | null;
/** Each lender now: lending as usual, lending less, stopped or closed; since when (absent: before the record began), why, and when it came back. */
export declare function lendingDesks(s: GameState): LendingDesk[];
export interface LendingDesk { name: string; now: "lending" | "less" | "stopped" | "closed"; since?: number; why?: string; backM?: number;
    /** It has less left for you than its smallest loan: short of capital, at its limit for one borrower, or at its limit for the year. */
    short?: "capital" | "borrower" | "year" }
/** A long-term loan quoted on a building. `bench` is the ten-year rate, or the short rate for a floating loan. */
export interface QuotedLoan { id: string; lender: string; amount: number; ratePct: number; ltv: number; floating: boolean; bench: number }
/**
 * The largest long-term loan on offer on a building of yours (with none, or another's, on the town's middle office
 * building) against the quarter end a year back, or the oldest kept. `by` splits the change in its size, each part the
 * engine's own quote struck again: they add up to the whole.
 */
export declare function bestLoanCompare(s: GameState, parcels: ParcelTable, bbl: string): BestLoanCompare | null;
export interface BestLoanCompare {
    bbl: string; address: string; reference: boolean; value: number; noi: number; idx: number; netWorth: number;
    now: QuotedLoan | null; binding?: string;
    then?: { m: number; value: number; noi: number; idx: number; netWorth: number; loan: QuotedLoan | null };
    by?: { rates: number; building: number; you: number; record: number; lenders: number };
    /** defaults, short payoffs and the like that lenders still count on your record (pricing.rs sponsor_standing) */
    marks?: { now: number; then: number };
}
/** The building your creditors would take on today's figures while your cash is below zero, or null (insolvency.rs next_taken). */
export declare function creditorsNext(s: GameState, parcels: ParcelTable): string | null;
/** Your building loans and the portfolio facility due within so many months, soonest first, with what a maturity today
 * would sign (balloon.rs balloon_ladder, facility.rs renewal_market). */
export declare function loansDue(s: GameState, parcels: ParcelTable, within: number): LoanDue[];
export interface LoanDue {
    /** "": the portfolio facility */
    bbl: string; address: string; lender: string; balance: number; ratePct: number; floating: boolean; dueM: number; workout: boolean;
    /** the new rate is over the limit you set for renewing by itself, so it waits for you: the rise and the limit, in hundredths of a point */
    overLimit?: { jumpBp: number; limitBp: number };
    /** more is owed on the building than it is worth, so no payment is made for you when it falls due */
    overWorth?: { owed: number; worth: number };
    /** null: nobody would lend on it today. `short`: what your cash and credit line must find where the new loan is under what is owed; `feePaid`: whether they can; `cashOut`: what the least this lender lends is over what is owed */
    renew?: { lender: string; ratePct: number; floating: boolean; termM: number; most: number; fee: number; covers: boolean; feePaid: boolean; short: number; cashOut?: number } | null;
    /** what the renewal would take from cash with the income (and the value with it), the value alone or the rates moved: by `fall`, a share, and `points`; `leases`: with every lease that ends by then gone, null where none does */
    ifs?: { noi: number; value: number; rates: number; leases: number | null; fall: number; points: number };
    /** a mezzanine loan is never renewed: whether your cash and credit line could repay it today */
    mezzPaid?: boolean;
}
export declare function concentrationRoom(s: GameState, p: LoanProduct, klass?: string): {
    mult: number;
    capRoom: number;
    why?: string;
};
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
export declare const INTERNAL_PRODUCTS: LoanProduct[];
/** Paper underwritten on a building's income — everything but the land loans, which lend on the dirt. */
export declare const onIncome: (p: LoanProduct) => boolean;
export declare const productById: (id: string) => LoanProduct;
/** Paper written by a firm on the street rather than a desk — today's id, or the old Cordage-sheet form. */
export declare function isPrivatePaper(l: {
    product: string;
    holder?: string;
}): boolean;
/**
 * WHO HOLDS THIS PAPER. A loan's product names a desk, but the balance can sit
 * elsewhere: a construction takeout is written on the "cordage" mini-perm
 * terms while the construction lender that carried the job keeps it. Reading
 * the product's desk named one lender in the arrears notice and another in
 * the workout filing for the same loan, and credited the relationship to a
 * desk that never lent.
 */
export declare const loanLender: (l: {
    holder?: string;
    product: string;
}) => string;
/**
 * DOES THIS NOTE CARRY AN LTV TEST DURING ITS TERM — the paper's own terms
 * (LoanProduct.ltvMaintenance), read through productById so an old save needs
 * no migration; an unknown id falls back to the bank sheet, which tests.
 */
export declare const ltvTested: (loan: {
    product: string;
}) => boolean;
/**
 * THE BALLOON NOTICE WINDOW — the last year before maturity, the window the
 * attention list already calls "balloon due" (sim.ts, cycleDigest.ts, nextDue.ts).
 * Inside it a desk renews its own paper as a matter of course.
 */
export declare const BALLOON_NOTICE_M = 12;
/**
 * The cost of closing a refinancing, as a share of the balance, charged on
 * top of the desk's points.
 * [S~] All-in commercial closing costs run 2-6% of the loan (biz2credit,
 * "Commercial refinance hidden costs"), of which origination is 0.25-5% and title
 * about 0.5% (StackSource 2020, "Typical closing costs for a commercial
 * mortgage"). Net of the points the desk already charges, about one point.
 */
export declare const REFI_FEE = 0.01;
export declare function advanceFactor(s: GameState, lender: string): number;
/**
 * What a table of lenders says of one loan for you (playerquote.rs sheet_terms), as a quote starts from it before the building's
 * own income is read: the rate, the most it lends on the value, the points your credit record adds to the rate (minus where it
 * takes some off), what that loan costs you a year all in, and the coverage the loan must keep once closed (`keepsDSCR` 0 where the lender never tests; the bond
 * lender's floor, since its own level follows the coverage it closes at).
 */
export declare function sheetTerms(s: GameState, product: LoanProduct, klass: string | null, condition: string | null): {
    ratePct: number;
    ltv: number;
    recordPct: number;
    allInPct: number;
    keepsDSCR: number;
    testM: number | null;
};
export declare function underwritingStandards(s: GameState): number;
/** One word for the standards index, for a card or a docket. */
export declare function standardsWord(st: number): string;
/**
 * A DESK'S VIEW OF HOW A CLASS'S VALUES MOVE: volatility and drift, a year,
 * in logs. The local tape weighted by its years against the national record
 * as ten years' worth of prior (a credibility weight); the drift is the
 * measured one capped at expected inflation (an underwriter counts on no
 * appreciation beyond inflation, but does believe a falling market). With no
 * class named, or no tape for it yet, the national record alone.
 */
export declare function deskRiskView(s: GameState, klass?: string): {
    sigma: number;
    mu: number;
    local: boolean;
};
/** Expected loss a year, as a share of the balance, on a loan at advance L held to a balloon in T years (Merton; see deskAdvance). */
export declare function balloonEl(L: number, T: number, sigma: number, mu: number): number;
/** The desk's inputs for one loan: its view of the asset, the coverage barrier, the balance left at the balloon. */
/** What the loss model may be told about one building: its own income yield (NOI ÷ value) and the coupon the loan is underwritten at. */
export interface LossAt {
    yieldPct?: number;
    ratePct?: number;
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
export declare function loanEl(s: GameState, product: LoanProduct, ltv: number, klass?: string, attach?: number): number | undefined;
/** The share of the opening balance still owed at the balloon: interest-only months, then the schedule. */
export declare function balloonLeft(p: LoanProduct, ratePct: number): number;
/**
 * WHAT THIS DESK CHARGES FOR THIS LOAN TODAY, over the benchmark it is
 * written on: pricing.ts liveSpread with the loan's own expected loss. `ltv`
 * defaults to what the desk would advance on the class today.
 */
export declare function productSpread(s: GameState, product: LoanProduct, opts?: {
    ltv?: number;
    klass?: string;
    attach?: number;
}): number;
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
export declare function deskAdvance(s: GameState, product: LoanProduct, klass?: string, attach?: number, at?: LossAt, enough?: (lo: number) => boolean): number;
export declare function statedLtv(s: GameState, product: LoanProduct, klass?: string, condition?: string, street?: boolean, attach?: number, at?: LossAt, over?: number, 
/** only `ltv` is read (quote for the street): the model's search stops once the policy ceiling binds, and `why` may name that partial advance */
ltvOnly?: boolean): {
    ltv: number;
    why: string[];
    solved?: boolean;
};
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
export declare function streetRefiProceeds(s: GameState, value: number, noiYr: number, maxLtv: number, stab?: StabView, only?: string[]): {
    principal: number;
    binding: string;
    lender: string;
    ratePct: number;
    product?: string;
};
export declare function streetInputs(s: GameState, out: unknown[]): void;
/**
 * WHAT A DESK CHARGES A BORROWER WHO IS NOT YOU FOR A LOAN OF THIS SIZE: its
 * coupon at `ltv` of the basis (the loss at that advance, loanEl, through its
 * live spread). A buyer who borrows half the price pays for half the price's
 * risk, not for the most the desk would have written (2026-11-18).
 */
export declare function streetRateAt(s: GameState, product: LoanProduct, ltv: number, klass?: string): number;
/** Whether this desk will look at you at all today. */
export declare function productOpen(s: GameState, p: LoanProduct): boolean;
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
export declare const YM_FLOOR = 0.01;
export declare function prepayPenalty(loan: Loan, month: number, econ: Pick<Econ, "indexRate" | "shortIndex">): number;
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
export declare const OPEN_BEFORE_MATURITY_M = 3;
export declare function streetPrepayPenalty(x: Pick<StreetLoan, "product" | "originM" | "maturityM" | "balance" | "ratePct" | "spread">, month: number, econ: Pick<Econ, "indexRate" | "shortIndex">): number;
/** Balance + break cost to retire a mortgage today. */
/**
 * SENIOR + MEZZ AT THE CLOSING TABLE. Sale, seizure, facility, private
 * takeout and payoff all need the same stack maths — using only `h.loan`
 * left Cordage junior unpaid and leaked conserve.
 */
export declare function stackPayoff(h: Holding, month: number, econ: Pick<Econ, "indexRate" | "shortIndex">): {
    seniorBal: number;
    mezzBal: number;
    balance: number;
    seniorPenalty: number;
    mezzPenalty: number;
    penalty: number;
    due: number;
};
export declare function payOffDue(loan: Loan, month: number, econ: Pick<Econ, "indexRate" | "shortIndex">): {
    balance: number;
    penalty: number;
    due: number;
};
/** What paying `amount` off this building's loan takes today, as `paydownLoan` charges it: `balance` is what comes off the
 *  debt, `penalty` all that is charged on top, `file` the part of it an open default file asks. An amount of the whole
 *  loan or more is `payOffLoan`: the mezzanine loan is paid off with it. */
export declare function paydownDue(s: GameState, bbl: string, amount: number): {
    balance: number;
    penalty: number;
    file: number;
    due: number;
};
/**
 * RETIRE A MORTGAGE WITH CASH (and the line, if needed).
 *
 * The Debt page only offered Refi — so a vacant site with a crumb of land-loan
 * balance left ($26 on a $150M lot) could not be ground-leased, and the error
 * said "pay off the mortgage first" with no button that did it. This is that
 * button: balance plus any prepayment penalty, lien released, fee free and
 * clear for a ground lease or a clean sale.
 */
export declare function payOffLoan(...a: Parameters<typeof payOffLoanUncapped>): ReturnType<typeof payOffLoanUncapped>;
declare function payOffLoanUncapped(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** The mezzanine loan retired by itself: its balance, what its note charges for leaving early and what a default file on
 *  it asks (`payOffDue` of `h.mezz`), from cash and the line. The first loan is unchanged. */
export declare function payOffMezz(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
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
export declare function paydownLoan(...a: Parameters<typeof paydownLoanUncapped>): ReturnType<typeof paydownLoanUncapped>;
declare function paydownLoanUncapped(s: GameState, parcels: ParcelTable, bbl: string, amount: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * DRAW THE LEASE-UP RESERVE — up to `want`, no further than the room left.
 * The advance goes on the loan's balance (tickLoan re-prices the payment from
 * the balance every month) and is booked as borrowing, so the reserve is
 * financed, never minted. With `toCash` false the caller carries the dollars
 * into the month's cash flow itself. Returns what was drawn.
 */
export declare function drawLeaseUpReserve(s: GameState, h: Holding, want: number, toCash?: boolean): number;
/** What the lease-up reserve can still fund on this deed, $. */
export declare function leaseUpRoom(h: Holding | undefined): number;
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
export interface StabView {
    noiYr: number;
    value: number;
}
/**
 * THE STABILISED VIEW a bridge desk underwrites — one place, so buyQuote and
 * the street's acquisition loan cannot invent two answers for the plan.
 */
export declare function stabViewFor(rec: ParcelRecord, econ: Econ, condition: Condition, basis: number, condIdx?: number): StabView | undefined;
export interface Guarantor {
    nw: number;
}
export declare function guarantorCap(g: Guarantor | undefined, p: LoanProduct): number;
export declare function quote(s: GameState, product: LoanProduct, price: number, noiYr: number, klass?: string, street?: boolean, stab?: StabView, condition?: string, guarantor?: Guarantor, appraisal?: number): Quote;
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
export declare function requiredDscr(s: GameState, product: LoanProduct, condition?: string): number;
type Contest = {
    lender: string;
    product: string;
    ratePct: number;
    principal: number;
    room?: number;
};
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
export declare function matchedRate(s: GameState, won: {
    lender: string;
    product: string;
    ratePct: number;
}, quotes: Contest[], amount: number, value: number, klass?: string): number;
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
export declare function noteShutOut(s: GameState, won: {
    lender: string;
    ratePct: number;
}, quotes: {
    lender: string;
    ratePct: number;
    principal: number;
    room?: number;
}[], amount: number): void;
export declare function noteCompetition(s: GameState, won: {
    lender: string;
    product: string;
    ratePct: number;
}, quotes: {
    lender: string;
    product: string;
    ratePct: number;
    principal: number;
    room?: number;
}[], amount: number, value: number, klass?: string): void;
/**
 * EVERY OTHER DESK'S OFFER TO YOU ON THIS BUILDING TODAY: the sheets open to
 * you that lend on what it is (income paper on a building with income, the
 * land desks on dirt), each quoted at your file as `quote` prices it for the
 * player. Only what a different desk would write — the contest a closing is
 * recorded against (noteCompetition).
 */
export declare function playerOffers(s: GameState, chosen: LoanProduct, price: number, noiYr: number, condition?: string, klass?: string, stab?: StabView, guarantor?: Guarantor, spec?: number, appraisal?: number): {
    lender: string;
    product: string;
    ratePct: number;
    principal: number;
}[];
/**
 * YOUR COUPON, MATCHED (BANKING_COMPETITION_PLAN.md step 4): the desk's sheet
 * rate for this loan held to just under the best other desk's offer to you on
 * the same building (matchedRate) — the term sheets a borrower circulates, the
 * same rule the firms and the private owners close at. What the quote screens
 * show and what `originate` signs; `sheetPct` is the desk's own ask.
 */
export declare function playerRate(s: GameState, product: LoanProduct, sheetPct: number, amount: number, price: number, noiYr: number, condition?: string, klass?: string, stab?: StabView, guarantor?: Guarantor, spec?: number, appraisal?: number): {
    ratePct: number;
    sheetPct: number;
    offers: ReturnType<typeof playerOffers>;
};
export declare function originate(s: GameState, product: LoanProduct, price: number, noiYr: number, lev?: number, condition?: string, klass?: string, stab?: StabView, guarantor?: Guarantor, spec?: number, appraisal?: number): Loan | null;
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
export declare const COVENANT_TRAIL_M = 12;
export declare const COVENANT_TEST_EVERY_M = 3;
/** Mar, Jun, Sep, Dec (month 0 is January). */
export declare function covenantTestMonth(m: number): boolean;
/** The NOI the coverage covenant reads: the deed's trailing twelve months as booked. */
export declare function covenantNoiYr(s: GameState, rec: ParcelRecord, h: Holding): number;
export declare function dscr(rec: ParcelRecord, s: GameState, h: Holding): number | null;
export declare function lenderValue(s: GameState, rec: ParcelRecord, h: Holding, parcels: ParcelTable): number;
/** What the lender's next yearly appraisal would come to at today's value (playerloans.rs next_lender_value). */
export declare function nextLenderValue(s: GameState, rec: ParcelRecord, h: Holding, parcels: ParcelTable): number;
/**
 * The loan's tests in the year ahead, each on its own month's figures (month/loantest.rs): `firstM`, the first test it
 * meets, passed or not; `fails`, the first it would fail, with what is paid to pass it (`need` 0: no paydown would). `also`:
 * the other limit the loan is over by then, where `need` pays for both. `rateUp`: `need` with a floating rate 0.25 points higher.
 */
export interface LoanTestAhead {
    firstM: number | null;
    fails: { kind: "DSCR" | "LTV"; testM: number; need: number; at: number; limit: number; also?: { kind: "DSCR" | "LTV"; at: number; limit: number }; rateUp?: number } | null;
    /** Principal every test of this loan has taken so far. */
    paid?: number;
}
export declare function loanTestAhead(rec: ParcelRecord, s: GameState, h: Holding, parcels: ParcelTable): LoanTestAhead | null;
export declare function ltv(rec: ParcelRecord, s: GameState, h: Holding, parcels: ParcelTable): number | null;
/**
 * Principal a sponsor must inject to put covenants back onside — the named
 * equity-cure amount. Same maths the monthly cure cheque uses, so a workout
 * file never asks for a flat "12% of balance" when the real gap is smaller
 * (or larger).
 */
export declare function equityCureNeed(rec: ParcelRecord, s: GameState, h: Holding, parcels: ParcelTable, opts?: {
    coverage?: boolean;
}): number;
export declare function tickLoan(s: GameState, parcels: ParcelTable, rec: ParcelRecord | null, h: Holding, assetCF: number, paid?: {
    principal: number;
}): number;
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
export declare function mezzQuote(s: GameState, parcels: ParcelTable, bbl: string): MezzQuote;
export declare function placeMezz(...a: Parameters<typeof placeMezzUncapped>): ReturnType<typeof placeMezzUncapped>;
declare function placeMezzUncapped(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * The term of the rate cap a floating borrower buys, months.
 * [S~] Chatham Financial ("What is an interest rate cap"; "Springing interest
 * rate cap requirements"): the cap is matched to the bridge loan's initial term,
 * typically two or three years; 36 months is the three-year case.
 */
export declare const CAP_TERM_M = 36;
/** What the next cap on this loan costs today (ratecap.rs): its price moves with rates. */
export declare function rateCapCost(s: GameState, loan: Loan): number;
export declare function buyRateCap(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
};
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
    /** The rate and everything else the loan costs you a year (`over`): loans are ranked on it. */
    allInPct: number;
    over?: LoanOver;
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
    /** The coverage this lender sizes to: the least it wants when the loan closes. */
    minDSCR: number;
    /** The coverage the loan must keep once closed, at the most it lends (shared/debt.ts coverageKept for less). 0: never tested. */
    keepsDSCR: number;
    /** The most coverage it asks a loan to keep, however small the loan. */
    agreedDSCR: number;
    /** Months between those tests; absent, every quarter. */
    testM?: number;
    binding: string;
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
    /** The share of the loan its rate cap costs today, 0 on a fixed rate. */
    capShare: number;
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
export declare function collateralHaircut(h: Holding, month: number, econ?: Econ, rec?: ParcelRecord): {
    mult: number;
    why?: string;
};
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
export declare const REFI_SEASON_M = 6;
/**
 * WHO WAITS FOR THE SEASONING. Banks, life companies and the agencies value an
 * unseasoned refinance at what was paid; transitional and private paper (the
 * debt fund's bridge, mezzanine, hard money) lends on the appraisal the next
 * month — it underwrites the business plan, and charges for it in its own
 * advance and coupon [S~: "no-seasoning" cash-out refinances are offered by
 * private and DSCR lenders, typically at lower LTV and higher rates (lender
 * guides, 2024-26)].
 */
export declare function collateralFor(p: LoanProduct, c: {
    value: number;
    costCap?: number;
}): number;
export declare function debtCollateral(s: GameState, parcels: ParcelTable, h: Holding, rec: ParcelRecord): {
    value: number;
    noi: number;
    vacantDirt: boolean;
    quoteClass: string;
    hair: {
        mult: number;
        why?: string;
    };
    stab: StabView | undefined;
    /** Inside REFI_SEASON_M of a purchase: what the owner paid, the most a seasoning desk will value it at (collateralFor). */
    costCap?: number;
};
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
export declare const PLAN_CREDIT_M = 36;
export declare const PLAN_FADE_M = 24;
export declare function planStartM(h: Holding): number;
export declare function seasonPlan(plan: StabView, ageM: number): StabView | undefined;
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
export declare function balloonLadder(s: GameState, parcels: ParcelTable, h: Holding, rec: ParcelRecord, balance: number): {
    ladder: LoanProduct[];
    fee: number;
    pick: {
        p: LoanProduct;
        qd: {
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
        };
    } | null;
    product: LoanProduct;
    qd: {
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
    };
    guarantor: Guarantor;
    clears: boolean;
    value: number;
    noi: number;
    vacantDirt: boolean;
    quoteClass: string;
    hair: {
        mult: number;
        why?: string;
    };
    stab: StabView | undefined;
};
/** The strike a cap bought today carries: a point over the index the loan floats on. */
export declare function capStrikeFor(s: GameState, loan: Loan): number;
/**
 * A PLEDGED DEED IS REFINANCED OUT OF THE POOL AT THE CLOSING (2026-10-12).
 * The new lender's proceeds pay the facility its release price at the same
 * table, the way a sale of a pledged deed already does — a sponsor does not
 * need the release cheque in the bank first. At the pool's minimum a single
 * release would leave the facility under-collateralised, so the takeout has to
 * repay the whole line, which frees every deed in it.
 */
export declare function refiFacilityRelease(s: GameState, parcels: ParcelTable, bbl: string): {
    price: number;
    unwind: boolean;
} | null;
/**
 * WHAT A REFINANCE COSTS AT THE TABLE — one sum for the card and the closing.
 * The closing fee runs on the larger of the new loan and the stack it retires;
 * points and the rate cap on the new principal; prepayment on the old paper.
 */
export declare function refiCost(s: GameState, h: Holding, product: LoanProduct, principal: number): {
    fee: number;
    points: number;
    penalty: number;
    capPremium: number;
};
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
export declare function noOpRefi(s: GameState, parcels: ParcelTable, h: Holding, product: LoanProduct, principal: number, ratePct: number): string | null;
export declare function refiQuotes(s: GameState, parcels: ParcelTable, bbl: string): {
    quotes: RefiQuote[];
    value: number;
    payoff: number;
};
export declare function refinance(...a: Parameters<typeof refinanceUncapped>): ReturnType<typeof refinanceUncapped>;
declare function refinanceUncapped(s: GameState, parcels: ParcelTable, bbl: string, productId: string, lev?: number): {
    s: GameState;
    err?: string;
};
/** For the Rust port (tools/rs-tables.mjs): the desks' risk model's constants, read where they are defined. */
export declare const DEBT_K: {
    NATIONAL_PROPERTY_VOL: number;
    PRIOR_YEARS: number;
    RECOVERY: number;
    IDIO_VOL: number;
    NATIONAL_LAND_VOL: number;
    REPAIRS_HOLDBACK: number;
    PSEUDO: number;
};
