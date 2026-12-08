/**
 * YOUR OWN STEPS (owner, 2026-12-08: "a system in the build desk that shows the
 * shape of the building and you can edit ... the floors it steps back, how much
 * they step back ... a new dimension of control when designing a building").
 *
 * The building drawn in elevation, to scale, on its own lot: a stack of tiers
 * from the ground up, each so many floors and stepped back so many feet on
 * every side from the one below (BuildingDesign.stack, citygen/forms.mjs
 * stackTiers). Drag a tier's top edge to move the step up or down, drag its
 * side to step it back further or bring it out; or pick a tier and set it
 * exactly. The 3D model and the pro forma read the same tiers: the floor
 * area a step gives up and the facade it adds are priced, not decorative.
 *
 * A step that would leave a floor smaller than a core and a lettable ring
 * (STACK_MIN_SF) is never written: the drag stops at the last good setback.
 */
import { useMemo, useRef, useState } from "react";
import { CUSTOM_FORM, STACK_MIN_SF, fitStack, type StackTier } from "@/citygen/forms.mjs";
import type { BuildingDesign } from "@/engine/types";
import { Chip } from "./LookPicker";

export type StackMeasure = {
  wFt: number; dFt: number; sf: number; hFt: number;
  tiers: { floors: number; sf: number; ok: boolean; wFt: number; dFt: number }[];
  metrics: { retained: number; skin: number } | null;
};

/** The stack on this lot as the 3D city solves it (RealCity.stackOn); null with no map. */
export function measureStack(bbl: string, floors: number, cov: number, stack: StackTier[]): StackMeasure | null {
  try {
    return (window as unknown as { __three?: { stackOn?: (b: string, f: number, c: number, s: StackTier[]) => StackMeasure | null } }).__three?.stackOn?.(bbl, floors, cov, stack) ?? null;
  } catch { return null; }
}

/** The deepest whole-foot setback tier i can take with the tiers below as they are (binary search on the lot). */
function deepest(bbl: string, floors: number, cov: number, stack: StackTier[], i: number, hi = 400): number {
  let lo = 0;
  const ok = (ft: number) => {
    const s = stack.slice(0, i + 1).map((t, j) => (j === i ? { ...t, insetFt: ft } : t));
    const m = measureStack(bbl, floors, cov, s);
    return !!m && m.tiers.every((t) => t.ok);
  };
  if (!ok(0)) return 0;
  if (ok(hi)) return hi;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ok(mid)) lo = mid; else hi = mid; }
  return lo;
}

/**
 * A stack held to `floors` and to this lot: the floor count fitted (fitStack)
 * and every setback brought out, from the bottom up, until each tier keeps a
 * floor. Returns the stack with its measure.
 */
export function settleStack(bbl: string, floors: number, cov: number, stack: StackTier[]): { stack: StackTier[]; m: StackMeasure | null } {
  let s = fitStack(stack, floors);
  let m = measureStack(bbl, floors, cov, s);
  if (m && !m.metrics) {
    for (let i = 1; i < s.length; i++) {
      if (!m || m.tiers[i]?.ok) continue;
      const ft = deepest(bbl, floors, cov, s, i, s[i].insetFt);
      s = s.map((t, j) => (j === i ? { ...t, insetFt: ft } : t));
      m = measureStack(bbl, floors, cov, s);
      if (m?.metrics) break;
    }
  }
  return { stack: s, m };
}

const same = (a: StackTier[] | undefined, b: StackTier[]) => !!a && a.length === b.length && a.every((t, i) => t.floors === b[i].floors && t.insetFt === b[i].insetFt);

/** The design with this stack as its form, measured. */
export function withStack(design: BuildingDesign, stack: StackTier[], m: StackMeasure | null): BuildingDesign {
  return { ...design, form: CUSTOM_FORM, stack, formRetained: m?.metrics?.retained ?? design.formRetained ?? 1, formSkin: m?.metrics?.skin ?? design.formSkin ?? 1 };
}

