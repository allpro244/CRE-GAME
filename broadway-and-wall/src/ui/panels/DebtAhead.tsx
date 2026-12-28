import { useMemo, useState } from "react";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { ratioOf, ROUGH_M } from "@/state/moneyAhead";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion, withReadStatus } from "@/iface/runtime";
import { placeName } from "@/ui/placeName";
import { debtAhead, IF_FALLS, IF_POINTS, shortIf, shortOf, type IfMoves } from "@/ui/debtAhead";
import { usd } from "@/ui/format";
import { ColumnsMenu, useColumns, type Choice } from "@/ui/kit/Columns";

const SHOW = 5;
/** What each move of the market would make you pay, beside what you pay today. */
const IFS: { k: IfMoves; head: string }[] = [
  { k: "leases", head: "If leases end" }, { k: "noi", head: `If NOI −${IF_FALLS * 100}%` }, { k: "value", head: `If value −${IF_FALLS * 100}%` }, { k: "rates", head: `If rates +${IF_POINTS * 100} bps` },
];
/** What the tables open without: how each loan is replaced, and what a move of the market would add. */
const COLS: readonly Choice[] = [
  { id: "owed", label: "Years: owed", off: true }, { id: "loans", label: "Years: new loans", off: true }, { id: "loan", label: "New loan", off: true }, { id: "lender", label: "New lender", off: true },
  ...IFS.map((x) => ({ id: x.k, label: x.head, off: true })),
];
const Pays = ({ v, none }: { v: number | null; none: string }) => <td className={"n" + ((v ?? 0) >= 1 ? " neg" : "")}>{v === null ? none : v >= 1 ? usd(v) : ""}</td>;

