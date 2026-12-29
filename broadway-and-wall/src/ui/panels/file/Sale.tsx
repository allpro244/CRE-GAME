/**
 * THE SALE PANEL. What opens from the Value tile: the old Sell desk, on the page.
 *
 * One price line carries the whole sale. On it: the appraiser's range, the
 * price below which the sale leaves you writing a cheque, your ask (drag it
 * before you list), the broker's standing instructions, and once the sign is up
 * every bid and offer as a pin where it landed.
 *
 * ONCE LISTED, THE ASK AND THE COUNTER ARE APART (owner, 2026-12-07: "it's easy
 * to move your listing price and you have to scroll down to click counter").
 * The line only shows them; the ask changes in its own box, behind its own
 * button, and a counter is written in a box right under the offer or bid it
 * answers, with its own number, quick picks and Send. Under it, one table shows
 * where the price goes, beside what holding is worth.
 *
 * Partners, where there are any, and selling the land sit below as levers.
 *
 * Every figure is the engine's own (saleProceedsToSeller, sellerCashAtClose,
 * contractNoiYr on asIfOwned at the price, capRateFor,
 * leaseholdQuote...). Every button is the store's own action.
 */
import { chargeLabel, fileDueOn } from "@/ui/loanCharges";
import { buyerFailed, cashWords, closing, closingFailed, closingFailedWhy, closingWords } from "@/ui/saleClose";
import { appraisal } from "@/ui/panels/shared";
import { openForTyping } from "@/ui/selectAll";
import { SalePayout } from "@/ui/panels/FundPayout";
import { fundLive, fundName, fundPart } from "@/ui/kit/Owner";
import { nativeReadsVersion } from "@/iface/runtime";
import { useMemo, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent, type KeyboardEvent as RKeyboardEvent } from "react";
import { useStore } from "@/state/store";
import type { GameState, Holding, SaleInstructions } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { asIfOwned, capRateFor, contractNoiYr, isLeasedFee, ownedContractNoiYr, cityAppraisal, physicalOcc } from "@/iface/gen/value";
import { GROUND_FMV_RESET_M, costPaid } from "@/shared/value";
import { counterFrom, quietFeeRate, saleClosesIntoExchange, saleExchangeLadder, saleProceedsToSeller, sellerCashAtClose } from "@/iface/gen/actions";
import { bestPlan } from "@/iface/gen/plans";
import { bestBidRange, streetBestBid } from "@/iface/gen/propmarket";
import { recordAfterSale } from "@/iface/gen/reputation";
import { soldAt } from "@/ui/soldAt";
import { holdVsSell } from "@/iface/gen/holdSell";
import { unitStatus } from "@/iface/gen/leasing";
import { fundableNow } from "@/iface/gen/credit";
import { buyoutCost } from "@/iface/gen/jv";
import { syndicateView } from "@/iface/gen/syndicate";
import { recapQuote } from "@/iface/gen/recap";
import { leaseholdQuote, landBuybackCost } from "@/iface/gen/leasehold";
import { LEASEHOLD_STEP } from "@/shared/leasehold";
import { counterPriceBounds, nicePriceStep } from "@/ui/priceBounds";
import { FirmLink } from "@/ui/FirmLink";
import { ExchangeNote, SaleAcceptConfirm, buyerRecord, exchangeLine, pricedBefore } from "@/ui/panels/SaleConfirm";
import { buyerPlanWords, lostBidWords } from "@/ui/panels/purchaseTerms";
import { capFirst, endStop, usd, usdExact } from "@/ui/format";
import { lenderValue, refiQuotes } from "@/iface/gen/debt";
import type { LeverKey } from "./read";
import { Lever, Acts, Choice, Short, type P } from "./Bench";
import { Kv, type KvRow } from "./Debt";
import { Gloss } from "@/ui/Glossary";
import { OnStage } from "./Stage";
import { LineChart } from "@/ui/Chart";
import { readThen, useNativeReads } from "@/state/nativeReads";

const pc = (x: number) => `${Math.round(x * 100)}%`;
const signedPct = (x: number, d = 1) => (Math.abs(x) < 0.0005 ? "0%" : `${x > 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%`);
const vsAp = (v: number, mid: number, word: Basis = "Appraisal") => (mid > 0 ? `${signedPct(Math.round((v / mid - 1) * 100) / 100, 0)} vs ${word.toLowerCase()}` : "appraised at $0");
/** What the file's value is: January's appraisal, or what the building cost until its first January (value.ts ownedHoldingValueFromRec). */
type Basis = "Appraisal" | "Cost";
const basisOf = (h: Holding): Basis => (h.yrApprY === undefined && costPaid(h) > 0 ? "Cost" : "Appraisal");
/** The appraisal's range, or the cost, which has none. */
const bandOf = (bbl: string, value: number, word: Basis) => (word === "Cost" ? { lo: value, mid: value, hi: value } : appraisal(bbl, value));
/** While the file carries the cost, the lender's appraisal, as the Debt panel has it. */
function lenderRow(game: GameState, parcels: ParcelTable, f: P["f"], word: Basis): KvRow[] {
  const v = word !== "Cost" ? 0 : f.h.loan ? lenderValue(game, f.rec, f.h, parcels) : refiQuotes(game, parcels, f.bbl).value;
  return v > 0 ? [["Lender's appraisal", usd(v)]] : [];
}
/** Months after a broker campaign is pulled before another can start (actions/sell.rs list_for_sale). */
const CAMPAIGN_REST_M = 3;
const signed = (v: number) => `${v < 0 ? "−" : ""}${usd(Math.abs(v))}`;

// ---------------------------------------------------------------- what the price buys

/** The yield a buyer reads off this price: your roll, re-assessed at the price (a sale reassesses). */
function capAt(game: GameState, parcels: ParcelTable, f: P["f"], price: number): { cap: number; noi: number; mkt: number | null } | null {
  const { rec, h, bbl } = f;
  if (price <= 0) return null;
  if (isLeasedFee(h)) {
    const noi = ownedContractNoiYr(game, parcels, h);
    return noi > 0 ? { cap: (noi / price) * 100, noi, mkt: null } : null;
  }
  if (rec.class === "land" || !rec.bldgArea) return null;
  const noi = contractNoiYr(rec, game.econ,
    asIfOwned(game, bbl, price, { roll: h.tenants, occ: h.occ, cond: h.condition, condIdx: h.condIdx, resRentPsf: h.resRentPsf }, rec),
    game.month);
  return { cap: (noi / price) * 100, noi, mkt: capRateFor(rec, game.econ, h.condition, h.condIdx) };
}


const pts = (x: number) => `${x > 0 ? "+" : "−"}${Math.abs(x).toFixed(1)}`;
/** What selling for this multiple does to the investor record, where it is a sale it reads, and the next multiple that counts for more. */
function recordRow(game: GameState, h: Holding, at: { put: number; mult: number } | null): KvRow[] {
  const r = at && recordAfterSale(game, h.bbl, Math.round(at.put), Math.round(at.put * at.mult));
  if (!r || r.after === r.score) return [];
  const by = r.after - r.score, band = game.reputation?.band ?? "Unknown";
  return [["Investor record", `${pts(by)} points${r.band === band ? `, stays ${band}` : `, falls to ${r.band}`}${r.next ? `. At ${r.next.mult.toFixed(2)}x, ${pts(r.next.after - r.score)}` : ""}`, by < 0 ? "pf-bad" : ""]];
}

