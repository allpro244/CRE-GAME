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
import { derive } from "@/ui/derive";
import type { BuiltClass, EconHistoryPoint, GameState } from "@/engine/types";
import { START_YEAR } from "@/engine/types";
import type { ParcelTable } from "@/data/types";
import { LEASE_BASIS, netEquivalentRent, resolveRec, landRead, rentableFromSpec, flatsRollPsf, useRentableSf } from "@/engine/value";
import { classBuildCostPsf } from "@/engine/dev";
import { availability, marketBalance, deliverySchedule } from "@/engine/space";
import { SECTOR_LABEL, CITY_STOCK, shortIndexOf } from "@/engine/market";
import { capReadLine } from "@/engine/propmarket";
import { salesYear } from "@/engine/comps";
import { PRODUCTS, statedLtv, productSpread, onIncome } from "@/engine/debt";
import { bankRatePct } from "@/engine/pricing";
import { stayingPower } from "@/engine/lenders";
import { occupancyRead } from "@/engine/leasing";
import { realRentYoy } from "@/ui/panels/EconomyPage";
import { MarketClock } from "./Clock";
import { SinceLooked, ActOn } from "./SinceAndAct";
import { openViewOn } from "@/ui/deskView";
import "./today.css";

const CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];

const pct2 = (v: number) => `${v.toFixed(2)}%`;
/** A signed change at the precision shown: a figure that rounds to zero carries no sign. */
const signed = (v: number, dp: number) => { const r = Number(v.toFixed(dp)); return r === 0 ? (0).toFixed(dp) : `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(dp)}`; };
const bp = (d: number) => `${signed(d * 100, 0)} bp`;
const pctCh = (r: number) => `${signed(r * 100, 0)}%`;
const money = (v: number) => {
  const a = Math.abs(v);
  return a >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : a >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : a >= 1e3 ? `$${Math.round(v / 1e3)}K` : `$${Math.round(v)}`;
};
const yearOf = (q: number) => START_YEAR + Math.floor(q / 12);

/** A year ago on the record, or undefined before the town is a year old. */
const yearAgo = (h: EconHistoryPoint[]) => (h.length > 12 ? h[h.length - 13] : undefined);

// ---- land, per class ------------------------------------------------------

export type LandByClass = Record<BuiltClass, { psf: number; n: number; lo: number; hi: number } | null>;

/**
 * WHAT LAND COSTS PER FOOT OF BUILDING, BY CLASS: every vacant lot's own price
 * over the floor area that class's best scheme reaches on it, the median over
 * the lots where the class has a scheme. Read once per game state: about
 * 45 ms the first time in a month on 400 lots, 3 ms after (landRead's memo).
 */
export function landByClass(game: GameState, parcels: ParcelTable, bbls: readonly string[]): LandByClass {
  return derive(game, "mt-land-by-class", () => {
    const acc: Record<string, number[]> = {};
    for (const b of bbls) {
      const rec = resolveRec(parcels, game, b);
      if (!rec || rec.class !== "land" || !(rec.lotArea > 0)) continue;
      const read = landRead(rec, game.econ);
      if (!(read.psf > 0)) continue;
      for (const u of read.scheme?.all ?? []) {
        const far = u.scheme?.usable ?? 0;
        if (far > 0) (acc[u.use] ??= []).push(read.psf / far);
      }
    }
    const out = {} as LandByClass;
    for (const k of CLASSES) {
      const a = (acc[k] ?? []).sort((x, y) => x - y);
      const q = (p: number) => a[Math.min(a.length - 1, Math.floor((a.length - 1) * p))];
      out[k] = a.length ? { psf: a.length % 2 ? a[a.length >> 1] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2, n: a.length, lo: q(0.25), hi: q(0.75) } : null;
    }
    return out;
  }, [parcels, bbls]);
}

/** The reference shell's rentable share of its gross floor (dev.ts classBuildCostPsfRentable's own ratio). */
const RENTABLE_SHARE = rentableFromSpec(45_000, 3) / 45_000;

