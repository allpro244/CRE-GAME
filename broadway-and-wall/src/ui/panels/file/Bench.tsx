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
import { useEffect, useRef, useState, type ReactNode } from "react";
import { withReadStatus } from "@/iface/runtime";
import { useStore } from "@/state/store";
import type { GameState, Holding, BuiltClass } from "@/shared/engineTypes";
import { autoLeaseOnClose, planSpec } from "@/iface/gen/types";
import { monthLabel } from "@/shared/types";
import { OPS_SERVICE, OPS_PLAN, SVC_START } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { CLASS_LABEL } from "@/data/types";
import { flatsAskPsf, holdingNOIYr, ownedHoldingValue, condWear, capPlanBillMo, renovationCost, renovationFunding, condScore100, landValue, physicalOcc, useRentableSf, propertyTaxYr, grossTaxYr, rentableSf } from "@/iface/gen/value";
import { ASK_MIN_PCT, askPctOfStance, askStanceOfPct, stanceOf, RENO_MONTHS, BUYOUT_PREMIUM, PART_LABEL } from "@/shared/value";
import { taxAppealQuote } from "@/iface/gen/tax";
import { currentAskPsfYr, currentPackage } from "@/iface/gen/absorption";
import { isCommercial, vacantSf, leasableUses, minLettableSf, specSuiteQuote, buyoutQuote, autoLeaseRule, walt, marketedAgeM, exclusiveGainM } from "@/iface/gen/leasing";
import { EXCLUSIVE_FEE, TENANT_REP_FEE } from "@/shared/leasing";
import { LEASE_TERM_M } from "@/shared/market";
import { leaseUpMonthsOf } from "@/iface/gen/proforma";
import { programCost, programEffect, partGrades, demolitionCost, replacementCost, maxBuildable } from "@/iface/gen/dev";
import { PROGRAMS } from "@/shared/dev";
import { partSchedule } from "@/iface/gen/capplan";
import { spendable } from "@/iface/gen/credit";
import type { AutoCaps } from "@/shared/engineTypes";
import { marketRentFor } from "@/iface/gen/leasing";
import { FreeCapStepper, TiCapStepper } from "../AutoCapStepper";
import { dscr } from "@/iface/gen/debt";
import { uses as usesOf } from "@/iface/gen/mix";
import { USE_WORD } from "@/shared/mix";
import { rentExposure, shortInd } from "@/ui/econView";
import { RentExposure } from "@/ui/panels/IndustriesView";
import { WhyButton } from "@/ui/WhyChain";
import { landWhy } from "@/ui/whyLinks";
import { usd, sf } from "@/ui/format";
import { outlookLine, outlookWhy, askGap, askGapWord, atMarketAsk, extendRead, longFor, whyNoRaze, whyNoSale, ASK_GAP_WARN, ASK_GAP_BAD, type FileRead, type BenchMode, type LeverKey, type Lens } from "./read";
import { DebtBench } from "./Debt";
import { SaleBench } from "./Sale";
import { IncomeStage } from "./Income";
import { ScoreBreakdown } from "./ScoreCard";
import { useNativeReads } from "@/state/nativeReads";