/** The holding as if listed this way, so the fee is the one that process charges. */
const asMode = (h: Holding, mode: "marketed" | "quiet"): Holding => ({ ...h, sale: { ...(h.sale ?? { ask: 0, listedM: 0 }), mode } });

/** The lowest price that leaves its owners nothing to pay in at the closing (the cash at closing is rising in price). */
function chequeLine(game: GameState, parcels: ParcelTable, h: Holding, hi: number): number {
  const all = (px: number) => { const c = closing(game, parcels, h, px); return c.share >= 1 ? c.fund : c.you + c.fund; };
  if (all(0) >= 0) return 0;
  if (all(hi) < 0) return hi;
  let a = 0, b = hi;
  for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (all(m) < 0) a = m; else b = m; }
  return Math.round(b);
}

// ---------------------------------------------------------------- the price line

interface Handle { id: string; v: number; set: (n: number) => void; label: string; kind: "ask" | "take" | "pass" | "counter" }
interface Pin { id: string; v: number; label: string; kind: "bid" | "offer" | "dropped" | "ask" | "counter"; on?: boolean; onPick?: () => void }

/** "4.25m", "850k", "$4,250,000" → dollars; NaN when it is not a price. */
function parsePrice(t: string): number {
  const m = t.trim().toLowerCase().replace(/[$,\s]/g, "").match(/^(\d*\.?\d+)([km]?)$/);
  if (!m) return NaN;
  return Math.round(+m[1] * (m[2] === "m" ? 1e6 : m[2] === "k" ? 1e3 : 1));
}

/** A price typed or stepped: minus, the figure, plus. Never dragged. */
function PriceInput({ value, onChange, min, max, step, label }: { value: number; onChange: (n: number) => void; min: number; max: number; step: number; label: string }) {
  const [text, setText] = useState<string | null>(null);
  // a typed price past either end is pulled back to it, so say so
  const [moved, setMoved] = useState<string | null>(null);
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n / step) * step));
  const was = useRef(value);
  // (as it is typed, so the button beside it never holds a price the box no longer shows)
  const type = (t: string) => {
    setText(t);
    const n = parsePrice(t);
    if (!Number.isFinite(n)) { setMoved(null); onChange(was.current); return; }
    setMoved(n < min ? `Min ${usd(min)}` : n > max ? `Max ${usd(max)}` : null);
    onChange(Math.max(min, Math.min(max, n)));
  };
  return (
    <>
    <div className="pf-pin-in">
      <button type="button" className="btn btn-sm" aria-label={`${label}: lower`} disabled={value <= min} onClick={() => { setMoved(null); onChange(clamp(value - step)); }}>−</button>
      <input type="text" inputMode="decimal" aria-label={label} value={text ?? `$${value.toLocaleString("en-US")}`}
        onFocus={(e) => { was.current = value; setMoved(null); openForTyping(e.target, setText, String(value)); }}
        onChange={(e) => type(e.target.value)} onBlur={() => setText(null)}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { setText(null); setMoved(null); onChange(was.current); } }} />
      <button type="button" className="btn btn-sm" aria-label={`${label}: higher`} disabled={value >= max} onClick={() => { setMoved(null); onChange(clamp(value + step)); }}>+</button>
    </div>
    {moved && <div className="pf-lever-text pf-warn" role="status">{moved}</div>}
    </>
  );
}

/**
 * THE PRICE LINE. A scale of prices with everything about this sale placed on
 * it. Handles drag (or take the arrow keys); a click on the line moves the
 * first handle there. Pins are bids and offers, where they landed.
 */
