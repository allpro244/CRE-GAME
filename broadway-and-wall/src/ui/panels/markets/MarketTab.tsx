/**
 * ONE MARKET'S PAGE (ui-revamp/MARKETS_PLAN.md, M4): the order a broker's
 * quarterly report uses. Each head is one row of figures and at most one
 * chart. "Availability" (vacant plus sublet) is the headline measure
 * everywhere; direct vacancy is the dashed line on the Supply chart.
 *
 * EVERY FIGURE, AND WHERE IT COMES FROM:
 *   Development  land and the builders' residual per sf of building (value.ts
 *                landRead over the vacant lots, as Today), build cost
 *                (dev.ts classBuildCostPsf), value and spread (Today's
 *                spreadOf), what the schemes under way started at (cityJobs yoc)
 *   Supply       econ.stock, econ.pipeline, econ.completions12, space.ts
 *                monthsOfSupply and deliverySchedule; chart: history.avail and
 *                history.vac with space.ts projectVacancy
 *   Demand       econ.absorb12, econ.occupied, econ.seekers (the firms looking
 *                for space of the class); chart: history.abs against history.comp
 *   Leasing      econ.rentIdx, effRentIdx, value.ts netEquivalentRent,
 *                leasing.ts marketTiPsfYr, rent by grade (value.ts
 *                marketRentPsfYr over the standing stock); chart: history.rent
 *                and history.effRent
 *   Capital mkts comps.ts salesYear(k), econ.capRate, econ.indexRate,
 *                econ.capRead.debt; chart: history.cap against history.indexRate
 *   Debt         each open desk's income loan for the class (debt.ts statedLtv
 *                with the class), the town's loan book on the class
 *                (loanbook.ts cityLoanBook: balance, watch, default)
 *   Your position the player's holdings of the class (occupancyRead, the rolls)
 */
import type { ReactNode } from "react";
import { useStore } from "@/state/store";
import type { BuiltClass, GameState } from "@/engine/types";
import { monthLabel, START_YEAR } from "@/engine/types";
import type { ParcelTable } from "@/data/types";
import { SECTOR_LABEL, CITY_STOCK, openingVac } from "@/engine/market";
import { availability, deliverySchedule, monthsOfSupply, projectVacancy, marketBalance } from "@/engine/space";
import { LEASE_BASIS, resolveRec, landRead, marketRentPsfYr, initialCondition, scoreParts, buildingGrade } from "@/engine/value";
import { marketTiPsfYr } from "@/engine/leasing";
import { salesYear } from "@/engine/comps";
import { cityLoanBook } from "@/engine/loanbook";
import { PRODUCTS, statedLtv, onIncome } from "@/engine/debt";
import { stayingPower } from "@/engine/lenders";
import { capReadLine } from "@/engine/propmarket";
import { LineChart, BarChart, type BarGroup } from "@/ui/Chart";
import { derive } from "@/ui/derive";
import { landByClass, spreadOf } from "./Today";
import { yourClass, startsAtFigure } from "./Today";
import "./today.css";

