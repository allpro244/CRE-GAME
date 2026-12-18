import { CAP_PREMIUM_PCT, capPremiumOn } from "@/shared/debt";
export { CAP_PREMIUM_PCT, capPremiumOn };
/** Level monthly payment on a fully amortising loan. A zero rate is straight-line, not NaN. */
export declare function monthlyPayment(principal: number, ratePct: number, years: number): number;
/**
 * THIS MONTH'S CHEQUE. Interest-only rounds UP (rounding down let the balance
 * creep upward a few cents a month forever — see tickLoan); amortising paper
 * is the level payment over the years given.
 */
export declare function scheduledPayment(balance: number, ratePct: number, io: boolean, amortYears: number): number;
/** The shape of a loan this needs — `Loan` in types.ts satisfies it. */
export interface Amortising {
    balance: number;
    ratePct: number;
    ioUntilM: number;
    amortYears: number;
    originM: number;
    monthlyPmt: number;
}
/**
 * RE-CUT THE PAYMENT ON WHAT IS LEFT. Interest-only until `ioUntilM`, then the
 * level payment over the amortisation REMAINING since origination (never less
 * than a year) — which reproduces the schedule a level-payment loan follows
 * through any paydown, cure or reprice. This is the rule tickLoan applies every
 * month; every other path that changes a balance or a coupon now applies the
 * same one, so the payment a news line quotes is the payment that is charged.
 */
export declare function recastPayment(loan: Amortising, month: number): number;
