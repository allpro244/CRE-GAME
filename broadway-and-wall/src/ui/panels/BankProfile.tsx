import { useEffect, useState } from "react";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { resolveRec } from "@/iface/gen/value";
import { cashSplit, lenderHealth, capitalRatio, stayingPower, lenderConstitution, lenderPressure, marketDepositRate } from "@/iface/gen/lenders";
import type { Lender } from "@/shared/engineTypes";
import { windowOpen, loanMin, holdMaxOf, nameLimit, lenderRoom, lendingDesks, lenderFile, underwritingStandards, standardsWord, productSpread, onIncome } from "@/iface/gen/debt";
import { PRODUCTS } from "@/shared/debt";
import { sponsorStanding } from "@/iface/gen/sponsor";
import { lossClassOf, costFloor } from "@/iface/gen/pricing";
import type { LossClass } from "@/shared/engineTypes";
import { shortIndexOf } from "@/iface/gen/market";
import { cityLoanBook } from "@/iface/gen/loanbook";
import { lineLender } from "@/iface/gen/credit";
import { workoutMood, deskCondition } from "@/iface/gen/workout";
import { LineChart } from "@/ui/Chart";
import { Gloss } from "@/ui/Glossary";
import { cover, usd } from "@/ui/format";
import { bankStatement, type StatementRow } from "@/ui/bankStatement";
import { useDeskView, openViewOn, toTop } from "@/ui/deskView";
import { CreditMarket, CreditTop, LoansDue } from "@/ui/panels/CreditView";
import { ViewSwitch } from "@/ui/panels/shared";
import type { GameState } from "@/shared/types/engine/types";
import type { LendingDesk } from "@/iface/gen/debt";
import { REFUSED } from "@/ui/panels/purchaseTerms";
import "@/ui/cleanup-capital.css";
import { useNativeReads } from "@/state/nativeReads";
import { lenderQuote, owedTo, termsOf } from "@/ui/lenderQuote";
import { Mark } from "@/ui/kit/Mark";

/**
 * EVERY LENDER, ON THE RECORD, AT ANY TIME.
 *
 * The desks' books used to live as an expandable row at the bottom of City →
 * Markets → "The banks", under two rate charts — reachable, and in practice
 * nowhere. This is a room of its own on the Capital desk: pick a lender and
 * its whole file is on the page — what it is, its balance sheet, its income
 * statement line by line, the quality of its book, what it will write today
 * and on what terms, the limits it lends under, what it holds against you and
 * how it treats you at the workout table, every named loan on its book, and
 * the history of its capital. Every number is the one the engine itself reads
 * when it decides; nothing on this page is a summary invented for display.
 */
export function openBank(name: string) {
  openViewOn("banks", name);
  useStore.getState().setPage("banks");
}

/** A lender's name that opens its file; plain text when the holder is not a desk (a firm's private paper). */
export function BankLink({ name, children, plain }: { name: string; children?: React.ReactNode; /** a second lender in the same row, without its seal */ plain?: boolean }) {
  const isDesk = useStore((s) => !!s.game?.lenders?.some((l) => l.name === name));
  if (!isDesk) return <>{children ?? name}</>;
  return (
    <a className="lnk" onClick={(e) => { e.stopPropagation(); openBank(name); }}>
      {!plain && <Mark kind="lender" name={name} />}{children ?? name}
    </a>
  );
}

const pc = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
/** A rate difference, 0.25 in: "25 bps". */
export const bps = (x: number) => `${Math.round(Math.abs(x) * 100)} bps`;
export const signedBps = (x: number) => `${Math.round(x * 100) < 0 ? "−" : "+"}${bps(x)}`;
/** A coverage figure, blank where there is none. */
export const times = (x: number | null | undefined) => x === null || x === undefined || !Number.isFinite(x) ? "" : cover(x, "x");
/** A loan term in months: "18 mo", "7 yr". */
export const termWord = (m: number) => m % 12 ? `${m} mo` : `${m / 12} yr`;
export const recourseWord = (r: boolean | undefined) => r ? "Recourse" : "Non-recourse";
export const classWord = (k: string) => k === "multifamily" ? "apartments" : k;
const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const STATUS_WORD: Record<string, string> = { current: "Current", construction: "Under construction", watch: "At risk", default: "In default", workout: "In default", swept: "Cash sweep", "cash sweep": "Cash sweep", due: "Due now" };
export const statusWord = (s: string) => STATUS_WORD[s] ?? s;
/** How a loan was lost, said plainly (the engine's own short form otherwise). */
const LOSS_WORD: Record<string, string> = {
  "short sale": "Short sale", "keys handed back": "Deed in lieu", "discounted payoff": "Discounted payoff",
  "note sold at a discount": "Loan sold at a discount", "firm failed": "Borrower failed", panic: "Losses outside the city",
};
const KIND_WORD: Record<string, string> = { bank: "Commercial bank", life: "Life insurer", agency: "Agency lender", conduit: "CMBS lender", fund: "Debt fund" };

