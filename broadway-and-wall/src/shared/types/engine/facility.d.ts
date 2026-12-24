import { RELEASE_PREMIUM, FACILITY_MIN_ASSETS } from "@/shared/facility";
export { RELEASE_PREMIUM, FACILITY_MIN_ASSETS };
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
import type { GameState, Holding } from "./types";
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
export declare function facilityPmt(principal: number, ratePct: number, ioMLeft: number, amortYears: number): number;
/** The same payment per dollar of balance, unrounded — what the coverage test solves against. */
export declare function facilityPmtPerDollar(ratePct: number, ioMLeft: number, amortYears: number): number;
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
export declare function facilityDrawTerms(draw: number, ratePct: number, ioMLeft: number, amortYears: number, noi: number, value: number): {
    monthlyPmt: number;
    annualDs: number;
    dscr: number;
    ltv: number;
};
/** How long a breach can run before the facility is accelerated. */
export declare const FACILITY_CURE_M = 12;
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
export declare function poolQuality(s: GameState, parcels: ParcelTable, bbls: string[]): {
    score: number;
    hhiValue: number;
    hhiClass: number;
    classes: number;
    value: number;
    noi: number;
    why: string;
};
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
    advance: number;
    spreadCut: number;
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
export declare function facilityQuotes(s: GameState, parcels: ParcelTable, bbls: string[]): FacilityQuote[];
/**
 * SIGN IT. The proceeds clear every mortgage on the pledged deeds, the fees
 * and the prepayment penalties come off the top, and whatever is left is
 * yours.
 *
 * `lev` is the dial: a borrower is not obliged to draw the whole base, and on
 * a facility the sensible ones do not — the covenant is tested against what
 * you drew, so the room you leave is the room you have when the market turns.
 */
export declare function openFacility(s: GameState, parcels: ParcelTable, bbls: string[], productId: string, lev?: number): {
    s: GameState;
    err?: string;
};
/** A pledged building's share of the balance, allocated by value. */
export declare function allocatedAmount(s: GameState, parcels: ParcelTable, bbl: string): number;
/**
 * WHAT IT COSTS TO TAKE A BUILDING BACK OUT. The allocated share at the
 * release premium — and the balance comes down by what you pay, so a release
 * is a paydown and not a fee. The premium is the part that hurts: you are
 * repaying more than the building was carrying, so every release deleverages
 * the pool and leaves you with less debt than you wanted on the buildings you
 * kept. That asymmetry is the clause working as intended.
 */
export declare function releaseCost(s: GameState, parcels: ParcelTable, bbl: string): number;
/** Take a deed out of the pool by paying the release price in cash. */
export declare function releaseFromFacility(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
};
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
export declare function refinanceFacility(s: GameState, parcels: ParcelTable, productId: string, lev?: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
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
export declare function repayFacility(s: GameState, amount: number, parcels?: ParcelTable, useLine?: boolean): {
    s: GameState;
    err?: string;
};
/** Pool coverage and leverage as the lender tests them, for the covenant and the screen. */
export declare function facilityMetrics(s: GameState, parcels: ParcelTable): {
    value: number;
    noi: number;
    dscr: number | null;
    ltv: number | null;
    debtYield: number | null;
    annualDs: number;
};
/** The paydown that passes both of the pool's tests as they read today; 0 where it passes them. */
export declare function facilityCureNeed(s: GameState, parcels: ParcelTable): number;
/**
 * ONE MONTH OF THE FACILITY. The same shape as `tickLoan` and deliberately so —
 * a payment, a covenant test, an equity cure, a sweep, and an acceleration at
 * the end of the road — because a borrower should not have to learn two sets of
 * rules, and because the pool version of each of those is the interesting half
 * of what a facility does to you.
 */
export declare function tickFacility(s: GameState, parcels: ParcelTable): number;
/** Every building the facility has a lien on, for the panels that need to say so. */
export declare function pledged(s: GameState, bbl: string): boolean;
/** Which buildings can go into a pool today: owned, standing, and not in a workout. */
export declare function pledgeable(s: GameState, parcels: ParcelTable): {
    bbl: string;
    rec: ParcelRecord;
    h: Holding;
    value: number;
    loan: number;
}[];
/** A one-line description of where the facility stands, for the top of the page. */
export declare function facilityStatus(s: GameState, parcels: ParcelTable): string;