const psf2 = (x: number) => `$${x.toFixed(2)}`;
// ONE MARKET RENT (playtest 2026-12-07: the card said "market $19.80" and this
// lever "Market = $23.48"). The lever's zero is the street's asking rent — the
// landlord book every owner asks from (absorption.ts currentAskPsfYr,
// streetRolls.ts) — not the rent leases sign at, so it is called that, and the
// market rent is printed beside it.
const pctWord = (p: number) => (p === 0 ? "the market ask" : `${Math.abs(p)}% ${p > 0 ? "over" : "under"} the market ask`);
const MARKET_RENT_WHY = "Market rent is what leases like this sign at here, after free rent and fit-out. Landlords ask more and tenants bargain down.";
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
          <span>{r.k}</span><em>{r.a}</em><i aria-hidden>{r.a ? "→" : ""}</i><b className={r.tone ? `pf-${r.tone}` : ""}>{r.b}</b>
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
    out.push({ k: "NOI a year", a: usd(base), b: after(base, n1 - n0), tone, title: "Net operating income: rent less running costs and property tax. This is the change in this year's cash." });
    if (f.debt.dsYr > 0) out.push({ k: "After loan payments", a: usd(base - f.debt.dsYr), b: after(base - f.debt.dsYr, n1 - n0), tone });
  }
  const v0 = ownedHoldingValue(game, parcels, h), v1 = ownedHoldingValue(game, parcels, h2);
  if (Math.abs(v1 - v0) >= Math.max(1000, v0 * 0.001)) out.push({ k: "Value", a: usd(v0), b: after(v0, v1 - v0), tone: v1 > v0 ? "good" : "bad" });
  const d0 = dscr(rec, game, h), d1 = dscr(rec, game, h2);
  if (d0 !== null && d1 !== null && Math.abs(d1 - d0) >= 0.005) out.push({ k: "Coverage (DSCR)", a: `${d0.toFixed(2)}×`, b: `${d1.toFixed(2)}×`, tone: d1 > d0 ? "good" : "bad" });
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
  return need > have ? <div className="pf-lever-text pf-bad">It needs {usd(need)}; you have {usd(have)} in cash and on the line of credit.</div> : null;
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
      <input className="pf-ask-type" inputMode="numeric" aria-label={`${label}: points against the market ask, typed`}
        title="Type your ask against the market ask (what landlords here are asking), in percent (−20, 0, 7)"
        value={typed ?? String(v)} onChange={(e) => setTyped(e.target.value)} onBlur={done}
        onKeyDown={(e) => { if (e.key === "Enter") done(); if (e.key === "Escape") setTyped(null); }} />
      <button type="button" className={"btn btn-sm" + (v === 0 ? " btn-on" : "")} aria-pressed={v === 0}
        title="Ask what landlords here are asking: the market ask, before free rent and fit-out" onClick={() => set(0)}>Market ask</button>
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
    const name = uses.length > 1 ? `${useName(u)} ask` : "Ask";
    if (u === "multifamily" && f.flats) {
      rows.push({ k: uses.length > 1 ? "A new flat letting" : "A new letting", a: `${usd(a * f.flats.unitSf / 12)}/mo`, b: `${usd(b * f.flats.unitSf / 12)}/mo`, title: "What the next household to move in would pay." });
    } else {
      rows.push({ k: name, a: `${psf2(a)}/sf`, b: `${psf2(b)}/sf` });
      const v = f.vac.find((x) => x.use === u);
      const live = v ? Math.max(0, v.vacant - v.dead) : 0;
      if (live > 0.5) rows.push({ k: `Empty ${useName(u).toLowerCase()} at your ask`, a: `${usd(live * a)} a year`, b: `${usd(live * b)} a year`, title: "The empty space a tenant can take times the asking rent, before free rent and fit-out. It says nothing about when it lets." });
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
  const looking = f.vac.filter((v) => v.avail > 0.5);
  return (
    <>
      {uses.length > 1 && (
        <div className="pf-ask-row pf-ask-all">
          <div className="pf-ask-top"><span>Every use</span><b>{d.every((p) => p === d[0]) ? pctWord(d[0]) : "set by use"}</b></div>
          <PctSlider v={d.every((p) => p === d[0]) ? d[0] : 0} set={setAll} label="Asking rent, every use" />
        </div>
      )}
      {uses.map((u, i) => (
        <div className="pf-ask-row" key={u} data-k={u === "multifamily" ? "flats" : `v:${u}`}>
          <div className="pf-ask-top">
            <span>{uses.length > 1 ? useName(u) : u === "multifamily" ? "Flats, as they come free" : "New leases"}</span>
            <b>{psf2(askNow(u))}/sf <em className={d[i] > 0 ? "pf-over" : d[i] < 0 ? "pf-under" : ""}>{pctWord(d[i])}</em></b>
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
                {d[i] === 0 ? `Other landlords ask this too. Leases sign near ${psf2(mk)}/sf, the market rent after free rent and fit-out.`
                  : `After free rent and fit-out that is ${psf2(eff)}/sf, ${gap === 0 ? "the market rent" : `${Math.abs(gap)}% ${gap > 0 ? "over" : "under"} the ${psf2(mk)} market rent`}.${gap > 0 ? " Most letters will come in under your ask." : ""}`}
              </div>
            );
          })()}
          <PctSlider v={d[i]} set={(n) => setOne(i, n)} label={`Asking rent, ${useName(u)}`} />
        </div>
      ))}
      <Effect rows={fx} />
      <div className="pf-lever-facts">
        <span title="Tours of this building in the last 12 months, all uses.">{f.tours12} tour{f.tours12 === 1 ? "" : "s"} in 12 months</span>
        {looking.map((v) => v.outlook
          ? <span key={v.use} title="Firms in town looking for this kind of space now; those this space can fit; and how many of those would sign here today at the least rent you take.">{outlookLine(v.outlook, v.use)}</span>
          : <span key={v.use} title="Firms in town looking for this kind of space now.">{v.looking.firms} firm{v.looking.firms === 1 ? "" : "s"} looking for {useName(v.use).toLowerCase()} space</span>)}
        {looking.map((v) => { const w = v.outlook && v.outlook.would < 1 ? outlookWhy(v.outlook) : null; return w ? <span key={`why-${v.use}`} className="pf-warn">{w}</span> : null; })}
        {f.vac.filter((v) => (v.onMarketM ?? 0) > 0).map((v) => <span key={`m-${v.use}`}>{useName(v.use)} empty {longFor(v.onMarketM!)}</span>)}
      </div>
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={!dirty} onClick={commit}>Set the ask</button>
        {dirty && <button type="button" className="btn btn-sm" onClick={() => setDraft(saved)}>Reset</button>}
        {!dirty && d.some((p) => p !== 0) && <button type="button" className="btn btn-sm" onClick={() => setAll(0)}>Back to the market ask</button>}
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
          : "Each letter waits on your desk for an answer. Auto-lease answers them for you at your asking rent, for the same commissions."}
      </div>
      {auto && (
        <>
          <div className="pf-lever-line">
            <span>Most free rent here{own.free === undefined ? <span className="pf-dim"> (firm: {firm.free === undefined ? "no cap" : `${firm.free.toFixed(1)} mo for each year`})</span> : null}</span>
            <FreeCapStepper caps={own} set={setOwn} />
          </div>
          <div className="pf-lever-line">
            <span>Most fit-out here{own.ti === undefined ? <span className="pf-dim"> (firm: {firm.ti === undefined ? "no cap" : `${firm.ti.toFixed(1)} mo of rent for each year`})</span> : null}</span>
            <TiCapStepper caps={own} set={setOwn} />
          </div>
        </>
      )}
      <Acts>
        <button type="button" className={"btn btn-sm" + (auto ? "" : " btn-buy")} onClick={() => useStore.getState().autoLease(bbl, !auto)}>
          {auto ? "Answer by hand" : "Turn on auto-lease"}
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
        <div className="pf-ask-top"><span>Smallest new lease</span><b>{v > 0 ? `${sf(v)} and up` : "any size"}</b></div>
        <div className="pf-range-wrap"><input type="range" className="pf-range" min={0} max={r.max} step={500} value={Math.min(v, r.max)} aria-label="Smallest new lease"
          onChange={(e) => setV(Math.max(0, Math.round(Number(e.target.value))))} /></div>
      </div>
      <div className="pf-lever-text">
        {v > 0
          ? `Tenants wanting less than ${sf(v)} are turned away, so fewer can sign and you wait longer. Renewals, expansions and a tenant taking all that is left still go through.`
          : `No minimum of yours. The smallest suite this building can be cut into is ${sf(r.floorSf)}. A minimum keeps large blocks whole, but fewer tenants want them.`}
      </div>
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={v === saved} onClick={() => useStore.getState().minLease(bbl, v)}>Set the minimum</button>
        {v !== saved && <button type="button" className="btn btn-sm" onClick={() => setV(saved)}>Reset</button>}
      </Acts>
    </>
  );
}

