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
import { KeyFigures } from "@/ui/kit/KeyFigures";
import type { CSSProperties } from "react";
import Fold from "@/ui/Fold";
import { Bars, ChartBox } from "./MarketBars";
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
  // (the month on the record, as the chart and Market, Land have it: the engine's own index has moved on since)
  const now = h[h.length - 1]?.landIdx ?? e.landIdx;
  const yr = ago ? now / ago.landIdx - 1 : null;
  const sales = salesYear(game, "land");
  const partial = sales.since > game.month - 12;
  const { lots, late, title: lateTitle } = useVacantLots(game, parcels, bbls);
  // WHY, OVER THE YEAR THE PAGE SHOWS, what moved most first: builders' bidding, the rent of the use most lots are priced on, and
  // building cost (econ.rs land.month's own three; its line in the ledger covers only the months since its last)
  const use = lots ? CLASSES.filter((k) => lots.psf[k]).sort((a, b) => lots.psf[b]!.n - lots.psf[a]!.n)[0] : undefined;
  const eff = (p: { effRent?: Partial<Record<BuiltClass, number>>; rent?: Partial<Record<BuiltClass, number>> }, k: BuiltClass) => p.effRent?.[k] ?? p.rent?.[k];
  const rentWas = use && ago && eff(ago, use), rentNow = use && (e.effRentIdx?.[use] ?? e.rentIdx[use]);
  const bid = e.buildDemand !== undefined && (e.buildNorm ?? 0) > 0 ? Math.max(0, e.buildDemand) / e.buildNorm! : null;
  const why = yr === null ? undefined : `Land ${signedPct(yr)} in 1 yr. ${([
    bid !== null && [bid - 1, `Builders bidding ${bid.toFixed(1)}x a normal year`],
    rentWas && rentNow && [rentNow / rentWas - 1, `${SECTOR_LABEL[use!].toLowerCase()} rent ${signedPct(rentNow / rentWas - 1)}`],
    ago?.costIdx && e.costIdx && [e.costIdx / ago.costIdx - 1, `construction cost ${signedPct(e.costIdx / ago.costIdx - 1)}`],
  ].filter(Boolean) as [number, string][]).sort((a, b) => Math.abs(b[0]) - Math.abs(a[0])).map((x) => x[1]).join(", ").replace(/^./, (c) => c.toUpperCase()).replace(", Builders", ", builders")}`;
  const old = late ? " mt-late" : "", none = "";

  return (
    <div className="mn">
      <KeyFigures items={[
        { label: "Land price index, start = 100", value: (now / from * 100).toFixed(0), note: <>{yr !== null && `${signedPct(yr)} in 1 yr `}<WhyButton id={landWhy(game)} lead={why} /></> },
        { label: `Lots sold, ${partial ? "partial year" : "12 mo"}`, value: sales.n.toLocaleString(), note: sales.n > 0 && money(sales.vol) },
        sales.medPsf > 0 && { label: "Median price, per sf of lot", value: `$${sales.medPsf.toFixed(0)}`, note: sales.medPsfPrev !== null && sales.medPsfPrev > 0 && `${signedPct(sales.medPsf / sales.medPsfPrev - 1, 0)} in 1 yr` },
        { label: "Viable for development", value: <span className={old.trim() || undefined}>{lots ? lots.worth.toLocaleString() : none}</span>, exact: lateTitle,
          note: lots && `of ${lots.vacant.toLocaleString()} vacant lots, excluding yours and the city's` },
      ]} />

      <div className="mc-grid" style={{ "--mc": "var(--cls-land)" } as CSSProperties}>
        {lots && <ChartBox title="Vacant lots, viable to build on">
          <Bars wide="use" rows={CLASSES.map((k) => {
            const p = lots.by[k], n = p.listed + p.off;
            return { label: SECTOR_LABEL[k], text: `${n} of ${p.lots}`, color: `var(--cls-${k})`, tip: `${p.lots} lots fit, ${n} viable, ${p.listed} of them for sale`,
              parts: [{ label: "Viable", v: n, text: String(n), fill: "solid" as const }, { label: "Not viable", v: p.lots - n, text: String(p.lots - n), fill: "empty" as const }] };
          })} />
          <button type="button" className="tb-link tb-more" onClick={openLandListings}>View lots</button>
        </ChartBox>}
        {lots && <ChartBox title="Land, per buildable sf">
          <Bars wide="use" rows={CLASSES.flatMap((k) => { const l = lots.psf[k]; return l ? [{ label: SECTOR_LABEL[k], text: `$${l.psf.toFixed(0)}`, color: `var(--cls-${k})`, tip: "Vacant lots, as appraised in January",
            parts: [{ label: SECTOR_LABEL[k], v: l.psf, text: `$${l.psf.toFixed(0)}`, fill: "solid" as const }] }] : []; })} />
        </ChartBox>}
        {h.length >= 3 && <ChartBox title="Land prices, start = 100">
          <LineChart height={136} toggle series={[
            { label: "land price", color: "var(--cls-land)", pts: h.map((p) => p.landIdx / from * 100) },
            { label: "after inflation", color: "var(--text-3)", dashed: true, pts: h.map((p) => p.landIdx / from * 100 / Math.max(0.01, (p.cpi ?? 1) / (h[0].cpi || 1))) },
          ]} yFmt={(v) => v.toFixed(0)} xLabels={[monthLabel(h[0].q), monthLabel(h[h.length - 1].q)]} xAt={(i) => monthLabel(h[i]?.q ?? 0)} />
        </ChartBox>}
      </div>

      <Fold id="markets:land-all" title="All figures">
      <table className="tb">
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
      <div className="mt-key">Viable: a builder can pay today's price and make its profit. Counted once, under the best use.</div>
      </Fold>
    </div>
  );
}
