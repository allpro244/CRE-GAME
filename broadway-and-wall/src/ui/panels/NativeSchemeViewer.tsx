import { Menu } from "@/ui/kit/Menu";
import { schemeDrag, schemeHint } from "./schemeDrag";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MutableRefObject, type ReactNode } from "react";
import { closeDeskPreview, onWorn, requestDeskPreview, wornBy } from "@/godot/bridge";
import { START_YEAR } from "@/shared/types";
import { useStore, type DesignPreview } from "@/state/store";

const PREVIEW_MAX_FPS = 240;
/** ms without a first picture before the older drawing takes its place, and without a later one before it is asked for
 *  again: a slow moment in the city must not put the older drawing up for good. */
const FIRST_WAIT = 30000, WAIT = 15000;
// (Godot turns the building so that az 0 faces its street front: desk_preview.gd _face)
const framed = { el: 0.42, az: 0, zoom: 1, pan: 0 };
/** From the front and a little to its side, and close up on what a step of the design is about. */
const FRONT = { ...framed, el: 0.42, az: 0.42 };
/** Over the roofs of the block, before anything stands there. */
const OVER = { ...framed, el: 0.62, az: 0.42 };
const NEAR: Record<Part, Partial<Camera>> = { street: { el: 0.1, az: 0.3 }, wall: { el: 0.16, az: 0.3 }, top: { el: 0.72, az: 0.42 } };
type Part = "street" | "wall" | "top";
/** `walk`: from the pavement across the street. */
type Camera = typeof framed & { spin: boolean; walk?: boolean };
type Move = (change: Partial<Camera>) => void;
/** What a view shows besides the building, as the player left it. */
let hoodKept = true;
/** ms a new view takes to come round, and what the picture may measure while it moves and once it stands. */
const GLIDE = 420, MOVING = 960, STANDING = 1600;
const ease = (k: number) => 1 - (1 - k) ** 3;

export function SchemeControls({ spin, go, walk, home = framed, children }: { spin: boolean; go: Move; walk?: boolean; home?: Partial<Camera>; children?: ReactNode }) {
  return (
    <div className="btn-row scheme-viewer-acts" style={{ position: "absolute", right: 6, bottom: 6, gap: 4 }} onClick={(e) => e.stopPropagation()}>
      {children}
      <button type="button" className={"btn btn-sm" + (spin ? " btn-on" : "")} onClick={() => go({ spin: !spin })}>{spin ? "Stop" : "Turn"}</button>
      {walk === undefined
        ? <button type="button" className="btn btn-sm" onClick={() => go({ el: 0.06 })}>Street view</button>
        : <button type="button" className={"btn btn-sm" + (walk ? " btn-on" : "")} aria-pressed={walk} title="As you would see it walking past" onClick={() => go(walk ? { ...home, walk: false } : { el: 0.12, az: 0.35, zoom: 1, pan: 0, walk: true, spin: false })}>Street view</button>}
      <button type="button" className="btn btn-sm" onClick={() => go({ el: 1.1, ...(walk !== undefined && { walk: false }) })}>Aerial</button>
      <button type="button" className="btn btn-sm" onClick={() => go({ ...home, ...(walk !== undefined && { walk: false }) })}>Reset view</button>
    </div>
  );
}

