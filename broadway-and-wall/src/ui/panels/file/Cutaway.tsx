/**
 * THE BUILDING, DRAWN. Every floor is a band, every lease a block of that band
 * sized to the feet it holds on that floor, every empty suite a hatched hole.
 * Flats are windows: lit when let.
 *
 * It is drawn on the page (an SVG), not rendered by the 3D city, so it is the
 * same picture at every graphics setting, every block is a click
 * target, and it costs nothing between clicks. The proportions come from the
 * building: its floorplate, its storeys, its lot. Which END of a floor a
 * tenant sits at is the drawing's choice (the engine keeps floors, not
 * compass points); how MUCH of it they hold is the lease.
 */
import { memo, useMemo, type ReactNode } from "react";
import { monthLabel } from "@/shared/types";
import type { BuiltClass } from "@/shared/engineTypes";
import { maxBuildable } from "@/iface/gen/dev";
import { farMaxFor } from "@/iface/gen/proforma";
import { sf } from "@/ui/format";
import type { FileRead, Lens, Pick, Seg, TenantRead } from "./read";
import { tenantFill, inkOn, FLAT_LET } from "./colors";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";

const C = Math.cos(Math.PI / 6), S = 0.5;
const VW = 560, VH = 420;
/** Storey heights in feet, for proportion only: a shed is tall, a flat is not. */
const STOREY_FT: Record<string, number> = { retail: 16, office: 13, industrial: 24, multifamily: 10 };

