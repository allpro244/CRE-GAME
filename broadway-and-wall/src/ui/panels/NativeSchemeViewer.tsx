import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { closeDeskPreview, requestDeskPreview } from "@/godot/bridge";
import { START_YEAR } from "@/shared/types";
import { useStore, type DesignPreview } from "@/state/store";

const framed = { el: 0.42, az: -0.9, zoom: 1 };
type Camera = typeof framed & { spin: boolean };
type Move = (change: Partial<Camera>) => void;
const lights = { city: "City light", morning: "Morning", afternoon: "Afternoon", sunset: "Sunset", night: "Night" };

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
  const [spin, setSpin] = useState(true);
  const [image, setImage] = useState<string>();
  const [light, setLight] = useState<keyof typeof lights>("city");
  const [context, setContext] = useState(false);
  const inputs = useRef({ p, tier, hold, light, context, onFailure });
  // A job record can reconstruct the same scheme on every parent render.
  const signature = JSON.stringify([p, tier, month]);
  useLayoutEffect(() => {
    inputs.current = { p, tier, hold, light, context, onFailure };
  });
  useLayoutEffect(() => {
    if (!p) setImage(undefined);
    move.current({});
  }, [signature, hold, light, context]);

  useEffect(() => {
    const host = box.current!;
    const camera = { ...framed, spin: true };
    let drag: { x: number; y: number; id: number } | undefined;
    let pending = false, dirty = true, stopped = false;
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
      next = window.setTimeout(draw, Math.max(0, Math.ceil(last + 1000 / 12 - performance.now())));
    };
    const draw = () => {
      next = 0;
      const { p, hold, tier, light, context } = inputs.current;
      const w = host.clientWidth, h = host.clientHeight;
      if (!p || !w || !h || document.hidden || stopped) return;
      const scale = Math.min(window.devicePixelRatio || 1, 960 / Math.max(w, h));
      const now = performance.now();
      if (camera.spin && !hold && Number.isFinite(last)) camera.az += Math.min(150, now - last) * 0.00025;
      last = now;
      dirty = false;
      pending = true;
      timeout = window.setTimeout(fail, 8000);
      try {
        cancel = requestDeskPreview(p, {
          az: camera.az, el: camera.el, zoom: camera.zoom, light, context,
          width: Math.max(64, Math.round(w * scale)), height: Math.max(64, Math.round(h * scale)),
          tier: tier ? [tier.f0, tier.f1] : undefined,
        }, (jpeg) => {
          if (stopped) return;
          window.clearTimeout(timeout);
          pending = false;
          if (!jpeg) return fail();
          if (inputs.current.p?.bbl === p.bbl) setImage("data:image/jpeg;base64," + jpeg);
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
    const down = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
      host.setPointerCapture(e.pointerId);
      go({ spin: false });
    };
    const orbit = (e: PointerEvent) => {
      if (drag?.id !== e.pointerId) return;
      go({ az: camera.az - (e.clientX - drag.x) * 0.008,
        el: Math.max(0.03, Math.min(1.45, camera.el + (e.clientY - drag.y) * 0.006)) });
      drag.x = e.clientX;
      drag.y = e.clientY;
    };
    const up = (e: PointerEvent) => { if (drag?.id === e.pointerId) drag = undefined; };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      go({ zoom: Math.max(0.55, Math.min(3.5, camera.zoom * Math.exp(-e.deltaY * 0.0012))) });
    };
    const refresh = () => go({});
    const resize = new ResizeObserver(refresh);
    resize.observe(host);
    document.addEventListener("visibilitychange", refresh);
    host.addEventListener("pointerdown", down);
    host.addEventListener("pointermove", orbit);
    host.addEventListener("lostpointercapture", up);
    host.addEventListener("wheel", wheel, { passive: false });
    schedule();
    return () => {
      stopped = true;
      window.clearTimeout(next);
      window.clearTimeout(timeout);
      cancel?.();
      closeDeskPreview();
      resize.disconnect();
      document.removeEventListener("visibilitychange", refresh);
      host.removeEventListener("pointerdown", down);
      host.removeEventListener("pointermove", orbit);
      host.removeEventListener("lostpointercapture", up);
      host.removeEventListener("wheel", wheel);
    };
  }, []);

  const fill = typeof height === "string";
  const year = p?.year ?? START_YEAR + Math.floor(month / 12);
  return (
    <div className="scheme-viewer" style={{ position: "relative", marginBottom: fill ? 0 : 8, height }}>
      <div ref={box} className="scheme-viewer-canvas" style={{ width: "100%", height: "100%", borderRadius: 8, overflow: "hidden", background: "#c9d6e2", cursor: "grab", touchAction: "none" }}>
        {p && image && <img alt="Building preview" draggable={false} src={image} onError={onFailure} style={{ display: "block", width: "100%", height: "100%" }} />}
        {p && !image && <div className="hint" style={{ display: "grid", placeItems: "center", height: "100%", color: "#1e2a33" }}>Raising the building…</div>}
      </div>
      <div style={{ position: "absolute", left: 8, top: 6, fontSize: 11, color: "#1e2a33", textShadow: "0 0 3px white", pointerEvents: "none" }}>
        {p ? `${p.floors} floor${p.floors === 1 ? "" : "s"} · ${Math.round(p.floors * 3.55)} m · delivers ${year}` : "Choose a use and floors to see the building"}
      </div>
      <div className="btn-row" style={{ position: "absolute", left: 6, top: 23, marginTop: 0, gap: 4 }}>
        <select className="btn btn-sm" aria-label="Preview lighting" title="Study this design without changing the city's light"
          value={light} onChange={e => setLight(e.target.value as keyof typeof lights)} style={{ width: "auto" }}>
          {Object.entries(lights).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <button type="button" className={"btn btn-sm" + (context ? " btn-on" : "")}
          title="Show nearby buildings for scale" aria-pressed={context} onClick={() => setContext(!context)}>Neighbours</button>
      </div>
      <SchemeControls spin={spin} go={(change) => move.current(change)} />
    </div>
  );
}
