/**
 * YOUR OWN STEPS (owner, 2026-12-08: "a system in the build desk that shows the
 * shape of the building and you can edit ... the floors it steps back, how much
 * they step back ... a new dimension of control when designing a building";
 * then "make sure this works with the applicable signature buildings and all
 * normal applicable building shapes as well").
 *
 * The building drawn in elevation, to scale, floor by floor as the map will
 * draw it: the plain block, a form (a tower on a base, a court, twin towers…)
 * or a landmark, with the player's steps on it. A stack is tiers from the
 * ground up, each so many floors and stepped back so many feet on every side
 * from the one below (BuildingDesign.stack; citygen/forms.mjs applyStack,
 * RealCity.signatureTower). Drag a step line to move the step a floor at a
 * time, drag a tier's side to step it back further or bring it out, or pick a
 * tier and set it exactly. The 3D model and the pro forma read the same
 * geometry: the floor area a step gives up and the facade it adds are priced.
 *
 * A step that leaves a floor smaller than a core and a lettable ring
 * (STACK_MIN_SF), or that a landmark cannot take, is never written: a drag
 * stops at the deepest setback that stands.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "@/state/store";
import { CUSTOM_FORM, STACK_MIN_SF, fitStack, type StackTier } from "@/citygen/forms.mjs";
import type { BuildingDesign } from "@/shared/engineTypes";
import { Chip } from "./LookPicker";
import { lotsNow } from "@/ui/deskMeasure";
import { formsOn, stackOn } from "@/map/deskShapes";

export type StackMeasure = {
  /** the footprint across its long way and its short (ft), its plate (sf), the building's height (ft) */
  wFt: number; dFt: number; sf: number; hFt: number;
  /** floor by floor: width and depth (ft), plate (sf), and where it starts from the footprint's centre line (ft) */
  floors: { wFt: number; dFt: number; sf: number; lo: number }[];
  /** the first tier whose step leaves no floor, -1 for none (a landmark: 0 when it does not stand) */
  bad: number;
  metrics: { retained: number; skin: number } | null;
};
/** Where the building is: the lot, its size, and what it is (a form, a landmark) */
export type StackSite = { bbl: string; floors: number; cov: number; year: number; cls: string };

/** The building with this stack on this lot, measured as the city draws it (deskShapes stackOn); null with no town or no fit. */
export function measureStack(site: StackSite, design: BuildingDesign, stack: StackTier[]): StackMeasure | null {
  try {
    const L = lotsNow();
    return L ? stackOn(L, site.bbl, site.floors, site.cov, stack, {
      form: design.form && design.form !== CUSTOM_FORM ? design.form : undefined,
      signature: design.signature, year: site.year, cls: site.cls,
    }) as StackMeasure | null : null;
  } catch { return null; }
}

const stands = (m: StackMeasure | null, i = Infinity) => !!m && (m.bad === -1 || m.bad > i);

/** Is there a town to measure a building on? Without one nothing here re-fits a design. */
export const canMeasure = () => { try { return !!lotsNow(); } catch { return false; } };

/** A form the lot takes at this height (deskShapes formsOn). */
export type LotForm = { key: string; name: string; blurb: string; retained: number; skin: number;
  /** its plan from above at six tenths of its height, and the footprint it stands on (m, the lot's frame) */
  plan?: number[][][]; foot?: number[][] };
/** The forms this lot takes at this height, each measured against the plain block (deskShapes formsOn); none with no town. */
export function lotForms(site: StackSite, savedForm?: string): LotForm[] {
  try { const L = lotsNow(); return L ? formsOn(L, site.bbl, site.floors, site.cov, site.cls, site.year, savedForm) : []; } catch { return []; }
}

