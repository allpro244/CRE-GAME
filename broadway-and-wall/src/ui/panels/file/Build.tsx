/**
 * THE BUILD STUDIO. What opens from the Zoning tile on a lot (and "Build" on the
 * file): the old Build desk, on the page, with the building as the control.
 *
 * The stage shows the lot in section. The dashed outline is what the zoning
 * lets this use stand: tall and slim, or wide and low (maxFloorsFor at every
 * footprint the use may cover). Inside it stands the scheme, floor by floor in
 * its uses' map colours. Drag its roof to go taller, its side to go wider; it
 * stays inside the outline. Beside it, on the same floor scale, is the profit
 * at every height: read across from a floor to what stopping there makes.
 * Point at a bar to try that height; click it to keep it.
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
import { BUILD_TIERS, buildTier } from "@/engine/value";
import { committedTotal } from "@/engine/investors";
import { heldByRaises } from "@/engine/raise";
import { deskScheme, bestStarts, coverFor, productName, verdictTone, type DeskScheme } from "@/ui/next/scheme";
import { breakGround, ProForma, BuildSplit } from "@/ui/next/BuildDesk";
import { devUseLabel } from "@/ui/panels/shared";
import { usd, sf } from "@/ui/format";
import type { LeverKey } from "./read";
import { Effect, Lever, Acts, Choice, type P } from "./Bench";

const pct2 = (x: number) => `${x.toFixed(2)}%`;
type Draft = Partial<DevDraft>;

// ---------------------------------------------------------------- the scheme, shared by the stage and the card

export interface Studio {
  d: DeskScheme;
  /** pin the whole scheme with one thing changed (the draft is the desk) */
  set: (patch: Draft) => void;
  /** try a scheme without keeping it (a drag, a pointed-at bar) */
  tryOut: (patch: Draft | null) => void;
  trying: boolean;
}
export const StudioCtx = createContext<Studio | null>(null);
export const useStudioCtx = () => useContext(StudioCtx);

/** Can this lot take the studio: a lot you hold, not farmland, nothing building, not ground-leased out. */
export function studioFits(game: GameState, parcels: ParcelTable, bbl: string): boolean {
  const h = game.holdings[bbl];
  const rec = parcels[bbl];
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
  if (!d) return null;
  const pin = (patch: Draft): Draft => ({ use: d.use, floors: d.floors, cov: d.cov, spec: d.spec, ltcWant: d.ltcWant, design: d.design, product: d.product?.key, ...patch });
  return {
    d,
    set: (patch) => { setLive(null); useStore.getState().setDevDraft(bbl, pin(patch)); },
    tryOut: (patch) => setLive(patch ? pin(patch) : null),
    trying: !!live,
  };
}

// ---------------------------------------------------------------- profit at every height

type SweepRow = { floors: number; profit: number; hurdle: number; need: number; short: number };
const SWEEP = new Map<string, SweepRow[]>();

