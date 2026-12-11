import { useEffect, useRef, useState } from "react";
import { useStore } from "@/state/store";

/**
 * PERFORMANCE, ON A TOGGLE (owner, 2026-12-01: "a toggle button that pops up
 * performance specs, frame rate and how hard my PC is working"). A small
 * button at the bottom left opens a panel with the frame rate, frame times,
 * how much of each second the page's main thread was blocked, memory, how
 * long the last month took to run, and the machine's cores and graphics
 * chip. The browser does not expose CPU percentage, so "blocked" (long tasks
 * over 50 ms) is the honest stand-in for how hard the machine is working.
 */
type Stats = { fps: number; avgMs: number; worstMs: number; blockedPct: number; heapMb?: number; heapLimitMb?: number; city?: string; cityWhy?: string };

/** Where the 3D city's build is: the grey boxes are the stand-in until it is drawn. */
function cityState(): { city?: string; cityWhy?: string } {
  const b = (window as unknown as { __three?: { buildState?: { phase: string; left?: number; why?: string } } }).__three?.buildState;
  if (!b) return {};
  if (b.phase === "failed") return { city: "failed", cityWhy: b.why };
  if (b.phase === "handing over") return { city: `handing over · ${b.left} left` };
  return { city: b.phase };
}

const KEY = "bw:perf-panel";
function readOpen(): boolean { try { return localStorage.getItem(KEY) === "on"; } catch { return false; } }
function writeOpen(v: boolean) { try { localStorage.setItem(KEY, v ? "on" : "off"); } catch { /* private window */ } }

function gpuName(): string {
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") ?? c.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return "no WebGL";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return String(name).replace(/^ANGLE \((.*)\)$/, "$1");
  } catch { return "unknown"; }
}

export default function PerfPanel() {
  const [open, setOpen] = useState(readOpen);
  const [st, setSt] = useState<Stats | null>(null);
  const lastMonthMs = useStore((s) => s.lastMonthMs);
  const firms = useStore((s) => (open ? (s.game?.rivals ?? []).filter((r) => r.failedM === undefined).length : 0));
  const gpu = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (gpu.current === null) gpu.current = gpuName();
    let raf = 0, last = performance.now(), windowStart = last, frames = 0, sum = 0, worst = 0, blocked = 0;
    let obs: PerformanceObserver | null = null;
    try {
      obs = new PerformanceObserver((list) => { for (const e of list.getEntries()) blocked += Math.max(0, e.duration - 50); });
      obs.observe({ entryTypes: ["longtask"] });
    } catch { obs = null; }
    const tick = (now: number) => {
      const dt = now - last; last = now;
      frames++; sum += dt; if (dt > worst) worst = dt;
      if (now - windowStart >= 1000) {
        const span = now - windowStart;
        const mem = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
        setSt({
          fps: Math.round((frames * 1000) / span), avgMs: sum / frames, worstMs: worst,
          blockedPct: Math.min(100, (100 * blocked) / span),
          ...cityState(),
          ...(mem ? { heapMb: mem.usedJSHeapSize / 1048576, heapLimitMb: mem.jsHeapSizeLimit / 1048576 } : {}),
        });
        windowStart = now; frames = 0; sum = 0; worst = 0; blocked = 0;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); obs?.disconnect(); };
  }, [open]);

  const toggle = () => { const v = !open; setOpen(v); writeOpen(v); if (!v) setSt(null); };
  const tone = (fps: number) => (fps >= 55 ? "perf-good" : fps >= 30 ? "perf-ok" : "perf-bad");
  const nav = navigator as Navigator & { deviceMemory?: number };
  return (
    <div className="perf-dock">
      {open && (
        <div className="perf-panel" role="dialog" aria-label="Performance">
          <div className="perf-title">Performance</div>
          <dl>
            <div><dt>Frame rate</dt><dd className={st ? tone(st.fps) : ""}>{st ? `${st.fps} fps` : "…"}</dd></div>
            <div><dt>Frame time</dt><dd>{st ? `${st.avgMs.toFixed(1)} ms avg · ${st.worstMs.toFixed(0)} worst` : "…"}</dd></div>
            <div title="Share of the last second the page's main thread was stuck on long tasks (over 50 ms). The browser does not report CPU %, so this is how busy the machine looks from inside the game.">
              <dt>Main thread blocked</dt><dd className={st ? (st.blockedPct < 10 ? "perf-good" : st.blockedPct < 35 ? "perf-ok" : "perf-bad") : ""}>{st ? `${st.blockedPct.toFixed(0)}%` : "…"}</dd>
            </div>
            <div><dt>Memory (JS)</dt><dd>{st?.heapMb !== undefined ? `${Math.round(st.heapMb)} / ${Math.round(st.heapLimitMb!)} MB` : "not reported"}</dd></div>
            <div title="Start to on-screen for the last month advanced (the simulation runs in a background thread)."><dt>Last month took</dt><dd>{lastMonthMs > 0 ? `${(lastMonthMs / 1000).toFixed(2)} s` : "—"}</dd></div>
            <div title={st?.cityWhy ?? "The 3D buildings. Until they are drawn the city shows as plain grey blocks."}>
              <dt>3D city</dt><dd className={st?.city === "failed" ? "perf-bad" : st?.city === "drawn" ? "perf-good" : ""}>{st?.city ?? "…"}</dd>
            </div>
            {st?.cityWhy && <div><dt>Why</dt><dd className="perf-gpu" title={st.cityWhy}>{st.cityWhy}</dd></div>}
            <div><dt>Competing firms</dt><dd>{firms}</dd></div>
            <div><dt>CPU threads</dt><dd>{nav.hardwareConcurrency ?? "?"}{nav.deviceMemory ? ` · ${nav.deviceMemory} GB RAM` : ""}</dd></div>
            <div><dt>Graphics</dt><dd className="perf-gpu" title={gpu.current ?? ""}>{gpu.current ?? "…"}</dd></div>
          </dl>
        </div>
      )}
      <button type="button" className={"perf-toggle" + (open ? " is-on" : "")} onClick={toggle}
        title="Show frame rate and how hard your computer is working" aria-pressed={open}>
        {open && st ? `${st.fps} fps` : "Perf"}
      </button>
    </div>
  );
}
