/**
 * THE DEBT PANEL. What opens from the Debt tile: the old Money desk, on the page.
 *
 * At the top, the capital stack: the building's value as one bar, split into
 * what the lenders hold and what is yours, with the lender's LTV limit marked.
 * Open a lever and the bar shows the stack after it, before you commit.
 *
 * Every figure is the engine's own: dscr / ltv / lenderValue on a copy of the
 * holding with one thing changed (a paydown recast with recastPayment, as the
 * engine's own paydown does), refiQuotes for the lenders, mezzQuote for the
 * mezzanine loan. Every button is the store's own action.
 */
import { useClosingCheck } from "@/ui/closingCheck";
import { chargeLabel, chargeWords, fileDueOn, ioWords } from "@/ui/loanCharges";
import { nativeReadsVersion } from "@/iface/runtime";
import { renewals, renewsWords } from "@/ui/renewal";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useStore } from "@/state/store";
import type { Holding, Loan } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import { dscr, ltv, lenderValue, equityCureNeed, covenantNoiYr, paydownDue, payOffDue, rateCapCost, capStrikeFor, refiQuotes, mezzQuote, ltvTested } from "@/iface/gen/debt";
import type { RefiQuote } from "@/shared/types/engine/debt";
import { capRuns, takesCap, coverageKept, nextCovenantTestMonth } from "@/shared/debt";
import { balancePath, recastPayment } from "@/shared/amortize";
import { fundableNow, spendable } from "@/iface/gen/credit";
import { consentFor } from "@/iface/gen/vehicles";
import { annualPayment } from "@/ui/panels/shared";
import { WhyButton } from "@/ui/WhyChain";
import { loanWhy } from "@/ui/whyLinks";
import { usd, cover } from "@/ui/format";
import { facilityMetrics, releaseCost } from "@/iface/gen/facility";
import { closingDscrWords, lentOn, opensUnder, REFI_SEASON_M } from "@/ui/panels/loanBasis";
import { loanTerm, loanWords, overWords } from "@/ui/panels/purchaseTerms";
import { dscrTest, limitWord, prepayWords, yearsWord } from "@/ui/panels/RefiDesk";
import { Gloss } from "@/ui/Glossary";
import { covenantLive, dscrMortgageLabel, dscrNow, dscrNowLabel, lenderTest, testLabel, TEST_CLOSE } from "@/ui/dscrNow";
import { testOutcome, type LeverKey } from "./read";
import { Effect, Lever, Acts, Short, type Fx, type P } from "./Bench";
import { OnStage } from "./Stage";
import { useRows } from "./rows";
import { OwnerPays } from "@/ui/panels/FundSplit";
import { LineChart } from "@/ui/Chart";
import { useNativeReads } from "@/state/nativeReads";
import { Mark } from "@/ui/kit/Mark";

const pc = (x: number) => `${Math.round(x * 100)}%`;
const x2 = (x: number | null) => (x === null ? "None" : cover(x, "x"));
/** a covenant's threshold, printed as set (not a reading) */
const xt = (x: number) => `${x.toFixed(2)}x`;
const signed = (v: number) => `${v < 0 ? "−" : ""}${usd(Math.abs(v))}`;
const floating = (l: Loan) => !!(l.floating ?? l.product === "float");
/** Annualise the next scheduled payment at the current coupon. */
const dsYr = (l: Loan | null | undefined, month: number) => (!l ? 0 : recastPayment({ ...l }, month) * 12);

export type KvRow = [ReactNode, ReactNode, string?];
/** A two-column table: the label, then its figure. A long value may wrap. */
export function Kv({ head, rows }: { head?: ReactNode; rows: KvRow[] }) {
  return (
    <table className="tb">
      {head && <thead><tr><th>{head}</th><th /></tr></thead>}
      <tbody>{rows.map(([k, v, c], i) => <tr key={i}><td>{k}</td><td className={"n " + (c ?? "")} style={typeof v === "string" && v.length > 34 ? { whiteSpace: "normal" } : undefined}>{v}</td></tr>)}</tbody>
    </table>
  );
}

// ---------------------------------------------------------------- the capital stack

interface Stack { value: number; senior: number; mezz: number; limit?: number | null }