type Pt = [number, number];
const pts = (p: Pt[]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

interface Geo {
  a: number; b: number; p0: Pt;
  /** bottom of each floor in px above grade; one more entry for the roof */
  z: number[];
  R: (x: number, z: number) => Pt;
  L: (y: number, z: number) => Pt;
  T: (x: number, y: number, z: number) => Pt;
}

function frame(aFt: number, bFt: number, storeysFt: number[], capScale = 3.2): Geo {
  const hFt = storeysFt.reduce((s, x) => s + x, 0);
  const availW = VW - 76, availH = VH - 86;
  let s = Math.min(capScale, availW / ((aFt + bFt) * C), availH / (hFt + (aFt + bFt) * S));
  if (!(s > 0)) s = 1;
  const a = aFt * s, b = bFt * s;
  let fh = storeysFt.map((x) => x * s);
  const room = availH - (a + b) * S;
  // a low, wide building keeps floors tall enough to read and to click
  const lo = Math.min(...fh), sum = fh.reduce((q, x) => q + x, 0);
  const want = Math.min(20, room / Math.max(1, fh.length));
  if (lo > 0 && lo < want) { const k = Math.min(want / lo, room / sum); fh = fh.map((x) => x * k); }
  const z = [0];
  for (const x of fh) z.push(z[z.length - 1] + x);
  const used = z[z.length - 1] + (a + b) * S;
  const p0: Pt = [48 + a * C + (availW - (a + b) * C) / 2, VH - 44 - Math.max(0, (availH - used) / 2) * 0.5];
  return {
    a, b, p0, z,
    R: (x, zz) => [p0[0] + x * b * C, p0[1] - x * b * S - zz],
    L: (y, zz) => [p0[0] - y * a * C, p0[1] - y * a * S - zz],
    T: (x, y, zz) => [p0[0] + x * b * C - y * a * C, p0[1] - x * b * S - y * a * S - zz],
  };
}

function footprint(f: FileRead): { aFt: number; bFt: number } {
  const plate = Math.max(600, f.plateSf);
  const aspect = f.rec.class === "industrial" ? 1.9 : f.rec.class === "retail" ? 1.6 : 1.3;
  const bFt = Math.sqrt(plate * aspect);
  return { aFt: plate / bFt, bFt };
}

const keyOf = (s: Seg): string => s.kind === "tenant" ? `t${s.idx}` : s.kind === "flats" ? "flats" : `v:${s.use}`;
export const pickKey = (p: Pick | null): string | null => !p ? null : p.kind === "tenant" ? `t${p.idx}` : p.kind === "flats" ? "flats" : `v:${p.use}`;

function Ground({ g, lotRatio }: { g: Geo; lotRatio: number }) {
  // the lot around the building, to the scale of the building's own footprint
  const k = Math.max(1.12, Math.min(1.9, Math.sqrt(lotRatio)));
  const m = (k - 1) / 2;
  const lot: Pt[] = [g.T(-m, -m, 0), g.T(1 + m, -m, 0), g.T(1 + m, 1 + m, 0), g.T(-m, 1 + m, 0)];
  const walk: Pt[] = [g.T(-m - 0.08, -m - 0.5, 0), g.T(1 + m + 0.08, -m - 0.5, 0), g.T(1 + m + 0.08, -m, 0), g.T(-m - 0.08, -m, 0)];
  return (
    <g className="pf-ground">
      <polygon className="pf-street" points={pts(walk)} />
      <polygon className="pf-lot" points={pts(lot)} />
    </g>
  );
}

export const Cutaway = memo(function Cutaway({ f, lens, asOf, pick }: {
  f: FileRead; lens: Lens; asOf: number | null; pick: Pick | null;
}) {
  useNativeReads();
  const g = useMemo(() => {
    const { aFt, bFt } = footprint(f);
    const storeys = f.floors.map((fl) => {
      const big = fl.segs.reduce((m, s) => (s.w > m.w ? s : m), fl.segs[0]);
      return STOREY_FT[big.use] ?? 12;
    });
    return frame(aFt, bFt, storeys);
  }, [nativeReadsVersion(), f]);
  const byIdx = useMemo(() => new Map<number, TenantRead>(f.tenants.map((x) => [x.idx, x])), [nativeReadsVersion(), f]);
  const sel = pickKey(pick);
  const n = f.floors.length;
  const top = g.z[n];
  const faces: ReactNode[] = [];
  const labels: ReactNode[] = [];
  const marks: ReactNode[] = [];
  const outline: ReactNode[] = [];

  // a lease on several floors is named once, on the floor where its block is widest
  const labelFloor = new Map<number, number>();
  {
    const best = new Map<number, number>();
    f.floors.forEach((fl, i) => fl.segs.forEach((s) => {
      if (s.kind !== "tenant") return;
      const px = s.w * g.b * Math.min(1, (g.z[i + 1] - g.z[i]) / 13);
      if (px > (best.get(s.idx!) ?? 0) + 0.5) { best.set(s.idx!, px); labelFloor.set(s.idx!, i); }
    }));
  }

  const paint = (s: Seg): { fill: string; cls: string; gone: boolean } => {
    if (s.kind === "tenant") {
      const x = byIdx.get(s.idx!)!;
      const gone = asOf !== null && x.t.endM <= asOf;
      return { fill: gone ? "#ffffff" : tenantFill(lens, x), cls: "pf-seg pf-let" + (gone ? " pf-gone" : ""), gone };
    }
    if (s.kind === "flats") return { fill: "#efeadb", cls: "pf-seg pf-flatwall", gone: false };
    return { fill: `url(#pf-${s.kind})`, cls: `pf-seg pf-${s.kind}`, gone: false };
  };

  f.floors.forEach((fl, i) => {
    const z0 = g.z[i], z1 = g.z[i + 1], fh = z1 - z0;
    // the end wall carries the floor's first block
    const first = fl.segs[0];
    const p1 = paint(first);
    faces.push(
      <polygon key={`l${i}`} data-k={keyOf(first)} className={p1.cls + " pf-side"} fill={p1.fill}
        stroke={p1.gone ? tenantFill(lens, byIdx.get(first.idx!)!) : undefined}
        points={pts([g.L(0, z0), g.L(1, z0), g.L(1, z1), g.L(0, z1)])} />,
      <polygon key={`ls${i}`} className="pf-shade" points={pts([g.L(0, z0), g.L(1, z0), g.L(1, z1), g.L(0, z1)])} />,
    );
    let x = 0;
    fl.segs.forEach((s, j) => {
      const x0 = x, x1 = x + s.w; x = x1;
      const p = paint(s);
      const k = keyOf(s);
      const quad: Pt[] = [g.R(x0, z0), g.R(x1, z0), g.R(x1, z1), g.R(x0, z1)];
      faces.push(<polygon key={`r${i}:${j}`} data-k={k} className={p.cls} fill={p.fill}
        stroke={p.gone ? tenantFill(lens, byIdx.get(s.idx!)!) : undefined} points={pts(quad)} />);
      if (k === sel) outline.push(<polygon key={`o${i}:${j}`} className="pf-sel" points={pts(quad)} />);
      const facePx = (x1 - x0) * g.b;
      if (s.kind === "flats") {
        if (s.cells && s.cells.length) {
          const cw = (x1 - x0) / s.cells.length;
          const pad = Math.min(3, fh * 0.2), gap = Math.min(0.18, 2.4 / Math.max(1, cw * g.b));
          s.cells.forEach((lit, c) => {
            const c0 = x0 + cw * (c + gap), c1 = x0 + cw * (c + 1 - gap);
            marks.push(<polygon key={`c${i}:${c}`} className={lit ? "pf-flat pf-flat-let" : "pf-flat pf-flat-empty"}
              fill={lit ? FLAT_LET : "#ffffff"} points={pts([g.R(c0, z0 + pad), g.R(c1, z0 + pad), g.R(c1, z1 - pad), g.R(c0, z1 - pad)])} />);
          });
        } else if (s.let !== undefined) {
          const pad = Math.min(3, fh * 0.2), xm = x0 + (x1 - x0) * s.let;
          marks.push(<polygon key={`c${i}`} className="pf-flat pf-flat-let" fill={FLAT_LET}
            points={pts([g.R(x0, z0 + pad), g.R(xm, z0 + pad), g.R(xm, z1 - pad), g.R(x0, z1 - pad)])} />);
        }
      }
      // a shopfront at grade wears an awning
      if (i === 0 && s.use === "retail" && s.kind === "tenant" && fh >= 14 && !p.gone) {
        const h = Math.min(6, fh * 0.2);
        marks.push(<polygon key={`aw${j}`} className="pf-awning" fill="url(#pf-awning)" points={pts([g.R(x0, z1 - h), g.R(x1, z1 - h), g.R(x1, z1), g.R(x0, z1)])} />);
      }
      // the name on the block, where the block is big enough to carry it
      if (fh >= 13 && facePx >= 46 && s.kind !== "flats" && (s.kind !== "tenant" || labelFloor.get(s.idx!) === i)) {
        const [cx, cy] = g.R((x0 + x1) / 2, (z0 + z1) / 2);
        const max = Math.floor(facePx / 6.1);
        const x = s.kind === "tenant" ? byIdx.get(s.idx!)! : null;
        let text = x ? x.t.name : s.kind === "vacant" ? "Vacant" : s.kind === "turning" ? "Being readied" : "";
        if (text.length > max) text = max >= 5 ? text.slice(0, max - 1) + "…" : "";
        const sub = x && fh >= 30 ? `${sf(Math.round(x.t.sf))} · $${x.t.rentPsf.toFixed(0)} · ${monthLabel(x.t.endM)}` : "";
        if (text) {
          labels.push(
            <g key={`t${i}:${j}`} transform={`matrix(${C.toFixed(4)},${(-S).toFixed(4)},0,1,${cx.toFixed(1)},${cy.toFixed(1)})`}
              className={"pf-label" + (p.gone ? " pf-label-gone" : "")}>
              <text textAnchor="middle" y={sub && sub.length <= max ? -2 : 3.5} className={x && !p.gone ? undefined : "pf-label-ink"} fill={x && !p.gone ? inkOn(p.fill) : undefined}>{text}</text>
              {sub && sub.length <= max && <text textAnchor="middle" y={10} className={"pf-label-sub" + (x && !p.gone ? "" : " pf-label-ink")} fill={x && !p.gone ? inkOn(p.fill) : undefined}>{sub}</text>}
            </g>,
          );
        }
      }
    });
    // floor numbers down the corner: every floor when there is room, else every fifth
    if (fh >= 11 || i === 0 || i === n - 1 || (i + 1) % 5 === 0) {
      const [lx, ly] = g.L(1, (z0 + z1) / 2);
      labels.push(<text key={`n${i}`} className="pf-floor-n" x={lx - 7} y={ly + 3} textAnchor="end">{fl.n}</text>);
    }
  });

  // the roof: the top floor's blocks, seen from above
  const roof: ReactNode[] = [];
  if (n > 0) {
    let x = 0;
    f.floors[n - 1].segs.forEach((s, j) => {
      const x0 = x, x1 = x + s.w; x = x1;
      const p = paint(s);
      roof.push(<polygon key={`rf${j}`} data-k={keyOf(s)} className={p.cls + " pf-roof"} fill={s.kind === "flats" ? "#e4dfd0" : p.fill}
        stroke={p.gone ? tenantFill(lens, byIdx.get(s.idx!)!) : undefined}
        points={pts([g.T(x0, 0, top), g.T(x1, 0, top), g.T(x1, 1, top), g.T(x0, 1, top)])} />);
    });
    roof.push(<polygon key="rfl" className="pf-rooflight" points={pts([g.T(0, 0, top), g.T(1, 0, top), g.T(1, 1, top), g.T(0, 1, top)])} />);
  }

  return (
    <svg className="pf-svg" viewBox={`0 0 ${VW} ${VH}`} role="img"
      aria-label={`${f.rec.address}: ${n} floors, ${f.tenants.length} leases`}>
      <Defs />
      <Ground g={g} lotRatio={f.rec.lotArea / Math.max(1, f.plateSf)} />
      {faces}
      {roof}
      {marks}
      <polyline className="pf-edge" points={pts([g.L(1, 0), g.L(1, top), g.T(1, 1, top), g.R(1, top), g.R(1, 0)])} />
      <polyline className="pf-edge" points={pts([g.L(1, top), g.L(0, top), g.R(1, top)])} />
      <line className="pf-edge" x1={g.p0[0]} y1={g.p0[1]} x2={g.p0[0]} y2={g.p0[1] - top} />
      {outline}
      {labels}
    </svg>
  );
});

function Defs() {
  return (
    <defs>
      <pattern id="pf-vacant" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="7" height="7" style={{ fill: "var(--pf-vac-bg)" }} /><line x1="0" y1="0" x2="0" y2="7" style={{ stroke: "var(--pf-vac-ln)" }} strokeWidth="1.4" />
      </pattern>
      <pattern id="pf-turning" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="7" height="7" style={{ fill: "var(--pf-turn-bg)" }} /><line x1="0" y1="0" x2="0" y2="7" style={{ stroke: "var(--pf-turn-ln)" }} strokeWidth="2.2" />
      </pattern>
      <pattern id="pf-awning" width="8" height="8" patternUnits="userSpaceOnUse">
        <rect width="8" height="8" fill="#ffffff" fillOpacity="0.75" /><rect width="4" height="8" fill="#2b251a" fillOpacity="0.55" />
      </pattern>
      <pattern id="pf-dead" width="6" height="6" patternUnits="userSpaceOnUse">
        <rect width="6" height="6" style={{ fill: "var(--pf-dead-bg)" }} /><circle cx="3" cy="3" r="0.9" style={{ fill: "var(--pf-dead-dot)" }} />
      </pattern>
    </defs>
  );
}

/**
 * DIRT. The lot, and over it what the zoning would let stand there (the
 * planner's own arithmetic, dev.ts maxBuildable) or the ground lessee's
 * building. (A job under way has its own stage: file/JobStage.tsx.)
 */
export const LotView = memo(function LotView({ f, lessee }: {
  f: FileRead;
  lessee: { floors: number; sf: number } | null;
}) {
  useNativeReads();
  const rec = f.rec;
  const mb = maxBuildable(rec);
  const shown = lessee ? { ...lessee, use: "office", progress: 1 } : null;
  const floors = Math.max(1, shown ? shown.floors : mb.floors);
  const plate = shown ? shown.sf / Math.max(1, shown.floors) : rec.lotArea * mb.coverage;
  const lot = Math.max(600, rec.lotArea);
  const bFt = Math.sqrt(lot * 1.3), aFt = lot / bFt;
  const g = frame(aFt, bFt, Array.from({ length: floors }, () => STOREY_FT[(shown?.use ?? "office") as BuiltClass] ?? 13));
  const top = g.z[floors];
  // the building's footprint inside the lot, centred
  const k = Math.sqrt(Math.max(0.05, Math.min(1, plate / lot)));
  const m = (1 - k) / 2;
  const B = (x: number, y: number, z: number): Pt => g.T(m + x * k, m + y * k, z);
  const done = shown ? top * Math.max(0, Math.min(1, shown.progress)) : 0;
  const box = (z0: number, z1: number, cls: string, key: string) => [
    <polygon key={key + "l"} className={cls + " pf-side"} points={pts([B(0, 0, z0), B(0, 1, z0), B(0, 1, z1), B(0, 0, z1)])} />,
    <polygon key={key + "r"} className={cls} points={pts([B(0, 0, z0), B(1, 0, z0), B(1, 0, z1), B(0, 0, z1)])} />,
    <polygon key={key + "t"} className={cls + " pf-top"} points={pts([B(0, 0, z1), B(1, 0, z1), B(1, 1, z1), B(0, 1, z1)])} />,
  ];
  const far = farMaxFor(rec);
  return (
    <svg className="pf-svg" viewBox={`0 0 ${VW} ${VH}`} role="img" aria-label={`${rec.address}: ${sf(rec.lotArea)} lot`}>
      <Defs />
      <polygon className="pf-street" points={pts([g.T(-0.1, -0.55, 0), g.T(1.1, -0.55, 0), g.T(1.1, 0, 0), g.T(-0.1, 0, 0)])} />
      <polygon className="pf-lot pf-lot-dirt" points={pts([g.T(0, 0, 0), g.T(1, 0, 0), g.T(1, 1, 0), g.T(0, 1, 0)])} />
      {shown && done > 0 && box(0, done, "pf-mass pf-mass-lessee", "d")}
      {/* what could stand, or what is still to rise: an outline, not a promise */}
      <g className="pf-ghost">
        <polygon points={pts([B(0, 0, done), B(1, 0, done), B(1, 0, top), B(0, 0, top)])} />
        <polygon points={pts([B(0, 0, done), B(0, 1, done), B(0, 1, top), B(0, 0, top)])} />
        <polygon points={pts([B(0, 0, top), B(1, 0, top), B(1, 1, top), B(0, 1, top)])} />
        {Array.from({ length: floors - 1 }, (_, i) => g.z[i + 1]).filter((z) => z > done).map((z, i) => (
          <polyline key={i} points={pts([B(0, 1, z), B(0, 0, z), B(1, 0, z)])} />
        ))}
      </g>
      <text className="pf-lot-note" x={VW / 2} y={VH - 12} textAnchor="middle">
        {lessee ? `The building on your land: ${lessee.floors} floor${lessee.floors === 1 ? "" : "s"} · ${sf(lessee.sf)}`
            : `Zoning ${rec.zoneDist} · FAR ${far.toFixed(1)} · up to ${sf(mb.gsf)} on ${mb.floors} floor${mb.floors === 1 ? "" : "s"}`}
      </text>
    </svg>
  );
});
