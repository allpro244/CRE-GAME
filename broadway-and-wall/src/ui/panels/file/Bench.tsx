/**
 * THE BENCH: leasing and operations, done on the property file itself
 * (owner, 2026-12-02; ui-revamp/DESKS_CONCEPT.md). It replaces the "Rent roll
 * & ops" drawer of the new file.
 *
 * The six answers across the top of the file are the doors. Click one and the
 * card beside the building shows the levers that move that answer. Each lever
 * is one line (its name, where it stands) and opens in place: the control, what
 * the change does before it is made, and one button that makes it. Rows that
 * are about a tenant or about empty space carry the same key the building and
 * the calendar use, so pointing at one lights it up on both.
 *
 * Display and controls only. Every figure is the engine's own function, read
 * with the holding as it stands and again with the one setting swapped (the
 * way OpsChoices prices a service level). Every button is the store's own
 * action. Nothing here forecasts: an ask shows what the empty feet pay AT the
 * ask, never when they let.
 */
import { AttorneyCase, historicOf } from "@/ui/kit/Historic";
import { OffMarket, signedSale } from "@/ui/panels/file/OffMarket";
import { purseWords } from "@/ui/kit/Owner";
import { PLAN_HELP, SERVICE_HELP } from "@/ui/panels/OpsChoices";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { withReadStatus } from "@/iface/runtime";
import { useStore } from "@/state/store";
import type { GameState, Holding, BuiltClass } from "@/shared/engineTypes";
import { autoLeaseOnClose, planSpec } from "@/iface/gen/types";
import { monthLabel } from "@/shared/types";
import { OPS_SERVICE, OPS_PLAN, SVC_START } from "@/shared/types";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { CLASS_LABEL } from "@/data/types";
import { flatsAskPsf, holdingNOIYr, ownedHoldingValue, condWear, capPlanBillMo, renovationCost, renovationFunding, condScore100, landValue, physicalOcc, roofLeaking, useRentableSf, propertyTaxYr, grossTaxYr } from "@/iface/gen/value";
import { ASK_MIN_PCT, askPctOfStance, askStanceOfPct, stanceOf, BUYOUT_PREMIUM, PART_LABEL } from "@/shared/value";
import { taxAppealQuote } from "@/iface/gen/tax";
import { currentAskPsfYr, currentPackage } from "@/iface/gen/absorption";
import { isCommercial, vacantSf, leasableUses, minLettableSf, specSuiteQuote, buyoutQuote, autoLeaseRule, walt, marketedAgeM, brokerRead } from "@/iface/gen/leasing";
import { EXCLUSIVE_FEE, TENANT_REP_FEE } from "@/shared/leasing";
import { clearBill } from "@/ui/rebuild";
import { useClosingCheck } from "@/ui/closingCheck";
import { chargeWords, fileDueOn } from "@/ui/loanCharges";
import { programCost, programEffect, partGrades, replacementCost, maxBuildable } from "@/iface/gen/dev";
import { PROGRAMS, jobsOn } from "@/shared/dev";
import { partSchedule } from "@/iface/gen/capplan";
import { fundableNow } from "@/iface/gen/credit";
import type { AutoCaps } from "@/shared/engineTypes";
import { marketRentFor } from "@/iface/gen/leasing";
import { FreeCapStepper, TiCapStepper } from "../AutoCapStepper";
import { dscrNow, dscrNowLabel } from "@/ui/dscrNow";
import { uses as usesOf } from "@/iface/gen/mix";
import { USE_WORD } from "@/shared/mix";
import { rentExposure, shortInd } from "@/ui/econView";
import { RentExposure } from "@/ui/panels/IndustriesView";
import { WhyButton } from "@/ui/WhyChain";
import { landWhy } from "@/ui/whyLinks";
import { afterCost, usd, usdSigned, sf } from "@/ui/format";
import { outlookLine, outlookWhy, askGap, askGapWord, atMarketAsk, extendRead, longFor, whyNoRaze, whyNoSale, ASK_GAP_WARN, ASK_GAP_BAD, type FileRead, type BenchMode, type LeverKey, type Lens } from "./read";
import { DebtBench } from "./Debt";
import { SaleBench } from "./Sale";
import { IncomeStage, OccHistory, occRange } from "./Income";
import { OwnerPays } from "@/ui/panels/FundSplit";
import { PartLine, ScoreBreakdown, lowestPart } from "./ScoreCard";
import { useSettled } from "@/ui/useSettled";
import { leaseOutlook } from "@/iface/gen/streetRolls";
import type { LeaseOutlook } from "@/shared/types/engine/streetRolls";
import { useNativeReads } from "@/state/nativeReads";

const psf2 = (x: number) => `$${x.toFixed(2)}`;
// ONE MARKET RENT (playtest 2026-12-07: the card said "market $19.80" and this
// lever "Market = $23.48"). The lever's zero is the street's asking rent — the
// landlord book every owner asks from (absorption.ts currentAskPsfYr,
// streetRolls.ts) — not the rent leases sign at, so it is called that, and the
// market rent is printed beside it.
const pctWord = (p: number) => (p === 0 ? "At market asking" : `${Math.abs(p)}% ${p > 0 ? "over" : "under"} market asking`);
const MARKET_RENT_WHY = "Net effective rent on comparable leases.";
const useName = (u: string) => CLASS_LABEL[u as BuiltClass] ?? u;

export interface P { f: FileRead; game: GameState; parcels: ParcelTable }

// ---------------------------------------------------------------- before → after

export interface Fx { k: string; a: string; b: string; tone?: "good" | "bad"; title?: string }

/** What a change does, before it is made: each line the figure today and the figure after. */
export function Effect({ rows, note }: { rows: Fx[]; note?: ReactNode }) {
  if (!rows.length && !note) return null;
  return (
    <div className="pf-fx">
      {rows.map((r) => (
        <div key={r.k} className="pf-fx-row" title={r.title}>
          <span>{r.k}</span><em>{r.a}</em><i aria-hidden>{r.a && r.b ? "to" : ""}</i><b className={r.tone ? `pf-${r.tone}` : ""}>{r.b}</b>
        </div>
      ))}
      {note && <div className="pf-fx-note">{note}</div>}
    </div>
  );
}

/** The figure after a change; where rounding would print the same number twice, the change itself. */
export const after = (base: number, d: number) => (usd(base + d) === usd(base) ? `${d > 0 ? "+" : "−"}${usd(Math.abs(d))}` : usd(base + d));

/**
 * Income, value and coverage with one setting swapped: the engine's own
 * functions on the holding as it is and as it would be. A line only shows
 * when the engine's answer moves. NOI is the header's figure plus the
 * engine's difference, so the "before" is the number at the top of the page.
 */
function engineRows(game: GameState, parcels: ParcelTable, f: FileRead, h2: Holding): Fx[] {
  const { rec, h } = f;
  const out: Fx[] = [];
  const n0 = holdingNOIYr(rec, game.econ, h, game.month), n1 = holdingNOIYr(rec, game.econ, h2, game.month);
  const base = f.memo?.noi ?? n0;
  if (Math.abs(n1 - n0) >= 500) {
    const tone = n1 > n0 ? "good" : "bad";
    out.push({ k: "NOI/yr", a: usd(base), b: after(base, n1 - n0), tone });
    if (f.debt.dsYr > 0) out.push({ k: "Cash flow after debt/yr", a: usd(base - f.debt.dsYr), b: after(base - f.debt.dsYr, n1 - n0), tone });
  }
  const v0 = ownedHoldingValue(game, parcels, h), v1 = ownedHoldingValue(game, parcels, h2);
  if (Math.abs(v1 - v0) >= Math.max(1000, v0 * 0.001)) out.push({ k: "Value", a: usd(v0), b: after(v0, v1 - v0), tone: v1 > v0 ? "good" : "bad" });
  const d0 = dscrNow(rec, game, h), d1 = dscrNow(rec, game, h2);
  if (d0 !== null && d1 !== null && Math.abs(d1 - d0) >= 0.005) out.push({ k: dscrNowLabel(h), a: `${d0.toFixed(2)}×`, b: `${d1.toFixed(2)}×`, tone: d1 > d0 ? "good" : "bad" });
  return out;
}

// ---------------------------------------------------------------- one lever

