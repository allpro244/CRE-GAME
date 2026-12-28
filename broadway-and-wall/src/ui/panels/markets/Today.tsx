/**
 * MARKETS › TODAY (ui-revamp/MARKETS_PLAN.md, M1): the read of the town on
 * one screen. The money strip, one row per market with rent, land and build
 * cost side by side and the development spread worked from exactly those
 * figures, and the building sales of the last twelve months.
 *
 * EVERY FIGURE, AND WHERE IT COMES FROM:
 *   Base rate ............ econ.indexRate, its change on history[-13]
 *   Lending .............. each open desk's income loan (debt.ts PRODUCTS,
 *                          statedLtv, productSpread, pricing.ts bankRatePct;
 *                          lenders.ts stayingPower), the BanksDesk cards' read
 *   Jobs ................. econ.jobs, its change on history[-13]
 *   Local price level .... econ.priceLevel over the middle of its draw
 *                          (shared/market.ts); fixed for the game
 *   Avail. ............... space.ts availability; range: history[].avail
 *   Asking ............... econ.rentIdx on LEASE_BASIS
 *   Net eff. ............. value.ts netEquivalentRent(effRentIdx); Y/Y: realRentYoy
 *   Cap .................. econ.capRate; range: history[].cap
 *   Land ................. value.ts landRead: each vacant lot's price
 *                          (landPsfNow, $/sf of LOT) over the floor-area ratio
 *                          of that class's own best scheme on it
 *                          (ResidualScheme.all[].scheme.usable), the median
 *                          over the lots where the class has a scheme
 *   Build ................ dev.ts classBuildCostPsf, $/gross sf
 *   Spread ............... landlord's net (value.ts netEquivalentRent) ×
 *                          occupancy × the reference shell's rentable share
 *                          (rentableFromSpec) ÷ (Land + Build), less Cap
 *   Pipeline ............. econ.pipeline ÷ econ.stock; hover: space.ts deliverySchedule
 *   You .................. the player's holdings of the class (occupancyRead)
 *   Sales ................ comps.ts salesYear (kept by age, not count)
 *
 * WHY LAND IS ON THE SCHEME'S OWN FLOOR AREA AND NOT THE ZONED ENVELOPE
 * (measured 2026-12-08, seed 7777, month 37, 402 vacant lots): the zoned
 * envelope is several times what a scheme here actually builds (median
 * usable FAR 0.7 for flats against an envelope of 2 and more), so land per
 * envelope foot read $2.50-3.30 against $18-37 per foot of the building
 * that would go up. A spread struck on the envelope foot would leave land
 * almost out of the cost again, the fault this column exists to fix.
 */
import type { ReactNode } from "react";
import { useStore } from "@/state/store";
import { rollRead } from "@/ui/deedMarks";
import { lenderQuote } from "@/ui/lenderQuote";
import { derive } from "@/ui/derive";
import type { BuiltClass, EconHistoryPoint, GameState } from "@/shared/engineTypes";
import { START_YEAR } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { netEquivalentRent, resolveRec, rentableFromSpec } from "@/iface/gen/value";
import { classBuildCostPsf } from "@/iface/gen/dev";
import { availability } from "@/iface/gen/space";
import { SECTOR_LABEL, CITY_STOCK, priceLevelVsUsual } from "@/shared/market";
import { salesYear } from "@/iface/gen/comps";
import { occupancyRead } from "@/iface/gen/leasing";
import { realRentYoy } from "@/ui/panels/EconomyPage";
import { MarketClock } from "./Clock";
import { SinceLooked, ActOn } from "./SinceAndAct";
import { openViewOn } from "@/ui/deskView";
import { useVacantLots } from "./vacantLots";
import "./today.css";
import { useNativeReads } from "@/state/nativeReads";
import { Gloss } from "@/ui/Glossary";

const CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];

