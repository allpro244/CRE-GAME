import { useMemo, useState } from "react";
import "@/ui/cleanup-city.css";
import { useMasonry } from "@/ui/useMasonry";
import type { Econ } from "@/engine/types";
import { useStore } from "@/state/store";
import { monthLabel } from "@/engine/types";
import { mindOf } from "@/engine/firmMind";
import type { BuiltClass, EconHistoryPoint } from "@/engine/types";
import { SECTOR_LABEL, islandResidents, PEOPLE_PER_HOME, chairStance } from "@/engine/market";
import { submarkets, legVacancy, legRent, legDemand, availability } from "@/engine/space";
import { LineChart } from "@/ui/Chart";
import { pctSigned } from "@/ui/format";
import { TheBanks } from "@/ui/panels/BanksDesk";
import { LandValueChart } from "@/ui/panels/MarketPage";
import { real, workStage, Row, useDeskView, ViewSwitch } from "@/ui/panels/shared";
import { Employers, Districts } from "@/ui/panels/CityStances";
import { LargestTenants } from "@/ui/panels/LargestTenants";
import { mainlandStats, payInDollars } from "@/engine/households";
import { CityHallBox, CityHallRecord } from "@/ui/panels/CityHall";
import { WhyButton } from "@/ui/WhyChain";
import { MarketsToday } from "@/ui/panels/markets/Today";
import { MarketTab } from "@/ui/panels/markets/MarketTab";
import { landWhy, wageWhy, rateWhy, taxWhy, costWhy } from "@/ui/whyLinks";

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
 * THE CITY, SIX CHARTS WIDE — the "general" card's detail view.
 *
 * The stat strips print today's numbers; these are the six city series with
 * their history attached, one per cell, because the level of a demand series
 * is nearly meaningless without the path it took to get there.
 * Wages and output are REAL — already deflated by the price level in the
 * sixth chart — so a flat real wage across a decade of inflation is a city
 * treading water, not one getting richer.
 *
 * `spanYrs` is how much of the record the page's window switch has selected.
 * The heading used to say "the last twenty years" in fixed text, which stopped
 * being true the moment that switch existed.
 */
/**
 * DEFLATE. THE ENGINE KEEPS NOMINAL SERIES AND THIS PAGE WAS PLOTTING THEM RAW.
 *
 * `wageIdx` is nominal — `market.ts` says so in capitals ("WAGES ARE NOMINAL AND
 * THEY TRACK PRICES") and builds it out of `inflExp/12 + productivity/12`.
 * `outputIdx` is `jobs x wageIdx`, so it is nominal city product. Both were
 * drawn here under titles that said "real" and notes that said "inflation is
 * already taken out", and the division was simply never done.
 *
 * That is the third kind of fake number — one quantity with two answers — and
 * it is also the whole of the complaint that the wage chart "looks like a
 * straight line up that never comes down". A NOMINAL wage index cannot come
 * down: downward nominal rigidity is modelled on purpose (market.ts, the
 * wageDebt block), and measured over six seeds x 50 years it fell in 0.00% of
 * twelve-month windows, worst -0.01%. The real wage, the same runs, fell in
 * 15.87% of them, worst -3.64% — about one year in six, against US real average
 * hourly earnings falling roughly one year in five and -2.8% in 2022 alone.
 * Trend real growth is 0.87%/yr (range 0.50-1.09 across seeds), which is the
 * 1.1% productivity centre less labour hoarding and the wage debt worked off
 * after freezes.
 *
 * So the series the player was told they were looking at existed all along.
 */

