import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { loiNeedsPrincipal } from "@/iface/gen/leasing";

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
      out.push({ m: t.closeByM - 1, what: "Purchase", title: `Close the purchase of ${addr(t.bbl)} by ${monthLabel(t.closeByM - 1)}. After that the deposit is lost.`, key: `contract:${t.bbl}`, bbl: t.bbl });
    }
  }
  for (const l of g.lois) {
    if (!loiNeedsPrincipal(g, l)) continue;
    out.push({ m: l.expiresM - 1, what: "Letter", title: `Answer the letter from ${l.name} at ${addr(l.bbl)} by ${monthLabel(l.expiresM - 1)}.`, key: `loi:${l.id}`, bbl: l.bbl });
  }
  for (const h of Object.values(g.holdings)) {
    const o = h.sale?.offer;
    if (o && !(o.contract && !o.held)) {
      out.push({ m: o.expiresM, what: "Offer", title: `The offer for ${addr(h.bbl)} lapses in ${monthLabel(o.expiresM)}.`, key: `offer:${h.bbl}:${o.price}`, bbl: h.bbl });
    }
    if (h.loan && h.loan.maturityM - g.month <= 12) {
      out.push({ m: h.loan.maturityM, what: "Loan", title: `The loan on ${addr(h.bbl)} is due in ${monthLabel(h.loan.maturityM)}.`, bbl: h.bbl });
    }
    if (h.mezz && h.mezz.balance > 0 && h.mezz.maturityM - g.month <= 12) {
      out.push({ m: h.mezz.maturityM, what: "Loan", title: `The mezzanine loan on ${addr(h.bbl)} is due in ${monthLabel(h.mezz.maturityM)}.`, bbl: h.bbl });
    }
  }
  if (g.facility && g.facility.maturityM - g.month <= 12) {
    out.push({ m: g.facility.maturityM, what: "Loan", title: `The portfolio facility from ${g.facility.lender} is due in ${monthLabel(g.facility.maturityM)}.` });
  }
  for (const w of Object.values(g.workouts ?? {})) {
    out.push({ m: w.decideM, what: w.stage === "foreclosure" ? "Auction" : "Lender", title: `${w.lender} ${w.stage === "foreclosure" ? "sells" : "decides what happens to"} ${addr(w.bbl)} in ${monthLabel(w.decideM)}.`, bbl: w.bbl });
  }
  const live = out.filter((d) => d.m >= g.month).sort((a, b) => a.m - b.m);
  return live[0] ?? null;
}