export function BrokerLever({ f, game }: P) {
  useNativeReads();
  const { h, bbl } = f;
  // THE SAME SUM EVERY FIRM ON THE STREET DOES (leasing.ts exclusivePays): how
  // many months sooner a house would let the biggest empty leg, against what
  // its extra points cost in months of rent on the market's term.
  const leg = f.vac.filter((v) => v.avail > 0).sort((a, b) => b.avail - a.avail)[0];
  const read = leg ? (() => {
    const u = leg.use as BuiltClass;
    const age = marketedAgeM(h, u, game.month);
    const gain = exclusiveGainM(age, leaseUpMonthsOf(game.econ, u, 0, 0, game.econ.cityVac?.[u] ?? 0, false));
    const cost = (EXCLUSIVE_FEE - TENANT_REP_FEE) * LEASE_TERM_M[u];
    return { u, age, gain, cost, term: LEASE_TERM_M[u] / 12 };
  })() : null;
  return (
    <>
      {read && (
        <div className="pf-lever-text">
          Your {CLASS_LABEL[read.u]?.toLowerCase() ?? read.u} space has been on the market {read.age >= 1 ? longFor(read.age) : "less than a month"}.{" "}
          {read.gain >= 0.05 ? `A broker would let it about ${read.gain.toFixed(1)} months sooner` : "By now a broker would let it no sooner"}; the higher commission costs about {read.cost.toFixed(1)} months of rent on a {read.term}-year lease.
          {read.gain > read.cost ? " Worth it here." : " Not worth it here."}
        </div>
      )}
      {game.developments[bbl]
        ? <div className="pf-lever-text">Tenants start to look about a third of the way through the job. With a leasing broker, every tenant's broker hears of the space then: about twice the interest in the first month, about 5% more over the job. The broker stays on when the building opens. Nothing to pay now: on each new lease the commission is {EXCLUSIVE_FEE * 100}% of the rent over the whole lease instead of {TENANT_REP_FEE * 100}%, paid when the building opens.</div>
        : <div className="pf-lever-text">With a leasing broker, every tenant's broker in town hears of your empty space at once instead of over a few months: about twice the tours in the first month, about 7% more over a typical vacancy. Nothing to pay now: on each new lease the commission is {EXCLUSIVE_FEE * 100}% of the rent over the whole lease, instead of the {TENANT_REP_FEE * 100}% the tenant's broker is paid anyway. Renewals stay at 2%.</div>}
      <Acts>
        <button type="button" className={"btn btn-sm" + (h.broker ? "" : " btn-buy")} onClick={() => useStore.getState().broker(bbl, !h.broker)}>
          {h.broker ? "Let the broker go" : "Hire a leasing broker"}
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
  const purse = spendable(game, parcels).total;
  const { rec, h, bbl } = f;
  const spec = h.specSuites;
  const leg = specLeg(f);
  const [size, setSize] = useState(0);
  useEffect(() => setSize(0), [bbl]);
  if (spec) {
    return (
      <div className="pf-kv">
        <div className="pf-kv-row"><span className="pf-kv-k">Pre-built space</span><span className="pf-kv-v pf-strong">{sf(spec.sf)} of {USE_WORD[spec.use]}</span></div>
        <div className="pf-kv-row"><span className="pf-kv-k">{game.month >= spec.readyM ? "Status" : "Ready"}</span><span className="pf-kv-v">{game.month >= spec.readyM ? "Ready, being shown" : monthLabel(spec.readyM)}</span></div>
      </div>
    );
  }
  if (!leg) return null;
  const least = Math.round(minLettableSf(rec, leg.u));
  const want = size || Math.max(least, Math.round(leg.free * 0.5));
  const q = specSuiteQuote(game, rec, h, leg.u, want);
  if (!q) return <div className="pf-lever-text">Not enough empty space to pre-build a suite.</div>;
  return (
    <>
      <div className="pf-ask-row" data-k={`v:${leg.u}`}>
        <div className="pf-ask-top"><span>{useName(leg.u)} fit-out · {sf(Math.round(leg.free))} empty</span><b>{sf(q.sf)}</b></div>
        <div className="pf-range-wrap"><input type="range" className="pf-range" min={least} max={Math.round(leg.free)} step={100} value={want} aria-label="Suite size"
          onChange={(e) => setSize(Number(e.target.value))} /></div>
      </div>
      <Effect rows={[{ k: "Cost now", a: "nothing", b: usd(q.cost), tone: "bad" }, { k: "Ready to move in", a: "no", b: monthLabel(q.readyM) }]}
        note="Finished space draws about twice the tours and about 5% more rent, with little fit-out left to pay. If it does not let, the money is spent all the same." />
      <Short need={q.cost} have={purse} />
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={q.cost > purse} onClick={() => useStore.getState().prebuild(bbl, leg.u, q.sf)}>Pre-build {sf(q.sf)} · {usd(q.cost)}</button>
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
              <span className="pf-row-v">{sf(Math.round(b.sf))} · {b.kind === "floors" ? "whole floors" : b.kind === "remnant" ? "a leftover" : "part of a floor"}{empty > 0 ? ` · empty ${longFor(empty)}` : ""}</span>
            </div>
          );
        })}
      </div>
    </>
  );
}

