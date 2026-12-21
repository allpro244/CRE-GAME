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
/** Next payment on the end-of-month balance. The last IO cheque is due
 * on ioUntilM. Only subsequent months consume the quoted amortisation. */
export declare function recastPayment(loan: Amortising, month: number): number;