interface Props {
  height?: number | string;
  hold?: boolean;
  scheme?: DesignPreview;
  /** a building that stands, with who holds what on its walls */
  leases?: Leases;
  /** the part of a scheme to look at, close up */
  part?: Part;
  /** what the design is called, and a line of your own in place of the building's size */
  title?: string;
  says?: string;
  /** the lot before anything is chosen for it: the room above it (metres), and whether nothing stands on it */
  lot?: number;
  bare?: boolean;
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

export default function NativeSchemeViewer({ height = 300, hold = false, scheme, leases, part, title, says, lot, bare, onFailure }: Props) {
  const p = useStore((s) => scheme ?? s.designPreview);
  const month = useStore((s) => s.game?.month ?? 0);
  const tier = useStore((s) => s.designTier);
  const box = useRef<HTMLDivElement>(null);
  const move = useRef<Move>(() => {});
  const grow = useRef<(by: number) => void>(() => {});
  const [turned, setTurned] = useState(false);
  const [spin, setSpin] = useState(false);
  const [walk, setWalk] = useState(false);
  const [hood, setHoodRaw] = useState(hoodKept);
  const setHood = (on: boolean) => { hoodKept = on; setHoodRaw(on); };
  const [whole, setWhole] = useState(false);         // the player asked for the whole building at a step that looks at a part
  const near = part && !whole && !walk ? part : undefined;
  const plain = !!p?.stands;                          // (the building that stands is shown as it always was)
  const home = plain ? framed : lot !== undefined ? OVER : { ...FRONT, ...(near && NEAR[near]) };
  const image = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  const inputs = useRef({ p, tier, hold, leases, onFailure, near, hood, lot, bare });
  // A job record can reconstruct the same scheme on every parent render. A building that stands looks the same from month
  // to month: only its leases and what it wears (works, empty shops) bring a new picture.
  const look = useSyncExternalStore(onWorn, () => (p?.stands ? wornBy(p.bbl) : ""));
  const signature = JSON.stringify([p, tier, p?.stands ? look : month, leases?.n, leases?.segs, leases?.all, leases?.pick, hood, lot, bare]);
  useLayoutEffect(() => {
    inputs.current = { p, tier, hold, leases, onFailure, near, hood, lot, bare };
  });
  useLayoutEffect(() => { setWhole(false); }, [part, p?.bbl]);
  // each step of the design is looked at where it shows
  useLayoutEffect(() => { if (!plain && lot === undefined) move.current({ ...FRONT, ...(near && NEAR[near]) }); }, [near, plain, lot]);
  useLayoutEffect(() => { setLoaded(false); }, [p?.bbl]);
  useLayoutEffect(() => {
    move.current({});
  }, [signature, hold]);

  useEffect(() => {
    const host = box.current!;
    const camera: Camera = { ...(inputs.current.p?.stands ? framed : inputs.current.lot !== undefined ? OVER : { ...FRONT, ...(inputs.current.near && NEAR[inputs.current.near]) }), spin: false, walk: false };
    let pending = false, dirty = true, stopped = false, first = true;
    // A NEW VIEW COMES ROUND rather than jumping there, and a view that has come to rest is drawn again at its full size
    let glide: { from: Camera; to: Partial<Camera>; at: number } | null = null, rest = 0, sharp = false;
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
      if (!p || (!dirty && !glide && (!camera.spin || hold))) return;
      const wait = last + 1000 / PREVIEW_MAX_FPS - performance.now();
      if (wait <= 0) draw();
      else next = window.setTimeout(draw, Math.ceil(wait));
    };
    const draw = () => {
      next = 0;
      const { p, hold, tier, leases, near, hood, lot, bare } = inputs.current;
      const w = host.clientWidth, h = host.clientHeight;
      if (!p || !w || !h || document.hidden || stopped) return;
      const now = performance.now();
      if (glide) {
        const { from, to, at } = glide, k = Math.min(1, (now - at) / GLIDE);
        for (const q of ["az", "el", "zoom", "pan"] as const) if (to[q] !== undefined) camera[q] = from[q] + (to[q]! - from[q]) * ease(k);
        if (k >= 1) glide = null;
      }
      const scale = Math.min(window.devicePixelRatio || 1, (sharp ? STANDING : MOVING) / Math.max(w, h));
      window.clearTimeout(rest);
      if (!sharp && !p.stands && !camera.spin && !glide && scale < Math.min(window.devicePixelRatio || 1, STANDING / Math.max(w, h)))
        rest = window.setTimeout(() => { sharp = dirty = true; schedule(); }, 260);
      sharp = false;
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
          ...(!p.stands && { part: near, walk: camera.walk, hood }),
          ...(lot !== undefined && { lot, bare }),
          ...(leases && { across: w, down: h, hot: number(hot), pick: number(leases.pick) }),
          ...(at && box && { at: [(at.x - box.left) / box.width, (at.y - box.top) / box.height] }),
        }, (jpeg, { k, same, more }) => {
          if (stopped) return;
          window.clearTimeout(timeout);
          pending = first = false;
          if (!jpeg && !same) return fail();
          // (the block round it is still going up: ask again for the picture with it)
          if (more) window.setTimeout(() => { dirty = true; schedule(); }, 120);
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
      const { az, el, zoom, pan, ...rest } = change, view = { az, el, zoom, pan };
      const moved = !inputs.current.p?.stands && !first && Object.values(view).some((v) => v !== undefined);
      // (the way round is the short one)
      if (moved && az !== undefined) { const turn = 2 * Math.PI; camera.az -= Math.round((camera.az - az) / turn) * turn; }
      Object.assign(camera, moved ? rest : change);
      if (moved) glide = { from: { ...camera }, to: view, at: performance.now() };
      if (change.spin !== undefined) setSpin(change.spin);
      if (change.walk !== undefined) setWalk(change.walk);
      sharp = false;
      dirty = true;
      schedule();
    };
    /** the hand on it: there at once */
    const hand: Move = (change) => { glide = null; Object.assign(camera, change); dirty = true; schedule(); };
    move.current = go;
    const releaseDrag = schemeDrag(host, () => go({ spin: false }), (dx, dy, pan) => {
      if (pan) {
        const delta = 1.3 * dy / (Math.max(1, host.clientHeight) * camera.zoom);
        hand({ pan: Math.max(-0.5, Math.min(0.5, camera.pan + delta)) });
      } else {
        // (at the pavement the hand turns the head: up looks up)
        hand({ az: camera.az - dx * (camera.walk ? 0.004 : 0.008), el: camera.walk ? Math.max(-0.1, Math.min(1.2, camera.el + dy * 0.004)) : Math.max(0.03, Math.min(1.45, camera.el + dy * 0.006)) });
      }
    });
    const zoom = (by: number) => hand({ zoom: Math.max(0.55, Math.min(3.5, camera.zoom * by)) });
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
      window.clearTimeout(rest);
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
          style={{ display: loaded ? "block" : "none", width: "100%", height: "100%", objectFit: "cover" }} />}
        {p && !loaded && <div className="hint" style={{ display: "grid", placeItems: "center", height: "100%", color: "#1e2a33" }}>{bare ? "Drawing the block…" : "Loading"}</div>}
      </div>
      <div className="scheme-viewer-cap" style={{ position: "absolute", left: 0, right: 0, top: 0, padding: "6px 8px", borderRadius: "8px 8px 0 0", color: "#1e2a33", textShadow: "0 0 3px white", pointerEvents: "none",
        background: "rgba(214, 224, 230, 0.88)" }}>
        {title && <b>{title}</b>}
        {says ?? (p ? `${p.floors} floor${p.floors === 1 ? "" : "s"} · ${Math.round(p.floors * 3.55 * 3.281)} ft tall · ${p.stands ? "built" : "opens"} ${year}` : "Choose a use and floors to see the building")}
      </div>
      {leases && loaded && !turned && <div className="pf-3d-hint">Drag to turn · click a floor</div>}
      {/* on a building's page the picture is one of several things: its camera is one button (DECLUTTER.md rule 3) */}
      {leases ? (
        <div style={{ position: "absolute", right: 6, bottom: 6 }} onClick={(e) => e.stopPropagation()}>
          <Menu label="Camera" items={[
            { label: "Zoom in", stay: true, act: () => grow.current(1.25) },
            { label: "Zoom out", stay: true, act: () => grow.current(0.8) },
            { label: "Street view", act: () => move.current({ el: 0.06 }) },
            { label: "Aerial", act: () => move.current({ el: 1.1 }) },
            { label: spin ? "Stop turning" : "Turn", act: () => move.current({ spin: !spin }) },
            { label: "Reset view", act: () => move.current({ ...home }) },
          ]} />
        </div>
      ) : <SchemeControls spin={spin} go={(change) => move.current(change)} walk={plain ? undefined : walk} home={home}>
        {!plain && <>
          {part && !walk && <button type="button" className={"btn btn-sm" + (whole ? "" : " btn-on")} aria-pressed={!whole} title={whole ? "Look closely at what this step changes" : "Back to the whole building"} onClick={() => setWhole(!whole)}>Close up</button>}
          <button type="button" className={"btn btn-sm" + (hood ? " btn-on" : "")} aria-pressed={hood} title={hood ? "Hide the buildings around it" : "Show the buildings around it"} onClick={() => setHood(!hood)}>Context</button>
        </>}
      </SchemeControls>}
    </div>
  );
}
