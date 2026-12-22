import { schemeDrag, schemeHint } from "./schemeDrag";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MutableRefObject } from "react";
import { closeDeskPreview, onWorn, requestDeskPreview, wornBy } from "@/godot/bridge";
import { START_YEAR } from "@/shared/types";
import { useStore, type DesignPreview } from "@/state/store";

const PREVIEW_MAX_FPS = 240;
/** ms without a first picture before the older drawing takes its place, and without a later one before it is asked for
 *  again: a slow moment in the city must not put the older drawing up for good. */
const FIRST_WAIT = 30000, WAIT = 15000;
// (Godot turns the building so that az 0 faces its street front: desk_preview.gd _face)
const framed = { el: 0.42, az: 0, zoom: 1, pan: 0 };
type Camera = typeof framed & { spin: boolean };
type Move = (change: Partial<Camera>) => void;

export function SchemeControls({ spin, go, zoom }: { spin: boolean; go: Move; zoom?: (by: number) => void }) {
  return (
    <div className="btn-row" style={{ position: "absolute", right: 6, bottom: 6, gap: 4 }} onClick={(e) => e.stopPropagation()}>
      {zoom && <button type="button" className="btn btn-sm" title="Closer" aria-label="Zoom in" onClick={() => zoom(1.25)}>+</button>}
      {zoom && <button type="button" className="btn btn-sm" title="Further" aria-label="Zoom out" onClick={() => zoom(0.8)}>−</button>}
      <button type="button" className={"btn btn-sm" + (spin ? " btn-on" : "")} title="Turntable" onClick={() => go({ spin: !spin })}>{spin ? "■" : "▶"}</button>
      <button type="button" className="btn btn-sm" title="From the street" onClick={() => go({ el: 0.06 })}>Street</button>
      <button type="button" className="btn btn-sm" title="From above" onClick={() => go({ el: 1.1 })}>Aerial</button>
      <button type="button" className="btn btn-sm" title="Back to the framed view" onClick={() => go(framed)}>Reset</button>
    </div>
  );
}

interface Props {
  height?: number | string;
  hold?: boolean;
  scheme?: DesignPreview;
  /** a building that stands, with who holds what on its walls */
  leases?: Leases;
  onFailure: () => void;
}
/** The property file's table (file/leaseTable.ts leaseSkin). What the pointer lies on is named on the picture (data-k), where
 *  the file reads it, and `hotSink` is told what is lit from elsewhere: the roster, the calendar. */
export interface Leases {
  n: number; segs: unknown[]; keys: string[];
  /** every lease shows, or only the one under the pointer and the one picked */
  all: boolean;
  pick: string | null;
  hotSink: MutableRefObject<((k: string | null) => void) | null>;
}
interface Spot { x: number; y: number }