export function CityEconCharts({ tail, spanYrs }: { tail: EconHistoryPoint[]; spanYrs: number }) {
  // The wage and output indices open at the town's own dollars (`wage0` —
  // density premium x price level, 0.26 on one measured town), not at 1, so
  // "1.00 = year 2000" needs them divided by where they started (2026-10-13).
  const w0 = useStore((s) => s.game?.econ.wage0) ?? 1;
  if (tail.length < 2) return <div className="dim">None</div>;
  const x: [string, string] = [monthLabel(tail[0].q), monthLabel(tail[tail.length - 1].q)];
  const kFmt = (v: number) => `${v.toFixed(0)}k`;
  const idxFmt = (v: number) => v.toFixed(2);
  return (
    <>
      <div className="page-section">City economy · {spanYrs} yr{spanYrs === 1 ? "" : "s"}</div>
      <div className="chart-grid">
        <div className="chart-cell">
          <div className="chart-title">Region population</div>
          <LineChart height={108} series={[{ label: "population", color: "#7a5c1e", pts: tail.map((h) => (h.population ?? 0) / 1000) }]} yFmt={kFmt} xLabels={x} xAt={(i) => monthLabel(tail[i]?.q ?? 0)} />
          <div className="chart-note">Region incl. mainland · lags jobs ~1 yr</div>
        </div>
        <div className="chart-cell">
          <div className="chart-title">Jobs</div>
          <LineChart height={108} series={[{ label: "jobs", color: "#2f6f7a", pts: tail.map((h) => (h.jobs ?? 0) / 1000) }]} yFmt={kFmt} xLabels={x} xAt={(i) => monthLabel(tail[i]?.q ?? 0)} />
          <div className="chart-note">Filled positions</div>
        </div>
        <div className="chart-cell">
          <div className="chart-title">Unemployment</div>
          <LineChart height={108} series={[{ label: "unemployment", color: "#a8402e", pts: tail.map((h) => (h.unemployment ?? 0) * 100) }]} yFmt={(v) => `${v.toFixed(1)}%`} xLabels={x} xAt={(i) => monthLabel(tail[i]?.q ?? 0)} />
          <div className="chart-note">Share of labor force · lagging indicator</div>
        </div>
        <div className="chart-cell">
          <div className="chart-title">Real wage · index, 2000 = 1.00</div>
          {/* THE REAL WAGE GETS THIS AXIS TO ITSELF. Drawing the nominal index
              beside it was the obvious way to show the contrast and it does not
              work: nominal reaches 4.5x over a campaign against real's 1.35x, so
              the shared scale flattens the series that matters into a rule along
              the bottom — which is the very "straight line" complaint this chart
              exists to answer. The nominal figure is a Row instead, where a
              number does the job a squashed line cannot: see `CityFigures`
              directly below this grid. That sentence was written when the Row
              did not exist anywhere in the game — the line was dropped for a
              good reason and the number that was meant to replace it was never
              written — and it is true now. */}
          <LineChart height={108} series={[{ label: "real wage", color: "#3a7d46", pts: tail.map((h) => real((h.wageIdx ?? w0) / w0, h.cpi)) }]} yFmt={idxFmt} xLabels={x} xAt={(i) => monthLabel(tail[i]?.q ?? 0)} />
          <div className="chart-note">Inflation-adjusted · drives retail and multifamily rents</div>
        </div>
        <div className="chart-cell">
          <div className="chart-title">Real output · index, 2000 = 1.00</div>
          <LineChart height={108} series={[{ label: "real output", color: "#3d6f9e", pts: tail.map((h) => real((h.outputIdx ?? w0) / w0, h.cpi)) }]} yFmt={idxFmt} xLabels={x} xAt={(i) => monthLabel(tail[i]?.q ?? 0)} />
          <div className="chart-note">Jobs × productivity, real</div>
        </div>
        <div className="chart-cell">
          <div className="chart-title">Price level · index, 2000 = 1.00</div>
          <LineChart height={108} series={[{ label: "price level", color: "#8a5620", pts: tail.map((h) => h.cpi ?? 1) }]} yFmt={idxFmt} xLabels={x} xAt={(i) => monthLabel(tail[i]?.q ?? 0)} />
          <div className="chart-note">Cumulative inflation · deflator for real series</div>
        </div>
        {/* THE CONSTRUCTION COST INDEX (owner, Oct 2026: "needs to be in the markets page") */}
        <div className="chart-cell">
          <div className="chart-title">Construction costs · index {((tail[tail.length - 1]?.costIdx ?? 1) * 100).toFixed(0)}</div>
          <LineChart height={108} series={[
            { label: "build costs", color: "#b07f1e", pts: rebase100(tail.map((h) => h.costIdx ?? NaN)) },
            { label: "price level", color: "#8a5620", pts: rebase100(tail.map((h) => h.cpi ?? NaN)), dashed: true },
          ]} yFmt={(v) => v.toFixed(0)} xLabels={x} xAt={(i) => monthLabel(tail[i]?.q ?? 0)} />
          <div className="chart-note">100 = first month shown. Dashed: price level.</div>
        </div>
      </div>
      <CityFigures />
      <CentralBankBox />
      <CityHallBox record={false} />
    </>
  );
}

/**
 * THE CITY'S NUMBERS, WHICH A CHART CANNOT GIVE YOU.
 *
 * These eight rows used to be printed under the land chart on Research. When
 * Land moved onto the Economy page the two population/jobs charts above it came
 * with it — they are the six cells in `CityEconCharts` — and the eight ROWS were
 * deleted with the section rather than moved. Nothing asked for that, and it
 * took real information out of the game: a chart says which way and how fast,
 * and it cannot say how many people are in the town or what the price level has
 * done since the year 2000 — and those are the figures a person quotes.
 *
 * The nominal wage is the sharpest case, because the comment on the real-wage
 * chart above ASSERTS that it is "a Row on the Economy page instead, where a
 * number does the job a squashed line cannot." It was not. It was nowhere in
 * the game at all — the chart dropped the line for a good reason, and the Row
 * that was supposed to catch it never got written. That prose is now true.
 *
 * Levels, not deltas, except where a level says nothing: "jobs added this year"
 * is the one figure on this list that only exists as a change, and it is the
 * first thing anybody underwriting a market looks up.
 */