/** The development spread and the stack it is worked from, all $/gross sf. */
export function spreadOf(e: GameState["econ"], k: BuiltClass, landPsf: number | null) {
  const avail = availability(e, k);
  const eff = e.effRentIdx?.[k] ?? e.rentIdx[k];
  const net = netEquivalentRent(e, k, eff);
  const income = net * (1 - avail) * RENTABLE_SHARE;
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
 * was last this low (or high).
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
  const where = below === undefined ? "the lowest on record"
    : above === undefined ? "the highest on record"
      : below > above ? `the highest since ${yearOf(above)}` : `the lowest since ${yearOf(below)}`;
  const title = `Range since ${yearOf(pts[0][1])}: ${fmt(lo)} to ${fmt(hi)}. Today ${fmt(now)} is ${where}.`;
  return (
    <svg className="mt-range" width="44" height="10" viewBox="0 0 44 10" aria-label={title}>
      <title>{title}</title>
      <line x1="1" x2="43" y1="5" y2="5" />
      <line className="mt-range-now" x1={1 + 42 * x} x2={1 + 42 * x} y1="1" y2="9" />
    </svg>
  );
}

// ---- you, by class ----------------------------------------------------------

function yourClass(game: GameState, parcels: ParcelTable) {
  return derive(game, "mt-yours", () => {
    const out: Partial<Record<BuiltClass, { sf: number; n: number; occ: number; rent: number | null }>> = {};
    for (const h of Object.values(game.holdings ?? {})) {
      const rec = resolveRec(parcels, game, h.bbl);
      if (!rec || !(rec.bldgArea > 0) || !CLASSES.includes(rec.class as BuiltClass) || h.groundLeased) continue;
      const k = rec.class as BuiltClass;
      const o = (out[k] ??= { sf: 0, n: 0, occ: 0, rent: 0 });
      const occ = occupancyRead(rec, h).lettableOcc;
      const leased = h.tenants.reduce((a, t) => a + t.sf, 0);
      const flats = useRentableSf(rec, "multifamily") * (h.occ ?? 0);
      const roll = h.tenants.reduce((a, t) => a + t.rentPsf * t.sf, 0) + (flats > 0 ? flats * flatsRollPsf(rec, game.econ, h) : 0);
      o.n++; o.sf += rec.bldgArea; o.occ += occ * rec.bldgArea;
      (o as { leased?: number }).leased = ((o as { leased?: number }).leased ?? 0) + leased + flats;
      o.rent = (o.rent ?? 0) + roll;
    }
    for (const o of Object.values(out)) {
      const leased = (o as { leased?: number }).leased ?? 0;
      o.occ = o.sf > 0 ? o.occ / o.sf : 0;
      o.rent = leased > 0 ? (o.rent ?? 0) / leased : null;
    }
    return out;
  }, [parcels]);
}

// ---- lending ----------------------------------------------------------------

