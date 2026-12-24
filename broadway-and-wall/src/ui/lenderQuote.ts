import type { BuiltClass, GameState, Lender } from "@/shared/engineTypes";
import { PRODUCTS } from "@/shared/debt";
import { advanceFactor, onIncome, productSpread, relDiscount, statedLtv, windowOpen } from "@/iface/gen/debt";
import { bankRatePct } from "@/iface/gen/pricing";
import { shortIndexOf } from "@/iface/gen/market";
import { stayingPower } from "@/iface/gen/lenders";
import { cityLoanBook } from "@/iface/gen/loanbook";
import type { ParcelTable } from "@/data/types";
import { derive } from "@/ui/derive";
import { loanWords } from "@/ui/panels/purchaseTerms";

/** What you owe each lender today, by name: its loans of yours on the city's book, not its own total, which is struck at month end. */
export const owedTo = (game: GameState, parcels: ParcelTable): Map<string, number> => derive(game, "owedTo", () => {
  const m = new Map<string, number>();
  for (const x of cityLoanBook(game, parcels)) if (x.borrower === "player") m.set(x.holder, (m.get(x.holder) ?? 0) + x.balance);
  return m;
}, [parcels]);

/**
 * THE ONE LOAN A LENDER IS QUOTED BY, on every table of lenders: its cheapest first mortgage on a leased building that
 * is open today (on `use`, where a page is about one), at your rate, and the most it advances after its own cut. A
 * lender that only lends on land is quoted by that. Null when it is making none.
 */
export function lenderQuote(game: GameState, l: Lender, use?: BuiltClass) {
  if (l.failedM !== undefined || stayingPower(game, l).word === "closed") return null;
  const open = PRODUCTS.filter((p) => p.lender === l.name && !p.mezz && windowOpen(game, p));
  const income = open.filter((p) => onIncome(p) && (!use || !p.classes || p.classes.includes(use)));
  const e = game.econ;
  const [best] = (income.length || use ? income : open)
    .map((p) => ({ p, rate: bankRatePct(p.floating ? shortIndexOf(e) : e.indexRate, productSpread(game, p), { rel: relDiscount(game, p) }) }))
    .sort((a, b) => a.rate - b.rate);
  if (!best) return null;
  const { p, rate } = best, land = !onIncome(p);
  const kind = use ?? (p.classes?.[0] as BuiltClass | undefined) ?? "office";
  return {
    p, rate, land,
    ltv: statedLtv(game, p, kind, "standard").ltv * advanceFactor(game, l.name),
    words: `${loanWords(p)}${land ? ", land" : ""}${p.classes ? ", apartments only" : ""}`,
  };
}
