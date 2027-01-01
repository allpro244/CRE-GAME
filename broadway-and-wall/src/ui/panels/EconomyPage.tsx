import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import type { Econ } from "@/shared/engineTypes";
import { useStore } from "@/state/store";
import { liveDemand } from "@/shared/liveDemand";
import { monthLabel } from "@/shared/types";
import { mindOf } from "@/iface/gen/firmMind";
import { blockReport } from "@/iface/gen/demand";
import type { BuiltClass, EconHistoryPoint } from "@/shared/engineTypes";
import { chairStance } from "@/iface/gen/market";
import { SECTOR_LABEL } from "@/shared/market";
import { submarkets } from "@/iface/gen/space";
import { LineChart } from "@/ui/Chart";
import { pctSigned, sf } from "@/ui/format";
import { devUseLabel, real, workStage, useDeskView, ViewSwitch } from "@/ui/panels/shared";
import { Employers } from "@/ui/panels/CityStances";
import { LargestTenants } from "@/ui/panels/LargestTenants";
import { mainlandStats, payInDollars } from "@/iface/gen/households";
import { CityHallBox, CityHallRecord } from "@/ui/panels/CityHall";
import { WhyButton } from "@/ui/WhyChain";
import { whyGet } from "@/iface/gen/why";
import { MarketsToday } from "@/ui/panels/markets/Today";
import { MarketTab } from "@/ui/panels/markets/MarketTab";
import { MarketsMoney } from "@/ui/panels/markets/Money";
import { MarketsConstruction } from "@/ui/panels/markets/Construction";
import { DistrictMap } from "@/ui/panels/markets/DistrictMap";
import { MarketsLand } from "@/ui/panels/markets/Land";
import { derive } from "@/ui/derive";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import Fold from "@/ui/Fold";
import { INDUSTRIES } from "@/shared/industries";
import { economyByIndustry } from "@/iface/gen/economy";
import { Bars, ChartBox } from "@/ui/panels/markets/MarketBars";
import { WholeReads } from "@/ui/WholeReads";
import { wageWhy, taxWhy, townWhy } from "@/ui/whyLinks";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";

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
export function TownView({ tail, spanYrs, linked = 0, children }: { tail: EconHistoryPoint[]; spanYrs: number; linked?: number; children?: ReactNode }) {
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
  const byType = new Map<string, number>(), moved = new Map<string, number>();
  // the change is against the engine's own past year for each industry (economy.rs ema), as an industry's Drivers say it
  (economyByIndustry(game) ?? []).forEach((r, i) => {
    const t = INDUSTRIES[r.id].type, was = game.economy?.ema?.emp?.[i], now = game.economy?.emp?.[i];
    byType.set(t, (byType.get(t) ?? 0) + r.heads);
    if (was !== undefined && now !== undefined) moved.set(t, (moved.get(t) ?? 0) + now - was);
  });
  const types = [...byType].map(([name, n]) => ({ name, n: Math.round(n), d: Math.round(moved.get(name) ?? 0) })).filter((x) => x.n > 0).sort((a, b) => Math.abs(b.d) - Math.abs(a.d) || b.n - a.n);
  const jobChange = (d: number) => (d ? `${d > 0 ? "+" : "−"}${Math.abs(d).toLocaleString()}` : "0");
  // THE DRIVERS COUNT EVERY JOB FIRMS WANT, and were written before the month's own jobless rate: the first line ties them to this page's figures
  const unempWas = n > 1 ? h[n - 2].unemployment : undefined, why = townWhy(game), wanted = why === undefined ? undefined : whyGet(game, why)?.n?.jobs;
  const x: [string, string] = tail.length ? [monthLabel(tail[0].q), monthLabel(tail[tail.length - 1].q)] : ["", ""];
  const at = (i: number) => monthLabel(tail[i]?.q ?? 0);
  const kFmt = (v: number) => `${+v.toFixed(2)}k`;
  // one more decimal where a tick falls between two printed figures: a young town's index moves by thousandths
  const fine = (v: number, d: number) => { const s = v.toFixed(d); return Math.abs(Number(s) - v) < 1e-6 ? s : v.toFixed(d + 1); };
  const idxFmt = (v: number) => fine(v, 2);
  return (
    <div className="mn">
      <KeyFigures items={[
        { label: "Jobs", value: (e.jobs ?? 0).toLocaleString(), note: <>{jobsYr !== null && `${pctSigned(jobsYr, 1)} in 1 yr `}<WhyButton id={why} lead={`${(e.jobs ?? 0).toLocaleString()} jobs filled${wanted ? `, of ${Math.round(wanted).toLocaleString()} firms want` : ""}`} /></> },
        { label: "Unemployment", value: `${(unemp * 100).toFixed(1)}%`, tone: unemp > 0.085 && "bad", note: <>{ago?.unemployment !== undefined && `${unemp >= ago.unemployment ? "+" : "−"}${Math.abs((unemp - ago.unemployment) * 100).toFixed(1)} pts in 1 yr `}<WhyButton id={why} lead={`Unemployment ${(unemp * 100).toFixed(1)}%${unempWas !== undefined ? `, ${(unempWas * 100).toFixed(1)}% a month ago` : ""}`} /></> },
        { label: "Population, with mainland", value: (e.population ?? 0).toLocaleString(), note: popYr !== null && `${pctSigned(popYr, 1)} in 1 yr` },
        { label: "Average pay a year", value: dollars && dollars.avgSalary > 0 ? `$${Math.round(dollars.avgSalary).toLocaleString()}` : "None",
          note: <>{realYr !== null && `${pctSigned(realYr, 1)} after inflation `}<WhyButton id={wageWhy(game)} /></> },
      ]} />

      {(types.length > 0 || tail.length >= 3) && <div className="mc-grid" style={{ "--mc": "var(--accent)" } as CSSProperties}>
        {tail.length >= 3 && <>
        <ChartBox title={<>Jobs, {spanYrs} yr</>}><LineChart height={136} series={[{ label: "jobs", color: "var(--accent)", pts: tail.map((p) => (p.jobs ?? 0) / 1000) }]} yFmt={kFmt} xLabels={x} xAt={at} /></ChartBox>
        <ChartBox title={<>Unemployment</>}><LineChart height={136} series={[{ label: "unemployment", color: "var(--accent)", pts: tail.map((p) => (p.unemployment ?? 0) * 100) }]} yFmt={(v) => `${fine(v, 1)}%`} xLabels={x} xAt={at} /></ChartBox>
        <ChartBox title={<>Real pay, 2000 = 1.00</>}><LineChart height={136} series={[{ label: "real pay", color: "var(--accent)", pts: tail.map((p) => real((p.wageIdx ?? w0) / w0, p.cpi)) }]} yFmt={idxFmt} xLabels={x} xAt={at} /></ChartBox>
        </>}
        {types.length > 0 && <ChartBox title="Jobs by industry, change in 1 yr">
          <Bars many wide="lender" rows={types.slice(0, 7).map(({ name, n, d }) => ({ label: name, text: jobChange(d), tip: `${name}: ${n.toLocaleString()} jobs, ${jobChange(d)} against its past year`, parts: [{ label: name, v: Math.abs(d), text: jobChange(d), fill: d < 0 ? "hatch" as const : "solid" as const }] }))} />
          <button type="button" className="tb-link tb-more" onClick={() => useStore.getState().setPage("industries")}>All industries</button>
        </ChartBox>}
        {tail.length >= 3 && <>
        <ChartBox title={<>Prices, 2000 = 1.00</>}><LineChart height={136} series={[{ label: "prices", color: "var(--accent)", pts: tail.map((p) => p.cpi ?? 1) }]} yFmt={idxFmt} xLabels={x} xAt={at} /></ChartBox>
        <ChartBox title={<>Region population</>}><LineChart height={136} series={[{ label: "population", color: "var(--accent)", pts: tail.map((p) => (p.population ?? 0) / 1000) }]} yFmt={kFmt} xLabels={x} xAt={at} /></ChartBox>
        </>}
      </div>}

      <Fold key={linked} force={linked > 0} id="markets:town-all" title="All figures">
      <table className="tb">
        <thead><tr><th>Costs</th><th className="n">Now</th><th className="n">Change, 1 yr</th></tr></thead>
        <tbody>
          {col !== undefined && <Stat k={<span title="The US is priced at this game's price level too. City, Markets, Today has the level">Cost of living vs US, same price level</span>} v={`${col >= 1 ? "+" : "−"}${Math.abs((col - 1) * 100).toFixed(0)}%`} />}
          {e.gov && <Stat k={<>Real estate tax rate, change in assessed values <WhyButton id={taxWhy(game)} /></>} v={`${(e.gov.policy.propRate * 100).toFixed(2)}%`} ch={rollYr} plain />}
        </tbody>
      </table>
        {tail.length >= 3 && <div className="mc-grid mc-more">
        <ChartBox title={<>Real output, 2000 = 1.00</>}><LineChart height={136} series={[{ label: "real output", color: "var(--accent)", pts: tail.map((p) => real((p.outputIdx ?? w0) / w0, p.cpi)) }]} yFmt={idxFmt} xLabels={x} xAt={at} /></ChartBox>
        </div>}
        {children}
      </Fold>
    </div>
  );
}