/** The building's value as one bar: the lenders' share, then yours. A second bar beneath is the stack after. */
function CapitalStack({ now, then }: { now: Stack; then?: Stack | null }) {
  const top = Math.max(now.value, then?.value ?? 0, now.senior + now.mezz, (then?.senior ?? 0) + (then?.mezz ?? 0), 1);
  const bar = (s: Stack, label: string, ghost?: boolean) => {
    const w = (v: number) => `${Math.max(0, (v / top) * 100).toFixed(2)}%`;
    const eq = s.value - s.senior - s.mezz;
    const under = eq < 0;
    return (
      <div className={"pf-stack-row" + (ghost ? " pf-stack-then" : "")}>
        <span className="pf-stack-k">{label}</span>
        <div className="pf-stack-bar">
          {s.senior > 0 && <i className="pf-stack-senior" style={{ width: w(s.senior) }}><span>{usd(s.senior)}</span></i>}
          {s.mezz > 0 && <i className="pf-stack-mezz" style={{ width: w(s.mezz) }} />}
          {eq > 0 && <i className="pf-stack-eq" style={{ width: w(eq) }}><span>{usd(eq)}</span></i>}
          {under && <i className="pf-stack-under" style={{ width: w(-eq) }}><span>Negative equity {usd(-eq)}</span></i>}
          {s.limit != null && s.limit > 0 && <b className="pf-stack-limit" style={{ left: w(s.value * s.limit) }} />}
        </div>
        <span className="pf-stack-v">{s.value > 0 ? `${pc((s.senior + s.mezz) / s.value)} LTV` : ""}</span>
      </div>
    );
  };
  return (
    <div className="pf-stack">
      {bar(now, then ? "Today" : "Value")}
      {then && bar(then, "After", true)}
      <div className="pf-stack-key">
        <span><i className="pf-stack-senior" />Loan</span>
        {(now.mezz > 0 || (then?.mezz ?? 0) > 0) && <span><i className="pf-stack-mezz" />Mezzanine {usd(now.mezz || (then?.mezz ?? 0))}</span>}
        <span><i className="pf-stack-eq" />Equity</span>
        {now.limit != null && <span><b className="pf-stack-limit-key" />LTV limit {pc(now.limit)}</span>}
      </div>
      {then && Math.abs(then.value - now.value) > now.value * 0.01 && (
        <div className="pf-dim pf-tipline">Lender's appraisal, today {usd(then.value)}, last {usd(now.value)}.</div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- a money slider

function AmountSlider({ v, max, set, label, marks }: { v: number; max: number; set: (n: number) => void; label: string; marks?: { at: number; k: string; go?: () => void }[] }) {
  const step = Math.max(1000, Math.round(max / 200 / 1000) * 1000);
  return (
    <div className="pf-amt">
      <div className="pf-range-wrap">
        <input type="range" className="pf-range" min={0} max={max} step={step} value={Math.min(v, max)} aria-label={label}
          onChange={(e) => set(Number(e.target.value))} />
      </div>
      {marks && marks.length > 0 && (
        <div className="pf-amt-marks">
          {marks.map((m) => (
            <button key={m.k} type="button" className={"pf-amt-mark" + (Math.abs(v - m.at) < step ? " on" : "")} onClick={m.go ?? (() => set(m.at))}>{m.k}</button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the levers

/** engine-rs playerloans.rs */
const TRAP_OPENS_OVER = 0.05;
/**
 * THE CASH TRAP, READ BEFORE IT SPRINGS (owner, 2026-12-07: keep the sweep,
 * make it visible). The engine's own test (debt.ts tickLoan): trailing-twelve
 * NOI over a year of debt service against minDSCR, at each quarter end; on a
 * breach the surplus after the payment goes to principal until two quarter-end
 * tests pass in a row. This line says how much income can fall before that,
 * when the next test is, and while swept, what it is taking.
 */
export function covenantRead(f: P["f"], game: P["game"], parcels: P["parcels"]): { text: string; bad: boolean; close: boolean } | null {
  const { rec, h } = f;
  const l = h.loan;
  if (!l || !(l.minDSCR > 0) || !(l.monthlyPmt > 0)) return null;
  const noi = covenantNoiYr(game, rec, h);
  const need = l.minDSCR * l.monthlyPmt * 12;
  const next = nextCovenantTestMonth(game.month, l);
  const trap = l.trap === true;
  const when = monthLabel(next);
  // a bond loan's sweep ends a little over its test (playerloans.rs sweep_ends_at)
  const ends = need + (trap ? TRAP_OPENS_OVER * l.monthlyPmt * 12 : 0);
  if (l.sweep) {
    const last = h.noi12?.length ? h.noi12[h.noi12.length - 1] : noi / 12;
    const take = Math.max(0, Math.min(l.balance, last - l.monthlyPmt));
    const passed = l.cleanQs ?? 0;
    return {
      text: `Cash sweep: ${usd(Math.round(take))} last month to principal. Ends after 2 straight passed quarter-end tests, ${passed} of 2 so far, next ${when}.`
        + `${noi < ends ? ` NOI must rise ${usd(Math.round(ends - noi))}/yr${trap ? ` to reach ${(l.minDSCR + TRAP_OPENS_OVER).toFixed(2)}x` : ""}.` : ""} A large enough paydown ends it now.`,
      bad: true, close: true,
    };
  }
  if (noi < need && !covenantLive(l, game.month)) return { text: `DSCR below minimum. First test ${when}.`, bad: false, close: true };
  if (noi < need) {
    return { text: `DSCR below minimum. ${testOutcome(game, parcels, f)} NOI is ${usd(Math.round(need - noi))}/yr short today.`, bad: true, close: true };
  }
  const room = noi > 0 ? 1 - need / noi : 0;
  return {
    text: `Next test ${when}. NOI is ${usd(Math.round(noi - need))}/yr above the minimum. A breach sweeps cash to principal until 2 straight quarter-end tests pass.${trap ? " No default." : ""}`,
    bad: false, close: room < TEST_CLOSE,
  };
}

/** The terms the stage does not draw. */
function LoanLever({ f, game }: P) {
  useNativeReads();
  const { h } = f;
  const l = h.loan!;
  const m = h.mezz && h.mezz.balance > 0 ? h.mezz : null;
  return <Kv rows={[
    ...(l.holder ? [["Lender", l.holder] as KvRow] : []),
    ...((l.leaseUpRoom ?? 0) > 0 && !h.fundOwned ? [["Undrawn for TI, LC, shortfalls", usd(l.leaseUpRoom!)] as KvRow] : []),
    ...(m ? [
      ["Mezzanine", `${usd(m.balance)}, ${m.ratePct.toFixed(2)}%`],
      ["Mezzanine lender", m.holder ?? "Cordage"],
      ["Mezzanine matures", monthLabel(m.maturityM)],
      ["Total debt service", `${usd(dsYr(l, game.month) + m.monthlyPmt * 12)}/yr`],
    ] as KvRow[] : []),
    ["LTV test", ltvTested(l) ? `Max ${pc(l.maxLTV)}` : "At closing only"],
    ["DSCR test", l.minDSCR > 0 ? (l.testM ? "Each December" : "Each quarter end") : "None"],
    ...(l.cap ? [["SOFR cap", `${l.cap.strike.toFixed(2)}% to ${monthLabel(l.cap.expiresM)}`] as KvRow] : []),
  ]} />;
}

/** The mortgage is past its date, with no extension, and in default for it: paying part of it cures nothing. */
const pastDate = (game: P["game"], bbl: string): boolean => { const w = game.workouts?.[bbl]; return !!w && !w.junior && w.cause === "balloon" && w.stage !== "forbearance"; };

/** Pay down or pay off: one slider, the cure and the payoff as marks on it. */
function PaydownLever({ f, game, parcels, setThen }: P & { setThen: (s: Stack | null) => void }) {
  useNativeReads();
  const { rec, h, bbl } = f;
  const l = h.loan!;
  const bal = Math.round(l.balance);
  const cure = Math.min(bal, Math.max(0, Math.round(equityCureNeed(rec, game, h, parcels))));
  // (the cure until you pick an amount: the engine may not have answered at the first draw)
  const [picked, setAmt] = useState<number | null>(null);
  // ONE PRESS, ONE PAYMENT: once it is pressed the amount goes back to nothing, so a second click pays nothing
  const pay = async () => { setAmt(0); if (!await useStore.getState().paydownLoan(bbl, amt)) setAmt(amt); };
  const amt = picked ?? (cure > 0 ? cure : Math.round(bal * 0.1));
  const full = amt >= bal;
  // the whole balance is due: a part payment can pass the loan tests and leaves the default open
  const matured = pastDate(game, bbl);
  const { penalty: pen, file, due: cost } = paydownDue(game, bbl, amt);
  const room = fundableNow(game, parcels, { bbl: f.bbl });
  const pledged = !!game.facility?.bbls?.includes(bbl);
  const jv = consentFor(game, h, "debt");
  // the loan after: the engine's own recast on a copy
  const l2: Loan = { ...l, balance: Math.max(0, l.balance - amt) };
  if (!full) recastPayment(l2, game.month);
  const h2: Holding = full ? { ...h, loan: null } : { ...h, loan: l2 };
  const v = lenderValue(game, rec, h, parcels);
  // last month's NOI, and the twelve months the cure is sized on, over the payment before and after
  const now0 = dscrNow(rec, game, h), now1 = full ? null : dscrNow(rec, game, h2);
  const d0 = l.minDSCR > 0 ? dscr(rec, game, h) : null, d1 = full ? null : dscr(rec, game, h2);
  const t0 = ltv(rec, game, h, parcels), t1 = full ? 0 : ltv(rec, game, h2, parcels);
  const ds0 = dsYr(l, game.month), ds1 = full ? 0 : dsYr(l2, game.month);
  const noi = f.memo?.noi ?? 0;
  // (all of the loan paid off takes the mezzanine loan with it)
  const mz = full ? 0 : h.mezz?.balance ?? 0, mzPmt = (h.mezz?.monthlyPmt ?? 0) * 12;
  const then: Stack = { value: v, senior: full ? 0 : l2.balance, mezz: mz, limit: full ? null : ltvTested(l) ? l.maxLTV : null };
  // the stack follows the slider
  useEffect(() => { setThen(then); return () => setThen(null); }, [amt, l.balance]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows: Fx[] = [
    { k: "Loan", a: usd(l.balance), b: full ? "$0" : usd(l2.balance), tone: "good" },
    ...(t0 !== null ? [{ k: "LTV", a: pc(t0), b: t1 !== null ? pc(t1) : "None", tone: "good" as const }] : []),
    ...(now0 !== null ? [{ k: dscrNowLabel(h), a: x2(now0), b: full ? "None" : x2(now1), tone: "good" as const }] : []),
    ...(d0 !== null ? [{ k: testLabel(h), a: x2(d0), b: full ? "None" : x2(d1), tone: "good" as const }] : []),
    { k: "Debt service", a: `${usd(ds0)}/yr`, b: `${usd(ds1)}/yr`, tone: "good" },
    ...(noi ? [{ k: "Cash flow", a: `${signed(noi - ds0 - mzPmt)}/yr`, b: `${signed(noi - ds1 - (full ? 0 : mzPmt))}/yr`, tone: "good" as const }] : []),
  ];
  const blocked = pledged ? "Pledged to the portfolio facility. Release it first." : jv;
  return (
    <>
      <div className="pf-ask-top"><span>Paydown</span>
        <input className="input" type="number" min={0} max={bal} step={1000} style={{ width: 120 }} value={amt || ""} placeholder="Amount" aria-label="Amount to pay down"
          onChange={(e) => setAmt(Math.max(0, Math.min(bal, Math.floor(+e.target.value || 0))))} /></div>
      <AmountSlider v={amt} max={bal} set={(n) => setAmt(Math.max(0, Math.min(bal, Math.round(n))))} label="Paydown"
        marks={[
          ...(cure > 0 && cure < bal ? [{ at: cure, k: `${matured ? "Pass tests" : "Cure"} ${usd(cure)}` }] : []),
          { at: Math.round(bal * 0.25), k: "25%" },
          { at: Math.round(bal * 0.5), k: "50%" },
          { at: bal, k: "Pay off" },
        ]} />
      <Effect rows={rows} note={<>
        {pen > 0 ? `${chargeLabel(pen, file)} ${usd(pen)}. ` : ""}
        {cure > 0 && amt >= cure && !full ? matured ? "Passes the loan tests. " : "Cures the breach. " : ""}
        {cure > 0 && amt < cure ? `${usd(cure - amt)} short of ${matured ? "passing the loan tests" : "a cure"}. ` : ""}
        {matured && !full ? "The rest stays past due and the loan stays in default. " : ""}
      </>} />
      {blocked && <div className="pf-lever-text pf-bad">{blocked}</div>}
      <OwnerPays game={game} parcels={parcels} bbl={bbl} due={cost} what="building" />
      {!blocked && <Short need={cost} have={room} />}
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={amt <= 0 || !!blocked || cost > room}
          onClick={() => (full ? useStore.getState().payOffLoan(bbl) : void pay())}>
          {full ? `Pay off, ${usd(cost)}` : `Pay down, ${usd(cost)}`}
        </button>
      </Acts>
    </>
  );
}

/** Refinance, or borrow against a building owned free and clear: the lenders, the amount, the stack after. */
function RefiLever({ f, game, parcels, setThen }: P & { setThen: (s: Stack | null) => void }) {
  useNativeReads();
  const room = fundableNow(game, parcels, { bbl: f.bbl });
  const { h, bbl } = f;
  const { quotes, value, payoff } = useMemo(() => refiQuotes(game, parcels, bbl), [nativeReadsVersion(), game, parcels, bbl]);
  const [all, setAll] = useState(false);
  const [more, setMore] = useState(false);
  const live = quotes.filter((q) => q.available && q.maxProceeds > 0).sort((a, b) => a.allInPct - b.allInPct);
  const breakCost = (h.loan ? payOffDue(h.loan, game.month, game.econ).penalty : 0) + (h.mezz && h.mezz.balance > 0 ? payOffDue(h.mezz, game.month, game.econ).penalty : 0);
  const feesOn = (x: RefiQuote, amt: number) => Math.round(amt * 0.01) + Math.round(amt * x.points) + breakCost + Math.round(amt * x.capShare);
  // UNTIL YOU PICK, THE CHEAPEST YOUR CASH CAN CLOSE WITH, as on a purchase (afford.ts pickBuyProduct). It opened on the lowest rate, a loan
  // $2.8M short of the old one with its button off, and the lender that could do it was behind "Show 7 more"
  const [picked, setPick] = useState<string | null>(null);
  // ONE PRESS, ONE LOAN: the button stays off from the press until a lender is picked again. It came back live on the
  // cheapest lender, and the second click of a double click closed that loan too
  const [press, setPress] = useState<"no" | "closing" | "done">("no");
  const sign = async (id: string) => { setPress("closing"); setPress(await useStore.getState().refi(bbl, id, lev) ? "done" : "no"); };
  const pick = picked ?? (live.find((x) => payoff + feesOn(x, x.maxProceeds) - x.maxProceeds <= room) ?? live[0])?.id ?? null;
  // the three cheapest, and the one picked; the rest on demand
  const head = more ? live : live.filter((x, i) => i < 3 || x.id === pick);
  const shown = [...head].sort((a, b) => a.allInPct - b.allInPct);
  const list = all ? [...shown, ...quotes.filter((q) => !(q.available && q.maxProceeds > 0))] : shown;
  const [lev, setLev] = useState(1);
  const most: RefiQuote | undefined = live.find((x) => x.id === pick) ?? live[0];
  const check = useClosingCheck(game, parcels, "refinance", most ? [bbl, most.id, lev] : null);
  // (the rate at this amount: the other lenders beat it by more on a smaller loan)
  const q = most && { ...most, ratePct: check.ratePct ?? most.ratePct, allInPct: check.allInPct ?? most.allInPct, over: check.over ?? most.over };
  const proceeds = q ? Math.round(q.maxProceeds * lev) : 0;
  // what this loan is sized on: a building bought in the last six months is worth no more than it cost
  const basis = q ? lentOn(game, h, q, value) : value;
  const capPrem = q ? Math.round(proceeds * q.capShare) : 0;
  const fee = q ? feesOn(q, proceeds) : 0;
  const toYou = proceeds - payoff - fee;
  const amortises = !!q && q.amortYears > 0 && q.ioM < q.termM;
  const dsIo = q ? (proceeds * q.ratePct) / 100 : 0;
  const ds1 = q ? (amortises ? annualPayment(proceeds, q.ratePct, q.amortYears) : dsIo) : 0;
  const ds0 = dsYr(h.loan, game.month) + (h.mezz ? h.mezz.monthlyPmt * 12 : 0);
  const noi = q?.noiUw ?? 0;
  useEffect(() => { setThen(q ? { value: basis, senior: proceeds, mezz: 0, limit: q.ltvMaintenance ? q.maxLTV : null } : null); return () => setThen(null); }, [q?.id, proceeds, basis]); // eslint-disable-line react-hooks/exhaustive-deps
  const jv = consentFor(game, h, "debt");
  if (!live.length && !all) {
    return (
      <>
        <div className="pf-lever-text pf-dim">No lender will quote. Lender's appraisal, today {usd(value)}{payoff > 0 ? `, payoff ${usd(payoff)}` : ""}.</div>
        {quotes.length > 0 && <Acts><button type="button" className="btn btn-sm" onClick={() => setAll(true)}>Show declined</button></Acts>}
      </>
    );
  }
  const d1 = ds1 > 0 && noi > 0 ? noi / ds1 : null;
  const rows: Fx[] = q ? [
    { k: "Loan", a: usd(payoff), b: usd(proceeds) },
    { k: "LTV", a: f.debt.ltv !== null ? pc(f.debt.ltv) : "0%", b: pc(proceeds / Math.max(1, basis)), tone: proceeds / Math.max(1, basis) > 0.75 ? "bad" : undefined },
    // today's is last month's as everywhere else; the new loan's is the lender's quote, on the leases in place
    ...(dscrNow(f.rec, game, h) !== null ? [{ k: dscrMortgageLabel(h), a: x2(dscrNow(f.rec, game, h)), b: "" }] : []),
    { k: "DSCR, new loan, leases in place", a: "", b: x2(d1), tone: d1 !== null && d1 < coverageKept(q, d1) ? "bad" : undefined },
    { k: "Debt service", a: `${usd(ds0)}/yr`, b: `${usd(ds1)}/yr` },
    ...(amortises && q.ioM > 0 ? [{ k: `Debt service, ${yearsWord(q.ioM)} IO`, a: "", b: `${usd(dsIo)}/yr` }] : []),
    { k: "Cash flow", a: `${signed(noi - ds0)}/yr`, b: `${signed(noi - ds1)}/yr`, tone: noi - ds1 < 0 ? "bad" : noi - ds1 > noi - ds0 ? "good" : undefined },
  ] : [];
  return (
    <>
      <table className="tb tb-pick" role="radiogroup" aria-label="Lender">
        <thead><tr><th>Lender</th><th>Terms</th><th className="n">Rate</th><th className="n"><Gloss term="all-in rate">All-in</Gloss></th><th className="n">Max <Gloss term="LTV" /></th></tr></thead>
        <tbody>
          {list.map((x) => {
            const ok = x.available && x.maxProceeds > 0, on = ok && x.id === q?.id;
            const choose = () => { if (ok) { setPick(x.id); setLev(1); setPress((s) => (s === "done" ? "no" : s)); } };
            return (
              <tr key={x.id} className={on ? "on" : ""} aria-disabled={!ok} onClick={choose}>
                <td><label><input type="radio" name={`refi-${bbl}`} checked={on} disabled={!ok} onChange={choose} /><Mark kind="lender" name={x.lender} />{x.lender}</label></td>
                <td>{loanTerm(x)}</td>
                {ok ? <><td className="n">{x.ratePct.toFixed(2)}%</td><td className="n">{x.allInPct.toFixed(2)}%</td><td className="n">{pc(x.maxProceeds / Math.max(1, lentOn(game, h, x, value)))}</td></>
                  : <td className="cap-wrap" colSpan={3}>{x.why ?? "Not quoting"}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="pf-link-row">
        {live.length > head.length && <button type="button" className="pf-link" onClick={() => setMore(true)}>Show {live.length - head.length} more</button>}
        {quotes.length > live.length && <button type="button" className="pf-link" onClick={() => setAll(!all)}>{all ? "Hide declined" : `Show ${quotes.length - live.length} declined`}</button>}
      </div>
      {q && (
        <>
          <div className="pf-ask-top"><span>Loan</span><b>{usd(proceeds)}</b></div>
          <AmountSlider v={proceeds} max={q.maxProceeds} label="Loan amount" set={(n) => setLev(Math.max(0, Math.min(1, Math.round((n / Math.max(1, q.maxProceeds)) * 50) / 50)))}
            marks={[...(h.loan && payoff > 0 && payoff <= q.maxProceeds ? [{ at: Math.round(payoff), k: `Same balance, ${usd(payoff)}`, go: () => setLev(payoff / q.maxProceeds) }] : []), { at: Math.round(q.maxProceeds * 0.5), k: "50%" }, { at: Math.round(q.maxProceeds * 0.8), k: "80%" }, { at: q.maxProceeds, k: "Max" }]} />
          <Effect rows={rows} note={`Fees ${usd(fee)}${breakCost > 0 ? `, incl. ${usd(breakCost)} ${chargeWords(breakCost, fileDueOn(h))} on the old loan` : ""}.`} />
          <Kv rows={[
            ["Lender", <>{q.lender} <WhyButton id={loanWhy(game, q.lender)} /></>],
            ["Terms", `${loanWords(q)}${q.sheetPct !== undefined && q.sheetPct > q.ratePct + 0.005 ? `. Rate matched from ${q.sheetPct.toFixed(2)}%` : ""}`],
            [<Gloss term="all-in rate">All-in rate</Gloss>, `${q.allInPct.toFixed(2)}%${overWords(q.over)}`],
            ...(basis < value ? [["Sized on", `${usd(basis)} cost, bought within ${REFI_SEASON_M} mo`] as KvRow] : []),
            ["Limited by", `${limitWord(q.binding)}${q.bindingWhy ? `. ${q.bindingWhy}` : ""}`],
            ["Underwritten NOI", `${usd(q.noiUw)}/yr`],
            [<Gloss term="debt yield">Debt yield</Gloss>, `${((noi / Math.max(1, proceeds)) * 100).toFixed(1)}%`],
            ["Matures", monthLabel(game.month + q.termM)],
            ["DSCR at closing", closingDscrWords(game, q, h)],
            ["DSCR covenant", dscrTest(q, d1)],
            ["LTV covenant", q.ltvMaintenance ? `max ${pc(q.maxLTV)}, a breach sweeps cash` : "None"],
            ["Points", `${(q.points * 100).toFixed(2)}%, ${usd(Math.round(proceeds * q.points))}`],
            ...(capPrem > 0 ? [["Rate cap", usd(capPrem)] as KvRow] : []),
            ["Prepayment", prepayWords(q)],
            [<Gloss term="recourse">Recourse</Gloss>, q.recourse ? "Full, firm owes any shortfall" : "None", q.recourse ? "pf-bad" : ""],
            ...(q.kicker ? [["Lender profit share", pc(q.kicker)] as KvRow] : []),
          ]} />
          {press === "done" ? <div className="pf-lever-text">Loan closed. Choose a lender to refinance again.</div>
            : jv ? <div className="pf-lever-text pf-bad">{jv}</div> : proceeds < 100_000 ? <div className="pf-lever-text pf-bad">Minimum loan $100K.</div> : -toYou > room ? <Short need={-toYou} have={room} /> : check.err && <div className="pf-lever-text pf-bad">{check.err}</div>}
          {press === "no" && opensUnder(game, q, noi, ds1, dsIo) && <div className="pf-lever-text pf-bad">{opensUnder(game, q, noi, ds1, dsIo)}</div>}
          <Acts>
            <button type="button" className="btn btn-sm btn-buy" disabled={press !== "no" || proceeds < 100_000 || !q.available || !!jv || -toYou > room || !!check.err}
              onClick={() => void sign(q.id)}>
              {h.loan ? "Refinance" : "Borrow"}, {toYou >= 0 ? `net ${usd(toYou)}` : `you owe ${usd(-toYou)}`}
            </button>
          </Acts>
        </>
      )}
    </>
  );
}

/** A rate cap on floating paper. */
function CapLever({ f, game }: P) {
  useNativeReads();
  const l = f.h.loan!;
  const strike = capStrikeFor(game, l), cost = rateCapCost(game, l);
  const base = game.econ.shortIndex ?? game.econ.indexRate;
  return (
    <>
      <Kv rows={[
        [<Gloss term="SOFR" />, `${base.toFixed(2)}%`],
        ["Strike", `${strike.toFixed(2)}%`],
        ["Max loan rate", `${(l.ratePct - base + strike).toFixed(2)}%`],
        ["Term", capRuns(l, game.month)],
      ]} />
      <Acts><button type="button" className="btn btn-sm btn-buy" onClick={() => useStore.getState().rateCap(f.bbl)}>Buy cap, {usd(cost)}</button></Acts>
    </>
  );
}

/** The mezzanine loan paid off by itself: the first loan stays. */
function MezzPayoff({ f, game, parcels }: P) {
  useNativeReads();
  const { h, bbl } = f;
  const m = h.mezz!, l = h.loan;
  const { balance, penalty, due } = payOffDue(m, game.month, game.econ);
  const room = fundableNow(game, parcels, { bbl });
  const jv = consentFor(game, h, "debt");
  const v = lenderValue(game, f.rec, h, parcels), senior = l?.balance ?? 0;
  const ds = l ? dsYr(l, game.month) : 0;
  return (
    <>
      <Effect rows={[
        { k: "Total debt", a: usd(senior + balance), b: usd(senior), tone: "good" },
        ...(v > 0 ? [{ k: "Combined LTV", a: pc((senior + balance) / v), b: pc(senior / v), tone: "good" as const }] : []),
        { k: "Debt service", a: `${usd(ds + m.monthlyPmt * 12)}/yr`, b: `${usd(ds)}/yr`, tone: "good" },
      ]} note={penalty > 0 ? `${chargeLabel(penalty, m.fileDue ?? 0)} ${usd(penalty)}.` : ""} />
      {jv && <div className="pf-lever-text pf-bad">{jv}</div>}
      <OwnerPays game={game} parcels={parcels} bbl={bbl} due={due} what="building" />
      {!jv && <Short need={due} have={room} />}
      <Acts><button type="button" className="btn btn-sm btn-buy" disabled={!!jv || due > room} onClick={() => useStore.getState().payOffMezz(bbl)}>Pay off mezzanine, {usd(due)}</button></Acts>
    </>
  );
}

/** A mezzanine loan behind the bank's, and any private lender's offer. */
function SecondLever({ f, game, parcels }: P) {
  useNativeReads();
  const { bbl, h } = f;
  const mq = useMemo(() => mezzQuote(game, parcels, bbl), [nativeReadsVersion(), game, parcels, bbl]);
  const privs = (game.privateBorrowQuotes ?? []).filter((q) => q.bbl === bbl);
  const check = useClosingCheck(game, parcels, "placeMezz", mq.available ? [bbl] : null);
  const jv = consentFor(game, h, "debt") ?? check.err;
  // interest only to the end (shared/debt.ts, the mezz sheet): what it costs a year, said before it is borrowed
  const mezzYr = (mq.principal * mq.ratePct) / 100, noi = f.memo?.noi ?? 0;
  const payoff = (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0);
  return (
    <>
      {mq.available ? (
        <>
          <Effect rows={[
            { k: "Total debt", a: usd(payoff), b: usd(payoff + mq.principal) },
            { k: "Combined LTV", a: f.debt.ltv !== null ? pc(f.debt.ltv) : "0%", b: pc(mq.ltvCombined), tone: "bad" },
            { k: "Debt service", a: `${usd(f.debt.dsYr)}/yr`, b: `${usd(f.debt.dsYr + mezzYr)}/yr` },
            { k: "Cash flow", a: `${signed(noi - f.debt.dsYr)}/yr`, b: `${signed(noi - f.debt.dsYr - mezzYr)}/yr`, tone: noi - f.debt.dsYr - mezzYr < 0 ? "bad" : undefined },
          ]} note={`Cordage, subordinate to the mortgage: ${mq.ratePct.toFixed(2)}%, ${yearsWord(mq.termM)}, ${(mq.points * 100).toFixed(1)}% fee.`} />
          {jv && <div className="pf-lever-text pf-bad">{jv}</div>}
          <Acts><button type="button" className="btn btn-sm btn-buy" disabled={!!jv} onClick={() => useStore.getState().placeMezz(bbl)}>Borrow {usd(mq.principal)}</button></Acts>
        </>
      ) : h.mezz && h.mezz.balance > 0 ? <MezzPayoff f={f} game={game} parcels={parcels} /> : <div className="pf-lever-text pf-dim">{mq.why ?? "No mezzanine quote."}</div>}
      {privs.map((pq) => <PrivateLoan key={pq.id} pq={pq} game={game} parcels={parcels} payoff={payoff} />)}
    </>
  );
}

function PrivateLoan({ pq, game, parcels, payoff }: { pq: NonNullable<P["game"]["privateBorrowQuotes"]>[number]; payoff: number } & Pick<P, "game" | "parcels">) {
  useNativeReads();
  const no = useClosingCheck(game, parcels, "acceptPrivateBorrowQuote", [pq.id]).err;
  const net = pq.principal - payoff - Math.round(pq.principal * pq.points);
  return (
          <div className="pf-confirm">
            <Kv head={`${pq.lenderName}, bridge loan`} rows={[
              ["Rate", `${pq.ratePct.toFixed(2)}%`],
              ["Term", yearsWord(pq.termM)],
              ["Fee", usd(Math.round(pq.principal * pq.points))],
              [net < 0 ? "You owe" : "Net after payoff", usd(Math.abs(net)), net < 0 ? "pf-bad" : ""],
              ["Open", "While the loan is due"],
            ]} />
            <div className="pf-lever-text pf-dim">{pq.why}</div>
            {no && <div className="pf-lever-text pf-bad">{no}</div>}
            <Acts>
              <button type="button" className="btn btn-sm btn-buy" disabled={!!no} onClick={() => useStore.getState().acceptPrivateBorrowQuote(pq.id)}>Borrow {usd(pq.principal)}</button>
              <button type="button" className="btn btn-sm" onClick={() => useStore.getState().declinePrivateBorrowQuote(pq.id)}>Decline</button>
            </Acts>
          </div>
  );
}

/** A building inside the portfolio facility: its share of that one loan, and what taking it out costs. */
function FacilityLever({ f, game, parcels }: P) {
  useNativeReads();
  const [sure, setSure] = useState(false);
  const fac = game.facility;
  if (!fac) return null;
  const cost = releaseCost(game, parcels, f.bbl), room = fundableNow(game, parcels, { bbl: f.bbl });
  const m = facilityMetrics(game, parcels);
  // the engine keeps two buildings behind the loan until it is repaid (debt.rs release_from_facility)
  const last = fac.bbls.length <= 2, owed = Math.ceil(fac.balance), whole = owed + Math.round(m.penalty), purse = spendable(game, parcels).total;
  const both = fac.bbls.length === 2 ? "free both" : "free this one";
  return (
    <>
      <Kv rows={[
        ...(m.dscr !== null ? [["Facility DSCR", `${x2(m.dscr)}${fac.minDSCR > 0 ? `, min ${xt(fac.minDSCR)}` : ""}`] as KvRow] : []),
        ...(last ? [] : [["Release price", usd(cost)] as KvRow]),
      ]} />
      <Short need={last ? whole : cost} have={last ? purse : room} />
      {!last ? <Acts><button type="button" className="btn btn-sm btn-buy" disabled={cost > room} onClick={() => useStore.getState().releaseFacility(f.bbl)}>Release, {usd(cost)}</button></Acts>
        : !sure ? <Acts><button type="button" className="btn btn-sm btn-buy" disabled={whole > purse} onClick={() => setSure(true)}>Repay the whole loan, {usd(whole)}, and {both}</button></Acts>
        : <div className="pf-confirm">
            <div className="pf-lever-text">{usd(whole)} from cash, then the line. Cash {usd(Math.max(0, game.cash))}.</div>
            <Acts>
              <button type="button" className="btn btn-sm btn-buy" disabled={whole > purse} onClick={() => useStore.getState().repayFacility(owed, true)}>Repay {usd(whole)}</button>
              <button type="button" className="btn btn-sm" onClick={() => setSure(false)}>Cancel</button>
            </Acts>
          </div>}
    </>
  );
}

// ---------------------------------------------------------------- the panel

/**
 * THE LOAN, ON THE STAGE. The balance month by month to the day it is due, by the
 * engine's own rule (recastPayment, then interest at today's rate and the
 * rest to principal, as tickLoan does), against what the lender thinks the
 * building is worth and the loan-to-value limit; and the cover covenant read
 * quarter by quarter off the building's own track record (Holding.hist NOI)
 * on today's payment, against the line it is tested at.
 */
function DebtStage({ f, game, parcels, value, then, lever, go }: P & { value: number; then: Stack | null; lever: LeverKey | null; go: (k: LeverKey) => void }) {
  useNativeReads();
  const { h } = f;
  const l = h.loan, job = game.developments[f.bbl];
  const path = useMemo(() => l ? balancePath(l, game.month) : [], [nativeReadsVersion(), l, game.month]);
  const ds = dsYr(l, game.month), renew = renewals(game, parcels).get(f.bbl);
  const cov = covenantRead(f, game, parcels), test = lenderTest(f.rec, game, h);
  const d = f.debt;
  // A FIGURE WITH A LEVER IS A DOOR (UI_IMPROVEMENTS_PLAN §6): a click opens
  // the lever that moves it on the right; hover only lights it.
  const fig = (k: string, v: string, sub?: string, bad?: boolean, door?: { to: LeverKey; verb: string }) => door ? (
    <button key={k} type="button" className={"pf-stage-fig pf-stage-door" + (bad ? " bad" : "") + (lever === door.to ? " on" : "")}
      onClick={(e) => { e.stopPropagation(); go(door.to); }}>
      <span>{k}</span><b>{v}</b>{sub && <em>{sub}</em>}<i className="pf-door-verb">{door.verb}</i>
    </button>
  ) : (
    <div key={k} className={"pf-stage-fig" + (bad ? " bad" : "")}><span>{k}</span><b>{v}</b>{sub && <em>{sub}</em>}</div>
  );
  const limitAmt = l && ltvTested(l) ? l.maxLTV * value : null, row = useRows(f.bbl);
  const touch = (v: number) => Math.abs(value - v) < 0.11 * Math.max(value, l?.balance ?? 0);
  const bands = [
    // two lines closer than their labels are tall print over each other: the value's label then says both
    { at: value, color: "var(--text-2)", label: `Lender's appraisal ${usd(value)}${limitAmt !== null && touch(limitAmt) ? `, LTV limit ${pc(l!.maxLTV)}` : ""}` },
    ...(limitAmt !== null ? [{ at: limitAmt, label: touch(limitAmt) ? "" : `LTV limit ${pc(l!.maxLTV)}` }] : []),
    ...(then && (lever === "paydown" || lever === "refi") && Math.abs(then.senior - (l?.balance ?? 0)) > 1 ? [{ at: then.senior, color: "var(--accent-bright)", label: `After ${usd(then.senior)}` }] : []),
  ];
  // (a balance that hardly moves draws a level line: shut until it is asked for)
  const flat = !!l && path.length > 1 && path[path.length - 1] > l.balance * 0.9;
  const chart = () => (
    <LineChart height={170} zeroBase series={[{ label: "Balance", color: "var(--text-3)", pts: path }]} bands={bands}
      yFmt={(v) => usd(v)} xLabels={[monthLabel(game.month), monthLabel(l!.maturityM)]} xAt={(i) => monthLabel(game.month + i)} />
  );
  return (
    <OnStage title="Loan">
      <div className={"pf-stage-figs"}>
        {l ? <>
          {fig("Balance", usd(l.balance), `${l.ratePct.toFixed(2)}% ${floating(l) ? "floating" : "fixed"}`)}
          {fig("Debt service", `${usd(ds)}/yr`, ioWords(l, game.month) || "amortizing")}
          {/* (the DSCR of last month is on the card above, and the LTV on the stack beside; the LTV stands here only where the lender tests it) */}
          {ltvTested(l) && fig("LTV", d.ltv !== null ? pc(d.ltv) : "None", `max ${pc(l.maxLTV)}`, d.ltv !== null && d.ltv > l.maxLTV, { to: "paydown", verb: "Pay down" })}
          {test ? fig(test.under ? test.label : "NOI can fall", test.under ? x2(test.at) : pc(1 - test.min / test.at), test.under ? `min ${xt(test.min)}` : test.words, test.failing, { to: "paydown", verb: "Pay down" }) : fig("Lender's test", "None", "no DSCR covenant")}
          {fig("Matures", monthLabel(l.maturityM), renew?.rolls ? renewsWords(renew) : `balloon ${usd(path[path.length - 1] ?? l.balance)}`, (d.monthsToMaturity ?? 99) <= 0 || renew?.rolls === false, { to: "refi", verb: "Refinance" })}
        </> : d.facility > 0 && game.facility ? <>
          {fig("Facility share", usd(d.facility), `of ${usd(game.facility.balance)}, ${game.facility.bbls.length} buildings`, false, { to: "loan", verb: game.facility.bbls.length > 2 ? "Release" : "Repay" })}
          {fig("Debt service", `${usd(d.dsYr)}/yr`, `${game.facility.ratePct.toFixed(2)}% ${game.facility.floating ? "floating" : "fixed"}`)}
          {fig("Matures", monthLabel(game.facility.maturityM), game.facility.lender)}
          {fig("Appraisal", usd(value))}
        </> : job ? <>
          {fig("Construction loan", job.commitment > 0 ? usd(job.loanBalance) : "None", job.commitment > 0 ? `${job.ratePct.toFixed(2)}%, of ${usd(job.commitment)}` : undefined)}
        </> : <>
          {fig("Lender's appraisal", usd(value), undefined, false, { to: "refi", verb: "Borrow" })}
        </>}
      </div>
      {cov && <div className={"pf-lever-text" + (cov.bad ? " pf-bad" : "")}>{cov.text}</div>}
      {l && path.length > 1 && (flat ? row("balance", "Balance to maturity", usd(path[path.length - 1]), chart) : <>
        <div className="pf-stage-sub">Balance to maturity</div>
        {chart()}
      </>)}
      {!l && d.facility > 0 && <div className="pf-lever-text pf-dim">Covenants are tested across all pledged buildings.</div>}
    </OnStage>
  );
}

/** The DSCR the lender tests, back as far as the building's own books go, against its minimum. */
function DscrChart({ h, month }: { h: P["f"]["h"]; month: number }) {
  const l = h.loan!, ds = dsYr(l, month), hist = (h.hist ?? []).filter((r) => r[0] <= month);
  // what the test reads: the trailing year (the last four quarters' NOI), and where this quarter's pace is taking it
  const cover = hist.map((_, i) => { const w = hist.slice(Math.max(0, i - 3), i + 1); return w.reduce((a, r) => a + r[3], 0) / w.length / ds; });
  return (
    <LineChart height={150} series={[{ label: "Trailing 12 mo, tested", color: "var(--teal)", pts: cover }, { label: "Quarter annualized", color: "var(--accent)", pts: hist.map((r) => r[3] / ds), dashed: true }]}
      bands={l.minDSCR > 0 ? [{ at: l.minDSCR, label: `Min ${xt(l.minDSCR)}` }] : []}
      yFmt={(v) => xt(v)} xLabels={[monthLabel(hist[0][0]), monthLabel(hist[hist.length - 1][0])]} xAt={(i) => monthLabel(hist[i][0])} />
  );
}

export function DebtBench({ f, game, parcels, lever, setLever }: P & { lever: LeverKey | null; setLever: (k: LeverKey | null) => void }) {
  useNativeReads();
  const { h, rec } = f;
  const l = h.loan;
  const job = game.developments[f.bbl];
  const p: P = { f, game, parcels };
  const [then, setThen] = useState<Stack | null>(null);
  const toggle = (k: LeverKey) => { const n = lever === k ? null : k; setLever(n); setThen(null); };
  const value = useMemo(() => (l ? lenderValue(game, rec, h, parcels) : refiQuotes(game, parcels, f.bbl).value), [nativeReadsVersion(), game, rec, h, parcels, l, f.bbl]);
  const now: Stack = { value, senior: (l?.balance ?? 0) + f.debt.facility, mezz: h.mezz?.balance ?? 0, limit: l && ltvTested(l) ? l.maxLTV : null };
  const privs = (game.privateBorrowQuotes ?? []).filter((q) => q.bbl === f.bbl).length;
  const L = (k: LeverKey, label: string, v: ReactNode, body: ReactNode, o?: { sub?: ReactNode; tone?: "bad" | "warn" }) => (
    <Lever key={k} label={label} value={v} sub={o?.sub} tone={o?.tone} open={lever === k} onToggle={() => toggle(k)}>{body}</Lever>
  );
  // the lowest rate on offer (Refinance lists the loans by all they cost)
  const offer = useMemo(() => { const q = refiQuotes(game, parcels, f.bbl).quotes.filter((x) => x.available && x.maxProceeds > 0).sort((a, b) => a.ratePct - b.ratePct)[0]; return q ? `from ${q.ratePct.toFixed(2)}%` : "no loan on offer"; }, [nativeReadsVersion(), game, parcels, f.bbl]);
  const row = useRows(f.bbl), test = l ? lenderTest(rec, game, h) : null;
  const rows: ReactNode[] = [];
  // WHAT IS DONE TO THE LOAN STANDS AS BUTTONS, over the rows that only tell of it (owner, 2026-12-31: "Why is it so hard to
  // find where to refinance debt"): it was the third of seven rows that all looked alike.
  const doors: { k: LeverKey; label: string; first?: boolean; body: ReactNode }[] = [];
  const shown = lever === "paydown" || lever === "refi" ? then : null;
  if (l) {
    const read = covenantRead(f, game, parcels);
    const breach = f.debt.dscr !== null && f.debt.dscr < l.minDSCR && covenantLive(l, game.month);
    rows.push(L("loan", "Loan terms", `${l.ratePct.toFixed(2)}% ${floating(l) ? "floating" : "fixed"}`, <LoanLever {...p} />, { sub: f.debt.sweep ? "Cash sweep" : f.debt.dscr !== null && f.debt.dscr < l.minDSCR ? "DSCR below minimum" : read?.close ? "DSCR near minimum" : undefined, tone: breach || f.debt.sweep || read?.close ? "bad" : undefined }));
    const cure = Math.max(0, Math.round(equityCureNeed(rec, game, h, parcels)));
    const owing = cure > 0 && !pastDate(game, f.bbl);
    doors.push({ k: "refi", label: `Refinance, ${offer}`, first: !owing, body: <RefiLever {...p} setThen={setThen} /> });
    doors.push({ k: "paydown", label: owing ? `Pay down, ${usd(cure)} to cure` : "Pay down", first: owing, body: <PaydownLever {...p} setThen={setThen} /> });
    if (floating(l)) rows.push(L("cap", "Rate cap", l.cap ? `${l.cap.strike.toFixed(2)}%` : "None", l.cap ? <div className="pf-lever-text">SOFR capped at {l.cap.strike.toFixed(2)}% to {monthLabel(l.cap.expiresM)}.</div> : takesCap(l, game.month) ? <CapLever {...p} /> : <div className="pf-lever-text">Bring the loan current first.</div>));
    rows.push(L("second", "Mezzanine", h.mezz && h.mezz.balance > 0 ? usd(h.mezz.balance) : privs ? `${privs} offer${privs > 1 ? "s" : ""}` : "None", <SecondLever {...p} />));
  } else if (f.debt.facility > 0) {
    rows.push(L("loan", "Portfolio facility", `${usd(f.debt.facility)} share`, <FacilityLever {...p} />, { sub: (game.facility?.bbls.length ?? 0) > 2 ? "Release to borrow separately" : "Repay to borrow separately" }));
  } else if (job) {
    // no mortgage until it opens: the job's own loan is the debt (the bench offered a first loan on the lot, at 0% LTV)
    rows.push(L("loan", "Construction loan", job.commitment > 0 ? `${usd(job.loanBalance)} of ${usd(job.commitment)}` : "None", <div className="pf-lever-text">Opens {monthLabel(job.deliverM)}.</div>));
  } else {
    doors.push({ k: "refi", label: `Borrow, ${offer}`, first: true, body: <RefiLever {...p} setThen={setThen} /> });
    // (the first loan repaid, and the mezzanine loan still there)
    if (h.mezz && h.mezz.balance > 0) rows.push(L("second", "Mezzanine", usd(h.mezz.balance), <SecondLever {...p} />));
    else if (privs) rows.push(L("second", "Private offers", `${privs}`, <SecondLever {...p} />));
  }
  const open = doors.find((d) => d.k === lever);
  return (
    <div className="pf-bench">
      <DebtStage f={f} game={game} parcels={parcels} value={value} then={then} lever={lever} go={(k) => { if (lever !== k) toggle(k); }} />
      {value > 0 && !job && <CapitalStack now={now} then={shown} />}
      {doors.length > 0 && <Acts>{doors.map((d) => (
        <button key={d.k} type="button" aria-expanded={lever === d.k} onClick={() => toggle(d.k)}
          className={"btn" + ((open ? open.k === d.k : d.first) ? " btn-primary" : "")}>{d.label}</button>
      ))}</Acts>}
      {open && <div className="pf-lever-body">{open.body}</div>}
      {rows}
      {l && dsYr(l, game.month) > 0 && (h.hist ?? []).filter((r) => r[0] <= game.month).length > 1 && row("dscr", "DSCR", `${test ? x2(test.at) : x2(f.debt.now)}${l.minDSCR > 0 ? `, min ${xt(l.minDSCR)}` : ""}`, () => <DscrChart h={h} month={game.month} />)}
    </div>
  );
}
