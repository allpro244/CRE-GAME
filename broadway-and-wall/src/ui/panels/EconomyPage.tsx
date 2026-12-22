import { useMemo, useState } from "react";
import "@/ui/cleanup-city.css";
import { useMasonry } from "@/ui/useMasonry";
import type { Econ } from "@/shared/engineTypes";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { mindOf } from "@/iface/gen/firmMind";
import type { BuiltClass, EconHistoryPoint } from "@/shared/engineTypes";
import { chairStance } from "@/iface/gen/market";
import { SECTOR_LABEL } from "@/shared/market";
import { submarkets } from "@/iface/gen/space";
import { LineChart } from "@/ui/Chart";
import { pctSigned } from "@/ui/format";
import { TheBanks } from "@/ui/panels/BanksDesk";
import { real, workStage, Row, useDeskView, ViewSwitch } from "@/ui/panels/shared";
import { Employers, Districts } from "@/ui/panels/CityStances";
import { LargestTenants } from "@/ui/panels/LargestTenants";
import { mainlandStats, payInDollars } from "@/iface/gen/households";
import { CityHallBox, CityHallRecord } from "@/ui/panels/CityHall";
import { WhyButton } from "@/ui/WhyChain";
import { MarketsToday } from "@/ui/panels/markets/Today";
import { MarketTab } from "@/ui/panels/markets/MarketTab";
import { MarketsMoney } from "@/ui/panels/markets/Money";
import { DistrictMap } from "@/ui/panels/markets/DistrictMap";
import { MarketsLand } from "@/ui/panels/markets/Land";
import { derive } from "@/ui/derive";
import { wageWhy, taxWhy } from "@/ui/whyLinks";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";

/** The cycle in a sentence. Read by City → Pulse, which leads with it. */
export const PHASE_BLURB: Record<string, string> = {
  expansion: "Demand growing, rents rising, capital available.",
  peak: "Tight pricing, low cap rates, thin margins.",
  recession: "Demand falling, lending tight, prices down.",
  recovery: "Vacancy falling, concessions shrinking.",
  depression: "Oversupply persists, vacancy high.",
};

/** REAL EFFECTIVE RENT, TWELVE MONTHS ON — what a tenant actually pays after
 *  concessions, deflated, against the same a year ago. One function so the
 *  Markets card and the Pulse table cannot disagree about it. */
export function realRentYoy(e: Econ, k: BuiltClass): number {
  const history = e.history ?? [];
  const yearAgo = history.length > 12 ? history[history.length - 13] : undefined;
  const realEffNow = (e.effRentIdx?.[k] ?? e.rentIdx[k]) / Math.max(0.01, e.cpi ?? 1);
  const realEffThen = yearAgo
    ? (yearAgo.effRent?.[k] ?? yearAgo.rent?.[k] ?? e.rentIdx[k]) / Math.max(0.01, yearAgo.cpi ?? 1)
    : realEffNow;
  return realEffNow / Math.max(0.01, realEffThen) - 1;
}

/**
 * MARKETS › TOWN (ui-revamp/MARKETS_PLAN.md, M8): the demand behind every
 * market, in six figures and two charts; the rest under folds.
 *
 * EVERY FIGURE, AND WHERE IT COMES FROM:
 *   Jobs               econ.jobs; Y/Y on history[-13].jobs
 *   Unemployment       econ.unemployment; flagged over 8.5% (initEcon opens
 *                      the town at 5.2%: about three points of slack)
 *   Region population  econ.population (island and mainland); Y/Y on history
 *   Average pay        households.ts payInDollars (every worker, a full year,
 *                      today's dollars); real Y/Y is wageIdx over cpi against
 *                      twelve months back
 *   Cost of living     econ.col0 × cpi ÷ natCpi: the town's basket against the
 *                      nation's (absent on a save from before col0)
 *   Property tax       City Hall's adopted rate (gov.policy.propRate); the
 *                      assessment roll's change on the year before
 *                      (gov.hist[].roll, value.ts annualAppraisals)
 *
 * Real wage, real output, price level and population charts sit under a fold;
 * build cost is on Money. The mainland housing tables are on Apartments.
 */
