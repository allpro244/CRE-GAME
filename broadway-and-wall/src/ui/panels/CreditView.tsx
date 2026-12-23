// The top of Capital, Lenders: how tight lending is and which way it is going, the best loan on your building against
// a year ago with what changed it, and your loans coming due. Every number is the engine's own answer
// (engine-rs/src/actions/creditreads.rs); the page only prints them. The lenders' table and files follow in BankProfile.
import { useState } from "react";
import { useStore } from "@/state/store";
import { useNativeReads } from "@/state/nativeReads";
import { monthLabel } from "@/shared/types";
import { resolveRec } from "@/iface/gen/value";
import { bestLoanCompare, loansDue, standardsWord, underwritingStandards } from "@/iface/gen/debt";
import type { BestLoanCompare, LoanDue, QuotedLoan } from "@/iface/gen/debt";
import { LineChart } from "@/ui/Chart";
import { usd } from "@/ui/format";
import { openViewOn } from "@/ui/deskView";
import { BankLink } from "@/ui/panels/BankProfile";

const pc = (x: number) => `${Math.round(x * 100)}%`;
const rate = (x: number) => `${x.toFixed(2)}%`;
const signed = (x: number, say: (v: number) => string) => `${x < 0 ? "−" : "+"}${say(Math.abs(x))}`;
const pts = (x: number) => `${x.toFixed(2)} points`;
/** Red on the Debt page from here too: a loan due within two years. */
const DUE_M = 24;