/** The deepest whole-foot setback tier i takes with the rest of the stack as it is (binary search on the lot). */
export function deepest(site: StackSite, design: BuildingDesign, stack: StackTier[], i: number, hi = 300): number {
  if (i <= 0) return 0;
  const ok = (ft: number) => stands(measureStack(site, design, stack.map((t, j) => (j === i ? { ...t, insetFt: ft } : t))), i);
  if (!ok(0)) return 0;
  if (ok(hi)) return hi;
  let lo = 0;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ok(mid)) lo = mid; else hi = mid; }
  return lo;
}

/**
 * A stack held to the floors and to this building: the floor count fitted
 * (fitStack) and every setback brought out, from the bottom up, until the
 * whole stands. Null where even no setback stands (a landmark the lot will
 * not hold at all).
 */
export function settleStack(site: StackSite, design: BuildingDesign, stack: StackTier[]): { stack: StackTier[]; m: StackMeasure } | null {
  let s = fitStack(stack, site.floors);
  let m = measureStack(site, design, s);
  for (let i = 1; i < s.length && !stands(m); i++) {
    if (m && m.bad > i) continue;
    s = s.map((t, j) => (j === i ? { ...t, insetFt: deepest(site, design, s, i, t.insetFt) } : t));
    m = measureStack(site, design, s);
  }
  return m && stands(m) ? { stack: s, m } : null;
}

export const sameStack = (a: StackTier[] | undefined, b: StackTier[]) => !!a && a.length === b.length && a.every((t, i) => t.floors === b[i].floors && t.insetFt === b[i].insetFt);

/**
 * The design with this stack, measured. On the plain block the stack is the
 * form ("custom"); on a form or a landmark it rides on it. One tier with no
 * step is no stack at all.
 */
export function withStack(design: BuildingDesign, stack: StackTier[], m: StackMeasure | null): BuildingDesign {
  const { stack: _s, formRetained: _r, formSkin: _k, ...rest } = design;
  if (stack.length < 2) {
    if (rest.form === CUSTOM_FORM) delete rest.form;
    // a form keeps its own numbers (useLotForms re-measures it)
    return rest.form ? { ...rest, formRetained: design.formRetained, formSkin: design.formSkin } : rest;
  }
  const form = rest.signature ? rest.form : rest.form ?? CUSTOM_FORM;
  return { ...rest, ...(form ? { form } : {}), stack, formRetained: m?.metrics?.retained ?? design.formRetained ?? 1, formSkin: m?.metrics?.skin ?? design.formSkin ?? 1 };
}

/** The design re-settled on this lot (floors, coverage, form or landmark changed under it), or null where it holds. */
export function restack(site: StackSite, design: BuildingDesign): BuildingDesign | null {
  if (!design.stack || design.stack.length < 2) return null;
  const r = settleStack(site, design, design.stack);
  // steps this building cannot take at all go, rather than price a shape the map cannot draw
  const nd = r ? withStack(design, r.stack, r.m) : withStack(design, [{ floors: site.floors, insetFt: 0 }], null);
  const moved = !sameStack(design.stack, nd.stack ?? []) || design.form !== nd.form
    || Math.abs((design.formRetained ?? 1) - (nd.formRetained ?? 1)) > 0.003 || Math.abs((design.formSkin ?? 1) - (nd.formSkin ?? 1)) > 0.003;
  return moved ? nd : null;
}

/**
 * THE DESIGN HELD TO THE BUILDING AS IT NOW IS (its floors, footprint, use or
 * year changed under it), or null where it already holds: the player's steps
 * re-fitted and re-measured; a form the lot no longer takes dropped, one it
 * still takes re-measured. Null too while the 3D city is not up to measure.
 */
export function refit(site: StackSite, design: BuildingDesign): BuildingDesign | null {
  if (!canMeasure()) return null;
  if ((design.stack?.length ?? 0) > 1) return restack(site, design);
  if (!design.form) return null;
  // the block with its steps taken away is the block
  if (design.form === CUSTOM_FORM) return withStack(design, [], null);
  const now = lotForms(site, design.form).find((f) => f.key === design.form);
  if (!now) { const { form: _f, formRetained: _r, formSkin: _k, ...rest } = design; return rest; }
  return Math.abs((design.formRetained ?? 1) - now.retained) > 0.005 || Math.abs((design.formSkin ?? 1) - now.skin) > 0.005
    ? { ...design, formRetained: now.retained, formSkin: now.skin } : null;
}