export function CityFigures() {
  const game = useStore((s) => s.game)!;
  const e = game.econ;
  const h = e.history ?? [];
  const n = h.length;
  // Twelve months back, on the same series the chart above draws — not a
  // separate estimate of the same growth rate.
  const jobsYr = n > 12 && h[n - 13].jobs ? (h[n - 1].jobs! / h[n - 13].jobs! - 1) * 100 : 0;
  // THE WAGE AGAINST ITS OWN YEAR AND AGAINST THE COUNTRY (2026-10-13).
  // Same series as the chart: the year-on-year change in what pay buys; then
  // pay against the national pay path — what employers compare when they
  // decide where to hire (`wageDemand`) — as a LEVEL, because the town opened
  // at its density premium (`wage0`) over the national reference and the
  // national path is carried in the town's own units from there; and real pay
  // against real national pay — what movers compare (`realPremEma`) — as a
  // change since the opening only, because the engine does not record the
  // town's opening cost of living against the nation (cpi and natCpi both
  // open at 1), so a level would be a guess.
  // Every wage figure below is read against the opening (`wage0`), which is in
  // the town's own dollars; the rows used to compare against 1.0 and printed
  // "-74% against the year 2000" on a town whose real pay had grown.
  const w0 = e.wage0 ?? 1;
  const realYr = n > 12 && h[n - 13].wageIdx && h[n - 13].cpi
    ? (real(h[n - 1].wageIdx, h[n - 1].cpi) / real(h[n - 13].wageIdx, h[n - 13].cpi) - 1) * 100 : 0;
  const natW = e.natWageIdx ?? e.wageIdx ?? 1;
  // The opening premium over national pay is wage0 net of the town's price
  // level (density and dearness — what a dense, dear town pays above the
  // reference); the national path then carries it forward in this town's units.
  const payVsNation = (w0 / Math.max(1e-6, e.priceLevel ?? 1) * (e.wageIdx ?? w0) / Math.max(1e-6, natW) - 1) * 100;
  const realVsNationChg = (real(e.wageIdx, e.cpi) / Math.max(1e-6, real(natW, e.natCpi)) - 1) * 100;
  // ...and as a LEVEL where the save carries the opening cost of living
  // against the nation (`col0`, struck at the opening with the CPI's own
  // weights): cost of living today = col0 x local prices / national prices,
  // and real pay against the nation = pay against the nation / that.
  const col = e.col0 !== undefined ? e.col0 * (e.cpi ?? 1) / Math.max(1e-6, e.natCpi ?? e.cpi ?? 1) : undefined;
  const realVsNation = col !== undefined ? ((1 + payVsNation / 100) / col - 1) * 100 : undefined;
  // pay in dollars, off the register: once a month, not every render
  const dollars = useMemo(() => payInDollars(game), [game.month, game.households]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="stat-cols">
      <div className="stat-col">
      <div className="page-section" style={{ marginTop: 14 }}>City today</div>
      <div className="grid">
        <Row k="Region population" v={(e.population ?? 0).toLocaleString()} strong
          title="Island and mainland" />
        {(() => { const isl = islandResidents(e); return (<>
          <Row k="Island residents" v={`${isl.residents.toLocaleString()} (${((isl.residents / Math.max(1, e.population ?? 1)) * 100).toFixed(0)}%)`}
            title={`~${isl.homes.toLocaleString()} occupied homes × ${PEOPLE_PER_HOME}`} />
          <Row k="Commuters" v={isl.commuters.toLocaleString()} title="Island jobs held by mainland residents" />
        </>); })()}
        <Row k="Jobs" v={(e.jobs ?? 0).toLocaleString()} />
        <Row k="Job growth, 12 mo" v={`${jobsYr >= 0 ? "+" : ""}${jobsYr.toFixed(1)}%`} bad={jobsYr < 0} strong />
        {/* The 8.5% flag is the one these rows carried before they were
            deleted, kept rather than re-picked: `initEcon` opens the city at
            5.2% and `tickEcon` falls back to 5.5% wherever the field is
            missing, so eight and a half is about three points of slack above
            where this town sits when nothing is wrong. */}
        <Row k="Unemployment" v={`${((e.unemployment ?? 0) * 100).toFixed(1)}%`} bad={(e.unemployment ?? 0) > 0.085} />
        {dollars && dollars.avgSalary > 0 && (<>
          <Row k="Average pay, full-time job" v={`$${Math.round(dollars.avgSalary).toLocaleString()}/yr`} strong
            title={`Cash pay of every worker in the region, a full year's job, in today's dollars · ${Math.round(dollars.earners).toLocaleString()} in work · US 2000: about $45,000 for full-time, year-round workers`} />
          <Row k="Median household income" v={`$${Math.round(dollars.medianHhIncome).toLocaleString()}/yr`}
            title="Wages, pensions and unemployment pay, the household in the middle: one-earner, two-earner and retired households alike · US 2000: $42,148 (Census)" />
          <Row k="Mean household income" v={`$${Math.round(dollars.meanHhIncome).toLocaleString()}/yr`}
            title="All households' income over the number of households · US 2000: about $57,000 (Census), about 1.35x the median" />
        </>)}
        <Row k="Real wage" v={`${((real((e.wageIdx ?? w0) / w0, e.cpi) - 1) * 100).toFixed(0)}% vs 2000`} />
        {/* THE ROW THE CHART ABOVE PROMISED. Its own note records why the line
            was dropped — nominal measured at 4.5x over a campaign against
            real's 1.35x, so a shared axis flattens the series that matters —
            and that is exactly why the figure has to be said SOMEWHERE, or the
            player has no way to see the gap between what they are paid and
            what it buys. */}
        <Row k="Nominal wage" v={`${(((e.wageIdx ?? w0) / w0 - 1) * 100).toFixed(0)}% vs 2000`} />
        <Row k="Real wage, 12 mo" v={pctSigned(realYr / 100, 1)} bad={realYr < 0}
          title="Year-on-year, inflation-adjusted" />
        <Row k="Pay vs national" v={`${payVsNation >= 0 ? "+" : ""}${payVsNation.toFixed(0)}%`}
          title="Local pay vs national average · higher pay reduces hiring" />
        {col !== undefined && (
          <Row k="Cost of living vs national" v={`${col >= 1 ? "+" : ""}${((col - 1) * 100).toFixed(0)}%`}
            title="Local CPI basket vs national" />
        )}
        {realVsNation !== undefined ? (
          <Row k="Real pay vs national" v={`${realVsNation >= 0 ? "+" : ""}${realVsNation.toFixed(0)}% (${realVsNationChg >= 0 ? "+" : ""}${realVsNationChg.toFixed(0)} pts since 2000)`}
            bad={realVsNation < 0}
            title="Pay after cost of living vs national · drives migration" />
        ) : (
          <Row k="Real pay vs national" v={`${realVsNationChg >= 0 ? "+" : ""}${realVsNationChg.toFixed(0)}% since 2000`}
            title="Change since 2000 only (older save)" />
        )}
        <Row k="Real output" v={`${((real((e.outputIdx ?? w0) / w0, e.cpi) - 1) * 100).toFixed(0)}% vs 2000`} />
        <Row k="Price level" v={`+${(((e.cpi ?? 1) - 1) * 100).toFixed(0)}% since 2000`} />
      </div>
      </div>
      <MainlandFigures />
      </div>
    </>
  );
}

