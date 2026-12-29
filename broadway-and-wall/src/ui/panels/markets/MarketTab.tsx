/**
 * ONE MARKET'S PAGE (ui-revamp/MARKETS_PLAN.md, M4): the order a broker's
 * quarterly report uses. Each head is one row of figures and at most one
 * chart. "Availability" (vacant plus sublet) is the headline measure
 * everywhere; direct vacancy and sublet space are the rows under it.
 *
 * EVERY FIGURE, AND WHERE IT COMES FROM:
 *   Leasing and  econ.rentIdx, effRentIdx, value.ts netEquivalentRent,
 *   development  leasing.ts marketTiPsfYr, rent by grade (value.ts
 *                marketRentPsfYr over the standing stock); build cost
 *                (dev.ts classBuildCostPsf), value and spread (Today's
 *                spreadOf; land enters the spread but is shown on Markets ›
 *                Land), what the schemes under way started at (cityJobs yoc);
 *                charts: history.rent and history.effRent; history.rent
 *                against history.costIdx, both rebased to 100
 *   Supply and   econ.stock, econ.occupied, econ.pipeline, history.abs and
 *   demand       history.comp over the last twelve months (econ.absorb12 and
 *                completions12 are fading paces, not a year's sum), space.ts
 *                monthsOfSupply and deliverySchedule, econ.seekers; charts:
 *                history.stock against
 *                history.occupied; history.abs
 *                against history.comp
 *   Capital mkts comps.ts salesYear(k), econ.capRate, econ.indexRate,
 *                econ.capRead.debt; chart: history.cap against history.indexRate
 *   Debt         each open desk's income loan for the class (debt.ts statedLtv
 *                with the class), the town's loan book on the class
 *                (loanbook.ts cityLoanBook: balance, watch, default)
 *   Your position the player's holdings of the class (occupancyRead, the rolls)
 */
import type { ReactNode } from "react";
import { useStore } from "@/state/store";
import type { BuiltClass, GameState } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { rentableArea } from "@/citygen/stock.mjs";
import { START_YEAR } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { SECTOR_LABEL, CITY_STOCK } from "@/shared/market";
import { availability, deliverySchedule, monthsOfSupply, marketBalance } from "@/iface/gen/space";
import { withReadStatus } from "@/iface/runtime";
import { resolveRec, marketRentPsfYr, initialCondition, scoreParts, buildingGrade } from "@/iface/gen/value";
import { marketTiPsfYr } from "@/iface/gen/leasing";
import { salesYear } from "@/iface/gen/comps";
import { cityLoanBook } from "@/iface/gen/loanbook";
import { LineChart, BarChart, type BarGroup } from "@/ui/Chart";
import { lenderQuote } from "@/ui/lenderQuote";
import { derive } from "@/ui/derive";
import { Gloss } from "@/ui/Glossary";
import Fold from "@/ui/Fold";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import { spreadOf } from "./Today";
import { useVacantLots } from "./vacantLots";
import { yourClass, startsAtFigure } from "./Today";
import "./today.css";
import { useNativeReads } from "@/state/nativeReads";
import { signedAhead } from "@/ui/econView";

