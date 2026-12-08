/**
 * THE BUILD STUDIO. What opens from the Zoning tile on a lot (and "Build" on the
 * file): the old Build desk, on the page, with the building as the control.
 *
 * The stage shows the lot in section. The dashed outline is what the zoning
 * lets this use stand: tall and slim, or wide and low (maxFloorsFor at every
 * footprint the use may cover). Inside it stands the scheme, floor by floor in
 * its uses' map colours. Drag its roof to go taller, its side to go wider; it
 * stays inside the outline. Under it, one line reads the scheme as drawn: its
 * profit, its yield on cost and your cheque, live while you drag. The studio
 * does not price the heights you have not drawn (owner, 2026-12-08: a
 * developer has one market study for the scheme it is drawing and finds the
 * best height itself). The height changes only on a drag (owner, 2026-12-07).
 *
 * The card beside the stage holds the rest of the scheme as levers (use,
 * quality, loan, look, tenants and partners, the pro forma) under the verdict,
 * and the one button that breaks ground.
 *
 * Every figure is the engine's own, read through deskScheme (scheme.ts), the
 * same reading the old desk, the map card and the footer use. Every write is
 * the store's own setDevDraft; the button is the store's develop.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent } from "react";
import { useStore } from "@/state/store";
import { monthLabel, START_YEAR, type DevDraft, type DevUse, type GameState } from "@/engine/types";
import type { ParcelTable } from "@/data/types";
import { CLASS_COLOR } from "@/data/types";
import { maxFloorsFor, maxCoverageFor, MIN_COVERAGE, dominantOf } from "@/engine/proforma";
import { takeoutHedgeCost, takeoutHedgeRequired, maxRetailShare, btsTermY, BTS_TERM_MIN_Y, BTS_TERM_MAX_Y, adaptiveReuseEligibility, planAdaptiveReuse, reuseZoneBar, devFundingNeed, groundbreakPurse } from "@/engine/dev";
import { BUILD_TIERS, buildTier, resolveRec } from "@/engine/value";
import { committedTotal } from "@/engine/investors";
import { projectionRange, type ProjectionRange } from "@/engine/projection";
import { heldByRaises } from "@/engine/raise";
import { LookPicker } from "@/ui/next/LookPicker";
import { AssembleHint } from "./Site";
import { FACADE_STYLES } from "@/map/real/RealCity";
import { deskScheme, coverFor, verdictTone, type DeskScheme } from "@/ui/next/scheme";
import { breakGround, ProForma, BuildSplit } from "@/ui/next/BuildDesk";
import { devUseLabel } from "@/ui/panels/shared";
import { usd, sf } from "@/ui/format";
import type { LeverKey } from "./read";
import { Effect, Lever, Acts, Choice, type P } from "./Bench";

const pct2 = (x: number) => `${x.toFixed(2)}%`;
const pct1 = (x: number) => `${x.toFixed(1)}%`;
const signed = (v: number) => `${v < 0 ? "−" : ""}${usd(Math.abs(v))}`;
type Draft = Partial<DevDraft>;

// ---------------------------------------------------------------- the scheme, shared by the stage and the card

export interface Studio {
  d: DeskScheme;
  /** pin the whole scheme with one thing changed (the draft is the desk) */
  set: (patch: Draft) => void;
  /** try a scheme without keeping it (a drag, a pointed-at bar) */
  tryOut: (patch: Draft | null) => void;
  trying: boolean;
  /** the drawn scheme across the market study's range (engine/projection.ts) */
  range: ProjectionRange | null;
}
export const StudioCtx = createContext<Studio | null>(null);
export const useStudioCtx = () => useContext(StudioCtx);

/** Can this lot take the studio: a lot you hold, not farmland, nothing building, not ground-leased out. */
export function studioFits(game: GameState, parcels: ParcelTable, bbl: string): boolean {
  const h = game.holdings[bbl];
  // the game's record, not the map's: a building you knocked down is land now (game.built)
  const rec = resolveRec(parcels, game, bbl);
  if (!h || !rec || game.developments[bbl]) return false;
  if (rec.class !== "land" || rec.ag || rec.zoneDist === "AG") return false;
  return !h.groundLeased && !game.groundLeases?.[bbl];
}

export function useStudio(game: GameState, parcels: ParcelTable, bbl: string, on: boolean): Studio | null {
  const draft = useStore((s) => s.game?.holdings[bbl]?.devDraft);
  const [live, setLive] = useState<Draft | null>(null);
  useEffect(() => { if (!on) setLive(null); }, [on]);
  const d = useMemo(() => {
    if (!on || !studioFits(game, parcels, bbl)) return null;
    // a try-out skips asking the town (townBuilderRead); the kept scheme asks it
    return deskScheme(game, parcels, bbl, live ? { ...(draft ?? {}), ...live } : draft ?? undefined, !live);
  }, [on, game, parcels, bbl, draft, live]);
  const range = useMemo(() => d?.plan ? projectionRange(game, parcels, bbl, d.plan, d.use, d.floors, d.cov, d.contract, d.ltc, d.custom, d.bank, d.spec) : null, [d, game, parcels, bbl]);
  if (!d) return null;
  const pin = (patch: Draft): Draft => ({ use: d.use, floors: d.floors, cov: d.cov, spec: d.spec, ltcWant: d.ltcWant, design: d.design, product: d.product?.key, ...patch });
  return {
    d,
    set: (patch) => { setLive(null); useStore.getState().setDevDraft(bbl, pin(patch)); },
    tryOut: (patch) => setLive(patch ? pin(patch) : null),
    trying: !!live,
    range,
  };
}

