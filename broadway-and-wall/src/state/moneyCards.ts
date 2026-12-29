/**
 * WHAT HAPPENED TO THE PLAYER'S MONEY SINCE THE LAST MONTH ON SCREEN, one card an event: a seller took an offer, a
 * contract is in its last month or ran out, a building you were bargaining for went to someone else, a loan is about to
 * fail a test that takes cash, a test took it, a tax-free swap ran out, and investors ended your fund. All of these were a
 * line of news or a row on the map's list, and $422K went that way unseen (Dec 2026 click count).
 *
 * Told by comparing two months on screen, so a card comes once and a loaded save brings none. A move the player makes
 * is not an event: what it changes is taken in without a word. ui/panels/MoneyCards.tsx draws them.
 */
import type { GameState, Loan } from "@/shared/engineTypes";
import type { ApprMove } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import { netWorth, nextAppraisals, ownedHoldingValue } from "@/iface/gen/value";
import { swapTaxLeft } from "@/shared/tax";
import { contractLastM, loanTests, morePaid, runOver, setToldTests, tell, testNews, toldTests, worthSaying, BIG_PAYDOWN, POOL, type LoanTest, type ToldTests } from "@/state/moneyAhead";
import { addLines, monthLines, saidLines } from "@/state/monthNews";
import { settleReads } from "@/state/nativeReads";
import { lateFirms, rivalNews } from "@/shared/firmStory";
import { useStore } from "@/state/store";
import { fundIrr, investorMultiple } from "@/ui/fundReturns";
import { placeName } from "@/ui/placeName";
import { usd, usdSigned } from "@/ui/format";

/** `fund`: the part of the deposit your fund paid. */
type Contract = { price: number; deposit: number; fund: number; seller: string; closeM: number };
export type MoneyCard = { key: string; m: number; bbl: string } & (
  | ({ kind: "signed" } & Contract) | ({ kind: "last" } & Contract)
  /** Several contracts in their last month: one card, as tests and paydowns are. */
  | { kind: "lasts"; deals: ({ bbl: string } & Contract)[] }
  | { kind: "expired"; price: number; deposit: number; fund: number; seller: string }
  | { kind: "test"; test: LoanTest; next: boolean }
  | { kind: "paid"; paid: number }
  /** Several loans in one month, on one card: tests they are about to fail, or paydowns a test took. */
  | { kind: "tests"; tests: LoanTest[]; next: boolean }
  | { kind: "paids"; loans: { bbl: string; paid: number }[] }
  | { kind: "outbid"; firm: string; price: number; yours: number }
  /** A 1031 exchange that ran out: the tax taken, and what was left to buy. */
  | { kind: "swap"; what: string; tax: number; bought: number; needed: number }
  /** `wound`: the fund is over and its cash paid out; else its investors only stopped it from buying. */
  | { kind: "fund"; wound: boolean; why: "review" | "default" | "life"; size: number; called: number; paid: number; lp: number; marked: boolean;
      /** Its buildings that went to the investors' trust unsold, and what the trust owes you for your part. */
      inKind: number; trust: number; trustMo: number;
      /** What it came to: its investors' multiple and yearly return, your fees, and your promote after any clawback. */
      mult?: number; irr?: number | null; fees?: number; promote?: number }
  /** A fund raise that came to nothing, and why. `legal`: the lawyers' bill, not known for a raise begun before it was kept. */
  | { kind: "noFund"; target: number; legal?: number; why: string }
  /** Buildings a lender or your creditors took: `cash` is what they left you, or less than nothing where you guaranteed a loan. */
  | { kind: "taken"; by: string; lost: Lost[]; cash: number; /** Owed on the portfolio facility they were all pledged to. */ pool?: number }
  /** What a building taken from you resold for over its debt, paid to you. */
  | { kind: "resold"; by: string; address: string; paid: number; tax: number });
