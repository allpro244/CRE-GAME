/**
 * MARKETS › LAND (ui-revamp/MARKETS_PLAN.md, M8): what dirt costs, what
 * trades, and how much of it pencils.
 *
 * EVERY FIGURE, AND WHERE IT COMES FROM:
 *   Land price, 12 mo   history.landIdx against twelve months back
 *   Land trades (TTM)   comps.ts salesYear(s, "land"): every lot that closed,
 *                       kept by age; median $/sf of lot, and the twelve
 *                       months before
 *   Rezonings (5 yr)    CityStances boardClimate: districts whose envelope
 *                       moved (zoneLog keeps each district's last move)
 *   Lots that pencil    each vacant lot's own price (value.ts landRead psf)
 *                       plus closing (propmarket.ts BUY_CLOSING) against that
 *                       class's residual bid on it (landRead scheme.all[].psf):
 *                       the buy box's PENCILS test (buybox.ts landPencils),
 *                       per class; all from vacantLots.ts
 *   Chart               history.landIdx, nominal and deflated by cpi; the
 *                       first stamp (month 0, the generator's opening) is
 *                       dropped, so the series starts at month 1
 */
import { useStore } from "@/state/store";
import type { BuiltClass } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { SECTOR_LABEL } from "@/shared/market";
import { BUY_CLOSING } from "@/shared/propmarket";
import { salesYear } from "@/iface/gen/comps";
import { LineChart } from "@/ui/Chart";
import { WhyButton } from "@/ui/WhyChain";
import { landWhy } from "@/ui/whyLinks";
import { boardClimate } from "@/ui/panels/CityStances";
import { useVacantLots } from "@/ui/panels/markets/vacantLots";
import "./today.css";
import { useNativeReads } from "@/state/nativeReads";

const CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];
const money = (v: number) => (Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`);
const signedPct = (r: number, dp = 1) => { const v = Number((r * 100).toFixed(dp)); return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(dp)}%`; };

/** Opens Market › Land, the desk tab for dirt on and off the tape. */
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
  const yr = ago ? e.landIdx / ago.landIdx - 1 : null;
  const sales = salesYear(game, "land");
  const partial = sales.since > game.month - 12;
  const board = boardClimate(game);
  const { lots, late, title: lateTitle } = useVacantLots(game, parcels, bbls);
  const old = late ? " mt-late" : "", none = lots ? "—" : "…";

  return (
    <div className="mn">
      <div className="mq-figs mn-figs">
        <div className="mq-fig">
          <span className="mt-k">Land price · 12 mo</span>
          <span className={"mq-v" + (yr !== null && yr < 0 ? " mn-watch" : "")}>{yr !== null ? signedPct(yr) : "—"}</span>
          <span className="mq-sub">land index {(e.landIdx * 100).toFixed(0)} <WhyButton id={landWhy(game)} /></span>
        </div>
        <div className="mq-fig" title="Every lot that closed in the last twelve months, marketed, off-market and forced.">
          <span className="mt-k">Land trades, last 12 mo</span>
          <span className="mq-v">{sales.n.toLocaleString()}</span>
          <span className="mq-sub">{sales.n ? money(sales.vol) : "none"}{partial ? " · partial year" : ""}</span>
        </div>
        <div className="mq-fig" title="Median price over lot area, the lots that closed in the last twelve months.">
          <span className="mt-k">Median $/sf of lot</span>
          <span className="mq-v">{sales.medPsf > 0 ? `$${sales.medPsf.toFixed(0)}` : "—"}</span>
          {sales.medPsfPrev !== null && sales.medPsfPrev > 0 && sales.medPsf > 0 && <span className="mq-sub">{signedPct(sales.medPsf / sales.medPsfPrev - 1, 0)} vs. prior 12 mo</span>}
        </div>
        <div className="mq-fig" title="Districts whose zoning envelope the board moved inside five years (each district's last move).">
          <span className="mt-k">Rezonings (5 yr)</span>
          <span className="mq-v">{board.up + board.down}</span>
          <span className="mq-sub">{board.up} upzoned · {board.down} downzoned</span>
        </div>
        <div className="mq-fig">
          <span className="mt-k">Vacant lots</span>
          <span className={"mq-v" + old} title={lateTitle}>{lots ? lots.vacant.toLocaleString() : none}</span>
        </div>
      </div>

      <div className="mt-k mn-h">Lots that pencil</div>
      <table className="mt-table mn-table">
        <thead>
          <tr><th>Class</th><th className="num">Lots with a scheme</th><th className="num">Pencil</th><th className="num">Share</th><th className="num">Land $/bsf</th><th /></tr>
        </thead>
        <tbody>
          {CLASSES.map((k) => {
            const p = lots?.pencil[k], l = lots?.psf[k];
            return (
              <tr key={k} title={lateTitle}>
                <th scope="row" className="mt-cls"><span className="mt-dot" style={{ background: `var(--cls-${k})`, marginRight: 6 }} />{SECTOR_LABEL[k]}</th>
                <td className={"num" + old}>{p ? p.lots.toLocaleString() : none}</td>
                <td className={"num" + (p && p.pencil > 0 ? " mt-good" : "") + old}>{p ? p.pencil.toLocaleString() : none}</td>
                <td className={"num dim" + old}>{p?.lots ? `${Math.round(p.pencil / p.lots * 100)}%` : none}</td>
                <td className={"num" + old}>{l ? `$${l.psf.toFixed(0)}` : none}</td>
                <td><a className="lnk" onClick={openLandListings}>Land listings →</a></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="mt-key">Pencil: the class's residual land value covers the lot's price plus {Math.round(BUY_CLOSING * 100)}% closing. Land $/bsf: median price per buildable sf of that class's scheme.</div>

      {h.length > 8 && (
        <div className="mn-chart">
          <div className="mt-k">Land price index · nominal and real</div>
          <LineChart height={150} toggle series={[
            { label: "nominal", color: "#b08d3f", pts: h.map((p) => p.landIdx) },
            { label: "real (deflated by CPI)", color: "#6d8fa8", pts: h.map((p) => p.landIdx / Math.max(0.01, (p.cpi ?? 1) / (h[h.length - 1].cpi ?? 1))) },
          ]} yFmt={(v) => (v * 100).toFixed(0)} xLabels={[monthLabel(h[0].q), monthLabel(h[h.length - 1].q)]} xAt={(i) => monthLabel(h[i]?.q ?? 0)} />
          <div className="mt-key">Series starts at month 1; month 0 is the opening survey. Real is in today's dollars.</div>
        </div>
      )}
    </div>
  );
}