/** One line of a facts table: label, figure, and the figure's color or wrap class. */
export type Fact = [React.ReactNode, React.ReactNode, string?];
/** Labels left, figures right, as every table of the capital pages prints them. */
export function Facts({ head, rows, foot }: { head?: React.ReactNode; rows: (Fact | false | null | undefined)[]; foot?: Fact }) {
  return (
    <table className="tb">
      {head && <thead><tr><th colSpan={2}>{head}</th></tr></thead>}
      <tbody>{rows.map((r, i) => r && <tr key={i}><td>{r[0]}</td><td className={"n " + (r[2] ?? "")}>{r[1]}</td></tr>)}</tbody>
      {foot && <tfoot><tr><td>{foot[0]}</td><td className={"n " + (foot[2] ?? "")}>{foot[1]}</td></tr></tfoot>}
    </table>
  );
}
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="page-section-block" style={{ marginTop: 16 }}>
      <div className="page-section">{title}</div>
      {children}
    </div>
  );
}

/** Every loan a lender has out, one row each, yours marked: a click shows the building, or your own page for a loan on none. */
export function LoanBook({ rows }: { rows: StatementRow[] }) {
  const focus = useStore((s) => s.focus);
  const open = (r: StatementRow) => r.bbl ? () => focus(r.bbl!, true)
    : r.yours ? () => useStore.getState().setPage("debt", r.kind === "facility" ? "Portfolio facility" : "Line of credit") : undefined;
  return (
    <table className="tb tb-pick">
      <thead><tr>
        <th>Loan</th><th>Borrower</th><th className="n">Balance</th><th className="n">Rate</th><th className="n">Matures</th><th className="n"><Gloss term="LTV" /></th><th>Status</th>
      </tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className={[r.yours && "cap-on", !open(r) && "cap-static"].filter(Boolean).join(" ") || undefined} onClick={(e) => { e.stopPropagation(); open(r)?.(); }}>
            <td>{r.place}{r.sub && <div className="debt-sub">{r.sub}</div>}</td>
            <td>{r.borrower}</td>
            <td className="n">{usd(r.balance)}</td>
            <td className="n">{r.rate ? `${r.rate.toFixed(2)}%` : ""}</td>
            <td className="n">{r.matM !== null ? monthLabel(r.matM) : ""}</td>
            <td className={"n" + (r.ltv !== null && r.ltv > 1 ? " neg" : "")}>{r.ltv !== null ? pc(r.ltv, 0) : ""}</td>
            <td className={r.bad ? "neg" : ""}>{statusWord(r.status)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot><tr><td colSpan={2}>Total</td><td className="n">{usd(rows.reduce((a, r) => a + r.balance, 0))}</td><td colSpan={4} /></tr></tfoot>
    </table>
  );
}

export function BanksPage() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const lenders = game.lenders ?? [];
  const names = lenders.map((l) => l.name);
  // Nothing open until a row is clicked (or a BankLink deep-links a desk).
  const [sel, setSel, linked] = useDeskView<string>("banks", "", names);
  const [view, setView] = useState<"lenders" | "market">("lenders");
  // a lender's file takes the page's place, from its top
  useEffect(() => { if (sel) toTop(); }, [linked, sel]);
  if (!lenders.length) return <div className="dim">None</div>;
  const l = lenders.find((x) => x.name === sel) ?? null;
  if (l) return <BankFile key={l.id} l={l} back={() => setSel("")} />;
  const yourLine = lineLender(game);
  const e = game.econ;
  const desks = new Map(lendingDesks(game).map((d) => [d.name, d]));
  const owed = owedTo(game, parcels);
  return (
    <>
      <ViewSwitch label="Lenders" on={view} set={setView} views={[{ id: "lenders", label: "Lenders" }, { id: "market", label: "Credit market" }]} />
      {view === "market" ? <CreditMarket /> : <>
      <CreditTop market={() => setView("market")} />
      <LoansDue />
      {/* ONE TABLE OF LENDERS, cheapest all in first: the loan each is quoted by
          (ui/lenderQuote.ts, the same one City shows) with its terms, all-in rate and advance,
          whether it is lending and why not, and what you owe it. A row opens
          the lender's whole file. */}
      <div className="tb-scroll" style={{ marginTop: 24 }}>
      <table className="tb tb-pick bank-list">
        <thead>
          <tr>
            <th>Lender</th><th>Terms</th><th className="n">Rate</th><th className="n"><Gloss term="all-in rate">All-in</Gloss></th><th className="n">Max <Gloss term="LTV" /></th>
            <th>Lending</th><th>Health</th><th className="n">You owe</th>
          </tr>
        </thead>
        <tbody>
          {lenders.map((x) => {
            return { x, best: lenderQuote(game, x) };
          }).sort((a, b) => (a.best?.allIn ?? Infinity) - (b.best?.allIn ?? Infinity) || 0).map(({ x, best }) => {
            const h = lenderHealth(x, e), health = stayingPower(game, x).word;
            const failed = x.failedM !== undefined;
            return (
              <tr key={x.id} onClick={() => setSel(x.name)}>
                <td><button type="button" className="tb-link" onClick={(ev) => { ev.stopPropagation(); setSel(x.name); }}><Mark kind="lender" name={x.name} />{x.name}</button>{yourLine?.id === x.id ? <div className="debt-sub">Your line of credit</div> : null}</td>
                <td>{best?.words ?? ""}</td>
                <td className="n">{best ? `${best.rate.toFixed(2)}%` : ""}</td>
                <td className="n">{best ? `${best.allIn.toFixed(2)}%` : ""}</td>
                <td className="n">{best ? pc(best.ltv, 0) : ""}</td>
                <td>{barredUntil(game, x.name) !== null ? <span className="neg">Not to you until {monthLabel(barredUntil(game, x.name)!)}</span>
                  : recordShuts(game, x.name) && desks.get(x.name)?.now !== "closed" ? <span className="neg">Mortgages not to you, on your credit record</span> : desks.has(x.name) && <LendingNow d={desks.get(x.name)!} month={game.month} />}</td>
                <td className={h.bad || failed ? "neg" : ""}>{failed ? "Closed" : health === "closed" ? "Not lending" : capital(health)}</td>
                <td className="n">{owed.get(x.name) ? usd(owed.get(x.name)!) : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      </>}
    </>
  );
}

/** Whether a lender is making loans, since when it is not as usual, and why, in the engine's words. */
/** The month a lender you cost money may lend to you again, or null (playerexit.rs lost_on_you: as long as the mark is on your record). */
export function barredUntil(game: GameState, lender: string): number | null {
  const e = (game.sponsor?.events ?? []).filter((x) => game.month - x.m < 120 && x.lost?.[lender] !== undefined).at(-1);
  return e ? e.m + 120 : null;
}

/** Whether your credit record closes this lender's mortgages to you: it lends to others, not to you (playerquote.rs closed_why). */
const recordShuts = (game: GameState, lender: string): boolean => !!sponsorStanding(game).label && !sponsorStanding(game).institutional   // (no label: not answered yet)
  && PRODUCTS.some((p) => p.lender === lender && !p.mezz && onIncome(p)) && !PRODUCTS.some((p) => p.lender === lender && (p.id === "cordage" || p.id === "mezz"));

function LendingNow({ d, month }: { d: LendingDesk; month: number }) {
  if (d.short) return <span className="neg">{REFUSED[d.short]}</span>;
  if (d.now === "lending") {
    // a return is news for a year
    const back = d.backM !== undefined && month - d.backM <= 12;
    return <>{back ? `Yes, since ${monthLabel(d.backM!)}` : "Yes"}</>;
  }
  const word = d.now === "less" ? "Smaller loans" : d.now === "stopped" ? "No new loans" : "Closed";
  return (
    <>
      <span className={d.now === "less" ? "warn" : "neg"}>{word}{d.since !== undefined ? ` since ${monthLabel(d.since)}` : ""}</span>
      {d.why ? <div className="debt-sub">{capital(d.why)}</div> : null}
    </>
  );
}

type FileView = "you" | "money" | "loans";
function BankFile({ l, back }: { l: Lender; back: () => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const focus = useStore((s) => s.focus);
  const [pick, setPick] = useState<string | null>(null);
  const [view, setView] = useState<FileView>("you");
  const e = game.econ;
  const c = lenderConstitution(l);
  const h = lenderHealth(l, e);
  const cr = capitalRatio(l);
  const failed = l.failedM !== undefined;
  const book = cityLoanBook(game, parcels).filter((x) => x.holder === l.name);
  const sum = (f: (x: typeof book[number]) => boolean) => book.filter(f).reduce((a, x) => a + x.balance, 0);
  const named = sum(() => true);
  const yours = sum((x) => x.borrower === "player");
  const streetTerm = sum((x) => x.borrower !== "player" && x.kind !== "construction" && x.kind !== "line");
  const streetLines = sum((x) => x.borrower !== "player" && x.kind === "line");
  const cranes = sum((x) => x.kind === "construction");
  const defaulted = sum((x) => x.status === "default");
  const watch = sum((x) => x.status === "watch");
  const px = e.deskPx?.[l.name];
  const TYPE_WORD: Record<LossClass, string> = {
    income: "Mortgages", construction: "Construction", land: "Land", junior: "Bridge and mezzanine",
  };
  const types = (["income", "construction", "land", "junior"] as LossClass[]).map((c) => {
    const xs = book.filter((x) => x.cls === c);
    const bal = xs.reduce((a, x) => a + x.balance, 0);
    const def = xs.filter((x) => x.status === "default").reduce((a, x) => a + x.balance, 0);
    const wat = xs.filter((x) => x.status === "watch").reduce((a, x) => a + x.balance, 0);
    return { c, n: xs.length, bal, def, wat };
  }).filter((t) => t.n > 0);
  // Where this desk is pitching against the town: its live price on its own
  // flagship sheet against the same sheet's spread at the market's average pitch.
  const flagship = PRODUCTS.find((p) => p.lender === l.name && lossClassOf(p) === "income");
  const others = (game.lenders ?? []).filter((o) => o.name !== l.name && o.failedM === undefined && e.deskPx?.[o.name]);
  const pitch = (q?: typeof px) => q ? q.dFund + (q.dEl.income ?? 0) : 0;
  const mktPitch = others.length ? others.reduce((a, o) => a + pitch(e.deskPx![o.name]), 0) / others.length : 0;
  const nim = (l.bookYield ?? 0) - Math.max(0, (l.fundCost ?? 0) + (l.panicBps ?? 0));
  const yourLine = lineLender(game)?.id === l.id;
  const isBank = game.cash > 0 && cashSplit(game).bank?.id === l.id;

  // --- what it will write today ----------------------------------------
  const products = PRODUCTS.filter((p) => p.lender === l.name);
  const st = underwritingStandards(game);
  const desk = lendingDesks(game).find((d) => d.name === l.name);

  // --- concentration ---------------------------------------------------
  // the limit its loans to you are held to (rivaldebt.rs name_limit); null where it has none of its own
  const limit = nameLimit(l);
  // what every quote of its to you is capped at (playerquote.rs concentration_room_why)
  const room = lenderRoom(l);
  const byBorrower = new Map<string, number>();
  for (const x of book) byBorrower.set(x.borrower, (byBorrower.get(x.borrower) ?? 0) + x.balance);
  const borrowerName = (id: string) => id === "player" ? "You"
    : (game.rivals ?? []).find((r) => r.id === id)?.name ?? book.find((x) => x.borrower === id)?.name ?? id;
  const topBorrowers = [...byBorrower.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const classTot = Object.values(l.classBook ?? {}).reduce((a, b) => a + b, 0);

  // --- you and this desk ---------------------------------------------------
  const file = lenderFile(game, l.name);
  const mood = workoutMood(game, l.name);
  const cond = deskCondition(l);
  const statement = bankStatement(game, parcels, l.name);
  // (your own loans as you owe them, the parts it sold other banks with them)
  const mine = statement.filter((r) => r.yours).map((r) => ({ ...r, balance: r.owed }));

  // --- the record --------------------------------------------------------
  const hist = l.capHist ?? [];
  const news = (game.news ?? []).filter((n) => n.text.includes(l.name)).slice(0, 15);
  const inc = l.incYr;
  const prev = l.incPrevYr;
  // The year's books close in the tick that lands on a multiple of twelve
  // (January); from then until the next tick "this year" holds nothing.
  const monthsIn = game.month % 12;
  // a cost prints as a minus, and tax handed back in a losing year as money in
  const cost = (v: number, neg: boolean) => `${neg && v > 0 ? "−" : ""}${usd(neg ? Math.abs(v) : v)}`;
  const cur = (v: number, neg = false) => monthsIn === 0 ? "" : cost(v, neg);
  const prv = (v: number | undefined, neg = false) => prev && v !== undefined ? cost(v, neg) : "";

  // --- the lender's loans, cheapest all in first ----------------------------
  const sheet = products.map((p) => {
    const t = termsOf(game, p);
    return {
      p, t, rate: t.ratePct, bench: p.floating ? shortIndexOf(e) : e.indexRate,
      open: !failed && windowOpen(game, p), ltv: t.ltv,
      name: `${p.id === "land" || p.id === "tideLand" ? "Land" : p.id.startsWith("agency") ? "Apartments" : p.mezz ? "Mezzanine" : p.bridge ? "Bridge" : "Mortgage"}, ${termWord(p.termM)} ${p.floating ? "floating" : "fixed"}`,
    };
  }).sort((a, b) => a.t.allInPct - b.t.allInPct);
  const picked = sheet.find((x) => x.p.id === pick) ?? null;
  const pressure = lenderPressure(l);
  const record = sheet.find((x) => onIncome(x.p))?.t.recordPct ?? sheet[0]?.t.recordPct ?? 0;
  // a bond lender and an agency lender sell what they make, so nobody there is left who knows you
  const sells = l.kind === "conduit" || products.some((p) => p.id.startsWith("agency"));
  const months = (n: number) => `${n.toLocaleString()} month${n === 1 ? "" : "s"}`;
  const dep = l.dep?.rate !== undefined ? l.dep : null;
  const mkt = dep ? marketDepositRate(game) : undefined;

  return (
    <div>
      <div className="btn-row bank-head">
        <button type="button" className="btn btn-sm" onClick={back}>All lenders</button>
        <span className="page-section-head"><Mark big kind="lender" name={l.name} />{l.name}</span>
      </div>
      <ViewSwitch<FileView> label={l.name} on={view} set={setView} views={[{ id: "you", label: "Terms and you" }, { id: "money", label: "Finances" }, { id: "loans", label: "Its loans" }]} />
      {view === "you" && <>
      <div className="cap-cols cap-wide">
        <Facts rows={[
          ["Type", KIND_WORD[l.kind] ?? l.kind],
          ["Status", failed
            ? `Closed ${monthLabel(l.failedM!)}${l.reopenM !== undefined ? `, reopens about ${monthLabel(l.failedM! + l.reopenM)}` : ""}`
            : desk?.short ? REFUSED[desk.short] : !desk || desk.now === "lending" ? "Lending"
              : `${desk.now === "less" ? "Smaller loans" : "No new loans"}${desk.since !== undefined ? ` since ${monthLabel(desk.since)}` : ""}${desk.why ? `: ${desk.why}` : ""}`, "cap-wrap" + (failed ? " neg" : "")],
          (l.receiverUntilM ?? -1) > game.month && ["Receivership", `Loans sold until ${monthLabel(l.receiverUntilM!)}`, "neg"],
          ["Health", capital(h.word), "cap-wrap" + (h.bad ? " neg" : "")],
        ]} />
        <Facts rows={[
          ["You owe", usd(mine.reduce((a, r) => a + r.balance, 0))],
          yourLine && ["Your line of credit, drawn", usd(game.loc?.balance ?? 0)],
          isBank && ["Holds your cash", "Yes"],
          ["Lending limit, one borrower", limit === null ? "None" : usd(limit)],
          barredUntil(game, l.name) !== null ? ["Available to you", `None until ${monthLabel(barredUntil(game, l.name)!)}: it lost money on you`, "neg"]
            : recordShuts(game, l.name) ? ["Available to you", "No mortgages, on your credit record", "neg"]
            : room !== null && ["Available to you", usd(room), room <= 0 ? "neg" : ""],
        ]} />
      </div>

      {/* -------------------------------------------------------- terms today */}
      <Section title="Loan terms">
        {sheet.length ? (
          <>
            <table className="tb tb-pick">
              <thead><tr><th>Loan</th><th className="n">Rate</th><th className="n"><Gloss term="all-in rate">All-in</Gloss></th><th className="n"><Gloss term="loan points">Points</Gloss></th><th className="n">Max <Gloss term="LTV" /></th></tr></thead>
              <tbody>
                {sheet.map(({ p, t, rate, ltv, open, name }) => (
                  <tr key={p.id} className={picked?.p.id === p.id ? "cap-on" : undefined} aria-expanded={picked?.p.id === p.id} onClick={() => setPick(pick === p.id ? null : p.id)}>
                    <td>{name}{open ? "" : <span className="neg">, {failed ? "closed" : "not lending"}</span>}</td>
                    <td className="n">{rate.toFixed(2)}%</td>
                    <td className="n">{t.allInPct.toFixed(2)}%</td>
                    <td className="n">{(p.points * 100).toFixed(2)}</td>
                    <td className="n">{pc(ltv, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {picked && (() => {
              const { p, t, rate, bench } = picked;
              const min = loanMin(game, p), max = holdMaxOf(game, p) ?? 0;
              return (
                <div className="cap-gap"><Facts head={picked.name} rows={[
                  ["Spread", `${p.floating ? "SOFR" : "Base rate"} ${signedBps(rate - bench)}`],
                  [<Gloss term="amortization">Amortization</Gloss>, p.ioM >= p.termM ? "Interest-only" : `${p.ioM ? `${termWord(p.ioM)} IO, then ` : ""}${p.amortYears} yr`],
                  ["Loan size", min && max ? `${usd(min)} to ${usd(max)}` : min ? `Min ${usd(min)}` : max ? `Max ${usd(max)}` : "Any"],
                  onIncome(p) && [<Gloss term="debt yield">Debt yield</Gloss>, `Min ${pc(p.debtYield, 1)}`],
                  onIncome(p) && ["At closing", `DSCR min ${p.minDSCR.toFixed(2)}x, LTV max ${pc(p.maxLTV - 0.03, 0)}`],   // (every lender writes 3 points under its covenant: playerquote.rs)
                  [<Gloss term="covenant">Covenants after closing</Gloss>, p.mezz ? "None" : [
                    l.kind === "conduit" ? "Cash sweep 0.25x under closing DSCR, between 1.10x and 1.20x, tested quarterly"
                      : t.keepsDSCR > 0 ? `DSCR min ${t.keepsDSCR.toFixed(2)}x, tested ${t.testM ? "each December" : "quarterly"}` : "",
                    p.ltvMaintenance ? `LTV max ${pc(p.maxLTV, 0)}, tested monthly` : "",
                  ].filter(Boolean).join(". ") || "None", "cap-wrap"],
                  [<Gloss term="recourse">Recourse</Gloss>, p.recourse ? "Yes" : "No"],
                ]} /></div>
              );
            })()}
            <div className="cap-note">Your rates, {products[0]?.classes?.includes("multifamily") ? "standard apartments" : products.some(onIncome) ? "standard office" : "land"}. Lending standards: {standardsWord(st)}.</div>
          </>
        ) : <div className="dim">Construction loans only</div>}
      </Section>

      {/* ---------------------------------------------------- you and them */}
      <Section title="Relationship">
        <Facts rows={[
          ["Borrowing since", file ? `${monthLabel(file.since)}${file.older ? " or earlier" : ""}` : "Never borrowed"],
          !!file && ["Loans closed", `${file.loans.toLocaleString()}, ${usd(file.lent)}`],
          !!file && file.paidM + file.lateM > 0 && ["Payments", `${months(file.paidM)} on time${file.lateM > 0 ? `, ${file.lateM.toLocaleString()} late` : ""}`, file.lateM > 0 ? "neg" : "pos"],
          !!file && file.share >= 0.005 && ["Share of your borrowing, 5 yr", pc(file.share, 0)],
          ["Your credit record", Math.abs(record) >= 0.005 ? `${signedBps(record)} on rate` : "No effect on rate", record <= -0.005 ? "pos" : record >= 0.005 ? "neg" : ""],
          ["Repeat borrower", l.kind !== "bank" ? (sells ? "No discount, it sells its loans" : "No discount") : file && file.off >= 0.005 ? `${signedBps(-file.off)} on next loan` : "No discount yet", file && file.off >= 0.005 ? "pos" : "cap-wrap"],
          [<Gloss term="extension">Extension if you cannot repay</Gloss>, `${mood.willExtend ? "Yes" : "No"}. ${mood.why}`, "cap-wrap" + (mood.willExtend ? "" : " neg")],
          mood.willExtend && ["Extension terms", `12 mo, max 2. Fee ${+(mood.feePct * 100).toFixed(2)}%, rate ${mood.bumpPct > 0 ? signedBps(mood.bumpPct) : "unchanged"}, paydown ${mood.paydownPct > 0 ? pc(mood.paydownPct, 0) : "none"}, cash sweep`, "cap-wrap"],
          ["Capital to carry a problem loan", cond.healthy ? "Yes" : cond.stretched ? "Limited" : "No", cond.stretched ? "" : "neg"],
        ]} />
        {mine.length > 0 && <div className="cap-gap"><LoanBook rows={mine} /></div>}
      </Section>

      </>}
      {view === "money" && <>
      {/* ---------------------------------------------------- balance sheet */}
      <Section title="Balance sheet">
        <div className="cap-cols cap-wide">
          <Facts head="Loans" rows={[
            ["Yours", usd(yours)],
            ["Other mortgages", usd(streetTerm)],
            streetLines > 0 && ["Other lines of credit", usd(streetLines)],
            cranes > 0 && ["Construction", usd(cranes)],
          ]} foot={["Total", usd(named)]} />
          <Facts head="Capital and funding" rows={[
            ["Capital", usd(l.capital), l.capital <= 0 ? "neg" : ""],
            ["Capital ratio, month end", `${pc(cr, 2)}, target ${pc(c.target, 1)}`, cr < c.target * 0.7 ? "neg" : ""],
            l.kind !== "conduit" && l.kind !== "agency" && ["Closed by regulators near", pc(c.target * 0.22, 1)],
            ...(dep ? [
              ["Deposits", `${usd(dep.total)}${dep.flowYr !== undefined ? `, ${dep.flowYr >= 0 ? "+" : "−"}${pc(Math.abs(dep.flowYr), 0)} in 12 mo` : ""}`, (dep.flowYr ?? 0) < -0.1 ? "warn" : ""],
              ["Uninsured deposits", pc(dep.uninsuredShare, 0)],
              ["Deposit rate", `${dep.rate!.toFixed(2)}%${mkt !== undefined ? `, market ${mkt.toFixed(2)}%` : ""}`, mkt !== undefined && dep.rate! - mkt > 0.4 ? "warn" : ""],
              ["Interbank borrowing", `${usd(dep.wholesale ?? 0)}, ${pc(l.book > 0 ? (dep.wholesale ?? 0) / l.book : 0, 0)} of loans`, l.book > 0 && (dep.wholesale ?? 0) / l.book > c.wholesale + 0.1 ? "neg" : ""],
              ["Cash and bonds", usd(dep.liquid ?? 0)],
            ] as Fact[] : [["Interbank borrowing", `${pc(c.wholesale, 0)} of funding`] as Fact]),
            c.adc > 0 && ["Construction and land limit", `${pc(c.adc, 0)} of loans`],
            ["Pressure to sell loans and REO", `${(pressure * 100).toFixed(0)} of 100`, pressure > 0.4 ? "neg" : ""],
          ]} />
        </div>
      </Section>

      {/* -------------------------------------------------- income statement */}
      <Section title="Income statement">
        {inc ? (
          <table className="tb">
            <thead><tr><th></th><th className="n">{monthsIn === 0 ? "This year" : `Year to date, ${monthsIn} mo`}</th><th className="n">Last year</th></tr></thead>
            <tbody>
              <tr><td>Interest income</td><td className="n">{cur(inc.interest)}</td><td className="n">{prv(prev?.interest)}</td></tr>
              <tr><td>Interest expense{l.kind === "bank" ? ", net of Treasury bills" : ""}</td><td className="n">{cur(inc.funding, true)}</td><td className="n">{prv(prev?.funding, true)}</td></tr>
              <tr><td>Net charge-offs</td><td className="n">{cur(inc.losses, true)}</td><td className="n">{prv(prev?.losses, true)}</td></tr>
              {inc.others !== undefined && <tr><td>Excess losses, business and consumer loans</td><td className="n">{cur(inc.others, true)}</td><td className="n">{prv(prev?.others, true)}</td></tr>}
              <tr><td>Operating expenses</td><td className="n">{cur(inc.opex, true)}</td><td className="n">{prv(prev?.opex, true)}</td></tr>
              <tr><td>Tax, {pc(c.taxRate, 0)}</td><td className="n">{cur(inc.tax, true)}</td><td className="n">{prv(prev?.tax, true)}</td></tr>
              <tr className="on"><td>Net income</td><td className={"n" + (l.netIncomeYr < 0 ? " neg" : "")}>{cur(l.netIncomeYr)}</td><td className={"n" + ((prev?.netIncome ?? 0) < 0 ? " neg" : "")}>{prv(prev?.netIncome)}</td></tr>
              {((inc.writeOffs ?? 0) > 0 || !!prev?.writeOffs) && <tr><td>Older loans charged off</td><td className="n">{(inc.writeOffs ?? 0) > 0 ? cur(inc.writeOffs!, true) : ""}</td><td className="n">{prev?.writeOffs ? prv(prev.writeOffs, true) : ""}</td></tr>}
              {((l.divYr ?? 0) > 0 || !!prev?.dividends) && <tr><td>Dividends</td><td className="n">{(l.divYr ?? 0) > 0 ? cur(l.divYr!) : ""}</td><td className="n">{prev?.dividends ? prv(prev.dividends) : ""}</td></tr>}
            </tbody>
          </table>
        ) : <div className="dim">None</div>}
        <div className="cap-gap"><Facts rows={[
          l.bookYield !== undefined && ["Loan yield", `${l.bookYield.toFixed(2)}%`],
          l.fundCost !== undefined && ["Cost of funds", `${Math.max(0, l.fundCost).toFixed(2)}%${(l.panicBps ?? 0) > 0 ? `, ${signedBps(l.panicBps!)} deposit run` : ""}`],
          ["Net interest margin", `${nim.toFixed(2)}%, normal ${c.normalNim.toFixed(2)}%`, nim < c.normalNim * 0.5 ? "neg" : ""],
          l.book > 0 && (monthsIn > 0 || !!prev) && [monthsIn > 0 ? "Return on loans, annualized" : "Return on loans, last year",
            pc((monthsIn > 0 ? l.netIncomeYr * 12 / monthsIn : prev!.netIncome) / l.book, 2)],
        ]} /></div>
      </Section>

      {/* ---------------------------------------------------- the record */}
      <Section title="Capital ratio">
        {hist.length > 1 ? (
          <LineChart height={150}
            series={[{ label: "Capital ratio", color: "#3d6f9e", pts: hist.map((v) => v * 100) }]}
            bands={[{ at: c.target * 100, label: "Target", color: "#8b8370" }, ...(l.kind === "conduit" || l.kind === "agency" ? [] : [{ at: c.target * 22, label: "Closed by regulators" }])]}
            yFmt={(v) => `${v.toFixed(1)}%`}
            xLabels={[`${Math.round(hist.length / 4)} yr ago`, "Now"]}
            xAt={(i) => { const q = hist.length - 1 - i; return q === 0 ? "Now" : `${q} quarter${q === 1 ? "" : "s"} ago`; }} />
        ) : <div className="dim">None</div>}
        {news.length > 0 && (
          <table className="tb cap-gap">
            <thead><tr><th>News</th><th></th></tr></thead>
            <tbody>{news.map((n, i) => <tr key={i}><td style={{ whiteSpace: "nowrap" }}>{monthLabel(n.q)}</td><td className={n.kind === "warn" ? "neg" : undefined}>{n.text}</td></tr>)}</tbody>
          </table>
        )}
      </Section>
      {/* -------------------------------------------------------- what it charges */}
      {px && (
        <Section title="Pricing">
          <Facts rows={[
            ["Funding spread", `${signedBps(px.fund)}, ${signedBps(px.dFund)} vs normal`, px.dFund > 0.25 ? "neg" : px.dFund < -0.1 ? "pos" : ""],
            ["Operating cost", bps(px.opex)],
            l.yearCap && [`Apartment loan limit, ${monthLabel(game.month).slice(-4)}`, `${usd(l.yearCap.made + l.yearCap.since)} of ${usd(l.yearCap.cap)}`, l.yearCap.made + l.yearCap.since >= l.yearCap.cap ? "neg" : ""],
            (px.scarce ?? 0) > 0 && ["Added near its limit", bps(px.scarce!)],
            ["Appetite to lend", `${l.appetite.toFixed(2)} of 1.00`, l.appetite < 0.6 ? "warn" : ""],
            l.wonShare !== undefined && ["Share of new loans, 12 mo", pc(l.wonShare, 0)],
            ["Spread vs other lenders", signedBps(pitch(px) - mktPitch), pitch(px) - mktPitch > 0.25 ? "warn" : pitch(px) - mktPitch < -0.1 ? "pos" : ""],
          ]} />
          <table className="tb cap-gap">
            <thead><tr><th>Spread, bps</th><th className="n">Expected loss</th><th className="n">vs normal</th><th className="n">Required return</th><th className="n">Floor</th>{flagship && <th className="n">Today</th>}</tr></thead>
            <tbody>
              {(["income", "construction", "land", "junior"] as LossClass[]).map((c) => (
                <tr key={c}>
                  <td>{TYPE_WORD[c]}</td>
                  <td className={"n" + ((px.dEl[c] ?? 0) > 0.25 ? " neg" : "")}>{Math.round((px.el[c] ?? 0) * 100)}</td>
                  <td className="n">{(px.dEl[c] ?? 0) !== 0 ? `${px.dEl[c]! >= 0 ? "+" : "−"}${Math.abs(Math.round(px.dEl[c]! * 100))}` : ""}</td>
                  <td className="n">{Math.round((px.cap[c] ?? 0) * 100)}</td>
                  <td className="n">{Math.round(costFloor(px, c) * 100)}</td>
                  {flagship && <td className="n">{c === "income" ? Math.round(productSpread(game, flagship) * 100) : ""}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      </>}
      {view === "loans" && <>
      {/* ------------------------------------------------------ limits */}
      <Section title="Concentration">
        <div className="cap-cols cap-wide">
          {topBorrowers.length > 0 && (
            <table className="tb">
              <thead><tr><th>Largest borrowers</th><th className="n">Balance</th><th className="n">Of loans</th>{limit !== null && <th className="n">Of limit</th>}</tr></thead>
              <tbody>
                {topBorrowers.map(([id, amt]) => (
                  <tr key={id} className={id === "player" ? "cap-on" : undefined}>
                    <td>{borrowerName(id)}</td>
                    <td className="n">{usd(amt)}</td>
                    <td className="n">{pc(named > 0 ? amt / named : 0, 1)}</td>
                    {limit !== null && <td className={"n" + (Math.round(amt / limit * 100) > 100 ? " neg" : "")}>{limit > 0 ? pc(amt / limit, 0) : ""}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {classTot > 0 && <Facts head="By property type" rows={Object.entries(l.classBook ?? {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => [capital(classWord(k)), pc(v / classTot, 0)] as Fact)} />}
        </div>
      </Section>

      {/* ---------------------------------------------------- the loan book */}
      <Section title={`Loans · ${statement.length}`}>
        {statement.length ? <LoanBook rows={statement} /> : <div className="dim">None</div>}
      </Section>

      {/* ------------------------------------------------------ credit quality */}
      <Section title="Credit quality">
        <Facts rows={[
          ["Delinquent, last month end", pc(l.delinquent, 2), l.delinquent > 0.045 ? "neg" : ""],
          ["In default", `${usd(defaulted)}${named > 0 ? `, ${pc(defaulted / named, 1)}` : ""}`, defaulted > 0 ? "neg" : ""],
          ["At risk", usd(watch)],
          ["Charge-offs, year to date", usd(l.chargeOffsYr)],
          ["Charge-offs, all time", usd(l.chargeOffsTotal)],
        ]} />
        {types.length > 0 && (
          <table className="tb cap-gap">
            <thead><tr><th>Loan type</th><th className="n">Loans</th><th className="n">Balance</th><th className="n">Share</th><th className="n">In default</th><th className="n">At risk</th><th className="n">Expected loss/yr</th></tr></thead>
            <tbody>
              {types.map((t) => (
                <tr key={t.c}>
                  <td>{TYPE_WORD[t.c]}{t.c === "income" && book.some((x) => x.kind === "line") ? " and lines of credit" : ""}</td>
                  <td className="n">{t.n}</td>
                  <td className="n">{usd(t.bal)}</td>
                  <td className="n">{pc(named > 0 ? t.bal / named : 0, 0)}</td>
                  <td className={"n" + (t.def > 0 ? " neg" : "")}>{t.bal > 0 ? pc(t.def / t.bal, 1) : ""}</td>
                  <td className="n">{t.bal > 0 ? pc(t.wat / t.bal, 1) : ""}</td>
                  <td className="n">{px?.el[t.c] !== undefined ? `${px.el[t.c]!.toFixed(2)}%` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {(l.lossLog ?? []).length > 0 && (
          <table className="tb tb-pick cap-gap">
            <thead><tr><th>Recent charge-offs</th><th>Borrower</th><th>Property</th><th>Cause</th><th className="n">Loss</th></tr></thead>
            <tbody>
              {(l.lossLog ?? []).slice(0, 10).map((x, i) => (
                <tr key={i} className={x.bbl ? undefined : "cap-static"} onClick={() => x.bbl && focus(x.bbl, true)}>
                  <td>{monthLabel(x.m)}</td>
                  <td>{x.borrower}</td>
                  <td>{x.bbl ? resolveRec(parcels, game, x.bbl)?.address ?? x.bbl : ""}</td>
                  <td>{x.how ? LOSS_WORD[x.how] ?? capital(x.how) : TYPE_WORD[x.cls]}</td>
                  <td className="n">{usd(x.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      </>}
    </div>
  );
}
