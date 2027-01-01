// Capital, Lenders, around its table: the figures on top, the credit market in its own view (how tight lending is and which way it is going, the best loan on your building against
// a year ago with what changed it, and your loans coming due. Every number is the engine's own answer
// (engine-rs/src/actions/creditreads.rs); the page only prints them. The lenders' table and files follow in BankProfile.
import { costPaid } from "@/shared/value";
import { useState } from "react";
import { useStore } from "@/state/store";
import { useNativeReads } from "@/state/nativeReads";
import { monthLabel } from "@/shared/types";
import { resolveRec } from "@/iface/gen/value";
import { bestLoanCompare, lendingDesks, loansDue, standardsWord, underwritingStandards } from "@/iface/gen/debt";
import type { BestLoanCompare, LoanDue, QuotedLoan } from "@/iface/gen/debt";
import { LineChart } from "@/ui/Chart";
import { usd, usdExact } from "@/ui/format";
import type { GameState, Workout } from "@/shared/engineTypes";
import { fileWord } from "@/ui/workoutDate";
import type { ParcelTable } from "@/data/types";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import { openViewOn } from "@/ui/deskView";
import { Gloss } from "@/ui/Glossary";
import { BankLink, signedBps, termWord } from "@/ui/panels/BankProfile";

const pc = (x: number) => `${Math.round(x * 100)}%`;
const rate = (x: number) => `${x.toFixed(2)}%`;
const signed = (x: number, say: (v: number) => string) => `${x < 0 ? "−" : "+"}${say(Math.abs(x))}`;
/** Red on the Debt page from here too: a loan due within two years. */
const DUE_M = 24;