function RenewLever({ f, game, parcels }: P) {
  useNativeReads();
  const purse = spendable(game, parcels).total;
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
                <button type="button" className="btn btn-sm btn-buy" disabled={e.cost > purse} onClick={() => useStore.getState().extendLease(bbl, x.idx)}>Extend to {monthLabel(e.newEndM)} · {usd(e.cost)}</button>
              </div>
              <Short need={e.cost} have={purse} />
              <div className="pf-fx pf-fx-tight">
                <div className="pf-fx-row"><span>Rent</span><em>{psf2(e.current)}</em><i aria-hidden>→</i><b className={e.newRent < e.current ? "pf-warn" : "pf-good"}>{psf2(e.newRent)}</b></div>
                <div className="pf-fx-row"><span>Ends</span><em>{monthLabel(x.t.endM)}</em><i aria-hidden>→</i><b>{monthLabel(e.newEndM)}</b></div>
              </div>
              <div className="pf-renew-sub">{extendRead(e)} Market rent {psf2(x.mkt)}. The {usd(e.cost)} is the commission, paid now. Leases here would average {w1.toFixed(1)} years left, now {w0.toFixed(1)} · {sf(Math.round(x.t.sf))}</div>
            </div>
          );
        })}
      </div>
      <div className="pf-lever-text pf-dim">A longer lease signed now, before the old one ends (blend and extend). A rent above the market comes down; a rent below it stays where it is.</div>
    </>
  );
}

