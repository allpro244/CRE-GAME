/**
 * THE INCOME, ON THE STAGE (Stage.tsx). What opens from the NOI tile: the
 * levers stay on the right; the stage shows the quarterly record (Holding.hist:
 * [month, occ×1000, rent ×100, NOI/yr]) and the roll's own leases by the year
 * they end, at contract rent. NOI, occupancy, rent and WALT are on the tiles.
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
import { useStore } from "@/state/store";
import { ownedHoldingNoiYr } from "@/iface/gen/value";

export function IncomeStage({ f, game, onRenew }: { f: FileRead; game: GameState; onRenew?: () => void }) {
  useNativeReads();
  const [yr, setYr] = useState<number | null>(null);
  const now = useStore((s) => (s.parcels ? ownedHoldingNoiYr(game, s.parcels, f.h) : 0)), free = !!f.memo && now < f.memo.noi - 1;
  const hist = toToday(f, game.month, now);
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
    <OnStage title="Income">
      {(rollYr > 0 || f.abatement > 0 || f.flats) && <table className="tb"><tbody>
        {rollYr > 0 && <tr><td>Expiring in 24 mo</td><td className={"n" + (soon / rollYr > 0.4 ? " pf-bad" : "")}>{Math.round((soon / rollYr) * 100)}%, {usd(soon)} of {usd(rollYr)}/yr</td></tr>}
        {f.flats && <tr><td>Units empty</td><td className="n">{f.flats.total - f.flats.leased} of {f.flats.total}</td></tr>}
        {f.abatement > 0 && <tr><td>Free rent outstanding</td><td className="n">{usd(f.abatement)}</td></tr>}
      </tbody></table>}
      {hist.length > 1 ? <>
        <div className="pf-stage-sub">NOI/yr{free ? `, ${usd(now)} until free rent ends` : ""}</div>
        <LineChart height={190} zeroBase series={[{ label: "NOI/yr", color: "var(--teal)", pts: hist.map((r) => r[3]) }]}
          yFmt={(v) => usd(v)} xLabels={[monthLabel(hist[0][0]), monthLabel(hist[hist.length - 1][0])]} xAt={(i) => monthLabel(hist[i][0])} />
      </> : <div className="pf-lever-text pf-dim">No quarterly history yet.</div>}
      {rollYr > 0 && <>
        <div className="pf-stage-sub">{f.flats ? "Commercial rent" : "Rent"} expiring by year{later > 0 ? `, ${usd(later)} after ${y0 + YEARS - 1}` : ""}</div>
        <BarChart height={150} yFmt={(v) => usd(v)} picked={yr ?? undefined}
          onPick={(i) => setYr(yr === i || byYear[i] <= 0 ? null : i)} pickTitle={(i) => byYear[i] > 0 ? `${y0 + i}: ${usd(byYear[i])}/yr` : `${y0 + i}: none`}
          groups={byYear.map((v, i) => ({ label: `${y0 + i}`, bars: [{ v, color: "var(--teal)" }] }))} />
        {yr !== null && <Ending f={f} game={game} y={y0 + yr} onRenew={onRenew} />}
      </>}
    </OnStage>
  );
}

/** The quarterly record with this month added, so the line ends today. The record is what the building brought in: while a
 *  tenant pays no rent that is under the NOI on the tile, which is on contract rents. */
function toToday(f: FileRead, month: number, noi = 0): number[][] {
  const hist = (f.h.hist ?? []).filter((r) => r[0] <= month), m = f.memo;
  return m ? [...hist.filter((r) => r[0] < month), [month, Math.round(m.occ * 1000), 0, Math.round(noi)]] : hist;
}

/** Occupancy, quarter by quarter: its low and high on the closed row, the line inside. */
export function occRange(f: FileRead, month: number): string | null {
  const v = toToday(f, month).map((r) => Math.round(r[1] / 10));
  if (v.length < 2) return null;
  const lo = Math.min(...v), hi = Math.max(...v);
  return lo === hi ? `${hi}% at each quarter end` : `${lo}% to ${hi}%`;
}
export function OccHistory({ f, game }: { f: FileRead; game: GameState }) {
  const hist = toToday(f, game.month);
  return <>
    <LineChart height={110} series={[{ label: "Occupancy", color: "var(--accent)", pts: hist.map((r) => r[1] / 10) }]}
      yFmt={(v) => `${Math.round(v)}%`} xLabels={[monthLabel(hist[0][0]), monthLabel(hist[hist.length - 1][0])]} xAt={(i) => monthLabel(hist[i][0])} />
  </>;
}

/** The leases a bar is made of: who, how much, when, and the door to talk renewals. */
function Ending({ f, game, y, onRenew }: { f: FileRead; game: GameState; y: number; onRenew?: () => void }) {
  useNativeReads();
  const rows = f.tenants
    .filter((t) => START_YEAR + Math.floor((game.month + t.monthsLeft) / 12) === y)
    .sort((a, b) => b.rentYr - a.rentYr);
  const ext = rows.some((t) => t.extend);
  return (
    <div className="pf-ending">
      <table className="tb">
        <thead><tr><th>{y} expirations</th><th className="n">Area</th><th className="n">Rent/yr</th><th className="n">Expires</th><th>Would extend</th></tr></thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.idx}>
              <td>{t.t.name}</td>
              <td className="n">{sf(Math.round(t.t.sf))}</td>
              <td className="n">{usd(t.rentYr)}</td>
              <td className="n">{monthLabel(t.t.endM)}</td>
              <td>{t.extend ? "Yes" : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {onRenew && <button type="button" className="pf-link" onClick={onRenew}>{ext ? "Extend early" : "View rents"}</button>}
    </div>
  );
}
