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
 * Selling a stake and selling the land under the building sit below as levers.
 *
 * Every figure is the engine's own (saleProceedsToSeller, sellerCashAtClose,
 * contractNoiYr on asIfOwned at the price, capRateFor, stakeQuote,
 * leaseholdQuote...). Every button is the store's own action.
 */
import { nativeReadsVersion } from "@/iface/runtime";
import { useMemo, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent, type KeyboardEvent as RKeyboardEvent } from "react";
import { useStore } from "@/state/store";
import type { GameState, Holding, SaleInstructions } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { appraise, asIfOwned, capRateFor, contractNoiYr, isLeasedFee, ownedContractNoiYr, marketAppraisal, physicalOcc } from "@/iface/gen/value";
import { GROUND_FMV_RESET_M } from "@/shared/value";
import { counterFrom, quietFeeRate, saleClosesIntoExchange, saleExchangeLadder, saleExchangeNote, saleProceedsToSeller, sellerCashAtClose } from "@/iface/gen/actions";
import { bestPlan } from "@/iface/gen/plans";
import { holdVsSell } from "@/iface/gen/holdSell";
import { unitStatus } from "@/iface/gen/leasing";
import { fundableNow } from "@/iface/gen/credit";
import { stakeQuote, buyoutCost } from "@/iface/gen/jv";
import { JV_SHARES, JV_MINORITY_DISCOUNT } from "@/shared/jv";
import { syndicateView } from "@/iface/gen/syndicate";
import { recapQuote } from "@/iface/gen/recap";
import { leaseholdQuote, landBuybackCost } from "@/iface/gen/leasehold";
import { LEASEHOLD_STEP } from "@/shared/leasehold";
import { counterPriceBounds, nicePriceStep } from "@/ui/priceBounds";
import { FirmLink } from "@/ui/FirmLink";
import { SaleAcceptConfirm } from "@/ui/panels/SaleConfirm";
import { usd } from "@/ui/format";
import type { LeverKey } from "./read";
import { Effect, Lever, Acts, Choice, type Fx, type P } from "./Bench";
import { OnStage } from "./Stage";
import { LineChart } from "@/ui/Chart";
import { useNativeReads } from "@/state/nativeReads";

const pc = (x: number) => `${Math.round(x * 100)}%`;
const vsAp = (v: number, mid: number) => {
  const d = v / Math.max(1, mid) - 1;
  return Math.abs(d) < 0.005 ? "at today's appraisal" : `${Math.abs(Math.round(d * 100))}% ${d > 0 ? "over" : "under"} today's appraisal`;
};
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
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n / step) * step));
  const commit = () => { if (text !== null) { const n = parsePrice(text); if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n))); setText(null); } };
  return (
    <div className="pf-pin-in">
      <button type="button" className="btn btn-sm" aria-label={`${label}: lower`} disabled={value <= min} onClick={() => onChange(clamp(value - step))}>−</button>
      <input type="text" inputMode="decimal" aria-label={label} value={text ?? `$${value.toLocaleString("en-US")}`}
        onFocus={(e) => { setText(String(value)); requestAnimationFrame(() => e.target.select()); }}
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setText(null); }} />
      <button type="button" className="btn btn-sm" aria-label={`${label}: higher`} disabled={value >= max} onClick={() => onChange(clamp(value + step))}>+</button>
    </div>
  );
}

/**
 * THE PRICE LINE. A scale of prices with everything about this sale placed on
 * it. Handles drag (or take the arrow keys); a click on the line moves the
 * first handle there. Pins are bids and offers, where they landed.
 */