function lendingNow(game: GameState) {
  return derive(game, "mt-lending", () => {
    const quotes: { name: string; ltv: number; over: number }[] = [];
    for (const l of game.lenders ?? []) {
      if (l.failedM !== undefined || stayingPower(game, l).word === "closed") continue;
      const p = PRODUCTS.find((x) => x.lender === l.name && !x.mezz && onIncome(x));
      if (!p) continue;
      const bench = p.floating ? shortIndexOf(game.econ) : game.econ.indexRate;
      const rate = bankRatePct(bench, productSpread(game, p));
      quotes.push({ name: l.name, ltv: statedLtv(game, p).ltv, over: rate - game.econ.indexRate });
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
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const bbls = useStore((s) => s.bbls);
  const e = game.econ;
  const hist = e.history ?? [];
  const ago = yearAgo(hist);
  const land = landByClass(game, parcels, bbls);
  const yours = yourClass(game, parcels);
  const lend = lendingNow(game);
  const sales = salesYear(game);
  const q = hist.map((h) => h.q);
  const sched = deliverySchedule(e, game.month, 1);

  const jobs = e.jobs ?? 0;
  const jobsAgo = ago?.jobs;

  const cell = (k: string, v: ReactNode, sub: ReactNode, title: string, onClick: () => void) => (
    <button type="button" className="mt-money-cell" title={title} onClick={onClick}>
      <span className="mt-k">{k}</span>
      <span className="mt-v">{v}</span>
      <span className="mt-sub">{sub}</span>
    </button>
  );

  const partial = sales.since > game.month - 12;
  return (
    <div className="mt-today">
      <div className="mt-money">
        {cell("Base rate", pct2(e.indexRate), ago ? `${bp(e.indexRate - ago.indexRate)} Y/Y` : "—",
          `The rate loans price off.${ago ? ` A year ago ${pct2(ago.indexRate)}.` : ""} Opens the rates.`, openRates)}
        {cell("Lending",
          lend ? `${Math.round(lend.lo * 100)}–${Math.round(lend.hi * 100)}% LTV` : "no desk quoting",
          lend ? `base ${signed(lend.over, 2)} pts, median` : "—",
          lend ? "What the open desks quote today on an income loan, before your relationship:\n"
            + lend.quotes.map((x) => `${x.name}: ${Math.round(x.ltv * 100)}% LTV · base ${signed(x.over, 2)} pts`).join("\n")
            + "\nOpens the banks." : "Every desk is closed or failed. Opens the banks.",
          openBanks)}
        {cell("Jobs", `${(jobs / 1000).toFixed(1)}k`, jobsAgo ? `${signed((jobs / jobsAgo - 1) * 100, 1)}% Y/Y` : "—",
          `Filled positions in town.${jobsAgo ? ` A year ago ${(jobsAgo / 1000).toFixed(1)}k.` : ""} Opens the city.`, openCity)}
      </div>

      <table className="mt-table">
        <thead>
          <tr>
            <th />
            <th className="num" colSpan={2} title="Availability: vacant plus sublet space on offer, % of stock. The bar is the town's own range since founding.">Avail.</th>
            <th className="num" title="Asking rent, $/sf/yr on each class's lease basis.">Asking</th>
            <th className="num" title="Net effective rent, $/sf/yr: asking less free rent and fit-out, less the operating cost and tax the landlord pays on a gross or full-service lease. Y/Y is the real change in effective rent over 12 months.">Net eff. · Y/Y</th>
            <th className="num" colSpan={2} title="Cap rate on the trades, and its change over 12 months. The bar is the town's own range since founding.">Cap · Y/Y</th>
            <th className="num" title="What land costs per sf of the building that class would put on it: the median vacant lot.">Land</th>
            <th className="num" title="Hard and soft cost with contingency, per gross sf, for a new low-rise building of the class today. Excludes land.">Build</th>
            <th className="num" title="Development spread: yield on cost (land included) less the cap rate, in points.">Spread</th>
            <th className="num" title="Under construction, % of the standing stock of the class.">Pipeline</th>
            <th className="mt-you-h" title="Where you own the class.">You</th>
          </tr>
        </thead>
        <tbody>
          {CLASSES.map((k) => {
            const v = availability(e, k), bal = marketBalance(e, k);
            const direct = e.cityVac?.[k];
            const rent = e.rentIdx[k], ry = realRentYoy(e, k);
            const cap = e.capRate[k];
            const capAgo = ago?.cap?.[k];
            const l = land[k];
            const sp = spreadOf(e, k, l?.psf ?? null);
            const costAgo = ago?.costIdx;
            const y = yours[k];
            const availTitle = `Availability ${(v * 100).toFixed(1)}% (a year ago ${((v - bal.availCh) * 100).toFixed(1)}%)`
              + (direct !== undefined ? `\nDirect vacancy ${(direct * 100).toFixed(1)}%: empty floors only, without sublet.` : "")
              + `\n${bal.state}`;
            const eff = e.effRentIdx?.[k] ?? rent;
            const rentTitle = `Asking $${rent.toFixed(2)}/sf/yr, ${LEASE_BASIS[k].long}.`
              + (e.rentWhy?.[k] ? `\n${e.rentWhy[k]}` : "");
            const paid = eff - sp.net;
            const netTitle = `Net effective $${sp.net.toFixed(2)}/sf/yr: asking $${rent.toFixed(2)} less free rent and fit-out = effective $${eff.toFixed(2)}`
              + (paid > 0.005 ? `, less $${paid.toFixed(2)} of operating cost and tax the landlord pays (${LEASE_BASIS[k].short}).` : `; the tenant pays operating cost and tax on top (${LEASE_BASIS[k].short}).`)
              + ` Before the management fee and reserves.`
              + (ago ? `\nEffective rent ${pctCh(ry)} over 12 months, after inflation.` : "");
            const landTitle = l
              ? `Median of ${l.n} vacant lot${l.n === 1 ? "" : "s"} where the class pencils: each lot's price over the floor area its best ${SECTOR_LABEL[k].toLowerCase()} scheme reaches. Middle half $${l.lo.toFixed(0)}–$${l.hi.toFixed(0)}.`
                + (hist.length > 12 && ago ? `\nTown land index ${pctCh(e.landIdx / ago.landIdx - 1)} over 12 months.` : "")
              : `No vacant lot in town has a scheme of this class that covers its own construction.`;
            const buildTitle = `$${sp.build.toFixed(0)}/gross sf; $${(sp.build / RENTABLE_SHARE).toFixed(0)}/rentable sf.`
              + (costAgo ? `\nBuild cost ${pctCh((e.costIdx ?? 1) / costAgo - 1)} over 12 months.` : "");
            const spreadTitle = sp.spread === null ? "No land figure, so no spread."
              : `Per gross sf: worth $${sp.value.toFixed(0)} (net $${sp.net.toFixed(2)} × ${((1 - v) * 100).toFixed(1)}% let × ${(RENTABLE_SHARE * 100).toFixed(0)}% rentable ÷ ${pct2(cap)} cap)`
                + ` against a cost of $${(sp.build + sp.land!).toFixed(0)} (land $${sp.land!.toFixed(0)} + build $${sp.build.toFixed(0)}).`
                + `\nYield on cost ${pct2(sp.yoc!)} less cap ${pct2(cap)}.`
                + startsAt(game, k);
            const stockSf = e.stock?.[k] ?? CITY_STOCK[k];
            const pipeSf = e.pipeline?.[k] ?? 0;
            const pipe = stockSf > 0 ? pipeSf / stockSf : 0;
            const pipeTitle = `${Math.round(pipeSf).toLocaleString()} sf under construction on ${Math.round(stockSf).toLocaleString()} sf standing.`
              + `\n${Math.round(sched[k][0]).toLocaleString()} sf delivers in the next 12 months.`;
            const youTitle = y
              ? `You own ${y.n} ${SECTOR_LABEL[k].toLowerCase()} building${y.n === 1 ? "" : "s"}, ${Math.round(y.sf).toLocaleString()} sf.`
                + `\nYour availability ${((1 - y.occ) * 100).toFixed(1)}% against the market's ${(v * 100).toFixed(1)}%.`
                + (y.rent !== null ? `\nYour rent in place $${y.rent.toFixed(2)}/sf/yr against asking $${rent.toFixed(2)} (${pctCh(y.rent / rent - 1)}).` : "")
              : "";
            return (
              <tr key={k} onClick={() => openClass(k)} title={`Open ${SECTOR_LABEL[k]}`}>
                <th scope="row" className="mt-cls">
                  <span className="mt-swatch" style={{ background: `var(--cls-${k})` }} />{SECTOR_LABEL[k]}
                </th>
                <td className="num" title={availTitle}>
                  {(v * 100).toFixed(1)}%
                </td>
                <td className="mt-bar-td">
                  <RangeBar series={hist.map((h) => (h.avail?.[k] ?? h.vac?.[k] ?? NaN) * 100)} now={v * 100} q={q} fmt={(x) => `${x.toFixed(1)}%`} />
                </td>
                <td className="num" title={rentTitle}>${rent.toFixed(0)}</td>
                <td className="num" title={netTitle}>
                  ${sp.net.toFixed(0)} <span className="mt-ch">{ago ? pctCh(ry) : ""}</span>
                </td>
                <td className="num" title={capReadLine(e, k) ?? undefined}>
                  {pct2(cap)} <span className="mt-ch">{capAgo !== undefined ? bp(cap - capAgo) : ""}</span>
                </td>
                <td className="mt-bar-td">
                  <RangeBar series={hist.map((h) => h.cap?.[k] ?? NaN)} now={cap} q={q} fmt={pct2} />
                </td>
                <td className="num" title={landTitle}>{l ? `$${l.psf.toFixed(0)}` : "—"}</td>
                <td className="num" title={buildTitle}>${sp.build.toFixed(0)}</td>
                <td className={"num" + (sp.spread !== null && Number(sp.spread.toFixed(2)) > 0 ? " mt-good" : "")} title={spreadTitle}>
                  {sp.spread === null ? "—" : signed(sp.spread, 2)}
                </td>
                <td className="num" title={pipeTitle}>{(pipe * 100).toFixed(1)}%</td>
                <td className="mt-you" title={youTitle}>
                  {y ? <span className="mt-dot" style={{ background: `var(--cls-${k})` }} aria-label={youTitle} /> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="mt-key">
        $/sf/yr; asking on its lease basis ({CLASSES.map((k) => LEASE_BASIS[k].short).join(" · ")}); Y/Y real · land $ per sf of the building it carries · build $/gross sf · spread: yield on cost with land, less cap, pts · pipeline % of stock
      </div>

      <div className="mt-sales" title="Every building that closed, from the deeds: the trades, the money, the median price per sf of building, and the share sold by a receiver or under compulsion.">
        <span className="mt-k">Sales, 12 months{partial ? ` (since ${yearOf(sales.since)})` : ""}</span>
        {sales.n === 0 ? <span>no building traded</span> : <>
          <span><b>{sales.n}</b> trade{sales.n === 1 ? "" : "s"}</span>
          <span><b>{money(sales.vol)}</b></span>
          <span>median <b>${sales.medPsf.toFixed(0)}/sf</b>{sales.medPsfPrev ? <span className="mt-ch"> {pctCh(sales.medPsf / sales.medPsfPrev - 1)} Y/Y</span> : null}</span>
          <span><b>{(sales.distShare * 100).toFixed(0)}%</b> distressed</span>
        </>}
      </div>

      <div className="mt-row">
        <MarketClock game={game} openClass={openClass} />
        <SinceLooked game={game} openClass={openClass} openRates={openRates} openCity={openCity} />
        <ActOn game={game} parcels={parcels}
          spreads={Object.fromEntries(CLASSES.map((k) => [k, spreadOf(e, k, land[k]?.psf ?? null).spread]))}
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
 * class and the reach and clears the watched-only switch, leaving the rest.
 */
function openMarketFiltered(k: BuiltClass, loan: boolean) {
  try {
    const KEY = "bw.market.filters";
    const f = JSON.parse(localStorage.getItem(KEY) ?? "null") ?? {};
    localStorage.setItem(KEY, JSON.stringify({ ...f, only: k, reach: loan ? "loan" : "any", watched: false }));
  } catch { /* storage blocked: the page opens unfiltered */ }
  useStore.getState().setPage("market");
}

/** What the schemes under construction actually started at, for the spread's hover (dev.ts breakCityGround `yoc`). */
function startsAt(game: GameState, k: BuiltClass): string {
  let w = 0, x = 0;
  for (const j of game.cityJobs ?? []) {
    if (j.yoc === undefined) continue;
    const sf = j.sf * (j.mix ? (j.mix[k] ?? 0) : j.use === k ? 1 : 0);
    if (sf > 0) { w += sf; x += sf * j.yoc; }
  }
  return w > 0 ? `\nSchemes under construction started at ${x / w >= 0 ? "" : "−"}${Math.abs(x / w).toFixed(2)}% yield on cost, land in.` : "";
}