const pct2 = (v: number) => `${v.toFixed(2)}%`;
/** A signed change at the precision shown: a figure that rounds to zero carries no sign. */
const signed = (v: number, dp: number) => { const r = Number(v.toFixed(dp)); return r === 0 ? (0).toFixed(dp) : `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(dp)}`; };
const bps = (d: number) => `${signed(d * 100, 0)} bps`;
const pctCh = (r: number) => `${signed(r * 100, 0)}%`;
const money = (v: number) => {
  const a = Math.abs(v);
  return a >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : a >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : a >= 1e3 ? `$${Math.round(v / 1e3)}K` : `$${Math.round(v)}`;
};
const yearOf = (q: number) => START_YEAR + Math.floor(q / 12);

/** The engine's own sentences join two halves with a long dash; on screen that is a colon. */
export const plain = (t: string) => t.replace(/\s+—\s+/g, ": ");

/** A year ago on the record, or undefined before the town is a year old. */
const yearAgo = (h: EconHistoryPoint[]) => (h.length > 12 ? h[h.length - 13] : undefined);

/** What a building's rent is worth at the market's cap rate, now against its best month of the last five years: 0 at the high.
 *  Prices fall on their own clock, not the job market's, which the phase in the top bar is read from. Undefined for a year. */
export function offHigh(e: GameState["econ"], k: BuiltClass): number | undefined {
  const h = (e.history ?? []).slice(-60).map((x) => (x.effRent?.[k] ?? x.rent?.[k] ?? NaN) / (x.cap?.[k] ?? NaN)).filter((v) => v > 0);
  const now = (e.effRentIdx?.[k] ?? e.rentIdx[k]) / e.capRate[k];
  return h.length < 13 ? undefined : Math.min(0, now / Math.max(...h) - 1);
}

/** The reference shell's rentable share of its gross floor (dev.ts classBuildCostPsfRentable's own ratio).
 *  Asked when the page draws: at import the engine is not there yet and answers 0. */
const rentableShare = () => rentableFromSpec(45_000, 3) / 45_000;

/** The development spread and the stack it is worked from, all $/gross sf. */
export function spreadOf(e: GameState["econ"], k: BuiltClass, landPsf: number | null) {
  const avail = availability(e, k);
  const eff = e.effRentIdx?.[k] ?? e.rentIdx[k];
  const net = netEquivalentRent(e, k, eff);
  const income = net * (1 - avail) * rentableShare();
  const build = classBuildCostPsf(e, k);
  const cap = e.capRate[k];
  if (landPsf === null) return { net, income, build, land: null, yoc: null, spread: null, value: income / (cap / 100), cap };
  const yoc = income / (build + landPsf) * 100;
  return { net, income, build, land: landPsf, yoc, spread: yoc - cap, value: income / (cap / 100), cap };
}

// ---- the range bar --------------------------------------------------------

/**
 * Where today sits in the town's own record: a line from its lowest to its
 * highest since founding, a tick at today. The hover says how long since it
 * was last this low (or high), and only where that is a year or more: a hair
 * above this spring's figure is not "the highest since" this year.
 */
function RangeBar({ series, now, q, fmt }: { series: number[]; now: number; q: number[]; fmt: (v: number) => string }) {
  const pts = series.map((v, i) => [v, q[i]] as const).filter(([v]) => Number.isFinite(v));
  if (pts.length < 13) return null;
  const lo = Math.min(...pts.map(([v]) => v), now), hi = Math.max(...pts.map(([v]) => v), now);
  const x = hi > lo ? (now - lo) / (hi - lo) : 0.5;
  // the last month the record stood beyond today, on each side
  let below: number | undefined, above: number | undefined;
  for (let i = pts.length - 2; i >= 0 && (below === undefined || above === undefined); i--) {
    if (below === undefined && pts[i][0] < now - 1e-9) below = pts[i][1];
    if (above === undefined && pts[i][0] > now + 1e-9) above = pts[i][1];
  }
  const last = Math.min(below ?? Infinity, above ?? Infinity), old = pts[pts.length - 1][1] - last >= 12;
  const where = below === undefined ? "the lowest on record"
    : above === undefined ? "the highest on record"
      : old ? (below > above ? `the highest since ${yearOf(above)}` : `the lowest since ${yearOf(below)}`)
        : x >= 2 / 3 ? "near its high" : x <= 1 / 3 ? "near its low" : "mid range";
  const title = `${fmt(lo)} to ${fmt(hi)} since ${yearOf(pts[0][1])}, now ${where}`;
  return (
    <svg className="mt-range" width="44" height="10" viewBox="0 0 44 10" aria-label={title}>
      <title>{title}</title>
      <line x1="1" x2="43" y1="5" y2="5" />
      <line className="mt-range-now" x1={1 + 42 * x} x2={1 + 42 * x} y1="1" y2="9" />
    </svg>
  );
}