function EmptyLever({ f, game, parcels, onLoan }: P & { onLoan?: () => void }) {
  useNativeReads();
  const { rec, h, bbl } = f;
  const [ask, setAsk] = useState<null | "leases" | "raze">(null);
  useEffect(() => setAsk(null), [bbl]);
  const bq = buyoutQuote(game, bbl);
  const occupied = (bq?.tenants ?? 0) > 0 || (h.occ ?? 0) > 0.02;
  const resSf = bq?.flatsSf ?? 0;
  // the tenants' deposits go back with them, on top of the buyout (leasing.rs buy_out_leases)
  const deposits = bq?.deposits ?? 0;
  const clearCost = bq?.total ?? 0;
  const demo = demolitionCost(rec, game);
  const occNow = physicalOcc(rec, h);
  const purse = spendable(game, parcels).total;
  const owes = !!h.loan || (h.mezz?.balance ?? 0) > 0;
  const noRaze = whyNoRaze(game, bbl, h, occNow);
  const dirt = landValue(rec, game.econ);
  const max = maxBuildable(rec);
  return (
    <>
      <div className="pf-kv">
        <div className="pf-kv-row"><span className="pf-kv-k">Leasing</span><span className={"pf-kv-v" + (h.leasingHold ? " pf-warn" : "")}>{h.leasingHold ? "Stopped: no new leases or renewals" : "Open"}</span></div>
        <div className="pf-kv-row"><span className="pf-kv-k">Occupied</span><span className="pf-kv-v">{(occNow * 100).toFixed(0)}%</span></div>
        {occupied && <div className="pf-kv-row"><span className="pf-kv-k">Let today</span><span className="pf-kv-v">{[(bq?.tenants ?? 0) > 0 ? `${bq!.tenants} lease${bq!.tenants === 1 ? "" : "s"}` : "", resSf > 900 ? `${sf(Math.round(resSf))} of flats` : ""].filter(Boolean).join(" · ")}</span></div>}
        {occupied && h.tenants.length > 0 && <div className="pf-kv-row"><span className="pf-kv-k">Last lease ends</span><span className="pf-kv-v">{monthLabel(Math.max(...h.tenants.map((t) => t.endM)))}</span></div>}
        {occupied && <div className="pf-kv-row" title={`The rent left on every lease, plus ${((BUYOUT_PREMIUM - 1) * 100).toFixed(0)}%.`}><span className="pf-kv-k">To buy out the leases</span><span className="pf-kv-v">{usd(clearCost - deposits)}</span></div>}
        {deposits > 0 && <div className="pf-kv-row" title="What the tenants paid you when they signed goes back to them."><span className="pf-kv-k">Deposits returned</span><span className="pf-kv-v">{usd(deposits)}</span></div>}
        <div className="pf-kv-row"><span className="pf-kv-k">To demolish</span><span className="pf-kv-v">{usd(demo)}</span></div>
        {occupied && <div className="pf-kv-row"><span className="pf-kv-k">Total to vacant land</span><span className={"pf-kv-v pf-strong" + (clearCost + demo > purse ? " pf-bad" : "")}>{usd(clearCost + demo)}</span></div>}
      </div>
      {clearCost > purse && occupied && <div className="pf-lever-text pf-bad">The buyout needs {usd(clearCost)}; you have {usd(purse)} in cash and on the line of credit.</div>}
      {noRaze && ask === null && (
        <div className="pf-lever-text"><b>To demolish:</b> {noRaze}
          {owes && !h.sale && onLoan && <> <button type="button" className="btn btn-xs" onClick={onLoan}>Open the loan</button></>}
        </div>
      )}
      {ask === "leases" ? (
        <div className="pf-confirm">
          <div className="pf-confirm-h">Buy out every lease</div>
          <div className="pf-lever-text">{(bq?.tenants ?? 0) > 0 ? (resSf > 900 ? "Every tenant and household" : "Every tenant") : "Every household"} leaves this month and the rent stops. Leasing stays stopped until you resume it. This cannot be undone.</div>
          <Effect rows={[
            { k: "Let", a: `${(occNow * 100).toFixed(0)}%`, b: "0%", tone: "bad" },
            { k: "Cash and line", a: usd(purse), b: usd(purse - clearCost), tone: "bad" },
          ]} />
          <Acts>
            <button type="button" className="btn btn-sm btn-sell" disabled={clearCost > purse} onClick={() => { setAsk(null); useStore.getState().buyOutLeases(bbl); }}>Buy out all leases · {usd(clearCost)}</button>
            <button type="button" className="btn btn-sm" onClick={() => setAsk(null)}>Cancel</button>
          </Acts>
        </div>
      ) : ask === "raze" ? (
        <div className="pf-confirm">
          <div className="pf-confirm-h">Demolish the building</div>
          <div className="pf-lever-text">The site goes back to vacant land. Every lease ends. This cannot be undone.</div>
          <Effect rows={[
            { k: "Building", a: `${sf(rec.bldgArea)} · ${rec.floors} floor${rec.floors === 1 ? "" : "s"} · built ${rec.yearBuilt}`, b: "gone this month", tone: "bad" },
            { k: "Cash and line", a: usd(purse), b: usd(purse - demo), tone: demo > purse ? "bad" : undefined },
            { k: "What you hold", a: "the building", b: `land worth ${usd(dirt)}` },
          ]} note={<>{max.gsf > 0 ? `What would pay best here is ${sf(Math.round(max.gsf))}, ${max.floors} floor${max.floors === 1 ? "" : "s"}. ` : ""}Why the land is worth that <WhyButton id={landWhy(game)} /></>} />
          {demo > purse && <div className="pf-lever-text pf-bad">It needs {usd(demo)}; you have {usd(purse)} in cash and on the line of credit.</div>}
          <Acts>
            <button type="button" className="btn btn-sm btn-sell" disabled={demo > purse || !!noRaze} onClick={() => { setAsk(null); useStore.getState().raze(bbl); }}>Demolish · {usd(demo)}</button>
            <button type="button" className="btn btn-sm" onClick={() => setAsk(null)}>Cancel</button>
          </Acts>
        </div>
      ) : (
        <Acts>
          <button type="button" className="btn btn-sm" title={h.leasingHold ? "New leases and renewals start again next month" : "No new leases or renewals: the building empties as leases end"}
            onClick={() => useStore.getState().holdLeasing(bbl, !h.leasingHold)}>{h.leasingHold ? "Resume leasing" : "Stop leasing"}</button>
          {occupied && clearCost > 0 && (
            <button type="button" className="btn btn-sm btn-sell" disabled={clearCost > purse} onClick={() => setAsk("leases")}>Buy out all leases · {usd(clearCost)}</button>
          )}
          <button type="button" className="btn btn-sm btn-sell" disabled={!!noRaze}
            onClick={() => setAsk("raze")}>Demolish · {usd(demo)}</button>
        </Acts>
      )}
      {occupied && bq && bq.rows.length > 0 && (
        <div className="pf-rows pf-rows-scroll">
          {bq.rows.map((r, i) => (
            <div className="pf-row" key={i} data-k={`t${i}`}>
              <span className="pf-row-k">{r.name}</span>
              <span className="pf-row-v">{longFor(r.monthsLeft)} left · {usd(r.annual)} a year · {usd(r.cost)} to buy out</span>
            </div>
          ))}
          {bq.flatsCost > 0 && (
            <div className="pf-row" data-k="flats">
              <span className="pf-row-k">The flats</span>
              <span className="pf-row-v">{sf(Math.round(resSf))} let · {usd(bq.flatsCost)} to buy out</span>
            </div>
          )}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- operations levers

const perYr = (d: number) => (Math.round(d) === 0 ? "same cost" : d > 0 ? `${usd(d)} a year more` : `${usd(-d)} a year less`);

function ServiceLever({ f, game, parcels }: P) {
  useNativeReads();
  const { rec, h, bbl } = f;
  const saved = (h.service ?? 0) as -1 | 0 | 1;
  const [d, setD] = useState(saved);
  useEffect(() => setD(saved), [saved, bbl]);
  const noiAt = (service: -1 | 0 | 1) => holdingNOIYr(rec, game.econ, { ...h, service }, game.month);
  const now = noiAt(saved);
  const pick = OPS_SERVICE.find((o) => o.key === d)!;
  return (
    <>
      <div className="pf-choices">
        {OPS_SERVICE.map((o) => (
          <Choice key={o.key} on={d === o.key} now={saved === o.key} label={o.label} blurb={o.blurb} onPick={() => setD(o.key)}
            right={saved === o.key ? null : <i className={now - noiAt(o.key) > 0 ? "pf-bad" : "pf-good"}>{perYr(now - noiAt(o.key))}</i>} />
        ))}
      </div>
      {d !== saved && <Effect rows={engineRows(game, parcels, f, { ...h, service: d })} note="Tenants take about three years to notice a change, and three more to forget it." />}
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={d === saved} onClick={() => useStore.getState().ops(bbl, { service: d })}>{d === saved ? "Choose a level" : `Switch to ${pick.label}`}</button>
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
          <Choice key={o.key} on={d === o.key} now={saved === o.key} label={o.label} blurb={o.blurb} onPick={() => setD(o.key)}
            right={<i>{usd(planYr(o.mult))} a year</i>} />
        ))}
      </div>
      {d !== saved && (
        <Effect rows={[
          { k: "Upkeep", a: `${usd(nowYr)} a year`, b: `${usd(nextYr)} a year`, tone: nextYr > nowYr ? "bad" : "good", title: "A year of the monthly upkeep bill, at this building's size and age." },
          ...engineRows(game, parcels, f, { ...h, plan: d }),
        ]} note={`Condition is ${Math.round(condScore100(h.condIdx ?? 0.6))}/100 today. It moves over years, not months.`} />
      )}
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={d === saved} onClick={() => useStore.getState().ops(bbl, { plan: d })}>{d === saved ? "Choose upkeep" : `Switch to ${planSpec(d).label}`}</button>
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
      <div className="pf-sched-head">The next ten years{plan !== (h.plan ?? 1) ? ` on ${planSpec(plan).label}` : ""}</div>
      {rows.length === 0
        ? <div className="pf-dim">Nothing needs replacing in the next ten years.</div>
        : <table className="pf-table"><tbody>
            {rows.map((r, i) => (
              <tr key={i} className={r.m <= game.month ? "pf-bad" : undefined}>
                <td>{r.m <= game.month ? "now" : monthLabel(r.m)}</td><td>{PART_LABEL[r.part] ?? r.label}</td><td className="num">{usd(r.cost)}</td>
              </tr>
            ))}
            <tr className="pf-sched-total"><td /><td>Total, at today's prices</td><td className="num">{usd(total)}</td></tr>
          </tbody></table>}
      <label className="pf-sched-auto" title="When a part is due, its job starts on its own at the usual price, one at a time, when your cash and line of credit can pay. Buildings owned by a fund are done by hand.">
        <input type="checkbox" checked={!!h.autoReplace} onChange={(e) => useStore.getState().ops(bbl, { autoReplace: e.target.checked })} />
        Replace parts when due
      </label>
    </div>
  );
}

export function WorksLever({ f, game, parcels }: P) {
  useNativeReads();
  const purse = spendable(game, parcels).total;
  const { rec, h, bbl } = f;
  // the grade each part would be replaced at: like for like unless picked (PR 14)
  const [pick, setPick] = useState<Record<string, number>>({});
  return (
    <div className="pf-rows">
      {PROGRAMS.map((p) => {
        const grades = partGrades(rec, p.part);
        const g = pick[p.id];
        const other = g !== undefined && !grades.find((x) => x.same && Math.abs(x.spec - g) < 1e-9) ? g : undefined;
        const e = programEffect(game, rec, h, p, other);
        const cost = programCost(rec, game, p, other);
        const bits: string[] = [];
        if (e.rentPct >= 0.005) bits.push(`rent +${(e.rentPct * 100).toFixed(0)}%`);
        if (e.opexPct <= -0.005) bits.push(`operating cost −${(-e.opexPct * 100).toFixed(0)}%`);
        const isNew = other === undefined && e.partTo - e.partFrom < 0.005;
        const what = isNew ? "as good as new" : bits.length ? bits.join(", ") : "little more rent at this building's age";
        const due = e.dueM <= game.month ? "due now" : `due ${monthLabel(e.dueM)}`;
        return (
          <div className="pf-work" key={p.id}>
            <div>
              <b>{p.label}</b>
              <span>its condition {Math.round(e.partBefore)} → {Math.round(e.partAfter)} · {due} · {what} · building condition {Math.round(e.buildingBefore)} → {Math.round(e.buildingAfter)} · {p.months} months</span>
              {e.state === "fresh" && <span title="Today's price grown with expected inflation, then discounted back to today. An estimate for planning.">Waiting until it is due would cost {usd(e.duePV)} in today's money</span>}
              {e.state !== "running" && !isNew && !h.program && cost > purse && <span className="pf-bad">You have {usd(purse)} in cash and on the line of credit.</span>}
              {e.state !== "running" && (
                <span className="pf-grade-pick" title="Replace like for like, or one grade up or down. The grade sets what it costs, how long it lasts and what a buyer thinks of it.">
                  {grades.map((x) => (
                    <button key={x.spec} type="button" className={"btn btn-xs" + ((other === undefined ? x.same : Math.abs(x.spec - other) < 1e-9) ? " on" : "")}
                      onClick={() => setPick({ ...pick, [p.id]: x.spec })}>{x.label}{x.same ? " (as is)" : ""}</button>
                  ))}
                </span>
              )}
            </div>
            {e.state === "running" ? <em>{h.program?.id === p.id ? `under way to ${monthLabel(h.program.untilM)}` : "Checking schedule…"}</em>
              : isNew ? <em className="pf-good">new</em>
              : <button type="button" className={"btn btn-sm" + (e.state === "due" ? " btn-buy" : "")} disabled={!!h.program || cost > purse} title={h.program ? "One job at a time" : cost > purse ? `You have ${usd(purse)} in cash and on the line of credit` : e.state === "due" ? "Past its life: replacing it now" : "Replacing it before it falls due"}
                  onClick={() => useStore.getState().program(bbl, p.id, other)}>{other === undefined ? "Replace" : `Replace as ${grades.find((x) => x.spec === other)!.label}`} · {usd(cost)}</button>}
          </div>
        );
      })}
    </div>
  );
}

function GutLever({ f, game, parcels }: P) {
  useNativeReads();
  const { rec, h, bbl } = f;
  const quote = renovationFunding(rec, game);
  if (!quote) return <div className="hint">Working out the cost…</div>;
  const cost = quote.total;
  const purse = spendable(game, parcels).total;
  const leased = isCommercial(rec) ? h.tenants.reduce((a, t) => a + t.sf, 0) / Math.max(1, rentableSf(rec)) : 0;
  const tooFull = leased > 0.35;
  const dark = holdingNOIYr(rec, game.econ, { ...h, renovatingUntilM: game.month + RENO_MONTHS }, game.month);
  return (
    <>
      <Effect rows={[
        { k: "Construction", a: "—", b: usd(quote.work) },
        { k: "Buying out the tenants", a: "—", b: usd(quote.buyout) },
        { k: "Deposits returned", a: "—", b: usd(quote.refunds) },
        { k: "Cash and line", a: usd(purse), b: usd(purse - cost), tone: "bad" },
        { k: "NOI while crews are in", a: `${usd(f.memo?.noi ?? 0)} a year`, b: `${usd(dark)} a year`, tone: "bad", title: "The building stands empty while the work runs." },
        { k: "Finished", a: "—", b: monthLabel(game.month + RENO_MONTHS) },
      ]} note={`Condition is ${h.condition} today. Every lease ends at once, and the building comes back in the best condition its age allows.`} />
      {tooFull && <div className="pf-lever-text pf-bad">{Math.round(leased * 100)}% of the building is let. It must be 35% or less before the work can start.</div>}
      {h.program && <div className="pf-lever-text pf-bad">A part is being replaced until {monthLabel(h.program.untilM)}. That job has to finish first.</div>}
      {!tooFull && cost > purse && <div className="pf-lever-text pf-bad">It needs {usd(cost)}; you have {usd(purse)} in cash and on the line of credit.</div>}
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={tooFull || !!h.program || cost > purse} onClick={() => useStore.getState().renovate(bbl)}>Renovate · {usd(cost)}, {RENO_MONTHS} months</button>
      </Acts>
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
  return (
    <>
      {shared && <div className="pf-lever-text" title="What is left of the bill after tenants pay back what their leases say they must.">Tenants pay back {usd(bill - mine)} of the {usd(bill)} bill. You pay {usd(mine)} a year.</div>}
      {h.taxAbate && h.taxAbate.untilM > game.month && <div className="pf-lever-text">{Math.round(h.taxAbate.pct * 100)}% off the property tax until {monthLabel(h.taxAbate.untilM)}.</div>}
      {h.taxAppeal ? (
        <div className="pf-lever-text">An appeal is filed. The decision comes {monthLabel(h.taxAppeal.decideM)}.</div>
      ) : q ? (
        <>
          <Effect rows={[
            { k: "Assessed value", a: usd(q.assessed), b: usd(q.target) },
            { k: "Tax bill a year", a: usd(bill), b: after(bill, bill2 - bill), tone: "good" },
            ...(shared ? [{ k: "Your share", a: usd(mine), b: after(mine, mine2 - mine), tone: mine2 < mine ? "good" as const : undefined, title: "What is left of the bill after tenants pay back what their leases say they must." }] : []),
          ]} note={`If it wins. ${Math.round(q.odds * 100)}% chance, decided in ${q.months} months. The fee is not refunded.`} />
          {game.cash < q.fee && <div className="pf-lever-text pf-bad">The fee is {usd(q.fee)}; you have {usd(game.cash)} in cash.</div>}
          <Acts>
            <button type="button" className="btn btn-sm btn-buy" disabled={game.cash < q.fee} onClick={() => useStore.getState().appealTax(bbl)}>Appeal · {usd(q.fee)}</button>
          </Acts>
        </>
      ) : (
        <div className="pf-lever-text pf-dim">The city does not value it above what it is worth, so there is nothing to appeal.</div>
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
  if (mode === "sale") return <SaleBench f={f} game={game} parcels={parcels} lever={lever} setLever={setLever} />;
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
      rows.push(L("ask", "Asking rent", same ? pctWord(pcts[0]) : uses.map((u, i) => `${useName(u)} ${pctWord(pcts[i])}`).join(" · "), <AskLever {...p} />, {
        sub: uses.map((u) => {
          const g = gapOf(u);
          const others = u !== "multifamily" && atMarketAsk(h, u);
          return <span key={u}>{psf2(askOf(u))}/sf{uses.length > 1 ? ` ${useName(u).toLowerCase()}` : u === "multifamily" ? " as flats come free" : " for new leases"}
            {g !== null && g > 0.03 && others && <> · leases sign near {psf2(askOf(u) * (1 - currentPackage(game.econ, h, u)) / (1 + g))}</>}
            {g !== null && Math.abs(g) >= 0.03 && !(g > 0 && others) && <> · <b className={Math.abs(g) > ASK_GAP_BAD ? "pf-bad" : Math.abs(g) > ASK_GAP_WARN ? "pf-warn" : ""}>{askGapWord(g)}</b></>}</span>;
        }).reduce<ReactNode[]>((a, x, i) => (i ? [...a, " · ", x] : [x]), []),
        tone: worst && worst.gap > 0 && atMarketAsk(h, worst.use) ? undefined : worst && Math.abs(worst.gap) > ASK_GAP_BAD ? "bad" : worst && Math.abs(worst.gap) > ASK_GAP_WARN ? "warn" : undefined,
      }));
  };

  if (mode === "full") {
    if (!renovating) {
      askRow();
      rows.push(L("letters", "Letters", h.autoLease ? "Auto-lease" : "By hand", <LettersLever {...p} />));
      const ms = minSizeRead(f);
      if (ms) rows.push(L("minsize", "Smallest lease", (h.minLeaseSf ?? 0) > 0 ? `${sf(h.minLeaseSf!)} and up` : "Any size", <MinSizeLever {...p} />));
      if (commercial && vacantSf(rec, h) > 500) rows.push(L("broker", "Leasing broker", h.broker ? `Hired · ${EXCLUSIVE_FEE * 100}% at signing` : "None", <BrokerLever {...p} />));
      const spec = h.specSuites;
      if (spec || specLeg(f)) {
        rows.push(L("spec", "Pre-built suites", spec ? (month >= spec.readyM ? `${sf(spec.sf)} ready` : `${sf(spec.sf)} · ready ${monthLabel(spec.readyM)}`) : "None", <SpecLever {...p} />));
      }
    }
    const blocks = commercial ? f.vac.flatMap((v) => v.blocks) : [];
    if (blocks.length) {
      rows.push(L("floors", "Empty floors", `${blocks.length} block${blocks.length === 1 ? "" : "s"} · ${sf(Math.round(blocks.reduce((a, b) => a + b.sf, 0)))}`, <FloorsLever {...p} />));
    }
    if (!renovating) {
      const occ = physicalOcc(rec, h);
      rows.push(L("empty", "Empty the building", h.leasingHold ? "Leasing stopped" : `${Math.round(occ * 100)}% occupied`, <EmptyLever {...p} onLoan={onBench ? () => onBench("debt", "paydown") : undefined} />, { tone: h.leasingHold ? "bad" : undefined }));
    }
  } else if (mode === "rent") {
    if (!renovating) {
      askRow();
      const n = f.tenants.filter((x) => x.extend).length;
      if (f.tenants.length > 0) rows.push(L("renew", "Extend early", n ? `${n} would extend` : "None on offer",
        n ? <RenewLever {...p} /> : <div className="pf-lever-text pf-dim">A tenant will talk about it with between nine months and six years left on the lease.</div>));
    }
  } else if (mode === "earn") {
    if (!renovating) {
      const svc = OPS_SERVICE.find((o) => o.key === (h.service ?? 0))!;
      rows.push(L("service", "Service", svc.label, <ServiceLever {...p} />, { sub: `tenants rate it ${Math.round(100 * (h.svcIdx ?? SVC_START))} of 100` }));
    }
    const appeal = !h.taxAppeal ? taxAppealQuote(game, parcels, bbl) : null;
    const bill = grossTaxYr(rec, h, game.econ), mine = propertyTaxYr(rec, h, game.econ);
    const taxSub = [
      bill - mine > 1 ? `tenants pay back ${usd(bill - mine)}` : "",
      h.taxAppeal ? `appeal decided ${monthLabel(h.taxAppeal.decideM)}` : appeal ? `an appeal could cut the bill ${usd(appeal.annualSavings)} a year` : "",
    ].filter(Boolean).join(" · ");
    rows.push(L("tax", "Property tax", `${usd(bill)} a year`, <TaxLever {...p} />, { sub: taxSub || undefined }));
    const ex = commercial && h.tenants.length > 0 ? rentExposure(game, h) : null;
    if (ex && ex.byInd.length) {
      rows.push(L("payers", "Who pays the rent", `${Math.round(ex.byInd[0].v * 100)}% ${shortInd(ex.byInd[0].key as never).split(" (")[0]}`, <div className="pf-payers"><RentExposure holding={h} /></div>));
    }
  } else if (!renovating) {
    const plan = planSpec(h.plan);
    const planYr = capPlanBillMo(replacementCost(rec, game.econ), condWear(rec, month), plan.mult) * 12;
    rows.push(L("plan", "Upkeep", plan.label, <PlanLever {...p} />, {
      sub: `condition ${Math.round(condScore100(h.condIdx ?? 0.6))}/100${h.condition ? ` (${h.condition})` : ""}${planYr > 0 ? ` · ${usd(planYr)} a year` : ""}`,
      tone: h.condition === "obsolete" ? "bad" : h.condition === "worn" ? "warn" : undefined,
    }));
    const running = PROGRAMS.find((x) => x.id === h.program?.id);
    const dueN = PROGRAMS.filter((x) => programEffect(game, rec, h, x).state === "due").length;
    rows.push(L("works", "Replace a part", running ? `${running.label} under way` : dueN ? `${dueN} of ${PROGRAMS.length} due` : "None due", <WorksLever {...p} />, {
      sub: running ? `done ${monthLabel(h.program!.untilM)}` : "Roof, facade, mechanical systems, lobby",
    }));
    if (h.condition !== "good") rows.push(L("gut", "Full renovation", usd(renovationFunding(rec, game)?.total ?? renovationCost(rec, game.econ)), <GutLever {...p} />, { sub: `${RENO_MONTHS} months with no tenants` }));
  }

  const sc = mode === "building" && !!rec.bldgArea;
  return (
    <div className="pf-bench">
      {mode === "earn" && <IncomeStage f={f} game={game} onRenew={onBench ? () => onBench("rent", "renew") : undefined} />}
      {renovating && <div className="pf-lever-text pf-bench-note">Renovating to {monthLabel(h.renovatingUntilM!)}. Leasing and operations resume when the crews leave.</div>}
      {rows}
      {rows.length === 0 && !renovating && <div className="pf-dim pf-quiet">Nothing to set here.</div>}
      {sc && <ScoreBreakdown rec={rec} h={h} game={game} />}
    </div>
  );
}
