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
import { nativeReadsVersion } from "@/iface/runtime";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useStore } from "@/state/store";
import type { Holding, Loan } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import { dscr, ltv, lenderValue, equityCureNeed, covenantNoiYr, prepayPenalty, payOffDue, rateCapCost, capStrikeFor, refiQuotes, mezzQuote, ltvTested } from "@/iface/gen/debt";
import type { RefiQuote } from "@/shared/types/engine/debt";
import { capPremiumOn, coverageKept, coverageNeedWords, coverageTestWords, nextCovenantTestMonth } from "@/shared/debt";
import { balancePath, recastPayment } from "@/shared/amortize";
import { fundableNow } from "@/iface/gen/credit";
import { consentFor } from "@/iface/gen/vehicles";
import { annualPayment } from "@/ui/panels/shared";
import { WhyButton } from "@/ui/WhyChain";
import { loanWhy } from "@/ui/whyLinks";
import { usd, cover } from "@/ui/format";
import { facilityMetrics, releaseCost } from "@/iface/gen/facility";
import { RELEASE_PREMIUM } from "@/shared/facility";
import { longFor, type LeverKey } from "./read";
import { Effect, Lever, Acts, Choice, Short, type Fx, type P } from "./Bench";
import { OnStage } from "./Stage";
import { LineChart } from "@/ui/Chart";
import { useNativeReads } from "@/state/nativeReads";

