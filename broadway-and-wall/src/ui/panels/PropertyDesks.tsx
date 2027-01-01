import { HISTORIC_STOPS } from "@/ui/kit/Historic";
import { movedFrom, passesNow, whenDue } from "@/ui/workoutDate";
import { OffMarket, signedSale } from "@/ui/panels/file/OffMarket";
import { chargeWords, fileDueOn } from "@/ui/loanCharges";
import { useEffect, useMemo, useState } from "react";
import { useStore } from "@/state/store";
import { useHeldGame } from "@/ui/heldGame";
import { monthLabel } from "@/shared/types";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable, Adjacency } from "@/data/types";
import { lenderValue } from "@/iface/gen/debt";
import { cityAppraisal, ownedHoldingValue, resolveRec, landPsfNow, landRead, plateEfficiency } from "@/iface/gen/value";
import { workoutMood } from "@/iface/gen/workout";
import { fundableNow } from "@/iface/gen/credit";
import { sponsorStanding } from "@/iface/gen/sponsor";
import { quarters } from "@/ui/deedMarks";
import { SECTOR_LABEL } from "@/shared/market";
import { LineChart } from "@/ui/Chart";
import Slider from "@/ui/Slider";
import { USE_WORD } from "@/shared/mix";
import { specSuiteQuote, blendExtendQuote, useVacantSf, leasableUses, minLettableSf } from "@/iface/gen/leasing";
import { useRentableSf, managedRentPsfYr, useRentPsfYr } from "@/iface/gen/value";
import { lookingFor } from "@/iface/gen/streetRolls";
import { groundLeaseQuote, mergeCost, siteDeeds, siteLotArea, contiguousOwnedRoots, hasOwnedSiteNeighbor, assemblyPayoff } from "@/iface/gen/actions";
import { GROUND_REVIEW_LABEL, GROUND_TERM_MIN, GROUND_TOWER_TERM_MIN } from "@/shared/actions";
import type { GroundReview } from "@/shared/engineTypes";
import { bareLandRec, leasedFeeValue } from "@/iface/gen/value";
import { floorsOf, usd, sf } from "@/ui/format";
import { clearBill } from "@/ui/rebuild";
import { whyNoRaze } from "@/ui/panels/file/read";
import { EXTENSIONS_MAX, LATE_EXTENSION, OVER_WORTH, defaultedLoan, overWorth } from "@/ui/advisor";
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
  /** a building stands on it: what clearing and demolishing it takes, its loan included. 0 on an empty lot */
  clear: number;
};