/** Whether the design needs re-settling on this lot (a floor count or coverage changed under it). */
export function restack(bbl: string, floors: number, cov: number, design: BuildingDesign): BuildingDesign | null {
  if (design.form !== CUSTOM_FORM) return null;
  const { stack, m } = settleStack(bbl, floors, cov, design.stack ?? [{ floors, insetFt: 0 }]);
  if (!m) return null;
  const nd = withStack(design, stack, m);
  const moved = !same(design.stack, stack) || Math.abs((design.formRetained ?? 1) - (nd.formRetained ?? 1)) > 0.003 || Math.abs((design.formSkin ?? 1) - (nd.formSkin ?? 1)) > 0.003;
  return moved ? nd : null;
}

/**
 * THE PRESETS: a start, not a limit. Each is sized on this lot, so a
 * pyramid's steps are as deep as the plate allows and no deeper.
 *   Pyramid       equal steps, equal setbacks, to a top about a third the base
 *   Wedding cake  the 1916/1961 zoning setback: a street wall, then 15-20 ft
 *                 terraces as the sky exposure plane bites (NYC ZR 23-641)
 *   Tower on base a podium to the lot line, a tower set well back above it
 *   Straight      one tier: the plain block
 */
export function presetStack(kind: "pyramid" | "cake" | "tower" | "straight", floors: number, m0: { wFt: number; dFt: number } | null, steps = 6): StackTier[] {
  const narrow = Math.max(20, Math.min(m0?.wFt ?? 100, m0?.dFt ?? 100));
  if (kind === "straight" || floors < 2) return [{ floors, insetFt: 0 }];
  if (kind === "pyramid") {
    const n = Math.max(2, Math.min(steps, floors));
    const each = Math.floor(floors / n), extra = floors - each * n;
    const inset = Math.max(3, Math.round((narrow * 0.66) / 2 / (n - 1)));
    return Array.from({ length: n }, (_, i) => ({ floors: each + (i < extra ? 1 : 0), insetFt: i === 0 ? 0 : inset }));
  }
  if (kind === "cake") {
    const n = floors >= 20 ? 4 : 3;
    const shares = n === 4 ? [0.4, 0.25, 0.2, 0.15] : [0.5, 0.3, 0.2];
    const fl = shares.map((s) => Math.max(1, Math.round(floors * s)));
    fl[0] += floors - fl.reduce((a, b) => a + b, 0);
    return fl.map((f, i) => ({ floors: f, insetFt: i === 0 ? 0 : i === 1 ? 20 : 15 }));
  }
  const base = Math.max(1, Math.min(8, Math.round(floors * 0.2)));
  return [{ floors: base, insetFt: 0 }, { floors: floors - base, insetFt: Math.round(narrow * 0.2) }];
}

const sfFmt = (x: number) => x >= 10000 ? `${Math.round(x / 1000)}k sf` : `${(Math.round(x / 100) * 100).toLocaleString()} sf`;