/** The scheme at a spread of heights, each at the widest footprint that height allows. Once per scheme per month, after paint. */
function useSweep(game: GameState, parcels: ParcelTable, bbl: string, d: DeskScheme) {
  const base: Draft = { use: d.use, spec: d.spec, ltcWant: d.ltcWant, design: d.design, product: undefined, split: d.draft.split, groundRetail: d.groundRetail, contract: d.contract, bank: d.bank };
  const key = JSON.stringify([game.seed, game.month, bbl, game.holdings[bbl]?.costBasis, d.top, base, Math.round(d.have)]);
  const [rows, setRows] = useState(() => SWEEP.get(key) ?? null);
  useEffect(() => {
    if (d.product) { setRows(null); return; }
    const hit = SWEEP.get(key);
    if (hit) { setRows(hit); return; }
    setRows(null);
    const id = window.setTimeout(() => {
      const top = d.top;
      const n = Math.min(top, 32);
      const fl = [...new Set(Array.from({ length: n }, (_, i) => Math.max(1, Math.round(((i + 1) / n) * top))))];
      const out = fl.map((f) => {
        const x = deskScheme(game, parcels, bbl, { ...base, floors: f, cov: coverFor(d.rec, d.use, f) }, false);
        return { floors: f, profit: x.plan ? x.profit : NaN, hurdle: x.plan ? x.plan.hurdleRatio : NaN, need: x.need.whole, short: x.short };
      });
      if (SWEEP.size > 30) SWEEP.clear();
      SWEEP.set(key, out);
      setRows(out);
    }, 30);
    return () => window.clearTimeout(id);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return rows;
}

// ---------------------------------------------------------------- the stage: the lot in section

const W = 640, H = 380, G = 340;            // the drawing, and the ground line
const CX = 175, HALF = 150;                 // the lot: centre and half its width
const PX0 = 380, PX1 = 620;                 // the profit chart's x range

/** Floor by floor, bottom up, the use of each storey (shops at grade, offices, then homes). */
function floorUses(d: DeskScheme): string[] {
  const f = d.floors;
  const mix = d.plan?.mix ?? (d.use === "mixed" ? { retail: 0.15, office: 0.45, multifamily: 0.4 } : { [d.use]: 1 });
  const r = Math.round((mix.retail ?? 0) * f), m = Math.round((mix.multifamily ?? 0) * f);
  const ind = (mix.industrial ?? 0) > 0.5;
  return Array.from({ length: f }, (_, i) => ind ? "industrial" : i < Math.max(r, (mix.retail ?? 0) > 0.001 ? 1 : 0) ? "retail" : i >= f - m ? "multifamily" : (mix.office ?? 0) > 0.001 ? "office" : "multifamily");
}

export function BuildStage({ game, parcels, bbl }: { game: GameState; parcels: ParcelTable; bbl: string }) {
  const st = useStudioCtx();
  const svg = useRef<SVGSVGElement | null>(null);
  const [drag, setDrag] = useState<"roof" | "side" | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const sweep = useSweep(game, parcels, bbl, st!.d);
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

  // the profit chart, on the building's floor scale
  const ok = (sweep ?? []).filter((r) => Number.isFinite(r.profit));
  const maxAbs = Math.max(1, ...ok.map((r) => Math.abs(r.profit)));
  const zero = ok.some((r) => r.profit < 0) ? PX0 + (PX1 - PX0) * (Math.max(0, -Math.min(...ok.map((r) => r.profit))) / (maxAbs * (ok.some((r) => r.profit > 0) ? 2 : 1))) : PX0;
  const span = (ok.some((r) => r.profit > 0) && ok.some((r) => r.profit < 0)) ? (PX1 - PX0) / 2 : PX1 - PX0;
  const px = (v: number) => zero + (v / maxAbs) * span;
  const best = ok.reduce<{ floors: number; profit: number } | null>((a, r) => (!a || r.profit > a.profit ? r : a), null);
  const hv = hover !== null ? ok.find((r) => r.floors === hover) : null;
  const barH = Math.max(2, Math.min(per * 0.8, per * (d.top / Math.max(1, ok.length)) * 0.8));
  // HOW HIGH YOUR MONEY REACHES: the tallest priced height whose whole cheque you can write today
  const reach = ok.filter((r) => r.short <= 0).reduce((a, r) => Math.max(a, r.floors), 0);
  const anyShort = ok.some((r) => r.short > 0);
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

        {/* profit at every height, on the same floors */}
        {!prod && (
          <g className="pf-st-chart">
            <text x={(PX0 + PX1) / 2} y={16} textAnchor="middle" className="pf-st-cap">Profit at each height</text>
            <line x1={zero} x2={zero} y1={24} y2={G} className="pf-st-zero" />
            {!sweep && <text x={(PX0 + PX1) / 2} y={G / 2} textAnchor="middle" className="pf-st-note">pricing every height…</text>}
            {ok.map((r) => {
              const on = r.floors === d.floors, x0 = Math.min(zero, px(r.profit)), w = Math.max(1, Math.abs(px(r.profit) - zero));
              return (
                <g key={r.floors} className={"pf-st-bar" + (on ? " on" : "") + (hover === r.floors ? " hot" : "")}
                  onPointerEnter={() => { if (drag) return; setHover(r.floors); st.tryOut({ floors: r.floors, cov: coverFor(rec, use, r.floors) }); }}
                  onPointerLeave={() => { if (drag) return; setHover(null); st.tryOut(null); }}
                  onClick={() => { setHover(null); st.set({ floors: r.floors, cov: coverFor(rec, use, r.floors) }); }}>
                  <rect x={PX0 - 4} y={y(r.floors) - per / 2 - 1} width={PX1 - PX0 + 8} height={Math.max(per, 6)} className="pf-st-hit" />
                  <rect x={x0} y={y(r.floors) - barH / 2} width={w} height={barH} rx={Math.min(2, barH / 2)} className={(r.profit >= 0 ? "pf-st-pos" : "pf-st-neg") + (r.short > 0 ? " pf-st-short" : "")} />
                </g>
              );
            })}
            {best && best.profit > 0 && <text x={px(best.profit) + 4} y={y(best.floors) + 4} className="pf-st-note">most at {best.floors}</text>}
            {ok.length > 0 && <text x={zero} y={G + 14} textAnchor="middle" className="pf-st-note">$0</text>}
            {ok.some((r) => r.profit > 0) && <text x={PX1} y={G + 14} textAnchor="end" className="pf-st-note">{usd(maxAbs)}</text>}
            {ok.some((r) => r.profit < 0) && <text x={PX0} y={G + 14} textAnchor="start" className="pf-st-note">−{usd(maxAbs)}</text>}
            {/* the money line: above it, you cannot write the cheque today */}
            {anyShort && reach > 0 && (
              <g className="pf-st-reach">
                <line x1={CX - HALF - 6} x2={PX1} y1={y(reach) - per / 2} y2={y(reach) - per / 2} />
                <text x={PX0} y={y(reach) - per / 2 - 4} textAnchor="start">your money reaches {reach} {reach === 1 ? "floor" : "floors"}</text>
              </g>
            )}
            {anyShort && reach === 0 && ok.length > 0 && <text x={(PX0 + PX1) / 2} y={36} textAnchor="middle" className="pf-st-note pf-st-reach-t">no height here is within your money today</text>}
            {/* the guide line from the roof across to its bar */}
            <line x1={CX + bw} x2={PX1} y1={y(d.floors)} y2={y(d.floors)} className="pf-st-guide" />
          </g>
        )}
      </svg>
      <div className="pf-studio-read">
        {hv ? <>At <b>{hv.floors} floors</b>: profit <b className={hv.profit < 0 ? "pf-bad" : "pf-good"}>{hv.profit < 0 ? "−" : ""}{usd(Math.abs(hv.profit))}</b> · {hv.hurdle.toFixed(2)}× the hurdle · your cheque <b>{usd(hv.need)}</b>{hv.short > 0 ? <> · <b className="pf-bad">short {usd(hv.short)}</b></> : " · you can pay it"} · click to keep</>
          : prod ? <>A product on its own site plan. Pick a street building to shape it.</>
          : <>Drag the roof or the side. Point at a bar to try that height.{st.trying ? " (trying)" : ""}</>}
      </div>
      <div className="pf-legend">
        {[...new Set(fl)].map((u) => <span key={u}><i style={{ background: CLASS_COLOR[u as keyof typeof CLASS_COLOR] }} />{devUseLabel(u as DevUse)}</span>)}
        {!prod && <span><i className="pf-lg-env" />zoning allows</span>}
        {!prod && anyShort && <span><i className="pf-lg-short" />profit you cannot fund today</span>}
      </div>
      {!prod && <AffordGrid game={game} parcels={parcels} bbl={bbl} st={st} reach={sweep && anyShort ? reach : 0} />}
    </div>
  );
}

// ---------------------------------------------------------------- what your money builds: height against quality

type Cell = { floors: number; spec: number; need: number; short: number; profit: number; priced: boolean };
const GRID = new Map<string, Cell[]>();

/**
 * THE SAME SCHEME AT A SPREAD OF HEIGHTS AND AT EACH OF THE FOUR QUALITIES,
 * each read through deskScheme (the desk's own cheque: equity, points, the
 * hedge, the change-order margin and any land loan repaid) against the money
 * you can put in today (groundbreakPurseForDesk). On your current use, lender
 * and loan size. Priced once per scheme per month, after paint.
 */
function useAfford(game: GameState, parcels: ParcelTable, bbl: string, d: DeskScheme, reach: number) {
  const base: Draft = { use: d.use, ltcWant: d.ltcWant, design: d.design, product: undefined, split: d.draft.split, groundRetail: d.groundRetail, contract: d.contract, bank: d.bank, takeout: d.takeout };
  const top = d.top;
  const n = Math.min(top, 8);
  const heights = [...new Set([...Array.from({ length: n }, (_, i) => Math.max(1, Math.round(((i + 1) / n) * top))), d.floors, ...(reach > 0 ? [reach] : [])])].sort((a, b) => a - b);
  const key = JSON.stringify([game.seed, game.month, bbl, game.holdings[bbl]?.costBasis, heights, base, Math.round(d.have)]);
  const [cells, setCells] = useState(() => GRID.get(key) ?? null);
  useEffect(() => {
    if (d.product) { setCells(null); return; }
    const hit = GRID.get(key);
    if (hit) { setCells(hit); return; }
    setCells(null);
    const id = window.setTimeout(() => {
      const out: Cell[] = [];
      for (const t of BUILD_TIERS) for (const f of heights) {
        const x = deskScheme(game, parcels, bbl, { ...base, floors: f, cov: coverFor(d.rec, d.use, f), spec: t.spec }, false);
        out.push({ floors: f, spec: t.spec, need: x.need.whole, short: x.short, profit: x.profit, priced: !!x.plan });
      }
      if (GRID.size > 30) GRID.clear();
      GRID.set(key, out);
      setCells(out);
    }, 60);
    return () => window.clearTimeout(id);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { cells, heights };
}

const compact = (v: number) => v >= 1e6 ? `$${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M` : `$${Math.round(v / 1000)}K`;

function AffordGrid({ game, parcels, bbl, st, reach }: { game: GameState; parcels: ParcelTable; bbl: string; st: Studio; reach: number }) {
  const { d } = st;
  const { cells, heights } = useAfford(game, parcels, bbl, d, reach);
  const tier = buildTier(d.spec);
  return (
    <div className="pf-afford">
      <div className="pf-afford-h">
        <span className="pf-stage-t">What your money builds</span>
        <span className="pf-dim">you can put in <b className="pf-mono">{usd(d.have)}</b>{d.purse.fund ? " (the fund's)" : ""} · with {d.plan && d.plan.commitment > 0 ? `${d.plan.lender}'s loan at ${Math.round(d.plan.ltc * 100)}% of cost` : "no loan"}</span>
      </div>
      {!cells ? <div className="pf-dim pf-afford-wait">pricing every height at every quality…</div> : (
        <div className="pf-afford-grid" style={{ gridTemplateColumns: `76px repeat(${heights.length}, minmax(0, 1fr))` }} role="grid" aria-label="Height against quality: the cheque each needs">
          <span />
          {heights.map((f) => <span key={f} className={"pf-afford-col" + (f === d.floors ? " on" : "")}>{f} fl</span>)}
          {[...BUILD_TIERS].reverse().map((t) => (
            <div key={t.key} className="pf-afford-row" role="row">
              <span className={"pf-afford-tier" + (t.key === tier.key ? " on" : "")}>{t.label}</span>
              {heights.map((f) => {
                const c = cells.find((x) => x.floors === f && x.spec === t.spec);
                if (!c || !c.priced) return <span key={f} className="pf-afford-cell none">—</span>;
                const cls = c.short > 0 ? "short" : c.profit > 0 ? "ok" : "loss";
                const on = f === d.floors && t.key === tier.key;
                return (
                  <button key={f} type="button" className={`pf-afford-cell ${cls}` + (on ? " on" : "")}
                    title={`${t.label}, ${f} floors · your cheque ${usd(c.need)}${c.short > 0 ? ` · short ${usd(c.short)}` : " · you can pay it"} · ${c.profit < 0 ? "loses" : "makes"} ${usd(Math.abs(c.profit))}`}
                    onClick={() => st.set({ floors: f, cov: coverFor(d.rec, d.use, f), spec: t.spec })}>
                    {c.short > 0 ? <>−{compact(c.short)}</> : compact(c.need)}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
      <div className="pf-legend">
        <span><i className="pf-lg-aok" />you can pay, it makes money (the cheque)</span>
        <span><i className="pf-lg-aloss" />you can pay, it loses money</span>
        <span><i className="pf-lg-ashort" />you are short (by this much)</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the card: the verdict and the levers

function Verdict({ d }: { d: DeskScheme }) {
  const p = d.plan;
  if (!p) return <div className="pf-bv pf-bv-bad"><div className="pf-bv-big">—</div><div className="pf-fx-note">{d.bar ?? "No scheme prices here"}</div></div>;
  const tone = verdictTone(p.hurdleRatio, d.street);
  const all = p.equity + p.pointsCost + d.siteDebt;
  // the meter: the yield against the yield a merchant needs, the need at three-quarters across
  const fill = Math.max(0, Math.min(1, (p.yieldOnCost / Math.max(0.01, p.requiredYield)) * 0.75));
  return (
    <div className={`pf-bv pf-bv-${tone}`}>
      <div className="pf-bv-top">
        <div><span>Profit</span><b className={d.profit < 0 ? "pf-bad" : ""}>{d.profit < 0 ? "−" : ""}{usd(Math.abs(d.profit))}</b></div>
        <div><span>Equity</span><b>{usd(all)}</b></div>
        <div><span>Build</span><b>{p.months} mo</b></div>
      </div>
      <div className="pf-bv-meter" title={`Yield on cost ${pct2(p.yieldOnCost)} against the ${pct2(p.requiredYield)} a merchant builder needs`}>
        <i style={{ width: `${(fill * 100).toFixed(1)}%` }} /><b style={{ left: "75%" }} />
      </div>
      <div className="pf-bv-scale"><span>yield on cost <b>{pct2(p.yieldOnCost)}</b></span><span>needs {pct2(p.requiredYield)}</span></div>
      {d.verdictNote && <div className="pf-fx-note">{d.verdictNote}</div>}
      <Cheque d={d} />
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

const LOOKS: { id: string; label: string; facade?: string }[] = [
  { id: "street", label: "Fits the street" }, { id: "brick", label: "Brick", facade: "brick" }, { id: "stone", label: "Limestone", facade: "stone" },
  { id: "deco", label: "Deco", facade: "deco" }, { id: "grid", label: "Concrete", facade: "grid" }, { id: "glass", label: "Glass", facade: "glass" }, { id: "dark", label: "Dark glass", facade: "blackglass" },
];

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
  const best = rows?.reduce((a, r) => (Number.isFinite(r.profit) && (!a || r.profit > a.profit) ? r : a), null as (NonNullable<typeof rows>[number] | null));
  return (
    <div className="pf-choices">
      {BUILD_TIERS.map((t) => {
        const r = rows?.find((x) => x.key === t.key);
        const blurb = r && Number.isFinite(r.profit)
          ? `${t.blurb} · costs ${usd(r.cost)}, earns ${usd(r.noi)} a year (${r.yoc.toFixed(2)}% on cost), makes ${usd(r.profit)}`
          : t.blurb;
        const m = needs.find((x) => x.key === t.key);
        const money = m ? (m.short > 0 ? `short ${usd(m.short)}` : `cheque ${usd(m.need)}`) : undefined;
        return <Choice key={t.key} on={tier.key === t.key} now={false} label={t.label} blurb={blurb}
          right={<>{best && best.key === t.key ? <span>{best.profit < 0 ? "loses least" : "most profit"} · </span> : null}<span className={m && m.short > 0 ? "pf-bad" : ""}>{money}</span></>} onPick={() => st.set({ spec: t.spec })} />;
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

function LookLever({ st, onDesk }: { st: Studio; onDesk: () => void }) {
  const { d } = st;
  const cur = d.design.facade?.split("#")[0];
  return (
    <>
      <div className="pf-amt-marks">
        {LOOKS.map((l) => (
          <button key={l.id} type="button" className={"pf-amt-mark" + ((l.facade ?? undefined) === cur ? " on" : "")} onClick={() => {
            const { kit: _k, facade: _f, kitColour: _c, ground: _g, top: _t, bays: _b, ...rest } = d.design;
            st.set({ design: l.facade ? { ...rest, facade: l.facade } : rest });
          }}>{l.label}</button>
        ))}
      </div>
      <div className="pf-fx-note">Looks only: nothing priced reads it. The 3D model on the stage shows it.</div>
      <Acts><button type="button" className="btn btn-sm" onClick={onDesk}>Every facade, ground floor, roof and crown</button></Acts>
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

export function BuildBench({ f, game, parcels, lever, setLever, onDesk }: P & { lever: LeverKey | null; setLever: (k: LeverKey | null) => void; onDesk: () => void }) {
  const st = useStudioCtx();
  const { bbl, rec } = f;
  const dev = game.developments[bbl];
  const toggle = (k: LeverKey) => setLever(lever === k ? null : k);
  // the best schemes on the lot, once a month (a hundred pro formas)
  const [starts, setStarts] = useState<ReturnType<typeof bestStarts> | null>(null);
  useEffect(() => {
    if (!st) return;
    const id = window.setTimeout(() => setStarts(bestStarts(game, parcels, bbl)), 60);
    return () => window.clearTimeout(id);
  }, [game.month, bbl, !!st]); // eslint-disable-line react-hooks/exhaustive-deps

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
      <Verdict d={d} />
      {starts && starts.length > 0 && (
        <div className="pf-ins">
          <span>Best here</span>
          {starts.map((s) => {
            const on = s.use === d.use && (s.product ? s.product === d.product?.key : !d.product && s.floors === d.floors);
            return (
              <button key={s.use + s.floors + (s.product ?? "")} type="button" className={"pf-amt-mark" + (on ? " on" : "")} title={`${s.hurdle.toFixed(2)}× the hurdle`}
                onClick={() => st.set(s.product ? { use: s.use, product: s.product } : { use: s.use, product: undefined, floors: s.floors, cov: coverFor(rec, s.use, s.floors) })}>
                {s.product ? productName(s.product) : `${devUseLabel(s.use)} ${s.floors} fl`}
              </button>
            );
          })}
        </div>
      )}
      {L("use", "Use", d.product ? d.product.short : devUseLabel(d.use), <UseLever st={st} />)}
      {L("tier", "Quality", tier.label, <QualityLever st={st} />)}
      {L("loan", "Contract and loan", plan ? (plan.commitment > 0 ? `${Math.round(plan.ltc * 100)}% loan` : "all equity") : "—", <LoanLever st={st} />)}
      {L("look", "Look", LOOKS.find((l) => l.facade === d.design.facade?.split("#")[0])?.label ?? (d.design.facade ? "chosen" : "fits the street"), <LookLever st={st} onDesk={onDesk} />)}
      {L("partners", "Tenant and partners", d.prospect ? d.prospect.name : game.raises?.[bbl] ? "raising" : game.holdings[bbl]?.btsOffer ? "listed" : "on spec", <PartnersLever st={st} bbl={bbl} game={game} />)}
      {plan && L("proforma", "Pro forma", `${usd(plan.stabNoi)} NOI`, <div className="pf-proforma"><ProForma plan={plan} /></div>)}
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