function PriceLine({ min, max, step, band, cheque, handles, pins, marks }: {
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
  return (
    <div className="pf-pl">
      <div className="pf-pl-pins" style={pins.length ? undefined : { height: 4 }}>
        {pins.map((p) => (
          <button key={p.id} type="button" className={`pf-pl-pin pf-pl-${p.kind}` + (p.on ? " on" : "")} style={{ left: pos(p.v) }}
            title={`${p.label} · ${usd(p.v)}`} onClick={p.onPick}>
            {p.on && <span>{p.label}</span>}
          </button>
        ))}
      </div>
      <div className={"pf-pl-track" + (handles.some((x) => x.kind === "take" || x.kind === "pass") ? " pf-pl-two" : "")} ref={ref} onPointerDown={(e) => { if (first) { first.set(at(e.clientX)); } }}>
        {cheque > min && <i className="pf-pl-cheque" style={{ width: pos(cheque) }} title={`Below ${usd(cheque)} the sale does not cover what is owed: you pay in at the closing.`} />}
        <i className="pf-pl-band" style={{ left: pos(band.lo), width: `calc(${pos(band.hi)} - ${pos(band.lo)})` }} title={`The appraiser's range: ${usd(band.lo)} – ${usd(band.hi)}`} />
        <b className="pf-pl-mid" style={{ left: pos(band.mid) }} title={`Appraisal ${usd(band.mid)}`} />
        {handles.map((hd) => (
          <span key={hd.id} role="slider" tabIndex={0} aria-label={hd.label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={hd.v} aria-valuetext={usd(hd.v)}
            className={`pf-pl-h pf-pl-h-${hd.kind}` + (drag === hd.id ? " drag" : "")} style={{ left: pos(hd.v) }}
            onPointerDown={down(hd)} onPointerMove={move(hd)} onPointerUp={up} onPointerCancel={up} onKeyDown={key(hd)}>
            <em>{hd.label}</em>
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
            <button key={m.k} type="button" className={"pf-amt-mark" + (Math.abs(first.v - m.at) < step ? " on" : "")} onClick={() => first.set(snap(m.at))}>{m.k}</button>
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
        <span>{atLabel} {usd(at)} → <b className={here < 0 ? "pf-bad" : ""}>{here < 0 ? `you pay in ${usd(-here)}` : usd(here)}</b></span>
      </div>
      <LineChart height={170} series={[{ label: "Cash to you", color: "var(--teal)", pts: nets }]}
        bands={nets.some((v) => v < 0) ? [{ at: 0, label: "you pay in below" }] : []}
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
  const others = Math.max(0, price - costs - lender - tax - Math.max(0, yours));
  const segs: { k: string; v: number; c: string; title: string }[] = [
    { k: "Costs", v: costs, c: "pf-go-cost", title: "Broker's fee, transfer tax and closing costs" },
    { k: "Lender", v: lender, c: "pf-go-loan", title: `Loan payoff ${usd(p.loanPayoff)}${p.breakFee ? ` · prepayment ${usd(p.breakFee)}` : ""}${p.kick ? ` · lender's share of the gain ${usd(p.kick)}` : ""}${p.release ? ` · release ${usd(p.release)}` : ""}${p.forgiven ? ` · the lender writes off ${usd(p.forgiven)}` : ""}` },
    { k: "Tax", v: tax, c: "pf-go-tax", title: `Tax on a ${usd(p.gain)} gain over the depreciated cost` },
    { k: "Partners", v: others, c: "pf-go-them", title: "Partner, investors or the fund: their share of what is left" },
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
      {exchange && <div className="pf-fx-note">{saleExchangeNote(game, parcels, h, price)}</div>}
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
  return (
    <div className="pf-hold-sell" title={"Keep: your own read of the building (the overview's \"your read\"): the income on your leases, the empty space let at the market's pace, at the cap a shop like yours reads; the same read a firm takes on its own deed. Less the debt as it stands, it is the equity you keep. The tax is deferred while you hold, not forgiven, and no costs of sale are paid.\nSell: what the close puts in your account at this price, after costs, the lender and the tax."}>
      <div className="pf-hold-sell-row"><span>Keep it</span><b>{usd(v.keepEquity)}</b>
        <em>your read {usd(v.keep)}{v.debt > 0 ? ` less ${usd(v.debt)} of debt` : ""} · tax deferred</em></div>
      <div className="pf-hold-sell-row"><span>Sell at {usd(price)}</span><b>{usd(v.sellCash)}</b>
        <em>after {usd(v.costs)} of costs{v.payoff > 0 ? `, ${usd(v.payoff)} to the lender` : ""}{v.exchange ? ", tax rolled into a 1031" : v.tax > 0 ? `, ${usd(v.tax)} of tax` : ", no tax"}</em></div>
      <div className="pf-hold-sell-verdict">
        {v.shared ? "Partners or investors share the sale: the cash above is your part, the read is the whole building."
          : close ? "About even on your read: the price is what keeping is worth, less what selling costs."
          : v.edge > 0 ? <>Keeping is worth <b>{usd(v.edge)}</b> more on your read, before the tax it defers.</>
          : <>Selling at this price beats your read by <b>{usd(-v.edge)}</b>.</>}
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

/** Two dials for the broker: take anything at or over, pass on anything under. Off by default. */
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
        title="Any offer at or over this closes without asking you (into a 1031 like any taxable sale; held for you if it would leave you short)."
        onClick={() => setTake(take === null ? Math.round(Math.max(ask, mid) * 1.05) : null)}>take anything over…</button>
      <button type="button" className={"pf-amt-mark" + (pass !== null ? " on" : "")} aria-pressed={pass !== null}
        title="Any offer under this is turned down without asking you."
        onClick={() => setPass(pass === null ? Math.round(Math.min(ask, mid) * 0.9) : null)}>pass on anything under…</button>
      {bad && <span className="pf-bad">the pass line is over the take line</span>}
    </div>
  );
  const handles: Handle[] = [
    ...(take !== null ? [{ id: "take", v: take, set: setTake, label: `take ≥ ${usd(take)}`, kind: "take" as const }] : []),
    ...(pass !== null ? [{ id: "pass", v: pass, set: setPass, label: `pass < ${usd(pass)}`, kind: "pass" as const }] : []),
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
  const [mode, setMode] = useState<"marketed" | "quiet">("marketed");
  const I = useInstructions(undefined, ask, mid);
  const cheque = useMemo(() => chequeLine(game, parcels, asMode(h, mode), hi), [nativeReadsVersion(), game, parcels, h, mode, hi]);
  const c = capAt(game, parcels, f, ask);
  const qf = quietFeeRate(game);
  const fee = (m: "marketed" | "quiet") => Math.round(ask * (m === "marketed" ? 0.025 : qf));
  const hm = asMode(h, mode);
  return (
    <>
      <OnStage title="The price">
        <div className="pf-ask-top"><span>Your ask · drag it</span><b>{usd(ask)}<em className={ask > mid * 1.12 ? "pf-over" : ask < mid * 0.95 ? "pf-under" : ""}>{vsAp(ask, mid)}</em></b></div>
        <PriceLine min={lo} max={hi} step={step} band={ap} cheque={cheque} pins={[]}
          handles={[{ id: "ask", v: ask, set: setAsk, label: `ask ${usd(ask)}`, kind: "ask" }, ...I.handles]}
          marks={[
            { at: mid * 0.92, k: "Quick" }, { at: mid, k: "Fair" }, { at: mid * 1.15, k: "Reach" },
            ...(incomeVal > mid * 1.2 ? [{ at: incomeVal, k: "Market cap" }] : []),
          ]} />
        <NetCurve game={game} parcels={parcels} h={hm} lo={lo} hi={hi} at={ask} atLabel="At your ask" />
      </OnStage>
      <PriceInput label="Your asking price" value={ask} onChange={setAsk} min={lo} max={hi} step={step} />
      <div className="pf-dim pf-lever-text">{vsAp(ask, mid)} · drag it on the price line, or type it</div>
      {c && (
        <div className="pf-lever-text pf-dim" title="What a buyer converts the ask to: your leases, the tax bill re-struck at this price.">
          {c.noi > 0
            ? <>A buyer reads <b className="pf-mono">{c.cap.toFixed(2)}%</b> on {usd(c.noi)} {isLeasedFee(h) ? "ground rent" : "NOI, theirs (your leases, the tax re-struck at their price)"}</>
            // playtest B3: "a buyer reads −3.25% on −$25K NOI" was a number with no meaning
            : <>No income to read a yield on ({usd(c.noi)} a year after the tax at this price): a buyer prices it on the lease-up</>}
          {c.mkt !== null && <> · this building's market cap {c.mkt.toFixed(2)}%</>}
          {" · "}{ask < mid * 0.95 ? "priced to go fast" : ask > mid * 1.12 ? "a slow sale" : "at market"}
        </div>
      )}
      <div className="pf-choices pf-two">
        <Choice on={mode === "marketed"} now={false} label="Marketed" right={`${usd(fee("marketed"))} fee`}
          blurb="A broker runs a campaign: 2–4 months, every bid on one date, one best-and-final round." onPick={() => setMode("marketed")} />
        <Choice on={mode === "quiet"} now={false} label="Off-market" right={qf <= 0.0001 ? "no fee" : `${usd(fee("quiet"))} fee`}
          blurb={`One buyer at a time, no price discovery.${qf < 0.015 ? " Cheaper the more firms you have traded with." : ""}`} onPick={() => setMode("quiet")} />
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
    return r ? (bestPlan(game, parcels, r, f.rec)?.label ?? "") : "";
  };
  // the price under study: the counter being written, else the picked bid, else the offer, else the ask
  const focus = counterPx !== null ? counterPx : sel !== null && bids[sel] ? bids[sel].price : offer ? offer.price : sale.ask;
  const pins: Pin[] = [
    { id: "ask", v: askOpen ? ask : sale.ask, label: askOpen && ask !== sale.ask ? `new ask ${usd(ask)}` : `your ask ${usd(sale.ask)}`, kind: "ask", on: askOpen },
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
    <CounterBox to={to} their={their} ask={sale.ask} mid={mid} value={counterPx} bounds={cb(their)} net={closeNet(counterPx)}
      onChange={setCounterPx} onCancel={() => setCounterPx(null)}
      onSend={() => { if (sel !== null) st.counterBid(bbl, sel, counterPx); else st.counterSale(bbl, counterPx); setCounterPx(null); }} />
  );
  return (
    <>
      <Steps at={stage} />
      {confirm && (() => {
        const px = confirm.bid !== undefined ? bids[confirm.bid].price : offer!.price;
        return (
          <SaleAcceptConfirm address={parcels[bbl]?.address ?? bbl} price={px} net={closeNet(px)} exchangeNote={saleExchangeNote(game, parcels, h, px)}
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
          <span>{sale.mode === "marketed" ? "Marketed" : sale.unsolicited ? "Unsolicited" : "Off-market"} since {monthLabel(sale.listedM)}{sale.callM !== undefined && !live.length ? ` · offers due ${monthLabel(sale.callM)}` : ""}</span>
          <b>{usd(sale.ask)}<em>{vsAp(sale.ask, mid)}</em></b>
        </div>
        <PriceLine min={lo} max={hi} step={step} band={ap} cheque={cheque} pins={pins} handles={handles} />
        {bids.length + (offer ? 1 : 0) > 0 && <div className="pf-dim pf-lever-text">Pins are the bids and offers: click one to study it. Act on it on the right.</div>}
        <NetCurve game={game} parcels={parcels} h={h} lo={lo} hi={hi} at={focus}
          atLabel={counterPx !== null ? "At your counter" : sel !== null && bids[sel] ? `At ${bids[sel].name}'s bid` : offer ? "At the offer" : "At your ask"} />
      </OnStage>
      <div className="pf-ask-top">
        <span>Asking</span>
        <b>{usd(sale.ask)}<em>{vsAp(sale.ask, mid)}</em></b>
      </div>

      {/* THE BIDS: everybody who turned up, at once. Pick one to study it on the line and in the bar. */}
      {bids.length > 0 && (
        <div className="pf-bids">
          {bids.map((b, i) => (
            <div key={b.name + i} className={"pf-bid" + (b.dropped ? " pf-dim" : "") + (sel === i ? " on" : "")}>
              <button type="button" className="pf-bid-main" onClick={() => { setSel(sel === i ? null : i); setCounterPx(null); }}>
                <b>{b.name}</b>
                <span className="pf-mono">{usd(b.price)}</span>
                <em>{Math.round((b.price / mid - 1) * 100)}%</em>
                <span className="pf-bid-note">{b.dropped ? "dropped at best and final" : [planOf(b.firmId), b.note].filter(Boolean).join(" · ")}</span>
              </button>
              {sel === i && !b.dropped && (
                <div className="pf-bid-acts">
                  <FirmLink name={b.name} id={b.firmId} />
                  <button type="button" className="btn btn-sm btn-buy" onClick={() => setConfirm({ bid: i })}>Take it · net {usd(closeNet(b.price))}</button>
                  {canCounter && <button type="button" className={"btn btn-sm" + (counterPx !== null ? " on" : "")} onClick={() => setCounterPx(counterPx === null ? counterFrom(sale.ask, b.price) : null)}>{counterPx === null ? "Counter…" : "Close counter"}</button>}
                </div>
              )}
              {sel === i && !b.dropped && counterBox(b.name, b.price)}
            </div>
          ))}
          {(sale.round ?? 0) === 0 && live.length > 1 && (
            <Acts><button type="button" className="btn btn-sm" onClick={() => st.runBestAndFinal(bbl)}>Best and final to the top {Math.min(3, live.length)}</button></Acts>
          )}
          {(sale.round ?? 0) > 0 && <div className="pf-fx-note">Best and final is done. A taken bid can still be retraded in diligence.</div>}
        </div>
      )}

      {/* THE OFFER ON THE TABLE (or the contract) */}
      {offer && sel === null && (
        <div className={"pf-offer" + (offer.retrade ? " pf-offer-retrade" : "")}>
          <div className="pf-offer-h">
            <span>{offer.retrade ? "Retrade" : contract ? "Under contract" : "Offer"}{offer.from ? <> · <FirmLink name={offer.from} id={offer.firmId} /></> : null}</span>
            <b>{usd(offer.price)}</b>
          </div>
          <div className="pf-fx-note">
            {offer.retrade ? `${offer.retrade}. ` : ""}{contract ? `Closes itself ${monthLabel(offer.expiresM)}.` : `Expires ${monthLabel(offer.expiresM)}.`}
            {offer.cover ? ` Next best in the room: ${offer.cover.from} at ${usd(offer.cover.price)}.` : ""}
          </div>
          <Effect rows={[
            ...(c ? [{ k: "Buyer's cap", a: c.mkt !== null ? `market ${c.mkt.toFixed(2)}%` : "", b: c.noi > 0 ? `${c.cap.toFixed(2)}%` : "no income", tone: (offer.price < mid * 0.95 ? "bad" : undefined) as Fx["tone"], title: "Your leases, the tax re-struck at their price. Market: this building's cap rate on its stabilised NOI." }] : []),
            { k: "Against your ask", a: usd(sale.ask), b: `${((offer.price / sale.ask - 1) * 100).toFixed(1)}%`, tone: offer.price < sale.ask * 0.92 ? "bad" : undefined },
            ...(occ !== null && u ? [{ k: "They buy it at", a: "", b: `${pc(occ)} let · ${u.leased} of ${u.total} spaces` }] : []),
          ]} />
        </div>
      )}

      {offer && sel === null && (
        <Acts>
          <button type="button" className="btn btn-sm btn-buy" onClick={() => setConfirm({})}>{contract ? "Close now" : "Accept"} · net {usd(closeNet(offer.price))}</button>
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
              <div className="pf-fx-note">{ask < sale.ask ? "A cut draws offers, and tells buyers you are motivated." : ask > sale.ask ? "Raising the ask mid-campaign loses buyers." : "Pick a new price."} This does not answer any offer: counters are sent from the offer itself.</div>
              <Acts>
                <button type="button" className="btn btn-sm btn-buy" disabled={ask === sale.ask} onClick={() => { st.reprice(bbl, ask); setAskOpen(false); }}>
                  {ask === sale.ask ? "Change the ask" : `${ask < sale.ask ? "Cut" : "Raise"} the ask to ${usd(ask)}`}
                </button>
                <button type="button" className="btn btn-sm" onClick={() => { setAsk(sale.ask); setAskOpen(false); }}>Cancel</button>
              </Acts>
            </div>
          )}
          <Acts>
            {!askOpen && <button type="button" className="btn btn-sm" onClick={() => { setAsk(sale.ask); setAskOpen(true); }}>Change the asking price…</button>}
            {!sale.unsolicited && !I.same && (
              <button type="button" className="btn btn-sm" disabled={I.bad} onClick={() => st.setSaleInstructions(bbl, I.ins)}>
                {I.ins ? "Give the broker these" : "Withdraw instructions"}
              </button>
            )}
            <button type="button" className="btn btn-sm btn-sell" onClick={() => st.delistSale(bbl)}>Take it off the market</button>
          </Acts>
        </div>
      )}
    </>
  );
}

/**
 * A COUNTER, WRITTEN WHERE THE OFFER IS. Its own number (typed or stepped),
 * quick picks between their price and your ask, what it nets you, and Send.
 * Your asking price is not touched.
 */
function CounterBox({ to, their, ask, mid, value, bounds, net, onChange, onSend, onCancel }: {
  to: string; their: number; ask: number; mid: number; value: number; bounds: { min: number; max: number; typedMax: number; step: number }; net: number;
  onChange: (n: number) => void; onSend: () => void; onCancel: () => void;
}) {
  const step = bounds.step;
  const snap = (v: number) => Math.max(bounds.min, v === ask ? ask : Math.round(v / step) * step);
  const picks = [
    ...(ask > their ? [{ k: `your ask ${usd(ask)}`, v: ask }, { k: "halfway", v: (ask + their) / 2 }] : []),
    { k: "+2% on theirs", v: their * 1.02 }, { k: "+5% on theirs", v: their * 1.05 },
    ...(mid > their ? [{ k: `today's appraisal ${usd(mid)}`, v: mid }] : []),
  ];
  return (
    <div className="pf-counterbox">
      <div className="pf-askbox-h"><b>Counter to {to}</b><span className="pf-dim">they offer {usd(their)} · your ask {usd(ask)} stays</span></div>
      <PriceInput label="Counter price" value={value} onChange={onChange} min={bounds.min} max={bounds.typedMax} step={step} />
      <div className="pf-amt-marks">
        {picks.map((m) => (
          <button key={m.k} type="button" className={"pf-amt-mark" + (value === snap(m.v) ? " on" : "")} onClick={() => onChange(snap(m.v))}>{m.k}</button>
        ))}
      </div>
      <div className="pf-fx-note">{`+${((value / their - 1) * 100).toFixed(1)}% on their offer · ${value === ask ? "at" : value > ask ? `${((value / ask - 1) * 100).toFixed(1)}% over` : `${((1 - value / ask) * 100).toFixed(1)}% under`} your ask · you net ${usd(net)} at close. One counter a month; they answer on their own numbers.`}</div>
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" onClick={onSend}>Send counter · {usd(value)}</button>
        <button type="button" className="btn btn-sm" onClick={onCancel}>Cancel</button>
      </Acts>
    </div>
  );
}

// ---------------------------------------------------------------- side levers: a stake, the land

function StakeLever({ f, game, parcels }: P) {
  useNativeReads();
  const { h, bbl } = f;
  const [share, setShare] = useState(JV_SHARES[0]);
  const room = fundableNow(game, parcels);
  const syn = syndicateView(game, parcels, bbl);
  if (syn) {
    const q = recapQuote(game, parcels, bbl);
    return (
      <>
        <Effect rows={[
          { k: "Called of committed", a: usd(syn.lpCommit), b: usd(syn.lpCalled) },
          { k: "Paid to investors", a: "", b: usd(syn.lpDist) },
          { k: `To the ${pc(syn.pref)} pref`, a: "", b: syn.owedAtPref <= 0 ? "paid" : usd(syn.owedAtPref) },
          { k: `To the ${pc(syn.hurdle)} hurdle`, a: "", b: syn.owedAtHurdle <= 0 ? "cleared · promote earned" : usd(syn.owedAtHurdle), tone: syn.owedAtHurdle <= 0 ? "good" : undefined },
          { k: "Equity · yours · theirs", a: usd(syn.equity), b: `${usd(syn.yours)} · ${usd(syn.theirs)}` },
        ]} note={`${syn.investor} since ${monthLabel(syn.formedM)}: capital plus a ${pc(syn.pref)} pref, then a ${pc(syn.promote)} promote over ${pc(syn.hurdle)}.${syn.flags.length ? ` Report flags: ${syn.flags.join(", ")}.` : ""}`} />
        {q.ok ? (
          <Acts>
            <button type="button" className="btn btn-sm btn-buy" disabled={room < q.total} title={`Their waterfall share at a ${usd(q.appraisal)} appraisal, no broker.`}
              onClick={() => useStore.getState().recapBuyout(bbl)}>Buy the investors out · {usd(q.total)}</button>
          </Acts>
        ) : <div className="pf-lever-text pf-dim">Buy them out: {q.why}</div>}
      </>
    );
  }
  if (h.fundShare && game.fund && !game.fund.settled) {
    const fp = Math.round(h.fundShare * 100);
    return <div className="pf-lever-text">Your fund owns {fp}%: the same share of cash flow, calls, refinancing and sale. A stake, the land, a pledge or your own 1031 need the fund, and it says no. At the wind-down you buy its share at the mark.</div>;
  }
  if (h.jv) {
    const cost = buyoutCost(game, parcels, h);
    return (
      <>
        <div className="pf-lever-text">{h.jv.partner} paid {usd(h.jv.price)} in {monthLabel(h.jv.sinceM)} for {pc(h.jv.share)}. Debt, paydown, renovation, conversion and a land sale wait on a buyout.</div>
        <Acts>
          <button type="button" className="btn btn-sm btn-buy" disabled={room < cost} title="Their share of the equity, no minority discount, plus legal and transfer."
            onClick={() => useStore.getState().buyOutPartner(bbl)}>Buy them out · {usd(cost)}</button>
        </Acts>
      </>
    );
  }
  const q = stakeQuote(game, parcels, bbl, share);
  return (
    <>
      <div className="pf-amt-marks">
        {JV_SHARES.map((s) => <button key={s} type="button" className={"pf-amt-mark" + (s === share ? " on" : "")} onClick={() => setShare(s)}>{pc(s)}</button>)}
      </div>
      {q.equity > 0 && (
        <Effect rows={[
          { k: "Your share of the equity", a: usd(q.equity), b: usd(Math.round(q.equity * (1 - share))) },
          { k: "They pay", a: "", b: usd(q.price) },
          ...(q.tax > 0 ? [{ k: "Tax on the gain", a: "", b: usd(-q.tax), tone: "bad" as const }] : []),
          { k: "To you", a: "", b: usd(q.toOwner), tone: "good" },
        ]} note={`A passive partner at ${Math.round(JV_MINORITY_DISCOUNT * 100)}% under their share of the equity. They take ${pc(share)} of every cheque and fund ${pc(share)} of every call; the big decisions wait on them.`} />
      )}
      {!q.ok && q.why && <div className="pf-lever-text pf-dim">{q.why}</div>}
      <Acts><button type="button" className="btn btn-sm btn-buy" disabled={!q.ok} onClick={() => useStore.getState().sellStake(bbl, share)}>Sell {pc(share)} · {usd(Math.max(0, q.toOwner))}</button></Acts>
    </>
  );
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
          { k: "Ground rent", a: "", b: `${usd(g.rentYr)}/yr · +${(g.stepPct * 100).toFixed(0)}% a year` },
          { k: "Next reset to market", a: "", b: `${monthLabel(resetM)} · never down` },
          { k: "Lease runs", a: "", b: `to ${monthLabel(g.endM)}` },
          { k: "Land sold for", a: "", b: usd(g.price) },
        ]} note={`${g.holder} owns the land. Buying it back costs what the fee is worth to them: the rent to the next reset, then the land, plus transfer tax and legal.`} />
        <Acts><button type="button" className="btn btn-sm btn-buy" disabled={fundableNow(game, parcels) < cost} onClick={() => useStore.getState().buyLandBack(bbl)}>Buy the land back · {usd(cost)}</button></Acts>
      </>
    );
  }
  const q = leaseholdQuote(game, parcels, bbl);
  return (
    <>
      {q.price > 0 && (
        <Effect rows={[
          ...(usd(q.valueBefore) !== usd(q.valueAfter) ? [{ k: "Building value", a: usd(q.valueBefore), b: usd(q.valueAfter), tone: "bad" as const }] : []),
          { k: "Ground rent you pay", a: "none", b: `${usd(q.rentYr)}/yr`, tone: "bad", title: `${q.yieldPct.toFixed(2)}% of the land, +${(LEASEHOLD_STEP * 100).toFixed(0)}% a year, reset to market every ${GROUND_FMV_RESET_M / 12} years, never down.` },
          { k: "Land price", a: "", b: usd(q.price) },
          { k: "Costs", a: "", b: usd(-q.costs) },
          ...(q.payoff > 0 ? [{ k: "Mortgage retired", a: "", b: usd(-q.payoff) }] : []),
          ...(q.tax > 0 ? [{ k: "Tax on the gain", a: "", b: usd(-q.tax) }] : []),
          { k: "To you", a: "", b: signed(q.toOwner), tone: q.toOwner < 0 ? "bad" : "good" },
        ]} note="Sell the land and lease it back for 99 years. No maturity, no covenants; you give up the land's appreciation." />
      )}
      {!q.ok && q.why && <div className="pf-lever-text pf-dim">{q.why}</div>}
      <Acts><button type="button" className="btn btn-sm btn-buy" disabled={!q.ok} onClick={() => useStore.getState().sellLandLeaseBack(bbl)}>Sell the land · {usd(Math.max(0, q.toOwner))}</button></Acts>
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
  if ((f.built && !h.groundLeased) || syn) {
    const v = syn ? "syndicated" : h.fundShare && game.fund && !game.fund.settled ? `fund ${pc(h.fundShare)}` : h.jv ? `${h.jv.partner} ${pc(h.jv.share)}` : "all yours";
    rows.push(<Lever key="stake" label={syn || h.jv ? "Partners" : "Sell a stake"} value={v} open={lever === "stake"} onToggle={() => toggle("stake")}><StakeLever {...p} /></Lever>);
  }
  if (f.built && !h.groundLeased) {
    rows.push(<Lever key="land" label={h.groundRentOut ? "The land (sold)" : "Sell the land, lease it back"} value={h.groundRentOut ? `${usd(h.groundRentOut.rentYr)}/yr` : ""} open={lever === "land"} onToggle={() => toggle("land")}><LandLever {...p} /></Lever>);
  }
  return (
    <div className="pf-bench pf-sale">
      {h.sale ? <ListedStep key={`${h.sale.listedM}`} {...p} value={value} /> : <><Steps at={0} /><PriceStep {...p} value={value} /></>}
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
      <thead><tr><th>Buy by {monthLabel(L.byM)}</th><th className="num">Tax due</th><th className="num">Deferred</th></tr></thead>
      <tbody>
        {L.rows.map((r) => (
          <tr key={r.buy}>
            <td>{r.buy <= 0 ? "Nothing" : usd(r.buy)}{r.buy >= L.minPrice ? " (the full price)" : r.buy > 0 && r.buy === L.minPrice - L.gain ? " (deferral starts above this)" : ""}</td>
            <td className={"num" + (r.due > 0 ? " neg" : "")}>{usd(r.due)}</td>
            <td className="num">{usd(r.deferred)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