export function TownView({ tail, spanYrs }: { tail: EconHistoryPoint[]; spanYrs: number }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const e = game.econ;
  const h = e.history ?? [];
  const n = h.length;
  const ago = n > 12 ? h[n - 13] : undefined;
  const w0 = e.wage0 ?? 1;
  const jobsYr = ago?.jobs ? (e.jobs ?? 0) / ago.jobs - 1 : null;
  const popYr = ago?.population ? (e.population ?? 0) / ago.population - 1 : null;
  const realYr = ago?.wageIdx && ago.cpi ? real(e.wageIdx, e.cpi) / real(ago.wageIdx, ago.cpi) - 1 : null;
  const col = e.col0 !== undefined ? e.col0 * (e.cpi ?? 1) / Math.max(1e-6, e.natCpi ?? e.cpi ?? 1) : undefined;
  const dollars = derive(game, "town-pay", () => payInDollars(game));
  const gh = e.gov?.hist ?? [];
  const r1 = gh[gh.length - 1]?.roll, r0 = gh[gh.length - 2]?.roll;
  const rollYr = r1 && r0 ? r1 / r0 - 1 : null;
  const unemp = e.unemployment ?? 0;
  const x: [string, string] = tail.length ? [monthLabel(tail[0].q), monthLabel(tail[tail.length - 1].q)] : ["", ""];
  const at = (i: number) => monthLabel(tail[i]?.q ?? 0);
  const kFmt = (v: number) => `${+v.toFixed(2)}k`;
  // one more decimal where a tick falls between two printed figures: a young town's index moves by thousandths
  const fine = (v: number, d: number) => { const s = v.toFixed(d); return Math.abs(Number(s) - v) < 1e-6 ? s : v.toFixed(d + 1); };
  const idxFmt = (v: number) => fine(v, 2);
  return (
    <>
      <div className="mq-figs mn-figs">
        <TownFig k="Jobs" v={(e.jobs ?? 0).toLocaleString()} sub={jobsYr !== null ? `${pctSigned(jobsYr, 1)} in a year` : undefined} bad={jobsYr !== null && jobsYr < 0} title="People in work in the region. More jobs fill more offices, shops and homes." />
        <TownFig k="Unemployment" v={`${(unemp * 100).toFixed(1)}%`} bad={unemp > 0.085} title="The share of people who want work and have none. It turns later than the economy does." />
        <TownFig k="Region population" v={(e.population ?? 0).toLocaleString()} sub={popYr !== null ? `${pctSigned(popYr, 1)} in a year` : undefined} title="Everyone on the island and the mainland. It follows jobs by about a year." />
        <TownFig k="Average pay" v={dollars && dollars.avgSalary > 0 ? `$${Math.round(dollars.avgSalary).toLocaleString()}` : "—"}
          sub={<>a year{realYr !== null ? ` · ${pctSigned(realYr, 1)} after inflation` : ""} <WhyButton id={wageWhy(game)} /></>} bad={realYr !== null && realYr < 0}
          title="What a full year's job in the region pays, on average, in today's dollars, and its change in a year after inflation." />
        <TownFig k="Cost of living" v={col !== undefined ? `${col >= 1 ? "+" : "−"}${Math.abs((col - 1) * 100).toFixed(0)}%` : "—"} sub="against the country" title="What the same shopping, rent and bills cost here, against the national average." />
        {e.gov && <TownFig k="Property tax rate" v={`${(e.gov.policy.propRate * 100).toFixed(2)}%`}
          sub={<>{rollYr !== null ? `a year · taxed values ${pctSigned(rollYr, 1)}` : "of a building's value, a year"} <WhyButton id={taxWhy(game)} /></>}
          title="What you pay the city each year, as a share of the value it puts on your building, and how much those values rose at the last yearly count." />}
      </div>

      {tail.length >= 2 && (
        <div className="chart-grid">
          <div className="chart-cell">
            <div className="chart-title">Jobs · {spanYrs} year{spanYrs === 1 ? "" : "s"}</div>
            <LineChart height={120} series={[{ label: "jobs", color: "#2f6f7a", pts: tail.map((p) => (p.jobs ?? 0) / 1000) }]} yFmt={kFmt} xLabels={x} xAt={at} />
            <div className="chart-note">Jobs with someone in them</div>
          </div>
          <div className="chart-cell">
            <div className="chart-title">Unemployment</div>
            <LineChart height={120} series={[{ label: "unemployment", color: "#a8402e", pts: tail.map((p) => (p.unemployment ?? 0) * 100) }]} yFmt={(v) => `${fine(v, 1)}%`} xLabels={x} xAt={at} />
            <div className="chart-note">Share of people who want work and have none</div>
          </div>
        </div>
      )}
      <div className="hint" style={{ marginTop: 8 }}>
        <a className="lnk" onClick={() => useStore.getState().setPage("industries")}>Jobs by industry →</a>
      </div>

      {tail.length >= 2 && (
        <details className="mq-fold">
          <summary>Pay, output, prices and population</summary>
          <div className="chart-grid">
            <div className="chart-cell">
              <div className="chart-title">Pay after inflation · 2000 = 1.00</div>
              <LineChart height={108} series={[{ label: "pay after inflation", color: "#3a7d46", pts: tail.map((p) => real((p.wageIdx ?? w0) / w0, p.cpi)) }]} yFmt={idxFmt} xLabels={x} xAt={at} />
              <div className="chart-note">When it rises, shops and apartments can charge more rent</div>
            </div>
            <div className="chart-cell">
              <div className="chart-title">Output after inflation · 2000 = 1.00</div>
              <LineChart height={108} series={[{ label: "output after inflation", color: "#3d6f9e", pts: tail.map((p) => real((p.outputIdx ?? w0) / w0, p.cpi)) }]} yFmt={idxFmt} xLabels={x} xAt={at} />
              <div className="chart-note">Everything the town's workers produce</div>
            </div>
            <div className="chart-cell">
              <div className="chart-title">Prices · 2000 = 1.00</div>
              <LineChart height={108} series={[{ label: "prices", color: "#8a5620", pts: tail.map((p) => p.cpi ?? 1) }]} yFmt={idxFmt} xLabels={x} xAt={at} />
              <div className="chart-note">Inflation: {pctSigned((e.cpi ?? 1) - 1, 0)} since 2000</div>
            </div>
            <div className="chart-cell">
              <div className="chart-title">Region population</div>
              <LineChart height={108} series={[{ label: "population", color: "#7a5c1e", pts: tail.map((p) => (p.population ?? 0) / 1000) }]} yFmt={kFmt} xLabels={x} xAt={at} />
              <div className="chart-note">Island and mainland</div>
            </div>
          </div>
        </details>
      )}
    </>
  );
}