type Lost = { bbl: string; address: string; price: number; owed: number; /** What this one left you, or cost you. */ cash: number };
/** Why buildings sold for so much left or cost you what they did: `sale`, what went to unpaid interest, selling costs and tax
 *  before you; `off`, what the lender lost instead of you; `bills`, what left with the deeds besides. A building at a time, or the
 *  one that left you money hides what another cost. `billed`: what a guarantee was charged on each. */
export function takenSums(c: { by: string; lost: Lost[]; cash: number; pool?: number }, billed: (address: string) => number): { sale: number; off: number; bills: number } {
  const out = { sale: 0, off: 0, bills: 0 }, gap = (x: number) => { if (x > 0) out.sale += x; else out.off -= x; };
  if (c.pool !== undefined) { gap(c.lost.reduce((n, x) => n + x.price, 0) - c.pool - c.cash); return out; }
  for (const x of c.lost) {
    const b = c.by === "creditors" ? 0 : billed(x.address);
    if (c.by === "creditors") out.sale += Math.max(0, x.price - x.owed - x.cash);
    else if (x.cash > 0) gap(x.price - x.owed - x.cash);
    else { if (b > 0) gap(x.price - x.owed + b); out.bills += -x.cash - b; }
  }
  return out;
}
/** A line for Open items that holds for the month it is about (`m`), or to the month after it (`stay`: gone from the state, so nothing else would say it). */
export interface MonthNote { key: string; m: number; title: string; sub?: string; bbl?: string; stay?: boolean }
export const noteShows = (n: MonthNote, month: number): boolean => n.m === month || (!!n.stay && n.m === month - 1);

type Loans = Map<string, { originM: number; paid: number; owed: number }>;
export interface Facts { seed: number; month: number; cash: number; talks: NonNullable<GameState["talks"]>; loans: Loans; band?: string;
  exchanges: GameState["exchanges"]; lois: GameState["lois"]; fund: GameState["fund"]; line: number; late: Set<string>; pool?: { bbls: string[]; owed: number } }
const loanFacts = (h: { mezz?: { balance: number } | null }, l: Loan) => ({ originM: l.originM, paid: l.curedPaid ?? 0, owed: l.balance + (h.mezz?.balance ?? 0) });
export const factsOf = (g: GameState): Facts => ({
  seed: g.seed, month: g.month, cash: g.cash, talks: g.talks ?? {}, band: g.reputation?.band, exchanges: g.exchanges ?? [], lois: g.lois ?? [], fund: g.fund, line: g.loc?.balance ?? 0, late: lateFirms(g),
  pool: g.facility ? { bbls: g.facility.bbls, owed: g.facility.balance } : undefined,
  loans: new Map(Object.entries(g.holdings).flatMap(([b, h]) => (h.loan ? [[b, loanFacts(h, h.loan)] as const] : []))),
});

/** The swaps that ran out with a tax to pay, and whether it is large enough for a card (attention.rs `swaps` stops the clock for the same ones). */
export const swapsOut = (a: Facts, g: GameState): { ex: Facts["exchanges"][number]; tax: number; big: boolean }[] =>
  a.exchanges.map((ex) => ({ ex, tax: swapTaxLeft(ex) })).filter(({ ex, tax }) => ex.deadlineM < g.month && tax > 0).map((x) => ({ ...x, big: x.tax > BIG_PAYDOWN * Math.max(1, a.cash) }));

/**
 * The cards that need nothing asked: contracts, and cash a test took over what the player was told it would (`over`: which, after
 * a turn of many months). A CARD THAT IS PUT UP STOPS THE RUN IN ITS OWN MONTH: a new kind here needs its line in attention.rs
 * card_of_month too.
 */
