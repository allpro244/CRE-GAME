// THE MODEL ON THE DESK. While you design a building on the Build desk, this
// is the building — not a sketch of it. The 3D city builds it with the same
// code that will draw it on the map the day it delivers (RealCityLayer.
// schemeModel → buildItem): the elevation, the paint, the style's shape, the
// crown, the roof plant, the shopfronts, standing on its own lot among its
// real neighbours (as plain massing, for scale) under the month's sun. It
// re-draws on every change to the design or the dials. Drag to turn it,
// scroll to zoom; it turns slowly on its own until you take hold of it.
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { viewerCity } from "@/ui/panels/viewerCity";
import { renderWithoutSnow, skyEnvironment, type SchemeModel } from "@/map/real/RealCity";
import { useStore, type DesignPreview } from "@/state/store";
import { START_YEAR } from "@/shared/types";
import { useNativeReads } from "@/state/nativeReads";

const FLOOR_M = 3.55;   // the storey the map draws player stock at (MapView)

interface View { az: number; el: number; dist: number; spin: boolean }

export default function SchemeViewer({ height = 300, hold = false, scheme }: {
  /** pixels, or "100%" to fill the box it is put in */
  height?: number | string;
  /** stand still (no turntable) while something else has the hand: a drag in the drawing beside it */
  hold?: boolean;
  /** the building to show instead of the studio's scheme: a job's, read from its record (file/JobStage.tsx) */
  scheme?: DesignPreview;
}) {
  useNativeReads();
  const kept = useStore((s) => s.designPreview);
  const p = scheme ?? kept;
  const month = useStore((s) => s.game?.month ?? 0);
  const tier = useStore((s) => s.designTier);
  const box = useRef<HTMLDivElement | null>(null);
  const rig = useRef<{
    renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera;
    sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight; skyEnv: THREE.Texture;
    world: THREE.Group; lit: THREE.Group; model: SchemeModel | null; mats: Map<THREE.Material, THREE.Material>;
    view: View; target: THREE.Vector3; dirty: boolean; raf: number;
    /** the building's height the camera was last framed on (m) */
    framedH?: number;
  } | null>(null);
  const [status, setStatus] = useState<"ok" | "nomap" | "nolot" | "nogl">("ok");
  const [spin, setSpin] = useState(true);
  const [built, setBuilt] = useState<{ h: number } | null>(null);
  const held = useRef(hold);
  held.current = hold;

  // the renderer, once
  useEffect(() => {
    // a canvas of its own per mount: a context given up on unmount cannot be
    // had back from the same canvas, and React may mount this twice
    const host = box.current;
    if (!host) return;
    const el = document.createElement("canvas");
    Object.assign(el.style, { display: "block", width: "100%", height: "100%", borderRadius: "8px", cursor: "grab", touchAction: "none" });
    host.appendChild(el);
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true }); } catch { setStatus("nogl"); el.remove(); return; }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // the map's own grade: ACES at the same exposure, so the colours match
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.82;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xc9d6e2);
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture;
    scene.environmentIntensity = 0.5;
    const skyEnv = pm.fromScene(skyEnvironment(), 0.02).texture;
    pm.dispose();
    const camera = new THREE.PerspectiveCamera(32, 1, 1, 6000);
    camera.up.set(0, 0, 1);
    const sun = new THREE.DirectionalLight(0xffffff, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.4;
    const hemi = new THREE.HemisphereLight(0xdfe8f2, 0x8a8170, 1);
    scene.add(sun, sun.target, hemi);
    const world = new THREE.Group();
    const lit = new THREE.Group();
    scene.add(world, lit);
    const r: NonNullable<typeof rig.current> = {
      renderer, scene, camera, sun, hemi, skyEnv, world, lit, model: null, mats: new Map(),
      view: { az: -0.9, el: 0.42, dist: 120, spin: true }, target: new THREE.Vector3(), dirty: true, raf: 0,
    };
    rig.current = r;
    let last = performance.now();
    const frame = (t: number) => {
      r.raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (t - last) / 1000); last = t;
      if (r.view.spin && !held.current) { r.view.az += dt * 0.25; r.dirty = true; }
      if (!r.dirty) return;
      r.dirty = false;
      const w = el.clientWidth, h = el.clientHeight;
      if (w && h && (el.width !== Math.round(w * renderer.getPixelRatio()) || el.height !== Math.round(h * renderer.getPixelRatio()))) {
        renderer.setSize(w, h, false);
        camera.aspect = w / h; camera.updateProjectionMatrix();
      }
      const { az, el: e, dist } = r.view;
      camera.position.set(r.target.x + Math.cos(az) * Math.cos(e) * dist, r.target.y + Math.sin(az) * Math.cos(e) * dist, r.target.z + Math.sin(e) * dist);
      camera.lookAt(r.target);
      renderWithoutSnow(() => renderer.render(scene, camera));
    };
    r.raf = requestAnimationFrame(frame);
    // turn it by hand: drag to orbit, scroll to zoom
    let drag: { x: number; y: number } | null = null;
    const down = (ev: PointerEvent) => { drag = { x: ev.clientX, y: ev.clientY }; el.setPointerCapture(ev.pointerId); r.view.spin = false; setSpin(false); };
    const move = (ev: PointerEvent) => {
      if (!drag) return;
      r.view.az -= (ev.clientX - drag.x) * 0.008;
      r.view.el = Math.max(0.03, Math.min(1.45, r.view.el + (ev.clientY - drag.y) * 0.006));
      drag = { x: ev.clientX, y: ev.clientY }; r.dirty = true;
    };
    const up = () => { drag = null; };
    const wheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const H = r.model?.height ?? 30;
      r.view.dist = Math.max(Math.max(18, H * 0.5), Math.min(Math.max(400, H * 6), r.view.dist * Math.exp(ev.deltaY * 0.0012)));
      r.dirty = true;
    };
    el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    const ro = new ResizeObserver(() => { r.dirty = true; });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(r.raf); ro.disconnect();
      el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
      clearWorld(r.world); clearWorld(r.lit);
      for (const m of r.mats.values()) m.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      el.remove();
      rig.current = null;
    };
  }, []);

  // the building, on every change of design, dials or month
  const sig = p ? JSON.stringify(p) + ":" + month : "";
  useEffect(() => {
    const r = rig.current;
    if (!r) return;
    if (!p) { clearWorld(r.world); r.model = null; setBuilt(null); r.dirty = true; return; }
    let id = 0, tries = 0;
    const build = () => {
      const city = viewerCity();
      if (!city) { setStatus("nomap"); return; }
      const m = city.schemeModel(itemOf(p, month));
      if (!m) {
        // a city still being stood up (the first seconds of a game) is waited for, not blamed on the lot
        if (city.raising && ++tries < 240) { id = window.setTimeout(build, 500); return; }
        setStatus("nolot");
        return;
      }
      setStatus("ok");
      const first = !r.model;
      clearWorld(r.world);
      r.model = m;
      // materials are the map's own; only the ones that reflect the map's sky
      // need this renderer's copy of it
      m.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const src = mesh.material as THREE.Material & { envMap?: THREE.Texture | null };
        if (!src.envMap) return;
        let c = r.mats.get(src);
        if (!c) {
          c = src.clone();
          c.onBeforeCompile = src.onBeforeCompile;
          c.customProgramCacheKey = src.customProgramCacheKey;
          (c as THREE.MeshStandardMaterial).envMap = r.skyEnv;
          r.mats.set(src, c);
        }
        mesh.material = c;
      });
      r.world.add(m.group);
      r.world.add(ground(m));
      // the month's light, as the city has it
      r.sun.color.copy(m.sun.color); r.sun.intensity = m.sun.intensity;
      const span = Math.max(80, m.height * 1.3, ...m.lot.map(([x, y]) => Math.hypot(x, y) * 2.5));
      r.sun.position.copy(m.sun.dir).multiplyScalar(span * 3); r.sun.target.position.set(0, 0, 0);
      const sc = r.sun.shadow.camera;
      sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.near = 1; sc.far = span * 8;
      sc.updateProjectionMatrix();
      r.hemi.color.copy(m.sky.sky); r.hemi.groundColor.copy(m.sky.ground); r.hemi.intensity = m.sky.intensity;
      r.target.set(0, 0, m.height * 0.42);
      // (a box taller than it is wide sees less to either side: stand further back in proportion)
      // FRAMED ON THE BUILDING, and framed again when it changes size by a
      // quarter or more: a 37-floor scheme brought down to 7 floors was left
      // as a speck in the distance the tall one needed (DESIGN_PANEL_PLAN D2)
      const fh = r.framedH ?? 0;
      if (first || !(fh > 0) || Math.abs(m.height - fh) / fh > 0.25) {
        r.view.dist = Math.max(55, m.height * 2.1 + span * 0.6) * Math.max(1, 0.85 / (r.camera.aspect || 1));
        r.framedH = m.height;
      }
      setBuilt({ h: m.height });
      r.dirty = true;
    };
    id = window.setTimeout(build, 120);
    return () => window.clearTimeout(id);
  }, [sig]);   // eslint-disable-line react-hooks/exhaustive-deps

  // the tier picked in the step editor: a lit band round the building at its floors
  const tierKey = tier && built ? `${tier.f0}:${tier.f1}:${built.h}` : "";
  useEffect(() => {
    const r = rig.current;
    if (!r) return;
    clearWorld(r.lit);
    if (tier && r.model) r.lit.add(tierBand(r.model, tier.f0, tier.f1));
    r.dirty = true;
  }, [tierKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  const go = (v: Partial<View>) => {
    const r = rig.current; if (!r) return;
    Object.assign(r.view, v); r.dirty = true;
    if (v.spin !== undefined) setSpin(v.spin);
  };
  const H = built?.h ?? 0;
  const fill = typeof height === "string";
  const year = p?.year ?? START_YEAR + Math.floor(month / 12);
  return (
    <div className="scheme-viewer" style={{ position: "relative", marginBottom: fill ? 0 : 8, height: fill ? height : undefined }}>
      <div ref={box} className="scheme-viewer-canvas" style={{ width: "100%", height: fill ? "100%" : height, borderRadius: 8, background: "#c9d6e2" }} />
      {/* the first model of a studio takes a moment to stand up: say so, on the sky it will stand in */}
      {status === "ok" && p && !built && (
        <div className="hint" style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#1e2a33", pointerEvents: "none" }}>Raising the building…</div>
      )}
      {status !== "ok" && (
        <div className="hint" style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 16 }}>
          {status === "nomap" ? "The 3D model needs the city map to be showing." : status === "nolot" ? "No lot outline to stand the model on." : "3D is not available in this browser."}
        </div>
      )}
      <div style={{ position: "absolute", left: 8, top: 6, fontSize: 11, color: "#1e2a33", textShadow: "0 0 3px rgba(255,255,255,0.9)" }}>
        {p ? `${p.floors} floor${p.floors === 1 ? "" : "s"} · ${Math.round(H || p.floors * FLOOR_M)} m · delivers ${year}` : "Choose a use and floors to see the building"}
      </div>
      <div className="btn-row" style={{ position: "absolute", right: 6, bottom: 6, gap: 4 }}>
        <button type="button" className={"btn btn-sm" + (spin ? " btn-on" : "")} title="Turntable" onClick={() => go({ spin: !spin })}>{spin ? "■" : "▶"}</button>
        <button type="button" className="btn btn-sm" title="From the street" onClick={() => go({ el: 0.06 })}>Street</button>
        <button type="button" className="btn btn-sm" title="From above" onClick={() => go({ el: 1.1 })}>Aerial</button>
        <button type="button" className="btn btn-sm" title="Back to the framed view" onClick={() => go({ el: 0.42, az: -0.9 })}>Reset</button>
      </div>
    </div>
  );
}

