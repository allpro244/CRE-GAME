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
 * answers, with its own number, quick picks and Send. Under it, one bar shows where
 * the price goes: costs, the lender, the tax man, partners, you.
 *
 * Four steps across the top say where the sale stands: Price, On the market,
 * Offers, Closing. The panel shows the controls for the step you are on.
 *
 * Partners, where there are any, and selling the land sit below as levers.
 *
 * Every figure is the engine's own (saleProceedsToSeller, sellerCashAtClose,
 * contractNoiYr on asIfOwned at the price, capRateFor,
 * leaseholdQuote...). Every button is the store's own action.
 */
import { fundLive, fundName, fundPart } from "@/ui/kit/Owner";
import { nativeReadsVersion } from "@/iface/runtime";
import { useMemo, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent, type KeyboardEvent as RKeyboardEvent } from "react";
import { useStore } from "@/state/store";
import type { GameState, Holding, SaleInstructions } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { appraise, asIfOwned, capRateFor, contractNoiYr, isLeasedFee, ownedContractNoiYr, marketAppraisal, physicalOcc } from "@/iface/gen/value";
import { GROUND_FMV_RESET_M } from "@/shared/value";
import { counterFrom, quietFeeRate, saleClosesIntoExchange, saleExchangeLadder, saleProceedsToSeller, sellerCashAtClose } from "@/iface/gen/actions";
import { bestPlan } from "@/iface/gen/plans";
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
import { ExchangeNote, SaleAcceptConfirm, exchangeLine } from "@/ui/panels/SaleConfirm";
import { buyerPlanWords, lostBidWords } from "@/ui/panels/purchaseTerms";
import { usd } from "@/ui/format";
import type { LeverKey } from "./read";
import { Effect, Lever, Acts, Choice, type Fx, type P } from "./Bench";
import { OnStage } from "./Stage";
import { LineChart } from "@/ui/Chart";
import { useNativeReads } from "@/state/nativeReads";

const pc = (x: number) => `${Math.round(x * 100)}%`;
const vsAp = (v: number, mid: number) => {
  if (!(mid > 0)) return "appraised at $0";
  const d = v / mid - 1;
  return Math.abs(d) < 0.005 ? "at today's appraisal" : `${Math.abs(Math.round(d * 100))}% ${d > 0 ? "over" : "under"} today's appraisal`;
};
/** What a sale puts in your account, or what it asks you to pay in. */
const cashWords = (net: number) => (net < 0 ? `you pay in ${usd(-net)}` : `cash to you ${usd(net)}`);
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

/** The holding as if listed this way, so the fee is the one that process charges. */
const asMode = (h: Holding, mode: "marketed" | "quiet"): Holding => ({ ...h, sale: { ...(h.sale ?? { ask: 0, listedM: 0 }), mode } });