// ---------------------------------------------------------------- the stage: the lot in section

const W = 640, H = 380, G = 340;            // the drawing, and the ground line
const CX = 320, HALF = 150;                 // the lot: centre and half its width

/** Floor by floor, bottom up, the use of each storey (shops at grade, offices, then homes). */
function floorUses(d: DeskScheme): string[] {
  const f = d.floors;
  const mix = d.plan?.mix ?? (d.use === "mixed" ? { retail: 0.15, office: 0.45, multifamily: 0.4 } : { [d.use]: 1 });
  const r = Math.round((mix.retail ?? 0) * f), m = Math.round((mix.multifamily ?? 0) * f);
  const ind = (mix.industrial ?? 0) > 0.5;
  return Array.from({ length: f }, (_, i) => ind ? "industrial" : i < Math.max(r, (mix.retail ?? 0) > 0.001 ? 1 : 0) ? "retail" : i >= f - m ? "multifamily" : (mix.office ?? 0) > 0.001 ? "office" : "multifamily");
}

export function BuildStage(_: { game: GameState; parcels: ParcelTable; bbl: string }) {
  const st = useStudioCtx();
  const svg = useRef<SVGSVGElement | null>(null);
  const [drag, setDrag] = useState<"roof" | "side" | null>(null);
  if (!st) return null;
  const { d } = st;
  const { rec, use } = d;
  const cap = maxCoverageFor(use);
  // the envelope: the tallest this use stands at each footprint it may cover
  const env: { c: number; f: number }[] = [];
  for (let c = cap; c >= MIN_COVERAGE - 1e-9; c -= 0.01) env.push({ c: +c.toFixed(2), f: maxFloorsFor(rec, Math.max(MIN_COVERAGE, c), use) });
  // the outline is the union of every building the zoning allows, all centred on the lot:
  // at a given half-width, as tall as the tallest allowed scheme at least that wide
  for (let i = 1; i < env.length; i++) env[i].f = Math.max(env[i].f, env[i - 1].f);
  const topF = Math.max(d.top, d.floors, ...env.map((e) => e.f), 4);
  const per = (G - 30) / topF;              // pixels a storey
  const y = (f: number) => G - f * per;
  const xw = (c: number) => HALF * c;      // half-width at a coverage
  const xs = (c: number) => (c <= 0 ? 0 : xw(c));
  // the dashed outline: a stepped ziggurat, the left side then its mirror
  const left: [number, number][] = [[CX - xs(env[0].c), G]];
  let prev = env[0].f;
  left.push([CX - xs(env[0].c), y(prev)]);
  for (const e of env.slice(1)) { left.push([CX - xs(e.c), y(prev)]); left.push([CX - xs(e.c), y(e.f)]); prev = e.f; }
  const right = left.map(([x, yy]) => [2 * CX - x, yy] as [number, number]).reverse();
  const outline = [...left, ...right].map(([x, yy], i) => `${i ? "L" : "M"}${x.toFixed(1)},${yy.toFixed(1)}`).join(" ");

  const fl = floorUses(d);
  const cov = d.plan?.coverage ?? d.cov;
  const bw = xs(cov);
  const prod = !!d.product;

  // DRAGGING. The roof sets the storeys (narrowing the plate when the outline
  // demands it), the side sets the footprint (no wider than the outline allows
  // at this height). Live while dragging, kept on release.
  const pt = (e: RPointerEvent) => {
    const s = svg.current; if (!s) return { x: 0, y: 0 };
    const r = s.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const roofTo = (yy: number): Draft => {
    const f = Math.max(1, Math.min(d.top, Math.round((G - yy) / per)));
    return { floors: f, cov: maxFloorsFor(rec, cov, use) >= f ? cov : coverFor(rec, use, f) };
  };
  const sideTo = (xx: number): Draft => {
    const widest = coverFor(rec, use, d.floors);
    const c = Math.max(MIN_COVERAGE, Math.min(widest, cap, (xx - CX) / HALF));
    return { cov: +c.toFixed(2) };
  };
  const down = (k: "roof" | "side") => (e: RPointerEvent<SVGElement>) => { e.stopPropagation(); (e.currentTarget as Element).setPointerCapture?.(e.pointerId); setDrag(k); };
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const p = pt(e);
    st.tryOut(drag === "roof" ? roofTo(p.y) : sideTo(p.x));
  };
  const up = (e: RPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const p = pt(e);
    setDrag(null);
    st.set(drag === "roof" ? roofTo(p.y) : sideTo(p.x));
  };

  return (
    <div className="pf-studio">
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className={"pf-studio-svg" + (drag ? " dragging" : "")} role="img"
        aria-label={`Scheme: ${d.floors} floors on ${Math.round(cov * 100)}% of the lot`} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { setDrag(null); st.tryOut(null); }}>
        {/* the lot */}
        <rect x={CX - HALF - 10} y={G} width={2 * HALF + 20} height={10} className="pf-lot-dirt" />
        <line x1={6} x2={W - 6} y1={G} y2={G} className="pf-st-ground" />
        <text x={CX} y={G + 26} className="pf-st-cap" textAnchor="middle">{sf(rec.lotArea)} lot · {rec.zoneDist} · FAR {d.plan ? d.plan.farMax.toFixed(1) : "—"}</text>
        {/* the zoning outline */}
        {!prod && <path d={outline} className="pf-st-env" />}
        {!prod && <text x={CX} y={y(env[env.length - 1].f) - 6} textAnchor="middle" className="pf-st-note">zoning allows up to {env[env.length - 1].f} floors</text>}
        {/* the scheme, storey by storey */}
        {fl.map((u, i) => (
          <rect key={i} x={CX - bw} y={y(i + 1)} width={2 * bw} height={Math.max(0.6, per - (per > 5 ? 1 : 0))}
            fill={CLASS_COLOR[u as keyof typeof CLASS_COLOR] ?? "#999"} className="pf-st-floor" />
        ))}
        {/* height and size */}
        <text x={CX} y={y(d.floors) - 26} textAnchor="middle" className="pf-st-big">{d.floors} {d.floors === 1 ? "floor" : "floors"} · {sf(d.plan?.sf ?? 0)}</text>
        {!prod && (
          <>
            <g className={"pf-st-h" + (drag === "roof" ? " on" : "")} onPointerDown={down("roof")}>
              <rect x={CX - 34} y={y(d.floors) - 19} width={68} height={16} rx={8} />
              <text x={CX} y={y(d.floors) - 7.5} textAnchor="middle">⇕ taller</text>
              <rect x={CX - bw} y={y(d.floors) - 4} width={2 * bw} height={8} className="pf-st-hit" />
            </g>
            <g className={"pf-st-h" + (drag === "side" ? " on" : "")} onPointerDown={down("side")}>
              <rect x={CX + bw - 4} y={y(d.floors)} width={8} height={G - y(d.floors)} className="pf-st-hit" />
              <rect x={CX + bw + 4} y={Math.min(G - 22, (y(d.floors) + G) / 2 - 8)} width={58} height={16} rx={8} />
              <text x={CX + bw + 33} y={Math.min(G - 22, (y(d.floors) + G) / 2 - 8) + 11.5} textAnchor="middle">⇔ {Math.round(cov * 100)}%</text>
            </g>
          </>
        )}
        {prod && <text x={CX} y={G - 60} textAnchor="middle" className="pf-st-note">{d.product!.short}: one storey on its own site plan</text>}

      </svg>
      <div className="pf-studio-read">
        {prod ? <>A product on its own site plan. Pick a street building to shape it.</>
          : d.plan ? <>As drawn{st.trying ? " (trying)" : ""}: profit <b className={d.profit < 0 ? "pf-bad" : "pf-good"}>{signed(d.profit)}</b>{st.range ? <> (<b>{signed(st.range.lo.profit)}</b> to <b>{signed(st.range.hi.profit)}</b>)</> : null} · yield on cost <b>{pct2(d.plan.yieldOnCost)}</b> · your cheque <b>{usd(d.need.whole)}</b>{d.short > 0 ? <> · <b className="pf-bad">short {usd(d.short)}</b></> : null}. Drag the roof or the side to redraw it.</>
          : <>Drag the roof or the side to draw a scheme.</>}
      </div>
      <div className="pf-legend">
        {[...new Set(fl)].map((u) => <span key={u}><i style={{ background: CLASS_COLOR[u as keyof typeof CLASS_COLOR] }} />{devUseLabel(u as DevUse)}</span>)}
        {!prod && <span><i className="pf-lg-env" />zoning allows</span>}
      </div>
    </div>
  );
}

