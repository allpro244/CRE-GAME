/**
 * MARKETS › CONSTRUCTION: what it costs to build, what is in the price, and who is building.
 *
 * EVERY FIGURE, AND WHERE IT COMES FROM:
 *   Cost index          history.costIdx, 100 at the start; inflation is history.cpi
 *   Contractor markup   econ.gcs.idx, the average winning bid over direct cost (contractors.rs)
 *   Crews booked        econ.crewUtil (citygrowth.rs tick_crews)
 *   Cost to build       dev.rs build_cost_read: the figure Markets, Today shows, by what it pays for and by height
 *   Under construction  every job in the ground: the city's (cityJobs) and yours (developments), by contractor and by use
 *   Recent bids         econ.gcs.last, the month's winning bids
 */
import { useStore } from "@/state/store";
import type { BuiltClass, GameState } from "@/shared/engineTypes";
import { OUT_OF_TOWN } from "@/shared/contractors";
import { monthLabel } from "@/shared/types";
import { SECTOR_LABEL } from "@/shared/market";
import { buildCostRead } from "@/iface/gen/dev";
import { LineChart } from "@/ui/Chart";
import Fold from "@/ui/Fold";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import { WhyButton } from "@/ui/WhyChain";
import { costWhy } from "@/ui/whyLinks";
import { useNativeReads } from "@/state/nativeReads";
import type { CSSProperties } from "react";
import { Bars, ChartBox, PartKey } from "./MarketBars";
import "./today.css";

const CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];
const TALL: BuiltClass[] = ["office", "multifamily"];
const sfText = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M sf` : v >= 1e3 ? `${Math.round(v / 1e3)}K sf` : `${Math.round(v)} sf`);
const signedPct = (r: number, dp = 1) => { const v = Number((r * 100).toFixed(dp)); return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(dp)}%`; };
const jobsText = (n: number) => `${n} job${n === 1 ? "" : "s"}`;

/** The jobs in the ground today, by contractor and by use. A job's area is what it will let, by use, as the market counts it (supply.rs);
 *  the walls' own area read more than its uses add up to. A stopped job is nobody's work. */
function onSite(game: GameState) {
  const by = new Map<number | undefined, { n: number; sf: number }>(), use: Partial<Record<BuiltClass, number>> = {};
  const lets = new Map((game.econ.deliveryQueue ?? []).filter((p) => p.status !== "stalled").map((p) => [p.bbl, p.sfByUse]));
  let n = 0, sf = 0;
  const add = (bbl: string, gc: number | undefined) => {
    const uses = lets.get(bbl);
    if (!uses) return;
    let area = 0;
    for (const k of CLASSES) { const v = uses[k] ?? 0; use[k] = (use[k] ?? 0) + v; area += v; }
    const at = by.get(gc) ?? { n: 0, sf: 0 };
    by.set(gc, { n: at.n + 1, sf: at.sf + area });
    n++; sf += area;
  };
  for (const j of game.cityJobs ?? []) if (j.startM <= game.month && !j.orphaned) add(j.bbl, j.gc);
  for (const d of Object.values(game.developments ?? {})) if (d.startM <= game.month) add(d.bbl, d.gc);
  return { by, use, n, sf };
}