function Stat({ k, v, ch, bad, plain }: { k: React.ReactNode; v: string; ch?: number | null; bad?: boolean; plain?: boolean }) {
  return (
    <tr>
      <td>{k}</td>
      <td className={"n" + (bad ? " neg" : "")}>{v}</td>
      <td className={"n" + (!plain && ch !== null && ch !== undefined && ch < 0 ? " neg" : "")}>{ch !== null && ch !== undefined ? pctSigned(ch, 1) : ""}</td>
    </tr>
  );
}

/** The mainland's homes to let and for sale, and where the region's households live: apartment demand, on the Apartments tab. */
export function MainlandHousing() {
  return <div className="stat-cols"><MainlandFigures /></div>;
}

/**
 * ACROSS THE WATER, where most of the town's workers live (households.rs
 * `tick_mainland`): the homes to let, how full they are and the going rent;
 * the homes for sale, what its builders have under way, what a home sells for
 * and costs to build; and who lives where. Everything is read off the register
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
  const share = (x: number) => (m.households > 0 ? pct(x / m.households, 0) : "");
  const burden = (k: string, avg: number, med: number, over: number) => (
    <tr><td>{k}</td>{Number.isFinite(avg)
      ? <><td className={"n" + (avg > 0.3 ? " warn" : "")}>{pct(avg, 0)}</td><td className="n">{pct(med, 0)}</td><td className="n">{pct(over, 0)}</td></>
      : <td className="n" colSpan={3}>None</td>}</tr>
  );
  const row = (k: string, v: string, tone?: string) => <tr><td>{k}</td><td className={"n" + (tone ? ` ${tone}` : "")}>{v}</td></tr>;
  return (
    <>
      <div className="stat-col tb-group">
        <table className="tb">
          <thead><tr><th colSpan={2}>Mainland rental market</th></tr></thead>
          <tbody>
            {row("Units", n(m.homes))}
            {row("Vacancy", `${pct(m.vacancy)}, ${n(m.homes - m.occupied)} units`, m.vacancy < 0.03 ? "warn" : undefined)}
            {row("Between tenants", `${n(m.idle)} units`)}
            {row("Standard unit rent, a month", `$${n(m.rent)}`)}
            {row("Change, 1 yr", pctSigned(rentYr, 1), rentYr > 0.06 ? "neg" : undefined)}
            {row("Rent at game start", `$${n(m.rentOpen)}`)}
          </tbody>
        </table>
        <table className="tb">
          <thead><tr><th colSpan={2}>Mainland homes for sale</th></tr></thead>
          <tbody>
            {row("For sale", n(m.forSale))}
            {row("Under construction", n(m.building))}
            {row("Finished within 12 mo", n(m.due12))}
            {m.pencil !== undefined && <>
              {row("Starter home price", `$${n(m.homeValue ?? 0)}, 12 mo average`)}
              {row("Cost, land and margin in", `$${n(m.homeCost ?? 0)}`)}
              {row("Price / cost", `${m.pencil.toFixed(2)}x`, m.pencil < 1 ? "neg" : undefined)}
            </>}
          </tbody>
        </table>
        <table className="tb">
          <thead><tr><th>Older units, newest first</th><th className="n">Units</th><th className="n">Rent, a month</th></tr></thead>
          <tbody>
            {m.rentTiers.map((x, i) => <tr key={i}><td>Tier {i + 1}</td><td className="n">{m.homesTiers[i] !== undefined ? n(m.homesTiers[i]) : ""}</td><td className="n">${n(x)}</td></tr>)}
          </tbody>
          <tfoot><tr><td>All older units</td><td className="n">{n(m.homesOlder)}</td><td /></tr><tr><td>Standard units</td><td className="n">{n(m.homesStd)}</td><td /></tr></tfoot>
        </table>
      </div>
      <div className="stat-col tb-group">
        <table className="tb">
          <thead><tr><th>Households in the region</th><th className="n">Count</th><th className="n">Share</th></tr></thead>
          <tbody>
            <tr><td>Own</td><td className="n">{n(m.owners)}</td><td className="n">{share(m.owners)}</td></tr>
            <tr><td>Rent on the mainland</td><td className="n">{n(m.mainlandRenters)}</td><td className="n">{share(m.mainlandRenters)}</td></tr>
            <tr><td>Rent on the island</td><td className="n">{n(m.islandRenters)}</td><td className="n">{share(m.islandRenters)}</td></tr>
            <tr><td>Sharing a home</td><td className="n">{n(m.doubledUp)}</td><td className={"n" + (m.doubledUp / Math.max(1, m.households) > 0.08 ? " warn" : "")}>{share(m.doubledUp)}</td></tr>
            <tr><td className="i">Ready to rent</td><td className="n">{n(m.doubledReady)}</td><td className="n">{share(m.doubledReady)}</td></tr>
          </tbody>
        </table>
        <table className="tb">
          <thead><tr><th>Rent / household income</th><th className="n">Average</th><th className="n">Median</th><th className="n">Paying over 30%</th></tr></thead>
          <tbody>
            {burden("Mainland", m.avgBurden, m.medianBurden, m.overBurden)}
            {burden("Island", m.islandAvgBurden, m.islandBurden, m.islandOverBurden)}
          </tbody>
        </table>
        <table className="tb">
          <thead><tr><th>Households, this month</th><th /></tr></thead>
          <tbody>
            {row("Moved in", n(m.flow.arrived))}
            {row("Left", n(m.flow.left))}
            {row("Newly formed", n(m.flow.formed))}
            {row("Bought a home", n(m.flow.bought))}
            {row("Evicted", n(m.flow.evictions))}
            {row("Foreclosed", n(m.flow.foreclosures))}
          </tbody>
        </table>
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
  const row = (k: string, v: string, bad = false) => <tr><td>{k}</td><td className={"n" + (bad ? " neg" : "")}>{v}</td></tr>;
  const credLabel = cred > 0.8 ? "High" : cred > 0.5 ? "Weak" : "Lost";
  return (
    <details className="page-section" style={{ marginTop: 16 }}>
      <summary style={{ cursor: "pointer" }}>Central bank. Policy rate {(n.policy ?? 0).toFixed(2)}%</summary>
      <table className="tb" style={{ marginTop: 8 }}>
        <tbody>
          {row("Policy rate, base for floating loans", `${(n.policy ?? 0).toFixed(2)}%`)}
          {row("Rate it is moving toward", `${(n.ruleRate ?? n.policy ?? 0).toFixed(2)}%`)}
          {row("US inflation", `${pct(n.infl)}, target ${pct(n.inflTarget ?? 0.02)}`, (n.infl ?? 0) > 0.04)}
          {row("Expected inflation", pct(n.inflExp))}
          {row("Credibility", `${credLabel}, ${Math.round(cred * 100)} of 100`, cred <= 0.5)}
          {chair && row("Chair", `${chair.name}, ${chair.sinceM !== undefined ? yr(chair.sinceM) : ""} to ${yr(chair.untilM)}`)}
          {row("Stance", stance === "hawk" ? "Hawk, inflation first" : stance === "dove" ? "Dove, jobs first" : "Centrist")}
        </tbody>
      </table>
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
type Stance = BuiltClass | "today" | "land" | "money" | "town" | "building";
const STANCES: readonly Stance[] = ["today", ...CLASSES_ALL, "land", "money", "town", "building"];

export function EconomyPage() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const bbls = useStore((s) => s.bbls);
  const e = game.econ;
  const hist = e.history ?? [];
  // ONE ROW OF SUB-TABS (MARKETS_PLAN M5): Today, the four markets, Land,
  // Money, Town. They replace the old views switch and the nine cards.
  const [sel, setSel, linked] = useDeskView<Stance>("economy", "today", STANCES);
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
      const parts = Object.entries(p.sfByUse).filter(([, v]) => (v ?? 0) > 0), all = parts.reduce((a, [, v]) => a + (v ?? 0), 0);
      const shares = Object.fromEntries(parts.map(([u, v]) => [u, (v ?? 0) / all]));
      rows.push({
        bbl: p.bbl,
        who,
        sf: csf,
        floors,
        deliverM: p.deliverM,
        stalled: p.status === "stalled" || !!j?.orphaned,
        mixed: parts.length > 1 && devUseLabel("mixed", shares, floors) === "Mixed-Use",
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
  const spanSwitch = () => hist.length > SPAN_M && (
    <div className="btn-row" style={{ marginTop: 8, alignItems: "baseline" }}>
      <span>Charts</span>
      <button className={"btn btn-sm" + (span === "20y" ? " btn-on" : "")} onClick={() => setSpan("20y")}>20 yr</button>
      <button className={"btn btn-sm" + (span === "all" ? " btn-on" : "")} onClick={() => setSpan("all")}>All {Math.round((hist.length - 1) / 12)} yr</button>
    </div>
  );

  return (
    <div className="mk">
      {/* The headline strip — cycle, base rate, credit, costs, land — moved to
          City → Pulse, which is the one-screen read. This page is the depth
          behind it: pick a market, read it. */}
      <ViewSwitch<Stance>
        label="Markets"
        on={sel}
        set={setSel}
        views={[
          { id: "today", label: "Today" },
          ...CLASSES.map((k) => ({ id: k as Stance, label: SECTOR_LABEL[k] })),
          { id: "land", label: "Land" },
          { id: "money", label: "Capital markets" },
          { id: "town", label: "Economy" },
          { id: "building", label: "Construction" },
        ]}
      />
      {/* (each of its views opens with its figures in, as the page does) */}
      <WholeReads about={sel}>
      {sel === "today" && (
        <MarketsToday
          openClass={(k) => setSel(k)}
          openBanks={() => setSel("money")}
          openRates={() => setSel("money")}
          openCity={() => setSel("town")}
        />
      )}
      {sel === "money" && <>
        {spanSwitch()}
        <MarketsMoney all={span === "all"} openCapital={() => useStore.getState().setPage("debt")} />
      </>}
      {sel === "building" && <>
        {spanSwitch()}
        <MarketsConstruction all={span === "all"} />
      </>}
      {sel === "town" && <>
        {spanSwitch()}
        <TownView tail={tail} spanYrs={spanYrs} linked={linked}>
        <details className="mq-fold">
          <summary>Hiring by industry</summary>
          <Employers />
        </details>
        <details className="mq-fold">
          <summary>Civic works</summary>
          <TownWorks />
        </details>
        {/* (a link to this tab is the new chair's card: it says to look here) */}
        <details className="mq-fold" open={linked > 0 || undefined}>
          <summary>Central bank and City Hall</summary>
          <CentralBankBox />
          <CityHallBox record={false} />
          <CityHallRecord />
        </details>
        </TownView>
      </>}
      {isClass && spanSwitch()}

      {sel === "land" && <MarketsLand />}
      {isClass && <>
      <MarketTab k={focus} all={span === "all"}
        openIndustries={() => useStore.getState().setPage("industries")}
        openPortfolio={() => useStore.getState().setPage("portfolio")}
        openBanks={() => setSel("money")}>
      {focus === "multifamily" && (
        <details className="mq-fold">
          <summary>Mainland rentals and households</summary>
          <MainlandHousing />
        </details>
      )}
      {/* The lists behind the figures: who is building what, the sites
          signed for, the developers, the submarkets and the tenants. Folded so the
          page itself stays two screens (MARKETS_PLAN M4). */}
      <details className="mq-fold">
        <summary>Pipeline, planned sites, developers, districts, tenants</summary>
      <div className="tb-group" style={{ margin: "8px 0 16px" }}>
          {/* THE CRANES BEHIND THE BARS: the largest jobs feeding the bars,
              named: the city's, the rivals', and yours. */}
          {pipeJobs.length > 0 && (
            <div className="tb-scroll"><table className="tb">
              <thead><tr><th>Under construction, opening within 24 mo</th><th>Developer</th><th className="n">Area</th><th className="n">Floors</th><th className="n">Opens</th></tr></thead>
              <tbody>
                {pipeJobs.slice(0, 5).map((j) => (
                  <tr key={j.bbl}>
                    <td><button type="button" className="tb-link" onClick={() => flyTo(j.bbl, true)}>{parcels[j.bbl]?.address ?? j.bbl}</button>{j.mixed ? ", mixed use" : ""}</td>
                    <td>{j.who}</td>
                    <td className="n">{sf(j.sf)}</td>
                    <td className="n">{j.floors}</td>
                    <td className={"n" + (j.stalled ? " neg" : "")}>{j.stalled ? "Stopped, builder gone" : monthLabel(j.deliverM)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td>Total, {pipeLive.length} active{pipeStopped > 0 ? `, ${pipeStopped} stopped` : ""}</td><td /><td className="n">{sf(pipeJobsSf)}</td><td /><td /></tr></tfoot>
            </table></div>
          )}
          {/* SITES SIGNED FOR. A competitor buys within 3 months of signing and
              breaks ground that month. */}
          {(() => {
            const plans = (game.cityPlans ?? []).filter((p) => p.use === focus || (p.use === "mixed" && (focus === "retail" || focus === "multifamily")))
              .sort((a, b) => a.breakM - b.breakM);
            if (!plans.length) return null;
            return (
              <div className="tb-scroll"><table className="tb">
                <thead><tr><th>Under contract, not started{plans.length > 5 ? `, next 5 of ${plans.length}` : ""}</th><th>Developer</th><th>Type</th><th className="n">Floors</th><th className="n">Planned start</th></tr></thead>
                <tbody>
                  {plans.slice(0, 5).map((p) => {
                    const b = (game.builders ?? []).find((x) => x.id === p.builderId) ?? game.rivals.find((r) => r.id === p.firmId);
                    return (
                      <tr key={p.bbl}>
                        <td><button type="button" className="tb-link" onClick={() => flyTo(p.bbl, true)}>{parcels[p.bbl]?.address ?? p.bbl}</button></td>
                        <td>{b?.name ?? "Local developer"}</td>
                        <td>{SECTOR_LABEL[p.use as keyof typeof SECTOR_LABEL] ?? "Mixed use"}</td>
                        <td className="n">{p.floors}</td>
                        <td className="n">{monthLabel(p.breakM)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            );
          })()}
          {/* THE TOWN'S DEVELOPERS. Who builds here, what they have delivered,
              how it opened, and who has folded. */}
          {game.builderFirms && (() => {
            // The town's builders are firms on the street: who owns what it built, what is under way, who went under.
            const firms = game.rivals.filter((r) => r.builderProf);
            const live = firms.filter((r) => r.failedM === undefined && r.retiredM === undefined);
            const top = [...live].sort((a, b) => b.bbls.length - a.bbls.length || b.cash - a.cash).slice(0, 6);
            const allFailed = firms.filter((r) => r.failedM !== undefined);
            const failed = [...allFailed].sort((a, b) => (b.failedM ?? 0) - (a.failedM ?? 0)).slice(0, 3);
            if (!top.length && !failed.length) return null;
            return (
              <table className="tb">
                <thead><tr><th>Developer</th><th>Strategy</th><th className="n">Owns</th><th className="n">Under construction</th></tr></thead>
                <tbody>
                  {top.map((r) => (
                    <tr key={r.id}>
                      <td>{r.name}</td>
                      <td>{mindOf(game, r).build === "to_hold" ? "Build to hold" : "Build to sell"}</td>
                      <td className="n">{r.bbls.length}</td>
                      <td className="n">{(game.cityJobs ?? []).filter((j) => j.firmId === r.id && !j.orphaned).length || ""}</td>
                    </tr>
                  ))}
                  {failed.map((r) => <tr key={r.id}><td>{r.name}</td><td className="neg" colSpan={3}>Failed {monthLabel(r.failedM ?? 0)}</td></tr>)}
                </tbody>
                <tfoot><tr><td colSpan={4}>{live.length} active{allFailed.length ? `, ${allFailed.length} failed` : ""}</td></tr></tfoot>
              </table>
            );
          })()}
          {!game.builderFirms && (() => {
            const all = game.builders ?? [];
            const live = all.filter((b) => b.failedM === undefined && b.starts > 0)
              .sort((a, b) => b.sfDelivered - a.sfDelivered).slice(0, 6);
            const allFolded = all.filter((b) => b.endReason === "folded");
            const folded = [...allFolded].sort((a, b) => (b.failedM ?? 0) - (a.failedM ?? 0)).slice(0, 3);
            if (!live.length && !folded.length) return null;
            return (
              <div className="tb-scroll"><table className="tb">
                <thead><tr><th>Developer</th><th className="n">Built</th><th className="n">Area built</th><th className="n">Under construction</th><th className="n">Value / cost at opening</th></tr></thead>
                <tbody>
                  {live.map((b) => (
                    <tr key={b.id}>
                      <td>{b.name}</td>
                      <td className="n">{b.delivered}</td>
                      <td className="n">{sf(b.sfDelivered)}</td>
                      <td className="n">{(game.cityJobs ?? []).filter((j) => j.builderId === b.id && !j.firmId).length || ""}</td>
                      <td className="n">{b.worst !== undefined ? `${Math.round(b.worst * 100)}% to ${Math.round((b.best ?? b.worst) * 100)}%` : ""}</td>
                    </tr>
                  ))}
                  {folded.map((b) => (
                    <tr key={b.id}><td>{b.name}</td><td className="n">{b.delivered}</td><td className="n neg" colSpan={3}>Closed {monthLabel(b.failedM ?? 0)}, {b.handedBack} returned to lenders</td></tr>
                  ))}
                </tbody>
                <tfoot><tr><td colSpan={5}>{all.filter((b) => b.failedM === undefined).length} active{allFolded.length ? `, ${allFolded.length} closed in 20 yr` : ""}</td></tr></tfoot>
              </table></div>
            );
          })()}
      </div>

      {/* ---- districts (MARKETS_PLAN M7): the map replaces the submarket table ---- */}
      <div className="page-section">Districts</div>
      <DistrictMap k={focus} parcels={parcels} subs={subs} />
      {focus !== "multifamily" && <LargestTenants use={focus} label={SECTOR_LABEL[focus]} n={5} />}
      </details>
      </MarketTab>
      </>}

      </WholeReads>
    </div>
  );
}

const STAGE: Record<ReturnType<typeof workStage>["word"], string> = { open: "Open", digging: "Under construction", funded: "Funded", rumoured: "Proposed" };

/** Block-level demand drift and the civic works, under Economy. */
function TownWorks() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  // each block's score now less its score the month the game opened, over its lots
  const moved = useMemo(() => {
    const by = new Map<string, [number, number]>();
    for (const r of Object.values(parcels)) {
      const a = by.get(r.block) ?? [0, 0];
      a[0] += liveDemand(game, r.demandScore, r.block) - liveDemand({ blockD: game.blockA, blockA: game.blockA }, r.demandScore, r.block);
      a[1] += 1;
      by.set(r.block, a);
    }
    return [...by.values()].map(([d, n]) => Math.round(d / n));
  }, [parcels, game]);
  if (!moved.length) return null;
  const up = Math.max(0, ...moved), down = Math.max(0, ...moved.map((d) => -d));
  const lines = game.lines ?? [];
  const proposed = lines.some((l) => workStage(game.month, l).word === "rumoured");
  // the points of score it is worth on its own block, as that block's page says
  const worth = (l: (typeof lines)[number]) => { const w = blockReport(game, parcels, l.id, l.bbl ?? "")?.line; return Math.round(w?.name === l.name ? w.pts : l.pts); };
  return (
    <div className="tb-group" style={{ marginTop: 8 }}>
      {lines.length > 0 && (
        <div className="tb-scroll"><table className="tb">
          <thead><tr><th>Project</th><th>Stage</th><th className="n">Next date</th><th className="n">Opens</th><th className="n">Demand nearby</th><th className="n">In land prices</th></tr></thead>
          <tbody>
            {lines.map((l) => {
              const st = workStage(game.month, l);
              const name = `${l.name} ${l.kind ?? "station"}`;
              return (
                <tr key={`${l.id}:${l.annM}`}>
                  <td>{l.bbl ? <button type="button" className="tb-link" onClick={() => useStore.getState().focus(l.bbl!, true)}>{name}</button> : name}</td>
                  <td>{STAGE[st.word]}{st.word === "rumoured" && l.rumorM !== undefined ? ` ${monthLabel(l.rumorM)}` : st.word === "funded" ? ` ${monthLabel(l.annM)}` : ""}</td>
                  <td className="n">{st.word === "rumoured" ? `Hearing ${monthLabel(l.annM)}` : ""}</td>
                  <td className="n">{st.word === "rumoured" ? "" : monthLabel(l.openM)}</td>
                  <td className="n">+{worth(l)} pts</td>
                  <td className="n">{Math.round(st.priced * 100)}%</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      )}
      {/* the engine's own test at the hearing: demand.rs tick_transit, city_funds_work */}
      {lines.length > 0 && <div className="tb-note">{proposed ? "A proposal is dropped at its hearing if the city runs a deficit, is under state control or cannot borrow. " : ""}Demand gained nearby is taken from other blocks.</div>}
      <table className="tb">
        <thead><tr><th>Block demand, 0 to 100</th><th className="n">Since 2000</th></tr></thead>
        <tbody>
          <tr><td>Blocks up 5 pts or more</td><td className="n">{moved.filter((d) => d >= 5).length}</td></tr>
          <tr><td>Blocks down 5 pts or more</td><td className="n">{moved.filter((d) => d <= -5).length}</td></tr>
          <tr><td>Largest gain</td><td className="n">{up > 0 ? `+${up} pts` : "None"}</td></tr>
          <tr><td>Largest loss</td><td className="n">{down > 0 ? `−${down} pts` : "None"}</td></tr>
        </tbody>
      </table>
    </div>
  );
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