const compact = (v: number) => v >= 1e6 ? `$${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M` : `$${Math.round(v / 1000)}K`;

// ---------------------------------------------------------------- the card: the verdict and the levers

function Verdict({ d, range }: { d: DeskScheme; range: ProjectionRange | null }) {
  const p = d.plan;
  if (!p) return <div className="pf-bv pf-bv-bad"><div className="pf-bv-big">—</div><div className="pf-fx-note">{d.bar ?? "No scheme prices here"}</div></div>;
  const tone = verdictTone(p.hurdleRatio, d.street);
  const all = p.equity + p.pointsCost + d.siteDebt;
  // the meter: the yield against the yield a merchant needs, the need at three-quarters across
  const at = (y: number) => Math.max(0, Math.min(1, (y / Math.max(0.01, p.requiredYield)) * 0.75));
  const fill = at(p.yieldOnCost);
  const lo = range ? at(range.lo.yoc) : fill, hi = range ? at(range.hi.yoc) : fill;
  return (
    <div className={`pf-bv pf-bv-${tone}`}>
      <div className="pf-bv-top">
        <div><span>Profit</span><b className={d.profit < 0 ? "pf-bad" : ""}>{signed(d.profit)}</b>
          {range && <em className="pf-bv-range">{signed(range.lo.profit)} to {signed(range.hi.profit)}</em>}</div>
        <div><span>Equity</span><b>{usd(all)}</b></div>
        <div><span>Build</span><b>{p.months} mo</b></div>
      </div>
      <div className="pf-bv-meter" title={`Yield on cost ${pct2(p.yieldOnCost)} against the ${pct2(p.requiredYield)} a merchant builder needs`}>
        <i style={{ width: `${(fill * 100).toFixed(1)}%` }} />
        {range && <s style={{ left: `${(lo * 100).toFixed(1)}%`, width: `${(Math.max(0.004, hi - lo) * 100).toFixed(1)}%` }} />}
        <b style={{ left: "75%" }} />
      </div>
      <div className="pf-bv-scale"><span>yield on cost <b>{range ? `${pct2(range.lo.yoc)}–${pct2(range.hi.yoc)}` : pct2(p.yieldOnCost)}</b>{range ? <> · study {pct2(p.yieldOnCost)}</> : null}</span><span>needs {pct2(p.requiredYield)}</span></div>
      {range && <Study range={range} />}
      {d.verdictNote && <div className="pf-fx-note">{d.verdictNote}</div>}
      <Cheque d={d} />
    </div>
  );
}

