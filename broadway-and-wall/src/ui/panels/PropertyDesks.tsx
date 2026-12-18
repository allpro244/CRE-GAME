import { useEffect, useMemo, useState } from "react";
import { useStore } from "@/state/store";
import { useHeldGame } from "@/ui/heldGame";
import { monthLabel } from "@/shared/types";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable, Adjacency } from "@/data/types";
import { ownedHoldingValue, resolveRec, landPsfNow, landRead, plateEfficiency } from "@/iface/gen/value";
import { workoutMood } from "@/iface/gen/workout";
import { fundableNow, locAvailable } from "@/iface/gen/credit";
import { SECTOR_LABEL } from "@/shared/market";
import { LineChart } from "@/ui/Chart";
import Slider from "@/ui/Slider";
import { USE_WORD } from "@/shared/mix";
import { specSuiteQuote, blendExtendQuote, useVacantSf, leasableUses, minLettableSf } from "@/iface/gen/leasing";
import { useRentableSf, managedRentPsfYr, useRentPsfYr } from "@/iface/gen/value";
import { lookingFor } from "@/iface/gen/streetRolls";
import { groundLeaseExpenseBreakdown, groundLeaseQuote, mergeCost, siteDeeds, siteLotArea, contiguousOwnedRoots, hasOwnedSiteNeighbor, assemblyPayoff } from "@/iface/gen/actions";
import { GROUND_REVIEW_LABEL, GROUND_TERM_MIN, GROUND_TOWER_TERM_MIN } from "@/shared/actions";
import type { GroundReview } from "@/shared/engineTypes";
import { varianceQuote, varianceUse, varianceFindings, findingsLine, approvalChance } from "@/iface/gen/zoning";
import { bareLandRec, leasedFeeValue } from "@/iface/gen/value";
import { usd, sf } from "@/ui/format";
import { useLabel, Row } from "@/ui/panels/shared";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";

type AssembleCand = {
  bbl: string;
  rec: ReturnType<typeof resolveRec>;
  why: string | null;
  area: number;
  deeds: number;
  /** the loans on it, retired at the filing */
  loan: number;
};

const EMPTY_ASSEMBLE: { eligible: AssembleCand[]; blocked: AssembleCand[] } = {
  eligible: [], blocked: [],
};

/** Assemble candidates for one site. Cheap neighbour gate first — the desk is
 *  mounted on every selected holding, and walking the contiguous owned block
 *  on every click was the lag. */
export function useAssembleCandidates(
  game: GameState, parcels: ParcelTable, adjacency: Adjacency | null, bbl: string,
) {
  const touch = !!(adjacency && hasOwnedSiteNeighbor(game, adjacency, bbl));
  return useMemo(() => {
    if (!touch || !adjacency) return EMPTY_ASSEMBLE;
    const component = contiguousOwnedRoots(game, adjacency, bbl).filter((r) => r !== bbl);
    const candidates = component.map((n) => {
      const r = resolveRec(parcels, game, n);
      const area = siteLotArea(game, parcels, n);
      const deeds = siteDeeds(game, n).length;
      const why = !r ? "unknown parcel"
        : game.developments[n] ? "under construction"
        : game.groundLeases?.[n] ? "ground-leased"
        : game.holdings[n]?.sale ? "listed for sale"
        : game.landmarks?.[n] !== undefined ? "landmarked"
        : r.class !== "land" || r.bldgArea > 0 ? `${useLabel(r)} standing`
        : null;
      const loan = assemblyPayoff(game, [n]).due;
      return { bbl: n, rec: r, why, area, deeds, loan };
    });
    return {
      eligible: candidates.filter((x) => !x.why),
      blocked: candidates.filter((x) => x.why),
    };
    // When there is nothing to assemble, `touch` is false and `game` is not a
    // dependency — Advance/news/cash must not rewalk. When there is, `game` is.
  }, [nativeReadsVersion(), touch, touch ? game : null, adjacency, bbl, parcels]);
}

/**
 * THE ASSET'S OWN TRACK RECORD.
 *
 * Three lines, three scales, one column: what share of it is let, what the let
 * space is paying per foot, and what the whole thing nets. Read together they
 * are the only diagnosis this game could not give you — because a falling NOI
 * has three completely different causes and the panel showed you a single
 * number that could not tell them apart. Occupancy down with rent flat is a
 * leasing problem. Rent down with occupancy flat is a market you cannot fix.
 * Both flat with NOI falling is the expense stack, and that one is yours.
 *
 * Recorded quarterly by the engine from the same operating statement the
 * appraisal runs — see Holding.hist. Nothing here is recomputed, so the chart
 * and the cash statement can never disagree about a month that has happened.
 */