export function Lever({ label, value, sub, tone, open, onToggle, off, children }: {
  label: string; value: ReactNode; sub?: ReactNode; tone?: "bad" | "warn"; open: boolean; onToggle: () => void;
  /** not yet: the lever is listed so the order of the work shows, and cannot be opened */
  off?: boolean; children: ReactNode;
}) {
  return (
    <div className={"pf-lever" + (open ? " on" : "") + (tone ? ` pf-lever-${tone}` : "") + (off ? " pf-lever-off" : "")}>
      <button type="button" className="pf-lever-head" aria-expanded={open} disabled={off} onClick={onToggle}>
        <span className="pf-lever-k">{label}</span>
        <span className="pf-lever-v">{value}</span>
        <span className="pf-lever-chev" aria-hidden>{open ? "−" : "+"}</span>
        {sub && !open && <span className="pf-lever-sub">{sub}</span>}
      </button>
      {open && <div className="pf-lever-body">{children}</div>}
    </div>
  );
}

/** Why a button that costs money is off: the engine takes it from cash, then the line of credit. */
export function Short({ need, have }: { need: number; have: number }) {
  return need > have ? <div className="pf-lever-text pf-bad">Cost {usd(need)}, available {usd(have)}.</div> : null;
}

export function Acts({ children }: { children: ReactNode }) {
  return <div className="pf-lever-acts">{children}</div>;
}

/** One of a few settings, picked before it is applied. */
export function Choice({ on, now, label, blurb, right, onPick }: { on: boolean; now: boolean; label: string; blurb: string; right?: ReactNode; onPick: () => void }) {
  return (
    <button type="button" className={"pf-choice" + (on ? " on" : "")} aria-pressed={on} onClick={onPick}>
      <span className="pf-choice-top"><b>{label}</b>{now && <em>now</em>}<span>{right}</span></span>
      <span className="pf-choice-blurb">{blurb}</span>
    </button>
  );
}

// ---------------------------------------------------------------- leasing levers

/**
 * Points over or under the market, one use. Playtest 2026-12-07: one point a
 * click took sixteen clicks to reach the market. Now ±1 and ±5, "Mkt" back to
 * the market, the slider, and the figure itself can be typed.
 */
function PctSlider({ v, set, label }: { v: number; set: (n: number) => void; label: string }) {
  // any ask from all but free (ASK_MIN_PCT, −99) to double the market (owner, 2026-12-07: "100% on each side")
  const lo = Math.min(ASK_MIN_PCT, v), hi = Math.max(100, v);
  const clamp = (n: number) => Math.max(ASK_MIN_PCT, Math.round(n));
  const [typed, setTyped] = useState<string | null>(null);
  const done = () => {
    if (typed === null) return;
    const n = Number(typed.replace(/[%+\s]/g, "").replace("−", "-"));
    if (Number.isFinite(n)) set(clamp(n));
    setTyped(null);
  };
  return (
    <div className="pf-ask-ctl">
      <button type="button" className="pf-step pf-step5" aria-label={`${label}: five points less`} onClick={() => set(clamp(v - 5))}>−5</button>
      <button type="button" className="pf-step" aria-label={`${label}: one point less`} onClick={() => set(clamp(v - 1))}>−</button>
      <div className="pf-range-wrap" style={{ ["--mk" as string]: `${((0 - lo) / (hi - lo)) * 100}%` }}>
        <input type="range" className="pf-range" min={lo} max={hi} step={1} value={v} aria-label={label}
          onChange={(e) => set(clamp(Number(e.target.value)))} />
      </div>
      <button type="button" className="pf-step" aria-label={`${label}: one point more`} onClick={() => set(clamp(v + 1))}>+</button>
      <button type="button" className="pf-step pf-step5" aria-label={`${label}: five points more`} onClick={() => set(clamp(v + 5))}>+5</button>
      <input className="pf-ask-type" inputMode="numeric" aria-label={`${label}, % vs asking rents`}
        title="% vs asking rents"
        value={typed ?? String(v)} onChange={(e) => setTyped(e.target.value)} onBlur={done}
        onKeyDown={(e) => { if (e.key === "Enter") done(); if (e.key === "Escape") setTyped(null); }} />
      <button type="button" className={"btn btn-sm" + (v === 0 ? " btn-on" : "")} aria-pressed={v === 0}
        onClick={() => set(0)}>Market asking</button>
    </div>
  );
}

function AskLever({ f, game, parcels }: P) {
  useNativeReads();
  const { rec, h, bbl } = f;
  const uses = usesOf(rec) as BuiltClass[];
  const saved = uses.map((u) => askPctOfStance(stanceOf(h, u)));
  const key = saved.join(",");
  const [draft, setDraft] = useState<number[]>(saved);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setDraft(saved), [key, bbl]);
  const d = draft.length === uses.length ? draft : saved;
  const dirty = d.some((p, i) => p !== saved[i]);
  const withAsk = (pcts: number[]): Holding => ({ ...h, stanceBy: Object.fromEntries(uses.map((u, i) => [u, askStanceOfPct(pcts[i])])) });
  const askOf = (x: Holding, u: BuiltClass) => (u === "multifamily" ? flatsAskPsf(rec, game.econ, x) : currentAskPsfYr(rec, game.econ, x, u));
  // a new ask is priced by the engine a moment later on the desktop: the last price stands until then, not $0.00
  const priced = useRef<Record<string, number>>({});
  const askNow = (u: BuiltClass) => {
    const r = withReadStatus(() => askOf(h2, u));
    if (!r.placeholder) priced.current[`${bbl}:${u}`] = r.value;
    return r.placeholder ? priced.current[`${bbl}:${u}`] ?? askOf(h, u) : r.value;
  };
  const h2 = withAsk(d);
  const rows: Fx[] = [];
  uses.forEach((u, i) => {
    if (d[i] === saved[i]) return;
    const a = askOf(h, u), b = askNow(u);
    const name = uses.length > 1 ? `${useName(u)} asking rent` : "Asking rent";
    if (u === "multifamily" && f.flats) {
      rows.push({ k: uses.length > 1 ? "New apartment lease" : "New lease", a: `${usd(a * f.flats.unitSf / 12)}/mo`, b: `${usd(b * f.flats.unitSf / 12)}/mo` });
    } else {
      rows.push({ k: name, a: `${psf2(a)}/sf`, b: `${psf2(b)}/sf` });
      const v = f.vac.find((x) => x.use === u);
      const live = v ? Math.max(0, v.vacant - v.dead) : 0;
      if (live > 0.5) rows.push({ k: `Vacant ${useName(u).toLowerCase()} at asking`, a: `${usd(live * a)}/yr`, b: `${usd(live * b)}/yr` });
    }
  });
  const fx = dirty ? [...rows, ...engineRows(game, parcels, f, h2)] : [];
  const setAll = (n: number) => setDraft(uses.map(() => n));
  const setOne = (i: number, n: number) => setDraft(d.map((p, j) => (j === i ? n : p)));
  const commit = () => {
    const st = useStore.getState();
    if (d.every((p) => p === d[0])) st.stance(bbl, askStanceOfPct(d[0]));
    else uses.forEach((u, i) => st.stance(bbl, askStanceOfPct(d[i]), u));
  };
  // WHO WOULD SIGN AT THE RENT ON THE DIAL, not at the one last set: the dial is there to choose by it. The last answer
  // stands until the engine has the next.
  const at = useSettled(d.join(",")), told = useRef<Record<string, LeaseOutlook>>({});
  const looking = f.vac.filter((v) => v.avail > 0.5).map((v) => {
    if (at === key || at.split(",").length !== uses.length) return v;
    const r = withReadStatus(() => leaseOutlook(game, parcels, bbl, v.use, undefined, withAsk(at.split(",").map(Number)))), id = `${bbl}:${v.use}`;
    if (!r.placeholder && r.value) told.current[id] = r.value;
    return { ...v, outlook: r.placeholder ? told.current[id] ?? v.outlook : r.value };
  });
  // AT 0% IT CAN STILL ASK LESS THAN THE MARKET: a building's own book is cut while space stands empty and follows the market a year
  // behind (tenantmkt.rs review_ask), and "At market asking" stood beside a market rent over the asking rent.
  const marked = (u: BuiltClass, i: number) => u !== "multifamily" && d[i] === 0
    && askNow(u) * (1 - currentPackage(game.econ, h2, u)) < marketRentFor(game.econ, rec, h, u, "effective") * 0.995;
  return (
    <>
      {uses.length > 1 && (
        <div className="pf-ask-row pf-ask-all">
          <div className="pf-ask-top"><span>All uses</span><b>{d.every((p) => p === d[0]) ? pctWord(d[0]) : "By use"}</b></div>
          <PctSlider v={d.every((p) => p === d[0]) ? d[0] : 0} set={setAll} label="Asking rent, all uses" />
        </div>
      )}
      {uses.map((u, i) => (
        <div className="pf-ask-row" key={u} data-k={u === "multifamily" ? "flats" : `v:${u}`}>
          <div className="pf-ask-top">
            <span>{uses.length > 1 ? useName(u) : u === "multifamily" ? "Apartments, at turnover" : "New leases"}</span>
            <b>{psf2(askNow(u))}/sf <em className={d[i] > 0 ? "pf-over" : d[i] < 0 || marked(u, i) ? "pf-under" : ""}>{marked(u, i) ? "Below market asking" : pctWord(d[i])}</em></b>
          </div>
          {u !== "multifamily" && (() => {
            // THE ASK IS NOT THE MARKET RENT (2026-12-12). Landlords post an ask and
            // tenants bargain down from it; the market rent is where they sign. The
            // town's posts run 5-25% over it (tools/market-vs-ceiling.mjs), so asking
            // what others ask is not a warning, whatever the gap.
            const mk = marketRentFor(game.econ, rec, h, u, "effective");
            const eff = askNow(u) * (1 - currentPackage(game.econ, h2, u));
            if (!(mk > 0) || !(eff > 0)) return null;
            const gap = Math.round((eff / mk - 1) * 100);
            return (
              <div className="pf-dim pf-lever-text" title={MARKET_RENT_WHY}>
                {d[i] === 0 && !marked(u, i) ? `Market rent ${psf2(mk)}/sf net effective.`
                  : `Net effective ${psf2(eff)}/sf, ${gap === 0 ? "at market rent" : `${Math.abs(gap)}% ${gap > 0 ? "over" : "under"} market rent ${psf2(mk)}`}.`}
              </div>
            );
          })()}
          <PctSlider v={d[i]} set={(n) => setOne(i, n)} label={`Asking rent, ${useName(u)}`} />
        </div>
      ))}
      <Effect rows={fx} />
      <div className="pf-lever-facts">
        <span>{f.tours12} tour{f.tours12 === 1 ? "" : "s"}, 12 mo</span>
        {looking.map((v) => v.outlook
          ? <span key={v.use}>{outlookLine(v.outlook, v.use)}</span>
          : <span key={v.use}>{v.looking.firms} tenant{v.looking.firms === 1 ? "" : "s"} seeking {useName(v.use).toLowerCase()} space</span>)}
        {looking.map((v) => { const w = v.outlook && v.outlook.would < 1 ? outlookWhy(v.outlook) : null; return w ? <span key={`why-${v.use}`} className="pf-warn">{w}</span> : null; })}
        {f.vac.filter((v) => (v.onMarketM ?? 0) > 0).map((v) => <span key={`m-${v.use}`}>{useName(v.use)} empty {longFor(v.onMarketM!)}</span>)}
      </div>
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={!dirty} onClick={commit}>Set asking rent</button>
        {dirty && <button type="button" className="btn btn-sm" onClick={() => setDraft(saved)}>Reset</button>}
        {!dirty && d.some((p) => p !== 0) && <button type="button" className="btn btn-sm" onClick={() => setAll(0)}>Reset to market</button>}
      </Acts>
    </>
  );
}