export function eventsBetween(a: Facts, g: GameState, told: ToldTests = {}, over?: Record<string, number>): MoneyCard[] {
  const out: MoneyCard[] = [], m = g.month;
  const lasts: ({ bbl: string } & Contract)[] = [];
  for (const t of Object.values(g.talks ?? {})) {
    if (!t.agreed) continue;
    const at = { m, bbl: t.bbl, price: t.agreedPrice ?? t.theirPrice, deposit: t.deposit ?? 0, fund: t.fundDeposit ?? 0, seller: t.sellerName, closeM: contractLastM(t) };
    if (!a.talks[t.bbl]?.agreed) out.push({ key: `signed:${t.bbl}:${m}`, kind: "signed", ...at });
    else if (at.closeM <= m && contractLastM(a.talks[t.bbl]) > a.month) lasts.push(at);
  }
  if (lasts.length === 1) out.push({ key: `last:${lasts[0].bbl}:${m}`, kind: "last", m, ...lasts[0] });
  else if (lasts.length) out.push({ key: `lasts:${m}`, kind: "lasts", m, bbl: "", deals: lasts });
  for (const t of Object.values(a.talks))
    // (the month it ran out, not the month the clock stopped: a year played at once was dated at its end)
    if (t.agreed && !g.talks?.[t.bbl]?.agreed && !g.holdings[t.bbl] && m > contractLastM(t) && (t.deposit ?? 0) > 0)
      out.push({ key: `expired:${t.bbl}:${contractLastM(t) + 1}`, kind: "expired", m: contractLastM(t) + 1, bbl: t.bbl, price: t.agreedPrice ?? t.theirPrice, deposit: t.deposit!, fund: t.fundDeposit ?? 0, seller: t.sellerName });
  const paids: { bbl: string; paid: number }[] = [];
  for (const [bbl, h] of Object.entries(g.holdings)) {
    const was = a.loans.get(bbl);
    if (!h.loan || !was || was.originM !== h.loan.originM) continue;
    const paid = (h.loan.curedPaid ?? 0) - was.paid;
    if (over ? over[bbl] !== undefined : morePaid(bbl, paid, a.month, m, told, a.cash)) paids.push({ bbl, paid: over?.[bbl] ?? paid });
  }
  if (paids.length === 1) out.push({ key: `paid:${paids[0].bbl}:${m}`, kind: "paid", m, ...paids[0] });
  else if (paids.length) out.push({ key: `paids:${m}`, kind: "paids", m, bbl: "", loans: paids.sort((x, y) => y.paid - x.paid) });
  for (const b of g.beaten ?? []) if (b.m > a.month && b.m <= m)
    out.push({ key: `outbid:${b.bbl}:${b.m}`, kind: "outbid", m: b.m, bbl: b.bbl, firm: b.firm, price: b.theirs, yours: b.yours });
  for (const { ex, tax, big } of swapsOut(a, g)) {
    if (big) out.push({ key: `swap:${ex.what ?? ""}:${ex.deadlineM}`, kind: "swap", m: ex.deadlineM + 1, bbl: "", what: ex.what ?? "", tax, bought: ex.replaced ?? 0, needed: ex.minPrice });
  }
  const f = a.fund;
  if (f && !f.settled) {
    const over = (g.fundHistory ?? []).find((x) => x.raisedM === f.raisedM), now = g.fund?.raisedM === f.raisedM ? g.fund : undefined;
    const stopped = now?.lpEndedM !== undefined && f.lpEndedM === undefined;
    if (over) out.push({ key: `fund-over:${f.raisedM}`, kind: "fund", m: over.closedM, bbl: "", wound: true, size: over.size, called: over.called, paid: over.distributed, lp: over.lpDistributed ?? over.distributed,
      inKind: now?.inKind ?? 0, trust: g.trustNote?.balance ?? 0, trustMo: g.trustNote?.monthly ?? 0,
      mult: investorMultiple(over), irr: now && !now.inKind ? fundIrr(now) : null, fees: now?.feesPaid ?? 0, promote: now?.promotePaid ?? 0,
      marked: !!now?.failed, why: now?.defaultM !== undefined ? "default" : (now ?? f).lpEndedM === over.closedM ? "review" : "life" });
    else if (stopped) out.push({ key: `fund-stop:${f.raisedM}`, kind: "fund", m: now!.lpEndedM!, bbl: "", wound: false, why: "review", size: now!.size, marked: false, inKind: 0, trust: 0, trustMo: 0, called: now!.called, paid: now!.distributed, lp: now!.distributed });
  }
  const lost = g.raiseLost;
  if (lost && lost.m > a.month && lost.m <= m) out.push({ key: `no-fund:${lost.m}`, kind: "noFund", m: lost.m, bbl: "", target: lost.target, legal: lost.legal, why: lost.why });
  // one card for all that went to the same hands in the same month, as a pool does
  const taken = new Map<string, Extract<MoneyCard, { kind: "taken" }>>();
  for (const e of g.exits ?? []) if (e.takenBy && e.soldM > a.month && e.soldM <= m) {
    // (its pool is sold for one debt, and a building it held a mortgage on for another)
    const pooled = e.takenBy !== "creditors" && !!a.pool?.bbls.includes(e.bbl), key = `taken:${e.takenBy}:${e.soldM}${pooled ? ":pool" : ""}`;
    const c = taken.get(key) ?? { key, kind: "taken" as const, m: e.soldM, bbl: "", by: e.takenBy, lost: [], cash: 0 };
    c.lost.push({ bbl: e.bbl, address: e.address, price: e.price, owed: a.loans.get(e.bbl)?.owed ?? 0, cash: e.takenCash ?? 0 });
    if (pooled) c.pool = a.pool!.owed;
    c.cash += e.takenCash ?? 0;
    taken.set(key, c);
  }
  for (const e of g.exits ?? []) if (e.resold && e.resold.m > a.month && e.resold.m <= m)
    out.push({ key: `resold:${e.bbl}:${e.resold.m}`, kind: "resold", m: e.resold.m, bbl: e.bbl, by: e.takenBy ?? "", address: e.address, paid: e.resold.cash, tax: e.resold.tax });
  return [...taken.values(), ...out];
}

