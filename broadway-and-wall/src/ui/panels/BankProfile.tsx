import { useEffect } from "react";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { resolveRec } from "@/iface/gen/value";
import { cashSplit, lenderHealth, capitalRatio, lenderBlurb, stayingPower, lenderConstitution, lenderPressure, marketDepositRate } from "@/iface/gen/lenders";
import type { Lender } from "@/shared/engineTypes";
import { statedLtv, advanceFactor, windowOpen, loanMin, holdMaxOf, nameLimit, lenderRoom, lendingDesks, lenderRelOf, relDiscount, creditDiscount, regularOff, underwritingStandards, standardsWord, productSpread, onIncome } from "@/iface/gen/debt";
import { PRODUCTS } from "@/shared/debt";
import { bankRatePct, lossClassOf, costFloor } from "@/iface/gen/pricing";
import type { LossClass } from "@/shared/engineTypes";
import { shortIndexOf } from "@/iface/gen/market";
import { cityLoanBook } from "@/iface/gen/loanbook";
import { lineLender } from "@/iface/gen/credit";
import { workoutMood, deskCondition } from "@/iface/gen/workout";
import { LineChart } from "@/ui/Chart";
import { usd } from "@/ui/format";
import { bankStatement } from "@/ui/panels/NotesPage";
import { yearsWord } from "@/ui/panels/RefiDesk";
import { useDeskView, openViewOn } from "@/ui/deskView";
import { CreditView } from "@/ui/panels/CreditView";
import type { LendingDesk } from "@/iface/gen/debt";
import "@/ui/cleanup-capital.css";
import { useNativeReads } from "@/state/nativeReads";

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
export function BankLink({ name, children }: { name: string; children?: React.ReactNode }) {
  const isDesk = useStore((s) => !!s.game?.lenders?.some((l) => l.name === name));
  if (!isDesk) return <>{children ?? name}</>;
  return (
    <a className="lnk" onClick={(e) => { e.stopPropagation(); openBank(name); }} title={`Open ${name}`}>
      {children ?? name}
    </a>
  );
}

const pc = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const pts = (x: number) => `${x.toFixed(2)} points`;
const signedPts = (x: number) => `${x < 0 ? "−" : "+"}${pts(Math.abs(x))}`;
export const classWord = (k: string) => k === "multifamily" ? "apartments" : k;
const STATUS_WORD: Record<string, string> = { current: "Paying", watch: "At risk", default: "In default", workout: "In default", swept: "Cash sweep", "cash sweep": "Cash sweep", due: "Due now" };
export const statusWord = (s: string) => STATUS_WORD[s] ?? s;
const LOAN_WORD: Record<string, string> = { senior: "Mortgage", mezz: "Mezzanine loan", construction: "Construction loan", line: "Line of credit", facility: "Portfolio facility" };
/** How a loan was lost, said plainly (the engine's own short form otherwise). */
const LOSS_WORD: Record<string, string> = {
  "short sale": "sold for less than was owed", "keys handed back": "building handed back", "discounted payoff": "settled for less than was owed",
  "note sold at a discount": "loan sold for less than was owed", "firm failed": "borrower failed", panic: "losses outside this city",
};
const KIND_WORD: Record<string, string> = {
  bank: "Commercial bank: lends its customers' deposits",
  life: "Life insurer: lends its customers' premiums",
  conduit: "Conduit: sells its loans to investors as bonds",
  fund: "Private lender: lends money raised from investors",
};

