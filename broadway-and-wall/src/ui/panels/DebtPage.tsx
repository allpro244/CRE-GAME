import { useState, Fragment } from "react";
import { consentFor } from "@/iface/gen/vehicles";
import { BankLink } from "@/ui/panels/BankProfile";
import Slider from "@/ui/Slider";
import { useStore } from "@/state/store";
import { CLASS_LABEL } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { ownedHoldingValue, resolveRec, ownedContractNoiYr } from "@/iface/gen/value";
import { productById, payOffDue, rateCapCost, capStrikeFor, loanLender, dscr as loanDscr, ltv as loanLtv, statedLtv, ltvTested, covenantNoiYr, lenderValue } from "@/iface/gen/debt";
import { PRODUCTS } from "@/shared/debt";
import { fundableNow, locRate, spendable } from "@/iface/gen/credit";
import type { FacilityQuote } from "@/shared/engineTypes";
import { facilityQuotes, facilityMetrics, facilityStatus, facilityDrawTerms, pledgeable, pledged, releaseCost, allocatedAmount } from "@/iface/gen/facility";
import { FACILITY_MIN_ASSETS, RELEASE_PREMIUM } from "@/shared/facility";
import { usd, cover, coverTitle } from "@/ui/format";
import { RefiSection } from "@/ui/panels/RefiDesk";
import { Big, Row } from "@/ui/panels/shared";
import { CreditLine } from "@/ui/panels/CreditLineDesk";
import { MaturityWall } from "@/ui/rollups/MaturityWall";
import { YourCash } from "@/ui/panels/BanksDesk";
import { tabCounts } from "@/ui/desks";
import "@/ui/cleanup-capital.css";
import { useNativeReads } from "@/state/nativeReads";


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
 * function, so the card and the lender cannot disagree.
 */
function DrawTerms({ qt, draw }: { qt: FacilityQuote; draw: number }) {
  useNativeReads();
  const t = facilityDrawTerms(draw, qt.ratePct, qt.ioM, qt.amortYears, qt.quality.noi, qt.quality.value);
  return (
    <>
      <Row
        k="Pool NOI today"
        v={`${usd(Math.round(qt.quality.noi))}/yr · ${usd(Math.round(qt.quality.noi - t.annualDs))} after debt service`}
        bad={qt.quality.noi - t.annualDs < 0}
        title="In-place NOI (covenant basis), not stabilised."
      />
      <Row k="Debt service" v={`${usd(t.monthlyPmt)}/mo · ${usd(t.annualDs)}/yr`} strong />
      <Row
        k="DSCR"
        v={`${t.dscr.toFixed(2)}x · min ${qt.minDSCR.toFixed(2)}x`}
        bad={t.dscr < qt.minDSCR}
        strong
      />
      <Row
        k="LTV"
        v={`${(t.ltv * 100).toFixed(0)}% · covenant ${(qt.advance * 100).toFixed(0)}%`}
        bad={t.ltv > qt.advance}
      />
    </>
  );
}