/**
 * YOUR MARKET STUDY: the rent, the time to let and the exit cap the scheme is
 * priced on, each as the range comparable schemes in this town have missed by
 * (engine/projection.ts, measured by tools/projection-error.mjs).
 */
function Study({ range }: { range: ProjectionRange }) {
  const r = range.rent, l = range.leaseUp, c = range.cap;
  return (
    <div className="pf-study">
      <div className="pf-study-row"><span>Rent</span><b>${r.lo.toFixed(2)}–${r.hi.toFixed(2)}/sf</b><em>study ${r.mid.toFixed(2)}</em></div>
      <div className="pf-study-row"><span>Lease-up</span><b>{Math.round(l.lo)}–{Math.round(l.hi)} mo</b><em>study {Math.round(l.mid)}</em></div>
      <div className="pf-study-row"><span>Exit cap</span><b>{pct1(c.lo)}–{pct1(c.hi)}</b><em>study {pct2(c.mid)}</em></div>
      <div className="pf-fx-note">Your market study. Rents, take-up and the exit cap at delivery are estimates; the range is how far comparable schemes in this town have missed. The loan and your cheque are quoted terms.</div>
    </div>
  );
}

/** YOUR CHEQUE: what you can put in today against what this scheme needs (devFundingNeed + the land loan), on one bar. */
function Cheque({ d }: { d: DeskScheme }) {
  if (!d.plan) return null;
  const need = d.need.whole, have = d.have;
  const top = Math.max(need, have, 1) * 1.04;
  const w = (v: number) => `${((Math.max(0, v) / top) * 100).toFixed(1)}%`;
  const loan = d.plan.commitment;
  return (
    <div className="pf-cheque" title={`The whole cheque: equity ${usd(d.plan.equity)}, lender fee ${usd(d.plan.pointsCost)}, a 6% change-order margin ${usd(d.need.margin)}${d.hedge > 0 ? `, rate hedge ${usd(d.hedge)}` : ""}${d.siteDebt > 0 ? `, land loan repaid ${usd(d.siteDebt)}` : ""}. Day one: ${usd(d.need.dayOne)}.`}>
      <div className="pf-cheque-h">
        <span>Your cheque <b className="pf-mono">{usd(need)}</b></span>
        {d.purse.closed ? <span className="pf-bad">{d.purse.closed}</span>
          : d.short > 0 ? <span className="pf-bad">short {usd(d.short)}</span>
          : <span className="pf-good">{usd(have - need)} to spare</span>}
      </div>
      <div className="pf-cheque-bar">
        <i className="pf-cheque-have" style={{ width: w(have) }} />
        <b className={"pf-cheque-need" + (d.short > 0 ? " short" : "")} style={{ left: w(need) }} />
        <b className="pf-cheque-day" style={{ left: w(d.need.dayOne) }} />
      </div>
      <div className="pf-cheque-k"><span>you have {usd(have)}</span><span>{loan > 0 ? `the loan covers ${usd(loan)} of ${usd(d.plan.costTotal)}` : "no loan: all equity"}</span></div>
      <div className="pf-cheque-k"><span>{usd(d.plan.equity + d.plan.pointsCost + d.siteDebt)} to break ground{d.hedge > 0 ? ` + ${usd(d.hedge)} rate hedge` : ""} + {usd(d.need.margin)} held back for overruns</span></div>
    </div>
  );
}


