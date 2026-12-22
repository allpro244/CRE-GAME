/**
 * THE INCOME, ON THE STAGE (Stage.tsx). What opens from the NOI tile: the
 * levers (service, property tax, who pays) stay on the right; the stage shows
 * the money itself. The figures are the memo's own (readMemo: NOI, occupancy,
 * in-place rent against the market, WALT); the track record is the asset's
 * quarterly report (Holding.hist: [month, occ×1000, rent ×100, NOI/yr]); the
 * expiries are the roll's own leases, year by year, at their contract rent.
 */
import { useState } from "react";
import type { GameState } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import { LineChart, BarChart } from "@/ui/Chart";
import { usd, sf } from "@/ui/format";
import type { FileRead } from "./read";
import { OnStage } from "./Stage";
import { useNativeReads } from "@/state/nativeReads";

const psf2 = (v: number) => `$${v.toFixed(2)}`;

export function IncomeStage({ f, game, onRenew }: { f: FileRead; game: GameState; onRenew?: () => void }) {
  useNativeReads();
  const [yr, setYr] = useState<number | null>(null);
  const m = f.memo;
  const hist = (f.h.hist ?? []).filter((r) => r[0] <= game.month);
  const fig = (k: string, v: string, sub?: string, bad?: boolean) => (
    <div key={k} className={"pf-stage-fig" + (bad ? " bad" : "")}><span>{k}</span><b>{v}</b>{sub && <em>{sub}</em>}</div>
  );
  // the roll's leases by the year they end, at their contract rent
  const y0 = START_YEAR + Math.floor(game.month / 12);
  const YEARS = 10;
  const byYear = Array.from({ length: YEARS }, () => 0);
  let later = 0;
  for (const t of f.tenants) {
    const y = START_YEAR + Math.floor((game.month + t.monthsLeft) / 12) - y0;
    if (y < 0) continue;
    if (y < YEARS) byYear[y] += t.rentYr; else later += t.rentYr;
  }
  const rollYr = f.rollRentYr;
  // the next 24 months, not the next two calendar years: the bars below are calendar years
  const soon = f.tenants.reduce((a, t) => a + (t.monthsLeft <= 24 ? t.rentYr : 0), 0);
  return (
    <OnStage title="The income">
      <div className="pf-stage-figs">
        {m ? <>
          {fig("NOI a year", usd(m.noi), "on today's leases")}
          {fig("Occupancy", `${Math.round(m.occ * 100)}%`, f.flats ? `${f.flats.leased} of ${f.flats.total} flats let` : undefined)}
          {fig("Rent paid", m.inPlaceRent !== null ? `${psf2(m.inPlaceRent)}/sf` : "—", `market rent ${psf2(m.marketOnLet ?? m.marketRent)}`, m.inPlaceRent !== null && (m.marketOnLet ?? m.marketRent) > m.inPlaceRent * 1.15)}
          {fig("Lease term left", m.waltYrs !== null ? `${m.waltYrs.toFixed(1)} yrs` : "—", "average, weighted by space")}
        </> : fig("NOI a year", "—", "no income here yet")}
        {rollYr > 0 && fig("Ends within 2 years", `${Math.round((soon / rollYr) * 100)}%`, `${usd(soon)} of ${usd(rollYr)} a year`, soon / rollYr > 0.4)}
        {f.abatement > 0 && fig("Free rent still owed", usd(f.abatement))}
      </div>
      {hist.length > 1 ? <>
        <div className="pf-stage-sub">NOI a year, quarter by quarter, since you bought it</div>
        <LineChart height={150} zeroBase series={[{ label: "NOI a year", color: "var(--teal)", pts: hist.map((r) => r[3]) }]}
          yFmt={(v) => usd(v)} xLabels={[monthLabel(hist[0][0]), monthLabel(hist[hist.length - 1][0])]} xAt={(i) => monthLabel(hist[i][0])} />
        <div className="pf-stage-sub">Occupancy</div>
        <LineChart height={110} series={[{ label: "Occupancy", color: "var(--gold)", pts: hist.map((r) => r[1] / 10) }]}
          yFmt={(v) => `${Math.round(v)}%`} xLabels={[monthLabel(hist[0][0]), monthLabel(hist[hist.length - 1][0])]} xAt={(i) => monthLabel(hist[i][0])} />
      </> : <div className="pf-lever-text pf-dim">The track record starts at the first quarter end after you bought it.</div>}
      {rollYr > 0 && <>
        <div className="pf-stage-sub">Rent on leases that end, by year{later > 0 ? ` (and ${usd(later)} after ${y0 + YEARS - 1})` : ""}</div>
        <BarChart height={130} yFmt={(v) => usd(v)} picked={yr ?? undefined}
          onPick={(i) => setYr(yr === i || byYear[i] <= 0 ? null : i)} pickTitle={(i) => byYear[i] > 0 ? `${y0 + i}: ${usd(byYear[i])} a year of rent ends · click for the leases` : `${y0 + i}: nothing ends`}
          groups={byYear.map((v, i) => ({ label: `${y0 + i}`, bars: [{ v, color: "var(--teal)" }] }))} />
        {yr !== null && <Ending f={f} game={game} y={y0 + yr} onRenew={onRenew} />}
      </>}
      {f.flats && <div className="pf-lever-text pf-dim">Flats are let for a year at a time, so they are not in these bars.</div>}
    </OnStage>
  );
}

/** The leases a bar is made of: who, how much, when, and the door to talk renewals. */
function Ending({ f, game, y, onRenew }: { f: FileRead; game: GameState; y: number; onRenew?: () => void }) {
  useNativeReads();
  const rows = f.tenants
    .filter((t) => START_YEAR + Math.floor((game.month + t.monthsLeft) / 12) === y)
    .sort((a, b) => b.rentYr - a.rentYr);
  const ext = rows.filter((t) => t.extend).length;
  return (
    <div className="pf-ending">
      <div className="pf-ending-h">Leases ending in {y} · {rows.length}</div>
      <table className="pf-ending-t">
        <tbody>
          {rows.map((t) => (
            <tr key={t.idx}>
              <td>{t.t.name}</td>
              <td className="num">{sf(Math.round(t.t.sf))}</td>
              <td className="num">{usd(t.rentYr)} a year</td>
              <td className="num">{monthLabel(t.t.endM)}</td>
              <td className="pf-dim">{t.extend ? "would extend" : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {onRenew && <button type="button" className="pf-link" onClick={onRenew}>{ext ? `Extend early · ${ext} would →` : "Rents and extensions →"}</button>}
    </div>
  );
}
