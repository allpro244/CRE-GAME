/**
 * WHAT HAPPENED TO THE PLAYER'S MONEY SINCE THE LAST MONTH ON SCREEN, one card an event: a seller took an offer, a
 * contract is in its last month or ran out, a loan is about to fail a test that takes cash, and a test took it. All of
 * these were a line of news or a row on the map's list, and $422K went that way unseen (Dec 2026 click count).
 *
 * Told by comparing two months on screen, so a card comes once and a loaded save brings none. A move the player makes
 * is not an event: what it changes is taken in without a word. ui/panels/MoneyCards.tsx draws them.
 */
import type { GameState, Loan } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { ownedHoldingValue } from "@/iface/gen/value";
import { contractLastM, loanTests, moneyStops, BIG_PAYDOWN, POOL, type LoanTest } from "@/state/moneyAhead";
import { settleReads } from "@/state/nativeReads";
import { useStore } from "@/state/store";
import { placeName } from "@/ui/placeName";
import { usdSigned } from "@/ui/format";

type Contract = { price: number; deposit: number; seller: string; closeM: number };
export type MoneyCard = { key: string; m: number; bbl: string } & (
  | ({ kind: "signed" } & Contract) | ({ kind: "last" } & Contract)
  | { kind: "expired"; price: number; deposit: number; seller: string }
  | { kind: "test"; test: LoanTest; next: boolean }
  | { kind: "paid"; paid: number });
/** A line for Open items that holds for the month it is about (`m`). */
export interface MonthNote { key: string; m: number; title: string; sub?: string }

type Loans = Map<string, { originM: number; paid: number }>;
export interface Facts { seed: number; month: number; cash: number; talks: NonNullable<GameState["talks"]>; loans: Loans; band?: string }
const loanFacts = (l: Loan) => ({ originM: l.originM, paid: l.curedPaid ?? 0 });
export const factsOf = (g: GameState): Facts => ({
  seed: g.seed, month: g.month, cash: g.cash, talks: g.talks ?? {}, band: g.reputation?.band,
  loans: new Map(Object.entries(g.holdings).flatMap(([b, h]) => (h.loan ? [[b, loanFacts(h.loan)] as const] : []))),
});

/** The cards that need nothing asked: contracts, and cash a test took. */
export function eventsBetween(a: Facts, g: GameState): MoneyCard[] {
  const out: MoneyCard[] = [], m = g.month;
  for (const t of Object.values(g.talks ?? {})) {
    if (!t.agreed) continue;
    const at = { m, bbl: t.bbl, price: t.agreedPrice ?? t.theirPrice, deposit: t.deposit ?? 0, seller: t.sellerName, closeM: contractLastM(t) };
    if (!a.talks[t.bbl]?.agreed) out.push({ key: `signed:${t.bbl}:${m}`, kind: "signed", ...at });
    else if (at.closeM <= m && contractLastM(a.talks[t.bbl]) > a.month) out.push({ key: `last:${t.bbl}:${m}`, kind: "last", ...at });
  }
  for (const t of Object.values(a.talks))
    if (t.agreed && !g.talks?.[t.bbl]?.agreed && !g.holdings[t.bbl] && m > contractLastM(t) && (t.deposit ?? 0) > 0)
      out.push({ key: `expired:${t.bbl}:${m}`, kind: "expired", m, bbl: t.bbl, price: t.agreedPrice ?? t.theirPrice, deposit: t.deposit!, seller: t.sellerName });
  for (const [bbl, h] of Object.entries(g.holdings)) {
    const was = a.loans.get(bbl);
    if (!h.loan || !was || was.originM !== h.loan.originM) continue;
    const paid = (h.loan.curedPaid ?? 0) - was.paid;
    if (paid > BIG_PAYDOWN * Math.max(1, a.cash)) out.push({ key: `paid:${bbl}:${m}`, kind: "paid", m, bbl, paid });
  }
  return out;
}

/** The cards for tests ahead: one when a test is first seen to fail, one in the month before it. */
export function testCards(g: GameState, tests: LoanTest[], before: ReadonlySet<string>): MoneyCard[] {
  if (g.noAutoCure) return [];   // nothing is paid by itself: the sweep that starts stops the clock (attention.rs)
  return tests.flatMap((test): MoneyCard[] => {
    const next = test.testM - 1 === g.month;
    if (!(next && !before.has(`loan-last:${test.bbl}`)) && before.has(`loan-test:${test.bbl}`)) return [];
    return [{ key: `test:${test.bbl}:${test.testM}:${next ? "next" : "ahead"}`, kind: "test", m: g.month, bbl: test.bbl, test, next }];
  });
}

