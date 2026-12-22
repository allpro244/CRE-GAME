import { useEffect, useMemo, useState } from "react";
import { useStore } from "@/state/store";
import { useHeldGame } from "@/ui/heldGame";
import { monthLabel } from "@/shared/types";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable, Adjacency } from "@/data/types";
import { ownedHoldingValue, resolveRec, landPsfNow, landRead, plateEfficiency } from "@/iface/gen/value";
import { workoutMood } from "@/iface/gen/workout";
import { fundableNow } from "@/iface/gen/credit";
import { sponsorStanding } from "@/iface/gen/sponsor";
import { maxBuildable } from "@/iface/gen/dev";
import { quarters } from "@/ui/deedMarks";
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
import { varianceQuote, varianceUse, varianceFindings, approvalChance } from "@/iface/gen/zoning";
import { bareLandRec, leasedFeeValue } from "@/iface/gen/value";
import { usd, sf } from "@/ui/format";
import { defaultedLoan } from "@/ui/advisor";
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
  const parcels = useStore((s) => s.parcels)!;
  const h = game.holdings[bbl];
  const rec = resolveRec(parcels, game, bbl);
  if (!h || !rec) return null;
  const rows = quarters(rec, h);
  if (rows.length < 2) {
    return (
      <div className="deal">
        <div className="deal-head">Track record</div>
        <div className="hint">
          Held since {monthLabel(h.boughtM)}. An entry is made every three months; there are not enough yet to show.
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
  return (
    <div className="deal">
      {/* the last quarterly entry, not today: every figure carries its date */}
      <div className="deal-head">Track record to {xs[1]}</div>
      <div className="grid">
        <Row k={`Occupancy, ${xs[1]}`} v={`${occ[occ.length - 1].toFixed(0)}%, ${Math.abs(dOcc) < 0.5 ? "as when you bought it" : `${dOcc > 0 ? "up" : "down"} ${Math.abs(dOcc).toFixed(0)} points since you bought it`}`} warn={dOcc < -5} />
        <Row k={`Rent paid, ${xs[1]}`} v={`$${rent[rent.length - 1].toFixed(2)}/sf, ${Math.abs(dRent) < 0.5 ? "as when you bought it" : `${dRent > 0 ? "up" : "down"} ${Math.abs(dRent).toFixed(0)}% since you bought it`}`} />
        <Row k={`NOI, ${xs[1]}`} v={`${usd(noi[noi.length - 1])} a year`} bad={noi[noi.length - 1] < 0} strong />
      </div>
      <div className="chart-stack">
        <div className="chart-cap">Occupancy · %</div>
        <LineChart
          series={[{ label: "Occupied", color: "#2f7a72", pts: occ }]}
          xLabels={xs} height={104} yFmt={(v) => v.toFixed(0) + "%"} xAt={(i) => monthLabel(rows[i][0])}
        />
        <div className="chart-cap">Rent paid · $/sf a year</div>
        <LineChart
          series={[{ label: "In place", color: "#b07f1e", pts: rent }]}
          xLabels={xs} height={104} yFmt={(v) => "$" + v.toFixed(2)} xAt={(i) => monthLabel(rows[i][0])}
        />
        <div className="chart-cap">NOI · $ a year</div>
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
/** What a hand-back adds to the record, and where the agency and insurance lenders stop (pricing.rs sponsor_standing). */
const HAND_BACK_MARK = 0.75, INSTITUTIONAL_LIMIT = 1.6;
/** Where the file scrolls to when its To do list says "See your choices". */
export const WORKOUT_ID = "pf-workout";
export function WorkoutDesk({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const { cureDefault, askForbearance, handBackKeys } = useStore.getState();
  const [asking, setAsking] = useState(false);
  const w = game.workouts?.[bbl];
  const h = game.holdings[bbl];
  // the second loan when its lender opened the file: its fee, rate and payment, not the first loan's
  const loan = w && h ? defaultedLoan(w, h) : null;
  if (!w || !h || !loan) return null;
  const rec = resolveRec(parcels, game, bbl);
  if (!rec) return null;
  const mood = workoutMood(game, w.lender, w.bbl);
  const value = ownedHoldingValue(game, parcels, h);
  const bal = h.loan?.balance ?? 0;
  const mezz = h.mezz?.balance ?? 0;
  const monthsLeft = Math.max(0, w.decideM - game.month);
  const fee = Math.round(loan.balance * mood.feePct);
  const paydown = Math.round(loan.balance * mood.paydownPct);
  // handing the building back settles every loan on it
  const equity = value - bal - mezz;
  const filed = w.stage === "foreclosure";
  const extended = w.stage === "forbearance";
  // every cure is paid from cash, then the line (playerworkout.rs cure_workout)
  const room = fundableNow(game, parcels);
  const canCure = room >= w.cure;
  const couponOk = room >= loan.monthlyPmt;
  const canAsk = !filed && w.asks < 1 && (loan.extensions ?? 0) < 1;
  // the ask is used up whatever they answer, and the answer is already known (workoutMood)
  const noAsk = !mood.willExtend ? `${w.lender} would say no today, and you can ask only once.`
    : room < fee + paydown ? `More time costs ${usd(fee + paydown)}; you have ${usd(room)}.` : null;
  // one more mark on the record: do the agency and insurance lenders stop at it (pricing.rs sponsor_standing)?
  const st = sponsorStanding(game);
  const shutsOut = st.institutional && st.mark + HAND_BACK_MARK >= INSTITUTIONAL_LIMIT;
  return (
    <div className="page-section" id={WORKOUT_ID}>
      <div className="page-section-head neg">
        {filed ? "The lender has filed to take the building" : extended ? "Extension running" : w.junior ? "Mezzanine loan in default" : "Loan in default"}
        {" · "}{w.lender}
      </div>
      <div className="hint">
        {w.cause === "balloon"
          ? "The loan came due unpaid."
          : w.cause === "covenant"
            ? "A term of the loan was broken and not put right."
            : "Loan payments were missed."}{" "}
        {extended
          ? `The lender gave you until ${monthLabel(w.decideM)} (${monthsLeft} mo) and keeps the building's spare cash until then. Repay it, refinance it or sell by that date.`
          : filed
          ? `The building goes to auction in ${monthLabel(w.decideM)} (${monthsLeft} mo), where it sells for less than you could get yourself.`
          : couponOk
            ? w.cause === "balloon"
              ? "The lender will not file while you keep paying, for up to a year after the loan was due."
              : "The lender will not file while you keep paying."
            : `You cannot cover the next payment: the lender files in ${monthLabel(w.decideM)} (${monthsLeft} mo).`}
      </div>
      <div className="grid" style={{ marginBottom: 10 }}>
        <Row k={mezz > 0 ? "First loan" : "Balance owed"} v={usd(bal)} strong />
        {mezz > 0 && <Row k="Mezzanine loan" v={usd(mezz)} />}
        <Row k="Appraised value" v={usd(value)} />
        <Row k="Your equity" v={usd(equity)} bad={equity < 0} strong={equity > 0} />
        <Row k="If it sells for less" v={loan.recourse ? "You owe any shortfall (recourse)" : "The lender takes the loss (non-recourse)"}
          bad={loan.recourse} />
        <Row k="To clear the default" v={usd(w.cure)} bad={!canCure} />
        <Row k="Cash and line of credit" v={usd(room)} bad={!canCure} />
      </div>
      <div className="hint" style={{ marginBottom: 8 }}>{mood.why}</div>
      {asking ? (
        <div className="pf-confirm">
          <div className="pf-confirm-h">Hand back the building (deed in lieu)</div>
          <div>
            You lose {rec.address}{equity > 0 ? ` and ${usd(equity)} of equity` : ""}, and owe nothing on it.
            Tenants&apos; deposits and any bills still open are paid from your cash.
            It stays on your record for 10 years.
            {shutsOut && " Agency and insurance lenders will stop lending to you."}
            {" "}<b>This cannot be undone.</b>
          </div>
          <div className="btn-row">
            <button className="btn btn-danger" onClick={() => { setAsking(false); handBackKeys(bbl); }}>Hand it back</button>
            <button className="btn" onClick={() => setAsking(false)}>Keep it</button>
          </div>
        </div>
      ) : (
        <div className="btn-row">
          <button className="btn" disabled={!canCure} onClick={() => cureDefault(bbl)}
            title={!canCure ? `${usd(w.cure - room)} short` : "The default is cleared and the building stays yours"}>
            Pay {usd(w.cure)} to clear it
          </button>
          {canAsk && (
            <button className="btn" disabled={!!noAsk} onClick={() => askForbearance(bbl)}>
              Ask for an extension{mood.willExtend ? ` · ${usd(fee + paydown)}` : ""}
            </button>
          )}
          <button className="btn btn-danger" onClick={() => setAsking(true)}>
            Hand back the building{equity > 0 ? `, lose ${usd(equity)}` : ", debt cleared"}
          </button>
        </div>
      )}
      {!asking && (
        <div className="hint" style={{ marginTop: 8 }}>
          {canCure
            /* auto_cure_if_funded runs every month, before the extension is looked at */
            ? "You can cover this today. If you still can when the month turns, it is taken from your cash and line of credit to clear the default, with or without an extension."
            : `You are ${usd(w.cure - room)} short of clearing it.`}
        </div>
      )}
      {canAsk && !asking && (
        <div className="hint" style={{ marginTop: 8 }}>
          {noAsk ?? `The extension: ${(mood.feePct * 100).toFixed(0)}% fee, ${mood.paydownPct > 0 ? `${(mood.paydownPct * 100).toFixed(0)}% paid down, ` : ""}rate ${(loan.ratePct + mood.bumpPct).toFixed(2)}%, 18 to 30 more months. The lender keeps the building's spare cash until then. You can ask once.`}
        </div>
      )}
      {!asking && (
        <div className="hint" style={{ marginTop: 8 }}>
          {equity > 0
            ? "The building is worth more than you owe. Handing it back loses that."
            : loan.recourse
              ? "You owe more than it is worth. At auction the shortfall is yours; handing it back clears the debt."
              : "You owe more than it is worth. Handing it back costs you the building and nothing more on the loan."}
        </div>
      )}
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
      <div className="deal-head">Smallest lease</div>
      <Slider
        label="Smallest lease"
        value={v}
        min={0}
        max={max}
        step={500}
        editable
        onChange={(x) => setV(Math.max(0, Math.round(x)))}
        format={(x) => (x > 0 ? `${sf(x)} and up` : `any size · building minimum ${sf(floorSf)}`)}
        marks={[{ at: 0, label: "any" }, { at: max, label: sf(max) }]}
        hint={v > 0
          ? `Firms that want less than ${sf(v)} are turned away, so space can wait longer. Renewals, expansions and a tenant taking all that is left still go through.`
          : "Any size. A smallest lease keeps large blocks whole, for fewer tenants."}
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
              <Row k="Your ask, market rent" v={`$${ask.toFixed(2)}, $${mkt.toFixed(2)}/sf`} warn={ask > mkt * 1.04} />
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
          <Row k="Pre-built suites" v={`${sf(spec.sf)} of ${USE_WORD[spec.use]}`} strong />
          <Row k={game.month >= spec.readyM ? "Status" : "Ready"}
            v={game.month >= spec.readyM ? "Ready, being shown" : monthLabel(spec.readyM)} />
        </div>
      )}

      {!spec && q && leg && (
        <>
          {/* a step inside the desk, not a second title under its title */}
          <div className="ops-choice-k" style={{ margin: "4px 0 2px" }}>Pre-built suites</div>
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
            Ready to move into: about twice the tours, about 5% more rent and little fit-out to pay. The money is spent whether or not it lets.
          </div>
          <button className="btn" onClick={() => prebuild(bbl, leg.u, q.sf)}>
            Pre-build {sf(q.sf)} for {usd(q.cost)}
          </button>
        </>
      )}

      {extends_.length > 0 && (
        <>
          <div className="page-section" style={{ marginTop: 10 }}>Extend early</div>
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
                  <td className="num">to {monthLabel(e.newEndM)}</td>
                  <td><button className="btn-mini" onClick={() => extendLease(bbl, e.idx)}>Extend · {usd(e.cost)}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="hint">
            A longer lease now, at a rent between today's and the market (blend and extend).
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
    office: "offices", multifamily: "apartments", retail: "shops", industrial: "industrial",
  };
  if (read.winner === "builder" && s) {
    return (
      <div className="grid">
        <Row k="Best use" v={`${USE_LABEL[s.use] ?? s.use}, ${s.floors} floors: worth $${s.valuePsf.toFixed(0)}/sf built, costs $${s.costPsf.toFixed(0)}/sf`} strong />
        <Row k="A builder can pay" v={`${usd(Math.round(read.builder * lot))}, $${read.builder.toFixed(0)}/sf of lot`} title="What is left for the land after the building pays for itself, the interest while it is built and the builder's profit." />
        <Row k="Market land value" v={`${usd(Math.round(read.psf * lot))} · $${read.psf.toFixed(0)}/sf, set by what a builder can pay`} />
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
        ? <Row k="Nothing pays to build" v={`The best, ${USE_LABEL[s.use] ?? s.use}, is worth $${s.valuePsf.toFixed(0)}/sf built and costs $${s.costPsf.toFixed(0)}/sf. ${read.builder > 0 ? `That leaves $${read.builder.toFixed(0)}/sf for land that costs $${read.psf.toFixed(0)}/sf.` : "That leaves nothing for the land."}`} strong title="After the interest while it is built and the builder's profit." />
        : <Row k="Nothing pays to build" v="No use covers what construction costs" strong />}
      <Row k="Worth to wait" v={`${usd(Math.round(read.holder * lot))} · $${read.holder.toFixed(0)}/sf`} title="What someone would pay today for the right to build here later." />
      <Row k="Market land value" v={`${usd(Math.round(read.psf * lot))} · $${read.psf.toFixed(0)}/sf · ${read.winner === "holder" ? "set by the worth of waiting" : "set by the location"}`} />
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
    ? `${useLabel(rec).toLowerCase()} standing, demolish it first`
    : game.groundLeases?.[bbl] ? "the land is leased out, end that lease first"
    : h.sale ? "it is listed for sale, take it off the market first"
    : null;
  if (!children.length && !eligible.length && !blocked.length) return null;

  // what can stand on the lot: height and floorplate limits too, not the lot times its FAR
  // the engine draws the largest building on a lot as it stands, never on one that might be: a joined site is read by its zoning
  const zonedSf = (r: typeof rec) => r.lotArea * Math.max(r.farMaxComm, r.farMaxRes);
  const canBuild = (r: typeof rec) => { const b = maxBuildable(r); return `${sf(b.gsf)} buildable, ${b.floors} floor${b.floors === 1 ? "" : "s"}`; };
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

  return (
    <div style={embedded ? undefined : { padding: "8px 2px" }}>
      {!embedded && <div className="deal-head">Join lots next door</div>}
      {selfBlocked && (eligible.length > 0 || blocked.length > 0) && (
        <div className="hint">
          Cannot join yet: {selfBlocked}. Every lot must be vacant.
        </div>
      )}
      {children.length > 0 && (
        <div className="hint">
          Joined site · {children.length + 1} lots · {sf(rec.lotArea)} of land · {canBuild(rec)}
        </div>
      )}
      {(eligible.length > 0 || blocked.length > 0) && (
        <>
          <div className="page-section" style={{ marginTop: 2 }}>
            Join lots next door
            {eligible.length > 1 && vacant && !selfBlocked && (
              <button
                className="btn btn-sm"
                style={{ marginLeft: 8 }}
                onClick={() => setPicked(eligible.map((x) => x.bbl))}
              >
                Select all {eligible.length}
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
                    {x.deeds > 1 ? ` · ${x.deeds} lots, already joined` : " · vacant"}
                    {x.loan > 0 ? ` · ${usd(x.loan)} loan to pay off` : ""}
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
                <Row k="Joined site" v={`${sf(after.lotArea)} · zoning allows ${sf(zonedSf(after))} of floor space`} strong />
                <Row k="Today" v={`${sf(rec.lotArea)} · zoning allows ${sf(zonedSf(rec))} · ${canBuild(rec)}`} />
                {(() => {
                  const before = plateEfficiency(rec.lotArea * 0.62);
                  const after = plateEfficiency((rec.lotArea + addedArea) * 0.62);
                  const gain = (after / before - 1) * 100;
                  return gain > 0.5
                    ? <Row k="Rentable share" v={`+${gain.toFixed(1)}%: a wider floor loses less to stairs and halls`} />
                    : null;
                })()}
                {(() => {
                  const now = landPsfNow(rec, game.econ);
                  const then = landPsfNow(after, game.econ);
                  const d = (then / Math.max(1, now) - 1) * 100;
                  return Math.abs(d) > 0.5
                    ? <Row k="Land value change" v={`${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(1)}% a foot, whole site`} />
                    : null;
                })()}
                <Row k="Survey, title, legal" v={usd(cost)} />
                {payoff.due > 0 && (
                  <Row k="Loan payoff" v={`${usd(payoff.due)}${payoff.penalty > 0 ? `, ${usd(payoff.penalty)} of it prepayment penalty` : ""} · ${payoff.deeds.length} lot${payoff.deeds.length === 1 ? "" : "s"}`} />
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
                Join into one site · {usd(cost + payoff.due)}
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
          <strong>You own {n} lot{n === 1 ? "" : "s"} next door</strong>
          <div className="hint">Join them into one site.</div>
        </div>
        <button type="button" className={"btn btn-sm" + (open ? "" : " btn-on")} onClick={() => setOpen(!open)}>{open ? "Close" : "Join…"}</button>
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

type Findings = NonNullable<ReturnType<typeof varianceFindings>>;
/** The board's likely answer in a line (zoning.ts varianceFindings `why`). */
const boardRead = (f: Findings) => f.granted ? `Likely granted: ${f.grantTo.toFixed(1)} FAR, all the best building here needs.`
  : `Likely refused: ${f.why === "need" ? "the site earns as much today" : f.why === "neighbourhood" ? "denser than the streets around it" : f.why === "prior" ? "an earlier grant here is still unbuilt" : "the best building here needs no more"}.`;
const WHY_REFUSED: Record<string, string> = { need: "the site earned as much without it", neighbourhood: "denser than the streets around it", prior: "an earlier grant was still unbuilt" };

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
        ? `${monthLabel(gl.lastStepM + gl.stepEveryM)} · with inflation, 2 to 4%`
        : `${monthLabel(gl.lastStepM + gl.stepEveryM)} · to the land's market rent, up ${(gl.fmvCapPct ?? 3.5).toFixed(1)}% a year at most`;
    return (
      <div className="deal">
        <div className="deal-head">Land leased out</div>
        <div className="grid">
          <Row k="Leased to" v={gl.tenant} />
          <Row k="Ground rent" v={`${usd(cashFlow.grossRentYr)} a year`} />
          <Row k="Tax, insurance, upkeep, fit-out" v="$0, they pay all of it" />
          <Row k="Yours after costs" v={`${usd(cashFlow.netRentYr)} a year`} strong />
          <Row k="Rent review" v={`${GROUND_REVIEW_LABEL[rev]} · ${nextReview}`} />
          <Row k="Worth of your land under the lease" v={usd(fee)} strong />
          <Row k="Comes back to you" v={`${monthLabel(gl.endM)}, in ${yrsLeft.toFixed(0)} years`} />
          {job && !gl.builtM && (
            <Row k="They are building" v={`${job.floors} floors, ${USE_WORD[job.use as keyof typeof USE_WORD] ?? job.use}, opens ${monthLabel(job.deliverM)}`} />
          )}
          {gl.builtM !== undefined && (
            <Row k="Their building" v={`${gl.floors ?? "?"} floors${gl.use ? `, ${USE_WORD[gl.use as keyof typeof USE_WORD] ?? gl.use}` : ""}, opened ${monthLabel(gl.builtM)}`} />
          )}
        </div>
        <div className="hint">
          You own the land and collect the rent; they own the building and pay every cost. The land and the building come to you when the lease ends, or if they stop paying. A buyer takes all of that over.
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
        <div className="deal-head">Part of a joined site</div>
        <div className="hint">
          Joined into {parent?.address ?? isChild}, which now carries its land, its zoning and its value.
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
      ? `Adds nothing you could build: a floor this size carries ${vu.usableNow.toFixed(1)} FAR at most, and the zoning already allows that.`
      : !vu.dirt && vu.residualNowPsf > vu.standingPsf
        ? `Adds nothing today: a new building is already worth it at ${vq.currentFar.toFixed(1)} FAR, and a builder would pay no more for the land at ${vq.targetFar.toFixed(1)} FAR `
          + `($${vu.residualNowPsf.toFixed(0)}/sf of lot, then $${vu.residualAtPsf.toFixed(0)}).`
        : !vu.dirt
          ? `Adds nothing today: the building uses ${Math.round(100 * vu.builtFar / vq.currentFar)}% of its ${vq.currentFar.toFixed(1)} FAR, and a new one is not worth building at ${vq.targetFar.toFixed(1)} FAR either `
            + `(a builder would pay $${vu.residualAtPsf.toFixed(0)}/sf of lot; what stands is worth $${vu.standingPsf.toFixed(0)}).`
          : `Adds nothing today: a builder would pay $${vu.residualAtPsf.toFixed(0)}/sf of lot at ${vq.targetFar.toFixed(1)} FAR, no more than the $${vu.residualNowPsf.toFixed(0)} at ${vq.currentFar.toFixed(1)} FAR.`)
    : null;
  const app = game.varianceApps?.[bbl]
    ?? (game.varianceApp?.bbl === bbl ? game.varianceApp : null);
  // THE BOARD DECIDES ON FINDINGS (zoning.ts varianceFindings): counsel's read
  // of a pending application on today's record, at the envelope it asked for.
  const appRead = app ? varianceFindings(game, parcels, bbl, app.targetFar ?? currentFar + app.grant) : null;
  const vf = vq?.findings ?? null;
  const chance = vq && !app ? approvalChance(game, parcels, bbl, vq.targetFar) : null;
  const odds = chance ? `, ${chance.pct}% chance` : "";

  // THE PLANNING BOARD. Available on anything you own, built or not — the
  // envelope is worth asking about whether or not there is already something
  // standing on it, and on an assembled site it is the entire point.
  const planning = (
    <>
      {landmarked && (
        <div className="hint">
          Landmarked: it can never be demolished or enlarged. It lets for about 7% over the market.
        </div>
      )}
      {app && (
        <div className="grid">
          <Row k="Waiting for an answer" v={`+${app.grant.toFixed(1)} FAR asked, decided ${monthLabel(app.decideM)}`} strong />
          {appRead && <Row k="Your lawyer's read" v={boardRead(appRead)} bad={!appRead.granted} />}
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
              k={v.granted ? "Extra FAR granted" : "Extra FAR refused"}
              v={`${v.granted ? `+${v.far.toFixed(1)} FAR${v.asked !== undefined && v.asked > v.far ? ` of ${v.asked.toFixed(1)} asked` : ""}` : `${(v.asked ?? v.far).toFixed(1)} FAR asked`} · ${monthLabel(v.m)}${yrs >= 1 ? ` · ${yrs.toFixed(0)} year${yrs >= 1.5 ? "s" : ""} ago` : ""}${!v.granted && v.why ? ` · ${WHY_REFUSED[v.why] ?? "no more was needed"}` : ""}`}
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
            format={() => `${vq.targetFar.toFixed(1)} FAR · ${farMultiple.toFixed(2)}× today's · ${sf(vq.targetFar * rec.lotArea)} of floor space`}
            marks={[{ at: 1.34, label: "ordinary" }, { at: 2, label: "2×" }, { at: 3, label: "3×" }]}
            hint={`You can ask for up to ${vq.maxFar.toFixed(1)} FAR here. A bigger request costs more and takes longer, and the board grants only what the best building needs.`}
          />
          {unused && <div className="hint">{unused}</div>}
          <div className="grid">
            <Row k="Zoning allows" v={`${Math.max(rec.farMaxComm, rec.farMaxRes).toFixed(1)} FAR${game.zoneAdj?.[rec.district] ? ` · rezoned to ${((game.zoneAdj[rec.district]) * 100).toFixed(0)}%` : ""}`} />
            {(game.variance?.[bbl] ?? 0) > 0 && <Row k="Granted before" v={`+${game.variance![bbl].toFixed(1)} FAR${vf?.priorUnused ? ", still unbuilt: the board will not add to it" : ""}`} bad={!!vf?.priorUnused} />}
            <Row k="You ask for" v={`${vq.targetFar.toFixed(1)} FAR, ${vq.grant.toFixed(1)} more`} strong />
            <Row k="Fees, not refunded" v={usd(vq.cost)} />
            <Row k="Answer in" v={`${vq.months} mo`} />
            {chance && <Row k="Chance of approval" v={`${chance.pct}%`} strong bad={chance.pct < 50} />}
            {vf && <Row k="What the board weighs" v={`Need: ${vf.need ? "shown" : "not shown"}. Neighbours: ${vf.character ? "already this dense" : `less dense, ${vf.areaFar.toFixed(1)} FAR ${vf.areaBuiltFar >= vf.areaZonedFar ? "built" : "allowed"}`}. Most it would grant: ${vf.grantTo.toFixed(1)} FAR.`} />}
            {vf && <Row k="Your lawyer's read" v={boardRead(vf)} strong bad={!vf.granted} />}
            {vu?.adds && <Row k="A builder would pay" v={`$${vu.residualNowPsf.toFixed(0)}/sf of lot now, $${vu.residualAtPsf.toFixed(0)} with it`} strong />}
          </div>
          {unused
            ? <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => applyVariance(bbl, vq.targetFar)}>File anyway · {usd(vq.cost)}{odds}</button>
            : <button className="btn" style={{ marginTop: 8 }} onClick={() => applyVariance(bbl, vq.targetFar)}>File for {vq.targetFar.toFixed(1)} FAR · {usd(vq.cost)}{odds}</button>}
          <div className="hint">
            The board asks four things on the day: does today's zoning hold the site back, are the streets around it already this dense, is an earlier grant still unbuilt, and does the best building need this much.
          </div>
        </>
      )}
    </>
  );

  if (!vacant && !touch && children.length === 0) {
    return app || vq || landmarked
      ? <div className="deal"><div className="deal-head">Ask for more FAR</div>{planning}</div>
      : null;
  }

  // ON OFFER is a state of the lot, like LISTED. The quote is re-run at
  // today's land value because the offer is an intention, not a price lock —
  // the panel shows what a lessee arriving THIS month would actually sign.
  const offer = h.groundOffer;
  const oq = offer && vacant
    ? groundLeaseQuote(game, parcels, bbl, offer.years, offer.review ?? "fixed") : null;
  const glBlocked = h.loan
    ? "Pay off the loan first: the land cannot be leased out with a mortgage on it."
    : game.facility?.bbls?.includes(bbl)
      ? "Release it from the portfolio facility first."
      : null;
  const q = vacant && !offer && !glBlocked
    ? groundLeaseQuote(game, parcels, bbl, years, review) : null;

  return (
    <div className="deal">
      <div className="deal-head">Land</div>
      {planning}
      {/* what the land is worth and why is drawn once, above this desk (ParcelDesk's ResidualRead) */}
      <AssembleSection bbl={bbl} embedded />
      {offer && (
        <>
          <div className="page-section" style={{ marginTop: 10 }}>On offer for a ground lease</div>
          <div className="grid">
            <Row k="Offered since" v={`${monthLabel(offer.sinceM)}${game.month - offer.sinceM > 0 ? ` · ${game.month - offer.sinceM} mo` : ""}`} />
            <Row k="Rent review" v={GROUND_REVIEW_LABEL[offer.review ?? "fixed"]} />
            <Row k="Terms today" v={oq
              ? `${usd(oq.rentYr)} a year · ${offer.years} years · ${oq.reviewNote}`
              : "—"} strong />
            {oq && <Row k="Tax, insurance, upkeep, fit-out" v="$0, they pay all of it" />}
            {oq && <Row k="Yours after costs" v={`${usd(oq.cashFlow.netRentYr)} a year`} strong />}
          </div>
          <div className="hint">
            Few firms lease land, and fewer still when the rent resets to the market. The one who comes signs at that month's terms.
          </div>
          <button className="btn" onClick={() => pullGroundOffer(bbl)}>Take it off offer</button>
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
            <Row k="Ground rent" v={`${usd(q.cashFlow.grossRentYr)} a year · ${q.capPct}% of the land's value`} />
            <Row k="Tax, insurance, upkeep, fit-out" v="$0, they pay all of it" />
            <Row k="Yours after costs" v={`${usd(q.cashFlow.netRentYr)} a year`} strong />
            <Row k="Rent review" v={q.reviewNote} />
            <Row k="When it ends" v={q.padOnly
              ? "The land comes back; the building only if you buy it"
              : `The land and an empty building come back, ${monthLabel(game.month + years * 12)}`} />
          </div>
          <div className="hint">
            They pay every cost. {q.termNote} A rent that resets to the market starts lower and takes longer to place; a fixed one starts higher and goes sooner. The land's tax stays yours until someone signs.
          </div>
          <button className="btn" onClick={() => groundLease(bbl, years, review)}>
            Offer a {years}-year {GROUND_REVIEW_LABEL[review].toLowerCase()} ground lease
          </button>
        </>
      )}
    </div>
  );
}