function UseLever({ st }: { st: Studio }) {
  const { d } = st;
  const legal = [...new Set([...d.legal, d.use])];
  const split = d.draft.split ?? { retail: 15, office: 45, multifamily: 40 };
  const retailCap = Math.max(0, Math.floor(maxRetailShare(d.floors) * 100));
  const nonRetail = Math.max(1, split.office + split.multifamily);
  const officeShare = Math.round((split.office / nonRetail) * 100);
  const setUse = (u: DevUse) => {
    const fl = Math.max(1, d.floors);
    const { form: _f, formRetained: _r, formSkin: _s, ...look } = d.design;
    st.set({ use: u, product: undefined, floors: fl, cov: coverFor(d.rec, u, fl), design: look });
  };
  return (
    <>
      <div className="pf-amt-marks">
        {legal.map((u) => <button key={u} type="button" className={"pf-amt-mark" + (u === d.use ? " on" : "")} disabled={!d.legal.includes(u) && u !== d.use} onClick={() => setUse(u)}>{devUseLabel(u)}</button>)}
      </div>
      {d.bar && <div className="pf-lever-text pf-bad">{d.bar}</div>}
      {d.prods.length > 0 && (
        <div className="pf-amt-marks">
          <button type="button" className={"pf-amt-mark" + (!d.product ? " on" : "")} onClick={() => st.set({ product: undefined })}>Street building</button>
          {d.prods.map((p) => <button key={p.key} type="button" title={p.label} className={"pf-amt-mark" + (d.product?.key === p.key ? " on" : "")} onClick={() => st.set({ product: p.key })}>{p.short}</button>)}
        </div>
      )}
      {!d.product && (d.use === "office" || d.use === "multifamily") && (
        <div className="pf-choices">
          {(["auto", "on", "off"] as const).map((k) => (
            <Choice key={k} on={d.groundRetail === k} now={false} label={k === "auto" ? "Street decides the ground floor" : k === "on" ? "Shops on the ground floor" : "No shops"}
              blurb={k === "auto" ? "The street's footfall and the retail market decide" : k === "on" ? "Whatever the street says" : "A lobby and more floor for the main use"}
              onPick={() => st.set({ groundRetail: k })} />
          ))}
        </div>
      )}
      {!d.product && d.use === "mixed" && (
        <div className="pf-mixed">
          <label>Shops <b>{Math.min(split.retail, retailCap)}%</b> of floor area <span className="pf-dim">(most {retailCap}% at {d.floors} floors)</span>
            <input type="range" className="pf-range" min={0} max={Math.max(1, retailCap)} step={1} value={Math.min(split.retail, retailCap)}
              onChange={(e) => st.set({ split: { ...split, retail: +e.target.value } })} />
          </label>
          <label>Above: <b>{officeShare}% offices</b> · <b>{100 - officeShare}% homes</b>
            <input type="range" className="pf-range" min={0} max={100} step={5} value={officeShare}
              onChange={(e) => st.set({ split: { retail: split.retail, office: +e.target.value, multifamily: 100 - +e.target.value } })} />
          </label>
        </div>
      )}
    </>
  );
}

function QualityLever({ st }: { st: Studio }) {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const tier = buildTier(st.d.spec);
  const rows = st.d.tiers;
  const { d } = st;
  // the cheque at each quality, on this height, use and loan (deskScheme, the desk's own)
  const needs = useMemo(() => BUILD_TIERS.map((t) => {
    if (t.spec === d.spec) return { key: t.key, need: d.need.whole, short: d.short };
    const x = deskScheme(game, parcels, d.rec.bbl, { ...d.draft, use: d.use, floors: d.floors, cov: d.cov, spec: t.spec, ltcWant: d.ltcWant, bank: d.bank, contract: d.contract, product: d.product?.key }, false);
    return { key: t.key, need: x.need.whole, short: x.short };
  }), [game, parcels, d]);
  return (
    <div className="pf-choices">
      {BUILD_TIERS.map((t) => {
        const r = rows?.find((x) => x.key === t.key);
        const blurb = r && Number.isFinite(r.profit)
          ? `${t.blurb} · costs ${usd(r.cost)}, earns ${usd(r.noi)} a year (${r.yoc.toFixed(2)}% on cost)${tier.key === t.key ? `, ${r.profit < 0 ? "loses" : "makes"} ${usd(Math.abs(r.profit))}` : ""}`
          : t.blurb;
        const m = needs.find((x) => x.key === t.key);
        const money = m ? (m.short > 0 ? `short ${usd(m.short)}` : `cheque ${usd(m.need)}`) : undefined;
        return <Choice key={t.key} on={tier.key === t.key} now={false} label={t.label} blurb={blurb}
          right={<><span className={m && m.short > 0 ? "pf-bad" : ""}>{money}</span></>} onPick={() => st.set({ spec: t.spec })} />;
      })}
    </div>
  );
}

