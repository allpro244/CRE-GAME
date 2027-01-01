import type { ParcelTable } from "@/data/types";
import type { GameState } from "@/shared/engineTypes";
import { cityLoanBook, type BookLoan } from "@/iface/gen/loanbook";
import { locRate } from "@/iface/gen/credit";
import { facilityMetrics } from "@/iface/gen/facility";
import { firmShort } from "@/iface/gen/firm";
import { assetGrade } from "@/iface/gen/rivals";
import { lenderValue } from "@/iface/gen/debt";
import { assetValue, resolveRec } from "@/iface/gen/value";
import { fileWord } from "@/ui/workoutDate";

/** One loan on a lender's list. `bbl` is absent on the two that stand on no one building: a portfolio facility and a credit line. */
export type StatementRow = {
  key: string; kind: BookLoan["kind"]; bbl?: string;
  place: string; sub?: string;
  borrower: string; yours: boolean;
  balance: number; /** all that is owed on a loan of yours, the parts its lender sold with it */ owed: number; rate: number | null; matM: number | null; ltv: number | null;
  status: string; bad: boolean;
};

/**
 * EVERY LOAN A LENDER HOLDS, one row each, off the same book its balance sheet adds up (loanbook.ts cityLoanBook), so the
 * rows sum to its total. Yours first, then the largest. The book has the holder's own share of a loan, its rate, its date
 * and how it is paying; what the building is worth is read here.
 */
export function bankStatement(game: GameState, parcels: ParcelTable, lenderName: string): StatementRow[] {
  const placeOf = (bbl: string) => resolveRec(parcels, game, bbl)?.address ?? bbl;
  const rows = cityLoanBook(game, parcels).filter((x) => x.holder === lenderName).map((x, i): StatementRow => {
    const yours = x.borrower === "player";
    const row = {
      key: `${x.kind}:${x.borrower}:${x.bbl ?? i}`, kind: x.kind, bbl: x.bbl, place: x.bbl ? placeOf(x.bbl) : "",
      borrower: yours ? firmShort(game) : x.name ?? "", yours, balance: x.balance, owed: x.owed ?? x.balance,
      rate: x.ratePct ?? null, matM: x.maturityM ?? null, ltv: null, status: x.status, bad: x.status !== "current",
    };
    if (x.kind === "line") return { ...row, place: "Line of credit", rate: yours ? locRate(game) : row.rate };
    if (x.kind === "facility") {
      const f = game.facility!, ltv = facilityMetrics(game, parcels).ltv;
      return { ...row, place: "Portfolio facility", sub: `${f.bbls.length} buildings`, ltv, status: x.status === "watch" ? "swept" : x.status };
    }
    if (x.kind === "construction") return { ...row, sub: "Construction", matM: yours ? game.developments[x.bbl!]?.deliverM ?? null : null, status: x.status === "current" ? "construction" : x.status };
    if (yours) {
      // the lender's own appraisal, which its test and the Debt page read
      const h = game.holdings[x.bbl!], rec = h ? resolveRec(parcels, game, x.bbl!) : null;
      const v = h && rec ? lenderValue(game, rec, h, parcels) : 0, first = h?.loan?.balance ?? 0;
      // a mezzanine loan is behind the first one: its loan to value has both
      if (x.kind === "mezz") return { ...row, sub: "Mezzanine", ltv: v > 0 ? (first + x.balance) / v : null, status: game.workouts?.[x.bbl!]?.junior ? fileWord(game.workouts[x.bbl!]) : row.status };
      const file = game.workouts?.[x.bbl!];
      return { ...row, ltv: v > 0 ? row.owed / v : null, status: file && !file.junior ? fileWord(file) : x.status === "watch" && !file ? "swept" : x.status === "current" && game.month >= x.maturityM! ? "due" : x.status };
    }
    // the whole loan against the building, where this lender kept only a share of it
    const c = game.cityLoans?.[x.bbl!], o = game.streetLoans?.[x.bbl!];
    if (x.borrower.startsWith("h:") && o) return { ...row, ltv: o.value > 0 ? o.balance / o.value : null, status: x.status === "default" && o.arrearsMs > 0 ? `${o.arrearsMs} mo behind` : x.status };
    const r = game.rivals?.find((z) => z.id === x.borrower), rec = resolveRec(parcels, game, x.bbl!);
    const v = r && rec ? assetValue(rec, game.econ, assetGrade(r, rec)) : 0;
    return { ...row, ltv: c && v > 0 ? c.balance / v : null };
  });
  return rows.sort((a, b) => (a.yours !== b.yours ? (a.yours ? -1 : 1) : b.balance - a.balance));
}