/** Whether letters here answer themselves. A job follows the firm's rule for new buildings until its own is set. */
export const lettersAuto = (game: GameState, h: Holding) => h.autoLease ?? (!!game.developments[h.bbl] && autoLeaseOnClose(game));

export function LettersLever({ f, game }: P) {
  useNativeReads();
  const { h, bbl } = f;
  const auto = lettersAuto(game, h);
  const own = h.autoCaps ?? {};
  const firm = game.autoCaps ?? {};
  const setOwn = (c: AutoCaps) => useStore.getState().buildingAutoCaps(bbl, c);
  return (
    <>
      <div className="pf-lever-text">
        {auto
          ? autoLeaseRule(game, h, game.developments[bbl] ? null : f.rec)
          : "LOIs wait for your answer. Auto-lease signs at your asking rent, same commissions."}
      </div>
      {auto && (
        <>
          <div className="pf-lever-line">
            <span>Max free rent{own.free === undefined ? <span className="pf-dim"> (firm: {firm.free === undefined ? "no cap" : `${firm.free.toFixed(1)} mo per lease yr`})</span> : null}</span>
            <FreeCapStepper caps={own} set={setOwn} />
          </div>
          <div className="pf-lever-line">
            <span>Max TI{own.ti === undefined ? <span className="pf-dim"> (firm: {firm.ti === undefined ? "no cap" : `${firm.ti.toFixed(1)} mo of rent per lease yr`})</span> : null}</span>
            <TiCapStepper caps={own} set={setOwn} />
          </div>
        </>
      )}
      <Acts>
        <button type="button" className={"btn btn-sm" + (auto ? "" : " btn-buy")} onClick={() => useStore.getState().autoLease(bbl, !auto)}>
          {auto ? "Turn off auto-lease" : "Turn on auto-lease"}
        </button>
      </Acts>
    </>
  );
}

/** The largest commercial leg and the building's own demising floor, as MinDealSize reads them. */
function minSizeRead(f: FileRead): { max: number; floorSf: number } | null {
  const { rec, h } = f;
  if (h.groundLeased) return null;
  const legs = leasableUses(rec).filter((u) => u !== "multifamily");
  if (!legs.length) return null;
  const biggest = Math.max(...legs.map((u) => useRentableSf(rec, u)));
  if (biggest < 2000) return null;
  return { max: Math.max(1000, Math.round(biggest / 500) * 500), floorSf: Math.min(...legs.map((u) => minLettableSf(rec, u))) };
}

function MinSizeLever({ f }: P) {
  const { h, bbl } = f;
  const r = minSizeRead(f)!;
  const saved = h.minLeaseSf ?? 0;
  const [v, setV] = useState(saved);
  useEffect(() => setV(saved), [saved, bbl]);
  return (
    <>
      <div className="pf-ask-row">
        <div className="pf-ask-top"><span>Minimum lease</span><b>{v > 0 ? `${sf(v)} and up` : "None"}</b></div>
        <div className="pf-range-wrap"><input type="range" className="pf-range" min={0} max={r.max} step={500} value={Math.min(v, r.max)} aria-label="Minimum lease"
          onChange={(e) => setV(Math.max(0, Math.round(Number(e.target.value))))} /></div>
      </div>
      <div className="pf-lever-text">
        {v > 0
          ? `Fewer tenants qualify. Renewals, expansions and leases of all remaining space are exempt.`
          : `Smallest divisible suite ${sf(r.floorSf)}.`}
      </div>
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={v === saved} onClick={() => useStore.getState().minLease(bbl, v)}>Set minimum</button>
        {v !== saved && <button type="button" className="btn btn-sm" onClick={() => setV(saved)}>Reset</button>}
      </Acts>
    </>
  );
}

export function BrokerLever({ f, game, parcels }: P) {
  useNativeReads();
  const { h, bbl } = f;
  // What a broker brings on the biggest empty leg against what it costs, $ a foot over one lease: the engine asks the
  // firms looking today (streetmonth.rs house_read). A job under construction has no space to tour yet.
  const read = game.developments[bbl] ? null : brokerRead(game, parcels, bbl);
  const gain = read ? read.bargain + read.sooner : 0;
  return (
    <>
      {read && (
        <div className="pf-lever-text">
          Vacant {CLASS_LABEL[read.use]?.toLowerCase() ?? read.use}, {read.termM / 12} yr lease: gain ${gain.toFixed(2)}/sf (rent ${(read.firms > 0 ? read.bargain : 0).toFixed(2)}, {read.soonerM.toFixed(1)} mo sooner ${read.sooner.toFixed(2)}), added commission ${read.extra.toFixed(2)}/sf. Net <b className={gain > read.extra ? "pf-good" : "pf-bad"}>{gain > read.extra ? "+" : "−"}${Math.abs(gain - read.extra).toFixed(2)}/sf</b>.
        </div>
      )}
      {game.developments[bbl]
        ? <div className="pf-lever-text">{EXCLUSIVE_FEE * 100}% commission on new leases, not {TENANT_REP_FEE * 100}%, paid at opening. Pre-leasing starts about a third of the way through construction. Stays on after opening.</div>
        : <div className="pf-lever-text">{EXCLUSIVE_FEE * 100}% commission on new leases, not {TENANT_REP_FEE * 100}%, paid at signing. Renewals 2%. More tours early in a vacancy, and first offers come in higher.</div>}
      <Acts>
        <button type="button" className={"btn btn-sm" + (h.broker ? "" : " btn-buy")} onClick={() => useStore.getState().broker(bbl, !h.broker)}>
          {h.broker ? "Drop broker" : "Hire broker"}
        </button>
      </Acts>
    </>
  );
}