/** Whether a card still says something true and open: a contract closed or a loan repaid since takes its card away. */
export function cardHolds(c: MoneyCard, g: GameState): boolean {
  return c.kind === "signed" || c.kind === "last" ? !!g.talks?.[c.bbl]?.agreed : c.kind === "test" ? !!(c.bbl === POOL ? g.facility : g.holdings[c.bbl]?.loan) && !g.noAutoCure : true;
}

let facts: Facts | null = null;
let keys: { at: number; set: ReadonlySet<string> } | null = null;
let values: { month: number; deeds: string; at: Map<string, number> } | null = null;

const address = (bbl: string) => placeName(useStore.getState().parcels?.[bbl]?.address, bbl);
function show(cards: MoneyCard[]): void {
  if (cards.length) useStore.setState((st) => ({ moneyCards: [...st.moneyCards, ...cards.filter((c) => !st.moneyCards.some((x) => x.key === c.key))] }));
}

/** January's appraisals, the biggest changes named: what the year moved and only now shows in net worth. */
export function appraisalNote(was: Map<string, number>, now: Map<string, number>, month: number, addr: (bbl: string) => string): MonthNote | null {
  const moved = [...now].flatMap(([b, v]) => (was.has(b) && Math.abs(v - was.get(b)!) >= 1000 ? [[b, v - was.get(b)!] as const] : [])).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  if (!moved.length) return null;
  const jan = Math.floor(month / 12) * 12, total = moved.reduce((n, x) => n + x[1], 0);
  return {
    key: `appraisals:${jan}`, m: month, title: `${monthLabel(jan)} appraisals: ${usdSigned(total)}`,
    sub: moved.slice(0, 3).map(([b, d]) => `${addr(b)} ${usdSigned(d)}`).join(", ") + (moved.length > 3 ? `, ${moved.length - 3} more` : ""),
  };
}

function look(): void {
  const { game: g, parcels, prevForDigest, advancing } = useStore.getState();
  if (!g || !parcels) { facts = null; return; }
  if (advancing && facts?.month === g.month) return;
  const was = facts;
  facts = factsOf(g);
  // a month, or some, went by in this game (a load clears `prevForDigest`)
  const passed = !!was && was.seed === g.seed && g.month > was.month && !!prevForDigest && prevForDigest.seed === g.seed && !g.spectator && !g.gameOver;
  const same = was?.seed === g.seed && was.month === g.month;
  if (!passed && !same) { keys = values = null; useStore.setState({ moneyCards: [], monthNotes: [] }); }
  if (passed) {
    show(eventsBetween(was, g));
    if (was.band && facts.band && was.band !== facts.band) {
      const m = g.month, title = `Investor record: ${was.band} to ${facts.band}`;
      const sub = g.reputation?.of ? `Rank ${g.reputation.rank} of ${g.reputation.of}` : undefined;
      useStore.setState((st) => ({ monthNotes: [...st.monthNotes, { key: `record:${m}`, m, title, sub }] }));
      setTimeout(() => useStore.setState({ toast: { text: `${title}.`, kind: "ok", at: Date.now(), attnKey: "record" } }), 90);
    }
  }
  if (g.spectator || g.gameOver) return;
  const on = () => useStore.getState().game === g;
  void settleReads(() => loanTests(g, parcels), on).then((tests) => {
    if (!tests) return;
    // (a loan taken this month is told next month, not as it is signed; a month whose answers never came leaves
    // `keys` as they were, and the next one tells what is new since)
    if (keys?.at === g.month) return;
    if (keys) show(testCards(g, tests, keys.set));
    keys = { at: g.month, set: new Set(moneyStops(g.month, tests, undefined, address).keys()) };
  });
  const deeds = Object.keys(g.holdings).join(), last = values;
  if (last?.month === g.month && last.deeds === deeds) return;
  void settleReads(() => new Map(Object.values(g.holdings).map((h) => [h.bbl, ownedHoldingValue(g, parcels, h)])), on).then((at) => {
    if (!at) return;
    const from = values;
    values = { month: g.month, deeds, at };
    if (!from || Math.floor(from.month / 12) === Math.floor(g.month / 12)) return;
    const note = appraisalNote(from.at, at, g.month, address);
    if (!note) return;
    useStore.setState((st) => ({ monthNotes: [...st.monthNotes, note] }));
    setTimeout(() => useStore.setState({ toast: { text: `${note.title}. ${note.sub}.`, kind: "ok", at: Date.now(), attnKey: note.key } }), 120);
  });
}

let started = false;
/** Watch the months land (the app calls this once). */
export function startMoneyCards(): void {
  if (started) return;
  started = true;
  useStore.subscribe((st, prev) => { if (st.game !== prev.game || st.parcels !== prev.parcels) look(); });
  look();
}