/** The paydowns that were as the player was told: a line, and no card. */
export const paidAsSaid = (a: Facts, g: GameState, told: ToldTests, addr: (bbl: string) => string, over?: Record<string, number>): string[] => Object.entries(g.holdings).flatMap(([bbl, h]) => {
  const was = a.loans.get(bbl), paid = h.loan && was?.originM === h.loan.originM ? (h.loan.curedPaid ?? 0) - was.paid : 0;
  const asSaid = over ? paid - (over[bbl] ?? 0) : morePaid(bbl, paid, a.month, g.month, told, a.cash) ? 0 : paid;
  return asSaid > BIG_PAYDOWN * Math.max(1, a.cash) ? [`${usd(asSaid)} paid at ${addr(bbl)}'s loan test`] : [];
});

/** What a month moved without a building's name on it: your loans to the fund, and the credit line. Said when it is over 5% of what cash you had, or your cash is spent. */
export function moneyMoves(a: Facts, g: GameState): string[] {
  const out: string[] = [], big = (x: number) => Math.abs(x) >= Math.max(5_000, BIG_PAYDOWN * a.cash);
  const lent = a.fund && g.fund && !g.fund.settled && g.fund.raisedM === a.fund.raisedM ? (g.fund.gpAdvance ?? 0) - (a.fund.gpAdvance ?? 0) : 0;
  if (lent > 0 && big(lent)) out.push(`${usd(lent)} lent to your fund`);
  const line = (g.loc?.balance ?? 0) - a.line;
  if (big(line)) out.push(line > 0 ? `${usd(line)} drawn on your credit line` : `${usd(-line)} of your credit line paid down`);
  return out;
}