/** The step between tier i and i+1 moved d floors (each keeps one); null where it cannot go. */
export function stepMoved(stack: StackTier[], i: number, d: number): StackTier[] | null {
  if (i + 1 >= stack.length) return null;
  const a = stack[i].floors + d, b = stack[i + 1].floors - d;
  if (a < 1 || b < 1) return null;
  return stack.map((t, j) => (j === i ? { ...t, floors: a } : j === i + 1 ? { ...t, floors: b } : t));
}
/** Tier i split in two, the upper half stepped back 10 ft; null where it has one floor. */
export function stepAdded(stack: StackTier[], i: number): StackTier[] | null {
  const t = stack[i];
  if (!t || t.floors < 2) return null;
  const lo = Math.ceil(t.floors / 2);
  return [...stack.slice(0, i), { ...t, floors: lo }, { floors: t.floors - lo, insetFt: 10 }, ...stack.slice(i + 1)];
}
/** Tier i gone: its floors join the tier below (the base's join the tier above). */
export function stepRemoved(stack: StackTier[], i: number): StackTier[] | null {
  if (stack.length < 2) return null;
  const into = i === 0 ? 1 : i - 1;
  return stack.map((t, j) => (j === into ? { ...t, floors: t.floors + stack[i].floors } : t)).filter((_, j) => j !== i);
}

/**
 * THE PRESETS: a start, not a limit; each is settled on the building as it
 * stands, so a pyramid's steps are as deep as the plate allows and no deeper.
 *   Pyramid       equal steps, equal setbacks, to a top about a third the base
 *   Wedding cake  the 1916/1961 zoning setback: a street wall, then 15-20 ft
 *                 terraces as the sky exposure plane bites (NYC ZR 23-641)
 *   Tower on base a podium to the lot line, a tower set well back above it
 * Together they leave a top at least TOP_FT across, which a whole design can
 * be drawn on (mason.gd STEP).
 */
const TOP_FT = 24;
export function presetStack(kind: "pyramid" | "cake" | "tower", floors: number, m0: StackMeasure | null, steps = 5): StackTier[] {
  // sized on the building's narrowest plate (a form's tower, a landmark's
  // shaft), not the footprint, so the steps fit what they step
  const plates = (m0?.floors ?? []).filter((q) => q.wFt > 0 && q.dFt > 0);
  const narrow = Math.max(20, plates.length ? Math.min(...plates.map((q) => Math.min(q.wFt, q.dFt))) : Math.min(m0?.wFt ?? 100, m0?.dFt ?? 100));
  if (floors < 2) return [{ floors, insetFt: 0 }];
  const room = Math.max(3, (narrow - TOP_FT) / 2);
  if (kind === "pyramid") {
    const n = Math.max(2, Math.min(steps, floors));
    const each = Math.floor(floors / n), extra = floors - each * n;
    const inset = Math.max(3, Math.floor(Math.min(narrow * 0.33, room) / (n - 1)));
    return Array.from({ length: n }, (_, i) => ({ floors: each + (i < extra ? 1 : 0), insetFt: i === 0 ? 0 : inset }));
  }
  if (kind === "cake") {
    const n = floors >= 20 ? 4 : 3;
    const shares = n === 4 ? [0.4, 0.25, 0.2, 0.15] : [0.5, 0.3, 0.2];
    const fl = shares.map((s) => Math.max(1, Math.round(floors * s)));
    fl[0] += floors - fl.reduce((a, b) => a + b, 0);
    const all = 5 + 15 * (n - 1), scale = Math.min(1, room / all);
    return fl.map((f, i) => ({ floors: f, insetFt: i === 0 ? 0 : Math.floor((i === 1 ? 20 : 15) * scale) }));
  }
  const base = Math.max(1, Math.min(8, Math.round(floors * 0.2)));
  return [{ floors: base, insetFt: 0 }, { floors: floors - base, insetFt: Math.round(Math.min(narrow * 0.2, room)) }];
}

