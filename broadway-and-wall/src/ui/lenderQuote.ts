import type { BuiltClass, GameState, Lender } from "@/shared/engineTypes";
import { PRODUCTS } from "@/shared/debt";
import type { LoanProduct } from "@/iface/gen/debt";
import { onIncome, sheetTerms, windowOpen } from "@/iface/gen/debt";
import { stayingPower } from "@/iface/gen/lenders";
import { cityLoanBook } from "@/iface/gen/loanbook";
import type { ParcelTable } from "@/data/types";
import { derive } from "@/ui/derive";
import { loanWords } from "@/ui/panels/purchaseTerms";

/** What you owe each lender today, by name: its loans of yours on the city's book, the parts it sold other banks with them, not its own total, which is struck at month end. */
export const owedTo = (game: GameState, parcels: ParcelTable): Map<string, number> => derive(game, "owedTo", () => {
  const m = new Map<string, number>();
  for (const x of cityLoanBook(game, parcels)) if (x.borrower === "player") m.set(x.holder, (m.get(x.holder) ?? 0) + (x.owed ?? x.balance));
  return m;
}, [parcels]);

/** A loan's rate and most it lends for you, on a building in standard repair: of the page's kind, else of the one it lends on, else an office. */
export const termsOf = (game: GameState, p: LoanProduct, use?: BuiltClass) =>
  onIncome(p) ? sheetTerms(game, p, use ?? p.classes?.[0] ?? "office", "standard") : sheetTerms(game, p, null, null);

/**
 * THE ONE LOAN A LENDER IS QUOTED BY, on every table of lenders: its cheapest first mortgage, all in, on a leased building that
 * is open today (on `use`, where a page is about one), at your rate, and the most it lends you. A
 * lender that only lends on land is quoted by that. Null when it is making none.
 */
export function lenderQuote(game: GameState, l: Lender, use?: BuiltClass) {
  if (l.failedM !== undefined || stayingPower(game, l).word === "closed") return null;
  const open = PRODUCTS.filter((p) => p.lender === l.name && !p.mezz && windowOpen(game, p));
  const income = open.filter((p) => onIncome(p) && (!use || !p.classes || p.classes.includes(use)));
  const [best] = (income.length || use ? income : open).map((p) => ({ p, t: termsOf(game, p, use) })).sort((a, b) => a.t.allInPct - b.t.allInPct);
  if (!best) return null;
  const { p, t } = best, land = !onIncome(p);
  return {
    p, rate: t.ratePct, allIn: t.allInPct, land,
    ltv: t.ltv,
    words: `${loanWords(p)}${land ? ", land" : ""}${p.classes ? ", apartments only" : ""}`,
  };
}