function TownFig({ k, v, sub, title, bad }: { k: string; v: string; sub?: React.ReactNode; title?: string; bad?: boolean }) {
  return (
    <div className="mq-fig" title={title}>
      <span className="mt-k">{k}</span>
      <span className={"mq-v" + (bad ? " mn-watch" : "")}>{v}</span>
      {sub !== undefined && <span className="mq-sub">{sub}</span>}
    </div>
  );
}

/** The mainland's rental market and where the region's households live: apartment demand, on the Apartments tab. */
export function MainlandHousing() {
  return <div className="stat-cols"><MainlandFigures /></div>;
}

/**
 * ACROSS THE WATER: the mainland's rental market, where most of the town's
 * workers live (households.ts `tickMainland`). Its homes and how full they
 * are, the going rent, what its builders have under way and the sum they
 * build on, and who lives where. Everything is read off the register
 * (`mainlandStats`), so the page shows the builders' own numbers.
 */
function MainlandFigures() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  // a pass over the register: once a month, not every render
  const m = useMemo(() => mainlandStats(game), [nativeReadsVersion(), game.month, game.households]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!m) return null;
  const n = (x: number) => Math.round(x).toLocaleString();
  const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
  const rentYr = m.rentYearAgo > 0 ? m.rent / m.rentYearAgo - 1 : 0;
  const share = (x: number) => (m.households > 0 ? ` (${pct(x / m.households, 0)})` : "");
  const burdenLine = (avg: number, med: number, over: number) => Number.isFinite(avg) ? `${pct(avg, 0)} average · ${pct(med, 0)} middle · ${pct(over, 0)} pay over 30%` : "—";
  return (
    <>
      <div className="stat-col">
      <div className="page-section" style={{ marginTop: 14 }}>The mainland</div>
      <div className="grid">
        <Row k="Rental homes" v={n(m.homes)} strong
          title={`${n(m.homesStd)} standard and ${n(m.homesOlder)} older, cheaper homes`} />
        <Row k="Occupied" v={`${n(m.occupied)} · ${pct(m.vacancy)} empty`} warn={m.vacancy < 0.03}
          title={`The empty ones include ${n(m.idle)} between two tenants`} />
        <Row k="Rent for a home" v={`$${n(m.rent)} a month`} strong
          title={`$${n(m.rentOpen)} a month when the game began`} />
        <Row k="Rent for older homes" v={m.rentTiers.map((x) => `$${n(x)}`).join(" · ")}
          title={`A month, from the newest of them to the oldest: ${m.homesTiers.map((h) => n(h)).join(" · ")} homes`} />
        <Row k="Rent, change in a year" v={pctSigned(rentYr, 1)} bad={rentYr > 0.06} />
        <Row k="Under construction" v={`${n(m.building)} homes · ${n(m.due12)} open within 12 months`} />
        {m.pencil !== undefined && (
          <Row k="A new home is worth" v={`${m.pencil.toFixed(2)}× its cost${m.pencil0 !== undefined ? ` · ${m.pencil0.toFixed(2)}× at the start` : ""}`}
            bad={m.pencil0 !== undefined && m.pencil < m.pencil0}
            title={`A new home is worth $${n(m.homeValue ?? 0)}, part of it the land, and costs $${n(m.homeCost ?? 0)} to build. Builders put up more homes when this is above where it began, and fewer when it is below.`} />
        )}
      </div>
      </div>
      <div className="stat-col">
      <div className="page-section" style={{ marginTop: 14 }}>Where the region's households live</div>
      <div className="grid">
        <Row k="Own their home" v={n(m.owners) + share(m.owners)} />
        <Row k="Rent on the mainland" v={n(m.mainlandRenters) + share(m.mainlandRenters)} />
        <Row k="Rent on the island" v={n(m.islandRenters) + share(m.islandRenters)} />
        <Row k="Sharing a home" v={n(m.doubledUp) + share(m.doubledUp)} warn={m.doubledUp / Math.max(1, m.households) > 0.08}
          title={`Living with family or friends. ${n(m.doubledReady)} of them have work and a deposit and are looking for a home.`} />
        <Row k="Rent, share of household income · mainland" v={burdenLine(m.avgBurden, m.medianBurden, m.overBurden)} warn={m.avgBurden > 0.3}
          title="All the rent mainland renters pay over all their income (wages, pensions, unemployment pay), then the household in the middle, then how many pay more than 30%, the usual line for too much. The Rankings tab sets a two-bed rent against one person's pay, so its figure is higher." />
        <Row k="Rent, share of household income · island" v={burdenLine(m.islandAvgBurden, m.islandBurden, m.islandOverBurden)} warn={m.islandAvgBurden > 0.3}
          title="The same for renters on the island." />
        <Row k="This month" v={`${n(m.flow.arrived)} moved here · ${n(m.flow.left)} left · ${n(m.flow.formed)} new households · ${n(m.flow.bought)} bought a home`}
          title={`${n(m.flow.evictions)} evicted, ${n(m.flow.foreclosures)} lost their home to a lender`} />
      </div>
      </div>
    </>
  );
}