/**
 * A preset on this building, settled and measured; null where the lot gives it
 * no room. Sized on the building WITHOUT steps (a preset pressed twice is the
 * same preset, not a slimmer one), and a step the lot brought out to nothing
 * is no step: its floors join the tier below.
 */
export function presetOn(site: StackSite, design: BuildingDesign, kind: "pyramid" | "cake" | "tower", steps = 5): BuildingDesign | null {
  const m0 = measureStack(site, design, [{ floors: site.floors, insetFt: 0 }]);
  let start = presetStack(kind, site.floors, m0, steps);
  // (fewer steps where so many are none of them 3 ft deep)
  if (kind === "pyramid") for (let n = steps; n > 1; n--) { start = evenly(site, design, presetStack(kind, site.floors, m0, n)); if ((start[1]?.insetFt ?? 0) >= 3) break; }
  const r = settleStack(site, design, start);
  if (!r) return null;
  const tidy = tidyStack(r.stack);
  if (tidy.length < 2) return null;
  return withStack(design, tidy, tidy.length === r.stack.length ? r.m : measureStack(site, design, tidy));
}

/** The steps of an even stack brought out together until the whole stands: the deepest setback every one of them can have. */
function evenly(site: StackSite, design: BuildingDesign, stack: StackTier[]): StackTier[] {
  const at = (ft: number) => stack.map((t, i) => (i ? { ...t, insetFt: ft } : t));
  let lo = 0, hi = stack[1]?.insetFt ?? 0;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (stands(measureStack(site, design, at(mid)))) lo = mid; else hi = mid - 1; }
  return at(lo);
}

/** A stack without its steps of no depth: a tier stepped back nothing joins the tier below. */
export function tidyStack(stack: StackTier[]): StackTier[] {
  return stack.reduce<StackTier[]>((a, t) => {
    if (a.length && t.insetFt <= 0) a[a.length - 1] = { ...a[a.length - 1], floors: a[a.length - 1].floors + t.floors }; else a.push({ ...t });
    return a;
  }, []);
}
/** The design as it is kept: steps of no depth gone (the same building, drawn and priced the same, with fewer lines on it). */
export function tidied(site: StackSite, design: BuildingDesign): BuildingDesign {
  const st = design.stack;
  if (!st || st.length < 2) return design;
  const t = tidyStack(st);
  if (t.length === st.length) return design;
  return withStack(design, t, t.length > 1 ? measureStack(site, design, t) : null);
}

/** Steps to start from on this building: what it had, else two tiers, the upper third stepped back 10 ft. */
export function firstSteps(site: StackSite, design: BuildingDesign): BuildingDesign | null {
  const f = site.floors;
  const start = design.stack && design.stack.length > 1 ? design.stack
    : design.form || design.signature ? [{ floors: f - Math.max(1, Math.round(f / 3)), insetFt: 0 }, { floors: Math.max(1, Math.round(f / 3)), insetFt: 10 }]
    : presetStack(f >= 6 ? "cake" : "tower", f, measureStack(site, design, [{ floors: f, insetFt: 0 }]));
  const r = settleStack(site, design, start);
  return r ? withStack(design, r.stack, r.m) : null;
}

const sfFmt = (x: number) => x >= 10000 ? `${Math.round(x / 1000)}k sf` : `${(Math.round(x / 100) * 100).toLocaleString()} sf`;