/** The desk's preview as the item the map draws at delivery (MapView builds the same). */
function itemOf(p: DesignPreview, month: number) {
  return {
    bbl: p.bbl, cls: p.cls ?? p.use, heightM: p.floors * FLOOR_M, floors: p.floors, construction: false,
    cov: p.cov, year: p.year ?? START_YEAR + Math.floor(month / 12), design: p.design, shops: p.shops,
  };
}

/** A tier of the building, lit: a glass sleeve a little proud of its walls,
 *  with bright edges top and bottom, from its first floor to its last. */
function tierBand(m: SchemeModel, f0: number, f1: number): THREE.Group {
  const g = new THREE.Group();
  g.userData.ownsMaterials = true;
  const z0 = m.height * f0, z1 = m.height * f1;
  // the building's own walls at this height: its cross-sections a quarter,
  // half and three quarters up the tier, cut from the triangles themselves (a
  // box per mesh would give an upper tier the base's width, and a plain block
  // has no vertex inside the band at all)
  const pts: [number, number][] = [];
  const planes = [0.25, 0.5, 0.75].map((t) => z0 + (z1 - z0) * t);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), q = new THREE.Vector3();
  const cut = (p: THREE.Vector3, r: THREE.Vector3) => {
    for (const z of planes) {
      if ((p.z - z) * (r.z - z) > 0 || p.z === r.z) continue;
      q.copy(p).lerp(r, (z - p.z) / (r.z - p.z));
      pts.push([q.x, q.y]);
    }
  };
  m.group.updateMatrixWorld(true);
  m.group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    const pos = mesh.geometry.getAttribute("position"), idx = mesh.geometry.getIndex();
    if (!pos) return;
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      const [i0, i1, i2] = idx ? [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)] : [i, i + 1, i + 2];
      a.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);
      cut(a, b); cut(b, c); cut(c, a);
    }
  });
  if (pts.length < 3) return g;
  // the tightest box round the cut, turned to the building's own walls
  let best = { area: Infinity, ang: 0, x0: 0, x1: 0, y0: 0, y1: 0 };
  for (let k = 0; k < 90; k += 2) {
    const ang = (k * Math.PI) / 180, c = Math.cos(ang), s = Math.sin(ang);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of pts) {
      const u = x * c + y * s, w = -x * s + y * c;
      if (u < x0) x0 = u; if (u > x1) x1 = u; if (w < y0) y0 = w; if (w > y1) y1 = w;
    }
    const area = (x1 - x0) * (y1 - y0);
    if (area < best.area) best = { area, ang, x0, x1, y0, y1 };
  }
  const pad = 0.8, w = best.x1 - best.x0 + pad * 2, d = best.y1 - best.y0 + pad * 2, h = Math.max(0.5, z1 - z0);
  const mu = (best.x0 + best.x1) / 2, mw = (best.y0 + best.y1) / 2;
  const cx = mu * Math.cos(best.ang) - mw * Math.sin(best.ang), cy = mu * Math.sin(best.ang) + mw * Math.cos(best.ang);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(w, d, h),
    new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.16, depthWrite: false }));
  glass.position.set(cx, cy, z0 + h / 2);
  glass.rotation.z = best.ang;
  glass.renderOrder = 10;
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(glass.geometry),
    new THREE.LineBasicMaterial({ color: 0xff9a1f, transparent: true, opacity: 0.95, depthTest: false }));
  edges.position.copy(glass.position);
  edges.rotation.z = best.ang;
  edges.renderOrder = 11;
  g.add(glass, edges);
  return g;
}