/** The covenant warning for the slider, from the same terms the rows show. */
function drawHint(qt: FacilityQuote, draw: number): string {
  const t = facilityDrawTerms(draw, qt.ratePct, qt.ioM, qt.amortYears, qt.quality.noi, qt.quality.value);
  if (t.dscr < qt.minDSCR) {
    return `DSCR ${t.dscr.toFixed(2)}x below ${qt.minDSCR.toFixed(2)}x min: opens in breach, cash swept. Reduce draw.`;
  }
  return `${usd(t.monthlyPmt)}/mo · DSCR ${t.dscr.toFixed(2)}x. Headroom = base minus draw.`;
}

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
  const [refiRow, setRefiRow] = useState<string | null>(null);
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
    // THE COVENANT'S OWN COVERAGE (playtest M3): the figure each loan is tested
    // on is the last 12 months' NOI over its senior payment (`dscr`), not the
    // in-place roll. Summed over the senior loans, it is what the lenders read.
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
      ds += f.monthlyPmt * 12;
    }
    // Construction facilities are debt too, and they are the debt most likely
    // to be forgotten: they are drawn a bit at a time and they balloon on
    // delivery, which is exactly when the building earns nothing.
    let cons = 0, consDs = 0;
    for (const d of Object.values(game.developments ?? {})) {
      cons += d.loanBalance;
      consDs += (d.loanBalance * d.ratePct) / 100;
    }
    const loc = game.loc?.balance ?? 0;
    const locDs = (loc * locRate(game)) / 100;
    const total = bal + cons + loc;
    return {
      bal, cons, loc, total, n,
      rate: bal > 0 ? wRate / bal : 0,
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

  // WHY THE BADGE IS LIT, BEFORE ANYTHING ELSE. The rail's red "!" on
  // Capital is a maturity wall or a swept facility; the desk opened on six
  // tiles and the stack, with the reason four sections down.
  const counts = tabCounts(game);
  const warnLine = counts.debtWarn === "now"
    ? (game.facility?.breachedSince !== undefined ? "Facility in covenant breach · cash flow swept."
      : game.cash < 0 ? "Your cash is below zero."
        : "A loan is in default or in breach of its covenants.")
    : counts.debtWarn === "wall"
      ? (game.privateBorrowQuotes?.length
        ? "Private lender quote available · banks declined refinance."
        : `${Math.round(((counts.debtWall ?? 0) / Math.max(1, counts.debtBal ?? 1)) * 100)}% of debt matures within 3 yrs.`)
      : null;
  return (
    <div>
      {warnLine && (
        <div className="desk-alarm" role="status">
          <span className="desk-alarm-mark" aria-hidden="true">!</span>
          <span>{warnLine}</span>
          <button type="button" className="btn btn-sm" onClick={() => useStore.setState({ pageJump: counts.debtWarn === "wall" ? "The maturity wall" : "Risk" })}>
            Show ↓
          </button>
        </div>
      )}
      <div className="stat-strip">
        <Big label="Total debt" value={usd(agg.total)} />
        <Big label="Weighted coupon" value={agg.rate > 0 ? agg.rate.toFixed(2) + "%" : "—"} />
        <Big label="LTV on value of record" title="All debt (loans, mezz, construction and the line) over each deed's value of record: cost until its first January, the year's appraisal after. Each loan's covenant reads its lender's own mark instead; see the LTV column below." value={(agg.ltv * 100).toFixed(0) + "%"} warn={agg.ltv > 0.75} />
        {agg.covDscr !== null ? (
          <Big label="Coverage, covenant basis" title={`The covenant's figure: the last 12 months' NOI over a year of senior payments, the test each loan sits at the quarter end. On the in-place rent roll, over every payment including the line and construction: ${agg.dscr !== null ? agg.dscr.toFixed(2) + "×" : "—"}.`}
            value={cover(agg.covDscr)} bad={agg.covDscr < 1.25}
            why={agg.dscr !== null ? <span className="dim" title={coverTitle(agg.dscr)}>· in place {cover(agg.dscr)}</span> : undefined} />
        ) : (
          <Big label="Coverage, in place" title="In-place NOI over a year of every payment, the line and construction included. No senior loan is tested yet." value={cover(agg.dscr)} bad={agg.dscr !== null && agg.dscr < 1.25} />
        )}
        <Big label="Debt yield" title="NOI / loan balance. Lenders want ≥ 8%." value={agg.dy !== null ? (agg.dy * 100).toFixed(1) + "%" : "—"} bad={agg.dy !== null && agg.dy < 0.08} />
        <Big label="WAM" title="Weighted average maturity (years, by balance)." value={agg.wam > 0 ? agg.wam.toFixed(1) + " yrs" : "—"} warn={agg.wam > 0 && agg.wam < 3} />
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
              <th className="num has-gloss" title="DSCR over the last 12 months: NOI over a year of payments / the loan's covenant minimum. Tested at each quarter end; below the minimum the loan is swept until two quarters pass.">DSCR / min</th>
              <th className="num has-gloss" title="The loan over its lender's own mark (the appraisal at closing, re-struck once a year and smoothed as appraisers smooth) / the covenant's maximum. Hover a figure for the mark.">LTV on lender's mark / max</th>
              <th>Matures</th><th className="num has-gloss" title="Months to the balloon.">Left</th>
              <th className="has-gloss" title="Covenant breach: cash flow trapped to principal until cured.">Sweep</th>
              <th className="has-gloss" title="Prepayment terms, and what paying off today costs on top of the balance.">Prepay</th><th></th>
            </tr>
          </thead>
          <tbody>
            {rows.filter((r) => r.h.loan).sort((a, b) => (a.h.loan!.maturityM) - (b.h.loan!.maturityM)).map(({ h, rec }) => {
              const l = h.loan!;
              const p = productById(l.product);
              const d = rec ? loanDscr(rec, game, h) : null;
              const lv = rec ? loanLtv(rec, game, h, parcels) : null;
              const left = l.maturityM - game.month;
              const near = left <= 24;
              const due = payOffDue(l, game.month, game.econ);
              const jvBlock = consentFor(game, h, "debt");
              const canPay = !pledged(game, h.bbl) && !jvBlock && fundableNow(game, parcels) >= due.due;
              const crumb = due.balance > 0 && due.balance < 25_000;
              const pk = l.prepay ?? "open";
              const pkWord = pk === "yieldmaint" ? "YM" : pk === "stepdown" ? "Step-down" : "Open";
              const pkLive = pk !== "open" && (l.prepayUntilM ?? 0) > game.month;
              const flags = [game.month < l.ioUntilM ? "interest-only" : null, p.recourse ? "recourse" : "non-recourse",
                (l.floating ?? l.product === "float") ? "floating" : "fixed"].filter(Boolean).join(" · ");
              return (
                <Fragment key={h.bbl}>
                <tr>
                  <td>
                    <a className="lnk" onClick={() => useStore.getState().focus(h.bbl, true)}>{rec!.address}</a>
                    {pledged(game, h.bbl) ? <span className="dim"> · pledged</span> : null}
                  </td>
                  <td className="dim" title={flags}><BankLink name={loanLender(l)} /></td>
                  <td className="num" title={`Payment ${usd(l.monthlyPmt)}/mo${l.curedPaid ? ` · ${usd(l.curedPaid)} of principal paid by automatic covenant cures` : ""}`}>{usd(l.balance)}</td>
                  <td className="num">{l.ratePct.toFixed(2)}%{(l.floating ?? l.product === "float") ? " fl" : ""}</td>
                  <td className="num">
                    <span className={d !== null && l.minDSCR > 0 && d < l.minDSCR ? "neg" : ""} title={coverTitle(d)}>{cover(d, "")}</span>
                    <span className="dim"> / {l.minDSCR > 0 ? l.minDSCR.toFixed(2) : "—"}</span>
                  </td>
                  {ltvTested(l) ? (
                    <td className="num" title={rec ? `${usd(l.balance)} over the lender's mark of ${usd(lenderValue(game, rec, h, parcels))}` : undefined}>
                      <span className={lv !== null && lv > l.maxLTV ? "neg" : ""}>{lv !== null ? (lv * 100).toFixed(0) + "%" : "—"}</span>
                      <span className="dim"> / {(l.maxLTV * 100).toFixed(0)}%</span>
                    </td>
                  ) : (
                    <td className="num" title={`No LTV test during the term on this paper — LTV is an origination test.${rec ? ` ${usd(l.balance)} over the lender's mark of ${usd(lenderValue(game, rec, h, parcels))}.` : ""}`}>
                      <span>{lv !== null ? (lv * 100).toFixed(0) + "%" : "—"}</span>
                      <span className="dim"> / —</span>
                    </td>
                  )}
                  <td className={near ? "neg" : ""}>{monthLabel(l.maturityM)}</td>
                  <td className={"num" + (left <= 12 ? " neg" : "")}>{Math.max(0, left)}</td>
                  <td className={l.sweep ? "neg" : "dim"}>{l.sweep ? "swept" : "—"}</td>
                  <td className={"debt-prepay" + (pkLive ? "" : " dim")}
                    title={pkLive ? `${pkWord} until ${monthLabel(l.prepayUntilM!)} · payoff today ${usd(due.due)}` : "No prepayment penalty"}>
                    {pkLive ? `${pkWord} · ${usd(due.penalty)}` : "Open"}
                  </td>
                  <td>
                    <div className="btn-row debt-actions" style={{ gap: 4, margin: 0, justifyContent: "flex-end" }}>
                      <button
                        className={"btn btn-sm" + (crumb ? " btn-buy" : "")}
                        disabled={!canPay}
                        title={jvBlock ? jvBlock : pledged(game, h.bbl)
                          ? "Pledged to credit facility; release first."
                          : !canPay
                            ? `Payoff ${usd(due.due)}${due.penalty > 0 ? ` incl. ${usd(due.penalty)} prepayment` : ""} · short ${usd(due.due - fundableNow(game, parcels))}`
                            : due.penalty > 0
                              ? `Payoff ${usd(due.balance)} + ${usd(due.penalty)} prepayment penalty`
                              : `Payoff ${usd(due.due)}`}
                        onClick={() => useStore.getState().payOffLoan(h.bbl)}
                      >
                        Pay off{crumb ? ` · ${usd(due.due)}` : ""}
                      </button>
                      {(l.floating ?? l.product === "float") && !l.cap && (
                        <button
                          className="btn btn-sm"
                          title={`Index cap ${capStrikeFor(game, l).toFixed(2)}% · 3 yrs`}
                          onClick={() => useStore.getState().rateCap(h.bbl)}
                        >
                          Cap · {usd(rateCapCost(l))}
                        </button>
                      )}
                      <button
                        className={"btn btn-sm" + (refiRow === h.bbl ? " btn-on" : "")}
                        title={near
                          ? "Matures within 2 yrs."
                          : "Current refinance quotes"}
                        onClick={() => setRefiRow(refiRow === h.bbl ? null : h.bbl)}
                      >
                        Refi
                      </button>
                    </div>
                  </td>
                </tr>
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
                    <a className="lnk" onClick={() => useStore.getState().focus(dv.bbl, true)}>{rec?.address ?? dv.bbl}</a>
                    <span className="dim"> · construction</span>
                  </td>
                  <td className="dim" title={[dv.use, dv.contract === "gmp" ? "GMP" : "cost-plus", "interest-only", dv.repudiatedM !== undefined ? "repudiated" : null].filter(Boolean).join(" · ")}>
                    {dv.lender ? <BankLink name={dv.lender} /> : "construction"}
                  </td>
                  <td className="num" title={`${usd(dv.drawn)} drawn of ${usd(dv.commitment)} committed · accrued interest ${usd(intMo)}/mo (capitalised)`}>
                    {usd(dv.loanBalance)}
                  </td>
                  <td className="num">{dv.ratePct.toFixed(2)}%</td>
                  <td className="num dim">—</td>
                  <td className="num" title="Loan to cost">{lv !== null ? (lv * 100).toFixed(0) + "%" : "—"}</td>
                  <td>{monthLabel(dv.deliverM)}</td>
                  <td className="num">{Math.max(0, dv.deliverM - game.month)}</td>
                  <td className="dim">—</td>
                  <td className="dim">—</td>
                  <td className="dim">delivers</td>
                </tr>
              );
            })}
            {fac && (
              <tr>
                <td><strong>Facility</strong> <span className="dim">· {fac.bbls.length} deeds</span></td>
                <td className="dim" title={[game.month < fac.ioUntilM ? "interest-only" : null, "recourse", "cross-collateralised"].filter(Boolean).join(" · ")}>
                  <BankLink name={fac.lender} />
                </td>
                <td className="num" title={`Payment ${usd(fac.monthlyPmt)}/mo`}>{usd(fac.balance)}</td>
                <td className="num">{fac.ratePct.toFixed(2)}%{fac.floating ? " fl" : ""}</td>
                <td className="num">
                  <span className={facM.dscr !== null && facM.dscr < fac.minDSCR ? "neg" : ""} title={coverTitle(facM.dscr)}>{cover(facM.dscr, "")}</span>
                  <span className="dim"> / {fac.minDSCR.toFixed(2)}</span>
                </td>
                <td className="num">
                  <span className={facM.ltv !== null && facM.ltv > fac.maxLTV ? "neg" : ""}>{facM.ltv !== null ? (facM.ltv * 100).toFixed(0) + "%" : "—"}</span>
                  <span className="dim"> / {(fac.maxLTV * 100).toFixed(0)}%</span>
                </td>
                <td className={fac.maturityM - game.month <= 24 ? "neg" : ""}>{monthLabel(fac.maturityM)}</td>
                <td className={"num" + (fac.maturityM - game.month <= 12 ? " neg" : "")}>{Math.max(0, fac.maturityM - game.month)}</td>
                <td className={fac.sweep ? "neg" : "dim"}>{fac.sweep ? "swept" : "—"}</td>
                <td className="dim">—</td>
                <td className="dim">—</td>
              </tr>
            )}
            {!rows.some((r) => r.h.loan) && !fac && Object.keys(game.developments).length === 0 && (
              <tr><td colSpan={11} className="dim">None</td></tr>
            )}
          </tbody>
        </table>
        </div>
        {/* THE REFI DESK OPENS UNDER THE TABLE, at the page's width. In a row
            of the loan table it was as wide as the table, which scrolls
            sideways, so half the desk sat off the page (owner, 2026-12-13). */}
        {refiRow && game.holdings[refiRow] && (
          <div className="debt-refi-open">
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
        ? <MaturityWall />
        : <><div className="page-section">The maturity wall</div><div className="dim">None</div></>}

      {/* WHAT IT IS MADE OF. Three different instruments with three different
          ways of hurting you, and the book showed one number for all of them. */}
      <div className="page-section">Debt stack</div>
      <div className="grid">
        <Row k="Mortgages" v={`${usd(agg.bal - (fac?.balance ?? 0))} across ${rows.filter((r) => r.h.loan).length} buildings`} />
        {fac && <Row k="Portfolio facility" v={`${usd(fac.balance)} across ${fac.bbls.length} deeds · ${fac.lender}`} strong />}
        <Row k="Construction" v={agg.cons > 0
          ? Object.values(game.developments).map((d) =>
            `${usd(d.loanBalance)} of ${usd(d.commitment)} @ ${d.ratePct.toFixed(2)}% · ${d.lender ?? "construction"} · delivers ${monthLabel(d.deliverM)}`
          ).join(" · ")
          : "none"} />
        <Row k="Line of credit" v={agg.loc > 0 ? `${usd(agg.loc)} at ${locRate(game).toFixed(2)}%` : "undrawn"} bad={agg.loc > 0} />
        <Row k="Annual debt service" v={usd(Math.round(agg.ds))} />
        <Row k="NOI, in place (contract rents)" v={`${usd(Math.round(agg.noi))} · ${usd(Math.round(agg.noi - agg.ds))} after debt service`} bad={agg.noi - agg.ds < 0} />
      </div>
      {/* THE CURE IS YOURS TO CHOOSE (owner playthrough, Nov 2026: cash was taken with no choice) */}
      {agg.bal > 0 && <div className="hint">
        Covenant cures{" "}
        <button type="button" className={"btn btn-mini" + (!game.noAutoCure ? " btn-on" : "")} aria-pressed={!game.noAutoCure}
          title={!game.noAutoCure
            ? "When a loan's covenant breaks, the firm pays the loan down out of cash by itself. Click to decide each one yourself."
            : "A broken covenant stays broken until you pay the loan down. The lender traps that building's cash flow; after two years the file goes to the workout desk. Click to let the firm cure by itself."}
          onClick={() => useStore.getState().setAutoCure(!!game.noAutoCure)}>{!game.noAutoCure ? "Automatic" : "I decide"}</button>
      </div>}

      {/* THE REVOLVER BELONGS WITH THE REST OF THE DEBT, not under the ledger.
          Books still shows the drawn balance as a liability; draw and repay live
          here with the mortgages and the facility. */}
      <CreditLine />

      {(game.privateBorrowQuotes?.length ?? 0) > 0 && (
        <>
          <div className="page-section has-gloss" title="Short-term bridge quotes from rival firms when banks decline or cap a refinance. High cost.">Private borrow offers</div>
          {(game.privateBorrowQuotes ?? []).map((q) => {
            const h = game.holdings[q.bbl];
            const payoff = (h?.loan?.balance ?? 0) + (h?.mezz?.balance ?? 0);
            const pts = Math.round(q.principal * q.points);
            const penalty = (h?.loan ? payOffDue(h.loan, game.month, game.econ).penalty : 0)
              + (h?.mezz && h.mezz.balance > 0 ? payOffDue(h.mezz, game.month, game.econ).penalty : 0);
            const net = q.principal - payoff - pts - penalty;
            return (
              <div key={q.id} className="hint" style={{ marginBottom: 10 }}>
                <div style={{ cursor: "pointer" }} onClick={() => useStore.getState().focus(q.bbl, true)}>
                  <strong>{q.address}</strong> · {q.lenderName} will write{" "}
                  <b className="mono">{usd(q.principal)}</b> at <b className="mono">{q.ratePct.toFixed(2)}%</b>,{" "}
                  {(q.points * 100).toFixed(1)} points, {q.termM} months
                </div>
                <div className="dim" style={{ marginTop: 4 }}>{q.why}</div>
                <div style={{ marginTop: 4 }}>
                  Net after takeout:{" "}
                  <b className={net >= 0 ? "mono" : "mono neg"}>{net >= 0 ? "+" : ""}{usd(net)}</b>
                  {" · "}lapses {monthLabel(q.expiresM)}.
                </div>
                <div className="btn-row" style={{ marginTop: 6 }}>
                  <button className="btn" onClick={() => useStore.getState().acceptPrivateBorrowQuote(q.id)}>
                    Take private · {usd(q.principal)}
                  </button>
                  <button className="btn-mini" onClick={() => useStore.getState().declinePrivateBorrowQuote(q.id)}>
                    Pass
                  </button>
                </div>
              </div>
            );
          })}
        </>
      )}

      {/* THE THREE THINGS THAT ACTUALLY END FIRMS, and none of them is the
          coupon: how much of the book reprices, how much of it is due soon,
          and how much of it you signed for personally. */}
      <div className="page-section">Risk</div>
      <div className="grid">
        <Row k="Floating" v={`${(agg.floShare * 100).toFixed(0)}% of mortgages`} warn={agg.floShare > 0.4} />
        <Row k="Interest-only today" v={`${(agg.ioShare * 100).toFixed(0)}% · payment steps up at amortisation`} warn={agg.ioShare > 0.6} />
        <Row k="Recourse" v={`${(agg.recourseShare * 100).toFixed(0)}%`} warn={agg.recourseShare > 0.5} />
        <Row k="Maturing within 3 yrs" v={`${usd(agg.wall36)} · ${agg.bal > 0 ? ((agg.wall36 / agg.bal) * 100).toFixed(0) : 0}% of debt`} warn={agg.bal > 0 && agg.wall36 / agg.bal > 0.35} />
      </div>


      {/* THE STANDING INSTRUCTION. A balloon any desk will renew rolls on its
          own at maturity; this is the one condition a treasurer attaches. */}
      <div className="grid">
        <div className="k has-gloss"
          title="At maturity: auto-refinance with the cheapest lender that covers the balance (normal fees, points, rate cap on floating). Stops if no lender quotes or the coupon rises more than this.">
          Auto-refi: max rate rise
        </div>
        <div className="v">
          {(() => {
            const cur = game.debtPolicy?.rollMaxJumpBp;
            const opts: (number | undefined)[] = [undefined, 50, 100, 200];
            return (
              <select value={cur === undefined ? "" : String(cur)}
                onChange={(e) => useStore.getState().setDebtPolicy({ rollMaxJumpBp: e.target.value === "" ? undefined : Number(e.target.value) })}>
                {opts.map((o) => <option key={String(o)} value={o === undefined ? "" : String(o)}>{o === undefined ? "no limit" : `${o}bp`}</option>)}
              </select>
            );
          })()}
        </div>
      </div>

      {/* ---- the facility ---------------------------------------------- */}
      <div className="page-section has-gloss"
        title={`One loan on a pool of buildings: higher LTV, lower coupon than single-asset loans. Cross-collateralised and recourse: a breach sweeps all deeds. Release price = allocated share + ${Math.round((RELEASE_PREMIUM - 1) * 100)}%.`}>
        Portfolio facility
      </div>
      {fac && !building ? (
        <>
          <div className="grid">
            <Row k="Status" v={facilityStatus(game, parcels)} bad={fac.breachedSince !== undefined || fac.accelM !== undefined || fac.noticedM !== undefined} strong />
            <Row k="Lender" v={`${fac.lender} · ${fac.ratePct.toFixed(2)}%${fac.floating ? " floating" : ""}${fac.recourse ? "" : " · non-recourse"}`} />
            <Row k="Balance" v={`${usd(fac.balance)} of ${usd(fac.drawn)} drawn`} />
            <Row k="Pool" v={`${fac.bbls.length} buildings · ${usd(Math.round(facM.value))} of value`} />
            <Row k="Pool DSCR" v={facM.dscr !== null ? `${facM.dscr.toFixed(2)}x · min ${fac.minDSCR.toFixed(2)}x` : "—"} bad={facM.dscr !== null && facM.dscr < fac.minDSCR} />
            <Row k="Pool LTV" v={facM.ltv !== null ? `${(facM.ltv * 100).toFixed(0)}% · covenant ${(fac.maxLTV * 100).toFixed(0)}%` : "—"} bad={facM.ltv !== null && facM.ltv > fac.maxLTV} />
            <Row k="Payment" v={`${usd(fac.monthlyPmt)}/mo · matures ${monthLabel(fac.maturityM)}`} />
            <Row k="Recourse" v={fac.recourse ? "Yes · personal guarantee" : "Non-recourse"} bad={fac.recourse} />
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
              const short = (need: number) => need > room.total ? `Available ${usd(room.total)} · ${usd(room.cash)} cash + ${usd(room.line)} line` : undefined;
              return (
                <>
                  {cureNeed > 0 && (
                    <button className="btn btn-buy" disabled={cureNeed > room.total} title={short(cureNeed) ?? (cureNeed > room.cash ? `Line draw ${usd(cureNeed - room.cash)}` : undefined)}
                      onClick={() => payFac(cureNeed, true)}>
                      Cure the covenant · {usd(cureNeed)}
                    </button>
                  )}
                  {!accel && (
                    <>
                      <input className="input" type="number" min={0} step={10000} style={{ width: 120 }} value={payAmt || ""} placeholder="amount"
                        onChange={(e) => setPayAmt(Math.max(0, Math.floor(+e.target.value || 0)))} />
                      <button className="btn" disabled={amt <= 0 || amt > room.total} title={amt > 0 ? short(amt) ?? (amt > room.cash ? `Line draw ${usd(amt - room.cash)}` : undefined) : "Enter an amount"}
                        onClick={() => payFac(amt, true)}>
                        Pay down{amt > 0 ? ` ${usd(amt)}` : ""}
                      </button>
                    </>
                  )}
                  <button className="btn" disabled={fac.balance > room.total} title={short(fac.balance) ?? (fac.balance > room.cash ? `Line draw ${usd(fac.balance - room.cash)}` : undefined)}
                    onClick={() => payFac(fac.balance, true)}>
                    Repay in full · {usd(fac.balance)}
                  </button>
                </>
              );
            })()}
            <button className={"btn" + (refiFac ? " btn-on" : "")}
              title={fac.accelM !== undefined ? "Refinance accelerated balance before receiver sale." : undefined}
              onClick={() => setRefiFac(!refiFac)}>
              Refinance the pool
            </button>
            <button className="btn"
              title="Keep pledged deeds, add others, refinance in one closing."
              onClick={() => {
                setBuilding(true);
                setPool([...new Set([...fac.bbls, ...candidates.map((c) => c.bbl)])]);
              }}>
              Refinance the book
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
                <div className="hint">No lender quotes.</div>
              ) : (
                <>
                  <div className="btn-row">
                    {facQuotes.map((x) => (
                      <button key={x.productId}
                        className={"btn" + (rqt?.productId === x.productId ? " btn-on" : "")}
                        disabled={!x.available}
                        style={!x.available ? { opacity: 0.42, cursor: "not-allowed" } : undefined}
                        title={x.why ?? `${x.lender} · ${(x.advance * 100).toFixed(0)}% advance`}
                        onClick={() => setRefiProd(x.productId)}>
                        {x.label} · {x.available ? `${x.ratePct.toFixed(2)}%${x.floating ? " floating" : " fixed"}` : "won't quote"}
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
                          <Row k="New borrowing base" v={`${usd(rqt.base)} · ${(rqt.advance * 100).toFixed(0)}% advance · capped by ${rqt.binding}`} strong />
                          <Row k="Balance to roll" v={`${usd(fac.balance)} at ${fac.ratePct.toFixed(2)}% with ${fac.lender}`} />
                          <Row k="New coupon" v={`${rqt.ratePct.toFixed(2)}% ${rqt.floating ? "floating (resets monthly)" : "fixed"} · ${Math.round(rqt.termM / 12)}-yr term${rqt.ioM ? `, ${Math.round(rqt.ioM / 12)}-yr IO` : ""} · ${rqt.recourse ? "recourse" : "non-recourse"}`}
                            bad={rqt.ratePct > fac.ratePct} />
                          <DrawTerms qt={rqt} draw={draw} />
                          <Row k="Closing costs" v={`${usd(fees)} fees + points${paydown > 0 ? ` + ${usd(paydown)} paydown` : ""}`} bad={paydown > 0} />
                          <Row k={payIn > 0 ? "You pay in" : "Cash out"} v={payIn > 0 ? usd(payIn) : out > 0 ? `${usd(out)} after fees` : "None"} bad={payIn > 0} />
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
                                {cell("Debt on the pool", usd(fac.balance), usd(draw))}
                                {cell("Rate", `${fac.ratePct.toFixed(2)}%${fac.floating ? " fl" : ""}`,
                                  `${rqt.ratePct.toFixed(2)}%${rqt.floating ? " fl" : ""}`, rqt.ratePct > fac.ratePct)}
                                {cell("LTV", value > 0 ? pct(fac.balance / value) : "—", pct(t.ltv), t.ltv > rqt.advance)}
                                {cell("Coverage (DSCR)", curDs > 0 ? cover(noi / curDs, "x") : "—",
                                  t.annualDs > 0 ? cover(t.dscr, "x") : "—", t.annualDs > 0 && t.dscr < rqt.minDSCR)}
                                {cell("Debt yield", fac.balance > 0 ? pct(noi / fac.balance, 1) : "—",
                                  draw > 0 ? pct(noi / draw, 1) : "—")}
                                {cell("Debt service / mo", `−${usd(Math.round(fac.monthlyPmt))}`, `−${usd(t.monthlyPmt)}`,
                                  t.monthlyPmt > fac.monthlyPmt)}
                                {cell("Debt service / yr", `−${usd(Math.round(curDs))}`, `−${usd(Math.round(t.annualDs))}`,
                                  t.annualDs > curDs)}
                                {cell("Cash flow after debt / yr", signed(cfNow), signed(cfAfter), cfAfter < 0)}
                                {cell("...per month", signed(cfNow / 12), signed(cfAfter / 12), cfAfter < 0)}
                              </tbody>
                            </table>
                          );
                        })()}
                        <Slider
                          label="New draw"
                          value={refiLev}
                          min={0.2}
                          max={1}
                          step={0.02}
                          onChange={setRefiLev}
                          format={() => `${usd(draw)} · ${((draw / Math.max(1, rqt.quality.value)) * 100).toFixed(0)}% of the pool`}
                          marks={[{ at: 0.5, label: "half" }, { at: 1, label: "the base" }]}
                          hint={drawHint(rqt, draw)}
                        />
                        <div className="btn-row">
                          <button className="btn btn-buy" disabled={!rqt.available}
                            title={!refiFacility ? "Not available in this build." : "Pool stays cross-collateralised and recourse. Draw below balance = paydown at closing; above = cash out."}
                            onClick={() => { refiFacility?.(rqt.productId, refiLev); setRefiFac(false); }}>
                            Refinance · {usd(draw)} at {rqt.ratePct.toFixed(2)}%
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </>
              )}
            </>
          )}
            <table className="tbl">
              <thead>
                <tr><th>Pledged</th><th className="num">Value</th><th className="num">Allocated</th><th className="num">Release</th><th></th></tr>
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
                      <td className="num">{usd(rel)}</td>
                      <td>
                        {/* The button and the engine ask the same question:
                            `releaseFromFacility` funds the release price from
                            cash and then the line, so quoting raw cash here
                            would grey out a release the firm can actually make. */}
                        <button className="btn btn-sm" disabled={fundableNow(game, parcels) < rel}
                          title={fundableNow(game, parcels) < rel
                            ? `Release ${usd(rel)} · available ${usd(fundableNow(game, parcels))}`
                            : `${usd(rel)} = allocated + ${Math.round((RELEASE_PREMIUM - 1) * 100)}%. Reduces balance.`}
                          onClick={() => releaseFacility(b)}>
                          Release
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
        </>
      ) : !building ? (
        <>
          <div className="btn-row">
            <button className="btn btn-buy" disabled={candidates.length < FACILITY_MIN_ASSETS}
              onClick={() => { setBuilding(true); setPool(candidates.slice(0, Math.min(8, candidates.length)).map((c) => c.bbl)); }}>
              {candidates.length < FACILITY_MIN_ASSETS
                ? `Requires ${FACILITY_MIN_ASSETS} eligible buildings (${candidates.length})`
                : "Build pool"}
            </button>
          </div>
        </>
      ) : (
        <>
            <table className="tbl">
              <thead>
                <tr><th></th><th>Building</th><th className="num">Value</th><th className="num">NOI</th><th className="num">Payoff</th></tr>
              </thead>
              <tbody>
                {candidates.map((c) => (
                  <tr key={c.bbl} style={{ cursor: "pointer" }}
                    onClick={() => setPool(pool.includes(c.bbl) ? pool.filter((b) => b !== c.bbl) : [...pool, c.bbl])}>
                    <td><input type="checkbox" readOnly checked={pool.includes(c.bbl)} /></td>
                    <td>
                      {c.rec.address}
                      <div className="dim" style={{ fontSize: 11 }}>{CLASS_LABEL[c.rec.class] ?? c.rec.class}</div>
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
                    title={x.why ?? `${x.lender} · ${(x.advance * 100).toFixed(0)}% advance`}
                    onClick={() => setProd(x.productId)}>
                    {x.label} · {x.available ? `${x.ratePct.toFixed(2)}%${x.floating ? " floating" : " fixed"}` : "won't quote"}
                  </button>
                ))}
              </div>
              <PoolRefusal quotes={quotes} />
              <div className="grid">
                <Row k="Pool" v={`${pool.length} buildings · ${usd(Math.round(qt.quality.value))} · ${qt.quality.why}`} />
                <Row k="Diversification" v={`${(qt.quality.score * 100).toFixed(0)}/100 · +${((qt.advance - statedLtv(game, PRODUCTS.find((p) => p.id === qt.productId)!).ltv) * 100).toFixed(1)} pts advance · −${(qt.spreadCut * 100).toFixed(0)}bp coupon`} />
                <Row k="Borrowing base" v={`${usd(qt.base)} · ${(qt.advance * 100).toFixed(0)}% advance · capped by ${qt.binding}`} strong />
                <Row k="Mortgages repaid" v={qt.payoff > 0 ? `${usd(qt.payoff)}${qt.penalties > 0 ? ` + ${usd(qt.penalties)} prepayment` : ""}` : "None"} bad={qt.penalties > 0} />
                {(() => {
                  const draw = Math.floor(qt.base * lev);
                  const fees = Math.round(draw * 0.01) + Math.round(draw * qt.points);
                  return <Row k="Fees" v={usd(fees)} />;
                })()}
                <Row k="Covenants" v={`${qt.minDSCR.toFixed(2)}x DSCR · ${(qt.advance * 100).toFixed(0)}% LTV · pool-level`} />
                <Row k="Structure" v={`${qt.ioM ? `${Math.round(qt.ioM / 12)}-yr IO, ` : ""}${qt.amortYears}-yr amort, ${Math.round(qt.termM / 12)}-yr term, recourse`} />
                {/* THE PAYMENT AND THE COVERAGE, AT THE DRAW ON THE SLIDER. */}
                <DrawTerms qt={qt} draw={Math.floor(qt.base * lev)} />
              </div>
              <Slider
                label="Draw"
                value={lev}
                min={0.2}
                max={1}
                step={0.02}
                onChange={setLev}
                format={() => `${usd(Math.floor(qt.base * lev))} · ${((qt.base * lev) / Math.max(1, qt.quality.value) * 100).toFixed(0)}% of the pool`}
                marks={[{ at: 0.5, label: "half" }, { at: 1, label: "the base" }]}
                hint={drawHint(qt, Math.floor(qt.base * lev))}
              />
              {/* WHAT THE CLOSING PUTS IN YOUR ACCOUNT: the draw less the mortgages it repays, their prepayment and the fees. */}
              <div style={{ fontSize: 17, fontWeight: 700, margin: "8px 0 2px" }}>
                Net to you {usd(Math.floor(qt.base * lev) - qt.payoff - qt.penalties - Math.round(Math.floor(qt.base * lev) * (0.01 + qt.points)))}
                <span className="dim" style={{ fontSize: 12, fontWeight: 400 }}> after payoffs and fees</span>
              </div>
              <div className="btn-row">
                <button className="btn btn-buy" disabled={!qt.available || pool.length < FACILITY_MIN_ASSETS}
                  onClick={() => { useStore.getState().openFacility(pool, qt.productId, lev); setBuilding(false); }}>
                  {fac ? "Replace facility" : "Close facility"} · {usd(Math.floor(qt.base * lev))}
                </button>
                <button className="btn" onClick={() => setBuilding(false)}>Cancel</button>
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
  if (!quotes.length || quotes.some((q) => q.available)) return null;
  const whys = [...new Set(quotes.map((q) => q.why).filter(Boolean))] as string[];
  return (
    <div className="hint neg" style={{ margin: "6px 0" }}>
      <strong>No lender quotes this pool.</strong> {whys.slice(0, 3).join(" ")}
      {refi && " Exit: repay from cash and line, or release and refinance buildings individually."}
    </div>
  );
}