function PriceLine({ min, max, step, band, word, cheque, handles, pins, marks }: {
  word: Basis;
  min: number; max: number; step: number; band: { lo: number; mid: number; hi: number }; cheque: number;
  handles: Handle[]; pins: Pin[]; marks?: { at: number; k: string }[];
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const span = Math.max(1, max - min);
  const pos = (v: number) => `${(Math.max(0, Math.min(1, (v - min) / span)) * 100).toFixed(2)}%`;
  const snap = (v: number) => Math.max(min, Math.min(max, Math.round(v / step) * step));
  const at = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return min;
    return snap(min + ((clientX - r.left) / Math.max(1, r.width)) * span);
  };
  const down = (hd: Handle) => (e: RPointerEvent<HTMLElement>) => {
    e.stopPropagation(); e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    setDrag(hd.id);
  };
  const move = (hd: Handle) => (e: RPointerEvent<HTMLElement>) => { if (drag === hd.id) hd.set(at(e.clientX)); };
  const up = (e: RPointerEvent<HTMLElement>) => { (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId); setDrag(null); };
  const key = (hd: Handle) => (e: RKeyboardEvent) => {
    const big = e.shiftKey ? 10 : 1;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") { hd.set(snap(hd.v - step * big)); e.preventDefault(); }
    if (e.key === "ArrowRight" || e.key === "ArrowUp") { hd.set(snap(hd.v + step * big)); e.preventDefault(); }
  };
  const first = handles.find((x) => x.kind === "ask");
  // the two limits' labels run away from each other, so they never cover one another
  const labelSide = (hd: Handle) => {
    const at = (hd.v - min) / span;
    return hd.kind === "take" && at < 0.75 ? { left: 0, transform: "none" }
      : hd.kind === "pass" && at > 0.2 ? { left: "100%", transform: "translateX(-100%)" } : undefined;
  };
  return (
    <div className="pf-pl">
      {/* near the right end a pin's label runs to its left, so it stays inside the panel */}
      <div className="pf-pl-pins" style={pins.length ? undefined : { height: 4 }}>
        {pins.map((p) => (
          <button key={p.id} type="button" className={`pf-pl-pin pf-pl-${p.kind}` + (p.on ? " on" : "")} style={{ left: pos(p.v) }}
            aria-label={`${p.label}, ${usd(p.v)}`} onClick={p.onPick}>
            {p.on && <span style={(p.v - min) / span > 0.75 ? { transform: "rotate(45deg) translateX(calc(-100% - 20px))" } : undefined}>{p.label}</span>}
          </button>
        ))}
      </div>
      <div className={"pf-pl-track" + (handles.some((x) => x.kind === "take" || x.kind === "pass") ? " pf-pl-two" : "")} ref={ref} onPointerDown={(e) => { if (first) { first.set(at(e.clientX)); } }}>
        {cheque > min && <i className="pf-pl-cheque" style={{ width: pos(cheque) }} />}
        <i className="pf-pl-band" style={{ left: pos(band.lo), width: `calc(${pos(band.hi)} - ${pos(band.lo)})` }} />
        <b className="pf-pl-mid" style={{ left: pos(band.mid) }} />
        {handles.map((hd) => (
          <span key={hd.id} role="slider" tabIndex={0} aria-label={hd.label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={hd.v} aria-valuetext={usd(hd.v)}
            className={`pf-pl-h pf-pl-h-${hd.kind}` + (drag === hd.id ? " drag" : "")} style={{ left: pos(hd.v) }}
            onPointerDown={down(hd)} onPointerMove={move(hd)} onPointerUp={up} onPointerCancel={up} onKeyDown={key(hd)}>
            <em style={labelSide(hd)}>{hd.label}</em>
          </span>
        ))}
      </div>
      <div className="pf-pl-axis">
        <span>{usd(min)}</span>
        <span style={{ left: pos(band.mid) }} className="pf-pl-axis-mid">{word} {usd(band.mid)}</span>
        <span>{usd(max)}</span>
      </div>
      <div className="pf-dim pf-lever-text">{word === "Cost" || !(band.hi > 0) ? "" : `Appraisal range ${usd(band.lo)} to ${usd(band.hi)}.`}{cheque > min ? ` Below ${usd(cheque)} you owe cash at closing.` : ""}</div>
      {marks && marks.length > 0 && first && (
        <div className="pf-amt-marks">
          {marks.map((m) => (
            <button key={m.k} type="button" className={"pf-amt-mark" + (Math.abs(first.v - m.at) < step ? " on" : "")} onClick={() => first.set(snap(m.at))}>{m.k}</button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- what reaches you, at every price

/**
 * CASH AT CLOSING AT EACH PRICE, on the stage, yours and the fund's: swept across the
 * price line's own range, so the line above and the curve below read the same
 * prices left to right. Below zero the closing asks you for a cheque.
 */
function NetCurve({ game, parcels, h, lo, hi, at, atLabel }: { game: GameState; parcels: ParcelTable; h: Holding; lo: number; hi: number; at: number; atLabel: string }) {
  useNativeReads();
  const N = 41;
  const prices = useMemo(() => Array.from({ length: N }, (_, i) => lo + ((hi - lo) * i) / (N - 1)), [nativeReadsVersion(), lo, hi]);
  const all = useMemo(() => prices.map((px) => closing(game, parcels, h, px)), [nativeReadsVersion(), game, parcels, h, prices]);
  const here = closing(game, parcels, h, at), fund = here.share > 0;
  // a fund's own building leaves you only your tax: its line is the fund's
  const series = [
    ...(fund ? [{ label: `${here.name} gets`, color: "var(--teal)", pts: all.map((c) => c.fund) }] : []),
    ...(here.share < 1 ? [{ label: "Cash to you", color: fund ? "var(--text)" : "var(--teal)", pts: all.map((c) => c.you) }] : []),
  ];
  return (
    <div className="pf-net">
      <div className="pf-net-h">
        <span>{fund ? "Net by price" : "Net to you by price"}</span>
        <span>{atLabel} {usd(at)}, <b className={here.you < 0 && here.share < 1 ? "pf-bad" : ""}>{closingWords(here, cashWords)}</b></span>
      </div>
      <LineChart height={170} split={hi > lo ? ((at - lo) / (hi - lo)) * (N - 1) : undefined} series={series}
        bands={series.some((x) => x.pts.some((v) => v < 0)) ? [{ at: 0, label: fund ? "Owed below $0" : "You owe below $0" }] : []}
        yFmt={(v) => usd(v)} xLabels={[usd(lo), usd(hi)]} xAt={(i) => `at ${usd(prices[i])}`} />
    </div>
  );
}

// ---------------------------------------------------------------- where the price goes

/**
 * The price less costs of sale, the lender, tax and partners, beside the same
 * building held (engine/holdSell.ts). `h` is the holding as the sale would run.
 */
function Proceeds({ game, parcels, f, h, price }: { game: GameState; parcels: ParcelTable; f: P["f"]; h: Holding; price: number }) {
  useNativeReads();
  const p = saleProceedsToSeller(game, parcels, h, price);
  const yours = sellerCashAtClose(game, parcels, h, price);
  const exchange = saleClosesIntoExchange(game, h, p.tax);
  const v = useMemo(() => { try { return holdVsSell(game, parcels, f.rec, h, price); } catch { return null; } }, [nativeReadsVersion(), game, parcels, f.rec, h, price]);
  // (with a fund in it the hold column would set the whole building against your slice)
  const hold = v && v.keep > 0 && price > 0 && !(fundPart(game, h) > 0) ? v : null;
  const costs = price - p.net;
  const lender = p.loanPayoff + p.kick + p.breakFee + p.release;
  const c = closing(game, parcels, h, price), fund = c.share > 0;
  const others = Math.max(0, price - costs - lender - p.deposits - p.bills - (exchange ? 0 : p.tax) - Math.max(0, yours));
  const rows = ([
    [hold ? "Price, hold value" : "Price", price, hold?.keep ?? 0],
    ["Selling costs", -costs, 0],
    ["Loan payoff", -p.loanPayoff, -(hold?.debt ?? 0)],
    [chargeLabel(p.breakFee, fileDueOn(h)), -p.breakFee, 0],
    ["Lender profit share", -p.kick, 0],
    ["Facility release premium", -p.release, 0],
    ["Tenant deposits", -p.deposits, -p.deposits],
    ["Unpaid leasing bills", -p.bills, -p.bills],
    [`Tax on ${usd(p.gain)} gain`, exchange ? 0 : -p.tax, 0],
    ["Partners' share", fund ? 0 : -others, 0],
  ] as [string, number, number][]).filter(([, a, b]) => Math.abs(a) >= 1 || (hold && Math.abs(b) >= 1));
  const cell = (x: number) => (Math.abs(x) >= 1 ? signed(x) : "");
  // WHAT COMES BACK OF WHAT WENT IN (first time player 14: "+3%" on the building, 0.66 of the money put in returned)
  const back = useMemo(() => soldAt(game, parcels, h, price), [nativeReadsVersion(), game, parcels, h, price]);
  return (
    <>
      <table className="tb">
        <thead><tr><th>Proceeds</th><th className="n">Sell at {usd(price)}</th>{hold && <th className="n">Hold</th>}</tr></thead>
        <tbody>{rows.map(([k, a, b]) => <tr key={k}><td>{k}</td><td className="n">{cell(a)}</td>{hold && <td className="n">{cell(b)}</td>}</tr>)}</tbody>
        <tfoot>
          <tr><td>{yours < 0 ? (c.share >= 1 ? "Your tax" : "You owe at closing") : "Net to you"}</td><td className={"n" + (yours < 0 ? " pf-bad" : "")}>{usd(Math.abs(yours))}</td>{hold && <td className="n">{signed(hold.keepEquity)}</td>}</tr>
          {fund && <tr><td>{c.name}, {pc(c.share)}</td><td className={"n" + (c.fund < 0 ? " pf-bad" : "")}>{usd(c.fund)}</td></tr>}
          {back && <tr><td>Equity invested</td><td className="n">{usd(back.put)}</td>{hold && <td />}</tr>}
          {back && <tr><td><Gloss term="equity multiple">Equity multiple</Gloss>, before tax</td><td className={"n" + (back.mult < 1 ? " pf-bad" : "")}>{back.mult.toFixed(2)}x</td>{hold && <td />}</tr>}
          {recordRow(game, h, back).map(([k, v, tone]) => <tr key="record"><td>{k}</td><td className={`n ${tone ?? ""}`}>{v}</td>{hold && <td />}</tr>)}
          {hold && !hold.shared && <tr><td>Hold less sell</td><td /><td className="n">{signed(hold.edge)}</td></tr>}
        </tfoot>
      </table>
      {p.forgiven > 0 && <div className="pf-fx-note">Lender writes off {usd(p.forgiven)}.</div>}
      {hold?.shared && <div className="pf-fx-note">Sell is your share. Hold is the whole building.</div>}
      <SalePayout game={game} parcels={parcels} h={h} price={price} />
      <ExchangeNote className="pf-fx-note" line={exchangeLine(game, parcels, h, price)} />
      {exchange && <details className="more-fold"><summary>Tax by what you buy</summary><ExchangeLadder game={game} parcels={parcels} h={h} price={price} /></details>}
    </>
  );
}

/** Two dials for the broker: accept anything at or over, decline anything under. Off by default. */
function useInstructions(start: SaleInstructions | undefined, ask: number, mid: number) {
  const [take, setTake] = useState<number | null>(start?.acceptAtOrAbove ?? null);
  const [pass, setPass] = useState<number | null>(start?.declineBelow ?? null);
  const ins: SaleInstructions | null = take === null && pass === null ? null
    : { ...(take !== null ? { acceptAtOrAbove: take } : {}), ...(pass !== null ? { declineBelow: pass } : {}) };
  const bad = take !== null && pass !== null && pass > take;
  const toggles = (
    <div className="pf-ins">
      <span>Broker limits</span>
      <button type="button" className={"pf-amt-mark" + (take !== null ? " on" : "")} aria-pressed={take !== null}
        onClick={() => setTake(take === null ? Math.round(Math.max(ask, mid) * 1.05) : null)}>Auto-accept</button>
      <button type="button" className={"pf-amt-mark" + (pass !== null ? " on" : "")} aria-pressed={pass !== null}
        onClick={() => setPass(pass === null ? Math.round(Math.min(ask, mid) * 0.9) : null)}>Auto-decline</button>
      {take !== null && <span>Accepts unless you would owe cash.</span>}
      {bad && <span className="pf-bad">Decline limit is above the accept limit.</span>}
    </div>
  );
  const handles: Handle[] = [
    ...(take !== null ? [{ id: "take", v: take, set: setTake, label: `Accept from ${usd(take)}`, kind: "take" as const }] : []),
    ...(pass !== null ? [{ id: "pass", v: pass, set: setPass, label: `Decline under ${usd(pass)}`, kind: "pass" as const }] : []),
  ];
  const same = (start?.acceptAtOrAbove ?? null) === take && (start?.declineBelow ?? null) === pass;
  return { ins, bad, toggles, handles, same };
}

// ---------------------------------------------------------------- price it and list it

function PriceStep({ f, game, parcels, value }: P & { value: number }) {
  useNativeReads();
  const { h, bbl } = f;
  const word = basisOf(h), ap = bandOf(bbl, value, word);
  const mid = ap.mid;
  const cap0 = capAt(game, parcels, f, Math.max(mid, nicePriceStep(mid)));   // (a leasehold can be appraised at $0)
  // the line reaches what the income is worth at this building's market cap, not just 1.4x a deliberately low appraisal
  const incomeVal = cap0 && cap0.mkt ? cap0.noi / (cap0.mkt / 100) : 0;
  const step = nicePriceStep(mid);
  // (the appraisal until you name a price: kept from the first draw, before the engine had answered, it was $0)
  const [named, setAsk] = useState<number | null>(null);
  const ask = named ?? Math.max(step, Math.round(mid / step) * step);
  // the line runs to double the appraisal (owner, 2026-12-07) and stretches to any price you name: an ask is the seller's to
  // name, and buyers answer it
  const hi = Math.round(Math.max(mid * 2, incomeVal * 1.3, ask * 1.1));
  const lo = Math.round(Math.min(mid * 0.6, ask * 0.9));
  const [picked, setMode] = useState<"marketed" | "quiet">("marketed");
  // a campaign you pulled keeps the brokers away for three months; the quiet way stays open
  const campaignFrom = h.lastCampaignM !== undefined ? h.lastCampaignM + CAMPAIGN_REST_M : 0;
  const resting = game.month < campaignFrom;
  const mode = resting ? "quiet" : picked;
  const I = useInstructions(undefined, ask, mid);
  const cheque = useMemo(() => chequeLine(game, parcels, asMode(h, mode), hi), [nativeReadsVersion(), game, parcels, h, mode, hi]);
  const c = capAt(game, parcels, f, ask);
  // THE BROKER'S ESTIMATE: the best bid a call for offers would bring today at the appraisal (sales.rs best_bid_today).
  const best = useMemo(() => (mid > 0 && f.built && !isLeasedFee(h) ? streetBestBid(game, parcels, f.rec, { bbl, ask: mid, cond: h.condition, condIdx: h.condIdx }) : null), [nativeReadsVersion(), game, parcels, f.rec, f.built, bbl, mid, h.condition, h.condIdx]);
  const range = best ? bestBidRange(best) : null;
  const atBest = useMemo(() => (best ? soldAt(game, parcels, asMode(h, mode), best) : null), [nativeReadsVersion(), game, parcels, h, mode, best]);
  const qf = quietFeeRate(game);
  const fee = (m: "marketed" | "quiet") => Math.round(ask * (m === "marketed" ? 0.025 : qf));
  const hm = asMode(h, mode);
  // what the estimate and the cap rate are made of, one click away
  const more: KvRow[] = [
    ...(range && range.hi > range.lo ? [["Usual range of best bids", `${usd(range.lo)} to ${usd(range.hi)}`] as KvRow] : []),
    ...(atBest ? [["Equity multiple at the best bid", `${atBest.mult.toFixed(2)}x`, atBest.mult < 1 ? "pf-bad" : ""] as KvRow, ...recordRow(game, h, atBest).map(([, v, tone]): KvRow => ["Investor record at the best bid", v, tone])] : []),
    ...(c ? [
      [<Gloss term="going-in cap">Going-in cap</Gloss>, `${c.noi > 0 ? `${c.cap.toFixed(2)}%` : "None"}${c.mkt !== null ? `, market ${c.mkt.toFixed(2)}%` : ""}`],
      [isLeasedFee(h) ? "Ground rent" : "NOI, taxes reset at sale", signed(c.noi), c.noi < 0 ? "pf-bad" : ""],
    ] as KvRow[] : []),
  ];
  return (
    <>
      <OnStage title="Price">
        <PriceLine min={lo} max={hi} step={step} band={ap} word={word} cheque={cheque} pins={[]}
          handles={[{ id: "ask", v: ask, set: setAsk, label: `Ask ${usd(ask)}`, kind: "ask" }, ...I.handles]}
          marks={[
            { at: mid * 0.92, k: "−8%" }, { at: mid, k: word }, { at: mid * 1.15, k: "+15%" },
            ...(incomeVal > mid * 1.2 ? [{ at: incomeVal, k: "Market cap" }] : []),
          ]} />
        <NetCurve game={game} parcels={parcels} h={hm} lo={lo} hi={hi} at={ask} atLabel="At" />
      </OnStage>
      <div className="pf-sub-h">Asking price</div>
      <PriceInput label="Asking price" value={ask} onChange={setAsk} min={step} max={Infinity} step={step} />
      <Kv rows={[
        [`vs ${word.toLowerCase()}`, mid > 0 ? signedPct(Math.round((ask / mid - 1) * 100) / 100, 0) : "Appraised at $0"],
        ...lenderRow(game, parcels, f, word),
        ...(best !== null ? [["Best bid, broker's estimate", best > 0 ? `${usd(best)}, ${vsAp(best, mid, word)}` : "None today", best < mid * 0.95 ? "pf-warn" : ""] as KvRow] : []),
      ]} />
      <div className="pf-choices pf-two">
        <Choice on={mode === "marketed"} now={false} label="Marketed" right={`${usd(fee("marketed"))} fee`}
          blurb={resting ? `Available ${monthLabel(campaignFrom)}. Last campaign ended ${monthLabel(h.lastCampaignM!)}.` : "Shown to every buyer. Closes 2 mo after you accept."} onPick={() => { if (!resting) setMode("marketed"); }} />
        <Choice on={mode === "quiet"} now={false} label="Off market" right={qf <= 0.0001 ? "No fee" : `${usd(fee("quiet"))} fee`}
          blurb="One buyer at a time." onPick={() => setMode("quiet")} />
      </div>
      <Proceeds game={game} parcels={parcels} f={f} h={hm} price={ask} />
      {more.length > 0 && <details className="more-fold"><summary>Broker's estimate and cap rate</summary><Kv rows={more} /></details>}
      {I.toggles}
      <Acts>
        <button type="button" className="btn btn-sm btn-sell" disabled={I.bad}
          onClick={() => useStore.getState().listSale(bbl, ask, mode, I.ins ?? undefined)}>
          List at {usd(ask)}
        </button>
      </Acts>
    </>
  );
}

// ---------------------------------------------------------------- listed

function ListedStep({ f, game, parcels, value }: P & { value: number }) {
  useNativeReads();
  const { h, bbl } = f;
  const sale = h.sale!;
  const st = useStore.getState();
  const word = basisOf(h), ap = bandOf(bbl, value, word);
  const mid = ap.mid;
  const step = nicePriceStep(mid);
  // the ask is changed only in its own box (AskBox), never from the line
  const [askOpen, setAskOpen] = useState(false);
  const [ask, setAsk] = useState(sale.ask);
  const I = useInstructions(sale.instructions, sale.ask, mid);
  const bids = sale.bids ?? [];
  const live = bids.filter((b) => !b.dropped);
  const offer = sale.offer;
  const contract = !!offer?.contract && !offer.held;
  const [sel, setSel] = useState<number | null>(null);
  const [counterPx, setCounterPx] = useState<number | null>(null);
  const openCounter = (their: number) => (counterPx === null ? readThen(() => counterFrom(sale.ask, their), setCounterPx) : setCounterPx(null));
  const [confirm, setConfirm] = useState<null | { bid?: number }>(null);
  const top = Math.max(sale.ask, ...bids.map((b) => b.price), offer?.price ?? 0);
  const hi = Math.round(Math.max(mid * 2, top * 1.12));
  const lo = Math.round(Math.min(mid * 0.6, ...bids.map((b) => b.price * 0.95), (offer?.price ?? mid) * 0.95));
  const cheque = useMemo(() => chequeLine(game, parcels, h, hi), [nativeReadsVersion(), game, parcels, h, hi]);
  const planOf = (firmId?: string) => {
    const r = firmId ? game.rivals?.find((x) => x.id === firmId) : undefined;
    // read today, so the return it would ask for now is left off: it is not the one it bid on
    return r ? (bestPlan(game, parcels, r, f.rec)?.label ?? "").split(" · ")[0] : "";
  };
  // the price under study: the counter being written, else the picked bid, else the offer, else the ask
  const focus = counterPx !== null ? counterPx : sel !== null && bids[sel] ? bids[sel].price : offer ? offer.price : sale.ask;
  const pins: Pin[] = [
    { id: "ask", v: askOpen ? ask : sale.ask, label: askOpen && ask !== sale.ask ? `New ask ${usd(ask)}` : `Ask ${usd(sale.ask)}`, kind: "ask", on: askOpen },
    ...(counterPx !== null ? [{ id: "counter", v: counterPx, label: `Counter ${usd(counterPx)}`, kind: "counter" as const, on: true }] : []),
    ...bids.map((b, i) => ({ id: `b${i}`, v: b.price, label: b.name, kind: (b.dropped ? "dropped" : "bid") as Pin["kind"], on: sel === i && counterPx === null, onPick: () => { setSel(sel === i ? null : i); setCounterPx(null); } })),
    ...(offer ? [{ id: "offer", v: offer.price, label: offer.from ?? "Offer", kind: "offer" as const, on: sel === null && counterPx === null }] : []),
  ];
  const closeNet = (px: number) => closing(game, parcels, h, px);
  const c = offer ? capAt(game, parcels, f, offer.price) : null;
  const u = offer && f.built ? unitStatus(f.rec, h, game.month) : null;
  const occ = offer && f.built ? physicalOcc(f.rec, h) : null;
  // a counter sits above the number it answers
  const cb = (px: number) => { const b = counterPriceBounds(px, mid); return { ...b, min: Math.max(b.min, px + b.step) }; };
  // one counter a month to each buyer; a best and final is final, and a retrade or an agreed number stands
  const canCounter = sel !== null
    ? !!bids[sel] && !bids[sel].dropped && bids[sel].counterM !== game.month && (sale.round ?? 0) === 0
    : !!offer && !offer.countered && !offer.contract && !offer.retrade && offer.counterM !== game.month;
  // only the broker's instructions drag on the line once listed: no ask handle, so a click on the line moves nothing
  const handles: Handle[] = sale.unsolicited ? [] : I.handles;
  const counterBox = (to: string, their: number) => counterPx !== null && canCounter && (
    <CounterBox to={to} their={their} ask={sale.ask} mid={mid} midName={word.toLowerCase()} value={counterPx} bounds={cb(their)} net={closingWords(closeNet(counterPx), cashWords)}
      onChange={setCounterPx} onCancel={() => setCounterPx(null)}
      onSend={() => { if (sel !== null) st.counterBid(bbl, sel, counterPx); else st.counterSale(bbl, counterPx); setCounterPx(null); }} />
  );
  return (
    <>
      {confirm && (() => {
        const px = confirm.bid !== undefined ? bids[confirm.bid].price : offer!.price;
        return (
          <SaleAcceptConfirm address={parcels[bbl]?.address ?? bbl} price={px} close={closeNet(px)} pricedM={confirm.bid !== undefined ? pricedBefore(game, bids[confirm.bid]) : undefined} record={buyerRecord(game, confirm.bid !== undefined ? bids[confirm.bid].firmId : offer!.firmId)} exchangeNote={exchangeLine(game, parcels, h, px)}
            contract={confirm.bid !== undefined} onCancel={() => setConfirm(null)}
            onConfirm={() => {
              if (confirm.bid !== undefined) st.takeBid(bbl, confirm.bid, bids[confirm.bid]?.name);
              else st.acceptOffer(bbl);
              setConfirm(null); setSel(null);
            }} />
        );
      })()}
      <OnStage title="Price">
        <PriceLine min={lo} max={hi} step={step} band={ap} word={word} cheque={cheque} pins={pins} handles={handles} />
        <NetCurve game={game} parcels={parcels} h={h} lo={lo} hi={hi} at={focus}
          atLabel={counterPx !== null ? "Counter" : sel !== null && bids[sel] ? `${bids[sel].name}` : offer ? "Offer" : "Ask"} />
      </OnStage>
      <Kv rows={[
        ["Asking price", <><b>{usd(sale.ask)}</b>, {vsAp(sale.ask, mid, word)}</>],
        ...lenderRow(game, parcels, f, word),
        ["Listed", `${sale.unsolicited ? "Unsolicited offer" : sale.mode === "marketed" ? "Marketed" : "Off market"}, ${monthLabel(sale.listedM)}`],
        ...(sale.callM !== undefined && !live.length && !sale.offer?.contract ? [["Bids due", monthLabel(sale.callM)] as KvRow] : []),
      ]} />

      {/* THE BIDS: everybody who turned up, at once. Pick one to study it on the line and in the bar. */}
      {bids.length > 0 && (
        <div className="pf-bids">
          {mid > 0 && <div className="pf-dim pf-lever-text">Bids vs {word.toLowerCase()}</div>}
          {bids.map((b, i) => (
            <div key={b.name + i} className={"pf-bid" + (b.dropped ? " pf-dim" : "") + (sel === i ? " on" : "")}>
              <button type="button" className="pf-bid-main" onClick={() => { setSel(sel === i ? null : i); setCounterPx(null); }}>
                <b>{b.name}</b>
                <span className="pf-mono">{usdExact(b.price)}</span>
                <em>{mid > 0 ? `${b.price >= mid ? "+" : "−"}${Math.abs(Math.round((b.price / mid - 1) * 100))}%` : ""}</em>
                <span className="pf-bid-note">{b.dropped ? lostBidWords(b.note) : [buyerPlanWords(b.plan || planOf(b.firmId), f.rec.class === "land"), b.note, buyerRecord(game, b.firmId), b.expiresM !== undefined ? `Good to ${monthLabel(b.expiresM)}, or until it spends the money elsewhere.` : ""].filter(Boolean).join(" ")}</span>
              </button>
              {sel === i && !b.dropped && (
                <div className="pf-bid-acts">
                  <FirmLink name={b.name} id={b.firmId} />
                  <button type="button" className="btn btn-sm btn-buy" onClick={() => setConfirm({ bid: i })}>Accept {usdExact(b.price)}, {closingWords(closeNet(b.price), cashWords)}</button>
                  {canCounter && <button type="button" className={"btn btn-sm" + (counterPx !== null ? " on" : "")} onClick={() => openCounter(b.price)}>{counterPx === null ? "Counter…" : "Close counter"}</button>}
                </div>
              )}
              {sel === i && !b.dropped && counterBox(b.name, b.price)}
            </div>
          ))}
          {(sale.round ?? 0) === 0 && live.length > 1 && (
            <Acts><button type="button" className="btn btn-sm" onClick={() => st.runBestAndFinal(bbl)}>Best and final, top {Math.min(3, live.length)}</button></Acts>
          )}
          {(sale.round ?? 0) === 0 && live.length > 1 && <div className="pf-fx-note">One last round. Bidders may raise, hold or drop. No counters after.</div>}
          {(sale.round ?? 0) > 0 && <div className="pf-fx-note">Final round over, no counters. After you accept, the buyer can still retrade or withdraw.</div>}
        </div>
      )}

      {/* THE OFFER ON THE TABLE (or the contract) */}
      {offer && sel === null && (
        <div className={"pf-offer" + (offer.retrade ? " pf-offer-retrade" : "")}>
          <div className="pf-offer-h">
            <span>{buyerFailed(game, offer) ? "Buyer failed, sale is off" : closingFailed(offer) ? "Closing failed" : offer.retrade ? "Retrade" : contract ? "Under contract" : "Offer"}{offer.from ? <>, <FirmLink name={offer.from} id={offer.firmId} /></> : null}</span>
            <b>{usdExact(offer.price)}</b>
          </div>
          <div className="pf-fx-note">
            {offer.retrade ? `${offer.retrade[0].toUpperCase()}${offer.retrade.slice(1)}. ${buyerRecord(game, offer.firmId)} ` : ""}{buyerFailed(game, offer) ? "" : closingFailed(offer) ? `${closingFailedWhy(offer)} The contract ends after ${monthLabel(offer.expiresM)}.` : contract ? `Closes ${monthLabel(offer.expiresM)}.` : `Respond by ${monthLabel(offer.expiresM)}.`}
            {offer.cover ? ` Next best bid ${usd(offer.cover.price)}, ${endStop(offer.cover.from)}` : ""}
          </div>
          <Kv rows={[
            ...(c ? [[<Gloss term="going-in cap">Going-in cap</Gloss>, `${c.noi > 0 ? `${c.cap.toFixed(2)}%` : "None"}${c.mkt !== null ? `, market ${c.mkt.toFixed(2)}%` : ""}`, offer.price < mid * 0.95 ? "pf-bad" : ""] as KvRow] : []),
            ["vs ask", signedPct(offer.price / sale.ask - 1), offer.price < sale.ask * 0.92 ? "pf-bad" : ""],
            ...(occ !== null && u ? [["Leased", `${pc(occ)}, ${u.leased} of ${u.total} spaces`] as KvRow] : []),
          ]} />
        </div>
      )}

      {offer && sel === null && buyerFailed(game, offer) && (
        <Acts><button type="button" className="btn btn-sm btn-buy" onClick={() => st.dropFailedBuyer(bbl)}>{sale.unsolicited ? "Clear" : "Relist"}</button></Acts>
      )}
      {offer && sel === null && !buyerFailed(game, offer) && (
        <Acts>
          <button type="button" className="btn btn-sm btn-buy" onClick={() => setConfirm({})}>{offer.contract ? "Close now" : `Accept ${usdExact(offer.price)}`}, {closingWords(closeNet(offer.price), cashWords)}</button>
          {!contract && <button type="button" className="btn btn-sm" onClick={() => (closingFailed(offer) ? st.dropFailedBuyer(bbl) : st.declineOffer(bbl))}>{closingFailed(offer) ? "End the contract" : "Decline"}</button>}
          {canCounter && <button type="button" className={"btn btn-sm" + (counterPx !== null ? " on" : "")} onClick={() => openCounter(offer.price)}>{counterPx === null ? "Counter…" : "Close counter"}</button>}
        </Acts>
      )}
      {offer && sel === null && !buyerFailed(game, offer) && counterBox(offer.from ?? "the buyer", offer.price)}

      <Proceeds game={game} parcels={parcels} f={f} h={h} price={focus} />

      {!contract && (
        <div className="pf-listing-acts">
          {!sale.unsolicited && I.toggles}
          {askOpen && (
            <div className="pf-askbox">
              <div className="pf-askbox-h"><b>New ask</b><span className="pf-dim">{vsAp(ask, mid, word)}</span></div>
              <PriceInput label="New asking price" value={ask} onChange={setAsk} min={step} max={Infinity} step={step} />
              <div className="pf-amt-marks">
                {[{ k: word, v: mid }, { k: "−5%", v: sale.ask * 0.95 }, { k: "−10%", v: sale.ask * 0.9 }, { k: "+5%", v: sale.ask * 1.05 }].map((m) => (
                  <button key={m.k} type="button" className={"pf-amt-mark" + (Math.abs(ask - Math.round(m.v / step) * step) < step / 2 ? " on" : "")} onClick={() => setAsk(Math.round(m.v / step) * step)}>{m.k}</button>
                ))}
              </div>
              {ask !== sale.ask && <div className="pf-fx-note">{ask < sale.ask ? "Draws offers, and signals a motivated seller." : "A higher ask loses buyers."}</div>}
              <Acts>
                <button type="button" className="btn btn-sm btn-buy" disabled={ask === sale.ask} onClick={() => { st.reprice(bbl, ask); setAskOpen(false); }}>
                  {ask === sale.ask ? "Change price" : `${ask < sale.ask ? "Cut" : "Raise"} the price to ${usd(ask)}`}
                </button>
                <button type="button" className="btn btn-sm" onClick={() => { setAsk(sale.ask); setAskOpen(false); }}>Cancel</button>
              </Acts>
            </div>
          )}
          <Acts>
            {!askOpen && <button type="button" className="btn btn-sm" onClick={() => { setAsk(sale.ask); setAskOpen(true); }}>Change the asking price</button>}
            {!sale.unsolicited && !I.same && (
              <button type="button" className="btn btn-sm" disabled={I.bad} onClick={() => st.setSaleInstructions(bbl, I.ins)}>
                {I.ins ? "Save limits" : "Remove limits"}
              </button>
            )}
            <button type="button" className="btn btn-sm btn-sell" onClick={() => st.delistSale(bbl)}>Delist</button>
          </Acts>
          {!sale.unsolicited && (sale.mode === "marketed" || live.length > 0 || !!offer) && (
            <div className="pf-fx-note">Delisting{live.length > 0 ? " loses the bids" : offer ? " loses the offer" : ""}{sale.mode === "marketed" ? `${live.length > 0 || offer ? " and" : ""} bars a new campaign for ${CAMPAIGN_REST_M} mo` : ""}.</div>
          )}
        </div>
      )}
    </>
  );
}

/**
 * A COUNTER, WRITTEN WHERE THE OFFER IS. Its own number (typed or stepped),
 * quick picks between their price and your ask, what it nets you, and Send.
 * Your asking price is not touched. A package's counters are written here too
 * (panels/PackageBids.tsx); on a bid you did not ask for there is no `ask`.
 */
export function CounterBox({ to, their, ask, mid, midName = "appraisal", value, bounds, net, rule = "One counter a month. They may raise, hold or walk.", onChange, onSend, onCancel }: {
  to: string; their: number; ask?: number; mid: number; midName?: string; value: number; bounds: { min: number; max: number; typedMax: number; step: number };
  /** What reaches you at the counter, in words. */
  net: string; rule?: string;
  onChange: (n: number) => void; onSend: () => void; onCancel: () => void;
}) {
  const step = bounds.step;
  const snap = (v: number) => Math.max(bounds.min, v === ask ? ask : Math.round(v / step) * step);
  const picks = [
    ...(ask !== undefined && ask > their ? [{ k: `Ask ${usd(ask)}`, v: ask }, { k: "Midpoint", v: (ask + their) / 2 }] : []),
    { k: "+2%", v: their * 1.02 }, { k: "+5%", v: their * 1.05 },
    ...(mid > their ? [{ k: `${capFirst(midName)} ${usd(mid)}`, v: mid }] : []),
  ];
  return (
    <div className="pf-counterbox">
      <div className="pf-askbox-h"><b>Counter to {to}</b><span className="pf-dim">bid {usdExact(their)}{ask !== undefined && `, ask ${usdExact(ask)}`}</span></div>
      <PriceInput label="Counter price" value={value} onChange={onChange} min={bounds.min} max={bounds.typedMax} step={step} />
      <div className="pf-amt-marks">
        {picks.map((m) => (
          <button key={m.k} type="button" className={"pf-amt-mark" + (value === snap(m.v) ? " on" : "")} onClick={() => onChange(snap(m.v))}>{m.k}</button>
        ))}
      </div>
      <div className="pf-fx-note">{`${signedPct(value / their - 1)} vs bid${ask === undefined ? "" : `, ${signedPct(value / ask - 1)} vs ask`}. ${capFirst(net)} at closing. ${rule}`}</div>
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" onClick={onSend}>Send counter, {usdExact(value)}</button>
        <button type="button" className="btn btn-sm" onClick={onCancel}>Cancel</button>
      </Acts>
    </div>
  );
}

// ---------------------------------------------------------------- side levers: the partners, the land

function PartnerLever({ f, game, parcels }: P) {
  useNativeReads();
  const { h, bbl } = f;
  const room = fundableNow(game, parcels);
  const syn = syndicateView(game, parcels, bbl);
  if (syn) {
    const q = recapQuote(game, parcels, bbl);
    return (
      <>
        <Kv head={syn.investor} rows={[
          ["Formed", monthLabel(syn.formedM)],
          [<><Gloss term="LP">LP</Gloss> capital called</>, `${usd(syn.lpCalled)} of ${usd(syn.lpCommit)}`],
          ["LP distributions", usd(syn.lpDist)],
          [<><Gloss term="preferred return">Preferred return</Gloss> {pc(syn.pref)}</>, syn.owedAtPref <= 0 ? "Paid" : `${usd(syn.owedAtPref)} owed`],
          [<><Gloss term="promote">Promote</Gloss> {pc(syn.promote)} over {pc(syn.hurdle)}</>, syn.owedAtHurdle <= 0 ? "Earned" : `${usd(syn.owedAtHurdle)} to hurdle`],
          ["Equity, yours", `${usd(syn.yours)} of ${usd(syn.equity)}`],
          ["Equity, LPs", usd(syn.theirs)],
          ...(q.ok ? [["Buyout appraisal", usd(q.appraisal)] as KvRow] : []),
          ...(syn.flags.length ? [["Warnings", syn.flags.join(", "), "pf-bad"] as KvRow] : []),
        ]} />
        {q.ok && <Short need={q.total} have={room} />}
        {q.ok ? (
          <Acts>
            <button type="button" className="btn btn-sm btn-buy" disabled={room < q.total}
              onClick={() => useStore.getState().recapBuyout(bbl)}>Buy out LPs, {usd(q.total)}</button>
          </Acts>
        ) : <div className="pf-lever-text pf-dim">No buyout: {q.why}</div>}
      </>
    );
  }
  if (h.fundShare && game.fund && !game.fund.settled) {
    const fp = Math.round(h.fundShare * 100);
    return <div className="pf-lever-text">Fund owns {fp}%: cash flow, costs and sale proceeds pro rata. No land sale or separate pledge. Unsold when the fund ends, its share goes to its investors.</div>;
  }
  if (h.jv) {
    const cost = buyoutCost(game, parcels, h);
    return (
      <>
        <div className="pf-lever-text">{h.jv.partner} owns {pc(h.jv.share)}, bought {monthLabel(h.jv.sinceM)} for {usd(h.jv.price)}. No borrowing, renovation, conversion or land sale until bought out.</div>
        <Short need={cost} have={room} />
        <Acts>
          <button type="button" className="btn btn-sm btn-buy" disabled={room < cost}
            onClick={() => useStore.getState().buyOutPartner(bbl)}>Buy out, {usd(cost)}</button>
        </Acts>
      </>
    );
  }
  return null;
}

function LandLever({ f, game, parcels }: P) {
  useNativeReads();
  const { h, bbl } = f;
  const g = h.groundRentOut;
  if (g) {
    const cost = landBuybackCost(game, parcels, h);
    const resetM = (g.lastResetM ?? g.startM) + (g.resetEveryM ?? GROUND_FMV_RESET_M);
    return (
      <>
        <Kv head={g.holder} rows={[
          ["Ground rent", `${usd(g.rentYr)}/yr, +${(g.stepPct * 100).toFixed(0)}%/yr`],
          ["Market reset", `${monthLabel(resetM)}, upward only`],
          ["Lease ends", monthLabel(g.endM)],
          ["Land sold for", usd(g.price)],
        ]} />
        <Short need={cost} have={fundableNow(game, parcels, { bbl })} />
        <Acts><button type="button" className="btn btn-sm btn-buy" disabled={fundableNow(game, parcels, { bbl }) < cost} onClick={() => useStore.getState().buyLandBack(bbl)}>Buy back land, {usd(cost)}</button></Acts>
      </>
    );
  }
  const q = leaseholdQuote(game, parcels, bbl);
  return (
    <>
      {q.price > 0 && (
        <>
          <Kv head="99 yr ground lease" rows={[
            ...(usd(q.valueBefore) !== usd(q.valueAfter) ? [["Building value", `${usd(q.valueBefore)} to ${usd(q.valueAfter)}`, "pf-bad"] as KvRow] : []),
            ["Ground rent", `${usd(q.rentYr)}/yr, ${q.yieldPct.toFixed(2)}% of price`, "pf-bad"],
            ["Escalation", `+${(LEASEHOLD_STEP * 100).toFixed(0)}%/yr, market reset every ${GROUND_FMV_RESET_M / 12} yr, upward only`],
            ["Land price", usd(q.price)],
            ["Closing costs", usd(-q.costs)],
            ...(q.payoff > 0 ? [["Mortgage payoff", usd(-q.payoff)] as KvRow] : []),
            ...(q.tax > 0 ? [["Tax on gain", usd(-q.tax)] as KvRow] : []),
            ["Net to you", signed(q.toOwner), q.toOwner < 0 ? "pf-bad" : ""],
          ]} />
          <div className="pf-fx-note">Buyer keeps all land appreciation.</div>
        </>
      )}
      {!q.ok && q.why && <div className="pf-lever-text pf-dim">{q.why}</div>}
      <Acts><button type="button" className="btn btn-sm btn-buy" disabled={!q.ok} onClick={() => useStore.getState().sellLandLeaseBack(bbl)}>Sell land{q.ok ? `, net ${usd(q.toOwner)}` : ""}</button></Acts>
    </>
  );
}

// ---------------------------------------------------------------- the panel

export function SaleBench({ f, game, parcels, lever, setLever }: P & { lever: LeverKey | null; setLever: (k: LeverKey | null) => void }) {
  useNativeReads();
  const { h, bbl } = f;
  const p: P = { f, game, parcels };
  const value = f.memo?.value ?? cityAppraisal(game, bbl).v;
  const toggle = (k: LeverKey) => setLever(lever === k ? null : k);
  const rows: ReactNode[] = [];
  const syn = !!game.syndications?.[bbl];
  const v = syn ? "LPs" : h.fundShare && fundLive(game) ? `${fundName(game)} ${pc(h.fundShare)}` : h.jv ? `${h.jv.partner} ${pc(h.jv.share)}` : "";
  if (v) {
    rows.push(<Lever key="owners" label="Partners" value={v} open={lever === "owners"} onToggle={() => toggle("owners")}><PartnerLever {...p} /></Lever>);
  }
  if (f.built && !h.groundLeased) {
    rows.push(<Lever key="land" label={h.groundRentOut ? "Ground lease" : "Land sale-leaseback"} value={h.groundRentOut ? `${usd(h.groundRentOut.rentYr)}/yr` : ""} open={lever === "land"} onToggle={() => toggle("land")}><LandLever {...p} /></Lever>);
  }
  return (
    <div className="pf-bench pf-sale">
      {/* keyed by the building too: a price typed for one never carries over to the next */}
      {h.sale ? <ListedStep key={`${bbl}:${h.sale.listedM}`} {...p} value={value} /> : <PriceStep key={bbl} {...p} value={value} />}
      {rows}
    </div>
  );
}

/**
 * WHAT EACH SIZE OF REPLACEMENT DEFERS (owner, 2026-12-14). The 1031 is not a
 * proportionate cut: the shortfall against the sale price is taxed first, so
 * a replacement under (price − gain) defers nothing. Four rows say so in
 * dollars: nothing bought, the point deferral starts, halfway, the full price.
 */
function ExchangeLadder({ game, parcels, h, price }: { game: GameState; parcels: ParcelTable; h: Holding; price: number }) {
  useNativeReads();
  const L = useMemo(() => { try { return saleExchangeLadder(game, parcels, h, price); } catch { return null; } }, [nativeReadsVersion(), game, parcels, h, price]);
  if (!L) return null;
  return (
    <table className="tb">
      <thead><tr><th>Buy within {L.byM - game.month} mo of closing</th><th className="n">Tax due</th><th className="n">Deferred</th></tr></thead>
      <tbody>
        {L.rows.map((r) => (
          <tr key={r.buy}>
            <td>{r.buy <= 0 ? "None" : usd(r.buy)}{r.buy >= L.minPrice ? ", full price" : r.buy > 0 && usd(r.buy) === usd(L.minPrice - L.gain) ? ", deferral starts above this" : ""}</td>
            <td className={"n" + (r.due > 0 ? " pf-bad" : "")}>{usd(r.due)}</td>
            <td className="n">{usd(r.deferred)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
