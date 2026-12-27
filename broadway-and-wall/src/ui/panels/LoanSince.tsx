import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { PRODUCTS } from "@/shared/debt";
import { loanSinceAgreed } from "@/iface/gen/actions";
import { loanTerm } from "@/ui/panels/purchaseTerms";
import { useNativeReads } from "@/state/nativeReads";

/** What can move a loan quoted today before the closing. */
export const LOAN_MOVES = "Loans are not locked until you close. Rates, NOI, the appraisal, your net worth or the lender's limits can change them.";

/**
 * UNDER CONTRACT: what has moved the picked loan since the price was agreed, with the figures, and the cheapest one that is
 * no longer offered; then what can still move them. `lends`: whether a lender still offers a loan on it.
 */
export function LoanSince({ game, parcels, bbl, picked, lends }: { game: GameState; parcels: ParcelTable; bbl: string; picked: string; lends: (id: string) => boolean }) {
  useNativeReads();
  const agreed = game.talks?.[bbl]?.loans ?? [];
  const gone = agreed.filter((l) => !lends(l.product)).sort((a, b) => a.ratePct - b.ratePct)[0]?.product;
  const said = [picked, ...(gone && gone !== picked ? [gone] : [])].map((id) => ({ id, say: id === "cash" ? null : loanSinceAgreed(game, parcels, bbl, id) })).filter((x) => x.say);
  return <>
    {said.map((x) => {
      const p = PRODUCTS.find((q) => q.id === x.id)!;
      return <div key={x.id} className="pf-buy-small pf-warn">{p.lender}, {loanTerm(p)}, {p.amortYears} yr amort: {x.say}</div>;
    })}
    {picked !== "cash" && <div className="pf-buy-small">{LOAN_MOVES}</div>}
  </>;
}