// ---- you, by class ----------------------------------------------------------

export function yourClass(game: GameState, parcels: ParcelTable) {
  return derive(game, "mt-yours", () => {
    const out: Partial<Record<BuiltClass, { sf: number; n: number; occ: number; leased: number; rentYr: number; rent: number | null; mktYr: number; mkt: number | null }>> = {};
    for (const h of Object.values(game.holdings ?? {})) {
      const rec = resolveRec(parcels, game, h.bbl);
      if (!rec || !(rec.bldgArea > 0) || !CLASSES.includes(rec.class as BuiltClass) || h.groundLeased) continue;
      const k = rec.class as BuiltClass;
      const o = (out[k] ??= { sf: 0, n: 0, occ: 0, leased: 0, rentYr: 0, rent: null, mktYr: 0, mkt: null });
      const occ = occupancyRead(rec, h).lettableOcc;
      const r = rollRead(game, rec, h);
      o.n++; o.sf += rec.bldgArea; o.occ += occ * rec.bldgArea;
      o.leased += r.leasedSf; o.rentYr += r.rentYr; o.mktYr += r.mktPsf * r.leasedSf;
    }
    for (const o of Object.values(out)) {
      o.occ = o.sf > 0 ? o.occ / o.sf : 0;
      if (o.leased > 0) { o.rent = o.rentYr / o.leased; o.mkt = o.mktYr / o.leased; }
    }
    return out;
  }, [parcels]);
}

// ---- lending ----------------------------------------------------------------

function lendingNow(game: GameState) {
  return derive(game, "mt-lending", () => {
    const quotes: { name: string; ltv: number; over: number; only: string }[] = [];
    for (const l of game.lenders ?? []) {
      const q = lenderQuote(game, l);
      if (!q || q.land) continue;
      const { p, rate, ltv } = q;
      quotes.push({ name: l.name, ltv, over: rate - game.econ.indexRate, only: p.classes ? ` (${p.classes.map((c) => SECTOR_LABEL[c as BuiltClass].toLowerCase()).join(", ")} only)` : "" });
    }
    if (!quotes.length) return null;
    const ltvs = quotes.map((x) => x.ltv), overs = quotes.map((x) => x.over).sort((a, b) => a - b);
    return {
      lo: Math.min(...ltvs), hi: Math.max(...ltvs),
      over: overs.length % 2 ? overs[overs.length >> 1] : (overs[overs.length / 2 - 1] + overs[overs.length / 2]) / 2,
      quotes,
    };
  });
}

// ---- the page ---------------------------------------------------------------