/** Letters to you that ran out unanswered since `a`. One your leasing team answers, or a counter still out, is not yours to miss. */
export function lapsedLetters(a: Facts, g: GameState, addr: (bbl: string) => string): MonthNote[] {
  const auto = (l: GameState["lois"][number]) => {
    const h = g.holdings[l.bbl];
    return !l.referred && !!(h?.autoLease ?? (l.kind === "prelease" && (g.autoLeaseNew ?? Object.values(g.holdings).some((x) => x.autoLease))));
  };
  // (a counter out then has had its answer since, and that answer ran out too)
  const answered = (l: GameState["lois"][number]) => l.awaitM === undefined || !!g.leaseReplies?.some((r) => r.m >= l.awaitM! && r.m < g.month && r.bbl === l.bbl && r.name === l.name && r.outcome === "countered");
  return a.lois.filter((l) => l.expiresM <= g.month && answered(l) && !!g.holdings[l.bbl] && !g.lois.some((x) => x.id === l.id) && !auto(l))
    .map((l) => ({ key: `lapsed:${l.id}`, m: g.month, stay: true, bbl: l.bbl,
      title: `${l.name} ${l.kind === "renewal" ? "renewal offer" : "LOI"} lapsed at ${addr(l.bbl)}`, sub: `Not answered by ${monthLabel(l.expiresM - 1)}` }));
}

/** The cards for tests ahead (moneyAhead.ts testNews): when a test is first seen to fail, when it takes more, and in the month before it. Several in a month are one card: a firm of 31 loans closed nine in a row. */
export function testCards(g: GameState, tests: LoanTest[], told: ToldTests): MoneyCard[] {
  if (g.noAutoCure) return [];   // nothing is paid by itself: the sweep that starts stops the clock (attention.rs)
  const isNext = (t: LoanTest) => t.testM - 1 === g.month;
  const due = testNews(g.month, tests, told).map((x) => x.t);
  if (due.length > 1) return [{ key: `tests:${g.month}`, kind: "tests", m: g.month, bbl: "", next: due.every(isNext), tests: [...due].sort((a, b) => a.testM - b.testM || b.need - a.need) }];
  return due.map((test) => ({ key: `test:${test.bbl}:${test.testM}:${isNext(test) ? "next" : "ahead"}`, kind: "test", m: g.month, bbl: test.bbl, test, next: isNext(test) }));
}

/** Whether a card still says something true and open: a contract closed or a loan repaid since takes its card away. */
export function cardHolds(c: MoneyCard, g: GameState): boolean {
  return c.kind === "signed" || c.kind === "last" ? !!g.talks?.[c.bbl]?.agreed : c.kind === "lasts" ? c.deals.some((d) => !!g.talks?.[d.bbl]?.agreed) : c.kind === "test" ? testHolds(c.bbl, g) : c.kind === "tests" ? c.tests.some((t) => testHolds(t.bbl, g)) : true;
}
export const testHolds = (bbl: string, g: GameState): boolean => !!(bbl === POOL ? g.facility : g.holdings[bbl]?.loan) && !g.noAutoCure;

let facts: Facts | null = null;
/** The month whose tests were last looked at. */
let seenM: number | null = null;
let values: { month: number; deeds: string; at: Map<string, number> } | null = null;

/** The investor record's grades, worst first. */
const BANDS = ["Toxic", "Questioned", "Unknown", "Emerging", "Proven", "Institutional", "Blue-chip"];
/** What moved the record the way its grade went, a building once. A fall named three gains and nothing that pulled it down. */
export function recordMoves(moved: { bbl?: string; label: string; by: number }[], up: boolean, addr: (bbl: string) => string): string {
  const by = new Map<string, number>();
  for (const x of moved) { const k = x.bbl ? addr(x.bbl) : x.label; by.set(k, (by.get(k) ?? 0) + x.by); }
  return [...by].map(([k, v]) => [k, Math.round(v * 10) / 10] as const).filter(([, v]) => (up ? v > 0 : v < 0)).map(([k, v]) => `${k} ${v > 0 ? "+" : "−"}${Math.abs(v)}`).join(", ");
}