/** The elevation and its controls. `design` carries the stack; every write goes through settleStack. */
export function StackEditor({ bbl, floors, cov, design, setDesign }: {
  bbl: string; floors: number; cov: number; design: BuildingDesign; setDesign: (d: BuildingDesign) => void;
}) {
  const stack = useMemo(() => fitStack(design.stack ?? [{ floors, insetFt: 0 }], floors), [design.stack, floors]);
  const m = useMemo(() => measureStack(bbl, floors, cov, stack), [bbl, floors, cov, stack]);
  const [sel, setSel] = useState(() => Math.max(0, stack.length - 1));
  const [steps, setSteps] = useState(6);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ kind: "top" | "side"; i: number } | null>(null);
  const cur = Math.min(sel, stack.length - 1);

  const write = (next: StackTier[]) => {
    const r = settleStack(bbl, floors, cov, next);
    if (!r.m) return;
    if (!same(design.stack, r.stack) || design.form !== CUSTOM_FORM) setDesign(withStack(design, r.stack, r.m));
  };
  const setTier = (i: number, patch: Partial<StackTier>) => write(stack.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  /** move the step between tier i and i+1 by d floors (each keeps one) */
  const moveStep = (i: number, d: number) => {
    if (i + 1 >= stack.length) return;
    const a = stack[i].floors + d, b = stack[i + 1].floors - d;
    if (a < 1 || b < 1) return;
    write(stack.map((t, j) => (j === i ? { ...t, floors: a } : j === i + 1 ? { ...t, floors: b } : t)));
  };
  const addStep = () => {
    // the selected tier splits in two; the upper half steps back 10 ft
    const t = stack[cur];
    if (t.floors < 2) return;
    const lo = Math.ceil(t.floors / 2);
    const next = [...stack.slice(0, cur), { ...t, floors: lo }, { floors: t.floors - lo, insetFt: 10 }, ...stack.slice(cur + 1)];
    write(next);
    setSel(cur + 1);
  };
  const removeStep = () => {
    if (stack.length < 2) return;
    // its floors go to the tier below (or above, for the base)
    const into = cur === 0 ? 1 : cur - 1;
    const next = stack.map((t, j) => (j === into ? { ...t, floors: t.floors + stack[cur].floors } : t)).filter((_, j) => j !== cur);
    write(next);
    setSel(Math.max(0, into > cur ? into - 1 : into));
  };

  // the drawing, to one scale both ways so the shape is the building's own
  const W = 360, H = 250, padL = 10, padR = 118, padT = 10, padB = 18;
  const wFt = m?.wFt ?? 100, hFt = m?.hFt ?? floors * 11.6;
  const s = Math.min((W - padL - padR) / Math.max(wFt, 1), (H - padT - padB) / Math.max(hFt, 1));
  const cx = padL + (W - padL - padR) / 2, ground = H - padB;
  const flPx = (hFt / floors) * s;
  let done = 0;
  const boxes = stack.map((t, i) => {
    const tw = (m?.tiers[i]?.wFt ?? wFt) * s, y1 = ground - done * flPx, y0 = ground - (done + t.floors) * flPx;
    const b = { i, x0: cx - tw / 2, x1: cx + tw / 2, y0, y1, t, from: done + 1, to: done + t.floors, sf: m?.tiers[i]?.sf ?? 0, ok: m?.tiers[i]?.ok ?? true };
    done += t.floors;
    return b;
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
      const below = boxes.slice(0, g.i).reduce((a, b) => a + b.t.floors, 0);
      const want = Math.round((ground - q.y) / flPx) - below;
      const d = Math.max(1, Math.min(stack[g.i].floors + stack[g.i + 1].floors - 1, want)) - stack[g.i].floors;
      if (d) moveStep(g.i, d);
    } else {
      // half the width lost from the tier below is the setback, in whole feet
      const prevW = g.i === 0 ? wFt : (m?.tiers[g.i - 1]?.wFt ?? wFt);
      const halfW = Math.abs(q.x - cx) / s;
      const ft = Math.max(0, Math.round(prevW / 2 - halfW));
      const cap = deepest(bbl, floors, cov, stack, g.i);
      const v = Math.min(ft, cap);
      if (v !== stack[g.i].insetFt) setTier(g.i, { insetFt: v });
    }
  };
  const grab = (kind: "top" | "side", i: number) => (e: React.PointerEvent) => {
    e.stopPropagation();
    drag.current = { kind, i };
    setSel(i);
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };

  const keptPct = m?.metrics ? Math.round(m.metrics.retained * 100) : null;
  const skinPct = m?.metrics ? Math.round((m.metrics.skin - 1) * 100) : null;
  const t = stack[cur];
  const maxHere = cur > 0 ? deepest(bbl, floors, cov, stack, cur) : 0;

  return (
    <div className="bd-stack">
      <div className="bd-stack-presets">
        <Chip on={false} onClick={() => write(presetStack("pyramid", floors, m, steps))} title="Equal steps to a top about a third of the base">Pyramid</Chip>
        <span className="bd-stack-n">
          <button type="button" onClick={() => setSteps((n) => Math.max(2, n - 1))} aria-label="Fewer steps">−</button>
          {steps} steps
          <button type="button" onClick={() => setSteps((n) => Math.min(Math.max(2, floors), n + 1))} aria-label="More steps">+</button>
        </span>
        <Chip on={false} onClick={() => write(presetStack("cake", floors, m))} title="A street wall, then 15-20 ft terraces: the zoning setback">Wedding cake</Chip>
        <Chip on={false} onClick={() => write(presetStack("tower", floors, m))} title="A podium to the lot line, a tower set back above it">Tower on base</Chip>
        <Chip on={false} onClick={() => write(presetStack("straight", floors, m))} title="One tier: the plain block">Straight</Chip>
      </div>
      <svg ref={svg} className="bd-stack-svg" viewBox={`0 0 ${W} ${H}`} onPointerMove={onMove}
        onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { drag.current = null; }} role="img" aria-label="The building in elevation">
        {/* the lot, and the plate the floors would fill as a plain block */}
        <line x1={padL} x2={W - padR + 6} y1={ground} y2={ground} className="bd-stack-ground" />
        <rect x={cx - (wFt * s) / 2} y={ground - floors * flPx} width={wFt * s} height={floors * flPx} className="bd-stack-ghost" />
        {boxes.map((b) => (
          <g key={b.i} className={"bd-stack-tier" + (b.i === cur ? " on" : "") + (b.ok ? "" : " bad")} onPointerDown={() => setSel(b.i)}>
            <rect x={b.x0} y={b.y0} width={b.x1 - b.x0} height={b.y1 - b.y0} />
            {flPx >= 3.2 && Array.from({ length: b.t.floors - 1 }, (_, j) => (
              <line key={j} x1={b.x0} x2={b.x1} y1={b.y1 - (j + 1) * flPx} y2={b.y1 - (j + 1) * flPx} className="bd-stack-floor" />
            ))}
            {/* the side: drag in to step back, out to bring it forward */}
            {b.i > 0 && <>
              <rect x={b.x0 - 5} y={b.y0} width={10} height={b.y1 - b.y0} className="bd-stack-grip v" onPointerDown={grab("side", b.i)} />
              <rect x={b.x1 - 5} y={b.y0} width={10} height={b.y1 - b.y0} className="bd-stack-grip v" onPointerDown={grab("side", b.i)} />
            </>}
            {/* the top: drag up or down to move the step a floor at a time */}
            {b.i < stack.length - 1 && <rect x={b.x0} y={b.y0 - 4} width={b.x1 - b.x0} height={8} className="bd-stack-grip h" onPointerDown={grab("top", b.i)} />}
            <text x={W - padR + 10} y={(b.y0 + b.y1) / 2 + 3.5} className="bd-stack-lab">
              {b.from === b.to ? `Fl ${b.from}` : `Fl ${b.from}–${b.to}`} · {sfFmt(b.sf)}{b.i > 0 ? ` · −${b.t.insetFt} ft` : ""}
            </text>
          </g>
        ))}
      </svg>
      <div className="bd-stack-row">
        <span className="bd-k">{cur === 0 ? "Base" : cur === stack.length - 1 ? "Top" : `Tier ${cur + 1}`}</span>
        <span className="bd-stack-n">
          <button type="button" disabled={cur + 1 >= stack.length || t.floors + 1 >= t.floors + stack[cur + 1].floors} onClick={() => moveStep(cur, 1)} aria-label="One floor more">+</button>
          <button type="button" disabled={cur + 1 >= stack.length || t.floors <= 1} onClick={() => moveStep(cur, -1)} aria-label="One floor less">−</button>
          {t.floors} fl
        </span>
        {cur > 0 && <span className="bd-stack-n">
          <button type="button" disabled={t.insetFt <= 0} onClick={() => setTier(cur, { insetFt: Math.max(0, t.insetFt - 5) })} aria-label="Bring it out 5 ft">−</button>
          stepped back {t.insetFt} ft
          <button type="button" disabled={t.insetFt >= maxHere} onClick={() => setTier(cur, { insetFt: Math.min(maxHere, t.insetFt + 5) })} aria-label="Step back 5 ft">+</button>
        </span>}
        <Chip on={false} disabled={t.floors < 2} onClick={addStep} title="Split this tier: the upper half steps back 10 ft">Add a step</Chip>
        {stack.length > 1 && <Chip on={false} onClick={removeStep} title="Its floors go to the tier below">Remove</Chip>}
      </div>
      <div className="bd-terms">
        {keptPct !== null ? <>Keeps {keptPct}% of the plain block's floor area · {skinPct! >= 0 ? "+" : ""}{skinPct}% facade per sf</> : "Drawing…"}
        {" · "}each floor at least {STACK_MIN_SF.toLocaleString()} sf (two stairs, a lift)
        {cur > 0 && ` · this tier can step back up to ${maxHere} ft`}
      </div>
    </div>
  );
}

