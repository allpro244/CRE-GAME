// Charts, in plain SVG, with no dependency and no canvas.
//
// A sparkline is a shape. A CHART has a scale, a zero, gridlines you can read
// values off, and a legend — and the difference matters here because the whole
// point of the economy page is that a player can look at supply and demand and
// know what to do. Three primitives cover everything that page needs: a line
// chart with optional reference bands, a grouped bar chart for flows, and a
// horizontal gauge for "where is this relative to normal".

import { useCallback, useEffect, useId, useRef, useState } from "react";

/**
 * THE CHART'S REAL WIDTH. Charts used to draw into a fixed 480-unit viewBox
 * and stretch to the page, so on a 1,050px Economy page every label rendered
 * at 2.2x — axis figures bigger than the body text. Measuring the container
 * and drawing at 1:1 keeps type the size it was asked to be at any width.
 */
function useWidth(fallback = 480): [(el: HTMLDivElement | null) => void, number] {
  // A CALLBACK REF, so a chart that first renders its "not enough history"
  // early return — no element yet — still gets measured once its element
  // mounts. A plain ref with a mount-only effect never attached, and the
  // chart kept the 480-unit width whose scaled text this hook exists to stop.
  const [w, setW] = useState(0);
  const ro = useRef<ResizeObserver | null>(null);
  const setRef = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect();
    ro.current = null;
    if (!el) return;
    // Measure on attach: waiting for the observer's first callback drew a
    // frame (or several, on a busy page) at the 480-unit fallback, so a chart
    // opened as a small picture in the middle of the page and then jumped.
    const w0 = Math.round(el.getBoundingClientRect().width);
    if (w0 > 0) setW((prev) => (Math.abs(prev - w0) > 1 ? w0 : prev));
    if (typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver((es) => {
      const cw = Math.round(es[0]?.contentRect.width ?? 0);
      if (cw > 0) setW((prev) => (Math.abs(prev - cw) > 1 ? cw : prev));
    });
    obs.observe(el);
    ro.current = obs;
  }, []);
  useEffect(() => () => ro.current?.disconnect(), []);
  return [setRef, w > 0 ? w : fallback];
}

export interface Series { label: string; color: string; pts: number[]; dashed?: boolean }
export interface RefBand { at: number; label?: string; color?: string }

const fmtNum = (v: number) => {
  if (!Number.isFinite(v)) return "—";
  return Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `${(v / 1e3).toFixed(0)}k` : v.toFixed(0);
};