export function MarketsConstruction({ all }: { all?: boolean }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  const e = game.econ;
  const hist = (e.history ?? []).filter((p) => p.costIdx !== undefined);
  const tail = all ? hist : hist.slice(-240);
  const from = hist[0]?.costIdx || e.costIdx, cpi0 = hist[0]?.cpi || 1;
  const now = hist[hist.length - 1]?.costIdx ?? e.costIdx;
  const ago = hist.length > 12 ? hist[hist.length - 13].costIdx : undefined;
  const cost = CLASSES.map((k) => ({ k, r: buildCostRead(e, k) }));
  const site = onSite(game);
  const firms = (e.gcs?.firms ?? []).map((f) => ({ f, at: site.by.get(f.id) ?? { n: 0, sf: 0 } }));
  const live = firms.filter((x) => x.f.failedM === undefined).sort((a, b) => b.at.sf - a.at.sf);
  const away = site.by.get(OUT_OF_TOWN);
  const bids = e.gcs?.last?.bids ?? [];
  const heights = TALL.map((k) => ({ k, h: cost.find((c) => c.k === k)!.r?.heights ?? [] }));
  const floors = heights[0].h.map((x) => x.floors);
  const booked = e.crewUtil;

  return (
    <div className="mn">
      <KeyFigures items={[
        { label: "Construction cost, start = 100", value: (now / from * 100).toFixed(0), note: <>{ago !== undefined && `${signedPct(now / ago - 1)} in 1 yr `}<WhyButton id={costWhy(game)} /></> },
        e.gcs && { label: "Contractor markup", value: `${(e.gcs.idx * 100).toFixed(1)}%`, note: "Average winning bid over cost" },
        booked !== undefined && { label: "Crews booked", value: `${Math.round(booked * 100)}%`, note: "Bids rise as contractors fill up", tone: booked > 1.1 && "warn" },
        { label: "Under construction", value: site.n ? sfText(site.sf) : "None", note: site.n > 0 && jobsText(site.n) },
      ]} />

      <div className="mc-grid" style={{ "--mc": "var(--accent)" } as CSSProperties}>
        <ChartBox title="Cost to build, per sf, without land">
          <Bars wide="use" rows={cost.filter((c) => c.r?.total > 0).map(({ k, r }) => ({
            label: SECTOR_LABEL[k], text: `$${Math.round(r.total)}`, color: `var(--cls-${k})`,
            parts: r.inputs === null || r.markup === null
              ? [{ label: "Cost to build", v: r.total, text: `$${Math.round(r.total)}`, fill: "solid" as const }]
              : [
                { label: "Materials and labor", v: r.inputs, text: `$${Math.round(r.inputs)}`, fill: "solid" as const },
                { label: "Contractor", v: r.markup, text: `$${Math.round(r.markup)}`, fill: "hatch" as const },
                { label: "Design, permits, contingency", v: r.soft, text: `$${Math.round(r.soft)}`, fill: "empty" as const },
              ],
          }))} />
          {e.gcs && <PartKey parts={[{ label: "Materials and labor", v: 1, text: "", fill: "solid" }, { label: "Contractor", v: 1, text: "", fill: "hatch" }, { label: "Design, permits, contingency", v: 1, text: "", fill: "empty" }]} />}
        </ChartBox>
        {tail.length >= 3 && <ChartBox title="Construction cost and inflation, start = 100">
          <LineChart height={136} toggle series={[
            { label: "construction cost", color: "var(--accent)", pts: tail.map((p) => p.costIdx! / from * 100) },
            { label: "inflation", color: "var(--text-3)", dashed: true, pts: tail.map((p) => (p.cpi ?? 1) / cpi0 * 100) },
          ]} yFmt={(v) => v.toFixed(0)} xLabels={[monthLabel(tail[0].q), monthLabel(tail[tail.length - 1].q)]} xAt={(i) => monthLabel(tail[i]?.q ?? 0)} />
        </ChartBox>}
        {floors.length > 0 && <ChartBox title="Cost to build by height, per sf">
          <div className="tb-scroll"><table className="tb">
            <thead><tr><th>Floors</th>{heights.map((x) => <th key={x.k} className="n">{SECTOR_LABEL[x.k]}</th>)}</tr></thead>
            <tbody>{floors.map((f, i) => <tr key={f}><td>{f}</td>{heights.map((x) => <td key={x.k} className="n">${Math.round(x.h[i]?.psf ?? 0)}</td>)}</tr>)}</tbody>
          </table></div>
        </ChartBox>}
        {site.n > 0 && <ChartBox title="Under construction, by use">
          <Bars wide="use" rows={CLASSES.map((k) => ({ label: SECTOR_LABEL[k], text: site.use[k] ? sfText(site.use[k]!) : "None", color: `var(--cls-${k})`,
            parts: [{ label: SECTOR_LABEL[k], v: site.use[k] ?? 0, text: sfText(site.use[k] ?? 0), fill: "solid" as const }] }))} />
        </ChartBox>}
        {live.length > 0 && <ChartBox title="Contractors, sf on site">
          <Bars many wide="lender" rows={[...live.map(({ f, at }) => ({ name: f.name, at })), ...(away ? [{ name: "Out of town", at: away }] : [])].map(({ name, at }) => ({
            label: name, text: jobsText(at.n), tip: `${name}: ${jobsText(at.n)}, ${sfText(at.sf)}`,
            parts: [{ label: name, v: at.sf, text: sfText(at.sf), fill: "solid" as const }] }))} />
        </ChartBox>}
      </div>

      <Fold id="markets:construction-all" title="All figures">
        <div className="tb-scroll"><table className="tb">
          <thead><tr><th>Cost per sf</th><th className="n">Materials and labor</th><th className="n">Contractor</th><th className="n">Design, permits, contingency</th><th className="n">Total</th></tr></thead>
          <tbody>{cost.map(({ k, r }) => r && (
            <tr key={k}><td>{SECTOR_LABEL[k]}</td><td className="n">{r.inputs !== null && `$${Math.round(r.inputs)}`}</td><td className="n">{r.markup !== null && `$${Math.round(r.markup)}`}</td><td className="n">${Math.round(r.soft)}</td><td className="n">${Math.round(r.total)}</td></tr>
          ))}</tbody>
        </table></div>
        <div className="mt-key">Typical lot, 3 floors, today's prices.</div>
        {bids.length > 0 && <div className="tb-scroll"><table className="tb">
          <thead><tr><th>Winning bids, {monthLabel(e.gcs!.last!.m)}</th><th>Contractor</th><th className="n">Size</th><th className="n">Markup</th></tr></thead>
          <tbody>{bids.map((b, i) => <tr key={i}><td>{parcels?.[b.who]?.address ?? b.who}</td><td>{b.gc}</td><td className="n">{sfText(b.sf)}</td><td className="n">{(b.markup * 100).toFixed(1)}%</td></tr>)}</tbody>
        </table></div>}
      </Fold>
    </div>
  );
}