export default function NativeSchemeViewer({ height = 300, hold = false, scheme, leases, onFailure }: Props) {
  const p = useStore((s) => scheme ?? s.designPreview);
  const month = useStore((s) => s.game?.month ?? 0);
  const tier = useStore((s) => s.designTier);
  const box = useRef<HTMLDivElement>(null);
  const move = useRef<Move>(() => {});
  const grow = useRef<(by: number) => void>(() => {});
  const [turned, setTurned] = useState(false);
  const [spin, setSpin] = useState(!p?.stands);      // (a scheme turns; the building that stands is looked at)
  const image = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  const inputs = useRef({ p, tier, hold, leases, onFailure });
  // A job record can reconstruct the same scheme on every parent render. A building that stands looks the same from month
  // to month: only its leases and what it wears (works, empty shops) bring a new picture.
  const look = useSyncExternalStore(onWorn, () => (p?.stands ? wornBy(p.bbl) : ""));
  const signature = JSON.stringify([p, tier, p?.stands ? look : month, leases?.n, leases?.segs, leases?.all, leases?.pick]);
  useLayoutEffect(() => {
    inputs.current = { p, tier, hold, leases, onFailure };
  });
  useLayoutEffect(() => { setLoaded(false); }, [p?.bbl]);
  useLayoutEffect(() => {
    move.current({});
  }, [signature, hold]);

  useEffect(() => {
    const host = box.current!;
    const camera = { ...framed, spin: !inputs.current.p?.stands };
    let pending = false, dirty = true, stopped = false, first = true;
    let last = -Infinity, next = 0, timeout = 0;
    let cancel: (() => void) | undefined;
    // THE LEASES UNDER THE POINTER. Godot finds what it lies on, lights it in the picture it sends back and says which one
    // it is. A click on a place it has not answered for yet waits for that answer (`tapped`).
    let over: Spot | null = null, known: Spot | null = null, tapped: Spot | null = null;
    let hot: string | null = null, pressed: Spot | null = null, far = 0, held = false;
    const name = (k: string | null) => {
      if ((host.dataset.k ?? null) === k) return;
      if (k) host.dataset.k = k; else delete host.dataset.k;
      host.style.cursor = k ? "pointer" : "grab";
      // the file reads what is lit off the element under the pointer: tell it the answer changed
      if (over) host.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: over.x, clientY: over.y }));
    };
    const fail = () => {
      if (stopped) return;
      stopped = true;
      inputs.current.onFailure();
    };

    // Coalesce input while Godot draws. Only the latest camera and scheme
    // travel on the next request. Idle and hidden panels need no timer.
    const schedule = () => {
      if (stopped || pending || next || document.hidden) return;
      const { p, hold } = inputs.current;
      if (!p || (!dirty && (!camera.spin || hold))) return;
      const wait = last + 1000 / PREVIEW_MAX_FPS - performance.now();
      if (wait <= 0) draw();
      else next = window.setTimeout(draw, Math.ceil(wait));
    };
    const draw = () => {
      next = 0;
      const { p, hold, tier, leases } = inputs.current;
      const w = host.clientWidth, h = host.clientHeight;
      if (!p || !w || !h || document.hidden || stopped) return;
      const scale = Math.min(window.devicePixelRatio || 1, 960 / Math.max(w, h));
      const now = performance.now();
      if (camera.spin && !hold && Number.isFinite(last)) camera.az += Math.min(150, now - last) * 0.00025;
      last = now;
      dirty = false;
      pending = true;
      timeout = window.setTimeout(() => {
        if (first) return fail();
        cancel?.();
        pending = false;
        go({});
      }, first ? FIRST_WAIT : WAIT);
      const at = leases ? tapped ?? over : null, box = at && host.getBoundingClientRect();
      const ink = leases && getComputedStyle(host);
      const number = (k: string | null) => (k ? leases!.keys.indexOf(k) + 1 : 0);
      try {
        cancel = requestDeskPreview(p, {
          az: camera.az, el: camera.el, zoom: camera.zoom, pan: camera.pan,
          width: Math.max(64, Math.round(w * scale)), height: Math.max(64, Math.round(h * scale)),
          tier: tier ? [tier.f0, tier.f1] : undefined,
          ...(leases && { across: w, down: h, hot: number(hot), pick: number(leases.pick) }),
          ...(at && box && { at: [(at.x - box.left) / box.width, (at.y - box.top) / box.height] }),
        }, (jpeg, { k, same }) => {
          if (stopped) return;
          window.clearTimeout(timeout);
          pending = first = false;
          if (!jpeg && !same) return fail();
          // Stream into the image directly. A camera frame shouldn't rerender
          // the controls or serialize the scheme again in React.
          if (jpeg && inputs.current.p?.bbl === p.bbl && image.current) {
            image.current.src = "data:image/jpeg;base64," + jpeg;
          }
          if (leases && at && over) {
            known = at;
            name(leases.keys[(k ?? 0) - 1] ?? null);
            if (tapped === at) {
              tapped = null;
              host.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: at.x, clientY: at.y }));
            }
          }
          schedule();
        }, leases && ink ? { n: leases.n, segs: leases.segs, all: leases.all,
          line: ink.getPropertyValue("--pf-3d-line").trim() || "#5f5846", pale: ink.getPropertyValue("--pf-3d-pale").trim() || "#f6f2e6" } : undefined);
      } catch { fail(); }
    };
    const go: Move = (change) => {
      Object.assign(camera, change);
      if (change.spin !== undefined) setSpin(change.spin);
      dirty = true;
      schedule();
    };
    move.current = go;
    const releaseDrag = schemeDrag(host, () => go({ spin: false }), (dx, dy, pan) => {
      if (pan) {
        const delta = 1.3 * dy / (Math.max(1, host.clientHeight) * camera.zoom);
        go({ pan: Math.max(-0.5, Math.min(0.5, camera.pan + delta)) });
      } else {
        go({ az: camera.az - dx * 0.008, el: Math.max(0.03, Math.min(1.45, camera.el + dy * 0.006)) });
      }
    });
    const zoom = (by: number) => go({ zoom: Math.max(0.55, Math.min(3.5, camera.zoom * by)) });
    grow.current = zoom;
    const wheel = (e: WheelEvent) => {
      // (in a file the wheel is the page's until the building has been taken hold of)
      if (inputs.current.leases && !held && !e.ctrlKey) return;
      e.preventDefault();
      zoom(Math.exp(-e.deltaY * 0.0012));
    };
    const point = (e: PointerEvent) => {
      if (!inputs.current.leases) return;
      if (e.type === "pointerdown") { pressed = { x: e.clientX, y: e.clientY }; far = 0; held = true; return; }
      if (e.type === "pointerup" || e.type === "pointercancel") { pressed = null; return; }
      if (e.type === "pointerleave") { over = tapped = null; held = !!pressed; name(null); go({}); return; }
      if (!e.buttons) pressed = null;      // (let go of outside the view)
      if (pressed) {
        far += Math.abs(e.clientX - pressed.x) + Math.abs(e.clientY - pressed.y);
        pressed = { x: e.clientX, y: e.clientY };
        if (far > 4 && over) { over = tapped = null; name(null); setTurned(true); }
        return;
      }
      if (over?.x === e.clientX && over.y === e.clientY) return;
      over = { x: e.clientX, y: e.clientY };
      go({});
    };
    // (the page moved under a pointer that did not)
    const scrolled = () => { if (over) { known = null; go({}); } };
    // (a drag is no click)
    const click = (e: MouseEvent) => {
      if (!inputs.current.leases || !e.isTrusted) return;
      if (far > 4) return e.stopPropagation();
      if (known && known === over && known.x === e.clientX && known.y === e.clientY) return;
      e.stopPropagation();
      over = tapped = { x: e.clientX, y: e.clientY };
      go({});
    };
    const points = ["pointerdown", "pointermove", "pointerup", "pointercancel", "pointerleave"] as const;
    for (const k of points) host.addEventListener(k, point);
    host.addEventListener("click", click);
    window.addEventListener("scroll", scrolled, { capture: true, passive: true });
    const sink = inputs.current.leases?.hotSink;
    if (sink) sink.current = (k) => {
      if (k === hot) return;
      hot = k;
      if (!over) go({});      // (what the pointer lies on is lit already)
    };
    const refresh = () => go({});
    const resize = new ResizeObserver(refresh);
    resize.observe(host);
    // (the hatches are in the page's own ink, which a change of theme changes)
    const theme = new MutationObserver(refresh);
    if (sink) theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    document.addEventListener("visibilitychange", refresh);
    host.addEventListener("wheel", wheel, { passive: false });
    schedule();
    return () => {
      stopped = true;
      window.clearTimeout(next);
      window.clearTimeout(timeout);
      releaseDrag();
      cancel?.();
      closeDeskPreview();
      resize.disconnect();
      theme.disconnect();
      if (sink) sink.current = null;
      for (const k of points) host.removeEventListener(k, point);
      host.removeEventListener("click", click);
      window.removeEventListener("scroll", scrolled, { capture: true });
      document.removeEventListener("visibilitychange", refresh);
      host.removeEventListener("wheel", wheel);
    };
  }, []);

  const fill = typeof height === "string";
  const year = p?.year ?? START_YEAR + Math.floor(month / 12);
  return (
    <div className="scheme-viewer" style={{ position: "relative", marginBottom: fill ? 0 : 8, height }}>
      <div ref={box} title={leases ? undefined : schemeHint} className="scheme-viewer-canvas" style={{ width: "100%", height: "100%", borderRadius: 8, overflow: "hidden", background: "#c9d6e2", cursor: "grab", touchAction: "none" }}>
        {p && <img key={p.bbl} ref={image} alt="Building preview" draggable={false} onError={onFailure}
          onLoad={loaded ? undefined : () => setLoaded(true)}
          style={{ display: loaded ? "block" : "none", width: "100%", height: "100%" }} />}
        {p && !loaded && <div className="hint" style={{ display: "grid", placeItems: "center", height: "100%", color: "#1e2a33" }}>Raising the building…</div>}
      </div>
      <div style={{ position: "absolute", left: 8, top: 6, fontSize: 11, color: "#1e2a33", textShadow: "0 0 3px white", pointerEvents: "none" }}>
        {p ? `${p.floors} floor${p.floors === 1 ? "" : "s"} · ${Math.round(p.floors * 3.55 * 3.281)} ft tall · ${p.stands ? "built" : "opens"} ${year}` : "Choose a use and floors to see the building"}
      </div>
      {leases && loaded && !turned && <div className="pf-3d-hint">Drag to turn · click a floor</div>}
      <SchemeControls spin={spin} go={(change) => move.current(change)} zoom={leases ? (by) => grow.current(by) : undefined} />
    </div>
  );
}
