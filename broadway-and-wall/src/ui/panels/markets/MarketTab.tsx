/**
 * ONE MARKET'S PAGE (ui-revamp/MARKETS_PLAN.md, M4): the order a broker's
 * quarterly report uses. Each head is one row of figures and at most one
 * chart. "Availability" (vacant plus sublet) is the headline measure
 * everywhere, printed as "Vacant" with what it counts on hover.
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
import { resolveRec, marketRentPsfYr, initialCondition, scoreParts, buildingGrade } from "@/iface/gen/value";
import { LEASE_BASIS } from "@/shared/value";
import { marketTiPsfYr } from "@/iface/gen/leasing";
import { salesYear } from "@/iface/gen/comps";
import { cityLoanBook } from "@/iface/gen/loanbook";
import { statedLtv, onIncome } from "@/iface/gen/debt";
import { PRODUCTS } from "@/shared/debt";
import { stayingPower } from "@/iface/gen/lenders";
import { LineChart, BarChart, type BarGroup } from "@/ui/Chart";
import { derive } from "@/ui/derive";
import { capTitle, plain, spreadOf } from "./Today";
import { useVacantLots } from "./vacantLots";
import { yourClass, startsAtFigure } from "./Today";
import "./today.css";
import { useNativeReads } from "@/state/nativeReads";

const sf = (v: number) => {
  const a = Math.abs(v);
  return a >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : a >= 1e3 ? `${Math.round(v / 1e3)}k` : `${Math.round(v)}`;
};
const money = (v: number) => (Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`);
const signed = (v: number, dp: number) => { const r = Number(v.toFixed(dp)); return r === 0 ? (0).toFixed(dp) : `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(dp)}`; };
/** A signed square footage in full, so the year's total here is the one the Record page prints. */
const feet = (v: number) => `${v < 0 ? "−" : v > 0 ? "+" : ""}${Math.abs(Math.round(v)).toLocaleString()} sf`;
const SPAN_M = 240;

/** The market's state (space.ts marketBalance) in a sentence, on hover. */
const STATE_NOTE: Record<string, string> = {
  "acute shortage": "Rents are rising fast and there is less space to let than a year ago.",
  "landlord's market": "Rents are rising or space is getting scarcer. Landlords can ask for more and give less away.",
  balanced: "Neither side has the upper hand. Rents move about as fast as prices do.",
  "tenant's market": "Rents are slipping or empty space is piling up. Tenants can ask for free months and fit-out money.",
  glut: "Far more space than tenants. Rents are falling and empty space takes long to let.",
};

/** A figure: label, value, an optional small line under it, and the hover. */
function Fig({ k, v, sub, title, good, late }: { k: string; v: ReactNode; sub?: ReactNode; title?: string; good?: boolean; late?: string }) {
  return (
    <div className={"mq-fig" + (late ? " mt-late" : "")} title={late ?? title}>
      <span className="mt-k">{k}</span>
      <span className={"mq-v" + (good ? " mt-good" : "")}>{v}</span>
      {sub !== undefined && <span className="mq-sub">{sub}</span>}
    </div>
  );
}

