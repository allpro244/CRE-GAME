/**
 * WHAT A LENDER CHARGES ON TOP OF A PAYOFF, IN ITS OWN WORDS. The engine gives one figure (`payOffDue`'s `penalty`): the
 * prepayment penalty and what an open default file asks. The loan carries the file's part (`fileDue`), so the page can
 * name each. The words are the engine's (facility.rs charge_words).
 */
import type { Holding, Loan } from "@/shared/engineTypes";

/** The default file's part of what is charged on these loans. */
export const fileDue = (...loans: (Loan | null | undefined)[]): number => loans.reduce((n, l) => n + (l && l.balance > 0 ? l.fileDue ?? 0 : 0), 0);
export const fileDueOn = (h: Pick<Holding, "loan" | "mezz">): number => fileDue(h.loan, h.mezz);
export const chargeWords = (charged: number, file: number): string =>
  !(file > 0) ? "prepayment penalty" : charged > file ? "prepayment penalty and default charges" : "default charges";
/** The same to open a row or a sentence. */
export const chargeLabel = (charged: number, file: number): string => { const w = chargeWords(charged, file); return w[0].toUpperCase() + w.slice(1); };