/**
 * THE CENTRAL BANK, at a glance: who is in the chair and how the market reads
 * them, where policy sits against what the rule asks, and whether the public
 * believes the target. A chair change is also announced in the news.
 */
export function CentralBankBox() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const n = game.econ.nat;
  if (!n) return null;
  const pct = (x: number | undefined, d = 1) => `${((x ?? 0) * 100).toFixed(d)}%`;
  const chair = n.chair;
  const stance = chair ? chairStance(chair.resolve) : "centrist";
  const yr = (m: number) => 2000 + Math.floor(m / 12);
  const cred = n.credibility ?? 0.8;
  const credLabel = cred > 0.8 ? "high" : cred > 0.5 ? "shaken" : "lost";
  return (
    <details className="page-section" style={{ marginTop: 14 }}>
      <summary style={{ cursor: "pointer" }}>
        Central bank · {chair?.name ?? "chair"} ({stance}) · sets rates at {(n.policy ?? 0).toFixed(2)}% · inflation {pct(n.infl)}
      </summary>
      <div className="grid">
        <Row k="Chair" v={`${chair?.name ?? "—"}${chair?.sinceM !== undefined ? `, since ${yr(chair.sinceM)}` : ""}`} strong
          title="A chair serves 4 to 12 years" />
        <Row k="Stance" v={stance === "hawk" ? "Hawk: fights inflation first" : stance === "dove" ? "Dove: puts jobs and growth first" : "Centrist: weighs both"} />
        {chair && <Row k="Term ends" v={`${yr(chair.untilM)}`} />}
        <Row k="Policy rate" v={`${(n.policy ?? 0).toFixed(2)}%`} strong title="The short rate it sets. Floating loans follow it." />
        <Row k="Where it is heading" v={`${(n.ruleRate ?? n.policy ?? 0).toFixed(2)}%`}
          title="The rate that today's inflation and jobs call for. The bank moves there in steps." />
        <Row k="Inflation target" v={pct(n.inflTarget ?? 0.02)} />
        <Row k="Inflation, national" v={pct(n.infl)} bad={(n.infl ?? 0) > 0.04} />
        <Row k="Inflation people expect" v={pct(n.inflExp)} />
        <Row k="Trust in its target" v={`${credLabel} (${Math.round(cred * 100)} of 100)`} bad={cred <= 0.5}
          title="Whether people believe the bank will hold inflation at its target. When they stop, they expect prices to keep rising as they have, and inflation is harder to bring down." />
      </div>
    </details>
  );
}

/**
 * THE ECONOMY, WHOLE.
 *
 * Everything outside your buildings, on one page, arranged the way a market
 * report is: the cycle at the top, then — for each asset class — the four
 * questions that decide whether to buy, hold, or build.
 *
 *   How tight is it?      availability, its year's move, and the package
 *   Which way is it going? rents and vacancy over the last twenty years, or
 *                          over the whole run — one switch, every chart
 *   What is coming?        the construction pipeline, by the year it lands
 *   Where does it end up?  vacancy projected forward if nobody else starts
 *
 * And below that, the same question asked of each NEIGHBOURHOOD, because
 * "office vacancy is 12%" is not a decision and "the Exchange is at 6% and
 * Millside is at 21%" is.
 */

const CLASSES_ALL = ["office", "retail", "multifamily", "industrial"] as const;

/** The Markets sub-tabs (ui-revamp/MARKETS_PLAN.md, M5). */
type Stance = BuiltClass | "today" | "land" | "money" | "town";
const STANCES: readonly Stance[] = ["today", ...CLASSES_ALL, "land", "money", "town"];

/**
 * THE REST OF THE STAT STRIP, WITH ITS HISTORY. The credit window, employment,
 * build costs and land index were printed as today's number only, though
 * recordHistory has been writing every one of them monthly. Each chart is
 * drawn ×100: the window in %, building cost against the record's first month
 * (`cost0`), so the line starts at 100. creditIdx, employIdx and costIdx are
 * optional on old saves, so each series starts at its first recorded month
 * instead of drawing a fake level before it existed.
 */
function MacroCharts({ hist, cost0 }: { hist: EconHistoryPoint[]; cost0: number }) {
  useNativeReads();
  if (hist.length < 2) return <div className="mt-empty">Charts start after a few months.</div>;
  const cell = (
    title: string,
    color: string,
    get: (p: EconHistoryPoint) => number | undefined,
    note: string,
    fmt: (v: number) => string = (v) => v.toFixed(0),
    bands: { at: number; label?: string }[] = [],
  ) => {
    const start = hist.findIndex((p) => get(p) !== undefined);
    const pts = start < 0 ? [] : hist.slice(start);
    return (
      <div className="chart-cell">
        <div className="chart-title">{title}</div>
        {pts.length < 2 ? (
          <div className="dim">Starts after a few months.</div>
        ) : (
          <LineChart
            height={108}
            series={[{ label: title, color, pts: pts.map((p) => (get(p) ?? 0) * 100) }]}
            bands={bands}
            yFmt={fmt}
            xLabels={[monthLabel(pts[0].q), monthLabel(pts[pts.length - 1].q)]}
            xAt={(i) => monthLabel(pts[i]?.q ?? 0)}
          />
        )}
        <div className="chart-note">{note}</div>
      </div>
    );
  };
  return (
    <div className="chart-grid">
      {cell("How keen lenders are to lend", "#5a4f8a", (p) => p.creditIdx,
        "100% is normal. Below 70% fewer lenders answer, loans are smaller and rates higher.",
        (v) => `${v.toFixed(0)}%`, [{ at: 70, label: "tight" }])}
      {cell("Building cost", "#8a5620", (p) => (p.costIdx === undefined ? undefined : p.costIdx / cost0),
        "What building work and running costs cost, start = 100")}
    </div>
  );
}