/** Lending standards as a line, and in words against a year ago. */
function Standards() {
  const game = useStore((s) => s.game)!;
  const st = underwritingStandards(game);
  const log = game.creditLog;
  const line = log?.st ?? [];
  const ago = line.length > 12 ? line[line.length - 13] : undefined;
  // a tenth of the scale: less than that is no change worth a word
  const step = ago === undefined ? 0 : Math.round((st - ago) * 10);
  const than = ago === undefined ? null : step < 0 ? "Tighter than a year ago" : step > 0 ? "Looser than a year ago" : "About the same as a year ago";
  const back = line.length - 1;
  return (
    <>
      <div className="page-section has-gloss" title={`How much income lenders want behind a loan. ${st.toFixed(2)} today, from +1, the easiest, to −1, the strictest.`}>How hard loans are to get</div>
      <div className="credit-say">Lending is <b className={st <= -0.15 ? "neg" : ""}>{standardsWord(st)}</b>.{than ? ` ${than}.` : ""}</div>
      {log?.why && <div className="cap-note"><span className="dim">{monthLabel(log.bandM)}:</span> {log.why}</div>}
      {line.length > 2 ? (
        <LineChart height={200} bandsLeft
          series={[{ label: "lending standards", color: "#3d6f9e", pts: line }]}
          bands={[{ at: 0, label: "normal", color: "#8b8370" }, { at: -0.15, label: "tight" }, { at: -0.5, label: "very tight" }]}
          yFmt={(v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${+Math.abs(v).toFixed(2)}`}
          xLabels={[monthLabel(log!.m - back), monthLabel(log!.m)]}
          xAt={(i) => `${monthLabel(log!.m - back + i)}: ${standardsWord(line[i])}`} />
      ) : <div className="dim">The chart starts after three months.</div>}
    </>
  );
}

const loanWords = (l: QuotedLoan | null) => l
  ? <><b className="mono">{usd(l.amount)}</b> at <b className="mono">{rate(l.ratePct)}</b>{l.floating ? " floating" : ""}<div className="dim debt-sub"><BankLink name={l.lender} />, {pc(l.ltv)} of value</div></>
  : <span className="neg">No long-term loan on offer</span>;
const earns = (noi: number) => noi < 0 ? `loses ${usd(-noi)} a year` : `earns ${usd(noi)} a year`;

const marks = (n: number) => n === 0 ? "Clean" : `${n} mark${n === 1 ? "" : "s"} on it`;

/** The best long-term loan now against a year ago, and what each cause did to its size. */
function BestLoan() {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const [pick, setPick] = useState("");
  // the buildings that can carry a mortgage, the most valuable first
  const mine = Object.values(game.holdings).map((h) => ({ h, rec: resolveRec(parcels, game, h.bbl) }))
    .filter((x) => x.rec && x.rec.class !== "land" && x.rec.bldgArea > 0)
    .sort((a, b) => (b.h.yrApprV ?? b.h.costBasis) - (a.h.yrApprV ?? a.h.costBasis));
  const bbl = mine.some((x) => x.h.bbl === pick) ? pick : mine[0]?.h.bbl ?? "";
  const c = bestLoanCompare(game, parcels, bbl);
  if (!c) return null;
  return (
    <>
      <div className="page-section has-gloss" title="The largest long-term loan any lender would write today. Bridge and mezzanine loans are left out.">The best loan on offer</div>
      <div className="credit-say">
        {c.reference ? <>For a typical office building, <a className="lnk" onClick={() => useStore.getState().focus(c.bbl, true)}>{c.address}</a>. You own none that can carry a mortgage.</>
          : mine.length > 1 ? (
            <label>For <select value={bbl} onChange={(e) => setPick(e.target.value)}>
              {mine.map(({ h, rec }) => <option key={h.bbl} value={h.bbl}>{rec!.address}</option>)}
            </select></label>
          ) : <>For <a className="lnk" onClick={() => useStore.getState().focus(c.bbl, true)}>{c.address}</a>.</>}
      </div>
      {c.then && c.by ? <Changes c={c} /> : (
        <table className="tbl credit-tbl">
          <tbody><tr><td>Loan today</td><td>{loanWords(c.now)}</td></tr></tbody>
        </table>
      )}
    </>
  );
}

function Changes({ c }: { c: BestLoanCompare }) {
  const then = c.then!, by = c.by!;
  const game = useStore((s) => s.game)!;
  const log = game.creditLog;
  const stThen = log ? log.st[log.st.length - 1 - (log.m - then.m)] : undefined;
  const effect = (x: number) => Math.abs(x) < 1000 ? <td className="num dim">None</td> : <td className={"num " + (x < 0 ? "neg" : "pos")}>{signed(x, usd)}</td>;
  const total = (c.now?.amount ?? 0) - (then.loan?.amount ?? 0);
  // the rate is its benchmark plus the lender's margin, so its change is theirs
  const dRate = c.now && then.loan ? c.now.ratePct - then.loan.ratePct : 0;
  const dBench = c.now && then.loan ? c.now.bench - then.loan.bench : 0;
  const rateWords = !c.now || !then.loan ? null
    : c.now.floating !== then.loan.floating ? `Rate ${signed(dRate, pts)}: a ${c.now.floating ? "floating" : "fixed"} loan now, a ${then.loan.floating ? "floating" : "fixed"} one then.`
    : `Rate ${signed(dRate, pts)}: ${signed(dBench, pts)} from the ${c.now.floating ? "short rate" : "base rate"}, ${signed(dRate - dBench, pts)} from the lender's margin.`;
  return (
    <>
      <table className="tbl credit-tbl credit-why">
        <thead><tr><th></th><th>{monthLabel(then.m)}</th><th>Now</th><th className="num">Effect on the loan</th></tr></thead>
        <tbody>
          <tr className="credit-loan"><td>Best loan</td><td>{loanWords(then.loan)}</td><td>{loanWords(c.now)}</td>
            <td className={"num " + (total < 0 ? "neg" : total > 0 ? "pos" : "")}><b>{Math.abs(total) < 1000 ? "None" : signed(total, usd)}</b></td></tr>
          <tr><td title="The 10-year Treasury rate and the short rate. Dearer interest leaves less income to cover the loan.">Interest rates</td>
            <td>Base rate {rate(then.idx)}</td><td>Base rate {rate(c.idx)}</td>{effect(by.rates)}</tr>
          <tr><td title="What it is worth and what it earns, as the lenders read them.">The building</td>
            <td>Worth {usd(then.value)}, {earns(then.noi)}</td><td>Worth {usd(c.value)}, {earns(c.noi)}</td>{effect(by.building)}</tr>
          <tr><td title="What is left after the others: the income they want behind a loan, their margins, how keen each is to lend, and how much more each will lend you on top of what you owe it already.">The lenders</td>
            <td>{stThen !== undefined ? <>Lending {standardsWord(stThen)}</> : ""}</td><td>Lending {standardsWord(underwritingStandards(game))}</td>{effect(by.lenders)}</tr>
          {Math.abs(by.you) >= 1000 && <tr><td title="Some lenders lend no more than you are worth.">Your net worth</td><td>{usd(then.netWorth)}</td><td>{usd(c.netWorth)}</td>{effect(by.you)}</tr>}
          {Math.abs(by.record) >= 1000 && c.marks && <tr><td title="Defaults, short payoffs and buildings handed back in the last ten years. Each cuts what lenders write for you and adds to the rate, less as it ages.">Your record</td><td>{marks(c.marks.then)}</td><td>{marks(c.marks.now)}</td>{effect(by.record)}</tr>}
        </tbody>
      </table>
      {rateWords && <div className="dim cap-note">{rateWords}</div>}
    </>
  );
}

/** Your loans due within two years, with what each would renew at today. */
function LoansDue() {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const due = loansDue(game, parcels, DUE_M);
  const open = (d: LoanDue) => {
    if (d.bbl) openViewOn("debt", d.bbl);
    useStore.getState().setPage("debt", d.bbl ? undefined : "Portfolio facility");
  };
  return (
    <>
      <div className="page-section has-gloss" title="Due within two years, and the loan each would sign if it came due today. One that a lender would cover renews on its own.">Your loans coming due</div>
      {due.length ? (
        <div className="cap-lenders-wrap">
        <table className="tbl credit-tbl">
          <thead><tr><th>Loan</th><th>Due</th><th className="num">Owed</th><th className="num cap-more">Rate now</th><th className="credit-renew">If it came due today</th><th></th></tr></thead>
          <tbody>
            {due.map((d) => {
              const left = d.dueM - game.month;
              return (
                <tr key={`${d.bbl}:${d.mezzPaid === undefined}`}>
                  <td>{d.bbl ? <a className="lnk" onClick={() => useStore.getState().focus(d.bbl, true)}>{d.address}</a> : d.address}{d.mezzPaid !== undefined && <span className="dim">, mezzanine</span>}<div className="dim debt-sub"><BankLink name={d.lender} /></div></td>
                  <td className="credit-due">{monthLabel(d.dueM)}<div className={"debt-sub " + (left <= 12 ? "neg" : "dim")}>{left <= 0 ? "due now" : `${left} month${left === 1 ? "" : "s"} left`}</div></td>
                  <td className="num">{usd(d.balance)}</td>
                  <td className="num cap-more">{rate(d.ratePct)}</td>
                  <td className="credit-renew"><Renewal d={d} /></td>
                  <td className="num"><button type="button" className="btn btn-sm" onClick={() => open(d)}>{d.workout || !d.bbl || d.mezzPaid !== undefined ? "Open" : "Refinance"}</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      ) : <div className="dim">None in the next two years</div>}
    </>
  );
}

function Renewal({ d }: { d: LoanDue }) {
  const r = d.renew;
  if (d.workout) return <span className="neg">In default: settle it first</span>;
  if (d.mezzPaid !== undefined) return d.mezzPaid ? <>You could repay it. Nobody renews a mezzanine loan</> : <span className="neg">You could not repay it, and nobody renews a mezzanine loan</span>;
  if (!r) return <span className="neg">No lender would renew it</span>;
  const years = Math.round(r.termM / 12);
  const newRate = `${rate(r.ratePct)}${r.floating ? " floating" : ""} for ${years} year${years === 1 ? "" : "s"}`;
  if (!r.covers) return (
    <>
      {r.feePaid ? <>You would pay {usd(r.short)} from your cash and credit line</> : <span className="neg">You would need {usd(r.short)}, more than you have</span>}
      <div className="dim debt-sub"><BankLink name={r.lender} /> would lend {usd(r.most)} at {newRate}</div>
    </>
  );
  const up = r.ratePct - d.ratePct;
  return (
    <>
      {d.overLimit && <div className="neg">Over your limit of {pts(d.overLimit.limitBp / 100)}, so it will not renew on its own</div>}
      {d.overLimit ? "Offered" : "Renews"} at {newRate}{/* a floating rate and a fixed one are not the same price */ r.floating !== d.floating ? (r.floating ? ", in place of a fixed rate" : ", in place of a floating rate") : <>, {Math.abs(up) < 0.005 ? "the same rate" : <span className={up > 0 ? "neg" : "pos"}>{pts(Math.abs(up))} {up > 0 ? "higher" : "lower"}</span>}</>}
      <div className="dim debt-sub"><BankLink name={r.lender} />, {usd(r.fee)} in fees{r.feePaid ? "" : <span className="neg"> you cannot pay today</span>}</div>
    </>
  );
}

export function CreditView() {
  useNativeReads();
  return (
    <div className="credit-view">
      <section><Standards /></section>
      <section><BestLoan /></section>
      <section className="credit-wide"><LoansDue /></section>
    </div>
  );
}
