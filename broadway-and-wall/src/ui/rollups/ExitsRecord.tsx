import { useMemo } from "react";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { usd, pctSigned } from "@/ui/format";
import "./rollups.css";

/**
 * THE SALES RECORD — every building that has left the book, and what
 * leaving it actually returned.
 *
 * TWO RETURNS, AND THEY ANSWER DIFFERENT QUESTIONS. Price less cost is what
 * the building did, worked out here from the two figures beside it: the
 * engine's `gain` is the taxable one, after selling costs and depreciation. The EQUITY columns are what the owner's money did: every
 * dollar that went into the deed (the closing cheque, leasing, capital, debt
 * service, paydowns) against every dollar it handed back (NOI, refinance
 * draws, net sale proceeds), read off the deed's own cash ledger — levered and
 * before tax. The IRR is solved on those dated flows.
 *
 * WHEN THE EQUITY COLUMNS ARE BLANK, THAT IS THE ANSWER. A deed bought before
 * the ledger existed, taken through a note, or financed inside a crossed pool
 * has no complete record of its own cash, and an IRR computed on part of one
 * would be a made-up number wearing a precise label. Those rows say nothing.
 */
export function ExitsRecord() {
  const game = useStore((s) => s.game);

  const rec = useMemo(() => {
    if (!game) return null;
    const exits = game.exits ?? [];
    if (!exits.length) return null;
    // Newest first — the engine pushes in sale order — and the table caps at
    // thirty rows; the footer still counts the whole record.
    const rows = [...exits].reverse().slice(0, 30);
    const totalGain = exits.reduce((a, e) => a + e.price - e.basis, 0);
    const forced = exits.filter((e) => e.forced).length;
    const mults = exits.filter((e) => e.basis > 0).map((e) => e.price / e.basis).sort((a, b) => a - b);
    const median = mults.length
      ? (mults[(mults.length - 1) >> 1] + mults[mults.length >> 1]) / 2
      : null;
    // Equity multiple median over the exits that carry a complete ledger.
    const eq = exits.filter((e) => (e.equityIn ?? 0) > 0)
      .map((e) => (e.equityOut ?? 0) / (e.equityIn as number)).sort((a, b) => a - b);
    const eqMedian = eq.length ? (eq[(eq.length - 1) >> 1] + eq[eq.length >> 1]) / 2 : null;
    return { rows, n: exits.length, totalGain, forced, median, eqMedian, eqN: eq.length };
  }, [game]);

  if (!rec) return null;

  return (
    <div className="page-section">
      <div className="page-section-head">Sales record · {rec.n}</div>
      <table className="tbl exits-tbl">
        <thead>
          <tr>
            <th>Property</th>
            <th className="num" title="The price you paid plus closing costs, your cost basis. Less any gain you put off with a 1031 exchange.">Cost</th>
            <th className="num">Sold for</th>
            <th className="num" title="The sale price less the cost, before selling costs and tax. Under it, the price as a multiple of the cost.">Gain</th>
            <th className="num" title="All the cash you got back from the building, divided by all the cash you put in, after loan payments and before tax. IRR is that return per year. Empty when the building has no full cash record of its own, as in a fund or a portfolio facility.">Cash back</th>
          </tr>
        </thead>
        <tbody>
          {rec.rows.map((e, i) => (
            <tr key={`${e.bbl}:${e.soldM}:${i}`}>
              <td>
                {e.address}
                <div className="dim" style={{ fontSize: 11 }}>
                  {monthLabel(e.boughtM)} → {monthLabel(e.soldM)} · {((e.soldM - e.boughtM) / 12).toFixed(1)} yrs
                  {e.forced ? " · forced" : ""}
                </div>
              </td>
              <td className="num dim">{usd(e.basis)}</td>
              <td className="num">{usd(e.price)}</td>
              <td className={"num nowrap" + (e.price < e.basis ? " neg" : " exit-pos")}>
                {e.price >= e.basis ? "+" : ""}{usd(e.price - e.basis)}
                <div className="dim" style={{ fontSize: 11 }}>{e.basis > 0 ? `${(e.price / e.basis).toFixed(2)}x` : "—"}</div>
              </td>
              {e.equityIn ? (
                <td
                  className={"num nowrap" + ((e.equityOut ?? 0) < e.equityIn ? " neg" : "")}
                  title={`You put in ${usd(e.equityIn)} and got back ${usd(e.equityOut ?? 0)}, after loan payments and before tax`}
                >
                  {((e.equityOut ?? 0) / e.equityIn).toFixed(2)}x
                  <div className="dim" style={{ fontSize: 11 }}>
                    {e.irr != null ? `IRR ${pctSigned(e.irr)}` : "IRR —"}
                  </div>
                </td>
              ) : (
                <td className="num dim" title="This building has no full cash record of its own">—</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="exits-foot">
        <span>{rec.rows.length < rec.n ? `showing the last ${rec.rows.length} of ${rec.n}` : `${rec.n} sale${rec.n === 1 ? "" : "s"}`}</span>
        <span>{rec.totalGain < 0 ? "total loss" : "total gain"}{" "}
          <span className={"mono" + (rec.totalGain < 0 ? " neg" : "")}>
            {usd(Math.abs(rec.totalGain))}
          </span>
        </span>
        {rec.median !== null && <span title="Half the sales did better, half did worse">typical price to cost <span className="mono">{rec.median.toFixed(2)}x</span></span>}
        {rec.eqMedian !== null && (
          <span title={`Half the sales did better, half did worse. Counted over the ${rec.eqN === 1 ? "one sale" : `${rec.eqN} sales`} with a full cash record.`}>
            typical cash back <span className="mono">{rec.eqMedian.toFixed(2)}x</span>
            {rec.eqN < rec.n && <span className="dim"> ({rec.eqN} of {rec.n})</span>}
          </span>
        )}
        <span>forced{" "}
          <span className={"mono" + (rec.forced > 0 ? " neg" : "")}>
            {rec.forced} · {((rec.forced / rec.n) * 100).toFixed(0)}%
          </span>
        </span>
      </div>
      {rec.n >= 200 && (
        <div className="hint">Only the last 200 sales are kept here.</div>
      )}
    </div>
  );
}