function Head({ name, children, chart, note, charts }: { name: string; children: ReactNode; chart?: ReactNode; note?: ReactNode; charts?: { chart: ReactNode; note: ReactNode }[] }) {
  const all = charts ?? (chart ? [{ chart, note }] : []);
  return (
    <section className={"mq-head" + (all.length ? " mq-head-chart" : "")}>
      <h3 className="mq-h">{name}</h3>
      <div className="mq-figs">{children}</div>
      {all.length > 0 && (
        <div className="mq-chart">
          {all.map((c, i) => <div key={i} className={i ? "mq-chart-next" : undefined}>{c.chart}{c.note && <div className="mt-ch mq-note">{c.note}</div>}</div>)}
        </div>
      )}
    </section>
  );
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
  const lc = label.toLowerCase();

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
    .map((l) => PRODUCTS.find((p) => p.lender === l.name && !p.mezz && onIncome(p) && (!p.classes || p.classes.includes(k))))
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

  const in3 = "sf in year 1 · 2 · 3";
  const yearly = "Within 12 months, in months 13 to 24, and in months 25 to 36.";
  // no line to draw before the second month; one note stands in for every chart
  const charts = tail1.length >= 2;

  return (
    <div className="mq-tab">
      <div className="mq-title">
        <span className="mt-swatch" style={{ background: `var(--cls-${k})` }} />{label}
        <span className="mt-ch" title={STATE_NOTE[bal.state]}> · {bal.state}</span>
      </div>
      {!charts && <div className="mt-empty">Charts start after a few months.</div>}

      <Head name="Leasing and development"
        charts={!charts ? [] : [
          { chart: <LineChart height={96} series={[
              { label: "asking", color: `var(--cls-${k})`, pts: tail.map((h) => h.rent?.[k] ?? ask) },
              { label: "market", color: "#7d8a96", dashed: true, pts: tail.map((h) => h.effRent?.[k] ?? h.rent?.[k] ?? ask) },
            ]} yFmt={(v) => `$${v.toFixed(Number.isInteger(v) ? 0 : 2)}`} xLabels={xl} xAt={xAt} />,
            note: "Asking rent and market rent, $ a year per sf" },
        ]}>
        <Fig k="Asking rent" v={`$${ask.toFixed(2)}`} sub={BASIS_WORD[LEASE_BASIS[k].short] ?? LEASE_BASIS[k].short} title={`$ a year per sf, ${LEASE_BASIS[k].long}.${e.rentWhy?.[k] ? `\n${plain(e.rentWhy[k]!)}` : ""}`} />
        <Fig k="Market rent" v={`$${eff.toFixed(2)}`} sub={`${((1 - eff / ask) * 100).toFixed(1)}% given away`} title="What leases really sign at: the asking rent less free months and fit-out money, spread over the lease." />
        <Fig k="Net rent" v={`$${net.toFixed(2)}`} title="Market rent less the running costs and property tax the landlord pays." />
        {k !== "multifamily" && <Fig k="Fit-out" v={`$${tiLo.toFixed(2)} to $${tiHi.toFixed(2)}`} sub="per sf for each lease year" title="What landlords pay towards fitting out a new tenant's space. A five-year lease gets five times this." />}
        {grades.length > 0 && <Fig k="Rent by building class" v={grades.map((g) => `${g.g} $${g.r.toFixed(0)}`).join(" · ")}
          title="The market rent, after free months and fit-out, in each quality of building. A Trophy or class A building is the best, class C the oldest and plainest." />}
        <Fig k="Build cost" v={`$${sp.build.toFixed(0)}`} sub="per sf, without land" title="What a new low-rise costs for each sf of building, with design, fees and a reserve." />
        <Fig k="Worth once let" v={`$${sp.value.toFixed(0)}`} sub="per sf of building"
          title={`What a new building is worth when it is let: $${net.toFixed(2)} net rent × ${((1 - avail) * 100).toFixed(1)}% let × the share of the floor you can rent out ÷ the ${cap.toFixed(2)}% cap rate.`} />
        <Fig k="Yield over cap" late={lateTitle} v={!lots ? "…" : sp.spread === null ? "—" : `${signed(sp.spread, 1)} pts`} good={sp.spread !== null && Number(sp.spread.toFixed(1)) > 0}
          sub={sp.yoc !== null ? `earns ${sp.yoc.toFixed(2)}% on cost` : undefined} title="What a new building earns a year on its cost, land included, less the cap rate. The cost is before loan interest and leasing costs, which the Build desk also counts. Above zero, building is worth more than it costs. Land prices are on the Land tab." />
        {starts !== null && <Fig k="Now going up" v={`${starts.toFixed(2)}%`} sub="on cost, when work began" title="What the builders of today's building sites expected to earn a year on their cost, land included, when work began." />}
        {charts && <div className="mq-inline-chart">
          <span className="mt-k">Asking rent against building cost</span>
          <LineChart height={110} toggle series={[
              { label: "asking rent", color: `var(--cls-${k})`, pts: rebase(tail1.map((h) => h.rent?.[k] ?? NaN)) },
              { label: "building cost", color: "#b07f1e", dashed: true, pts: rebase(tail1.map((h) => h.costIdx ?? NaN)) },
            ]} yFmt={(v) => v.toFixed(0)} xLabels={[monthLabel(tail1[0]?.q ?? 0), xl[1]]} xAt={(i) => monthLabel(tail1[i]?.q ?? 0)} />
          <div className="mt-ch mq-note">Both start at 100 in the first month shown. When rent pulls ahead of cost, building pays better.</div>
        </div>}
      </Head>

      <Head name="Supply and demand"
        charts={!charts ? [] : [
          { chart: <LineChart height={96} toggle series={[
              { label: "all space", color: "#8b8370", pts: tail.map((h) => h.stock?.[k] ?? NaN) },
              { label: "occupied", color: `var(--cls-${k})`, pts: tail.map((h) => h.occupied?.[k] ?? NaN) },
            ]} yFmt={(v) => sf(v)} xLabels={xl} xAt={xAt} />,
            note: "All space and occupied space, sf. The gap between the lines is empty. Vacant also counts space tenants are subletting." },
          { chart: <BarChart groups={flows} yFmt={(v) => sf(v)} height={90} />,
            note: "Each year, sf: net absorption (first bar) and new space opened (second bar, drawn downwards)" },
        ]}>
        <Fig k="All space" v={`${sf(stock)} sf`}
          sub={offMap > 1 ? `${sf(stock - offMap)} on the map · ${sf(offMap)} off it` : undefined}
          title="Every building of this type in the region. Only the ones on the map can be bought." />
        <Fig k="Occupied" v={`${sf(occ)} sf`} />
        <Fig k="Vacant" v={`${(avail * 100).toFixed(1)}%`} sub={hist.length > 12 ? `${signed(bal.availCh * 100, 1)} pts in a year` : undefined}
          title={`Space to let as a share of all space. ${((e.cityVac?.[k] ?? 0) * 100).toFixed(1)}% stands empty; tenants are subletting the rest.`} />
        <Fig k="Net absorption, last 12 mo" v={feet(abs12)} title="Space tenants took less space they gave up over the last twelve months. Below zero, they gave up more than they took." />
        <Fig k="New space, last 12 mo" v={`${Math.round(comp12).toLocaleString()} sf`} title="Space in buildings that opened over the last twelve months." />
        <Fig k="Under construction" v={`${sf(pipe)} sf`} sub={`${(pipe / Math.max(1, stock) * 100).toFixed(1)}% of all space`} />
        <Fig k="New space coming" v={sched.map((v) => sf(v)).join(" · ")} sub={in3} title={yearly} />
        <Fig k="Months of supply" v={mos === null ? "—" : mos.toFixed(0)} sub={mos !== null ? "to fill it at the recent pace" : pace < 0 ? "tenants are giving up space" : "no space taken yet"}
          title="How many months tenants would need to fill the space that is to let and being built, at the pace they have been taking it lately." />
        {k !== "multifamily" && <Fig k="Tenants looking" v={seekers.length.toLocaleString()} sub={`for ${sf(seekSf)} sf in all`}
          title="New firms, growing firms and firms that want to move." />}
        <Fig k="Demand by industry" v={<button type="button" className="mt-link mq-inline" onClick={openIndustries}>Industries →</button>} />
      </Head>

      <Head name="Sales and prices"
        chart={charts && <LineChart height={100} series={[
          { label: "cap rate", color: `var(--cls-${k})`, pts: tail.map((h) => h.cap?.[k] ?? cap) },
          { label: "base rate", color: "#8a4b2a", dashed: true, pts: tail.map((h) => h.indexRate) },
        ]} yFmt={(v) => `${v.toFixed(1)}%`} xLabels={xl} xAt={xAt} />}
        note="Cap rate and base rate">
        <Fig k="Sales, last 12 mo" v={sales.n} sub={sales.n ? money(sales.vol) : undefined} />
        <Fig k="Median price" v={sales.n ? `$${sales.medPsf.toFixed(0)}/sf` : "—"} sub={sales.medPsfPrev ? `${signed((sales.medPsf / sales.medPsfPrev - 1) * 100, 0)}% in a year` : undefined} title="Half of the buildings sold for more than this, half for less." />
        <Fig k="Forced sales" v={sales.n ? `${(sales.distShare * 100).toFixed(0)}%` : "—"} sub={sales.n ? "of those sales" : undefined} title="Sold by a lender, or because the owner could not pay." />
        <Fig k="Cap rate" v={`${cap.toFixed(2)}%`} title={capTitle(e, k)} />
        <CapStack cap={cap} base={e.indexRate} debt={debtRate} />
      </Head>

      <Head name="Debt">
        <Fig k="Mortgage size (LTV)" v={desks.length ? `${Math.round(Math.min(...desks.map((d) => d.ltv)) * 100)}% to ${Math.round(Math.max(...desks.map((d) => d.ltv)) * 100)}%` : "—"}
          sub={`of value · ${desks.length} lender${desks.length === 1 ? "" : "s"} lending`} title={`The most each lender offers on a full, stable building:\n${desks.map((d) => `${d.name}: ${Math.round(d.ltv * 100)}% of value`).join("\n")}`} />
        <Fig k="Mortgages in town" v={money(book.bal)} sub={`${book.n.toLocaleString()} loan${book.n === 1 ? "" : "s"}`} title="What is still owed on every first mortgage on this type of building." />
        <Fig k="At risk" v={`${(book.watch * 100).toFixed(1)}%`} sub="of what is owed" title="Loans still being paid that have broken one of their terms, so the lender is watching them or holding the building's cash." />
        <Fig k="In default" v={`${(book.dflt * 100).toFixed(1)}%`} sub="of what is owed" title="Loans that are not being paid, or that fell due and were not repaid." />
        <Fig k="Lenders" v={<button type="button" className="mt-link mq-inline" onClick={openBanks}>Lenders and rates →</button>} />
      </Head>

      <Head name="Your position">
        {y ? <>
          <Fig k="Owned" v={`${sf(y.sf)} sf`} sub={`${y.n} building${y.n === 1 ? "" : "s"}`} />
          <Fig k="Vacant" v={`${((1 - y.occ) * 100).toFixed(1)}%`} sub={`market ${(avail * 100).toFixed(1)}%`} />
          {y.rent !== null && <Fig k="Rent tenants pay" v={`$${y.rent.toFixed(2)}`} sub={`${Math.abs((y.rent / ask - 1) * 100).toFixed(0)}% ${y.rent <= ask ? "under" : "over"} asking rent`} title="What your tenants pay a year for each sf, on average." />}
          <Fig k="Leases ending" v={ending.map((x) => sf(x.s)).join(" · ")} sub={in3} title={yearly} />
          <Fig k="Your buildings" v={<button type="button" className="mt-link mq-inline" onClick={openPortfolio}>Portfolio →</button>} />
        </> : <div className="mt-empty">You own no {lc} buildings.</div>}
      </Head>
    </div>
  );
}

