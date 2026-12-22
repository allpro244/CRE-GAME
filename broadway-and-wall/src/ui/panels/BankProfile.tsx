import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { resolveRec } from "@/iface/gen/value";
import { lenderHealth, capitalRatio, lenderBlurb, stayingPower, lenderConstitution, lenderPressure, marketDepositRate } from "@/iface/gen/lenders";
import type { Lender } from "@/shared/engineTypes";
import { statedLtv, advanceFactor, windowOpen, loanMin, holdMaxOf, singleNameCap, lenderRelOf, relDiscount, creditDiscount, relAdvance, underwritingStandards, standardsWord, productSpread, onIncome } from "@/iface/gen/debt";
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
import { useDeskView, openViewOn } from "@/ui/deskView";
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
const pts = (x: number) => `${x.toFixed(2)} pts`;
const KIND_WORD: Record<string, string> = {
  bank: "Commercial bank · funded by deposits",
  life: "Life insurer · lends its general account",
  conduit: "CMBS conduit · sells its loans into bond trusts",
  fund: "Debt fund · committed capital from investors",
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
  const lenders = game.lenders ?? [];
  const names = lenders.map((l) => l.name);
  // Nothing open until a row is clicked (or a BankLink deep-links a desk).
  const [sel, setSel] = useDeskView<string>("banks", "", names);
  if (!lenders.length) return <div className="dim">None</div>;
  const l = lenders.find((x) => x.name === sel) ?? null;
  const yourLine = lineLender(game);
  const e = game.econ;
  return (
    <>
      {/* ONE TABLE OF LENDERS: what you owe each, where its capital and
          appetite stand, and the best coupon it quotes today on its own
          sheets (the same `bankRatePct` read the file's terms table makes,
          clean office, your file). A row opens the desk's whole file below. */}
      <table className="tbl cap-lenders">
        <thead>
          <tr>
            <th>Lender</th><th>Standing</th>
            <th className="num has-gloss" title="Capital ratio against the desk's own target. Red under 0.7×; a bank is seized near 0.22× of target.">Capital ×</th>
            <th className="num has-gloss" title="Willingness to lend, 0–1. Below 0.12 it is not quoting.">Appetite</th>
            <th className="num has-gloss" title="Share of town loans in default or late.">Late</th>
            <th className="num">You owe</th>
            <th className="num has-gloss" title="Lowest coupon among its products quoting today, clean office, your file.">Best rate</th>
            <th className="num has-gloss" title="Advance against its stated LTV sheet today, after its appetite.">Advance</th>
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
                <td>
                  <span className="cap-caret">{on ? "▾" : "▸"}</span> <b>{x.name}</b>
                  {yourLine?.id === x.id ? <span className="dim"> · your line</span> : null}
                </td>
                <td className={h.bad || failed ? "neg" : ""}>{failed ? "closed" : sp.word}</td>
                <td className={"num" + (mult < 0.7 ? " neg" : "")}>{failed ? "—" : `${mult.toFixed(2)}×`}</td>
                <td className="num">{failed ? "—" : x.appetite.toFixed(2)}</td>
                <td className={"num" + (x.delinquent > 0.045 ? " neg" : "")}>{pc(x.delinquent, 1)}</td>
                <td className="num">{x.yours > 0 ? usd(x.yours) : "—"}</td>
                <td className="num">{best !== null ? `${best.toFixed(2)}%` : <span className="neg">{failed ? "closed" : "not quoting"}</span>}</td>
                <td className="num">{failed ? "—" : pc(advanceFactor(game, x.name), 0)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {l && <BankFile l={l} />}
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
    income: "Mortgages on income property", construction: "Construction", land: "Land", junior: "Bridge and mezzanine",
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
  const isBank = game.bankId === l.id;

  // --- what it will write today ----------------------------------------
  const products = PRODUCTS.filter((p) => p.lender === l.name);
  const st = underwritingStandards(game);
  const adv = advanceFactor(game, l.name);

  // --- concentration ---------------------------------------------------
  const nameLimit = l.book * singleNameCap(l.kind);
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

  // --- the record --------------------------------------------------------
  const hist = l.capHist ?? [];
  const news = (game.news ?? []).filter((n) => n.text.includes(l.name)).slice(0, 15);
  const inc = l.incYr;
  const prev = l.incPrevYr;
  // The year's books close in the tick that lands on a multiple of twelve
  // (January); from then until the next tick "this year" holds nothing.
  const monthsIn = game.month % 12;
  // A cost (`neg`) reads with a minus; one that came back (recoveries over charge-offs, a tax credit) reads as income.
  const cur = (v: number, neg = false) => monthsIn === 0 ? "—" : usd(neg ? -v : v);
  const prv = (v: number | undefined, neg = false) => prev && v !== undefined ? usd(neg ? -v : v) : "—";

  return (
    <div style={{ marginTop: 14 }}>
      {/* ---------------------------------------------------------- who */}
      <div className="deal">
        <div className="deal-head has-gloss" title={`${KIND_WORD[l.kind] ?? l.kind}. ${lenderBlurb(l.name)}`}>{l.name}</div>
        <div className="grid">
          <Row k="Standing" v={`${h.word} · ${sp.why}`} bad={h.bad} />
          <Row k="Status" bad={failed}
            v={failed
              ? `Closed ${monthLabel(l.failedM!)}${l.reopenM !== undefined ? ` · reopens ~${monthLabel(l.failedM! + l.reopenM)}` : ""}`
              : l.appetite < 0.12 ? "Open · not quoting (capital)"
                : "Open · quoting"} />
          {(l.receiverUntilM ?? -1) > game.month && (
            <Row k="Receiver" v={`Selling failed lender's loans until ${monthLabel(l.receiverUntilM!)}`} bad />
          )}
          <Row k="Your relationship" v={[
            isBank ? "operating bank" : null,
            yourLine ? ((game.loc?.balance ?? 0) > 0 ? `line of credit · ${usd(game.loc!.balance)} drawn` : "line of credit (undrawn)") : null,
            l.yours > 0 ? `${usd(l.yours)} of your debt` : null,
          ].filter(Boolean).join(" · ") || "none"} />
        </div>
      </div>

      {/* ---------------------------------------------------- balance sheet */}
      <Section title="Balance sheet">
        <div className="grid">
          <Row k="Total book" v={usd(l.book)} />
          <Row k="Named loans" v={`${usd(named)} · yours ${usd(yours)} · other mortgages ${usd(streetTerm)}${streetLines ? ` · other lines ${usd(streetLines)}` : ""}${cranes ? ` · construction ${usd(cranes)}` : ""}`} />
          <Row k="Private owners' mortgages" v={`${usd(sum((x) => x.borrower.startsWith("h:")))} · families, partnerships and institutions on the deed register`} />
          <Row k="Capital" v={usd(l.capital)} bad={l.capital <= 0} />
          <Row k="Capital ratio" v={`${pc(cr, 2)} vs ${pc(c.target, 1)} target · ${(cr / Math.max(0.01, c.target)).toFixed(2)}× · `
            + `${l.kind === "conduit" ? "conduits not seized" : `seized near ${pc(c.target * 0.22, 1)}`}`}
            bad={cr < c.target * 0.7} good={cr > c.target * 1.15} />
          {l.dep?.rate !== undefined ? (() => {
            const d = l.dep!;
            const mkt = marketDepositRate(game);
            const gap = mkt !== undefined ? d.rate! - mkt : 0;
            return (
              <>
                <Row k="Deposits" v={`${usd(d.total)} · ${pc(d.uninsuredShare, 0)} uninsured`
                  + (d.flowYr !== undefined ? ` · ${d.flowYr >= 0 ? "+" : ""}${pc(d.flowYr, 0)} / yr` : "")}
                  warn={(d.flowYr ?? 0) < -0.1} good={(d.flowYr ?? 0) > 0.1} />
                <Row k="Deposit rate" v={`${d.rate!.toFixed(2)}%`
                  + (mkt !== undefined ? ` · ${Math.abs(gap) < 0.05 ? "at market" : `${gap > 0 ? "+" : "−"}${Math.abs(gap).toFixed(2)}pt vs market ${mkt.toFixed(2)}%`}` : "")}
                  warn={gap > 0.4} />
                <Row k="Wholesale funding" v={`${usd(d.wholesale ?? 0)} · advances, brokered CDs, repo · ${pc(l.book > 0 ? (d.wholesale ?? 0) / l.book : 0, 0)} of book`}
                  bad={l.book > 0 && (d.wholesale ?? 0) / l.book > c.wholesale + 0.1} />
                <Row k="Cash & securities" v={usd(d.liquid ?? 0)} />
                <Row k="Cost of funds" v={`${(l.fundCost ?? 0).toFixed(2)}%`} />
              </>
            );
          })() : <Row k="Funding mix" v={`${pc(c.wholesale, 0)} wholesale · ${pc(1 - c.wholesale, 0)} core`} />}
          {c.adc > 0 && <Row k="Construction & land" v={`${pc(c.adc, 0)} of book (policy)`} />}
          <Row k="Pressure to sell" v={`${(lenderPressure(l) * 100).toFixed(0)} / 100 · ${lenderPressure(l) > 0.4 ? "high · discounted note/REO sales" : lenderPressure(l) > 0 ? "moderate" : "none"}`} bad={lenderPressure(l) > 0.4} />
        </div>
      </Section>

      {/* -------------------------------------------------- income statement */}
      <Section title="Income statement">
        {inc ? (
          <table className="tbl">
            <thead><tr><th></th><th className="num">{monthsIn === 0 ? "Year just closed" : `YTD · ${monthsIn} mo`}</th><th className="num">Last year</th></tr></thead>
            <tbody>
              <tr><td>Interest income</td><td className="num">{cur(inc.interest)}</td><td className="num">{prv(prev?.interest)}</td></tr>
              <tr><td>Cost of funds{(l.panicBps ?? 0) > 0 ? " (incl. panic surcharge)" : ""}</td><td className="num">{cur(inc.funding, true)}</td><td className="num">{prv(prev?.funding, true)}</td></tr>
              <tr><td>Charge-offs less recoveries, borne by this capital</td><td className="num">{cur(inc.losses, true)}</td><td className="num">{prv(prev?.losses, true)}</td></tr>
              <tr><td>Operating costs ({c.opexPct.toFixed(2)}% of book/yr)</td><td className="num">{cur(inc.opex, true)}</td><td className="num">{prv(prev?.opex, true)}</td></tr>
              <tr><td>Tax ({pc(c.taxRate, 0)})</td><td className="num">{cur(inc.tax, true)}</td><td className="num">{prv(prev?.tax, true)}</td></tr>
              <tr><td><b>Net income</b></td><td className={"num" + (l.netIncomeYr < 0 ? " neg" : "")}><b>{cur(l.netIncomeYr)}</b></td><td className={"num" + ((prev?.netIncome ?? 0) < 0 ? " neg" : "")}><b>{prv(prev?.netIncome)}</b></td></tr>
              <tr><td>Older write-offs (to capital)</td><td className="num">{(inc.writeOffs ?? 0) > 0 ? cur(inc.writeOffs!, true) : "—"}</td><td className="num">{prev?.writeOffs ? prv(prev.writeOffs, true) : "—"}</td></tr>
              <tr><td>Dividends</td><td className="num">{(l.divYr ?? 0) > 0 ? cur(l.divYr!) : "—"}</td><td className="num">{prev?.dividends ? prv(prev.dividends) : "—"}</td></tr>
            </tbody>
          </table>
        ) : <div className="dim">None</div>}
        <div className="grid" style={{ marginTop: 8 }}>
          <Row k="Book yield" v={l.bookYield !== undefined ? `${l.bookYield.toFixed(2)}% · reprices as loans roll` : "—"} />
          <Row k="Cost of funds" v={l.fundCost !== undefined ? `${Math.max(0, l.fundCost).toFixed(2)}%${(l.panicBps ?? 0) > 0 ? ` + ${(l.panicBps! * 100).toFixed(0)}bp panic surcharge` : ""}` : "—"} />
          <Row k="Net interest margin" v={`${pts(nim)} · normal ${pts(c.normalNim)}`} bad={nim < c.normalNim * 0.5} />
          <Row k="Return on assets" v={l.book <= 0 ? "—"
            : monthsIn > 0 ? `${pc((l.netIncomeYr * 12 / monthsIn) / l.book, 2)} YTD annualized`
            : prev ? `${pc(prev.netIncome / l.book, 2)} last year` : "—"} />
        </div>
      </Section>

      {/* ------------------------------------------------------ credit quality */}
      <Section title="Credit quality">
        <div className="grid">
          <Row k="Delinquent (total)" v={pc(l.delinquent, 2)} bad={l.delinquent > 0.045} />
          <Row k="Named in default" v={`${usd(defaulted)}${named > 0 ? ` · ${pc(defaulted / named, 1)} of named` : ""}`} bad={defaulted > 0} />
          <Row k="Named on watch" v={usd(watch)} />
          <Row k="Charge-offs this year" v={usd(l.chargeOffsYr)} />
          <Row k="Lifetime losses" v={usd(l.chargeOffsTotal)} />
        </div>
        {types.length > 0 && (
          <table className="tbl" style={{ marginTop: 6 }}>
            <thead><tr><th>Loans by type</th><th className="num">Loans</th><th className="num">Balance</th><th className="num">% of book</th><th className="num">Not paying</th><th className="num">On watch</th><th className="num">Loss rate it prices</th></tr></thead>
            <tbody>
              {types.map((t) => (
                <tr key={t.c}>
                  <td>{TYPE_WORD[t.c]}</td>
                  <td className="num">{t.n}</td>
                  <td className="num">{usd(t.bal)}</td>
                  <td className="num">{pc(l.book > 0 ? t.bal / l.book : 0, 0)}</td>
                  <td className={"num" + (t.def > 0 ? " neg" : "")}>{t.bal > 0 ? pc(t.def / t.bal, 1) : "—"}</td>
                  <td className="num">{t.bal > 0 ? pc(t.wat / t.bal, 1) : "—"}</td>
                  <td className="num">{px?.el[t.c] !== undefined ? `${px.el[t.c]!.toFixed(2)}% / yr` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {(l.lossLog ?? []).length > 0 && (
          <table className="tbl" style={{ marginTop: 6 }}>
            <thead><tr><th>Recent charge-offs</th><th>Borrower</th><th>Property</th><th>How</th><th className="num">Loss</th></tr></thead>
            <tbody>
              {(l.lossLog ?? []).slice(0, 10).map((x, i) => (
                <tr key={i} onClick={() => x.bbl && focus(x.bbl, true)} style={{ cursor: x.bbl ? "pointer" : undefined }}>
                  <td className="dim mono">{monthLabel(x.m)}</td>
                  <td>{x.borrower}</td>
                  <td>{x.bbl ? resolveRec(parcels, game, x.bbl)?.address ?? x.bbl : "—"}</td>
                  <td className="dim">{x.how ?? TYPE_WORD[x.cls]}</td>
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
          tip="Points a year over the market rate. The sheet is the desk's rate card in an ordinary year; the rest is this desk's own books today. Expected loss is two-thirds this desk's own loss experience and a third the industry's long-run rate. Capital is what it holds per dollar at its target × the return its owners want. Floor: funding + loss + running cost; it will not lend below that.">
          <div className="grid">
            <Row k="Funding" v={`${px.fund >= 0 ? "+" : ""}${px.fund.toFixed(2)} vs the market rate · ${px.dFund >= 0 ? "+" : ""}${px.dFund.toFixed(2)} vs its usual mix`} bad={px.dFund > 0.25} good={px.dFund < -0.1} />
            <Row k="Running cost" v={`${px.opex.toFixed(2)} of book a year`} />
            <Row k="Rationing" v={l.appetite < 1 ? `appetite ${l.appetite.toFixed(2)} · writes less, not dearer` : "none · lending freely"} warn={l.appetite < 0.6} />
            <Row k="Competition" v={`won ${l.wonShare !== undefined ? pc(l.wonShare, 0) : "—"} of the town's new loans in the last year · each loan priced against the best other offer`} />
            <Row k="Quote vs market" v={`${pitch(px) - mktPitch >= 0 ? "+" : "−"}${Math.abs(pitch(px) - mktPitch).toFixed(2)} pts against the other desks' average pitch`}
              warn={pitch(px) - mktPitch > 0.25} good={pitch(px) - mktPitch < -0.1} />
          </div>
          <table className="tbl" style={{ marginTop: 6 }}>
            <thead><tr><th>Loan type</th><th className="num">Expected loss</th><th className="num">Capital</th><th className="num">Floor</th>{flagship && <th className="num">{flagship.label.split(" · ").slice(1).join(" · ") || "Sheet"} today</th>}</tr></thead>
            <tbody>
              {(["income", "construction", "land", "junior"] as LossClass[]).map((c) => (
                <tr key={c}>
                  <td>{TYPE_WORD[c]}</td>
                  <td className={"num" + ((px.dEl[c] ?? 0) > 0.25 ? " neg" : "")}>{(px.el[c] ?? 0).toFixed(2)}{(px.dEl[c] ?? 0) !== 0 ? <span className="dim"> ({(px.dEl[c] ?? 0) >= 0 ? "+" : ""}{(px.dEl[c] ?? 0).toFixed(2)})</span> : null}</td>
                  <td className="num">{(px.cap[c] ?? 0).toFixed(2)}</td>
                  <td className="num">{costFloor(px, c).toFixed(2)}</td>
                  {flagship && <td className="num">{c === "income" ? `${productSpread(game, flagship).toFixed(2)}` : ""}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {/* -------------------------------------------------------- terms today */}
      <Section title="Loan terms today" note={<>
        Standards <b>{standardsWord(st)}</b> ({st >= 0 ? "+" : ""}{st.toFixed(2)}) · appetite <b>{l.appetite.toFixed(2)}</b> · advance {pc(adv, 0)} of sheet · coupons for clean office, your file
      </>}>
        {products.length ? (
          <table className="tbl">
            <thead>
              <tr>
                <th>Product</th><th className="num">Sheet today</th><th className="num">After appetite</th><th className="num">Coupon</th>
                <th className="num">DSCR / debt yield</th><th className="num">Term · IO · amort</th><th className="num">Loan size</th><th>Covenants</th><th>Open?</th>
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
                    <td>{p.label.split(" · ").slice(1).join(" · ") || p.label}{p.recourse && !p.label.includes("recourse") ? <span className="dim"> · recourse</span> : null}</td>
                    <td className="num">{pc(sheet, 0)}</td>
                    <td className="num">{pc(sheet * adv, 0)}</td>
                    <td className="num">{rate.toFixed(2)}%<span className="dim"> ({p.floating ? "short" : "loan"} index + {(rate - bench).toFixed(2)})</span></td>
                    <td className="num">{onIncome(p) ? `own model · ${pc(p.debtYield, 1)}` : "land"}</td>
                    <td className="num">{Math.round(p.termM / 12)}y · {Math.round(p.ioM / 12)}y · {p.amortYears}y</td>
                    <td className="num">{min && max ? `${usd(min)} – ${usd(max)}` : min ? `from ${usd(min)}` : max ? `up to ${usd(max)}` : "any size"}</td>
                    <td className="dim">{p.minDSCR > 0 ? `DSCR ${p.minDSCR.toFixed(2)} · ` : ""}LTV {pc(p.maxLTV, 0)}{p.ltvMaintenance ? "" : " at origination"}</td>
                    <td className={open ? "" : "neg"}>{open ? "quoting" : failed ? "closed" : "window shut"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <div className="dim">Construction loans only</div>}
      </Section>

      {/* ------------------------------------------------------ limits */}
      <Section title="Limits and concentration">
        <div className="grid">
          <Row k="Single-borrower limit" v={`${pc(singleNameCap(l.kind), 0)} of book · ${usd(nameLimit)}`} />
          <Row k="Your headroom" v={`${usd(Math.max(0, nameLimit - l.yours))} (used ${usd(l.yours)})`} bad={l.yours > nameLimit * 0.85} />
        </div>
        {classTot > 0 && (
          <div className="dim cap-note" style={{ marginTop: 6 }}>
            By class: {Object.entries(l.classBook ?? {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${pc(v / classTot, 0)}`).join(" · ")}
          </div>
        )}
        {topBorrowers.length > 0 && (
          <table className="tbl" style={{ marginTop: 6 }}>
            <thead><tr><th>Top borrowers</th><th className="num">Owed</th><th className="num">% of book</th><th className="num">% of limit</th></tr></thead>
            <tbody>
              {topBorrowers.map(([id, amt]) => (
                <tr key={id} style={id === "player" ? { background: "rgba(120,100,70,0.10)" } : undefined}>
                  <td>{borrowerName(id)}</td>
                  <td className="num">{usd(amt)}</td>
                  <td className="num">{pc(l.book > 0 ? amt / l.book : 0, 1)}</td>
                  <td className={"num" + (amt > nameLimit ? " neg" : "")}>{pc(nameLimit > 0 ? amt / nameLimit : 0, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      {/* ---------------------------------------------------- you and them */}
      <Section title="Relationship" tip="Builds with on-time payment; lost on covenant breach, workout or deed in lieu.">
        <div className="grid">
          <Row k="Relationship score" v={`${rel.toFixed(0)} / 100`} good={rel >= 55} bad={rel < 15} />
          <Row k="Your record" v={(() => { const d = creditDiscount(game); return d > 0 ? `−${(d * 100).toFixed(0)}bp` : d < 0 ? `+${(-d * 100).toFixed(0)}bp` : "none"; })()} good={creditDiscount(game) > 0} bad={creditDiscount(game) < 0} />
          {products[0] && <Row k="LTV benefit" v={relAdvance(game, products[0]) > 0 ? `+${(relAdvance(game, products[0]) * 100).toFixed(1)} pts` : "none"} />}
          <Row k="On default today" v={`${mood.willExtend ? "would extend" : "would not extend"} · ${mood.why}`} bad={!mood.willExtend} />
          {mood.willExtend && <Row k="Extension terms" v={`${pc(mood.feePct, 0)} fee · +${mood.bumpPct.toFixed(1)} coupon · ${pc(mood.paydownPct, 0)} paydown · cash sweep`} />}
          <Row k="Lender condition" v={cond.healthy ? "healthy" : cond.stretched ? "stretched" : "impaired"} bad={!cond.stretched} />
        </div>
        {mine.length > 0 && (
          <table className="tbl" style={{ marginTop: 6 }}>
            <thead><tr><th>Your loans</th><th>Kind</th><th className="num">Balance</th><th>Status</th></tr></thead>
            <tbody>
              {mine.map((x, i) => (
                <tr key={i} onClick={() => x.bbl && focus(x.bbl, true)} style={{ cursor: x.bbl ? "pointer" : undefined }}>
                  <td>{x.bbl ? resolveRec(parcels, game, x.bbl)?.address ?? x.bbl : x.kind === "line" ? "Line of credit" : "Portfolio facility"}</td>
                  <td>{x.kind}</td>
                  <td className="num">{usd(x.balance)}</td>
                  <td className={x.status === "default" ? "neg" : x.status === "watch" ? "" : "dim"}>{x.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      {/* ---------------------------------------------------- the loan book */}
      <Section title={`Loan book · ${statement.length} loan${statement.length === 1 ? "" : "s"}`}>
        {statement.length ? (
          <table className="tbl">
            <thead>
              <tr><th>Property</th><th>Borrower</th><th className="num">Balance</th><th className="num">Rate</th><th className="num">Maturity</th><th className="num">LTV then → now</th><th>Standing</th></tr>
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
                  <td className={r.bad ? "neg" : "dim"}>{r.dev ? "takeout at delivery" : r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="dim">None</div>}
      </Section>

      {/* ---------------------------------------------------- the record */}
      <Section title="History" tip="Capital ratio, quarterly, against the desk's own target.">
        {hist.length > 1 ? (
          <>
            <LineChart height={150}
              series={[{ label: "capital ratio", color: "#3d6f9e", pts: hist.map((v) => v * 100) }]}
              bands={[{ at: c.target * 100, label: "own target", color: "#8b8370" }, ...(l.kind === "conduit" ? [] : [{ at: c.target * 22, label: "seized" }])]}
              yFmt={(v) => `${v.toFixed(1)}%`}
              xLabels={[`${Math.round(hist.length / 4)} yrs ago`, "now"]}
              xAt={(i) => { const q = hist.length - 1 - i; return q === 0 ? "now" : `${q} qtr${q === 1 ? "" : "s"} ago`; }} />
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
