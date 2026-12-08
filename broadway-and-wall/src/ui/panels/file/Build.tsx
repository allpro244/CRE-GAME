/**
 * THE BUILD STUDIO. What opens from the Zoning tile on a lot (and "Build" on the
 * file): the old Build desk, on the page, with the building as the control.
 *
 * The stage shows the lot in section. The dashed outline is what the zoning
 * lets this use stand: tall and slim, or wide and low (maxFloorsFor at every
 * footprint the use may cover). Inside it stands the scheme, floor by floor in
 * its uses' map colours. Drag its roof to go taller, its side to go wider; it
 * stays inside the outline. The studio does not price the heights you have
 * not drawn (owner, 2026-12-08: a developer has one market study for the
 * scheme it is drawing and finds the best height itself). The height changes
 * only on a drag (owner, 2026-12-07). A lot nothing is drawn on shows every
 * use the district hosts, each in its own outline, and picks none (owner,
 * 2026-12-08).
 *
 * The card beside the stage holds the rest of the scheme as levers in the
 * order the work goes (use, quality, your market study, contract and loan,
 * tenant and partners, look, the pro forma). Under them, pinned, the result:
 * total cost, yield on cost and profit on your figures, your cheque and the
 * one button that breaks ground, with a receipt for each change
 * (ui-revamp/BUILD_DESK_PLAN.md Phase 1).
 *
 * Every figure is the engine's own, read through deskScheme (scheme.ts), the
 * same reading the old desk, the map card and the footer use. Every write is
 * the store's own setDevDraft; the button is the store's develop.
 */
import { createContext, Fragment, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent } from "react";
import { useStore } from "@/state/store";
import { monthLabel, START_YEAR, type BuiltClass, type DevDraft, type DevUse, type GameState } from "@/engine/types";
import { yourProForma, studyMissing, usesOf, vacOf, type YourStudy } from "@/engine/yourStudy";
import { leaseComps } from "./comps";
import type { ParcelTable } from "@/data/types";
import { CLASS_COLOR } from "@/data/types";
import { maxFloorsFor, maxCoverageFor, MIN_COVERAGE, dominantOf, zoningEnvelope } from "@/engine/proforma";
import { takeoutHedgeCost, takeoutHedgeRequired, maxRetailShare, btsTermY, BTS_TERM_MIN_Y, BTS_TERM_MAX_Y, adaptiveReuseEligibility, planAdaptiveReuse, reuseZoneBar, devFundingNeed, groundbreakPurse, type DevPlan } from "@/engine/dev";
import { BUILD_TIERS, buildTier, resolveRec } from "@/engine/value";
import { committedTotal } from "@/engine/investors";
import { heldByRaises } from "@/engine/raise";
import { LookPicker } from "@/ui/next/LookPicker";
import { AssembleHint } from "./Site";
import { FACADE_STYLES } from "@/map/real/RealCity";
import { deskScheme, coverFor, type DeskScheme } from "@/ui/next/scheme";
import { breakGround, BuildSplit } from "@/ui/next/BuildDesk";
import { devUseLabel } from "@/ui/panels/shared";
import { usd, sf } from "@/ui/format";
import type { LeverKey } from "./read";
import { Effect, Lever, Acts, Choice, type P } from "./Bench";

const pct2 = (x: number) => `${x.toFixed(2)}%`;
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
  /** nothing drawn yet: no use is picked, and the studio picks none for you (owner, 2026-12-08) */
  fresh: boolean;
}
export const StudioCtx = createContext<Studio | null>(null);
export const useStudioCtx = () => useContext(StudioCtx);