/** Pick round gridline values that bracket the data. */
function ticks(lo: number, hi: number, want = 4): number[] {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / want;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((c) => c >= raw) ?? mag * 10;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

export function LineChart({
  series: allSeries, height = 132, yFmt = fmtNum, bands = [], bandsLeft = false, xLabels, zeroBase = false, split, xAt, toggle = false, dotAt,
}: {
  series: Series[];
  /** Click a legend entry to hide or show that series; the axis rescales to what is shown. */
  toggle?: boolean;
  height?: number;
  yFmt?: (v: number) => string;
  bands?: RefBand[];
  /** Write the bands' names at the left, for a line that reaches them today. */
  bandsLeft?: boolean;
  xLabels?: [string, string];
  zeroBase?: boolean;
  /** index at which history ends and projection begins */
  split?: number;
  /** What to call point i on the hover readout (a month, a year). */
  xAt?: (i: number) => string;
  /** Put the ringed dot here (an index, or between two) and not on the line's last point: for a chart by price, where the end is not "now". */
  dotAt?: number;
}) {
  // Gradient ids have to be unique per mounted chart or the economy page's
  // second chart paints itself with the first one's fill.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const series = toggle ? allSeries.filter((s) => !hidden.has(s.label)) : allSeries;
  const flip = (label: string) => setHidden((h) => {
    const n = new Set(h);
    if (n.has(label)) n.delete(label);
    else if (allSeries.length - n.size > 1) n.add(label);   // always leave one line drawn
    return n;
  });
  const [wrapRef, W] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const n = Math.max(...series.map((s) => s.pts.length), 0);
  if (n < 2) return <div className="hint">Charts start after a few months.</div>;
  const PAD_L = 52, PAD_R = 10, PAD_T = 10, PAD_B = xLabels ? 20 : 8;
  let lo = Infinity, hi = -Infinity;
  for (const s of series) for (const v of s.pts) {
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v; if (v > hi) hi = v;
  }
  for (const b of bands) {
    if (!Number.isFinite(b.at)) continue;
    if (b.at < lo) lo = b.at; if (b.at > hi) hi = b.at;
  }
  if (zeroBase && Number.isFinite(lo)) lo = Math.min(lo, 0);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    return <div className="hint">Charts start after a few months.</div>;
  }
  if (!(hi > lo)) { hi = lo + 1; }
  const pad = (hi - lo) * 0.08;
  lo -= pad; hi += pad;
  const ys = ticks(lo, hi, 4);
  const px = (i: number, len: number) => PAD_L + ((W - PAD_L - PAD_R) * i) / Math.max(1, len - 1);
  const py = (v: number) => {
    const y = Number.isFinite(v) ? v : lo;
    return PAD_T + (height - PAD_T - PAD_B) * (1 - (y - lo) / (hi - lo));
  };

  // HOVER TO READ. A chart you cannot read a value off is a picture; the
  // crosshair snaps to the nearest point and names every series there.
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / Math.max(1, r.width)) * W;
    const i = Math.round(((x - PAD_L) / Math.max(1, W - PAD_L - PAD_R)) * (n - 1));
    setHover(i < 0 || i > n - 1 ? null : i);
  };
  const hx = hover !== null ? px(hover, n) : 0;

  return (
    <div ref={wrapRef} className="chart-wrap" style={{ position: "relative" }}>
    <svg viewBox={`0 0 ${W} ${height}`} width={W} height={height} style={{ width: "100%", display: "block", overflow: "visible" }}
      onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      {/* A LINE ON A GRID IS A READING; A LINE OVER ITS OWN AREA IS A QUANTITY.
          The fill costs nothing, cannot mislead — it is bounded by the same
          points the stroke already draws — and it is most of the difference
          between a chart that looks measured and one that looks plotted. Held
          to two series, because four translucent washes over each other stop
          being areas and become mud. */}
      <defs>
        {series.map((s, i) => (
          <linearGradient key={s.label} id={`${uid}-f${i}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={s.color} stopOpacity={0.30} />
            <stop offset="70%" stopColor={s.color} stopOpacity={0.06} />
            <stop offset="100%" stopColor={s.color} stopOpacity={0} />
          </linearGradient>
        ))}
      </defs>
      {ys.map((v) => (
        <g key={v}>
          <line
            x1={PAD_L} x2={W - PAD_R} y1={py(v)} y2={py(v)}
            stroke="#b9b099" strokeWidth={0.7} strokeDasharray="2 4" opacity={0.75}
            vectorEffect="non-scaling-stroke"
          />
          <text x={PAD_L - 7} y={py(v) + 3.5} textAnchor="end" fontSize={10} fill="#8b8370" style={{ fontFamily: "var(--mono)" }}>{yFmt(v)}</text>
        </g>
      ))}
      {/* the plot's own floor and left edge, so the grid has a corner to sit in */}
      <line x1={PAD_L} x2={PAD_L} y1={PAD_T} y2={height - PAD_B} stroke="#b1a891" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <line x1={PAD_L} x2={W - PAD_R} y1={height - PAD_B} y2={height - PAD_B} stroke="#b1a891" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      {series.length <= 2 && series.map((s, i) => (
        <polygon
          key={"a" + s.label}
          points={
            `${px(0, s.pts.length)},${height - PAD_B} ` +
            s.pts.map((v, j) => `${px(j, s.pts.length)},${py(v)}`).join(" ") +
            ` ${px(s.pts.length - 1, s.pts.length)},${height - PAD_B}`
          }
          fill={`url(#${uid}-f${i})`}
          stroke="none"
        />
      ))}
      {bands.map((b, i) => (
        <g key={"b" + i}>
          <line x1={PAD_L} x2={W - PAD_R} y1={py(b.at)} y2={py(b.at)} stroke={b.color ?? "#a8402e"} strokeWidth={1.1} strokeDasharray="5 4" opacity={0.8} />
          {b.label && <text x={bandsLeft ? PAD_L + 5 : W - PAD_R} y={py(b.at) - 2.5} textAnchor={bandsLeft ? "start" : "end"} fontSize={10} fill={b.color ?? "#a8402e"}>{b.label}</text>}
        </g>
      ))}
      {split !== undefined && split > 0 && (
        <line x1={px(split, n)} x2={px(split, n)} y1={PAD_T} y2={height - PAD_B} stroke="#8b8370" strokeWidth={1} strokeDasharray="4 4" />
      )}
      {series.map((s) => (
        <polyline
          key={s.label}
          points={s.pts.flatMap((v, i) => (Number.isFinite(v) ? [`${px(i, s.pts.length)},${py(v)}`] : [])).join(" ")}
          fill="none"
          stroke={s.color}
          strokeWidth={2.1}
          strokeDasharray={s.dashed ? "5 3.5" : undefined}
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
      {/* WHERE THE SERIES ENDS UP. The right-hand end of the line is the only
          point on it that is the answer to "so what is it now", and it was
          drawn exactly like the six hundred points behind it. A ringed dot
          costs two elements and makes the current value findable at a glance. */}
      {series.map((s) => {
        // a series may stop short of the others (NaN past its end): ring its last real point
        let last = s.pts.length - 1;
        while (last >= 0 && !Number.isFinite(s.pts[last])) last--;
        if (last < 1) return null;
        const at = dotAt === undefined ? last : Math.max(0, Math.min(last, dotAt)), i = Math.floor(at);
        const cx = px(at, s.pts.length), cy = py(s.pts[i] + (i < last ? (at - i) * (s.pts[i + 1] - s.pts[i]) : 0));
        return (
          <g key={"e" + s.label}>
            <circle cx={cx} cy={cy} r={4.2} fill="#f7f2e4" stroke="none" />
            <circle cx={cx} cy={cy} r={2.6} fill={s.color} stroke="none" />
          </g>
        );
      })}
      {xLabels && (
        <>
          <text x={PAD_L} y={height - 4} fontSize={10} fill="#8b8370">{xLabels[0]}</text>
          <text x={W - PAD_R} y={height - 4} fontSize={10} fill="#8b8370" textAnchor="end">{xLabels[1]}</text>
        </>
      )}
      {hover !== null && (
        <g pointerEvents="none">
          <line x1={hx} x2={hx} y1={PAD_T} y2={height - PAD_B} stroke="#6b634f" strokeWidth={1} opacity={0.55} />
          {series.map((s) => (hover < s.pts.length && Number.isFinite(s.pts[hover])
            ? <circle key={"h" + s.label} cx={px(hover, s.pts.length)} cy={py(s.pts[hover])} r={3.4} fill={s.color} stroke="#f7f2e4" strokeWidth={1.5} />
            : null))}
        </g>
      )}
      {/* the whole plot answers the mouse, not just the lines */}
      <rect x={PAD_L} y={PAD_T} width={Math.max(0, W - PAD_L - PAD_R)} height={Math.max(0, height - PAD_T - PAD_B)} fill="transparent" />
    </svg>
    {hover !== null && (
      <div className="chart-tip" style={{ left: `${(hx / W) * 100}%`, transform: hx > W * 0.66 ? "translateX(calc(-100% - 10px))" : "translateX(10px)" }}>
        {xAt && <div className="chart-tip-x">{xAt(hover)}</div>}
        {series.map((s) => (hover < s.pts.length && Number.isFinite(s.pts[hover])
          ? <div key={s.label} className="chart-tip-row"><span className="chart-legend-swatch" style={{ background: s.color }} />{series.length > 1 ? `${s.label} ` : ""}<strong>{yFmt(s.pts[hover])}</strong></div>
          : null))}
      </div>
    )}
    {/* THE LEGEND THIS FILE'S OWN HEADER PROMISED.
        "A CHART has a scale, a zero, gridlines you can read values off, and a
        legend" — it had the first three. Every Series has carried a `label`
        since the day this was written, and every one of them was collected and
        thrown away: the economy page drew four coloured lines and told nobody
        which was which. Fixed here rather than at the one call site that got
        reported, because every chart in the game reads from this function and
        every one of them had it.
        Rendered as HTML beneath the SVG rather than as <text> inside it — the
        chart scales to the panel through its viewBox, and type inside a scaled
        viewBox does not stay the size you asked for. */}
    {allSeries.length > 1 && (
      <div className="chart-legend">
        {allSeries.map((s) => (
          <span key={s.label} className={"chart-legend-item" + (toggle ? " chart-legend-toggle" : "") + (hidden.has(s.label) ? " off" : "")}
            {...(toggle ? {
              role: "button", tabIndex: 0, "aria-pressed": !hidden.has(s.label),
              title: hidden.has(s.label) ? "Show" : "Hide",
              onClick: () => flip(s.label),
              onKeyDown: (ev: React.KeyboardEvent) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); flip(s.label); } },
            } : {})}>
            <span
              className="chart-legend-swatch"
              style={s.dashed
                ? { background: "none", borderTop: `3px dashed ${s.color}` }
                : { background: s.color }}
            />
            {s.label}
          </span>
        ))}
      </div>
    )}
    </div>
  );
}

export interface BarGroup { label: string; bars: { v: number; color: string }[] }

/** Grouped bars around a real zero line — for flows, which can go negative. */
export function BarChart({ groups, height = 120, yFmt = fmtNum, onPick, picked, pickTitle }: {
  groups: BarGroup[]; height?: number; yFmt?: (v: number) => string;
  /** a group is a door: click picks it (hover only lights it) */
  onPick?: (gi: number) => void; picked?: number; pickTitle?: (gi: number) => string;
}) {
  const [wrapRef, W] = useWidth();
  if (!groups.length) return <div className="hint">Nothing to show yet.</div>;
  const PAD_L = 52, PAD_R = 8, PAD_T = 8, PAD_B = 20;
  let lo = 0, hi = 0;
  let any = false;
  for (const g of groups) for (const b of g.bars) {
    if (!Number.isFinite(b.v)) continue;
    any = true;
    if (b.v < lo) lo = b.v; if (b.v > hi) hi = b.v;
  }
  if (!any) return <div className="hint">Nothing to show yet.</div>;
  if (hi === lo) hi = lo + 1;
  const pad = (hi - lo) * 0.1;
  hi += pad; lo -= lo < 0 ? pad : 0;
  const ys = ticks(lo, hi, 3);
  const py = (v: number) => {
    const y = Number.isFinite(v) ? v : 0;
    return PAD_T + (height - PAD_T - PAD_B) * (1 - (y - lo) / (hi - lo));
  };
  const gw = (W - PAD_L - PAD_R) / groups.length;
  const nb = Math.max(1, groups[0].bars.length);
  const bw = (gw * 0.72) / nb;

  return (
    <div ref={wrapRef}>
    <svg viewBox={`0 0 ${W} ${height}`} width={W} height={height} style={{ width: "100%", display: "block", overflow: "visible" }}>
      {ys.map((v) => (
        <g key={v}>
          <line
            x1={PAD_L} x2={W - PAD_R} y1={py(v)} y2={py(v)}
            stroke={v === 0 ? "#9b9384" : "#b9b099"}
            strokeWidth={v === 0 ? 1.2 : 0.7}
            strokeDasharray={v === 0 ? undefined : "2 4"}
            opacity={v === 0 ? 1 : 0.75}
            vectorEffect="non-scaling-stroke"
          />
          <text x={PAD_L - 7} y={py(v) + 3.5} textAnchor="end" fontSize={10} fill="#8b8370" style={{ fontFamily: "var(--mono)" }}>{yFmt(v)}</text>
        </g>
      ))}
      {groups.map((g, gi) => (
        <g key={g.label + gi}>
          {g.bars.map((b, bi) => {
            const x = PAD_L + gw * gi + gw * 0.14 + bw * bi;
            const y0 = py(0), y1 = py(b.v);
            const h = Math.max(0.6, Math.abs(y1 - y0));
            // Rounded on the end the bar grows toward, square on the zero line —
            // a bar rounded at both ends stops reading as a measured height.
            return (
              <rect
                key={bi} x={x} y={Math.min(y0, y1)} width={bw * 0.86} height={h}
                fill={b.color} rx={Math.min(2, bw * 0.28)}
              />
            );
          })}
          <text x={PAD_L + gw * gi + gw / 2} y={height - 4} fontSize={10} fill={picked === gi ? "var(--ink)" : "#8b8370"} fontWeight={picked === gi ? 700 : undefined} textAnchor="middle">{g.label}</text>
          {onPick && (
            <rect className={"chart-pick" + (picked === gi ? " on" : "")} x={PAD_L + gw * gi} y={PAD_T} width={gw} height={height - PAD_T}
              onClick={(e) => { e.stopPropagation(); onPick(gi); }}>
              {pickTitle && <title>{pickTitle(gi)}</title>}
            </rect>
          )}
        </g>
      ))}
    </svg>
    </div>
  );
}

/**
 * Where a number sits against where it stood, as a bar with a marker at the
 * earlier reading (a year ago, say). The fastest way to answer "which way is
 * this moving" without reading an axis. Green when it is below the mark.
 */
export function Gauge({ value, mark, markLabel, lo, hi, fmt }: { value: number; mark: number; markLabel: string; lo: number; hi: number; fmt: (v: number) => string }) {
  const at = (v: number) => `${Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100)).toFixed(1)}%`;
  const tight = value < mark;
  return (
    <div className="gauge">
      <div className="gauge-track">
        <div className="gauge-fill" style={{ width: at(value), background: tight ? "linear-gradient(90deg,#4a7d5a,#6ea87c)" : "linear-gradient(90deg,#b58a3a,#b8563a)" }} />
        <div className="gauge-mark" style={{ left: at(mark) }} title={`${markLabel} ${fmt(mark)}`} />
      </div>
      <div className="gauge-legend">
        <span className="mono">{fmt(value)}</span>
        <span className="dim">{markLabel} {fmt(mark)}</span>
      </div>
    </div>
  );
}