/** The use with the most open space is the one worth pre-building (LeasingDesk's rule). */
function specLeg(f: FileRead) {
  return leasableUses(f.rec)
    .map((u) => ({ u, free: f.vac.find((v) => v.use === u)?.avail ?? 0 }))
    .filter((x) => x.free >= minLettableSf(f.rec, x.u))
    .sort((a, b) => b.free - a.free)[0];
}

function SpecLever({ f, game, parcels }: P) {
  useNativeReads();
  const purse = fundableNow(game, parcels, { bbl: f.bbl });
  const { rec, h, bbl } = f;
  const spec = h.specSuites;
  const leg = specLeg(f);
  const [size, setSize] = useState(0);
  useEffect(() => setSize(0), [bbl]);
  if (spec) {
    return (
      <div className="pf-kv">
        <div className="pf-kv-row"><span className="pf-kv-k">Pre-built space</span><span className="pf-kv-v pf-strong">{sf(spec.sf)} of {USE_WORD[spec.use]}</span></div>
        <div className="pf-kv-row"><span className="pf-kv-k">{game.month >= spec.readyM ? "Status" : "Ready"}</span><span className="pf-kv-v">{game.month >= spec.readyM ? "Ready, on the market" : monthLabel(spec.readyM)}</span></div>
      </div>
    );
  }
  if (!leg) return null;
  const least = Math.round(minLettableSf(rec, leg.u));
  const want = size || Math.max(least, Math.round(leg.free * 0.5));
  const q = specSuiteQuote(game, rec, h, leg.u, want);
  if (!q) return <div className="pf-lever-text">Not enough vacant space.</div>;
  return (
    <>
      <div className="pf-ask-row" data-k={`v:${leg.u}`}>
        <div className="pf-ask-top"><span>{useName(leg.u)}, {sf(Math.round(leg.free))} vacant</span><b>{sf(q.sf)}</b></div>
        <div className="pf-range-wrap"><input type="range" className="pf-range" min={least} max={Math.round(leg.free)} step={100} value={want} aria-label="Suite size"
          onChange={(e) => setSize(Number(e.target.value))} /></div>
      </div>
      <Effect rows={[{ k: "Cost today", a: "$0", b: usd(q.cost), tone: "bad" }, { k: "Ready", a: "", b: monthLabel(q.readyM) }]}
        note="About 2x the tours and 5% more rent, with little TI left to pay. Not refundable if it stays vacant." />
      <Short need={q.cost} have={purse} />
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={q.cost > purse} onClick={() => useStore.getState().prebuild(bbl, leg.u, q.sf)}>Pre-build {sf(q.sf)}, {usd(q.cost)}</button>
      </Acts>
    </>
  );
}

function FloorsLever({ f, game }: P) {
  useNativeReads();
  const { h } = f;
  const blocks = f.vac.flatMap((v) => v.blocks).sort((a, b) => a.floorLo - b.floorLo || a.floorHi - b.floorHi);
  return (
    <>
      <div className="pf-rows">
        {blocks.map((b) => {
          const empty = Math.round(marketedAgeM(h, b.use, game.month));
          return (
            <div className="pf-row" key={b.id} data-k={`v:${b.use}`}>
              <span className="pf-row-k">{b.floorLo === b.floorHi ? `Floor ${b.floorLo}` : `Floors ${b.floorLo} to ${b.floorHi}`}</span>
              <span className="pf-row-v">{sf(Math.round(b.sf))}, {b.kind === "floors" ? "full floors" : b.kind === "remnant" ? "remnant" : "partial floor"}{empty > 0 ? `, vacant ${longFor(empty)}` : ""}</span>
            </div>
          );
        })}
      </div>
    </>
  );
}

function RenewLever({ f, game, parcels }: P) {
  useNativeReads();
  const purse = fundableNow(game, parcels, { bbl: f.bbl });
  const { h, bbl } = f;
  const rows = f.tenants.filter((x) => x.extend).sort((a, b) => (b.extend!.current - b.extend!.market) - (a.extend!.current - a.extend!.market));
  const w0 = walt(h, game.month);
  return (
    <>
      <div className="pf-rows">
        {rows.map((x) => {
          const e = x.extend!;
          const w1 = walt({ ...h, tenants: h.tenants.map((t, i) => (i === x.idx ? { ...t, endM: e.newEndM, rentPsf: e.newRent } : t)) }, game.month);
          return (
            <div className="pf-renew" key={x.idx} data-k={`t${x.idx}`}>
              <div className="pf-renew-top">
                <b>{x.t.name}</b>
                <button type="button" className="btn btn-sm btn-buy" disabled={e.cost > purse} onClick={() => useStore.getState().extendLease(bbl, x.idx)}>Extend to {monthLabel(e.newEndM)}, {usd(e.cost)}</button>
              </div>
              <Short need={e.cost} have={purse} />
              <div className="pf-fx pf-fx-tight">
                <div className="pf-fx-row"><span>Rent</span><em>{psf2(e.current)}</em><i aria-hidden>to</i><b className={e.newRent < e.current ? "pf-warn" : "pf-good"}>{psf2(e.newRent)}</b></div>
                <div className="pf-fx-row"><span>Ends</span><em>{monthLabel(x.t.endM)}</em><i aria-hidden>to</i><b>{monthLabel(e.newEndM)}</b></div>
              </div>
              <div className="pf-renew-sub">{extendRead(e)} A renewal would be {psf2(e.renewAt)} after free rent and TI. Commission {usd(e.cost)}, paid today. WALT {w0.toFixed(1)} to {w1.toFixed(1)} yr. {sf(Math.round(x.t.sf))}</div>
            </div>
          );
        })}
      </div>
      <div className="pf-lever-text pf-dim">Blend and extend. The new rent blends the current rent and what a renewal would be. Rent already below a renewal stays.</div>
    </>
  );
}