/** Can this lot take the studio: a lot you hold, nothing building, not ground-leased out. */
export function studioFits(game: GameState, parcels: ParcelTable, bbl: string): boolean {
  const h = game.holdings[bbl];
  // the game's record, not the map's: a building you knocked down is land now (game.built)
  const rec = resolveRec(parcels, game, bbl);
  if (!h || !rec || game.developments[bbl]) return false;
  if (rec.class !== "land") return false;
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
    fresh: !draft,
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

/**
 * The zoning outline of a use: the union of every building the zoning allows,
 * all centred on the lot. At a given half-width it is as tall as the tallest
 * allowed scheme at least that wide. `env` is widest first (zoningEnvelope).
 */
function outlineOf(env: { c: number; f: number }[], cx: number, half: (c: number) => number, y: (f: number) => number, ground: number): { d: string; top: number } {
  const tall = env.map((e) => e.f);
  for (let i = 1; i < tall.length; i++) tall[i] = Math.max(tall[i], tall[i - 1]);
  const left: [number, number][] = [[cx - half(env[0].c), ground], [cx - half(env[0].c), y(tall[0])]];
  for (let i = 1; i < env.length; i++) { left.push([cx - half(env[i].c), y(tall[i - 1])]); left.push([cx - half(env[i].c), y(tall[i])]); }
  const right = left.map(([x, yy]) => [2 * cx - x, yy] as [number, number]).reverse();
  return { d: [...left, ...right].map(([x, yy], i) => `${i ? "L" : "M"}${x.toFixed(1)},${yy.toFixed(1)}`).join(" "), top: tall[tall.length - 1] };
}

/** The scheme a use starts from once it is picked: six tenths of its tallest, on the widest plate that carries it. */
function startOf(rec: DeskScheme["rec"], use: DevUse): Draft {
  const top = Math.max(1, ...zoningEnvelope(rec, use).map((e) => e.f));
  const floors = Math.max(1, Math.round(top * 0.6));
  return { use, product: undefined, floors, cov: coverFor(rec, use, floors) };
}

/**
 * NOTHING IS DRAWN YET. The lot, and for every use the district hosts the
 * outline the zoning lets it fill, to one scale. The studio does not pick one
 * (owner, 2026-12-08: no use picked, no hand-holding): the first move is yours.
 */
function UsePicker({ st }: { st: Studio }) {
  const { rec, legal } = st.d;
  const envs = legal.map((u) => ({ u, env: zoningEnvelope(rec, u) }));
  const tallest = Math.max(4, ...envs.flatMap((x) => x.env.map((e) => e.f)));
  const w = 150, h = 190, g = 168, per = (g - 14) / tallest;
  return (
    <div className="pf-studio pf-usepick">
      <div className="pf-usepick-h">What will stand here?</div>
      <div className="pf-usepick-row">
        {envs.map(({ u, env }) => {
          const o = outlineOf(env, w / 2, (c) => 52 * c, (f) => g - f * per, g);
          const wide = Math.round(env[0].c * 100);
          return (
            <button key={u} type="button" className="pf-usepick-card" onClick={() => st.set(startOf(rec, u))}>
              <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${devUseLabel(u)}: up to ${o.top} floors`}>
                <rect x={w / 2 - 62} y={g} width={124} height={6} className="pf-lot-dirt" />
                <path d={o.d} className="pf-st-env" style={{ fill: `color-mix(in srgb, ${CLASS_COLOR[(u === "mixed" ? "office" : u) as keyof typeof CLASS_COLOR]} 22%, transparent)` }} />
              </svg>
              <b>{devUseLabel(u)}</b>
              <span>up to {o.top} floor{o.top === 1 ? "" : "s"}<br />on {wide}% of the lot at most</span>
            </button>
          );
        })}
      </div>
      <div className="pf-studio-read">{sf(rec.lotArea)} lot · {rec.zoneDist}. Each outline is what the zoning lets that use be here. Pick one to start drawing.</div>
    </div>
  );
}

export function BuildStage(_: { game: GameState; parcels: ParcelTable; bbl: string }) {
  const st = useStudioCtx();
  const svg = useRef<SVGSVGElement | null>(null);
  const [drag, setDrag] = useState<"roof" | "side" | null>(null);
  // the scheme a drag wants next, and the frame that will try it (see `move`)
  const want = useRef<Draft | null>(null), frame = useRef(0), stRef = useRef(st);
  stRef.current = st;
  useEffect(() => () => { if (frame.current) cancelAnimationFrame(frame.current); }, []);
  if (!st) return null;
  if (st.fresh) return <UsePicker st={st} />;
  const { d } = st;
  const { rec, use } = d;
  const cap = maxCoverageFor(use);
  // the envelope: the tallest this use stands at each footprint it may cover
  const env = zoningEnvelope(rec, use);
  const topF = Math.max(d.top, d.floors, ...env.map((e) => e.f), 4);
  // headroom over the tallest scheme for its size label and the roof handle,
  // so neither is cut off at the top of the drawing (BUILD_DESK_PLAN 0.3)
  const per = (G - 52) / topF;              // pixels a storey
  const y = (f: number) => G - f * per;
  const xw = (c: number) => HALF * c;      // half-width at a coverage
  const xs = (c: number) => (c <= 0 ? 0 : xw(c));
  // the dashed outline (outlineOf): a stepped ziggurat
  const zone = outlineOf(env, CX, xs, y, G);
  const outline = zone.d;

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
  // A DRAG RE-PRICES ONLY WHEN THE BUILDING CHANGES, and once a frame at most.
  // A mouse reports far more often than a storey passes under it; every move
  // used to re-read the whole scheme whether or not the drawing had changed.
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const p = pt(e);
    const next = drag === "roof" ? roofTo(p.y) : sideTo(p.x);
    if ((next.floors ?? d.floors) === d.floors && (next.cov ?? d.cov) === d.cov) { want.current = null; return; }
    want.current = next;
    if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; if (want.current) stRef.current?.tryOut(want.current); want.current = null; });
  };
  const up = (e: RPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const p = pt(e);
    setDrag(null);
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = 0; want.current = null;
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
        {/* beside the outline's shoulder, clear of the roof handle and the size label */}
        {!prod && <text x={CX - xs(env[0].c) - 10} y={y(zone.top) + 11} textAnchor="end" className="pf-st-note">zoning allows up to {zone.top} floors</text>}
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
        {/* under the size label, over the roof (a product has no roof handle) */}
        {prod && <text x={CX} y={y(d.floors) - 9} textAnchor="middle" className="pf-st-note">{d.product!.short}: one storey on its own site plan</text>}

      </svg>
      <div className="pf-studio-read">
        {prod ? <>A product on its own site plan. Pick a street building to shape it.</>
          : <>Drag the roof to go taller, the side to go wider. It stays inside what the zoning allows.</>}
      </div>
      <div className="pf-legend">
        {[...new Set(fl)].map((u) => <span key={u}><i style={{ background: CLASS_COLOR[u as keyof typeof CLASS_COLOR] }} />{devUseLabel(u as DevUse)}</span>)}
        {!prod && <span><i className="pf-lg-env" />zoning allows</span>}
      </div>
    </div>
  );
}

const compact = (v: number) => v >= 1e6 ? `$${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M` : `$${Math.round(v / 1000)}K`;

// ---------------------------------------------------------------- the card: your market study and the levers

/**
 * YOUR PRO FORMA, THE FORM. The game writes in what it knows — the builder's
 * price, the operating budget, the tax, the bank's terms and your cheque —
 * and you write in the market: rent and the share leased for each use (95% to start), the months to
 * let it and the cap it sells at. The returns are worked out on your figures
 * (engine/yourStudy.ts) and on nothing else; the studio passes no judgement.
 * The loan is the bank's own reading and does not move with yours.
 */
function YourStudy({ d, st, game, parcels, bbl }: { d: DeskScheme; st: Studio; game: GameState; parcels: ParcelTable; bbl: string }) {
  const p = d.plan;
  if (!p) return <div className="pf-fx-note">{d.bar ?? "No scheme prices here"}</div>;
  const g: YourStudy = d.draft.study ?? {};
  return <div className="pf-yours"><StudyForm p={p} g={g} put={(patch) => st.set({ study: { ...g, ...patch } })} game={game} parcels={parcels} bbl={bbl} strip /></div>;
}

/**
 * YOUR MARKET STUDY, THE FORM: rent and the share leased for each use (95% to start) (with the leases
 * signed nearby), the months to let and the exit cap; and, once every figure
 * is in, the returns on them. Shared by a new building and a conversion.
 */
function StudyForm({ p, g, put, game, parcels, bbl, strip }: { p: DevPlan; g: YourStudy; put: (patch: YourStudy) => void; game: GameState; parcels: ParcelTable; bbl: string;
  /** the yield and the profit stand on the studio's pinned strip: the form shows the two figures the strip does not */
  strip?: boolean }) {
  const uses = usesOf(p);
  const y = yourProForma(p, g);
  const missing = studyMissing(p, g);
  return (
    <>
      <div className={"pf-yours-h" + (strip ? " pf-yours-h-lever" : "")}>{strip ? "The game writes in the costs. The market is yours to write." : "Your market study"}
        <button type="button" className="btn btn-sm pf-yours-street" title="Write today's asking rent for each use, in a new building of this quality here, into the rent boxes. Change any of them after."
          onClick={() => put({ rent: { ...(g.rent ?? {}), ...Object.fromEntries(uses.map((u) => [u, Math.round((p.useLines?.[u]?.street ?? 0) * 100) / 100]).filter(([, v]) => (v as number) > 0)) } })}>
          Use today's street rents</button>
      </div>
      {uses.map((u) => (
        <div key={u} className="pf-yours-use">
          <div className="pf-yours-row">
            <span>{uses.length > 1 ? devUseLabel(u) : "Rent"}</span>
            <NumIn label={`Rent, ${devUseLabel(u)}`} unit="$/sf a year" ok={(x) => x > 0} v={g.rent?.[u]} onSet={(v) => put({ rent: { ...(g.rent ?? {}), [u]: v } })} />
            <NumIn label={`Leased, ${devUseLabel(u)}`} unit="% leased" ok={(x) => x <= 100} v={100 - vacOf(g, u)} onSet={(v) => put({ vac: { ...(g.vac ?? {}), [u]: v === undefined ? undefined : 100 - v } })} />
          </div>
          <Comps game={game} parcels={parcels} bbl={bbl} use={u} />
        </div>
      ))}
      <div className="pf-yours-row">
        <span>To let</span>
        <NumIn label="Months to let" unit="months to 95% let" v={g.leaseUpM} onSet={(v) => put({ leaseUpM: v })} />
        <NumIn label="Exit cap" unit="% exit cap" ok={(x) => x > 0 && x < 100} v={g.cap} onSet={(v) => put({ cap: v })} />
      </div>
      {y ? (
        <div className="pf-yours-out">
          <div><span>Income a year</span><b>{usd(y.noi)}</b></div>
          {!strip && <div><span>Yield on cost</span><b>{pct2(y.yoc)}</b></div>}
          <div><span>Worth when let</span><b>{usd(y.value)}</b></div>
          {!strip && <div><span>Profit</span><b className={y.profit < 0 ? "pf-bad" : ""}>{signed(y.profit)}</b></div>}
        </div>
      ) : <div className="pf-fx-note">Fill in {missing.length > 3 ? "your market study" : missing.map((m) => uses.length > 1 ? m.replace(/\((\w+)\)/, (_, u: string) => `(${devUseLabel(u).toLowerCase()})`) : m.replace(/ \(\w+\)/, "")).join(", ")} to see your returns.</div>}
    </>
  );
}

/** A figure you type: kept as you type, taken when you leave the box or press Enter. */
function NumIn({ label, unit, v, onSet, ok }: { label: string; unit: string; v: number | undefined; onSet: (v: number | undefined) => void; ok?: (x: number) => boolean }) {
  const [txt, setTxt] = useState(v === undefined ? "" : String(v));
  useEffect(() => { setTxt(v === undefined ? "" : String(v)); }, [v]);
  const take = () => {
    const x = txt.trim() === "" ? undefined : Number(txt.replace(/[$,%\s]/g, ""));
    if (x === undefined || (Number.isFinite(x) && x >= 0 && (!ok || ok(x)))) { if (x !== v) onSet(x); } else setTxt(v === undefined ? "" : String(v));
  };
  return (
    <label className="pf-num">
      <input type="text" inputMode="decimal" aria-label={label} value={txt} placeholder="—"
        onChange={(e) => setTxt(e.target.value)} onBlur={take} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      <em>{unit}</em>
    </label>
  );
}

/** Leases signed nearby: the broker's comp sheet, raw (comps.ts). */
function Comps({ game, parcels, bbl, use }: { game: GameState; parcels: ParcelTable; bbl: string; use: BuiltClass }) {
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => (open ? leaseComps(game, parcels, bbl, use) : null), [open, game.month, bbl, use]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="pf-comps">
      <button type="button" className="pf-comps-t" onClick={() => setOpen(!open)}>{open ? "▾" : "▸"} {devUseLabel(use)} leases signed nearby</button>
      {open && rows && (rows.length === 0 ? <div className="pf-fx-note">No {devUseLabel(use).toLowerCase()} leases signed near here in the last two years.</div> : (
        <div className="pf-comps-wrap"><table className="pf-comps-tab"><thead><tr><th>Building</th><th>Rent</th><th>Size</th><th>Signed</th><th>Quality</th><th>Demand</th><th>Away</th></tr></thead>
          <tbody>{rows.map((c, i) => (
            <tr key={c.bbl + c.signedM + i}>
              <td>{c.address}</td>
              <td className="mono">${c.rentPsf.toFixed(2)}{c.freeM > 0 ? <em>+{c.freeM} mo free</em> : null}</td>
              <td className="mono">{sf(Math.round(c.sf))}</td>
              <td>{monthLabel(c.signedM)}</td>
              <td>{c.grade} · {c.quality}</td>
              <td className="mono">{c.demand}/100</td>
              <td className="mono">{c.km < 1 ? `${Math.round(c.km * 1000)} m` : `${c.km.toFixed(1)} km`}</td>
            </tr>
          ))}</tbody></table></div>
      ))}
    </div>
  );
}

/**
 * THE PRO FORMA, LINE BY LINE: the costs as quoted (the builder's budget, the
 * bank's reserves and fee, the land) and the income on your figures.
 */
function YourProFormaTable({ d }: { d: DeskScheme }) {
  const p = d.plan!;
  const y = yourProForma(p, d.draft.study);
  const row = (k: string, v: number | null, o: { sub?: string; neg?: boolean; total?: boolean } = {}) => (
    <tr className={o.total ? "pf-total" : undefined}><td>{k}{o.sub && <span className="pf-sub"> {o.sub}</span>}</td>
      <td className="mono">{v === null ? "—" : o.neg ? `(${usd(Math.abs(v))})` : usd(v)}</td></tr>
  );
  const debt = p.commitment > 0 ? p.commitment * p.ratePct / 100 : 0;
  return (
    <div className="bd-proforma">
      <div className="pf-head">Costs, as quoted</div>
      <table className="pf-table"><tbody>
        {row("Construction", p.hardCost)}
        {row("Design, fees and permits", p.softCost)}
        {p.demo > 0 && row("Demolition", p.demo)}
        {row("Contingency", p.contingency)}
        {row("Leasing and lease-up reserve", p.leaseUp)}
        {row("Interest reserve", p.interestReserve, { sub: p.commitment > 0 ? `${usd(p.commitment)} at ${pct2(p.ratePct)}` : "no loan" })}
        {p.pointsCost > 0 && row("Lender's fee", p.pointsCost)}
        {row("Land", p.landBasis + p.landCarry, { sub: "what you paid, and carrying it while it builds" })}
        {row("Total cost", p.basisTotal, { total: true })}
      </tbody></table>
      <div className="pf-head">Income, on your figures</div>
      <table className="pf-table"><tbody>
        {y ? y.lines.map((l) => (
          <Fragment key={l.use}>
            {y.lines.length > 1 && <tr><td colSpan={2} className="pf-sub">{devUseLabel(l.use)} · {sf(Math.round(l.sf))} rentable</td></tr>}
            {row("Rent at full occupancy", l.gpr, { sub: y.lines.length > 1 ? undefined : `${sf(Math.round(l.sf))} rentable` })}
            {row("Less vacancy", l.vacancy, { neg: true, sub: l.gpr > 0 ? `${(100 - (l.vacancy / l.gpr) * 100).toFixed(1).replace(/\.0$/, "")}% leased` : undefined })}
            {l.recovered > 0 && row("Plus costs tenants pay back", l.recovered)}
            {row("Operating costs", l.opex, { neg: true, sub: `$${(l.sf > 0 ? l.opex / l.sf : 0).toFixed(2)}/sf, as budgeted` })}
            {row("Management", l.mgmt, { neg: true, sub: "4% of income" })}
          </Fragment>
        )) : <tr><td colSpan={2} className="pf-sub">Fill in your market study to see the income.</td></tr>}
        {y && y.contractNoi > 0 && row("Signed lease", y.contractNoi, { sub: "a contract, not an estimate" })}
        {row("Net operating income", y ? y.noi : null, { total: true })}
        {row("Interest on the loan", debt, { neg: true, sub: p.commitment > 0 ? "interest-only, as quoted" : "no loan" })}
        {row("Cash after interest", y ? y.noi - debt : null, { total: true })}
      </tbody></table>
      <table className="pf-table pf-returns"><tbody>
        {row("Income given up while it lets", y ? y.forgone : null, { sub: "on your months, beyond the reserve" })}
        <tr><td>Yield on cost</td><td className="mono">{y ? pct2(y.yoc) : "—"}</td></tr>
        {row("Worth when let", y ? y.value : null, { sub: y ? `at ${pct2(y.exitYield)}: your cap plus the owner's tax` : undefined })}
        {row("Profit", y ? y.profit : null, { total: true, neg: !!y && y.profit < 0 })}
      </tbody></table>
    </div>
  );
}

// ---------------------------------------------------------------- the strip: the result, always on screen

/** What a scheme comes to, for the strip and its receipts. */
interface Figures { cost: number; yoc: number | null; profit: number | null; cheque: number; short: number; what: Record<string, string> }
function figuresOf(d: DeskScheme): Figures | null {
  const p = d.plan;
  if (!p) return null;
  const y = yourProForma(p, d.draft.study);
  return {
    cost: p.basisTotal, yoc: y ? y.yoc : null, profit: y ? y.profit : null, cheque: d.need.whole, short: d.short,
    // what the player chose, one string a choice: a receipt names the one that changed
    what: {
      use: d.product ? d.product.short : devUseLabel(d.use),
      floors: `${d.floors} floor${d.floors === 1 ? "" : "s"}`,
      cov: `${Math.round(d.cov * 100)}% of the lot`,
      quality: buildTier(d.spec).label,
      lender: p.commitment > 0 ? p.lender : "no loan",
      // (the share of the lender's limit you asked for: the loan it comes to moves with everything else)
      loan: d.ltcWant >= 0.999 ? "the lender's full loan" : d.ltcWant <= 0.001 ? "no loan" : `${Math.round(d.ltcWant * 100)}% of the lender's limit`,
      contract: d.contract === "gmp" ? "fixed price" : "cost-plus",
      rate: d.takeout === "float" ? "floating" : d.takeout === "cap" ? "rate cap" : "fixed lock",
      ground: d.groundRetail,
      mix: JSON.stringify(d.draft.split ?? null),
      look: JSON.stringify(d.design),
      study: JSON.stringify(d.draft.study ?? null),
      tenant: d.prospect?.name ?? "on spec",
    },
  };
}
const WHAT: Record<string, string> = { use: "Use", floors: "Height", cov: "Footprint", quality: "Quality", lender: "Lender", loan: "Loan", contract: "Contract", rate: "Rate", ground: "Ground floor", mix: "Mix", look: "Look", study: "Your market study", tenant: "Tenant" };
/** The choices whose before and after read as words (the rest are named, not spelled out). */
const SPELT = new Set(["use", "floors", "cov", "quality", "lender", "loan", "contract", "rate", "tenant"]);

/**
 * A RECEIPT: what one change did to the four figures. Null when the player
 * changed nothing (a month passing moves prices; that is not a receipt).
 */
function receiptOf(was: Figures | null, now: Figures | null): { head: string; rows: { k: string; v: string; tone?: "good" | "bad" }[] } | null {
  if (!was || !now) return null;
  const ks = Object.keys(now.what).filter((k) => now.what[k] !== was.what[k]);
  if (!ks.length) return null;
  // height and footprint move together on a drag: one line
  const shape = ks.includes("floors") || ks.includes("cov");
  const named = ks.filter((k) => k !== "floors" && k !== "cov");
  const head = [
    ...(shape ? [`${now.what.floors} on ${now.what.cov} (was ${was.what.floors} on ${was.what.cov.replace(" of the lot", "")})`] : []),
    ...named.map((k) => (SPELT.has(k) ? `${WHAT[k]}: ${was.what[k]} → ${now.what[k]}` : WHAT[k])),
  ].join(" · ");
  const rows: { k: string; v: string; tone?: "good" | "bad" }[] = [];
  const money = (k: string, a: number, b: number, tone?: (up: boolean) => "good" | "bad") => { if (Math.abs(b - a) >= 500) rows.push({ k, v: `${b > a ? "+" : "−"}${usd(Math.abs(b - a))}`, tone: tone?.(b > a) }); };
  money("cost", was.cost, now.cost);
  if (was.yoc !== null && now.yoc !== null && Math.abs(now.yoc - was.yoc) >= 0.005) rows.push({ k: "yield", v: `${pct2(was.yoc)} → ${pct2(now.yoc)}`, tone: now.yoc > was.yoc ? "good" : "bad" });
  // the study's last figure going in: the returns appear, they do not change
  else if (was.yoc === null && now.yoc !== null) rows.push({ k: "yield", v: pct2(now.yoc) });
  if (was.profit !== null && now.profit !== null) money("profit", was.profit, now.profit, (up) => (up ? "good" : "bad"));
  else if (was.profit === null && now.profit !== null) rows.push({ k: "profit", v: signed(now.profit), tone: now.profit < 0 ? "bad" : "good" });
  money("cheque", was.cheque, now.cheque);
  // a study half written moves nothing yet: no receipt for it
  if (!rows.length && ks.every((k) => k === "study")) return null;
  return { head, rows };
}

/**
 * THE RESULT, PINNED. Total cost, yield on cost and profit on your figures,
 * your cheque, and the one button, under the levers and never scrolled away
 * (BUILD_DESK_PLAN 1.1). Under them a receipt: what the last change did to the
 * four, for four seconds, and live while a drag is in hand (1.2). The figures
 * are the scheme's own (deskScheme, yourStudy); the receipt is two of them
 * subtracted.
 */
function ResultStrip({ st, bbl, onStudy }: { st: Studio; bbl: string; onStudy: () => void }) {
  const { d } = st;
  const p = d.plan;
  const now = useMemo(() => figuresOf(d), [d]);
  const kept = useRef<Figures | null>(now);
  const [last, setLast] = useState<ReturnType<typeof receiptOf>>(null);
  useEffect(() => {
    if (st.trying) return;
    const r = receiptOf(kept.current, now);
    kept.current = now;
    if (!r) return;
    setLast(r);
    const t = window.setTimeout(() => setLast(null), 4000);
    return () => window.clearTimeout(t);
  }, [now, st.trying]);
  const rcpt = st.trying ? receiptOf(kept.current, now) : last;
  const fig = (k: string, v: ReactNode, sub?: ReactNode, bad?: boolean) => <div className="pf-strip-fig"><span>{k}</span><b className={bad ? "pf-bad" : ""}>{v}</b>{sub && <em className={bad ? "pf-bad" : ""}>{sub}</em>}</div>;
  const ask = <button type="button" className="pf-link" onClick={onStudy}>your study</button>;
  return (
    <div className="pf-strip" data-trying={st.trying || undefined}>
      {p ? (
        <div className="pf-strip-figs">
          {fig("Total cost", usd(p.basisTotal), `${p.months} mo to build`)}
          {fig("Yield on cost", now?.yoc != null ? pct2(now.yoc) : "—", now?.yoc != null ? "on your figures" : ask)}
          {fig("Profit", now?.profit != null ? signed(now.profit) : "—", now?.profit != null ? "on your figures" : ask, (now?.profit ?? 0) < 0)}
          {fig("Your cheque", usd(d.need.whole), d.purse.closed ? d.purse.closed : d.short > 0 ? `short ${usd(d.short)}` : `${usd(d.have - d.need.whole)} to spare`, !!d.purse.closed || d.short > 0)}
        </div>
      ) : <div className="pf-fx-note">{d.bar ?? "No scheme prices here"}</div>}
      <div className={"pf-rcpt" + (rcpt ? " on" : "")} aria-live="polite">
        {rcpt && <><b>{st.trying ? "Trying: " : ""}{rcpt.head}</b>{rcpt.rows.length ? rcpt.rows.map((r) => <span key={r.k} className={r.tone ? `pf-${r.tone}` : ""}>{r.k} {r.v}</span>) : <span>no change to the figures</span>}</>}
      </div>
      <button type="button" className="btn btn-buy pf-ground" disabled={!!d.why || st.trying} title={d.why ?? undefined} onClick={() => breakGround(d, bbl)}>
        {d.why ? (/^Short /.test(d.why) ? `Short ${usd(d.short)}` : d.why) : `Break ground · ${usd(p ? p.equity + p.pointsCost + d.siteDebt : 0)}`}
      </button>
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
    const { form: _f, formRetained: _r, formSkin: _s, stack: _st, ...look } = d.design;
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

/**
 * A SIDE READING WAITS FOR THE HAND. The other qualities and the other lenders
 * are each a whole scheme re-priced; while the roof is being dragged the last
 * kept reading stands (dimmed, `.pf-waits`) and the new one is worked out on
 * release. Measured 2026-12-08: with the Quality lever open every pointer move
 * re-priced three more schemes.
 */
function useKept<T>(make: () => T, deps: unknown[], trying: boolean): T {
  const kept = useRef<{ v: T } | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => { if (!trying || !kept.current) kept.current = { v: make() }; return kept.current.v; }, [...deps, trying]);
}

function QualityLever({ st }: { st: Studio }) {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const tier = buildTier(st.d.spec);
  const { d } = st;
  // what each quality costs (the kept scheme's: a try-out does not ask)
  const rows = useKept(() => d.tiers, [d], st.trying || !d.tiers);
  // the cheque at each quality, on this height, use and loan (deskScheme, the desk's own)
  const needs = useKept(() => BUILD_TIERS.map((t) => {
    if (t.spec === d.spec) return { key: t.key, need: d.need.whole, short: d.short };
    const x = deskScheme(game, parcels, d.rec.bbl, { ...d.draft, use: d.use, floors: d.floors, cov: d.cov, spec: t.spec, ltcWant: d.ltcWant, bank: d.bank, contract: d.contract, product: d.product?.key }, false);
    return { key: t.key, need: x.need.whole, short: x.short };
  }), [game, parcels, d], st.trying);
  return (
    <div className={"pf-choices" + (st.trying ? " pf-waits" : "")}>
      {BUILD_TIERS.map((t) => {
        const r = rows?.find((x) => x.key === t.key);
        const blurb = r && r.cost > 0
          ? `${t.blurb} · costs ${usd(r.cost)}`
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
  // (every other desk's terms are a scheme re-priced: on release, not on each move of a drag — useKept)
  const rows = useKept(() => d.quotes.map((q) => {
    const open = q.open && q.ltcMax > 0.02;
    if (!open) return { q, open, ltc: 0, loan: 0, need: 0, short: 0, sized: undefined as string | undefined };
    const x = d.bank === q.lender && d.ltcWant >= 0.999 ? d : deskScheme(game, parcels, d.rec.bbl, { ...d.draft, use: d.use, floors: d.floors, cov: d.cov, spec: d.spec, ltcWant: 1, bank: q.lender, contract: d.contract, product: d.product?.key }, false);
    const p = x.plan;
    return { q, open: !!p && p.ltcMax > 0, ltc: p?.ltcMax ?? 0, loan: p?.commitment ?? 0, need: x.need.whole, short: x.short, sized: p?.ltcSizedBy?.test };
  }).sort((a, b) => (b.open ? 1 : 0) - (a.open ? 1 : 0) || b.ltc - a.ltc), [game, parcels, d], st.trying);
  const picked = d.plan?.lender ?? d.bank;
  const SIZED: Record<string, string> = { takeout: "held by the rent it expects", value: "held by its appraisal", lease: "held by the signed lease" };
  return (
    <div className={"pf-lend" + (st.trying ? " pf-waits" : "")}>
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
  const { bbl } = f;
  const dev = game.developments[bbl];
  const toggle = (k: LeverKey) => setLever(lever === k ? null : k);
  if (dev) {
    const pre = dev.signed?.reduce((a, x) => a + x.sf, 0) ?? 0;
    return (
      <div className="pf-bench">
        <Effect rows={[
          { k: "Building", a: "", b: `${sf(dev.sf)} ${dev.use} · ${dev.floors} floors` },
          { k: "Budget", a: "", b: usd(dev.costTotal) },
          { k: "Construction loan", a: "", b: dev.commitment > 0 ? `${usd(dev.loanBalance)} drawn of ${usd(dev.commitment)} at ${dev.ratePct.toFixed(2)}%` : "none: built with your equity" },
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
        <div className="pf-lever-text">This lot cannot take a building today.</div>
        <Acts><button type="button" className="btn btn-sm" onClick={onDesk}>Open the land desk</button></Acts>
      </div>
    );
  }
  const { d } = st;
  const plan = d.plan;
  const tier = buildTier(d.spec);
  const L = (k: LeverKey, label: string, v: ReactNode, body: ReactNode, tone?: "warn") => <Lever key={k} label={label} value={st.fresh && k !== "use" ? "—" : v} tone={st.fresh ? undefined : tone} off={st.fresh && k !== "use"} open={st.fresh ? k === "use" : lever === k} onToggle={() => toggle(k)}>{body}</Lever>;
  const missing = plan ? studyMissing(plan, d.draft.study ?? {}) : [];
  // THE LEVERS, IN THE ORDER THE WORK GOES: what it is, how good, what the
  // market will pay, who lends, who it is for, how it looks, and the whole sum.
  return (
    <div className="pf-build-shell">
      <div className="pf-bench pf-build">
        {onSite && <AssembleHint bbl={bbl} game={game} parcels={parcels} onOpen={onSite} />}
        {L("use", "Use", st.fresh ? "pick one" : d.product ? d.product.short : devUseLabel(d.use), st.fresh ? <FirstUse st={st} /> : <UseLever st={st} />)}
        {L("tier", "Quality", tier.label, <QualityLever st={st} />)}
        {L("study", "Market study", !plan ? "—" : missing.length ? `${missing.length} to fill in` : "yours, complete", <YourStudy d={d} st={st} game={game} parcels={parcels} bbl={bbl} />, missing.length ? "warn" : undefined)}
        {L("loan", "Contract and loan", plan ? (plan.commitment > 0 ? `${Math.round(plan.ltc * 100)}% loan` : "all equity") : "—", <><Cheque d={d} /><LoanLever st={st} /></>)}
        {L("partners", "Tenant and partners", d.prospect ? d.prospect.name : game.raises?.[bbl] ? "raising" : game.holdings[bbl]?.btsOffer ? "listed" : "on spec", <><PartnersLever st={st} bbl={bbl} game={game} />{plan && <BuildSplit bbl={bbl} equity={plan.equity} />}</>)}
        {L("look", "Look", FACADE_STYLES.find((x) => x.key === d.design.facade?.split("#")[0])?.name ?? "fits the street", <LookLever st={st} bbl={f.bbl} month={game.month} />)}
        {plan && L("proforma", "Pro forma", (() => { const y = yourProForma(plan, d.draft.study); return y ? `${usd(y.noi)} a year, your figures` : "costs; income to fill in"; })(), <div className="pf-proforma"><YourProFormaTable d={d} /></div>)}
      </div>
      {st.fresh
        ? <div className="pf-strip"><button type="button" className="btn btn-buy pf-ground" disabled>Pick a use to start drawing</button></div>
        : <ResultStrip key={bbl} st={st} bbl={bbl} onStudy={() => setLever("study")} />}
    </div>
  );
}

/** The first choice on a lot nothing is drawn on: the uses the district hosts here, none picked. */
function FirstUse({ st }: { st: Studio }) {
  const { rec, legal } = st.d;
  return (
    <>
      <div className="pf-lever-text">Nothing is drawn yet. The district hosts {legal.length === 1 ? "one use" : `${legal.length} uses`} on this lot; the drawing shows what the zoning lets each one be.</div>
      <div className="pf-amt-marks">
        {legal.map((u) => <button key={u} type="button" className="pf-amt-mark" onClick={() => st.set(startOf(rec, u))}>{devUseLabel(u)}</button>)}
      </div>
    </>
  );
}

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
  const study: YourStudy = game.holdings[bbl]?.devDraft?.study ?? {};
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
              { k: "Takes", a: "", b: `${plan.months} months` },
            ]} note="The building leaves its market when work starts; the homes arrive at delivery." />
            <div className="pf-bv pf-yours">
              <StudyForm p={plan} g={study} put={(patch) => useStore.getState().setDevDraft(bbl, { study: { ...study, ...patch } })} game={game} parcels={parcels} bbl={bbl} />
            </div>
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