/** The January whose fall has been told of once, so it is one message and then a row. */
let toldOf: number | null = null;

const address = (bbl: string) => placeName(useStore.getState().parcels?.[bbl]?.address, bbl);
function show(cards: MoneyCard[]): void {
  if (cards.length) useStore.setState((st) => ({ moneyCards: [...st.moneyCards, ...cards.filter((c) => !st.moneyCards.some((x) => x.key === c.key))] }));
}

/** Where a change in value came from, the largest first: "Market −$120K, leases −$40K. " */
export function causes(moves: (ApprMove | null | undefined)[]): string {
  const sum = (k: "market" | "income" | "condition" | "paid") => moves.reduce((n, x) => n + (x?.[k] ?? 0), 0);
  const all = ([["market", sum("market")], ["leases", sum("income")], ["condition", sum("condition")], ["first appraisal against price paid", sum("paid")]] as [string, number][])
    .filter(([, x]) => Math.abs(x) >= 1000).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).map(([k, x]) => `${k} ${usdSigned(x)}`).join(", ");
  return all ? `${all[0].toUpperCase()}${all.slice(1)}. ` : "";
}

/** A fall in next January's appraisals large enough to say before it comes: over this share of net worth. A display threshold, as BIG_PAYDOWN is. */
const BIG_FALL = BIG_PAYDOWN;
/** What January would take off your buildings if it were today, once that is a large part of what you are worth. */
export function aheadNote(rows: ReturnType<typeof nextAppraisals>, month: number, nw: number, addr: (bbl: string) => string): MonthNote | null {
  const total = rows.reduce((n, r) => n + r.to - r.from, 0), jan = (Math.floor(month / 12) + 1) * 12;
  if (total >= -BIG_FALL * Math.max(1, nw)) return null;
  const moved = rows.map((r) => [r.bbl, r.to - r.from] as const).sort((a, b) => a[1] - b[1]);
  return { key: `appraisals-ahead:${jan}`, m: month, title: `${monthLabel(jan)} appraisals: about ${usdSigned(total)}, estimate at today's market`,
    sub: causes(rows.map((r) => r.why)) + moved.slice(0, 3).map(([b, d]) => `${addr(b)} ${usdSigned(d)}`).join(", ") + (moved.length > 3 ? `, ${moved.length - 3} more` : "") };
}

