/**
 * WHAT A LENDER CHARGES ON TOP OF A PAYOFF, IN ITS OWN WORDS. The engine gives one figure (`payOffDue`'s `penalty`): the
 * prepayment penalty and what an open default file asks. The loan carries the file's part (`fileDue`), so the page can
 * name each. The words are the engine's (facility.rs charge_words).
 */
import type { Holding, Loan } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { balancePath } from "@/shared/amortize";

/** The default file's part of what is charged on these loans. */
export const fileDue = (...loans: (Loan | null | undefined)[]): number => loans.reduce((n, l) => n + (l && l.balance > 0 ? l.fileDue ?? 0 : 0), 0);
export const fileDueOn = (h: Pick<Holding, "loan" | "mezz">): number => fileDue(h.loan, h.mezz);
export const chargeWords = (charged: number, file: number): string =>
  !(file > 0) ? "prepayment penalty" : charged > file ? "prepayment penalty and default charges" : "default charges";
/** The same to open a row or a sentence. */
export const chargeLabel = (charged: number, file: number): string => { const w = chargeWords(charged, file); return w[0].toUpperCase() + w.slice(1); };

/** "IO to May 2027", or "IO" where the loan falls due first: one that never pays down printed a date years after it was due. */
export const ioWords = (l: { ioUntilM: number; maturityM: number }, month: number): string =>
  month >= l.ioUntilM ? "" : l.ioUntilM >= l.maturityM ? "IO" : `IO to ${monthLabel(l.ioUntilM)}`;

/** What is left to repay on the day a loan falls due, at today's rate and with every payment made: not what is owed today. */
export const balloonOf = (l: Parameters<typeof balancePath>[0], month: number): number => balancePath(l, month).at(-1) ?? l.balance;

/** Today's income over this loan's own payment, to set beside its own minimum. A mezzanine loan's payment is not in a mortgage's
 *  test: with it a loan at 2.31x read "0.79x, below min 1.15x". */
export const inPlaceCover = (l: Loan | null | undefined, noiYr: number): number | null => (l && l.monthlyPmt > 0 ? noiYr / (l.monthlyPmt * 12) : null);
