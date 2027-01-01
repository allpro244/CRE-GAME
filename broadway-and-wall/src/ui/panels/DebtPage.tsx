import { fileWord, movedFrom, whenDue } from "@/ui/workoutDate";
import { chargeWords, fileDue, ioWords } from "@/ui/loanCharges";
import { useClosingCheck } from "@/ui/closingCheck";
import { OwnerMark, fundName, purseWords } from "@/ui/kit/Owner";
import { useEffect, useMemo, useRef, useState, Fragment, type ReactNode } from "react";
import { consentFor } from "@/iface/gen/vehicles";
import { BankLink, Facts, classWord, recourseWord, termWord, times } from "@/ui/panels/BankProfile";
import Slider from "@/ui/Slider";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { ownedHoldingValue, resolveRec, ownedContractNoiYr } from "@/iface/gen/value";
import { creditorsNext, productById, payOffDue, rateCapCost, capStrikeFor, loanLender, ltv as loanLtv, ltvTested, lenderValue } from "@/iface/gen/debt";
import { capRuns, prepayWords, takesCap } from "@/shared/debt";
import { fundableNow, lineCovenant, locRate, spendable } from "@/iface/gen/credit";
import type { FacilityQuote, GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { dscrNow, lenderTest, uncovered } from "@/ui/dscrNow";
import { facilityQuotes, facilityMetrics, facilityStatus, facilityDrawTerms, facilityCureNeed, pledgeable, pledged, releaseCost, allocatedAmount } from "@/iface/gen/facility";
import { FACILITY_MIN_ASSETS, RELEASE_PREMIUM } from "@/shared/facility";
import { mostCash, nearLimits, type NearLimit } from "@/ui/debtAhead";
import { usd, usdExact } from "@/ui/format";
import { PrivateOffer, RefiSection, limitWord } from "@/ui/panels/RefiDesk";
import { Gloss } from "@/ui/Glossary";
import { CreditLine } from "@/ui/panels/CreditLineDesk";
import { DebtAhead } from "@/ui/panels/DebtAhead";
import { MaturityWall } from "@/ui/rollups/MaturityWall";
import { YourCash } from "@/ui/panels/BanksDesk";
import "@/ui/cleanup-capital.css";
import { useNativeReads } from "@/state/nativeReads";
import { ViewSwitch, useDeskView } from "@/ui/panels/shared";
import { useViewJump } from "@/ui/deskView";
import { jobMoney, othersDebt } from "@/ui/deedMarks";
import { useSort } from "@/ui/kit/sort";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import { ColumnsMenu, useColumns, type Choice } from "@/ui/kit/Columns";
import { Menu, type MenuItem } from "@/ui/kit/Menu";
import { OneWarning, type Warn } from "@/ui/kit/OneWarning";
import { ratioOf } from "@/state/moneyAhead";
import { nativeReadsVersion } from "@/iface/runtime";
import { renewals, renewsWords } from "@/ui/renewal";
import { Mark } from "@/ui/kit/Mark";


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
 * It answers three things (ui-revamp/DECLUTTER.md): what do I owe, what falls due next, which loan is close to breaking its
 * test. The figures on top and the loan table say all three; the rest is in the views beside it.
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
const pc = (x: number, d = 0) => `${x < 0 ? "−" : ""}${(Math.abs(x) * 100).toFixed(d)}%`;
/** Buildings picked in Portfolio to borrow on together: the facility desk opens on them. */
let wantedPool: string[] = [];
export function openPool(bbls: string[]): void {
  wantedPool = bbls;
  useStore.getState().setPage("debt", "Portfolio facility");
}
const amortOf = (qt: FacilityQuote) => `${qt.ioM ? `${termWord(qt.ioM)} IO, then ` : ""}${qt.amortYears} yr`;

/** What a loan of this size costs and covers, and the coverage it would have to keep. */
const termsOf = (qt: FacilityQuote, draw: number, ioM = qt.ioM) =>
  facilityDrawTerms(draw, qt.ratePct, ioM, qt.amortYears, qt.quality.noi, qt.quality.value, qt.productId, qt.needDSCR);
/** The payment and coverage once the interest-only years are over; null for a loan paid down from the start. */
const afterIo = (qt: FacilityQuote, draw: number) => (qt.ioM > 0 ? termsOf(qt, draw, 0) : null);
const feesOn = (qt: FacilityQuote, draw: number) => Math.round(draw * qt.feeShare);
const poolTest = (l: { minDSCR: number; testM?: number; trap?: boolean }) =>
  l.minDSCR > 0 ? `min ${l.minDSCR.toFixed(2)}x, tested ${l.testM ? "each December" : "quarterly"}${l.trap ? ", breach sweeps cash, no default" : ""}` : "Not tested";

/** What the lenders offer on these buildings: the one that leaves the most cash, then the cheapest all in; a row picks one. */
function PoolQuotes({ quotes, picked, pick, most }: { quotes: FacilityQuote[]; picked?: string; pick: (id: string) => void;
  /** The loan it opens on, listed first with the reason. */
  most?: FacilityQuote }) {
  return (
    <table className="tb tb-pick">
      <thead><tr><th>Lender</th><th className="n">Rate</th><th className="n"><Gloss term="all-in rate">All-in</Gloss></th><th className="n"><Gloss term="loan points">Points</Gloss></th><th className="n">Max loan</th><th className="n">Cash to you</th></tr></thead>
      <tbody>
        {[...quotes].sort((a, b) => Number(b === most) - Number(a === most) || Number(b.available) - Number(a.available) || (a.allInPct ?? a.ratePct) - (b.allInPct ?? b.ratePct)).map((x) => (
          <tr key={x.productId} aria-disabled={!x.available || undefined}
            className={picked === x.productId ? "cap-on" : undefined} onClick={() => { if (x.available) pick(x.productId); }}>
            <td><label><input type="radio" name="pool-lender" checked={picked === x.productId} disabled={!x.available} onChange={() => pick(x.productId)} /><span><Mark kind="lender" name={x.lender} />{x.lender}<div className="debt-sub">{termWord(x.termM)} {x.floating ? "floating" : "fixed"}, {x.amortYears} yr amort{x === most ? `. ${x.netToYou >= 0 ? "Most cash to you" : "Least cash due"}` : ""}</div></span></label></td>
            {x.available ? <>
              <td className="n">{x.ratePct.toFixed(2)}%</td>
              <td className="n">{(x.allInPct ?? x.ratePct).toFixed(2)}%</td>
              {/* the 1% closing cost, the lender's points and a floating loan's rate cap, all on the amount borrowed */}
              <td className="n">{(x.feeShare * 100).toFixed(2)}</td>
              <td className="n">{usd(x.base)}</td>
              <td className={"n" + (x.netToYou < 0 ? " neg" : "")}>{x.netToYou < 0 ? `You pay ${usd(-x.netToYou)}` : usd(x.netToYou)}</td>
            </> : <td colSpan={5} className="cap-wrap neg">No offer{x.why ? `: ${x.why}` : ""}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The covenant warning for the slider, from the same terms the rows show: the first test comes a year after signing. */
function drawHint(qt: FacilityQuote, draw: number): string | undefined {
  const t = termsOf(qt, draw), later = afterIo(qt, draw), min = t.keepsDSCR;
  if (!(min > 0)) return undefined;
  if (under(t.dscr, min)) return `DSCR ${t.dscr.toFixed(2)}x, min ${min.toFixed(2)}x. Tested from month 12, then cash sweep.`;
  if (later && under(later.dscr, min)) return `DSCR ${later.dscr.toFixed(2)}x after IO, min ${min.toFixed(2)}x. Cash sweep below the minimum.`;
  return undefined;
}

/** What is wrong with the firm's borrowing today, the most urgent first, each with the place to act on it. */
function debtAlarms(game: GameState, parcels: ParcelTable): { text: string; act: string; go: () => void }[] {
  const st = useStore.getState();
  const out: { text: string; act: string; go: () => void }[] = [];
  const jump = (to: string) => () => useStore.setState({ pageJump: to });
  const addr = (bbl: string) => parcels[bbl]?.address ?? bbl;
  if (game.cash < 0) {
    // sim's insolvency clock: a building goes in the sixth month below zero, and one a month after that
    const left = Math.max(1, 6 - (game.insolventMs ?? 0));
    const seized = !game.setup?.sandbox && Object.keys(game.holdings).length > 0;
    // (they had their chance and found nothing that would pay them: insolvency.rs nothing_to_take)
    const spared = (game.insolventMs ?? 0) >= 6 && !(game.exits ?? []).some((e) => e.soldM === game.month && e.takenBy === "creditors");
    const next = seized && !spared ? creditorsNext(game, parcels) : null;
    const ends = Math.max(1, 24 - (game.underwaterMs ?? 0));
    out.push({
      text: `Cash is ${usd(Math.round(game.cash))}.${seized && spared ? ` The game ends ${ends === 1 ? "next month" : `in ${ends} mo`} unless cash is above zero.` : seized ? ` A building is seized ${left === 1 ? "next month" : `in ${left} mo`} unless cash is above zero.${next ? ` Today it would be ${addr(next)}.` : ""}` : ""}`,
      act: "Open portfolio", go: () => st.setPage("portfolio"),
    });
  }
  for (const w of Object.values(game.workouts ?? {})) {
    const { m, pays } = whenDue(game, w);
    out.push({
      text: `${addr(w.bbl)}: ${w.junior ? "mezzanine loan " : ""}in ${w.stage === "foreclosure"
        ? `foreclosure. Settle before ${monthLabel(m!)}${movedFrom(w)}, or the building is auctioned.`
        : w.stage === "forbearance" ? `default, extended. Settle by ${monthLabel(m!)}.`
        : m === null ? "default. A missed payment can mean foreclosure."
        : `default. Settle before ${monthLabel(m)}, or the lender can foreclose.${pays ? " Sooner if a payment is missed." : ""}`}`,
      act: "Open building", go: () => st.openProperty(w.bbl, "money"),
    });
  }
  const f = game.facility;
  if (f?.accelM !== undefined) out.push({ text: "Portfolio facility called. Repay or refinance it, or its buildings are sold.", act: "View", go: jump("Portfolio facility") });
  else if (f?.noticedM !== undefined) out.push({ text: "Portfolio facility due. Refinance or repay.", act: "View", go: jump("Portfolio facility") });
  else if (f?.breachedSince !== undefined) out.push({ text: "Portfolio facility in covenant breach. Cash sweep until it passes.", act: "View", go: jump("Portfolio facility") });
  const over = (game.loc?.balance ?? 0) > 0 ? game.loc.balance - lineCovenant(game, parcels).limit : 0;
  if (over > 1000) out.push({ text: `Line of credit ${usd(Math.round(over))} over its limit.`, act: "View", go: jump("Line of credit") });
  const swept = Object.values(game.holdings).filter((h) => h.loan?.sweep && !game.workouts?.[h.bbl]);
  if (swept.length) {
    out.push({
      text: `${swept.length === 1 ? addr(swept[0].bbl) : `${swept.length} buildings`} in covenant breach. Cash sweep.`,
      act: "View", go: jump("Loans"),
    });
  }
  if (game.privateBorrowQuotes?.length) out.push({ text: "Private loan offer received.", act: "View", go: jump("Private loan offers") });
  return out;
}

/** How many alarms the page opens with; the rest are behind "Show all". */
const ALARMS = 3;
/** Red once it is due, amber within two years. */
const dueTone = (n: number) => (n <= 0 ? "neg" : n <= 24 ? "warn" : "");

type DebtView = "loans" | "ahead" | "line" | "facility" | "totals";
/** What other pages ask for by name, and the view that holds it. The ones the view itself is named for need no scrolling. */
const HOME: Record<string, DebtView> = {
  "Loan by loan": "loans", Loans: "loans", "Private loan offers": "loans", "Next 3 years": "ahead", "Loans due": "ahead", 
  "Automatic payments": "ahead", "Line of credit": "line", "Credit record": "line", "Portfolio facility": "facility",
};
const WHOLE = new Set(["Loan by loan", "Loans", "Next 3 years", "Line of credit", "Portfolio facility"]);

const COLS: readonly Choice[] = [
  { id: "bal", label: "Balance" }, { id: "pay", label: "Payment", off: true }, { id: "rate", label: "Rate" }, { id: "dscr", label: "DSCR" }, { id: "ltv", label: "LTV" },
  { id: "due", label: "Matures" }, { id: "status", label: "Status" }, { id: "lender", label: "Lender", off: true }, { id: "value", label: "Lender's appraisal", off: true },
  { id: "prepay", label: "Prepayment", off: true },
];

/** One loan of the table: what each column sorts on, and its row. */
interface LoanRow { name: string; lender?: string; bal: number; rate: number | null; dscr: number | null; ltv: number | null; due: number; pay?: number; value?: number; prepay?: number; el: ReactNode }

export function DebtPage() {
  useNativeReads();
  const { by, th } = useSort("due", 1);
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const { releaseFacility, repayFacility: payFac } = useStore.getState();
  const [allAlarms, setAllAlarms] = useState(false);
  const ioNote = (l: { ioUntilM: number; maturityM: number }) => { const io = ioWords(l, game.month); return io && `, ${io}`; };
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
  useEffect(() => { if (linked) { setRefiRow(asked || null); setView("loans"); } }, [linked]);
  // The panel opens under the whole table, often a screen away from the button that opened it.
  const refiRef = useRef<HTMLDivElement>(null);
  const showRefi = () => refiRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  // (once per press: coming back to the table later stays where it is)
  const [asks, setAsks] = useState(0);
  useEffect(() => { if (refiRow) showRefi(); }, [refiRow, asks]);
  const pickLoan = (bbl: string | null) => {
    if (!bbl) { setView("facility"); return; }
    setView("loans"); setRefiRow(bbl); setAsks((n) => n + 1);
  };
  const [view, setView] = useState<DebtView>("loans");
  const cols = useColumns("debt", COLS), shown = COLS.filter((c) => cols.has(c.id));
  const near = useMemo(() => nearLimits(game, parcels), [nativeReadsVersion(), game, parcels]);
  // Links on other pages ask for a section by name. A section inside a view is scrolled to by the page's own finder.
  const opened = useStore((s) => s.page === "debt");
  useViewJump("debt", HOME, WHOLE, setView);
  const [pool, setPool] = useState<string[]>([]);
  const [prod, setProd] = useState<string>("");
  const [lev, setLev] = useState(1);
  const [building, setBuilding] = useState(false);
  useEffect(() => { if (opened && wantedPool.length) { setPool(wantedPool); setBuilding(true); wantedPool = []; } }, [opened]);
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
    // LAST MONTH'S DSCR (`dscrNow`), the senior loans summed: what the loan table prints of each. What each
    // lender tests is in its own row.
    // Both are in the leverage table: in place counts every payment, this one the senior loans.
    let monthNoi = 0, monthDs = 0;
    for (const { h, v, noi: nn, rec } of rows) {
      val += v; noi += nn;
      const l = h.loan;
      const dNow = l && rec ? dscrNow(rec, game, h) : null;
      if (l && dNow !== null) { monthNoi += dNow * l.monthlyPmt; monthDs += l.monthlyPmt; }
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
        if (l.recourse ?? productById(l.product).recourse) recourseBal += l.balance;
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
    let cons = 0, consDs = 0, consOf = 0, consPaid = 0;
    for (const d of Object.values(game.developments ?? {})) {
      val += jobMoney(game, d.bbl).spent;   // the loan on it is in the total, so what it bought is too
      cons += d.loanBalance;
      consOf += d.commitment;
      const interest = (d.loanBalance * d.ratePct) / 100;
      consDs += interest;
      // the loan pays its own interest and grows by it, so Books has none of it: yours only once its lender stops funding (devmonth.rs)
      if (d.repudiatedM !== undefined) consPaid += interest;
    }
    const loc = game.loc?.balance ?? 0;
    const locDs = (loc * locRate(game)) / 100;
    const total = bal + cons + loc;
    return {
      bal, mezzBal, cons, consOf, loc, total, n,
      // over everything in the total: the line and the construction loans carry a rate too
      rate: total > 0 ? wRate / total + (consDs + locDs) / total * 100 : 0,
      wam: bal > 0 ? wam / bal : 0,
      // the credit line floats and is owed by the firm itself
      floShare: bal + loc > 0 ? (flo + loc) / (bal + loc) : 0, flo: flo + loc,
      ioShare: bal > 0 ? ioBal / bal : 0,
      recourseShare: bal + loc > 0 ? (recourseBal + loc) / (bal + loc) : 0, recourse: recourseBal + loc,
      wall36, val, noi,
      ds: ds + consPaid + locDs, consSelf: consDs - consPaid,
      ltv: val > 0 ? total / val : 0,
      dscr: ds + consPaid + locDs > 0 ? noi / (ds + consPaid + locDs) : null,
      dy: total > 0 ? noi / total : null,
      monthDscr: monthDs > 0 ? monthNoi / monthDs : null,
    };
  })();


  // WHOSE DEBT: your fund's loans, and a partner's part of a shared one, are not yours to repay
  const others = othersDebt(game, parcels);
  const shared = others.fund + others.partner >= 1;

  const fac = game.facility;
  const facM = facilityMetrics(game, parcels);
  const candidates = pledgeable(game, parcels);
  const quotes = building && pool.length >= FACILITY_MIN_ASSETS ? facilityQuotes(game, parcels, pool) : [];
  // It opens on the loan that repays the old ones and leaves the most cash (the least to pay in, where none does).
  const most = mostCash(quotes);
  const qt = quotes.find((x) => x.productId === prod && x.available) ?? most ?? quotes[0];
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
  const twoWhy = `Min ${FACILITY_MIN_ASSETS} buildings. Repay in full to release these.`;
  const { err: poolNo } = useClosingCheck(game, parcels, "openFacility", qt?.available && pool.length >= FACILITY_MIN_ASSETS ? [pool, qt.productId, lev] : null);
  const toYou = qt ? Math.floor(qt.base * lev) - qt.payoff - qt.penalties - feesOn(qt, Math.floor(qt.base * lev)) : 0;

  const purse = fac || building ? spendable(game, parcels).total : 0;
  const needs = (n: number) => n > purse && <span className="neg">Needs {usd(n)}, cash and line {usd(purse)}</span>;

  // WHY THE BADGE IS LIT, BEFORE ANYTHING ELSE, the most urgent first.
  const alarms = debtAlarms(game, parcels);

  // NOTHING OWNED, NOTHING OWED: every table below would be empty.
  if (!rows.length && agg.total <= 0 && !Object.keys(game.developments).length) {
    return (
      <div>
        <YourCash />
        <div className="dim">No loans</div>
        <div className="btn-row">
          <button type="button" className="btn btn-buy" onClick={() => useStore.getState().setPage("market")}>Buildings for sale</button>
        </div>
      </div>
    );
  }
  // ---- THE TOP: what do I owe, what does it cost, what falls due next, which loan is close to its limit
  const yours = agg.total - others.fund - others.partner;
  const nextDue = [
    ...rows.flatMap(({ h, rec }) => [h.loan, h.mezz].flatMap((l) => (l && l.balance > 0 && !game.workouts?.[h.bbl] ? [{ m: l.maturityM, bal: l.balance, name: rec!.address }] : []))),
    ...(fac ? [{ m: fac.maturityM, bal: fac.balance, name: "Portfolio facility" }] : []),
  ].sort((a, b) => a.m - b.m || b.bal - a.bal)[0];
  const renew = renewals(game, parcels);
  const nearOf = new Map(near.map((n) => [n.bbl, n]));
  const worst = near.find((n) => !n.early) ?? near[0];
  const show = (v: DebtView, jump?: string) => () => { setView(v); if (jump) useStore.setState({ pageJump: jump }); };

  /** What a mortgage needs said, the worst first (DECLUTTER.md rule 4): the rest is behind its "+2". */
  const said = (h: GameState["holdings"][string], left: number, failing: boolean): Warn[] => {
    const l = h.loan!, file = () => useStore.getState().openProperty(h.bbl, "money"), wk = game.workouts?.[h.bbl], n: NearLimit | undefined = nearOf.get(h.bbl);
    const refi = () => pickLoan(h.bbl);
    return [
      ...(wk && !wk.junior ? [{ label: fileWord(wk), bad: true, act: file }] : []),
      ...(l.sweep ? [{ label: "Cash sweep", bad: true, act: file }] : []),
      ...(fileDue(l) > 0 ? [{ label: `Default charges ${usd(fileDue(l))}`, bad: true, act: file }] : []),
      ...(left <= 0 && !wk ? [{ label: "Due now", bad: true, act: refi }] : []),
      ...(failing || (n?.failing && !n.early) ? [{ label: `Fails ${n?.kind ?? "DSCR"} test`, bad: true, act: file }]
        : n?.early ? [{ label: `${n.kind} test from ${monthLabel(n.testM)}`, act: file }]
        : n && n.cure !== 0 ? [{ label: `Will fail ${n.kind} test ${monthLabel(n.testM)}`, bad: true, act: file }]
        : n ? [{ label: `Near ${n.kind} limit`, act: file }] : []),
      ...(left > 0 && left <= 24 ? [renew.get(h.bbl)?.rolls ? { label: renewsWords(renew.get(h.bbl)!), plain: true, act: refi } : { label: `Due in ${left} mo`, act: refi }] : []),
    ];
  };
  const sub = (x: ReactNode) => <div className="debt-sub">{x}</div>;
  const TEXT = new Set(["due", "status", "lender"]);
  const line = (key: string, name: ReactNode, cells: Record<string, ReactNode>, menu?: ReactNode, cls?: string) => (
    <tr key={key}>
      <td className={cls}>{name}</td>
      {shown.map((c) => <td key={c.id} className={TEXT.has(c.id) ? undefined : "n"}>{cells[c.id]}</td>)}
      <td className="n">{menu}</td>
    </tr>
  );
  const heads: Record<string, ReactNode> = {
    bal: th("bal", "Balance"), pay: th("pay", "Payment/mo"), rate: th("rate", "Rate"), dscr: th("dscr", <><Gloss term="DSCR" />, last month</>), ltv: th("ltv", <Gloss term="LTV" />),
    due: th("due", "Matures", true), status: <th key="status">Status</th>, lender: th("lender", "Lender", true), value: th("value", "Lender's appraisal"),
    prepay: th("prepay", <Gloss term="prepayment penalty">Prepayment</Gloss>),
  };
  const noLoan = !rows.some((r) => r.h.loan) && !fac && Object.keys(game.developments).length === 0;

  return (
    <div>
      <ViewSwitch<DebtView> label="Debt" on={view} set={setView} views={[
        { id: "loans", label: "Loans" }, { id: "ahead", label: "Next 3 years" }, { id: "line", label: "Line of credit" },
        { id: "facility", label: "Portfolio facility" }, { id: "totals", label: "Totals" },
      ]} />
      {alarms.length > 0 && (
        <table className="tb debt-alarms" role="status">
          <tbody>
            {(allAlarms ? alarms : alarms.slice(0, ALARMS)).map((a) => (
              <tr key={a.text}><td className="neg cap-wrap">{a.text}</td><td className="n"><button type="button" className="btn btn-sm" onClick={a.go}>{a.act}</button></td></tr>
            ))}
            {alarms.length > ALARMS && <tr><td colSpan={2}><button type="button" className="tb-link" onClick={() => setAllAlarms(!allAlarms)}>{allAlarms ? "Show fewer" : `Show all ${alarms.length}`}</button></td></tr>}
          </tbody>
        </table>
      )}
      {view === "loans" && <>
        <KeyFigures items={[
          { label: "Debt", value: usd(agg.total), exact: usdExact(agg.total), note: shared ? `Your part ${usd(yours)}` : agg.val > 0 && `${pc(agg.ltv)} LTV, market value`, onClick: show("totals") },
          agg.ds > 0 && { label: "Debt service/yr", value: usd(agg.ds), exact: usdExact(agg.ds), tone: agg.noi < agg.ds && "bad", note: agg.noi < agg.ds ? `${usd(agg.ds - agg.noi)} more than NOI` : `NOI ${usd(Math.round(agg.noi))}`, onClick: show("totals") },
          nextDue && { label: "Next loan due", value: monthLabel(nextDue.m), tone: nextDue.m <= game.month ? "bad" : nextDue.m - game.month <= 24 && "warn", note: `${usd(nextDue.bal)}, ${nextDue.name}`, onClick: show("ahead", "Loans due") },
          agg.bal > 0 && { label: "Loans near a limit", value: near.length || "None", tone: near.some((n) => !n.early && (n.failing || n.cure !== 0)) ? "bad" : near.length > 0 && "warn",
            note: worst && `${parcels[worst.bbl]?.address ?? worst.bbl}, ${worst.kind} ${ratioOf(worst.kind, worst.then ?? worst.at)}, ${worst.kind === "DSCR" ? "min" : "max"} ${ratioOf(worst.kind, worst.limit)}`,
            onClick: near.length ? show("ahead") : undefined },
        ]} />
        <div className="btn-row"><span className="controls-end"><ColumnsMenu of={cols} /></span></div>
        {/* every loan, one row each: last month's DSCR and under it what the lender tests (the owner's two figures), soonest
            maturity first until a heading is clicked. What a row lets you do is in its menu. */}
        <div className="tb-scroll">
        <table className="tb debt-loans">
          <thead><tr>{th("name", "Building", true)}{shown.map((c) => heads[c.id])}<th></th></tr></thead>
          <tbody>
            {by<LoanRow>([
            ...rows.filter((r) => r.h.loan).map(({ h, rec }): LoanRow => {
              const l = h.loan!;
              const mz = h.mezz && h.mezz.balance > 0 ? h.mezz : null;
              const d = rec ? dscrNow(rec, game, h) : null, test = rec ? lenderTest(rec, game, h) : null;
              const lv = rec ? loanLtv(rec, game, h, parcels) : null;
              const left = l.maturityM - game.month;
              // one click pays the mortgage and the mezzanine loan behind it, penalties included (the engine's payOffLoan)
              const own = payOffDue(l, game.month, game.econ);
              const mzDue = mz ? payOffDue(mz, game.month, game.econ) : null;
              const due = own.due + (mzDue?.due ?? 0), charged = own.penalty + (mzDue?.penalty ?? 0), charges = fileDue(l, mz);
              const jvBlock = consentFor(game, h, "debt"), purseHas = fundableNow(game, parcels, { bbl: h.bbl });
              const pkLive = (l.prepay ?? "open") !== "open" && (l.prepayUntilM ?? 0) > game.month;
              const bare = takesCap(l, game.month), capCost = bare ? rateCapCost(game, l) : 0;
              const appraisal = rec ? lenderValue(game, rec, h, parcels) : undefined;
              const menu: MenuItem[] = [
                { label: "Refinance", on: refiRow === h.bbl, act: () => (refiRow === h.bbl ? setRefiRow(null) : pickLoan(h.bbl)) },
                { label: "Pay down", act: () => useStore.getState().openProperty(h.bbl, "paydown") },
                { label: `${mz ? "Pay off both" : "Pay off"}, ${usd(due)}`,
                  why: jvBlock ? jvBlock : pledged(game, h.bbl) ? "Release it from the facility first" : purseHas < due ? `${purseWords(game, h.bbl)}, short ${usd(due - purseHas)}` : undefined,
                  note: charged > 0 ? `Includes ${usd(charged)} ${chargeWords(charged, charges)}` : undefined, act: () => useStore.getState().payOffLoan(h.bbl) },
                ...(bare ? [{ label: `Buy rate cap, ${usd(capCost)}`, note: `Max ${(capStrikeFor(game, l) + l.spread).toFixed(2)}% for ${capRuns(l, game.month)}`,
                  why: purseHas < capCost ? `${purseWords(game, h.bbl)} ${usd(Math.max(0, purseHas))}` : undefined, act: () => useStore.getState().rateCap(h.bbl) }] : []),
              ];
              return { name: rec!.address, lender: loanLender(l), bal: l.balance, rate: l.ratePct, dscr: d, ltv: lv, due: l.maturityM, pay: l.monthlyPmt, value: appraisal, prepay: pkLive ? own.penalty - fileDue(l) : 0, el: (
                <Fragment key={h.bbl}>
                {line(h.bbl, <><OwnerMark game={game} bbl={h.bbl} /><a className="lnk" onClick={() => useStore.getState().focus(h.bbl, true)}>{rec!.address}</a>
                    {pledged(game, h.bbl) && sub("In portfolio facility")}</>, {
                  bal: usd(l.balance),
                  pay: <>{usd(l.monthlyPmt)}{sub(ioWords(l, game.month))}{l.curedPaid ? sub(`${usd(l.curedPaid)} paid to cure`) : null}</>,
                  rate: <>{l.ratePct.toFixed(2)}%{(l.floating ?? l.product === "float") && sub("Floating")}</>,
                  dscr: <><span className={uncovered(d) ? "neg" : ""}>{times(d)}</span>
                    {test ? <div className="debt-sub">{test.label.replace("Lender's test", "Test")} <span className={test.failing ? "neg" : ""}>{times(test.at)}</span>, min {test.min.toFixed(2)}x</div> : sub("Not tested")}</>,
                  ltv: <><span className={ltvTested(l) && lv !== null && lv > l.maxLTV ? "neg" : ""}>{lv !== null ? pc(lv) : ""}</span>{sub(ltvTested(l) ? `Max ${pc(l.maxLTV)}` : "Not tested")}</>,
                  due: <span className={renew.get(h.bbl)?.rolls ? "" : dueTone(left)}>{monthLabel(l.maturityM)}</span>,
                  status: <OneWarning of={said(h, left, !!test?.failing)} />,
                  lender: <><BankLink name={loanLender(l)} />{sub(recourseWord(l.recourse ?? productById(l.product).recourse))}</>,
                  value: appraisal !== undefined && usd(appraisal),
                  prepay: pkLive ? <>{usd(own.penalty - fileDue(l))}{sub(`${l.prepay === "yieldmaint" ? "Yield maintenance" : "Step-down"} to ${monthLabel(l.prepayUntilM!)}`)}</> : "None",
                }, <Menu quiet items={menu} />)}
                {mz && line(`${h.bbl}:mezz`, "Mezzanine", {
                  bal: usd(mz.balance), pay: <>{usd(mz.monthlyPmt)}{sub(ioWords(mz, game.month))}</>, rate: `${mz.ratePct.toFixed(2)}%`,
                  due: <span className={dueTone(mz.maturityM - game.month)}>{monthLabel(mz.maturityM)}</span>,
                  status: <OneWarning of={[
                    ...(game.workouts?.[h.bbl]?.junior ? [{ label: fileWord(game.workouts[h.bbl]), bad: true, act: () => useStore.getState().openProperty(h.bbl, "money") }] : []),
                    ...(fileDue(mz) > 0 ? [{ label: `Default charges ${usd(fileDue(mz))}`, bad: true }] : []),
                    ...(mz.maturityM - game.month <= 24 ? [{ label: mz.maturityM > game.month ? `Due in ${mz.maturityM - game.month} mo` : "Due now", bad: mz.maturityM <= game.month, act: () => pickLoan(h.bbl) }] : []),
                  ]} />,
                  lender: <><BankLink name={loanLender(mz)} />{sub(recourseWord(!!mz.recourse))}</>,
                  prepay: mzDue!.penalty - fileDue(mz) > 0 ? usd(mzDue!.penalty - fileDue(mz)) : "None",
                }, undefined, "debt-behind")}
                </Fragment>
              ) };
            }),
            ...Object.values(game.developments).map((dv): LoanRow => {
              const rec = parcels[dv.bbl], lent = dv.commitment > 0;
              const intMo = (dv.loanBalance * dv.ratePct) / 100 / 12;
              const lv = dv.costTotal > 0 ? dv.loanBalance / dv.costTotal : null;
              return { name: rec?.address ?? dv.bbl, lender: dv.lender, bal: dv.loanBalance, rate: lent ? dv.ratePct : null, dscr: null, ltv: lv, due: dv.deliverM, pay: intMo, el: line(`cons:${dv.bbl}`,
                <><OwnerMark game={game} bbl={dv.bbl} /><a className="lnk" onClick={() => useStore.getState().focus(dv.bbl, true)}>{rec?.address ?? dv.bbl}</a>{sub("Construction")}</>, {
                  bal: lent && <>{usd(dv.loanBalance)}{sub(`of ${usd(dv.commitment)}`)}</>,
                  pay: lent && <>{usd(intMo)}{sub("Interest accrues")}</>,
                  rate: lent && `${dv.ratePct.toFixed(2)}%`,
                  ltv: lv ? <>{pc(lv)}{sub("of cost")}</> : null,
                  due: <>{monthLabel(dv.deliverM)}{sub(lent ? "Opens, then 5 yr loan" : "Opens")}</>,
                  status: dv.repudiatedM !== undefined && <OneWarning of={[{ label: "Funding stopped", bad: true }]} />,
                  lender: dv.lender ? <BankLink name={dv.lender} /> : lent ? "Construction lender" : "No loan",
                }) };
            }),
            ...(fac ? [{ name: "Portfolio facility", lender: fac.lender, bal: fac.balance, rate: fac.ratePct, dscr: facM.dscr, ltv: facM.ltv, due: fac.maturityM, pay: fac.monthlyPmt, value: facM.value, el: (() => {
              const left = fac.maturityM - game.month, failsD = facM.dscr !== null && under(facM.dscr, fac.minDSCR), failsV = facM.testsLtv && facM.ltv !== null && facM.ltv > fac.maxLTV;
              const go = show("facility");
              return line("facility", <><button type="button" className="tb-link" onClick={go}>Portfolio facility</button>{sub(`${fac.bbls.length} buildings`)}</>, {
                bal: usd(fac.balance), pay: <>{usd(fac.monthlyPmt)}{sub(ioWords(fac, game.month))}</>,
                rate: <>{fac.ratePct.toFixed(2)}%{fac.floating && sub("Floating")}</>,
                dscr: <><span className={failsD ? "neg" : ""}>{times(facM.dscr)}</span>{sub(fac.minDSCR > 0 ? `NOI today, min ${fac.minDSCR.toFixed(2)}x` : "Not tested")}</>,
                ltv: <><span className={failsV ? "neg" : ""}>{facM.ltv !== null ? pc(facM.ltv) : ""}</span>{sub(facM.testsLtv ? `Max ${pc(fac.maxLTV)}` : "Not tested")}</>,
                due: <span className={dueTone(left)}>{monthLabel(fac.maturityM)}</span>,
                status: <OneWarning of={[
                  ...(fac.accelM !== undefined ? [{ label: "Foreclosure filed", bad: true, act: go }] : fac.defaultM !== undefined ? [{ label: "In default", bad: true, act: go }] : fac.noticedM !== undefined ? [{ label: "Past due", bad: true, act: go }] : fac.sweep ? [{ label: "Cash sweep", bad: true, act: go }] : []),
                  ...(failsD || failsV ? [{ label: `Fails ${failsD ? "DSCR" : "LTV"} test`, bad: true, act: go }] : []),
                  ...(left <= 24 ? [{ label: left > 0 ? `Due in ${left} mo` : "Due now", bad: left <= 0, act: go }] : []),
                ]} />,
                lender: <><BankLink name={fac.lender} />{sub(recourseWord(fac.recourse))}</>, value: usd(Math.round(facM.value)), prepay: facM.penalty > 0 ? usd(Math.round(facM.penalty)) : "None",
              });
            })() }] : []),
            ], (r, k) => r[k as keyof Omit<LoanRow, "el">]).map((r) => r.el)}
            {noLoan && <tr><td colSpan={shown.length + 2} className="dim">None</td></tr>}
          </tbody>
        </table>
        </div>
        {Object.values(game.developments).some((d) => d.commitment > 0) && <div className="cap-note">If a construction lender fails, draws stop until another lender replaces it.</div>}
        {/* THE REFI DESK OPENS UNDER THE TABLE, at the page's width. In a row
            of the loan table it was as wide as the table, which scrolls
            sideways, so half the desk sat off the page (owner, 2026-12-13). */}
        {refiRow && game.holdings[refiRow] && (
          <div className="debt-refi-open" ref={refiRef}>
            <div className="debt-refi-bar">
              <b>{parcels[refiRow]?.address ?? refiRow}</b>
              <button type="button" className="btn-mini" onClick={() => setRefiRow(null)}>Close</button>
            </div>
            <RefiSection key={refiRow} bbl={refiRow} />
          </div>
        )}

      {(game.privateBorrowQuotes?.length ?? 0) > 0 && (
        <>
          <div className="page-section">Private loan offers</div>
          {(game.privateBorrowQuotes ?? []).map((q) => {
            const h = game.holdings[q.bbl];
            const owed = [h?.loan, h?.mezz].reduce((a, l) => a + (l && l.balance > 0 ? payOffDue(l, game.month, game.econ).due : 0), 0);
            return <PrivateOffer key={q.id} q={q} owed={owed}
              where={<><a className="lnk" onClick={() => useStore.getState().focus(q.bbl, true)}>{q.address}</a>, </>} />;
          })}
        </>
      )}

      </>}

      {view === "ahead" && <>
        <DebtAhead onPick={pickLoan} />

      {/* ONE WALL, ONE HOME. The ladder that sat here and the wall on
          Portfolio drew the same balloons twice; the wall is the richer of the
          two (each segment wears its building's coverage) and now carries the
          construction loans the ladder used to add, so it is the only one. */}
      {agg.bal > 0 || Object.values(game.developments ?? {}).some((d) => d.loanBalance > 0)
        ? <MaturityWall onPick={pickLoan} />
        : <><div className="page-section">Loans due by year</div><div className="dim">None</div></>}

      {/* THE CURE IS YOURS TO CHOOSE (owner playthrough, Nov 2026: cash was taken with no choice), and
          THE STANDING INSTRUCTION: a balloon any desk will renew rolls on its own at maturity, and the
          largest rate rise is the one condition a treasurer attaches. */}
      {agg.bal > 0 && <>
        <div className="page-section">Automatic payments</div>
        <table className="tb tb-text">
          <tbody>
            <tr>
              <td><Gloss term="covenant">Covenant</Gloss> breach or default</td>
              <td className="cap-wrap">
                <div className="btn-row" style={{ justifyContent: "flex-start" }}>
                  <button type="button" className={"btn btn-sm" + (!game.noAutoCure ? " btn-on" : "")} aria-pressed={!game.noAutoCure}
                    onClick={() => useStore.getState().setAutoCure(true)}>Pay it</button>
                  <button type="button" className={"btn btn-sm" + (game.noAutoCure ? " btn-on" : "")} aria-pressed={!!game.noAutoCure}
                    onClick={() => useStore.getState().setAutoCure(false)}>Ask me</button>
                </div>
                <div className="debt-sub">{game.noAutoCure
                  ? "Only a lender's extension fee and paydown are paid. Cash sweep continues. After 2 yr in breach a loan is in default (CMBS excepted), and a missed payment can mean foreclosure."
                  : "Pays the full cure from cash, then the credit line. Pays nothing if that is not enough, or on a building worth less than its debt."}</div>
              </td>
            </tr>
            <tr>
              <td>Loan renewal, max rate increase</td>
              <td className="cap-wrap">
                <select aria-label="Max rate increase for automatic renewal"
                  value={game.debtPolicy?.rollMaxJumpBp === undefined ? "" : String(game.debtPolicy.rollMaxJumpBp)}
                  onChange={(e) => useStore.getState().setDebtPolicy({ rollMaxJumpBp: e.target.value === "" ? undefined : Number(e.target.value) })}>
                  <option value="">No limit</option>
                  {[50, 100, 200].map((o) => <option key={o} value={String(o)}>+{o} bps</option>)}
                </select>
                <div className="debt-sub">Renews at maturity with the cheapest loan that covers the balance. Cash and line pay any shortfall. Over the limit, you renew it: warnings at 12, 6 and 1 mo. Floating rates count by spread.</div>
              </td>
            </tr>
          </tbody>
        </table>
      </>}

      </>}

      {/* THE REVOLVER BELONGS WITH THE REST OF THE DEBT, not under the ledger.
          Books still shows the drawn balance as a liability; draw and repay live
          here with the mortgages and the facility, beside the cash it backs. */}
      {view === "line" && <CreditLine />}

      {view === "totals" && <>
      <div className="cap-cols">
        <Facts head="Debt" rows={[
          ["Mortgages", usd(agg.bal - agg.mezzBal - (fac?.balance ?? 0))],
          agg.mezzBal > 0 && ["Mezzanine", usd(agg.mezzBal)],
          fac && ["Portfolio facility", usd(fac.balance)],
          (agg.consOf > 0 || agg.cons > 0) && ["Construction", `${usd(agg.cons)} of ${usd(agg.consOf)}`],
          ["Line of credit", usd(agg.loc)],
          shared && ["Total", usd(agg.total)],
          others.fund >= 1 && [`${fundName(game)}'s part`, usd(others.fund)],
          others.partner >= 1 && ["Partners' part", usd(others.partner)],
        ]} foot={shared ? ["Your part", usd(agg.total - others.fund - others.partner)] : ["Total", usd(agg.total)]} />
        <Facts head={shared ? "Leverage, all buildings" : "Leverage"} rows={[
          agg.rate > 0 && ["Average rate", `${agg.rate.toFixed(2)}%`],
          agg.val > 0 && [<Gloss term="LTV" />, pc(agg.ltv), agg.ltv > 0.75 ? "warn" : ""],
          [<><Gloss term="DSCR" />, leases in place</>, times(agg.dscr), agg.dscr !== null && under(agg.dscr, 1) ? "neg" : agg.dscr !== null && under(agg.dscr, 1.25) ? "warn" : ""],
          agg.monthDscr !== null && ["DSCR, mortgages, last month", times(agg.monthDscr), uncovered(agg.monthDscr) ? "neg" : ""],
          agg.dy !== null && [<Gloss term="debt yield">Debt yield</Gloss>, pc(agg.dy, 1), agg.dy < 0.08 ? "neg" : ""],
          [<><Gloss term="NOI" />/yr</>, usd(Math.round(agg.noi))],
          ["Debt service/yr", usd(Math.round(agg.ds))],
          agg.consSelf >= 1 && ["Construction interest/yr, from its loan", usd(Math.round(agg.consSelf))],
          ["Cash flow after debt/yr", usd(Math.round(agg.noi - agg.ds)), agg.noi - agg.ds < 0 ? "neg" : ""],
        ]} />
        {agg.bal + agg.loc > 0 && <Facts head="Exposure, mortgages and credit line" rows={[
          ["Floating rate", `${usd(agg.flo)}, ${pc(agg.floShare)}`, agg.floShare > 0.4 ? "warn" : ""],
          [<Gloss term="recourse">Recourse</Gloss>, `${usd(agg.recourse)}, ${pc(agg.recourseShare)}`, agg.recourseShare > 0.5 ? "warn" : ""],
        ]} />}
        {agg.bal > 0 && <Facts head="Mortgages" rows={[
          ["Interest-only", pc(agg.ioShare), agg.ioShare > 0.6 ? "warn" : ""],
          ["Due within 3 yr", `${usd(agg.wall36)}, ${pc(agg.wall36 / agg.bal)}`, agg.wall36 / agg.bal > 0.35 ? "warn" : ""],
          ["Average term left", `${agg.wam.toFixed(1)} yr`, agg.wam > 0 && agg.wam < 3 ? "warn" : ""],
        ]} />}
      </div>
      </>}

      {/* ---- the facility ---------------------------------------------- */}
      {view === "facility" && <>
      {(fac || candidates.length >= FACILITY_MIN_ASSETS) && <div className="cap-note">{!fac && "One loan on several buildings. "}Every building secures the whole loan. A covenant breach sweeps cash from all of them. Release price: {Math.round(RELEASE_PREMIUM * 100)}% of the building's share, or more if it earns more than its share.</div>}
      {fac && !building ? (
        <>
          <div className="cap-cols">
            <Facts rows={[
              !facWell && ["Status", facilityStatus(game, parcels), "cap-wrap" + (fac.maturityM - game.month <= 12 || fac.breachedSince !== undefined || fac.accelM !== undefined || fac.noticedM !== undefined ? " neg" : "")],
              ["Lender", fac.lender],
              ["Balance", `${usd(fac.balance)} of ${usd(fac.drawn)}`],
              ["Rate", `${fac.ratePct.toFixed(2)}% ${fac.floating ? "floating" : "fixed"}`],
              ["Debt service", `${usd(fac.monthlyPmt)}/mo${ioNote(fac)}`],
            ]} />
            <Facts rows={[
              ["Lender's appraisal", usd(Math.round(facM.value))],
              [<Gloss term="DSCR" />, times(facM.dscr), facM.dscr !== null && under(facM.dscr, fac.minDSCR) ? "neg" : ""],
              ["DSCR covenant", poolTest(fac)],
              [<Gloss term="LTV" />, `${facM.ltv !== null ? pc(facM.ltv) : ""}${facM.testsLtv ? `${facM.ltv !== null ? ", " : ""}max ${pc(fac.maxLTV)}` : ", not tested"}`, facM.testsLtv && facM.ltv !== null && under(fac.maxLTV, facM.ltv) ? "neg" : ""],
              (fac.pastDue ?? 0) >= 1 && ["Missed payments", usd(Math.round(fac.pastDue!)), "neg"],
              ["Matures", monthLabel(fac.maturityM)],
              ["Prepayment penalty today", facM.penalty > 0 ? usd(Math.round(facM.penalty)) : "None"],
              [<Gloss term="recourse">Recourse</Gloss>, fac.recourse ? "Yes" : "No", fac.recourse ? "warn" : ""],
            ]} />
          </div>
          <div className="btn-row">
            {(() => {
              // WHAT THE OWNER CAN ACTUALLY PAY WITH. The paydown used to need
              // $1M of cash before it would even offer half of it, and the
              // full repayment ignored the line — so a swept or accelerated pool
              // with an open revolver had no buttons that worked.
              const room = spendable(game, parcels);
              const accel = fac.accelM !== undefined;
              // the lender takes what was missed first, and one that has filed takes nothing less
              const missed = fac.accelM === undefined || fac.accelWhy === "arrears" ? Math.ceil(fac.pastDue ?? 0) : 0;
              const cureNeed = missed > 0 ? missed : fac.breachedSince === undefined || accel ? 0 : Math.ceil(facilityCureNeed(game, parcels));
              const penaltyOn = (x: number) => Math.round(facM.penalty * Math.max(0, x - (fac.pastDue ?? 0)) / Math.max(1, fac.balance - (fac.pastDue ?? 0)));
              const whole = fac.balance + Math.round(facM.penalty);
              const amt = Math.min(fac.balance, Math.max(0, payAmt));
              const short = (need: number) => need > room.total ? `Cash and line ${usd(room.total)}` : undefined;
              return (
                <>
                  {cureNeed > 0 && (
                    <button className="btn btn-buy" disabled={cureNeed + penaltyOn(cureNeed) > room.total} title={short(cureNeed + penaltyOn(cureNeed))}
                      onClick={() => payFac(cureNeed, true)}>
                      {missed > 0 ? "Pay missed payments" : "Cure breach"} {usd(cureNeed + penaltyOn(cureNeed))}
                    </button>
                  )}
                  {!accel && (
                    <>
                      <input className="input" type="number" min={0} step={10000} style={{ width: 120 }} value={payAmt || ""} placeholder="Amount" aria-label="Amount to pay down"
                        onChange={(e) => setPayAmt(Math.max(0, Math.floor(+e.target.value || 0)))} />
                      <button className="btn" disabled={amt <= 0 || amt + penaltyOn(amt) > room.total} title={amt > 0 ? short(amt + penaltyOn(amt)) : "No amount set"}
                        onClick={() => payFac(amt, true)}>
                        Pay down{amt > 0 ? ` ${usd(amt)}${penaltyOn(amt) > 0 ? ` plus ${usd(penaltyOn(amt))} penalty` : ""}` : ""}
                      </button>
                    </>
                  )}
                  <button className="btn" disabled={whole > room.total} title={short(whole)}
                    onClick={() => payFac(fac.balance, true)}>
                    Repay {usd(whole)}
                  </button>
                  <span className="dim">Cash {usd(room.cash)}, line {usd(room.line)}</span>
                </>
              );
            })()}
            <button className={"btn" + (refiFac ? " btn-on" : "")}
              onClick={() => setRefiFac(!refiFac)}>
              Refinance
            </button>
            <button className="btn"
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
                <div className="dim">No offers</div>
              ) : (
                <>
                  <PoolQuotes quotes={facQuotes} picked={rqt?.productId} pick={setRefiProd} />
                  {!facQuotes.some((x) => x.available) && <div className="cap-note neg">Repay from cash and line, or release buildings and refinance each alone.</div>}
                  {rqt && (() => {
                    const draw = Math.floor(rqt.base * refiLev);
                    const fees = feesOn(rqt, draw) + rqt.penalties;
                    // Fees come out of the proceeds at the table (takeFacilityRoll).
                    const out = Math.max(0, draw - fac.balance - fees);
                    const payIn = Math.max(0, fac.balance + fees - draw);
                    // WHAT YOU PAY NOW AGAINST WHAT YOU WOULD PAY, both columns
                    // struck on the same pool NOI and value the new quote underwrites.
                    const noi = rqt.quality.noi;
                    const value = rqt.quality.value;
                    const t = termsOf(rqt, draw), min = t.keepsDSCR;
                    const later = afterIo(rqt, draw);
                    const curDs = fac.monthlyPmt * 12;
                    const cfNow = noi - curDs, cfAfter = noi - t.annualDs;
                    const cell = (k: React.ReactNode, now: string, after: string, bad?: boolean) => (
                      <tr><td>{k}</td><td className="n">{now}</td><td className={"n" + (bad ? " neg" : "")}>{after}</td></tr>
                    );
                    return (
                      <>
                        <table className="tb cap-gap">
                          <thead><tr><th></th><th className="n">Today</th><th className="n">New loan</th></tr></thead>
                          <tbody>
                            {cell("Loan", usd(fac.balance), usd(draw))}
                            {cell("Max loan", "", `${usd(rqt.base)}, set by ${limitWord(rqt.binding)}`)}
                            {cell("Rate", `${fac.ratePct.toFixed(2)}% ${fac.floating ? "floating" : "fixed"}`,
                              `${rqt.ratePct.toFixed(2)}% ${rqt.floating ? "floating" : "fixed"}`, rqt.ratePct > fac.ratePct)}
                            {cell("Matures", monthLabel(fac.maturityM), monthLabel(game.month + rqt.termM))}
                            {cell(<Gloss term="amortization">Amortization</Gloss>, ioWords(fac, game.month), amortOf(rqt))}
                            {cell(<Gloss term="recourse">Recourse</Gloss>, fac.recourse ? "Yes" : "No", rqt.recourse ? "Yes" : "No", rqt.recourse && !fac.recourse)}
                            {cell(<Gloss term="LTV" />, value > 0 ? pc(fac.balance / value) : "", `${pc(t.ltv)}${rqt.testsLtv ? `, max ${pc(rqt.maxLTV)}` : ""}`, rqt.testsLtv && under(rqt.maxLTV, t.ltv))}
                            {cell(<Gloss term="DSCR" />, curDs > 0 ? times(noi / curDs) : "",
                              t.annualDs > 0 ? times(t.dscr) : "", t.annualDs > 0 && under(t.dscr, min))}
                            {later && cell("DSCR after IO", "", times(later.dscr), under(later.dscr, min))}
                            {cell("DSCR covenant", poolTest(fac), poolTest({ ...rqt, minDSCR: min }))}
                            {cell("Prepayment", facM.penalty > 0 ? `${usd(Math.round(facM.penalty))} today` : "None", prepayWords(rqt))}
                            {cell(<Gloss term="debt yield">Debt yield</Gloss>, fac.balance > 0 ? pc(noi / fac.balance, 1) : "", draw > 0 ? pc(noi / draw, 1) : "")}
                            {cell("Debt service/mo", usd(Math.round(fac.monthlyPmt)), usd(t.monthlyPmt), t.monthlyPmt > fac.monthlyPmt)}
                            {later && cell("Debt service/mo after IO", "", usd(later.monthlyPmt))}
                            {cell("Cash flow after debt/yr", usd(Math.round(cfNow)), usd(Math.round(cfAfter)), cfAfter < 0)}
                            {cell("Fees", "", usd(fees - rqt.penalties))}
                            {rqt.penalties > 0 && cell("Prepayment penalty", "", usd(rqt.penalties), true)}
                          </tbody>
                          <tfoot>{cell(payIn > 0 ? "Cash due" : "Cash to you", "", payIn > 0 ? usd(payIn) : usd(out), payIn > 0)}</tfoot>
                        </table>
                        <Slider
                          label="New loan"
                          value={refiLev}
                          min={0.2}
                          max={1}
                          step={0.02}
                          onChange={setRefiLev}
                          format={() => `${usd(draw)}, ${pc(draw / Math.max(1, value))} LTV`}
                          marks={[{ at: 0.5, label: "Half" }, { at: 1, label: "Max" }]}
                          hint={drawHint(rqt, draw)}
                        />
                        <div className="btn-row">
                          <button className="btn btn-buy" disabled={!rqt.available || payIn > purse}
                            onClick={() => { refiFacility?.(rqt.productId, refiLev); setRefiFac(false); }}>
                            Refinance {usd(draw)} at {rqt.ratePct.toFixed(2)}%{payIn > 0 ? `, pay ${usd(payIn)}` : ""}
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
            <table className="tb cap-gap">
              <thead>
                <tr><th>Building</th><th className="n">Market value</th><th className="n">Share of loan</th><th></th></tr>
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
                      <td className="n">{usd(ownedHoldingValue(game, parcels, h))}</td>
                      <td className="n">{usd(allocatedAmount(game, parcels, b))}</td>
                      <td className="n">
                        {/* The button and the engine ask the same question:
                            `releaseFromFacility` funds the release price from
                            cash and then the line, so quoting raw cash here
                            would grey out a release the firm can actually make. */}
                        <button className="btn btn-sm" disabled={lastTwo || fundableNow(game, parcels) < rel}
                          title={lastTwo ? twoWhy : fundableNow(game, parcels) < rel
                            ? `Cash and line ${usd(fundableNow(game, parcels))}` : undefined}
                          onClick={() => releaseFacility(b)}>
                          Release {usd(rel)}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {lastTwo && <div className="cap-note">{twoWhy}</div>}
        </>
      ) : !building ? (
        <>
          {candidates.length < FACILITY_MIN_ASSETS && <div className="dim">One loan on several buildings. Needs {FACILITY_MIN_ASSETS} buildings with income, have {candidates.length}.</div>}
          {candidates.length >= FACILITY_MIN_ASSETS && <div className="btn-row">
            <button className="btn btn-buy"
              onClick={() => { setBuilding(true); setPool(candidates.slice(0, Math.min(8, candidates.length)).map((c) => c.bbl)); }}>
              Choose buildings
            </button>
          </div>}
        </>
      ) : (
        <>
            <table className="tb tb-pick">
              <thead>
                <tr><th></th><th>Building</th><th className="n">Value</th><th className="n">NOI/yr</th><th className="n">Loan today</th></tr>
              </thead>
              <tbody>
                {candidates.map((c) => (
                  <tr key={c.bbl}
                    onClick={() => setPool(pool.includes(c.bbl) ? pool.filter((b) => b !== c.bbl) : [...pool, c.bbl])}>
                    <td><input type="checkbox" readOnly aria-label={c.rec.address} checked={pool.includes(c.bbl)} /></td>
                    <td>
                      {c.rec.address}
                      <div className="debt-sub">{classWord(c.rec.class).replace(/^./, (x) => x.toUpperCase())}</div>
                    </td>
                    <td className="n">{usd(c.value)}</td>
                    <td className="n">{usd(Math.round(ownedContractNoiYr(game, parcels, c.h)))}</td>
                    <td className="n">{c.loan > 0 ? usd(c.loan) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          {qt && (
            <>
              <PoolQuotes quotes={quotes} picked={qt.productId} pick={setProd} most={most} />
              {(() => {
                // THE PAYMENT AND THE COVERAGE, AT THE DRAW ON THE SLIDER, from the
                // same function the close and the monthly covenant test use.
                const draw = Math.floor(qt.base * lev);
                const fees = feesOn(qt, draw), t = termsOf(qt, draw), later = afterIo(qt, draw), min = t.keepsDSCR;
                return (
                  <div className="cap-cols cap-gap">
                    <Facts head="Terms" rows={[
                      ["Buildings", `${pool.length}, worth ${usd(Math.round(qt.quality.value))}`],
                      ["Max loan", `${usd(qt.base)}, set by ${limitWord(qt.binding)}`],
                      [<Gloss term="amortization">Amortization</Gloss>, amortOf(qt)],
                      [<Gloss term="recourse">Recourse</Gloss>, qt.recourse ? "Yes" : "No"],
                      [<Gloss term="LTV" />, `${pc(t.ltv)}${qt.testsLtv ? `, max ${pc(qt.maxLTV)}` : ""}`, qt.testsLtv && under(qt.maxLTV, t.ltv) ? "neg" : ""],
                      [<Gloss term="DSCR" />, times(t.dscr), under(t.dscr, min) ? "neg" : ""],
                      later && ["DSCR after IO", times(later.dscr), under(later.dscr, min) ? "neg" : ""],
                      ["DSCR covenant", poolTest({ ...qt, minDSCR: min })],
                      ["Prepayment", prepayWords(qt)],
                      ["Debt service", `${usd(t.monthlyPmt)}/mo`],
                      later && ["Debt service after IO", `${usd(later.monthlyPmt)}/mo`],
                      ["Cash flow after debt/yr", usd(Math.round(qt.quality.noi - t.annualDs)), qt.quality.noi - t.annualDs < 0 ? "neg" : ""],
                    ]} />
                    {/* WHAT THE CLOSING PUTS IN YOUR ACCOUNT: the draw less the mortgages it repays, their prepayment and the fees. */}
                    <Facts head="Closing" rows={[
                      ["Loan", usd(draw)],
                      qt.payoff > 0 && ["Loans repaid", `−${usd(qt.payoff)}`],
                      qt.penalties > 0 && ["Prepayment penalties", `−${usd(qt.penalties)}`, "neg"],
                      ["Fees", `−${usd(fees)}`],
                    ]} foot={[toYou >= 0 ? "Cash to you" : "Cash due", usd(Math.abs(toYou)), toYou < 0 ? "neg" : ""]} />
                  </div>
                );
              })()}
              <Slider
                label="Loan"
                value={lev}
                min={0.2}
                max={1}
                step={0.02}
                onChange={setLev}
                format={() => `${usd(Math.floor(qt.base * lev))}, ${pc((qt.base * lev) / Math.max(1, qt.quality.value))} LTV`}
                marks={[{ at: 0.5, label: "Half" }, { at: 1, label: "Max" }]}
                hint={drawHint(qt, Math.floor(qt.base * lev))}
              />
              <div className="btn-row">
                <button className="btn btn-buy" disabled={!qt.available || pool.length < FACILITY_MIN_ASSETS || -toYou > purse || !!poolNo}
                  onClick={() => { useStore.getState().openFacility(pool, qt.productId, lev); setBuilding(false); }}>
                  {fac ? "Refinance" : "Borrow"} {usd(Math.floor(qt.base * lev))}{toYou < 0 ? `, pay ${usd(-toYou)}` : ""}
                </button>
                <button className="btn" onClick={() => setBuilding(false)}>Cancel</button>
                {needs(-toYou)}
                {!(-toYou > purse) && poolNo && <span className="neg">{poolNo}</span>}
              </div>
            </>
          )}
          {!qt && <div className="btn-row"><button className="btn" onClick={() => setBuilding(false)}>Cancel</button><span className="dim">Select at least {FACILITY_MIN_ASSETS} buildings</span></div>}
        </>
      )}
      </>}
    </div>
  );
}