/** How long what moved the standards is still worth a line: a 2005 reason stood over a 2025 chart. */
const WHY_M = 24;
/** The month's own words, read later: "is rising more slowly" from 2007 stood beside 2009's figures as if it were now. */
const PAST: Record<string, string> = { is: "was", are: "were", has: "had", have: "had" };
const asItWas = (text: string) => text.replace(/\b(is|are|has|have)\b/g, (w) => PAST[w]);
/** Lending standards as a line, and in words against a year ago. */
function Standards() {
  const game = useStore((s) => s.game)!;
  const st = underwritingStandards(game);
  const log = game.creditLog;
  const line = log?.st ?? [];
  const ago = line.length > 12 ? line[line.length - 13] : undefined;
  // a tenth of the scale: less than that is no change worth a word
  const step = ago === undefined ? 0 : Math.round((st - ago) * 10);
  const than = ago === undefined ? null : step < 0 ? "tighter than a year ago" : step > 0 ? "looser than a year ago" : "unchanged from a year ago";
  const back = line.length - 1, word = standardsWord(st);
  // a lender the note blames that has since gone back to lending: the table below says so, and the note would deny it
  const over = !!log?.why && Object.entries(log.desks).some(([name, d]) => log.why!.includes(name) && !d.st && (d.backM ?? -1) > log.bandM);
  return (
    <>
      <div className="page-section">Lending standards</div>
      <div className={"cap-note" + (st <= -0.15 ? " neg" : "")}><b>{word.charAt(0).toUpperCase() + word.slice(1)}</b>{than ? `, ${than}` : ""}</div>
      {log?.why && !over && game.month - log.bandM <= WHY_M && <div className="cap-note">{monthLabel(log.bandM)}: {game.month > log.bandM ? asItWas(log.why) : log.why}</div>}
      {line.length > 2 ? (
        <LineChart height={200} bandsLeft
          series={[{ label: "Lending standards", color: "#3d6f9e", pts: line }]}
          bands={[{ at: 0, label: "Normal", color: "#8b8370" }, { at: -0.15, label: "Tight" }, { at: -0.5, label: "Very tight" }]}
          yFmt={(v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${+Math.abs(v).toFixed(2)}`}
          xLabels={[monthLabel(log!.m - back), monthLabel(log!.m)]}
          xAt={(i) => `${monthLabel(log!.m - back + i)}: ${standardsWord(line[i])}`} />
      ) : <div className="dim">Chart starts after 3 mo</div>}
    </>
  );
}

const loanWords = (l: QuotedLoan | null) => l
  ? <><b>{usd(l.amount)}</b> at {rate(l.ratePct)}{l.floating ? " floating" : ""}<div className="debt-sub"><BankLink plain name={l.lender} />, {pc(l.ltv)} LTV</div></>
  : <span className="neg">None offered</span>;

/** Your buildings that can carry a mortgage, the most valuable first. */
const mortgageable = (game: GameState, parcels: ParcelTable) => Object.values(game.holdings).map((h) => ({ h, rec: resolveRec(parcels, game, h.bbl) }))
  .filter((x) => x.rec && x.rec.class !== "land" && x.rec.bldgArea > 0)
  .sort((a, b) => (b.h.yrApprV ?? costPaid(b.h)) - (a.h.yrApprV ?? costPaid(a.h)));

/** The best long-term loan now against a year ago, and what each cause did to its size. */
function BestLoan() {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const [pick, setPick] = useState("");
  const mine = mortgageable(game, parcels);
  const bbl = mine.some((x) => x.h.bbl === pick) ? pick : mine[0]?.h.bbl ?? "";
  const c = bestLoanCompare(game, parcels, bbl);
  if (!c) return null;
  return (
    <>
      <div className="page-section">Best loan available</div>
      <div className="cap-note">
        {mine.length > 1 && !c.reference ? (
          <select aria-label="Building" value={bbl} onChange={(e) => setPick(e.target.value)}>
            {mine.map(({ h, rec }) => <option key={h.bbl} value={h.bbl}>{rec!.address}</option>)}
          </select>
        ) : <><a className="lnk" onClick={() => useStore.getState().focus(c.bbl, true)}>{c.address}</a>{c.reference ? ", typical office, not yours" : ""}</>}
      </div>
      {c.then && c.by ? <Changes c={c} /> : (
        <table className="tb">
          <tbody><tr><td>Today</td><td>{loanWords(c.now)}</td></tr></tbody>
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
  const effect = (x: number) => Math.abs(x) < 1000 ? <td className="n">None</td> : <td className={"n " + (x < 0 ? "neg" : "pos")}>{signed(x, usd)}</td>;
  const total = (c.now?.amount ?? 0) - (then.loan?.amount ?? 0);
  // the rate is its benchmark plus the lender's margin, so its change is theirs
  const dRate = c.now && then.loan ? c.now.ratePct - then.loan.ratePct : 0;
  const dBench = c.now && then.loan ? c.now.bench - then.loan.bench : 0;
  const rateWords = !c.now || !then.loan ? null
    : c.now.floating !== then.loan.floating ? `Rate ${signedBps(dRate)}, ${then.loan.floating ? "floating" : "fixed"} to ${c.now.floating ? "floating" : "fixed"}`
    : `Rate ${signedBps(dRate)}: ${c.now.floating ? "SOFR" : "base rate"} ${signedBps(dBench)}, spread ${signedBps(dRate - dBench)}`;
  return (
    <>
      <table className="tb">
        <thead><tr><th></th><th>{monthLabel(then.m)}</th><th>Now</th><th className="n">Effect on loan</th></tr></thead>
        <tbody>
          <tr className="cap-on"><td style={{ whiteSpace: "nowrap" }}>Best loan</td><td>{loanWords(then.loan)}</td><td>{loanWords(c.now)}</td>
            <td className={"n " + (total < 0 ? "neg" : total > 0 ? "pos" : "")}><b>{Math.abs(total) < 1000 ? "None" : signed(total, usd)}</b></td></tr>
          <tr><td style={{ whiteSpace: "nowrap" }}><Gloss term="base rate">Base rate</Gloss></td><td>{rate(then.idx)}</td><td>{rate(c.idx)}</td>{effect(by.rates)}</tr>
          <tr><td>Building</td>
            <td>{usd(then.value)}, NOI {usd(then.noi)}</td><td>{usd(c.value)}, NOI {usd(c.noi)}</td>{effect(by.building)}</tr>
          <tr><td>Lenders</td>
            <td>{stThen !== undefined ? `Standards ${standardsWord(stThen)}` : ""}</td><td>Standards {standardsWord(underwritingStandards(game))}</td>{effect(by.lenders)}</tr>
          {Math.abs(by.you) >= 1000 && <tr><td>Your net worth</td><td>{usd(then.netWorth)}</td><td>{usd(c.netWorth)}</td>{effect(by.you)}</tr>}
          {Math.abs(by.record) >= 1000 && c.marks && <tr><td>Defaults and lender losses</td><td>{c.marks.then}</td><td>{c.marks.now}</td>{effect(by.record)}</tr>}
        </tbody>
      </table>
      {rateWords && <div className="cap-note">{rateWords}</div>}
    </>
  );
}

/** Your loans due within two years, with what each would renew at today. */
export function LoansDue() {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const due = loansDue(game, parcels, DUE_M);
  if (!due.length) return null;
  const open = (d: LoanDue) => {
    if (d.bbl) openViewOn("debt", d.bbl);
    useStore.getState().setPage("debt", d.bbl ? undefined : "Portfolio facility");
  };
  return (
    <>
      <div className="page-section">Loans due within 2 years</div>
        <div className="tb-scroll">
        <table className="tb">
          <thead><tr><th>Loan</th><th>Lender</th><th>Matures</th><th className="n">Balance</th><th className="n">Rate</th><th>Automatic renewal, today</th><th></th></tr></thead>
          <tbody>
            {due.map((d) => {
              const left = d.dueM - game.month;
              return (
                <tr key={`${d.bbl}:${d.mezzPaid === undefined}`}>
                  <td>{d.bbl ? <a className="lnk" onClick={() => useStore.getState().focus(d.bbl, true)}>{d.address}</a> : d.address}{d.mezzPaid !== undefined && ", mezzanine"}</td>
                  <td><BankLink name={d.lender} /></td>
                  <td style={{ whiteSpace: "nowrap" }}>{monthLabel(d.dueM)}<div className={"debt-sub" + (left <= 0 ? " neg" : left <= 12 ? " warn" : "")}>{left <= 0 ? "Due now" : `${left} mo`}</div></td>
                  <td className="n">{usd(d.balance)}</td>
                  <td className="n">{rate(d.ratePct)}</td>
                  <td><Renewal d={d} file={d.bbl ? game.workouts?.[d.bbl] : undefined} /></td>
                  <td className="n"><button type="button" className="btn btn-sm" onClick={() => open(d)}>{d.workout || !d.bbl || d.mezzPaid !== undefined ? "Open" : "Refinance"}</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
    </>
  );
}

function Renewal({ d, file }: { d: LoanDue; file?: Workout }) {
  const r = d.renew;
  if (d.workout) return <span className="neg">{file ? fileWord(file) : "In default"}. Settle first.</span>;
  if (d.mezzPaid !== undefined) return d.mezzPaid ? <>Mezzanine is not renewed. You can repay it.</> : <span className="neg">Mezzanine is not renewed. You cannot repay it.</span>;
  const over = d.overWorth && <div className="neg">{usd(d.overWorth.owed)} owed on a building worth {usd(d.overWorth.worth)}. Not paid automatically.</div>;
  if (!r) return <><span className="neg">No lender would renew</span>{over}</>;
  const newRate = `${rate(r.ratePct)} ${r.floating ? "floating" : "fixed"}, ${termWord(r.termM)}`;
  if (!r.covers) return (
    <>
      <span className={r.feePaid ? "" : "neg"}>{usd(r.short)} {r.feePaid ? "due from cash and line" : "short"}</span>
      <div className="debt-sub"><BankLink plain name={r.lender} />, {usd(r.most)} at {newRate}</div>
      {over}
    </>
  );
  const up = r.ratePct - d.ratePct;
  return (
    <>
      {newRate}{/* a floating rate and a fixed one are not the same price */ r.floating !== d.floating ? `, was ${d.floating ? "floating" : "fixed"}` : Math.abs(up) < 0.005 ? "" : <span className={up > 0 ? "neg" : "pos"}>, {signedBps(up)}</span>}
      {d.overLimit && <div className="neg">Over your {signedBps(d.overLimit.limitBp / 100)} limit. Will not renew automatically.</div>}
      <div className="debt-sub"><BankLink plain name={r.lender} />, {r.cashOut ? `${usd(d.balance + r.cashOut)}, the least it lends, ` : ""}fees {usd(r.fee)}{r.feePaid ? "" : <span className="neg">, more than you have</span>}</div>
    </>
  );
}

/** Can I borrow, at what rate, and which loan has to be replaced: the top of the page. */
export function CreditTop({ market }: { market: () => void }) {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const st = underwritingStandards(game), line = game.creditLog?.st ?? [], word = standardsWord(st);
  const ago = line.length > 12 ? line[line.length - 13] : undefined, step = ago === undefined ? 0 : Math.round((st - ago) * 10);
  const desks = lendingDesks(game), open = desks.filter((d) => !d.short && (d.now === "lending" || d.now === "less")).length;
  const c = bestLoanCompare(game, parcels, mortgageable(game, parcels)[0]?.h.bbl ?? ""), due = loansDue(game, parcels, DUE_M);
  const owed = due.reduce((n, d) => n + d.balance, 0), bad = due.some((d) => d.workout || d.dueM <= game.month);
  return (
    <KeyFigures items={[
      desks.length > 0 && { label: "Lenders lending", value: `${open} of ${desks.length}`, tone: open === 0 ? "bad" : open * 2 < desks.length && "warn" },
      { label: "Lending standards", value: word.charAt(0).toUpperCase() + word.slice(1), tone: st <= -0.5 ? "bad" : st <= -0.15 && "warn", note: ago !== undefined && (step < 0 ? "Tighter than a year ago" : step > 0 ? "Looser than a year ago" : "Unchanged from a year ago"), onClick: market },
      c && { label: "Best loan available", value: c.now ? usd(c.now.amount) : "None", exact: c.now ? usdExact(c.now.amount) : undefined, tone: !c.now && "bad", note: `${c.now ? `${rate(c.now.ratePct)}, ` : ""}${c.address}`, onClick: market },
      due.length > 0 && { label: "Your loans due in 24 mo", value: usd(owed), exact: usdExact(owed), tone: bad ? "bad" : "warn", note: `${due.length} loan${due.length === 1 ? "" : "s"}, first ${monthLabel(Math.min(...due.map((d) => d.dueM)))}`, onClick: () => useStore.setState({ pageJump: "Loans due within 2 years" }) },
    ]} />
  );
}

/** The credit market: how tight lending is, and the best loan on your building against a year ago. */
export function CreditMarket() {
  useNativeReads();
  return (
    <div className="cap-cols cap-wide">
      <section><Standards /></section>
      <section><BestLoan /></section>
    </div>
  );
}
