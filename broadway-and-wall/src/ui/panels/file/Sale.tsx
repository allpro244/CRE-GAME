/**
 * THE SELL DESK (owner, 2026-12-29: "the right side of this column is way too overwhelming", "make some of those
 * collapsable"). On the left the price: one ruler with the best bid, the asking price and the appraisal named and priced on
 * it, and under it what the price in hand leaves you, as one bar. On the right the one thing to answer, the best bid or
 * the price to list at, with its buttons; everything behind it is a closed row that says its answer in its head.
 *
 * ONCE LISTED, THE ASK AND THE COUNTER ARE APART (owner, 2026-12-07: "it's easy to move your listing price and you have to
 * scroll down to click counter"). The ruler only shows them; the ask changes in its own box, behind its own button, and a
 * counter is written right under the bid it answers.
 *
 * Every figure is the engine's own (saleProceedsToSeller, sellerCashAtClose, contractNoiYr on asIfOwned at the price,
 * capRateFor, leaseholdQuote...). Every button is the store's own action.
 */
import { OffMarket } from "@/ui/panels/file/OffMarket";
import { CounterOrder } from "@/ui/panels/CounterOrder";
import { chargeLabel, fileDueOn } from "@/ui/loanCharges";
import { buyerFailed, cashWords, closesIn, closing, closingFailed, closingFailedWhy, closingWords, taxWords } from "@/ui/saleClose";
import { appraisal } from "@/ui/panels/shared";
import { openForTyping } from "@/ui/selectAll";
import { SalePayout } from "@/ui/panels/FundPayout";
import { fundLive, fundName, fundPart } from "@/ui/kit/Owner";
import { nativeReadsVersion } from "@/iface/runtime";
import { useMemo, useRef, useState, type PointerEvent as RPointerEvent, type KeyboardEvent as RKeyboardEvent } from "react";
import { useStore } from "@/state/store";
import type { GameState, Holding, SaleInstructions } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { buyerNoiYr } from "@/ui/deedMarks";
import { capRateFor, isLeasedFee, ownedContractNoiYr, cityAppraisal, physicalOcc } from "@/iface/gen/value";
import { GROUND_FMV_RESET_M, costPaid } from "@/shared/value";
import { counterFrom, quietFeeRate, saleClosesIntoExchange, saleExchangeLadder, saleProceedsToSeller } from "@/iface/gen/actions";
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
import { capFirst, endStop, usd, usdExact, usdSigned } from "@/ui/format";
import { OwnAppraisal, appraisalParts, appraisedJan } from "@/ui/panels/PropertyOverview";
import { lenderValue, refiQuotes } from "@/iface/gen/debt";
import { Acts, Choice, Short, type P } from "./Bench";
import { useRows, type Row } from "./rows";
import { Kv, type KvRow } from "./Debt";
import { Gloss } from "@/ui/Glossary";
import { OnStage } from "./Stage";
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
const signed = (v: number) => `${v < 0 ? "−" : ""}${usd(Math.abs(v))}`;

// ---------------------------------------------------------------- what the price buys