/** The lot in paving on a field of asphalt, and the neighbours as white massing, as an architect's model shows a site. */
function ground(m: SchemeModel): THREE.Group {
  const g = new THREE.Group();
  const road = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshStandardMaterial({ color: 0x6b6d70, roughness: 0.95 }));
  road.receiveShadow = true;
  g.add(road);
  if (m.lot.length >= 3) {
    const lot = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(m.lot.map(([x, y]) => new THREE.Vector2(x, y)))),
      new THREE.MeshStandardMaterial({ color: 0xc8c3b6, roughness: 0.9 }));
    lot.position.z = 0.05; lot.receiveShadow = true;
    g.add(lot);
  }
  const mass = new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.9 });
  for (const n of m.neighbours) {
    if (n.ring.length < 3 || !(n.h > 0)) continue;
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(n.ring.map(([x, y]) => new THREE.Vector2(x, y))), { depth: n.h, bevelEnabled: false });
    const mesh = new THREE.Mesh(geo, mass);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
  }
  g.userData.ownsMaterials = true;
  return g;
}

/** Take the last model down: its own geometry goes, the map's materials and shared prop geometry stay. */
export function clearWorld(world: THREE.Group) {
  for (const c of [...world.children]) {
    world.remove(c);
    const own = c.userData.ownsMaterials === true;
    c.traverse((o) => {
      const mesh = o as THREE.Mesh & { isInstancedMesh?: boolean };
      if (!mesh.isMesh && !(o as THREE.LineSegments).isLineSegments) return;
      if (mesh.isInstancedMesh) (mesh as unknown as THREE.InstancedMesh).dispose();
      else mesh.geometry.dispose();
      if (own) (mesh.material as THREE.Material).dispose();
    });
  }
}