const sf = (v: number) => {
  const a = Math.abs(v);
  return a >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : a >= 1e3 ? `${Math.round(v / 1e3)}k` : `${Math.round(v)}`;
};
const money = (v: number) => (Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`);
const signed = (v: number, dp: number) => { const r = Number(v.toFixed(dp)); return r === 0 ? (0).toFixed(dp) : `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(dp)}`; };
const SPAN_M = 240;

/** A figure: label, value, an optional small line under it, and the hover. */
function Fig({ k, v, sub, title, good }: { k: string; v: ReactNode; sub?: ReactNode; title?: string; good?: boolean }) {
  return (
    <div className="mq-fig" title={title}>
      <span className="mt-k">{k}</span>
      <span className={"mq-v" + (good ? " mt-good" : "")}>{v}</span>
      {sub !== undefined && <span className="mq-sub">{sub}</span>}
    </div>
  );
}

function Head({ name, children, chart, note }: { name: string; children: ReactNode; chart?: ReactNode; note?: ReactNode }) {
  return (
    <section className={"mq-head" + (chart ? " mq-head-chart" : "")}>
      <h3 className="mq-h">{name}</h3>
      <div className="mq-figs">{children}</div>
      {chart && <div className="mq-chart">{chart}{note && <div className="mt-ch mq-note">{note}</div>}</div>}
    </section>
  );
}

/** What builders can pay per sf of building: each vacant lot's residual for this class over the floor area its scheme reaches. */
function residualByClass(game: GameState, parcels: ParcelTable, bbls: readonly string[], k: BuiltClass) {
  return derive(game, `mk-resid-${k}`, () => {
    const xs: number[] = [];
    for (const b of bbls) {
      const rec = resolveRec(parcels, game, b);
      if (!rec || rec.class !== "land" || !(rec.lotArea > 0)) continue;
      const u = landRead(rec, game.econ).scheme?.all.find((x) => x.use === k);
      if (u?.scheme && u.scheme.usable > 0 && u.psf > 0) xs.push(u.psf / u.scheme.usable);
    }
    xs.sort((a, b) => a - b);
    return xs.length ? xs[xs.length >> 1] : null;
  }, [parcels, bbls]);
}

/** Market rent by building grade over the standing stock of the class, $/sf/yr. */
function gradeRents(game: GameState, parcels: ParcelTable, k: BuiltClass) {
  return derive(game, `mk-grades-${k}`, () => {
    const acc: Record<string, { sf: number; r: number }> = {};
    for (const bbl of Object.keys(parcels)) {
      const rec = resolveRec(parcels, game, bbl);
      if (!rec || rec.class !== k || !(rec.bldgArea > 0)) continue;
      const gr = buildingGrade(scoreParts(rec, game.econ).score);
      const a = (acc[gr] ??= { sf: 0, r: 0 });
      a.sf += rec.bldgArea; a.r += marketRentPsfYr(rec, game.econ, initialCondition(rec)) * rec.bldgArea;
    }
    return (["C", "B", "A", "Trophy"] as const).filter((g) => acc[g]?.sf > 0).map((g) => ({ g, r: acc[g].r / acc[g].sf }));
  }, [parcels]);
}

export function MarketTab({ k, all, openIndustries, openPortfolio, openBanks }: {
  k: BuiltClass; all?: boolean; openIndustries: () => void; openPortfolio: () => void; openBanks: () => void;
}) {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const bbls = useStore((s) => s.bbls);
  const e = game.econ;
  const hist = e.history ?? [];
  const tail = all ? hist : hist.slice(-SPAN_M);
  const xl: [string, string] = [`${START_YEAR + Math.floor((tail[0]?.q ?? game.month) / 12)}`, `${START_YEAR + Math.floor(game.month / 12)}`];
  const xAt = (i: number) => monthLabel(tail[i]?.q ?? 0);
  const label = SECTOR_LABEL[k];
  const lc = label.toLowerCase();

  // ---- development
  const land = landByClass(game, parcels, bbls)[k];
  const resid = residualByClass(game, parcels, bbls, k);
  const sp = spreadOf(e, k, land?.psf ?? null);
  const starts = startsAtFigure(game, k);

  // ---- supply
  const stock = e.stock?.[k] ?? CITY_STOCK[k];
  const pipe = e.pipeline?.[k] ?? 0;
  const avail = availability(e, k);
  const bal = marketBalance(e, k);
  const mos = monthsOfSupply(e, k);
  const sched = deliverySchedule(e, game.month, 3)[k];
  const proj = projectVacancy(e, k, game.month, 36);
  const availS = tail.map((h) => (h.avail?.[k] ?? h.vac?.[k] ?? openingVac(k)) * 100);
  const directS = tail.map((h) => (h.vac?.[k] ?? openingVac(k)) * 100);

  // ---- demand
  const abs12 = e.absorb12?.[k] ?? 0;
  const occ = e.occupied?.[k] ?? stock * (1 - (e.cityVac?.[k] ?? 0));
  const seekers = (e.seekers ?? []).filter((x) => x.use === k);
  const seekSf = seekers.reduce((a, x) => a + x.want, 0);
  const byYear = new Map<number, { abs: number; comp: number }>();
  for (const h of hist) {
    const y = Math.floor(h.q / 12), c = byYear.get(y) ?? { abs: 0, comp: 0 };
    c.abs += h.abs?.[k] ?? 0; c.comp += h.comp?.[k] ?? 0; byYear.set(y, c);
  }
  const flows: BarGroup[] = [...byYear.entries()].slice(-8).map(([y, v]) => ({
    label: String((START_YEAR + y) % 100).padStart(2, "0"),
    bars: [{ v: v.abs, color: "var(--cls-multifamily)" }, { v: -v.comp, color: "var(--cls-retail)" }],
  }));

  // ---- leasing
  const ask = e.rentIdx[k], eff = e.effRentIdx?.[k] ?? ask;
  const net = sp.net;
  const [tiLo, tiHi] = marketTiPsfYr(game, k);
  const grades = gradeRents(game, parcels, k);

  // ---- sales
  const sales = salesYear(game, k);
  const cap = e.capRate[k];
  const debtRate = e.capRead?.[k]?.debt;

  // ---- debt
  const desks = (game.lenders ?? []).filter((l) => l.failedM === undefined && stayingPower(game, l).word !== "closed")
    .map((l) => PRODUCTS.find((p) => p.lender === l.name && !p.mezz && onIncome(p)))
    .filter((p): p is NonNullable<typeof p> => !!p)
    .map((p) => ({ name: p.lender, ltv: statedLtv(game, p, k).ltv }));
  const book = derive(game, `mk-book-${k}`, () => {
    const ls = cityLoanBook(game, parcels).filter((l) => l.klass === k && l.kind === "senior");
    const bal = ls.reduce((a, l) => a + l.balance, 0);
    return {
      n: ls.length, bal,
      watch: bal > 0 ? ls.filter((l) => l.status === "watch").reduce((a, l) => a + l.balance, 0) / bal : 0,
      dflt: bal > 0 ? ls.filter((l) => l.status === "default").reduce((a, l) => a + l.balance, 0) / bal : 0,
    };
  }, [parcels]);

  // ---- you
  const y = yourClass(game, parcels)[k];
  const ending = [0, 1, 2].map((yr) => {
    let s = 0, n = 0;
    for (const h of Object.values(game.holdings ?? {})) {
      const rec = resolveRec(parcels, game, h.bbl);
      if (!rec || rec.class !== k || h.groundLeased) continue;
      for (const t of h.tenants) if (Math.floor((t.endM - game.month) / 12) === yr) { s += t.sf; n++; }
    }
    return { s, n };
  });

  const sched3 = "0–12 · 13–24 · 25–36 mo";
  const bp = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(Math.round(v * 100))} bp`;

  return (
    <div className="mq-tab">
      <div className="mq-title">
        <span className="mt-swatch" style={{ background: `var(--cls-${k})` }} />{label}
        <span className="mt-ch"> · {bal.state}</span>
      </div>

      <Head name="Development"
        chart={land ? <ValueStack value={sp.value} land={land.psf} build={sp.build} /> : undefined}
        note="Stabilized value vs. total development cost, $/GSF">
        <Fig k="Land cost" v={land ? `$${land.psf.toFixed(0)}` : "—"} sub={land ? `$/BSF · ${land.n} sites` : "no feasible sites"}
          title="Median vacant-site value per buildable sf (sales comparison reconciled with residual)." />
        <Fig k="Residual land value" v={resid !== null ? `$${resid.toFixed(0)}` : "—"} sub="$/BSF"
          title="Stabilized value less development cost and developer's profit, per buildable sf. Median of sites with a positive residual." />
        <Fig k="Development cost" v={`$${sp.build.toFixed(0)}`} sub="$/GSF ex. land" title="Hard and soft costs incl. contingency, low-rise." />
        <Fig k="Stabilized value" v={`$${sp.value.toFixed(0)}`} sub="$/GSF"
          title={`NER $${net.toFixed(2)} × ${((1 - avail) * 100).toFixed(1)}% occupancy × rentable/gross ÷ ${cap.toFixed(2)}% cap rate.`} />
        <Fig k="Development spread" v={sp.spread === null ? "—" : bp(sp.spread)} good={sp.spread !== null && Math.round(sp.spread * 100) > 0}
          sub={sp.yoc !== null ? `YOC ${sp.yoc.toFixed(2)}%` : undefined} title="Untrended yield on cost (incl. land) less market cap rate." />
        {starts !== null && <Fig k="Pipeline YOC" v={`${starts.toFixed(2)}%`} sub="at construction start" title="Underwritten yield on cost (incl. land) of projects under construction, SF-weighted." />}
      </Head>

      <Head name="Supply"
        chart={<LineChart height={110} series={[
          { label: "availability", color: `var(--cls-${k})`, pts: [...availS, ...proj.map((v) => v * 100)] },
          { label: "direct vacancy", color: "#8b8370", dashed: true, pts: [...directS, ...proj.map(() => NaN)] },
        ]} yFmt={(v) => `${v.toFixed(1)}%`} split={availS.length} xLabels={[xl[0], `${START_YEAR + Math.floor((game.month + 36) / 12)}`]} />}
        note="Availability rate; dashed: direct vacancy. Forecast: scheduled deliveries at TTM absorption, no new starts.">
        <Fig k="Inventory" v={`${sf(stock)} sf`} />
        <Fig k="Availability" v={`${(avail * 100).toFixed(1)}%`} sub={`${bp(bal.availCh * 100)} Y/Y`}
          title={`Direct vacant plus sublease space. Direct vacancy ${((e.cityVac?.[k] ?? 0) * 100).toFixed(1)}%.`} />
        <Fig k="Under construction" v={`${sf(pipe)} sf`} sub={`${(pipe / Math.max(1, stock) * 100).toFixed(1)}% of inventory`} />
        <Fig k="Deliveries (TTM)" v={`${sf(e.completions12?.[k] ?? 0)} sf`} />
        <Fig k="Scheduled deliveries" v={sched.map((v) => sf(v)).join(" · ")} sub={sched3} />
        <Fig k="Months of supply" v={mos === null ? "—" : mos.toFixed(0)} sub={mos === null ? "negative absorption" : "(available + UC) ÷ monthly absorption"} />
      </Head>

      <Head name="Demand"
        chart={<BarChart groups={flows} yFmt={(v) => sf(v)} height={100} />}
        note="Annual net absorption (+) vs. deliveries (−), sf">
        <Fig k="Net absorption (TTM)" v={`${signed(abs12 / 1e3, 0)}k sf`} />
        <Fig k="Occupied inventory" v={`${sf(occ)} sf`} />
        {k !== "multifamily" && <Fig k="Tenants in market" v={seekers.length.toLocaleString()} sub={`${sf(seekSf)} sf of requirements`}
          title="Active tenant requirements: new, expanding and relocating firms." />}
        <Fig k="Demand by industry" v={<button type="button" className="mt-link mq-inline" onClick={openIndustries}>Industries →</button>} />
      </Head>

      <Head name="Leasing"
        chart={<LineChart height={100} series={[
          { label: "asking", color: `var(--cls-${k})`, pts: tail.map((h) => h.rent?.[k] ?? ask) },
          { label: "effective", color: "#7d8a96", dashed: true, pts: tail.map((h) => h.effRent?.[k] ?? h.rent?.[k] ?? ask) },
        ]} yFmt={(v) => `$${v.toFixed(0)}`} xLabels={xl} xAt={xAt} />}
        note="Asking vs. effective rent, $/sf/yr">
        <Fig k="Asking rent" v={`$${ask.toFixed(2)}`} sub={LEASE_BASIS[k].short} title={`$/sf/yr, ${LEASE_BASIS[k].long}.${e.rentWhy?.[k] ? `\n${e.rentWhy[k]}` : ""}`} />
        <Fig k="Effective rent" v={`$${eff.toFixed(2)}`} sub={`concessions ${((1 - eff / ask) * 100).toFixed(1)}%`} title="Asking rent net of free rent and TI, amortized over the term." />
        <Fig k="Net effective rent" v={`$${net.toFixed(2)}`} title="Effective rent less landlord-paid operating expenses and taxes." />
        {k !== "multifamily" && <Fig k="TI allowance" v={`$${tiLo.toFixed(2)}–${tiHi.toFixed(2)}`} sub="$/sf per lease year" />}
        {grades.length > 0 && <Fig k="Rent by building class" v={grades.map((g) => `${g.g} $${g.r.toFixed(0)}`).join(" · ")}
          title="Market rent by building class, SF-weighted over existing inventory." />}
      </Head>

      <Head name="Capital markets"
        chart={<LineChart height={100} series={[
          { label: "cap rate", color: `var(--cls-${k})`, pts: tail.map((h) => h.cap?.[k] ?? cap) },
          { label: "base rate", color: "#8a4b2a", dashed: true, pts: tail.map((h) => h.indexRate) },
        ]} yFmt={(v) => `${v.toFixed(1)}%`} xLabels={xl} xAt={xAt} />}
        note="Cap rate vs. base rate">
        <Fig k="Sales (TTM)" v={sales.n} sub={sales.n ? money(sales.vol) : undefined} />
        <Fig k="Median price" v={sales.n ? `$${sales.medPsf.toFixed(0)}/sf` : "—"} sub={sales.medPsfPrev ? `${signed((sales.medPsf / sales.medPsfPrev - 1) * 100, 0)}% Y/Y` : undefined} />
        <Fig k="Distressed sales" v={`${(sales.distShare * 100).toFixed(0)}%`} sub="of count" />
        <Fig k="Cap rate" v={`${cap.toFixed(2)}%`} title={capReadLine(e, k) ?? undefined} />
        <CapStack cap={cap} base={e.indexRate} debt={debtRate} />
      </Head>

      <Head name="Debt">
        <Fig k="Senior LTV" v={desks.length ? `${Math.round(Math.min(...desks.map((d) => d.ltv)) * 100)}–${Math.round(Math.max(...desks.map((d) => d.ltv)) * 100)}%` : "—"}
          sub={`${desks.length} lender${desks.length === 1 ? "" : "s"} quoting`} title={desks.map((d) => `${d.name}: ${Math.round(d.ltv * 100)}%`).join("\n")} />
        <Fig k="Senior debt outstanding" v={money(book.bal)} sub={`${book.n} loans`} />
        <Fig k="Watch list" v={`${(book.watch * 100).toFixed(1)}%`} sub="of balance" title="Performing loans on the watch list: covenant breach, cash sweep." />
        <Fig k="Delinquent" v={`${(book.dflt * 100).toFixed(1)}%`} sub="of balance" title="Non-performing or matured without refinancing." />
        <Fig k="Lenders" v={<button type="button" className="mt-link mq-inline" onClick={openBanks}>Banks →</button>} />
      </Head>

      <Head name="Your position">
        {y ? <>
          <Fig k="Owned" v={`${sf(y.sf)} sf`} sub={`${y.n} asset${y.n === 1 ? "" : "s"}`} />
          <Fig k="Availability" v={`${((1 - y.occ) * 100).toFixed(1)}%`} sub={`market ${(avail * 100).toFixed(1)}%`} />
          {y.rent !== null && <Fig k="In-place rent" v={`$${y.rent.toFixed(2)}`} sub={`${signed((y.rent / ask - 1) * 100, 0)}% to asking`} />}
          <Fig k="Lease expirations" v={ending.map((x) => sf(x.s)).join(" · ")} sub={`sf · ${sched3}`} />
          <Fig k="Holdings" v={<button type="button" className="mt-link mq-inline" onClick={openPortfolio}>Portfolio →</button>} />
        </> : <div className="mt-empty">No {lc} holdings.</div>}
      </Head>
    </div>
  );
}