/** The yield a buyer reads off this price: your roll, re-assessed at the price (a sale reassesses). */
function capAt(game: GameState, parcels: ParcelTable, f: P["f"], price: number): { cap: number; noi: number; mkt: number | null } | null {
  const { rec, h } = f;
  if (price <= 0) return null;
  if (isLeasedFee(h)) {
    const noi = ownedContractNoiYr(game, parcels, h);
    return noi > 0 ? { cap: (noi / price) * 100, noi, mkt: null } : null;
  }
  if (rec.class === "land" || !rec.bldgArea) return null;
  const noi = buyerNoiYr(game, rec, h, price);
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

/** A price named on the ruler: what it is and how much stand over its dot. `set`: it is dragged. */
export interface Mark { id: string; v: number; name: string; /** more lines under the name */ says?: string[]; kind: "ask" | "bid" | "offer" | "counter" | "est"; on?: boolean; onPick?: () => void; set?: (n: number) => void }
/** The broker's two limits, ticks on the ruler. */
export interface Limit { id: string; v: number; set: (n: number) => void; name: string; kind: "take" | "pass" }

/** "4.25m", "850k", "$4,250,000" → dollars; NaN when it is not a price. */
function parsePrice(t: string): number {
  const m = t.trim().toLowerCase().replace(/[$,\s]/g, "").match(/^(\d*\.?\d+)([km]?)$/);
  if (!m) return NaN;
  return Math.round(+m[1] * (m[2] === "m" ? 1e6 : m[2] === "k" ? 1e3 : 1));
}

/** A price typed or stepped: minus, the figure, plus. Never dragged. */
export function PriceInput({ value, onChange, min, max, step, label }: { value: number; onChange: (n: number) => void; min: number; max: number; step: number; label: string }) {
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

/** THE NEW ASKING PRICE of a listed building: here, on a row of Deals and on a row of Portfolio. */
export function AskBox({ bbl, was, mid, word, value: ask, onChange: setAsk, onDone }: {
  bbl: string; was: number; mid: number; word: Basis; value: number; onChange: (n: number) => void; onDone: (sent: boolean) => void;
}) {
  const step = nicePriceStep(mid);
  return (
    <div className="pf-askbox">
      <div className="pf-askbox-h"><b>New asking price</b><span className="pf-dim">{vsAp(ask, mid, word)}</span></div>
      <PriceInput label="New asking price" value={ask} onChange={setAsk} min={step} max={Infinity} step={step} />
      <div className="pf-amt-marks">
        {[{ k: word, v: mid }, { k: "−5%", v: was * 0.95 }, { k: "−10%", v: was * 0.9 }, { k: "+5%", v: was * 1.05 }].map((m) => (
          <button key={m.k} type="button" className={"pf-amt-mark" + (Math.abs(ask - Math.round(m.v / step) * step) < step / 2 ? " on" : "")} onClick={() => setAsk(Math.round(m.v / step) * step)}>{m.k}</button>
        ))}
      </div>
      {ask !== was && <div className="pf-fx-note">{ask < was ? "Draws offers, and signals a motivated seller." : "A higher ask loses buyers."}</div>}
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={ask === was} onClick={() => { useStore.getState().reprice(bbl, ask); onDone(true); }}>
          {ask === was ? "New price" : `${ask < was ? "Cut" : "Raise"} the price to ${usd(ask)}`}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => onDone(false)}>Cancel</button>
      </Acts>
    </div>
  );
}

/** The same box under a row of a table, on the figures the Sell desk opens with. */
export function AskRow({ bbl, onDone }: { bbl: string; onDone: () => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const h = game.holdings[bbl], [named, setAsk] = useState<number | null>(null);
  if (!h?.sale) return null;
  const word = basisOf(h), mid = bandOf(bbl, word === "Cost" ? costPaid(h) : cityAppraisal(game, bbl).v, word).mid;
  return <div className="pf ask-row"><AskBox bbl={bbl} was={h.sale.ask} mid={mid} word={word} value={named ?? h.sale.ask} onChange={setAsk} onDone={onDone} /></div>;
}

/** A share of the ruler, 0 to 100. */
const share = (v: number, lo: number, hi: number) => Math.max(0, Math.min(1, (v - lo) / Math.max(1, hi - lo))) * 100;

/**
 * THE RULER. The appraisal's range on a scale of prices, with the asking price and the bid in hand named and priced over
 * their dots, the appraisal under it, the other bids as small dots, and the broker's limits as ticks. A name leans away from
 * its neighbour when the two are close, and inward at an end. What has a `set` is dragged, or moved with the arrow keys.
 */
export function Ruler({ min, max, step, band, word, est, cheque, marks, others = [], limits = [], picks }: {
  /** the broker's estimate, named under the bar where the appraisal and the asking price are one point */ est?: number | null;
  min: number; max: number; step: number; band: { lo: number; mid: number; hi: number }; word: Basis; cheque: number;
  marks: Mark[]; others?: { id: string; v: number; name: string; onPick: () => void }[]; limits?: Limit[]; picks?: { at: number; k: string }[];
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const pos = (v: number) => `${share(v, min, max).toFixed(2)}%`;
  const snap = (v: number) => Math.max(min, Math.min(max, Math.round(v / step) * step));
  const at = (x: number) => { const r = ref.current?.getBoundingClientRect(); return r ? snap(min + ((x - r.left) / Math.max(1, r.width)) * (max - min)) : min; };
  const slide = (id: string, v: number, set: (n: number) => void, name: string) => ({
    role: "slider", tabIndex: 0, "aria-label": name, "aria-valuemin": min, "aria-valuemax": max, "aria-valuenow": v, "aria-valuetext": usd(v),
    onPointerDown: (e: RPointerEvent<HTMLElement>) => { e.stopPropagation(); e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); setDrag(id); },
    onPointerMove: (e: RPointerEvent<HTMLElement>) => { if (drag === id) set(at(e.clientX)); },
    onPointerUp: () => setDrag(null), onPointerCancel: () => setDrag(null),
    onKeyDown: (e: RKeyboardEvent) => {
      const by = (e.shiftKey ? 10 : 1) * (e.key === "ArrowLeft" || e.key === "ArrowDown" ? -step : e.key === "ArrowRight" || e.key === "ArrowUp" ? step : 0);
      if (by) { set(snap(v + by)); e.preventDefault(); }
    },
  });
  // (three names do not fit side by side: with a counter being written, the asking price is a dot, and its box says it)
  const line = marks.filter((m) => m.name).sort((a, b) => a.v - b.v), ask = marks.find((m) => m.set);
  const lean = (i: number): "l" | "r" | "" => {
    const p = share(line[i].v, min, max), before = i > 0 ? p - share(line[i - 1].v, min, max) : 99, after = i < line.length - 1 ? share(line[i + 1].v, min, max) - p : 99;
    return p < 9 || before < 20 ? "r" : p > 91 || after < 20 ? "l" : "";
  };
  // (two names at one end lean the same way: the inner one starts where the outer one ends)
  const names = line.map((m) => share(m.v, min, max));
  for (let i = 1; i < names.length; i++) if (lean(i) === "r" && lean(i - 1) === "r") names[i] = Math.max(names[i], names[i - 1] + 15);
  for (let i = names.length - 2; i >= 0; i--) if (lean(i) === "l" && lean(i + 1) === "l") names[i] = Math.min(names[i], names[i + 1] - 15);
  // (two that lean apart each start a little past their own dot: dots that all but touch need the names moved off each other)
  for (let i = 1; i < names.length; i++) if (lean(i - 1) === "l" && lean(i) === "r") { const by = Math.max(0, 6 - (names[i] - names[i - 1])) / 2; names[i - 1] -= by; names[i] += by; }
  const sale = marks.find((m) => m.kind === "ask"), onAsk = !!est && est > 0 && !!sale && Math.abs(share(sale.v, min, max) - share(band.mid, min, max)) < 3;
  const under = onAsk ? { v: est!, name: "Broker expects" } : { v: band.mid, name: word as string }, mid = share(under.v, min, max);
  return (
    <div className="pf-ruler">
      <div className="pf-ruler-over" style={{ height: 36 + 16 * Math.max(0, ...line.map((m) => m.says?.length ?? 0)) }}>
        {line.map((m, i) => {
          const say = <><b>{usd(m.v)}</b><span>{m.name}</span>{m.says?.map((x) => <span key={x} className="say">{x}</span>)}</>, cls = "pf-ruler-name" + (lean(i) ? ` ${lean(i)}` : "") + (m.on ? " on" : "");
          return m.onPick ? <button key={m.id} type="button" className={cls} style={{ left: `${names[i]}%` }} aria-pressed={!!m.on} title="Show what it leaves you" onClick={m.onPick}>{say}</button>
            : <div key={m.id} className={cls} style={{ left: `${names[i]}%` }}>{say}</div>;
        })}
      </div>
      <div className={"pf-ruler-bar" + (ask ? " pf-ruler-drag" : "")} ref={ref} onPointerDown={(e) => ask?.set!(at(e.clientX))}>
        {cheque > min && <i className="pf-ruler-owe" style={{ width: pos(cheque) }} title={`Below ${usd(cheque)} you owe cash at closing.`} />}
        {band.hi > band.lo && <i className="pf-ruler-band" style={{ left: pos(band.lo), width: `calc(${pos(band.hi)} - ${pos(band.lo)})` }} title={`Appraisal range ${usd(band.lo)} to ${usd(band.hi)}`} />}
        <b className="pf-ruler-mid" style={{ left: pos(under.v) }} />
        {others.map((o) => <button key={o.id} type="button" className="pf-ruler-dot small" style={{ left: pos(o.v) }} aria-label={`${o.name}, ${usd(o.v)}`} title={`${o.name}, ${usd(o.v)}`} onPointerDown={(e) => e.stopPropagation()} onClick={o.onPick} />)}
        {limits.map((l) => <span key={l.id} className={`pf-ruler-tick ${l.kind}`} style={{ left: pos(l.v) }} title={`${l.name} ${usd(l.v)}`} {...slide(l.id, l.v, l.set, l.name)} />)}
        {marks.map((m) => <span key={m.id} className={`pf-ruler-dot ${m.kind}` + (drag === m.id ? " drag" : "")} style={{ left: pos(m.v) }} {...(m.set ? slide(m.id, m.v, m.set, m.name) : {})} />)}
      </div>
      <div className="pf-ruler-under">
        <div className={"pf-ruler-name" + (mid < 9 ? " r" : mid > 91 ? " l" : "")} style={{ left: `${mid.toFixed(2)}%` }}><b>{usd(under.v)}</b><span>{under.name}</span></div>
      </div>
      {picks && ask && (
        <div className="pf-amt-marks">
          {picks.map((m) => <button key={m.k} type="button" className={"pf-amt-mark" + (Math.abs(ask.v - m.at) < step ? " on" : "")} onClick={() => ask.set!(snap(m.at))}>{m.k}</button>)}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- where the price goes

/** One price taken apart, every way the desk says it: the bar, and the rows behind it, are these same figures. */
function splitOf(game: GameState, parcels: ParcelTable, h: Holding, price: number) {
  const p = saleProceedsToSeller(game, parcels, h, price), c = closing(game, parcels, h, price);
  const exchange = saleClosesIntoExchange(game, h, p.tax), tax = exchange ? 0 : p.tax;
  const costs = price - p.net, loan = p.loanPayoff + p.kick + p.breakFee + p.release, owed = p.deposits + p.bills;
  const you = c.you + tax, fund = c.share > 0 ? c.fund : 0;
  return { p, c, exchange, tax, costs, loan, owed, you, fund, partners: Math.max(0, price - costs - loan - owed - Math.max(0, you) - Math.max(0, fund)) };
}

/** What a price puts in your hands at closing, after the loan, costs and tax; the fund's part where the building is all its own. */
function netWords(game: GameState, parcels: ParcelTable, h: Holding, price: number): string {
  const c = closing(game, parcels, h, price);
  return c.share >= 1 ? `Net to ${c.name} ${signed(c.fund)}` : `Net to you ${signed(c.you)}`;
}

/** WHAT THE PRICE IN HAND LEAVES: one bar, you first, then who else takes from it, and one line on tax. */
function Keep({ game, parcels, h, price, from }: { game: GameState; parcels: ParcelTable; h: Holding; price: number; from: string }) {
  useNativeReads();
  const s = splitOf(game, parcels, h, price), short = Math.max(0, -s.you) + Math.max(0, -s.fund);
  const L = useMemo(() => { try { return s.exchange ? saleExchangeLadder(game, parcels, h, price) : null; } catch { return null; } }, [nativeReadsVersion(), game, parcels, h, price, s.exchange]);
  const parts = ([
    ["you", "You, before tax", s.you], ["fund", s.c.name, s.fund], ["partners", "Partners", s.partners],
    ["loan", "Loan", s.loan], ["costs", s.owed >= 1 ? "Costs, deposits" : "Costs", s.costs + s.owed],
  ] as [string, string, number][]).filter(([, , v]) => v >= 1);
  const sum = parts.reduce((n, [, , v]) => n + v, 0);
  return (
    <div className="pf-keep">
      <div className="pf-ans-h"><b>{s.you < 0 ? "What you owe" : "What you keep"} at {usd(price)}</b><span>{from}</span></div>
      <div className="pf-keep-bar">{parts.map(([k, name, v]) => <i key={k} className={k} style={{ width: `${(v / Math.max(1, sum)) * 100}%` }} title={`${name} ${usdExact(v)}`} />)}</div>
      <div className="pf-keep-parts">
        {short >= 1 && <div className="owe"><b className="pf-bad">{usd(short)}</b><span>{s.you < 0 ? "You pay in" : `${s.c.name} pays in`}</span></div>}
        {parts.map(([k, name, v]) => <div key={k} className={k}><b>{usd(v)}</b><span>{name}</span></div>)}
      </div>
      <div className="pf-keep-tax">{s.p.tax < 1 ? "No tax" : L ? `Tax ${usd(s.p.tax)}, or none if you buy ${usd(L.minPrice)} of property within ${L.byM - game.month} mo` : `Tax ${usd(s.p.tax)}, leaving ${signed(s.c.you)}`}</div>
    </div>
  );
}

/** Costs and tax, line by line, down to what reaches you. */
function CostLines({ game, parcels, h, price }: { game: GameState; parcels: ParcelTable; h: Holding; price: number }) {
  useNativeReads();
  const { p, c, exchange, partners } = splitOf(game, parcels, h, price);
  const rows = ([
    ["Price", price], ["Selling costs", -(price - p.net)], ["Loan payoff", -p.loanPayoff], [chargeLabel(p.breakFee, fileDueOn(h)), -p.breakFee],
    ["Lender profit share", -p.kick], ["Facility release premium", -p.release], ["Tenant deposits", -p.deposits], ["Unpaid leasing bills", -p.bills],
    [`Tax on ${usd(p.gain)} gain`, exchange ? 0 : -p.tax], ["Partners' share", -partners],
  ] as [string, number][]).filter(([, v]) => Math.abs(v) >= 1);
  return (
    <>
      <table className="tb">
        <tbody>{rows.map(([k, v]) => <tr key={k}><td>{k}</td><td className="n">{signed(v)}</td></tr>)}</tbody>
        <tfoot>
          <tr><td>{c.you < 0 ? (c.share >= 1 ? "Your tax" : "You owe at closing") : "Net to you"}</td><td className={"n" + (c.you < 0 ? " pf-bad" : "")}>{usd(Math.abs(c.you))}</td></tr>
          {c.share > 0 && <tr><td>{c.name}, {pc(c.share)}</td><td className={"n" + (c.fund < 0 ? " pf-bad" : "")}>{signed(c.fund)}</td></tr>}
        </tfoot>
      </table>
      {p.forgiven > 0 && <div className="pf-fx-note">Lender writes off {usd(p.forgiven)}.</div>}
      <SalePayout game={game} parcels={parcels} h={h} price={price} />
      <ExchangeNote className="pf-fx-note" line={exchangeLine(game, parcels, h, price)} />
      {exchange && <ExchangeLadder game={game} parcels={parcels} h={h} price={price} />}
    </>
  );
}

// ---------------------------------------------------------------- the closed rows

/** The rows every sale has, listed or not, at the price in hand. */
function SaleRows({ row, f, game, parcels, h, price, ask, best, near, word, buyer }: P & { /** with no bid expected, the most any firm would offer */ near: number; /** what the bidder in hand means to do with it */ buyer?: string; row: Row; h: Holding; /** the price to expect: every head is worked at it */ price: number; /** the asking price, said inside the rows where it is another */ ask: number; /** the broker's estimate */ best: number | null; word: Basis }) {
  useNativeReads();
  const { rec } = f;
  const v = useMemo(() => { try { return holdVsSell(game, parcels, rec, h, price); } catch { return null; } }, [nativeReadsVersion(), game, parcels, rec, h, price]);
  // (with a fund in it the hold column would set the whole building against your slice)
  const hold = v && v.keep > 0 && price > 0 && !(fundPart(game, h) > 0) ? v : null;
  // WHAT COMES BACK OF WHAT WENT IN (first time player 14: "+3%" on the building, 0.66 of the money put in returned)
  const back = useMemo(() => soldAt(game, parcels, h, price), [nativeReadsVersion(), game, parcels, h, price]);
  const range = best ? bestBidRange(best) : null, at = ` at ${usd(price)}`, asks = usd(ask) !== at.slice(4);
  const vAsk = useMemo(() => { try { return hold && asks ? holdVsSell(game, parcels, rec, h, ask) : null; } catch { return null; } }, [nativeReadsVersion(), game, parcels, rec, h, ask, asks, !!hold]);
  const atBest = useMemo(() => (best && usd(best) !== usd(price) ? soldAt(game, parcels, h, best) : null), [nativeReadsVersion(), game, parcels, h, best, price]);
  const c = capAt(game, parcels, f, price), cAsk = asks ? capAt(game, parcels, f, ask) : null, s = splitOf(game, parcels, h, price), lender = lenderRow(game, parcels, f, word);
  const mult = back && <Kv rows={[
    ["Equity invested", usd(back.put)],
    [<><Gloss term="equity multiple">Equity multiple</Gloss>, before tax</>, `${back.mult.toFixed(2)}x`, back.mult < 1 ? "pf-bad" : ""],
    ...recordRow(game, h, back),
  ]} />;
  // WHY IT IS WORTH WHAT IT IS, first: what January's appraisal changed, and what did most of it
  const jan = appraisedJan(h), why = jan !== null && f.built ? h.yrWhy : undefined, moved = why ? (h.yrApprV ?? 0) - why.from : 0, most = why && appraisalParts(why)[0];
  return (
    <>
      {why && row("appraisal", `${monthLabel(jan!)} appraisal`, Math.abs(moved) < 1000 ? "Unchanged" : `${usdSigned(moved)}${most && Math.abs(most[1]) >= 1000 ? `, ${most[0].toLowerCase()} ${usdSigned(most[1])}` : ""}`, () => <OwnAppraisal game={game} parcels={parcels} rec={rec} h={h} bare />)}
      {hold ? row("hold", "Sell or hold", hold.shared ? "" : best === 0 && !asks ? "No bid today" : aheadWords(hold.edge) + at, () => (
        <>
          <table className="tb">
            <thead><tr><th /><th className="n">Sell</th><th className="n">Hold</th></tr></thead>
            <tbody>
              <tr><td>Price, hold value</td><td className="n">{usd(hold.price)}</td><td className="n">{usd(hold.keep)}</td></tr>
              <tr><td>Selling costs</td><td className="n">{signed(-hold.costs)}</td><td /></tr>
              {(hold.payoff >= 1 || hold.debt >= 1) && <tr><td>Loan, with any penalty to repay it</td><td className="n">{signed(-hold.payoff)}</td><td className="n">{signed(-hold.debt)}</td></tr>}
              {hold.owed >= 1 && <tr><td>Deposits and bills</td><td className="n">{signed(-hold.owed)}</td><td className="n">{signed(-hold.owed)}</td></tr>}
              {hold.tax >= 1 && <tr><td>Tax</td><td className="n">{signed(-hold.tax)}</td><td /></tr>}
            </tbody>
            <tfoot><tr><td>Yours</td><td className={"n" + (hold.sellCash < 0 ? " pf-bad" : "")}>{signed(hold.sellCash)}</td><td className={"n" + (hold.keepEquity < 0 ? " pf-bad" : "")}>{signed(hold.keepEquity)}</td></tr></tfoot>
          </table>
          {vAsk && !vAsk.shared && <div className="pf-fx-note">At your asking price of {usd(ask)}: {aheadWords(vAsk.edge)}.</div>}
          {hold.shared && <div className="pf-fx-note">Sell is your share. Hold is the whole building.</div>}
          {mult}
        </>
      )) : mult && row("hold", "Return on your equity", `${back!.mult.toFixed(2)}x${at}`, () => mult)}
      {row("costs", s.loan >= 1 ? "Loan, costs and tax" : "Costs and tax", usd(s.costs + s.loan + s.owed + s.tax) + at, () => <><CostLines game={game} parcels={parcels} h={h} price={price} />{asks && <div className="pf-fx-note">At your asking price of {usd(ask)}: {closingWords(closing(game, parcels, h, ask), cashWords)}.</div>}</>)}
      {(c || best !== null || lender.length > 0) && row("buyers", "What buyers pay", c ? `${c.noi > 0 ? `${c.cap.toFixed(2)}% cap` : "No income"}${c.mkt !== null ? `, market ${c.mkt.toFixed(2)}%` : ""}` : best ? usd(best) : "", () => (
        <>
          <Kv rows={[
            ...(c ? [
              [<><Gloss term="going-in cap">Going-in cap</Gloss> at {usd(price)}</>, `${c.noi > 0 ? `${c.cap.toFixed(2)}%` : "None"}${c.mkt !== null ? `, market ${c.mkt.toFixed(2)}%` : ""}`],
              ...(cAsk && cAsk.noi > 0 ? [[`At your asking price of ${usd(ask)}`, `${cAsk.cap.toFixed(2)}%`] as KvRow] : []),
              [isLeasedFee(h) ? "Ground rent" : "NOI, taxes reset at sale", signed(c.noi), c.noi < 0 ? "pf-bad" : ""],
            ] as KvRow[] : []),
            ...(f.built ? [["Leased", leasedWords(f, h, game)] as KvRow] : []),
            ...(best !== null && (best <= 0 || usd(best) !== usd(price)) ? [["Best bid, broker's estimate", best > 0 ? usd(best) : "None today"] as KvRow] : []),
            ...(near > 0 ? [["Most any firm would offer today", usd(near)] as KvRow] : []),
            ...(range && range.hi > range.lo ? [["Usual range of best bids", `${usd(range.lo)} to ${usd(range.hi)}`] as KvRow] : []),
            ...(atBest ? [["Equity multiple at the best bid", `${atBest.mult.toFixed(2)}x`, atBest.mult < 1 ? "pf-bad" : ""] as KvRow, ...recordRow(game, h, atBest).map(([, x, tone]): KvRow => ["Investor record at the best bid", x, tone])] : []),
            ...lender,
          ]} />
          {buyer && <div className="pf-fx-note">{buyer}</div>}
        </>
      ))}
    </>
  );
}
const aheadWords = (edge: number) => `${edge >= 0 ? "Hold" : "Selling"} is ${usd(Math.abs(edge))} ahead`;
const leasedWords = (f: P["f"], h: Holding, game: GameState) => { const u = unitStatus(f.rec, h, game.month); return `${pc(physicalOcc(f.rec, h))}, ${u.leased} of ${u.total} spaces`; };

/** THE BROKER'S ESTIMATE: the best bid a broker's listing would bring today at the appraisal (sales.rs best_bid_today). Null while it is not one to give. */
function useBestBid({ f, game, parcels }: P, mid: number): number | null {
  const { h, bbl } = f;
  return useMemo(() => (mid > 0 && f.built && !isLeasedFee(h) ? streetBestBid(game, parcels, f.rec, { bbl, ask: mid, cond: h.condition, condIdx: h.condIdx }) : null), [nativeReadsVersion(), game, parcels, f.rec, f.built, bbl, mid, h.condition, h.condIdx]);
}

/** Where that is no bid: the most any firm would offer today, too little for it to send one. 0 while a bid is expected. */
function useNearBid({ f, game, parcels }: P, ask: number, none: boolean): number {
  const { h, bbl } = f;
  return useMemo(() => (none && ask > 0 ? streetBestBid(game, parcels, f.rec, { bbl, ask, cond: h.condition, condIdx: h.condIdx, near: true }) : 0), [nativeReadsVersion(), game, parcels, f.rec, bbl, ask, none, h.condition, h.condIdx]);
}

/** Two dials for the broker: accept anything at or over, decline anything under. Off by default. */
export function useInstructions(start: SaleInstructions | undefined, ask: number, mid: number, /** where the accept limit starts when you tick it */ takeAt = Math.max(ask, mid) * 1.05) {
  const [take, setTake] = useState<number | null>(start?.acceptAtOrAbove ?? null);
  const [pass, setPass] = useState<number | null>(start?.declineBelow ?? null);
  const ins: SaleInstructions | null = take === null && pass === null ? null
    : { ...(take !== null ? { acceptAtOrAbove: take } : {}), ...(pass !== null ? { declineBelow: pass } : {}) };
  const bad = take !== null && pass !== null && pass > take;
  const step = nicePriceStep(mid);
  const one = (label: string, v: number | null, set: (n: number | null) => void, start: number) => (
    <>
      <label className="pf-lever-check"><input type="checkbox" checked={v !== null} onChange={() => set(v === null ? start : null)} /> {label}</label>
      {v !== null && <PriceInput label={label} value={v} onChange={set} min={step} max={Infinity} step={step} />}
    </>
  );
  const body = (
    <>
      {one("Accept at or over", take, setTake, Math.round(takeAt))}
      {take !== null && <div className="pf-fx-note">Calls for final bids if there are several, then accepts the best. Never signs if you would owe cash.</div>}
      {one("Decline under", pass, setPass, Math.round(Math.min(ask, mid) * 0.9))}
      {bad && <div className="pf-lever-text pf-bad">Decline limit is above the accept limit.</div>}
      <CounterOrder />
    </>
  );
  const limits: Limit[] = [
    ...(take !== null ? [{ id: "take", v: take, set: setTake, name: "Accept at or over", kind: "take" as const }] : []),
    ...(pass !== null ? [{ id: "pass", v: pass, set: setPass, name: "Decline under", kind: "pass" as const }] : []),
  ];
  const within = useStore((s) => s.game!.standing?.counterWithin);
  const says = [take !== null && `Accept ${usd(take)}`, pass !== null && `decline ${usd(pass)}`, within !== undefined && "counter the rest at asking"].filter(Boolean).join(", ");
  const same = (start?.acceptAtOrAbove ?? null) === take && (start?.declineBelow ?? null) === pass;
  return { ins, bad, body, limits, same, says: says ? capFirst(says) : "None" };
}

/** THE CAP RATE AN ASKING PRICE GIVES A BUYER, under the price (owner, 2026-12-31): it was two folds down, in What buyers pay. */
function AskCap({ f, game, parcels, ask, net }: P & { ask: number; /** and what that price nets you, where the ruler does not say it */ net?: boolean }) {
  useNativeReads();
  const c = capAt(game, parcels, f, ask), nets = net && <div className="pf-ans-note">{netWords(game, parcels, f.h, ask)}, after loan, costs and tax</div>;
  if (!c) return nets || null;
  return (
    <><div className="pf-ans-h pf-ask-cap"><b>{c.noi > 0 ? <>{c.cap.toFixed(2)}% <Gloss term="cap rate">cap rate</Gloss></> : "No income"}</b>
      <span>At the asking price{c.mkt !== null ? `, market ${c.mkt.toFixed(2)}%` : ""}</span></div>{nets}</>
  );
}

// ---------------------------------------------------------------- price it and list it

function PriceStep({ f, game, parcels, value, row }: P & { value: number; row: Row }) {
  useNativeReads();
  const { h, bbl } = f;
  const word = basisOf(h), ap = bandOf(bbl, value, word);
  const mid = ap.mid;
  const cap0 = capAt(game, parcels, f, Math.max(mid, nicePriceStep(mid)));   // (a leasehold can be appraised at $0)
  // the ruler reaches what the income is worth at this building's market cap, not just 1.4x a deliberately low appraisal
  const incomeVal = cap0 && cap0.mkt ? cap0.noi / (cap0.mkt / 100) : 0;
  const step = nicePriceStep(mid);
  // (the appraisal until you name a price: kept from the first draw, before the engine had answered, it was $0)
  const [named, setAsk] = useState<number | null>(null);
  const ask = named ?? Math.max(step, Math.round(mid / step) * step);
  // the ruler runs to double the appraisal (owner, 2026-12-07) and stretches to any price you name: an ask is the seller's to
  // name, and buyers answer it
  const hi = Math.round(Math.max(mid * 2, incomeVal * 1.3, ask * 1.1));
  const lo = Math.round(Math.min(mid * 0.6, ask * 0.9));
  const [mode, setMode] = useState<"marketed" | "quiet">("marketed");
  const I = useInstructions(undefined, ask, mid);
  const cheque = useMemo(() => chequeLine(game, parcels, asMode(h, mode), hi), [nativeReadsVersion(), game, parcels, h, mode, hi]);
  const best = useBestBid({ f, game, parcels }, mid), near = useNearBid({ f, game, parcels }, mid, best === 0);
  const qf = quietFeeRate(game);
  const fee = (m: "marketed" | "quiet") => Math.round(ask * (m === "marketed" ? 0.025 : qf));
  const hm = asMode(h, mode);
  // (what it should bring, until you name a price: then every figure is at yours)
  const expect = named ?? (best || ask);
  const atAsk = capAt(game, parcels, f, ask);
  return (
    <>
      <OnStage title="Price">
        <Ruler min={lo} max={hi} step={step} band={ap} word={word} est={best} cheque={cheque} limits={I.limits} marks={[{ id: "ask", v: ask, name: "Asking", kind: "ask", set: setAsk,
          says: [...(atAsk ? [atAsk.noi > 0 ? `${atAsk.cap.toFixed(2)}% cap rate` : "No income"] : []), netWords(game, parcels, hm, ask)] }]}
          picks={[
            { at: mid * 0.92, k: "−8%" }, { at: mid, k: word }, { at: mid * 1.15, k: "+15%" },
            ...(incomeVal > mid * 1.2 ? [{ at: incomeVal, k: "Market cap" }] : []),
          ]} />
        <Keep game={game} parcels={parcels} h={hm} price={expect} from={named === null && best ? "Broker's estimate" : "Asking price"} />
      </OnStage>
      <div className="pf-ans">
        <div className="pf-ans-h"><b>Asking price</b><span>{mid > 0 ? Math.abs(ask / mid - 1) < 0.005 ? `At ${word.toLowerCase()}` : vsAp(ask, mid, word) : "Appraised at $0"}</span></div>
        <PriceInput label="Asking price" value={ask} onChange={setAsk} min={step} max={Infinity} step={step} />
        <AskCap f={f} game={game} parcels={parcels} ask={ask} />
        {best !== null && <div className={"pf-ans-note" + (best < mid * 0.95 ? " pf-warn" : "")}>{best > 0 ? `Broker's estimate ${vsAp(best, mid, word)}` : `Broker expects no bid today${near > 0 ? `. The most any firm would offer is ${usd(near)}` : ""}`}</div>}
        <div className="pf-choices pf-two">
          <Choice on={mode === "marketed"} now={false} label="Marketed" right={`${usd(fee("marketed"))} fee`}
            blurb="Shown to every buyer." onPick={() => setMode("marketed")} />
          <Choice on={mode === "quiet"} now={false} label="Off market" right={qf <= 0.0001 ? "No fee" : `${usd(fee("quiet"))} fee`}
            blurb="One buyer at a time." onPick={() => setMode("quiet")} />
        </div>
        <Acts>
          <button type="button" className="btn btn-buy" disabled={I.bad}
            onClick={() => useStore.getState().listSale(bbl, ask, mode, I.ins ?? undefined)}>
            List at {usd(ask)}
          </button>
        </Acts>
      </div>
      <SaleRows row={row} f={f} game={game} parcels={parcels} h={hm} price={expect} ask={ask} best={best} near={near} word={word} />
      {row("limits", "Broker limits", I.says, () => I.body)}
    </>
  );
}

// ---------------------------------------------------------------- listed

function ListedStep({ f, game, parcels, value, row }: P & { value: number; row: Row }) {
  useNativeReads();
  const { h, bbl } = f;
  const sale = h.sale!;
  const st = useStore.getState();
  const word = basisOf(h), ap = bandOf(bbl, value, word);
  const mid = ap.mid;
  const step = nicePriceStep(mid);
  // the ask is changed only in its own box, never from the ruler
  const [askBox, setAskOpen] = useState(false);
  const [ask, setAsk] = useState(sale.ask);
  const I = useInstructions(sale.instructions, sale.ask, mid);
  const bids = sale.bids ?? [];
  const live = bids.filter((b) => !b.dropped);
  const offer = sale.offer;
  const contract = !!offer?.contract && !offer.held;
  const askOpen = askBox && !contract && !sale.unsolicited;
  // THE ONE TO ANSWER: the bid picked, else the offer on the table, else the best bid
  const [picked, pick] = useState<number | null>(null);
  const top = live.reduce<number | null>((a, b) => { const i = bids.indexOf(b); return a === null || b.price > bids[a].price ? i : a; }, null);
  const sel = picked !== null && bids[picked] && !bids[picked].dropped ? picked : offer ? null : top;
  // a counter is to one buyer: if another takes the top while it is being written, it is put away, not sent to them
  const to = sel !== null ? `${bids[sel].firmId ?? ""}:${bids[sel].name}` : `offer:${offer?.firmId ?? ""}:${offer?.from ?? ""}`;
  const [draft, setDraft] = useState<{ to: string; px: number } | null>(null);
  const counterPx = draft?.to === to ? draft.px : null;
  const setCounterPx = (px: number | null) => setDraft(px === null ? null : { to, px });
  // ONE PRICE TO EVERY BIDDER who can still be countered this month (owner, 2026-12-31), beside the counter to one
  const open = live.filter((b) => !b.final), can = open.filter((b) => b.counterM !== game.month);
  const allPx = draft?.to === "all" && can.length > 0 ? draft.px : null;
  const openCounter = (their: number) => (counterPx === null ? readThen(() => counterFrom(sale.ask, their), setCounterPx) : setCounterPx(null));
  const [confirm, setConfirm] = useState<null | { bid?: number }>(null);
  // the bar reads the price in hand: the counter being written, the new ask, or whichever of the two names on the ruler is picked
  const [atAsk, setAtAsk] = useState(false);
  const bid = sel !== null ? bids[sel] : null, hand = bid?.price ?? offer?.price ?? null;
  const canCounter = bid
    ? bid.counterM !== game.month && (sale.round ?? 0) === 0 && !bid.final
    : !!offer && !offer.countered && !offer.contract && !offer.retrade && offer.counterM !== game.month;
  const writing = counterPx !== null && canCounter, draftPx = writing ? counterPx : allPx;
  // (the month's own estimate at your price, the one Open items gives, till you change the price)
  const today = useBestBid({ f, game, parcels }, sale.ask), best = sale.est ?? today;
  const nearToday = useNearBid({ f, game, parcels }, sale.ask, best === 0 && sale.est === undefined), near = best === 0 ? sale.near ?? nearToday : 0;
  // (no bid yet: what it should bring, by the broker)
  const price = draftPx ?? (askOpen ? ask : atAsk ? sale.ask : hand ?? (best || sale.ask));
  const from = draftPx !== null ? "Your counter" : askOpen ? "New asking price" : atAsk || (hand === null && !best) ? "Asking price" : hand === null ? "Broker's estimate" : bid ? (sel === top ? "Best bid" : bid.name) : contract ? "Contract price" : "The offer";
  const choose = (i: number | null) => { pick(i); setAskOpen(false); setAsk(sale.ask); setCounterPx(null); setAtAsk(false); };
  const hi = Math.round(Math.max(mid * 2, Math.max(sale.ask, ask, ...bids.map((b) => b.price), offer?.price ?? 0) * 1.12));
  const lo = Math.round(Math.min(mid * 0.6, sale.ask * 0.95, ...bids.map((b) => b.price * 0.95), (offer?.price ?? mid) * 0.95));
  const cheque = useMemo(() => chequeLine(game, parcels, h, hi), [nativeReadsVersion(), game, parcels, h, hi]);
  const planOf = (firmId?: string) => {
    const r = firmId ? game.rivals?.find((x) => x.id === firmId) : undefined;
    // read today, so the return it would ask for now is left off: it is not the one it bid on
    return r ? (bestPlan(game, parcels, r, f.rec)?.label ?? "").split(" · ")[0] : "";
  };
  const closeNet = (px: number) => closing(game, parcels, h, px);
  // a counter sits above the number it answers
  const cb = (px: number) => { const b = counterPriceBounds(px, mid); return { ...b, min: Math.max(b.min, px + b.step) }; };
  const high = Math.max(...can.map((b) => b.price)), low = Math.min(...can.map((b) => b.price));
  const counterBox = (to: string, their: number) => writing && (
    <CounterBox to={to} their={their} ask={sale.ask} mid={mid} midName={word.toLowerCase()} value={counterPx!} bounds={cb(their)} net={closingWords(closeNet(counterPx!), cashWords)}
      onChange={setCounterPx} onCancel={() => setCounterPx(null)}
      onSend={() => { if (sel !== null) st.counterBid(bbl, sel, counterPx!); else st.counterSale(bbl, counterPx!); setCounterPx(null); }} />
  );
  const counterAllBtn = (sale.round ?? 0) === 0 && live.length > 1 && open.length > 0 && can.length !== 1 && (
    <button type="button" className={"btn btn-sm" + (allPx !== null ? " btn-on" : "")} aria-expanded={allPx !== null} disabled={!can.length}
      title={can.length ? undefined : "Every bidder answered this month. Counter again next month."}
      onClick={() => (allPx !== null ? setDraft(null) : readThen(() => counterFrom(sale.ask, sale.ask > low ? low : high), (px) => setDraft({ to: "all", px })))}>Counter all</button>
  );
  const counterAllBox = allPx !== null && (
    <CounterBox to={can.length === live.length ? `all ${live.length} bidders` : `${can.length} of ${live.length} bidders`} their={high} ask={sale.ask} mid={mid} midName={word.toLowerCase()} value={allPx} bounds={{ ...cb(high), min: cb(low).min }} net={closingWords(closeNet(allPx), cashWords)}
      all={{ under: can.filter((b) => b.price < allPx).length, over: can.filter((b) => b.price >= allPx).length }}
      onChange={(px) => setDraft({ to: "all", px })} onCancel={() => setDraft(null)} onSend={() => { st.counterAll(bbl, allPx); setDraft(null); }} />
  );
  const counterBtn = (their: number) => canCounter && <button type="button" className={"btn btn-sm" + (counterPx !== null ? " btn-on" : "")} aria-expanded={counterPx !== null} onClick={() => openCounter(their)}>Counter</button>;
  const atCap = (px: number) => { const c = capAt(game, parcels, f, px); return c && c.noi > 0 ? `, ${c.cap.toFixed(2)}% cap` : ""; };
  const vs = (px: number) => (mid > 0 ? (Math.abs(px / mid - 1) < 0.005 ? `at ${word.toLowerCase()}` : `${Math.abs(Math.round((px / mid - 1) * 100))}% ${px < mid ? "under" : "over"} ${word.toLowerCase()}`) : "");
  const gone = offer ? buyerFailed(game, offer) : false, failed = offer ? closingFailed(offer) : false;
  const forMo = game.month - sale.listedM, lost = bids.filter((b) => b.dropped);
  const others = bids.map((b, i) => ({ b, i })).filter(({ b, i }) => i !== sel && !b.dropped);
  const buyer = bid ? [`${bid.name}:`, buyerPlanWords(bid.plan || planOf(bid.firmId), f.rec.class === "land"), buyerRecord(game, bid.firmId)].filter(Boolean) : [];
  return (
    <>
      {confirm && (() => {
        const px = confirm.bid !== undefined ? bids[confirm.bid].price : offer!.price;
        return (
          <SaleAcceptConfirm address={parcels[bbl]?.address ?? bbl} price={px} close={closeNet(px)} pricedM={confirm.bid !== undefined ? pricedBefore(game, bids[confirm.bid]) : undefined} record={buyerRecord(game, confirm.bid !== undefined ? bids[confirm.bid].firmId : offer!.firmId)} exchangeNote={exchangeLine(game, parcels, h, px)}
            contract={confirm.bid !== undefined} closeM={confirm.bid !== undefined ? bids[confirm.bid].closeM : contract ? undefined : offer!.closeM ?? 2} onCancel={() => setConfirm(null)}
            onConfirm={() => {
              if (confirm.bid !== undefined) st.takeBid(bbl, confirm.bid, bids[confirm.bid]?.name);
              else st.acceptOffer(bbl);
              setConfirm(null); choose(null);
            }} />
        );
      })()}
      <OnStage title="Price">
        <Ruler min={lo} max={hi} step={step} band={ap} word={word} est={hand === null ? best : null} cheque={cheque} limits={sale.unsolicited ? [] : I.limits}
          marks={[
            ...(sale.unsolicited ? [] : [{ id: "ask", v: askOpen ? ask : sale.ask, name: draftPx !== null ? "" : askOpen ? "New asking" : "Asking", kind: "ask" as const, on: price === (askOpen ? ask : sale.ask) && draftPx === null, onPick: hand !== null && !askOpen ? () => { setAtAsk(true); setCounterPx(null); } : undefined }]),
            ...(hand !== null ? [{ id: "hand", v: hand, name: bid ? (sel === top ? "Best bid" : bid.name) : contract ? "Contract" : "Offer", kind: (bid ? "bid" : "offer") as Mark["kind"], on: price === hand, onPick: () => { setAtAsk(false); setCounterPx(null); } }] : []),
            ...(draftPx !== null ? [{ id: "counter", v: draftPx, name: "Counter", kind: "counter" as const, on: true }] : []),
          ]}
          others={others.map(({ b, i }) => ({ id: `b${i}`, v: b.price, name: b.name, onPick: () => choose(i) }))} />
        {!contract && !sale.unsolicited && <AskCap f={f} game={game} parcels={parcels} ask={askOpen ? ask : sale.ask} net />}
        {!contract && !sale.unsolicited && (askOpen ? (
          <AskBox bbl={bbl} was={sale.ask} mid={mid} word={word} value={ask} onChange={setAsk} onDone={(sent) => { if (!sent) setAsk(sale.ask); setAskOpen(false); }} />
        ) : (
          <>
            <Acts>
              <button type="button" className="btn btn-sm" onClick={() => { setAsk(sale.ask); setAskOpen(true); }}>Change price</button>
              <button type="button" className="btn btn-sm btn-sell" onClick={() => st.delistSale(bbl)}>Delist</button>
            </Acts>
            {(live.length > 0 || !!offer) && (
              <div className="pf-fx-note">{live.length > 0 ? "If you delist, the bids stand again only if you relist before they expire." : "Delisting loses the offer."}</div>
            )}
          </>
        ))}
        <Keep game={game} parcels={parcels} h={h} price={price} from={from} />
      </OnStage>

      {bid ? (
        <div className="pf-ans">
          <div className="pf-ans-h"><b>{sel === top ? "Best bid" : "Bid"}</b><span>{live.length} bid{live.length === 1 ? "" : "s"}{bid.expiresM !== undefined ? `, good to ${monthLabel(bid.expiresM)}` : ""}</span></div>
          <div className="pf-ans-v" title={usdExact(bid.price)}>{usd(bid.price)}</div>
          <div className="pf-ans-note"><FirmLink name={bid.name} id={bid.firmId} />{mid > 0 && `, ${vs(bid.price)}`}{atCap(bid.price)}{bid.closeM !== undefined && <>, <b>{closesIn(bid)}</b></>}.{bid.note && ` ${endStop(capFirst(bid.note))}`}</div>
          <div className="pf-ans-note">{endStop(capFirst(taxWords(closeNet(bid.price))))}</div>
          <Acts>
            <button type="button" className="btn btn-sm btn-buy" onClick={() => setConfirm({ bid: sel! })}>Accept, {closingWords(closeNet(bid.price), cashWords)}</button>
            {counterBtn(bid.price)}
            {counterAllBtn}
            {(sale.round ?? 0) === 0 && live.length > 1 && <button type="button" className="btn btn-sm" title="One last round. Bidders may raise, hold or drop. No counters to them after." onClick={() => st.runBestAndFinal(bbl)}>Best and final, top {Math.min(3, live.length)}</button>}
          </Acts>
          {counterBox(bid.name, bid.price)}
          {counterAllBox}
          {(sale.round ?? 0) > 0 && <div className="pf-fx-note">Final round over, no counters. After you accept, the buyer can still retrade or withdraw.</div>}
        </div>
      ) : offer ? (
        <div className="pf-ans">
          <div className="pf-ans-h"><b className={offer.retrade || failed || gone ? "pf-bad" : ""}>{gone ? "Buyer failed, sale is off" : failed ? "Closing failed" : offer.retrade ? "Retrade" : contract ? "Under contract" : "Offer"}</b>
            <span>{gone ? "" : failed ? `Contract ends after ${monthLabel(offer.expiresM)}` : contract ? `Closes ${monthLabel(offer.expiresM)}` : `Respond by ${monthLabel(offer.expiresM)}`}</span></div>
          <div className="pf-ans-v" title={usdExact(offer.price)}>{usd(offer.price)}</div>
          <div className="pf-ans-note">{offer.from ? <><FirmLink name={offer.from} id={offer.firmId} />{mid > 0 && `, ${vs(offer.price)}`}{atCap(offer.price)}{!contract && offer.closeM !== undefined && <>, <b>{closesIn(offer)}</b></>}. </> : mid > 0 ? `${capFirst(vs(offer.price))}. ` : ""}
            {offer.retrade ? `${endStop(capFirst(offer.retrade))} ${buyerRecord(game, offer.firmId)} ` : ""}{failed && !gone ? `${closingFailedWhy(offer)} ` : ""}{offer.cover ? `Next best bid ${usd(offer.cover.price)}, ${endStop(offer.cover.from)}` : ""}{contract && offer.limit !== undefined ? ` Your broker accepted it, at or over your ${usd(offer.limit)} limit.` : ""}</div>
          {!gone && <div className="pf-ans-note">{endStop(capFirst(taxWords(closeNet(offer.price))))}</div>}
          {gone ? <Acts><button type="button" className="btn btn-sm btn-buy" onClick={() => st.dropFailedBuyer(bbl)}>{sale.unsolicited ? "Clear" : "Relist"}</button></Acts> : (
            <Acts>
              {contract && !failed ? <div className="pf-ans-note">At closing, {closingWords(closeNet(offer.price), cashWords)}</div>
                : <button type="button" className="btn btn-sm btn-buy" onClick={() => setConfirm({})}>{failed ? "Close sale" : "Accept"}, {closingWords(closeNet(offer.price), cashWords)}</button>}
              {counterBtn(offer.price)}
              {!contract && <button type="button" className="btn btn-sm" onClick={() => (failed ? st.dropFailedBuyer(bbl) : st.declineOffer(bbl))}>{failed ? "End the contract" : "Decline"}</button>}
            </Acts>
          )}
          {!gone && counterBox(offer.from ?? "the buyer", offer.price)}
        </div>
      ) : (
        <div className="pf-ans">
          <div className="pf-ans-h"><b>{lost.length ? "No bids left" : "No bids yet"}</b><span>{sale.mode === "marketed" ? "Marketed" : "Off market"}, for sale {forMo < 1 ? "since this month" : `${forMo} mo`}</span></div>
          {lost.length > 0 && <div className="pf-ans-note">{lost.map((b) => `${b.name}: ${endStop(lostBidWords(b.note))}`).join(" ")}</div>}
          {best !== null && <><div className="pf-ans-v">{best > 0 ? usd(best) : "None"}</div><div className="pf-ans-note">Best bid today, broker's estimate{near > 0 ? `. The most any firm would offer is ${usd(near)}${mid > 0 ? `, ${vs(near)}` : ""}` : ""}{best > 0 && mid > 0 ? `, ${vs(best)}` : ""}{best > 0 && best < (sale.instructions?.declineBelow ?? 0) ? `. Your broker declines bids under ${usd(sale.instructions!.declineBelow!)}` : ""}</div></>}
        </div>
      )}

      {others.map(({ b, i }) => (
        <button key={b.name + i} type="button" className="pf-bid-row" title="Read this bid" onClick={() => choose(i)}>
          <span>{b.name}{b.closeM !== undefined && <em>{closesIn(b)}</em>}</span><b>{usd(b.price)}</b><span>{mid > 0 ? signedPct(Math.round((b.price / mid - 1) * 100) / 100, 0) : ""}</span>
        </button>
      ))}

      <SaleRows row={row} f={f} game={game} parcels={parcels} h={h} price={price} ask={askOpen ? ask : sale.unsolicited ? price : sale.ask} best={best} near={near} word={word} buyer={buyer.length > 1 ? buyer.join(" ") : undefined} />
      {!contract && !sale.unsolicited && row("limits", "Broker limits", <>{I.says}{!I.same && <span className="pf-warn">, not saved</span>}</>, () => I.body)}
      {/* (outside the row: a limit dragged on the ruler is not the broker's until it is saved) */}
      {!contract && !sale.unsolicited && !I.same && <Acts><button type="button" className="btn btn-sm btn-buy" disabled={I.bad} onClick={() => st.setSaleInstructions(bbl, I.ins)}>{I.ins ? "Save limits" : "Remove limits"}</button></Acts>}
    </>
  );
}

/**
 * A COUNTER, WRITTEN WHERE THE OFFER IS. Its own number (typed or stepped),
 * quick picks between their price and your ask, what it nets you, and Send.
 * Your asking price is not touched. A package's counters are written here too
 * (panels/PackageBids.tsx); on a bid you did not ask for there is no `ask`.
 * One price to every bidder is written here as well: `their` is then the best
 * of their bids, and `all` how many are under the price and how many are not.
 */
export function CounterBox({ to, their, ask, mid, midName = "appraisal", value, bounds, net, rule = "One counter a month. They may raise, hold or walk.", all, onChange, onSend, onCancel }: {
  to: string; their: number; all?: { under: number; over: number }; ask?: number; mid: number; midName?: string; value: number; bounds: { min: number; max: number; typedMax: number; step: number };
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
      <div className="pf-askbox-h"><b>Counter to {to}</b><span className="pf-dim">{all ? "best bid" : "bid"} {usdExact(their)}{ask !== undefined && `, ask ${usdExact(ask)}`}</span></div>
      <PriceInput label="Counter price" value={value} onChange={onChange} min={bounds.min} max={bounds.typedMax} step={step} />
      <div className="pf-amt-marks">
        {picks.map((m) => (
          <button key={m.k} type="button" className={"pf-amt-mark" + (value === snap(m.v) ? " on" : "")} onClick={() => onChange(snap(m.v))}>{m.k}</button>
        ))}
      </div>
      <div className="pf-fx-note">{all && all.over > 0 && all.under > 0 ? `${all.over === 1 ? "1 bid is" : `${all.over} bids are`} at or over this price. Accept ${all.over === 1 ? "it" : "one"} instead. ` : ""}{`${signedPct(value / their - 1)} vs ${all ? "best " : ""}bid${ask === undefined ? "" : `, ${signedPct(value / ask - 1)} vs ask`}. ${capFirst(net)} at closing. ${rule}`}</div>
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={all?.under === 0} title={all?.under === 0 ? "Every bid is at or over this price. Accept one instead." : undefined} onClick={onSend}>{all ? `Counter ${all.under} at` : "Send counter,"} {usdExact(value)}</button>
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
      {q.ok && <OffMarket bbls={[bbl]} />}
      <Acts><button type="button" className="btn btn-sm btn-buy" disabled={!q.ok} onClick={() => useStore.getState().sellLandLeaseBack(bbl)}>Sell land{!q.ok ? "" : q.toOwner < 0 ? `, pay ${usd(-q.toOwner)}` : `, net ${usd(q.toOwner)}`}</button></Acts>
    </>
  );
}

// ---------------------------------------------------------------- the panel

export function SaleBench({ f, game, parcels }: P) {
  useNativeReads();
  const { h, bbl } = f;
  const p: P = { f, game, parcels };
  const value = f.memo?.value ?? cityAppraisal(game, bbl).v;
  const row = useRows(bbl);
  const syn = !!game.syndications?.[bbl];
  const who = syn ? "LPs" : h.fundShare && fundLive(game) ? `${fundName(game)} ${pc(h.fundShare)}` : h.jv ? `${h.jv.partner} ${pc(h.jv.share)}` : "";
  return (
    <div className="pf-bench pf-sale">
      {/* keyed by the building too: a price typed for one never carries over to the next */}
      {h.sale ? <ListedStep key={`${bbl}:${h.sale.listedM}`} {...p} value={value} row={row} /> : <PriceStep key={bbl} {...p} value={value} row={row} />}
      {who && row("owners", "Partners", who, () => <PartnerLever {...p} />)}
      {f.built && !h.groundLeased && row("land", h.groundRentOut ? "Ground lease" : "Land sale-leaseback", h.groundRentOut ? `${usd(h.groundRentOut.rentYr)}/yr` : "", () => <LandLever {...p} />)}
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