function LoanLever({ st }: { st: Studio }) {
  const { d } = st;
  const plan = d.plan;
  return (
    <>
      <div className="pf-choices pf-two">
        <Choice on={d.contract === "gmp"} now={false} label="Fixed price (GMP)" blurb="The builder carries overruns" onPick={() => st.set({ contract: "gmp" })} />
        <Choice on={d.contract === "costplus"} now={false} label="Cost-plus" blurb="Cheaper; overruns are yours" onPick={() => st.set({ contract: "costplus" })} />
      </div>
      {d.quotes.length > 0 && <LenderLadder st={st} />}
      {plan && plan.ltcMax > 0 && (
        <>
          <div className="pf-ask-top"><span>Construction loan</span><b>{Math.round(plan.ltcMax * d.ltcWant * 100)}% of cost · {usd(plan.commitment)}</b></div>
          <div className="pf-range-wrap"><input type="range" className="pf-range" min={0} max={1} step={0.05} value={d.ltcWant} aria-label="Construction loan" onChange={(e) => st.set({ ltcWant: +e.target.value })} /></div>
          <div className="pf-amt-marks">
            {(["float", "cap", "fixed"] as const).map((k) => {
              const off = !(plan.commitment > 0) || (k === "float" && takeoutHedgeRequired(plan));
              return <button key={k} type="button" className={"pf-amt-mark" + (d.takeout === k ? " on" : "")} disabled={off}
                title={k === "float" ? (takeoutHedgeRequired(plan) ? "The lender requires a cap or a lock at this loan size" : "Float at index + spread") : k === "cap" ? "The index capped 1.5 points over today's until the mini-perm matures" : "Lock the takeout rate today"}
                onClick={() => st.set({ takeout: k })}>{k === "float" ? "Float" : k === "cap" ? "Rate cap" : "Fixed lock"} {k !== "float" && plan.commitment > 0 ? usd(takeoutHedgeCost(plan, k)) : ""}</button>;
            })}
          </div>
          <div className="pf-fx-note">
            {plan.commitment > 0 ? `${plan.lender} · ${pct2(plan.ratePct)} · fee ${usd(plan.pointsCost)} · interest reserve ${usd(plan.interestReserve)}.` : `All equity. ${plan.lender} offers up to ${Math.round(plan.ltcMax * 100)}% of cost.`}
            {plan.ltcSizedBy && plan.ltcSizedBy.test !== "cost" ? ` The most it lends is set by ${plan.ltcSizedBy.test === "takeout" ? "the rent it expects the building to cover at delivery" : plan.ltcSizedBy.test === "value" ? "its appraisal of the finished building" : "the signed lease"}.` : ""}
          </div>
        </>
      )}
      {plan && !(plan.ltcMax > 0) && <div className="pf-lever-text pf-dim">{plan.lenderNote ?? "No construction desk lends on this job."}</div>}
    </>
  );
}

/**
 * EVERY CONSTRUCTION DESK ON THIS JOB, AT ITS FULL ADVANCE: the share of cost
 * it will lend (its own test, which can be the rent or its appraisal rather
 * than cost: planDevelopment's ltcSizedBy), the loan, its rate, and the cheque
 * it leaves you against what you have. Each row is the desk's own scheme
 * (deskScheme with that bank), so it is the number Break ground would ask.
 */
function LenderLadder({ st }: { st: Studio }) {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const { d } = st;
  const rows = useMemo(() => d.quotes.map((q) => {
    const open = q.open && q.ltcMax > 0.02;
    if (!open) return { q, open, ltc: 0, loan: 0, need: 0, short: 0, sized: undefined as string | undefined };
    const x = d.bank === q.lender && d.ltcWant >= 0.999 ? d : deskScheme(game, parcels, d.rec.bbl, { ...d.draft, use: d.use, floors: d.floors, cov: d.cov, spec: d.spec, ltcWant: 1, bank: q.lender, contract: d.contract, product: d.product?.key }, false);
    const p = x.plan;
    return { q, open: !!p && p.ltcMax > 0, ltc: p?.ltcMax ?? 0, loan: p?.commitment ?? 0, need: x.need.whole, short: x.short, sized: p?.ltcSizedBy?.test };
  }).sort((a, b) => (b.open ? 1 : 0) - (a.open ? 1 : 0) || b.ltc - a.ltc), [game, parcels, d]);
  const picked = d.plan?.lender ?? d.bank;
  const SIZED: Record<string, string> = { takeout: "held by the rent it expects", value: "held by its appraisal", lease: "held by the signed lease" };
  return (
    <div className="pf-lend">
      <div className="pf-lend-h"><span>Lender</span><span>lends, as a share of cost</span><span>your cheque</span></div>
      {rows.map((r) => (
        <button key={r.q.lender} type="button" className={"pf-lend-row" + (r.q.lender === picked ? " on" : "") + (r.open ? "" : " off")} disabled={!r.open}
          title={r.open ? `${r.q.lender}: up to ${Math.round(r.ltc * 100)}% of cost (${usd(r.loan)}) at ${pct2(r.q.ratePct)} and ${(r.q.points * 100).toFixed(1)} points${r.sized && r.sized !== "cost" ? `, ${SIZED[r.sized] ?? ""}` : ""}. Your cheque at its full loan: ${usd(r.need)}.` : (r.q.why ?? "Will not lend on this job.")}
          onClick={() => { if (r.open) st.set({ bank: r.q.lender }); }}>
          <span className="pf-lend-name">{r.q.lender}<em>{r.open ? `${pct2(r.q.ratePct)} · ${(r.q.points * 100).toFixed(1)} pts` : (r.q.why ?? "will not lend")}</em></span>
          <span className="pf-lend-bar">{r.open && <><i style={{ width: `${Math.round(r.ltc * 100)}%` }} /><b>{Math.round(r.ltc * 100)}%{r.sized && r.sized !== "cost" ? "*" : ""}</b></>}</span>
          <span className={"pf-lend-need" + (r.open && r.short > 0 ? " pf-bad" : "")}>{r.open ? (r.short > 0 ? `short ${compact(r.short)}` : compact(r.need)) : "—"}</span>
        </button>
      ))}
      {rows.some((r) => r.sized && r.sized !== "cost") && <div className="pf-fx-note">* held below its cost limit by the rent it expects, its appraisal or the signed lease.</div>}
    </div>
  );
}

