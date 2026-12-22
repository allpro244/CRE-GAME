// THE BUILDING ITSELF. Not a diagram of it: the very walls, roof, crown and
// shopfronts the map draws for this deed (RealCityLayer.standingModel lifts
// them out of the city), standing on its lot among its neighbours under the
// month's sun. Drag to turn it, scroll or +/− to zoom.
//
// The leases are laid on the building's own walls. The same geometry is drawn
// a second time with a shader that reads a small table (one row per floor, 256
// columns along the building's length) of what holds each piece of each floor,
// so the colours follow the building's shape whatever that shape is: a
// setback, a wedge, a tower on a podium. A hit on a wall is read back through
// the same table, so hover and click land on the lease the colour shows.
//
// Nothing here is computed about the property: the floors, the leases and the
// empty space are the file's one read (read.ts).
import { useEffect, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { viewerCity, viewerCityPossible } from "@/ui/panels/viewerCity";
import { afterPaint } from "@/ui/afterPaint";
import { renderWithoutSnow, skyEnvironment, type SchemeModel } from "@/map/real/RealCity";
import { clearWorld } from "@/ui/panels/SchemeViewer";
import { CLASS_COLOR } from "@/data/types";
import { FLAT_LET, tenantFill } from "./colors";
import type { FileRead, Lens, Pick, Seg } from "./read";
import { pickKey } from "./Cutaway";
import { useNativeReads } from "@/state/nativeReads";

/** Can this page draw the real building? (Only once the map's 3D city is up.) */
export const canShowBuilding = viewerCityPossible;

const COLS = 256;
// what a piece of a floor is, as the shader reads it
const K_NONE = 0, K_LET = 1, K_VACANT = 2, K_TURNING = 3, K_DEAD = 4, K_GONE = 5, K_FLAT_EMPTY = 6;

interface View { az: number; el: number; dist: number; spin: boolean }
interface Rig {
  renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight; skyEnv: THREE.Texture;
  world: THREE.Group; model: (SchemeModel & { wallTop: number }) | null;
  mats: Map<THREE.Material, THREE.Material>;
  skin: THREE.ShaderMaterial; skins: THREE.Mesh[];
  col: THREE.DataTexture | null; kind: THREE.DataTexture | null; keys: (string | null)[];
  floors: number; t0: number; tLen: number; ax: THREE.Vector2; bbl: string;
  view: View; home: View; target: THREE.Vector3; dirty: boolean; raf: number;
  /** the model whose shaders the graphics driver is still building: nothing is drawn until it has them */
  compiling: THREE.Object3D | null;
  ground: { road: THREE.MeshStandardMaterial; lot: THREE.MeshStandardMaterial; mass: { mat: THREE.MeshStandardMaterial; x: number; y: number }[] } | null;
}

const hex = (c: string): [number, number, number] => {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const VERT = /* glsl */`
varying vec3 vW; varying vec3 vN;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
// The table is read by where the fragment is in the building: its height picks
// the floor, its place along the building's long axis picks the column.
const FRAG = /* glsl */`
uniform sampler2D tCol; uniform sampler2D tKind;
uniform float uFh, uFloors, uTop, uT0, uTLen, uShow, uPicked, uPx;
uniform vec2 uAx; uniform vec3 uLine, uPale;
varying vec3 vW; varying vec3 vN;
void main() {
  if (vW.z > uTop + 0.4) discard;
  float fz = clamp((vW.z - 0.05) / uFh, 0.0, uFloors - 0.001);
  float t = clamp((dot(vW.xy, uAx) - uT0) / uTLen, 0.0, 0.9999);
  vec2 uv = vec2(t, (floor(fz) + 0.5) / uFloors);
  vec4 c = texture2D(tCol, uv);
  vec4 k = texture2D(tKind, uv);
  float kind = floor(k.r * 255.0 + 0.5);
  float lit = k.g;
  if (kind < 0.5) discard;
  bool flat_ = abs(vN.z) > 0.7;
  // the hatch is drawn on the screen, as on a drawing: the same weight near or far
  vec2 px = gl_FragCoord.xy / uPx;
  float d1 = abs(fract((px.x + px.y) / 8.0) - 0.5) * 2.0;
  float d2 = abs(fract((px.x - px.y) / 8.0) - 0.5) * 2.0;
  float h1 = smoothstep(0.70, 0.84, d1), h2 = smoothstep(0.70, 0.84, d2);
  vec3 col = c.rgb; float a = flat_ ? 0.40 : 0.52;
  if (kind > 1.5 && kind < 2.5) { col = mix(uPale, uLine, h1); a = mix(0.5, 0.9, h1); }
  else if (kind < 3.5 && kind > 2.5) { col = mix(uPale, c.rgb, max(h1, h2)); a = mix(0.62, 0.95, max(h1, h2)); }
  else if (kind < 4.5 && kind > 3.5) { col = mix(uPale, uLine, h1 * h2); a = mix(0.62, 0.95, h1 * h2); }
  else if (kind < 5.5 && kind > 4.5) { col = mix(uPale, c.rgb, h1); a = mix(0.55, 0.95, h1); }
  else if (kind > 5.5) { col = uPale; a = 0.8; }
  // the floors, ruled on the walls
  if (!flat_) {
    float e = fract(fz);
    float dz = min(e, 1.0 - e) * uFh;
    float rule = 1.0 - smoothstep(0.05, 0.16, dz);
    // (not along the kerb or the parapet: those are the building's own lines)
    if ((fz < 0.5) || (fz > uFloors - 0.5)) rule = 0.0;
    col = mix(col, col * 0.4, rule * 0.85);
    a = max(a, rule * 0.8);
  }
  // the skin alone shows nothing but the piece under the pointer or picked
  float on = uShow;
  if (lit > 0.25) { on = 1.0; col = mix(col, vec3(1.0), 0.12); a = min(0.97, a + (lit > 0.75 ? 0.26 : 0.2)); }
  else if (uPicked > 0.5) a *= 0.55;
  if (on < 0.5) discard;
  gl_FragColor = vec4(col, a);
}`;

export interface ViewerProps {
  f: FileRead; lens: Lens; asOf: number | null; pick: Pick | null;
  /** the leases laid on the walls, or the skin alone */
  leases: boolean;
  /** the file tells the viewer what is lit from elsewhere (the roster, the calendar) */
  hotSink: MutableRefObject<((k: string | null) => void) | null>;
  /** no model could be had (the map is still building, no lot outline, no WebGL) */
  onFail: () => void;
}

export default function BuildingViewer({ f, lens, asOf, pick, leases, hotSink, onFail }: ViewerProps) {
  useNativeReads();
  const box = useRef<HTMLDivElement | null>(null);
  const rig = useRef<Rig | null>(null);
  const [spin, setSpin] = useState(false);
  const [ready, setReady] = useState(false);
  const [turned, setTurned] = useState(false);
  const hot = useRef<string | null>(null);
  const live = useRef({ f, lens, asOf, pick, leases });
  live.current = { f, lens, asOf, pick, leases };
  const fail = useRef(onFail);
  fail.current = onFail;

  // THE TABLE: what holds each piece of each floor, in the lens's colours.
  const paint = () => {
    const r = rig.current;
    if (!r || !r.model) return;
    const { f, lens, asOf, pick, leases } = live.current;
    const n = Math.max(1, f.floors.length);
    if (!r.col || r.floors !== n) {
      r.col?.dispose(); r.kind?.dispose();
      r.col = new THREE.DataTexture(new Uint8Array(COLS * n * 4), COLS, n, THREE.RGBAFormat);
      r.kind = new THREE.DataTexture(new Uint8Array(COLS * n * 4), COLS, n, THREE.RGBAFormat);
      for (const t of [r.col, r.kind]) { t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
      r.floors = n;
      r.keys = new Array(COLS * n).fill(null);
      r.skin.uniforms.tCol.value = r.col; r.skin.uniforms.tKind.value = r.kind;
    }
    const col = r.col.image.data as Uint8Array, kind = r.kind!.image.data as Uint8Array;
    const pk = pickKey(pick), hk = hot.current;
    const byIdx = new Map(f.tenants.map((x) => [x.idx, x]));
    const put = (row: number, c0: number, c1: number, rgb: [number, number, number], k: number, key: string | null) => {
      const lit = key !== null && key === pk ? 255 : key !== null && key === hk ? 128 : 0;
      for (let c = c0; c < c1; c++) {
        const o = (row * COLS + c) * 4;
        col[o] = rgb[0]; col[o + 1] = rgb[1]; col[o + 2] = rgb[2]; col[o + 3] = 255;
        kind[o] = k; kind[o + 1] = lit; kind[o + 3] = 255;
        r.keys[row * COLS + c] = key;
      }
    };
    f.floors.forEach((fl, row) => {
      let x = 0;
      fl.segs.forEach((s: Seg, j) => {
        const c0 = Math.round(x * COLS);
        x += s.w;
        const c1 = j === fl.segs.length - 1 ? COLS : Math.round(x * COLS);
        if (c1 <= c0) return;
        if (s.kind === "tenant") {
          const t = byIdx.get(s.idx!);
          if (!t) return put(row, c0, c1, [0, 0, 0], K_NONE, null);
          const gone = asOf !== null && t.t.endM <= asOf;
          put(row, c0, c1, hex(tenantFill(lens, t)), gone ? K_GONE : K_LET, `t${s.idx}`);
        } else if (s.kind === "flats") {
          const cells = s.cells && s.cells.length ? s.cells : null;
          const flat = hex(FLAT_LET);
          if (cells) {
            for (let c = c0; c < c1; c++) {
              const i = Math.min(cells.length - 1, Math.floor(((c - c0) / (c1 - c0)) * cells.length));
              put(row, c, c + 1, flat, cells[i] ? K_LET : K_FLAT_EMPTY, "flats");
            }
          } else {
            const cut = c0 + Math.round((c1 - c0) * Math.max(0, Math.min(1, s.let ?? 1)));
            put(row, c0, cut, flat, K_LET, "flats");
            put(row, cut, c1, flat, K_FLAT_EMPTY, "flats");
          }
        } else {
          const rgb = hex(CLASS_COLOR[s.use as "office"] ?? CLASS_COLOR.office);
          put(row, c0, c1, rgb, s.kind === "vacant" ? K_VACANT : s.kind === "turning" ? K_TURNING : K_DEAD, `v:${s.use}`);
        }
      });
      if (!fl.segs.length) put(row, 0, COLS, [0, 0, 0], K_NONE, null);
    });
    r.col.needsUpdate = true; r.kind!.needsUpdate = true;
    const u = r.skin.uniforms;
    u.uFloors.value = n; u.uTop.value = r.model.wallTop; u.uFh.value = r.model.wallTop / n;
    u.uShow.value = leases ? 1 : 0; u.uPicked.value = pk ? 1 : 0;
    r.dirty = true;
  };
  const paintRef = useRef(paint);
  paintRef.current = paint;

  // the page's colours: the sky and the site model follow the theme
  const theme = () => {
    const r = rig.current, el = box.current;
    if (!r || !el) return;
    const cs = getComputedStyle(el);
    const v = (name: string, d: string) => new THREE.Color(cs.getPropertyValue(name).trim() || d);
    const sky = v("--pf-sky", "#dfe6ec");
    r.scene.background = sky;
    (r.scene.fog as THREE.Fog).color.copy(sky);
    r.ground?.road.color.copy(v("--pf-3d-road", "#b9b6ad"));
    r.ground?.lot.color.copy(v("--pf-3d-lot", "#d6d1c4"));
    const massC = v("--pf-3d-mass", "#eceae4");
    for (const n of r.ground?.mass ?? []) n.mat.color.copy(massC);
    r.skin.uniforms.uLine.value.copy(v("--pf-3d-line", "#5f5846")).convertLinearToSRGB();
    r.skin.uniforms.uPale.value.copy(v("--pf-3d-pale", "#f6f2e6")).convertLinearToSRGB();
    r.dirty = true;
  };

  // the renderer, once, and after the file it stands in has been drawn: React runs a click's effects before the
  // screen is painted, so starting it in one held the whole file back
  const [on, setOn] = useState(false);
  useEffect(() => {
    let stop: (() => void) | undefined;
    const cancel = afterPaint(() => { stop = start(); setOn(!!stop); });
    return () => { cancel(); stop?.(); };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const start = (): (() => void) | undefined => {
    const host = box.current;
    if (!host) return;
    const el = document.createElement("canvas");
    el.className = "pf-3d-canvas";
    host.appendChild(el);
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true }); } catch { el.remove(); fail.current(); return; }
    // (reading a shader's log back waits for the driver to finish it, on the page's thread)
    renderer.debug.checkShaderErrors = import.meta.env.DEV;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // the map's own grade, so the building is the colour it is on the map
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.82;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xdfe6ec, 400, 2400);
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
    scene.add(world);
    const skin = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: false,
      polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -3,
      uniforms: {
        tCol: { value: null }, tKind: { value: null }, uFh: { value: 3.5 }, uFloors: { value: 1 }, uTop: { value: 10 },
        uT0: { value: 0 }, uTLen: { value: 1 }, uShow: { value: 1 }, uPicked: { value: 0 }, uPx: { value: renderer.getPixelRatio() }, uAx: { value: new THREE.Vector2(1, 0) },
        uLine: { value: new THREE.Color("#5f5846") }, uPale: { value: new THREE.Color("#f6f2e6") },
      },
    });
    const home: View = { az: -0.9, el: 0.42, dist: 120, spin: false };
    const r: Rig = {
      renderer, scene, camera, sun, hemi, skyEnv, world, model: null, mats: new Map(), skin, skins: [],
      col: null, kind: null, keys: [], floors: 0, t0: 0, tLen: 1, ax: new THREE.Vector2(1, 0), bbl: "",
      view: { ...home }, home, target: new THREE.Vector3(), dirty: true, raf: 0, compiling: null, ground: null,
    };
    rig.current = r;
    let last = performance.now();
    const frame = (t: number) => {
      r.raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (t - last) / 1000); last = t;
      if (r.view.spin) { r.view.az += dt * 0.25; r.dirty = true; }
      if (!r.dirty || r.compiling) return;
      r.dirty = false;
      const w = el.clientWidth, h = el.clientHeight;
      if (w && h && (el.width !== Math.round(w * renderer.getPixelRatio()) || el.height !== Math.round(h * renderer.getPixelRatio()))) {
        renderer.setSize(w, h, false);
        camera.aspect = w / h; camera.updateProjectionMatrix();
      }
      const { az, el: e, dist } = r.view;
      camera.position.set(r.target.x + Math.cos(az) * Math.cos(e) * dist, r.target.y + Math.sin(az) * Math.cos(e) * dist, r.target.z + Math.sin(e) * dist);
      camera.lookAt(r.target);
      // THE NEIGHBOURS STAND BACK. One behind the building is solid massing; one
      // that would stand between you and the building thins to a ghost.
      const lowness = 1 - Math.min(1, Math.max(0, (e - 0.85) / 0.45));
      for (const n of r.ground?.mass ?? []) {
        const front = Math.cos(az) * n.x + Math.sin(az) * n.y;
        const k = Math.min(1, Math.max(0, (front + 0.3) / 0.5)) * lowness;
        n.mat.opacity = 0.92 - 0.86 * k * k * (3 - 2 * k);
      }
      renderWithoutSnow(() => renderer.render(scene, camera));
    };
    r.raf = requestAnimationFrame(frame);

    // WHAT IS UNDER THE POINTER. A ray into the building's own walls; where it
    // lands is read through the table the colours came from.
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    const keyAt = (ev: PointerEvent | MouseEvent): string | null => {
      if (!r.model || !r.skins.length) return null;
      const b = el.getBoundingClientRect();
      ndc.set(((ev.clientX - b.left) / b.width) * 2 - 1, -((ev.clientY - b.top) / b.height) * 2 + 1);
      camera.updateMatrixWorld();
      ray.setFromCamera(ndc, camera);
      const fh = r.model.wallTop / Math.max(1, r.floors);
      for (const hit of ray.intersectObjects(r.skins, false)) {
        const p = hit.point;
        if (p.z > r.model.wallTop + 0.4) continue;
        const row = Math.max(0, Math.min(r.floors - 1, Math.floor((p.z - 0.05) / fh)));
        const t = Math.max(0, Math.min(0.9999, (p.x * r.ax.x + p.y * r.ax.y - r.t0) / r.tLen));
        return r.keys[row * COLS + Math.floor(t * COLS)] ?? null;
      }
      return null;
    };
    // drag to turn; a press that does not travel is a click on what it is over
    let drag: { x: number; y: number; far: number } | null = null;
    let active = false, moved = false, queued: PointerEvent | null = null, pickRaf = 0;
    const setKey = (k: string | null, at?: { clientX: number; clientY: number }) => {
      const was = el.dataset.k ?? null;
      if (k) el.dataset.k = k; else delete el.dataset.k;
      el.style.cursor = drag ? "grabbing" : k ? "pointer" : "grab";
      // the file reads what is lit off the element under the pointer: tell it the answer changed
      if (at && was !== k) el.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: at.clientX, clientY: at.clientY }));
    };
    const down = (ev: PointerEvent) => {
      if (ev.button !== 0) return;
      drag = { x: ev.clientX, y: ev.clientY, far: 0 }; moved = false; active = true;
      el.setPointerCapture(ev.pointerId);
      if (r.view.spin) { r.view.spin = false; setSpin(false); }
    };
    const move = (ev: PointerEvent) => {
      if (drag) {
        const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
        drag.far += Math.abs(dx) + Math.abs(dy);
        if (drag.far > 4) {
          if (!moved) { moved = true; setTurned(true); setKey(null, ev); el.style.cursor = "grabbing"; }
          r.view.az -= dx * 0.008;
          r.view.el = Math.max(0.03, Math.min(1.45, r.view.el + dy * 0.006));
          r.dirty = true;
        }
        drag.x = ev.clientX; drag.y = ev.clientY;
        return;
      }
      // one ray a frame, however fast the pointer moves
      queued = ev;
      if (!pickRaf) pickRaf = requestAnimationFrame(() => { pickRaf = 0; if (queued && !drag) setKey(keyAt(queued), queued); });
    };
    const up = (ev: PointerEvent) => {
      if (drag && !moved) setKey(keyAt(ev));   // the click that follows reads this
      drag = null;
      if (moved) el.style.cursor = "grab";
    };
    const click = (ev: MouseEvent) => { if (moved) { ev.stopPropagation(); moved = false; } };
    const leave = () => { active = false; if (!drag) setKey(null); };
    const zoom = (k: number) => {
      const H = r.model?.height ?? 30;
      r.view.dist = Math.max(Math.max(18, H * 0.5), Math.min(Math.max(400, H * 6), r.view.dist * k));
      r.dirty = true;
    };
    // the wheel belongs to the page until the building has been taken hold of
    const wheel = (ev: WheelEvent) => {
      if (!active && !ev.ctrlKey) return;
      ev.preventDefault();
      zoom(Math.exp(ev.deltaY * 0.0012));
    };
    el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", leave); el.addEventListener("click", click);
    el.addEventListener("wheel", wheel, { passive: false });
    (el as unknown as { __zoom: (k: number) => void }).__zoom = zoom;
    const ro = new ResizeObserver(() => { r.dirty = true; });
    ro.observe(el);
    // the theme can change under an open file
    const mo = new MutationObserver(() => theme());
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onMq = () => theme();
    mq.addEventListener("change", onMq);
    return () => {
      cancelAnimationFrame(r.raf); cancelAnimationFrame(pickRaf); ro.disconnect(); mo.disconnect(); mq.removeEventListener("change", onMq);
      el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
      el.removeEventListener("pointerleave", leave); el.removeEventListener("click", click);
      el.removeEventListener("wheel", wheel);
      r.compiling = null;
      clearWorld(r.world);
      for (const m of r.mats.values()) m.dispose();
      r.col?.dispose(); r.kind?.dispose(); skin.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      el.remove();
      rig.current = null;
      // the closed viewer outlives its panel (its canvas, the map's shared materials): it must not hold the panel's game
      fail.current = () => {};
    };
  };

  // THE BUILDING, when it is a different building (or has been rebuilt, or a year's weather has passed over it)
  const sig = `${f.bbl}:${f.rec.class}:${f.rec.floors}:${Math.round(f.rec.bldgArea)}:${Math.floor(f.month / 12)}`;
  useEffect(() => {
    const r = rig.current;
    if (!r) return;
    let tries = 0, id = 0;
    const build = () => {
      const city = viewerCity();
      const m = city?.standingModel(f.bbl) ?? null;
      if (!m) {
        // a city still being stood up (a fresh game, a delivery) is waited for; a lot it cannot stand up is not
        if (city && (city.raising ? ++tries < 400 : ++tries < 6)) { id = window.setTimeout(build, 500); return; }
        fail.current();
        return;
      }
      // a different building is framed afresh; the same one a year on keeps the view it was turned to
      const first = r.bbl !== f.bbl;
      r.bbl = f.bbl;
      clearWorld(r.world);
      r.model = m;
      r.skins = [];
      // the map's own materials; the ones that mirror the map's sky need this renderer's copy of it
      const walls: THREE.Mesh[] = [];
      m.group.traverse((o) => {
        const mesh = o as THREE.Mesh & { isInstancedMesh?: boolean };
        if (!mesh.isMesh) return;
        const buf = mesh.userData.buf as string | undefined;
        if (buf && !mesh.isInstancedMesh && buf !== "contact" && !buf.startsWith("lot:")) walls.push(mesh);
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
      m.group.updateMatrixWorld(true);
      // the same walls again, to carry the leases
      for (const w of walls) {
        const s = new THREE.Mesh(w.geometry, r.skin);
        s.matrixAutoUpdate = false; s.matrix.copy(w.matrix);
        s.renderOrder = 3;
        w.parent!.add(s);
        r.skins.push(s);
      }
      m.group.updateMatrixWorld(true);
      // the building's long axis and its reach along it, from its own walls
      const pts: number[] = [];
      const v = new THREE.Vector3();
      for (const w of walls) {
        if (!(w.userData.buf as string).startsWith("w:")) continue;
        const pos = w.geometry.getAttribute("position") as THREE.BufferAttribute;
        const step = Math.max(1, Math.floor(pos.count / 3000));
        for (let i = 0; i < pos.count; i += step) { v.fromBufferAttribute(pos, i).applyMatrix4(w.matrixWorld); pts.push(v.x, v.y); }
      }
      if (pts.length < 6) for (const [x, y] of m.lot) pts.push(x, y);
      let mx = 0, my = 0;
      const np = pts.length / 2;
      for (let i = 0; i < pts.length; i += 2) { mx += pts[i] / np; my += pts[i + 1] / np; }
      let sxx = 0, sxy = 0, syy = 0;
      for (let i = 0; i < pts.length; i += 2) { const dx = pts[i] - mx, dy = pts[i + 1] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
      const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      r.ax.set(Math.cos(th), Math.sin(th));
      // (and its own middle: a building need not stand in the middle of its lot)
      let lo = Infinity, hi = -Infinity, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < pts.length; i += 2) {
        const t = pts[i] * r.ax.x + pts[i + 1] * r.ax.y;
        if (t < lo) lo = t; if (t > hi) hi = t;
        x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]);
      }
      const midX = (x0 + x1) / 2, midY = (y0 + y1) / 2;
      let rad = 0;
      for (let i = 0; i < pts.length; i += 2) rad = Math.max(rad, Math.hypot(pts[i] - midX, pts[i + 1] - midY));
      r.t0 = lo; r.tLen = Math.max(0.5, hi - lo);
      r.skin.uniforms.uAx.value.copy(r.ax); r.skin.uniforms.uT0.value = r.t0; r.skin.uniforms.uTLen.value = r.tLen;

      // the site: paving, the lot, the neighbours as plain massing
      const g = new THREE.Group();
      const road = new THREE.MeshStandardMaterial({ roughness: 0.95 });
      const lotM = new THREE.MeshStandardMaterial({ roughness: 0.9 });
      const mass: { mat: THREE.MeshStandardMaterial; x: number; y: number }[] = [];
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), road);
      plane.receiveShadow = true;
      g.add(plane);
      if (m.lot.length >= 3) {
        const lot = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(m.lot.map(([x, y]) => new THREE.Vector2(x, y)))), lotM);
        lot.position.z = 0.05; lot.receiveShadow = true;
        g.add(lot);
      }
      for (const nb of m.neighbours) {
        if (nb.ring.length < 3 || !(nb.h > 0)) continue;
        let nx = 0, ny = 0;
        for (const [x, y] of nb.ring) { nx += x / nb.ring.length; ny += y / nb.ring.length; }
        // (about its own middle, so the far ones are drawn before the near ones)
        const geo = new THREE.ExtrudeGeometry(new THREE.Shape(nb.ring.map(([x, y]) => new THREE.Vector2(x - nx, y - ny))), { depth: nb.h, bevelEnabled: false });
        const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, transparent: true, opacity: 0.9 });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(nx, ny, 0);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.renderOrder = 5;
        g.add(mesh);
        const d = Math.hypot(nx - midX, ny - midY) || 1;
        mass.push({ mat, x: (nx - midX) / d, y: (ny - midY) / d });
      }
      g.userData.ownsMaterials = true;
      r.world.add(g);
      r.ground = { road, lot: lotM, mass };

      // the month's light, as the city has it
      r.sun.color.copy(m.sun.color); r.sun.intensity = m.sun.intensity;
      const span = Math.max(80, m.height * 1.3, rad * 2.5);
      r.sun.position.copy(m.sun.dir).multiplyScalar(span * 3); r.sun.target.position.set(0, 0, 0);
      const sc = r.sun.shadow.camera;
      sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.near = 1; sc.far = span * 8;
      sc.updateProjectionMatrix();
      r.hemi.color.copy(m.sky.sky); r.hemi.groundColor.copy(m.sky.ground); r.hemi.intensity = m.sky.intensity;
      r.target.set(midX, midY, m.height * 0.45);
      if (first) {
        // stand where the building shows best: the side least hidden by its neighbours, the lit side if it is a tie
        let best = -0.9, bestScore = Infinity;
        for (let i = 0; i < 24; i++) {
          const az = (i / 24) * Math.PI * 2 - Math.PI;
          const cx = Math.cos(az), cy = Math.sin(az);
          let score = 0;
          for (const nb of m.neighbours) {
            let nx = 0, ny = 0;
            for (const [x, y] of nb.ring) { nx += x / nb.ring.length; ny += y / nb.ring.length; }
            const d = Math.hypot(nx - midX, ny - midY) || 1;
            const facing = ((nx - midX) * cx + (ny - midY) * cy) / d;
            if (facing > 0.6) score += (facing - 0.6) * Math.min(2, nb.h / Math.max(8, m.height)) * (60 / Math.max(20, d));
          }
          score -= 0.25 * (cx * m.sun.dir.x + cy * m.sun.dir.y);
          // a view square on to the long side shows the most leases
          score -= 0.2 * Math.abs(cx * -r.ax.y + cy * r.ax.x);
          if (score < bestScore - 1e-6) { bestScore = score; best = az; }
        }
        // a quarter turn off square, so two sides show
        // far enough to hold the whole building, whichever way the stage is shaped
        const el = r.renderer.domElement;
        const aspect = el.clientWidth && el.clientHeight ? el.clientWidth / el.clientHeight : 1.3;
        const half = (16 * Math.PI) / 180;
        const fit = Math.min(half, Math.atan(Math.tan(half) * aspect));
        const dist = Math.max(40, (Math.hypot(rad, m.height * 0.55) / Math.sin(fit)) * 1.04);
        r.home = { az: best + 0.42, el: 0.36, dist, spin: false };
        r.view = { ...r.home };
      }
      (r.scene.fog as THREE.Fog).near = r.view.dist * 2.2; (r.scene.fog as THREE.Fog).far = Math.max(1400, r.view.dist * 9);
      theme();
      paintRef.current();
      // the driver builds the shaders beside the page; the first frame waits for them, the page does not
      r.compiling = m.group;
      void r.renderer.compileAsync(r.scene, r.camera).catch(() => {}).then(() => {
        if (r.compiling !== m.group) return;   // (another building since, or the file is shut)
        r.compiling = null; r.dirty = true;
        setReady(true);
      });
    };
    id = window.setTimeout(build, 30);
    return () => window.clearTimeout(id);
  }, [sig, on]);   // eslint-disable-line react-hooks/exhaustive-deps

  // the leases, on any change to what the file reads or how it is coloured
  useEffect(() => { paintRef.current(); }, [f, lens, asOf, pick, leases, ready]);

  // lit from elsewhere on the file: the roster, the calendar
  useEffect(() => {
    hotSink.current = (k) => { if (hot.current !== k) { hot.current = k; paintRef.current(); } };
    return () => { hotSink.current = null; };
  }, [hotSink]);

  const go = (v: Partial<View>) => {
    const r = rig.current; if (!r) return;
    Object.assign(r.view, v); r.dirty = true;
    if (v.spin !== undefined) setSpin(v.spin);
  };
  const zoom = (k: number) => (box.current?.querySelector("canvas") as unknown as { __zoom?: (k: number) => void } | null)?.__zoom?.(k);
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return (
    <div className={"pf-3d" + (ready ? " is-up" : "")} ref={box}>
      {!ready && <div className="pf-3d-wait">Raising the building…</div>}
      {ready && !turned && <div className="pf-3d-hint">Drag to turn · click a floor</div>}
      <div className="pf-3d-ctl" onClick={stop}>
        <button type="button" className="btn btn-sm" title="Closer" aria-label="Zoom in" onClick={() => zoom(0.8)}>+</button>
        <button type="button" className="btn btn-sm" title="Further" aria-label="Zoom out" onClick={() => zoom(1.25)}>−</button>
        <button type="button" className="btn btn-sm" title="From the street" onClick={() => go({ el: 0.07 })}>Street</button>
        <button type="button" className="btn btn-sm" title="From above" onClick={() => go({ el: 1.05 })}>Aerial</button>
        <button type="button" className="btn btn-sm" title="Back to the first view" onClick={() => { const r = rig.current; if (r) go({ ...r.home }); }}>Reset</button>
        <button type="button" className={"btn btn-sm" + (spin ? " btn-on" : "")} title="Turn it slowly" aria-label="Turntable" onClick={() => go({ spin: !spin })}>{spin ? "■" : "▶"}</button>
      </div>
    </div>
  );
}