function EmptyLever({ f, game, parcels }: P) {
  useNativeReads();
  const { rec, h, bbl } = f;
  const [ask, setAsk] = useState<null | "leases" | "raze">(null);
  useEffect(() => setAsk(null), [bbl]);
  const bq = buyoutQuote(game, bbl);
  const occupied = (bq?.tenants ?? 0) > 0 || (h.occ ?? 0) > 0.02;
  const resSf = bq?.flatsSf ?? 0;
  const clearCost = bq?.total ?? 0;
  const bill = clearBill(game, parcels, h, rec);
  const demolish = `${bill.free > 0 ? "Clear and demolish" : "Demolish"}, ${usd(bill.total)}`;
  const occNow = physicalOcc(rec, h);
  const purse = fundableNow(game, parcels, { bbl });
  const has = purseWords(game, bbl);
  const noRaze = whyNoRaze(game, bbl, h);
  // the whole press, run on a copy: what the engine would still refuse is said here
  const { err: no } = useClosingCheck(game, parcels, "clearAndDemolish", ask === "raze" && !noRaze && bill.total <= purse ? [bbl] : null);
  const dirt = landValue(rec, game.econ);
  const max = maxBuildable(rec);
  return (
    <>
      <div className="pf-kv">
        <div className="pf-kv-row"><span className="pf-kv-k">Leasing</span><span className={"pf-kv-v" + (h.leasingHold ? " pf-warn" : "")}>{h.leasingHold ? "Stopped, no new leases or renewals" : "Open"}</span></div>
        <div className="pf-kv-row"><span className="pf-kv-k">Occupied</span><span className="pf-kv-v">{(occNow * 100).toFixed(0)}%</span></div>
        {occupied && <div className="pf-kv-row"><span className="pf-kv-k">Leased</span><span className="pf-kv-v">{[(bq?.tenants ?? 0) > 0 ? `${bq!.tenants} lease${bq!.tenants === 1 ? "" : "s"}` : "", resSf > 900 ? `${sf(Math.round(resSf))} of apartments` : ""].filter(Boolean).join(", ")}</span></div>}
        {occupied && h.tenants.length > 0 && <div className="pf-kv-row"><span className="pf-kv-k">Last lease ends</span><span className="pf-kv-v">{monthLabel(Math.max(...h.tenants.map((t) => t.endM)))}</span></div>}
        {bill.rows.map(([k, v, early]) => <div key={k} className="pf-kv-row" title={k === "Lease buyouts" ? `Remaining rent on every lease plus ${((BUYOUT_PREMIUM - 1) * 100).toFixed(0)}%.` : undefined}><span className="pf-kv-k">{k}</span><span className="pf-kv-v">{usd(v)}{early > 0 ? `, incl. ${usd(early)} ${bill.rows.some((r) => r[0] === "Loan payoff") ? chargeWords(early, fileDueOn(h)) : "over its share"}` : ""}</span></div>)}
        <div className="pf-kv-row"><span className="pf-kv-k">Demolition</span><span className="pf-kv-v">{usd(bill.demo)}</span></div>
        {bill.free > 0 && <div className="pf-kv-row"><span className="pf-kv-k">Total to clear the site</span><span className={"pf-kv-v pf-strong" + (bill.total > purse ? " pf-bad" : "")}>{usd(bill.total)}</span></div>}
      </div>
      {clearCost > purse && occupied && <div className="pf-lever-text pf-bad">Buyouts {usd(clearCost)}, {has} {usd(purse)}.</div>}
      {noRaze && ask === null && (
        <div className="pf-lever-text"><b>To demolish:</b> {noRaze}</div>
      )}
      {noRaze && ask === null && historicOf(game, bbl) && !h.groundRentOut && (
        <AttorneyCase game={game} parcels={parcels} bbl={bbl} />
      )}
      {ask === "leases" ? (
        <div className="pf-confirm">
          <div className="pf-confirm-h">Buy out all leases</div>
          <div className="pf-lever-text">{(bq?.tenants ?? 0) > 0 ? (resSf > 900 ? "Every tenant and household" : "Every tenant") : "Every household"} leaves this month and rent stops. Cannot be undone.</div>
          <Effect rows={[
            { k: "Occupancy", a: `${(occNow * 100).toFixed(0)}%`, b: "0%", tone: "bad" },
            { k: has, a: usd(purse), b: usd(purse - clearCost), tone: "bad" },
          ]} />
          <Acts>
            <button type="button" className="btn btn-sm btn-sell" disabled={clearCost > purse} onClick={() => { setAsk(null); useStore.getState().buyOutLeases(bbl, true); }}>Buy out and keep leasing, {usd(clearCost)}</button>
            <button type="button" className="btn btn-sm btn-sell" disabled={clearCost > purse} title="No new leases until you resume leasing." onClick={() => { setAsk(null); useStore.getState().buyOutLeases(bbl); }}>Buy out and stop leasing</button>
            <button type="button" className="btn btn-sm" onClick={() => setAsk(null)}>Cancel</button>
          </Acts>
        </div>
      ) : ask === "raze" ? (
        <div className="pf-confirm">
          <div className="pf-confirm-h">{bill.free > 0 ? "Clear and demolish" : "Demolish"}</div>
          <div className="pf-lever-text">{occupied ? "Every lease ends" : "The building comes down"} this month. Cannot be undone.</div>
          <Effect rows={[
            { k: "Building", a: `${sf(rec.bldgArea)}, ${rec.floors} floor${rec.floors === 1 ? "" : "s"}, built ${rec.yearBuilt}`, b: "Demolished", tone: "bad" },
            { k: has, a: usd(purse), b: usd(purse - bill.total), tone: bill.total > purse ? "bad" : undefined },
            { k: "Land value", a: "", b: usd(dirt) },
          ]} note={<>{max.gsf > 0 ? `Most profitable build ${sf(Math.round(max.gsf))}, ${max.floors} floor${max.floors === 1 ? "" : "s"}. ` : ""}Land value <WhyButton id={landWhy(game)} /></>} />
          <OffMarket bbls={[bbl]} />
          {(bill.total > purse || no) && <div className="pf-lever-text pf-bad">{bill.total > purse ? `${usd(bill.total)} needed, ${has} ${usd(purse)}.` : no}</div>}
          <Acts>
            <button type="button" className="btn btn-sm btn-sell" disabled={bill.total > purse || !!noRaze || !!no} onClick={() => { setAsk(null); useStore.getState().raze(bbl); }}>{demolish}</button>
            <button type="button" className="btn btn-sm" onClick={() => setAsk(null)}>Cancel</button>
          </Acts>
        </div>
      ) : (
        <Acts>
          <button type="button" className="btn btn-sm" title={h.leasingHold ? undefined : "No new leases or renewals. The building empties as leases expire."}
            onClick={() => useStore.getState().holdLeasing(bbl, !h.leasingHold)}>{h.leasingHold ? "Resume leasing" : "Stop leasing"}</button>
          {occupied && clearCost > 0 && (
            <button type="button" className="btn btn-sm btn-sell" disabled={clearCost > purse} onClick={() => setAsk("leases")}>Buy out all leases, {usd(clearCost)}</button>
          )}
          <button type="button" className="btn btn-sm btn-sell" disabled={!!noRaze}
            onClick={() => setAsk("raze")}>{demolish}</button>
        </Acts>
      )}
      {occupied && bq && bq.rows.length > 0 && (
        <div className="pf-rows pf-rows-scroll">
          {bq.rows.map((r, i) => (
            <div className="pf-row" key={i} data-k={`t${i}`}>
              <span className="pf-row-k">{r.name}</span>
              <span className="pf-row-v">{longFor(r.monthsLeft)} left, {usd(r.annual)}/yr, buyout {usd(r.cost)}</span>
            </div>
          ))}
          {bq.flatsCost > 0 && (
            <div className="pf-row" data-k="flats">
              <span className="pf-row-k">Apartments</span>
              <span className="pf-row-v">{sf(Math.round(resSf))} leased, buyout {usd(bq.flatsCost)}</span>
            </div>
          )}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- operations levers

const perYr = (d: number) => (Math.round(d) === 0 ? "$0/yr" : d > 0 ? `+${usd(d)}/yr` : `−${usd(-d)}/yr`);

function ServiceLever({ f, game, parcels }: P) {
  useNativeReads();
  const { rec, h, bbl } = f;
  const saved = (h.service ?? 0) as -1 | 0 | 1;
  const [d, setD] = useState(saved);
  useEffect(() => setD(saved), [saved, bbl]);
  const noiAt = (service: -1 | 0 | 1) => holdingNOIYr(rec, game.econ, { ...h, service }, game.month);
  const now = noiAt(saved);
  const pick = OPS_SERVICE.find((o) => o.key === d)!;
  const flats = usesOf(rec).every((u) => u === "multifamily");
  return (
    <>
      <div className="pf-choices">
        {OPS_SERVICE.map((o) => (
          <Choice key={o.key} on={d === o.key} now={saved === o.key} label={o.label} blurb={flats ? SERVICE_HELP[o.key].replace(/\. .*/, ".") : SERVICE_HELP[o.key]} onPick={() => setD(o.key)}
            right={saved === o.key ? null : <i className={now - noiAt(o.key) > 0 ? "pf-bad" : "pf-good"}>{perYr(now - noiAt(o.key))}</i>} />
        ))}
      </div>
      {usesOf(rec).includes("multifamily") && <div className="pf-lever-text">Apartments: no effect on renewals or rents, only on cost. Parts wear by the Upkeep plan and their grade.</div>}
      {d !== saved && <Effect rows={engineRows(game, parcels, f, { ...h, service: d })} note={flats ? undefined : "Tenant rating moves over about 3 yr."} />}
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={d === saved} onClick={() => useStore.getState().ops(bbl, { service: d })}>{d === saved ? "Select a level" : `Switch to ${pick.label}`}</button>
        {d !== saved && <button type="button" className="btn btn-sm" onClick={() => setD(saved)}>Reset</button>}
      </Acts>
    </>
  );
}

function PlanLever({ f, game, parcels }: P) {
  useNativeReads();
  const { rec, h, bbl } = f;
  const saved = (h.plan ?? 1) as 0 | 1;
  const [d, setD] = useState(saved);
  useEffect(() => setD(saved), [saved, bbl]);
  const gav = ownedHoldingValue(game, parcels, h);
  const wear = condWear(rec, game.month);
  // the bill the tick writes: on the plant, not the value (value.ts capPlanBillMo)
  const repl = replacementCost(rec, game.econ);
  const planYr = (mult: number) => capPlanBillMo(repl, wear, mult) * 12;
  const nowYr = planYr(planSpec(saved).mult), nextYr = planYr(planSpec(d).mult);
  return (
    <>
      <div className="pf-choices">
        {OPS_PLAN.map((o) => (
          <Choice key={o.key} on={d === o.key} now={saved === o.key} label={o.label} blurb={PLAN_HELP[o.key]} onPick={() => setD(o.key)}
            right={<i>{usd(planYr(o.mult))}/yr</i>} />
        ))}
      </div>
      {d !== saved && (
        <Effect rows={[
          { k: "Upkeep", a: `${usd(nowYr)}/yr`, b: `${usd(nextYr)}/yr`, tone: nextYr > nowYr ? "bad" : "good" },
          ...engineRows(game, parcels, f, { ...h, plan: d }),
        ]} note={`Condition is ${Math.round(condScore100(h.condIdx ?? 0.6))}/100.`} />
      )}
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={d === saved} onClick={() => useStore.getState().ops(bbl, { plan: d })}>{d === saved ? "Select upkeep" : `Switch to ${planSpec(d).label}`}</button>
        {d !== saved && <button type="button" className="btn btn-sm" onClick={() => setD(saved)}>Reset</button>}
      </Acts>
      <Schedule f={f} game={game} parcels={parcels} plan={d} gav={gav} />
    </>
  );
}

/** THE NEXT TEN YEARS (BUILDING_QUALITY_PLAN.md §4.6): each part's due date and its job at today's price, on the upkeep shown (capplan.ts partSchedule). */
function Schedule({ f, game, plan, gav }: P & { plan: 0 | 1; gav: number }) {
  useNativeReads();
  const { rec, h, bbl } = f;
  const rows = partSchedule(game, rec, { ...h, plan }, gav, 10);
  const total = rows.reduce((a, r) => a + r.cost, 0);
  return (
    <div className="pf-sched">
      <div className="pf-sched-head">Replacements, next 10 yr{plan !== (h.plan ?? 1) ? `, ${planSpec(plan).label}` : ""}</div>
      {rows.length === 0
        ? <div className="pf-dim">None</div>
        : <table className="pf-table"><tbody>
            {rows.map((r, i) => (
              <tr key={i} className={r.m <= game.month ? "pf-bad" : undefined}>
                <td>{r.m <= game.month ? "now" : monthLabel(r.m)}</td><td>{PART_LABEL[r.part] ?? r.label}</td><td className="num">{usd(r.cost)}</td>
              </tr>
            ))}
            <tr className="pf-sched-total"><td /><td>Total, at today's prices</td><td className="num">{usd(total)}</td></tr>
          </tbody></table>}
      <label className="pf-sched-auto" title="From cash and credit, or from the fund on its buildings.">
        <input type="checkbox" checked={!!h.autoReplace} onChange={(e) => useStore.getState().ops(bbl, { autoReplace: e.target.checked })} />
        Replace parts when due
      </label>
    </div>
  );
}

/** A yearly change with its sign. */
const yr = (d: number) => `${d < 0 ? "−" : "+"}${usd(Math.abs(d))}/yr`;
export function WorksLever({ f, game, parcels }: P) {
  useNativeReads();
  const purse = fundableNow(game, parcels, { bbl: f.bbl });
  const has = purseWords(game, f.bbl);
  const { rec, h, bbl } = f;
  // the grade each part would be replaced at: like for like unless picked (PR 14)
  const [pick, setPick] = useState<Record<string, number>>({});
  // the parts ticked by hand or unticked; the rest are ticked when due
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  useEffect(() => { setPick({}); setTicked({}); }, [bbl]);
  // the parts the appraisal already counts as replaced, priced together: one can lose alone and pay beside another
  const now = programEffect(game, rec, h, PROGRAMS[0]).counted, inValue = PROGRAMS.filter((p) => now?.ids.includes(p.id));
  const under = jobsOn(h);
  const rows = PROGRAMS.map((p) => {
    const grades = partGrades(rec, p.part);
    const g = pick[p.id];
    const grade = g !== undefined && !grades.find((x) => x.same && Math.abs(x.spec - g) < 1e-9) ? g : undefined;
    const e = programEffect(game, rec, h, p, grade);
    const isNew = grade === undefined && e.partTo - e.partFrom < 0.005;
    const open = e.state !== "running" && !isNew;
    return { p, grades, grade, e, isNew, cost: programCost(rec, game, p, grade), on: open && (ticked[p.id] ?? e.state === "due"), open };
  });
  const chosen = rows.filter((r) => r.on), cost = chosen.reduce((a, r) => a + r.cost, 0), months = Math.max(0, ...chosen.map((r) => r.p.months));
  return (
    <div className="pf-rows">
      {inValue.length > 0 && <div className="pf-lever-text">Best together: {inValue.map((p, i) => (i ? p.label.toLowerCase() : p.label)).join(", ")}. Cost {usd(now.cost)}, gain {usd(now.gain)}{h.yrApprY !== undefined && ", already in the appraisal"}.</div>}
      {rows.map(({ p, grades, grade: other, e, isNew, cost, on, open }) => {
        const bits: string[] = [];
        if (Math.abs(e.rent - e.rentNow) >= 500) bits.push(`Market rent ${yr(e.rent - e.rentNow)}`);
        if (e.opexPct <= -0.005) bits.push(`OpEx −${(-e.opexPct * 100).toFixed(0)}%`);
        const what = isNew ? "Like new" : bits.length ? bits.join(", ") : "Market rent unchanged";
        const due = e.dueM <= game.month ? "due now" : `due ${monthLabel(e.dueM)}`;
        return (
          <div className="pf-work" key={p.id}>
            {open && <input type="checkbox" aria-label={`Replace ${p.label.toLowerCase()}`} checked={on} onChange={(ev) => setTicked({ ...ticked, [p.id]: ev.target.checked })} />}
            <div>
              {h.parts ? <PartLine part={p.part} rec={rec} h={h} game={game} /> : <b>{p.label}</b>}
              <span>{what}{h.parts ? "" : `, ${due}`}, {p.months} mo to replace</span>
              {open && <span className={e.left < 0 ? "pf-bad" : "pf-good"}>{afterCost(e.left)} against leaving it</span>}
              {open && h.yrApprY !== undefined && <span>Appraisal {usdSigned(e.adds)} once done</span>}
              {e.state === "fresh" && <span>If done when due {usd(e.duePV)}, in today's dollars</span>}
              {e.state !== "running" && (
                <span className="pf-grade-pick">
                  {grades.map((x) => (
                    <button key={x.spec} type="button" className={"btn btn-xs" + ((other === undefined ? x.same : Math.abs(x.spec - other) < 1e-9) ? " on" : "")}
                      onClick={() => { setPick({ ...pick, [p.id]: x.spec }); if (!x.same) setTicked({ ...ticked, [p.id]: true }); }}>{x.label}{x.same ? ", as is" : ""}</button>
                  ))}
                </span>
              )}
            </div>
            {e.state === "running" ? <em>{`under way to ${monthLabel(under.find((x) => x.id === p.id)?.untilM ?? game.month)}`}</em>
              : isNew ? <em className="pf-good">new</em> : <em>{usd(cost)}</em>}
          </div>
        );
      })}
      {cost > purse && <div className="pf-lever-text pf-bad">Cost {usd(cost)}, {has} {usd(purse)}.</div>}
      {rows.some((r) => r.open) && (
        <Acts>
          <button type="button" className="btn btn-sm btn-buy" disabled={!chosen.length || cost > purse}
            onClick={() => { setTicked({}); setPick({}); useStore.getState().program(bbl, chosen.map((r) => ({ id: r.p.id, grade: r.grade }))); }}>
            {!chosen.length ? "Select parts" : `Replace ${chosen.length === 1 ? chosen[0].p.label.toLowerCase() : `${chosen.length} parts`}, ${usd(cost)}, ${months} mo`}</button>
        </Acts>
      )}
    </div>
  );
}

/** The one press that empties a building and renovates it: what it ends is asked about once. */
export function RenovateButton({ rec, h, game, parcels }: { rec: ParcelRecord; h: Holding; game: GameState; parcels: ParcelTable }) {
  useNativeReads();
  const bbl = h.bbl;
  const [ask, setAsk] = useState(false);
  useEffect(() => setAsk(false), [bbl]);
  const quote = renovationFunding(rec, game);
  if (!quote) return null;
  const purse = fundableNow(game, parcels, { bbl });
  const n = h.tenants.length, homes = (h.occ ?? 0) > 0.02 && usesOf(rec).includes("multifamily");
  const who = [n > 0 ? `${n} tenant${n === 1 ? "" : "s"}` : "", homes ? "households" : ""].filter(Boolean).join(" and ");
  const jobs = jobsOn(h).map((j) => PROGRAMS.find((p) => p.id === j.id)?.label.toLowerCase()).filter(Boolean);
  const label = `${who ? `Buy out ${who} and renovate` : "Renovate"}, ${usd(quote.total)}, ${quote.months} mo`;
  const go = <button type="button" className="btn btn-sm btn-buy" disabled={!!signedSale(game, bbl) || quote.total > purse}
    onClick={() => { if (!ask && (who || jobs.length)) setAsk(true); else { setAsk(false); useStore.getState().renovate(bbl); } }}>{label}</button>;
  return (
    <>
      <OffMarket bbls={[bbl]} />
      {quote.total > purse && <div className="pf-lever-text pf-bad">Cost {usd(quote.total)}, {purseWords(game, bbl)} {usd(purse)}.</div>}
      {ask ? (
        <div className="pf-confirm">
          <div className="pf-confirm-h">Full renovation</div>
          <div className="pf-lever-text">{who && "Every lease ends this month. "}Vacant to {monthLabel(game.month + quote.months)}, then leasing starts again.{jobs.length > 0 && ` Ends the ${jobs.join(", ").replace(/, ([^,]*)$/, " and $1")} job${jobs.length === 1 ? "" : "s"}, already paid for.`} Cannot be undone.</div>
          <Acts>{go}<button type="button" className="btn btn-sm" onClick={() => setAsk(false)}>Cancel</button></Acts>
        </div>
      ) : <Acts>{go}</Acts>}
    </>
  );
}

function GutLever({ f, game, parcels }: P) {
  useNativeReads();
  const { rec, h, bbl } = f;
  const quote = renovationFunding(rec, game);
  if (!quote) return <div className="hint">Pricing</div>;
  return (
    <>
      <Effect rows={[
        { k: "Construction", a: "", b: usd(quote.work) },
        { k: "Lease buyouts", a: "", b: usd(quote.buyout) },
        { k: "Deposits returned", a: "", b: usd(quote.refunds) },
        { k: "Market rent, leased", a: `${usd(quote.rentNow)}/yr`, b: `${usd(quote.rent)}/yr` },
        { k: "Gain after cost", a: "", b: usd(quote.left), tone: quote.left < 0 ? "bad" : "good" },
        { k: "Complete", a: "", b: monthLabel(game.month + quote.months) },
      ]} />
      <OwnerPays game={game} parcels={parcels} bbl={bbl} due={quote.total} what="building" />
      <RenovateButton rec={rec} h={h} game={game} parcels={parcels} />
    </>
  );
}

function TaxLever({ f, game, parcels }: P) {
  useNativeReads();
  const { rec, h, bbl } = f;
  // the bill, and the owner's share of it once tenants have reimbursed theirs: the engine's own two figures
  const bill = grossTaxYr(rec, h, game.econ), mine = propertyTaxYr(rec, h, game.econ);
  const q = !h.taxAppeal ? taxAppealQuote(game, parcels, bbl) : null;
  const won = q ? { ...h, assessed: q.target } : h;
  const bill2 = grossTaxYr(rec, won, game.econ), mine2 = propertyTaxYr(rec, won, game.econ);
  const shared = bill - mine > 1;
  const purse = fundableNow(game, parcels);
  return (
    <>
      {shared && <div className="pf-lever-text">Recovered from tenants {usd(bill - mine)} of {usd(bill)}. Your share {usd(mine)}/yr.</div>}
      {h.taxAbate && h.taxAbate.untilM > game.month && <div className="pf-lever-text">{Math.round(h.taxAbate.pct * 100)}% abatement to {monthLabel(h.taxAbate.untilM)}.</div>}
      {h.taxAppeal ? (
        <div className="pf-lever-text">Appeal filed. Decision {monthLabel(h.taxAppeal.decideM)}.</div>
      ) : q ? (
        <>
          <Effect rows={[
            { k: "Assessed value", a: usd(q.assessed), b: usd(q.target) },
            { k: "Property tax/yr", a: usd(bill), b: after(bill, bill2 - bill), tone: "good" },
            ...(shared ? [{ k: "Your share", a: usd(mine), b: after(mine, mine2 - mine), tone: mine2 < mine ? "good" as const : undefined }] : []),
          ]} note={`If won: the assessment must still be over value by more than 5% when decided, in ${q.months} mo. Savings end ${monthLabel(q.untilM)}, when the city reassesses. Fee not refundable.`} />
          {q.worth <= 0 && <div className="pf-lever-text pf-bad">Loses {usd(-q.worth)} after the fee, even if won.</div>}
          {q.fee > purse && <div className="pf-lever-text pf-bad">Fee {usd(q.fee)}, cash and credit {usd(purse)}.</div>}
          <Acts>
            <button type="button" className="btn btn-sm btn-buy" disabled={q.fee > purse} onClick={() => useStore.getState().appealTax(bbl)}>Appeal, {usd(q.fee)}</button>
          </Acts>
        </>
      ) : (
        <div className="pf-lever-text pf-dim">An appeal needs an assessment over 5% above market value.</div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- the bench

export function Bench({ f, game, parcels, mode, lever, setLever, setLens, onBench }: P & {
  mode: Exclude<BenchMode, "todo">; lever: LeverKey | null; setLever: (k: LeverKey | null) => void; setLens: (l: Lens) => void;
  onBench?: (mode: BenchMode, lever?: LeverKey) => void;
}) {
  useNativeReads();
  if (mode === "debt") return <DebtBench f={f} game={game} parcels={parcels} lever={lever} setLever={setLever} />;
  const noSale = mode === "sale" && !f.h.sale ? whyNoSale(game, f.bbl, f.h) : null;
  if (noSale) return <div className="pf-bench"><div className="pf-lever-text">{noSale}</div></div>;
  if (mode === "sale") return <SaleBench f={f} game={game} parcels={parcels} />;
  const { rec, h, bbl } = f;
  const p: P = { f, game, parcels };
  const month = game.month;
  const renovating = h.renovatingUntilM !== undefined && month < h.renovatingUntilM;
  const commercial = isCommercial(rec);
  const uses = usesOf(rec) as BuiltClass[];
  // the lever that is open colours the building for its subject
  const toggle = (k: LeverKey) => {
    const next = lever === k ? null : k;
    setLever(next);
    if (next === "renew") setLens("expiry");
    else if (next === "ask") setLens("rent");
  };
  const L = (k: LeverKey, label: string, value: ReactNode, body: ReactNode, o?: { sub?: ReactNode; tone?: "bad" | "warn" }) => (
    <Lever key={k} label={label} value={value} sub={o?.sub} tone={o?.tone} open={lever === k} onToggle={() => toggle(k)}>{body}</Lever>
  );
  const rows: ReactNode[] = [];

  const askRow = () => {
      const pcts = uses.map((u) => askPctOfStance(stanceOf(h, u)));
      const same = pcts.every((x) => x === pcts[0]);
      const askOf = (u: BuiltClass) => (u === "multifamily" ? flatsAskPsf(rec, game.econ, h) : currentAskPsfYr(rec, game.econ, h, u));
      // THE ASK'S GAP TO MARKET, ON THE ROW (playtest M5): "+0% on the
      // street" read as at market while the book stood 37% over it.
      const gapOf = (u: BuiltClass) => { const v = f.vac.find((x) => x.use === u && x.avail > 0.5 && x.mkt > 0); return v ? v.askNet / v.mkt - 1 : null; };
      const worst = askGap(f);
      // one use, asked near enough what the market asks: the rent and where it stands fit on the row
      const plain = uses.length === 1 && !((gapOf(uses[0]) !== null && Math.abs(gapOf(uses[0])!) >= 0.03));
      const at = (p: number) => (p === 0 ? "at market asking" : pctWord(p));
      rows.push(L("ask", "Asking rent", plain ? `${psf2(askOf(uses[0]))}/sf${uses[0] === "multifamily" ? " at turnover" : ""}, ${at(pcts[0])}` : same ? pctWord(pcts[0]) : uses.map((u, i) => `${useName(u)} ${pctWord(pcts[i])}`).join(", "), <AskLever {...p} />, {
        sub: plain ? undefined : uses.map((u) => {
          const g = gapOf(u);
          const others = u !== "multifamily" && atMarketAsk(h, u);
          return <span key={u}>{psf2(askOf(u))}/sf{uses.length > 1 ? ` ${useName(u).toLowerCase()}` : u === "multifamily" ? " at turnover" : ""}
            {g !== null && g > 0.03 && others && <>, {psf2(askOf(u) * (1 - currentPackage(game.econ, h, u)))} net effective, market {psf2(askOf(u) * (1 - currentPackage(game.econ, h, u)) / (1 + g))}</>}
            {g !== null && Math.abs(g) >= 0.03 && !(g > 0 && others) && <>, <b className={Math.abs(g) > ASK_GAP_BAD ? "pf-bad" : Math.abs(g) > ASK_GAP_WARN ? "pf-warn" : ""}>{askGapWord(g)}</b></>}</span>;
        }).reduce<ReactNode[]>((a, x, i) => (i ? [...a, ", ", x] : [x]), []),
        tone: worst && worst.gap > 0 && atMarketAsk(h, worst.use) ? undefined : worst && Math.abs(worst.gap) > ASK_GAP_BAD ? "bad" : worst && Math.abs(worst.gap) > ASK_GAP_WARN ? "warn" : undefined,
      }));
  };

  if (mode === "full") {
    if (!renovating) {
      askRow();
      rows.push(L("letters", "LOIs", h.autoLease ? "Auto-lease" : "You answer", <LettersLever {...p} />));
      const ms = minSizeRead(f);
      if (ms) rows.push(L("minsize", "Minimum lease", (h.minLeaseSf ?? 0) > 0 ? sf(h.minLeaseSf!) : "None", <MinSizeLever {...p} />));
      if (commercial && vacantSf(rec, h) > 500) rows.push(L("broker", "Leasing broker", h.broker ? `Hired, ${EXCLUSIVE_FEE * 100}% at signing` : "None", <BrokerLever {...p} />));
      const spec = h.specSuites;
      if (spec || specLeg(f)) {
        rows.push(L("spec", "Pre-built suites", spec ? (month >= spec.readyM ? `${sf(spec.sf)} ready` : `${sf(spec.sf)}, ready ${monthLabel(spec.readyM)}`) : "None", <SpecLever {...p} />));
      }
    }
    const blocks = commercial ? f.vac.flatMap((v) => v.blocks) : [];
    if (blocks.length) {
      rows.push(L("floors", "Vacant blocks", String(blocks.length), <FloorsLever {...p} />));
    }
    if (!renovating) {
      const occ = physicalOcc(rec, h);
      rows.push(L("empty", "Vacate building", h.leasingHold ? "Leasing stopped" : `${Math.round(occ * 100)}% occupied`, <EmptyLever {...p} />, { tone: h.leasingHold ? "bad" : undefined }));
    }
  } else if (mode === "rent") {
    if (!renovating) {
      askRow();
      const n = f.tenants.filter((x) => x.extend).length;
      if (f.tenants.length > 0) rows.push(L("renew", "Extend early", n ? `${n} available` : "None",
        n ? <RenewLever {...p} /> : <div className="pf-lever-text pf-dim">Available with over 6 mo and up to 6 yr left on the lease.</div>));
    }
  } else if (mode === "earn") {
    if (!renovating) {
      const svc = OPS_SERVICE.find((o) => o.key === (h.service ?? 0))!;
      rows.push(L("service", "Service", `${svc.label}, tenant rating ${Math.round(100 * (h.svcIdx ?? SVC_START))}/100`, <ServiceLever {...p} />));
    }
    const appeal = !h.taxAppeal ? taxAppealQuote(game, parcels, bbl) : null;
    const bill = grossTaxYr(rec, h, game.econ), mine = propertyTaxYr(rec, h, game.econ);
    const taxSub = [
      h.taxAppeal ? `appeal decision ${monthLabel(h.taxAppeal.decideM)}` : appeal && appeal.worth > 0 ? `appeal could save you ${usd(appeal.yours)}/yr` : "",
    ].filter(Boolean).join(", ");
    rows.push(L("tax", "Property tax", bill - mine > 1 ? `${usd(bill)}/yr, ${mine < 500 ? "tenants pay it" : `your share ${usd(mine)}`}` : `${usd(bill)}/yr`, <TaxLever {...p} />, { sub: taxSub || undefined }));
    const ex = commercial && h.tenants.length > 0 ? rentExposure(game, h) : null;
    if (ex && ex.byInd.length) {
      rows.push(L("payers", f.flats ? "Commercial rent by industry" : "Rent by industry", `${Math.round(ex.byInd[0].v * 100)}% ${shortInd(ex.byInd[0].key as never).split(" (")[0]}`, <div className="pf-payers"><RentExposure holding={h} /></div>));
    }
    const occ = occRange(f, month);
    if (occ) rows.push(L("occ", "Occupancy history", occ, <OccHistory f={f} game={game} />));
  } else if (!renovating) {
    const plan = planSpec(h.plan);
    const planYr = capPlanBillMo(replacementCost(rec, game.econ), condWear(rec, month), plan.mult) * 12;
    rows.push(L("plan", "Upkeep", `${plan.label}${planYr > 0 ? `, ${usd(planYr)}/yr` : ""}`, <PlanLever {...p} />, {
      tone: h.condition === "obsolete" ? "bad" : h.condition === "worn" ? "warn" : undefined,
    }));
    const under = jobsOn(h), running = PROGRAMS.filter((x) => under.some((j) => j.id === x.id)).map((x) => x.label);
    const dueN = PROGRAMS.filter((x) => programEffect(game, rec, h, x).state === "due").length;
    rows.push(L("works", "Parts due", running.length ? `${running.map((x, i) => (i ? x.toLowerCase() : x)).join(", ")}, complete ${monthLabel(Math.max(...under.map((j) => j.untilM)))}` : dueN ? `${dueN} of ${PROGRAMS.length}` : "None", <WorksLever {...p} />, {
      sub: h.parts && roofLeaking(h.parts) ? <b className="pf-bad">Roof leaking, wears out the rest sooner</b> : undefined,
    }));
    if (h.condition !== "good") rows.push(L("gut", "Full renovation", `${usd(renovationFunding(rec, game)?.total ?? renovationCost(rec, game.econ))}, vacant until complete`, <GutLever {...p} />));
  }

  const sc = mode === "building" && !!rec.bldgArea;
  const low = sc ? lowestPart(rec, h, game) : null;
  if (low) rows.push(L("score", "Score by part", low, <ScoreBreakdown rec={rec} h={h} game={game} />));
  return (
    <div className="pf-bench">
      {mode === "earn" && <IncomeStage f={f} game={game} onRenew={onBench ? () => onBench("rent", "renew") : undefined} />}
      {renovating && <div className="pf-lever-text pf-bench-note">Renovating to {monthLabel(h.renovatingUntilM!)}. No leasing until complete.</div>}
      {sc && <ScoreBreakdown rec={rec} h={h} game={game} top />}
      {rows}
      {rows.length === 0 && !renovating && <div className="pf-dim pf-quiet">None</div>}
    </div>
  );
}
