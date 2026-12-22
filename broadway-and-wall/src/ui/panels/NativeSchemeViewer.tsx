import { schemeDrag, schemeHint } from "./schemeDrag";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { closeDeskPreview, requestDeskPreview } from "@/godot/bridge";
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

export function SchemeControls({ spin, go }: { spin: boolean; go: Move }) {
  return (
    <div className="btn-row" style={{ position: "absolute", right: 6, bottom: 6, gap: 4 }}>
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
  onFailure: () => void;
}

export default function NativeSchemeViewer({ height = 300, hold = false, scheme, onFailure }: Props) {
  const p = useStore((s) => scheme ?? s.designPreview);
  const month = useStore((s) => s.game?.month ?? 0);
  const tier = useStore((s) => s.designTier);
  const box = useRef<HTMLDivElement>(null);
  const move = useRef<Move>(() => {});
  const [spin, setSpin] = useState(!p?.stands);      // (a scheme turns; the building that stands is looked at)
  const image = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  const inputs = useRef({ p, tier, hold, onFailure });
  // A job record can reconstruct the same scheme on every parent render.
  const signature = JSON.stringify([p, tier, month]);
  useLayoutEffect(() => {
    inputs.current = { p, tier, hold, onFailure };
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
      const { p, hold, tier } = inputs.current;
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
      try {
        cancel = requestDeskPreview(p, {
          az: camera.az, el: camera.el, zoom: camera.zoom, pan: camera.pan,
          width: Math.max(64, Math.round(w * scale)), height: Math.max(64, Math.round(h * scale)),
          tier: tier ? [tier.f0, tier.f1] : undefined,
        }, (jpeg) => {
          if (stopped) return;
          window.clearTimeout(timeout);
          pending = first = false;
          if (!jpeg) return fail();
          // Stream into the image directly. A camera frame shouldn't rerender
          // the controls or serialize the scheme again in React.
          if (inputs.current.p?.bbl === p.bbl && image.current) {
            image.current.src = "data:image/jpeg;base64," + jpeg;
          }
          schedule();
        });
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
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      go({ zoom: Math.max(0.55, Math.min(3.5, camera.zoom * Math.exp(-e.deltaY * 0.0012))) });
    };
    const refresh = () => go({});
    const resize = new ResizeObserver(refresh);
    resize.observe(host);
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
      document.removeEventListener("visibilitychange", refresh);
      host.removeEventListener("wheel", wheel);
    };
  }, []);

  const fill = typeof height === "string";
  const year = p?.year ?? START_YEAR + Math.floor(month / 12);
  return (
    <div className="scheme-viewer" style={{ position: "relative", marginBottom: fill ? 0 : 8, height }}>
      <div ref={box} title={schemeHint} className="scheme-viewer-canvas" style={{ width: "100%", height: "100%", borderRadius: 8, overflow: "hidden", background: "#c9d6e2", cursor: "grab", touchAction: "none" }}>
        {p && <img key={p.bbl} ref={image} alt="Building preview" draggable={false} onError={onFailure}
          onLoad={loaded ? undefined : () => setLoaded(true)}
          style={{ display: loaded ? "block" : "none", width: "100%", height: "100%" }} />}
        {p && !loaded && <div className="hint" style={{ display: "grid", placeItems: "center", height: "100%", color: "#1e2a33" }}>Raising the building…</div>}
      </div>
      <div style={{ position: "absolute", left: 8, top: 6, fontSize: 11, color: "#1e2a33", textShadow: "0 0 3px white", pointerEvents: "none" }}>
        {p ? `${p.floors} floor${p.floors === 1 ? "" : "s"} · ${Math.round(p.floors * 3.55 * 3.281)} ft tall · ${p.stands ? "built" : "opens"} ${year}` : "Choose a use and floors to see the building"}
      </div>
      <SchemeControls spin={spin} go={(change) => move.current(change)} />
    </div>
  );
}