/**
 * ACROSS THE WATER: the mainland's rental market, where most of the town's
 * workers live (households.ts `tickMainland`). Its homes and how full they
 * are, the going rent, what its builders have under way and the sum they
 * build on, and who lives where. Everything is read off the register
 * (`mainlandStats`), so the page shows the builders' own numbers.
 */
function MainlandFigures() {
  const game = useStore((s) => s.game)!;
  // a pass over the register: once a month, not every render
  const m = useMemo(() => mainlandStats(game), [game.month, game.households]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!m) return null;
  const n = (x: number) => Math.round(x).toLocaleString();
  const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
  const rentYr = m.rentYearAgo > 0 ? m.rent / m.rentYearAgo - 1 : 0;
  const share = (x: number) => (m.households > 0 ? ` (${pct(x / m.households, 0)})` : "");
  const burdenLine = (avg: number, med: number, over: number) => Number.isFinite(avg) ? `${pct(avg, 0)} avg · ${pct(med, 0)} median · ${pct(over, 0)} >30%` : "—";
  return (
    <>
      <div className="stat-col">
      <div className="page-section" style={{ marginTop: 14 }}>The mainland</div>
      <div className="grid">
        <Row k="Rental homes" v={n(m.homes)} strong
          title={`${n(m.homesStd)} standard · ${n(m.homesOlder)} older (filtered down) · households' worth`} />
        <Row k="Occupied" v={`${n(m.occupied)} · ${pct(m.vacancy)} empty`} warn={m.vacancy < 0.03}
          title={`Includes ${n(m.idle)} turning over between tenants`} />
        <Row k="Going rent" v={`$${n(m.rent)}/mo`} strong
          title={`Opening $${n(m.rentOpen)}/mo`} />
        <Row k="Older homes' rent" v={m.rentTiers.map((x) => `$${n(x)}`).join(" · ")}
          title={`Newest to oldest vintage: ${m.homesTiers.map((h) => n(h)).join(" · ")} homes`} />
        <Row k="Rent, 12 mo" v={pctSigned(rentYr, 1)} bad={rentYr > 0.06} />
        <Row k="Under construction" v={`${n(m.building)} homes · ${n(m.due12)} due within 12 mo`} />
        {m.pencil !== undefined && (
          <Row k="Builders' pencil" v={`${m.pencil.toFixed(2)}×${m.pencil0 !== undefined ? ` · opened ${m.pencil0.toFixed(2)}×` : ""}`}
            bad={m.pencil0 !== undefined && m.pencil < m.pencil0}
            title={`A new home is worth $${n(m.homeValue ?? 0)} (rent less running costs at the flats' cap rate), less land's share, against $${n(m.homeCost ?? 0)} to build · builders add homes as this rises over where it stood when the region opened, and fewer as it falls under`} />
        )}
      </div>
      </div>
      <div className="stat-col">
      <div className="page-section" style={{ marginTop: 14 }}>Where the region's households live</div>
      <div className="grid">
        <Row k="Own their home" v={n(m.owners) + share(m.owners)} />
        <Row k="Rent on the mainland" v={n(m.mainlandRenters) + share(m.mainlandRenters)} />
        <Row k="Rent on the island" v={n(m.islandRenters) + share(m.islandRenters)} />
        <Row k="Doubled up" v={n(m.doubledUp) + share(m.doubledUp)} warn={m.doubledUp / Math.max(1, m.households) > 0.08}
          title={`Living with family or friends, no home of their own · ${n(m.doubledReady)} have work and a deposit and are looking`} />
        <Row k="Rent, share of pay · mainland" v={burdenLine(m.avgBurden, m.medianBurden, m.overBurden)} warn={m.avgBurden > 0.3}
          title="Rent over household income (wages, pensions, unemployment pay), mainland renters: the average (all rent over all income), the median household, and the share paying over 30% (HUD's cost-burdened line) · US renters: median ~25% in 2000, ~31% today; ~38% over 30% in 2000, ~50% today" />
        <Row k="Rent, share of pay · island" v={burdenLine(m.islandAvgBurden, m.islandBurden, m.islandOverBurden)} warn={m.islandAvgBurden > 0.3}
          title="Rent over household income, island renters: the average, the median household, and the share paying over 30% · US renters: median ~25% in 2000, ~31% today" />
        <Row k="This month" v={`+${n(m.flow.arrived)} arrived · −${n(m.flow.left)} left · ${n(m.flow.formed)} formed · ${n(m.flow.bought)} bought`}
          title={`Evictions ${n(m.flow.evictions)} · foreclosures ${n(m.flow.foreclosures)}`} />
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
  const game = useStore((s) => s.game)!;
  const n = game.econ.nat;
  if (!n) return null;
  const pct = (x: number | undefined, d = 1) => `${((x ?? 0) * 100).toFixed(d)}%`;
  const chair = n.chair;
  const stance = chair ? chairStance(chair.resolve) : "centrist";
  const yr = (m: number) => 2000 + Math.floor(m / 12);
  const cred = n.credibility ?? 0.8;
  const credLabel = cred > 0.8 ? "believed" : cred > 0.5 ? "doubted" : "lost";
  return (
    <details className="page-section" style={{ marginTop: 14 }}>
      <summary style={{ cursor: "pointer" }}>
        Central bank · {chair?.name ?? "chair"} ({stance}) · policy {(n.policy ?? 0).toFixed(2)}% · inflation {pct(n.infl)}
      </summary>
      <div className="grid">
        <Row k="Chair" v={`${chair?.name ?? "—"}${chair?.sinceM !== undefined ? `, since ${yr(chair.sinceM)}` : ""}`} strong
          title="Terms 4-12 years" />
        <Row k="Stance" v={stance === "hawk" ? "Hawk · inflation first" : stance === "dove" ? "Dove · growth first" : "Centrist"} />
        {chair && <Row k="Term ends" v={`${yr(chair.untilM)}`} />}
        <Row k="Policy rate" v={`${(n.policy ?? 0).toFixed(2)}%`} strong />
        <Row k="Rule rate" v={`${(n.ruleRate ?? n.policy ?? 0).toFixed(2)}%`}
          title="Target from reaction function · reached in steps" />
        <Row k="Inflation target" v={pct(n.inflTarget ?? 0.02)} />
        <Row k="Inflation, national" v={pct(n.infl)} bad={(n.infl ?? 0) > 0.04} />
        <Row k="Inflation expectations" v={pct(n.inflExp)} />
        <Row k="Credibility" v={`${Math.round(cred * 100)} · ${credLabel}`} bad={cred <= 0.5}
          title="Low credibility: expectations follow past inflation" />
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
 * drawn on the strip's own scale (x100, or % for the window), so the number in
 * the tile is the last point on the line. creditIdx, employIdx and costIdx are
 * optional on old saves, so each series starts at its first recorded month
 * instead of drawing a fake level before it existed.
 */
function MacroCharts({ hist }: { hist: EconHistoryPoint[] }) {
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
          <div className="dim">None</div>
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
      {cell("Credit window", "#5a4f8a", (p) => p.creditIdx,
        "Lender appetite · below 70%: fewer quotes, lower proceeds, wider spreads",
        (v) => `${v.toFixed(0)}%`, [{ at: 70, label: "tight" }])}
      {cell("Employment", "#2f6f7a", (p) => p.employIdx,
        "Labor demand, start = 100 · drives leasing with a lag")}
      {cell("Build costs", "#8a5620", (p) => p.costIdx,
        "Construction and operating cost index")}
      {cell("Land index", "#7a5c1e", (p) => p.landIdx,
        "Land value index")}
    </div>
  );
}

export function EconomyPage() {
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

    const subs = submarkets(game, parcels, bbls);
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
  const pipeJobsSf = pipeJobs.reduce((a, r) => a + r.sf, 0);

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
        title="Last 20 years">
        20 yrs
      </button>
      <button className={"btn" + (span === "all" ? " btn-on" : "")} onClick={() => setSpan("all")}
        title="Full history">
        all {Math.round((hist.length - 1) / 12)} yrs
      </button>
    </div>
  );

  // square feet at whatever magnitude the data actually is — a 40,000 sf
  // pipeline printed as "0.0M" four times is not a chart, it is a blank
  const sfFmt = (v: number) => {
    const a = Math.abs(v);
    return a >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : a >= 1e4 ? `${Math.round(v / 1e3)}k` : a >= 1 ? `${Math.round(v / 100) / 10}k` : "0";
  };

  const rateChart = (
    <>
      {/* THE RATE, WITH ITS HISTORY. Asked for twice. The series was already
          being written — every EconHistoryPoint carries indexRate, and
          recordHistory has been stamping one a month since month zero — and
          nothing had ever drawn it. A single number tells you what money costs
          today; the line tells you whether you are early or late, which is the
          whole fix-or-float decision and most of the refinancing one.
          The long-run rate is drawn alongside because the gap between them is
          the thing to read: the cycle moves the index a point or two, the era
          decides whether it is orbiting 3% or 13%. */}
      {hist.length > 8 && (
        <div className="page-section" style={{ marginTop: 12 }}>
          <div className="page-section-head" title="Solid: base rate (loans price off it) · dashed: long-run rate">Rates</div>
          {spanSwitch("Range")}
          <LineChart
            height={132}
            series={[
              { label: "Base rate %", color: "#8a4b2a", pts: tail.map((p) => p.indexRate) },
              ...(tail.some((p) => p.rateRegime !== undefined)
                ? [{ label: "Long-run rate %", color: "#8b8370", dashed: true,
                     pts: tail.map((p) => p.rateRegime ?? p.indexRate) }]
                : []),
            ]}
            yFmt={(v) => v.toFixed(1) + "%"}
            xLabels={[monthLabel(tail[0].q), monthLabel(tail[tail.length - 1].q)]}
            xAt={(i) => monthLabel(tail[i]?.q ?? 0)}
          />
          <MacroCharts hist={tail} />
        </div>
      )}

    </>
  );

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
          { id: "today", label: "Today", title: "All markets: rents, land, build cost, spread" },
          ...CLASSES.map((k) => ({ id: k as Stance, label: SECTOR_LABEL[k] })),
          { id: "land", label: "Land", title: "Land prices and land sales" },
          { id: "money", label: "Money", title: "Base rate, lenders, cap rates" },
          { id: "town", label: "Town", title: "Employment, pay, population, City Hall" },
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
      {sel === "money" && (hist.length > 8 ? rateChart : null)}
      {sel === "money" && <TheBanks />}
      {sel === "town" && <>
        {spanSwitch("Range")}
        {/* WHAT MOVED THE CITY'S PRICES, each with its chain (whyReads.ts). */}
        <div className="grid" style={{ marginTop: 6 }}>
          <Row k="Base rate" v={`${e.indexRate.toFixed(2)}%`} why={<WhyButton id={rateWhy(game)} />} />
          <Row k="Pay in town" v={`index ${(e.wageIdx ?? 1).toFixed(2)} · ${((e.unemployment ?? 0) * 100).toFixed(1)}% jobless`} why={<WhyButton id={wageWhy(game)} />} />
          <Row k="Construction cost" v={`index ${(e.costIdx ?? 1).toFixed(2)}`} why={<WhyButton id={costWhy(game)} />} />
          {e.gov && <Row k="City taxes" v={`property ${(e.gov.policy.propRate * 100).toFixed(2)}% · payroll ${(e.gov.policy.wageRate * 100).toFixed(2)}%`} why={<WhyButton id={taxWhy(game)} />} />}
        </div>
        <CityEconCharts tail={tail} spanYrs={spanYrs} />
        <div className="hint" style={{ marginTop: 8 }}>
          <a className="lnk" onClick={() => useStore.getState().setPage("industries")}>Industries →</a>
        </div>
        <details className="mq-fold">
          <summary>Employers</summary>
          <Employers />
        </details>
        <details className="mq-fold">
          <summary>Districts and civic works</summary>
          <Districts />
          <TownWorks />
        </details>
        <details className="mq-fold">
          <summary>City Hall record and model</summary>
          <CityHallRecord />
          <div className="page-section">Model</div>
          <div className="hint">
            Employment → space demand (lagged) · offices, shops and sheds: rents are the leases signed, landlords price their own space · starts follow rent vs build cost · your deliveries count as supply
          </div>
        </details>
      </>}
      {isClass && spanSwitch("Range")}

      {sel === "land" && (
        <div className="grid" style={{ marginTop: 6 }}>
          <Row k="Land index" v={(e.landIdx * 100).toFixed(0)} why={<WhyButton id={landWhy(game)} />} />
        </div>
      )}
      {sel === "land" && <LandValueChart />}
      {isClass && <>
      <MarketTab k={focus} all={span === "all"}
        openIndustries={() => useStore.getState().setPage("industries")}
        openPortfolio={() => useStore.getState().setPage("portfolio")}
        openBanks={() => setSel("money")} />
      {/* The lists behind the figures: who is building what, the permits
          filed, the developers, the submarkets and the tenants. Folded so the
          page itself stays two screens (MARKETS_PLAN M4). */}
      <details className="mq-fold">
        <summary>Construction pipeline, permits, developers, submarkets, largest tenants</summary>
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
                {pipeJobs.length} building{pipeJobs.length === 1 ? "" : "s"} · {sfFmt(pipeJobsSf)} sf of{" "}
                {SECTOR_LABEL[focus].toLowerCase()} due within 24 months
              </div>
              <div className="mini-list">
                {pipeJobs.slice(0, 5).map((j) => (
                  <button key={j.bbl} className="neighbor" onClick={() => flyTo(j.bbl, true)}>
                    <span className="neighbor-addr">{j.stalled ? "⚠ " : ""}{parcels[j.bbl]?.address ?? j.bbl}</span>
                    <span className="neighbor-meta mono">
                      {j.who} · {sfFmt(j.sf)} sf{j.mixed ? " of a mixed job" : ""} · {j.floors} fl ·{" "}
                      {j.stalled ? "stalled · sponsor failed" : `due ${monthLabel(j.deliverM)}`}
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
                <div className="hint" style={{ marginTop: 8 }}>
                  Permitted, not started: {plans.length}
                </div>
                <div className="mini-list">
                  {plans.slice(0, 5).map((p) => {
                    const b = (game.builders ?? []).find((x) => x.id === p.builderId) ?? game.rivals.find((r) => r.id === p.firmId);
                    return (
                      <button key={p.bbl} className="neighbor" onClick={() => flyTo(p.bbl, true)}>
                        <span className="neighbor-addr">{parcels[p.bbl]?.address ?? p.bbl}</span>
                        <span className="neighbor-meta mono">
                          {b?.name ?? "A local developer"} · {p.floors} fl {p.use} · start ~{monthLabel(p.breakM)}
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
                          {mindOf(game, r).build === "to_hold" ? "build-to-hold" : "merchant builder"} · owns {r.bbls.length}{building ? ` · ${building} under way` : ""}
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
                  {all.some((b) => b.endReason === "folded") ? ` · ${all.filter((b) => b.endReason === "folded").length} folded (20 yrs)` : ""}
                </div>
                <div className="mini-list">
                  {live.map((b) => {
                    const building = (game.cityJobs ?? []).filter((j) => j.builderId === b.id && !j.firmId).length;
                    return (
                      <div key={b.id} className="neighbor">
                        <span className="neighbor-addr">{b.name}</span>
                        <span className="neighbor-meta mono">
                          {b.delivered} built · {sfFmt(b.sfDelivered)} sf{building ? ` · ${building} under way` : ""}
                          {b.worst !== undefined ? ` · openings ${Math.round(b.worst * 100)}–${Math.round((b.best ?? b.worst) * 100)}% of cost` : ""}
                        </span>
                      </div>
                    );
                  })}
                  {folded.map((b) => (
                    <div key={b.id} className="neighbor">
                      <span className="neighbor-addr neg">✕ {b.name}</span>
                      <span className="neighbor-meta mono">folded {monthLabel(b.failedM ?? 0)} · {b.delivered} built · {b.handedBack} handed back</span>
                    </div>
                  ))}
                </div>
              </>
            );
          })()}
        </div>
      </div>

      {/* ---- submarkets ---- */}
      <div className="page-section">Submarkets · {SECTOR_LABEL[focus]}</div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Neighbourhood</th><th className="num">Inventory</th><th className="num">Vacancy</th>
            <th className="num">vs city</th><th className="num">Avg rent</th><th className="num">Demand</th>
            <th className="num">Vacant lots</th><th>Read</th>
          </tr>
        </thead>
        <tbody>
          {subs.map((m) => {
            const leg = m.legs[focus];
            if (leg.sf < 20000) return null;
            const v = legVacancy(leg);
            const d = v - availability(e, focus);
            return (
              <tr key={m.district} style={{ cursor: "default" }}>
                <td>{m.name}</td>
                <td className="num">{(leg.sf / 1e6).toFixed(2)}M sf</td>
                <td className={"num" + (d > 0.03 ? " neg" : "")}>{(v * 100).toFixed(1)}%</td>
                <td className="num dim">{d >= 0 ? "+" : ""}{(d * 100).toFixed(1)} pts</td>
                <td className="num">${legRent(leg).toFixed(2)}</td>
                <td className="num">{legDemand(leg).toFixed(0)}</td>
                <td className="num">{m.vacantLots}</td>
                <td className="dim">
                  {d < -0.02 ? "tighter than town"
                    : d > 0.04 ? "softer than town"
                    : "with the town"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {focus !== "multifamily" && <LargestTenants use={focus} label={SECTOR_LABEL[focus]} n={5} />}
      </details>
      </>}

    </div>
  );
}

/** Block-level demand drift and the civic works, under Town › Districts. */
function TownWorks() {
  const game = useStore((s) => s.game)!;
  return (() => {
        const emergent = Object.values(game.blockE ?? {});
        if (!emergent.length) return null;
        const abs = emergent.map((d) => Math.abs(d));
        const max = Math.max(...abs);
        const spread = Math.max(...emergent) - Math.min(...emergent);
        return (
          <>
            <div className="page-section">Neighbourhood demand</div>
            <div className="grid">
              <Row k="Blocks shifting" v={`${emergent.length}`} />
              <Row k="Largest move" v={`±${max.toFixed(0)} pts since 2000`} strong={max >= 8} />
              <Row k="Spread" v={`${spread.toFixed(0)} pts`} />
              <Row k="Civic works" v={(() => {
                const n = { open: 0, digging: 0, funded: 0, rumoured: 0 };
                for (const l of game.lines ?? []) n[workStage(game.month, l).word]++;
                return `${n.open} open · ${n.digging} digging · ${n.funded} funded · ${n.rumoured} rumoured`;
              })()} />
            </div>
            {(game.lines ?? []).length > 0 && (
              <>
                {/* "one in four" mirrors SHELVE_ODDS in engine/demand.ts, which
                    is not exported — if the hearing gets kinder, so must this. */}
                <div className="mini-list" style={{ marginTop: 8 }}
                  title="Land prices in a work at rumour, funding, construction and opening · pts = full demand lift · ~1 in 4 rumours fail at hearing · demand is zero-sum across blocks">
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
                        title={l.bbl ? "Show on map" : undefined}
                        onClick={() => { if (l.bbl) useStore.getState().focus(l.bbl, true); }}
                      >
                        <span className="neighbor-addr">{l.name} {kind}{l.bbl ? " ✈" : ""}</span>
                        <span className="neighbor-meta mono">
                          {st.word} · {when} · {l.pts} pts
                          {" "}· {st.priced >= 1 ? "fully priced" : `${Math.round(st.priced * 100)}% priced in`}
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

/** A series at 100 on its first finite point, so two indices read against each other. */
function rebase100(v: number[]): number[] {
  const b0 = v.find((x) => Number.isFinite(x) && x > 0) ?? 1;
  return v.map((x) => (x / b0) * 100);
}
