import { useMemo } from "react";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { usd, usdSigned, pctSigned } from "@/ui/format";
import { Gloss } from "@/ui/Glossary";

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

  const x = (n: number) => `${n.toFixed(2)}x`;
  return (
    <div className="page-section">
      <div className="page-section-head">Sales record</div>
      <table className="tb">
        <thead>
          <tr>
            <th>Property</th><th className="n">Bought</th><th className="n">Sold</th><th className="n">Held</th>
            <th className="n"><Gloss term="basis">Cost basis</Gloss></th><th className="n">Sale price</th><th className="n">Gross gain</th><th className="n">Price/cost</th>
            <th className="n"><Gloss term="equity multiple">Equity multiple</Gloss></th><th className="n"><Gloss term="IRR" /></th>
          </tr>
        </thead>
        <tbody>
          {rec.rows.map((e, i) => (
            <tr key={`${e.bbl}:${e.soldM}:${i}`}>
              <td>{e.address}{e.forced && <span className="neg"> Forced sale</span>}</td>
              <td className="n">{monthLabel(e.boughtM)}</td>
              <td className="n">{monthLabel(e.soldM)}</td>
              <td className="n">{((e.soldM - e.boughtM) / 12).toFixed(1)} yr</td>
              <td className="n">{usd(e.basis)}</td>
              <td className="n">{usd(e.price)}</td>
              <td className={"n" + (e.price < e.basis ? " neg" : "")}>{usdSigned(e.price - e.basis)}</td>
              <td className="n">{e.basis > 0 ? x(e.price / e.basis) : ""}</td>
              <td className={"n" + (e.equityIn && (e.equityOut ?? 0) < e.equityIn ? " neg" : "")}>{e.equityIn ? x((e.equityOut ?? 0) / e.equityIn) : ""}</td>
              <td className={"n" + ((e.irr ?? 0) < 0 ? " neg" : "")}>{e.equityIn && e.irr != null ? pctSigned(e.irr) : ""}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={6}>{rec.n} sale{rec.n === 1 ? "" : "s"}, total gain and medians</td>
            <td className={"n" + (rec.totalGain < 0 ? " neg" : "")}>{usdSigned(rec.totalGain)}</td>
            <td className="n">{rec.median !== null ? x(rec.median) : ""}</td>
            <td className="n">{rec.eqMedian !== null ? x(rec.eqMedian) : ""}</td>
            <td />
          </tr>
        </tfoot>
      </table>
      <div className="hint">
        Before tax. Gross gain is before selling costs.
        {rec.rows.length < rec.n && ` Last ${rec.rows.length} shown.`}
        {rec.eqN < rec.n && ` Equity multiple on ${rec.eqN} of ${rec.n} sales with full cash records.`}
        {rec.forced > 0 && ` ${rec.forced} forced sale${rec.forced === 1 ? "" : "s"}, ${((rec.forced / rec.n) * 100).toFixed(0)}%.`}
        {rec.n >= 200 && " Last 200 sales kept."}
      </div>
    </div>
  );
}