/** The elevation and its controls. Every write goes through settleStack. */
export function StackEditor({ site, design, setDesign }: { site: StackSite; design: BuildingDesign; setDesign: (d: BuildingDesign) => void }) {
  const { floors } = site;
  const stack = useMemo(() => fitStack(design.stack ?? [{ floors, insetFt: 0 }], floors), [design.stack, floors]);
  const m = useMemo(() => measureStack(site, design, stack),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [site.bbl, floors, site.cov, site.year, site.cls, design.form, design.signature, stack]);
  const [sel, setSel] = useState(() => Math.max(0, stack.length - 1));
  const [steps, setSteps] = useState(5);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ kind: "top" | "side"; i: number } | null>(null);
  const cur = Math.max(0, Math.min(sel, stack.length - 1));
  // the picked tier lights up in the 3D model beside the drawing
  const setTierLit = useStore((s) => s.setDesignTier);
  const below = stack.slice(0, cur).reduce((a, t) => a + t.floors, 0);
  const f0 = below / floors, f1 = (below + (stack[cur]?.floors ?? 0)) / floors;
  useEffect(() => { setTierLit(stack.length > 1 ? { f0, f1 } : null); }, [f0, f1, stack.length, setTierLit]);
  useEffect(() => () => setTierLit(null), [setTierLit]);
  const maxCache = useRef(new Map<string, number>());
  const maxAt = (i: number) => {
    const k = JSON.stringify([site, design.form, design.signature, stack, i]);
    let v = maxCache.current.get(k);
    if (v === undefined) { v = deepest(site, design, stack, i); maxCache.current.set(k, v); }
    return v;
  };

  const write = (next: StackTier[]) => {
    const r = settleStack(site, design, next);
    if (!r) return;
    if (!sameStack(design.stack, r.stack)) setDesign(withStack(design, r.stack, r.m));
  };
  const preset = (kind: "pyramid" | "cake" | "tower") => { const nd = presetOn(site, design, kind, steps); if (nd) setDesign(nd); };
  const setTier = (i: number, patch: Partial<StackTier>) => write(stack.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  /** move the step between tier i and i+1 by d floors (each keeps one) */
  const moveStep = (i: number, d: number) => { const next = stepMoved(stack, i, d); if (next) write(next); };
  const addStep = () => {
    // the picked tier splits in two; the upper half steps back 10 ft
    const next = stepAdded(stack, cur);
    if (!next) return;
    write(next);
    setSel(cur + 1);
  };
  const removeStep = () => {
    const next = stepRemoved(stack, cur);
    if (!next) return;
    if (next.length < 2) { setDesign(withStack(design, next, null)); return; }
    write(next);
    setSel(Math.max(0, cur === 0 ? 0 : cur - 1));
  };

  // the drawing, one scale both ways so the shape is the building's own
  // room on the right for the longest tier label ("Fl 10–13 · back 15 ft") at the label's size
  const W = 440, padL = 56, padR = 156, padT = 12, padB = 14, Hmax = 300;
  const wFt = Math.max(1, m?.wFt ?? 100), hFt = m?.hFt ?? floors * 11.6;
  const s = Math.min((W - padL - padR) / wFt, (Hmax - padT - padB) / Math.max(hFt, 1));
  // as tall as the building, so a low one is not drawn in an empty box
  const H = Math.max(120, Math.ceil(hFt * s + padT + padB));
  const cx = padL + (W - padL - padR) / 2, ground = H - padB;
  const flPx = (hFt / floors) * s;
  const fl = m?.floors ?? [];
  let done = 0;
  const boxes = stack.map((t, i) => {
    const from = done;
    done += t.floors;
    // the tier's width at its own foot (the floor a side drag measures from)
    const foot = fl[from] ?? { wFt, lo: -wFt / 2 };
    let x0 = Infinity, x1 = -Infinity;
    for (let f = from; f < done; f++) { const q = fl[f]; if (q && q.wFt > 0) { x0 = Math.min(x0, q.lo); x1 = Math.max(x1, q.lo + q.wFt); } }
    if (!isFinite(x0)) { x0 = foot.lo; x1 = foot.lo + foot.wFt; }
    return { i, t, from, to: done, x0: cx + x0 * s, x1: cx + x1 * s, y0: ground - done * flPx, y1: ground - from * flPx, half: foot.wFt / 2, sf: fl[from]?.sf ?? 0 };
  });

  const at = (e: React.PointerEvent) => {
    const el = svg.current;
    if (!el) return null;
    const p = el.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
    const q = p.matrixTransform(el.getScreenCTM()?.inverse());
    return { x: q.x, y: q.y };
  };
  const onMove = (e: React.PointerEvent) => {
    const g = drag.current, q = at(e);
    if (!g || !q) return;
    if (g.kind === "top") {
      // the step goes to the nearest floor line, each tier keeping a floor
      const want = Math.round((ground - q.y) / flPx) - boxes[g.i].from;
      const d = Math.max(1, Math.min(stack[g.i].floors + stack[g.i + 1].floors - 1, want)) - stack[g.i].floors;
      if (d) moveStep(g.i, d);
    } else {
      // the side to the pointer: the setback grows by what the half-width lost, in whole feet
      const b = boxes[g.i];
      const halfNow = (Math.max(Math.abs(b.x0 - cx), Math.abs(b.x1 - cx))) / s;
      const want = Math.round(stack[g.i].insetFt + halfNow - Math.abs(q.x - cx) / s);
      const v = Math.max(0, Math.min(want, maxAt(g.i)));
      if (v !== stack[g.i].insetFt) setTier(g.i, { insetFt: v });
    }
  };
  const grab = (kind: "top" | "side", i: number) => (e: React.PointerEvent) => {
    e.stopPropagation();
    drag.current = { kind, i };
    setSel(kind === "top" ? i + 1 : i);
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };

  const keptPct = m?.metrics ? Math.round(m.metrics.retained * 100) : null;
  const skinPct = m?.metrics ? Math.round((m.metrics.skin - 1) * 100) : null;
  const t = stack[cur];
  const maxHere = cur > 0 ? maxAt(cur) : 0;
  const what = design.signature ? "the landmark without steps" : "the plain block";

  return (
    <div className="bd-stack">
      <div className="bd-stack-presets">
        <Chip on={false} onClick={() => preset("pyramid")} title="Equal steps, to a top about a third of the base">Pyramid</Chip>
        <span className="bd-stack-n">
          <button type="button" onClick={() => setSteps((n) => Math.max(2, n - 1))} aria-label="Fewer steps">−</button>
          {steps} steps
          <button type="button" onClick={() => setSteps((n) => Math.min(Math.max(2, floors), n + 1))} aria-label="More steps">+</button>
        </span>
        <Chip on={false} onClick={() => preset("cake")} title="Straight up from the street, then steps of 15 to 20 ft">Wedding cake</Chip>
        <Chip on={false} onClick={() => preset("tower")} title="A wide base with a slimmer tower above it">Tower on base</Chip>
      </div>
      <svg ref={svg} className="bd-stack-svg" viewBox={`0 0 ${W} ${H}`} onPointerMove={onMove}
        onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { drag.current = null; }} role="img" aria-label="The building in elevation">
        <line x1={6} x2={W - padR + 6} y1={ground} y2={ground} className="bd-stack-ground" />
        <rect x={cx - (wFt * s) / 2} y={ground - floors * flPx} width={wFt * s} height={floors * flPx} className="bd-stack-ghost" />
        {/* the building as the map draws it, floor by floor */}
        {fl.map((q, f) => q.wFt > 0 && (
          <rect key={f} x={cx + q.lo * s} y={ground - (f + 1) * flPx} width={q.wFt * s} height={flPx + 0.2} className={"bd-stack-fl" + (f >= boxes[cur]?.from && f < boxes[cur]?.to ? " on" : "")} />
        ))}
        {flPx >= 3.2 && fl.map((q, f) => f > 0 && q.wFt > 0 && (
          <line key={"l" + f} x1={cx + q.lo * s} x2={cx + (q.lo + q.wFt) * s} y1={ground - f * flPx} y2={ground - f * flPx} className="bd-stack-floor" />
        ))}
        {boxes.map((b) => (
          <g key={b.i} className={"bd-stack-tier" + (b.i === cur ? " on" : "")}>
            <rect x={b.x0} y={b.y0} width={Math.max(1, b.x1 - b.x0)} height={b.y1 - b.y0} className="bd-stack-box" onPointerDown={() => setSel(b.i)} />
            {/* a side: drag in to step back, out to bring it forward */}
            {b.i > 0 && <>
              <rect x={b.x0 - 5} y={b.y0} width={10} height={b.y1 - b.y0} className="bd-stack-grip v" onPointerDown={grab("side", b.i)} />
              <rect x={b.x1 - 5} y={b.y0} width={10} height={b.y1 - b.y0} className="bd-stack-grip v" onPointerDown={grab("side", b.i)} />
            </>}
            {/* a step line: drag up or down a floor at a time */}
            {b.i < stack.length - 1 && <rect x={Math.min(b.x0, boxes[b.i + 1].x0)} y={b.y0 - 4} width={Math.max(b.x1, boxes[b.i + 1].x1) - Math.min(b.x0, boxes[b.i + 1].x0)} height={8} className="bd-stack-grip h" onPointerDown={grab("top", b.i)} />}
            <text x={W - padR + 10} y={(b.y0 + b.y1) / 2 + 3.5} className="bd-stack-lab">
              {b.from + 1 === b.to ? `Floor ${b.to}` : `Floors ${b.from + 1} to ${b.to}`}{b.i > 0 ? ` · back ${b.t.insetFt} ft` : ""}
            </text>
            <text x={padL - 4} y={(b.y0 + b.y1) / 2 + 3.5} textAnchor="end" className="bd-stack-lab">{sfFmt(b.sf)}</text>
          </g>
        ))}
      </svg>
      <div className="bd-stack-row">
        <span className="bd-k">{cur === 0 ? "Base" : cur === stack.length - 1 ? "Top" : `Step ${cur}`}</span>
        <span className="bd-stack-n">
          <button type="button" disabled={cur + 1 >= stack.length || t.floors <= 1} onClick={() => moveStep(cur, -1)} aria-label="Step one floor lower">−</button>
          {t.floors} floor{t.floors === 1 ? "" : "s"}
          <button type="button" disabled={cur + 1 >= stack.length || stack[cur + 1].floors <= 1} onClick={() => moveStep(cur, 1)} aria-label="Step one floor higher">+</button>
        </span>
        {cur > 0 && <span className="bd-stack-n">
          <button type="button" disabled={t.insetFt <= 0} onClick={() => setTier(cur, { insetFt: Math.max(0, t.insetFt - 5) })} aria-label="Bring it out 5 ft">−</button>
          back {t.insetFt} ft
          <button type="button" disabled={t.insetFt >= maxHere} onClick={() => setTier(cur, { insetFt: Math.min(maxHere, t.insetFt + 5) })} aria-label="Step back 5 ft">+</button>
        </span>}
        <Chip on={false} disabled={t.floors < 2} onClick={addStep} title="The upper half of this part steps back 10 ft">Add a step</Chip>
        {stack.length > 1 && <Chip on={false} onClick={removeStep} title="Its floors join the part below">Remove</Chip>}
      </div>
      <div className="bd-terms">
        {keptPct !== null ? <>Keeps {keptPct}% of {what}'s floor area · {Math.abs(skinPct!)}% {skinPct! >= 0 ? "more" : "less"} facade per sf</> : "Measuring…"}
        {cur > 0 && ` · this part can step back up to ${maxHere} ft`}
        {" · "}<span title="Room for two stairs and a lift">{`every floor needs at least ${STACK_MIN_SF.toLocaleString()} sf`}</span>
      </div>
    </div>
  );
}
