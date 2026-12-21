import { CAP_PREMIUM_PCT, capPremiumOn } from "@/shared/debt";
export { CAP_PREMIUM_PCT, capPremiumOn };
// THE PAYMENT ARITHMETIC, ONCE.
//
// The level-payment annuity and the interest-only/amortising recast were
// written out by hand in eleven places — tickLoan, the equity cure, the
// partial paydown, both balloon branches, the workout cure, both extension
// paths, the purchase close and the facility (which kept its own private copy
// of the annuity). Each copy rounded a little differently and two of them
// recut on the ORIGINAL amortisation rather than what was left of it, so the
// same loan had a different payment depending on which door it last came
// through, until tickLoan overwrote it the next month. One quantity, one
// function. This module imports nothing so every debt file can use it.

/** Level monthly payment on a fully amortising loan. A zero rate is straight-line, not NaN. */
export function monthlyPayment(principal: number, ratePct: number, years: number): number {
  const i = ratePct / 100 / 12;
  const n = Math.max(1, years * 12);
  if (i <= 0) return principal / n;
  return (principal * i) / (1 - Math.pow(1 + i, -n));
}

/**
 * THIS MONTH'S CHEQUE. Interest-only rounds UP (rounding down let the balance
 * creep upward a few cents a month forever — see tickLoan); amortising paper
 * is the level payment over the years given.
 */
export function scheduledPayment(balance: number, ratePct: number, io: boolean, amortYears: number): number {
  return io
    ? Math.ceil((balance * ratePct) / 100 / 12)
    : Math.round(monthlyPayment(balance, ratePct, amortYears));
}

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
 * Given the balance at the end of month, recast the next cheque. The last
 * IO cheque is due on ioUntilM. Only instalments since then consume the
 * quoted amortisation period (at least a year left on a recast). This holds
 * through any paydown, cure or reprice. This is the rule tickLoan applies every
 * month; every other path that changes a balance or a coupon now applies the
 * same one, so the payment a news line quotes is the payment that is charged.
 */
export function recastPayment(loan: Amortising, month: number): number {
  const io = month < loan.ioUntilM;
  const paid = Math.max(0, month - Math.max(loan.originM, loan.ioUntilM));
  const yearsLeft = Math.max(1, loan.amortYears - paid / 12);
  loan.monthlyPmt = scheduledPayment(loan.balance, loan.ratePct, io, yearsLeft);
  return loan.monthlyPmt;
}

/** Opening balance and each subsequent balance through the final regular
 * payment, before any balloon payoff. Hold the current rate constant. */
export function balancePath(loan: Amortising & { maturityM: number }, month: number) {
  const x = { ...loan };
  const out = [x.balance];
  for (let due = month + 1; due <= x.maturityM && out.length <= 480; due++) {
    recastPayment(x, due - 1);
    const interest = (x.balance * x.ratePct) / 100 / 12;
    const principal = due <= x.ioUntilM ? 0 : Math.max(0, x.monthlyPmt - interest);
    x.balance = Math.max(0, x.balance - principal);
    out.push(x.balance);
  }
  return out;
}

// the cap's price lives in src/shared/debt.ts