/** The lowest price that leaves you nothing to pay in at the closing (sellerCashAtClose is rising in price). */
function chequeLine(game: GameState, parcels: ParcelTable, h: Holding, hi: number): number {
  if (sellerCashAtClose(game, parcels, h, 0) >= 0) return 0;
  if (sellerCashAtClose(game, parcels, h, hi) < 0) return hi;
  let a = 0, b = hi;
  for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (sellerCashAtClose(game, parcels, h, m) < 0) a = m; else b = m; }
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
  const commit = () => {
    if (text === null) return;
    const n = parsePrice(text);
    if (Number.isFinite(n)) {
      setMoved(n < min ? `Lowest price here: ${usd(min)}` : n > max ? `Highest price here: ${usd(max)}` : null);
      onChange(Math.max(min, Math.min(max, n)));
    }
    setText(null);
  };
  return (
    <>
    <div className="pf-pin-in">
      <button type="button" className="btn btn-sm" aria-label={`${label}: lower`} disabled={value <= min} onClick={() => { setMoved(null); onChange(clamp(value - step)); }}>−</button>
      <input type="text" inputMode="decimal" aria-label={label} value={text ?? `$${value.toLocaleString("en-US")}`}
        onFocus={(e) => { setMoved(null); setText(String(value)); requestAnimationFrame(() => e.target.select()); }}
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setText(null); }} />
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
function PriceLine({ min, max, step, band, cheque, handles, pins, marks }: {
  min: number; max: number; step: number; band: { lo: number; mid: number; hi: number }; cheque: number;
  handles: Handle[]; pins: Pin[]; marks?: { at: number; k: string; t: string }[];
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
            title={`${p.label} · ${usd(p.v)}`} onClick={p.onPick}>
            {p.on && <span style={(p.v - min) / span > 0.75 ? { transform: "rotate(45deg) translateX(calc(-100% - 20px))" } : undefined}>{p.label}</span>}
          </button>
        ))}
      </div>
      <div className={"pf-pl-track" + (handles.some((x) => x.kind === "take" || x.kind === "pass") ? " pf-pl-two" : "")} ref={ref} onPointerDown={(e) => { if (first) { first.set(at(e.clientX)); } }}>
        {cheque > min && <i className="pf-pl-cheque" style={{ width: pos(cheque) }} title={`Below ${usd(cheque)} the sale does not cover what is owed: you pay in at the closing.`} />}
        <i className="pf-pl-band" style={{ left: pos(band.lo), width: `calc(${pos(band.hi)} - ${pos(band.lo)})` }} title={`The appraiser's range: ${usd(band.lo)} to ${usd(band.hi)}`} />
        <b className="pf-pl-mid" style={{ left: pos(band.mid) }} title={`Appraised value ${usd(band.mid)}`} />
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
        <span style={{ left: pos(band.mid) }} className="pf-pl-axis-mid">today's appraisal {usd(band.mid)}</span>
        <span>{usd(max)}</span>
      </div>
      {marks && marks.length > 0 && first && (
        <div className="pf-amt-marks">
          {marks.map((m) => (
            <button key={m.k} type="button" title={m.t} className={"pf-amt-mark" + (Math.abs(first.v - m.at) < step ? " on" : "")} onClick={() => first.set(snap(m.at))}>{m.k}</button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- what reaches you, at every price

/**
 * CASH TO YOU AT EACH PRICE, on the stage: sellerCashAtClose swept across the
 * price line's own range, so the line above and the curve below read the same
 * prices left to right. Below zero the closing asks you for a cheque.
 */
function NetCurve({ game, parcels, h, lo, hi, at, atLabel }: { game: GameState; parcels: ParcelTable; h: Holding; lo: number; hi: number; at: number; atLabel: string }) {
  useNativeReads();
  const N = 41;
  const prices = useMemo(() => Array.from({ length: N }, (_, i) => lo + ((hi - lo) * i) / (N - 1)), [nativeReadsVersion(), lo, hi]);
  const nets = useMemo(() => prices.map((px) => sellerCashAtClose(game, parcels, h, px)), [nativeReadsVersion(), game, parcels, h, prices]);
  const here = sellerCashAtClose(game, parcels, h, at);
  return (
    <div className="pf-net">
      <div className="pf-net-h">
        <span>Cash to you at closing, at each price</span>
        <span>{atLabel}, {usd(at)}: <b className={here < 0 ? "pf-bad" : ""}>{here < 0 ? `you pay in ${usd(-here)}` : usd(here)}</b></span>
      </div>
      {/* the dashed upright is the price under study; the chart's own dot marks the end of the line */}
      <LineChart height={170} split={hi > lo ? ((at - lo) / (hi - lo)) * (N - 1) : undefined} series={[{ label: "Cash to you", color: "var(--teal)", pts: nets }]}
        bands={nets.some((v) => v < 0) ? [{ at: 0, label: "below this line you pay in" }] : []}
        yFmt={(v) => usd(v)} xLabels={[usd(lo), usd(hi)]} xAt={(i) => `at ${usd(prices[i])}`} />
    </div>
  );
}

// ---------------------------------------------------------------- where the price goes

/** The price as one bar: costs of sale, the lender, the tax, partners, and what reaches you. */
function WhereItGoes({ game, parcels, h, price }: { game: GameState; parcels: ParcelTable; h: Holding; price: number }) {
  useNativeReads();
  const p = saleProceedsToSeller(game, parcels, h, price);
  const yours = sellerCashAtClose(game, parcels, h, price);
  const exchange = saleClosesIntoExchange(game, h, p.tax);
  const costs = price - p.net;
  const lender = p.loanPayoff + p.kick + p.breakFee + p.release;
  const tax = exchange ? 0 : p.tax;
  const held = p.deposits + p.bills;
  const others = Math.max(0, price - costs - lender - held - tax - Math.max(0, yours));
  const other = fundLive(game) && fundPart(game, h) > 0 ? { name: fundName(game), share: fundPart(game, h) } : h.jv ? { name: h.jv.partner, share: h.jv.share } : null;
  const segs: { k: string; v: number; c: string; title: string }[] = [
    { k: "Costs", v: costs, c: "pf-go-cost", title: "Broker's fee, transfer tax and closing costs" },
    { k: "Lender", v: lender, c: "pf-go-loan", title: `Loan payoff ${usd(p.loanPayoff)}${p.breakFee ? ` · prepayment penalty ${usd(p.breakFee)}` : ""}${p.kick ? ` · lender's share of the gain ${usd(p.kick)}` : ""}${p.release ? ` · extra to release it from the portfolio facility ${usd(p.release)}` : ""}${p.forgiven ? ` · the lender writes off ${usd(p.forgiven)}` : ""}` },
    { k: p.bills > 0 ? "Deposits, bills" : "Deposits", v: held, c: "pf-go-held", title: `The tenants' deposits, handed to the buyer: ${usd(p.deposits)}${p.bills > 0 ? ` · brokers' bills still unpaid ${usd(p.bills)}` : ""}` },
    { k: "Tax", v: tax, c: "pf-go-tax", title: `Tax on the ${usd(p.gain)} you make over its cost less depreciation` },
    { k: other ? other.name : "Investors", v: others, c: "pf-go-them", title: other ? `${other.name} owns ${pc(other.share)} of the building` : "Your investors' part" },
    { k: "You", v: Math.max(0, yours), c: "pf-go-you", title: "Cash into your account at the closing" },
  ].filter((s) => s.v >= 1);
  const tot = Math.max(1, segs.reduce((a, s) => a + s.v, 0));
  return (
    <div className="pf-go">
      <div className="pf-go-bar">
        {segs.map((s) => <i key={s.k} className={s.c} style={{ width: `${((s.v / tot) * 100).toFixed(2)}%` }} title={`${s.k} ${usd(s.v)} · ${s.title}`} />)}
      </div>
      <div className="pf-go-key">
        {segs.map((s) => <span key={s.k} title={s.title}><i className={s.c} />{s.k} <b>{usd(s.v)}</b></span>)}
        {yours < 0 && <span className="pf-bad"><i className="pf-go-short" />You pay in <b>{usd(-yours)}</b></span>}
      </div>
      <ExchangeNote className="pf-fx-note" line={exchangeLine(game, parcels, h, price)} />
      {exchange && <ExchangeLadder game={game} parcels={parcels} h={h} price={price} />}
    </div>
  );
}

/**
 * HOLD OR SELL (playtest I4): your read of the building kept, less its debt,
 * against what the close puts in your account at this price. engine/holdSell.ts.
 */
function HoldOrSell({ game, parcels, f, h, price }: { game: GameState; parcels: ParcelTable; f: P["f"]; h: Holding; price: number }) {
  useNativeReads();
  // h: the holding as the sale would run (asMode: marketed or off-market), the same one "Where it goes" reads
  const v = useMemo(() => { try { return holdVsSell(game, parcels, f.rec, h, price); } catch { return null; } }, [nativeReadsVersion(), game, parcels, f.rec, h, price]);
  if (!v || !(v.keep > 0) || !(price > 0)) return null;
  const close = Math.abs(v.edge) < price * 0.02;
  const owed = game.leasingPayables?.some((x) => x.bbl === h.bbl) ? "deposits and unpaid bills" : "tenants' deposits";
  return (
    <div className="pf-hold-sell" title={"Keep it: what the building is worth to you, from the rent on your leases and the empty space let at the market's pace, less what you owe on it. You pay no costs of sale, and no tax until you sell.\nSell: the cash you get at this price, after costs, the lender and the tax."}>
      <div className="pf-hold-sell-row"><span>Keep it</span><b>{usd(v.keepEquity)}</b>
        <em>worth {usd(v.keep)} to you{v.debt > 0 ? `, less ${usd(v.debt)} of debt` : ""}{v.owed >= 1 ? `${v.debt > 0 ? " and" : ", less"} ${usd(v.owed)} of ${owed}` : ""} · no tax until you sell</em></div>
      <div className="pf-hold-sell-row"><span>Sell at {usd(price)}</span><b>{usd(v.sellCash)}</b>
        <em>after {usd(v.costs)} of costs{v.payoff > 0 ? `, ${usd(v.payoff)} to the lender` : ""}{v.owed >= 1 ? `, ${usd(v.owed)} of ${owed}` : ""}{v.exchange ? ", with the tax put off" : v.tax > 0 ? `, ${usd(v.tax)} of tax` : ", no tax"}</em></div>
      <div className="pf-hold-sell-verdict">
        {v.shared ? "Partners or investors share the sale. The cash above is your part; what keeping is worth is for the whole building."
          : close ? "About even: selling at this price gives you about what keeping it is worth."
          : v.edge > 0 ? <>Keeping it is worth <b>{usd(v.edge)}</b> more to you.</>
          : <>Selling at this price gives you <b>{usd(-v.edge)}</b> more than keeping it is worth.</>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the steps

const STEPS = ["Price", "On the market", "Offers", "Closing"] as const;

function Steps({ at }: { at: number }) {
  return (
    <ol className="pf-steps">
      {STEPS.map((s, i) => <li key={s} className={i < at ? "done" : i === at ? "on" : ""}><i>{i < at ? "✓" : i + 1}</i>{s}</li>)}
    </ol>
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
      <span>The broker may</span>
      <button type="button" className={"pf-amt-mark" + (take !== null ? " on" : "")} aria-pressed={take !== null}
        title="Any offer at or above this price is accepted without asking you. If the sale would leave you owing money, it waits for you."
        onClick={() => setTake(take === null ? Math.round(Math.max(ask, mid) * 1.05) : null)}>accept anything over…</button>
      <button type="button" className={"pf-amt-mark" + (pass !== null ? " on" : "")} aria-pressed={pass !== null}
        title="Any offer under this price is declined without asking you."
        onClick={() => setPass(pass === null ? Math.round(Math.min(ask, mid) * 0.9) : null)}>decline anything under…</button>
      {bad && <span className="pf-bad">The decline price must be under the accept price.</span>}
    </div>
  );
  const handles: Handle[] = [
    ...(take !== null ? [{ id: "take", v: take, set: setTake, label: `accept from ${usd(take)}`, kind: "take" as const }] : []),
    ...(pass !== null ? [{ id: "pass", v: pass, set: setPass, label: `decline under ${usd(pass)}`, kind: "pass" as const }] : []),
  ];
  const same = (start?.acceptAtOrAbove ?? null) === take && (start?.declineBelow ?? null) === pass;
  return { ins, bad, toggles, handles, same };
}

// ---------------------------------------------------------------- step 1: price it and list it

function PriceStep({ f, game, parcels, value }: P & { value: number }) {
  useNativeReads();
  const { h, bbl } = f;
  const ap = appraise(bbl, value);
  const mid = ap.mid;
  const cap0 = capAt(game, parcels, f, mid);
  // the line reaches what the income is worth at this building's market cap, not just 1.4x a deliberately low appraisal
  const incomeVal = cap0 && cap0.mkt ? cap0.noi / (cap0.mkt / 100) : 0;
  // up to double the appraisal (owner, 2026-12-07): an ask is the seller's to name; buyers answer it
  const hi = Math.round(Math.max(mid * 2, incomeVal * 1.3));
  const lo = Math.round(mid * 0.6);
  const step = nicePriceStep(mid);
  const [ask, setAsk] = useState(Math.round(mid / step) * step);
  const [picked, setMode] = useState<"marketed" | "quiet">("marketed");
  // a campaign you pulled keeps the brokers away for three months; the quiet way stays open
  const campaignFrom = h.lastCampaignM !== undefined ? h.lastCampaignM + CAMPAIGN_REST_M : 0;
  const resting = game.month < campaignFrom;
  const mode = resting ? "quiet" : picked;
  const I = useInstructions(undefined, ask, mid);
  const cheque = useMemo(() => chequeLine(game, parcels, asMode(h, mode), hi), [nativeReadsVersion(), game, parcels, h, mode, hi]);
  const c = capAt(game, parcels, f, ask);
  const qf = quietFeeRate(game);
  const fee = (m: "marketed" | "quiet") => Math.round(ask * (m === "marketed" ? 0.025 : qf));
  const hm = asMode(h, mode);
  return (
    <>
      <OnStage title="The price">
        <div className="pf-ask-top"><span>Your asking price · drag it</span><b>{usd(ask)}<em className={ask > mid * 1.12 ? "pf-over" : ask < mid * 0.95 ? "pf-under" : ""}>{vsAp(ask, mid)}</em></b></div>
        <PriceLine min={lo} max={hi} step={step} band={ap} cheque={cheque} pins={[]}
          handles={[{ id: "ask", v: ask, set: setAsk, label: `ask ${usd(ask)}`, kind: "ask" }, ...I.handles]}
          marks={[
            { at: mid * 0.92, k: "Quick", t: "8% under appraisal, to sell fast" }, { at: mid, k: "Fair", t: "At appraisal" }, { at: mid * 1.15, k: "Reach", t: "15% over appraisal. It may take long to sell." },
            ...(incomeVal > mid * 1.2 ? [{ at: incomeVal, k: "Market cap rate", t: "What the building's income is worth at the cap rate buyers pay today" }] : []),
          ]} />
        <NetCurve game={game} parcels={parcels} h={hm} lo={lo} hi={hi} at={ask} atLabel="At your asking price" />
      </OnStage>
      <PriceInput label="Your asking price" value={ask} onChange={setAsk} min={lo} max={hi} step={step} />
      <div className="pf-dim pf-lever-text">This is {vsAp(ask, mid)}. Drag it on the price line, or type it.</div>
      {c && (
        <div className="pf-lever-text pf-dim" title="The income is what your leases bring a new owner, after the property tax, which is set again at the sale price.">
          {c.noi > 0
            ? <>At this price a buyer earns <b className="pf-mono">{c.cap.toFixed(2)}%</b> a year on {isLeasedFee(h) ? "the ground rent" : "the building's income"} of {usd(c.noi)}.</>
            // playtest B3: "a buyer reads −3.25% on −$25K NOI" was a number with no meaning
            : <>The building earns nothing for a buyer today ({usd(c.noi)} a year at this price). A buyer pays for what it could earn once let.</>}
          {c.mkt !== null && <> Buyers of buildings like this one get {c.mkt.toFixed(2)}% (the market cap rate).</>}
          {ask < mid * 0.95 ? " Priced to sell fast." : ask > mid * 1.12 ? " Expect a slow sale." : ""}
        </div>
      )}
      <div className="pf-choices pf-two">
        <Choice on={mode === "marketed"} now={false} label="Marketed" right={`${usd(fee("marketed"))} fee`}
          blurb={resting ? `Not yet. You took it off the market in ${monthLabel(h.lastCampaignM!)}, so a broker campaign can start again in ${monthLabel(campaignFrom)}.`
            : "A broker brings in all the buyers at once. Bids arrive in 2 months. The sale closes 2 months after you accept one."} onPick={() => { if (!resting) setMode("marketed"); }} />
        <Choice on={mode === "quiet"} now={false} label="Off-market" right={qf <= 0.0001 ? "no fee" : `${usd(fee("quiet"))} fee`}
          blurb={`No broker campaign. One buyer comes at a time, so you may miss the best price.${qf < 0.015 ? " The more firms you have dealt with, the lower the fee." : ""}`} onPick={() => setMode("quiet")} />
      </div>
      <div className="pf-sub-h">Where {usd(ask)} goes</div>
      <WhereItGoes game={game} parcels={parcels} h={hm} price={ask} />
      <div className="pf-sub-h">Keep it, or sell at {usd(ask)}?</div>
      <HoldOrSell game={game} parcels={parcels} f={f} h={hm} price={ask} />
      {I.toggles}
      <Acts>
        <button type="button" className="btn btn-sm btn-sell" disabled={I.bad}
          onClick={() => useStore.getState().listSale(bbl, ask, mode, I.ins ?? undefined)}>
          List it · {mode === "marketed" ? "marketed" : "off-market"} at {usd(ask)}
        </button>
      </Acts>
    </>
  );
}

// ---------------------------------------------------------------- steps 2-4: listed

function ListedStep({ f, game, parcels, value }: P & { value: number }) {
  useNativeReads();
  const { h, bbl } = f;
  const sale = h.sale!;
  const st = useStore.getState();
  const ap = appraise(bbl, value);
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
    { id: "ask", v: askOpen ? ask : sale.ask, label: askOpen && ask !== sale.ask ? `new asking price ${usd(ask)}` : `you ask ${usd(sale.ask)}`, kind: "ask", on: askOpen },
    ...(counterPx !== null ? [{ id: "counter", v: counterPx, label: `counter ${usd(counterPx)}`, kind: "counter" as const, on: true }] : []),
    ...bids.map((b, i) => ({ id: `b${i}`, v: b.price, label: b.name, kind: (b.dropped ? "dropped" : "bid") as Pin["kind"], on: sel === i && counterPx === null, onPick: () => { setSel(sel === i ? null : i); setCounterPx(null); } })),
    ...(offer ? [{ id: "offer", v: offer.price, label: offer.from ?? "Offer", kind: "offer" as const, on: sel === null && counterPx === null }] : []),
  ];
  const stage = contract ? 3 : offer || live.length ? 2 : 1;
  const closeNet = (px: number) => sellerCashAtClose(game, parcels, h, px);
  const c = offer ? capAt(game, parcels, f, offer.price) : null;
  const u = offer && f.built ? unitStatus(f.rec, h, game.month) : null;
  const occ = offer && f.built ? physicalOcc(f.rec, h) : null;
  // a counter sits above the number it answers
  const cb = (px: number) => { const b = counterPriceBounds(px, mid); return { ...b, min: Math.max(b.min, px + b.step) }; };
  // one counter a month to each buyer; a best and final is final, and a retrade or an agreed number stands
  const canCounter = sel !== null
    ? !!bids[sel] && !bids[sel].dropped && bids[sel].counterM !== game.month && (sale.round ?? 0) === 0
    : !!offer && !offer.countered && !contract && !offer.retrade && offer.counterM !== game.month;
  // only the broker's instructions drag on the line once listed: no ask handle, so a click on the line moves nothing
  const handles: Handle[] = sale.unsolicited ? [] : I.handles;
  const counterBox = (to: string, their: number) => counterPx !== null && canCounter && (
    <CounterBox to={to} their={their} ask={sale.ask} mid={mid} value={counterPx} bounds={cb(their)} net={cashWords(closeNet(counterPx))}
      onChange={setCounterPx} onCancel={() => setCounterPx(null)}
      onSend={() => { if (sel !== null) st.counterBid(bbl, sel, counterPx); else st.counterSale(bbl, counterPx); setCounterPx(null); }} />
  );
  return (
    <>
      <Steps at={stage} />
      {confirm && (() => {
        const px = confirm.bid !== undefined ? bids[confirm.bid].price : offer!.price;
        return (
          <SaleAcceptConfirm address={parcels[bbl]?.address ?? bbl} price={px} net={closeNet(px)} exchangeNote={exchangeLine(game, parcels, h, px)}
            contract={confirm.bid !== undefined} onCancel={() => setConfirm(null)}
            onConfirm={() => {
              if (confirm.bid !== undefined) st.takeBid(bbl, confirm.bid, bids[confirm.bid]?.name);
              else st.acceptOffer(bbl);
              setConfirm(null); setSel(null);
            }} />
        );
      })()}
      <OnStage title="The price">
        <div className="pf-ask-top">
          <span>{sale.unsolicited ? "Not for sale; an offer came in" : sale.mode === "marketed" ? "Marketed since" : "Off-market since"} {monthLabel(sale.listedM)}{sale.callM !== undefined && !live.length ? ` · bids arrive ${monthLabel(sale.callM)}` : ""}</span>
          <b>{usd(sale.ask)}<em>{vsAp(sale.ask, mid)}</em></b>
        </div>
        <PriceLine min={lo} max={hi} step={step} band={ap} cheque={cheque} pins={pins} handles={handles} />
        {bids.length + (offer ? 1 : 0) > 0 && <div className="pf-dim pf-lever-text">Each pin is a bid or an offer. Click one to study it, then answer it on the right.</div>}
        <NetCurve game={game} parcels={parcels} h={h} lo={lo} hi={hi} at={focus}
          atLabel={counterPx !== null ? "At your counter" : sel !== null && bids[sel] ? `At the bid from ${bids[sel].name}` : offer ? "At the offer" : "At your asking price"} />
      </OnStage>
      <div className="pf-ask-top">
        <span>Asking</span>
        <b>{usd(sale.ask)}<em>{vsAp(sale.ask, mid)}</em></b>
      </div>

      {/* THE BIDS: everybody who turned up, at once. Pick one to study it on the line and in the bar. */}
      {bids.length > 0 && (
        <div className="pf-bids">
          {mid > 0 && <div className="pf-dim pf-lever-text">Each bid's percent is against today's appraisal of {usd(mid)}.</div>}
          {bids.map((b, i) => (
            <div key={b.name + i} className={"pf-bid" + (b.dropped ? " pf-dim" : "") + (sel === i ? " on" : "")}>
              <button type="button" className="pf-bid-main" onClick={() => { setSel(sel === i ? null : i); setCounterPx(null); }}>
                <b>{b.name}</b>
                <span className="pf-mono">{usd(b.price)}</span>
                <em title="Against today's appraisal">{mid > 0 ? `${b.price >= mid ? "+" : "−"}${Math.abs(Math.round((b.price / mid - 1) * 100))}%` : ""}</em>
                <span className="pf-bid-note">{b.dropped ? lostBidWords(b.note) : [buyerPlanWords(b.plan || planOf(b.firmId)), b.note].filter(Boolean).join(" ")}</span>
              </button>
              {sel === i && !b.dropped && (
                <div className="pf-bid-acts">
                  <FirmLink name={b.name} id={b.firmId} />
                  <button type="button" className="btn btn-sm btn-buy" onClick={() => setConfirm({ bid: i })}>Accept {usd(b.price)} · {cashWords(closeNet(b.price))}</button>
                  {canCounter && <button type="button" className={"btn btn-sm" + (counterPx !== null ? " on" : "")} onClick={() => setCounterPx(counterPx === null ? counterFrom(sale.ask, b.price) : null)}>{counterPx === null ? "Counter…" : "Close counter"}</button>}
                </div>
              )}
              {sel === i && !b.dropped && counterBox(b.name, b.price)}
            </div>
          ))}
          {(sale.round ?? 0) === 0 && live.length > 1 && (
            <Acts><button type="button" className="btn btn-sm" onClick={() => st.runBestAndFinal(bbl)}>Best and final to the top {Math.min(3, live.length)}</button></Acts>
          )}
          {(sale.round ?? 0) === 0 && live.length > 1 && <div className="pf-fx-note">One last round. Each bidder raises, holds or drops out. You cannot counter after it.</div>}
          {(sale.round ?? 0) > 0 && <div className="pf-fx-note">Best and final is done, so you cannot counter. When you accept a bid the buyer checks its numbers first: it may still lower its price or withdraw.</div>}
        </div>
      )}

      {/* THE OFFER ON THE TABLE (or the contract) */}
      {offer && sel === null && (
        <div className={"pf-offer" + (offer.retrade ? " pf-offer-retrade" : "")}>
          <div className="pf-offer-h">
            <span>{offer.retrade ? "The buyer cut its price" : contract ? "Under contract" : "Offer"}{offer.from ? <> · <FirmLink name={offer.from} id={offer.firmId} /></> : null}</span>
            <b>{usd(offer.price)}</b>
          </div>
          <div className="pf-fx-note">
            {offer.retrade ? `${offer.retrade[0].toUpperCase()}${offer.retrade.slice(1)}. ` : ""}{contract ? `The sale closes by itself in ${monthLabel(offer.expiresM)}.` : `Answer it by ${monthLabel(offer.expiresM)}.`}
            {offer.cover ? ` The next best bid was ${usd(offer.cover.price)}, from ${offer.cover.from}.` : ""}
          </div>
          <Effect rows={[
            ...(c ? [{ k: "Buyer's cap rate", a: c.mkt !== null ? `market ${c.mkt.toFixed(2)}%` : "", b: c.noi > 0 ? `${c.cap.toFixed(2)}%` : "no income", tone: (offer.price < mid * 0.95 ? "bad" : undefined) as Fx["tone"], title: "What the buyer earns a year at its price, from your leases. Market: what buyers pay today for a building like this." }] : []),
            { k: "Against your asking price", a: usd(sale.ask), b: Math.abs(offer.price / sale.ask - 1) < 0.0005 ? "the same" : `${offer.price > sale.ask ? "+" : "−"}${Math.abs((offer.price / sale.ask - 1) * 100).toFixed(1)}%`, tone: offer.price < sale.ask * 0.92 ? "bad" : undefined },
            ...(occ !== null && u ? [{ k: "How full it is", a: "", b: `${pc(occ)} let · ${u.leased} of ${u.total} spaces` }] : []),
          ]} />
        </div>
      )}

      {offer && sel === null && (
        <Acts>
          <button type="button" className="btn btn-sm btn-buy" onClick={() => setConfirm({})}>{contract ? "Close now" : `Accept ${usd(offer.price)}`} · {cashWords(closeNet(offer.price))}</button>
          {!contract && <button type="button" className="btn btn-sm" onClick={() => st.declineOffer(bbl)}>Decline</button>}
          {canCounter && <button type="button" className={"btn btn-sm" + (counterPx !== null ? " on" : "")} onClick={() => setCounterPx(counterPx === null ? counterFrom(sale.ask, offer.price) : null)}>{counterPx === null ? "Counter…" : "Close counter"}</button>}
        </Acts>
      )}
      {offer && sel === null && counterBox(offer.from ?? "the buyer", offer.price)}

      <div className="pf-sub-h">Where {usd(focus)} goes{counterPx !== null ? " (at your counter)" : ""}</div>
      <WhereItGoes game={game} parcels={parcels} h={h} price={focus} />
      <HoldOrSell game={game} parcels={parcels} f={f} h={h} price={focus} />

      {stage < 3 && (
        <div className="pf-listing-acts">
          {!sale.unsolicited && I.toggles}
          {askOpen && (
            <div className="pf-askbox">
              <div className="pf-askbox-h"><b>Your asking price</b><span className="pf-dim">now {usd(sale.ask)} · {vsAp(sale.ask, mid).trim()}</span></div>
              <PriceInput label="New asking price" value={ask} onChange={setAsk} min={Math.round(mid * 0.5)} max={Math.round(mid * 2)} step={step} />
              <div className="pf-amt-marks">
                {[{ k: "today's appraisal", v: mid }, { k: "−5%", v: sale.ask * 0.95 }, { k: "−10%", v: sale.ask * 0.9 }, { k: "+5%", v: sale.ask * 1.05 }].map((m) => (
                  <button key={m.k} type="button" className={"pf-amt-mark" + (Math.abs(ask - Math.round(m.v / step) * step) < step / 2 ? " on" : "")} onClick={() => setAsk(Math.round(m.v / step) * step)}>{m.k}</button>
                ))}
              </div>
              <div className="pf-fx-note">{ask < sale.ask ? "A lower price draws offers, and tells buyers you want to sell." : ask > sale.ask ? "Raising the price now loses buyers." : "Pick a new price."} This does not answer an offer. To answer one, use Counter on the offer.</div>
              <Acts>
                <button type="button" className="btn btn-sm btn-buy" disabled={ask === sale.ask} onClick={() => { st.reprice(bbl, ask); setAskOpen(false); }}>
                  {ask === sale.ask ? "Change the price" : `${ask < sale.ask ? "Cut" : "Raise"} the price to ${usd(ask)}`}
                </button>
                <button type="button" className="btn btn-sm" onClick={() => { setAsk(sale.ask); setAskOpen(false); }}>Cancel</button>
              </Acts>
            </div>
          )}
          <Acts>
            {!askOpen && <button type="button" className="btn btn-sm" onClick={() => { setAsk(sale.ask); setAskOpen(true); }}>Change the asking price…</button>}
            {!sale.unsolicited && !I.same && (
              <button type="button" className="btn btn-sm" disabled={I.bad} onClick={() => st.setSaleInstructions(bbl, I.ins)}>
                {I.ins ? "Save these limits" : "Remove the limits"}
              </button>
            )}
            <button type="button" className="btn btn-sm btn-sell" onClick={() => st.delistSale(bbl)}>Take it off the market</button>
          </Acts>
          {!sale.unsolicited && (sale.mode === "marketed" || live.length > 0 || !!offer) && (
            <div className="pf-fx-note">{live.length > 0 ? "The bids are lost. " : offer ? "The offer is lost. " : ""}{sale.mode === "marketed" ? `A broker campaign can start again in ${CAMPAIGN_REST_M} months.` : ""}</div>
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
export function CounterBox({ to, their, ask, mid, midName = "today's appraisal", value, bounds, net, rule = "You can send one counter a month. They may raise, hold or leave.", onChange, onSend, onCancel }: {
  to: string; their: number; ask?: number; mid: number; midName?: string; value: number; bounds: { min: number; max: number; typedMax: number; step: number };
  /** What reaches you at the counter, in words. */
  net: string; rule?: string;
  onChange: (n: number) => void; onSend: () => void; onCancel: () => void;
}) {
  const step = bounds.step;
  const snap = (v: number) => Math.max(bounds.min, v === ask ? ask : Math.round(v / step) * step);
  const picks = [
    ...(ask !== undefined && ask > their ? [{ k: `asking price ${usd(ask)}`, v: ask }, { k: "halfway", v: (ask + their) / 2 }] : []),
    { k: "+2% on theirs", v: their * 1.02 }, { k: "+5% on theirs", v: their * 1.05 },
    ...(mid > their ? [{ k: `${midName} ${usd(mid)}`, v: mid }] : []),
  ];
  return (
    <div className="pf-counterbox">
      <div className="pf-askbox-h"><b>Counter to {to}</b><span className="pf-dim">they offer {usd(their)}{ask !== undefined && ` · your asking price stays ${usd(ask)}`}</span></div>
      <PriceInput label="Counter price" value={value} onChange={onChange} min={bounds.min} max={bounds.typedMax} step={step} />
      <div className="pf-amt-marks">
        {picks.map((m) => (
          <button key={m.k} type="button" className={"pf-amt-mark" + (value === snap(m.v) ? " on" : "")} onClick={() => onChange(snap(m.v))}>{m.k}</button>
        ))}
      </div>
      <div className="pf-fx-note">{`${((value / their - 1) * 100).toFixed(1)}% over their offer${ask === undefined ? "" : `, ${value === ask ? "at" : value > ask ? `${((value / ask - 1) * 100).toFixed(1)}% over` : `${((1 - value / ask) * 100).toFixed(1)}% under`} your asking price`}. If they agree: ${net} at closing. ${rule}`}</div>
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" onClick={onSend}>Send counter · {usd(value)}</button>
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
        <Effect rows={[
          { k: "Paid in, of what was promised", a: usd(syn.lpCommit), b: usd(syn.lpCalled) },
          { k: "Paid back to investors", a: "", b: usd(syn.lpDist) },
          { k: `Still owed at ${pc(syn.pref)} a year`, a: "", b: syn.owedAtPref <= 0 ? "paid" : usd(syn.owedAtPref) },
          { k: `Left to reach ${pc(syn.hurdle)} a year`, a: "", b: syn.owedAtHurdle <= 0 ? "reached · you earn the extra share" : usd(syn.owedAtHurdle), tone: syn.owedAtHurdle <= 0 ? "good" : undefined },
          { k: "Their money and yours: your part · theirs", a: usd(syn.equity), b: `${usd(syn.yours)} · ${usd(syn.theirs)}` },
        ]} note={`${syn.investor} since ${monthLabel(syn.formedM)}: investors get their money back plus ${pc(syn.pref)} a year first. Once they have made ${pc(syn.hurdle)} a year, you keep an extra ${pc(syn.promote)} of the profit.${syn.flags.length ? ` Warnings: ${syn.flags.join(", ")}.` : ""}`} />
        {q.ok ? (
          <Acts>
            <button type="button" className="btn btn-sm btn-buy" disabled={room < q.total} title={`Their share if the building sold at its ${usd(q.appraisal)} appraised value, with no broker.`}
              onClick={() => useStore.getState().recapBuyout(bbl)}>Buy the investors out · {usd(q.total)}</button>
          </Acts>
        ) : <div className="pf-lever-text pf-dim">Buy them out: {q.why}</div>}
      </>
    );
  }
  if (h.fundShare && game.fund && !game.fund.settled) {
    const fp = Math.round(h.fundShare * 100);
    return <div className="pf-lever-text">Your fund owns {fp}% of this building, and gets that share of its cash flow and of any sale. It pays that share of the costs too. You cannot sell the land or pledge the building on your own. When the fund ends you buy its share at appraised value.</div>;
  }
  if (h.jv) {
    const cost = buyoutCost(game, parcels, h);
    return (
      <>
        <div className="pf-lever-text">{h.jv.partner} paid {usd(h.jv.price)} in {monthLabel(h.jv.sinceM)} for {pc(h.jv.share)}. You cannot borrow on it, renovate it, convert it or sell the land until you buy them out.</div>
        <Acts>
          <button type="button" className="btn btn-sm btn-buy" disabled={room < cost} title="Their full share of the building's value less its debt, plus legal costs and transfer tax."
            onClick={() => useStore.getState().buyOutPartner(bbl)}>Buy them out · {usd(cost)}</button>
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
        <Effect rows={[
          { k: "Ground rent", a: "", b: `${usd(g.rentYr)} a year, rising ${(g.stepPct * 100).toFixed(0)}% a year` },
          { k: "Next reset to market", a: "", b: `${monthLabel(resetM)}, never down` },
          { k: "Lease runs", a: "", b: `to ${monthLabel(g.endM)}` },
          { k: "Land sold for", a: "", b: usd(g.price) },
        ]} note={`${g.holder} owns the land. Buying it back costs what the land is worth to them, plus transfer tax and legal costs.`} />
        <Acts><button type="button" className="btn btn-sm btn-buy" disabled={fundableNow(game, parcels, { bbl: bbl }) < cost} onClick={() => useStore.getState().buyLandBack(bbl)}>Buy the land back · {usd(cost)}</button></Acts>
      </>
    );
  }
  const q = leaseholdQuote(game, parcels, bbl);
  return (
    <>
      {q.price > 0 && (
        <Effect rows={[
          ...(usd(q.valueBefore) !== usd(q.valueAfter) ? [{ k: "Building value", a: usd(q.valueBefore), b: usd(q.valueAfter), tone: "bad" as const }] : []),
          { k: "Ground rent you pay", a: "none", b: `${usd(q.rentYr)} a year`, tone: "bad", title: `${q.yieldPct.toFixed(2)}% of the land price, rising ${(LEASEHOLD_STEP * 100).toFixed(0)}% a year, reset to market every ${GROUND_FMV_RESET_M / 12} years, never down.` },
          { k: "Land price", a: "", b: usd(q.price) },
          { k: "Costs", a: "", b: usd(-q.costs) },
          ...(q.payoff > 0 ? [{ k: "Mortgage paid off", a: "", b: usd(-q.payoff) }] : []),
          ...(q.tax > 0 ? [{ k: "Tax on the gain", a: "", b: usd(-q.tax) }] : []),
          { k: "To you", a: "", b: signed(q.toOwner), tone: q.toOwner < 0 ? "bad" : "good" },
        ]} note="You sell the land and rent it back for 99 years. The money never has to be repaid, but you pay rent, and you give up any rise in the land's value." />
      )}
      {!q.ok && q.why && <div className="pf-lever-text pf-dim">{q.why}</div>}
      <Acts><button type="button" className="btn btn-sm btn-buy" disabled={!q.ok} onClick={() => useStore.getState().sellLandLeaseBack(bbl)}>Sell the land{q.ok ? ` · ${usd(q.toOwner)}` : ""}</button></Acts>
    </>
  );
}

// ---------------------------------------------------------------- the panel

export function SaleBench({ f, game, parcels, lever, setLever }: P & { lever: LeverKey | null; setLever: (k: LeverKey | null) => void }) {
  useNativeReads();
  const { h, rec, bbl } = f;
  const p: P = { f, game, parcels };
  const value = f.memo?.value ?? marketAppraisal(game, rec, bbl, h.condition, parcels);
  const toggle = (k: LeverKey) => setLever(lever === k ? null : k);
  const rows: ReactNode[] = [];
  const syn = !!game.syndications?.[bbl];
  const v = syn ? "outside investors" : h.fundShare && fundLive(game) ? `${fundName(game)} ${pc(h.fundShare)}` : h.jv ? `${h.jv.partner} ${pc(h.jv.share)}` : "";
  if (v) {
    rows.push(<Lever key="owners" label="Partners" value={v} open={lever === "owners"} onToggle={() => toggle("owners")}><PartnerLever {...p} /></Lever>);
  }
  if (f.built && !h.groundLeased) {
    rows.push(<Lever key="land" label={h.groundRentOut ? "The land (sold)" : "Sell the land, lease it back"} value={h.groundRentOut ? `${usd(h.groundRentOut.rentYr)} a year` : ""} open={lever === "land"} onToggle={() => toggle("land")}><LandLever {...p} /></Lever>);
  }
  return (
    <div className="pf-bench pf-sale">
      {/* keyed by the building too: a price typed for one never carries over to the next */}
      {h.sale ? <ListedStep key={`${bbl}:${h.sale.listedM}`} {...p} value={value} /> : <><Steps at={0} /><PriceStep key={bbl} {...p} value={value} /></>}
      {rows.length > 0 && <div className="pf-sub-h pf-sub-gap">Or sell part of it</div>}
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
    <table className="tbl pf-fx-ladder">
      <thead><tr><th>Buy by {monthLabel(L.byM)}</th><th className="num">Tax due</th><th className="num">Put off</th></tr></thead>
      <tbody>
        {L.rows.map((r) => (
          <tr key={r.buy}>
            <td>{r.buy <= 0 ? "Nothing" : usd(r.buy)}{r.buy >= L.minPrice ? " (the full price)" : r.buy > 0 && usd(r.buy) === usd(L.minPrice - L.gain) ? " (buy more than this to put any off)" : ""}</td>
            <td className={"num" + (r.due > 0 ? " neg" : "")}>{usd(r.due)}</td>
            <td className="num">{usd(r.deferred)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