/** A series over its first finite value, ×100. */
function rebase(v: number[]): number[] {
  const b = v.find((x) => Number.isFinite(x) && x > 0);
  return b ? v.map((x) => (Number.isFinite(x) ? (x / b) * 100 : NaN)) : v.map(() => NaN);
}

/** Who pays the running costs under this market's leases, said before the trade's word for it. */
const BASIS_WORD: Record<string, string> = {
  "full-service": "running costs included", gross: "running costs included", NNN: "tenant pays running costs",
};

/** Cap rate as base rate plus risk premium; tick at the acquisition loan rate. */
function CapStack({ cap, base, debt }: { cap: number; base: number; debt?: number }) {
  const max = Math.max(cap, base, debt ?? 0) * 1.1;
  const W = 200, x = (v: number) => (v / max) * W;
  const t = `Buyers want ${Math.abs(cap - base).toFixed(2)} points ${cap >= base ? "more" : "less"} than the ${base.toFixed(2)}% base rate for the risk of owning a building: a ${cap.toFixed(2)}% cap rate.`
    + (debt !== undefined ? ` The tick is what buyers' loans cost, ${debt.toFixed(2)}%.` : "");
  return (
    <div className="mq-fig" title={t}>
      <span className="mt-k">Risk premium</span>
      <svg width={W} height="16" viewBox={`0 0 ${W} 16`} role="img" aria-label={t}>
        <rect x={0} y={4} width={x(Math.min(base, cap))} height={8} className="mq-base" />
        {cap > base && <rect x={x(base)} y={4} width={x(cap - base)} height={8} className="mq-spread" />}
        {debt !== undefined && <line x1={x(debt)} x2={x(debt)} y1={0} y2={16} className="mq-debt" />}
      </svg>
      <span className="mq-sub">{Math.abs(cap - base).toFixed(2)} pts {cap >= base ? "over" : "under"} the {base.toFixed(2)}% base rate</span>
    </div>
  );
}