/** The next three years: cash after the loans that come due, those loans with what would replace them, and loans near a limit. */
export function DebtAhead({ onPick }: { onPick: (bbl: string | null) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const cols = useColumns("debt-ahead", COLS), ifs = IFS.filter((x) => cols.has(x.k));
  const [allDue, setAllDue] = useState(false);
  const [allNear, setAllNear] = useState(false);
  const { value: a, pending } = useMemo(() => withReadStatus(() => debtAhead(game, parcels)), [nativeReadsVersion(), game, parcels]);
  // NOTHING COMING, NOTHING SAID: a firm with long loans and room on each has no use for the table
  if (!a.past.length && !a.due.length && !a.near.length && !(game.exchanges ?? []).length && !a.years.some((y) => y.tests >= 1)) return null;
  if (pending) return <div className="dim">Loading</div>;
  const name = (bbl: string | null) => (bbl ? placeName(parcels[bbl]?.address, bbl) : "Portfolio facility");
  const jobs = a.years.some((y) => y.jobs >= 1), tests = a.years.some((y) => y.tests >= 1), tax = a.years.some((y) => y.tax >= 1), pay = a.years.some((y) => Math.abs(y.pay) >= 1);
  const due = allDue ? a.due : a.due.slice(0, SHOW), near = allNear ? a.near : a.near.slice(0, SHOW);
  const more = (n: number, all: boolean, set: (v: boolean) => void) => n > SHOW
    && <button type="button" className="btn btn-sm" onClick={() => set(!all)}>{all ? "Show fewer" : `Show all ${n}`}</button>;
  return (
    <>
      <div className="btn-row"><span className="cap-note">At today's rents and rates</span><span className="controls-end"><ColumnsMenu of={cols} /></span></div>
      <div className="tb-scroll"><table className="tb">
        <thead><tr>
          <th>Year to</th><th className="n">Loans due</th>{cols.has("owed") && <th className="n">Owed</th>}{cols.has("loans") && <th className="n">New loans</th>}<th className="n">You pay</th>
          {tests && <th className="n">Loan tests</th>}{tax && <th className="n">1031 tax</th>}{jobs && <th className="n">Construction</th>}<th className="n">Firm cash flow</th>{pay && <th className="n">Loan payment change</th>}<th className="n">Cash at end</th>
        </tr></thead>
        <tbody>
          {a.past.map((x) => (
            <tr key={x.byM ?? "now"}>
              <td className="neg">{x.byM === undefined ? "In default, due now" : `Extended, due by ${monthLabel(x.byM)}`}</td>
              <td className="n">{x.n}</td>
              {cols.has("owed") && <td className="n">{usd(x.owed)}</td>}{cols.has("loans") && <td />}
              <td className="n neg">{usd(x.pay)}</td>
              {tests && <td />}{tax && <td />}{jobs && <td />}<td />{pay && <td />}<td />
            </tr>
          ))}
          {a.years.map((y) => (
            <tr key={y.toM}>
              <td>{monthLabel(y.toM)}</td>
              <td className="n">{y.due || "None"}</td>
              {cols.has("owed") && <td className="n">{y.owed > 0 ? usd(y.owed) : ""}</td>}
              {cols.has("loans") && <td className="n">{y.owed > 0 ? usd(y.loans) : ""}</td>}
              <td className={"n" + (y.short >= 1 ? " neg" : "")}>{y.short >= 1 ? usd(y.short) : ""}</td>
              {tests && <td className="n">{y.tests >= 1 ? usd(y.tests) : ""}</td>}
              {tax && <td className={"n" + (y.tax >= 1 ? " neg" : "")}>{y.tax >= 1 ? usd(y.tax) : ""}</td>}
              {jobs && <td className="n">{y.jobs >= 1 ? usd(y.jobs) : ""}</td>}
              <td className={"n" + (y.flow < 0 ? " neg" : "")}>{usd(y.flow)}</td>
              {pay && <td className={"n" + (y.pay >= 1 ? " neg" : "")}>{Math.abs(y.pay) >= 1 ? usd(y.pay) : ""}</td>}
              <td className={"n" + (y.cash < 0 ? " neg" : "")}><b>{usd(y.cash)}</b>{y.line >= 1 && <div className="debt-sub">{usd(y.line)} owed on line</div>}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {a.past.length > 0 && <div className="dim">Cash at end leaves out the {usd(a.past.reduce((n, x) => n + x.pay, 0))} that settles loans in default or extended.</div>}
      {due.length > 0 && <div className="tb-scroll debt-block"><table className="tb">
        <thead><tr><th>Loan due</th><th>Due</th><th className="n">Owed</th>{cols.has("loan") && <th className="n">New loan</th>}{cols.has("lender") && <th>Lender</th>}<th className="n">Rate, new rate</th><th className="n">You pay</th>{ifs.map((x) => <th key={x.k} className="n">{x.head}</th>)}<th /></tr></thead>
        <tbody>
          {due.map((d) => (
            <tr key={`${d.bbl ?? "facility"}${d.mezz ? ":mezz" : ""}`}>
              <td>{name(d.bbl)}{d.mezz ? ", mezzanine" : ""}</td>
              <td>{monthLabel(d.dueM)}</td>
              <td className="n">{usd(d.owed)}</td>
              {cols.has("loan") && <td className={"n" + (d.net === null ? " neg" : "")}>{d.net === null ? "None" : usd(d.loan)}</td>}
              {cols.has("lender") && <td>{d.lender}</td>}
              <td className="n">{d.wasPct.toFixed(2)}%{d.ratePct !== null ? `, ${d.ratePct.toFixed(2)}%` : ""}{d.net === null && <div className="debt-sub neg">No new loan</div>}</td>
              <td className={"n" + (shortOf(d) >= 1 ? " neg" : "")}>{shortOf(d) >= 1 ? usd(shortOf(d)) : ""}</td>
              {ifs.map((x) => <Pays key={x.k} v={shortIf(d, x.k)} none={x.k === "leases" && d.bbl !== null ? "None end" : "Not estimated"} />)}
              <td className="n"><button type="button" className="btn btn-sm" onClick={() => onPick(d.bbl)}>{d.bbl ? "Refinance" : "Open facility"}</button></td>
            </tr>
          ))}
        </tbody>
      </table>{cols.has("leases") && due.some((d) => shortIf(d, "leases") !== null) && <div className="dim">If leases end: every lease that ends before its loan is due is not renewed.</div>}
        {more(a.due.length, allDue, setAllDue)}</div>}
      {near.length > 0 && <div className="tb-scroll debt-block"><table className="tb">
        <thead><tr><th>Loan near its limit</th><th>Test</th><th>Next test</th><th className="n">Today</th><th className="n">Limit</th><th className="n">Paydown to pass</th></tr></thead>
        <tbody>
          {near.map((l) => (
            <tr key={l.bbl}>
              <td><button type="button" className="tb-link" onClick={() => useStore.getState().openProperty(l.bbl, "money")}>{name(l.bbl)}</button></td>
              <td>{l.kind}</td>
              <td>{l.early ? "First, " : ""}{monthLabel(l.testM)}</td>
              <td className={"n" + (l.failing && !l.early ? " neg" : "")}>{ratioOf(l.kind, l.at)}{l.then !== undefined ? `, ${ratioOf(l.kind, l.then)} at the test` : ""}</td>
              <td className="n">{l.kind === "DSCR" ? "Min" : "Max"} {ratioOf(l.kind, l.limit)}</td>
              <td className={"n" + (l.cure !== 0 ? " neg" : "")}>{l.cure === null ? "Too large, cash sweep" : l.cure > 0 ? usd(l.cure) : l.early ? "" : l.failing ? "None, forecast to pass" : "None"}</td>
            </tr>
          ))}
        </tbody>
      </table>{near.some((l) => (l.cure ?? 0) > 0 && l.testM - game.month >= ROUGH_M) && <div className="dim">Paydowns {ROUGH_M} mo or more out are rough estimates. Tenants can leave first.</div>}
        {more(a.near.length, allNear, setAllNear)}</div>}
    </>
  );
}