/** Stabilized value against land plus development cost, $/GSF. */
function ValueStack({ value, land, build }: { value: number; land: number; build: number }) {
  const max = Math.max(value, land + build, 1);
  const W = 260, x = (v: number) => (v / max) * (W - 50);
  return (
    <svg width="100%" height="52" viewBox={`0 0 ${W} 52`} preserveAspectRatio="xMinYMid meet" role="img" aria-label="Stabilized value vs. total development cost">
      <text className="mt-ax-t" x={0} y={15}>value</text>
      <rect x={40} y={6} width={x(value)} height={12} className="mq-val" />
      <text className="mt-ax-t" x={44 + x(value)} y={15}>${value.toFixed(0)}</text>
      <text className="mt-ax-t" x={0} y={39}>cost</text>
      <rect x={40} y={30} width={x(land)} height={12} className="mq-land"><title>{`Land $${land.toFixed(0)}`}</title></rect>
      <rect x={40 + x(land)} y={30} width={x(build)} height={12} className="mq-build"><title>{`Hard + soft $${build.toFixed(0)}`}</title></rect>
      <text className="mt-ax-t" x={44 + x(land + build)} y={39}>${(land + build).toFixed(0)}</text>
    </svg>
  );
}

/** Cap rate as base rate plus risk premium; tick at the acquisition loan rate. */
function CapStack({ cap, base, debt }: { cap: number; base: number; debt?: number }) {
  const max = Math.max(cap, base, debt ?? 0) * 1.1;
  const W = 200, x = (v: number) => (v / max) * W;
  const prem = Math.round((cap - base) * 100);
  const t = `Cap rate ${cap.toFixed(2)}% = base rate ${base.toFixed(2)}% + ${prem} bp risk premium`
    + (debt !== undefined ? `. Acquisition loan rate ${debt.toFixed(2)}% (tick).` : ".");
  return (
    <div className="mq-fig" title={t}>
      <span className="mt-k">Risk premium</span>
      <svg width={W} height="16" viewBox={`0 0 ${W} 16`} role="img" aria-label={t}>
        <rect x={0} y={4} width={x(Math.min(base, cap))} height={8} className="mq-base" />
        {cap > base && <rect x={x(base)} y={4} width={x(cap - base)} height={8} className="mq-spread" />}
        {debt !== undefined && <line x1={x(debt)} x2={x(debt)} y1={0} y2={16} className="mq-debt" />}
      </svg>
      <span className="mq-sub">{prem >= 0 ? "+" : "−"}{Math.abs(prem)} bp over base {base.toFixed(2)}%</span>
    </div>
  );
}