/** January's appraisals, the biggest changes named: what the year moved and only now shows in net worth. */
export function appraisalNote(was: Map<string, number>, now: Map<string, number>, month: number, addr: (bbl: string) => string, why: (bbl: string) => ApprMove | null | undefined = () => null, since?: number): MonthNote | null {
  const moved = [...now].flatMap(([b, v]) => (was.has(b) && Math.abs(v - was.get(b)!) >= 1000 ? [[b, v - was.get(b)!] as const] : [])).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  if (!moved.length) return null;
  const jan = Math.floor(month / 12) * 12, total = moved.reduce((n, x) => n + x[1], 0);
  // A SKIP OVER SEVERAL JANUARIES: the change is all of theirs, and a building's causes are its last one's alone (+$500K
  // stood over "Market −$58K, condition −$52K")
  const many = since !== undefined && jan - since > 12;
  return {
    key: `appraisals:${jan}`, m: month, title: many ? `Appraisals since ${monthLabel(since)}: ${usdSigned(total)}` : `${monthLabel(jan)} appraisals: ${usdSigned(total)}`,
    sub: (many ? "" : causes(moved.map(([b]) => why(b)))) + moved.slice(0, 3).map(([b, d]) => `${addr(b)} ${usdSigned(d)}`).join(", ") + (moved.length > 3 ? `, ${moved.length - 3} more` : ""),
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
  if (!passed && !same) { seenM = values = null; setToldTests({}); toldOf = null; saidLines(monthLines()); useStore.setState({ moneyCards: [], monthNotes: [] }); }
  if (passed) {
    const over = runOver(g.month), events = eventsBetween(was, g, toldTests(), over), lapsed = lapsedLetters(was, g, address);
    show(events);
    addLines([...swapsOut(was, g).map(({ ex, tax }) => `${usd(tax)} capital gains tax paid, 1031 exchange${ex.what ? ` for ${ex.what}` : ""} closed`), ...events.flatMap((c) => (c.kind === "fund" ? [c.wound ? "Your fund has ended" : "Investors ended your fund's buying"] : c.kind === "noFund" ? ["Your fund raise failed"] : [])), ...paidAsSaid(was, g, toldTests(), address, over), ...moneyMoves(was, g), ...lapsed.map((n) => n.title)]);
    const rivals = rivalNews(was.month, g, address, was.late);
    addLines(rivals.map((n) => n.text));
    const notes: MonthNote[] = [...lapsed, ...rivals.map((n) => ({ key: n.key, m: g.month, title: n.text, sub: n.sub, bbl: n.bbl }))];
    if (notes.length) useStore.setState((st) => ({ monthNotes: [...st.monthNotes, ...notes] }));
    if (was.band && facts.band && was.band !== facts.band) {
      const m = g.month, title = `Investor record: ${was.band} to ${facts.band}`;
      const why = recordMoves(g.reputation?.moved ?? [], BANDS.indexOf(facts.band) > BANDS.indexOf(was.band), address);
      const sub = why || (g.reputation?.of ? `Rank ${g.reputation.rank} of ${g.reputation.of}` : undefined);
      useStore.setState((st) => ({ monthNotes: [...st.monthNotes, { key: `record:${m}`, m, title, sub }] }));
      setTimeout(() => useStore.setState({ toast: { text: `${title}. ${why ? `${why} points.` : ""}`.trim(), kind: "ok", at: Date.now(), attnKey: "record" } }), 90);
    }
  }
  if (g.spectator || g.gameOver) return;
  const on = () => useStore.getState().game === g;
  void settleReads(() => loanTests(g, parcels).filter(worthSaying), on).then((tests) => {
    if (!tests) return;
    // (a loan taken this month is told next month, not as it is signed; a month whose answers never came leaves
    // what was told as it was, and the next one tells what is new since)
    if (seenM === g.month) return;
    if (seenM !== null) show(testCards(g, tests, toldTests()));
    seenM = g.month;
    setToldTests(tell(g.month, tests, toldTests()));
  });
  const deeds = Object.keys(g.holdings).join(), last = values;
  if (last?.month === g.month && last.deeds === deeds) return;
  void settleReads(() => new Map(Object.values(g.holdings).map((h) => [h.bbl, ownedHoldingValue(g, parcels, h)])), on).then((at) => {
    if (!at) return;
    const from = values;
    values = { month: g.month, deeds, at };
    if (!from || Math.floor(from.month / 12) === Math.floor(g.month / 12)) return;
    // (a building that opened since was a lot then: its value is the job's, not January's)
    const stood = new Map([...from.at].filter(([b]) => !((g.holdings[b]?.deliveredM ?? -1) > from.month)));
    const note = appraisalNote(stood, at, g.month, address, (b) => g.holdings[b]?.yrWhy, from.month);
    if (!note) return;
    // (a row on the list, with its causes: January's one message is the year's review, state/store.ts yearTold)
    useStore.setState((st) => ({ monthNotes: [...st.monthNotes, note] }));
  });
  if (deeds) void settleReads(() => aheadNote(nextAppraisals(g, parcels), g.month, netWorth(g, parcels), address), on).then((note) => {
    if (!note) return;
    useStore.setState((st) => ({ monthNotes: [...st.monthNotes.filter((n) => n.key !== note.key), note] }));
    const year = Math.floor(g.month / 12);
    // (not in January, which has the year's review to say, nor twice a year)
    if (toldOf === year || g.month % 12 === 0) return;
    toldOf = year;
    if (!passed) return;   // (a loaded game shows the row and brings no message)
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
