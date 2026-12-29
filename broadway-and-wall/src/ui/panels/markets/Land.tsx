/**
 * MARKETS › LAND (ui-revamp/MARKETS_PLAN.md, M8): what dirt costs, what
 * trades, and how much of it pencils.
 *
 * EVERY FIGURE, AND WHERE IT COMES FROM:
 *   Land price, 12 mo   history.landIdx against twelve months back
 *   Land trades (TTM)   comps.ts salesYear(s, "land"): every lot that closed,
 *                       kept by age; median $/sf of lot, and the twelve
 *                       months before
 *   Lots worth building the lots Market › Land lists (SiteFinder): for sale
 *                       at an ask a builder can pay, and not for sale
 *                       (buybox.ts sitesThatPencil), each under its best
 *                       building; all from vacantLots.ts
 *   Chart               history.landIdx, nominal and deflated by cpi, both
 *                       100 at the start; the first stamp (month 0, the
 *                       generator's opening) is dropped, so it starts at
 *                       month 1
 */
import { useStore } from "@/state/store";
import type { BuiltClass } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { SECTOR_LABEL } from "@/shared/market";
import { salesYear } from "@/iface/gen/comps";
import { LineChart } from "@/ui/Chart";
import { WhyButton } from "@/ui/WhyChain";
import { landWhy } from "@/ui/whyLinks";
import { useVacantLots } from "@/ui/panels/markets/vacantLots";
import "./today.css";
import { useNativeReads } from "@/state/nativeReads";

const CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];
const money = (v: number) => (Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`);
const signedPct = (r: number, dp = 1) => { const v = Number((r * 100).toFixed(dp)); return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(dp)}%`; };

/** Opens Market › Land, the desk tab for lots for sale and not. */
function openLandListings() {
  // Land has its own tab on the Market desk (desks.ts). This used to open For
  // sale filtered to `only: "land"` — but For sale is the building tape and has
  // no Land chip, so it showed "0 of 108 · None match" with no visible filter,
  // and the filter stayed saved for every later visit.
  useStore.getState().setPage("land");
}

export function MarketsLand() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const bbls = useStore((s) => s.bbls);
  const e = game.econ;
  const h = (e.history ?? []).slice(1);
  const ago = h.length > 12 ? h[h.length - 13] : undefined;
  // the index and its chart start at 100 in the record's first month, as the class tabs' charts do
  const from = h[0]?.landIdx || e.landIdx || 1;
  const yr = ago ? e.landIdx / ago.landIdx - 1 : null;
  const sales = salesYear(game, "land");
  const partial = sales.since > game.month - 12;
  const { lots, late, title: lateTitle } = useVacantLots(game, parcels, bbls);
  const old = late ? " mt-late" : "", none = "";

  return (
    <div className="mn">
      <table className="tb">
        <thead><tr><th>Land market, last 12 mo{partial ? ", partial year" : ""}</th><th /><th className="n">Change, 1 yr</th></tr></thead>
        <tbody>
          <tr><td>Land price index, start = 100 <WhyButton id={landWhy(game)} /></td><td className="n">{(e.landIdx / from * 100).toFixed(0)}</td><td className={"n" + (yr !== null && yr < 0 ? " neg" : "")}>{yr !== null ? signedPct(yr) : ""}</td></tr>
          <tr><td>Lots sold</td><td className="n">{sales.n.toLocaleString()}</td><td /></tr>
          {sales.n > 0 && <tr><td>Sales volume</td><td className="n">{money(sales.vol)}</td><td /></tr>}
          {sales.medPsf > 0 && <tr><td>Median price, per sf of lot</td><td className="n">${sales.medPsf.toFixed(0)}</td><td className="n">{sales.medPsfPrev !== null && sales.medPsfPrev > 0 ? signedPct(sales.medPsf / sales.medPsfPrev - 1, 0) : ""}</td></tr>}
          <tr className={old.trim() || undefined} title={lateTitle}><td>Vacant lots, excluding yours and the city's</td><td className="n">{lots ? lots.vacant.toLocaleString() : none}</td><td /></tr>
          <tr className={old.trim() || undefined} title={lateTitle}><td>Viable for development</td><td className="n">{lots ? lots.worth.toLocaleString() : none}</td><td /></tr>
        </tbody>
      </table>

      <table className="tb" style={{ marginTop: 16 }}>
        <thead>
          <tr><th>Vacant lots by use</th><th className="n">Fits</th><th className="n">Viable</th><th className="n">Viable, for sale</th><th className="n" title="Vacant lots, as appraised in January">Land per buildable sf</th></tr>
        </thead>
        <tbody>
          {CLASSES.map((k) => {
            const p = lots?.by[k], l = lots?.psf[k];
            return (
              <tr key={k} title={lateTitle}>
                <td>{SECTOR_LABEL[k]}</td>
                <td className={"n" + old}>{p ? p.lots.toLocaleString() : none}</td>
                <td className={"n" + old}>{p ? (p.listed + p.off).toLocaleString() : none}</td>
                <td className={"n" + old}>{p ? p.listed.toLocaleString() : none}</td>
                <td className={"n" + old}>{l ? `$${l.psf.toFixed(0)}` : none}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="mt-key">Viable: a builder can pay today's price and make its profit. Counted once, under the best use. <button type="button" className="tb-link" onClick={openLandListings}>View lots</button></div>

      {h.length > 8 && (
        <div className="mn-chart">
          <div className="tb-h">Land prices, start = 100</div>
          <LineChart height={150} toggle series={[
            { label: "land price", color: "#b08d3f", pts: h.map((p) => p.landIdx / from * 100) },
            { label: "after inflation", color: "#6d8fa8", pts: h.map((p) => p.landIdx / from * 100 / Math.max(0.01, (p.cpi ?? 1) / (h[0].cpi || 1))) },
          ]} yFmt={(v) => v.toFixed(0)} xLabels={[monthLabel(h[0].q), monthLabel(h[h.length - 1].q)]} xAt={(i) => monthLabel(h[i]?.q ?? 0)} />
        </div>
      )}
    </div>
  );
}