const sf = (v: number) => {
  const a = Math.abs(v);
  return a >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : a >= 1e3 ? `${Math.round(v / 1e3)}k` : `${Math.round(v)}`;
};
const money = (v: number) => (Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`);
const signed = (v: number, dp: number) => { const r = Number(v.toFixed(dp)); return r === 0 ? (0).toFixed(dp) : `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(dp)}`; };
/** A signed square footage in full, so the year's total here is the one the Record page prints. */
const feet = (v: number) => `${v < 0 ? "−" : v > 0 ? "+" : ""}${Math.abs(Math.round(v)).toLocaleString()} sf`;
const SPAN_M = 240;

/** A figure: label, value and an optional short detail. */
function Fig({ k, v, sub, good, late, i }: { k: ReactNode; v: ReactNode; sub?: ReactNode; good?: boolean; late?: string; i?: boolean }) {
  return (
    <tr className={late ? "mt-late" : undefined} title={late}>
      <td className={i ? "i" : undefined}>{k}</td>
      <td className={"n" + (good ? " pos" : "")}>{v}</td>
      <td>{sub}</td>
    </tr>
  );
}

/** `more`: the rows behind a "More", for who wants the working. */
function Head({ name, children, more, charts = [], foot }: { name: string; children: ReactNode; more?: ReactNode; charts?: { title: string; chart: ReactNode }[]; foot?: ReactNode }) {
  return (
    <section className={"mq-head" + (charts.length ? " mq-head-chart" : "")}>
      <div>
        <table className="tb"><thead><tr><th colSpan={3}>{name}</th></tr></thead><tbody>{children}</tbody></table>
        {more && <details className="more-fold"><summary>More</summary><table className="tb"><tbody>{more}</tbody></table></details>}
        {foot}
      </div>
      {charts.length > 0 && (
        <div className="mq-chart">
          {charts.map((c, i) => <div key={i} className={i ? "mq-chart-next" : undefined}><div className="tb-h">{c.title}</div>{c.chart}</div>)}
        </div>
      )}
    </section>
  );
}

/** Market rent by building grade over the standing stock of the class, $/sf/yr. */
function gradeRents(game: GameState, parcels: ParcelTable, k: BuiltClass) {
  const { value, placeholder } = derive(game, `mk-grades-${k}`, () => withReadStatus(() => {
    const acc: Record<string, { sf: number; r: number }> = {};
    for (const bbl of Object.keys(parcels)) {
      const rec = resolveRec(parcels, game, bbl);
      if (!rec || rec.class !== k || !(rec.bldgArea > 0)) continue;
      const gr = buildingGrade(scoreParts(rec, game.econ).score);
      const a = (acc[gr] ??= { sf: 0, r: 0 });
      a.sf += rec.bldgArea; a.r += marketRentPsfYr(rec, game.econ, initialCondition(rec)) * rec.bldgArea;
    }
    return (["C", "B", "A", "Trophy"] as const).filter((g) => acc[g]?.sf > 0).map((g) => ({ g, r: acc[g].r / acc[g].sf }));
  }), [parcels]);
  // (a building the engine has not answered for yet reads as class Trophy at $0)
  return placeholder ? [] : value.filter((g) => g.r > 0);
}

export function MarketTab({ k, all, openIndustries, openPortfolio, openBanks }: {
  k: BuiltClass; all?: boolean; openIndustries: () => void; openPortfolio: () => void; openBanks: () => void;
}) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const bbls = useStore((s) => s.bbls);
  const e = game.econ;
  const hist = e.history ?? [];
  const tail = all ? hist : hist.slice(-SPAN_M);
  const from = tail[0]?.q ?? game.month, yearOf = (q: number) => START_YEAR + Math.floor(q / 12);
  const xl: [string, string] = yearOf(from) === yearOf(game.month) ? [monthLabel(from), monthLabel(game.month)] : [`${yearOf(from)}`, `${yearOf(game.month)}`];
  const xAt = (i: number) => monthLabel(tail[i]?.q ?? 0);
  // the indexed chart starts at month 1: month 0 is the generator's opening stamp
  const tail1 = tail[0]?.q === 0 ? tail.slice(1) : tail;
  const label = SECTOR_LABEL[k];

  // ---- development
  const { lots, title: lateTitle } = useVacantLots(game, parcels, bbls);
  const land = lots?.psf[k];
  const sp = spreadOf(e, k, land?.psf ?? null);
  const starts = startsAtFigure(game, k);

  // ---- supply
  const stock = e.stock?.[k] ?? CITY_STOCK[k];
  // Before the first retirement pass the engine has not stamped offMapSf.
  // Measure the opening parcels once, without per-deed bridge calls.
  const offMap = e.offMapSf?.[k] ?? (game.month === 0 ? derive(game, `opening-off-map-${k}`, () => {
    let mapped = 0;
    for (const r of Object.values(parcels)) {
      const share = r.mix ? r.mix[k] ?? 0 : Number(r.class === k);
      if (share) mapped += rentableArea(r.bldgArea, r.floors) * share;
    }
    return Math.max(0, stock - mapped);
  }, [parcels]) : 0);
  const pipe = e.pipeline?.[k] ?? 0;
  const avail = availability(e, k);
  const bal = marketBalance(e, k);
  const mos = monthsOfSupply(e, k);
  const sched = deliverySchedule(e, game.month, 3)[k];

  // ---- demand
  const year = hist.slice(-12);
  const abs12 = year.reduce((a, h) => a + (h.abs?.[k] ?? 0), 0);
  const comp12 = year.reduce((a, h) => a + (h.comp?.[k] ?? 0), 0);
  const pace = e.absorb12?.[k] ?? 0;
  const occ = e.occupied?.[k] ?? stock * (1 - (e.cityVac?.[k] ?? 0));
  const ahead = signedAhead(game);
  const seekers = (e.seekers ?? []).filter((x) => x.use === k && !ahead.has(x.fid));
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
  const read = e.capRead?.[k];
  const debtRate = read?.debt;
  const direct = e.cityVac?.[k];

  // ---- debt
  const desks = (game.lenders ?? []).flatMap((l) => { const q = lenderQuote(game, l, k); return q ? [{ name: l.name, ltv: q.ltv }] : []; });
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

  const in3 = "sf in years 1, 2, 3";
  // no line to draw before the second month; one note stands in for every chart
  const charts = tail1.length >= 2;
  const link = (t: string, go: () => void) => <button type="button" className="tb-link tb-more" onClick={go}>{t}</button>;

  return (
    <div className="mq-tab">
      <div className="mq-title">
        <span className="mt-swatch" style={{ background: `var(--cls-${k})` }} />{label}: {bal.state}
      </div>
      <KeyFigures items={[
        { label: "Asking rent", value: `$${ask.toFixed(2)}/sf` },
        { label: "Availability", value: `${(avail * 100).toFixed(1)}%`, note: hist.length > 12 && `${signed(bal.availCh * 100, 1)} pts in 1 yr` },
        { label: "Cap rate", value: `${cap.toFixed(2)}%` },
        sp.spread !== null && { label: "Development spread", value: `${signed(sp.spread * 100, 0)} bps`, note: "Yield on cost less cap rate", exact: lateTitle },
      ]} />
      {!charts && <div className="mt-empty">Charts start after 2 months</div>}

      <Head name="Rent and development"
        more={<>
        <Fig k={<Gloss term="asking rent">Asking rent</Gloss>} v={`$${ask.toFixed(2)}/sf`} sub={k === "office" ? "Full service, base-year stop" : k === "multifamily" ? "Gross" : <Gloss term="NNN">NNN</Gloss>} />
        <Fig k="Net rent" v={`$${net.toFixed(2)}/sf`} sub="After OpEx and real estate taxes the landlord pays" />
        {k !== "multifamily" && <Fig k={<Gloss term="TI">TI</Gloss>} v={`$${tiLo.toFixed(2)} to $${tiHi.toFixed(2)}/sf`} sub="Per lease year" />}
        {grades.map((g) => <Fig key={g.g} k={g.g === "Trophy" ? "Effective rent, Trophy" : `Effective rent, class ${g.g}`} v={`$${g.r.toFixed(0)}/sf`} i />)}
        <Fig k="Stabilized value" v={`$${sp.value.toFixed(0)}/sf`} sub={`At ${((1 - avail) * 100).toFixed(1)}% leased, ${cap.toFixed(2)}% cap`} />
        {starts !== null && <Fig k="Yield on cost, projects under way" v={`${starts.toFixed(2)}%`} sub="Projected at start" />}
        </>}
        charts={!charts ? [] : [
          { title: "Rent, per sf a year",
            chart: <LineChart height={96} series={[
              { label: "asking", color: `var(--cls-${k})`, pts: tail.map((h) => h.rent?.[k] ?? ask) },
              { label: "effective", color: "#7d8a96", dashed: true, pts: tail.map((h) => h.effRent?.[k] ?? h.rent?.[k] ?? ask) },
            ]} yFmt={(v) => `$${v.toFixed(Number.isInteger(v) ? 0 : 2)}`} xLabels={xl} xAt={xAt} /> },
          { title: "Asking rent vs construction cost, start = 100",
            chart: <LineChart height={110} toggle series={[
              { label: "asking rent", color: `var(--cls-${k})`, pts: rebase(tail1.map((h) => h.rent?.[k] ?? NaN)) },
              { label: "construction cost", color: "#b07f1e", dashed: true, pts: rebase(tail1.map((h) => h.costIdx ?? NaN)) },
            ]} yFmt={(v) => v.toFixed(0)} xLabels={[monthLabel(tail1[0]?.q ?? 0), xl[1]]} xAt={(i) => monthLabel(tail1[i]?.q ?? 0)} /> },
        ]}>
        <Fig k={<Gloss term="effective rent">Effective rent</Gloss>} v={`$${eff.toFixed(2)}/sf`} sub={k === "multifamily" ? `Leases signed in the last 6 months, ${Math.abs(eff / ask - 1) < 0.0005 ? "at" : `${(Math.abs(eff / ask - 1) * 100).toFixed(1)}% ${eff > ask ? "above" : "below"}`} today's asking rent` : `${((1 - eff / ask) * 100).toFixed(1)}% concessions`} />
        <Fig k="Construction cost" v={`$${sp.build.toFixed(0)}/sf`} sub="Low-rise, without land" />
        <Fig k="Land" late={lateTitle} v={land ? `$${land.psf.toFixed(0)}/sf` : lots ? "None" : ""} sub={land ? `As appraised in January, per buildable sf, middle half $${land.lo.toFixed(0)} to $${land.hi.toFixed(0)}, ${land.n} lot${land.n === 1 ? "" : "s"}` : undefined} />
        <Fig k={<Gloss term="yield on cost">Yield on cost</Gloss>} late={lateTitle} v={sp.yoc !== null ? `${sp.yoc.toFixed(2)}%` : ""} sub="Before loan interest and leasing costs" />
      </Head>

      <Head name="Supply and demand" foot={link("Demand by industry", openIndustries)}
        more={<>
        <Fig k="Inventory" v={`${sf(stock)} sf`} sub={offMap > 1 ? `${sf(offMap)} outside the map, not for sale` : undefined} />
        <Fig k="Occupied" v={`${sf(occ)} sf`} />
        {direct !== undefined && <Fig k="Direct vacancy" v={`${(direct * 100).toFixed(1)}%`} i />}
        {direct !== undefined && <Fig k={<Gloss term="sublet">Sublet</Gloss>} v={`${(Math.max(0, avail - direct) * 100).toFixed(1)}%`} i />}
        <Fig k="Scheduled deliveries" v={sched.map((v) => sf(v)).join(", ")} sub={in3} />
        </>}
        charts={!charts ? [] : [
          { title: "Inventory and occupied space, sf",
            chart: <LineChart height={96} toggle series={[
              { label: "inventory", color: "#8b8370", pts: tail.map((h) => h.stock?.[k] ?? NaN) },
              { label: "occupied", color: `var(--cls-${k})`, pts: tail.map((h) => h.occupied?.[k] ?? NaN) },
            ]} yFmt={(v) => sf(v)} xLabels={xl} xAt={xAt} /> },
          { title: "Net absorption, and deliveries below the line, sf a year",
            chart: <BarChart groups={flows} yFmt={(v) => sf(v)} height={90} /> },
        ]}>
        <Fig k={<><Gloss term="absorption">Net absorption</Gloss>, 12 mo</>} v={feet(abs12)} />
        <Fig k="Deliveries, 12 mo" v={`${Math.round(comp12).toLocaleString()} sf`} />
        <Fig k="Under construction" v={`${sf(pipe)} sf`} sub={`${(pipe / Math.max(1, stock) * 100).toFixed(1)}% of inventory`} />
        <Fig k={<Gloss term="months of supply">Months of supply</Gloss>} v={mos === null ? "" : mos > 120 ? "Over 120" : mos.toFixed(0)} sub={mos !== null ? "Available and under construction, at recent absorption" : pace < 0 ? "Recent absorption is negative" : pace > 0 ? undefined : "No absorption yet"} />
        {k !== "multifamily" && <Fig k="Tenants in the market" v={seekers.length.toLocaleString()} sub={`${sf(seekSf)} sf required`} />}
      </Head>

      <Head name="Sales and pricing"
        more={<>
        <Fig k="Cap rate spread" v={`${signed((cap - e.indexRate) * 100, 0)} bps`} sub={`Over ${e.indexRate.toFixed(2)}% base rate`} />
        {debtRate !== undefined && <Fig k="Buyer loan rate" v={`${debtRate.toFixed(2)}%`} />}
        {read?.bidAsk !== undefined && !!read.win && <Fig k="Bid-ask gap" v={`${(read.bidAsk * 100).toFixed(0)} bps`} />}
        </>}
        charts={!charts ? [] : [{ title: "Cap rate and base rate", chart: <LineChart height={100} series={[
          { label: "cap rate", color: `var(--cls-${k})`, pts: tail.map((h) => h.cap?.[k] ?? cap) },
          { label: "base rate", color: "#8a4b2a", dashed: true, pts: tail.map((h) => h.indexRate) },
        ]} yFmt={(v) => `${v.toFixed(1)}%`} xLabels={xl} xAt={xAt} /> }]}>
        <Fig k="Sales, 12 mo" v={sales.n} sub={sales.n ? money(sales.vol) : undefined} />
        {sales.n > 0 && <Fig k="Median price" v={`$${sales.medPsf.toFixed(0)}/sf`} sub={sales.medPsfPrev ? `${signed((sales.medPsf / sales.medPsfPrev - 1) * 100, 0)}% in 1 yr` : undefined} />}
        {sales.n > 0 && <Fig k="Forced sales" v={`${(sales.distShare * 100).toFixed(0)}%`} />}
        <Fig k={<Gloss term="cap rate">Cap rate</Gloss>} v={`${cap.toFixed(2)}%`}
          sub={!read ? undefined : !read.win ? "No sales or offers in 3 yr" : `${read.trades ? `${read.trades} sale${read.trades === 1 ? "" : "s"}` : "Offers only"} in ${read.win} mo, middle half ${read.p25.toFixed(1)}% to ${read.p75.toFixed(1)}%`} />
      </Head>

      <Fold id="markets:debt" title="Debt" summary={`${(book.dflt * 100).toFixed(1)}% in default`}>
      <Head name="Loans on this market" foot={link("Lenders and rates", openBanks)}>
        {desks.length === 0 ? <Fig k="Max LTV" v="No lenders" /> : desks.map((d) => <Fig key={d.name} k={<>Max <Gloss term="LTV">LTV</Gloss>, {d.name}</>} v={`${Math.round(d.ltv * 100)}%`} />)}
        <Fig k="Mortgages outstanding" v={money(book.bal)} sub={`${book.n.toLocaleString()} loan${book.n === 1 ? "" : "s"}`} />
        <Fig k="In breach, still paying" v={`${(book.watch * 100).toFixed(1)}%`} />
        <Fig k="In default" v={`${(book.dflt * 100).toFixed(1)}%`} />
      </Head>
      </Fold>

      <Head name="Your portfolio" foot={y ? link("Portfolio", openPortfolio) : undefined}>
        {y ? <>
          <Fig k="Owned" v={`${sf(y.sf)} sf`} sub={`${y.n} building${y.n === 1 ? "" : "s"}`} />
          <Fig k="Vacancy" v={`${((1 - y.occ) * 100).toFixed(1)}%`} />
          {y.rent !== null && <Fig k="In-place rent" v={`$${y.rent.toFixed(2)}/sf`} sub={y.mkt ? `${Math.abs((y.rent / y.mkt - 1) * 100).toFixed(0)}% ${y.rent <= y.mkt ? "below" : "above"} market` : undefined} />}
          <Fig k="Lease expirations" v={ending.map((x) => sf(x.s)).join(", ")} sub={in3} />
        </> : <tr><td colSpan={3}>None owned</td></tr>}
      </Head>
    </div>
  );
}

/** A series over its first finite value, ×100. */
function rebase(v: number[]): number[] {
  const b = v.find((x) => Number.isFinite(x) && x > 0);
  return b ? v.map((x) => (Number.isFinite(x) ? (x / b) * 100 : NaN)) : v.map(() => NaN);
}
