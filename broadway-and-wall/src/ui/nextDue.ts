import { movedFrom, whenDue } from "@/ui/workoutDate";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { loiNeedsPrincipal } from "@/iface/gen/leasing";
import { buyerFailed } from "@/ui/saleClose";
import { loanName, loanTests, testLine, worthSaying } from "@/state/moneyAhead";

/**
 * THE NEXT CLOCK.
 *
 * This is a game of deadlines — a contract you must fund, a letter that lapses,
 * a balloon, a lender's filing date — and the status bar showed none of them.
 * They sat on the docket sorted by kind, not by when. This is the one nearest
 * hard date across all of them, read straight off the state the engine acts
 * on (no second copy of any date), and the attention key that opens it.
 *
 * Only dates that cost something when missed. A balloon that rolls on its own
 * still counts: a rollover at the day's terms is a decision you are making by
 * not making one.
 */
export type NextDue = { m: number; what: string; title: string; key?: string; bbl?: string };

export function nextDue(g: GameState, parcels: ParcelTable | null): NextDue | null {
  const addr = (b: string) => parcels?.[b]?.address ?? b;
  const out: NextDue[] = [];
  for (const t of Object.values(g.talks ?? {})) {
    if (t.agreed && t.closeByM !== undefined) {
      out.push({ m: t.closeByM - 1, what: "Closing", title: `Close on ${addr(t.bbl)} by ${monthLabel(t.closeByM - 1)} or forfeit the deposit.`, key: `contract:${t.bbl}`, bbl: t.bbl });
    }
  }
  for (const l of g.lois) {
    if (!loiNeedsPrincipal(g, l)) continue;
    out.push({ m: l.expiresM - 1, what: "LOI", title: `Answer the LOI from ${l.name} at ${addr(l.bbl)} by ${monthLabel(l.expiresM - 1)}.`, key: `loi:${l.id}`, bbl: l.bbl });
  }
  for (const h of Object.values(g.holdings)) {
    const o = h.sale?.offer;
    if (o && !(o.contract && !o.held) && !buyerFailed(g, o)) {
      out.push({ m: o.expiresM, what: "Offer", title: `${o.contract ? "Failed closing at" : "Offer on"} ${addr(h.bbl)} ${o.contract ? "ends" : "expires"} ${monthLabel(o.expiresM)}.`, key: `offer:${h.bbl}:${o.price}`, bbl: h.bbl });
    }
    if (h.loan && h.loan.maturityM - g.month <= 12) {
      out.push({ m: h.loan.maturityM, what: "Loan", title: `Loan on ${addr(h.bbl)} due ${monthLabel(h.loan.maturityM)}.`, bbl: h.bbl });
    }
  }
  if (g.facility && g.facility.maturityM - g.month <= 12) {
    out.push({ m: g.facility.maturityM, what: "Loan", title: `Portfolio facility with ${g.facility.lender} due ${monthLabel(g.facility.maturityM)}.` });
  }
  // a test that takes cash (click count 3): a loan 11 months off showed here, and a $166K test next month did not
  if (parcels && !g.noAutoCure) for (const t of loanTests(g, parcels).filter(worthSaying)) out.push({ m: t.testM, what: "Loan test", title: `${testLine(t, loanName(t.bbl, addr))}.`, key: `loan-test:${t.bbl}`, bbl: g.holdings[t.bbl] ? t.bbl : undefined });
  for (const w of Object.values(g.workouts ?? {})) {
    const { m } = whenDue(g, w);
    if (m !== null) out.push({ m, what: w.stage === "foreclosure" ? "Auction" : "Lender", title: w.stage === "foreclosure" ? `${w.lender} auctions ${addr(w.bbl)} in ${monthLabel(m)}${movedFrom(w)}.` : w.stage === "forbearance" ? `Loan on ${addr(w.bbl)} extended to ${monthLabel(m)}.` : `${w.lender} can file for foreclosure on ${addr(w.bbl)} from ${monthLabel(m)}.`, bbl: w.bbl });
  }
  const live = out.filter((d) => d.m >= g.month).sort((a, b) => a.m - b.m);
  return live[0] ?? null;
}