export function MarketsToday({ openClass, openRates, openCity, openBanks }: {
  openClass: (k: BuiltClass) => void; openRates: () => void; openCity: () => void; openBanks: () => void;
}) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const bbls = useStore((s) => s.bbls);
  const e = game.econ;
  const hist = e.history ?? [];
  const ago = yearAgo(hist);
  const { lots, late, title: lateTitle } = useVacantLots(game, parcels, bbls);
  const land = lots?.psf;
  const old = late ? " mt-late" : "";
  const yours = yourClass(game, parcels);
  const lend = lendingNow(game);
  const sales = salesYear(game);
  const q = hist.map((h) => h.q);

  const jobs = e.jobs ?? 0;
  const jobsAgo = ago?.jobs;
  const level = priceLevelVsUsual(e);

  const partial = sales.since > game.month - 12;
  const link = (t: ReactNode, go: () => void) => <button type="button" className="tb-link" onClick={go}>{t}</button>;
  return (
    <div className="mt-today">
      <div className="mt-top">
        <table className="tb">
          <thead><tr><th>Rates and jobs</th><th className="n">Now</th><th className="n">Change, 1 yr</th></tr></thead>
          <tbody>
            <tr><td>{link("Base rate", openRates)}</td><td className="n">{pct2(e.indexRate)}</td><td className="n">{ago ? bps(e.indexRate - ago.indexRate) : ""}</td></tr>
            <tr><td>{link("Max LTV by lender", openBanks)}</td><td className="n">{lend ? (Math.round(lend.lo * 100) === Math.round(lend.hi * 100) ? `${Math.round(lend.hi * 100)}%` : `${Math.round(lend.lo * 100)}% to ${Math.round(lend.hi * 100)}%`) : "No lenders"}</td><td /></tr>
            {lend && <tr><td>Median loan rate</td><td className="n">{pct2(e.indexRate + lend.over)}</td><td /></tr>}
            <tr><td>{link("Jobs", openCity)}</td><td className="n">{jobs.toLocaleString()}</td><td className="n">{jobsAgo ? `${signed((jobs / jobsAgo - 1) * 100, 1)}%` : ""}</td></tr>
            {level !== undefined && <tr><td>Local price level, usual game 1.00x</td><td className="n">{level.toFixed(2)}x</td><td /></tr>}
          </tbody>
        </table>
        <table className="tb">
          <thead><tr><th>Building sales, 12 mo{partial ? `, since ${yearOf(sales.since)}` : ""}</th><th /><th className="n">Change, 1 yr</th></tr></thead>
          <tbody>
            <tr><td>Sales</td><td className="n">{sales.n}</td><td /></tr>
            {sales.n > 0 && <>
              <tr><td>Volume</td><td className="n">{money(sales.vol)}</td><td /></tr>
              <tr><td>Median price</td><td className="n">${sales.medPsf.toFixed(0)}/sf</td><td className="n">{sales.medPsfPrev ? pctCh(sales.medPsf / sales.medPsfPrev - 1) : ""}</td></tr>
              <tr><td>Forced sales</td><td className="n">{(sales.distShare * 100).toFixed(0)}%</td><td /></tr>
            </>}
          </tbody>
        </table>
      </div>

      <div className="tb-scroll"><table className="tb tb-pick">
        <thead>
          <tr>
            <th>Market</th>
            <th className="n" colSpan={2}>Availability</th>
            <th className="n">Asking rent</th>
            <th className="n">Net rent after OpEx</th>
            <th className="n">Real rent, 1 yr</th>
            <th className="n" colSpan={2}><Gloss term="cap rate">Cap rate</Gloss></th>
            <th className="n">Cap rate, 1 yr</th>
            <th className="n">Rent / cap rate, vs 5-yr high</th>
            <th className="n">Land</th>
            <th className="n">Construction cost</th>
            <th className="n"><Gloss term="development spread">Development spread</Gloss></th>
            <th className="n">Under construction</th>
            <th className="n">You own</th>
          </tr>
        </thead>
        <tbody>
          {CLASSES.map((k) => {
            const v = availability(e, k);
            const rent = e.rentIdx[k], ry = realRentYoy(e, k);
            const cap = e.capRate[k];
            const capAgo = ago?.cap?.[k];
            const off = offHigh(e, k);
            const l = land?.[k];
            const sp = spreadOf(e, k, l?.psf ?? null);
            const y = yours[k];
            const stockSf = e.stock?.[k] ?? CITY_STOCK[k];
            const pipe = stockSf > 0 ? (e.pipeline?.[k] ?? 0) / stockSf : 0;
            return (
              <tr key={k} onClick={() => openClass(k)}>
                <td><span className="mt-swatch" style={{ background: `var(--cls-${k})` }} />{link(SECTOR_LABEL[k], () => openClass(k))}</td>
                <td className="n">{(v * 100).toFixed(1)}%</td>
                <td className="mt-bar-td">
                  <RangeBar series={hist.map((h) => (h.avail?.[k] ?? h.vac?.[k] ?? NaN) * 100)} now={v * 100} q={q} fmt={(x) => `${x.toFixed(1)}%`} />
                </td>
                <td className="n">${rent.toFixed(2)}</td>
                <td className="n">${sp.net.toFixed(2)}</td>
                <td className="n">{ago ? pctCh(ry) : ""}</td>
                <td className="n">{pct2(cap)}</td>
                <td className="mt-bar-td">
                  <RangeBar series={hist.map((h) => h.cap?.[k] ?? NaN)} now={cap} q={q} fmt={pct2} />
                </td>
                <td className="n">{capAgo !== undefined ? bps(cap - capAgo) : ""}</td>
                <td className="n">{off !== undefined ? pctCh(off) : ""}</td>
                <td className={"n" + old} title={lateTitle}>{l ? `$${l.psf.toFixed(0)}` : land ? "None" : ""}</td>
                <td className="n">${sp.build.toFixed(0)}</td>
                <td className={"n" + (sp.spread !== null && Number(sp.spread.toFixed(1)) > 0 ? " pos" : "") + old} title={lateTitle}>
                  {sp.spread === null ? "" : bps(sp.spread)}
                </td>
                <td className="n">{(pipe * 100).toFixed(1)}%</td>
                <td className="n">{y ? `${Math.round(y.sf).toLocaleString()} sf` : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
      <div className="mt-key">
        Rents per sf a year. Land per buildable sf, as appraised in January. Construction per sf. Development spread: yield on cost less cap rate, before loan interest and leasing costs.
      </div>

      <div className="mt-row">
        <MarketClock game={game} openClass={openClass} />
        <SinceLooked game={game} openClass={openClass} openRates={openRates} openCity={openCity} />
        <ActOn game={game} parcels={parcels}
          lots={lots} late={late ? lateTitle : undefined}
          spreads={Object.fromEntries(CLASSES.map((k) => [k, spreadOf(e, k, land?.[k]?.psf ?? null).spread]))}
          quotedRate={lend ? e.indexRate + lend.over : null}
          openMarket={openMarketFiltered}
          openLand={() => useStore.getState().setPage("land")}
          openLeasing={() => { openViewOn("leasing", "expiring"); useStore.getState().setPage("leasing"); }} />
      </div>
    </div>
  );
}

/**
 * Market › For sale with one class and "with a loan" set. The tape's filters
 * live in this browser (MarketPage `bw.market.filters`); the link sets the
 * class and the reach and opens the whole list, leaving the rest.
 */
function openMarketFiltered(k: BuiltClass, loan: boolean) {
  try {
    const KEY = "bw.market.filters";
    const f = JSON.parse(localStorage.getItem(KEY) ?? "null") ?? {};
    localStorage.setItem(KEY, JSON.stringify({ ...f, only: k, reach: loan ? "loan" : "any", tab: "all" }));
  } catch { /* storage blocked: the page opens unfiltered */ }
  useStore.getState().setPage("market");
}

/** What the schemes under construction actually started at, for the class tab (dev.ts breakCityGround `yoc`). */
export function startsAtFigure(game: GameState, k: BuiltClass): number | null {
  let w = 0, x = 0;
  for (const j of game.cityJobs ?? []) {
    if (j.yoc === undefined) continue;
    const sf = j.sf * (j.mix ? (j.mix[k] ?? 0) : j.use === k ? 1 : 0);
    if (sf > 0) { w += sf; x += sf * j.yoc; }
  }
  return w > 0 ? x / w : null;
}