export function AssetHistory({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const h = game.holdings[bbl];
  const rows = h?.hist ?? [];
  if (!h) return null;
  if (rows.length < 2) {
    return (
      <div className="deal">
        <div className="deal-head">Track record</div>
        <div className="hint">
          Held since {monthLabel(h.boughtM)}. Recorded quarterly; not enough data yet.
        </div>
      </div>
    );
  }
  const occ = rows.map((r) => r[1] / 10);          // per cent
  const rent = rows.map((r) => r[2] / 100);        // $/sf/yr
  const noi = rows.map((r) => r[3]);               // $/yr
  const xs: [string, string] = [monthLabel(rows[0][0]), monthLabel(rows[rows.length - 1][0])];
  // What it has actually done, in one line, so the charts have a conclusion
  // and not just a shape.
  const dOcc = occ[occ.length - 1] - occ[0];
  const dRent = rent[0] > 0 ? (rent[rent.length - 1] / rent[0] - 1) * 100 : 0;
  const yrs = Math.max(0.25, (rows[rows.length - 1][0] - rows[0][0]) / 12);
  return (
    <div className="deal">
      <div className="deal-head">Track record · {yrs.toFixed(1)} yrs</div>
      <div className="grid">
        <Row k="Occupancy" v={`${occ[occ.length - 1].toFixed(0)}% · ${dOcc >= 0 ? "+" : ""}${dOcc.toFixed(0)}pp since purchase`} warn={dOcc < -5} />
        <Row k="In-place rent" v={`$${rent[rent.length - 1].toFixed(2)}/sf · ${dRent >= 0 ? "+" : ""}${dRent.toFixed(0)}% · ${(Math.pow(1 + dRent / 100, 1 / yrs) - 1 >= 0 ? "+" : "")}${((Math.pow(1 + dRent / 100, 1 / yrs) - 1) * 100).toFixed(1)}%/yr`} />
        <Row k="NOI" v={`${usd(noi[noi.length - 1])}/yr`} bad={noi[noi.length - 1] < 0} strong />
      </div>
      <div className="chart-stack">
        <div className="chart-cap">Occupancy · %</div>
        <LineChart
          series={[{ label: "Occupied", color: "#2f7a72", pts: occ }]}
          xLabels={xs} height={104} yFmt={(v) => v.toFixed(0) + "%"} xAt={(i) => monthLabel(rows[i][0])}
        />
        <div className="chart-cap">In-place rent · $/sf/yr</div>
        <LineChart
          series={[{ label: "In place", color: "#b07f1e", pts: rent }]}
          xLabels={xs} height={104} yFmt={(v) => "$" + v.toFixed(2)} xAt={(i) => monthLabel(rows[i][0])}
        />
        <div className="chart-cap">NOI · $/yr</div>
        <LineChart
          series={[{ label: "NOI", color: "#3a7d46", pts: noi }]}
          xLabels={xs} height={104} zeroBase yFmt={usd} xAt={(i) => monthLabel(rows[i][0])}
        />
      </div>
    </div>
  );
}



/**
 * THE LAND DESK.
 *
 * Dirt used to cost 1.2% a year and do nothing else, which makes a land bank a
 * parking meter rather than a position. Two things you can do with a lot you
 * are not building on yet, and both of them are decisions:
 *
 *   • Fold the neighbours in. Assemblage pressure has been making every
 *     approach on this block dearer since the first one; this is what those
 *     premiums were for — one site, one envelope, one building.
 *   • Ground-lease it. A coupon on the land with no operating risk at all, and
 *     the certain knowledge that you will sit out every cycle in between.
 */
/**
 * THE LEASING DESK.
 *
 * Leasing was the shallowest thing on the screen: one letter of intent a month
 * with accept, counter or pass, and no way to do anything about it in between.
 * These are the two decisions a landlord actually makes about empty space and
 * about space that is about to be empty.
 */
/**
 * THE WORKOUT DESK.
 *
 * A default used to be a single line of news: the balloon came due, you had no
 * cash, the building was sold at a distress price in the same tick, and a
 * black mark went on the record. That is the last page of a foreclosure. What
 * actually happens is fourteen months of decisions with a lender who has
 * problems of their own — and this is that table.
 *
 * Nothing here is advice with a right answer. Curing is expensive and always
 * available if you have the money. Forbearance is buying time at their price,
 * and whether it is even offered depends on THEIR capital ratio, which you can
 * read on Research. A deed in lieu settles the debt in full and is usually the
 * right move, and it still costs you a building and a piece of your record.
 * Doing nothing is also a choice, and it is the most expensive one.
 */
export function WorkoutDesk({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const { cureDefault, askForbearance, handBackKeys } = useStore.getState();
  const w = game.workouts?.[bbl];
  const h = game.holdings[bbl];
  if (!w || !h?.loan) return null;
  const rec = resolveRec(parcels, game, bbl);
  if (!rec) return null;
  const mood = workoutMood(game, w.lender, w.bbl);
  const value = ownedHoldingValue(game, parcels, h);
  const bal = h.loan.balance;
  const monthsLeft = Math.max(0, w.decideM - game.month);
  const fee = Math.round(bal * mood.feePct);
  const paydown = Math.round(bal * mood.paydownPct);
  const equity = value - bal;
  const filed = w.stage === "foreclosure";
  // Equity cures are cash-only; arrears/balloon catch-ups may draw the line —
  // the Cure button used to look at cash alone and tell a funded sponsor they
  // were short while the revolver sat open.
  const allowLoc = w.cause !== "covenant";
  const liquidity = Math.max(0, Math.floor(game.cash)) + (allowLoc ? locAvailable(game, parcels) : 0);
  const canCure = liquidity >= w.cure;
  const couponOk = fundableNow(game, parcels) >= h.loan.monthlyPmt;
  return (
    <div className="page-section">
      <div className="page-section-head neg">
        {filed ? "Foreclosure filed" : w.stage === "forbearance" ? "Forbearance" : "In default"}
        {" · "}{w.lender}
      </div>
      <div className="hint">
        {w.cause === "balloon"
          ? "Matured unrefinanced."
          : w.cause === "covenant"
            ? "Covenant breach, uncured."
            : "Payments missed."}{" "}
        {filed
          ? `Auction ${monthLabel(w.decideM)} (${monthsLeft} mo). Auction prices below distress sale.`
          : couponOk
            ? `Debt service fundable: no filing while current.`
            : `Filing ${monthLabel(w.decideM)} (${monthsLeft} mo).`}
      </div>
      <div className="grid" style={{ marginBottom: 10 }}>
        <Row k="Balance owed" v={usd(bal)} strong />
        <Row k="Value" v={usd(value)} />
        <Row k="Equity" v={usd(equity)} bad={equity < 0} strong={equity > 0} />
        <Row k="Loan" v={h.loan.recourse ? "Recourse · shortfall is yours" : "Non-recourse"}
          bad={h.loan.recourse} />
        <Row k="Cure amount" v={usd(w.cure)} bad={!canCure} />
        <Row k={allowLoc ? "Liquidity (cash + line)" : "Cash on hand"} v={usd(liquidity)} bad={!canCure} />
      </div>
      <div className="hint" style={{ marginBottom: 8 }}>{mood.why}</div>
      <div className="btn-row">
        <button className="btn" disabled={!canCure} onClick={() => cureDefault(bbl)}
          title={!canCure ? `${usd(w.cure - liquidity)} short` : "Pay cure; default closes"}>
          Cure — {usd(w.cure)}
        </button>
        {!filed && w.asks < 1 && (
          <button className="btn" onClick={() => askForbearance(bbl)}
            title={mood.willExtend
              ? `${(mood.feePct * 100).toFixed(0)}% fee + ${(mood.paydownPct * 100).toFixed(0)}% paydown (${usd(fee + paydown)}) · 18-30 mo · ${(h.loan.ratePct + mood.bumpPct).toFixed(2)}% · cash sweep`
              : "Lender very unlikely to agree."}>
            Request forbearance{mood.willExtend ? ` · ${usd(fee + paydown)}` : ""}
          </button>
        )}
        <button className="btn btn-danger" onClick={() => handBackKeys(bbl)}
          title="Debt settled in full, no deficiency. Smaller mark than auction.">
          Deed in lieu
        </button>
      </div>
      <div className="hint" style={{ marginTop: 8 }}>
        {equity > bal * 0.12
          ? "Equity above debt. Deed in lieu forfeits it; cure or sell."
          : h.loan.recourse
            ? "Recourse: auction shortfall is yours. Deed in lieu: no deficiency."
            : "Non-recourse, debt above value. Deed in lieu costs the building only."}
      </div>
    </div>
  );
}

/**
 * WHY THIS BUILDING IS OR IS NOT LETTING.
 *
 * A building that will not lease for reasons the owner cannot read is not
 * difficulty, it is a bug nobody can report. So the arithmetic that decides a
 * letter of intent is put on the screen in the terms a leasing agent would use
 * it in: how much space you are marketing, how much else the tenant could take
 * instead, what the city is actually looking for this month, and what share of
 * that your building can expect to win. Underneath it, every reason this
 * building beats or loses to the one across the street, named and multiplied
 * out.
 *
 * It is a readout, not a chore. There is nothing to press here — the moves it
 * argues for are the ones already on the Management block above: an exclusive,
 * a capital programme, pre-built suites, or coming off your asking rent.
 */
/**
 * THE SMALLEST DEAL YOU WILL SIGN. A landlord can refuse to chop a building
 * into small suites — full floors only — and accept the thinner pool of
 * tenants that leaves. Prospects asking for less stop touring; renewals and
 * expansions of sitting tenants are untouched; and a tenant who would take the
 * whole of what is left vacant still gets in, so the last space is never
 * stranded. Commercial space only: flats let by the unit.
 */
export function MinDealSize({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const h = game.holdings[bbl];
  const rec = h ? resolveRec(parcels, game, bbl) : null;
  const saved = h?.minLeaseSf ?? 0;
  const [v, setV] = useState(saved);
  useEffect(() => setV(saved), [saved]);
  // the slider ticks every few hundred feet; the deed is written once it settles
  useEffect(() => {
    if (v === saved) return;
    const t = setTimeout(() => useStore.getState().minLease(bbl, v), 350);
    return () => clearTimeout(t);
  }, [v, saved, bbl]);
  if (!h || !rec || h.groundLeased) return null;
  const legs = leasableUses(rec).filter((u) => u !== "multifamily");
  if (!legs.length) return null;
  const biggest = Math.max(...legs.map((u) => useRentableSf(rec, u)));
  if (biggest < 2000) return null;
  const floorSf = Math.min(...legs.map((u) => minLettableSf(rec, u)));
  const max = Math.max(1000, Math.round(biggest / 500) * 500);
  return (
    <div className="deal">
      <div className="deal-head">Minimum lease size</div>
      <Slider
        label="Minimum new lease"
        value={v}
        min={0}
        max={max}
        step={500}
        editable
        onChange={(x) => setV(Math.max(0, Math.round(x)))}
        format={(x) => (x > 0 ? `${sf(x)} and up` : `any size · building minimum ${sf(floorSf)}`)}
        marks={[{ at: 0, label: "any" }, { at: max, label: sf(max) }]}
        hint={v > 0
          ? `Prospects under ${sf(v)} declined; smaller pool, longer vacancy. Renewals, expansions and full-vacancy deals exempt.`
          : "No minimum. A floor keeps large blocks; smaller tenant pool."}
      />
    </div>
  );
}

/**
 * WHO IS LOOKING, AND WHO CAME. No forecast: a firm tours this building when
 * its broker puts it first on the same shortlist the street is shown
 * (streetRolls.ts shop). What the desk can show is the evidence — the tours
 * the building drew this past year, the firms in town looking for this kind
 * of space now, and what you ask against the market.
 */
export function LettingOdds({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const h = game.holdings[bbl];
  const rec = h ? resolveRec(parcels, game, bbl) : null;
  if (!h || !rec || h.leasingHold) return null;
  const legs = leasableUses(rec)
    .map((u) => ({ use: u, availSf: useVacantSf(rec, h, u, game.month) }))
    .filter((o) => o.availSf > 1500);
  if (!legs.length) return null;
  const tours12 = (h.tourLog ?? []).filter((m) => m > game.month - 12).length;
  return (
    <div className="deal">
      <div className="deal-head">Who is looking</div>
      <div className="grid">
        <Row k="Tours, last 12 months" v={`${tours12}`} strong bad={tours12 === 0} />
      </div>
      {legs.map((o) => {
        const look = lookingFor(game, o.use);
        const ask = managedRentPsfYr(rec, game.econ, h, o.use);
        const mkt = useRentPsfYr(rec, game.econ, h.condition, o.use, h.condIdx);
        return (
          <div key={o.use}>
            {legs.length > 1 && (
              <div className="page-section" style={{ marginTop: 2 }}>{SECTOR_LABEL[o.use]}</div>
            )}
            <div className="grid">
              <Row k="Vacant" v={sf(Math.round(o.availSf))} />
              <Row k="Firms looking in town" v={`${look.firms} · ${sf(Math.round(look.sf))} between them`} bad={look.firms === 0} />
              <Row k="Ask vs market" v={`${ask.toFixed(2)} vs ${mkt.toFixed(2)}`} warn={ask > mkt * 1.04} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function LeasingDesk({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const { prebuild, extendLease } = useStore.getState();
  const [size, setSize] = useState(0);
  const h = game.holdings[bbl];
  const rec = h ? resolveRec(parcels, game, bbl) : null;
  if (!h || !rec) return null;

  const spec = h.specSuites;
  // the use with the most open space is the one worth pre-building
  const legs = leasableUses(rec)
    .map((u) => ({ u, free: useVacantSf(rec, h, u, game.month) }))
    .filter((x) => x.free > 900)
    .sort((a, b) => b.free - a.free);
  const leg = legs[0];
  const want = size || (leg ? Math.round(Math.min(leg.free, leg.free * 0.5)) : 0);
  const q = leg ? specSuiteQuote(game, rec, h, leg.u, want) : null;

  // sitting tenants worth going to early
  const extends_ = h.tenants
    .map((_, i) => blendExtendQuote(game, rec, h, i))
    .filter((x): x is NonNullable<typeof x> => !!x)
    .sort((a, b) => (b.current - b.market) - (a.current - a.market));

  // Emptying the building moved to VacantPossession, next to the wrecking
  // bill, which is the only reason anybody empties one.
  if (!spec && !q && !extends_.length) return null;
  return (
    <div className="deal">
      <div className="deal-head">Leasing desk</div>

      {spec && (
        <div className="grid">
          <Row k="Pre-built space" v={`${sf(spec.sf)} of ${USE_WORD[spec.use]}`} strong />
          <Row k={game.month >= spec.readyM ? "Status" : "Ready"}
            v={game.month >= spec.readyM ? "Turnkey · touring" : monthLabel(spec.readyM)} />
        </div>
      )}

      {!spec && q && leg && (
        <>
          {/* a step inside the desk, not a second title under its title */}
          <div className="ops-choice-k" style={{ margin: "4px 0 2px" }}>Spec suites</div>
          <div className="slider">
            <div className="slider-head">
              <span className="slider-label">{USE_WORD[leg.u]} fit-out · {sf(Math.round(leg.free))} vacant</span>
              <span className="slider-value">{sf(q.sf)}</span>
            </div>
            <input type="range" min={800} max={Math.round(leg.free)} step={100} value={want}
              style={{ ["--fill" as string]: `${((want - 800) / Math.max(1, leg.free - 800)) * 100}%` }}
              onChange={(e) => setSize(Number(e.target.value))} />
          </div>
          <div className="grid">
            <Row k="Cost now" v={usd(q.cost)} strong />
            <Row k="Ready" v={monthLabel(q.readyM)} />
          </div>
          <div className="hint">
            Turnkey: ~2× tours, ~+5% rent, minimal TI. Cost sunk if unleased.
          </div>
          <button className="btn" onClick={() => prebuild(bbl, leg.u, q.sf)}>
            Pre-build {sf(q.sf)} for {usd(q.cost)}
          </button>
        </>
      )}

      {extends_.length > 0 && (
        <>
          <div className="page-section" style={{ marginTop: 10 }}>Early renewal</div>
          <table className="tbl">
            <thead>
              <tr><th>Tenant</th><th className="num">Leased</th><th className="num">Rent now</th><th className="num">Market</th><th className="num">They&apos;ll take</th><th className="num">Adds</th><th /></tr>
            </thead>
            <tbody>
              {extends_.slice(0, 5).map((e) => (
                <tr key={e.idx}>
                  <td>{e.name}</td>
                  <td className="num">{sf(h.tenants[e.idx]?.sf ?? 0)}</td>
                  <td className="num">${e.current.toFixed(0)}</td>
                  <td className="num">${e.market.toFixed(0)}</td>
                  <td className={"num" + (e.newRent < e.current ? " neg" : "")}>${e.newRent.toFixed(0)}</td>
                  <td className="num">{(e.addM / 12).toFixed(0)} yrs</td>
                  <td><button className="btn-mini" onClick={() => extendLease(bbl, e.idx)}>extend</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="hint">
            Blend and extend: lower rent now for added term (WALT).
          </div>
        </>
      )}
    </div>
  );
}

/**
 * WHY THIS DIRT COSTS WHAT IT COSTS (ECONOMY.md: land value is a residual).
 *
 * This card used to work the residual out for itself and got a different answer
 * from the engine — median −$0.08M here against $0.46M there, on the same lots.
 * It forced 0.6 site coverage, took the margin as `value·(1−m)` instead of
 * `value/(1+m)`, skipped the discount for the years a site waits, and read spot
 * rent where the engine reads the rent a developer expects. Four defensible
 * choices adding up to a number the player could price land from that was not
 * the price of the land.
 *
 * So it renders `landRead` now: the same three bids the engine ran, and which of
 * them won. A builder bids what is left after the building pays for itself and
 * pays him. A holder bids the option — the residual at the next peak's rents,
 * discounted for the wait — which is why fringe dirt is cheap and not free. And
 * the map's own texture puts a floor under both. Shown on any vacant lot, owned
 * or not, because the read matters most BEFORE the money moves.
 */
export function ResidualRead({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const rec = resolveRec(parcels, game, bbl);
  if (!rec || !rec.lotArea) return null;
  const read = landRead(rec, game.econ);
  const s = read.scheme;
  const lot = Math.max(1, rec.lotArea);
  const USE_LABEL: Record<string, string> = {
    office: "office", multifamily: "flats", retail: "shops", industrial: "industrial",
  };
  if (read.winner === "builder" && s) {
    return (
      <div className="grid">
        <Row k="Best use" v={`${USE_LABEL[s.use] ?? s.use} · ${s.floors} fl · value $${s.valuePsf.toFixed(0)}/sf · cost $${s.costPsf.toFixed(0)}/sf`} strong />
        <Row k="Residual land value" v={`${usd(Math.round(read.builder * lot))} · $${read.builder.toFixed(0)}/sf net of margin and carry`} />
        <Row k="Market land value" v={`${usd(Math.round(read.psf * lot))} · $${read.psf.toFixed(0)}/sf · set by builder`} />
      </div>
    );
  }
  return (
    <div className="grid">
      {s
        // SAY WHY IT DOES NOT PENCIL. Finished value over cost read as a margin —
        // $420 against $351 — beside the words "nothing pencils". What fails is
        // the land bid: after the builder's margin and the years of carry, the
        // scheme leaves less for the dirt than a holder or the street will pay.
        ? <Row k="Not feasible" v={`Best: ${USE_LABEL[s.use] ?? s.use} · value $${s.valuePsf.toFixed(0)}/sf · cost $${s.costPsf.toFixed(0)}/sf · residual ${read.builder > 0 ? `$${read.builder.toFixed(0)}/sf vs market $${read.psf.toFixed(0)}/sf` : "$0"}`} strong />
        : <Row k="Not feasible" v="No use covers construction cost" strong />}
      <Row k="Hold value" v={`${usd(Math.round(read.holder * lot))} · $${read.holder.toFixed(0)}/sf · the option to build`} />
      <Row k="Market land value" v={`${usd(Math.round(read.psf * lot))} · $${read.psf.toFixed(0)}/sf · ${read.winner === "holder" ? "set by holder" : "location floor"}`} />
    </div>
  );
}

/**
 * Fold contiguous owned vacant lots into one site. Lives on the Land desk and
 * also opens from the portfolio row — the book is where you notice two vacant
 * addresses that share a property line, and the only other path was Property →
 * Build buried under planning and ground lease.
 */
export function AssembleSection({
  bbl, onDone, embedded,
}: {
  bbl: string;
  onDone?: () => void;
  /** Inside the Land desk — skip the outer deal chrome. */
  embedded?: boolean;
}) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const adjacency = useStore((s) => s.adjacency);
  const { assemble } = useStore.getState();
  const [picked, setPicked] = useState<string[]>([]);
  const { eligible, blocked } = useAssembleCandidates(game, parcels, adjacency, bbl);
  const h = game.holdings[bbl];
  const rec = h ? resolveRec(parcels, game, bbl) : null;
  if (!h || !rec) return null;

  const vacant = rec.class === "land" && rec.bldgArea === 0;
  const children = siteDeeds(game, bbl).slice(1);
  const selfBlocked = !vacant
    ? `${useLabel(rec)} standing; demolish first`
    : game.groundLeases?.[bbl] ? "ground-leased; end lease first"
    : h.sale ? "listed for sale; delist first"
    : null;
  if (!children.length && !eligible.length && !blocked.length) return null;

  const farMax = Math.max(rec.farMaxComm, rec.farMaxRes);
  const livePicked = picked.filter((n) => eligible.some((x) => x.bbl === n));
  const pickedDeeds = livePicked.reduce((a, n) => a + siteDeeds(game, n).length, 0);
  const cost = mergeCost(game, siteDeeds(game, bbl).length + pickedDeeds);
  const addedArea = livePicked.reduce((a, n) => a + siteLotArea(game, parcels, n), 0);
  // the paper on every lot in the filing comes off at the closing
  const payoff = livePicked.length ? assemblyPayoff(game, [bbl, ...livePicked]) : { due: 0, balance: 0, penalty: 0, deeds: [] as string[] };
  // THE SITE AS THE ENGINE WILL RESOLVE IT: the picked deeds folded in, so the
  // preview reads the same area-weighted envelope and land price the Build
  // desk will plan against after the filing — not this lot's FAR stretched
  // over everybody's dirt.
  const after = livePicked.length
    ? resolveRec(parcels, {
      ...game,
      merged: {
        ...(game.merged ?? {}),
        ...Object.fromEntries(livePicked.flatMap((n) => siteDeeds(game, n)).filter((d) => d !== bbl).map((d) => [d, bbl])),
      },
    }, bbl) ?? rec
    : rec;
  const farAfter = Math.max(after.farMaxComm, after.farMaxRes);

  return (
    <div style={embedded ? undefined : { padding: "8px 2px" }}>
      {!embedded && <div className="deal-head">Assemble contiguous lots</div>}
      {selfBlocked && (eligible.length > 0 || blocked.length > 0) && (
        <div className="hint">
          Cannot assemble: {selfBlocked.toLowerCase()}. All lots must be vacant.
        </div>
      )}
      {children.length > 0 && (
        <div className="hint">
          Assembled site · {children.length + 1} deeds · {sf(rec.lotArea)} land · {sf(Math.round(rec.lotArea * farMax))} buildable
        </div>
      )}
      {(eligible.length > 0 || blocked.length > 0) && (
        <>
          <div className="page-section" style={{ marginTop: 2 }}>
            Assemble contiguous lots
            {eligible.length > 1 && vacant && !selfBlocked && (
              <button
                className="btn btn-sm"
                style={{ marginLeft: 8 }}
                onClick={() => setPicked(eligible.map((x) => x.bbl))}
              >
                Select all clear ({eligible.length})
              </button>
            )}
          </div>
          <div className="mini-list">
            {eligible.map((x) => {
              const on = livePicked.includes(x.bbl);
              return (
                <button key={x.bbl} className={"neighbor" + (on ? " neighbor-on" : "")}
                  disabled={!!selfBlocked}
                  onClick={() => setPicked(on ? livePicked.filter((n) => n !== x.bbl) : [...livePicked, x.bbl])}>
                  <span className="neighbor-addr">{on ? "✓ " : ""}{x.rec?.address ?? x.bbl}</span>
                  <span className="neighbor-meta">
                    {sf(x.area)} land
                    {x.deeds > 1 ? ` · ${x.deeds} deeds assembled` : " · vacant"}
                    {x.loan > 0 ? ` · ${usd(x.loan)} loan payoff` : ""}
                  </span>
                </button>
              );
            })}
            {blocked.map((x) => (
              <div key={x.bbl} className="neighbor" style={{ opacity: 0.55, cursor: "default" }}>
                <span className="neighbor-addr">{x.rec?.address ?? x.bbl}</span>
                <span className="neighbor-meta">{x.why}</span>
              </div>
            ))}
          </div>
          {livePicked.length > 0 && !selfBlocked && (
            <>
              <div className="grid">
                <Row k="Site after merger" v={`${sf(after.lotArea)} · ${sf(Math.round(after.lotArea * farAfter))} buildable`} strong />
                <Row k="Was" v={`${sf(rec.lotArea)} · ${sf(Math.round(rec.lotArea * farMax))} buildable`} />
                {(() => {
                  const before = plateEfficiency(rec.lotArea * 0.62);
                  const after = plateEfficiency((rec.lotArea + addedArea) * 0.62);
                  const gain = (after / before - 1) * 100;
                  return gain > 0.5
                    ? <Row k="Plate efficiency" v={`+${gain.toFixed(1)}% rentable on same gross`} />
                    : null;
                })()}
                {(() => {
                  const now = landPsfNow(rec, game.econ);
                  const then = landPsfNow(after, game.econ);
                  const d = (then / Math.max(1, now) - 1) * 100;
                  return Math.abs(d) > 0.5
                    ? <Row k="Land value change" v={`${d > 0 ? "+" : ""}${d.toFixed(1)}% $/sf, whole site`} />
                    : null;
                })()}
                <Row k="Survey, title, legal" v={usd(cost)} />
                {payoff.due > 0 && (
                  <Row k="Loan payoff" v={`${usd(payoff.due)}${payoff.penalty > 0 ? ` (incl. ${usd(payoff.penalty)} prepayment)` : ""} · ${payoff.deeds.length} deed${payoff.deeds.length === 1 ? "" : "s"}`} />
                )}
                {payoff.due > 0 && <Row k="Cash at closing" v={usd(cost + payoff.due)} strong />}
              </div>
              <button
                className="btn"
                onClick={() => {
                  assemble([bbl, ...livePicked], { payoff: payoff.due > 0 });
                  setPicked([]);
                  onDone?.();
                }}
              >
                Assemble into one site · {sf(rec.lotArea + addedArea)}
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}

/**
 * ASSEMBLY WHERE YOU LOOK FOR IT. The fold-together lived at the foot of the
 * Build tab's land desk and behind a row button on the Portfolio page, so an
 * owner of two lots that plainly touch could not find it. The lot's own card
 * now says so on its overview, and opens the assembly there.
 */
export function AssembleCard({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const adjacency = useStore((s) => s.adjacency);
  const [open, setOpen] = useState(false);
  if (!canAssembleFromBook(game, adjacency, bbl)) return null;
  const n = contiguousOwnedRoots(game, adjacency!, bbl).filter((r) => r !== bbl).length;
  return (
    <div className="deal" style={{ marginTop: 8 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div>
          <strong>{n} adjacent owned lot{n === 1 ? "" : "s"}</strong>
          <div className="hint">Assemble into one site.</div>
        </div>
        <button type="button" className={"btn btn-sm" + (open ? "" : " btn-on")} onClick={() => setOpen(!open)}>{open ? "Close" : "Assemble…"}</button>
      </div>
      {open && <AssembleSection bbl={bbl} onDone={() => setOpen(false)} />}
    </div>
  );
}

/** True when the portfolio / land desk should offer an Assemble action. */
export function canAssembleFromBook(
  game: GameState, adjacency: Adjacency | null, bbl: string,
): boolean {
  if (!adjacency || !game.holdings[bbl] || game.merged?.[bbl]) return false;
  if (game.groundLeases?.[bbl]) return false;
  return hasOwnedSiteNeighbor(game, adjacency, bbl);
}

export function LandDesk({ bbl }: { bbl: string }) {
  return <LandDeskLive bbl={bbl} />;
}

function LandDeskLive({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const adjacency = useStore((s) => s.adjacency);
  const select = useStore((s) => s.select);
  const focus = useStore((s) => s.focus);
  const { groundLease, pullGroundOffer, applyVariance } = useStore.getState();
  const [years, setYears] = useState(GROUND_TOWER_TERM_MIN);
  const [review, setReview] = useState<GroundReview>("fixed");
  const [farMultiple, setFarMultiple] = useState(1.5);
  // Cheap neighbour gate — same predicate AssembleSection uses, so the land
  // desk does not mount the full candidate walk when there is nothing to fold.
  const touch = !!(adjacency && hasOwnedSiteNeighbor(game, adjacency, bbl));
  const h = game.holdings[bbl];
  const rec = h ? resolveRec(parcels, game, bbl) : null;
  if (!h || !rec) return null;

  const gl = game.groundLeases?.[bbl];
  if (gl) {
    const yrsLeft = Math.max(0, (gl.endM - game.month) / 12);
    const rev: GroundReview = gl.review ?? "fixed";
    const bare = bareLandRec(parcels, game, bbl);
    const fee = bare ? leasedFeeValue(gl, bare, game.econ, game.month, gl.sf ?? game.built?.[bbl]?.bldgArea ?? 0) : 0;
    const cashFlow = groundLeaseExpenseBreakdown(gl.rentYr);
    const job = (game.cityJobs ?? []).find((j) => j.bbl === bbl && j.groundLease);
    const nextReview = rev === "fixed"
      ? `${monthLabel(gl.lastStepM + gl.stepEveryM)} · +${gl.stepPct}%`
      : rev === "cpi"
        ? `${monthLabel(gl.lastStepM + gl.stepEveryM)} · CPI (2–4%)`
        : `${monthLabel(gl.lastStepM + gl.stepEveryM)} · FMV, capped ${(gl.fmvCapPct ?? 3.5).toFixed(1)}%/yr`;
    return (
      <div className="deal">
        <div className="deal-head">Ground-leased · leased fee</div>
        <div className="grid">
          <Row k="Lessee" v={gl.tenant} />
          <Row k="Gross ground rent" v={`${usd(cashFlow.grossRentYr)} / yr`} />
          <Row k="Property tax" v="$0 · lessee pays" />
          <Row k="Insurance + operating" v="$0 · lessee pays" />
          <Row k="TI / building work" v="$0 · lessee pays" />
          <Row k="Leasing costs" v="$0 · lessee pays" />
          <Row k="Net cash income" v={`${usd(cashFlow.netRentYr)} / yr`} strong />
          <Row k="Review" v={`${GROUND_REVIEW_LABEL[rev]} · ${nextReview}`} />
          <Row k="Leased-fee value" v={usd(fee)} strong />
          <Row k="Reverts" v={`${monthLabel(gl.endM)} · ${yrsLeft.toFixed(0)} yrs left`} />
          {job && !gl.builtM && (
            <Row k="Lessee building" v={`${job.floors} fl ${job.use} · opens ${monthLabel(job.deliverM)}`} />
          )}
          {gl.builtM !== undefined && (
            <Row k="Improvement" v={`${gl.floors ?? "?"} fl ${gl.use ?? "—"} · opened ${monthLabel(gl.builtM)}`} />
          )}
        </div>
        <div className="hint">
          Absolute net. Sale transfers the leased fee and reversion. Land and improvements revert at expiry or uncured default.
        </div>
      </div>
    );
  }

  const children = siteDeeds(game, bbl).slice(1);
  const isChild = game.merged?.[bbl];
  if (isChild) {
    const parent = resolveRec(parcels, game, isChild);
    return (
      <div className="deal">
        <div className="deal-head">Part of an assemblage</div>
        <div className="hint">
          Merged into {parent?.address ?? isChild}. Land, envelope and value held by that site.
        </div>
        <button
          className="btn"
          onClick={() => { select(isChild); focus(isChild, true); }}
        >
          Open the site · {parent?.address ?? isChild}
        </button>
      </div>
    );
  }

  const vacant = rec.class === "land" && rec.bldgArea === 0;
  const landmarked = game.landmarks?.[bbl] !== undefined;
  const currentFar = Math.max(rec.farMaxComm, rec.farMaxRes, 2);
  const targetFar = currentFar * farMultiple;
  const vq = landmarked ? null : varianceQuote(game, parcels, bbl, targetFar);
  // WHETHER THE GRANT WOULD BE USED (playtest F17, 2026-11-27): the desk
  // offered a variance on every owned lot, built out or not, pencilling or
  // not. A plain call, not a memo — it sits below this component's early
  // returns, and one what-if land read is a fraction of a millisecond.
  const vu = vq ? varianceUse(game, parcels, bbl, vq.targetFar) : null;
  const unused = vq && vu && !vu.adds
    ? (vu.usableAt <= vu.usableNow
      ? `Adds nothing buildable: this plate carries ${vu.usableNow.toFixed(1)} FAR at most, which the envelope you have already allows.`
      : !vu.dirt && vu.residualNowPsf > vu.standingPsf
        ? `Adds nothing today: a rebuild already pencils at ${vq.currentFar.toFixed(1)} FAR, and the best scheme bids no more at ${vq.targetFar.toFixed(1)} FAR `
          + `(builder's residual $${vu.residualNowPsf.toFixed(0)} → $${vu.residualAtPsf.toFixed(0)}/sf of lot).`
        : !vu.dirt
          ? `Adds nothing today: the building uses ${Math.round(100 * vu.builtFar / vq.currentFar)}% of its ${vq.currentFar.toFixed(1)} FAR, and a rebuild does not pencil at ${vq.targetFar.toFixed(1)} FAR either `
            + `(builder's residual $${vu.residualAtPsf.toFixed(0)}/sf of lot against $${vu.standingPsf.toFixed(0)}/sf for what stands).`
          : `Adds nothing today: the best scheme here bids $${vu.residualAtPsf.toFixed(0)}/sf of lot at ${vq.targetFar.toFixed(1)} FAR, no more than the $${vu.residualNowPsf.toFixed(0)} it bids at ${vq.currentFar.toFixed(1)} FAR.`)
    : null;
  const app = game.varianceApps?.[bbl]
    ?? (game.varianceApp?.bbl === bbl ? game.varianceApp : null);
  // THE BOARD DECIDES ON FINDINGS (zoning.ts varianceFindings): counsel's read
  // of a pending application on today's record, at the envelope it asked for.
  const appRead = app ? varianceFindings(game, parcels, bbl, app.targetFar ?? currentFar + app.grant) : null;
  const vf = vq?.findings ?? null;

  // THE PLANNING BOARD. Available on anything you own, built or not — the
  // envelope is worth asking about whether or not there is already something
  // standing on it, and on an assembled site it is the entire point.
  const planning = (
    <>
      {landmarked && (
        <div className="hint">
          Landmarked: envelope frozen, no demolition. Rents ~7% over market.
        </div>
      )}
      {app && (
        <div className="grid">
          <Row k="Pending application" v={`${app.grant.toFixed(1)} FAR · decision ${monthLabel(app.decideM)}`} strong />
          {appRead && <Row k="Counsel reads" v={findingsLine(appRead)} bad={!appRead.granted} />}
          {app && (() => { const o = approvalChance(game, parcels, bbl, app.targetFar ?? currentFar + app.grant, app.decideM - game.month); return o ? <Row k="Chance of approval" v={`${o.pct}%`} bad={o.pct < 50} /> : null; })()}
        </div>
      )}
      {(() => {
        const v = game.varianceLog?.[bbl];
        if (!v || game.month - v.m > 120) return null;
        const yrs = (game.month - v.m) / 12;
        return (
          <div className="grid">
            <Row
              k={v.granted ? "◆ Variance GRANTED" : "◇ Variance REFUSED"}
              v={`${v.granted ? `+${v.far.toFixed(1)} FAR${v.asked !== undefined && v.asked > v.far ? ` of ${v.asked.toFixed(1)} asked` : ""}` : `${(v.asked ?? v.far).toFixed(1)} FAR asked`} · ${monthLabel(v.m)}${yrs >= 1 ? ` · ${yrs.toFixed(0)} yr${yrs >= 2 ? "s" : ""} ago` : ""}${!v.granted && v.why ? ` · ${v.why === "need" ? "no hardship" : v.why === "neighbourhood" ? "out of character" : v.why === "prior" ? "earlier relief unbuilt" : "no relief needed"}` : ""}`}
              strong
              bad={!v.granted}
            />
            <Row
              k="Fees paid"
              v={usd(v.cost)}
            />
          </div>
        );
      })()}
      {!app && vq && (
        <>
          <Slider
            label="FAR to request"
            value={farMultiple}
            min={vq.minFar / vq.currentFar}
            max={vq.maxFar / vq.currentFar}
            step={0.05}
            onChange={setFarMultiple}
            format={() => `${vq.targetFar.toFixed(1)} FAR · ${farMultiple.toFixed(2)}× current · ${sf(Math.round(rec.lotArea * vq.targetFar))} GFA`}
            marks={[{ at: 1.34, label: "ordinary" }, { at: 2, label: "2×" }, { at: 3, label: "3×" }]}
            hint={`Up to ${vq.maxFar.toFixed(1)} FAR here (${(vq.maxFar / vq.currentFar).toFixed(0)}× current). Larger asks cost more and take longer; the board grants only what the best scheme needs.`}
          />
          {unused && <div className="hint">{unused}</div>}
          <div className="grid">
            <Row k="District envelope" v={`${Math.max(rec.farMaxComm, rec.farMaxRes).toFixed(1)} FAR${game.zoneAdj?.[rec.district] ? ` · rezoned to ${((game.zoneAdj[rec.district]) * 100).toFixed(0)}%` : ""}`} />
            {(game.variance?.[bbl] ?? 0) > 0 && <Row k="Prior variance" v={`+${game.variance![bbl].toFixed(1)} FAR${vf?.priorUnused ? " · unbuilt: the board will not add to it" : ""}`} bad={!!vf?.priorUnused} />}
            <Row k="Requested FAR" v={`${vq.targetFar.toFixed(1)} FAR total · +${vq.grant.toFixed(1)}`} strong />
            <Row k="Fees" v={usd(vq.cost)} />
            <Row k="Hearing" v={`${vq.months} mo`} />
            {(() => { const o = approvalChance(game, parcels, bbl, vq.targetFar); return o ? <Row k="Chance of approval" v={`${o.pct}%`} strong bad={o.pct < 50} /> : null; })()}
            {vf && <Row k="Board's findings" v={`need ${vf.need ? "yes" : "no"} · neighbourhood ${vf.character ? "yes" : "no"} (area carries ${vf.areaFar.toFixed(1)} FAR, ${vf.areaBuiltFar >= vf.areaZonedFar ? "built" : "zoned"}) · minimum relief to ${vf.grantTo.toFixed(1)} FAR${vf.priorUnused ? " · prior relief unused" : ""}`} />}
            {vf && <Row k="Counsel reads" v={findingsLine(vf)} strong bad={!vf.granted} />}
            {vu?.adds && <Row k="Builder's residual" v={`$${vu.residualNowPsf.toFixed(0)} → $${vu.residualAtPsf.toFixed(0)}/sf of lot`} strong />}
          </div>
          {unused
            ? <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => applyVariance(bbl, vq.targetFar)}>File anyway · {usd(vq.cost)}</button>
            : <button className="btn" style={{ marginTop: 8 }} onClick={() => applyVariance(bbl, vq.targetFar)}>File for {vq.targetFar.toFixed(1)} FAR · {usd(vq.cost)}</button>}
          <div className="hint">
            Fees non-refundable. The board decides on its findings at the hearing, on the record as it then stands: hardship (the envelope you have is what holds the site back), the neighbourhood's character (the area within a few streets already carries that density, built or zoned), no relief already won and left unbuilt, and only the relief the best scheme needs.
          </div>
        </>
      )}
    </>
  );

  if (!vacant && !touch && children.length === 0) {
    return app || vq || landmarked
      ? <div className="deal"><div className="deal-head">Zoning variance</div>{planning}</div>
      : null;
  }

  // ON OFFER is a state of the lot, like LISTED. The quote is re-run at
  // today's land value because the offer is an intention, not a price lock —
  // the panel shows what a lessee arriving THIS month would actually sign.
  const offer = h.groundOffer;
  const oq = offer && vacant
    ? groundLeaseQuote(game, parcels, bbl, offer.years, offer.review ?? "fixed") : null;
  const glBlocked = h.loan
    ? "Pay off the mortgage first."
    : game.facility?.bbls?.includes(bbl)
      ? "Release from the credit facility first."
      : null;
  const q = vacant && !offer && !glBlocked
    ? groundLeaseQuote(game, parcels, bbl, years, review) : null;

  return (
    <div className="deal">
      <div className="deal-head">Land</div>
      {planning}
      {vacant && <ResidualRead bbl={bbl} />}
      <AssembleSection bbl={bbl} embedded />
      {offer && (
        <>
          <div className="page-section" style={{ marginTop: 10 }}>Offered for ground lease</div>
          <div className="grid">
            <Row k="Offered since" v={`${monthLabel(offer.sinceM)}${game.month - offer.sinceM > 0 ? ` · ${game.month - offer.sinceM} mo` : ""}`} />
            <Row k="Structure" v={GROUND_REVIEW_LABEL[offer.review ?? "fixed"]} />
            <Row k="Current terms" v={oq
              ? `${usd(oq.rentYr)} / yr · ${offer.years} years · ${oq.reviewNote}`
              : "—"} strong />
            {oq && <Row k="Owner expenses" v="$0 tax · $0 opex · $0 TI · $0 leasing" />}
            {oq && <Row k="Net cash income" v={`${usd(oq.cashFlow.netRentYr)} / yr`} strong />}
          </div>
          <div className="hint">
            Lessees are scarce; FMV-reset lessees scarcer. Signs at terms quoted in the month one arrives.
          </div>
          <button className="btn" onClick={() => pullGroundOffer(bbl)}>Withdraw offer</button>
        </>
      )}
      {vacant && !offer && glBlocked && (
        <>
          <div className="page-section" style={{ marginTop: 10 }}>Ground lease</div>
          <div className="hint">{glBlocked}</div>
        </>
      )}
      {q && (
        <>
          <div className="page-section" style={{ marginTop: 10 }}>Ground lease</div>
          <div className="btn-row" style={{ marginBottom: 8 }}>
            {(["fixed", "cpi", "fmv"] as GroundReview[]).map((r) => (
              <button key={r} className={"btn" + (review === r ? " btn-on" : "")} onClick={() => setReview(r)}>
                {GROUND_REVIEW_LABEL[r]}
              </button>
            ))}
          </div>
          <div className="slider">
            <div className="slider-head">
              <span className="slider-label">Term</span>
              <span className="slider-value">{years} years</span>
            </div>
            <input type="range" min={GROUND_TERM_MIN} max={99} step={1} value={years}
              style={{ ["--fill" as string]: `${((years - GROUND_TERM_MIN) / (99 - GROUND_TERM_MIN)) * 100}%` }}
              onChange={(e) => setYears(Number(e.target.value))} />
          </div>
          <div className="grid">
            <Row k="Gross ground rent" v={`${usd(q.cashFlow.grossRentYr)} / yr · ${q.capPct}% of land value`} />
            <Row k="Property tax" v="$0 · lessee pays" />
            <Row k="Insurance + operating" v="$0 · lessee pays" />
            <Row k="TI / construction" v="$0 · lessee pays" />
            <Row k="Leasing costs" v="$0 · lessee pays" />
            <Row k="Net cash income" v={`${usd(q.cashFlow.netRentYr)} / yr`} strong />
            <Row k="Reviews" v={q.reviewNote} />
            <Row k="At term" v={q.padOnly
              ? "Land reverts; improvements only via leasehold buyout"
              : `Vacant improvement reverts · ${monthLabel(game.month + years * 12)}`} />
          </div>
          <div className="hint">
            Absolute net. {q.termNote} FMV: lower rent, slower to place. Fixed: higher rent, faster. Land carry until signed.
          </div>
          <button className="btn" onClick={() => groundLease(bbl, years, review)}>
            Offer a {years}-year {GROUND_REVIEW_LABEL[review].toLowerCase()} ground lease
          </button>
        </>
      )}
    </div>
  );
}