function LookLever({ st, bbl, month }: { st: Studio; bbl: string; month: number }) {
  const { d } = st;
  const pv = previewOf(d, bbl, month);
  const cls = pv?.cls ?? (d.use === "mixed" ? "office" : d.use);
  return (
    <>
      <LookPicker bbl={bbl} design={d.design} floors={d.floors} cov={pv?.cov ?? d.cov} cls={cls} shops={pv?.shops ?? d.use === "retail"}
        year={pv?.year ?? START_YEAR + Math.floor(month / 12)} product={!!d.product} onDesign={(design) => st.set({ design })} withForm />
      <div className="pf-fx-note">Only the form changes the price (it changes the floor area). The rest is looks: switch the stage to 3D model to see it.</div>
    </>
  );
}

function PartnersLever({ st, bbl, game }: { st: Studio; bbl: string; game: GameState }) {
  const { d } = st;
  const held = game.holdings[bbl];
  const offer = held?.btsOffer;
  const [termY, setTermY] = useState(() => btsTermY(offer?.termY));
  const raise = game.raises?.[bbl];
  const [use, floors, cov] = d.commitArgs;
  const s = useStore.getState();
  return (
    <>
      {d.use === "mixed" || d.product ? <div className="pf-lever-text pf-dim">A pre-lease to one tenant: street buildings of one use only.</div>
        : d.prospect ? (
          <>
            <div className="pf-lever-text">Built for <b>{d.prospect.name}</b>.</div>
            <Acts><button type="button" className="btn btn-sm" onClick={() => s.clearBts(bbl)}>Back to building on spec</button></Acts>
          </>
        ) : (
          <>
            <div className="pf-ask-top"><span>Offer it to one tenant, built for them</span><b>{termY}-year lease</b></div>
            <div className="pf-range-wrap"><input type="range" className="pf-range" min={BTS_TERM_MIN_Y} max={BTS_TERM_MAX_Y} step={1} value={termY} aria-label="Lease term" onChange={(e) => setTermY(+e.target.value)} /></div>
            <Acts>
              <button type="button" className="btn btn-sm" onClick={() => s.proposeBts(bbl, use, floors, cov, termY)}>{offer ? "Update the listing" : "List it for a tenant"}</button>
              {offer && <button type="button" className="btn btn-sm" onClick={() => s.clearBts(bbl)}>Pull it</button>}
            </Acts>
          </>
        )}
      <div className="pf-lever-text pf-dim">
        {raise ? <>Raising {usd(committedTotal(raise))} of {usd(raise.target)}.</>
          : d.purse.fund ? `Paid by the fund: it owns this site (${usd(d.purse.total)} in cash and commitments).`
          : "Paid by you. Raise a fund (Capital, Investors) to build with outside money."}
      </div>
      {raise && (
        <Acts>
          <button type="button" className="btn btn-sm" disabled={committedTotal(raise) < raise.target / 2} title="Needs half raised" onClick={() => s.closeRaiseNow(bbl)}>Close the raise now</button>
          <button type="button" className="btn btn-sm" onClick={() => s.cancelRaise(bbl)}>Cancel it</button>
        </Acts>
      )}
    </>
  );
}

export function BuildBench({ f, game, parcels, lever, setLever, onDesk, onSite }: P & { lever: LeverKey | null; setLever: (k: LeverKey | null) => void; onDesk: () => void; onSite?: () => void }) {
  const st = useStudioCtx();
  const { bbl, rec } = f;
  const dev = game.developments[bbl];
  const toggle = (k: LeverKey) => setLever(lever === k ? null : k);
  if (dev) {
    const pre = dev.signed?.reduce((a, x) => a + x.sf, 0) ?? 0;
    return (
      <div className="pf-bench">
        <Effect rows={[
          { k: "Building", a: "", b: `${sf(dev.sf)} ${dev.use} · ${dev.floors} floors` },
          { k: "Budget", a: "", b: usd(dev.costTotal) },
          { k: "Construction loan", a: "", b: `${usd(dev.loanBalance)} at ${dev.ratePct.toFixed(2)}%` },
          { k: "Delivers", a: "", b: monthLabel(dev.deliverM) },
          { k: "Pre-let", a: "", b: pre > 0 ? `${sf(pre)} spoken for` : "none yet" },
        ]} note={`${Math.round(Math.max(0, Math.min(1, (game.month - dev.startM) / Math.max(1, dev.deliverM - dev.startM))) * 100)}% of the way through the build.`} />
        <Acts><button type="button" className="btn btn-sm" onClick={onDesk}>The job in full</button></Acts>
      </div>
    );
  }
  if (f.built) return <div className="pf-bench"><ConvertLever f={f} game={game} parcels={parcels} /></div>;
  if (!st) {
    return (
      <div className="pf-bench">
        <div className="pf-lever-text">{rec.ag || rec.zoneDist === "AG" ? "Farmland has no building envelope: rezone and plat it on the land desk." : "This lot cannot take a building today."}</div>
        <Acts><button type="button" className="btn btn-sm" onClick={onDesk}>Open the land desk</button></Acts>
      </div>
    );
  }
  const { d } = st;
  const plan = d.plan;
  const tier = buildTier(d.spec);
  const L = (k: LeverKey, label: string, v: ReactNode, body: ReactNode) => <Lever key={k} label={label} value={v} open={lever === k} onToggle={() => toggle(k)}>{body}</Lever>;
  return (
    <div className="pf-bench pf-build">
      <Verdict d={d} range={st.range} />
      {onSite && <AssembleHint bbl={bbl} game={game} parcels={parcels} onOpen={onSite} />}
      {L("use", "Use", d.product ? d.product.short : devUseLabel(d.use), <UseLever st={st} />)}
      {L("tier", "Quality", tier.label, <QualityLever st={st} />)}
      {L("loan", "Contract and loan", plan ? (plan.commitment > 0 ? `${Math.round(plan.ltc * 100)}% loan` : "all equity") : "—", <LoanLever st={st} />)}
      {L("look", "Look", FACADE_STYLES.find((x) => x.key === d.design.facade?.split("#")[0])?.name ?? "fits the street", <LookLever st={st} bbl={f.bbl} month={game.month} />)}
      {L("partners", "Tenant and partners", d.prospect ? d.prospect.name : game.raises?.[bbl] ? "raising" : game.holdings[bbl]?.btsOffer ? "listed" : "on spec", <PartnersLever st={st} bbl={bbl} game={game} />)}
      {plan && L("proforma", "Pro forma", `${usd(plan.stabNoi)} NOI`, <div className="pf-proforma"><ProForma plan={plan} range={st.range} /></div>)}
      {plan && <BuildSplit bbl={bbl} equity={plan.equity} />}
      <Acts>
        <button type="button" className="btn btn-buy pf-ground" disabled={!!d.why || st.trying} title={d.why ?? undefined} onClick={() => breakGround(d, bbl)}>
          {d.why ?? `Break ground · ${usd(plan ? plan.equity + plan.pointsCost + d.siteDebt : 0)}`}
        </button>
      </Acts>
    </div>
  );
}