function Row({ k, v, bad, warn, good }: { k: string; v: React.ReactNode; bad?: boolean; warn?: boolean; good?: boolean }) {
  return (<><div className="k">{k}</div><div className={"v mono v-long" + (bad ? " v-bad" : warn ? " v-warn" : good ? " v-good" : "")}>{v}</div></>);
}
function Section({ title, children, note, tip }: { title: string; children: React.ReactNode; note?: React.ReactNode; tip?: string }) {
  return (
    <div className="page-section-block" style={{ marginTop: 18 }}>
      <div className={"page-section" + (tip ? " has-gloss" : "")} title={tip}>{title}</div>
      {note && <div className="dim cap-note">{note}</div>}
      {children}
    </div>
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
  // a link asked for one lender: go to its file, past the page's own sections
  useEffect(() => { if (linked && sel) useStore.setState({ pageJump: sel }); }, [linked]);
  if (!lenders.length) return <div className="dim">None</div>;
  const l = lenders.find((x) => x.name === sel) ?? null;
  const yourLine = lineLender(game);
  const e = game.econ;
  const desks = new Map(lendingDesks(game).map((d) => [d.name, d]));
  // today's loans, not the lender's own total, which is struck at month end
  const owed = new Map<string, number>();
  for (const x of cityLoanBook(game, parcels)) if (x.borrower === "player") owed.set(x.holder, (owed.get(x.holder) ?? 0) + x.balance);
  return (
    <>
      <CreditView />
      {/* ONE TABLE OF LENDERS: which is lending now, since when it is not and
          why, what you owe each, where its capital stands, and the best rate
          it quotes today on its own loans (the same `bankRatePct` read the
          file's terms table makes, clean office, your file). A row opens the
          lender's whole file below. */}
      <div className="page-section">Who is lending</div>
      <div className="cap-lenders-wrap">
      <table className="tbl cap-lenders">
        <thead>
          <tr>
            <th>Lender</th>
            <th className="has-gloss" title="Whether it makes new loans today, since when it has not or has made fewer, and what holds it back.">Lending now</th>
            <th className="num has-gloss" title="Its lowest interest rate today for you, on a sound office building.">Best rate</th>
            <th className="num has-gloss" title="How much it lends today against its normal loan. 100% is its usual size. For its share of a building's value, open the lender.">Loan size today</th>
            <th className="num">You owe</th>
            <th className="has-gloss cap-more" title="How likely it is to survive hard times.">Health</th>
            <th className="num has-gloss cap-more" title="The lender's own money against what it aims to hold: 1.00× is on target. Red under 0.7×. Regulators close a bank near 0.22×.">Capital, of target</th>
            <th className="num has-gloss cap-more" title="Share of its loans whose borrowers had stopped paying at its last monthly count. Its own page also shows loans that stopped since.">Late loans</th>
          </tr>
        </thead>
        <tbody>
          {lenders.map((x) => {
            const h = lenderHealth(x, e);
            const sp = stayingPower(game, x);
            const failed = x.failedM !== undefined;
            const mult = capitalRatio(x) / Math.max(0.01, lenderConstitution(x).target);
            const rates = failed ? [] : PRODUCTS.filter((p) => p.lender === x.name && windowOpen(game, p)).map((p) => {
              const bench = p.floating ? shortIndexOf(e) : e.indexRate;
              return bankRatePct(bench, productSpread(game, p), { rel: relDiscount(game, p) });
            });
            const best = rates.length ? Math.min(...rates) : null;
            const on = l?.name === x.name;
            return (
              <tr key={x.id} className={"cap-row" + (on ? " cap-row-on" : "")} onClick={() => setSel(on ? "" : x.name)}
                title={`${KIND_WORD[x.kind] ?? x.kind}. ${lenderBlurb(x.name)}`}>
                <td className="cap-name">
                  <span className="cap-caret">{on ? "▾" : "▸"}</span> <b>{x.name}</b>
                  {yourLine?.id === x.id ? <div className="dim debt-sub">your credit line</div> : null}
                </td>
                <td className="cap-now">{desks.has(x.name) && <LendingNow d={desks.get(x.name)!} month={game.month} />}</td>
                <td className="num">{best !== null ? `${best.toFixed(2)}%` : "—"}</td>
                <td className="num" title={failed ? undefined : `Keenness to lend ${x.appetite.toFixed(2)} of 1. Under 0.12 it stops.`}>{failed || best === null ? "—" : pc(advanceFactor(game, x.name), 0)}</td>
                <td className="num">{owed.get(x.name) ? usd(owed.get(x.name)!) : "—"}</td>
                <td className={"cap-more" + (h.bad || failed ? " neg" : "")}>{failed ? "Closed" : sp.word}</td>
                <td className={"num cap-more" + (mult < 0.7 ? " neg" : "")}>{failed ? "—" : `${mult.toFixed(2)}×`}</td>
                <td className={"num cap-more" + (x.delinquent > 0.045 ? " neg" : "")}>{pc(x.delinquent, 1)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      {/* its own copy per lender, so the section bar above reads the new name */}
      {l && <BankFile key={l.id} l={l} />}
    </>
  );
}

/** Whether a lender is making loans, since when it is not as usual, and why, in the engine's words. */
function LendingNow({ d, month }: { d: LendingDesk; month: number }) {
  if (d.now === "lending") {
    // a return is news for a year
    const back = d.backM !== undefined && month - d.backM <= 12;
    return <>{back ? <>Yes, <span className="pos">back since {monthLabel(d.backM!)}</span></> : "Yes"}</>;
  }
  const word = d.now === "less" ? "Smaller loans" : d.now === "stopped" ? "No new loans" : "Closed";
  return (
    <>
      <span className={d.now === "less" ? "" : "neg"}>{word}{d.since !== undefined ? ` since ${monthLabel(d.since)}` : ""}</span>
      {d.why ? <div className="dim debt-sub">{d.why[0].toUpperCase() + d.why.slice(1)}</div> : null}
    </>
  );
}

function BankFile({ l }: { l: Lender }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const focus = useStore((s) => s.focus);
  const e = game.econ;
  const c = lenderConstitution(l);
  const h = lenderHealth(l, e);
  const sp = stayingPower(game, l);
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
    income: "Mortgages", construction: "Construction loans", land: "Land loans", junior: "Short-term and mezzanine loans",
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
  const adv = advanceFactor(game, l.name);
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
  const rel = lenderRelOf(game, l.name);
  const mood = workoutMood(game, l.name);
  const cond = deskCondition(l);
  const statement = bankStatement(game, parcels, l.name);
  const mine = book.filter((x) => x.borrower === "player");
  // the list below is one row per mortgage; the rest of the total, by name
  const unlisted = book.filter((x) => !x.bbl || x.kind === "mezz" || (x.kind === "construction" && x.borrower !== "player"));
  const unlistedWords = [
    unlisted.some((x) => x.kind === "line") && "lines of credit",
    unlisted.some((x) => x.kind === "construction") && "other builders' construction loans",
    unlisted.some((x) => x.kind === "facility") && "your portfolio facility",
    unlisted.some((x) => x.kind === "mezz") && "your mezzanine loans",
  ].filter(Boolean).join(", ");
  // one word for one loan: the status the list of its loans gives it
  const mineStatus = (x: typeof book[number]) => x.kind === "senior" ? statement.find((r) => r.yours && !r.dev && r.bbl === x.bbl)?.status ?? x.status
    : x.kind === "facility" && x.status === "watch" ? "swept" : x.status;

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
  const cur = (v: number, neg = false) => monthsIn === 0 ? "—" : cost(v, neg);
  const prv = (v: number | undefined, neg = false) => prev && v !== undefined ? cost(v, neg) : "—";

  return (
    <div style={{ marginTop: 14 }}>
      {/* ---------------------------------------------------------- who */}
      <div className="deal">
        <div className="deal-head has-gloss" title={`${KIND_WORD[l.kind] ?? l.kind}. ${lenderBlurb(l.name)}`}>{l.name}</div>
        <div className="grid">
          <Row k="Health" v={`${h.word} · ${sp.why}`} bad={h.bad} />
          <Row k="Status" bad={failed}
            v={failed
              ? `Closed ${monthLabel(l.failedM!)}${l.reopenM !== undefined ? ` · reopens around ${monthLabel(l.failedM! + l.reopenM)}` : ""}`
              : !desk || desk.now === "lending" ? "Open and lending"
                : `${desk.now === "less" ? "Making smaller loans" : "Making no new loans"}${desk.since !== undefined ? ` since ${monthLabel(desk.since)}` : ""}${desk.why ? `: ${desk.why}` : ""}`} />
          {(l.receiverUntilM ?? -1) > game.month && (
            <Row k="In receivership" v={`A receiver sells its loans until ${monthLabel(l.receiverUntilM!)}`} bad />
          )}
          <Row k="You and this lender" v={[
            isBank ? "holds your cash" : null,
            yourLine ? ((game.loc?.balance ?? 0) > 0 ? `your line of credit, ${usd(game.loc!.balance)} drawn` : "your line of credit, nothing drawn") : null,
            yours > 0 ? `you owe ${usd(yours)}` : null,
          ].filter(Boolean).join(" · ") || "No business yet"} />
        </div>
      </div>

      {/* ---------------------------------------------------- balance sheet */}
      <Section title="Balance sheet">
        <div className="grid">
          <Row k="Loans out" v={`${usd(named)} · yours ${usd(yours)} · other mortgages ${usd(streetTerm)}${streetLines ? ` · other lines of credit ${usd(streetLines)}` : ""}${cranes ? ` · construction ${usd(cranes)}` : ""}`} />
          <Row k="To private owners" v={`${usd(sum((x) => x.borrower.startsWith("h:")))} of it, to families, partnerships and institutions`} />
          <Row k="Its own money (capital)" v={usd(l.capital)} bad={l.capital <= 0} />
          <Row k="Capital ratio" v={`${pc(cr, 2)} at month end · aims for ${pc(c.target, 1)}`
            + `${l.kind === "conduit" ? "" : ` · closed near ${pc(c.target * 0.22, 1)}`}`}
            bad={cr < c.target * 0.7} good={cr > c.target * 1.15} />
          {l.dep?.rate !== undefined ? (() => {
            const d = l.dep!;
            const mkt = marketDepositRate(game);
            const gap = mkt !== undefined ? d.rate! - mkt : 0;
            return (
              <>
                <Row k="Deposits" v={`${usd(d.total)} · ${pc(d.uninsuredShare, 0)} of it not insured`
                  + (d.flowYr !== undefined ? ` · ${d.flowYr >= 0 ? "up" : "down"} ${pc(Math.abs(d.flowYr), 0)} in a year` : "")}
                  warn={(d.flowYr ?? 0) < -0.1} good={(d.flowYr ?? 0) > 0.1} />
                <Row k="Pays savers" v={`${d.rate!.toFixed(2)}%`
                  + (mkt !== undefined ? ` · ${Math.abs(gap) < 0.05 ? "the same as other banks" : `${pts(Math.abs(gap))} ${gap > 0 ? "more" : "less"} than other banks' ${mkt.toFixed(2)}%`}` : "")}
                  warn={gap > 0.4} />
                <Row k="Borrowed from other banks" v={`${usd(d.wholesale ?? 0)} · ${pc(l.book > 0 ? (d.wholesale ?? 0) / l.book : 0, 0)} of its loans`}
                  bad={l.book > 0 && (d.wholesale ?? 0) / l.book > c.wholesale + 0.1} />
                <Row k="Cash and bonds" v={usd(d.liquid ?? 0)} />
                <Row k="Pays for all its money" v={`${Math.max(0, l.fundCost ?? 0).toFixed(2)}%`} />
              </>
            );
          })() : <Row k="Where its money comes from" v={`${pc(c.wholesale, 0)} borrowed from other banks · ${pc(1 - c.wholesale, 0)} its own customers`} />}
          {c.adc > 0 && <Row k="Construction and land" v={`Up to ${pc(c.adc, 0)} of its loans`} />}
          <Row k="Pressure to sell" v={`${(lenderPressure(l) * 100).toFixed(0)} of 100 · ${lenderPressure(l) > 0.4 ? "high: it sells loans and bank-owned buildings cheaply" : lenderPressure(l) > 0 ? "some" : "none"}`} bad={lenderPressure(l) > 0.4} />
        </div>
      </Section>

      {/* -------------------------------------------------- income statement */}
      <Section title="Income statement">
        {inc ? (
          <table className="tbl">
            <thead><tr><th></th><th className="num">{monthsIn === 0 ? "Year just closed" : `This year · ${monthsIn} month${monthsIn === 1 ? "" : "s"}`}</th><th className="num">Last year</th></tr></thead>
            <tbody>
              <tr><td>Interest earned</td><td className="num">{cur(inc.interest)}</td><td className="num">{prv(prev?.interest)}</td></tr>
              <tr><td>Interest paid for its money{(l.panicBps ?? 0) > 0 ? ", more while savers panic" : ""}</td><td className="num">{cur(inc.funding, true)}</td><td className="num">{prv(prev?.funding, true)}</td></tr>
              <tr><td title="The share its own capital bears, less what it got back on earlier losses.">Loans written off, less money got back</td><td className="num">{cur(inc.losses, true)}</td><td className="num">{prv(prev?.losses, true)}</td></tr>
              {inc.others !== undefined && <tr><td title="Its loans to companies and households, against what it loses on them in a normal year: more when people are out of work, less in good times.">Bad year on its other loans</td><td className="num">{cur(inc.others, true)}</td><td className="num">{prv(prev?.others, true)}</td></tr>}
              <tr><td>Running costs ({c.opexPct.toFixed(2)}% of its loans a year)</td><td className="num">{cur(inc.opex, true)}</td><td className="num">{prv(prev?.opex, true)}</td></tr>
              <tr><td title="In a losing year this is tax handed back, so it adds to its income.">Tax ({pc(c.taxRate, 0)})</td><td className="num">{cur(inc.tax, true)}</td><td className="num">{prv(prev?.tax, true)}</td></tr>
              <tr><td><b>Net income</b></td><td className={"num" + (l.netIncomeYr < 0 ? " neg" : "")}><b>{cur(l.netIncomeYr)}</b></td><td className={"num" + ((prev?.netIncome ?? 0) < 0 ? " neg" : "")}><b>{prv(prev?.netIncome)}</b></td></tr>
              <tr><td>Older loans written off</td><td className="num">{(inc.writeOffs ?? 0) > 0 ? cur(inc.writeOffs!, true) : "—"}</td><td className="num">{prev?.writeOffs ? prv(prev.writeOffs, true) : "—"}</td></tr>
              <tr><td>Paid to its owners</td><td className="num">{(l.divYr ?? 0) > 0 ? cur(l.divYr!) : "—"}</td><td className="num">{prev?.dividends ? prv(prev.dividends) : "—"}</td></tr>
            </tbody>
          </table>
        ) : <div className="dim">None</div>}
        <div className="grid" style={{ marginTop: 8 }}>
          <Row k="Earns on its loans" v={l.bookYield !== undefined ? `${l.bookYield.toFixed(2)}% a year` : "—"} />
          <Row k="Pays for its money" v={l.fundCost !== undefined ? `${Math.max(0, l.fundCost).toFixed(2)}% a year${(l.panicBps ?? 0) > 0 ? `, and ${pts(l.panicBps!)} more while savers panic` : ""}` : "—"} />
          <Row k="Keeps" v={`${pts(nim)} · ${pts(c.normalNim)} in a normal year`} bad={nim < c.normalNim * 0.5} />
          <Row k="Profit on its loans" v={l.book <= 0 ? "—"
            : monthsIn > 0 ? `${pc((l.netIncomeYr * 12 / monthsIn) / l.book, 2)} a year at this year's pace`
            : prev ? `${pc(prev.netIncome / l.book, 2)} last year` : "—"} />
        </div>
      </Section>

      {/* ------------------------------------------------------ credit quality */}
      <Section title="How its loans are doing">
        <div className="grid">
          <Row k="Late loans" v={`${pc(l.delinquent, 2)} at its last monthly count`} bad={l.delinquent > 0.045} />
          <Row k="In default" v={`${usd(defaulted)}${named > 0 ? ` · ${pc(defaulted / named, 1)} of its loans today` : ""}`} bad={defaulted > 0} />
          <Row k="At risk" v={usd(watch)} />
          <Row k="Written off this year" v={usd(l.chargeOffsYr)} />
          <Row k="Written off so far" v={usd(l.chargeOffsTotal)} />
        </div>
        {types.length > 0 && (
          <table className="tbl" style={{ marginTop: 6 }}>
            <thead><tr><th>Loans by type</th><th className="num">Loans</th><th className="num">Balance</th><th className="num">Share</th><th className="num">In default</th><th className="num">At risk</th><th className="num">Loss it expects</th></tr></thead>
            <tbody>
              {types.map((t) => (
                <tr key={t.c}>
                  <td>{TYPE_WORD[t.c]}{t.c === "income" && book.some((x) => x.kind === "line") ? " and lines of credit" : ""}</td>
                  <td className="num">{t.n}</td>
                  <td className="num">{usd(t.bal)}</td>
                  <td className="num">{pc(named > 0 ? t.bal / named : 0, 0)}</td>
                  <td className={"num" + (t.def > 0 ? " neg" : "")}>{t.bal > 0 ? pc(t.def / t.bal, 1) : "—"}</td>
                  <td className="num">{t.bal > 0 ? pc(t.wat / t.bal, 1) : "—"}</td>
                  <td className="num">{px?.el[t.c] !== undefined ? `${px.el[t.c]!.toFixed(2)}% a year` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {(l.lossLog ?? []).length > 0 && (
          <table className="tbl" style={{ marginTop: 6 }}>
            <thead><tr><th>Recently written off</th><th>Borrower</th><th>Property</th><th>How</th><th className="num">Loss</th></tr></thead>
            <tbody>
              {(l.lossLog ?? []).slice(0, 10).map((x, i) => (
                <tr key={i} onClick={() => x.bbl && focus(x.bbl, true)} style={{ cursor: x.bbl ? "pointer" : undefined }}>
                  <td className="dim mono">{monthLabel(x.m)}</td>
                  <td>{x.borrower}</td>
                  <td>{x.bbl ? resolveRec(parcels, game, x.bbl)?.address ?? x.bbl : "—"}</td>
                  <td className="dim">{x.how ? LOSS_WORD[x.how] ?? x.how : TYPE_WORD[x.cls]}</td>
                  <td className="num neg">{usd(x.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      {/* -------------------------------------------------------- what it charges */}
      {px && (
        <Section title="What it charges, and why"
          tip="What goes into this lender's interest rates, in points a year over the market rate: what its money costs, the losses it expects, its running costs and the return its owners want. It does not lend for less than its lowest rate below.">
          <div className="grid">
            <Row k="What its money costs" v={`${signedPts(px.fund)} over the market rate · ${signedPts(px.dFund)} against a usual year`} bad={px.dFund > 0.25} good={px.dFund < -0.1} />
            <Row k="Running costs" v={`${px.opex.toFixed(2)}% of its loans a year`} />
            <Row k="Keen to lend" v={l.appetite < 1 ? `${l.appetite.toFixed(2)} of 1 · it lends less, at the same rates` : "Fully"} warn={l.appetite < 0.6} />
            <Row k="New loans it won" v={`${l.wonShare !== undefined ? pc(l.wonShare, 0) : "—"} of all in town over the last year`} />
            <Row k="Against other lenders" v={`${pts(Math.abs(pitch(px) - mktPitch))} ${pitch(px) - mktPitch >= 0 ? "higher" : "lower"} than their average`}
              warn={pitch(px) - mktPitch > 0.25} good={pitch(px) - mktPitch < -0.1} />
          </div>
          <table className="tbl" style={{ marginTop: 6 }}>
            <thead><tr><th>In points a year</th><th className="num" title="In brackets: against a usual year">Loss it expects</th><th className="num" title={l.kind === "fund" ? "What it charges for its investors' money, over what its fee at closing already pays them" : "The return its owners want on their money"}>For its owners</th><th className="num">Lowest it can charge</th>{flagship && <th className="num">Charges today</th>}</tr></thead>
            <tbody>
              {(["income", "construction", "land", "junior"] as LossClass[]).map((c) => (
                <tr key={c}>
                  <td>{TYPE_WORD[c]}</td>
                  <td className={"num" + ((px.dEl[c] ?? 0) > 0.25 ? " neg" : "")}>{(px.el[c] ?? 0).toFixed(2)}{(px.dEl[c] ?? 0) !== 0 ? <span className="dim"> ({(px.dEl[c] ?? 0) >= 0 ? "+" : ""}{(px.dEl[c] ?? 0).toFixed(2)})</span> : null}</td>
                  <td className="num">{(px.cap[c] ?? 0).toFixed(2)}</td>
                  <td className="num">{costFloor(px, c).toFixed(2)}</td>
                  {flagship && <td className="num">{c === "income" ? productSpread(game, flagship).toFixed(2) : "—"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {/* -------------------------------------------------------- terms today */}
      <Section title="Loan terms today" note={<>
        Lending in town is <b>{standardsWord(st)}</b>. This lender lends {pc(adv, 0)} of its usual size. Rates are for you, on a sound office building.
      </>}>
        {products.length ? (
          <div className="cap-lenders-wrap"><table className="tbl credit-tbl cap-terms">
            <thead>
              <tr>
                <th>Loan</th><th className="num" title="The most it lends, as a share of the building's value">Lends up to</th><th className="num">Rate</th>
                <th className="num">Income it needs</th><th className="num">Length</th><th className="num">Loan size</th><th title="The tests a loan must keep passing">Tests</th><th>Status</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => {
                const sheet = statedLtv(game, p, "office", "standard").ltv;
                const bench = p.floating ? shortIndexOf(e) : e.indexRate;
                const rate = bankRatePct(bench, productSpread(game, p), { rel: relDiscount(game, p) });
                const open = !failed && windowOpen(game, p);
                const min = loanMin(game, p);
                const max = holdMaxOf(game, p) ?? 0;
                return (
                  <tr key={p.id}>
                    <td>{p.floating ? "Floating rate" : "Fixed rate"}{p.id === "land" || p.id === "tideLand" ? ", land" : p.id.startsWith("agency") ? ", apartments" : p.mezz ? ", mezzanine" : ""}{p.recourse ? <span className="dim"> · you guarantee it</span> : null}</td>
                    <td className="num" title={`${pc(sheet, 0)} in its normal terms, ${pc(adv, 0)} of that today`}>{pc(sheet * adv, 0)}</td>
                    <td className="num" title={`${p.floating ? "SOFR" : "Base rate"} plus ${pts(rate - bench)}`}>{rate.toFixed(2)}%</td>
                    <td className="num">{onIncome(p) ? `At least ${pc(p.debtYield, 1)} of the loan` : "None, land only"}</td>
                    <td className="num" title={p.ioM >= p.termM ? "Interest-only throughout" : `${p.ioM ? `Interest-only for ${yearsWord(p.ioM)}, then paid` : "Paid"} down over ${p.amortYears} years`}>{Math.round(p.termM / 12)} years<div className="dim debt-sub">{p.ioM >= p.termM ? "interest-only" : `paid down over ${p.amortYears}`}</div></td>
                    <td className="num">{min && max ? `${usd(min)} to ${usd(max)}` : min ? `From ${usd(min)}` : max ? `Up to ${usd(max)}` : "Any size"}</td>
                    <td className="dim">{p.minDSCR > 0 ? `DSCR ${p.minDSCR.toFixed(2)}× · ` : ""}LTV {pc(p.maxLTV, 0)}{p.ltvMaintenance ? "" : " when signed"}</td>
                    <td className={open ? "" : "neg"}>{open ? "Lending" : failed ? "Closed" : "Not lending"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        ) : <div className="dim">It makes construction loans only.</div>}
      </Section>

      {/* ------------------------------------------------------ limits */}
      <Section title="Limit for one borrower">
        <div className="grid">
          <Row k="Limit for one borrower" v={limit === null ? "None of its own: the building and your income set the size" : `${usd(limit)}${l.kind === "bank" ? ", set by law from its capital" : ""}`} />
          {room !== null && <Row k="It could still lend you" v={`${usd(room)}${limit === null || room < limit - yours - 1 ? ", all the spare capital it has" : ""} · you owe ${usd(yours)}`} bad={room <= 0} />}
        </div>
        {classTot > 0 && (
          <div className="dim cap-note" style={{ marginTop: 6 }}>
            By building type: {Object.entries(l.classBook ?? {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${classWord(k)} ${pc(v / classTot, 0)}`).join(" · ")}
          </div>
        )}
        {topBorrowers.length > 0 && (
          <table className="tbl" style={{ marginTop: 6 }}>
            <thead><tr><th>Largest borrowers</th><th className="num">Owes</th><th className="num">Share of its loans</th>{limit !== null && <th className="num">Share of the limit</th>}</tr></thead>
            <tbody>
              {topBorrowers.map(([id, amt]) => (
                <tr key={id} style={id === "player" ? { background: "rgba(120,100,70,0.10)" } : undefined}>
                  <td>{borrowerName(id)}</td>
                  <td className="num">{usd(amt)}</td>
                  <td className="num">{pc(named > 0 ? amt / named : 0, 1)}</td>
                  {limit !== null && <td className={"num" + (Math.round(amt / limit * 100) > 100 ? " neg" : "")}>{limit > 0 ? pc(amt / limit, 0) : "—"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      {/* ---------------------------------------------------- you and them */}
      <Section title="Relationship" tip="Grows when you pay on time. Falls when a loan breaks a covenant, goes into default, or you hand a building back.">
        <div className="grid">
          <Row k="Relationship score" v={`${rel.toFixed(0)} of 100`} good={rel >= 55} bad={rel < 15} />
          <Row k="Your record" v={(() => { const d = creditDiscount(game); return d > 0 ? `${pts(d)} off your rate` : d < 0 ? `${pts(-d)} added to your rate` : "No effect on your rate"; })()} good={creditDiscount(game) > 0} bad={creditDiscount(game) < 0} />
          {l.kind === "bank" && <Row k="Already borrowing here" v={regularOff(game, l.name) > 0 ? `${pts(regularOff(game, l.name))} off your rate on a new loan here` : "Nothing yet. A loan here, paid on time, lowers the rate on the next"} good={regularOff(game, l.name) > 0} />}
          <Row k="If you could not repay" v={`${mood.willExtend ? "It would give you more time" : "It would not give you more time"} · ${mood.why}`} bad={!mood.willExtend} />
          {mood.willExtend && <Row k="Extension terms" v={`12 months, twice at most · ${+(mood.feePct * 100).toFixed(2)}% fee · ${mood.bumpPct > 0 ? `+${+mood.bumpPct.toFixed(2)} points on the rate` : "same rate"} · ${mood.paydownPct > 0 ? `pay ${pc(mood.paydownPct, 0)} of the loan now` : "nothing paid down"} · it keeps the building's spare cash`} />}
          <Row k="Can it afford to wait" v={cond.healthy ? "Yes" : cond.stretched ? "Barely" : "No"} bad={!cond.stretched} />
        </div>
        {mine.length > 0 && (
          <table className="tbl" style={{ marginTop: 6 }}>
            <thead><tr><th>Your loans</th><th>Kind</th><th className="num">Balance</th><th>Status</th></tr></thead>
            <tbody>
              {mine.map((x, i) => (
                <tr key={i} onClick={() => x.bbl && focus(x.bbl, true)} style={{ cursor: x.bbl ? "pointer" : undefined }}>
                  <td>{x.bbl ? resolveRec(parcels, game, x.bbl)?.address ?? x.bbl : x.kind === "line" ? "Line of credit" : "Portfolio facility"}</td>
                  <td>{LOAN_WORD[x.kind] ?? x.kind}</td>
                  <td className="num">{usd(x.balance)}</td>
                  <td className={["current", "construction"].includes(mineStatus(x)) ? "dim" : "neg"}>{statusWord(mineStatus(x))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      {/* ---------------------------------------------------- the loan book */}
      <Section title={`Its loans in town · ${statement.length}`}
        note={unlisted.length ? `${usd(unlisted.reduce((a, x) => a + x.balance, 0))} more is not in this list: ${unlistedWords}.` : undefined}>
        {statement.length ? (
          <table className="tbl">
            <thead>
              <tr><th>Property</th><th>Borrower</th><th className="num">Balance</th><th className="num">Rate</th><th className="num">Matures</th><th className="num" title="The loan over the building's value when it was signed, and over its appraised value today. The lender's own appraisal is taken once a year, so its figure can differ.">LTV then → now</th><th>Status</th></tr>
            </thead>
            <tbody>
              {[...statement].sort((a, b) => b.balance - a.balance).map((r) => (
                <tr key={r.bbl + r.borrower} onClick={() => focus(r.bbl, true)}
                  style={{ cursor: "pointer", ...(r.yours ? { background: "rgba(120,100,70,0.10)" } : {}) }}>
                  <td>{resolveRec(parcels, game, r.bbl)?.address ?? r.bbl}{r.dev && <span className="dim"> · under construction</span>}</td>
                  <td className={r.yours ? "" : "dim"}>{r.borrower}</td>
                  <td className="num">{usd(r.balance)}</td>
                  <td className="num">{r.rate > 0 ? `${r.rate.toFixed(2)}%` : "—"}</td>
                  <td className="num">{monthLabel(r.matM)}</td>
                  <td className="num">
                    {r.origLtv !== null ? pc(r.origLtv, 0) : "—"} → {r.curLtv !== null ? <span className={r.curLtv > 1 ? "neg" : undefined}>{pc(r.curLtv, 0)}</span> : "—"}
                  </td>
                  <td className={r.bad ? "neg" : "dim"}>{r.dev ? "Under construction" : statusWord(r.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="dim">None</div>}
      </Section>

      {/* ---------------------------------------------------- the record */}
      <Section title="History" tip="The lender's own money over its loans, quarter by quarter, against what it aims to hold.">
        {hist.length > 1 ? (
          <>
            <LineChart height={150}
              series={[{ label: "capital ratio", color: "#3d6f9e", pts: hist.map((v) => v * 100) }]}
              bands={[{ at: c.target * 100, label: "its target", color: "#8b8370" }, ...(l.kind === "conduit" ? [] : [{ at: c.target * 22, label: "closed by regulators" }])]}
              yFmt={(v) => `${v.toFixed(1)}%`}
              xLabels={[`${Math.round(hist.length / 4)} years ago`, "now"]}
              xAt={(i) => { const q = hist.length - 1 - i; return q === 0 ? "now" : `${q} quarter${q === 1 ? "" : "s"} ago`; }} />
          </>
        ) : <div className="dim">None</div>}
        {news.length > 0 && (
          <ul className="news-list" style={{ marginTop: 6 }}>
            {news.map((n, i) => <li key={i} className={n.kind === "warn" ? "neg" : undefined}><span className="dim mono">{monthLabel(n.q)}</span> {n.text}</li>)}
          </ul>
        )}
      </Section>
    </div>
  );
}
