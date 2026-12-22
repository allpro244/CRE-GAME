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
import { boardClimate } from "@/ui/panels/CityStances";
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
  const board = boardClimate(game);
  const { lots, late, title: lateTitle } = useVacantLots(game, parcels, bbls);
  const old = late ? " mt-late" : "", none = lots ? "—" : "…";

  return (
    <div className="mn">
      <div className="mq-figs mn-figs">
        <div className="mq-fig">
          <span className="mt-k">Land price, last 12 mo</span>
          <span className={"mq-v" + (yr !== null && yr < 0 ? " mn-watch" : "")}>{yr !== null ? signedPct(yr) : "—"}</span>
          <span className="mq-sub">land index {(e.landIdx / from * 100).toFixed(0)}, start = 100 <WhyButton id={landWhy(game)} /></span>
        </div>
        <div className="mq-fig" title="Every lot sold in the last twelve months, whether it was advertised or not.">
          <span className="mt-k">Lots sold, last 12 mo</span>
          <span className="mq-v">{sales.n.toLocaleString()}</span>
          <span className="mq-sub">{sales.n ? money(sales.vol) : "none"}{partial ? " · partial year" : ""}</span>
        </div>
        <div className="mq-fig" title="Price for each sf of lot. Half of the lots sold in the last twelve months cost more, half less.">
          <span className="mt-k">Median price, per sf of lot</span>
          <span className="mq-v">{sales.medPsf > 0 ? `$${sales.medPsf.toFixed(0)}` : "—"}</span>
          {sales.medPsfPrev !== null && sales.medPsfPrev > 0 && sales.medPsf > 0 && <span className="mq-sub">{signedPct(sales.medPsf / sales.medPsfPrev - 1, 0)} on the 12 mo before</span>}
        </div>
        <div className="mq-fig" title="Districts where the city changed how much may be built in the last five years. Each district counts once, by its latest change.">
          <span className="mt-k">Rezonings, last 5 yr</span>
          <span className="mq-v">{board.up + board.down}</span>
          {board.up + board.down > 0 && <span className="mq-sub">{board.up} may build more · {board.down} less</span>}
        </div>
        <div className={"mq-fig" + old} title={lateTitle ?? "Lots with no building and no work under way that could change hands. Yours and the city's are not counted."}>
          <span className="mt-k">Vacant lots</span>
          <span className="mq-v">{lots ? lots.vacant.toLocaleString() : none}</span>
          <span className="mq-sub">{lots ? lots.worth.toLocaleString() : none} worth building on</span>
        </div>
      </div>

      <div className="mt-k mn-h">Lots worth building on</div>
      <table className="mt-table mn-table">
        <thead>
          <tr><th>Type</th><th className="num" title="Vacant lots with room for this type of building, whether or not it would pay.">Lots it fits</th><th className="num" title="Vacant lots where this is the best building and a builder could pay for the lot and still make its profit.">Worth building</th><th className="num" title="How many of those are for sale today.">For sale</th><th className="num" title="The price of land for each sf you could build on it, at the middle lot.">Land, per sf built</th><th /></tr>
        </thead>
        <tbody>
          {CLASSES.map((k) => {
            const p = lots?.by[k], l = lots?.psf[k];
            return (
              <tr key={k} title={lateTitle}>
                <th scope="row" className="mt-cls"><span className="mt-dot" style={{ background: `var(--cls-${k})`, marginRight: 6 }} />{SECTOR_LABEL[k]}</th>
                <td className={"num" + old}>{p ? p.lots.toLocaleString() : none}</td>
                <td className={"num" + (p && p.listed + p.off > 0 ? " mt-good" : "") + old}>{p ? (p.listed + p.off).toLocaleString() : none}</td>
                <td className={"num" + old}>{p ? p.listed.toLocaleString() : none}</td>
                <td className={"num" + old}>{l ? `$${l.psf.toFixed(0)}` : none}</td>
                <td><a className="lnk" onClick={openLandListings}>See the lots →</a></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="mt-key">Worth building: a builder could pay today's price for the lot, put up the best building for it and still make its profit. Each lot counts once, under that building. These are the lots on Market, Land.</div>

      {h.length > 8 && (
        <div className="mn-chart">
          <div className="mt-k">Land prices, start = 100</div>
          <LineChart height={150} toggle series={[
            { label: "land price", color: "#b08d3f", pts: h.map((p) => p.landIdx / from * 100) },
            { label: "after inflation", color: "#6d8fa8", pts: h.map((p) => p.landIdx / from * 100 / Math.max(0.01, (p.cpi ?? 1) / (h[0].cpi || 1))) },
          ]} yFmt={(v) => v.toFixed(0)} xLabels={[monthLabel(h[0].q), monthLabel(h[h.length - 1].q)]} xAt={(i) => monthLabel(h[i]?.q ?? 0)} />
        </div>
      )}
    </div>
  );
}
