import { OwnerMark, purseWords } from "@/ui/kit/Owner";
import { useEffect, useRef, useState, Fragment } from "react";
import { consentFor } from "@/iface/gen/vehicles";
import { BankLink, classWord } from "@/ui/panels/BankProfile";
import Slider from "@/ui/Slider";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { ownedHoldingValue, resolveRec, ownedContractNoiYr } from "@/iface/gen/value";
import { productById, payOffDue, rateCapCost, capStrikeFor, loanLender, dscr as loanDscr, ltv as loanLtv, statedLtv, ltvTested, covenantNoiYr, lenderValue } from "@/iface/gen/debt";
import { PRODUCTS } from "@/shared/debt";
import { fundableNow, lineCovenant, locRate, spendable } from "@/iface/gen/credit";
import type { FacilityQuote, GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { facilityQuotes, facilityMetrics, facilityStatus, facilityDrawTerms, pledgeable, pledged, releaseCost, allocatedAmount } from "@/iface/gen/facility";
import { FACILITY_MIN_ASSETS, RELEASE_PREMIUM } from "@/shared/facility";
import { usd, cover, coverTitle } from "@/ui/format";
import { atRisk, plainTerms, PrivateOffer, RefiSection, yearsWord } from "@/ui/panels/RefiDesk";
import { Gloss } from "@/ui/Glossary";
import { Big, Row } from "@/ui/panels/shared";
import { CreditLine } from "@/ui/panels/CreditLineDesk";
import { MaturityWall } from "@/ui/rollups/MaturityWall";
import { YourCash } from "@/ui/panels/BanksDesk";
import { tabCounts } from "@/ui/desks";
import "@/ui/cleanup-capital.css";
import { useNativeReads } from "@/state/nativeReads";
import { useDeskView } from "@/ui/deskView";


/**
 * The saves page. The slot manager used to live at the bottom of the Books
 * page, below the ledger and the milestone list, which is why nobody knew the
 * game could be saved at all. Loading a game is not an accounting task.
 */
/**
 * SETTINGS. The first thing in here exists because of a sentence from the
 * owner: "sometimes I want to simulate the game" — twenty years of Advance
 * with nothing taking the screen hostage. Every pop-up decision also lives on
 * a page, so the master switch costs nothing but the interruptions. The other
 * rows are the switches that already existed, gathered where a person would
 * look for them.
 */
/**
 * THE ONE PAGE THAT ASSUMES YOU HAVE NEVER DONE THIS.
 *
 * Every other screen in this game is written for somebody who already knows
 * what a cap rate is — the tooltips explain what a NUMBER means, not what the
 * IDEA is, which is only useful once you have the idea. The owner asked for
 * "very basic", and the test applied here is that a reader who has never heard
 * the words should be able to buy their first building afterwards and know why.
 *
 * It uses the player's OWN market for the worked example rather than invented
 * round numbers, because a primer that says "imagine a 7% cap" and a game
 * showing 8.34% has just taught somebody that the primer is not about this.
 * Three ideas, in the order they depend on each other — the income, the yield,
 * the value — and then the two traps that follow from them.
 */

// Everything about who is paying you rent, in one room: occupancy by
// building, the whole rent roll, what rolls when, and the agent switch.
/**
 * THE DEBT PAGE — the whole balance sheet's borrowing on one screen.
 *
 * Every number here existed somewhere before and none of them existed
 * together. A player wanting to know what their book actually owed had to open
 * every building in turn, read a loan card each, and hold the weighted average
 * coupon in their head — which is not a thing anybody does, so nobody knew
 * their own WAM, their fixed/floating split, or how much was maturing in the
 * next three years until a balloon landed on them.
 *
 * The order is the order a lender's credit memo puts them in: what you owe,
 * what it costs, what covers it, when it comes due, and what could go wrong.
 */
/**
 * WHAT THE POOL WILL COST AND WHAT WILL COVER IT — before you sign, not after.
 *
 * The two facts a borrower needs to decide a facility were computed inside
 * `facilityQuotes` and thrown away: the monthly cheque and the coverage it
 * leaves. So the card advertised a borrowing base and a coupon, and the first
 * time anybody saw the payment or the DSCR was on the covenant test the month
 * after closing.
 *
 * Every number here comes out of `facilityDrawTerms`, which is the same function
 * the close and the monthly covenant test use. Not "the same formula" — the same
 * function, so the card and the lender cannot disagree. The tests compare what is
 * printed: a pool drawn to its limit lands a hair under its own minimum.
 */
const under = (x: number, min: number) => Math.round(x * 100) < Math.round(min * 100);
const mostYouCan = (qt: FacilityQuote) =>
  `${usd(qt.base)}, limited by ${qt.binding === "advance rate" ? "the buildings' value" : qt.binding.startsWith("what") ? qt.binding : "their income"}`;
const termsOf = (qt: FacilityQuote) =>
  `${qt.ioM ? `Interest-only for ${yearsWord(qt.ioM)}, then paid down over ${qt.amortYears} years` : `Paid down over ${qt.amortYears} years`} · due in ${yearsWord(qt.termM)}`;

/** The payment and coverage once the interest-only years are over; null for a loan paid down from the start. */
const afterIo = (qt: FacilityQuote, draw: number) =>
  qt.ioM > 0 ? facilityDrawTerms(draw, qt.ratePct, 0, qt.amortYears, qt.quality.noi, qt.quality.value) : null;

function DrawTerms({ qt, draw }: { qt: FacilityQuote; draw: number }) {
  useNativeReads();
  const t = facilityDrawTerms(draw, qt.ratePct, qt.ioM, qt.amortYears, qt.quality.noi, qt.quality.value);
  const later = afterIo(qt, draw);
  return (
    <>
      <Row
        k="Income of these buildings (NOI)"
        v={`${usd(Math.round(qt.quality.noi))} a year · ${usd(Math.round(qt.quality.noi - t.annualDs))} left after loan payments`}
        bad={qt.quality.noi - t.annualDs < 0}
        title="What today's leases bring in after running costs. Empty space counts for nothing."
      />
      <Row k="Loan payments" v={`${usd(t.monthlyPmt)} a month · ${usd(t.annualDs)} a year`} strong />
      <Row
        k="DSCR"
        v={`${t.dscr.toFixed(2)}× · the lender wants at least ${qt.minDSCR.toFixed(2)}×`}
        bad={under(t.dscr, qt.minDSCR)}
        strong
      />
      {later && <Row k={`After ${yearsWord(qt.ioM)}`} title="When the interest-only years end you also pay the loan down, so the payment rises."
        v={`${usd(later.monthlyPmt)} a month · DSCR ${later.dscr.toFixed(2)}×`} bad={under(later.dscr, qt.minDSCR)} />}
      <Row
        k="LTV"
        v={`${(t.ltv * 100).toFixed(0)}% · the lender allows up to ${(qt.advance * 100).toFixed(0)}%`}
        bad={under(qt.advance, t.ltv)}
      />
    </>
  );
}

/** The covenant warning for the slider, from the same terms the rows show. The pool is first tested
 *  a year after it is signed (facility.rs), so a thin one opens clean and is swept later. */
function drawHint(qt: FacilityQuote, draw: number): string {
  const t = facilityDrawTerms(draw, qt.ratePct, qt.ioM, qt.amortYears, qt.quality.noi, qt.quality.value);
  if (under(t.dscr, qt.minDSCR)) {
    return `Coverage ${t.dscr.toFixed(2)}× is under the ${qt.minDSCR.toFixed(2)}× minimum. The lender tests it after 12 months and then keeps the buildings' spare cash. Borrow less.`;
  }
  const later = afterIo(qt, draw);
  if (later && under(later.dscr, qt.minDSCR)) {
    return `Coverage falls to ${later.dscr.toFixed(2)}× when the interest-only years end, under the ${qt.minDSCR.toFixed(2)}× minimum. The lender then keeps the buildings' spare cash. Borrow less, or raise their income by then.`;
  }
  return `${usd(t.monthlyPmt)} a month · coverage ${t.dscr.toFixed(2)}×`;
}

/** What is wrong with the firm's borrowing today, the most urgent first, each with the place to act on it. */
function debtAlarms(game: GameState, parcels: ParcelTable, secured: number, wall: number): { text: string; act: string; go: () => void }[] {
  const st = useStore.getState();
  const out: { text: string; act: string; go: () => void }[] = [];
  const jump = (to: string) => () => useStore.setState({ pageJump: to });
  const addr = (bbl: string) => parcels[bbl]?.address ?? bbl;
  if (game.cash < 0) {
    // sim's insolvency clock: a building goes in the sixth month below zero, and one a month after that
    const left = Math.max(1, 6 - (game.insolventMs ?? 0));
    const seized = !game.setup?.sandbox && Object.keys(game.holdings).length > 0;
    out.push({
      text: `Cash is ${usd(Math.round(game.cash))}.${seized ? ` Lenders seize a building ${left === 1 ? "next month" : `in ${left} months`} unless it is back above zero.` : ""}`,
      act: "Open portfolio", go: () => st.setPage("portfolio"),
    });
  }
  for (const w of Object.values(game.workouts ?? {})) {
    out.push({
      text: `${addr(w.bbl)}: the ${w.junior ? "mezzanine " : ""}loan is in ${w.stage === "foreclosure"
        ? `foreclosure. Settle it before ${monthLabel(w.saleM ?? w.decideM)} or the building is auctioned.`
        : `default. Settle it by ${monthLabel(w.decideM)}, or the lender can take the building if you miss a payment.`}`,
      act: "Open building", go: () => st.openProperty(w.bbl, "money"),
    });
  }
  const f = game.facility;
  if (f?.accelM !== undefined) out.push({ text: "The portfolio facility was called in. Its buildings are sold unless you repay or refinance it.", act: "Show ↓", go: jump("Portfolio facility") });
  else if (f?.noticedM !== undefined) out.push({ text: "The portfolio facility is due. Refinance it or pay it down.", act: "Show ↓", go: jump("Portfolio facility") });
  else if (f?.breachedSince !== undefined) out.push({ text: "The portfolio facility broke a loan covenant. The lender keeps the buildings' spare cash until it passes.", act: "Show ↓", go: jump("Portfolio facility") });
  const over = (game.loc?.balance ?? 0) > 0 ? game.loc.balance - lineCovenant(game, parcels).limit : 0;
  if (over > 1000) out.push({ text: `The line of credit is ${usd(Math.round(over))} over its limit. The bank wants that back.`, act: "Show ↓", go: jump("Line of credit") });
  const swept = Object.values(game.holdings).filter((h) => h.loan?.sweep && !game.workouts?.[h.bbl]);
  if (swept.length) {
    out.push({
      text: `${swept.length === 1 ? `${addr(swept[0].bbl)} broke a loan covenant. The lender keeps that building's` : `${swept.length} buildings broke a loan covenant. Their lenders keep those buildings'`} spare cash.`,
      act: "Show ↓", go: jump("Loan by loan"),
    });
  }
  if (game.privateBorrowQuotes?.length) out.push({ text: "A private lender has made you an offer.", act: "Show ↓", go: jump("Private loan offers") });
  if (secured > 0 && wall / secured > 0.35) out.push({ text: `${Math.round((wall / secured) * 100)}% of your mortgage debt comes due within 3 years.`, act: "Show ↓", go: jump("Loans due") });
  return out;
}

const MonthsLeft = ({ n }: { n: number }) => (
  <div className={"debt-sub " + (n <= 12 ? "neg" : "dim")}>{n <= 0 ? "due now" : `${n} month${n === 1 ? "" : "s"} left`}</div>
);

export function DebtPage() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const { releaseFacility, repayFacility: payFac } = useStore.getState();
  // The pool refinancing goes through the store like every other money action.
  // Read optionally: the engine function is the contract, and this desk must not
  // fail to compile against a store wrapper that has not landed yet.
  const refiFacility = useStore.getState().refiFacility;
  // WHICH LOAN HAS ITS REFINANCING OPEN. The debt page is where a borrower
  // decides what to do about their debt, and until now the only door to the
  // refinance desk was the property record or a row on the portfolio — two
  // screens away from the maturity ladder that tells you which loan needs it.
  // The Lenders page opens it on a loan coming due (openViewOn).
  const [asked, , linked] = useDeskView<string>("debt", "", Object.keys(game.holdings));
  const [refiRow, setRefiRow] = useState<string | null>(asked || null);
  useEffect(() => { if (linked) setRefiRow(asked || null); }, [linked]);
  // The panel opens under the whole table, often a screen away from the button that opened it.
  const refiRef = useRef<HTMLDivElement>(null);
  const showRefi = () => refiRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  useEffect(() => { if (refiRow) showRefi(); }, [refiRow]);
  // Links on other pages still ask for this section by its old name.
  const pageJump = useStore((s) => s.pageJump);
  useEffect(() => { if (pageJump === "The maturity wall") useStore.setState({ pageJump: "Loans due" }); }, [pageJump]);
  const [pool, setPool] = useState<string[]>([]);
  const [prod, setProd] = useState<string>("savings");
  const [lev, setLev] = useState(1);
  const [building, setBuilding] = useState(false);
  // The pool's own refinancing desk — open on demand, because re-quoting a pool
  // walks every pledged deed and there is no reason to pay for it on every render.
  const [refiFac, setRefiFac] = useState(false);
  const [payAmt, setPayAmt] = useState(0);
  const [refiProd, setRefiProd] = useState<string>("");
  const [refiLev, setRefiLev] = useState(1);

  const rows = Object.values(game.holdings)
    .map((h) => {
      const rec = resolveRec(parcels, game, h.bbl);
      return {
        h, rec,
        v: rec ? ownedHoldingValue(game, parcels, h) : 0,
        noi: rec ? ownedContractNoiYr(game, parcels, h) : 0,
      };
    })
    .filter((r) => r.rec);

  // ---- the aggregates, which is the point of the page ----------------------
  const agg = (() => {
    let bal = 0, wRate = 0, wam = 0, flo = 0, wall36 = 0, ds = 0, noi = 0, val = 0, recourseBal = 0;
    let ioBal = 0, n = 0;
    let mezzBal = 0;
    // THE COVENANT'S OWN COVERAGE (playtest M3): the figure each loan is tested
    // on is the last 12 months' NOI over its senior payment (`dscr`), not the
    // in-place roll. Summed over the senior loans, it is what the lenders read.
    // The tile shows the in-place figure (every payment counted), this one is in its hover.
    let covNoi = 0, covDs = 0;
    for (const { h, v, noi: nn, rec } of rows) {
      val += v; noi += nn;
      const l = h.loan;
      if (l && rec && l.monthlyPmt > 0) { covNoi += covenantNoiYr(game, rec, h); covDs += l.monthlyPmt * 12; }
      const m = h.mezz && h.mezz.balance > 0 ? h.mezz : null;
      if (!l && !m) continue;
      if (l) {
        n++;
        bal += l.balance;
        wRate += l.balance * l.ratePct;
        wam += l.balance * Math.max(0, (l.maturityM - game.month) / 12);
        if (l.floating ?? l.product === "float") flo += l.balance;
        if (l.maturityM - game.month <= 36) wall36 += l.balance;
        if (game.month < l.ioUntilM) ioBal += l.balance;
        if (productById(l.product).recourse) recourseBal += l.balance;
        ds += l.monthlyPmt * 12;
      }
      if (m) {
        if (!l) n++;
        bal += m.balance;
        mezzBal += m.balance;
        wRate += m.balance * m.ratePct;
        wam += m.balance * Math.max(0, (m.maturityM - game.month) / 12);
        if (m.maturityM - game.month <= 36) wall36 += m.balance;
        if (game.month < m.ioUntilM) ioBal += m.balance;
        ds += m.monthlyPmt * 12;
      }
    }
    const f = game.facility;
    if (f) {
      n++;
      bal += f.balance;
      wRate += f.balance * f.ratePct;
      wam += f.balance * Math.max(0, (f.maturityM - game.month) / 12);
      if (f.maturityM - game.month <= 36) wall36 += f.balance;
      if (game.month < f.ioUntilM) ioBal += f.balance;
      if (f.recourse) recourseBal += f.balance;
      if (f.floating) flo += f.balance;
      ds += f.monthlyPmt * 12;
    }
    // Construction facilities are debt too, and they are the debt most likely
    // to be forgotten: they are drawn a bit at a time and they balloon on
    // delivery, which is exactly when the building earns nothing.
    let cons = 0, consDs = 0, consOf = 0;
    for (const d of Object.values(game.developments ?? {})) {
      cons += d.loanBalance;
      consOf += d.commitment;
      consDs += (d.loanBalance * d.ratePct) / 100;
    }
    const loc = game.loc?.balance ?? 0;
    const locDs = (loc * locRate(game)) / 100;
    const total = bal + cons + loc;
    return {
      bal, mezzBal, cons, consOf, loc, total, n,
      // over everything in the total: the line and the construction loans carry a rate too
      rate: total > 0 ? wRate / total + (consDs + locDs) / total * 100 : 0,
      wam: bal > 0 ? wam / bal : 0,
      floShare: bal > 0 ? flo / bal : 0,
      ioShare: bal > 0 ? ioBal / bal : 0,
      recourseShare: bal > 0 ? recourseBal / bal : 0,
      wall36, val, noi,
      ds: ds + consDs + locDs,
      ltv: val > 0 ? total / val : 0,
      dscr: ds + consDs + locDs > 0 ? noi / (ds + consDs + locDs) : null,
      dy: total > 0 ? noi / total : null,
      covDscr: covDs > 0 ? covNoi / covDs : null,
    };
  })();


  const fac = game.facility;
  const facM = facilityMetrics(game, parcels);
  const candidates = pledgeable(game, parcels);
  const quotes = building && pool.length >= FACILITY_MIN_ASSETS ? facilityQuotes(game, parcels, pool) : [];
  const qt = quotes.find((x) => x.productId === prod) ?? quotes.find((x) => x.available) ?? quotes[0];
  // Re-underwritten against the deeds still in the pool, through the same
  // function the engine's own renewal test uses.
  const facQuotes = fac && refiFac
    ? facilityQuotes(game, parcels, fac.bbls.filter((b) => game.holdings[b]))
    : [];
  const rqt = facQuotes.find((x) => x.productId === refiProd)
    ?? facQuotes.find((x) => x.available)
    ?? facQuotes[0];

  const facWell = !!fac && fac.accelM === undefined && fac.noticedM === undefined && fac.breachedSince === undefined
    && !(fac.arrearsMs ?? 0) && fac.maturityM - game.month > 24;
  // the engine keeps two buildings behind a facility with a balance
  const lastTwo = !!fac && fac.balance > 0 && fac.bbls.length <= FACILITY_MIN_ASSETS;
  const twoWhy = `The facility needs at least ${FACILITY_MIN_ASSETS} buildings. Repay it in full to free them.`;
  const toYou = qt ? Math.floor(qt.base * lev) - qt.payoff - qt.penalties - Math.round(Math.floor(qt.base * lev) * (0.01 + qt.points)) : 0;

  const purse = fac || building ? spendable(game, parcels).total : 0;
  const needs = (n: number) => n > purse && <span className="hint neg">You need {usd(n)}. Cash and line of credit: {usd(purse)}.</span>;

  // WHY THE BADGE IS LIT, BEFORE ANYTHING ELSE, the most urgent first.
  const counts = tabCounts(game);
  const alarms = debtAlarms(game, parcels, counts.debtBal ?? 0, counts.debtWall ?? 0).slice(0, 4);

  // NOTHING OWNED, NOTHING OWED: every tile and section below would be a dash.
  if (!rows.length && agg.total <= 0 && !Object.keys(game.developments).length) {
    return (
      <div>
        <YourCash />
        <div className="hint">No loans yet. You choose a loan when you buy a building.</div>
        <div className="btn-row">
          <button type="button" className="btn btn-buy" onClick={() => useStore.getState().setPage("market")}>Buildings for sale</button>
        </div>
      </div>
    );
  }
  return (
    <div>
      {alarms.map((a) => (
        <div key={a.text} className="desk-alarm" role="status">
          <span className="desk-alarm-mark" aria-hidden="true">!</span>
          <span>{a.text}</span>
          <button type="button" className="btn btn-sm" onClick={a.go}>{a.act}</button>
        </div>
      ))}
      <div className="stat-strip">
        <Big label="Total debt" value={usd(agg.total)} />
        <Big label="Average rate" title="The interest rate across everything you owe today, the line of credit and construction loans included. Bigger loans count for more." value={agg.rate > 0 ? agg.rate.toFixed(2) + "%" : "—"} />
        <Big label="LTV, appraised value" title="Loan to value: everything you owe, the line of credit and construction loans included, over what your buildings are worth. A building counts at its cost until its first January, then at the yearly appraisal. Lenders test each loan on their own appraisal: see the LTV column below." value={agg.val > 0 ? (agg.ltv * 100).toFixed(0) + "%" : "—"} warn={agg.ltv > 0.75} />
        <Big label="Coverage (DSCR)" title={`How many times your income covers your loan payments: a year of income from today's leases, after running costs, over a year of every payment, the line of credit and construction loans included. Below 1.00× the income does not pay the debt.${agg.covDscr !== null ? ` On the lenders' own test, the last 12 months over first mortgages alone, it is ${agg.covDscr.toFixed(2)}×.` : ""}`}
          value={cover(agg.dscr)} bad={agg.dscr !== null && under(agg.dscr, 1)} warn={agg.dscr !== null && under(agg.dscr, 1.25)} />
        <Big label="Debt yield" title="A year of building income (NOI) over everything you owe. Lenders want 8% or more." value={agg.dy !== null ? (agg.dy * 100).toFixed(1) + "%" : "—"} bad={agg.dy !== null && agg.dy < 0.08} />
        <Big label="Average time left, mortgages" title="Years until your mortgages come due, on average. Bigger loans count for more. The line of credit has no due date and is not counted." value={agg.wam > 0 ? agg.wam.toFixed(1) + " years" : "—"} warn={agg.wam > 0 && agg.wam < 3} />
      </div>
      {/* The player's cash and Treasury bills, moved here from Markets (MARKETS_PLAN M5): not a market fact. */}
      <YourCash />

      {/* ---- every loan, one row each ---------------------------------- */}
      {/* FIRST, because it is the page: each loan against its own covenants
          (the engine's `dscr` / `ltv`, the same reads the quarterly test
          makes), when it comes due, whether it is swept, and what leaving
          early costs today (`payOffDue`). Soonest maturity first. */}
      <div className="page-section">Loan by loan</div>
        <div className="debt-loans-wrap">
        <table className="tbl debt-loans">
          <thead>
            <tr>
              <th>Building</th><th>Lender</th><th className="num">Balance</th><th className="num">Rate</th>
              <th className="num has-gloss" title="Coverage: the building's income over the last 12 months, after running costs, over a year of loan payments. The second figure is the least the lender accepts. Tested every quarter: below it the lender keeps the building's spare cash until two quarters pass.">DSCR / min</th>
              <th className="num has-gloss" title="Loan to value: the loan over the lender's own appraisal, taken at closing and updated once a year, so it can differ from your appraised value. The second figure is the most the lender accepts. Hover a figure for the appraisal.">LTV, lender's appraisal / max</th>
              <th className="has-gloss" title="When the whole balance is due.">Matures</th>
              <th className="has-gloss" title="When a loan breaks a covenant, the lender takes the building's spare cash to pay the loan down until it passes again.">Cash sweep</th>
              <th className="has-gloss" title="The penalty for paying the loan off today, on top of the balance.">Prepay penalty</th><th></th>
            </tr>
          </thead>
          <tbody>
            {rows.filter((r) => r.h.loan).sort((a, b) => (a.h.loan!.maturityM) - (b.h.loan!.maturityM)).map(({ h, rec }) => {
              const l = h.loan!;
              const mz = h.mezz && h.mezz.balance > 0 ? h.mezz : null;
              const d = rec ? loanDscr(rec, game, h) : null;
              const lv = rec ? loanLtv(rec, game, h, parcels) : null;
              const left = l.maturityM - game.month;
              const near = left <= 24;
              // one click pays the mortgage and the mezzanine loan behind it, penalties included (the engine's payOffLoan)
              const own = payOffDue(l, game.month, game.econ);
              const mzDue = mz ? payOffDue(mz, game.month, game.econ) : null;
              const due = {
                balance: own.balance + (mzDue?.balance ?? 0),
                penalty: own.penalty + (mzDue?.penalty ?? 0),
                due: own.due + (mzDue?.due ?? 0),
              };
              const jvBlock = consentFor(game, h, "debt");
              const canPay = !pledged(game, h.bbl) && !jvBlock && fundableNow(game, parcels, { bbl: h.bbl }) >= due.due;
              const crumb = due.balance > 0 && due.balance < 25_000;
              const pk = l.prepay ?? "open";
              const pkWord = pk === "yieldmaint" ? "Yield maintenance" : "Step-down";
              const pkWhy = pk === "yieldmaint"
                ? "Yield maintenance: you pay the lender the interest it loses when you leave early."
                : "Step-down: the penalty is a share of the balance that shrinks every year.";
              const pkLive = pk !== "open" && (l.prepayUntilM ?? 0) > game.month;
              const floating = l.floating ?? l.product === "float";
              const flags = [game.month < l.ioUntilM ? `Interest-only until ${monthLabel(l.ioUntilM)}` : null, atRisk(l.recourse ?? productById(l.product).recourse),
                floating ? "Floating rate" : "Fixed rate"].filter(Boolean).join(" · ");
              const bill = `${usd(due.balance)} balance${mz ? `, the mezzanine loan's ${usd(mz.balance)} included,` : ""}${due.penalty > 0 ? ` and ${usd(due.penalty)} prepayment penalty` : ""}`;
              return (
                <Fragment key={h.bbl}>
                <tr>
                  <td>
                    <OwnerMark game={game} bbl={h.bbl} /><a className="lnk" onClick={() => useStore.getState().focus(h.bbl, true)}>{rec!.address}</a>
                    {pledged(game, h.bbl) ? <span className="dim"> · pledged</span> : null}
                  </td>
                  <td className="dim" title={flags}><BankLink name={loanLender(l)} /></td>
                  <td className="num" title={`${usd(l.monthlyPmt)} a month${l.curedPaid ? ` · ${usd(l.curedPaid)} paid down from your cash to keep the loan within its terms` : ""}`}>{usd(l.balance)}</td>
                  <td className="num">{l.ratePct.toFixed(2)}%{floating ? <div className="dim debt-sub">floating</div> : null}</td>
                  <td className="num">
                    <span className={d !== null && l.minDSCR > 0 && under(d, l.minDSCR) ? "neg" : ""} title={coverTitle(d)}>{cover(d, "")}</span>
                    <span className="dim"> / {l.minDSCR > 0 ? l.minDSCR.toFixed(2) : "—"}</span>
                  </td>
                  {ltvTested(l) ? (
                    <td className="num" title={rec ? `${usd(l.balance)} over the lender's appraisal of ${usd(lenderValue(game, rec, h, parcels))}` : undefined}>
                      <span className={lv !== null && lv > l.maxLTV ? "neg" : ""}>{lv !== null ? (lv * 100).toFixed(0) + "%" : "—"}</span>
                      <span className="dim"> / {(l.maxLTV * 100).toFixed(0)}%</span>
                    </td>
                  ) : (
                    <td className="num" title={`This lender checked the loan against the value when it was signed and does not test it again.${rec ? ` ${usd(l.balance)} over the lender's appraisal of ${usd(lenderValue(game, rec, h, parcels))}.` : ""}`}>
                      <span>{lv !== null ? (lv * 100).toFixed(0) + "%" : "—"}</span>
                      <span className="dim"> / —</span>
                    </td>
                  )}
                  <td className={near ? "neg" : ""}>{monthLabel(l.maturityM)}<MonthsLeft n={left} /></td>
                  <td className={l.sweep ? "neg" : "dim"}>{game.workouts?.[h.bbl] && !game.workouts[h.bbl].junior
                    ? <a className="lnk neg" onClick={() => useStore.getState().openProperty(h.bbl, "money")}>In default</a>
                    : l.sweep ? "Swept" : "—"}</td>
                  <td className={"debt-prepay" + (pkLive ? "" : " dim")}
                    title={pkLive ? `${pkWhy} It ends ${monthLabel(l.prepayUntilM!)}.` : "Pay it off any day for the balance alone."}>
                    {pkLive ? <>{usd(own.penalty)}<div className="dim debt-sub">{pkWord}</div></> : "None"}
                  </td>
                  <td className="debt-act">
                    <div className="btn-row debt-actions" style={{ gap: 4, margin: 0, justifyContent: "flex-end" }}>
                      <button
                        className={"btn btn-sm" + (crumb ? " btn-buy" : "")}
                        disabled={!canPay}
                        title={jvBlock ? jvBlock : pledged(game, h.bbl)
                          ? "This building backs the portfolio facility. Release it from the facility first."
                          : !canPay
                            ? `${bill}. You are ${usd(due.due - fundableNow(game, parcels, { bbl: h.bbl }))} short.`
                            : `${bill}. Paid from cash, then the line of credit.`}
                        onClick={() => useStore.getState().payOffLoan(h.bbl)}
                      >
                        {mz ? "Pay off both" : "Pay off"} · {usd(due.due)}
                      </button>
                      {floating && !l.cap && (
                        <button
                          className="btn btn-sm"
                          disabled={fundableNow(game, parcels, { bbl: h.bbl }) < rateCapCost(l)}
                          title={fundableNow(game, parcels, { bbl: h.bbl }) < rateCapCost(l)
                            ? `It costs ${usd(rateCapCost(l))}. ${purseWords(game, h.bbl)}: ${usd(Math.max(0, fundableNow(game, parcels, { bbl: h.bbl })))}.`
                            : `Your rate cannot go above ${(capStrikeFor(game, l) + l.spread).toFixed(2)}% for 3 years. You pay ${usd(rateCapCost(l))} now.`}
                          onClick={() => useStore.getState().rateCap(h.bbl)}
                        >
                          Buy rate cap · {usd(rateCapCost(l))}
                        </button>
                      )}
                      <button
                        className={"btn btn-sm" + (refiRow === h.bbl ? " btn-on" : "")}
                        title={near
                          ? "Due within 2 years. See what lenders offer today."
                          : "See what lenders offer today to replace this loan."}
                        onClick={() => setRefiRow(refiRow === h.bbl ? null : h.bbl)}
                      >
                        Refinance
                      </button>
                    </div>
                  </td>
                </tr>
                {mz && (
                  <tr>
                    <td className="dim debt-behind">Mezzanine loan on {rec!.address}</td>
                    <td className="dim" title={[game.month < mz.ioUntilM ? `Interest-only until ${monthLabel(mz.ioUntilM)}` : null, atRisk(!!mz.recourse)].filter(Boolean).join(" · ")}><BankLink name={loanLender(mz)} /></td>
                    <td className="num" title={`${usd(mz.monthlyPmt)} a month`}>{usd(mz.balance)}</td>
                    <td className="num">{mz.ratePct.toFixed(2)}%</td>
                    <td className="num dim">—</td>
                    <td className="num dim">—</td>
                    <td className={mz.maturityM - game.month <= 24 ? "neg" : ""}>{monthLabel(mz.maturityM)}<MonthsLeft n={mz.maturityM - game.month} /></td>
                    <td className="dim">{game.workouts?.[h.bbl]?.junior
                      ? <a className="lnk neg" onClick={() => useStore.getState().openProperty(h.bbl, "money")}>In default</a> : "—"}</td>
                    <td className={"debt-prepay" + (mzDue!.penalty > 0 ? "" : " dim")}>{mzDue!.penalty > 0 ? usd(mzDue!.penalty) : "None"}</td>
                    <td className="dim">paid off with the mortgage</td>
                  </tr>
                )}
                </Fragment>
              );
            })}
            {Object.values(game.developments).map((dv) => {
              const rec = parcels[dv.bbl];
              const intMo = (dv.loanBalance * dv.ratePct) / 100 / 12;
              const lv = dv.costTotal > 0 ? dv.loanBalance / dv.costTotal : null;
              return (
                <tr key={`cons:${dv.bbl}`}>
                  <td>
                    <OwnerMark game={game} bbl={dv.bbl} /><a className="lnk" onClick={() => useStore.getState().focus(dv.bbl, true)}>{rec?.address ?? dv.bbl}</a>
                    <span className="dim"> · construction</span>
                  </td>
                  <td className="dim" title={dv.repudiatedM !== undefined ? "This lender has stopped lending on the job." : undefined}>
                    {dv.lender ? <BankLink name={dv.lender} /> : dv.commitment > 0 ? "Construction lender" : "No loan, your cash"}
                  </td>
                  <td className="num" title={`The lender pays the builder's bills as they come. Interest of ${usd(intMo)} a month is added to the loan.`}>
                    {usd(dv.loanBalance)}
                    {dv.commitment > 0 ? <div className="dim debt-sub">of {usd(dv.commitment)}</div> : null}
                  </td>
                  <td className="num">{dv.commitment > 0 ? `${dv.ratePct.toFixed(2)}%` : "—"}</td>
                  <td className="num dim">—</td>
                  <td className="num" title="The loan so far over what the job will cost">{lv ? (lv * 100).toFixed(0) + "% of cost" : "—"}</td>
                  <td>{monthLabel(dv.deliverM)}<MonthsLeft n={dv.deliverM - game.month} /></td>
                  <td className="dim">—</td>
                  <td className="dim">—</td>
                  <td className="dim">{dv.commitment > 0 ? "opens then, with a 5-year loan" : "opens then"}</td>
                </tr>
              );
            })}
            {fac && (
              <tr>
                <td><strong>Portfolio facility</strong> <span className="dim">· {fac.bbls.length} buildings</span></td>
                <td className="dim" title={[game.month < fac.ioUntilM ? `Interest-only until ${monthLabel(fac.ioUntilM)}` : null, atRisk(fac.recourse), fac.floating ? "Floating rate" : "Fixed rate"].filter(Boolean).join(" · ")}>
                  <BankLink name={fac.lender} />
                </td>
                <td className="num" title={`${usd(fac.monthlyPmt)} a month`}>{usd(fac.balance)}</td>
                <td className="num">{fac.ratePct.toFixed(2)}%{fac.floating ? <div className="dim debt-sub">floating</div> : null}</td>
                <td className="num">
                  <span className={facM.dscr !== null && under(facM.dscr, fac.minDSCR) ? "neg" : ""} title={coverTitle(facM.dscr)}>{cover(facM.dscr, "")}</span>
                  <span className="dim"> / {fac.minDSCR.toFixed(2)}</span>
                </td>
                <td className="num">
                  <span className={facM.ltv !== null && facM.ltv > fac.maxLTV ? "neg" : ""}>{facM.ltv !== null ? (facM.ltv * 100).toFixed(0) + "%" : "—"}</span>
                  <span className="dim"> / {(fac.maxLTV * 100).toFixed(0)}%</span>
                </td>
                <td className={fac.maturityM - game.month <= 24 ? "neg" : ""}>{monthLabel(fac.maturityM)}<MonthsLeft n={fac.maturityM - game.month} /></td>
                <td className={fac.sweep ? "neg" : "dim"}>{fac.sweep ? "Swept" : "—"}</td>
                <td className="dim">—</td>
                <td className="dim">—</td>
              </tr>
            )}
            {!rows.some((r) => r.h.loan) && !fac && Object.keys(game.developments).length === 0 && (
              <tr><td colSpan={10} className="dim">None</td></tr>
            )}
          </tbody>
        </table>
        </div>
        {/* THE REFI DESK OPENS UNDER THE TABLE, at the page's width. In a row
            of the loan table it was as wide as the table, which scrolls
            sideways, so half the desk sat off the page (owner, 2026-12-13). */}
        {refiRow && game.holdings[refiRow] && (
          <div className="debt-refi-open" ref={refiRef}>
            <div className="debt-refi-bar">
              <b>{parcels[refiRow]?.address ?? refiRow}</b>
              <button type="button" className="btn-mini" onClick={() => setRefiRow(null)}>Close</button>
            </div>
            <RefiSection bbl={refiRow} />
          </div>
        )}

      {/* ONE WALL, ONE HOME. The ladder that sat here and the wall on
          Portfolio drew the same balloons twice; the wall is the richer of the
          two (each segment wears its building's coverage) and now carries the
          construction loans the ladder used to add, so it is the only one. */}
      {agg.bal > 0 || Object.values(game.developments ?? {}).some((d) => d.loanBalance > 0)
        ? <MaturityWall onPick={(bbl) => (bbl ? (bbl === refiRow ? showRefi() : setRefiRow(bbl)) : useStore.setState({ pageJump: "Portfolio facility" }))} />
        : <><div className="page-section">Loans due by year</div><div className="dim">None</div></>}

      {/* WHAT IT IS MADE OF. Three different instruments with three different
          ways of hurting you, and the book showed one number for all of them. */}
      <div className="page-section">What you owe</div>
      <div className="grid">
        <Row k="Mortgages" v={(() => {
          const n = rows.filter((r) => r.h.loan).length;
          return n ? `${usd(agg.bal - agg.mezzBal - (fac?.balance ?? 0))} across ${n} building${n === 1 ? "" : "s"}` : "None";
        })()} />
        {agg.mezzBal > 0 && <Row k="Mezzanine loans" v={usd(agg.mezzBal)} />}
        {fac && <Row k="Portfolio facility" v={`${usd(fac.balance)} across ${fac.bbls.length} buildings · ${fac.lender}`} strong />}
        <Row k="Construction loans" v={agg.consOf > 0 || agg.cons > 0 ? `${usd(agg.cons)} drawn of ${usd(agg.consOf)}` : "None"} />
        <Row k="Line of credit" v={agg.loc > 0 ? `${usd(agg.loc)} at ${locRate(game).toFixed(2)}%` : "None drawn"} bad={agg.loc > 0} />
        <Row k="Payments, a year" title="Interest and scheduled principal on every loan, the line of credit and construction loans included." v={usd(Math.round(agg.ds))} />
        <Row k="Building income, a year (NOI)" title="What today's leases bring in after running costs." v={`${usd(Math.round(agg.noi))} · ${usd(Math.round(agg.noi - agg.ds))} left after payments`} bad={agg.noi - agg.ds < 0} />
      </div>
      {/* THE CURE IS YOURS TO CHOOSE (owner playthrough, Nov 2026: cash was taken with no choice) */}
      {agg.bal > 0 && <div className="hint debt-choice">
        <span>When a loan breaks a <Gloss term="covenant">covenant</Gloss> or is in default:</span>
        <button type="button" className={"btn btn-sm" + (!game.noAutoCure ? " btn-on" : "")} aria-pressed={!game.noAutoCure}
          title="Your firm pays from cash by itself, just enough to pass the test or clear the default. If your cash is not enough for that, nothing is paid."
          onClick={() => useStore.getState().setAutoCure(true)}>Pay it</button>
        <button type="button" className={"btn btn-sm" + (game.noAutoCure ? " btn-on" : "")} aria-pressed={!!game.noAutoCure}
          title="Nothing extra is paid until you do it, except the fee if a lender extends a loan a year past its due date. Meanwhile the lender keeps that building's spare cash. After two years of a broken covenant the loan is in default, and the lender can take the building if you miss a payment."
          onClick={() => useStore.getState().setAutoCure(false)}>Ask me</button>
      </div>}
      {/* THE STANDING INSTRUCTION. A balloon any desk will renew rolls on its
          own at maturity; this is the one condition a treasurer attaches. */}
      {agg.bal > 0 && <div className="hint debt-choice"
        title="A loan that comes due is replaced with the cheapest one that covers it. If lenders write less, your cash and line of credit pay the difference. Over this limit it is left to you, with warnings a year, six months and a month ahead. A floating rate counts by its margin.">
        <span>Renew loans automatically unless the rate rises by more than</span>
        <select aria-label="Largest rate rise for an automatic renewal"
          value={game.debtPolicy?.rollMaxJumpBp === undefined ? "" : String(game.debtPolicy.rollMaxJumpBp)}
          onChange={(e) => useStore.getState().setDebtPolicy({ rollMaxJumpBp: e.target.value === "" ? undefined : Number(e.target.value) })}>
          <option value="">no limit</option>
          {[50, 100, 200].map((o) => <option key={o} value={String(o)}>{(o / 100).toFixed(2)} points</option>)}
        </select>
      </div>}

      {/* THE REVOLVER BELONGS WITH THE REST OF THE DEBT, not under the ledger.
          Books still shows the drawn balance as a liability; draw and repay live
          here with the mortgages and the facility. */}
      <CreditLine />

      {(game.privateBorrowQuotes?.length ?? 0) > 0 && (
        <>
          <div className="page-section has-gloss" title="Competitors lend for a short time, at a high price, when banks turn a refinance down.">Private loan offers</div>
          {(game.privateBorrowQuotes ?? []).map((q) => {
            const h = game.holdings[q.bbl];
            const owed = [h?.loan, h?.mezz].reduce((a, l) => a + (l && l.balance > 0 ? payOffDue(l, game.month, game.econ).due : 0), 0);
            return <PrivateOffer key={q.id} q={q} owed={owed}
              where={<><a className="lnk" onClick={() => useStore.getState().focus(q.bbl, true)}>{q.address}</a> · </>} />;
          })}
        </>
      )}

      {/* THE THREE THINGS THAT ACTUALLY END FIRMS, and none of them is the
          coupon: how much of the book reprices, how much of it is due soon,
          and how much of it you signed for personally. */}
      <div className="page-section">Risk</div>
      <div className="grid">
        <Row k="Floating rate" v={`${(agg.floShare * 100).toFixed(0)}% of mortgage debt`} warn={agg.floShare > 0.4} />
        <Row k="Interest-only today" v={`${(agg.ioShare * 100).toFixed(0)}% of mortgage debt · payments rise when it ends`} warn={agg.ioShare > 0.6} />
        <Row k="Recourse" v={`${(agg.recourseShare * 100).toFixed(0)}% of mortgage debt is guaranteed by you`} warn={agg.recourseShare > 0.5} />
        <Row k="Due within 3 years" title="Each loan must be repaid or replaced when it comes due, at whatever rate lenders ask that day." v={`${usd(agg.wall36)} · ${agg.bal > 0 ? ((agg.wall36 / agg.bal) * 100).toFixed(0) : 0}% of mortgage debt`} warn={agg.bal > 0 && agg.wall36 / agg.bal > 0.35} />
      </div>

      {/* ---- the facility ---------------------------------------------- */}
      <div className="page-section has-gloss"
        title={`One loan over several buildings. It lends more, at a lower rate, than a loan on each. In return every building backs the whole loan: break a covenant and the lender takes the spare cash of all of them. To take one building out you repay its share plus ${Math.round((RELEASE_PREMIUM - 1) * 100)}%.`}>
        Portfolio facility
      </div>
      {fac && !building ? (
        <>
          <div className="grid">
            <Row k="Status" v={facWell ? "In good order" : facilityStatus(game, parcels)} bad={!facWell && fac.maturityM - game.month <= 12 || fac.breachedSince !== undefined || fac.accelM !== undefined || fac.noticedM !== undefined} strong />
            <Row k="Lender" v={`${fac.lender} · ${fac.ratePct.toFixed(2)}% ${fac.floating ? "floating" : "fixed"}`} />
            <Row k="Balance" v={`${usd(fac.balance)} left of ${usd(fac.drawn)} borrowed`} />
            <Row k="Buildings" v={`${fac.bbls.length}, worth ${usd(Math.round(facM.value))}`} />
            <Row k="DSCR" v={facM.dscr !== null ? `${facM.dscr.toFixed(2)}× · the lender wants at least ${fac.minDSCR.toFixed(2)}×` : "—"} bad={facM.dscr !== null && under(facM.dscr, fac.minDSCR)} />
            <Row k="LTV" v={facM.ltv !== null ? `${(facM.ltv * 100).toFixed(0)}% · the lender allows up to ${(fac.maxLTV * 100).toFixed(0)}%` : "—"} bad={facM.ltv !== null && under(fac.maxLTV, facM.ltv)} />
            <Row k="Payment" v={`${usd(fac.monthlyPmt)} a month${game.month < fac.ioUntilM ? `, interest-only until ${monthLabel(fac.ioUntilM)}` : ""} · due ${monthLabel(fac.maturityM)}`} />
            <Row k="Recourse" v={atRisk(fac.recourse)} bad={fac.recourse} />
          </div>
          <div className="btn-row">
            {(() => {
              // WHAT THE OWNER CAN ACTUALLY PAY WITH. The paydown used to need
              // $1M of cash before it would even offer half of it, and the
              // full repayment ignored the line — so a swept or accelerated pool
              // with an open revolver had no buttons that worked.
              const room = spendable(game, parcels);
              const accel = fac.accelM !== undefined;
              const cureNeed = (() => {
                if (fac.breachedSince === undefined || accel) return 0;
                let target = fac.balance;
                if (facM.dscr !== null && facM.dscr < fac.minDSCR) target = Math.min(target, fac.balance * (facM.dscr / fac.minDSCR));
                if (facM.ltv !== null && facM.ltv > fac.maxLTV && facM.value > 0) target = Math.min(target, fac.maxLTV * facM.value);
                return Math.min(fac.balance, Math.ceil(fac.balance - Math.max(0, target)));
              })();
              const amt = Math.min(fac.balance, Math.max(0, payAmt));
              const short = (need: number) => need > room.total ? `You have ${usd(room.total)}: ${usd(room.cash)} cash and ${usd(room.line)} left on the line of credit.` : undefined;
              const from = (need: number) => short(need) ?? (need > room.cash ? `${usd(need - room.cash)} of it comes from the line of credit.` : undefined);
              return (
                <>
                  {cureNeed > 0 && (
                    <button className="btn btn-buy" disabled={cureNeed > room.total} title={from(cureNeed)}
                      onClick={() => payFac(cureNeed, true)}>
                      Pay down to pass the test · {usd(cureNeed)}
                    </button>
                  )}
                  {!accel && (
                    <>
                      <input className="input" type="number" min={0} step={10000} style={{ width: 120 }} value={payAmt || ""} placeholder="Amount" aria-label="Amount to pay down"
                        onChange={(e) => setPayAmt(Math.max(0, Math.floor(+e.target.value || 0)))} />
                      <button className="btn" disabled={amt <= 0 || amt > room.total} title={amt > 0 ? from(amt) : "Type an amount first."}
                        onClick={() => payFac(amt, true)}>
                        Pay down{amt > 0 ? ` ${usd(amt)}` : ""}
                      </button>
                    </>
                  )}
                  <button className="btn" disabled={fac.balance > room.total} title={from(fac.balance)}
                    onClick={() => payFac(fac.balance, true)}>
                    Repay in full · {usd(fac.balance)}
                  </button>
                  {fac.balance > room.total && <span className="hint">{short(fac.balance)}</span>}
                </>
              );
            })()}
            <button className={"btn" + (refiFac ? " btn-on" : "")}
              title={fac.accelM !== undefined ? "Replace this loan before its buildings are sold." : "Replace this loan with a new one on the same buildings."}
              onClick={() => setRefiFac(!refiFac)}>
              Refinance
            </button>
            <button className="btn"
              title="Replace this loan with a new one, and choose which buildings back it."
              onClick={() => {
                setBuilding(true);
                setPool([...new Set([...fac.bbls, ...candidates.map((c) => c.bbl)])]);
              }}>
              Refinance and change buildings
            </button>
          </div>
          {/* THE POOL'S REFINANCING DESK. There was no way to refinance a
              facility at all: `openFacility` refuses while one exists and every
              single-asset desk marks a pledged deed unavailable, so the only exit
              was paying the whole balance in cash — and at maturity the engine
              took the pool. Same underwriting as the opening card, same numbers,
              same function behind the button. */}
          {refiFac && (
            <>
              {facQuotes.length === 0 ? (
                <div className="hint">No lender will replace this loan today.</div>
              ) : (
                <>
                  <div className="btn-row">
                    {facQuotes.map((x) => (
                      <button key={x.productId}
                        className={"btn" + (rqt?.productId === x.productId ? " btn-on" : "")}
                        disabled={!x.available}
                        style={!x.available ? { opacity: 0.42, cursor: "not-allowed" } : undefined}
                        title={x.why ?? `${x.lender} lends up to ${(x.advance * 100).toFixed(0)}% of the buildings' value.`}
                        onClick={() => setRefiProd(x.productId)}>
                        {plainTerms(x.label)} · {x.available ? `${x.ratePct.toFixed(2)}%${x.floating ? "" : " fixed"}` : "no offer"}
                      </button>
                    ))}
                  </div>
                  <PoolRefusal quotes={facQuotes} refi />
                  {rqt && (() => {
                    const draw = Math.floor(rqt.base * refiLev);
                    const fees = Math.round(draw * 0.01) + Math.round(draw * rqt.points);
                    const paydown = Math.max(0, fac.balance - draw);
                    // Fees come out of the proceeds at the table (takeFacilityRoll).
                    const out = Math.max(0, draw - fac.balance - fees);
                    const payIn = Math.max(0, fac.balance + fees - draw);
                    return (
                      <>
                        <div className="grid">
                          <Row k="Most you can borrow" v={mostYouCan(rqt)} strong />
                          <Row k="Today's loan" v={`${usd(fac.balance)} at ${fac.ratePct.toFixed(2)}% with ${fac.lender}`} />
                          <Row k="New rate" v={`${rqt.ratePct.toFixed(2)}% ${rqt.floating ? "floating, moves every month" : "fixed"}`}
                            bad={rqt.ratePct > fac.ratePct} />
                          <Row k="New terms" v={termsOf(rqt)} />
                          <Row k="Recourse" v={atRisk(rqt.recourse)} />
                          <DrawTerms qt={rqt} draw={draw} />
                          <Row k="Fees" v={`${usd(fees)}${paydown > 0 ? ` · the new loan is ${usd(paydown)} smaller than today's` : ""}`} />
                          <Row k={payIn > 0 ? "You pay in" : "You receive"} v={payIn > 0 ? usd(payIn) : out > 0 ? `${usd(out)} after fees` : "Nothing"} bad={payIn > 0} />
                        </div>
                        {/* WHAT YOU PAY NOW AGAINST WHAT YOU WOULD PAY. The single-asset
                            desk pairs every number with today's; the pool desk quoted
                            only the new paper, so a refinance that raised the cheque
                            read the same as one that cut it. Both columns are struck
                            on the same pool NOI and value the new quote underwrites. */}
                        {(() => {
                          const noi = rqt.quality.noi;
                          const value = rqt.quality.value;
                          const t = facilityDrawTerms(draw, rqt.ratePct, rqt.ioM, rqt.amortYears, noi, value);
                          const curDs = fac.monthlyPmt * 12;
                          const cfNow = noi - curDs;
                          const cfAfter = noi - t.annualDs;
                          const signed = (n: number) => `${n < 0 ? "−" : ""}${usd(Math.abs(Math.round(n)))}`;
                          const pct = (n: number, d = 0) => `${(n * 100).toFixed(d)}%`;
                          const cell = (k: string, now: string, after: string, bad?: boolean) => (
                            <tr>
                              <td>{k}</td>
                              <td className="num dim">{now}</td>
                              <td className={"num" + (bad ? " neg" : "")}><strong>{after}</strong></td>
                            </tr>
                          );
                          return (
                            <table className="tbl" style={{ marginTop: 6 }}>
                              <thead>
                                <tr><th>At {usd(draw)}</th><th className="num">Today</th><th className="num">After</th></tr>
                              </thead>
                              <tbody>
                                {cell("Loan", usd(fac.balance), usd(draw))}
                                {cell("Rate", `${fac.ratePct.toFixed(2)}%${fac.floating ? " floating" : ""}`,
                                  `${rqt.ratePct.toFixed(2)}%${rqt.floating ? " floating" : ""}`, rqt.ratePct > fac.ratePct)}
                                {cell("LTV", value > 0 ? pct(fac.balance / value) : "—", pct(t.ltv), under(rqt.advance, t.ltv))}
                                {cell("Coverage (DSCR)", curDs > 0 ? cover(noi / curDs) : "—",
                                  t.annualDs > 0 ? cover(t.dscr) : "—", t.annualDs > 0 && under(t.dscr, rqt.minDSCR))}
                                {cell("Debt yield", fac.balance > 0 ? pct(noi / fac.balance, 1) : "—",
                                  draw > 0 ? pct(noi / draw, 1) : "—")}
                                {cell("Payments, a month", `−${usd(Math.round(fac.monthlyPmt))}`, `−${usd(t.monthlyPmt)}`,
                                  t.monthlyPmt > fac.monthlyPmt)}
                                {cell("Payments, a year", `−${usd(Math.round(curDs))}`, `−${usd(Math.round(t.annualDs))}`,
                                  t.annualDs > curDs)}
                                {cell("Income left after payments, a year", signed(cfNow), signed(cfAfter), cfAfter < 0)}
                                {cell("The same, a month", signed(cfNow / 12), signed(cfAfter / 12), cfAfter < 0)}
                              </tbody>
                            </table>
                          );
                        })()}
                        <Slider
                          label="New loan"
                          value={refiLev}
                          min={0.2}
                          max={1}
                          step={0.02}
                          onChange={setRefiLev}
                          format={() => `${usd(draw)} · ${((draw / Math.max(1, rqt.quality.value)) * 100).toFixed(0)}% of the buildings' value`}
                          marks={[{ at: 0.5, label: "half" }, { at: 1, label: "most" }]}
                          hint={drawHint(rqt, draw)}
                        />
                        <div className="btn-row">
                          <button className="btn btn-buy" disabled={!rqt.available || payIn > purse}
                            title="Every building still backs the whole loan. Borrow less than today's loan and you pay the difference in; borrow more and you receive it."
                            onClick={() => { refiFacility?.(rqt.productId, refiLev); setRefiFac(false); }}>
                            Refinance · {usd(draw)} at {rqt.ratePct.toFixed(2)}%
                          </button>
                          {needs(payIn)}
                        </div>
                      </>
                    );
                  })()}
                </>
              )}
            </>
          )}
            <table className="tbl" style={{ marginTop: 8 }}>
              <thead>
                <tr><th>Building</th><th className="num">Value</th><th className="num">Its share of the loan</th><th></th></tr>
              </thead>
              <tbody>
                {fac.bbls.map((b) => {
                  const rec = resolveRec(parcels, game, b);
                  const h = game.holdings[b];
                  if (!rec || !h) return null;
                  const rel = releaseCost(game, parcels, b);
                  return (
                    <tr key={b}>
                      <td>{rec.address}</td>
                      <td className="num">{usd(ownedHoldingValue(game, parcels, h))}</td>
                      <td className="num">{usd(allocatedAmount(game, parcels, b))}</td>
                      <td className="num">
                        {/* The button and the engine ask the same question:
                            `releaseFromFacility` funds the release price from
                            cash and then the line, so quoting raw cash here
                            would grey out a release the firm can actually make. */}
                        <button className="btn btn-sm" disabled={lastTwo || fundableNow(game, parcels) < rel}
                          title={lastTwo ? twoWhy : fundableNow(game, parcels) < rel
                            ? `You have ${usd(fundableNow(game, parcels))}, your line of credit included.`
                            : `Takes this building out of the loan. You repay its share plus ${Math.round((RELEASE_PREMIUM - 1) * 100)}%.`}
                          onClick={() => releaseFacility(b)}>
                          Release · {usd(rel)}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {lastTwo && <div className="hint">{twoWhy}</div>}
        </>
      ) : !building ? (
        <>
          <div className="hint">
            {candidates.length < FACILITY_MIN_ASSETS
              ? `One loan over several buildings. You need ${FACILITY_MIN_ASSETS} buildings with income. You have ${candidates.length}.`
              : "One loan over several buildings: usually more money, at a lower rate, than a loan on each."}
          </div>
          {candidates.length >= FACILITY_MIN_ASSETS && <div className="btn-row">
            <button className="btn btn-buy"
              onClick={() => { setBuilding(true); setPool(candidates.slice(0, Math.min(8, candidates.length)).map((c) => c.bbl)); }}>
              Choose buildings
            </button>
          </div>}
        </>
      ) : (
        <>
            <table className="tbl">
              <thead>
                <tr><th></th><th>Building</th><th className="num">Value</th><th className="num">Income a year (NOI)</th><th className="num">Its loan today</th></tr>
              </thead>
              <tbody>
                {candidates.map((c) => (
                  <tr key={c.bbl} style={{ cursor: "pointer" }}
                    onClick={() => setPool(pool.includes(c.bbl) ? pool.filter((b) => b !== c.bbl) : [...pool, c.bbl])}>
                    <td><input type="checkbox" readOnly checked={pool.includes(c.bbl)} /></td>
                    <td>
                      {c.rec.address}
                      <div className="dim" style={{ fontSize: 11 }}>{classWord(c.rec.class)}</div>
                    </td>
                    <td className="num">{usd(c.value)}</td>
                    <td className="num">{usd(Math.round(ownedContractNoiYr(game, parcels, c.h)))}</td>
                    <td className="num dim">{c.loan > 0 ? usd(c.loan) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          {qt && (
            <>
              <div className="btn-row">
                {quotes.map((x) => (
                  <button key={x.productId}
                    className={"btn" + (qt.productId === x.productId ? " btn-on" : "")}
                    disabled={!x.available}
                    style={!x.available ? { opacity: 0.42, cursor: "not-allowed" } : undefined}
                    title={x.why ?? `${x.lender} lends up to ${(x.advance * 100).toFixed(0)}% of the buildings' value.`}
                    onClick={() => setProd(x.productId)}>
                    {plainTerms(x.label)} · {x.available ? `${x.ratePct.toFixed(2)}%${x.floating ? "" : " fixed"}` : "no offer"}
                  </button>
                ))}
              </div>
              <PoolRefusal quotes={quotes} />
              <div className="grid">
                <Row k="Buildings" v={`${pool.length}, worth ${usd(Math.round(qt.quality.value))}`} title={qt.quality.why} />
                <Row k="Mixed buildings" title={`A mix of buildings is a safer loan, so the lender gives better terms: ${qt.quality.why}.`}
                  v={`${((qt.advance - statedLtv(game, PRODUCTS.find((p) => p.id === qt.productId)!).ltv) * 100).toFixed(1)} points more loan, ${qt.spreadCut.toFixed(2)} points off the rate`} />
                <Row k="Most you can borrow" v={mostYouCan(qt)} strong />
                <Row k="Loans it pays off" v={qt.payoff > 0 ? `${usd(qt.payoff)}${qt.penalties > 0 ? ` and ${usd(qt.penalties)} prepayment penalties` : ""}` : "None"} bad={qt.penalties > 0} />
                {(() => {
                  const draw = Math.floor(qt.base * lev);
                  const fees = Math.round(draw * 0.01) + Math.round(draw * qt.points);
                  return <Row k="Fees" v={usd(fees)} />;
                })()}
                <Row k="Terms" v={termsOf(qt)} />
                <Row k="Recourse" v={atRisk(qt.recourse)} />
                {/* THE PAYMENT AND THE COVERAGE, AT THE DRAW ON THE SLIDER. */}
                <DrawTerms qt={qt} draw={Math.floor(qt.base * lev)} />
              </div>
              <Slider
                label="Loan"
                value={lev}
                min={0.2}
                max={1}
                step={0.02}
                onChange={setLev}
                format={() => `${usd(Math.floor(qt.base * lev))} · ${((qt.base * lev) / Math.max(1, qt.quality.value) * 100).toFixed(0)}% of the buildings' value`}
                marks={[{ at: 0.5, label: "half" }, { at: 1, label: "most" }]}
                hint={drawHint(qt, Math.floor(qt.base * lev))}
              />
              {/* WHAT THE CLOSING PUTS IN YOUR ACCOUNT: the draw less the mortgages it repays, their prepayment and the fees. */}
              <div style={{ fontSize: 17, fontWeight: 700, margin: "8px 0 2px" }}>
                {toYou >= 0 ? "You receive" : "You pay in"} {usd(Math.abs(toYou))}
                <span className="dim" style={{ fontSize: 12, fontWeight: 400 }}> after the old loans and fees are paid</span>
              </div>
              <div className="btn-row">
                <button className="btn btn-buy" disabled={!qt.available || pool.length < FACILITY_MIN_ASSETS || -toYou > purse}
                  onClick={() => { useStore.getState().openFacility(pool, qt.productId, lev); setBuilding(false); }}>
                  {fac ? "Sign new loan" : "Sign loan"} · {usd(Math.floor(qt.base * lev))}
                </button>
                <button className="btn" onClick={() => setBuilding(false)}>Cancel</button>
                {needs(-toYou)}
              </div>
            </>
          )}
          {!qt && <div className="hint">Pick at least {FACILITY_MIN_ASSETS} buildings.</div>}
        </>
      )}

    </div>
  );
}

/**
 * WHEN NO DESK WILL WRITE THE POOL, SAY SO ON THE PAGE. Every button greyed
 * out with its reason in a tooltip read as a broken screen — most often a pool
 * whose borrowing base has fallen under the smallest facility anybody
 * documents, where the only exits are paying it down or off, or releasing
 * buildings and refinancing them one at a time (a pledged deed has no
 * single-asset quote while it is in the pool).
 */
function PoolRefusal({ quotes, refi = false }: { quotes: { available: boolean; why?: string; lender: string }[]; refi?: boolean }) {
  const whys = [...new Set(quotes.filter((q) => !q.available).map((q) => q.why).filter(Boolean))] as string[];
  if (!whys.length) return null;
  if (quotes.some((q) => q.available)) return <div className="hint" style={{ margin: "6px 0" }}>No offer: {whys.join(" ")}</div>;
  return (
    <div className="hint neg" style={{ margin: "6px 0" }}>
      <strong>No lender will lend on these buildings together.</strong> {whys.slice(0, 3).join(" ")}
      {refi && " You can repay the loan from cash and the line of credit, or release buildings one by one and refinance each alone."}
    </div>
  );
}