const pc = (x: number) => `${Math.round(x * 100)}%`;
const x2 = (x: number | null) => cover(x);
/** a covenant's threshold, printed as set (not a reading) */
const xt = (x: number) => `${x.toFixed(2)}×`;
const signed = (v: number) => `${v < 0 ? "−" : ""}${usd(Math.abs(v))}`;
const floating = (l: Loan) => !!(l.floating ?? l.product === "float");
/** Annualise the next scheduled payment at the current coupon. */
const dsYr = (l: Loan | null | undefined, month: number) => (!l ? 0 : recastPayment({ ...l }, month) * 12);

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
        <div className="pf-stack-bar" title={`Value ${usd(s.value)} · loan ${usd(s.senior)}${s.mezz ? ` · mezzanine loan ${usd(s.mezz)}` : ""} · equity ${signed(eq)}`}>
          {s.senior > 0 && <i className="pf-stack-senior" style={{ width: w(s.senior) }}><span>{usd(s.senior)}</span></i>}
          {s.mezz > 0 && <i className="pf-stack-mezz" style={{ width: w(s.mezz) }} />}
          {eq > 0 && <i className="pf-stack-eq" style={{ width: w(eq) }}><span>{usd(eq)}</span></i>}
          {under && <i className="pf-stack-under" style={{ width: w(-eq) }}><span>under water {usd(-eq)}</span></i>}
          {s.limit != null && s.limit > 0 && <b className="pf-stack-limit" style={{ left: w(s.value * s.limit) }} title={`The most the lender allows: ${pc(s.limit)} of value`} />}
        </div>
        <span className="pf-stack-v" title={`Debt over the lender's own appraisal of ${usd(s.value)}, done at closing and again once a year. The Value tile above can differ.`}>{s.value > 0 ? pc((s.senior + s.mezz) / s.value) : "—"} LTV</span>
      </div>
    );
  };
  return (
    <div className="pf-stack">
      {bar(now, then ? "Today" : "Value")}
      {then && bar(then, "After", true)}
      <div className="pf-stack-key">
        <span><i className="pf-stack-senior" />Loan</span>
        {(now.mezz > 0 || (then?.mezz ?? 0) > 0) && <span><i className="pf-stack-mezz" />Mezzanine loan</span>}
        <span><i className="pf-stack-eq" />Equity</span>
        {now.limit != null && <span><b className="pf-stack-limit-key" />Lender's limit</span>}
      </div>
      {then && Math.abs(then.value - now.value) > now.value * 0.01 && (
        <div className="pf-dim pf-tipline">A new loan brings a new appraisal: {usd(then.value)}, against {usd(now.value)} when it was last done.</div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- a money slider

function AmountSlider({ v, max, set, label, marks }: { v: number; max: number; set: (n: number) => void; label: string; marks?: { at: number; k: string }[] }) {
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
            <button key={m.k} type="button" className={"pf-amt-mark" + (Math.abs(v - m.at) < step ? " on" : "")} onClick={() => set(m.at)}>{m.k}</button>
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
export function covenantRead(f: P["f"], game: P["game"]): { text: string; bad: boolean; close: boolean } | null {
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
      text: `Cash sweep: the income left after the payment (${usd(Math.round(take))} last month) pays down the loan instead of reaching you. `
        + `It ends after two passed quarter-end tests in a row (${passed} of 2 so far, the next in ${when})${noi < ends ? `; income must rise ${usd(Math.round(ends - noi))} a year ${trap ? `to reach the ${(l.minDSCR + TRAP_OPENS_OVER).toFixed(2)}× that ends it` : "to pass"}` : ""}. Paying the loan down far enough ends it at once.`,
      bad: true, close: true,
    };
  }
  if (noi < need) {
    return { text: `Coverage is below what the loan requires. At the ${when} test the lender starts to keep this building's spare cash, unless income rises ${usd(Math.round(need - noi))} a year or the loan is paid down.`, bad: true, close: true };
  }
  const room = noi > 0 ? 1 - need / noi : 0;
  return {
    text: `Income over the last 12 months could be ${Math.round(room * 100)}% lower (${usd(Math.round(noi - need))} a year) and still pass the coverage test; the next is in ${when}. If it fails, the lender keeps the building's spare cash to pay down the loan until two quarter-end tests in a row pass.${trap ? " On a bond loan that is all it does: the loan is not in default." : ""}`,
    bad: false, close: room < 0.1,
  };
}

/** The loan as it stands: every term the old Debt box printed. */
function LoanLever({ f, game }: P) {
  useNativeReads();
  const { h } = f;
  const l = h.loan!;
  const d = f.debt;
  const rows: [string, ReactNode, boolean?][] = [
    ["Balance", usd(l.balance)],
    ["Rate", `${l.ratePct.toFixed(2)}% ${floating(l) ? "floating" : "fixed"}`],
    ...(l.holder ? [["Lender", l.holder] as [string, ReactNode]] : []),
    ...(game.month < l.ioUntilM ? [["Interest-only", `until ${monthLabel(l.ioUntilM)}`] as [string, ReactNode]] : []),
    ["Loan payments", `${usd(dsYr(l, game.month) + (h.mezz ? h.mezz.monthlyPmt * 12 : 0))} a year`],
    ...((l.leaseUpRoom ?? 0) > 0 && !h.fundOwned ? [["Left to draw while it fills", `${usd(l.leaseUpRoom!)} for fit-out, commissions and shortfalls`] as [string, ReactNode]] : []),
    ["Loan due", monthLabel(l.maturityM), (d.monthsToMaturity ?? 99) <= 12],
    ...(h.mezz && h.mezz.balance > 0 ? [["Mezzanine loan", `${usd(h.mezz.balance)} at ${h.mezz.ratePct.toFixed(2)}% · ${h.mezz.holder ?? "Cordage"} · due ${monthLabel(h.mezz.maturityM)}`, true] as [string, ReactNode, boolean]] : []),
    ["Coverage (DSCR), last 12 months", d.dscr !== null ? `${x2(d.dscr)} · ${coverageNeedWords(l)}` : "—", d.dscr !== null && d.dscr < l.minDSCR],
    ...((() => { const c = covenantRead(f, game); return c ? [["The coverage test", c.text, c.bad || c.close] as [string, ReactNode, boolean]] : []; })()),
    ["LTV, on the lender's appraisal", d.ltv !== null ? (ltvTested(l) ? `${pc(d.ltv)} of ${usd(d.lenderV ?? 0)} · limit ${pc(l.maxLTV)}` : `${pc(d.ltv)} of ${usd(d.lenderV ?? 0)} · not tested`) : "—", d.ltv !== null && ltvTested(l) && d.ltv > l.maxLTV],
    ...(l.cap ? [["Rate cap", `SOFR held at ${l.cap.strike.toFixed(2)}% until ${monthLabel(l.cap.expiresM)}`] as [string, ReactNode]] : []),
  ];
  return (
    <div className="pf-kv pf-kv-tight">
      {rows.map(([k, v, bad]) => <div key={k} className="pf-kv-row"><span className="pf-kv-k">{k}</span><span className={"pf-kv-v" + (bad ? " pf-bad" : "")}>{v}</span></div>)}
    </div>
  );
}

/** Pay down or pay off: one slider, the cure and the payoff as marks on it. */
function PaydownLever({ f, game, parcels, setThen }: P & { setThen: (s: Stack | null) => void }) {
  useNativeReads();
  const { rec, h, bbl } = f;
  const l = h.loan!;
  const bal = Math.round(l.balance);
  const cure = Math.min(bal, Math.max(0, Math.round(equityCureNeed(rec, game, h, parcels))));
  const [amt, setAmt] = useState(cure > 0 ? cure : Math.round(bal * 0.1));
  const full = amt >= bal;
  const due = payOffDue(l, game.month, game.econ);
  const pen = full ? due.penalty : amt > 0 ? prepayPenalty({ ...l, balance: amt }, game.month, game.econ) : 0;
  const cost = (full ? due.balance : amt) + pen;
  const room = fundableNow(game, parcels, { bbl: f.bbl });
  const pledged = !!game.facility?.bbls?.includes(bbl);
  const jv = consentFor(game, h, "debt");
  // the loan after: the engine's own recast on a copy
  const l2: Loan = { ...l, balance: Math.max(0, l.balance - amt) };
  if (!full) recastPayment(l2, game.month);
  const h2: Holding = full ? { ...h, loan: null } : { ...h, loan: l2 };
  const v = lenderValue(game, rec, h, parcels);
  const d0 = dscr(rec, game, h), d1 = full ? null : dscr(rec, game, h2);
  const t0 = ltv(rec, game, h, parcels), t1 = full ? 0 : ltv(rec, game, h2, parcels);
  const ds0 = dsYr(l, game.month), ds1 = full ? 0 : dsYr(l2, game.month);
  const noi = f.memo?.noi ?? 0;
  const mz = h.mezz?.balance ?? 0;
  const then: Stack = { value: v, senior: full ? 0 : l2.balance, mezz: mz, limit: full ? null : ltvTested(l) ? l.maxLTV : null };
  // the stack follows the slider
  useEffect(() => { setThen(then); return () => setThen(null); }, [amt, l.balance]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows: Fx[] = [
    { k: "Loan", a: usd(l.balance), b: full ? "paid off" : usd(l2.balance), tone: "good" },
    ...(t0 !== null ? [{ k: "LTV", a: pc(t0), b: t1 !== null ? pc(t1) : "—", tone: "good" as const }] : []),
    ...(d0 !== null ? [{ k: "Coverage (DSCR)", a: x2(d0), b: full ? "no loan" : x2(d1), tone: "good" as const }] : []),
    { k: "Loan payments", a: `${usd(ds0)} a year`, b: `${usd(ds1)} a year`, tone: "good" },
    ...(noi ? [{ k: "Cash flow", a: `${signed(noi - ds0 - (h.mezz?.monthlyPmt ?? 0) * 12)} a year`, b: `${signed(noi - ds1 - (h.mezz?.monthlyPmt ?? 0) * 12)} a year`, tone: "good" as const }] : []),
  ];
  const blocked = pledged ? "It is pledged to the portfolio facility. Release it first." : jv;
  return (
    <>
      <div className="pf-ask-top"><span>Pay</span><b>{usd(amt)}{full ? " · all of it" : ""}</b></div>
      <AmountSlider v={amt} max={bal} set={(n) => setAmt(Math.max(0, Math.min(bal, Math.round(n))))} label="Amount to pay down"
        marks={[
          ...(cure > 0 && cure < bal ? [{ at: cure, k: `To pass ${usd(cure)}` }] : []),
          { at: Math.round(bal * 0.25), k: "25%" },
          { at: Math.round(bal * 0.5), k: "50%" },
          { at: bal, k: "Pay off" },
        ]} />
      <Effect rows={rows} note={<>
        {pen > 0 ? `Includes ${usd(pen)} prepayment penalty. ` : ""}
        {cure > 0 && amt >= cure && !full ? "Enough to pass the loan's tests again. " : ""}
        {cure > 0 && amt < cure ? `${usd(cure - amt)} short of passing the loan's tests. ` : ""}
      </>} />
      {blocked && <div className="pf-lever-text pf-bad">{blocked}</div>}
      {!blocked && cost > room && <div className="pf-lever-text pf-bad">Needs {usd(cost)}; you have {usd(room)} in cash and on the line of credit.</div>}
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={amt <= 0 || !!blocked || cost > room}
          onClick={() => (full ? useStore.getState().payOffLoan(bbl) : useStore.getState().paydownLoan(bbl, amt))}>
          {full ? `Pay off · ${usd(cost)}` : `Pay down · ${usd(cost)}`}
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
  const [pick, setPick] = useState<string | null>(live[0]?.id ?? null);
  // the three cheapest, and the one picked; the rest on demand
  const head = more ? live : live.filter((x, i) => i < 3 || x.id === pick);
  const list = all ? [...head, ...quotes.filter((q) => !(q.available && q.maxProceeds > 0))] : head;
  const [lev, setLev] = useState(1);
  const [terms, setTerms] = useState(false);
  const q: RefiQuote | undefined = live.find((x) => x.id === pick) ?? live[0];
  const breakCost = (h.loan ? prepayPenalty(h.loan, game.month, game.econ) : 0) + (h.mezz && h.mezz.balance > 0 ? prepayPenalty(h.mezz, game.month, game.econ) : 0);
  const proceeds = q ? Math.round(q.maxProceeds * lev) : 0;
  const capPrem = q?.floating ? capPremiumOn(proceeds) : 0;
  const fee = q ? Math.round(Math.max(proceeds, payoff) * 0.01) + Math.round(proceeds * q.points) + breakCost + capPrem : 0;
  const toYou = proceeds - payoff - fee;
  const amortises = !!q && q.amortYears > 0 && q.ioM < q.termM;
  const dsIo = q ? (proceeds * q.ratePct) / 100 : 0;
  const ds1 = q ? (amortises ? annualPayment(proceeds, q.ratePct, q.amortYears) : dsIo) : 0;
  const ds0 = dsYr(h.loan, game.month) + (h.mezz ? h.mezz.monthlyPmt * 12 : 0);
  const noi = q?.noiUw ?? 0;
  useEffect(() => { setThen(q ? { value, senior: proceeds, mezz: 0, limit: q.ltvMaintenance ? q.maxLTV : null } : null); return () => setThen(null); }, [q?.id, proceeds, value]); // eslint-disable-line react-hooks/exhaustive-deps
  const jv = consentFor(game, h, "debt");
  if (!live.length && !all) {
    return (
      <>
        <div className="pf-lever-text pf-dim">No lender will quote today. Appraisal {usd(value)}{payoff > 0 ? ` · ${usd(payoff)} owed` : ""}.</div>
        {quotes.length > 0 && <Acts><button type="button" className="btn btn-sm" onClick={() => setAll(true)}>Why not</button></Acts>}
      </>
    );
  }
  const d1 = ds1 > 0 && noi > 0 ? noi / ds1 : null;
  const rows: Fx[] = q ? [
    { k: "Loan", a: payoff > 0 ? usd(payoff) : "none", b: usd(proceeds) },
    { k: "LTV", a: f.debt.ltv !== null ? pc(f.debt.ltv) : "0%", b: pc(proceeds / Math.max(1, value)), tone: proceeds / Math.max(1, value) > 0.75 ? "bad" : undefined, title: `Today on your lender's appraisal; after on the new one, ${usd(value)}.` },
    { k: "Coverage (DSCR)", a: ds0 > 0 && noi > 0 ? x2(noi / ds0) : "—", b: x2(d1), tone: d1 !== null && d1 < coverageKept(q, d1) ? "bad" : undefined, title: `On the income this lender counts, ${usd(noi)} a year. It lends to ${xt(q.minDSCR)} at most.` },
    { k: "Loan payments", a: `${usd(ds0)} a year`, b: `${usd(ds1)} a year`, title: amortises && q.ioM > 0 ? `For ${longFor(q.ioM)} it is interest only: ${usd(dsIo)} a year.` : undefined },
    { k: "Cash flow", a: `${signed(noi - ds0)} a year`, b: `${signed(noi - ds1)} a year`, tone: noi - ds1 < 0 ? "bad" : noi - ds1 > noi - ds0 ? "good" : undefined },
  ] : [];
  return (
    <>
      <div className="pf-choices pf-lenders">
        {list.map((x) => {
          const ok = x.available && x.maxProceeds > 0;
          return (
            <Choice key={x.id} on={ok && x.id === q?.id} now={false} label={x.label}
              blurb={ok ? `up to ${usd(x.maxProceeds)} · ${pc(x.ltvAtMax)} LTV · ${x.ratePct.toFixed(2)}% ${x.floating ? "floating" : "fixed"}${x.sheetPct !== undefined && x.sheetPct > x.ratePct + 0.005 ? ` (matched, normally ${x.sheetPct.toFixed(2)}%)` : ""}` : (x.why ?? "will not quote")}
              right={ok ? <span title="The rate with the fees spread over the term.">{x.allInPct.toFixed(2)}% all-in</span> : undefined}
              onPick={() => { if (ok) { setPick(x.id); setLev(1); } }} />
          );
        })}
      </div>
      <div className="pf-link-row">
        {live.length > head.length && <button type="button" className="pf-link" onClick={() => setMore(true)}>{live.length - head.length} more quoting</button>}
        {quotes.length > live.length && <button type="button" className="pf-link" onClick={() => setAll(!all)}>{all ? "Hide those not quoting" : `${quotes.length - live.length} not quoting`}</button>}
      </div>
      {q && (
        <>
          <div className="pf-ask-top"><span>Borrow</span><b>{usd(proceeds)} · {pc(proceeds / Math.max(1, value))} LTV</b></div>
          <AmountSlider v={proceeds} max={q.maxProceeds} label="Loan amount" set={(n) => setLev(Math.max(0, Math.min(1, Math.round((n / Math.max(1, q.maxProceeds)) * 50) / 50)))}
            marks={[{ at: Math.round(q.maxProceeds * 0.5), k: "Half" }, { at: Math.round(q.maxProceeds * 0.8), k: "80%" }, { at: q.maxProceeds, k: "Most they lend" }]} />
          <Effect rows={rows} note={<>
            {toYou >= 0 ? <>You take <b>{usd(toYou)}</b></> : <>You pay in <b>{usd(-toYou)}</b></>} after {usd(fee)} of fees{breakCost > 0 ? `, ${usd(breakCost)} of it the old loan's prepayment penalty` : ""}.
          </>} />
          <button type="button" className="pf-link" onClick={() => setTerms(!terms)}>{terms ? "Hide the terms" : "The terms"}</button>
          {terms && (
            <div className="pf-kv pf-kv-tight">
              {([
                ["Lender", <>{q.lender} <WhyButton id={loanWhy(game, q.lender)} /></>],
                ["Sized by", `${q.binding}${q.bindingWhy ? `: ${q.bindingWhy}` : ""}`],
                ["Income they count (NOI)", `${usd(q.noiUw)} a year`],
                ["Debt yield", `${((noi / Math.max(1, proceeds)) * 100).toFixed(1)}%`],
                ["How it is paid", `${q.amortYears > 0 ? `${q.ioM > 0 ? `interest only for ${longFor(q.ioM)}, then ` : ""}paid down over ${q.amortYears} years` : "interest only"}, due in ${longFor(q.termM)}, ${q.floating ? "floating" : "fixed"} rate`],
                ["Tests while it runs", `${coverageTestWords(q, d1)}${q.ltvMaintenance ? `, LTV at most ${pc(q.maxLTV)}` : ", LTV at closing only"}`],
                ["Upfront fee (points)", `${(q.points * 100).toFixed(2)}% · ${usd(Math.round(proceeds * q.points))}`],
                ...(capPrem > 0 ? [["Rate cap at closing", usd(capPrem)] as [string, ReactNode]] : []),
                ["Paying it off early", q.prepay === "open" ? "no penalty" : <span title={q.prepay === "yieldmaint" ? "You pay the lender the interest it loses. The lower rates are then, the more it costs." : "A share of the balance that gets smaller each year."}>penalty for {longFor(q.prepayM)} ({q.prepay === "yieldmaint" ? "yield maintenance" : "step-down"})</span>],
                ["If the building falls short", q.recourse ? "you owe the rest (recourse)" : "they can take only the building (non-recourse)"],
                ...(q.kicker ? [["Lender's share of a sale", pc(q.kicker)] as [string, ReactNode]] : []),
              ] as [string, ReactNode][]).map(([k, v]) => <div key={k} className="pf-kv-row"><span className="pf-kv-k">{k}</span><span className="pf-kv-v">{v}</span></div>)}
            </div>
          )}
          {jv ? <div className="pf-lever-text pf-bad">{jv}</div> : proceeds < 100_000 ? <div className="pf-lever-text pf-bad">The smallest loan is $100K.</div> : <Short need={-toYou} have={room} />}
          <Acts>
            <button type="button" className="btn btn-sm btn-buy" disabled={proceeds < 100_000 || !q.available || !!jv || -toYou > room}
              onClick={() => useStore.getState().refi(bbl, q.id, lev)}>
              {h.loan ? "Refinance" : "Borrow"} · {toYou >= 0 ? `take ${usd(toYou)}` : `pay in ${usd(-toYou)}`}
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
  const strike = capStrikeFor(game, l), cost = rateCapCost(l);
  const base = game.econ.shortIndex ?? game.econ.indexRate;
  return (
    <>
      <Effect rows={[
        { k: "SOFR today", a: `${base.toFixed(2)}%`, b: `held at ${strike.toFixed(2)}%`, title: "SOFR is the rate floating loans follow. For three years the cap pays whatever it goes above this." },
        { k: "Highest rate you pay", a: "no ceiling", b: `${(l.ratePct - base + strike).toFixed(2)}%`, tone: "good" },
      ]} note="Lasts three years. Paid once, now." />
      <Acts><button type="button" className="btn btn-sm btn-buy" onClick={() => useStore.getState().rateCap(f.bbl)}>Buy the cap · {usd(cost)}</button></Acts>
    </>
  );
}

/** A mezzanine loan behind the bank's, and any private lender's offer. */
function SecondLever({ f, game, parcels }: P) {
  useNativeReads();
  const { bbl, h } = f;
  const mq = useMemo(() => mezzQuote(game, parcels, bbl), [nativeReadsVersion(), game, parcels, bbl]);
  const privs = (game.privateBorrowQuotes ?? []).filter((q) => q.bbl === bbl);
  const jv = consentFor(game, h, "debt");
  const payoff = (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0);
  return (
    <>
      {mq.available ? (
        <>
          <Effect rows={[
            { k: "Borrowed", a: usd(payoff), b: usd(payoff + mq.principal) },
            { k: "Combined LTV", a: f.debt.ltv !== null ? pc(f.debt.ltv) : "—", b: pc(mq.ltvCombined), tone: "bad" },
          ]} note={`From Cordage, paid back after the bank's loan: ${usd(mq.principal)} at ${mq.ratePct.toFixed(2)}% for ${longFor(mq.termM)}, less a ${(mq.points * 100).toFixed(1)}% upfront fee.`} />
          {jv && <div className="pf-lever-text pf-bad">{jv}</div>}
          <Acts><button type="button" className="btn btn-sm btn-buy" disabled={!!jv} onClick={() => useStore.getState().placeMezz(bbl)}>Borrow {usd(mq.principal)}</button></Acts>
        </>
      ) : <div className="pf-lever-text pf-dim">{mq.why ?? "No mezzanine loan on offer."}</div>}
      {privs.map((pq) => {
        const net = pq.principal - payoff - Math.round(pq.principal * pq.points);
        return (
          <div key={pq.id} className="pf-confirm">
            <div className="pf-lever-text"><b>{pq.lenderName}</b> offers a short private loan (a bridge): {usd(pq.principal)} at {pq.ratePct.toFixed(2)}%. {pq.why}</div>
            <div className="pf-lever-text">After paying off what you owe and the {usd(Math.round(pq.principal * pq.points))} upfront fee you {net < 0 ? "pay in" : "get"} <b className={net < 0 ? "pf-bad" : ""}>{usd(Math.abs(net))}</b>.</div>
            <Acts>
              <button type="button" className="btn btn-sm btn-buy" onClick={() => useStore.getState().acceptPrivateBorrowQuote(pq.id)}>Borrow {usd(pq.principal)}</button>
              <button type="button" className="btn btn-sm" onClick={() => useStore.getState().declinePrivateBorrowQuote(pq.id)}>Decline</button>
            </Acts>
          </div>
        );
      })}
    </>
  );
}

/** A building inside the portfolio facility: its share of that one loan, and what taking it out costs. */
function FacilityLever({ f, game, parcels }: P) {
  useNativeReads();
  const fac = game.facility;
  if (!fac) return null;
  const cost = releaseCost(game, parcels, f.bbl), room = fundableNow(game, parcels, { bbl: f.bbl });
  const m = facilityMetrics(game, parcels);
  // the engine keeps two buildings behind the loan until it is repaid (debt.rs release_from_facility)
  const no = fac.bbls.length <= 2 ? "The facility needs at least two buildings. Repay it on the Debt page to free this one."
    : cost > room ? `Needs ${usd(cost)}; you have ${usd(room)} in cash and on the line of credit.` : null;
  const rows: [string, ReactNode][] = [
    ["The facility", `${usd(fac.balance)} over ${fac.bbls.length} buildings · ${fac.lender}`],
    ["Rate", `${fac.ratePct.toFixed(2)}% ${fac.floating ? "floating" : "fixed"}`],
    ["Due", monthLabel(fac.maturityM)],
    ["This building's share", usd(f.debt.facility)],
    ["Its share of the payments", `${usd(f.debt.dsYr)} a year`],
    ...(m.dscr !== null ? [["Coverage, all buildings together", `${x2(m.dscr)} · needs ${xt(fac.minDSCR)}`] as [string, ReactNode]] : []),
  ];
  return (
    <>
      <div className="pf-kv pf-kv-tight">
        {rows.map(([k, v]) => <div key={k} className="pf-kv-row"><span className="pf-kv-k">{k}</span><span className="pf-kv-v">{v}</span></div>)}
      </div>
      <Effect rows={[]} note={<>To take it out you pay {usd(cost)}: its share plus {Math.round((RELEASE_PREMIUM - 1) * 100)}%. All of it pays down the facility.</>} />
      {no && <div className="pf-lever-text pf-bad">{no}</div>}
      <Acts><button type="button" className="btn btn-sm btn-buy" disabled={!!no} onClick={() => useStore.getState().releaseFacility(f.bbl)}>Release it · {usd(cost)}</button></Acts>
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
function DebtStage({ f, game, value, then, lever, go }: { f: P["f"]; game: P["game"]; value: number; then: Stack | null; lever: LeverKey | null; go: (k: LeverKey) => void }) {
  useNativeReads();
  const { h } = f;
  const l = h.loan;
  const path = useMemo(() => l ? balancePath(l, game.month) : [], [nativeReadsVersion(), l, game.month]);
  const ds = dsYr(l, game.month);
  const hist = (h.hist ?? []).filter((r) => r[0] <= game.month);
  // what the test reads: the trailing year (the last four quarters' NOI), and where this quarter's pace is taking it
  const cover = ds > 0 ? hist.map((_, i) => { const w = hist.slice(Math.max(0, i - 3), i + 1); return w.reduce((a, r) => a + r[3], 0) / w.length / ds; }) : [];
  const pace = ds > 0 ? hist.map((r) => r[3] / ds) : [];
  const cov = covenantRead(f, game);
  const d = f.debt;
  // A FIGURE WITH A LEVER IS A DOOR (UI_IMPROVEMENTS_PLAN §6): a click opens
  // the lever that moves it on the right; hover only lights it.
  const fig = (k: string, v: string, sub?: string, bad?: boolean, door?: { to: LeverKey; verb: string }) => door ? (
    <button key={k} type="button" className={"pf-stage-fig pf-stage-door" + (bad ? " bad" : "") + (lever === door.to ? " on" : "")}
      title={`${door.verb} →`} onClick={(e) => { e.stopPropagation(); go(door.to); }}>
      <span>{k}</span><b>{v}</b>{sub && <em>{sub}</em>}<i className="pf-door-verb">{door.verb} →</i>
    </button>
  ) : (
    <div key={k} className={"pf-stage-fig" + (bad ? " bad" : "")}><span>{k}</span><b>{v}</b>{sub && <em>{sub}</em>}</div>
  );
  const limitAmt = l && ltvTested(l) ? l.maxLTV * value : null;
  const touch = (v: number) => Math.abs(value - v) < 0.11 * Math.max(value, l?.balance ?? 0);
  const bands = [
    // two lines closer than their labels are tall print over each other: the value's label then says both
    { at: value, label: `lender's appraisal ${usd(value)}${limitAmt !== null && touch(limitAmt) ? `, limit ${pc(l!.maxLTV)} of it` : ""}` },
    ...(limitAmt !== null ? [{ at: limitAmt, label: touch(limitAmt) ? "" : `LTV limit ${pc(l!.maxLTV)}` }] : []),
    ...(then && (lever === "paydown" || lever === "refi") && Math.abs(then.senior - (l?.balance ?? 0)) > 1 ? [{ at: then.senior, label: `after: ${usd(then.senior)}` }] : []),
  ];
  return (
    <OnStage title="The loan">
      <div className="pf-stage-figs">
        {l ? <>
          {fig("Balance", usd(l.balance), `${l.ratePct.toFixed(2)}% ${floating(l) ? "floating" : "fixed"}`)}
          {fig("Loan payments, a year", usd(ds), game.month < l.ioUntilM ? `interest-only to ${monthLabel(l.ioUntilM)}` : "principal and interest")}
          {fig("Loan to value", d.ltv !== null ? pc(d.ltv) : "—", ltvTested(l) ? `limit ${pc(l.maxLTV)}` : "checked at closing only", d.ltv !== null && ltvTested(l) && d.ltv > l.maxLTV, { to: "paydown", verb: "Pay down" })}
          {fig("Coverage, last 12 months", d.dscr !== null ? x2(d.dscr) : "—", l.minDSCR > 0 ? `needs ${xt(l.minDSCR)}` : "never tested on this loan", d.dscr !== null && d.dscr < l.minDSCR, { to: "paydown", verb: "Pay down" })}
          {fig("Loan due", monthLabel(l.maturityM), `${usd(path[path.length - 1] ?? l.balance)} due`, (d.monthsToMaturity ?? 99) <= 12, { to: "refi", verb: "Refinance" })}
        </> : d.facility > 0 && game.facility ? <>
          {fig("Its share of the facility", usd(d.facility), `of ${usd(game.facility.balance)} over ${game.facility.bbls.length} buildings`, false, { to: "loan", verb: "Release" })}
          {fig("Its payments, a year", usd(d.dsYr), `${game.facility.ratePct.toFixed(2)}% ${game.facility.floating ? "floating" : "fixed"}`)}
          {fig("Facility due", monthLabel(game.facility.maturityM), game.facility.lender)}
          {fig("Lender's appraisal", usd(value), "of this building")}
        </> : <>
          {fig("Loan", "none", "nothing is borrowed on it")}
          {fig("Lender's appraisal", usd(value), "what a lender would lend against", false, { to: "refi", verb: "Borrow" })}
        </>}
      </div>
      {cov && <div className={"pf-lever-text" + (cov.bad ? " pf-bad" : "")}>{cov.text}</div>}
      {l && path.length > 1 && <>
        <div className="pf-stage-sub">What you owe until the loan is due, against the building's value</div>
        <LineChart height={170} zeroBase series={[{ label: "Balance", color: "var(--danger)", pts: path }]} bands={bands}
          yFmt={(v) => usd(v)} xLabels={[monthLabel(game.month), monthLabel(l.maturityM)]} xAt={(i) => monthLabel(game.month + i)} />
        <div className="pf-dim pf-lever-text">At today's {l.ratePct.toFixed(2)}% rate{floating(l) ? " (it floats: when SOFR moves, the payment moves)" : ""}. What is left when the loan is due has to be paid off or refinanced then.</div>
      </>}
      {l && cover.length > 1 && <>
        <div className="pf-stage-sub">Coverage, the figure the lender tests: 12 months of NOI over a year of today's payments</div>
        <LineChart height={150} series={[{ label: "Last 12 months (tested)", color: "var(--teal)", pts: cover }, { label: "This quarter's pace", color: "var(--gold)", pts: pace, dashed: true }]}
          bands={l.minDSCR > 0 ? [{ at: l.minDSCR, label: `required ${xt(l.minDSCR)}` }] : []}
          yFmt={(v) => `${v.toFixed(2)}×`} xLabels={[monthLabel(hist[0][0]), monthLabel(hist[hist.length - 1][0])]} xAt={(i) => monthLabel(hist[i][0])} />
      </>}
      {!l && d.facility > 0 && <div className="pf-lever-text pf-dim">One loan covers all the buildings in the facility, and its tests read them together. This building can be borrowed on alone, or sold free of the loan, once it is released.</div>}
      {!l && !(d.facility > 0) && <div className="pf-lever-text pf-dim">Open "Borrow against it" on the right for every lender's quote.</div>}
    </OnStage>
  );
}

export function DebtBench({ f, game, parcels, lever, setLever }: P & { lever: LeverKey | null; setLever: (k: LeverKey | null) => void }) {
  useNativeReads();
  const { h, rec } = f;
  const l = h.loan;
  const p: P = { f, game, parcels };
  const [then, setThen] = useState<Stack | null>(null);
  const toggle = (k: LeverKey) => { const n = lever === k ? null : k; setLever(n); setThen(null); };
  const value = useMemo(() => (l ? lenderValue(game, rec, h, parcels) : refiQuotes(game, parcels, f.bbl).value), [nativeReadsVersion(), game, rec, h, parcels, l, f.bbl]);
  const now: Stack = { value, senior: (l?.balance ?? 0) + f.debt.facility, mezz: h.mezz?.balance ?? 0, limit: l && ltvTested(l) ? l.maxLTV : null };
  const privs = (game.privateBorrowQuotes ?? []).filter((q) => q.bbl === f.bbl).length;
  const L = (k: LeverKey, label: string, v: ReactNode, body: ReactNode, o?: { sub?: ReactNode; tone?: "bad" | "warn" }) => (
    <Lever key={k} label={label} value={v} sub={o?.sub} tone={o?.tone} open={lever === k} onToggle={() => toggle(k)}>{body}</Lever>
  );
  const rows: ReactNode[] = [];
  const shown = lever === "paydown" || lever === "refi" ? then : null;
  if (l) {
    const breach = f.debt.dscr !== null && f.debt.dscr < l.minDSCR;
    rows.push(L("loan", "The loan", `${usd(l.balance)} · ${l.ratePct.toFixed(2)}%`, <LoanLever {...p} />, { sub: `due ${monthLabel(l.maturityM)}${f.debt.sweep ? " · cash sweep" : breach ? " · coverage below what it requires" : covenantRead(f, game)?.close ? " · coverage close to the limit" : ""}`, tone: breach || f.debt.sweep || covenantRead(f, game)?.close ? "bad" : undefined }));
    const cure = Math.max(0, Math.round(equityCureNeed(rec, game, h, parcels)));
    rows.push(L("paydown", "Pay down", cure > 0 ? `${usd(cure)} to pass the tests` : `${usd(payOffDue(l, game.month, game.econ).due)} clears it`, <PaydownLever {...p} setThen={setThen} />, { tone: cure > 0 ? "warn" : undefined }));
    rows.push(L("refi", "Refinance", "lender quotes", <RefiLever {...p} setThen={setThen} />));
    if (floating(l)) rows.push(L("cap", "Rate cap", l.cap ? `held at ${l.cap.strike.toFixed(2)}%` : "none", l.cap ? <div className="pf-lever-text">SOFR, the rate floating loans follow, is held at {l.cap.strike.toFixed(2)}% until {monthLabel(l.cap.expiresM)}.</div> : <CapLever {...p} />));
    rows.push(L("second", "Mezzanine loan", h.mezz && h.mezz.balance > 0 ? usd(h.mezz.balance) : privs ? `${privs} offer${privs > 1 ? "s" : ""}` : "none", <SecondLever {...p} />));
  } else if (f.debt.facility > 0) {
    rows.push(L("loan", "Portfolio facility", `${usd(f.debt.facility)} share`, <FacilityLever {...p} />, { sub: "release it to borrow on it alone" }));
  } else {
    rows.push(L("refi", "Borrow against it", "lender quotes", <RefiLever {...p} setThen={setThen} />));
    if (privs) rows.push(L("second", "Private offers", `${privs}`, <SecondLever {...p} />));
  }
  return (
    <div className="pf-bench">
      <DebtStage f={f} game={game} value={value} then={then} lever={lever} go={(k) => { if (lever !== k) toggle(k); }} />
      {value > 0 && <CapitalStack now={now} then={shown} />}
      {rows}
    </div>
  );
}