export function EconomyPage() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const bbls = useStore((s) => s.bbls);
  const e = game.econ;
  const hist = e.history ?? [];
  // ONE ROW OF SUB-TABS (MARKETS_PLAN M5): Today, the four markets, Land,
  // Money, Town. They replace the old views switch and the nine cards.
  const [sel, setSel] = useDeskView<Stance>("economy", "today", STANCES);
  // The class charts are of very different heights (a chart plus three
  // paragraphs beside a chart and a line), and a plain two-column grid left a
  // screen of blank beside the tall ones. Masonry drops each into whichever
  // column frees up first — see ui/useMasonry.
  const masonry = useMasonry();
  const isClass = (CLASSES_ALL as readonly string[]).includes(sel);
  // Every per-class computation below still wants a concrete class, and the
  // cheapest way to keep the non-class stances from breaking marketBalance(e,
  // focus) and its neighbours is to let them run against office while another
  // grid is up — nothing they produce is rendered then.
  const focus: BuiltClass = isClass ? (sel as BuiltClass) : "office";
  const CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];

  const subs = derive(game, "mq-blocks", () => submarkets(game, parcels, bbls, "block"), [parcels, bbls]);
  // The map's fly-to action, under a name that does not collide with the
  // class this page is focused on.
  const flyTo = useStore((s) => s.focus);

  // THE AUTHORITATIVE QUEUE. deliveryQueue is one row per physical project —
  // player, rival, city, reuse. Cohorts/pipeline are derived views. Walk the
  // queue so the table cannot disagree with what vacancy will receive.
  const pipeJobs = (() => {
    const rows: { bbl: string; who: string; sf: number; floors: number; deliverM: number; stalled?: boolean; mixed?: boolean }[] = [];
    for (const p of e.deliveryQueue ?? []) {
      if (!p.bbl || p.deliverM - game.month >= 24) continue;
      const csf = Math.round(p.sfByUse[focus] ?? 0);
      if (csf <= 0) continue;
      const d = game.developments[p.bbl];
      const j = (game.cityJobs ?? []).find((x) => x.bbl === p.bbl);
      const who = p.source === "player" || p.source === "reuse" ? "You"
        : j?.firmId ? (game.rivals.find((r) => r.id === j.firmId)?.name ?? "A competitor")
        : p.source === "rival" ? "A competitor"
        : (j?.builderId && (game.builders ?? []).find((b) => b.id === j.builderId)?.name) || "A local developer";
      const floors = d?.floors ?? j?.floors ?? 0;
      const legs = Object.values(p.sfByUse).filter((v) => (v ?? 0) > 0).length;
      rows.push({
        bbl: p.bbl,
        who,
        sf: csf,
        floors,
        deliverM: p.deliverM,
        stalled: p.status === "stalled" || !!j?.orphaned,
        mixed: legs > 1,
      });
    }
    return rows.sort((a, b) => b.sf - a.sf);
  })();
  const pipeLive = pipeJobs.filter((r) => !r.stalled), pipeStopped = pipeJobs.length - pipeLive.length;
  const pipeJobsSf = pipeLive.reduce((a, r) => a + r.sf, 0);

  // HOW MUCH OF THE RECORD THIS PAGE IS LOOKING AT.
  //
  // Twenty years was the only window there was, and twenty years is one and a
  // half cycles — long enough to see the last glut and too short to see
  // whether it was the biggest one. The owner asked for the whole run on the
  // vacancy chart.
  //
  // The switch drives EVERY chart on the page that reads `tail`, not just
  // vacancy, and that is deliberate: rent/cap, absorbed/delivered, the
  // concession gap and the six city series are all fed by this one array and
  // all sit inside one scroll. Moving one of them to a fifty-year axis while
  // its neighbour stays on a twenty-year one invites reading a level off one
  // chart and a date off the other, which is the specific mistake the page
  // exists to prevent. `flowYears` is untouched — it is explicitly the last
  // eight years of annual bars and slices `hist` itself.
  //
  // "All" really is all: recordHistory stamps one point a month and trims at
  // 1260 (105 years), so nothing a run of this game can produce hits the cap.
  const SPAN_M = 240;
  const [span, setSpan] = useState<"20y" | "all">("20y");
  const tail = span === "all" ? hist : hist.slice(-SPAN_M);
  // Every x-axis on the page was computed as `game.month - <some length>`,
  // which was right only while the window was exactly 240 long. The first
  // point carries its own month; use it, and the labels follow the switch.
  const spanYrs = Math.max(1, Math.round(((tail[tail.length - 1]?.q ?? game.month) - (tail[0]?.q ?? game.month)) / 12));
  // THE WINDOW SWITCH, and it only exists when it can do something.
  // Below month 240 the whole record IS the last twenty years, and a
  // control that redraws the identical chart is worse than no control —
  // it teaches the player that the button does nothing. It is drawn twice,
  // over the money charts at the top and over the market charts below, and
  // both copies drive the one `span`: the reader should not have to scroll
  // past the space market to find the control for the chart they are on.
  const spanSwitch = (lead: string) => hist.length > SPAN_M && (
    <div className="btn-row" style={{ marginTop: 10, alignItems: "baseline" }}>
      <span className="hint" style={{ marginRight: 4 }}>{lead}</span>
      <button className={"btn" + (span === "20y" ? " btn-on" : "")} onClick={() => setSpan("20y")}
        title="Show the last 20 years">
        20 years
      </button>
      <button className={"btn" + (span === "all" ? " btn-on" : "")} onClick={() => setSpan("all")}
        title="Show everything since the start">
        All {Math.round((hist.length - 1) / 12)} years
      </button>
    </div>
  );

  // square feet at whatever magnitude the data actually is — a 40,000 sf
  // pipeline printed as "0.0M" four times is not a chart, it is a blank
  const sfFmt = (v: number) => {
    const a = Math.abs(v);
    return a >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : a >= 1e4 ? `${Math.round(v / 1e3)}k` : a >= 1 ? `${Math.round(v / 100) / 10}k` : "0";
  };

  return (
    <div>
      {/* The headline strip — cycle, base rate, credit, costs, land — moved to
          City → Pulse, which is the one-screen read. This page is the depth
          behind it: pick a market, read it. */}
      <ViewSwitch<Stance>
        label="Markets"
        on={sel}
        set={setSel}
        views={[
          { id: "today", label: "Today", title: "Every market side by side: rents, prices, land and building cost" },
          ...CLASSES.map((k) => ({ id: k as Stance, label: SECTOR_LABEL[k] })),
          { id: "land", label: "Land", title: "Land prices and land sales" },
          { id: "money", label: "Money", title: "Interest rates, lenders and what buyers pay" },
          { id: "town", label: "Town", title: "Jobs, pay, population and City Hall" },
        ]}
      />
      {sel === "today" && (
        <MarketsToday
          openClass={(k) => setSel(k)}
          openBanks={() => setSel("money")}
          openRates={() => setSel("money")}
          openCity={() => setSel("town")}
        />
      )}
      {sel === "money" && <>
        {spanSwitch("Charts show")}
        <MarketsMoney all={span === "all"} openCapital={() => useStore.getState().setPage("debt")} />
        <details className="mq-fold">
          <summary>Lenders' books, how keen they are to lend, and building cost</summary>
          <MacroCharts hist={tail} cost0={hist.find((p) => p.costIdx !== undefined)?.costIdx || 1} />
          <TheBanks />
        </details>
      </>}
      {sel === "town" && <>
        {spanSwitch("Charts show")}
        <TownView tail={tail} spanYrs={spanYrs} />
        <details className="mq-fold">
          <summary title="Each industry has its own good and bad years, whatever the property market does. A building let to an industry that is cutting jobs empties sooner than the one next door.">Industries and their jobs</summary>
          <Employers />
        </details>
        <details className="mq-fold">
          <summary>Districts and civic works</summary>
          <Districts />
          <TownWorks />
        </details>
        <details className="mq-fold">
          <summary>Central bank and City Hall</summary>
          <CentralBankBox />
          <CityHallBox record={false} />
          <CityHallRecord />
        </details>
      </>}
      {isClass && spanSwitch("Charts show")}

      {sel === "land" && <MarketsLand />}
      {isClass && <>
      <MarketTab k={focus} all={span === "all"}
        openIndustries={() => useStore.getState().setPage("industries")}
        openPortfolio={() => useStore.getState().setPage("portfolio")}
        openBanks={() => setSel("money")} />
      {focus === "multifamily" && (
        <details className="mq-fold">
          <summary>Mainland rental housing and households</summary>
          <MainlandHousing />
        </details>
      )}
      {/* The lists behind the figures: who is building what, the permits
          filed, the developers, the submarkets and the tenants. Folded so the
          page itself stays two screens (MARKETS_PLAN M4). */}
      <details className="mq-fold">
        <summary>Buildings under way, permits, developers, districts and largest tenants</summary>
      <div className="chart-grid chart-masonry" ref={masonry}>
        <div className="chart-cell">
          {/* THE CRANES BEHIND THE BARS. "400k sf is coming" is a different
              fact when one tower is most of it than when twenty infills are —
              one delivery date to watch against twenty you can ignore. These
              are the largest jobs feeding the bars, named: the city's, the
              rivals', and yours. Click one and the map takes you there. */}
          {pipeJobs.length > 0 && (
            <>
              <div className="hint" style={{ marginTop: 8 }}>
                {pipeLive.length} building{pipeLive.length === 1 ? "" : "s"} · {sfFmt(pipeJobsSf)} sf of{" "}
                {focus === "multifamily" ? "apartment" : SECTOR_LABEL[focus].toLowerCase()} space opening within 24 months{pipeStopped > 0 ? ` · work stopped at ${pipeStopped} more` : ""}
              </div>
              <div className="mini-list">
                {pipeJobs.slice(0, 5).map((j) => (
                  <button key={j.bbl} className="neighbor" onClick={() => flyTo(j.bbl, true)}>
                    <span className="neighbor-addr">{j.stalled ? "⚠ " : ""}{parcels[j.bbl]?.address ?? j.bbl}</span>
                    <span className="neighbor-meta mono">
                      {j.who} · {sfFmt(j.sf)} sf{j.mixed ? " of a mixed building" : ""} · {j.floors} floor{j.floors === 1 ? "" : "s"} ·{" "}
                      {j.stalled ? "work stopped, the builder walked away" : `opens ${monthLabel(j.deliverM)}`}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
          {/* PERMITS FILED. A scheme is decided months before the hole is dug —
              design, permits, the loan — and a permit is public record, so the
              broker's pipeline report lists it. The developers themselves only
              count what has started (that blindness is how markets overbuild);
              you get the permit list, the way a careful owner does. */}
          {(() => {
            const plans = (game.cityPlans ?? []).filter((p) => p.use === focus || (p.use === "mixed" && (focus === "retail" || focus === "multifamily")))
              .sort((a, b) => a.breakM - b.breakM);
            if (!plans.length) return null;
            return (
              <>
                <div className="hint" style={{ marginTop: 8 }} title="The start months are the builders' own plans and can move.">
                  Permits granted, work not started: {plans.length}
                </div>
                <div className="mini-list">
                  {plans.slice(0, 5).map((p) => {
                    const b = (game.builders ?? []).find((x) => x.id === p.builderId) ?? game.rivals.find((r) => r.id === p.firmId);
                    return (
                      <button key={p.bbl} className="neighbor" onClick={() => flyTo(p.bbl, true)}>
                        <span className="neighbor-addr">{parcels[p.bbl]?.address ?? p.bbl}</span>
                        <span className="neighbor-meta mono">
                          {b?.name ?? "A local developer"} · {p.floors} floor{p.floors === 1 ? "" : "s"}, {(SECTOR_LABEL[p.use as keyof typeof SECTOR_LABEL] ?? "mixed use").toLowerCase()} · starts {monthLabel(p.breakM)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            );
          })()}
          {/* THE TOWN'S DEVELOPERS. Who builds here, what they have delivered,
              how it opened — and who has folded. */}
          {game.builderFirms && (() => {
            // The town's builders are firms on the street: who owns what it built, what is under way, who went under.
            const firms = game.rivals.filter((r) => r.builderProf);
            const live = firms.filter((r) => r.failedM === undefined && r.retiredM === undefined);
            const top = [...live].sort((a, b) => b.bbls.length - a.bbls.length || b.cash - a.cash).slice(0, 6);
            const failed = firms.filter((r) => r.failedM !== undefined).sort((a, b) => (b.failedM ?? 0) - (a.failedM ?? 0)).slice(0, 3);
            if (!top.length && !failed.length) return null;
            return (
              <>
                <div className="hint" style={{ marginTop: 8 }}>
                  Developers: {live.length}{failed.length ? ` · ${firms.filter((r) => r.failedM !== undefined).length} failed` : ""}
                </div>
                <div className="mini-list">
                  {top.map((r) => {
                    const building = (game.cityJobs ?? []).filter((j) => j.firmId === r.id && !j.orphaned).length;
                    return (
                      <div key={r.id} className="neighbor">
                        <span className="neighbor-addr">{r.name}</span>
                        <span className="neighbor-meta mono">
                          {mindOf(game, r).build === "to_hold" ? "builds to keep" : "builds to sell"} · owns {r.bbls.length}{building ? ` · ${building} under way` : ""}
                        </span>
                      </div>
                    );
                  })}
                  {failed.map((r) => (
                    <div key={r.id} className="neighbor">
                      <span className="neighbor-addr neg">✕ {r.name}</span>
                      <span className="neighbor-meta mono">failed {monthLabel(r.failedM ?? 0)}</span>
                    </div>
                  ))}
                </div>
              </>
            );
          })()}
          {!game.builderFirms && (() => {
            const all = game.builders ?? [];
            const live = all.filter((b) => b.failedM === undefined && b.starts > 0)
              .sort((a, b) => b.sfDelivered - a.sfDelivered).slice(0, 6);
            const folded = all.filter((b) => b.endReason === "folded").sort((a, b) => (b.failedM ?? 0) - (a.failedM ?? 0)).slice(0, 3);
            if (!live.length && !folded.length) return null;
            return (
              <>
                <div className="hint" style={{ marginTop: 8 }}>
                  Developers: {all.filter((b) => b.failedM === undefined).length} active
                  {all.some((b) => b.endReason === "folded") ? ` · ${all.filter((b) => b.endReason === "folded").length} closed down in 20 years` : ""}
                </div>
                <div className="mini-list">
                  {live.map((b) => {
                    const building = (game.cityJobs ?? []).filter((j) => j.builderId === b.id && !j.firmId).length;
                    return (
                      <div key={b.id} className="neighbor">
                        <span className="neighbor-addr">{b.name}</span>
                        <span className="neighbor-meta mono">
                          {b.delivered} built · {sfFmt(b.sfDelivered)} sf{building ? ` · ${building} under way` : ""}
                          {b.worst !== undefined ? ` · buildings opened worth ${Math.round(b.worst * 100)}% to ${Math.round((b.best ?? b.worst) * 100)}% of cost` : ""}
                        </span>
                      </div>
                    );
                  })}
                  {folded.map((b) => (
                    <div key={b.id} className="neighbor">
                      <span className="neighbor-addr neg">✕ {b.name}</span>
                      <span className="neighbor-meta mono">closed down {monthLabel(b.failedM ?? 0)} · {b.delivered} built · {b.handedBack} handed back to lenders</span>
                    </div>
                  ))}
                </div>
              </>
            );
          })()}
        </div>
      </div>

      {/* ---- districts (MARKETS_PLAN M7): the map replaces the submarket table ---- */}
      <div className="page-section">Districts · {SECTOR_LABEL[focus]}</div>
      <DistrictMap k={focus} parcels={parcels} subs={subs} />
      {focus !== "multifamily" && <LargestTenants use={focus} label={SECTOR_LABEL[focus]} n={5} />}
      </details>
      </>}

    </div>
  );
}

/** Block-level demand drift and the civic works, under Town › Districts. */
function TownWorks() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  return (() => {
        const emergent = Object.values(game.blockE ?? {});
        if (!emergent.length) return null;
        const abs = emergent.map((d) => Math.abs(d));
        const max = Math.max(...abs);
        const spread = Math.max(...emergent) - Math.min(...emergent);
        const points = (v: number) => `${v.toFixed(0)} point${v.toFixed(0) === "1" ? "" : "s"}`;
        return (
          <>
            <div className="page-section">Neighbourhood demand</div>
            <div className="grid">
              <Row k="Blocks whose appeal has moved" v={`${emergent.length}`} />
              <Row k="Largest move" v={`${points(max)} since 2000`} strong={max >= 8} title="Demand runs from 0 to 100." />
              <Row k="Best block against the worst" v={points(spread)} />
              <Row k="Stations, parks and other works" v={(() => {
                const n = { open: 0, digging: 0, funded: 0, rumoured: 0 };
                for (const l of game.lines ?? []) n[workStage(game.month, l).word]++;
                return `${n.open} open · ${n.digging} under construction · ${n.funded} funded · ${n.rumoured} rumoured`;
              })()} />
            </div>
            {(game.lines ?? []).length > 0 && (
              <>
                {/* "one in four" mirrors SHELVE_ODDS in engine/demand.ts, which
                    is not exported — if the hearing gets kinder, so must this. */}
                <div className="mini-list" style={{ marginTop: 8 }}
                  title="A new station or park lifts demand around it. Land prices there rise in steps: at the rumour, the funding, the start of work and the opening. About one rumour in four fails at its hearing. Demand it brings to one block is taken from others.">
                  {/* EVERY WORK, WITH ITS STAGE AND ITS PRICE. "Rumoured" alone
                      was the whole readout, and the trade lives in the rest of
                      the sentence: what the work is worth to the ground under
                      it, which date moves it to the next stage, and how much of
                      the lift the market has already paid itself. */}
                  {(game.lines ?? []).map((l) => {
                    const kind = l.kind ?? "station";
                    const st = workStage(game.month, l);
                    const when = st.word === "open" ? `opened ${monthLabel(l.openM)}`
                      : st.word === "digging" ? `opens ${monthLabel(l.openM)}`
                      : st.word === "funded" ? `funded ${monthLabel(l.annM)} · opens ${monthLabel(l.openM)}`
                      : `${l.rumorM !== undefined ? `since ${monthLabel(l.rumorM)} · ` : ""}hearing ${monthLabel(l.annM)}`;
                    return (
                      <button
                        key={`${l.id}:${l.annM}`}
                        className="neighbor"
                        disabled={!l.bbl}
                        title={l.bbl ? "Show it on the map" : undefined}
                        onClick={() => { if (l.bbl) useStore.getState().focus(l.bbl, true); }}
                      >
                        <span className="neighbor-addr">{l.name} {kind}{l.bbl ? " ✈" : ""}</span>
                        <span className="neighbor-meta mono">
                          {st.word === "digging" ? "under construction" : st.word} · {when} · demand +{l.pts} points
                          {" "}· {st.priced >= 1 ? "land prices already count it" : `land prices count ${Math.round(st.priced * 100)}% of it so far`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
            
          </>
        );
  })();
}

/**
 * RESEARCH — what the market is doing, as opposed to what is for sale.
 *
 * These two things were one page and they are not one job. Deciding whether to
 * buy a specific building is a different activity from forming a view on where
 * office cap rates are going, which trades are hiring, what has actually
 * traded, and which of the other firms is levering into the top. Every real
 * shop separates them and so does this now: the tape lives on Marketplace,
 * and everything you would read BEFORE looking at the tape lives here.
 */

/**
 * THE MARKETPLACE — the tape, and only the tape.
 *
 * What is actually for sale, priced against what it earns and what it is
 * worth. Everything you would read to form a view BEFORE working this list —
 * where cap rates are, which trades are hiring, what has traded, who is
 * buying — is on Research, because reading the market and shopping it are two
 * different jobs and squeezing both onto one page made neither of them good.
 */
/**
 * EVERY BUILDING IN TOWN, AS A TABLE YOU CAN WORK.
 *
 * The street answers "who owns what", firm by firm; this answers "what exists"
 * — the whole standing stock, sortable on any column, filterable by class,
 * searchable by address. It is the screen a buyer's analyst actually keeps open: sort by
 * $/sf of value against demand and the mispriced corners fall out the bottom.
 * Occupancy and value here are the same models the engine prices with, so
 * this table cannot disagree with a deal card.
 */