// ---------------------------------------------------------------- a standing building: convert it

function ConvertLever({ f, game, parcels }: P) {
  const { bbl, rec } = f;
  const saved = game.holdings[bbl]?.devDraft?.reuseTarget;
  const [target, setTarget] = useState<"multifamily" | "mixed">(saved ?? "multifamily");
  const el = adaptiveReuseEligibility(game, parcels, bbl);
  const mixed = target === "mixed" ? { multifamily: 0.70, office: 0.20, retail: 0.10 } : undefined;
  const bar = el.ok ? reuseZoneBar(game, parcels, bbl, target, mixed) : null;
  const plan = el.ok && !bar ? planAdaptiveReuse(game, parcels, bbl, target, mixed) : null;
  const equity = (plan?.equity ?? 0) + (plan?.pointsCost ?? 0);
  const purse = groundbreakPurse(game, parcels, bbl);
  const have = purse.closed ? 0 : Math.max(0, purse.total - (purse.fund ? 0 : heldByRaises(game, bbl)));
  const short = plan ? Math.max(0, devFundingNeed(plan).whole - have) : 0;
  const pick = (t: "multifamily" | "mixed") => { setTarget(t); useStore.getState().setDevDraft(bbl, { reuseTarget: t }); };
  return (
    <>
      <div className="pf-h pf-bench-sub">Convert it</div>
      <div className="pf-choices pf-two">
        <Choice on={target === "multifamily"} now={false} label="Apartments" blurb="Keep the shell, rebuild the inside as homes" onPick={() => pick("multifamily")} />
        <Choice on={target === "mixed"} now={false} label="Mixed" blurb="70% homes, 20% offices, 10% shops" onPick={() => pick("mixed")} />
      </div>
      {!el.ok ? <div className="pf-lever-text pf-bad">{el.why}</div>
        : bar ? <div className="pf-lever-text pf-bad">{bar} A conversion is a change of use, and the district has to host it.</div>
        : plan ? (
          <>
            <Effect rows={[
              { k: "Building", a: `${sf(rec.bldgArea)} today`, b: `${sf(plan.sf)} ${target === "mixed" ? "mixed" : "apartments"}` },
              { k: "Conversion budget", a: "", b: usd(plan.costTotal) },
              { k: "Income given up, in the basis", a: "", b: usd(plan.landBasis) },
              { k: "Yield on cost", a: `needs ${pct2(plan.requiredYield)}`, b: pct2(plan.yieldOnCost), tone: plan.hurdleRatio < 1 ? "bad" : "good" },
              { k: "Takes", a: "", b: `${plan.months} months` },
            ]} note="The building leaves its market when work starts; the homes arrive at delivery." />
            {short > 0 && <div className="pf-lever-text pf-bad">Short {usd(short)} (equity, points and a 6% overrun cushion).</div>}
            <Acts><button type="button" className="btn btn-sm btn-buy" disabled={short > 0} onClick={() => useStore.getState().convertUse(bbl, target, mixed)}>Convert · {usd(equity)}</button></Acts>
          </>
        ) : <div className="pf-lever-text pf-dim">This shell cannot carry that programme.</div>}
      <div className="pf-fx-note">To build new here, empty the building and take it down first (Building → Empty the building).</div>
    </>
  );
}

/** The year the scheme completes, for the 3D model on the stage. */
export function previewOf(d: DeskScheme, bbl: string, month: number) {
  const plan = d.plan;
  if (!plan || d.floors < 1) return null;
  const cls = dominantOf(plan.mix);
  return { bbl, use: d.use, floors: d.floors, cov: plan.coverage ?? d.cov, design: d.design, cls, shops: (plan.mix.retail ?? 0) > 0.001, year: START_YEAR + Math.floor((month + plan.months) / 12) };
}