/** 0.0025 as "0.25", 0.03 as "3". */
const share = (x: number) => String(+(x * 100).toFixed(2));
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
      const r = resolveRec(parcels, game, n), h = game.holdings[n];
      const stands = !!r && !!h && (r.class !== "land" || r.bldgArea > 0);
      const area = siteLotArea(game, parcels, n);
      const deeds = siteDeeds(game, n).length;
      const why = !r ? "Unknown parcel"
        : game.developments[n] ? "Under construction"
        : game.groundLeases?.[n] ? "Ground leased"
        : signedSale(game, n) ? "Under contract"
        : game.landmarks?.[n] !== undefined ? "Historic landmark"
        : stands ? whyNoRaze(game, n, h)?.replace(/\.$/, "") ?? null
        : null;
      const clear = stands && !why ? clearBill(game, parcels, h, r).total : 0;
      const loan = clear ? 0 : assemblyPayoff(game, [n]).due;
      return { bbl: n, rec: r, why, area, deeds, loan, clear };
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
        <div className="deal-head">Operating history</div>
        <div className="hint">
          Held since {monthLabel(h.boughtM)}. Less than two quarters on record.
        </div>
      </div>
    );
  }
  const occ = rows.map((r) => r[1] / 10);          // per cent
  const rent = rows.map((r) => r[2] / 100);        // $/sf/yr
  const noi = rows.map((r) => r[3]);               // $/yr
  const xs: [string, string] = [monthLabel(rows[0][0]), monthLabel(rows[rows.length - 1][0])];
  const dOcc = occ[occ.length - 1] - occ[0];
  const dRent = rent[0] > 0 ? (rent[rent.length - 1] / rent[0] - 1) * 100 : 0;
  return (
    <div className="deal">
      {/* the last quarterly entry, not today: every figure carries its date */}
      <div className="deal-head">Operating history to {xs[1]}</div>
      <div className="grid">
        <Row k="Occupancy" v={`${occ[occ.length - 1].toFixed(0)}%, ${dOcc >= 0 ? "+" : "−"}${Math.abs(dOcc).toFixed(0)} pts since purchase`} warn={dOcc < -5} />
        <Row k="In-place rent" v={`$${rent[rent.length - 1].toFixed(2)}/sf, ${dRent >= 0 ? "+" : "−"}${Math.abs(dRent).toFixed(0)}% since purchase`} />
        <Row k="NOI" v={`${usd(noi[noi.length - 1])}/yr`} bad={noi[noi.length - 1] < 0} strong />
      </div>
      <div className="chart-stack">
        <div className="chart-cap">Occupancy</div>
        <LineChart
          series={[{ label: "Occupied", color: "#2f7a72", pts: occ }]}
          xLabels={xs} height={104} yFmt={(v) => v.toFixed(0) + "%"} xAt={(i) => monthLabel(rows[i][0])}
        />
        <div className="chart-cap">In-place rent, $/sf</div>
        <LineChart
          series={[{ label: "In place", color: "#b07f1e", pts: rent }]}
          xLabels={xs} height={104} yFmt={(v) => "$" + v.toFixed(2)} xAt={(i) => monthLabel(rows[i][0])}
        />
        <div className="chart-cap">NOI, $/yr</div>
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
 * read on Research. A deed in lieu ends the default interest and marks your
 * record less than an auction, and it still costs you the building and, on a
 * loan you guaranteed, the same shortfall.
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
  const due = whenDue(game, w).m, monthsLeft = Math.max(0, (due ?? game.month) - game.month);
  const fee = Math.round(loan.balance * mood.feePct);
  const paydown = Math.round(loan.balance * mood.paydownPct);
  // handing the building back settles every loan on it
  const equity = value - bal - mezz;
  const filed = w.stage === "foreclosure";
  const extended = w.stage === "forbearance";
  // what handing it back leaves you owing on the loans you guaranteed (auction.rs handed_back)
  const owes = mood.handBackOwed, andOwe = owes > 0 ? `, owe ${usd(owes)}` : "";
  // every cure is paid from cash, then the line (playerworkout.rs cure_workout)
  const room = fundableNow(game, parcels, { bbl: w.bbl });
  // an extension's fee is paid from what there is, and the rest of it goes on the loan (playerworkout.rs pay_extension)
  const extNow = Math.round(Math.min(fee + paydown, Math.max(paydown, room))), extAdded = fee + paydown - extNow;
  const passes = passesNow(w);
  const canCure = room >= w.cure;
  const couponOk = room >= loan.monthlyPmt;
  const canAsk = !filed && w.asks < 1 && (loan.extensions ?? 0) < EXTENSIONS_MAX;
  // the ask is used up whatever they answer, and the answer is already known (workoutMood)
  // a first loan past its date is replaced by the firm on its own (playerworkout.rs auto_cure_if_funded)
  const over = overWorth(game, parcels, h);
  const renews = w.cause === "balloon" && !w.junior && !game.noAutoCure && !over;
  const limit = game.debtPolicy?.rollMaxJumpBp === undefined ? "" : ", unless the new rate exceeds your limit";
  const noAsk = !mood.willExtend ? "Extension would be refused today. One request per default."
    : room < paydown ? `Extension needs a ${usd(paydown)} paydown. Cash and credit ${usd(room)}.` : null;
  // one more mark on the record: do the agency and insurance lenders stop at it (pricing.rs sponsor_standing)?
  const st = sponsorStanding(game);
  const shutsOut = st.institutional && st.mark + HAND_BACK_MARK >= INSTITUTIONAL_LIMIT;
  return (
    <div className="page-section" id={WORKOUT_ID}>
      <div className="page-section-head neg">
        {filed ? "Foreclosure filed" : extended ? "Loan extended" : w.junior ? "Mezzanine default" : "Loan default"}
      </div>
      <div className="hint">
        {w.cause === "balloon" ? "Balloon unpaid." : w.cause === "covenant" ? "Covenant breach." : "Missed debt service."}{" "}
        {extended
          ? `Repay, refinance or sell by ${monthLabel(due!)}, ${monthsLeft} mo. Cash sweep until then.`
          : filed
            ? `Foreclosure auction ${monthLabel(due!)}${movedFrom(w)}, ${monthsLeft} mo. Expect a price below market.`
            : couponOk
              ? `No filing while debt service is paid${due === null ? "" : `, until ${monthLabel(due)}`}.`
              : `Next payment not covered. Lender can file from ${monthLabel(due!)}, ${monthsLeft} mo.`}
      </div>
      <div className="grid" style={{ marginBottom: 12 }}>
        <Row k="Lender" v={w.lender} />
        <Row k={mezz > 0 ? "Mortgage" : "Loan balance"} v={usd(bal)} strong />
        {mezz > 0 && <Row k="Mezzanine" v={usd(mezz)} />}
        <Row k="Lender's appraisal" v={usd(lenderValue(game, rec, h, parcels))} />
        <Row k="Market value today" v={usd(value)} />
        <Row k="Equity" v={usd(equity)} bad={equity < 0} strong={equity > 0} />
        <Row k="Recourse" v={loan.recourse ? "Full, you owe any shortfall" : "None"}
          bad={loan.recourse} />
        <Row k="Cure amount" v={usd(w.cure)} bad={!canCure} />
        <Row k="Cash and credit" v={usd(room)} bad={!canCure} />
      </div>
      <div className="hint" style={{ marginBottom: 8 }}>{mood.why.replace(/^NOI of/, "Last quarter's NOI of")}</div>
      {asking ? (
        <div className="pf-confirm">
          <div className="pf-confirm-h">Deed in lieu of foreclosure</div>
          <div>
            You lose {rec.address}. {owes > 0 ? `You guaranteed the loan and pay the ${usd(owes)} shortfall from your cash.` : "The debt is cleared."}
            {equity > 0 && !game.rivals?.some((r) => r.id === loan.holderFirmId && r.failedM === undefined) && " If it resells for more than the debt, the rest is yours, less tax."}
            {mood.handBackTax > 0 && ` It is taxed as a sale for the debt: ${usd(mood.handBackTax)}.`}
            {mood.handBackLoss > 0 && ` ${mezz > 0 ? "Its lenders lose" : `${w.lender} loses`} ${usd(mood.handBackLoss)}. A lender that loses money does not lend to you while it is on your record.`}
            {" "}Tenant deposits and open bills are paid from your cash. On your record for 10 yr.
            {shutsOut && " Agency and insurance lenders will stop lending to you."}
            {" "}<b>Cannot be undone.</b>
          </div>
          <div className="btn-row">
            <button className="btn btn-danger" onClick={() => { setAsking(false); handBackKeys(bbl); }}>Give deed{andOwe}</button>
            <button className="btn" onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="btn-row">
          {!passes && <button className="btn" disabled={!canCure} onClick={() => cureDefault(bbl)}>
            Cure, {usd(w.cure)}
          </button>}
          {canAsk && (
            <button className="btn" disabled={!!noAsk} onClick={() => askForbearance(bbl)}>
              Request extension{mood.willExtend ? `, ${usd(extNow)}${extAdded > 0 ? ` and ${usd(extAdded)} added to the loan` : ""}` : ""}
            </button>
          )}
          <button className="btn btn-danger" onClick={() => setAsking(true)}>
            Deed in lieu{andOwe}
          </button>
        </div>
      )}
      {!asking && (
        <div className="hint" style={{ marginTop: 8 }}>
          {passes ? filed ? "The loan passes its tests now. The auction stands until cash and credit cover debt service."
              : "The loan passes its tests now. The lender closes the file after 2 straight quarters of passing."
            : canCure
            /* playerworkout.rs tick_workouts: a bought extension runs to its date, "Ask me" pays nothing by itself, and
               otherwise auto_cure_if_funded runs every month */
            ? extended ? "Nothing is paid before the extension ends."
              : game.noAutoCure ? "Not paid until you pay it. The Debt page is set to ask first."
              : over ? OVER_WORTH
              : renews ? `At month end the firm refinances, with any gap paid from cash and credit${limit}.`
              : "At month end the cure is paid from cash and credit."
            : `${usd(w.cure - room)} short of the cure.${renews && !extended ? ` At month end the firm refinances if a lender quotes and cash and credit cover the gap${limit}.` : ""}`}
          {w.cause === "balloon" && game.noAutoCure && !extended && (loan.extensions ?? 0) < EXTENSIONS_MAX && ` ${LATE_EXTENSION}`}
        </div>
      )}
      {canAsk && !asking && (
        <div className="hint" style={{ marginTop: 8 }}>
          {noAsk ?? `Extension: 12 mo, ${share(mood.feePct)}% fee${room < fee + paydown ? " (any unpaid part added to the loan)" : ""}, ${mood.paydownPct > 0 ? `${share(mood.paydownPct)}% paydown, ` : ""}rate ${(loan.ratePct + mood.bumpPct).toFixed(2)}%, cash sweep. One request per default, 2 extensions per loan.`}
        </div>
      )}
      {!asking && equity <= 0 && loan.recourse && <div className="hint" style={{ marginTop: 8 }}>You owe any shortfall, after an auction or a deed in lieu.</div>}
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
      <div className="deal-head">Minimum lease</div>
      <Slider
        label="Minimum lease"
        value={v}
        min={0}
        max={max}
        step={500}
        editable
        onChange={(x) => setV(Math.max(0, Math.round(x)))}
        format={(x) => (x > 0 ? `${sf(x)} and up` : `Any, building minimum ${sf(floorSf)}`)}
        marks={[{ at: 0, label: "Any" }, { at: max, label: sf(max) }]}
        hint={v > 0 ? `Tenants under ${sf(v)} are declined. Renewals, expansions and leases of all remaining space are exempt.` : undefined}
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
      <div className="deal-head">Tenant demand</div>
      <div className="grid">
        <Row k="Tours, 12 mo" v={`${tours12}`} strong bad={tours12 === 0} />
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
              <Row k="Tenants seeking space" v={look.firms ? `${look.firms}, ${sf(Math.round(look.sf))}` : "None"} bad={look.firms === 0} />
              <Row k="Asking rent" v={`$${ask.toFixed(2)}/sf`} warn={ask > mkt * 1.04} />
              <Row k="Market rent" v={`$${mkt.toFixed(2)}/sf`} />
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
      <div className="deal-head">Leasing</div>

      {spec && (
        <div className="grid">
          <Row k="Pre-built suites" v={`${sf(spec.sf)} of ${USE_WORD[spec.use]}`} strong />
          <Row k={game.month >= spec.readyM ? "Status" : "Ready"}
            v={game.month >= spec.readyM ? "Ready, touring" : monthLabel(spec.readyM)} />
        </div>
      )}

      {!spec && q && leg && (
        <>
          {/* a step inside the desk, not a second title under its title */}
          <div className="ops-choice-k" style={{ margin: "4px 0 2px" }}>Pre-built suites</div>
          <div className="slider">
            <div className="slider-head">
              <span className="slider-label">{USE_WORD[leg.u]}, {sf(Math.round(leg.free))} vacant</span>
              <span className="slider-value">{sf(q.sf)}</span>
            </div>
            <input type="range" min={800} max={Math.round(leg.free)} step={100} value={want}
              style={{ ["--fill" as string]: `${((want - 800) / Math.max(1, leg.free - 800)) * 100}%` }}
              onChange={(e) => setSize(Number(e.target.value))} />
          </div>
          <div className="grid">
            <Row k="Cost" v={usd(q.cost)} strong />
            <Row k="Ready" v={monthLabel(q.readyM)} />
          </div>
          <div className="hint">
            About 2x tours, +5% rent, little TI. Cost is spent even if it stays vacant.
          </div>
          <button className="btn" onClick={() => prebuild(bbl, leg.u, q.sf)}>
            Pre-build {sf(q.sf)}, {usd(q.cost)}
          </button>
        </>
      )}

      {extends_.length > 0 && (
        <>
          <div className="page-section" style={{ marginTop: 12 }}>Blend and extend</div>
          <table className="tbl">
            <thead>
              <tr><th>Tenant</th><th className="num">Leased</th><th className="num">In place</th><th className="num">Market</th><th className="num">New rent</th><th className="num">New end</th><th /></tr>
            </thead>
            <tbody>
              {extends_.slice(0, 5).map((e) => (
                <tr key={e.idx}>
                  <td>{e.name}</td>
                  <td className="num">{sf(h.tenants[e.idx]?.sf ?? 0)}</td>
                  <td className="num">${e.current.toFixed(0)}</td>
                  <td className="num">${e.market.toFixed(0)}</td>
                  <td className={"num" + (e.newRent < e.current ? " neg" : "")}>${e.newRent.toFixed(0)}</td>
                  <td className="num">{monthLabel(e.newEndM)}</td>
                  <td><button className="btn-mini" onClick={() => extendLease(bbl, e.idx)}>Extend, {usd(e.cost)}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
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
  const lot = Math.max(1, rec.lotArea), at = cityAppraisal(game, bbl);
  const land = <Row k={`Land appraisal, ${monthLabel(at.landM)}`} v={`${usd(Math.round(at.land * lot))}, $${at.land.toFixed(0)}/sf`} />;
  const USE_LABEL: Record<string, string> = {
    office: "Office", multifamily: "Apartments", retail: "Retail", industrial: "Industrial",
  };
  if (read.winner === "builder" && s) {
    return (
      <div className="grid">
        <Row k="Priced as" v={`${USE_LABEL[s.use] ?? s.use}, ${floorsOf(s.floors)}`} strong />
        <Row k="Stabilized value" v={`$${s.valuePsf.toFixed(0)}/sf`} />
        <Row k="Build cost" v={`$${s.costPsf.toFixed(0)}/sf`} />
        <Row k="A builder pays" v={`${usd(Math.round(read.builder * lot))}, $${read.builder.toFixed(0)}/sf`} />
        {land}
      </div>
    );
  }
  return (
    <div className="grid">
      <Row k="Priced as" v={s ? `${USE_LABEL[s.use] ?? s.use}, not worth building` : "None worth building"} strong />
      {s && <Row k="Stabilized value" v={`$${s.valuePsf.toFixed(0)}/sf`} />}
      {s && <Row k="Build cost" v={`$${s.costPsf.toFixed(0)}/sf`} />}
      {s && <Row k="A builder pays" v={read.builder > 0 ? `$${read.builder.toFixed(0)}/sf` : "$0"} />}
      <Row k="Hold value" v={`${usd(Math.round(read.holder * lot))}, $${read.holder.toFixed(0)}/sf`} />
      {land}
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
  // (the empty lots; one with a building on it joins on the building's own Site page, where its demolition is priced)
  const { eligible: all, blocked } = useAssembleCandidates(game, parcels, adjacency, bbl), eligible = all.filter((x) => !x.clear);
  const h = game.holdings[bbl];
  const rec = h ? resolveRec(parcels, game, bbl) : null;
  if (!h || !rec) return null;

  const vacant = rec.class === "land" && rec.bldgArea === 0;
  const children = siteDeeds(game, bbl).slice(1);
  const selfBlocked = !vacant
    ? `demolish the ${useLabel(rec).toLowerCase()} first`
    : game.groundLeases?.[bbl] ? "land is ground leased"
    : signedSale(game, bbl) ? "under contract to a buyer"
    : null;
  if (!children.length && !eligible.length && !blocked.length) return null;

  const livePicked = picked.filter((n) => eligible.some((x) => x.bbl === n));
  const pickedDeeds = livePicked.reduce((a, n) => a + siteDeeds(game, n).length, 0);
  const cost = mergeCost(game, siteDeeds(game, bbl).length + pickedDeeds);
  const addedArea = livePicked.reduce((a, n) => a + siteLotArea(game, parcels, n), 0);
  // the paper on every lot in the filing comes off at the closing
  const payoff = livePicked.length ? assemblyPayoff(game, [bbl, ...livePicked]) : { due: 0, balance: 0, penalty: 0, deeds: [] as string[] };
  // THE SITE AS THE ENGINE WILL RESOLVE IT: the picked deeds folded in, so the
  // preview reads the same land and land price the Build desk will plan
  // against after the filing.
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
      {!embedded && <div className="deal-head">Assemble lots</div>}
      {selfBlocked && (eligible.length > 0 || blocked.length > 0) && (
        <div className="hint">
          Cannot assemble: {selfBlocked}. Every lot must be vacant.
        </div>
      )}
      {children.length > 0 && (
        <div className="hint">
          Assembled site, {children.length + 1} lots, {sf(rec.lotArea)}
        </div>
      )}
      {(eligible.length > 0 || blocked.length > 0) && (
        <>
          <div className="page-section" style={{ marginTop: 2 }}>
            Adjoining lots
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
                <button key={x.bbl} aria-pressed={on} className={"neighbor" + (on ? " neighbor-on" : "")}
                  disabled={!!selfBlocked}
                  onClick={() => setPicked(on ? livePicked.filter((n) => n !== x.bbl) : [...livePicked, x.bbl])}>
                  <span className="neighbor-addr">{x.rec?.address ?? x.bbl}</span>
                  <span className="neighbor-meta">
                    {sf(x.area)}{x.deeds > 1 ? `, ${x.deeds} lots assembled` : ""}{x.loan > 0 ? `, ${usd(x.loan)} loan payoff` : ""}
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
                <Row k="Assembled site" v={sf(after.lotArea)} strong />
                <Row k="Site today" v={sf(rec.lotArea)} />
                {(() => {
                  const before = plateEfficiency(rec.lotArea * 0.62);
                  const after = plateEfficiency((rec.lotArea + addedArea) * 0.62);
                  const gain = (after / before - 1) * 100;
                  return gain > 0.5
                    ? <Row k="Floor efficiency" v={`+${gain.toFixed(1)}%`} />
                    : null;
                })()}
                {(() => {
                  const now = landPsfNow(rec, game.econ);
                  const then = landPsfNow(after, game.econ);
                  const d = (then / Math.max(1, now) - 1) * 100;
                  return Math.abs(d) > 0.5
                    ? <Row k="Land value/sf" v={`${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(1)}%`} />
                    : null;
                })()}
                <Row k="Survey, title, legal" v={usd(cost)} />
                {payoff.due > 0 && (
                  <Row k="Loan payoff" v={`${usd(payoff.due)}${payoff.penalty > 0 ? `, incl. ${usd(payoff.penalty)} ${chargeWords(payoff.penalty, payoff.deeds.reduce((n, d) => n + (game.holdings[d] ? fileDueOn(game.holdings[d]) : 0), 0))}` : ""}, ${payoff.deeds.length} lot${payoff.deeds.length === 1 ? "" : "s"}`} />
                )}
                {payoff.due > 0 && <Row k="Cash at closing" v={usd(cost + payoff.due)} strong />}
              </div>
              <OffMarket bbls={[bbl, ...livePicked]} className="hint" />
              <button
                className="btn"
                onClick={() => {
                  assemble([bbl, ...livePicked], { payoff: payoff.due > 0 });
                  setPicked([]);
                  onDone?.();
                }}
              >
                Assemble, {usd(cost + payoff.due)}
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
          <strong>{n} adjoining lot{n === 1 ? "" : "s"} owned</strong>
        </div>
        <button type="button" className={"btn btn-sm" + (open ? "" : " btn-on")} onClick={() => setOpen(!open)}>{open ? "Close" : "Assemble"}</button>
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

/** How a ground rent moves. A market reset's timing and cap are the quote's own. */
const escalation = (q: NonNullable<ReturnType<typeof groundLeaseQuote>>) => q.review === "fixed" ? `+${q.stepPct}% every ${q.stepEveryM / 12} yr`
  : q.review === "cpi" ? "CPI yearly, 2% to 4%" : `Market reset every ${q.stepEveryM / 12} yr, max +${(q.fmvCapPct ?? 3.5).toFixed(1)}%/yr`;

function LandDeskLive({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const adjacency = useStore((s) => s.adjacency);
  const select = useStore((s) => s.select);
  const focus = useStore((s) => s.focus);
  const { groundLease, pullGroundOffer } = useStore.getState();
  const [years, setYears] = useState(GROUND_TOWER_TERM_MIN);
  const [review, setReview] = useState<GroundReview>("fixed");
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
    const job = (game.cityJobs ?? []).find((j) => j.bbl === bbl && j.groundLease);
    const nextReview = rev === "fixed"
      ? `${monthLabel(gl.lastStepM + gl.stepEveryM)}, +${gl.stepPct}%`
      : rev === "cpi"
        ? `${monthLabel(gl.lastStepM + gl.stepEveryM)}, CPI, 2% to 4%`
        : `${monthLabel(gl.lastStepM + gl.stepEveryM)}, to market, max +${(gl.fmvCapPct ?? 3.5).toFixed(1)}%/yr`;
    return (
      <div className="deal">
        <div className="deal-head">Ground lease</div>
        <div className="grid">
          <Row k="Tenant" v={gl.tenant} />
          <Row k="Ground rent" v={`${usd(gl.rentYr)}/yr, NNN`} strong />
          <Row k="Rent adjustment" v={`${GROUND_REVIEW_LABEL[rev]}, ${nextReview}`} />
          <Row k="Leased fee value" v={usd(fee)} strong />
          <Row k="Reversion" v={`${monthLabel(gl.endM)}, ${yrsLeft.toFixed(0)} yr`} />
          {job && !gl.builtM && (
            <Row k="Under construction" v={`${floorsOf(job.floors)}, ${USE_WORD[job.use as keyof typeof USE_WORD] ?? job.use}, delivers ${monthLabel(job.deliverM)}`} />
          )}
          {gl.builtM !== undefined && (
            <Row k="Tenant's building" v={`${gl.floors ? `${floorsOf(gl.floors)}` : "Built"}${gl.use ? `, ${USE_WORD[gl.use as keyof typeof USE_WORD] ?? gl.use}` : ""}, delivered ${monthLabel(gl.builtM)}`} />
          )}
        </div>
        <div className="hint">
          Land and building revert to you at lease end or on tenant default. The lease transfers with a sale.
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
        <div className="deal-head">Assembled lot</div>
        <div className="hint">
          Part of {parent?.address ?? isChild}.
        </div>
        <button
          className="btn"
          onClick={() => { select(isChild); focus(isChild, true); }}
        >
          Open site
        </button>
      </div>
    );
  }

  const vacant = rec.class === "land" && rec.bldgArea === 0;
  const landmarked = game.landmarks?.[bbl] !== undefined;
  const planning = landmarked && (
    <div className="hint">
      Historic landmark. {HISTORIC_STOPS} Rents about 7% above market.
    </div>
  );

  if (!vacant && !touch && children.length === 0) {
    return landmarked
      ? <div className="deal"><div className="deal-head">Land</div>{planning}</div>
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
          <div className="page-section" style={{ marginTop: 12 }}>Ground lease offered</div>
          <div className="grid">
            <Row k="Offered since" v={`${monthLabel(offer.sinceM)}${game.month - offer.sinceM > 0 ? `, ${game.month - offer.sinceM} mo` : ""}`} />
            <Row k="Rent adjustment" v={GROUND_REVIEW_LABEL[offer.review ?? "fixed"]} />
            <Row k="Term" v={`${offer.years} yr`} />
            {oq && <Row k="Ground rent" v={`${usd(oq.rentYr)}/yr, NNN`} strong />}
            {oq && <Row k="Escalation" v={escalation(oq)} />}
          </div>
          <div className="hint">
            Rent is set at market in the month a tenant signs.
          </div>
          <button className="btn" onClick={() => pullGroundOffer(bbl)}>Withdraw offer</button>
        </>
      )}
      {vacant && !offer && glBlocked && (
        <>
          <div className="page-section" style={{ marginTop: 12 }}>Ground lease</div>
          <div className="hint">{glBlocked}</div>
        </>
      )}
      {q && (
        <>
          <div className="page-section" style={{ marginTop: 12 }}>Ground lease</div>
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
              <span className="slider-value">{years} yr</span>
            </div>
            <input type="range" min={GROUND_TERM_MIN} max={99} step={1} value={years}
              style={{ ["--fill" as string]: `${((years - GROUND_TERM_MIN) / (99 - GROUND_TERM_MIN)) * 100}%` }}
              onChange={(e) => setYears(Number(e.target.value))} />
          </div>
          <div className="grid">
            <Row k="Ground rent" v={`${usd(q.rentYr)}/yr, NNN, ${q.capPct}% of land value`} />
            <Row k="Escalation" v={escalation(q)} />
            <Row k="Reversion" v={`${monthLabel(game.month + years * 12)}, ${q.padOnly ? "land only, building if you buy it" : "land and building"}`} />
            <Row k="Allowed" v={q.padOnly ? `Small buildings only, towers need ${GROUND_TOWER_TERM_MIN} yr` : "Towers allowed"} />
          </div>
          <div className="hint">
            You pay land taxes until a tenant signs.{review === "fmv" ? " Market reset takes longer to place." : ""}
          </div>
          <OffMarket bbls={[bbl]} className="hint" />
          <button className="btn" onClick={() => groundLease(bbl, years, review)}>
            Offer ground lease
          </button>
        </>
      )}
    </div>
  );
}

