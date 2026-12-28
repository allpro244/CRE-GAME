/**
 * A BUILDING'S DSCR TODAY, AND THE LENDER'S TEST OF IT: two figures, never one for the other (owner, 2026-12-28: "make the
 * DSCR what it was last month"). Today's is last month's NOI over the loan's monthly payment. The test reads twelve months of
 * NOI (credit.rs covenant_noi_yr) and has the minimum: what warns, forecasts a test, sizes a paydown or starts a sweep reads it.
 */
import { dscr } from "@/iface/gen/debt";
import { nextCovenantTestMonth } from "@/shared/debt";
import { monthLabel } from "@/shared/types";
import type { GameState, Holding } from "@/shared/engineTypes";
import type { ParcelRecord } from "@/data/types";
import { cover } from "@/ui/format";

/** Last month's NOI as booked, or null in the month a building is bought. */
export const lastNoi = (h: Pick<Holding, "noi12">): number | null => h.noi12?.at(-1) ?? null;

/** Last month's NOI over the mortgage's payment. A building bought this month has no month yet: its leases in place. */
export function dscrNow(rec: ParcelRecord, game: GameState, h: Holding): number | null {
  const pmt = h.loan?.monthlyPmt ?? 0, noi = lastNoi(h);
  if (!(pmt > 0)) return null;
  return noi === null ? dscr(rec, game, h) : noi / pmt;
}
const nowBasis = (h: Holding): string => (lastNoi(h) === null ? "leases in place" : "last month");
export const dscrNowLabel = (h: Holding): string => `DSCR, ${nowBasis(h)}`;
/** The same beside a total that has the mezzanine loan's payment in it. */
export const dscrMortgageLabel = (h: Holding): string => ((h.mezz?.balance ?? 0) > 0 ? `DSCR, mortgage, ${nowBasis(h)}` : dscrNowLabel(h));
/** Red: the month did not cover the payment, as printed. */
export const uncovered = (d: number | null): boolean => d !== null && Math.round(d * 100) < 100;

/** Whether the loan's DSCR test is running: a new loan is not tested for its first year, or for longer on a construction takeout. */
export const covenantLive = (l: Holding["loan"], month: number): boolean => !!l && month >= (l.holidayUntilM ?? l.originM + 12);
/** The test's own label: twelve months once the deed has them, else the months it has, times what makes a year, else the leases in
 *  place over the twelve months to come, as the closing page has it (credit.rs covenant_noi_yr). */
export function testLabel(h: Holding): string {
  const n = h.noi12?.length ?? 0;
  return `Lender's test, ${n >= 12 ? "12 mo" : n > 0 ? `${n} mo annualized` : "first 12 mo"}`;
}

export interface LenderTest {
  label: string; at: number; min: number;
  /** "0.75x, min 0.90x" */
  words: string;
  /** "tested quarterly", or "first test Mar 2031" while a new loan is not tested yet */
  when: string;
  /** under its minimum, whether or not the test is running yet */
  under: boolean;
  /** under its minimum on a test that is running */
  failing: boolean;
  /** under it, or NOI has less than a tenth to fall */
  close: boolean;
}
/** What the lender tests, or null on a loan with no DSCR minimum. */
export function lenderTest(rec: ParcelRecord, game: GameState, h: Holding): LenderTest | null {
  const l = h.loan, at = l && l.minDSCR > 0 ? dscr(rec, game, h) : null;
  if (!l || at === null) return null;
  const min = l.minDSCR, live = covenantLive(l, game.month), under = at < min;
  return {
    label: testLabel(h), at, min, words: `${cover(at, "x")}, min ${min.toFixed(2)}x`,
    when: live ? `tested ${l.testM ? "each December" : "quarterly"}` : `first test ${monthLabel(nextCovenantTestMonth(game.month, l))}`,
    under, failing: under && live, close: under || 1 - min / at < TEST_CLOSE,
  };
}
/** How little NOI can fall before a test is close: the Debt desk warns from here. */
export const TEST_CLOSE = 0.1;
