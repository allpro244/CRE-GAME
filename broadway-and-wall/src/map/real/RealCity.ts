/**
 * THE CITY — the game's 3D renderer.
 *
 * Builds the city as real geometry: walls with world-scale facade textures
 * (albedo, roughness/metalness and normal relief per family and elevation), real cornices, parapets, setbacks and crowns, roofs
 * by material, roof plant, street trees, parked and moving cars, people,
 * water in channels and a rippled harbour, all lit by stock physically based
 * materials, a soft shadow map, aerial perspective and a sky for the glass to
 * reflect. It replaced the classic shader-on-boxes renderer (ThreeBuildings,
 * retired) as the only map. Picking (MapLibre's parcel layer), labels, badges
 * and every panel are MapView's. Nothing here is read by the engine; nothing
 * here writes state.
 */
import { formsFor, formTiers, formMetrics, applyStack, floorSpans, stackBands, miterIn, schemeFootprint, STACK_MIN_SF, CUSTOM_FORM, type StackTier } from "@/citygen/forms.mjs";
import * as THREE from "three";
import { CLOUD, CLOUD_GLSL, CLOUD_BASE } from "./clouds";
import { curtainOf, glassReflOf, paintCurtain } from "./curtain";
import { detailOf, paintDetail, revealDepth } from "./facadeDetail";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import maplibregl from "maplibre-gl";
import type { BuildingVolume } from "../volume";
import type { BuildingDesign } from "@/engine/types";
import type { CityCtx, PlayerItem } from "./ctx";
import { siteOutline, ringCentroid } from "./siteRing";
import { PostFX } from "./post";
import { HdrFrame, displayToScene, extendFar, jitterProj } from "./frame";
import type { SkyState } from "./sky";
import { MIRROR_PARS, MIRROR_U, addMirror, mirrorShader } from "./reflect";
import { SKYLIGHT_GLSL, SKYLIGHT_U, SkyLight } from "./skylight";
import { NearShadow, SHADOW_FRAME, installNearShadowChunk } from "./nearShadow";
import { FlatBuf, GRASS_U, TURF_U, grassMaterial, inRing as inRingPk, parkGeom, segDist, settsTex, turfMaterial, walkTex } from "./parks";
import { Traffic, type Car, type Crosser, type NetRaw } from "./traffic";
import { person, personMat, lookOf, PERSON_GAIT } from "./people";
import { siteStage, structureOf, cranePlaces, inRing, distToRing, chords, yardSpots, CRANE_COLOURS, FENCE_COLOURS, DIG_END, POUR_END } from "./site";
import { MORE_FORMS, SIGNATURE_FORMS, SIGNATURE_BY_KEY, SIGNATURE_MIN_H, formInEra, formFits, ellipse, rect, chamfered, star8, roundTri, turn, type SignatureKey } from "./signature";
import { BOOK_PICKER } from "./patternbook/register";
import type { FacadeGroup } from "./patternbook/types";
import { TILE, TOWER_FAMS, FAMILY_SPECS, VARIANTS, TINTS, familyFor, roofTone, roofKind, type RoofKind, shade, pick, liveryFor, baseOf, FLAT_ROOFED, GLASSY, WALKUP, TANK_FAMS, STONE_TOWER, RUSTIC_BASE, BAY_P, QUOIN_P, styleOf, type ArchStyle, NO_PAINT, type FamilySpec, type Painter, type Livery } from "./facades";
export type { CityCtx, PlayerItem };

type Ctx = CityCtx;
type P2 = [number, number];
/** A tower crane's head: where it stands, how high the jib is, which way it points, its reach (as a stretch of the 27 m jib) and its paint. */
type CraneAt = { x: number; y: number; z: number; r: number; sx: number; col: number[] };

// ---- small helpers ---------------------------------------------------------

function hash01(n: number, seed: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(seed + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
function keyOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** A counter-clockwise ring pulled in by d metres (mitred, capped); null if it collapses. */
/** distance from a point to the nearest edge of a ring */
function ringDist(x: number, y: number, r: P2[]): number {
  let d = Infinity;
  for (let i = 0; i < r.length; i++) d = Math.min(d, segDist(x, y, r[i], r[(i + 1) % r.length]));
  return d;
}
function insetRing(r: P2[], d: number): P2[] | null {
  const n = r.length;
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const p = r[(i + n - 1) % n], c = r[i], q = r[(i + 1) % n];
    const e1 = [c[0] - p[0], c[1] - p[1]], e2 = [q[0] - c[0], q[1] - c[1]];
    const l1 = Math.hypot(e1[0], e1[1]) || 1, l2 = Math.hypot(e2[0], e2[1]) || 1;
    // inward (left-hand) normals of the two edges meeting here
    const n1 = [-e1[1] / l1, e1[0] / l1], n2 = [-e2[1] / l2, e2[0] / l2];
    const mx = n1[0] + n2[0], my = n1[1] + n2[1];
    const ml = Math.hypot(mx, my);
    if (ml < 1e-6) { out.push([c[0] + n2[0] * d, c[1] + n2[1] * d]); continue; }
    // the mitre: d / cos(half the turn) = 2d / |n1 + n2|, capped at 4d
    const s = Math.min(d * 4, (d * 2) / ml);
    out.push([c[0] + (mx / ml) * s, c[1] + (my / ml) * s]);
  }
  return ringArea(out) > 1 ? out : null;
}
/** A ring's narrow width, metres: the short side of its least-area bounding rectangle (rotating calipers over its edges). */
function narrowOf(ring: P2[]): number {
  let best = Infinity, bestA = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-6) continue;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
    for (const [x, y] of ring) {
      const s = x * ux + y * uy, t = -x * uy + y * ux;
      if (s < s0) s0 = s; if (s > s1) s1 = s; if (t < t0) t0 = t; if (t > t1) t1 = t;
    }
    const ar = (s1 - s0) * (t1 - t0);
    if (ar < bestA) { bestA = ar; best = Math.min(s1 - s0, t1 - t0); }
  }
  return isFinite(best) ? best : 0;
}
/** Metres between two segments that do not cross (the least end-to-segment distance). */
function segGap(a: P2, b: P2, c: P2, d: P2): number {
  const pt = (p: P2, q: P2, r: P2) => {
    const dx = r[0] - q[0], dy = r[1] - q[1], l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - q[0]) * dx + (p[1] - q[1]) * dy) / l2));
    return Math.hypot(q[0] + dx * t - p[0], q[1] + dy * t - p[1]);
  };
  return Math.min(pt(a, c, d), pt(b, c, d), pt(c, a, b), pt(d, a, b));
}
/** Metres from (x, y) to the nearest edge of a ring. */
function shoreGap(ring: P2[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j], [bx, by] = ring[i];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
    best = Math.min(best, Math.hypot(ax + dx * t - x, ay + dy * t - y));
  }
  return best;
}
function ringArea(r: P2[]): number {
  let a = 0;
  for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---- facade families -------------------------------------------------------
//
// A family is one bay by one floor of a real elevation, drawn once on a
// canvas and tiled in metres along every wall it is given to: so a window is
// a window-sized window at any zoom, and corners always land between bays.

interface Family {
  key: string;
  bayW: number;      // metres per bay
  floorH: number;    // metres per floor
  mat: THREE.MeshStandardMaterial;
  masonry: boolean;  // gets a cornice and a string course
  glass: boolean;    // gets a dark lobby base and a parapet cap
  /** the painted window within one bay and storey, and how it is dressed (real sills and lintels, round 21) */
  win: FamilySpec["win"]; lintel?: FamilySpec["lintel"]; winStyle?: FamilySpec["winStyle"]; punched: boolean;
  /** piers proud of the wall on every bay line (FamilySpec.pier) */
  pier?: [number, number];
  /** the floor line's stone band or corbelled course, as a share of the storey from its foot (facadeDetail), and how far it stands out (m) */
  belt?: [number, number, number];
  /** a sunshade over each storey's windows (FamilySpec.brow) */
  brow?: [number, number];
  /** pop-out window frames (FamilySpec.pop), the stagger the windows are painted with, and the frame's colour */
  pop?: [number, number]; jit: number; frameCol: string;
  /** a white slab-edge band at every floor line (BuildingDesign.depth "bands") */
  bands?: boolean;
  /** loggias: alternate inner bays open as balconies set into the wall (BuildingDesign.depth) */
  loggia?: boolean;
}

/** Ground storeys that bring their own foot: shopfronts (their stallrisers), lobbies, arcades, a rusticated base. */
const NO_BASE = new Set(["shop", "lobby", "arcade", "rustic"]);

/** Props too small to read from far off; Low and Medium drop the garden-scale ones too. */
/** Families whose apartment fronts carry balconies (by the original family they behave like). */
const BALC_FAMS = new Set(["modern", "fibercement", "metalpanel", "whitebrick", "precast", "stackbrick", "rainscreen", "timber", "newstone"]);
/**
 * Canal and slip water: shallow, enclosed, stained green by the walls and the
 * silt — a darker teal than the open sea beside it, not the sky's own blue
 * (SKYLINE_LOOK_PLAN round 15: the sky reflection at full strength turned
 * every canal a flat royal blue next to a turquoise sea).
 */
const CANAL_WATER = 0x2c5f5c;
/** the footway band inside a park's street edge (m); its hedge stands at 3.6 */
const PARK_WALK = 3.0;
const FAR_PROPS = ["pickup", "tactile", "streetsign", "meter", "bikerack", "cone", "barrier", "roadpatch", "lamp", "car", "lotcar", "suv", "lotsuv", "van", "taxi", "bike", "manhole", "drain", "treepit", "person", "headstone", "reeds", "lily", "sitter", "lawnsitter", "blanket", "coping", "drinking", "rock", "pbench", "statue", "duck", "gcross", "ledger", "rowboat", "bandsman", "skater", "rower", "child", "parksign"];
/** taxi yellow and transit-authority blue-white: the two vehicle colours that are a fact, not a draw */
const TAXI = [0.95, 0.72, 0.12], BUS = [0.82, 0.84, 0.86];
// what a crowd wears: mostly neutrals (navy, charcoal, camel, white,
// denim), with one in four in a colour that catches the eye from above
const CROWD_COAT = [[0.30, 0.32, 0.38], [0.62, 0.58, 0.52], [0.20, 0.24, 0.30], [0.52, 0.28, 0.24], [0.86, 0.84, 0.80], [0.28, 0.36, 0.32], [0.44, 0.40, 0.46], [0.70, 0.62, 0.44],
  [0.93, 0.92, 0.88], [0.30, 0.42, 0.62], [0.78, 0.18, 0.16], [0.92, 0.70, 0.18], [0.16, 0.52, 0.56], [0.86, 0.46, 0.56], [0.95, 0.52, 0.18], [0.36, 0.56, 0.30]];
/** People are drawn a touch over life size, so a figure still reads from the play camera. */
const PERSON_S = 1.3;
/** One full walk cycle (two steps), metres on the ground: a ~0.51 m step at life size (people.ts: hip ±0.31 rad on a 0.83 m leg), times PERSON_S. */
const STRIDE = 1.02 * PERSON_S;
/** Shop trades: canopy and fascia colours. Looks only. */
interface Trade { awn: number[]; sign: number[] }
const T = (awn: number[], sign: number[]): Trade => ({ awn, sign });
const CAFE = T([0.55, 0.13, 0.12], [0.14, 0.11, 0.09]), GROCER = T([0.18, 0.42, 0.22], [0.94, 0.92, 0.85]);
const BANK = T([0.12, 0.18, 0.35], [0.80, 0.70, 0.42]), APPAREL = T([0.08, 0.08, 0.09], [0.92, 0.92, 0.90]);
const PHARMACY = T([0.90, 0.90, 0.87], [0.10, 0.52, 0.34]), DINER = T([0.42, 0.12, 0.22], [0.86, 0.72, 0.40]);
const HARDWARE = T([0.78, 0.44, 0.12], [0.16, 0.16, 0.16]), BAKERY = T([0.86, 0.76, 0.48], [0.38, 0.22, 0.12]);
const SHOP_TRADES_UPTOWN = [BANK, BANK, APPAREL, APPAREL, CAFE, PHARMACY, DINER];
const SHOP_TRADES_STREET = [CAFE, GROCER, GROCER, PHARMACY, DINER, HARDWARE, BAKERY, APPAREL];
const FAR_PROPS_LOW = [...FAR_PROPS, "hedge", "fence", "railing", "bench", "parkhedge", "awning", "shopsign", "boards", "stoop", "dock", "hydrant", "bin", "shelter", "sigpost", "door", "marquee", "entcanopy", "dish", "solar", "pile", "bulk", "hvac", "tank", "skyl", "lift", "plantroom", "hatch", "exfan", "vent", "chimney", "split", "bush", "shoppier", "shopcorn", "juliet", "balcrail", "balcsteel", "grate", "planter", "patio", "shed", "dumpster", "trailer", "pallets", "plpost", "plhead", "bedsoil", "stall", "stallstripe", "playset", "kiosk", "cannon", "obelisk", "tennis", "gatepier", "parkrail", "parterre"];

function makeCanvas(w: number, h: number) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  // READ BACK, SO KEPT ON THE CPU. Every elevation is measured after it is
  // painted (meanLum, normalFromHeight), and a GPU-backed canvas pays for a
  // read with a flush of everything drawn so far: the first one measured
  // 6.8s in a headless Chromium, and the family textures as a whole were most
  // of a big city's build. Chrome's own console asks for exactly this flag.
  return { c, g: c.getContext("2d", { willReadFrequently: true })! };
}

/** Height field → tangent-space normal map (Sobel), for the window reveals. */
function normalFromHeight(hc: HTMLCanvasElement, strength: number): THREE.CanvasTexture {
  const w = hc.width, h = hc.height;
  const src = hc.getContext("2d")!.getImageData(0, 0, w, h).data;
  const { c, g } = makeCanvas(w, h);
  const out = g.createImageData(w, h);
  const H = (x: number, y: number) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
    const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    const i = (y * w + x) * 4;
    out.data[i] = ((-dx / l) * 0.5 + 0.5) * 255;
    out.data[i + 1] = ((dy / l) * 0.5 + 0.5) * 255;
    out.data[i + 2] = ((1 / l) * 0.5 + 0.5) * 255;
    out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

/** Wind ripples: a tileable height field of crossing wave trains, as normals. */
function rippleNormal(): THREE.CanvasTexture {
  const N = 256;
  const { c, g } = makeCanvas(N, N);
  const img = g.createImageData(N, N);
  let s = 4243; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  // whole wave numbers only, so the tile wraps without a seam; most of the
  // energy in one wind direction, a little cross-sea
  const waves = Array.from({ length: 14 }, (_, i) => {
    const main = i < 9;
    const kx = main ? 2 + ((rnd() * 9) | 0) : ((rnd() * 7) | 0) - 3;
    const ky = main ? ((rnd() * 7) | 0) - 3 : 2 + ((rnd() * 7) | 0);
    return { kx, ky, a: (main ? 1 : 0.5) / Math.hypot(kx, ky, 1), p: rnd() * 6.283 };
  });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let h = 0;
    for (const w of waves) h += w.a * Math.sin(((w.kx * x + w.ky * y) / N) * 6.283 + w.p);
    const v = Math.max(0, Math.min(255, 128 + h * 70));
    const i = (y * N + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return normalFromHeight(c, 3.0);
}

/**
 * HOW FAR TO THE SHORE. Every point of the harbour near the island, as metres
 * to the nearest dry thing — the land, the shore bands, the flat piers and the
 * breakwaters — and whether that thing is a hard edge (a seawall, a pier) or a
 * soft one the swell can run up (a beach, rock, marsh). The sea shader reads
 * it for the colour of the bottom it sees through, where the surf breaks, and
 * the swash at the waterline. A nearest-point sweep (two passes, eight
 * neighbours) rather than a blur, so the distance is metres, not a glow.
 *
 * Packed as RGBA8: r = sqrt((d + SHORE_BIAS_M) / 400 m), which spends the
 * precision at the waterline where the foam needs it; g = 1 on a hard edge.
 *
 * THE WATERLINE IS EXACT, NOT A STAIRCASE. The sweep measures from texel to
 * texel of a land mask rasterised at ~2.6 m, so the waterline it gave was that
 * raster's stairs, a step every couple of metres: from the street, a sawtooth
 * shore. Within a few texels of the shore every texel is now given its exact
 * distance to the nearest edge of the real rings, signed (negative on the dry
 * side, carried by a bias the shader takes off), so the filtered zero
 * crossing lands on the true line between texels.
 */
const SHORE_FAR_M = 400;
const SHORE_BIAS_M = 6;
function shoreField(land: P2[], dry: { ring: P2[]; hard: boolean }[]): { tex: THREE.DataTexture; box: THREE.Vector4 } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of land) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const pad = SHORE_FAR_M + 40;
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const span = Math.max(x1 - x0, y1 - y0);
  // ~2-3 m a texel: the distance is linear between texels, so the filtered
  // field stays smooth well inside one; bigger only costs load time
  const N = Math.min(1536, Math.max(256, Math.ceil(span / 2.2)));
  const px = span / N;   // metres a texel
  const { g } = makeCanvas(N, N);
  g.fillStyle = "#000"; g.fillRect(0, 0, N, N);
  const trace = (r: P2[]) => { g.beginPath(); r.forEach(([x, y], i) => (i ? g.lineTo : g.moveTo).call(g, (x - x0) / px, (y - y0) / px)); g.closePath(); g.fill(); };
  g.fillStyle = "#f00"; trace(land);
  for (const d of dry) if (!d.hard && d.ring.length >= 3) trace(d.ring);
  g.fillStyle = "#ff0";
  for (const d of dry) if (d.hard && d.ring.length >= 3) trace(d.ring);
  const src = g.getImageData(0, 0, N, N).data;
  // nearest dry texel, propagated forward then back
  const sx = new Int32Array(N * N).fill(-1), sy = new Int32Array(N * N);
  for (let i = 0; i < N * N; i++) if (src[i * 4] > 127) { sx[i] = i % N; sy[i] = (i / N) | 0; }
  const relax = (x: number, y: number, nx: number, ny: number, best: number) => {
    if (nx < 0 || ny < 0 || nx >= N || ny >= N) return best;
    const j = ny * N + nx, i = y * N + x;
    if (sx[j] < 0) return best;
    const d = (sx[j] - x) ** 2 + (sy[j] - y) ** 2;
    if (d < best) { sx[i] = sx[j]; sy[i] = sy[j]; return d; }
    return best;
  };
  const dist2 = (i: number, x: number, y: number) => (sx[i] < 0 ? Infinity : (sx[i] - x) ** 2 + (sy[i] - y) ** 2);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let b = dist2(y * N + x, x, y);
    if (b === 0) continue;
    b = relax(x, y, x - 1, y, b); b = relax(x, y, x - 1, y - 1, b); b = relax(x, y, x, y - 1, b); b = relax(x, y, x + 1, y - 1, b);
  }
  for (let y = N - 1; y >= 0; y--) for (let x = N - 1; x >= 0; x--) {
    let b = dist2(y * N + x, x, y);
    if (b === 0) continue;
    b = relax(x, y, x + 1, y, b); b = relax(x, y, x + 1, y + 1, b); b = relax(x, y, x, y + 1, b); b = relax(x, y, x - 1, y + 1, b);
  }
  // the rings' edges in texel units, bucketed 8 texels a cell, for the exact
  // distance near the shore
  const BK = 8, NB = Math.ceil(N / BK);
  const buckets: number[][] = Array.from({ length: NB * NB }, () => []);
  const segs: number[] = [];
  for (const r of [land, ...dry.map((d) => d.ring)]) {
    if (r.length < 3) continue;
    for (let k = 0; k < r.length; k++) {
      const a = r[k], b = r[(k + 1) % r.length];
      const ax = (a[0] - x0) / px, ay = (a[1] - y0) / px, bx = (b[0] - x0) / px, by = (b[1] - y0) / px;
      const si = segs.length / 4; segs.push(ax, ay, bx, by);
      const c0 = Math.max(0, Math.floor(Math.min(ax, bx) / BK) - 1), c1 = Math.min(NB - 1, Math.floor(Math.max(ax, bx) / BK) + 1);
      const r0 = Math.max(0, Math.floor(Math.min(ay, by) / BK) - 1), r1 = Math.min(NB - 1, Math.floor(Math.max(ay, by) / BK) + 1);
      for (let rr = r0; rr <= r1; rr++) for (let cc = c0; cc <= c1; cc++) buckets[rr * NB + cc].push(si);
    }
  }
  const exactAt = (x: number, y: number): number => {
    const list = buckets[Math.min(NB - 1, (y / BK) | 0) * NB + Math.min(NB - 1, (x / BK) | 0)];
    let best = Infinity;
    for (const si of list) {
      const ax = segs[si * 4], ay = segs[si * 4 + 1], bx = segs[si * 4 + 2], by = segs[si * 4 + 3];
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
      const ex = ax + dx * t - x, ey = ay + dy * t - y;
      best = Math.min(best, ex * ex + ey * ey);
    }
    return Math.sqrt(best);
  };
  const NEAR = 4;   // texels: inside this the distance is measured exactly
  const out = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    const x = i % N, y = (i / N) | 0;
    const isDry = src[i * 4] > 127;
    let d: number;   // metres, signed: negative on the dry side
    if (sx[i] < 0) d = SHORE_FAR_M;
    else if (isDry) {
      // dry: how far in from the water, near the edge; deep inland, just "in"
      const wet = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]].some(([ox, oy]) => {
        const xx = x + ox, yy = y + oy;
        return xx >= 0 && yy >= 0 && xx < N && yy < N && src[(yy * N + xx) * 4] <= 127;
      });
      d = wet ? -Math.min(SHORE_BIAS_M, exactAt(x + 0.5, y + 0.5) * px) : -SHORE_BIAS_M;
    } else {
      const dt = Math.sqrt(dist2(i, x, y));
      d = dt < NEAR ? exactAt(x + 0.5, y + 0.5) * px : dt * px;
    }
    const dm = Math.max(0, Math.min(SHORE_FAR_M, d + SHORE_BIAS_M));
    out[i * 4] = Math.round(Math.sqrt(dm / SHORE_FAR_M) * 255);
    out[i * 4 + 1] = sx[i] >= 0 && src[(sy[i] * N + sx[i]) * 4 + 1] > 127 ? 255 : 0;
    out[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(out, N, N, THREE.RGBAFormat);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return { tex, box: new THREE.Vector4(x0, y0, 1 / span, 1 / span) };
}

// The sea's clock, advanced every frame in render().
// The sea's clock, and how far into winter the water is (0 summer .. 1 deep
// winter): a cold north-eastern harbour is slate and steel-green, not the
// turquoise of a summer shelf.
const SEA = { seaTime: { value: 0 }, seaWinter: { value: 0 } };

/**
 * THE HARBOUR. A stock physically based surface — so the sun lays a road on
 * it, the sky reflects at a low angle and the buildings shade it — with four
 * things the stock one cannot do:
 *
 * - **A bottom.** The colour is the floor seen through the water: pale
 *   turquoise over the sand at the waterline, green-blue over the shelf, a
 *   deep blue past a couple of hundred metres, mottled by sandbars and weed.
 * - **Surf.** Swell lines roll in toward every soft shore, steepen and break
 *   in the last thirty metres, and the swash runs up the beach and drains
 *   back, leaving lace. Hard edges — seawalls, piers, breakwaters — get a
 *   narrow churn instead.
 * - **Wind.** Three ripple scales crossing at different bearings and speeds,
 *   so the tile never repeats where the eye can find it, and gusts: patches
 *   of ruffled water sliding downwind across glassier stretches. Calmer in
 *   the lee of the shore, and smoothing out into a sheen with distance.
 * - **Foam is matte.** It takes the light, not the sky.
 */
function seaMaterial(field: { tex: THREE.DataTexture; box: THREE.Vector4 }, ripple: THREE.Texture, env: THREE.Texture | null): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.07, metalness: 0.0, transparent: true, depthWrite: false,
    envMap: env, envMapIntensity: 1.0,
  });
  const rip = ripple.clone();
  rip.repeat.set(1, 1); rip.offset.set(0, 0); rip.wrapS = rip.wrapT = THREE.RepeatWrapping;
  rip.needsUpdate = true;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, SEA, { seaShore: { value: field.tex }, seaBox: { value: field.box }, seaRipple: { value: rip } });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vSeaW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvSeaW = (modelMatrix * vec4(transformed, 1.0)).xy;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
varying vec2 vSeaW;
uniform sampler2D seaShore, seaRipple;
uniform vec4 seaBox;
uniform float seaTime, seaWinter;
float seaD, seaHard, seaFoam;
float sHash(vec2 p) { p = 50.0 * fract(p * 0.3183099 + vec2(0.71, 0.113)); return fract(p.x * p.y * (p.x + p.y)); }
float sNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(sHash(i), sHash(i + vec2(1.0, 0.0)), u.x), mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float sFbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * sNoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + vec2(1.7, 9.2); a *= 0.5; } return s; }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
{
  vec4 sf = texture2D(seaShore, (vSeaW - seaBox.xy) * seaBox.zw);
  // signed metres to the shore (negative on the dry side): the bias comes off
  float seaDs = sf.r * sf.r * ${SHORE_FAR_M.toFixed(1)} - ${SHORE_BIAS_M.toFixed(1)};
  seaD = max(seaDs, 0.0);
  seaHard = sf.g;
  float t = seaTime;
  float camD = length(vViewPosition);
  float near = 1.0 - smoothstep(700.0, 2400.0, camD);
  // the bottom: sand at the waterline, the shelf, then deep water; sandbars and weed beds mottle it
  float mott = sFbm(vSeaW * 0.0045);
  float shelf = clamp((seaD + (mott - 0.5) * 120.0) / 300.0, 0.0, 1.0);
  vec3 cSand = mix(vec3(0.30, 0.56, 0.50), vec3(0.26, 0.36, 0.37), seaWinter);
  vec3 cShelf = mix(vec3(0.07, 0.33, 0.40), vec3(0.09, 0.22, 0.26), seaWinter);
  vec3 cDeep = mix(vec3(0.022, 0.12, 0.22), vec3(0.03, 0.085, 0.14), seaWinter);
  vec3 wc = mix(cSand, cShelf, smoothstep(0.0, 0.16, shelf));
  wc = mix(wc, cDeep, smoothstep(0.1, 0.85, shelf));
  wc *= 0.9 + 0.2 * sFbm(vSeaW * 0.02 + 3.0);
  float soft = 1.0 - seaHard;
  // swell lines rolling in, steepening and breaking in the surf zone
  float ph = seaD * 0.15 + t * 0.85 + sNoise(vSeaW * 0.008) * 7.0;
  float crest = pow(0.5 + 0.5 * sin(ph), 7.0);
  float zone = 1.0 - smoothstep(4.0, 46.0, seaD);
  float breakup = sFbm(vSeaW * vec2(0.09, 0.09) + vec2(t * 0.04, -t * 0.03));
  float surf = crest * zone * smoothstep(0.3, 0.55, breakup + 0.3 * zone) * soft;
  // whitecaps out where a gust is blowing
  float gustF = smoothstep(0.45, 0.8, sFbm(vSeaW * 0.0055 + vec2(t * 0.011, t * 0.004)));
  // small and streaked along the wind; each lives a few seconds
  float caps = smoothstep(0.9, 0.98, sNoise(vSeaW * vec2(0.42, 0.16) + vec2(t * 0.5, t * 0.05)))
    * smoothstep(0.55, 0.8, sNoise(vSeaW * 0.05 - vec2(t * 0.2, 0.0)))
    * gustF * near * smoothstep(60.0, 160.0, seaD);
  // the swash runs up the beach and drains back
  float reach = 2.2 + 1.8 * (0.5 + 0.5 * sin(t * 0.85 + sNoise(vSeaW * 0.015) * 6.28));
  float swash = 1.0 - smoothstep(reach * 0.35, reach, seaD);
  // lace: the foam a broken wave leaves behind it
  float lace = smoothstep(0.5, 0.72, sFbm(vSeaW * 0.3 + vec2(t * 0.11, -t * 0.08))) * (1.0 - smoothstep(2.0, 18.0, seaD)) * soft * near;
  // hard edges only churn
  float churn = seaHard * (1.0 - smoothstep(0.4, 2.2, seaD)) * smoothstep(0.35, 0.65, sNoise(vSeaW * 0.5 + vec2(t * 0.4, t * 0.25)));
  seaFoam = max(max(surf, swash * mix(0.6, 1.0, soft)), max(max(lace * 0.75, churn), caps * 0.55));
  seaFoam *= smoothstep(0.15, 0.55, sFbm(vSeaW * 0.22 + vec2(t * 0.12, 0.0)) + seaFoam * 0.35);
  seaFoam = clamp(seaFoam, 0.0, 1.0);
  diffuseColor.rgb = mix(wc, vec3(0.9, 0.93, 0.94), seaFoam);
  // clear at the very edge, so the wet sand shows through, then deepening
  float wet = smoothstep(0.0, 0.9, seaDs);
  float body = mix(0.72, 0.97, smoothstep(0.0, 30.0, seaD));
  diffuseColor.a = wet * max(body, seaFoam * 0.95);
}`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.85, seaFoam);")
      .replace("#include <normal_fragment_maps>", `{
  vec2 w = vSeaW;
  float camD = length(vViewPosition);
  float detail = 1.0 - smoothstep(500.0, 2600.0, camD);
  vec2 n1 = texture2D(seaRipple, w / 29.0 + vec2(seaTime * 0.017, seaTime * 0.004)).xy * 2.0 - 1.0;
  vec2 n2 = texture2D(seaRipple, mat2(0.8, -0.6, 0.6, 0.8) * w / 11.0 + vec2(-seaTime * 0.031, seaTime * 0.038)).xy * 2.0 - 1.0;
  vec2 n3 = texture2D(seaRipple, mat2(0.28, 0.96, -0.96, 0.28) * w / 91.0 + vec2(seaTime * 0.005, -seaTime * 0.003)).xy * 2.0 - 1.0;
  // gusts: ruffled patches sliding downwind over glassier water
  float gust = smoothstep(0.32, 0.72, sFbm(w * 0.0055 + vec2(seaTime * 0.011, seaTime * 0.004)));
  vec2 g = n3 * 0.8 + (n1 * 0.6 + n2 * 0.45 * detail) * (0.45 + 1.0 * gust);
  g *= mix(0.3, 1.0, smoothstep(0.0, 30.0, seaD));   // calmer in the lee of the shore
  g *= mix(0.4, 1.0, detail);                          // far off, the ripples average into a sheen
  g *= 1.0 - seaFoam * 0.8;                            // foam lies flat
  // the light's space is the world's, eye-centred and unrotated
  normal = normalize(vec3(g * 0.5, 1.0));
}`);
    // Ultra: the harbour shows the quay and the towers standing on it (reflect.ts)
    mirrorShader(sh, true);
  };
  mat.customProgramCacheKey = () => "bw-sea";
  return mat;
}

/**
 * WHAT THE GLASS SEES. A studio light box made every curtain wall reflect a
 * photographer's softboxes; a city's glass reflects the sky — deep blue
 * overhead, paling to a warm haze at the horizon — the hazy blocks across
 * the street, and the low sun. Built once as a little scene and prefiltered
 * (PMREM) for every material's reflections and ambient light. Up is +z.
 */
export function skyEnvironment(): THREE.Scene {
  const sc = new THREE.Scene();
  const geo = new THREE.SphereGeometry(100, 48, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: "varying vec3 vD; void main() { vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `varying vec3 vD;
      void main() {
        float z = vD.z;
        vec3 zenith = vec3(0.16, 0.34, 0.66), horizon = vec3(0.86, 0.88, 0.86), city = vec3(0.42, 0.42, 0.42), ground = vec3(0.24, 0.23, 0.22);
        vec3 c = z > 0.0 ? mix(horizon, zenith, pow(clamp(z, 0.0, 1.0), 0.55))
                         : mix(city, ground, clamp(-z * 3.0, 0.0, 1.0));
        // a band of hazy buildings just below and above the horizon
        c = mix(c, city * 1.15, smoothstep(0.08, 0.0, abs(z - 0.02)) * 0.6);
        gl_FragColor = vec4(c * 1.6, 1.0);
      }`,
  });
  sc.add(new THREE.Mesh(geo, mat));
  // the sun as a small bright disc where the key light comes from
  const sun = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 12, 9) }));
  sun.position.set(0.45, -0.55, 0.7).normalize().multiplyScalar(90);   // the light's default sunDir
  sc.add(sun);
  return sc;
}

/**
 * WINDOWS SET INTO THE WALL (SKYLINE_LOOK_PLAN step 4). A punched window sits
 * a hand's depth behind the face, so from any angle but dead-on one jamb
 * shows inside the opening and the sill catches the light below the glass.
 * Drawn per pixel from the view direction in the wall's own frame and the
 * family's real bay and storey (uBay), no geometry: a band of shaded jamb on
 * the side away from the viewer, a lit sill at the bottom when looking down,
 * a shaded head at the top when looking up. Curtain walls are flush (uReveal 0)
 * and the effect fades out with distance like the relief does (farK).
 */
const REVEAL_FRAG = `
{
  vec3 rN = normalize(vNormal);
  vec3 rUp = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
  vec3 rT = normalize(cross(rUp, rN));
  // toward the eye (three's vViewPosition already points from the surface to the eye;
  // the sign was the wrong way round until Dec 2026, which turned every jamb, sill and room over)
  vec3 rV = normalize(vViewPosition);
  float rn = max(dot(rV, rN), 0.15);
  float vu = dot(rV, rT) / rn, vv = dot(rV, rUp) / rn;
  // reveal depth over the opening's own width and height, in metres
  float ww = max((uWin.y - uWin.x) * uBay.x, 0.3), wh = max((uWin.w - uWin.z) * uBay.y, 0.3);
  // THE REVEAL, TRACED (graphics pass, Dec 2026: "I wish the buildings had
  // more 3d depth on their facade"). The eye's ray enters the opening and
  // runs back to the glass; where it meets a jamb, the sill or the head on
  // the way, the pixel shows that face — the wall's own texture folded round
  // the edge of the opening (brick on a brick jamb, the stone sill's stone),
  // lit by that face's own normal (recN, read at the normal stage), so the
  // sill catches the sky and the jamb turns from the sun; and wherever the
  // head or a jamb stands between the point and the sun, it is in shadow.
  // No geometry: per pixel, from the family's real bay, storey and reveal.
  float dep = uReveal;
  float rk = winM * step(0.001, uReveal) * (1.0 - farK);
  float px = xW * ww, py = tW * wh;
  float dL = vu > 0.001 ? px / vu : 1e3, dR = vu < -0.001 ? (px - ww) / vu : 1e3;
  float dS = vv > 0.001 ? py / vv : 1e3, dH = vv < -0.001 ? (py - wh) / vv : 1e3;
  float dJ = min(dL, dR), dSH = min(dS, dH), dHit = min(dJ, dSH);
  float jamb = step(dHit, dep) * step(0.001, rk);
  float onJ = step(dJ, dSH);
  // where the ray stops: on a face at depth dHit, or on the glass at the full depth
  float dd = min(dHit, dep);
  float hx = clamp(px - vu * dd, 0.0, ww), hy = clamp(py - vv * dd, 0.0, wh);
  vec2 fold = onJ > 0.5
    ? vec2(vu > 0.0 ? uWin.x - dd / uBay.x : uWin.y + dd / uBay.x, 1.0 - uWin.w + hy / uBay.y)
    : vec2(uWin.x + hx / uBay.x, vv > 0.0 ? 1.0 - uWin.w - dd / uBay.y : 1.0 - uWin.z + dd / uBay.y);
  vec3 faceCol = recessWall((cellC + fold) * 0.5, recGx, recGy);
  recN = onJ > 0.5 ? (vu > 0.0 ? rT : -rT) : (vv > 0.0 ? rUp : -rUp);
  recK = jamb * rk;
  diffuseColor.rgb = mix(diffuseColor.rgb, faceCol, recK);
  #if NUM_DIR_LIGHTS > 0
  {
    // the sun's shadow in the opening: from the point the eye reached, back
    // out toward the sun; if it leaves the wall's plane outside the opening,
    // the head or a jamb is in the way
    vec3 sL = normalize(directionalLights[0].direction);
    float sn = dot(sL, rN);
    float su = dot(sL, rT) / max(sn, 0.05), sv = dot(sL, rUp) / max(sn, 0.05);
    float ex = hx + su * dd, ey = hy + sv * dd;
    float lit = step(0.0, ex) * step(ex, ww) * step(0.0, ey) * step(ey, wh) * step(0.0, sn);
    // a face only takes the sun if it faces it
    float faceSun = step(0.0, dot(sL, recN));
    float shadeK = (1.0 - lit * mix(1.0, faceSun, jamb)) * rk * step(0.02, dd);
    diffuseColor.rgb *= 1.0 - 0.42 * shadeK;
  }
  #endif
  // A ROOM BEHIND THE GLASS (SKYLINE_LOOK_PLAN round 24). The opening
  // used to stop at the pane: a flat dark rectangle with a painted jamb.
  // Each pixel of an unshaded pane now follows the eye's ray into a room the
  // size of its own bay and storey, 4 m deep, and takes the colour of what
  // it meets first: the back wall, a side wall, the floor or the ceiling. As
  // the camera moves the room moves with it, so a window reads as an
  // opening with depth rather than a picture of one. No geometry; per room a
  // wall paint and a lamp level from the pane's own hash.
  {
    float RW = uBay.x, RH = uBay.y, RD = 4.0;
    float X0 = (fC.x - 0.5) * RW, Y0 = fC.y * RH;
    float dB = RD;
    float dS = abs(vu) > 0.001 ? (vu > 0.0 ? (X0 + RW * 0.5) / vu : (X0 - RW * 0.5) / vu) : 1e3;
    float dF = vv > 0.001 ? Y0 / vv : 1e3;
    float dC = vv < -0.001 ? (Y0 - RH) / vv : 1e3;
    float dm = min(min(dB, dS), min(dF, dC));
    vec3 wallP = mix(vec3(0.78, 0.72, 0.62), vec3(0.66, 0.7, 0.72), step(0.6, wh1));
    vec3 room = wallP * 0.62;                                   // the back wall, lit from the window
    if (dm == dS) room = wallP * 0.42;                           // a side wall, edge-on to the light
    else if (dm == dF) room = mix(vec3(0.34, 0.24, 0.16), vec3(0.42, 0.4, 0.38), step(0.5, wh2)) * 0.55;   // wood or carpet
    else if (dm == dC) room = vec3(0.8, 0.79, 0.76) * 0.5;       // the ceiling
    // deeper is dimmer: the far wall is out of the daylight
    // seen from the street by day a room is much darker than the wall
    // round it: the light inside is a fraction of the sky's
    room *= mix(0.62, 0.32, clamp(dm / RD, 0.0, 1.0)) * (0.8 + 0.4 * wh2);
    // an empty floor: bare concrete, nothing on and nobody in
    room = mix(room, vec3(0.2, 0.2, 0.21) * mix(0.5, 0.2, clamp(dm / RD, 0.0, 1.0)), emptyK);
    float inK = winM * step(0.001, uReveal) * (1.0 - winShade) * (1.0 - jamb) * (1.0 - farK) * 0.8;
    diffuseColor.rgb = mix(diffuseColor.rgb, room, inK);
  }
  // a punched window catches some of the sky, more looking down at it, so
  // the old city's openings read as glass rather than holes (round 7); the
  // blinds and curtains stay as drawn
  float sky = winM * step(0.001, uReveal) * (1.0 - winShade) * (1.0 - jamb) * (0.16 + 0.12 * clamp(vv, 0.0, 1.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52, 0.62, 0.72), sky);
}
`;

/**
 * The wall at a point of the texture other than the pixel's own, as the
 * pixel would have drawn it there: the albedo times the vertex tint, then the
 * owner's paint by the same mask (PAINT_FRAG). For the faces of a window's
 * reveal (REVEAL_FRAG), which show the wall folded round the opening's edge.
 * Explicit gradients: the folded point jumps, the mip level must not.
 */
const RECESS_PARS = `
vec3 recessWall(vec2 uv, vec2 gx, vec2 gy) {
  vec3 c = textureGrad(map, uv, gx, gy).rgb * diffuse;
  #if defined( USE_COLOR )
  c *= vColor.rgb;
  #endif
  vec4 m = textureGrad(emissiveMap, uv, gx, gy);
  float pp = textureGrad(roughnessMap, uv, gx, gy).r;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, vPaint.rgb * clamp(lum / uWallLum, 0.55, 1.5), (1.0 - pp) * (1.0 - m.g) * (1.0 - m.b) * vPaint.a);
  c = mix(c, vTrimC * clamp(0.75 + 0.5 * lum / max(uTrimLum, 0.02), 0.85, 1.15), m.g * (1.0 - pp) * step(0.0, vTrimC.r));
  c = mix(c, vAccC * clamp(0.75 + 0.5 * lum / max(uAccLum, 0.02), 0.8, 1.2), m.b * step(0.0, vAccC.r));
  // the reveal is the wall, not the glass: where the fold still lands on a pane, take the wall's mean
  return mix(c, vec3(uWallLum) * 1.6, pp);
}
`;

const WINDOW_VARIATION = `
float winM = texelRoughness.r;
vec2 bayC = vMapUv * 2.0;
vec2 cellC = floor(bayC);
float wh1 = fract(sin(dot(cellC + uSeed, vec2(12.9898, 78.233))) * 43758.5453);
float wh2 = fract(wh1 * 17.31 + 0.137);
vec2 fC = fract(bayC);
float tW = clamp((fC.y - (1.0 - uWin.w)) / max(uWin.w - uWin.z, 0.01), 0.0, 1.0);
float xW = clamp((fC.x - uWin.x) / max(uWin.y - uWin.x, 0.01), 0.0, 1.0);
float blindK = step(wh1, 0.3) * step(1.0 - tW, 0.2 + 0.7 * wh2);
float curtK = step(0.3, wh1) * step(wh1, 0.46) * (step(xW, 0.24 + 0.12 * wh2) + step(0.76 - 0.12 * wh2, xW));
// AN EMPTY FLOOR LOOKS EMPTY. The building's own vacant share (setOccupancy,
// read from the game and never written) empties whole floors above the
// shops, in an order fixed per building, so as space lets or empties the
// same floors fill or clear: no blinds, no curtains, a bare unlit slab
// behind the glass. Which floors is a drawing rule; how many is the game's.
float occCode = floor(vOcc + 0.5);
float vacShare = mod(occCode, 16.0) / 15.0;
float floorOrder = fract(sin((cellC.y + floor(occCode / 16.0) * 7.13) * 91.3458) * 47453.5453);
float emptyK = step(floorOrder, vacShare - 0.001) * step(0.5, cellC.y);
blindK *= 1.0 - emptyK; curtK *= 1.0 - emptyK;
// a curtain wall is one tinted, mirrored sheet: in daylight the blinds and
// rooms behind it do not show, so its panes do not vary (uGlassy)
blindK *= 1.0 - uGlassy; curtK *= 1.0 - uGlassy;
float winShade = clamp(blindK + curtK, 0.0, 1.0);
vec3 blindCol = mix(vec3(0.74, 0.7, 0.62), vec3(0.58, 0.57, 0.55), wh2);
vec3 curtCol = mix(vec3(0.62, 0.5, 0.42), vec3(0.5, 0.52, 0.5), wh2);
vec3 paneCol = diffuseColor.rgb * (1.0 + (wh2 - 0.5) * mix(0.36, 0.03, uGlassy));
paneCol = mix(paneCol, blindCol * 0.42, blindK);
paneCol = mix(paneCol, curtCol * 0.4, curtK * (1.0 - blindK));
paneCol = mix(paneCol, paneCol * 0.42, emptyK * (1.0 - uGlassy));
diffuseColor.rgb = mix(diffuseColor.rgb, paneCol, winM * (1.0 - farK * 0.7));
roughnessFactor = mix(roughnessFactor, mix(clamp(roughnessFactor + (wh2 - 0.5) * max(mix(0.14, 0.01, uGlassy), uGlassP.z * 2.0), 0.02, 1.0), 0.85, winShade), winM);
`;

/**
 * WHAT A GLASS WALL REFLECTS (graphics pass, Oct 2026: "I wish the glass could
 * reflect better"). The curtain walls were tinted metal: the same mirror at
 * every angle, its reflection multiplied by the glass colour, so a blue, a
 * bronze and a silver tower were one dark mirror in three shades. Coated glass
 * is a dielectric with a reflective coat, and it behaves like one:
 *
 * - **Fresnel.** A lite reflects its coat's share face-on (uGlassP.x — ~0.15
 *   for a dark low-e, ~0.3 for a pyrolytic reflective coat, ~0.6 for a mirror)
 *   and nearly everything at a grazing angle, so a tower's far faces turn to
 *   sky while the face toward you shows its tint and the dark floors behind.
 * - **The coat tints the reflection** by its own share (uGlassP.w): a bronze
 *   coat makes the sky bronze; a silver one barely colours it.
 * - **What it reflects.** The environment (the reflection probe of the real
 *   skyline on High and Max, the painted sky elsewhere), with two things the
 *   prefiltered map cannot hold: the CLOUDS — the same field whose shadows
 *   cross the streets, seen up the reflected ray at the cloud base — and,
 *   where no probe has been taken, a far skyline at the horizon, so a glass
 *   tower on Medium still mirrors a city rather than a grey band.
 * - **Spandrels.** A curtain wall's spandrel glass carries the same coat as the
 *   vision lite (marked 0.43 in the material's R channel by curtain.ts) and
 *   reflects the same, over an opaque back-pan instead of a room.
 *
 * Shape parameters by eye against photographs of the type; looks only.
 */
const GLASS_U = {
  gProbe: { value: 0 },
  // how far out a front keeps its relief, rooms and mirror (1: fades from 320 m; Ultra, drawn at 2x the pixels, holds it twice as far)
  gFar: { value: 1 },
  gEye: CLOUD.cloudEye, gOff: CLOUD.cloudOff, gCover: CLOUD.cloudCover, gCloudK: CLOUD.cloudK, gSun: CLOUD.cloudSun,
};
const GLASS_PARS = `
uniform float gProbe, gCover, gCloudK, gFar;
uniform vec3 gEye, gSun;
uniform vec2 gOff;
float gHash(vec2 p) { p = 50.0 * fract(p * 0.3183099 + vec2(0.71, 0.113)); return fract(p.x * p.y * (p.x + p.y)); }
float gNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), u.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// the cloud field of clouds.ts, at a point of the cloud base
float gCloud(vec2 q) {
  vec2 p = q / 420.0 + gOff;
  return 0.5 * gNoise(p) + 0.25 * gNoise(p * 2.07 + vec2(5.2, 1.3)) + 0.15 * gNoise(p * 4.3 + vec2(1.7, 9.2)) + 0.1 * gNoise(p * 9.1 + vec2(3.3, 7.7));
}
`;
const GLASS_FRAG = `
{
  float gK = uGlassP.x > 0.0 ? smoothstep(0.3, 0.45, winM) : 0.0;
  if (gK > 0.0) {
    vec3 gN = normal, gV = geometryViewDir;
    float nv = clamp(dot(gN, gV), 0.0, 1.0);
    float F = uGlassP.x + (1.0 - uGlassP.x) * pow(1.0 - nv, 5.0);
    vec3 gR = reflect(-gV, gN);
    float rr = material.roughness;
    vec3 L = vec3(0.75, 0.8, 0.85);
    #ifdef USE_ENVMAP
      L = getIBLRadiance(gV, gN, rr) / max(envMapIntensity, 0.01);
    #endif
    vec3 gP = gEye - vViewPosition;
    // no probe: a far skyline along the horizon, hazed into the sky
    if (gProbe < 0.5) {
      float az = atan(gR.y, gR.x);
      float sk = 0.03 + 0.11 * pow(gNoise(vec2(az * 14.0, 3.7)), 2.0) + 0.05 * step(0.82, gNoise(vec2(az * 41.0, 9.1)));
      float bld = smoothstep(sk + 0.004, sk - 0.004, gR.z) * smoothstep(-0.25, -0.02, gR.z);
      vec3 bc = mix(vec3(0.62, 0.66, 0.72), vec3(0.78, 0.8, 0.82), gNoise(vec2(az * 60.0, 1.0)));
      L = mix(L, bc * 1.25, bld);
    }
    // the clouds, up the reflected ray at the cloud base
    if (gR.z > 0.02 && gCloudK > 0.0) {
      float t = (${CLOUD_BASE.toFixed(1)} - gP.z) / gR.z;
      vec2 q = gP.xy + gR.xy * t;
      float e = 0.5 + (0.5 - gCover) * 0.36;
      float c = smoothstep(e - 0.05, e + 0.09, gCloud(q)) * (1.0 - smoothstep(5000.0, 16000.0, t)) * smoothstep(0.02, 0.14, gR.z);
      // lit tops toward the sun, a grey underside away from it
      float lit = 0.5 + 0.5 * dot(normalize(gR.xy + 1e-4), normalize(gSun.xy + 1e-4));
      vec3 cc = mix(vec3(1.25, 1.3, 1.38), vec3(2.0, 1.96, 1.88), lit);
      L = mix(L, cc, c * clamp(1.0 - rr * 2.0, 0.0, 1.0));
    }
    // Ultra: what really stands across the street, where the last frame drew it (reflect.ts)
    if (rr < 0.4) {
      vec4 bwH = bwMirror(-vViewPosition, gR, 700.0);
      L = mix(L, bwH.rgb, bwH.a * (1.0 - smoothstep(0.2, 0.4, rr)));
    }
    vec3 dc = diffuseColor.rgb;
    vec3 tn = dc / max(max(dc.r, max(dc.g, dc.b)), 0.02);
    vec3 coat = mix(vec3(1.0), tn, uGlassP.w);
    reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, L * coat * F, gK);
    // behind the vision lite: dark rooms, the coat's tint; behind a spandrel, its back-pan
    float vis = smoothstep(0.6, 0.9, winM);
    vec3 body = mix(dc * 0.05, tn * 0.035, vis);
    reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, body * (1.0 - F), gK);
    reflectedLight.directDiffuse *= 1.0 - gK * 0.85;
  }
}
`;

/**
 * THE PAINT. A facade texture is drawn once per elevation, but a city's
 * buildings are not turned out in one colour: the same Italianate walk-up
 * stands in raw brick, painted cream, or painted black with white trim, its
 * sash and shutters green on one house and oxblood on the next. The
 * elevation's paint mask marks what can be painted — the wall field, the
 * trim (lintels, sills, voussoirs, quoins), and the accent (frames, sash,
 * shutters, spandrels, cast iron) — and three per-vertex colours carry one
 * building's scheme (liveryFor). The wall keeps the texture's light and
 * shade (mortar joints still read through paint); trim and accent take the
 * colour outright. A building with no scheme draws exactly the texture.
 */
const PAINT_FRAG = `
vec4 mskT = texture2D(emissiveMap, vEmissiveMapUv);
float paneP = texture2D(roughnessMap, vRoughnessMapUv).r;
float lumA = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
float wallP = (1.0 - paneP) * (1.0 - mskT.g) * (1.0 - mskT.b) * vPaint.a;
diffuseColor.rgb = mix(diffuseColor.rgb, vPaint.rgb * clamp(lumA / uWallLum, 0.55, 1.5), wallP);
float trimP = mskT.g * (1.0 - paneP) * step(0.0, vTrimC.r);
diffuseColor.rgb = mix(diffuseColor.rgb, vTrimC * clamp(0.75 + 0.5 * lumA / max(uTrimLum, 0.02), 0.85, 1.15), trimP);
float accP = mskT.b * step(0.0, vAccC.r);
diffuseColor.rgb = mix(diffuseColor.rgb, vAccC * clamp(0.75 + 0.5 * lumA / max(uAccLum, 0.02), 0.8, 1.2), accP);
`;
const MASK_TRIM = "rgb(0,255,0)", MASK_ACC = "rgb(0,0,255)";
/** sRGB 0-255 → linear luminance, for the paint's light-and-shade ratio. */
function linLum(r: number, g: number, b: number) {
  const L = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  return 0.2126 * L(r) + 0.7152 * L(g) + 0.0722 * L(b);
}
/** Mean linear luminance of the canvas pixels the mask channel selects (or all, ch < 0). */
function meanLum(alb: CanvasRenderingContext2D, msk: CanvasRenderingContext2D | null, ch: number, W: number, H: number): number {
  const a = alb.getImageData(0, 0, W, H).data, m = msk ? msk.getImageData(0, 0, W, H).data : null;
  let s = 0, n = 0;
  for (let i = 0; i < a.length; i += 16) {
    if (m && ch >= 0 && m[i + ch] < 128) continue;
    s += linLum(a[i], a[i + 1], a[i + 2]); n++;
  }
  return n ? s / n : 0.3;
}

/**
 * WHAT A FACADE LOOKS LIKE FROM ACROSS TOWN. The texture holds two bays by
 * two floors, and the GPU's own mipmaps average it down a box at a time: by
 * the time a floor is three pixels tall the dark windows and the light
 * piers have met in the middle as one flat tone, and a Beaux-Arts front, a
 * ribbon-window slab and a brise-soleil read alike. This chain averages the
 * same way, then gives each small level back the contrast the averaging
 * took — around the level's own mean, so the colour from a distance is
 * unchanged — so piers, bands and spandrels keep reading as the building
 * shrinks. The gain rises as the level shrinks and stops short of making the
 * far city shimmer. (Shape parameters, set by eye on the contact sheets and
 * the 3D city at the default camera.)
 */
function farMips(c: HTMLCanvasElement): HTMLCanvasElement[] {
  const out: HTMLCanvasElement[] = [c];
  let prev = c;
  for (let size = c.width / 2; size >= 1; size /= 2) {
    const { c: lc, g } = makeCanvas(size, size);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
    g.drawImage(prev, 0, 0, prev.width, prev.height, 0, 0, size, size);
    // the next level averages this one before its contrast is given back,
    // so the gains do not compound down the chain
    const plain = makeCanvas(size, size); plain.g.drawImage(lc, 0, 0);
    const gain = size >= 128 ? 1 : size === 64 ? 1.18 : size === 32 ? 1.38 : size === 16 ? 1.55 : size >= 4 ? 1.6 : 1;
    if (gain > 1) {
      const im = g.getImageData(0, 0, size, size), d = im.data;
      const m = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) { m[0] += d[i]; m[1] += d[i + 1]; m[2] += d[i + 2]; }
      const n = d.length / 4; m[0] /= n; m[1] /= n; m[2] /= n;
      for (let i = 0; i < d.length; i += 4) for (let ch = 0; ch < 3; ch++) d[i + ch] = Math.max(0, Math.min(255, m[ch] + (d[i + ch] - m[ch]) * gain));
      g.putImageData(im, 0, 0);
    }
    out.push(lc);
    prev = plain.c;
  }
  return out;
}

function buildFamily(spec: FamilySpec, seed: number): Family {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  // a 2 x 2 tile — two bays by two floors — so neighbouring windows differ
  const W = TILE * 2, H = TILE * 2;
  const alb = makeCanvas(W, H), orm = makeCanvas(W, H), hgt = makeCanvas(W, H), msk = makeCanvas(W, H);
  orm.g.fillStyle = `rgb(0,${Math.round(spec.wallRough * 255)},0)`; orm.g.fillRect(0, 0, W, H);
  hgt.g.fillStyle = "#ffffff"; hgt.g.fillRect(0, 0, W, H);
  // EVEN PANES, EVERY FAMILY. Per-pane blinds, curtains and brightness read
  // in daylight as a patchwork of lit and dark rooms, on mass timber and brick
  // as much as on a curtain wall, so every elevation's windows match; the
  // building-to-building difference comes from paint, style and family.
  const glassy = true;
  // the paint mask: G trim, B accent (see PAINT_FRAG)
  msk.g.fillStyle = "#000000"; msk.g.fillRect(0, 0, W, H);
  const pc = { m: msk.g, hg: hgt.g };
  spec.wall(alb.g, W, H, rnd, pc);
  const wallLum = meanLum(alb.g, null, -1, W, H);
  // the lines along the floors and down the piers (facadeDetail.ts)
  const det = detailOf(spec);
  if (det) paintDetail(spec, det, alb.g, msk.g, hgt.g, false);
  // both canvases at once: the colour, and the same shape in the mask
  const both = (col: string, mk: string, draw: (g: CanvasRenderingContext2D) => void) => {
    alb.g.fillStyle = col; draw(alb.g);
    msk.g.fillStyle = mk; draw(msk.g);
  };
  const style = spec.winStyle ?? "rect";
  const reveal = spec.glass ? 0 : revealDepth(spec);

  // A masonry wall's windows are joinery, not holes: a family that names no
  // glazing bars gets the sash of its walls' own era — a one-over-one
  // double-hung with its meeting rail; under a round head, a transom where
  // the arch springs and a fanlight's three bars; under a Gothic point, the
  // mullion that forks into Y tracery. (Glass walls and the wide Chicago
  // light keep their own; a family with `mullions` set keeps those.)
  const sash = !spec.mullions && spec.masonry && !spec.glass && style !== "chicago";
  const sashBars = (g: CanvasRenderingContext2D, a: number, b: number, r: number, y0w: number, y1w: number) => {
    const top = y0w + r, cx = (a + b) / 2, half = (b - a) / 2;
    g.lineWidth = 2;
    // the meeting rail: half way down the sash below the head
    const rail = top + (y1w - top) * 0.48;
    g.beginPath(); g.moveTo(a, rail); g.lineTo(b, rail); g.stroke();
    if (r <= 0) return;
    // the spring line, under any head that rises
    g.beginPath(); g.moveTo(a, top); g.lineTo(b, top); g.stroke();
    g.lineWidth = 1.5;
    if (style === "arch") {
      // a fanlight: three bars from the centre of the spring line
      for (const t of [0.25, 0.5, 0.75]) {
        const th = Math.PI + t * Math.PI;
        g.beginPath(); g.moveTo(cx, top); g.lineTo(cx + Math.cos(th) * half, top + Math.sin(th) * half); g.stroke();
      }
    } else if (style === "pointed") {
      // Y tracery: the mullion up to the spring, forking into the point
      g.beginPath(); g.moveTo(cx, y1w); g.lineTo(cx, top); g.stroke();
      g.beginPath(); g.moveTo(cx, top); g.lineTo(cx - half * 0.55, y0w + r * 0.3); g.moveTo(cx, top); g.lineTo(cx + half * 0.55, y0w + r * 0.3); g.stroke();
    }
  };
  for (let by = 0; by < 2; by++) for (let bx = 0; bx < 2 && !spec.noWin; bx++) {
    // canvas y runs down; v runs up — the tile is drawn upside down so the
    // sill sits at the bottom of the floor in world space
    const ox = bx * TILE, oy = by * TILE;
    // a staggered elevation slides each window along its bay, never out of it
    const jit = spec.winJitter ? [-1, 0.6, 0.3, -0.8][bx + 2 * by] * spec.winJitter : 0;
    const jx = Math.max(-spec.win.x0 + 0.03, Math.min(1 - spec.win.x1 - 0.03, jit)) * TILE;
    const x0 = ox + spec.win.x0 * TILE + jx, x1 = ox + spec.win.x1 * TILE + jx;
    const y0 = oy + (1 - spec.win.y1) * TILE, y1 = oy + (1 - spec.win.y0) * TILE;
    const ww = x1 - x0, wh = y1 - y0;
    // the openings in this bay: one; a pair split by a narrow pier; or the
    // Chicago window — a wide fixed light between two narrow sashes
    const ops: [number, number][] = style === "pair" ? [[x0, x0 + ww * 0.44], [x1 - ww * 0.44, x1]]
      : style === "chicago" ? [[x0, x0 + ww * 0.22], [x0 + ww * 0.26, x1 - ww * 0.26], [x1 - ww * 0.22, x1]]
      : style === "triple" ? [[x0, x0 + ww * 0.3], [x0 + ww * 0.35, x1 - ww * 0.35], [x1 - ww * 0.3, x1]] : [[x0, x1]];
    // the head of each opening: square, a full round arch, a shallow
    // segment, or a Gothic point
    const rise = (a: number, b: number) => style === "arch" ? (b - a) / 2 : style === "segment" ? (b - a) * 0.18 : style === "pointed" ? (b - a) * 0.8 : 0;
    const shape = (g: CanvasRenderingContext2D, a: number, b: number, inset = 0) => {
      const r = rise(a, b), ya = y0 + inset, yb = y1 - inset, xa = a + inset, xb = b - inset;
      g.beginPath();
      if (r > 0) {
        const cx = (xa + xb) / 2, half = (xb - xa) / 2;
        g.moveTo(xa, yb); g.lineTo(xa, ya + r);
        if (style === "arch") g.arc(cx, ya + r, half, Math.PI, 0);
        else if (style === "pointed") { g.quadraticCurveTo(xa, ya + r * 0.25, cx, ya); g.quadraticCurveTo(xb, ya + r * 0.25, xb, ya + r); }
        else g.quadraticCurveTo(cx, ya - r * 0.9, xb, ya + r);
        g.lineTo(xb, yb); g.closePath();
      } else g.rect(xa, ya, xb - xa, yb - ya);
    };
    if (spec.shutter) {
      const sw = ww * 0.32;
      both(spec.shutter, MASK_ACC, (g) => { g.fillRect(x0 - sw - 2, y0, sw, wh); g.fillRect(x1 + 2, y0, sw, wh); });
      alb.g.fillStyle = "rgba(0,0,0,0.18)";
      for (let yy = y0 + 4; yy < y1; yy += 6) { alb.g.fillRect(x0 - sw - 2, yy, sw, 1.5); alb.g.fillRect(x1 + 2, yy, sw, 1.5); }
    }
    if (spec.trim) {
      const lt = spec.lintel ?? "flat";
      for (const [a, b] of ops) both(spec.trim, MASK_TRIM, (g) => {
        if (style === "arch" || style === "segment" || style === "pointed") {
          // a ring of voussoirs round the head, keyed at the crown
          g.save(); shape(g, a - 5, b + 5); g.fill(); g.restore();
        } else if (lt === "flat") g.fillRect(a - 4, y0 - 9, b - a + 8, 9);
        else if (lt === "keystone") {
          // a flat arch of splayed voussoirs with a keystone proud of it
          g.beginPath(); g.moveTo(a - 7, y0 - 12); g.lineTo(b + 7, y0 - 12); g.lineTo(b + 2, y0); g.lineTo(a - 2, y0); g.closePath(); g.fill();
          g.fillRect((a + b) / 2 - 5, y0 - 16, 10, 17);
        } else if (lt === "hood") {
          // a projecting hood moulding on brackets: the Italianate window head
          g.fillRect(a - 8, y0 - 13, b - a + 16, 7); g.fillRect(a - 5, y0 - 6, b - a + 10, 4);
          g.fillRect(a - 8, y0 - 13, 5, 16); g.fillRect(b + 3, y0 - 13, 5, 16);
        }
        if (lt === "pediment") {
          g.beginPath(); g.moveTo(a - 7, y0 - 4); g.lineTo((a + b) / 2, y0 - 20); g.lineTo(b + 7, y0 - 4); g.closePath(); g.fill();
        }
        g.fillRect(a - 3, y1, b - a + 6, 5);          // sill
      });
      if (lt === "keystone" || lt === "hood") for (const [a, b] of ops) { hgt.g.fillStyle = "#ffffff"; hgt.g.fillRect(a - 6, y0 - 14, b - a + 12, 3); }
    }
    // the glass: a vertical sky gradient with a per-pane brightness, so a
    // street of windows does not read as one sheet
    // (a curtain wall's panes are one sheet: no per-pane brightness)
    const k = glassy ? 0.85 : 0.85 + rnd() * 0.3;
    const grad = alb.g.createLinearGradient(0, y0, 0, y1);
    grad.addColorStop(0, spec.glassCol); grad.addColorStop(1, shade(spec.glassCol, 0.62));
    rnd(); rnd();   // two draws kept so every facade texture stays as it was
    for (const [a, b] of ops) {
      alb.g.globalAlpha = 1; alb.g.fillStyle = grad; shape(alb.g, a, b); alb.g.fill();
      alb.g.fillStyle = `rgba(255,255,255,${(k - 0.85) * 0.25})`; alb.g.fill();
      // THE REVEAL'S SHADOW. Glass set back in a wall is in its own shade
      // under the head and down one jamb, as deep as the wall is thick —
      // clipped to the opening, so an arch or a Gothic point is shaded in
      // its own shape (formerly a rectangle for the original families only)
      if (reveal > 0.08) {
        alb.g.save(); shape(alb.g, a, b); alb.g.clip();
        const hh = 4 + reveal * 30, top = y0 + rise(a, b) * 0.5;
        const hg = alb.g.createLinearGradient(0, y0, 0, top + hh);
        hg.addColorStop(0, `rgba(0,0,0,${Math.min(0.45, reveal * 1.4)})`); hg.addColorStop(1, "rgba(0,0,0,0)");
        alb.g.fillStyle = hg; alb.g.fillRect(a, y0, b - a, top + hh - y0);
        const jw = 2 + reveal * 14;
        const jg = alb.g.createLinearGradient(b - jw, 0, b, 0);
        jg.addColorStop(0, "rgba(0,0,0,0)"); jg.addColorStop(1, `rgba(0,0,0,${Math.min(0.3, reveal * 0.9)})`);
        alb.g.fillStyle = jg; alb.g.fillRect(b - jw, y0, jw, y1 - y0);
        alb.g.restore();
      }
      msk.g.fillStyle = "#000000"; shape(msk.g, a, b); msk.g.fill();
      // frame and glazing bars, in the accent
      for (const g of [alb.g, msk.g]) {
        g.strokeStyle = g === alb.g ? spec.frameCol : MASK_ACC;
        g.lineWidth = 3; shape(g, a, b, 1); g.stroke();
        if (spec.mullions) {
          const w2 = b - a;
          g.lineWidth = 2;
          for (let i = 1; i < spec.mullions[0]; i++) { const x = a + (w2 * i) / spec.mullions[0]; g.beginPath(); g.moveTo(x, y0 + rise(a, b)); g.lineTo(x, y1); g.stroke(); }
          for (let i = 1; i < spec.mullions[1]; i++) { const y = y0 + (wh * i) / spec.mullions[1]; g.beginPath(); g.moveTo(a, y); g.lineTo(b, y); g.stroke(); }
        } else if (sash) sashBars(g, a, b, rise(a, b), y0, y1);
      }
      // red marks the pane, for the per-window variation in the shader
      orm.g.fillStyle = `rgb(255,${Math.round(spec.glassRough * 255)},${Math.round(spec.glassMetal * 255)})`;
      shape(orm.g, a, b, 2); orm.g.fill();
      // the reveal: glass sits back in the wall
      hgt.g.fillStyle = "#3a3a3a"; shape(hgt.g, a, b); hgt.g.fill();
    }
  }
  // the joinery round each opening: sill, head, casing
  if (det) paintDetail(spec, det, alb.g, msk.g, hgt.g, true);
  // the curtain wall's own system: caps, bands, joints, fins, frit (curtain.ts)
  const sys = curtainOf(spec);
  if (sys) paintCurtain(spec, sys, alb.g, msk.g, hgt.g, orm.g);
  // what stands in front of the glass: cast-iron columns, a diagrid, fins
  spec.over?.(alb.g, W, H, rnd, pc);
  const trimLum = spec.trim ? meanLum(alb.g, msk.g, 1, W, H) : 0.5;
  const accLum = meanLum(alb.g, msk.g, 2, W, H);
  const tex = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    if (srgb) { t.mipmaps = farMips(c); t.generateMipmaps = false; t.minFilter = THREE.LinearMipmapLinearFilter; }
    // the tile holds two bays by two floors
    t.repeat.set(0.5, 0.5);
    return t;
  };
  const nrm = normalFromHeight(hgt.c, spec.reveal); nrm.repeat.set(0.5, 0.5); nrm.anisotropy = 8;
  const ormT = tex(orm.c, false);
  const mat = new THREE.MeshStandardMaterial({
    map: tex(alb.c, true), roughnessMap: ormT, metalnessMap: ormT, normalMap: nrm,
    roughness: 1, metalness: 1, emissiveMap: tex(msk.c, false), emissive: new THREE.Color(0xffffff),
    // the emissive map carries the paint mask (PAINT_FRAG reads its G and B);
    // nothing in this game is lit from within, so it never emits
    emissiveIntensity: 0, vertexColors: true,
    // the studio environment is for the glass to reflect; on matte walls its
    // diffuse share only washes them out
    // a curtain wall shows the sky and the city round it (the reflection
    // probe, step 5), bright enough to read as glass rather than dark paint
    envMapIntensity: spec.glassMetal > 0.5 ? 1.2 : 0.3,
  });
  const winU = new THREE.Vector4(spec.win.x0, spec.win.x1, spec.win.y0, spec.win.y1);
  const seedU = new THREE.Vector2((seed % 997) / 7.3, (seed % 613) / 5.1);
  const glassPU = new THREE.Vector4(...glassReflOf(spec));
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWin = { value: winU };
    sh.uniforms.uSeed = { value: seedU };
    sh.uniforms.uWallLum = { value: Math.max(0.01, wallLum) };
    sh.uniforms.uTrimLum = { value: trimLum };
    sh.uniforms.uAccLum = { value: accLum };
    sh.uniforms.uGlassy = { value: glassy ? 1 : 0 };
    sh.uniforms.uBay = { value: new THREE.Vector2(spec.bayW, spec.floorH) };
    sh.uniforms.uGlassP = { value: glassPU };
    Object.assign(sh.uniforms, GLASS_U, MIRROR_U);
    // a masonry wall is deep, a panel or a timber frame shallow
    sh.uniforms.uReveal = { value: revealDepth(spec) };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aoh;\nattribute vec4 paint;\nattribute vec3 trimc;\nattribute vec3 accent;\nvarying float vLit;\nvarying float vAoH;\nvarying vec4 vPaint;\nvarying vec3 vTrimC;\nvarying vec3 vAccC;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGz = position.z;\nvAoH = mod(aoh, 1000.0);\nvOcc = floor(aoh / 1000.0);\nvPaint = paint;\nvTrimC = trimc;\nvAccC = accent;")
      .replace("attribute float aoh;", "attribute float aoh;\nvarying float vGz;\nvarying float vOcc;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vGz;\nvarying float vOcc;\nvarying float vAoH;\nvarying vec4 vPaint;\nvarying vec3 vTrimC;\nvarying vec3 vAccC;\nuniform vec4 uWin;\nuniform vec2 uSeed;\nuniform float uWallLum, uTrimLum, uAccLum, uGlassy, uReveal;\nuniform vec2 uBay;\nuniform vec4 uGlassP;\n" + GLASS_PARS + MIRROR_PARS)
      // the street darkens the foot of every wall: bounce light from the sky
      // is blocked by the pavement and the buildings across the way. How far
      // up it climbs is the street's own: a few metres on an open avenue,
      // most of the way up the lower floors in a canyon of towers (vAoH).
      // The first metre is darkest, where wall meets pavement.
      .replace("#include <color_fragment>", PAINT_FRAG + "#include <color_fragment>\ndiffuseColor.rgb *= mix(0.6, 1.0, smoothstep(0.0, max(vAoH, 1.0), vGz)) * mix(0.82, 1.0, smoothstep(0.0, 1.2, vGz));")
      .replace("void main() {", RECESS_PARS + "void main() {")
      .replace("#include <emissivemap_fragment>", "")
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n" + GLASS_FRAG)
      // FAR AWAY, CALM DOWN. Past a few hundred metres a window is a pixel,
      // and its relief and mirror-glass reflection alias into shimmering
      // stripes. Fade the normal map out and rough the glass up with
      // distance — what a camera sees of a far tower anyway.
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nfloat farK = smoothstep(320.0 * gFar, 1300.0 * gFar, length(vViewPosition));\nroughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.5), farK);\nvec3 recN = vec3(0.0); float recK = 0.0; vec2 recGx = dFdx(vMapUv), recGy = dFdy(vMapUv);\n" + WINDOW_VARIATION + REVEAL_FRAG + "\nroughnessFactor = mix(roughnessFactor, 0.85, recK);")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - farK * 0.6;\nmetalnessFactor *= 1.0 - winShade * winM;\nmetalnessFactor *= 1.0 - recK;")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, farK));\nnormal = normalize(mix(normal, recN, recK));\n" +
        // OIL-CANNING. No curtain wall is one flat mirror: every pane is set
        // a fraction of a degree off true, so the city it reflects breaks
        // into a faint grid of slightly different images, pane by pane.
        // Glass fronts only, on the panes, gone with the rest of the relief
        // past ~320 m (where it would shimmer). ~2.5 degrees at most.
        "normal = normalize(normal + vec3(wh1 - 0.5, wh2 - 0.5, fract(wh1 * 7.31) - 0.5) * (uGlassP.x > 0.0 ? uGlassP.y : 0.09) * uGlassy * winM * (1.0 - farK));");
  };
  mat.customProgramCacheKey = () => "bw-real-facade-lit-ao-far-win-paint-reveal-oil-glass2-occ-trace";
  return { key: spec.key, bayW: spec.bayW, floorH: spec.floorH, mat, masonry: spec.masonry, glass: spec.glass,
    win: spec.win, lintel: spec.lintel, winStyle: spec.winStyle, pier: spec.pier, brow: spec.brow, pop: spec.pop, jit: spec.winJitter ?? 0, frameCol: spec.frameCol,
    belt: ((d) => d?.belt === "band" ? [1 / 128, 7 / 128, 0.09] as [number, number, number] : d?.belt === "dentil" ? [1 / 128, 9 / 128, 0.06] as [number, number, number]
      // a concrete frame's floor slab, its edge ~10 cm past the infill
      : d?.belt === "slab" ? [0, 11 / 128, 0.1] as [number, number, number] : undefined)(detailOf(spec)),
    // a window in a wall, not a wall of glass: what can carry a sill
    punched: !spec.glass && !spec.noWin && !spec.winJitter && spec.win.y1 - spec.win.y0 < 0.8 && spec.win.x1 - spec.win.x0 < 0.86 };
}


/**
 * Every elevation in the pattern book, built on first use. The book holds
 * several hundred elevations and a town wears a fraction of them (a young
 * town has no curtain walls, an old one no mass timber), so an elevation's
 * canvases, textures and material are made the first time a building asks
 * for it, and only then cost memory on the GPU.
 */
/**
 * THE TOP OF A BUILDING, from its own elevation (addVolume, mainWalls). A
 * masonry front finishes in an ATTIC: the last storey under the cornice with
 * short, square windows in the same wall, the way every Beaux-Arts, Chicago
 * and deco front ends. A curtain wall or a modern slab finishes in a SCREEN:
 * a storey of louvres hiding the plant, in the cladding's own metal. Both
 * are derived, so every family in the book has one: "brick#2@attic".
 */
function topSpec(f: FamilySpec, mod: string): FamilySpec | null {
  if (mod === "attic") {
    const cx = (f.win.x0 + f.win.x1) / 2, hw = Math.min((f.win.x1 - f.win.x0) / 2, 0.24);
    return { ...f, win: { x0: cx - hw, x1: cx + hw, y0: 0.36, y1: 0.7 }, winStyle: f.winStyle === "pair" || f.winStyle === "triple" ? f.winStyle : "rect",
      lintel: "none", shutter: undefined, mullions: [1, 1], winJitter: 0 };
  }
  if (mod === "screen") return { ...f, noWin: true, wall: louvreWall(f.frameCol), over: undefined, reveal: 2.4, wallRough: 0.5 };
  return null;
}
/** Horizontal louvres: blades with a lit top edge and a dark gap under, every 9 px, in a frame every bay. */
function louvreWall(frame: string): Painter {
  return (g, w, h) => {
    const base = shade(frame, 1.25);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 9) {
      g.fillStyle = shade(frame, 0.7); g.fillRect(0, y + 5, w, 4);
      g.fillStyle = shade(frame, 1.55); g.fillRect(0, y, w, 1.5);
    }
    g.fillStyle = shade(frame, 0.85);
    for (let x = 0; x < w; x += w / 2) g.fillRect(x, 0, 4, h);
  };
}

function makeFamilies(seed: number, onBuild?: (f: Family) => void): Record<string, Family> {
  const specs = new Map<string, () => Family>();
  const specOf = new Map<string, FamilySpec>();
  FAMILY_SPECS.forEach((f, i) => {
    specs.set(f.key, () => buildFamily(f, (seed * 31 + i * 977) % 2147483646 + 1));
    specOf.set(f.key, f);
    // the family's other elevations, keyed "brick#1", "brick#2"...
    (VARIANTS[f.key] ?? []).forEach((v, j) => {
      const key = `${f.key}#${j + 1}`;
      specOf.set(key, { ...f, ...v, key });
      specs.set(key, () => ({ ...buildFamily({ ...f, ...v, key }, (seed * 31 + i * 977 + (j + 1) * 7919) % 2147483646 + 1), key: f.key }));
    });
  });
  // the derived tops, on demand: "brick#2@attic", "glass@screen"
  const derive = (k: string) => {
    const [base, mod] = k.split("@");
    const f = specOf.get(base), t = f && topSpec(f, mod);
    if (!f || !t) return null;
    let hsh = 7; for (let i = 0; i < k.length; i++) hsh = (hsh * 31 + k.charCodeAt(i)) % 2147483646;
    const mk = () => ({ ...buildFamily({ ...t, key: k }, ((seed * 131 + hsh) % 2147483646) + 1), key: f.key.split("#")[0] });
    specs.set(k, mk);
    return mk;
  };
  const built: Record<string, Family> = {};
  return new Proxy(built, {
    get(t, k) {
      if (typeof k !== "string") return undefined;
      let f = t[k];
      if (!f) { const mk = specs.get(k) ?? (k.includes("@") ? derive(k) : null); if (!mk) return undefined; f = t[k] = mk(); onBuild?.(f); }
      return f;
    },
    has: (_t, k) => typeof k === "string" && (specs.has(k) || (k.includes("@") && !!derive(k))),
  });
}

/** Roofing at 16 m a repeat: strips with lapped seams, patching, grit. */
function roofTex(): THREE.CanvasTexture {
  const { c, g } = makeCanvas(256, 256);
  let s = 57; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.fillStyle = "#f2f2f2"; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 26; i++) {                           // patches and ponding stains
    const v = 200 + rnd() * 50 | 0;
    g.fillStyle = `rgba(${v},${v},${v - 4},0.35)`;
    g.fillRect(rnd() * 256, rnd() * 256, 10 + rnd() * 50, 8 + rnd() * 30);
  }
  for (let i = 0; i < 5000; i++) { const v = 170 + rnd() * 85 | 0; g.fillStyle = `rgba(${v},${v},${v},0.5)`; g.fillRect(rnd() * 256, rnd() * 256, 1.5, 1.5); }
  for (let y = 0; y < 256; y += 32) { g.fillStyle = "rgba(120,120,120,0.35)"; g.fillRect(0, y, 256, 1.5); g.fillStyle = "rgba(255,255,255,0.4)"; g.fillRect(0, y + 1.5, 256, 1); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.repeat.set(0.25, 0.25);
  return t;
}

/**
 * THE OTHER ROOFINGS (owner 2026-12-08, "give the roofs their own textures").
 * Same 16 m repeat and about the same mean as roofTex, so the vertex colour
 * still sets the tone: only the surface changes.
 *  - gravel: river-stone ballast or tar-and-gravel, a dense speckle of stones
 *    of every shade, thinner in drifts where the wind has scoured it;
 *  - tar: a built-up roof's flood coat, mottled, with the felt plies' faint
 *    laps every metre and the odd crack;
 *  - cap: a granulated cap sheet in metre-wide rolls, each a shade off the
 *    next, a dark lap line at each roll's edge.
 */
function roofTexOf(kind: RoofKind): THREE.CanvasTexture {
  if (kind === "membrane") return roofTex();
  const { c, g } = makeCanvas(256, 256);
  let s = kind === "gravel" ? 91 : kind === "tar" ? 173 : 239;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  if (kind === "gravel") {
    g.fillStyle = "#dcdcdc"; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 26000; i++) {
      const v = 150 + rnd() * 105 | 0, w = rnd() < 0.5 ? 1 : 2, warm = (rnd() - 0.5) * 18 | 0;
      g.fillStyle = `rgb(${Math.min(255, v + warm)},${v},${Math.max(0, v - warm)})`; g.fillRect(rnd() * 256, rnd() * 256, w, w);
    }
    for (let i = 0; i < 9; i++) { g.fillStyle = "rgba(90,88,84,0.16)"; g.beginPath(); g.ellipse(rnd() * 256, rnd() * 256, 8 + rnd() * 22, 4 + rnd() * 10, rnd() * 3, 0, 7); g.fill(); }
  } else if (kind === "tar") {
    g.fillStyle = "#e4e4e4"; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 70; i++) {
      const v = rnd() < 0.5 ? 0 : 255;
      g.fillStyle = `rgba(${v},${v},${v},${0.05 + rnd() * 0.08})`;
      g.beginPath(); g.ellipse(rnd() * 256, rnd() * 256, 6 + rnd() * 30, 4 + rnd() * 18, rnd() * 3, 0, 7); g.fill();
    }
    for (let y = 0; y < 256; y += 16) { g.fillStyle = "rgba(0,0,0,0.12)"; g.fillRect(0, y, 256, 1); }
    g.strokeStyle = "rgba(0,0,0,0.18)"; g.lineWidth = 0.8;
    for (let i = 0; i < 14; i++) { let x = rnd() * 256, y = rnd() * 256; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += (rnd() - 0.5) * 18; y += (rnd() - 0.5) * 18; g.lineTo(x, y); } g.stroke(); }
    for (let i = 0; i < 3000; i++) { const v = 190 + rnd() * 60 | 0; g.fillStyle = `rgba(${v},${v},${v},0.35)`; g.fillRect(rnd() * 256, rnd() * 256, 1, 1); }
  } else {
    for (let x = 0; x < 256; x += 16) {
      const v = 226 + (rnd() - 0.5) * 22 | 0;
      g.fillStyle = `rgb(${v},${v},${v - 2})`; g.fillRect(x, 0, 16, 256);
      g.fillStyle = "rgba(0,0,0,0.22)"; g.fillRect(x, 0, 1, 256);
      g.fillStyle = "rgba(255,255,255,0.25)"; g.fillRect(x + 1, 0, 1, 256);
    }
    for (let i = 0; i < 12000; i++) { const v = 170 + rnd() * 85 | 0; g.fillStyle = `rgba(${v},${v},${v},0.4)`; g.fillRect(rnd() * 256, rnd() * 256, 1, 1); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.repeat.set(0.25, 0.25);
  return t;
}
/** A roof buffer: the membrane's "roof", or one of the other roofings' "roof:<kind>". */
const isRoof = (name: string) => name === "roof" || name.startsWith("roof:");

// AERIAL PERSPECTIVE. Air between the eye and a far building scatters sky
// light into the view, so distance reads as a fade toward the haze colour —
// the same #bdd1e6 the MapLibre sky fogs its ground to (style.ts skySpec), so
// the far city dissolves into the air the sky is made of. Without it every
// block is as crisp and contrasty a kilometre off as at the kerb, which is
// what makes a city look like a model on a table. Mixed in after the colour
// space conversion, in display sRGB, where the sky colour is defined.
const HAZE = {
  hazeCol: { value: new THREE.Color(0.742, 0.818, 0.9) },
  hazeNear: { value: 300 },
  hazeFar: { value: 4000 },
  hazeCap: { value: 0.5 },
  // not the haze's: the frame counter the near shadow turns its taps by (nearShadow.ts), which every lit material carries
  bwFrame: SHADOW_FRAME,
};
// THE WIND IN THE TREES. A breeze moves a street tree's crown a hand's
// breadth at the top and not at all at the trunk: each crown leans downwind
// with the square of its height above the fork, in two slow periods phased by
// where the tree stands, so a row of trees ripples instead of nodding as one.
// The downwind bearing is the cloud field's. (Shape parameters set by eye:
// ~10 cm at the top of a 7 m crown, periods of ~6 s and ~2 s.)
const WIND = { leafT: { value: 0 }, leafWind: { value: new THREE.Vector2(7.4, 3.1).normalize() } };
function addSway(mat: THREE.Material) {
  const prev = mat.onBeforeCompile;
  const k0 = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, WIND);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float leafT;\nuniform vec2 leafWind;")
      .replace("#include <project_vertex>", `#include <project_vertex>
#ifdef USE_INSTANCING
{
  // the view space is the world's, eye-centred and unrotated: a world push is a view push
  vec2 ip = instanceMatrix[3].xy;
  float hz = max(transformed.z - 2.8, 0.0);
  float ph = dot(ip, vec2(0.13, 0.09));
  float s = 0.55 + 0.35 * sin(leafT * 1.05 + ph) + 0.2 * sin(leafT * 3.1 + ph * 1.7);
  mvPosition.xy += leafWind * (s * hz * hz * 0.0055);
  gl_Position = projectionMatrix * mvPosition;
}
#endif`);
  };
  mat.customProgramCacheKey = () => k0 + "+sway";
}
// FLICKER PROBE. Address-bar switches that each take one suspect out of
// the picture, for hunting a flicker on the owner's own machine:
//   ?noclouds   no cloud shadows       ?noshadows  no sun shadows
//   ?notraffic  cars and people still  (?post=off already drops the finishing pass)
const PROBE = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
const NO_CLOUDS = PROBE.has("noclouds"), NO_SHADOWS = PROBE.has("noshadows"), NO_TRAFFIC = PROBE.has("notraffic");
// ?nohdr: Ultra without its own frame (before/after review shots)
const HDR_OFF = PROBE.has("nohdr");
// ?nomirror: Ultra with the reflection probe only (reflect.ts)
const MIRROR_OFF = PROBE.has("nomirror");
// ?norefine: Ultra without the averaging of a resting view's frames (frame.ts)
const REFINE_OFF = PROBE.has("norefine");
// ?noskylight: Ultra with the sky lighting every place alike; ?nobounce: without the light thrown back by sunlit walls
const SKYLIGHT_OFF = PROBE.has("noskylight"), BOUNCE_OFF = PROBE.has("nobounce");
const SKY_RES = Number(PROBE.get("skyres") ?? 0) || 0;
/** How many frames a view that has come to rest goes on being redrawn for, so its average fills in. */
const REFINE_FRAMES = 48;
// every lit material learns the near shadow map before the first one is compiled (nearShadow.ts)
const NEAR_SHADOW_OK = installNearShadowChunk() && !PROBE.has("nonear");
/**
 * SNOW LIES ON EVERYTHING THAT FACES THE SKY. The snowpack (cityVisuals
 * snowCoverAt) used to reach the buildings as one colour lift on the flat
 * roofs: every roof the same flat grey-white, and nothing else in the city
 * touched. Now every lit surface above the street that faces up takes it:
 * flat and pitched roofs (snow holds to ~60 degrees of pitch: up to a slope
 * whose normal is 0.45 off the vertical), setbacks, parapets, canopies, the
 * tops of cars, the crowns of trees. It lies unevenly, as snow does — wind
 * scours some of a roof and drifts the rest — so a thin cover is a patchwork
 * with the roof showing through and a deep one a near-continuous blanket.
 * Settled snow: albedo ~0.8, a touch blue, matte (no metal, rough), and its
 * surface is softer than the roof under it. The street itself is left to
 * the ground materials (ploughed carriageways, shovelled walks: applyWeather).
 * Shape parameters (the noise scales, the patchiness) set by eye.
 */
// bwRoofBare: 1 while a lens paints the roofs. A lens is a reading of the
// market, and its colours live on the roofs; snow lying over them buried the
// whole map in one white sheet (owner, 2026-12-12: "the demand layer doesnt
// show up well in the snow"). Under a lens the roofs are swept.
const SNOW_U = { bwSnow: { value: 0 }, bwRoofBare: { value: 0 } };
/**
 * DRAW WITHOUT THE WEATHER. The Build desk's model and the property file's
 * share the city's materials, and with them its snowpack: in a winter month
 * the drawing you were shaping came out plastered white and speckled (owner,
 * 2026-12-12: "get rid of snow when you're designing on the build desk").
 * A model is a drawing, not the street in January: its draw runs with no snow.
 */
export function renderWithoutSnow(draw: () => void) {
  const was = SNOW_U.bwSnow.value;
  SNOW_U.bwSnow.value = 0;
  try { draw(); } finally { SNOW_U.bwSnow.value = was; }
}
// Snow, round two (owner, 2026-12-11: "looks like shit"). The first cut was a
// flat white wash: every roof one smooth cream slab, the street untouched.
// What makes snow read as snow, and what this now draws:
//  - RELIEF. Snow is never a flat sheet: wind ripples it and drifts it into
//    soft mounds. A height field (two scales of noise, metres to tens of
//    metres) bends the normal, so the low sun picks out the ripples and the
//    shaded side of each drift goes blue in the sky's light.
//  - COLOUR. Fresh snow is the whitest thing in the city (albedo ~0.85-0.9,
//    neutral to a touch blue). Under a deep cover it is near-continuous; a
//    thin one is a patchwork whose bare parts still carry a frost.
//  - THE STREET. Footways, kerbs, lots and plazas take it too (BW_SNOW_GROUND,
//    each at its own share: a shovelled walk or a trodden plaza is grey slush
//    and banks, a lot or yard lies under it); the carriageway is ploughed and
//    stays dark.
//  - WINDWARD WALLS. A northeaster plasters the walls that face it with a
//    crust of snow, in streaks; the lee walls stay bare.
//  - GLINTS. Close in, the odd crystal catches the sun.
// Shape parameters (noise scales, shares, the glint threshold) set by eye.
const SNOW_GLSL = `
#ifdef BW_SNOW
if (bwSnow > 0.0) {
  vec3 swp = vHazeP + cloudEye;
  // (the eye space is the world's, unrotated: this normal is the world's)
  float sUp = smoothstep(0.35, 0.75, normal.z);
  #ifdef BW_SNOW_GROUND
  float sAbove = float(BW_SNOW_GROUND);
  #else
  float sAbove = smoothstep(0.4, 1.2, swp.z);
  #endif
  // where the wind leaves it and where it drifts
  float sN = 0.5 * cNoise(swp.xy * 0.16) + 0.3 * cNoise(swp.xy * 0.62 + vec2(3.1, 1.7)) + 0.2 * cNoise(swp.xy * 2.4 + vec2(7.7, 2.9));
  float sD = bwSnow * 1.35 - 0.5 + (sN - 0.5) * 1.1;
  float sK = smoothstep(-0.15, 0.3, sD);
  // a frost over the bare patches: under any cover nothing up-facing is quite bare
  sK = max(sK, 0.25 * smoothstep(0.0, 0.5, bwSnow) * (0.55 + 0.45 * cNoise(swp.xy * 5.0 + vec2(1.3, 8.1))));
  sK *= sUp * sAbove;
  #ifdef BW_ROOF
  sK *= 1.0 - bwRoofBare;
  #endif
  #ifndef BW_SNOW_GROUND
  // the windward walls (the storm comes in from the north-east on this coast)
  float sFace = max(0.0, dot(normal.xy, vec2(0.6, 0.8))) * (1.0 - sUp);
  float sStreak = cNoise(vec2((swp.x - swp.y) * 0.9, swp.z * 0.35)) * 0.7 + cNoise(vec2((swp.x - swp.y) * 3.1, swp.z * 1.7)) * 0.3;
  float sWall = sFace * smoothstep(0.45, 0.8, sStreak) * smoothstep(0.2, 0.8, bwSnow) * 0.25 * sAbove;
  #else
  float sWall = 0.0;
  #endif
  #ifdef BW_ROOF
  sWall *= 1.0 - bwRoofBare;
  #endif
  float sAll = clamp(sK + sWall, 0.0, 1.0);
  if (sAll > 0.0) {
    // the relief: ripples a couple of metres across on mounds of ten or so
    vec2 sp = swp.xy;
    float e = 0.3;
    #define SH(q) (0.65 * cNoise((q) * 0.11 + vec2(4.0, 2.0)) * 9.0 + 0.35 * cNoise((q) * 0.9 + vec2(9.0, 5.0)) * 1.1)
    vec2 sg = vec2(SH(sp + vec2(e, 0.0)) - SH(sp - vec2(e, 0.0)), SH(sp + vec2(0.0, e)) - SH(sp - vec2(0.0, e))) / (2.0 * e);
    #undef SH
    vec3 sNrm = normalize(vec3(-sg * 0.7, 1.0));
    normal = normalize(mix(normal, sNrm, sK));
    // fresh snow, and the grey of trodden slush on the ground
    vec3 sCol = vec3(0.84, 0.87, 0.92) * (0.94 + 0.08 * sN);
    #ifdef BW_SNOW_GROUND
    sCol *= mix(0.68, 0.95, smoothstep(0.35, 0.7, cNoise(sp * 0.45 + vec2(2.2, 6.6))));
    #endif
    diffuseColor.rgb = mix(diffuseColor.rgb, sCol, sAll);
    #ifdef STANDARD
    roughnessFactor = mix(roughnessFactor, 0.72, sAll);
    metalnessFactor = mix(metalnessFactor, 0.0, sAll);
    #endif
    // glints, close in: a crystal at the mirror angle to the sun
    float sDist = length(vHazeP);
    if (sDist < 350.0 && sK > 0.5) {
      vec2 cell = floor(sp * 9.0);
      float hsh = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
      vec3 rv = reflect(normalize(vHazeP), normal);
      float al = max(0.0, dot(rv, normalize(cloudSun)));
      totalEmissiveRadiance += vec3(1.0, 0.98, 0.94) * step(0.985, hsh) * pow(al, 6.0) * 2.5 * (1.0 - sDist / 350.0) * sK;
    }
  }
}
#endif`;

const hazed = new WeakSet<THREE.Material>();
/** Lit materials that never carry lying snow (the sea, the street's own sheets). */
const noSnow = new WeakSet<THREE.Material>();
/** Ground materials that take the snow at street level, and how much of it (a shovelled walk less than a yard). */
const groundSnow = new WeakMap<THREE.Material, number>();
function snowsOver<M extends THREE.Material>(m: M, share: number): M { groundSnow.set(m, share); return m; }
/** Roof materials: the lens's surface, swept of snow while a lens is up (bwRoofBare). */
const roofSurface = new WeakSet<THREE.Material>();
function roofing<M extends THREE.Material>(m: M): M { roofSurface.add(m); return m; }
function addHaze(mat: THREE.Material) {
  if (hazed.has(mat)) return;
  hazed.add(mat);
  const m = mat as THREE.Material & { isShadowMaterial?: boolean };
  const k0 = mat.customProgramCacheKey();
  const prev = mat.onBeforeCompile;
  // a shadow catcher is all alpha: its shadows thin out with distance instead
  const mix = m.isShadowMaterial ? "gl_FragColor.a *= 1.0 - hz;" : "gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeCol, hz);";
  // the shadow catcher lies over the harbour too and already lays the
  // cloud's shade on it; the sea's own sun only gives up its glitter
  const ck = k0 === "bw-sea" ? "0.3" : "1.0";
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, HAZE, CLOUD, SKYLIGHT_U, SNOW_U);
    const snowy = !noSnow.has(mat) && k0 !== "bw-sea" && !m.isShadowMaterial;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vHazeP;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvHazeP = mvPosition.xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", (snowy ? "#define BW_SNOW\n" : "") + (snowy && groundSnow.has(mat) ? "#define BW_SNOW_GROUND " + groundSnow.get(mat)!.toFixed(2) + "\n" : "") + (snowy && roofSurface.has(mat) ? "#define BW_ROOF\n" : "") + "#include <common>\nvarying vec3 vHazeP;\nuniform vec3 hazeCol;\nuniform float hazeNear, hazeFar, hazeCap, bwSnow, bwRoofBare;" + CLOUD_GLSL + SKYLIGHT_GLSL)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + SNOW_GLSL)
      // Ultra: the sky's light, by how much of the sky this place sees
      // (skylight.ts), read a few metres out from the surface, in the air it faces
      .replace("#include <lights_fragment_begin>", "#include <lights_fragment_begin>\nfloat bwSo = 1.0;\n#if defined( RE_IndirectDiffuse )\nif (bwSkyOn > 0.0) { bwSo = bwSkyOpen(vHazeP + cloudEye + geometryNormal * 3.0 + vec3(0.0, 0.0, 0.5)); irradiance *= bwSo; }\n#endif")
      .replace("#include <lights_fragment_maps>", "#include <lights_fragment_maps>\n#if defined( RE_IndirectDiffuse )\niblIrradiance *= bwSo;\n#endif")
      // the view space is the world's, eye-centred and unrotated: the world
      // point is the eye plus the view offset (cloudEye, not cameraPosition)
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n{ float cs = cloudSunlight(vHazeP + cloudEye, " + ck + "); reflectedLight.directDiffuse *= cs; reflectedLight.directSpecular *= cs; }")
      .replace("gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );", "gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() * cloudSunlight(vHazeP + cloudEye, 1.0) ) );")
      .replace("#include <fog_fragment>", `{ float hz = smoothstep(hazeNear, hazeFar, length(vHazeP)) * hazeCap; ${mix} }\n#include <fog_fragment>`);
  };
  mat.customProgramCacheKey = () => k0 + "+haze+cloud+sky+snow" + (m.isShadowMaterial ? "s" : "") + (noSnow.has(mat) ? "n" : "") + (groundSnow.has(mat) ? "g" + groundSnow.get(mat) : "") + (roofSurface.has(mat) ? "r" : "");
  mat.needsUpdate = true;
}

// ---- the player's design --------------------------------------------------
// What the Build desk offers. The facade names are the elevations VARIANTS
// paints, in order (#0 is the family's own); the paints are the trim colours
// the generator already uses; nothing here is priced (BuildingDesign).
export const TRIM_PAINTS: { name: string; rgb: number[] }[] = [
  { name: "Stone", rgb: [1, 1, 1] },
  { name: "Green", rgb: [0.42, 0.55, 0.45] },
  { name: "Black", rgb: [0.3, 0.3, 0.32] },
  { name: "Terracotta", rgb: [0.98, 0.66, 0.5] },
  { name: "Grey", rgb: [0.8, 0.8, 0.8] },
];
// the shelves the Build desk shows; the later pattern-book families add their own entries below
export { FACADE_GROUPS, type FacadeGroup } from "./patternbook/types";
export interface FacadeStyle { key: string; group: FacadeGroup; name: string; era: string; maxFloors: number; variants: string[] }
/**
 * FACADES TAKEN OFF THE BUILD DESK (owner, 2026-12-15: "remove what many would
 * consider near duplicates"). Each is a near copy of another on the shelf, by
 * the desk's own swatches side by side: the same grid in another tint (the
 * plain glass curtain wall's own variants are blue, dark, silver and green),
 * the same X-braced or finned glass, the same red-brick sash front under three
 * period names. Off the menu only: the city still draws them, and a design
 * that names one keeps it (the desk shows it while it is the one chosen).
 * The one kept of each set is first in its comment.
 */
export const OFF_THE_DESK = new Set([
  "blueglass", "greenglass", "silverglass",          // glass curtain wall
  "roseglass", "goldglass", "goldanodized",          // bronze glass
  "bracedtube", "hightech",                          // diagrid
  "wavefins", "baguetteglass",                       // vertical fins
  "stripglass",                                      // ribbon windows
  "neogeorgian", "schoolbrick", "federal", "phillyrow", // Colonial Revival (georgian)
  "pwa",                                             // stripped classical
  "venetian",                                        // Victorian Gothic
  "beachdeco",                                       // Streamline Moderne
  "spanishcolonial", "mission",                      // Spanish Revival (stucco)
  "tripledecker", "lowcountry",                      // clapboard
  "terminal",                                        // loft / warehouse
  "pumphouse", "brewery",                            // power station
]);
export const FACADE_STYLES: FacadeStyle[] = [
  { key: "clapboard", group: "street", name: "Clapboard", era: "timber, to 1950", maxFloors: 3, variants: ["Painted boards", "Wide boards, shutters", "Pedimented", "Paired sash, shutters"] },
  { key: "brick", group: "street", name: "Red brick", era: "walk-up, 1870-1930", maxFloors: 14, variants: ["Common red", "Italianate arches", "Federal, shuttered", "Painted, round-arched"] },
  { key: "buff", group: "street", name: "Buff brick", era: "1890-1940", maxFloors: 16, variants: ["Buff", "Pale, segmental", "Tan, paired", "Grey-buff, pedimented"] },
  { key: "brownstone", group: "street", name: "Brownstone", era: "row house, 1850-1900", maxFloors: 8, variants: ["Chocolate", "Light, arched", "Dark, pedimented", "Mauve, segmental"] },
  { key: "stone", group: "ornament", name: "Limestone", era: "Beaux-Arts, 1890-1930", maxFloors: 40, variants: ["Limestone", "White, arched", "Sandstone, pedimented", "Granite, paired"] },
  { key: "deco", group: "ornament", name: "Art deco", era: "1925-1940", maxFloors: 99, variants: ["Cream piers", "Pale, green spandrels", "Grey, bronze spandrels", "Terracotta pink"] },
  { key: "decobrick", group: "ornament", name: "Deco brick", era: "1925-1945", maxFloors: 99, variants: ["Tan", "Brown", "Light buff", "Red"] },
  { key: "industrial", group: "works", name: "Loft / warehouse", era: "1880-1950", maxFloors: 12, variants: ["Red factory", "Dark, segmental", "Buff", "Concrete frame"] },
  { key: "modern", group: "postwar", name: "Post-war panel", era: "1950-1990", maxFloors: 40, variants: ["Beige panel", "White, wide glass", "Tan, paired", "Brick and glass"] },
  { key: "ribbon", group: "postwar", name: "Ribbon windows", era: "International Style, 1955-1975", maxFloors: 99, variants: ["White bands", "Grey bands", "Black tower", "Tan bands"] },
  { key: "grid", group: "postwar", name: "Concrete grid", era: "1960-1980", maxFloors: 99, variants: ["Concrete", "White grid", "Deep-set, grey", "Brown brick grid"] },
  { key: "glass", group: "glass", name: "Glass curtain wall", era: "1960-today", maxFloors: 99, variants: ["Blue-grey", "Dark", "Silver", "Green"] },
  { key: "bronze", group: "glass", name: "Bronze glass", era: "1970-1990", maxFloors: 99, variants: ["Bronze", "Deep bronze", "Smoked grey", "Black glass"] },
  { key: "blueglass", group: "glass", name: "Blue glass", era: "1990-today", maxFloors: 99, variants: ["Blue-green", "Deep blue", "Teal", "Silver-blue"] },
  { key: "blackglass", group: "glass", name: "Dark tower", era: "1958-1975", maxFloors: 99, variants: ["Bronze I-beams", "Jet", "Green-black", "Blue-black"] },
  { key: "greenglass", group: "glass", name: "Emerald glass", era: "1985-today", maxFloors: 99, variants: ["Emerald", "Aqua", "Sea green", "Deep green"] },
  { key: "silverglass", group: "glass", name: "Mirror glass", era: "1980-today", maxFloors: 99, variants: ["Silver", "Steel", "Champagne", "Ice blue"] },
  { key: "fins", group: "glass", name: "Vertical fins", era: "2000-today", maxFloors: 99, variants: ["Aluminium fins", "Black fins", "Bronze fins", "White fins"] },
  { key: "precast", group: "postwar", name: "White precast", era: "1975-2000", maxFloors: 60, variants: ["White", "Sand", "Rose", "Grey, paired"] },
  { key: "pomo", group: "postwar", name: "Postmodern granite", era: "1982-1998", maxFloors: 80, variants: ["Rose granite", "Green granite", "Red, arched", "Beige"] },
  { key: "castiron", group: "ornament", name: "Cast iron", era: "1850-1890", maxFloors: 8, variants: ["Cream, segmental", "White, arched", "Verdigris grey", "Tan, square-headed"] },
  { key: "gothic", group: "ornament", name: "Victorian Gothic", era: "1860-1895", maxFloors: 8, variants: ["Red, banded", "Cream bands", "Dark red, round", "Buff and red"] },
  { key: "romanesque", group: "ornament", name: "Romanesque", era: "1880-1900", maxFloors: 12, variants: ["Red sandstone", "Brown, paired", "Granite", "Buff"] },
  { key: "terracotta", group: "ornament", name: "Glazed terra cotta", era: "1890-1930", maxFloors: 60, variants: ["White", "Cream", "Grey-white", "Buff and orange"] },
  { key: "daylight", group: "works", name: "Daylight factory", era: "1905-1935", maxFloors: 10, variants: ["Concrete, green sash", "Grey, dark sash", "Buff, red sash", "Fine sash"] },
  { key: "georgian", group: "street", name: "Colonial Revival", era: "1900-1945", maxFloors: 16, variants: ["Flemish bond, keystones", "Shuttered", "Light, flat lintels", "Dark, arched"] },
  { key: "tudor", group: "street", name: "Tudor Revival", era: "1915-1935", maxFloors: 4, variants: ["Dark timbers", "Tan stucco", "Black and white", "Brown timbers"] },
  { key: "stucco", group: "street", name: "Spanish Revival", era: "1915-today", maxFloors: 6, variants: ["Cream", "Sand, arched", "White, shuttered", "Tan, paired"] },
  { key: "moderne", group: "ornament", name: "Streamline Moderne", era: "1933-1950", maxFloors: 10, variants: ["Cream", "White", "Pink", "Mint"] },
  { key: "whitebrick", group: "postwar", name: "White brick", era: "1945-1970", maxFloors: 30, variants: ["Glazed white", "Grey", "Cream", "Greige, wide"] },
  { key: "midcentury", group: "postwar", name: "Enamel panel", era: "1950-1972", maxFloors: 12, variants: ["Turquoise", "Orange", "Blue", "Yellow"] },
  { key: "brutalist", group: "postwar", name: "Board-formed concrete", era: "1962-1980", maxFloors: 40, variants: ["Concrete", "Dark, small lights", "Warm", "Grey, tall lights"] },
  { key: "newstone", group: "new", name: "New limestone", era: "2000-today", maxFloors: 70, variants: ["Limestone", "Keystoned", "Pale, paired", "Warm"] },
  { key: "fibercement", group: "new", name: "Two-tone panel", era: "2003-today", maxFloors: 7, variants: ["White and charcoal", "Grey and blue", "White and rust", "Sage and white"] },
  { key: "metalpanel", group: "new", name: "Metal panel", era: "2005-today", maxFloors: 30, variants: ["Zinc", "Black", "Champagne", "Weathered bronze"] },
  { key: "stackbrick", group: "new", name: "Stack-bond brick", era: "2008-today", maxFloors: 14, variants: ["Charcoal", "White", "Red", "Grey"] },
  { key: "rainscreen", group: "new", name: "Terracotta rainscreen", era: "2010-today", maxFloors: 40, variants: ["Terracotta", "Buff", "Grey", "Orange"] },
  { key: "timber", group: "new", name: "Mass timber", era: "2016-today", maxFloors: 18, variants: ["Cedar", "Light", "Dark", "Silvered"] },
  { key: "diagrid", group: "glass", name: "Diagrid", era: "2005-today", maxFloors: 99, variants: ["Blue, silver steel", "White steel", "Green, dark steel", "Silver"] },
  { key: "pixel", group: "glass", name: "Fritted glass", era: "2010-today", maxFloors: 99, variants: ["White frit", "Grey", "Pale blue"] },
  ...BOOK_PICKER,
];
// THE HEIGHTS A TOP IS OFFERED AT (owner, 2026-12-08: "a lot of these don't
// work really any time"). They used to be gable and hip to 4 floors, mansard to
// 12 and every crown from 15, which left a 5-14 storey building with Auto, Flat
// and Mansard. Built practice is wider: pitched roofs on 6-8 storey walk-ups
// and mansion blocks, mansards on 18-20 storey Beaux-Arts hotels (the Plaza,
// 1907, 19 storeys), and a penthouse setback, a mast or a spire on a mid-rise
// deco or office block. Looks only: nothing priced reads a roof or a crown.
export const ROOF_CHOICES: { key: NonNullable<BuildingDesign["roof"]>; name: string; maxFloors: number }[] = [
  { key: "flat", name: "Flat", maxFloors: 999 },
  { key: "gable", name: "Gable", maxFloors: 8 },
  { key: "hip", name: "Hipped", maxFloors: 8 },
  { key: "mansard", name: "Mansard", maxFloors: 20 },
  // (owner, 2026-12-15: "a few more roof styles") the barn and Dutch Colonial
  // gambrel, the lean-to shed of a modern house or a mill, and the factory's
  // north-light sawtooth, which the city already drew on its own mills
  { key: "gambrel", name: "Gambrel", maxFloors: 6 },
  { key: "shed", name: "Shed (single slope)", maxFloors: 8 },
  { key: "sawtooth", name: "Sawtooth", maxFloors: 6 },
];
export const CROWN_CHOICES: { key: NonNullable<BuildingDesign["crown"]>; name: string; minFloors: number }[] = [
  { key: "none", name: "Flat top", minFloors: 6 },
  { key: "setback", name: "Setback", minFloors: 6 },
  { key: "mast", name: "Crown and mast", minFloors: 6 },
  { key: "spire", name: "Spire", minFloors: 8 },
  // the crowns the city draws on its own towers (towerTop), named: above the
  // priced height, as the street's own crowns stand
  { key: "lantern", name: "Glass lantern", minFloors: 10 },
  { key: "slant", name: "Sloped top", minFloors: 12 },
  { key: "helipad", name: "Helipad", minFloors: 20 },
  { key: "ziggurat", name: "Stepped ziggurat", minFloors: 10 },
  { key: "chateau", name: "Château roof", minFloors: 8 },
  { key: "pinnacles", name: "Gothic pinnacles", minFloors: 8 },
];
/** The crowns of towerTop's own repertoire a player can name, by the branch that draws them. */
const NAMED_GLASS_CROWNS = new Set(["lantern", "slant", "helipad"]);
const NAMED_MASONRY_CROWNS = new Set(["ziggurat", "chateau", "pinnacles"]);
/** The fewest floors any crown is offered from. */
export const CROWN_MIN_FLOORS = Math.min(...CROWN_CHOICES.map((c) => c.minFloors));
/** Whether a building of `floors` takes the named crown. */
export const crownFits = (crown: string | undefined, floors: number) => {
  const c = CROWN_CHOICES.find((x) => x.key === crown);
  return !!c && floors >= c.minFloors;
};

/**
 * WHAT THE PLAYER NAMED, FIELD BY FIELD (owner, 2026-12-11: "once you make a
 * change or two in the build desk they dont do anything"). Each field
 * overrides only what it names; everything left out is the street's, so a
 * roof, a crown, a corner or a second material never repaints or reshapes
 * the rest of the building. `paint` is set only where the player chose a
 * facade or a trim: that, and only that, replaces the owner's paint scheme
 * (livery) and the street's own second cladding.
 */
type VolumeOv = { variant?: string; trim?: number; roof?: BuildingDesign["roof"]; base?: BuildingDesign["base"]; depth?: BuildingDesign["depth"]; depthAdd?: BuildingDesign["depthAdd"]; second?: BuildingDesign["second"]; corner?: BuildingDesign["corner"]; paint?: boolean; noSecond?: boolean };
/**
 * The look for a part that is not the building's main body (a podium, an
 * upper tier, a crown): the player's second material goes on the body only,
 * so its corners and stripes are not repeated on every step, and a roof they
 * named goes on the top only.
 */
const partOv = (ov: VolumeOv | undefined): VolumeOv | undefined => ov ? { ...ov, roof: undefined, ...(ov.second ? { second: undefined, noSecond: true } : {}) } : undefined;

/**
 * WHAT THE NEW CENTURY STANDS OUT OF ITS WALLS. From about 2005 a mid-rise
 * apartment block is rarely a flat front: balconies stacked up every other
 * bay (steel on brick, glass on panel), white slab bands floor by floor, box
 * frames round the windows, or on a stone or stacked-brick front a deep
 * grid. Shares by eye from 2005-2020 infill in Brooklyn, Chicago, Seattle and
 * Denver (looks only); the rest keep their family's own relief. The same
 * building always draws the same answer (seedK).
 */
function streetDepth(famKey: string, cls: string, year: number, seedK: number): BuildingDesign["depth"] {
  if (year < 2005) return undefined;
  const fam = baseOf(famKey), r = hash01(seedK ^ 0xde97, 5);
  const home = cls === "multifamily" || cls === "mixed" || cls === "hotel";
  const pickD = (opts: [NonNullable<BuildingDesign["depth"]>, number][]) => {
    let acc = 0;
    for (const [d, w] of opts) { acc += w; if (r < acc) return d; }
    return undefined;
  };
  if (home) {
    if (fam === "metalpanel" || fam === "fibercement" || fam === "rainscreen" || fam === "timber") return pickD([["balconies", 0.3], ["bands", 0.22], ["frames", 0.14], ["loggias", 0.12]]);
    if (fam === "stackbrick" || fam === "newstone") return pickD([["balconies", 0.25], ["grid", 0.25], ["bands", 0.15], ["loggias", 0.15]]);
    if (fam === "brick") return pickD([["balconies", 0.35], ["bands", 0.15], ["loggias", 0.12]]);
    return undefined;
  }
  if (cls === "office") {
    if (fam === "stackbrick" || fam === "newstone") return pickD([["grid", 0.3]]);
    if (fam === "metalpanel" || fam === "rainscreen") return pickD([["bands", 0.25]]);
  }
  return undefined;
}

/**
 * WHAT THE NEW CENTURY CLADS IN TWO. From about 2005 an infill block is often
 * two materials: a brick or a panel body with a glass corner, a centre
 * section in a darker skin, alternate bays in another cladding, or the top
 * storeys in metal. A share of the street's buildings of that era, by family,
 * drawn from the building's seed. The shares are by eye from 2005-2020 New
 * York infill (looks only).
 */
const SECOND_OF: Record<string, string[]> = {
  metalpanel: ["stackbrick", "glass", "fibercement"], fibercement: ["metalpanel", "timber", "stackbrick"],
  rainscreen: ["glass", "stackbrick"], stackbrick: ["metalpanel", "glass", "newstone"], newstone: ["glass", "metalpanel"],
  timber: ["metalpanel", "fibercement"], modern: ["glass", "stackbrick"], daylight: ["metalpanel", "stackbrick"],
};
const SECOND_AT = ["corners", "middle", "stripes", "top"] as const;
/**
 * THE SECOND MATERIALS THE BUILD DESK OFFERS, by the front's own family:
 * the pairs that are built (a brick block with stone dressings or a glass
 * corner, a panel block with a brick base, a timber front with metal), the
 * street's own pairs first (SECOND_OF). A curtain wall takes none: its frame
 * is the one material, and the map draws none on it (addVolume).
 */
const SECOND_PAIRS: Record<string, string[]> = {
  metalpanel: ["stackbrick", "glass", "fibercement", "blackglass"], fibercement: ["metalpanel", "timber", "stackbrick"],
  rainscreen: ["glass", "stackbrick", "metalpanel"], stackbrick: ["metalpanel", "glass", "newstone"], newstone: ["glass", "metalpanel", "blackglass"],
  timber: ["metalpanel", "fibercement", "glass"], modern: ["glass", "stackbrick", "metalpanel"], daylight: ["metalpanel", "stackbrick"],
  brick: ["newstone", "glass", "metalpanel", "blackglass"], buff: ["newstone", "glass", "metalpanel"], brownstone: ["newstone", "glass"],
  whitebrick: ["metalpanel", "glass", "stackbrick"], clapboard: ["timber", "fibercement", "stackbrick"], georgian: ["newstone", "glass"],
  tudor: ["stackbrick", "newstone", "timber"], stucco: ["newstone", "timber", "stackbrick"], stone: ["glass", "blackglass", "metalpanel"],
  deco: ["newstone", "metalpanel", "blackglass"], decobrick: ["newstone", "metalpanel", "blackglass"], castiron: ["newstone", "glass", "blackglass"],
  gothic: ["newstone", "glass"], romanesque: ["newstone", "glass"], terracotta: ["newstone", "glass", "blackglass"], moderne: ["glass", "metalpanel"],
  industrial: ["metalpanel", "glass", "stackbrick"], precast: ["glass", "metalpanel", "newstone"], pomo: ["glass", "newstone", "stackbrick"],
  midcentury: ["glass", "metalpanel"], brutalist: ["glass", "metalpanel"], ribbon: ["metalpanel", "newstone"], grid: ["metalpanel", "newstone"],
};
/** The second materials the desk offers on a front of this family, best first. */
export function secondChoicesFor(fam: string): string[] {
  const f = baseOf(fam);
  const spec = FAMILY_SPECS.find((s) => s.key === f);
  return (SECOND_PAIRS[f] ?? (spec?.masonry ? ["newstone", "glass", "metalpanel"] : ["glass", "metalpanel", "stackbrick"])).filter((m) => m !== f);
}
function streetSecond(famKey: string, cls: string, year: number, seedK: number, depth: BuildingDesign["depth"]): BuildingDesign["second"] {
  if (year < 2005 || (depth && depth !== "bands")) return undefined;
  if (cls !== "multifamily" && cls !== "mixed" && cls !== "hotel" && cls !== "office") return undefined;
  const mats = SECOND_OF[baseOf(famKey)];
  if (!mats || hash01(seedK ^ 0x5ec0, 7) > 0.3) return undefined;
  return { facade: mats[Math.floor(hash01(seedK ^ 0x5ec1, 7) * mats.length)], at: SECOND_AT[Math.floor(hash01(seedK ^ 0x5ec2, 7) * SECOND_AT.length)] };
}

/**
 * A family as the player's chosen depth draws it (BuildingDesign.depth): the
 * same wall and windows, its relief replaced. The grid's piers and bands are
 * cut from the wall's own solid strips, so they are brick on brick and stone
 * on stone.
 */
function withDepth(f: Family, depth: NonNullable<BuildingDesign["depth"]>): Family {
  const bare: Family = { ...f, pier: undefined, belt: undefined, brow: undefined, pop: undefined, bands: false };
  if (depth === "bands") return { ...bare, bands: true };
  if (depth === "loggias") return f.glass ? bare : { ...bare, loggia: true };
  if (depth === "frames") return f.glass ? bare : { ...bare, pop: [1, 0.3] };
  if (depth === "grid") {
    const hw = Math.max(0.04, Math.min(f.win.x0, 1 - f.win.x1) - 0.01);
    return { ...bare, pier: [hw, 0.35], belt: [-f.win.y0 + 0.02, 1 - f.win.y1 - 0.02, 0.35] };
  }
  return depth === "flat" ? bare : f;
}

const swatchCache: Record<string, string> = {};
let swatchFams: Record<string, Family> | null = null;
/**
 * Small pictures of the named elevations ("brick", "brick#2"...), for the
 * Build desk's facade picker. Painted on demand and kept: the book is too big
 * to paint every elevation when the tab opens.
 */
export function facadeSwatches(keys: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of keys) {
    if (!swatchCache[key]) {
      swatchFams ??= makeFamilies(1);
      const f = swatchFams[key];
      const img = (f?.mat.map?.image ?? null) as HTMLCanvasElement | null;
      if (!img || typeof img.toDataURL !== "function") continue;
      const { c, g } = makeCanvas(96, 96);
      g.drawImage(img, 0, 0, img.width, img.height, 0, 0, 96, 96);
      swatchCache[key] = c.toDataURL("image/png");
      f.mat.map?.dispose(); f.mat.dispose(); delete swatchFams[key];
    }
    out[key] = swatchCache[key];
  }
  return out;
}

// ---- geometry accumulation -------------------------------------------------

/** Parts with fixed vertex colours, merged into one non-indexed geometry. */
/**
 * Lawn tones, multiplying the season's grass colour: one lot watered a little
 * more than the next, one a little drier. They were a swing from lush to
 * sun-bleached, and a block of them read as a patchwork of painted cards; the
 * big variation is now the grass shader's, in world space, across lot lines.
 */
const LAWN_TONES = [[0.97, 1.02, 0.98], [1, 1, 1], [1.02, 1.0, 0.96], [1.04, 1.02, 0.92], [0.96, 0.99, 1.02], [1.01, 1.01, 0.98]];

function mergeColored(parts: [THREE.BufferGeometry, number[]][]): THREE.BufferGeometry {
  const pos: number[] = [], nrm: number[] = [], col: number[] = [];
  for (const [g0, c] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    const P = g.getAttribute("position").array as Float32Array, N = g.getAttribute("normal").array as Float32Array;
    for (let i = 0; i < P.length; i += 3) { pos.push(P[i], P[i + 1], P[i + 2]); nrm.push(N[i], N[i + 1], N[i + 2]); col.push(c[0], c[1], c[2]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}
/** A side profile (x along the car, z up) extruded across its width w, centred. */
function profile(pts: [number, number][], w: number): THREE.BufferGeometry {
  const sh = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
  return new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, w / 2, 0);
}
const SHADE = [0.015, 0.016, 0.02];
const PAINT = [1, 1, 1], GLASS = [0.07, 0.08, 0.1], TYRE = [0.04, 0.04, 0.04], HEAD = [2.2, 2.2, 2.0], TAIL = [0.55, 0.04, 0.035], TRIMC = [0.12, 0.12, 0.13];
function vehicle(kind: "sedan" | "suv" | "van" | "taxi" | "bus" | "truck" | "pickup"): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, number[]][] = [];
  const wheel = (x: number, y: number, r: number) => parts.push([new THREE.CylinderGeometry(r, r, 0.24, 8).translate(x, y, r), TYRE]);
  const box = (w: number, d: number, h: number, x: number, y: number, z: number, c: number[]) => parts.push([new THREE.BoxGeometry(w, d, h).translate(x, y, z + h / 2), c]);
  if (kind === "sedan" || kind === "taxi") {
    const L = 2.3;
    parts.push([profile([[-L, 0.3], [L, 0.3], [L, 0.72], [L - 0.15, 0.82], [1.15, 0.92], [-1.55, 0.95], [-L + 0.05, 0.86], [-L, 0.72]], 1.78), PAINT]);
    parts.push([profile([[1.15, 0.92], [0.45, 1.38], [-0.95, 1.4], [-1.6, 0.95]], 1.6), GLASS]);
    box(1.3, 1.46, 0.06, -0.25, 0, 1.36, PAINT);
    for (const x of [1.45, -1.4]) for (const y of [-0.8, 0.8]) wheel(x, y, 0.32);
    box(0.06, 0.4, 0.14, L + 0.02, -0.6, 0.62, HEAD); box(0.06, 0.4, 0.14, L + 0.02, 0.6, 0.62, HEAD);
    box(0.06, 0.36, 0.12, -L - 0.02, -0.62, 0.66, TAIL); box(0.06, 0.36, 0.12, -L - 0.02, 0.62, 0.66, TAIL);
    box(0.1, 1.8, 0.12, L - 0.02, 0, 0.36, TRIMC); box(0.1, 1.8, 0.12, -L + 0.02, 0, 0.36, TRIMC);
    if (kind === "taxi") box(0.5, 0.24, 0.2, -0.25, 0, 1.42, [1.1, 1.1, 1.0]);
  } else if (kind === "suv") {
    const L = 2.4;
    parts.push([profile([[-L, 0.38], [L, 0.38], [L, 0.95], [1.5, 1.08], [-L, 1.12]], 1.9), PAINT]);
    parts.push([profile([[1.5, 1.08], [0.9, 1.68], [-L + 0.15, 1.7], [-L, 1.12]], 1.76), GLASS]);
    box(3.0, 1.8, 0.07, -0.75, 0, 1.68, PAINT);
    for (const x of [1.55, -1.5]) for (const y of [-0.85, 0.85]) wheel(x, y, 0.38);
    box(0.06, 0.42, 0.16, L + 0.02, -0.62, 0.82, HEAD); box(0.06, 0.42, 0.16, L + 0.02, 0.62, 0.82, HEAD);
    box(0.06, 0.2, 0.36, -L - 0.02, -0.78, 0.8, TAIL); box(0.06, 0.2, 0.36, -L - 0.02, 0.78, 0.8, TAIL);
    box(0.12, 1.92, 0.2, L - 0.02, 0, 0.42, TRIMC);
  } else if (kind === "van") {
    const L = 2.6;
    parts.push([profile([[-L, 0.35], [L, 0.35], [L, 1.0], [1.9, 1.25], [1.5, 2.3], [-L, 2.3]], 2.0), PAINT]);
    parts.push([profile([[1.86, 1.3], [1.52, 2.12], [1.0, 2.12], [1.0, 1.3]], 2.02), GLASS]);
    for (const x of [1.75, -1.7]) for (const y of [-0.9, 0.9]) wheel(x, y, 0.36);
    box(0.06, 0.4, 0.16, L + 0.02, -0.66, 0.85, HEAD); box(0.06, 0.4, 0.16, L + 0.02, 0.66, 0.85, HEAD);
    box(0.06, 0.18, 0.4, -L - 0.02, -0.86, 0.9, TAIL); box(0.06, 0.18, 0.4, -L - 0.02, 0.86, 0.9, TAIL);
  } else if (kind === "pickup") {
    // a pickup: a tall cab forward, an open bed behind with its tailgate
    const L = 2.7;
    parts.push([profile([[0.0, 0.45], [L, 0.45], [L, 1.05], [2.0, 1.15], [1.5, 1.85], [0.0, 1.9]], 1.9), PAINT]);
    parts.push([profile([[1.95, 1.2], [1.5, 1.78], [0.75, 1.8], [0.75, 1.2]], 1.92), GLASS]);
    box(2.6, 1.9, 0.12, -1.3, 0, 0.45, PAINT);
    box(2.6, 0.08, 0.5, -1.3, -0.91, 0.57, PAINT); box(2.6, 0.08, 0.5, -1.3, 0.91, 0.57, PAINT);
    box(0.08, 1.9, 0.5, -2.6, 0, 0.57, PAINT);
    box(2.4, 1.72, 0.04, -1.3, 0, 0.58, [0.12, 0.12, 0.13]);
    for (const x of [1.85, -1.7]) for (const y of [-0.9, 0.9]) wheel(x, y, 0.4);
    box(0.06, 0.4, 0.16, L + 0.02, -0.65, 0.85, HEAD); box(0.06, 0.4, 0.16, L + 0.02, 0.65, 0.85, HEAD);
    box(0.06, 0.18, 0.3, -2.66, -0.8, 0.7, TAIL); box(0.06, 0.18, 0.3, -2.66, 0.8, 0.7, TAIL);
    box(0.14, 1.95, 0.22, L - 0.02, 0, 0.45, TRIMC);
  } else if (kind === "truck") {
    // a box truck on a delivery round: a cab in the paint, a pale box behind
    const L = 3.6;
    parts.push([profile([[1.2, 0.45], [L, 0.45], [L, 1.25], [3.35, 1.45], [3.0, 2.45], [1.2, 2.5]], 2.2), PAINT]);
    parts.push([profile([[3.32, 1.5], [3.0, 2.3], [2.4, 2.3], [2.4, 1.5]], 2.22), GLASS]);
    box(4.9, 2.4, 2.65, -1.35, 0, 0.75, [0.93, 0.93, 0.9]);
    box(5.0, 2.2, 0.3, -1.35, 0, 0.45, TRIMC);
    for (const x of [2.6, -2.4, -3.3]) for (const y of [-0.95, 0.95]) wheel(x, y, 0.45);
    box(0.06, 0.4, 0.18, L + 0.02, -0.75, 0.9, HEAD); box(0.06, 0.4, 0.18, L + 0.02, 0.75, 0.9, HEAD);
    box(0.06, 0.2, 0.3, -3.81, -1.0, 0.9, TAIL); box(0.06, 0.2, 0.3, -3.81, 1.0, 0.9, TAIL);
  } else {
    // the city bus: a long box on small wheels, a band of glass down each side
    const L = 6;
    box(12, 2.55, 2.75, 0, 0, 0.35, PAINT);
    box(10.2, 2.57, 1.05, -0.6, 0, 1.6, GLASS);
    box(0.06, 2.3, 1.5, L + 0.01, 0, 1.25, GLASS);
    box(3, 2.2, 0.3, -2, 0, 3.1, [0.75, 0.75, 0.75]);
    for (const x of [4.3, -3.3]) for (const y of [-1.05, 1.05]) wheel(x, y, 0.5);
    box(0.06, 0.4, 0.2, L + 0.03, -0.9, 0.7, HEAD); box(0.06, 0.4, 0.2, L + 0.03, 0.9, 0.7, HEAD);
    box(0.06, 0.3, 0.4, -L - 0.03, -1.0, 0.7, TAIL); box(0.06, 0.3, 0.4, -L - 0.03, 1.0, 0.7, TAIL);
  }
  // THE CAR'S OWN SHADE on the road: a dark pad a little larger than the
  // body, so a car sits on the asphalt rather than hovering over it (the
  // sun's shadow map is baked for the still city and cannot follow traffic)
  const [hl, hw] = kind === "bus" ? [6.3, 1.45] : kind === "truck" ? [3.95, 1.4] : kind === "pickup" ? [2.85, 1.1] : kind === "van" ? [2.8, 1.12] : kind === "suv" ? [2.6, 1.08] : [2.5, 1.02];
  parts.push([new THREE.PlaneGeometry(hl * 2, hw * 2).translate(0, 0, 0.012), SHADE]);
  const g = mergeColored(parts);
  // which vertices are tail lamps, for the brake lights (vehicleMat)
  const col = g.getAttribute("color").array as Float32Array;
  const lamp = new Float32Array(col.length / 3);
  for (let i = 0; i < lamp.length; i++) lamp[i] = col[i * 3] > 0.4 && col[i * 3 + 1] < 0.1 && col[i * 3 + 2] < 0.1 ? 1 : 0;
  g.setAttribute("lamp", new THREE.Float32BufferAttribute(lamp, 1));
  return g;
}
/**
 * THE CORNER TOWER's footprint: a square at the ring's best corner (convex,
 * near a right angle, both fronts 8 m or more; the longest pair of fronts
 * wins, the street corner far more often than not), 0.3 m proud of both.
 */
function turretRing(ring: P2[]): P2[] | null {
  const n = ring.length;
  let best = -1, at: { c: P2; e1: P2; e2: P2; s: number } | null = null;
  for (let i = 0; i < n; i++) {
    const p = ring[(i + n - 1) % n], c = ring[i], q = ring[(i + 1) % n];
    const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(q[0] - c[0], q[1] - c[1]);
    if (l1 < 8 || l2 < 8) continue;
    const e1: P2 = [(p[0] - c[0]) / l1, (p[1] - c[1]) / l1], e2: P2 = [(q[0] - c[0]) / l2, (q[1] - c[1]) / l2];
    const cross = (c[0] - p[0]) * (q[1] - c[1]) - (c[1] - p[1]) * (q[0] - c[0]);
    if (cross <= 0 || Math.abs(e1[0] * e2[0] + e1[1] * e2[1]) > 0.2) continue;
    if (l1 + l2 > best) { best = l1 + l2; at = { c, e1, e2, s: Math.max(3.6, Math.min(6.5, Math.min(l1, l2) * 0.3)) }; }
  }
  if (!at) return null;
  const { c, e1, e2, s } = at, o = 0.3;
  const sq = ([[-o, -o], [s, -o], [s, s], [-o, s]] as P2[]).map(([a, b]) => [c[0] + a * e1[0] + b * e2[0], c[1] + a * e1[1] + b * e2[1]] as P2);
  return ringArea(sq) < 0 ? sq.reverse() : sq;
}
/** The period masonry whose corner tower ends in a pyramid. */
const TURRET_HIP = new Set(["brick", "brownstone", "buff", "romanesque", "terracotta", "stone", "castiron", "georgian", "tudor", "whitebrick", "decobrick", "gothic"]);
/**
 * THE STREET'S CORNERS. A Victorian or Romanesque walk-up on a corner often
 * turned it with a tower; a turn-of-the-century office or loft cut its corner
 * on the diagonal for the entrance; a deco block rounded it; new infill now
 * and then marks the corner with a taller box. A share by period and family,
 * drawn from the building's seed (looks only; shares by eye from Manhattan
 * and Brooklyn corners).
 */
function streetCorner(fam: string, cls: string, year: number, z1: number, seedK: number): BuildingDesign["corner"] {
  const f = baseOf(fam), r = hash01(seedK ^ 0xc0e7, 9);
  if (z1 < 9 || z1 > 60 || cls === "industrial") return undefined;
  if (year >= 1880 && year < 1915 && TURRET_HIP.has(f) && (cls === "multifamily" || cls === "mixed" || cls === "hotel") && z1 <= 40) return r < 0.12 ? "tower" : undefined;
  if (year >= 1890 && year < 1935 && TURRET_HIP.has(f) && (cls === "office" || cls === "retail" || cls === "mixed")) return r < 0.1 ? "chamfer" : undefined;
  if (year >= 1925 && year < 1950 && (f === "deco" || f === "decobrick")) return r < 0.15 ? "round" : undefined;
  if (year >= 2005 && SECOND_OF[f]) return r < 0.05 ? "tower" : r < 0.09 ? "chamfer" : undefined;
  return undefined;
}
/** Cut (or round) each convex corner of a counter-clockwise ring by frac of its shorter edge, at most maxM metres. */
function chamferRing(r: P2[], frac: number, maxM: number, round: boolean, only?: (i: number) => boolean): P2[] {
  const n = r.length, out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const p = r[(i + n - 1) % n], c = r[i], q = r[(i + 1) % n];
    const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(q[0] - c[0], q[1] - c[1]);
    const cross = (c[0] - p[0]) * (q[1] - c[1]) - (c[1] - p[1]) * (q[0] - c[0]);
    if (cross <= 0 || l1 < 1 || l2 < 1 || (only && !only(i))) { out.push(c); continue; }
    const d = Math.min(maxM, frac * Math.min(l1, l2));
    const a: P2 = [c[0] - ((c[0] - p[0]) / l1) * d, c[1] - ((c[1] - p[1]) / l1) * d];
    const b: P2 = [c[0] + ((q[0] - c[0]) / l2) * d, c[1] + ((q[1] - c[1]) / l2) * d];
    if (!round) { out.push(a, b); continue; }
    // a quadratic curve from a to b with the corner as its control point
    for (let k = 0; k <= 4; k++) {
      const t = k / 4, u = 1 - t;
      out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
    }
  }
  return out;
}
/** A square re-entrant notch d metres into each convex corner of a counter-clockwise ring. */
function notchRing(r: P2[], d: number): P2[] {
  const n = r.length, out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const p = r[(i + n - 1) % n], c = r[i], q = r[(i + 1) % n];
    const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(q[0] - c[0], q[1] - c[1]);
    const cross = (c[0] - p[0]) * (q[1] - c[1]) - (c[1] - p[1]) * (q[0] - c[0]);
    if (cross <= 0 || l1 < d * 3 || l2 < d * 3) { out.push(c); continue; }
    const u1: P2 = [(c[0] - p[0]) / l1, (c[1] - p[1]) / l1], u2: P2 = [(q[0] - c[0]) / l2, (q[1] - c[1]) / l2];
    const a: P2 = [c[0] - u1[0] * d, c[1] - u1[1] * d];
    out.push(a, [a[0] + u2[0] * d, a[1] + u2[1] * d], [c[0] + u2[0] * d, c[1] + u2[1] * d]);
  }
  return out;
}

/** Polygons (with optional holes) in a coarse grid, for point-in-polygon queries. */
class PolyGrid {
  private g = new Map<number, { r: P2[]; h: P2[][]; x0: number; y0: number; x1: number; y1: number }[]>();
  constructor(private C: number) {}
  add(r: P2[], h: P2[][] = []) {
    if (r.length < 3) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of r) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const e = { r, h, x0, y0, x1, y1 }, C = this.C;
    for (let cx = Math.floor(x0 / C); cx <= Math.floor(x1 / C); cx++)
      for (let cy = Math.floor(y0 / C); cy <= Math.floor(y1 / C); cy++) {
        const k = cx * 100003 + cy;
        let a = this.g.get(k); if (!a) this.g.set(k, (a = [])); a.push(e);
      }
  }
  hit(x: number, y: number): boolean {
    const cell = this.g.get(Math.floor(x / this.C) * 100003 + Math.floor(y / this.C));
    if (!cell) return false;
    for (const e of cell) {
      if (x < e.x0 || x > e.x1 || y < e.y0 || y > e.y1) continue;
      if (PolyGrid.inRing(e.r, x, y) && !e.h.some((h) => PolyGrid.inRing(h, x, y))) return true;
    }
    return false;
  }
  static inRing(r: P2[], x: number, y: number) {
    let inside = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-15) + xi) inside = !inside;
    }
    return inside;
  }
}

/**
 * A GROWABLE FLOAT32 COLUMN. The vertex buffers used to be plain `number[]`,
 * which V8 stores as 8-byte doubles with up to half again of growth slack —
 * and a Buf writes 22 of them per vertex. Manhattan below 14th Street at
 * Metropolis build-out is 11.8 million vertices, and the plain arrays alone
 * took the tab's heap to 4.3 GB before a single one reached the GPU, which is
 * at Chrome's per-tab ceiling; below 59th Street went over it and the tab died.
 * The GPU only ever sees float32, so storing float32 here loses nothing.
 */
class F32 {
  // FILLED IN CHUNKS, NOT BY DOUBLING. A doubled array is on average a third
  // empty and briefly held twice while it is copied, which on a 23-million-
  // vertex city was a gigabyte of heap holding nothing. Chunks grow to 4 MB and
  // are only ever joined once, when the column is taken.
  private full: Float32Array[] = [];
  private done = 0;
  private cur = new Float32Array(256);
  private at = 0;
  get length() { return this.done + this.at; }
  push(x: number, y?: number, z?: number, w?: number) {
    const n = arguments.length;
    if (this.at + n > this.cur.length) {
      this.full.push(this.cur.subarray(0, this.at)); this.done += this.at;
      this.cur = new Float32Array(Math.min(this.cur.length * 2, 1 << 20)); this.at = 0;
    }
    const a = this.cur; let i = this.at;
    a[i++] = x; if (n > 1) a[i++] = y!; if (n > 2) a[i++] = z!; if (n > 3) a[i++] = w!;
    this.at = i;
  }
  /** Overwrite one value already written (the newest ones, in practice). */
  put(i: number, v: number) {
    if (i >= this.done) { this.cur[i - this.done] = v; return; }
    let o = this.done;
    for (let k = this.full.length - 1; k >= 0; k--) {
      o -= this.full[k].length;
      if (i >= o) { this.full[k][i - o] = v; return; }
    }
  }
  /** The written values, exactly sized; the column is spent afterwards. */
  take(): Float32Array { return runSteps(this.takeSteps()); }
  /** take(), pausing after each chunk it joins (see paceSteps). */
  *takeSteps(): Generator<void, Float32Array> {
    let out: Float32Array;
    if (!this.full.length) out = this.cur.length - this.at > 4096 ? this.cur.slice(0, this.at) : this.cur.subarray(0, this.at);
    else {
      out = new Float32Array(this.length);
      let o = 0;
      for (const c of this.full) { out.set(c, o); o += c.length; yield; }
      out.set(this.cur.subarray(0, this.at), o);
    }
    this.full = []; this.done = 0; this.cur = new Float32Array(0); this.at = 0;
    return out;
  }
}

/** Run a stepped job straight through. */
function runSteps<T>(g: Generator<void, T>): T {
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}
/** Run a stepped job, letting `pace` decide at every step whether to give the thread back. */
async function paceSteps<T>(g: Generator<void, T>, pace: () => Promise<void>): Promise<T> {
  let r = g.next();
  while (!r.done) { await pace(); r = g.next(); }
  return r.value;
}
/** How many floats a stepped loop walks between steps: about a millisecond of work. */
const STEP_FLOATS = 1 << 20;

class Buf {
  pos = new F32(); nrm = new F32(); uv = new F32(); col = new F32(); ao = new F32();
  pt = new F32(); tc = new F32(); ac = new F32();
  /** how high (m) the street's shade climbs the walls written next (see the facade shader) */
  aoH = 3.5;
  /** the paint scheme of the walls written next (PAINT_FRAG): wall rgb + amount, trim, accent (r < 0: as drawn) */
  paint: number[] = NO_PAINT.wall; trimc: number[] = NO_PAINT.trim; accent: number[] = NO_PAINT.accent;
  get count() { return this.pos.length / 3; }
  private v(p: number[], n: number[], t: number[], col: number[]) {
    this.pos.push(p[0], p[1], p[2]); this.nrm.push(n[0], n[1], n[2]); this.uv.push(t[0], t[1]); this.col.push(col[0], col[1], col[2]); this.ao.push(this.aoH);
    const w = this.paint, tc = this.trimc, ac = this.accent;
    this.pt.push(w[0], w[1], w[2], w[3]); this.tc.push(tc[0], tc[1], tc[2]); this.ac.push(ac[0], ac[1], ac[2]);
  }
  /** Write with this scheme, then put the plain one back. */
  painted(l: Livery | null, f: () => void) {
    if (!l) { f(); return; }
    this.paint = l.wall; this.trimc = l.trim; this.accent = l.accent;
    try { f(); } finally { this.paint = NO_PAINT.wall; this.trimc = NO_PAINT.trim; this.accent = NO_PAINT.accent; }
  }
  quad(a: number[], b: number[], c: number[], d: number[], n: number[], uvs: number[][], col: number[]) {
    this.v(a, n, uvs[0], col); this.v(b, n, uvs[1], col); this.v(c, n, uvs[2], col);
    this.v(a, n, uvs[0], col); this.v(c, n, uvs[2], col); this.v(d, n, uvs[3], col);
  }
  tri(a: number[], b: number[], c: number[], n: number[], col: number[]) {
    for (const p of [a, b, c]) this.v(p, n, [p[0] * 0.25, p[1] * 0.25], col);
  }
  /** A planar polygon (fan), wound so its normal leans toward `want`. */
  face(pts: number[][], want: number[], col: number[], uvOf: (p: number[]) => number[] = (p) => [p[0] * 0.25, p[1] * 0.25]) {
    const ux = pts[1][0] - pts[0][0], uy = pts[1][1] - pts[0][1], uz = pts[1][2] - pts[0][2];
    const vx = pts[2][0] - pts[0][0], vy = pts[2][1] - pts[0][1], vz = pts[2][2] - pts[0][2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    if (nx * want[0] + ny * want[1] + nz * want[2] < 0) { pts = pts.slice().reverse(); nx = -nx; ny = -ny; nz = -nz; }
    for (let i = 1; i + 1 < pts.length; i++) {
      for (const p of [pts[0], pts[i], pts[i + 1]]) this.v(p, [nx, ny, nz], uvOf(p), col);
    }
  }
  /**
   * Hand the vertices over as a geometry. This SPENDS the buffer: its columns
   * move into the attributes rather than being copied, so a city's worth of
   * vertices is held once and not twice.
   */
  geometry(): THREE.BufferGeometry { return runSteps(this.geometrySteps()); }
  /**
   * geometry(), in steps. On a big map one family's buffer is millions of
   * vertices, and joining its columns and sizing its bounds in one go held the
   * page for seconds at a time; the build paces this (flushBufs).
   */
  *geometrySteps(): Generator<void, THREE.BufferGeometry> {
    const g = new THREE.BufferGeometry();
    const n = this.count;
    // the paint scheme rides only on walls; a buffer filled by hand (ground,
    // water) carries none, and gets the plain one at every vertex
    const col = function* (c: F32, d: number[]): Generator<void, Float32Array> {
      if (c.length === n * d.length) return yield* c.takeSteps();
      c.take();
      const out = new Float32Array(n * d.length);
      for (let i = 0; i < out.length; i++) { out[i] = d[i % d.length]; if (i % STEP_FLOATS === 0) yield; }
      return out;
    };
    const pos = yield* this.pos.takeSteps();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(yield* this.nrm.takeSteps(), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(yield* this.uv.takeSteps(), 2));
    g.setAttribute("color", new THREE.BufferAttribute(yield* this.col.takeSteps(), 3));
    g.setAttribute("aoh", new THREE.BufferAttribute(yield* col(this.ao, [3.5]), 1));
    g.setAttribute("paint", new THREE.BufferAttribute(yield* col(this.pt, NO_PAINT.wall), 4));
    g.setAttribute("trimc", new THREE.BufferAttribute(yield* col(this.tc, NO_PAINT.trim), 3));
    g.setAttribute("accent", new THREE.BufferAttribute(yield* col(this.ac, NO_PAINT.accent), 3));
    // computeBoundingSphere's own two passes — the box's centre, then the
    // farthest vertex from it — walked a step at a time
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i], y = pos[i + 1], z = pos[i + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
      if (i % STEP_FLOATS === 0) yield;
    }
    const sphere = new THREE.Sphere(new THREE.Vector3(), 0);
    if (pos.length) {
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
      let r2 = 0;
      for (let i = 0; i < pos.length; i += 3) {
        const dx = pos[i] - cx, dy = pos[i + 1] - cy, dz = pos[i + 2] - cz;
        const d2 = dx * dx + dy * dy + dz * dz; if (d2 > r2) r2 = d2;
        if (i % STEP_FLOATS === 0) yield;
      }
      sphere.center.set(cx, cy, cz); sphere.radius = Math.sqrt(r2);
    }
    g.boundingSphere = sphere;
    return g;
  }
}

/** A roof colour from sRGB hex, as the roof material's vertex colour (its own grey divided out). */
const ROOF_LIN = (() => { const c = new THREE.Color(0x6b6862); return [c.r, c.g, c.b]; })();
function roofLin(hex: string): number[] { const c = new THREE.Color(hex); return [c.r / ROOF_LIN[0], c.g / ROOF_LIN[1], c.b / ROOF_LIN[2]]; }
/** The trim material's own colour, linear — a painted cornice's vertex colour divides it out. */
const TRIM_LIN = (() => { const c = new THREE.Color(0xd8d0be); return [c.r, c.g, c.b]; })();
/** A landmark's metal, as trim vertex colours: brushed stainless steel for a spire, weathered copper for a pyramid roof. */
const SIG_STEEL = [0.80, 0.82, 0.86].map((c, i) => c / TRIM_LIN[i]);
const SIG_COPPER = [0.30, 0.52, 0.44].map((c, i) => c / TRIM_LIN[i]);
const SIG_GOLD = [0.86, 0.66, 0.26].map((c, i) => c / TRIM_LIN[i]);
const SIG_BRONZE = [0.36, 0.26, 0.16].map((c, i) => c / TRIM_LIN[i]);
const SIG_WHITE = [0.92, 0.92, 0.9].map((c, i) => c / TRIM_LIN[i]);

/** A scheme built as a model for the Build desk's viewer (RealCityLayer.schemeModel). Metres, lot-centred, z up. */
export interface SchemeModel {
  group: THREE.Group; height: number; lot: P2[]; neighbours: { ring: P2[]; h: number }[];
  sun: { dir: THREE.Vector3; color: THREE.Color; intensity: number };
  sky: { sky: THREE.Color; ground: THREE.Color; intensity: number };
}
/** The city layer on the map now, for the Build desk's viewer (null when no map is up). */
export let activeCity: RealCityLayer | null = null;

/** A park, projected (see RealCityLayer.parkInfo). */
interface ParkInfo {
  ring: P2[]; inner: P2[]; holes: P2[][]; flavour: string; area: number; cx: number; cy: number; ux: number; uy: number;
  walks: [P2, P2][]; ponds: P2[][]; plazaR: number; pondOver?: boolean;
  /** the creeks, canals and mill ponds that run through it */
  wet: P2[][];
  entrances: { at: P2; tx: number; ty: number }[];
  features: { kind: string; x: number; y: number; rot: number }[];
}
interface Mover { x: number; y: number; ux: number; uy: number; len: number; ph: number; spd: number; col: number[]; draw?: number; dem?: number; kind?: string; path?: WalkPath }
/** A closed walk round a block: points (x, y interleaved) and the distance to each. */
interface WalkPath { pts: Float32Array; cum: Float32Array }
/** Anything the crowd thins: a walker, a boat, a car. */
interface Lively { x: number; y: number; col: number[]; draw?: number; dem?: number; kind?: string; on?: boolean }
type LiveCar = Car & Lively;
interface Range { buf: string; start: number; count: number; mesh?: THREE.Mesh; base?: Float32Array }
interface Deed { ranges: Range[]; height: number; ring: P2[] | null; inst: { mesh: string; i: number }[] }
/**
 * How far a building's reading may drift before it is repainted. Display
 * thresholds, not economics: 0.004 of condition is under a third of one
 * 8-bit colour step at the steepest point of the soot ramp, and 0.01 of
 * occupancy moves a lit window or a papered shop by about one step.
 */
const COND_EPS = 0.004;
const OCC_EPS = 0.01;
/** One layer of the game's own stock (finished, or on site): its meshes and what they cover. */
interface DynLayer {
  group: THREE.Group;
  sig: string;
  deeds: Map<string, Deed>;
  heights: Map<string, number>;
  bays: string[];
  cranes: { mesh: THREE.InstancedMesh; at: CraneAt[] } | null;
}

// ---- the layer -------------------------------------------------------------

/** Where built meshes wait, undrawn, until the hand-over reaches them (RealCityLayer.stageSome). */
const STAGE_LAYER = 31;
/** How much joins the drawing per frame: vertices, and objects (each may compile a shader). */
const STAGE_VERTS = 2_000_000, STAGE_MAX = 8;
/** Thrown through a build whose layer was removed mid-way, to unwind it quietly. */
const ABANDONED = Symbol("layer removed mid-build");
/**
 * Let the browser paint and take input, then carry on. A plain task at the
 * back of the queue, not scheduler.yield: a yield() continuation is queued
 * ahead of everything else, and measured that way the build still held off
 * every frame for 16s at a stretch.
 */
function yieldThread(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

/** A landmark as the desk measures it (signatureTower capture): its footprint and its plan at any height, in the lot's frame. */
/** world: from the form's own frame to the map's (a job site lays its floors on the plan, buildSite) */
type SigCapture = { local: P2[]; ringsAt: (z: number) => P2[][]; world: (r: P2[]) => P2[] };

export class RealCityLayer {
  id = "bw-three-buildings";
  type = "custom" as const;
  renderingMode = "3d" as const;

  private map!: maplibregl.Map;
  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera();
  private origin = { x: 0, y: 0, z: 0, s: 1 };
  private sun = new THREE.DirectionalLight(0xffe6c8, 3.4);
  private hemi = new THREE.HemisphereLight(0xc6d8ee, 0x8a7d6a, 0.6);
  private families: Record<string, Family> = {};
  /** writes depth and no colour: the ground round a dug hole, so what is below street level shows only through the hole (buildSite) */
  private maskMat = new THREE.MeshBasicMaterial({ colorWrite: false });
  private trimMat = new THREE.MeshStandardMaterial({ color: 0xd8d0be, roughness: 0.75, vertexColors: true, envMapIntensity: 0.3 });
  private darkMat = new THREE.MeshStandardMaterial({ color: 0x2a2d30, roughness: 0.5, metalness: 0.4, vertexColors: true });
  private roofMat = roofing(new THREE.MeshStandardMaterial({ color: 0x6b6862, roughness: 0.95, vertexColors: true, envMapIntensity: 0.15, map: roofTex() }));
  private roofMats = new Map<string, THREE.MeshStandardMaterial>();
  /** The material of a roof buffer: the other roofings share the membrane's colour (snow, season) and differ only in texture. */
  private roofMatOf(name: string): THREE.MeshStandardMaterial {
    if (name === "roof") return this.roofMat;
    let m = this.roofMats.get(name);
    if (!m) {
      m = roofing(new THREE.MeshStandardMaterial({ color: this.roofMat.color.clone(), roughness: 0.95, vertexColors: true, envMapIntensity: 0.15, map: roofTexOf(name.slice(5) as RoofKind) }));
      this.roofMats.set(name, m);
    }
    return m;
  }
  private leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: true, envMapIntensity: 0.2 });
  private barkMat = new THREE.MeshStandardMaterial({ color: 0x4a3b2e, roughness: 1 });
  private pineMat = new THREE.MeshStandardMaterial({ color: 0x2e4a32, roughness: 1, flatShading: true, envMapIntensity: 0.08 });
  private bedMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  private meadowMat = grassMaterial("rough");
  /** The open ground of a built lot (round 25): a mown lawn, plaza paving, a paved yard, an asphalt work yard. */
  private lotLawnMat = grassMaterial("lawn");
  private lotPlazaMat = snowsOver(new THREE.MeshStandardMaterial({ roughness: 0.8, envMapIntensity: 0.25, vertexColors: true }), 0.3);
  private lotPaveMat = snowsOver(new THREE.MeshStandardMaterial({ roughness: 0.9, envMapIntensity: 0.2, vertexColors: true }), 0.75);
  private lotWorkMat = snowsOver(new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.15, vertexColors: true }), 0.55);
  private gravelMat: THREE.MeshStandardMaterial | null = null;
  private lotMat(name: string): THREE.Material | undefined {
    return name === "lot:lawn" ? this.lotLawnMat : name === "lot:plaza" ? this.lotPlazaMat : name === "lot:pave" ? this.lotPaveMat : name === "lot:work" ? this.lotWorkMat
      : name === "lot:meadow" ? this.meadowMat : name === "lot:earth" ? this.lotEarthMat : undefined;
  }
  /** bare earth on an empty lot: a worn path, a garden's beds (tone in vertex colour) */
  private lotEarthMat = snowsOver(new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.1, vertexColors: true }), 0.8);
  /** The parks (park revamp): striped turf, gravel walks, a paved round, market setts, and their furniture. */
  private turfMat = turfMaterial();
  private walkMat = snowsOver(new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.15, vertexColors: true }), 0.35);
  private parkPlazaMat = snowsOver(new THREE.MeshStandardMaterial({ roughness: 0.8, envMapIntensity: 0.25, vertexColors: true }), 0.4);
  private settsMat = snowsOver(new THREE.MeshStandardMaterial({ roughness: 0.85, envMapIntensity: 0.2, vertexColors: true }), 0.3);
  private parkVcMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, vertexColors: true });
  /** the unmown corners of a big common, and the wildflowers in them (May to September) */
  private meadowParkMat = new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.1, vertexColors: true });
  /** the park ponds' water, which freezes over in a hard winter */
  private pondMat: THREE.MeshStandardMaterial | null = null;
  private sprayMat = new THREE.MeshStandardMaterial({ color: 0xeaf4f8, roughness: 0.15, transparent: true, opacity: 0.55, depthWrite: false, envMapIntensity: 1.2 });
  private lampMat = new THREE.MeshStandardMaterial({ color: 0x2b3033, metalness: 0.6, roughness: 0.4 });
  private meshes = new Map<string, THREE.Mesh>();
  private bufs = new Map<string, Buf>();
  private deeds = new Map<string, Deed>();
  private flattened = new Set<string>();
  private inst = new Map<string, THREE.InstancedMesh>();
  private dyn = new THREE.Group();
  /**
   * THE NEW STOCK, IN TWO LAYERS. Finished buildings change when something is
   * delivered or demolished; a job site changes every month it rises. They
   * used to share one set of buffers, so every crane in town that grew a
   * floor re-meshed every tower ever delivered — a stall at each month turn
   * that got worse for the whole campaign. Now a rising frame rebuilds only
   * the sites. The design preview rides with the sites: it changes on every
   * click at the desk.
   */
  private dynDone = RealCityLayer.emptyDyn();
  private dynSite = RealCityLayer.emptyDyn();
  private static emptyDyn(): DynLayer {
    return { group: new THREE.Group(), sig: "", deeds: new Map(), heights: new Map(), bays: [], cranes: null };
  }
  /** Both layers' heights and deeds, merged (sites win), for the readers that do not care which. */
  private dynHeight = new Map<string, number>();
  private dynDeeds = new Map<string, Deed>();
  private shadowFocus = new THREE.Vector3(1e9, 0, 0);
  private shadowSpan = 0;
  private sunDir = new THREE.Vector3(0.45, -0.55, 0.7).normalize();
  private month = 0;
  private snow = 0;
  private owned = new Set<string>();
  private selected = new Set<string>();
  private hover: string | null = null;
  private lens: Map<string, number> | null = null;
  private lensRamp: THREE.Color[] = [];
  private tints = new Map<string, [number, number, number]>();
  private viewH = 900;

  private preferFps = false;
  /** Graphics quality: how much of the city's small detail is drawn, how far. */
  private quality: "low" | "medium" | "high" = "high";
  private crowdK = 1;
  private cullM = 2600;
  /** Max: High with a sharper sun shadow and props drawn farther (setQuality). */
  private maxQ = false;
  /** Extreme: Max, plus 2x supersampling (MapView), 16x texture filtering, a 1024 reflection probe and a longer draw distance. */
  private extremeQ = false;
  /** Ultra: Extreme, drawn into the city's own frame (frame.ts). */
  private ultraQ = false;
  private catcher: THREE.Mesh | null = null;
  private lotRingLL: Record<string, P2[]>;
  private visibleOn = true;

  constructor(
    private volumes: BuildingVolume[],
    private center: [number, number],
    _curbs: [number, number][][],   // street centre lines: furniture now reads the drawn footways instead
    private ctx: Ctx,
    private seed: number,
  ) {
    this.lotRingLL = (ctx as { lots?: Record<string, P2[]> }).lots ?? {};
  }

  /** Every deed with a building drawn (MapView walks its keys to push state). */
  get rangesByBBL(): Map<string, unknown> { return this.deeds; }

  // ---- MapLibre custom layer --------------------------------------------
  onAdd(map: maplibregl.Map, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    activeCity = this;
    this.map = map;
    const mc = maplibregl.MercatorCoordinate.fromLngLat({ lng: this.center[0], lat: this.center[1] }, 0);
    this.origin = { x: mc.x, y: mc.y, z: mc.z, s: mc.meterInMercatorCoordinateUnits() };
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
    this.renderer.autoClear = false;
    this.post.repaint = () => this.map?.triggerRepaint();
    this.renderer.shadowMap.enabled = true;
    // PCF with a wide radius (setupLights): three r185 retired PCFSoftShadowMap
    // and falls back to this with a console error on every load
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.82;
    this.camera.matrixAutoUpdate = false;
    this.scene.matrixWorldAutoUpdate = true;
    const pm = new THREE.PMREMGenerator(this.renderer);
    // matte surfaces take their ambient light from a neutral light box; the
    // glass and the water reflect the sky (skyEnvironment)
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture;
    this.skyEnv = pm.fromScene(skyEnvironment(), 0.02).texture;
    this.scene.environmentIntensity = 0.5;
    pm.dispose();
    this.families = makeFamilies(this.seed || 1, (f) => { if (f.glass || f.key === "ribbon") f.mat.envMap = this.reflEnv ?? this.skyEnv; });
    this.setupLights();
    addSway(this.leafMat);
    this.dyn.add(this.dynDone.group, this.dynSite.group);
    this.scene.add(this.dyn);
    const measure = () => { this.viewH = map.getContainer().clientHeight || 900; };
    measure(); map.on("resize", measure);
    map.on("moveend", () => { if (this.maxQ && this.live) this.probeFocusDue = true; this.map.triggerRepaint(); });
    this.queue = new Map();
    void this.buildAll();
  }

  /**
   * THE CITY IS BUILT A SLICE AT A TIME. A big map is tens of millions of
   * vertices, and built in one go it held the page for most of a minute —
   * Manhattan below 14th Street at Metropolis build-out measured 31s in a
   * headless Chromium, with the map, the clock and every button dead the
   * whole time. Now the build hands the thread back every few milliseconds:
   * the flat map is up and usable while the skyline rises, and the 3D layer
   * takes over when it is done (onReady). Nothing is drawn from a half-built
   * scene, and whatever the page asks of the layer meanwhile waits in
   * `queue` — the latest call to each method, in the order they came — and is
   * applied when the build finishes.
   */
  private async buildAll() {
    this.sliceEnd = performance.now() + RealCityLayer.SLICE_MS;
    try {
      await this.buildCity();
      this.pickGrid = null;   // shop bays indexed the lots mid-build; heights are final now
      await this.buildGround();
      await this.buildParkGround();
      await this.buildMarkings();
      await this.breathe(true);
      this.buildChannels();
      this.buildBridges();
      this.buildCrossings();
      await this.breathe(true);
      await this.buildStreetLife();
    } catch (e) {
      if (e === ABANDONED) return;
      // A BUILD THAT THROWS USED TO VANISH. The error went to an unhandled
      // promise, the flat stand-in stayed up for good, and the player saw a
      // city of grey boxes with nothing to say why (2026-12-11, a Great City
      // at Metropolis build-out). It is kept now, logged, and handed to the
      // map (onFailed), which tries once more and says so in the Performance panel.
      this.failure = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
      console.error("3D city build failed:", e);
      this.onFailed?.(this.failure);
      return;
    }
    const q = this.queue;
    this.queue = null;
    for (const f of q?.values() ?? []) f();
    // THE HAND-OVER, A FEW MESHES A FRAME. Everything built so far reaches the
    // GPU the first frame it is drawn — its buffers uploaded, its material's
    // shader compiled — and on a big map that is a gigabyte and dozens of
    // shaders in one frame. Parked on a layer the camera does not see, the
    // meshes join the drawing a few million vertices at a time (stageSome).
    this.stage = [];
    this.scene.traverse((o) => {
      if (!(o as THREE.Mesh).geometry) return;
      o.layers.set(STAGE_LAYER);
      this.stage!.push(o);
    });
    this.map.triggerRepaint();
  }

  /** Objects built but not yet drawn, in the order they will join (null once all have). */
  private stage: THREE.Object3D[] | null = null;
  private live = false;
  private stageSome() {
    const st = this.stage!;
    let verts = 0, n = 0;
    while (st.length && verts < STAGE_VERTS && n < STAGE_MAX) {
      const o = st.shift()!;
      o.layers.set(0);
      verts += (o as THREE.Mesh).geometry.getAttribute("position")?.count ?? 0;
      n++;
    }
    if (st.length) { requestAnimationFrame(() => this.map?.triggerRepaint()); return; }
    this.stage = null;
    this.live = true;
    this.renderer.shadowMap.needsUpdate = true;
    this.skyDue = true;
    this.probeDue = true;
    this.onReady?.();
  }

  /** How long a slice of the build may hold the thread before it gives it back. */
  private static readonly SLICE_MS = 12;
  private sliceEnd = 0;
  private gone = false;
  /** Calls that arrived mid-build, one per method, in order of their latest call. */
  private queue: Map<string, () => void> | null = null;
  /** Called once, when the whole city is built and drawn. */
  onReady: (() => void) | null = null;
  /** Called if the build throws, with what it threw; the city is not drawn. */
  onFailed: ((why: string) => void) | null = null;
  /** What the build threw, if it did. */
  failure: string | null = null;
  /** Where the build has got to, for the Performance panel. */
  get buildState(): { phase: "building" | "handing over" | "drawn" | "failed"; left?: number; why?: string } {
    if (this.failure) return { phase: "failed", why: this.failure };
    if (this.live) return { phase: "drawn" };
    if (this.stage) return { phase: "handing over", left: this.stage.length };
    return { phase: "building" };
  }
  /** Whether the city is built and all of it on screen (false before onAdd, while it builds, and while it is handed over). */
  get ready(): boolean { return this.live; }

  /** Give the thread back if this slice is spent (or `force`), and stop here if the layer was removed. */
  private async breathe(force = false) {
    if (this.gone) throw ABANDONED;
    if (!force && performance.now() < this.sliceEnd) return;
    await yieldThread();
    if (this.gone) throw ABANDONED;
    this.sliceEnd = performance.now() + RealCityLayer.SLICE_MS;
  }

  /** Mid-build, hold the call for when the city is up; true if it was held. */
  private defer(key: string, f: () => void): boolean {
    if (!this.queue) return false;
    this.queue.delete(key);
    this.queue.set(key, f);
    return true;
  }

  onRemove() {
    this.gone = true;
    if (activeCity === this) activeCity = null;
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
    });
    this.renderer?.dispose();
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, options: maplibregl.CustomRenderMethodInput) {
    if (!this.visibleOn || this.queue) return;
    if (this.stage) this.stageSome();
    // where the eye is, in local metres (same derivation ThreeBuildings uses)
    const c = this.map.getCenter();
    const z = this.map.getZoom();
    const bearing = (this.map.getBearing() * Math.PI) / 180;
    const pitch = (this.map.getPitch() * Math.PI) / 180;
    const mpp = (78271.517 * Math.cos((c.lat * Math.PI) / 180)) / Math.pow(2, z);
    const distM = ((0.5 * this.viewH) / Math.tan(0.32175)) * mpp;
    const [fx, fy] = this.project([c.lng, c.lat]);
    const back = distM * Math.sin(pitch);
    const eye = new THREE.Vector3(fx - Math.sin(bearing) * back, fy - Math.cos(bearing) * back, distM * Math.cos(pitch));

    // The camera stands AT the eye with no rotation; MapLibre's matrix (with
    // that translation folded back in) does the projecting. So lighting runs
    // in an axis-aligned, eye-centred space and the stock materials see a real
    // camera position for their reflections and Fresnel.
    const m = new THREE.Matrix4().fromArray(options.defaultProjectionData.mainMatrix as unknown as number[]);
    const l = new THREE.Matrix4()
      .makeTranslation(this.origin.x, this.origin.y, this.origin.z)
      .scale(new THREE.Vector3(this.origin.s, -this.origin.s, this.origin.s));
    const proj = m.multiply(l).multiply(new THREE.Matrix4().makeTranslation(eye.x, eye.y, eye.z));
    // Ultra: the city is drawn into its own frame (frame.ts), out to the horizon
    const hdr = this.ultraQ && !HDR_OFF && this.frame.ok(this.renderer);
    if (hdr) extendFar(proj, new THREE.Vector3(fx - eye.x, fy - eye.y, -eye.z), distM, 45000);
    // a view at rest: each frame is drawn a fraction of a pixel aside and
    // averaged with the ones before it (frame.ts)
    const rest = hdr && this.refine && this.viewProj.equals(proj) && this.viewEye.equals(eye);
    this.stillN = rest ? this.stillN + 1 : 0;
    this.viewProj.copy(proj); this.viewEye.copy(eye);
    if (this.stillN > 0) { const g = this.renderer.getContext(); jitterProj(proj, this.stillN, g.drawingBufferWidth, g.drawingBufferHeight); }
    SHADOW_FRAME.value = MIRROR_U.bwJit.value = this.stillN % 64;
    this.camera.projectionMatrix.copy(proj);
    this.camera.projectionMatrixInverse.copy(proj).invert();
    this.camera.matrix.makeTranslation(eye.x, eye.y, eye.z);
    this.camera.matrixWorldNeedsUpdate = true;

    this.fitShadow(fx, fy, distM, eye);
    // from the whole-island camera a person, a lamp or a car is a fraction of
    // a pixel: stop drawing them there rather than paying for grain
    // The graphics setting pulls that horizon in, and on Medium and Low takes
    // the garden-scale furniture with it.
    const far = distM > this.cullM, veryFar = distM > Math.max(4200, this.cullM * 1.6);
    for (const f of this.fleets) f.mesh.visible = f.list === this.boats ? !veryFar : !far;
    for (const k of this.quality === "high" ? FAR_PROPS : FAR_PROPS_LOW) { const m = this.inst.get(k); if (m) m.visible = !far; }
    const beds = this.inst.get("flowerbed");
    if (beds) beds.visible = this.month >= 3 && this.month <= 9 && !(far && this.quality !== "high");
    for (const k of ["blanket", "lawnsitter", "bandsman"]) { const m = this.inst.get(k); if (m) m.visible = this.month >= 4 && this.month <= 8 && this.snowGround === 0 && !far; }
    {
      // the pond's season, re-applied after the distance cull above
      const frozen = this.month === 11 || this.month <= 1;
      for (const k of ["rowboat", "rower", "duck", "lily"]) { const m = this.inst.get(k); if (m) m.visible = !frozen && !far; }
      const sk = this.inst.get("skater"); if (sk) sk.visible = frozen && !far;
    }
    // the terraces go out from spring to autumn, and only when you are close
    const cafe = this.inst.get("cafe");
    if (cafe) cafe.visible = this.month >= 3 && this.month <= 9 && !far;
    this.renderer.resetState();
    if ((this.fleets.length || this.cranes) && !this.paused && !NO_TRAFFIC && typeof document !== "undefined" && !document.hidden) {
      const now = performance.now();
      this.stepTraffic(now / 1000);
      // ~30 fps for the traffic; MapLibre only paints on demand
      if (now - this.lastTick > 33) { this.lastTick = now; requestAnimationFrame(() => this.map?.triggerRepaint()); }
    }
    this.hazeFor(distM);
    {
      // the cloud field drifts downwind at ~8 m/s (cells are 420 m)
      const tc = performance.now() / 1000;
      CLOUD.cloudOff.value.set((tc * 7.4) / 420, (tc * 3.1) / 420);
      CLOUD.cloudEye.value.copy(eye);
      WIND.leafT.value = tc;
      // close in, a cloud's soft edge spans the whole frame and reads as a
      // smudge (and a passing one dims the building being inspected): full
      // shade from the district view out, a third of it at street level
      CLOUD.cloudK.value = this.cloudK0 * (0.35 + 0.65 * smooth(450, 1500, distM));
    }
    if (this.probeDue) this.captureReflections();
    else if (this.probeFocusDue) {
      // MAX: the probe follows the view, so the towers on screen mirror their
      // own neighbours rather than the skyline round the tallest lot. Taken
      // only once the camera has settled, and only when it has moved on.
      this.probeFocusDue = false;
      if (Math.hypot(fx - this.probeAt[0], fy - this.probeAt[1]) > 500) this.captureReflections([fx, fy]);
    }
    if (this.precip) this.stepPrecip(fx, fy, distM, performance.now() / 1000);
    if (this.waves.length) {
      // about half a metre a second downwind, a little across
      const tt = performance.now() / 1000;
      for (const w of this.waves) w.tex.offset.set((tt * 0.5) / w.tile, (tt * 0.12) / w.tile);
      SEA.seaTime.value = tt % 3600;
    }
    // THE FRAME IS THE CANVAS AS IT IS NOW. The renderer shares MapLibre's
    // canvas and only learnt its size at load; a new pixel ratio (Max, a
    // browser zoom, another screen) left the scene and the finishing pass
    // drawing into the old rectangle (owner, Oct 2026: "super bugged out").
    // The viewport follows the drawing buffer; the canvas is never resized here.
    {
      const gl = this.renderer.getContext(), pr = this.renderer.getPixelRatio();
      this.renderer.setViewport(0, 0, gl.drawingBufferWidth / pr, gl.drawingBufferHeight / pr);
    }
    // Ultra: the near shadow map follows the view; only it is redrawn for a
    // move (the island's map stands until the sun or the city changes)
    let nearOnly = false;
    if (this.near.on) {
      const due = this.near.fit(this.sunDir, fx, fy, distM, [Math.sin(bearing), Math.cos(bearing)]);
      if (this.renderer.shadowMap.needsUpdate) this.near.light.shadow.needsUpdate = true;
      else if (due) { nearOnly = true; this.sun.shadow.autoUpdate = false; this.sun.shadow.needsUpdate = false; this.renderer.shadowMap.needsUpdate = true; }
    }
    if (hdr) {
      // the haze colour is a display colour; in this frame the tone curve comes last
      const hz = HAZE.hazeCol.value, shown = this.hazeShown.copy(hz), exp = this.renderer.toneMappingExposure;
      displayToScene(shown, exp, hz);
      this.frame.toy = this.toy ? 1 : 0;
      const sk = this.skyState;
      sk.sunDir.copy(this.sunDir); sk.haze.set(shown.r, shown.g, shown.b); sk.seed = (this.seed || 1) % 1000;
      sk.season = this.month >= 4 && this.month <= 8 ? 0 : this.month === 3 || this.month === 9 ? 0.5 : 1;
      sk.snow = this.snowGround; sk.time = performance.now() / 1000; sk.overcast = this.overcast;
      sk.shore = this.seed ? 1 : 0.3;
      this.frame.sky = sk;
      // how much sky each place sees: worked out again when the city's shape has changed
      if (this.skyK > 0 && this.live) {
        const now = performance.now();
        if (this.skyDue && now - this.skyAt > 1500) {
          this.skyDue = false; this.skyAt = now;
          const fleet = new Set<THREE.Object3D>(this.fleets.map((f) => f.mesh));
          this.skyLight.build(this.renderer, this.scene, this.islandBox(), (o) => fleet.has(o) || o === this.hazeSheet || o === this.precip, SKY_RES);
        }
        SKYLIGHT_U.bwSkyOn.value = this.skyLight.ready ? this.skyK : 0;
      }
      this.frame.bounce = this.bounceK;
      this.frame.begin(this.renderer);
      // glass and water mirror the last frame where their ray lands on it (reflect.ts)
      this.frame.keep = this.mirrors;
      const hist = this.mirrors ? this.frame.mirror(eye, MIRROR_U.bwHistProj.value) : null;
      MIRROR_U.bwHist.value = hist; MIRROR_U.bwHistOn.value = hist ? 1 : 0;
      this.renderer.render(this.scene, this.camera);
      MIRROR_U.bwHistOn.value = 0;
      if (nearOnly) this.sun.shadow.autoUpdate = true;
      const stale = this.frame.end(this.renderer, this.camera, pitch, distM, eye, new THREE.Vector3(fx - eye.x, fy - eye.y, -eye.z), exp, this.stillN);
      hz.copy(shown);
      SKYLIGHT_U.bwSkyOn.value = 0;
      // a view that has just come to rest goes on being drawn while its
      // average fills in (and at least once more, so its mirrors show this view)
      if (this.refine ? this.stillN < REFINE_FRAMES : stale && this.mirrors) requestAnimationFrame(() => this.map?.triggerRepaint());
      return;
    }
    this.renderer.render(this.scene, this.camera);
    if (nearOnly) this.sun.shadow.autoUpdate = true;
    // the finishing pass over the whole frame: grade, bloom, tilt-shift (post.ts)
    this.post.apply(this.renderer, pitch, distM, this.scene, this.camera, [this.hazeSheet, this.precip]);
  }

  // ---- aerial perspective ------------------------------------------------
  // Scaled to the view: the fade starts a little past the focus and reaches
  // its cap several view-distances out, so a street view hazes the far
  // skyline and the island view keeps its far shore readable.
  private hazeSheet: THREE.Mesh | null = null;
  private skyEnv: THREE.Texture | null = null;
  private post = new PostFX();
  /** Ultra: the city's own frame, finished from light values and depth (frame.ts). */
  private frame = new HdrFrame();
  /** Ultra: a second, close map of the sun's shadow over what the camera is looking at (nearShadow.ts). */
  private near = new NearShadow();
  private hazeShown = new THREE.Color();
  /** Ultra: glass and water mirror what is on screen (reflect.ts). Off: the reflection probe alone. */
  mirrors = !MIRROR_OFF;
  /** Ultra: the frames of a view at rest are averaged (frame.ts). Off: every frame stands alone. */
  refine = !REFINE_OFF;
  private stillN = 0;
  /** Ultra: how much of the sky's closing-in between buildings is applied (skylight.ts), 0 off. */
  skyK = SKYLIGHT_OFF ? 0 : 0.7;
  /** Ultra: how strongly sunlit surfaces light their neighbours (frame.ts), 0 off. */
  bounceK = BOUNCE_OFF ? 0 : 2.0;
  private skyLight = new SkyLight();
  private skyDue = true;
  private skyAt = -1e9;
  private viewProj = new THREE.Matrix4();
  private viewEye = new THREE.Vector3();
  private skyState: SkyState = { sunDir: new THREE.Vector3(), haze: new THREE.Vector3(), seed: 1, season: 0, snow: 0, time: 0, overcast: 0, shore: 1 };
  /**
   * WHAT THE GLASS TOWERS SEE (SKYLINE_LOOK_PLAN step 5). The curtain walls
   * reflected a painted sky and nothing else. Once the city is built, a
   * probe is rendered from above the tallest building's lot — the real
   * skyline under the painted sky — prefiltered, and given to every glass
   * elevation, so a tower mirrors its neighbours. One capture per build;
   * High quality only (Medium and Low keep the painted sky).
   */
  private probeDue = false;
  private reflEnv: THREE.Texture | null = null;
  private probeFocusDue = false;
  private probeAt: [number, number] = [1e9, 1e9];
  private captureReflections(at?: [number, number]) {
    this.probeDue = false;
    if (this.quality !== "high" || !this.renderer) return;
    // the city rebuilds its meshes as it grows; pick up any new textures
    if (this.extremeQ) this.applyAnisotropy();
    let best: Deed | null = null;
    for (const d of this.deeds.values()) if (d.ring && (!best || d.height > best.height)) best = d;
    let px = 0, py = 0;
    if (best?.ring) { for (const [x, y] of best.ring) { px += x / best.ring.length; py += y / best.ring.length; } }
    let pz = Math.max(40, Math.min(160, (best?.height ?? 60) * 0.6));
    // Max: at the view's focus, a little above mid-height of a tower
    if (at) { [px, py] = at; pz = 55; }
    this.probeAt = [px, py];
    // the painted sky round the probe, far enough out to sit behind the city
    const sky = skyEnvironment();
    sky.children.forEach((o) => { o.scale.setScalar(55); o.position.add(new THREE.Vector3(px, py, pz)); });
    const kids = [...sky.children];
    for (const o of kids) this.scene.add(o);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.renderer.resetState();
    const rt = pm.fromScene(this.scene, 0.015, 2, 7000, { size: this.extremeQ ? 1024 : this.maxQ ? 512 : 256, position: new THREE.Vector3(px, py, pz) });
    pm.dispose();
    for (const o of kids) this.scene.remove(o);
    this.renderer.resetState();
    const was = this.reflEnv;
    this.reflEnv = rt.texture;
    GLASS_U.gProbe.value = 1;
    for (const f of Object.values(this.families)) if (f.glass || f.key === "ribbon") f.mat.envMap = this.reflEnv;
    // THE WATER SEES THE CITY TOO. The harbour, the canals, the ponds and the
    // wet streets reflected the painted sky alone; they take the same probe,
    // so the skyline stands upside down in the harbour. Same lookup, no cost.
    this.scene.traverse((o) => {
      const mm = (o as THREE.Mesh).material;
      if (!mm) return;
      for (const m of Array.isArray(mm) ? mm : [mm]) {
        const ms = m as THREE.MeshStandardMaterial;
        if (ms.envMap && (ms.envMap === this.skyEnv || ms.envMap === was)) ms.envMap = this.reflEnv;
      }
    });
    if (this.wetMat && (this.wetMat.envMap === this.skyEnv || this.wetMat.envMap === was)) this.wetMat.envMap = this.reflEnv;
    was?.dispose();
  }
  // the water's ripple maps, drifting downwind (UV units per tile differ by mesh)
  private waves: { tex: THREE.Texture; tile: number }[] = [];
  private waveTex(uvPerMetre: number): THREE.Texture {
    const base = this.waves[0]?.tex;
    const t = base ? base.clone() : rippleNormal();
    const TILE_M = 28;
    t.repeat.set(1 / (TILE_M * uvPerMetre), 1 / (TILE_M * uvPerMetre));
    this.waves.push({ tex: t, tile: TILE_M });
    return t;
  }
  private hazeFor(distM: number) {
    // clear air over what the camera is looking at; the fade starts past the
    // focus and takes the far city (SKYLINE_LOOK_PLAN round 6 — the near
    // start had been washing the very block in view)
    HAZE.hazeNear.value = distM * 0.85;
    HAZE.hazeFar.value = distM * 3.4 + 600;
    if (!this.hazeSheet) {
      // MapLibre's ground is not ours to shade: a sheet over it carries the
      // same fade, so a far street hazes with the buildings standing on it
      // lifted clear of the ground and drawn a little forward, like the
      // shadow catcher and for the same reason: a centimetre over the lot
      // grounds, it hazed them twice or once at random from far off
      const mat = new THREE.ShaderMaterial({
        uniforms: HAZE, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
        vertexShader: "varying vec3 vP; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vP = mv.xyz; gl_Position = projectionMatrix * mv; }",
        fragmentShader: "uniform vec3 hazeCol; uniform float hazeNear, hazeFar, hazeCap; varying vec3 vP; void main() { gl_FragColor = vec4(hazeCol, smoothstep(hazeNear, hazeFar, length(vP)) * hazeCap); }",
      });
      hazed.add(mat);
      this.hazeSheet = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000, 8, 8), mat);
      this.hazeSheet.position.z = 0.19; this.hazeSheet.renderOrder = -2; this.hazeSheet.frustumCulled = false;
      this.scene.add(this.hazeSheet);
    }
    this.scene.traverse((o) => {
      const mm = (o as THREE.Mesh).material;
      if (!mm) return;
      for (const x of Array.isArray(mm) ? mm : [mm]) if (!hazed.has(x)) addHaze(x);
    });
  }

  // ---- lights & shadow ---------------------------------------------------
  private setupLights() {
    this.sun.castShadow = this.quality !== "low" && !NO_SHADOWS;
    const sz = this.preferFps ? 2048 : this.maxQ ? 8192 : 4096;
    this.sun.shadow.mapSize.set(sz, sz);
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.6;
    this.sun.shadow.radius = 3.6;
    this.scene.add(this.sun, this.sun.target, this.hemi);
    this.placeNear();
    this.applyMonth();
  }
  /**
   * The near shadow's light joins the scene AFTER the sun, always: the
   * shaders take the first directional light to be the sun and the second to
   * be its near map (nearShadow.ts), and three.js numbers them in scene order.
   */
  private placeNear() {
    const l = this.near.light;
    this.scene.remove(l, l.target);
    if (this.near.on && this.sun.parent === this.scene) { this.scene.add(l, l.target); this.near.stale(); }
  }

  /** The shadow box follows the view, sized to what the camera can see. */
  //
  // WITHOUT SHIMMER. The box re-fits as the camera pans and zooms, and every
  // re-fit used to land at an arbitrary sub-pixel offset and an arbitrary
  // size, so each one re-rasterised every shadow edge a fraction of a shadow
  // texel to one side: the whole city's shadows crawled and flickered as you
  // moved. Two fixes, the usual pair: the size comes in fixed steps (a
  // quarter-octave apart), so the texel size only changes on a real zoom; and
  // the box is moved in whole texels of the light's own view, so a pan
  // re-renders the same edges onto the same pixels.
  //
  // AND OVER EVERYTHING ON SCREEN. The box used to be a square round the
  // focus, 1.15x the camera distance across, and refit only once the focus had
  // moved an eighth of it. A pitched camera sees far past that — the top of
  // the frame at 60 degrees lies ~1.6 camera-distances beyond the focus — and
  // what falls outside the box has no shadow at all, so as the view panned or
  // zoomed whole blocks lost their shadows and got them back each time the box
  // jumped: the flicker the owner saw. Now the box is fitted to the ground the
  // frame actually shows (its corners cast onto the street, capped where the
  // haze has the city anyway), with a margin, and refit only when that ground
  // leaves the box or the box could be a step smaller.
  //
  // ONE BOX FOR THE WHOLE ISLAND. Fitting the box to the view (to the focus
  // and then to the frame's footprint, #307 and #318) meant a redraw of the
  // shadow map, and a shift of every shadow edge, whenever the camera moved
  // enough — and the owner kept seeing the shadows flicker as the view moved
  // (?noshadows took it away). The box now covers the island and its shore
  // once, and is redrawn only when the sun moves (the month), the quality
  // changes or a building is built or flattened: nothing about the camera
  // touches it. The price is texel size, ~1 m on a 4096 map over a 4 km
  // island, which the soft-filtered edge carries.
  private shadowBox = { cx: 1e9, cy: 0, span: 0 };
  /** The island's extent on the ground, local metres (the land ring, or the buildings if there is none). */
  private islandBox() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const take = (x: number, y: number) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
    const landLL = (this.ctx as { land?: P2[] }).land;
    if (landLL && landLL.length >= 3) for (const q of landLL) { const [x, y] = this.project(q); take(x, y); }
    else for (const v of this.volumes) for (const q of v.r) { const [x, y] = this.project(q); take(x, y); }
    if (!Number.isFinite(x0)) return { x0: -1500, y0: -1500, x1: 1500, y1: 1500 };
    return { x0: x0 - 60, y0: y0 - 60, x1: x1 + 60, y1: y1 + 60 };
  }
  private fitShadow(fx: number, fy: number, _distM: number, _eye: THREE.Vector3) {
    if (this.shadowSpan !== 0 && this.shadowBox.span !== 0) return;
    const sunEye = new THREE.Vector3().copy(this.sunDir).multiplyScalar(2500);
    const look = new THREE.Matrix4().lookAt(sunEye, new THREE.Vector3(), this.sun.shadow.camera.up);
    const right = new THREE.Vector3().setFromMatrixColumn(look, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(look, 1);
    // the island's extent in the light's right/up axes (the land ring, or the
    // buildings if there is none), with room for the tallest towers' shadows
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    const take = (x: number, y: number) => {
      const u = x * right.x + y * right.y, v = x * up.x + y * up.y;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    };
    const landLL = (this.ctx as { land?: P2[] }).land;
    if (landLL && landLL.length >= 3) for (const q of landLL) { const [x, y] = this.project(q); take(x, y); }
    else for (const v of this.volumes) for (const q of v.r) { const [x, y] = this.project(q); take(x, y); }
    if (!Number.isFinite(u0)) { take(fx - 1500, fy - 1500); take(fx + 1500, fy + 1500); }
    const pad = 250;
    u0 -= pad; u1 += pad; v0 -= pad; v1 += pad;
    const span = Math.max(300, Math.max(u1 - u0, v1 - v0) / 2);
    const texel = (2 * span) / this.sun.shadow.mapSize.x;
    const cu = Math.round(((u0 + u1) / 2) / texel) * texel, cv = Math.round(((v0 + v1) / 2) / texel) * texel;
    // SHADOW ACNE. A surface tests its own depth against a map texel that
    // covers ~1 m (High) or ~2 m (Medium) of the island, so without enough
    // offset it shadows itself in fine stripes whose pattern swims as the
    // camera moves: the flicker left once the box stopped moving. The offset
    // along the surface normal is scaled to the texel (the 0.6 m it had was
    // sized for the old ~0.3 m view-fitted texels); the depth bias steps with
    // the map's depth range over the island.
    this.sun.shadow.normalBias = Math.max(0.6, texel * 1.4);
    this.sun.shadow.bias = -0.0006;
    const f = new THREE.Vector3(0, 0, 0);
    f.addScaledVector(right, cu).addScaledVector(up, cv);
    this.shadowBox = { cx: cu, cy: cv, span };
    this.shadowFocus.set(fx, fy, 0);
    this.shadowSpan = span;
    const cam = this.sun.shadow.camera;
    cam.left = -span; cam.right = span; cam.top = span; cam.bottom = -span;
    cam.near = 10; cam.far = 6000;
    cam.updateProjectionMatrix();
    this.sun.target.position.copy(f);
    this.sun.position.copy(f).add(sunEye);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
    this.renderer.shadowMap.needsUpdate = true;
  }

  // ---- coordinates -------------------------------------------------------
  private project([lon, lat]: [number, number]): P2 {
    const kx = 111320 * Math.cos((this.center[1] * Math.PI) / 180);
    return [(lon - this.center[0]) * kx, (lat - this.center[1]) * 111320];
  }

  // ---- the buildings -----------------------------------------------------
  private buf(name: string): Buf {
    let b = this.bufs.get(name);
    if (!b) { b = new Buf(); this.bufs.set(name, b); }
    return b;
  }

  private note(bbl: string, name: string, start: number) {
    if (!bbl) return;
    const d = this.deedOf(bbl);
    const b = this.bufs.get(name)!;
    if (b.count > start) d.ranges.push({ buf: name, start, count: b.count - start });
  }

  private deedOf(bbl: string): Deed {
    let d = this.deeds.get(bbl);
    if (!d) { d = { ranges: [], height: 0, ring: null, inst: [] }; this.deeds.set(bbl, d); }
    return d;
  }

  /**
   * A LONG BLOCK IS A ROW OF BUILDINGS. A frontage of 80 m and more on one
   * deed was drawn as one prism in one elevation, which from the air is a
   * quarter-mile of identical windows. In life that frontage is a run of
   * separate houses or lofts built at different times: each 18-40 m piece
   * here takes its own elevation, paint and parapet height from the
   * district's palette. Same deed, same footprint and roughly the same
   * height; looks only. Returns false (and draws nothing) when the volume
   * is not a long four-sided block.
   */
  private rowOf(ring0: P2[], v: BuildingVolume, fam: string, k: number, shop: boolean, tall = false): boolean {
    // drop the in-line vertices a long frontage collects, then it must be four-sided
    const ring = ring0.filter((c, i) => {
      const p = ring0[(i + ring0.length - 1) % ring0.length], q = ring0[(i + 1) % ring0.length];
      const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(q[0] - c[0], q[1] - c[1]);
      const cr = (c[0] - p[0]) * (q[1] - c[1]) - (c[1] - p[1]) * (q[0] - c[0]);
      return l1 > 0.3 && l2 > 0.3 && Math.abs(cr) / (l1 * l2) > 0.03;
    });
    if (ring.length < 4) return false;
    // the long axis: the direction of the ring's longest side
    let li = 0, lmax = -1;
    for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > lmax) { lmax = L; li = i; } }
    const ux = (ring[(li + 1) % ring.length][0] - ring[li][0]) / lmax, uy = (ring[(li + 1) % ring.length][1] - ring[li][1]) / lmax;
    let t0 = Infinity, t1 = -Infinity;
    for (const [x, y] of ring) { const t = x * ux + y * uy; t0 = Math.min(t0, t); t1 = Math.max(t1, t); }
    const ll = t1 - t0;
    // a tall block only when it is absurdly long: a 600 m slab is a row of towers
    if (ll < (tall ? 160 : 80)) return false;
    // one slice of the ring between two cuts across the long axis (Sutherland-Hodgman, two half-planes)
    const clip = (r: P2[], t: number, keepAbove: boolean): P2[] => {
      const out: P2[] = [];
      const side = (p: P2) => (p[0] * ux + p[1] * uy - t) * (keepAbove ? 1 : -1);
      for (let i = 0; i < r.length; i++) {
        const p = r[i], q = r[(i + 1) % r.length], sp = side(p), sq = side(q);
        if (sp >= 0) out.push(p);
        if ((sp >= 0) !== (sq >= 0)) { const f = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]); }
      }
      return out;
    };
    const cuts = [0];
    let at = 0, i = 0;
    const step = tall ? 32 : 18, spread = tall ? 26 : 22;
    while (at < ll - step) { at += step + spread * hash01(k ^ (0x9e1 + i++), this.seed); cuts.push(Math.min(1, at / ll)); }
    if (cuts[cuts.length - 1] < 1) cuts[cuts.length - 1] = 1;
    const fh = this.families[fam]?.floorH ?? 3.4;
    for (let j = 0; j + 1 < cuts.length; j++) {
      const kj = (k * 31 + j * 7919) >>> 0;
      // a row of towers stands apart: an 8 m slot between neighbours, so a
      // 600 m frontage reads as towers along a street, not one wall
      const gap = tall ? 4 : 0;
      const r = clip(clip(ring, t0 + cuts[j] * ll + gap, true), t0 + cuts[j + 1] * ll - gap, false);
      if (r.length < 3 || Math.abs(ringArea(r)) < 20) continue;
      const f2 = familyFor(v.c, v.y || 1950, v.z1, hash01(kj ^ 0x3c1f, this.seed), v.t ?? 4, this.nbOf(r));
      const fk = baseOf(f2) === "industrial" || baseOf(f2) === "daylight" || (!tall && TOWER_FAMS.has(f2)) ? fam : f2;
      const tints = TINTS[fk] ?? [[1, 1, 1]];
      const tn = tints[Math.floor(hash01(kj, this.seed) * tints.length)];
      // a storey up or down now and then, never below two floors
      const dz = tall ? -(v.z1 - v.z0) * 0.55 * hash01(kj ^ 0x5f, this.seed)
        : hash01(kj ^ 0x5d, this.seed) < 0.35 ? (hash01(kj ^ 0x5e, this.seed) < 0.5 ? -fh : fh) : 0;
      const z1 = Math.max(v.z0 + 2 * fh, v.z1 + dz);
      if (tall && TOWER_FAMS.has(fk)) {
        const tr = this.massing(r, v.z0, z1, fk, tn, v.b, kj, shop, v.c, v.y || 0);
        this.towerTop(tr, z1, z1, fk, tn, v.b, kj, "auto");
      } else {
        this.addVolume(r, v.z0, z1, fk, tn, v.b, true, true, kj, shop || baseOf(fk) === "castiron" || (WALKUP.has(fk) && hash01(kj ^ 0x51ab, this.seed) < 0.4), false, v.c, v.y || 0);
      }
      const d = this.deedOf(v.b); d.height = Math.max(d.height, z1);
    }
    this.lookSig.set(v.b, `${fam}|row${cuts.length - 1}`);
    return true;
  }

  /** Every elevation in the pattern book on one contact sheet, a scheme on each (a review instrument; builds them all). */
  elevationSheet(cols = 12, painted = false): string {
    const keys: string[] = [];
    for (const f of FAMILY_SPECS) { keys.push(f.key); (VARIANTS[f.key] ?? []).forEach((_v, j) => keys.push(`${f.key}#${j + 1}`)); }
    const S = 128, rows = Math.ceil(keys.length / cols);
    const { c, g } = makeCanvas(cols * S, rows * (S + 14));
    g.fillStyle = "#222"; g.fillRect(0, 0, c.width, c.height);
    keys.forEach((k, i) => {
      const img = this.families[k]?.mat.map?.image as HTMLCanvasElement | undefined;
      if (!img) return;
      const x = (i % cols) * S, y = Math.floor(i / cols) * (S + 14);
      g.drawImage(img, 0, 0, img.width, img.height, x, y, S, S);
      if (painted) {
        const m = this.families[k].mat.emissiveMap?.image as HTMLCanvasElement | undefined;
        const l = liveryFor(k.split("#")[0], i * 7919 + 13);
        if (m && l !== NO_PAINT) {
          // a rough preview: flat paint where the mask says, over the texture
          const sr = (v: number) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
          const md = m.getContext("2d")!.getImageData(0, 0, m.width, m.height).data;
          const tmp = makeCanvas(img.width, img.height); tmp.g.drawImage(img, 0, 0);
          const td = tmp.g.getImageData(0, 0, img.width, img.height);
          for (let p = 0; p < td.data.length; p += 4) {
            const col = md[p + 1] > 128 && l.trim[0] >= 0 ? l.trim : md[p + 2] > 128 && l.accent[0] >= 0 ? l.accent : l.wall[3] > 0 && md[p + 1] < 128 && md[p + 2] < 128 ? l.wall : null;
            if (!col) continue;
            const lum = (td.data[p] + td.data[p + 1] + td.data[p + 2]) / 600;
            const k2 = col === l.wall ? Math.max(0.6, Math.min(1.4, lum * 2.2)) : 1;
            td.data[p] = sr(col[0] * k2); td.data[p + 1] = sr(col[1] * k2); td.data[p + 2] = sr(col[2] * k2);
          }
          tmp.g.putImageData(td, 0, 0);
          g.drawImage(tmp.c, 0, 0, img.width, img.height, x, y, S, S);
        }
      }
      g.fillStyle = "#ddd"; g.font = "10px sans-serif"; g.fillText(k, x + 2, y + S + 11);
    });
    return c.toDataURL("image/png");
  }

  /** Each style feature and the deeds that got it, for the review shots and the count. */
  features = new Map<string, string[]>();
  private feat(f: string, bbl: string) { if (!bbl || this.sandbox) return; let l = this.features.get(f); if (!l) this.features.set(f, (l = [])); if (!l.includes(bbl)) l.push(bbl); }
  /** Where to look at one building per feature: [lng, lat, height]. */
  featureSpots(): Record<string, { n: number; at: number[][] }> {
    const out: Record<string, { n: number; at: number[][] }> = {};
    const byB = new Map<string, BuildingVolume>();
    for (const v of this.volumes) if (v.b && !byB.has(v.b)) byB.set(v.b, v);
    for (const [f, l] of this.features) {
      out[f] = { n: l.length, at: l.slice(0, 4).map((b) => { const v = byB.get(b); if (!v) return [0, 0, 0]; let x = 0, y = 0; for (const p of v.r) { x += p[0] / v.r.length; y += p[1] / v.r.length; } return [x, y, this.deeds.get(b)?.height ?? 0]; }) };
    }
    return out;
  }
  /** elevation | paint scheme of every building's base volume, for the variety audit. */
  looks = new Map<string, string>();
  /** What each tower ended up as — family#elevation | massing | crown | tint — for the variety audit. */
  lookSig = new Map<string, string>();
  /** family | height | year | use of every building's top volume, for the variety audit. */
  famOf = new Map<string, string>();
  /**
   * NO TWO TOWERS THE SAME SHAPE. A post-war tower was an extruded footprint
   * here, so the skyline was a forest of one prism in different paint. Now
   * each draws a massing from the period's real repertoire, by hash of its
   * deed: the plain slab; a tower on a podium (the plaza-and-base of the
   * 1960s-80s); stepped tiers; a slow taper; chamfered or rounded corners;
   * notched, re-entrant corners; twin tops of unequal height off a shared
   * base — and combinations. Mid-rise buildings (24-40 m) take the gentler
   * ones. The height and footprint are the building's own; only the shape of
   * the volume within them changes. Looks only.
   */
  private massing(ring0: P2[], z0: number, H: number, fam: string, t: number[], bbl: string, k: number, shop: boolean, cls: string, year: number, ov?: VolumeOv): P2[] {
    if (ringArea(ring0) < 0) ring0 = ring0.slice().reverse();
    let cx = 0, cy = 0;
    for (const [x, y] of ring0) { cx += x / ring0.length; cy += y / ring0.length; }
    let rad = Infinity;
    for (let i = 0; i < ring0.length; i++) {
      const a = ring0[i], b = ring0[(i + 1) % ring0.length];
      rad = Math.min(rad, Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const shrink = (r: P2[], f: number) => r.map(([x, y]) => [cx + (x - cx) * f, cy + (y - cy) * f] as P2);
    // an upper tier must stand inside the one below: an inset that leaves the
    // parent (a sharp triangle's mitres do) shrinks about the parent's own centre instead
    // NO SLIVERS ABOVE THE BASE (owner, 2026-12-04: "super thin weird looking
    // buildings"). Each tier was pulled in 2-7 m whatever the footprint, so a
    // 14 m plate under a podium and a setback came out a 4 m blade standing on
    // the roof. A setback in life is taken from the plate's depth to spare:
    // the floor above still has to hold a core and a lettable depth (12 m,
    // citygen PLATE_MIN_M), and a tower on a base keeps most of the base's
    // width. So no tier may come out narrower than 72% of the footprint's own
    // width or 12 m, whichever is more (never more than the footprint).
    const nw0 = narrowOf(ring0);
    const keepW = Math.min(nw0, Math.max(12, nw0 * 0.72));
    const inset = (r: P2[], d0: number): P2[] => {
      const d = Math.min(d0, (narrowOf(r) - keepW) / 2);
      if (d < 0.6) return r;
      const q = insetRing(r, d);
      if (q && ringArea(q) > 0 && q.every(([x, y]) => PolyGrid.inRing(r, x, y))) return q;
      let px = 0, py = 0; for (const [x, y] of r) { px += x / r.length; py += y / r.length; }
      return r.map(([x, y]) => [px + (x - px) * 0.82, py + (y - py) * 0.82] as P2);
    };
    // twin tops split the long side in two, less a slot: each must still be a
    // tower (14 m across both ways at the least), not a pair of blades
    let long0 = 0;
    for (let i = 0; i < ring0.length; i++) { const a = ring0[i], b = ring0[(i + 1) % ring0.length]; long0 = Math.max(long0, Math.hypot(b[0] - a[0], b[1] - a[1])); }
    const twinOk = nw0 >= 14 && long0 * 0.38 >= 14;
    const simple = ring0.length <= 8 && rad > 7;
    const quad = ring0.length === 4 && rad > 10;
    const tall = H >= 40;
    const h = (n: number) => hash01(k ^ n, this.seed);
    type M = "straight" | "podium" | "tiers" | "taper" | "chamfer" | "round" | "notch" | "twin" | "podium+chamfer" | "podium+tiers" | "round+tiers" | "twist";
    const futurist = styleOf(fam, year, H) === "futurist";
    // A TALL TOWER STEPS BACK. Past about 100 m almost no tower in a real
    // skyline goes up as one prism: a podium, tiers, a taper or a twist. The
    // plain shaft keeps a share only below that (SKYLINE_LOOK_PLAN round 23).
    const straightW = H > 100 ? 0.02 : 0.1;
    const opts: [M, number][] = tall
      ? [["straight", straightW], ["podium", 0.15], ["tiers", H > 100 ? 0.2 : 0.13], ["taper", simple ? 0.08 : 0], ["chamfer", simple ? 0.1 : 0], ["round", simple ? 0.08 : 0],
         ["notch", quad ? 0.08 : 0], ["twin", quad && H > 70 && twinOk ? 0.07 : 0], ["podium+chamfer", simple ? 0.08 : 0], ["podium+tiers", 0.08], ["round+tiers", simple ? 0.05 : 0],
         ["twist", futurist && simple && H > 80 ? 0.22 : 0], ["taper", futurist && simple ? 0.08 : 0]]
      : [["straight", 0.4], ["podium", 0.2], ["chamfer", simple ? 0.15 : 0], ["round", simple ? 0.1 : 0], ["notch", quad ? 0.08 : 0], ["tiers", 0.1]];
    const m = pick(h(0x6a55), opts) as M;
    let ring = ring0;
    // the player's corners, where they named them, replace the massing's own
    // cut or round, and ride on every tier (each tier's own outline)
    const pc = ov?.corner;
    if (!pc && (m === "chamfer" || m === "podium+chamfer")) ring = chamferRing(ring, 0.12 + 0.12 * h(0x1c), 7, false);
    if (!pc && (m === "round" || m === "round+tiers")) ring = chamferRing(ring, 0.18 + 0.1 * h(0x1d), 9, true);
    const C = (r: P2[]) => pc === "chamfer" || pc === "round" ? this.cornered(r, pc) : r;
    let ground: { r: P2[]; top: number } | null = null;
    if (m === "notch") ring = notchRing(ring, Math.min(5, rad * (0.12 + 0.08 * h(0x1e))));
    // the player's look rides on every tier of its own family; a roof the
    // player named goes on the top tier only
    // the second material on the body (the shaft, not the podium or the
    // tiers over it)
    const ovPart = partOv(ov);
    const vol = (r: P2[], za: number, zb: number, top: boolean, sh = false, fk = fam, body = false) => {
      if (za <= z0 + 0.01 && (!ground || zb > ground.top)) ground = { r, top: zb };
      this.addVolume(C(r), za, zb, fk, t, bbl, true, top, k, sh, false, top || sh ? cls : "", year,
        fk !== fam || !ov ? undefined : { ...(body ? ov : ovPart), roof: top ? ov.roof : undefined });
    };
    let topRing = ring;
    const podiumH = Math.min(24, Math.max(8, H * (0.12 + 0.08 * h(0x2a))));
    const podFam = GLASSY.has(fam)
      ? pick(h(0x2b), [["precast", 0.35], ["pomo", 0.25], [fam, 0.4]]) : fam;
    if (m === "podium" || m === "podium+chamfer" || m === "podium+tiers") {
      vol(m === "podium+chamfer" ? ring0 : ring, z0, podiumH, false, shop, podFam);
      topRing = inset(ring, 3 + 4 * h(0x2c));
      if (m === "podium+tiers") {
        const z1 = podiumH + (H - podiumH) * (0.6 + 0.15 * h(0x2d));
        vol(topRing, podiumH, z1, false, false, fam, true);
        topRing = inset(topRing, 2.5 + 2 * h(0x2e));
        vol(topRing, z1, H, true);
      } else vol(topRing, podiumH, H, true, false, fam, true);
    } else if (m === "tiers" || m === "round+tiers") {
      const n = 2 + Math.floor(h(0x3a) * 3);   // two to four tiers
      let za = z0, r = ring;
      for (let i = 0; i < n; i++) {
        const zb = i === n - 1 ? H : z0 + (H - z0) * (0.45 + (0.5 * (i + 1)) / n) * (0.9 + 0.1 * h(0x3b + i));
        vol(r, za, Math.min(H, zb), i === n - 1, i === 0 && shop, fam, i === 0);
        za = Math.min(H, zb); topRing = r;
        r = inset(r, 2 + 2.5 * h(0x3f + i));
      }
    } else if (m === "taper") {
      const n = 7;
      let za = z0;
      for (let i = 0; i < n; i++) {
        const zb = z0 + ((H - z0) * (i + 1)) / n;
        const r = shrink(ring, 1 - 0.3 * (i / (n - 1)));
        vol(r, za, zb, i === n - 1, i === 0 && shop, fam, true);
        za = zb; topRing = r;
      }
    } else if (m === "twist") {
      // THE TWISTING TOWER: each band of floors turned a few degrees on the
      // one below, about the core, a quarter-turn or less top to bottom
      const n = 12, turn = (0.35 + 0.5 * h(0x7f1)) * (h(0x7f2) < 0.5 ? -1 : 1);
      let za = z0;
      for (let i = 0; i < n; i++) {
        const zb = z0 + ((H - z0) * (i + 1)) / n, a = (turn * i) / (n - 1), ca = Math.cos(a), sa = Math.sin(a);
        const r = ring.map(([x, y]) => [cx + ((x - cx) * ca - (y - cy) * sa) * 0.86, cy + ((x - cx) * sa + (y - cy) * ca) * 0.86] as P2);
        vol(r, za, zb, i === n - 1, i === 0 && shop, fam, true);
        za = zb; topRing = r;
      }
      this.feat("twist", bbl);
    } else if (m === "twin") {
      // a shared base, then two towers of unequal height with a slot between
      const base = H * (0.35 + 0.2 * h(0x4a));
      vol(ring, z0, base, false, shop);
      let li = 0, ll = -1;
      for (let i = 0; i < 4; i++) { const a = ring[i], b = ring[(i + 1) % 4]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; li = i; } }
      const A = ring[li], B = ring[(li + 1) % 4], C = ring[(li + 2) % 4], D = ring[(li + 3) % 4];
      const lerp = (p: P2, q: P2, f: number): P2 => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
      const g = 0.06 + 0.06 * h(0x4b);
      const t1: P2[] = [A, lerp(A, B, 0.5 - g), lerp(D, C, 0.5 - g), D];
      const t2: P2[] = [lerp(A, B, 0.5 + g), B, C, lerp(D, C, 0.5 + g)];
      const h2 = base + (H - base) * (0.7 + 0.15 * h(0x4c));
      vol(t1, base, H, true, false, fam, true);
      vol(t2, base, h2, true, false, fam, true);
      topRing = t1;
    } else {
      vol(ring, z0, H, true, shop, fam, true);
    }
    // a corner tower stands at the foot of the tower, a storey over its lowest tier
    const g = ground as { r: P2[]; top: number } | null;
    if (pc === "tower" && g) this.cornerTurret(g.r, z0, g.top, fam, t, bbl, k, shop, year, ov);
    this.lookSig.set(bbl, `${ov?.variant ?? this.variantOf(fam, k)}|${m}`);
    return C(topRing);
  }

  /**
   * THE CROWN THE PLAYER NAMED, inside the building's priced height: from zc
   * (where the body stops) to H. A setback is the top floor or two set back
   * behind a terrace; a spire's two narrowing tiers are the top floors, the
   * spire itself above; a crown and mast is a louvred plant box on the roof
   * (no windows: it is not a storey) carrying a full-size mast. A crown has
   * no second material and no roof of the player's (partOv).
   */
  private playerCrown(ring: P2[], zc: number, H: number, fam: string, t: number[], bbl: string, k: number, kind: "setback" | "spire" | "mast", ov?: VolumeOv) {
    ov = partOv(ov);
    let cx = 0, cy = 0;
    for (const [x, y] of ring) { cx += x / ring.length; cy += y / ring.length; }
    const shrink = (r: P2[], f: number) => r.map(([x, y]) => [cx + (x - cx) * f, cy + (y - cy) * f] as P2);
    const d2 = this.deedOf(bbl);
    if (kind === "setback" && H - zc > 1) {
      this.addVolume(shrink(ring, 0.8), zc, H, fam, t, bbl, true, true, k, false, false, "", 0, ov);
    } else if (kind === "spire") {
      // (a top tier with no floors to spare keeps them and carries the spire alone)
      const z2 = zc + (H - zc) * 0.6;
      if (H - zc > 1) {
        this.addVolume(shrink(ring, 0.78), zc, z2, fam, t, bbl, false, false, k, false, false, "", 0, ov);
        this.addVolume(shrink(ring, 0.56), z2, H, fam, t, bbl, true, false, k, false, false, "", 0, ov);
      }
      this.putInst("spire", cx, cy, H, 1 + Math.max(0, H - 60) / 120, 0, bbl);
      d2.height = Math.max(d2.height, H + 8);
    } else if (kind === "mast") {
      const v = ov?.variant ?? this.variantOf(fam, k);
      // louvres on a panel or glass front; a plain box behind a masonry one
      const plant = !this.families[fam]?.masonry && `${v}@screen` in this.families ? `${v}@screen` : "plain";
      this.addVolume(shrink(ring, 0.72), H, H + 4, plant, plant === "plain" ? [0.9, 0.9, 0.9] : t, bbl, true, false, k);
      this.putInst("mast", cx, cy, H + 4, 1, 0, bbl);
      d2.height = Math.max(d2.height, H + 8);
    }
    this.feat("crown:" + kind, bbl);
  }

  /**
   * A TOWER ENDS IN SOMETHING. A deco tower steps back twice and finishes in a
   * spire; a glass tower carries a recessed mechanical crown and a mast; the
   * International Style a plain penthouse; a stone office one setback. "auto"
   * is the period's choice; the player's design can name one instead.
   */
  private towerTop(ring: P2[], z1: number, top: number, fam: string, t: number[], bbl: string, k: number,
    kind: "auto" | "none" | "setback" | "spire" | "mast" | "lantern" | "slant" | "helipad" | "ziggurat" | "chateau" | "pinnacles", ov?: VolumeOv) {
    // a crown is not the body: no second material repeated on it
    ov = partOv(ov);
    const fb = baseOf(fam);
    const glassy = GLASSY.has(fam);
    if (kind === "none") return;
    if (kind === "auto" && !(top > 45 && (glassy || TOWER_FAMS.has(fam) || fb === "deco" || fb === "decobrick" || STONE_TOWER.has(fam)))) return;
    let cx = 0, cy = 0;
    for (const [x, y] of ring) { cx += x; cy += y; }
    cx /= ring.length; cy /= ring.length;
    const shrink = (r: P2[], f: number) => r.map(([x, y]) => [cx + (x - cx) * f, cy + (y - cy) * f] as P2);
    const deco = fb === "deco" || fb === "decobrick";
    let rad = 0; for (const [x, y] of ring) rad = Math.max(rad, Math.hypot(x - cx, y - cy));
    // the bearing of the ring's longest side, so a cap squares up with the walls
    let li = 0, ll = -1;
    for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; li = i; } }
    const bear = Math.atan2(ring[(li + 1) % ring.length][1] - ring[li][1], ring[(li + 1) % ring.length][0] - ring[li][0]);
    const note = (c: string) => { const sg = this.lookSig.get(bbl); if (sg && !sg.includes("|c:")) this.lookSig.set(bbl, `${sg}|c:${c}`); };
    // A MAST IS THE EXCEPTION (owner, 2026-12-11: "too many buildings spawning
    // with spires"). Counted in a generated town, 26 of the 55 tops over 45 m
    // carried a mast or a spire: half the glass crowns took a full 28 m mast
    // whatever their height, and three deco towers in four ended in a point.
    // On a real skyline it is the few tallest that carry one. So the chance
    // rises with height, and the mast is sized to the tower under it. (Shape
    // parameters by eye against skyline photographs; looks only.)
    const mastP = top < 100 ? 0.08 : top < 160 ? 0.18 : 0.35;
    const mastS = Math.min(1, Math.max(0.4, top / 200));
    const mastTop = (z: number, s = 1, p = 1, x = cx, y = cy) => { if (hash01(k ^ 0x77, this.seed) < mastP * p) this.putInst("mast", x, y, z, s * mastS, 0, bbl); };
    // THE CROWNS OF THE LATER SKYLINE. Not every glass tower ends in a
    // plant box and a mast: a stepped crown, a lantern of
    // glass, a frame of fins carried up past the roof, a helipad, a sloped
    // top. By hash, among the ones its family would have worn.
    // a crown the player named from this repertoire; the two that need a
    // four-sided top fall back to their nearest kin on any other
    const named = NAMED_GLASS_CROWNS.has(kind) || NAMED_MASONRY_CROWNS.has(kind)
      ? (kind === "slant" && ring.length !== 4 ? "lantern" : kind === "chateau" && ring.length !== 4 ? "ziggurat" : kind) : null;
    if ((kind === "auto" && !deco && !STONE_TOWER.has(fam) && TOWER_FAMS.has(fam)) || (named && NAMED_GLASS_CROWNS.has(named))) {
      const opts: [string, number][] = glassy
        ? [["mech", 0.2], ["mech2", 0.15], ["stepped", 0.13], ["lantern", 0.11], ["fins", 0.11], ["helipad", rad > 14 ? 0.1 : 0], ["flat", 0.06], ["gable", ring.length === 4 ? 0.06 : 0], ["slant", ring.length === 4 ? 0.09 : 0]]
        : [["penthouse", 0.3], ["mech", 0.2], ["stepped", 0.15], ["fins", fb === "precast" || fb === "pomo" ? 0.1 : 0.04], ["flat", 0.15]];
      const c = named ?? pick(hash01(k ^ 0x7c0, this.seed), opts);
      note(c); this.feat("crown:" + c, bbl);
      if (c === "mech" || c === "mech2") {
        this.addVolume(shrink(ring, 0.86), z1, z1 + 5, fam, t, bbl, c === "mech", false, k, false, false, "", 0, ov);
        if (c === "mech2") this.addVolume(shrink(ring, 0.62), z1 + 5, z1 + 11, fam, t, bbl, true, false, k, false, false, "", 0, ov);
        mastTop(z1 + (c === "mech2" ? 11 : 5));
      } else if (c === "stepped") {
        let r = ring, z = z1;
        for (let i = 0; i < 3; i++) { r = shrink(r, 0.8); this.addVolume(r, z, z + 3.4, fam, t, bbl, true, false, k, false, false, "", 0, ov); z += 3.4; }
        mastTop(z);
      } else if (c === "lantern") {
        this.addVolume(shrink(ring, 0.72), z1, z1 + 9, glassy ? "silverglass" : "glass", [1, 1, 1], bbl, true, false, k, false, false, "", 0, ov);
        // a lantern is the crown that most often carries one
        mastTop(z1 + 9, 1.2, 2);
      } else if (c === "fins") {
        const fh = 6 + 5 * hash01(k ^ 0x7c2, this.seed);
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], b = ring[(i + 1) % ring.length];
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const n = Math.max(1, Math.round(L / 2.6)), r2 = Math.atan2(b[1] - a[1], b[0] - a[0]);
          for (let j = 0; j <= n; j++) this.putInst("fin", a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n, z1, 1, r2, bbl, undefined, fh);
        }
      } else if (c === "helipad") {
        this.addVolume(shrink(ring, 0.8), z1, z1 + 3.5, fam, t, bbl, true, false, k, false, false, "", 0, ov);
        this.putInst("helipad", cx, cy, z1 + 3.55, 1, bear, bbl);
      } else if (c === "gable") {
        this.addVolume(shrink(ring, 0.94), z1, z1 + Math.min(14, rad * 0.6), fam, t, bbl, true, false, k, false, true, "", 0, ov);
      } else if (c === "slant") {
        // THE WEDGE. A top sliced off at forty-five degrees across the short
        // way, the slope glazed or clad: the 1977 tower that hid its plant
        // in its own roof, and every tower that copied it.
        const r = shrink(ring, 0.98);
        let li = 0, lmax = -1;
        for (let i = 0; i < 4; i++) { const L = Math.hypot(r[(i + 1) % 4][0] - r[i][0], r[(i + 1) % 4][1] - r[i][1]); if (L > lmax) { lmax = L; li = i; } }
        const A = r[li], B = r[(li + 1) % 4], C = r[(li + 2) % 4], D = r[(li + 3) % 4];
        const short = Math.hypot(C[0] - B[0], C[1] - B[1]);
        const rise = Math.min(30, short * 0.9);
        this.prismTop(A, B, C, D, z1, rise, fam, t, bbl, k, ov);
        mastTop(z1 + rise, 0.6, 1.5, (C[0] + D[0]) / 2 * 0.7 + cx * 0.3, (C[1] + D[1]) / 2 * 0.7 + cy * 0.3);
        const d3 = this.deedOf(bbl); d3.height = Math.max(d3.height, z1 + rise);
        return;
      } else if (c === "penthouse") {
        this.addVolume(shrink(ring, 0.62), z1, z1 + 4.5, "plain", [0.9, 0.9, 0.9], bbl, true, true, k);
      }
      const d2 = this.deedOf(bbl); d2.height = Math.max(d2.height, z1 + 8);
      return;
    }
    // THE MASONRY CROWNS. A deco tower ends in a spire, a ziggurat of
    // narrowing tiers, or a frame of piers carried up past the roof; a
    // Beaux-Arts or terra-cotta tower in a setback, a steep château roof of
    // copper or slate with dormers, or a Gothic crown of corner pinnacles.
    // Every pitched roof is built on the top's own outline, inset, so it can
    // never overhang the walls.
    if ((kind === "auto" && (deco || STONE_TOWER.has(fam))) || (named && NAMED_MASONRY_CROWNS.has(named))) {
      // a spire is for a deco tower of real height; the rest end in tiers or piers
      const c = named ?? (deco ? pick(hash01(k ^ 0x7c1, this.seed), [["spire", top >= 90 ? 0.2 : 0], ["ziggurat", 0.45], ["piers", 0.35]])
        : pick(hash01(k ^ 0x7c1, this.seed), [["setback", 0.32], ["chateau", ring.length === 4 ? 0.3 : 0], ["setchateau", ring.length === 4 ? 0.18 : 0], ["pinnacles", fb === "terracotta" || fb === "stone" ? 0.2 : 0.05]]));
      note(c); this.feat("crown:" + c, bbl);
      const d2 = this.deedOf(bbl);
      if (c === "ziggurat") {
        let r = ring, z = z1;
        for (let i = 0; i < 4; i++) { r = shrink(r, 0.82); this.addVolume(r, z, z + 4.2 - i * 0.4, fam, t, bbl, true, false, k, false, false, "", 0, ov); z += 4.2 - i * 0.4; }
        // a flagpole on some
        if (hash01(k ^ 0x77, this.seed) < 0.3) this.putInst("mast", cx, cy, z, 0.35, 0, bbl);
        d2.height = Math.max(d2.height, z + 6);
        return;
      }
      if (c === "piers") {
        this.addVolume(shrink(ring, 0.8), z1, z1 + 6, fam, t, bbl, true, false, k, false, false, "", 0, ov);
        const fh = 7 + 6 * hash01(k ^ 0x7c3, this.seed);
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], b = ring[(i + 1) % ring.length];
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const n = Math.max(1, Math.round(L / 3.2)), r2 = Math.atan2(b[1] - a[1], b[0] - a[0]);
          for (let j = 0; j < n; j++) this.putInst("crownpier", a[0] + ((b[0] - a[0]) * (j + 0.5)) / n, a[1] + ((b[1] - a[1]) * (j + 0.5)) / n, z1, 1, r2, bbl, undefined, fh);
        }
        d2.height = Math.max(d2.height, z1 + fh);
        return;
      }
      if (c === "chateau" || c === "setchateau") {
        let r = ring, z = z1;
        if (c === "setchateau") { r = shrink(ring, 0.8); this.addVolume(r, z1, z1 + 5, fam, t, bbl, true, false, k, false, false, "", 0, ov); z = z1 + 5; }
        const roofC = pick(hash01(k ^ 0x7c4, this.seed), [["#6f9f8a", 0.5], ["#5a5c62", 0.3], ["#5a4a3e", 0.1], ["#8aa898", 0.1]]);
        const rise = this.hipRoof(shrink(r, 0.94), z + 0.9, roofLin(roofC), bbl, 1.5, true);
        if (hash01(k ^ 0x77, this.seed) < 0.35) this.putInst("mast", cx, cy, z + 0.9 + rise, 0.3, 0, bbl);
        d2.height = Math.max(d2.height, z + rise + 4);
        return;
      }
      if (c === "pinnacles") {
        const r = shrink(ring, 0.84);
        this.addVolume(r, z1, z1 + 5, fam, t, bbl, true, false, k, false, false, "", 0, ov);
        const tcol = [0.96, 0.93, 0.86];
        for (const [x, y] of ring) this.putInst("pinnacle", cx + (x - cx) * 0.93, cy + (y - cy) * 0.93, z1, 1, bear, bbl, tcol);
        for (const [x, y] of r) this.putInst("pinnacle", cx + (x - cx) * 0.93, cy + (y - cy) * 0.93, z1 + 5, 0.8, bear, bbl, tcol);
        if (r.length === 4) {
          const rise = this.hipRoof(shrink(r, 0.9), z1 + 5.6, roofLin(hash01(k ^ 0x7c5, this.seed) < 0.6 ? "#6f9f8a" : "#5a5c62"), bbl, 2.4, false);
          d2.height = Math.max(d2.height, z1 + 5.6 + rise);
        } else d2.height = Math.max(d2.height, z1 + 9);
        return;
      }
      // "setback" and "spire" fall through to the original two below
    }
    note(deco ? "spire" : "setback");
    if (kind === "spire" || (kind === "auto" && deco)) {
      this.addVolume(shrink(ring, 0.78), z1, z1 + 7, fam, t, bbl, false, false, k, false, false, "", 0, ov);
      this.addVolume(shrink(ring, 0.56), z1 + 7, z1 + 12, fam, t, bbl, true, false, k, false, false, "", 0, ov);
      this.putInst("spire", cx, cy, z1 + 12, 1 + Math.max(0, top - 60) / 120, 0, bbl);
    } else if (kind === "mast" || (kind === "auto" && glassy)) {
      // a recessed mechanical crown; one in three steps back twice
      const two = kind === "auto" && hash01(k ^ 0x5e7, this.seed) < 0.33;
      this.addVolume(shrink(ring, 0.86), z1, z1 + 5, fam, t, bbl, !two, false, k, false, false, "", 0, ov);
      if (two) this.addVolume(shrink(ring, 0.62), z1 + 5, z1 + 11, fam, t, bbl, true, false, k, false, false, "", 0, ov);
      // the player's own "Crown and mast" always has its mast, full size
      if (kind === "mast") this.putInst("mast", cx, cy, z1 + (two ? 11 : 5), 1, 0, bbl);
      else mastTop(z1 + (two ? 11 : 5));
    } else if (kind === "auto" && (fb === "ribbon" || fb === "grid")) {
      // the International Style keeps its plant in a plain penthouse box
      this.addVolume(shrink(ring, 0.62), z1, z1 + 4.5, "plain", [0.9, 0.9, 0.9], bbl, true, true, k);
    } else {
      this.addVolume(shrink(ring, 0.8), z1, z1 + 6, fam, t, bbl, true, false, k, false, false, "", 0, ov);
    }
    const d2 = this.deedOf(bbl); d2.height = Math.max(d2.height, z1 + 8);
  }

  // ---- signature towers ----------------------------------------------------

  /** Forms already standing in this city, by key: the deed that holds each (see signature.ts — a landmark is unique). */
  private sigClaims = new Map<SignatureKey, string>();
  /** PROTOTYPE (Godot shell): set while godotLandmarks() collects the forms' parts. */
  private opsSink?: (ops: unknown[], W: (r: P2[]) => P2[], bear: number, fam: string) => void;

  /**
   * PROTOTYPE (Godot shell, src/godot/landmarks.ts): the generated stock's
   * landmark towers, each as the parts its form is built from, in this layer's
   * metres (x east, y north from `center`). Needs no GL: nothing is drawn.
   */
  godotLandmarks(): { bbl: string; key: string; fam: string; bear: number; ops: unknown[] }[] {
    if (!Object.keys(this.families).length) this.families = makeFamilies(this.seed || 1);
    const topZ = new Map<string, number>();
    for (const v of this.volumes) if (v.b && !v.k) topZ.set(v.b, Math.max(topZ.get(v.b) ?? 0, v.z1));
    const out: { bbl: string; key: string; fam: string; bear: number; ops: unknown[] }[] = [];
    for (const [bbl, sig] of this.planSignatures(topZ)) {
      const v = sig.base;
      const ring = v.r.map((p) => this.project(p));
      const k = keyOf(bbl), top = topZ.get(bbl) ?? v.z1;
      const fam0 = familyFor(v.c, v.y || 1950, top, hash01(k ^ 0x3c1f, this.seed), v.t ?? 4, this.nbOf(ring));
      this.opsSink = (ops, W, bear, fam) => {
        type O = { t: string; r?: P2[]; secs?: { r: P2[]; z: number }[]; u?: number; v?: number; r0?: number } & Record<string, unknown>;
        out.push({ bbl, key: sig.key, fam, bear, ops: (ops as O[]).map((o) => o.t === "vol" ? { ...o, r: W(o.r!) }
          : o.t === "loft" ? { ...o, secs: o.secs!.map((x) => ({ r: W(x.r), z: x.z })) }
          : (() => { const [x, y] = W([[o.u!, o.v!]])[0]; return { ...o, u: x, v: y, r: (o.r as unknown as number) + bear }; })()) });
      };
      try { this.signatureTower(ring, top, fam0, [1, 1, 1], bbl, k, false, v.c, sig.key); } finally { this.opsSink = undefined; }
    }
    return out;
  }
  /** the street forms shown on job sites in this build of the new stock: no two jobs rise as the same landmark (buildItem) */
  private siteSigs = new Set<SignatureKey>();

  /**
   * WHICH OF THE GENERATED STOCK ARE LANDMARKS. The towers from
   * SIGNATURE_MIN_H up, tallest first: the tallest in town always is one, the
   * rest three in five, each taking a form its own year was building and its
   * footprint can hold, none taken twice. Returns deed → form and the base
   * volume the form stands on; every other volume of that deed is not drawn.
   */
  private planSignatures(topZ: Map<string, number>): Map<string, { key: SignatureKey; base: BuildingVolume }> {
    const out = new Map<string, { key: SignatureKey; base: BuildingVolume }>();
    this.sigClaims.clear();
    const base = new Map<string, BuildingVolume>();
    for (const v of this.volumes) {
      if (!v.b || v.k || v.d || v.z0 > 0.5 || v.r.length < 3) continue;
      if ((topZ.get(v.b) ?? 0) < SIGNATURE_MIN_H) continue;
      const cur = base.get(v.b);
      if (!cur || Math.abs(ringArea(v.r)) > Math.abs(ringArea(cur.r))) base.set(v.b, v);
    }
    const cands = [...base.entries()].map(([b, v]) => ({ b, v, top: topZ.get(b) ?? v.z1 })).sort((x, y) => y.top - x.top || (x.b < y.b ? -1 : 1));
    cands.forEach(({ b, v, top }, i) => {
      const k = keyOf(b);
      if (i > 0 && hash01(k ^ 0x5160, this.seed) > 0.6) return;
      const ring = v.r.map((p) => this.project(p));
      const fam = familyFor(v.c, v.y || 1950, top, hash01(k ^ 0x3c1f, this.seed), v.t ?? 4, this.nbOf(ring));
      const key = this.chooseSignature(ring, top, fam, k, v.y || 1950);
      if (!key) return;
      this.sigClaims.set(key, b);
      out.set(b, { key, base: v });
    });
    return out;
  }

  /** A form for a tower nobody designed: one its year was building, its height carries and its footprint holds, not yet standing in town. */
  private chooseSignature(ring: P2[], H: number, fam: string, k: number, year: number): SignatureKey | null {
    const forms = SIGNATURE_FORMS.filter((f) => formInEra(f, year) && formFits(f, H) && !this.sigClaims.has(f.key));
    // a stable shuffle by deed, so the same tower takes the same form on every reload
    const order = forms.map((f, i) => ({ f, r: hash01(k ^ (0x51a0 + i * 31), this.seed) })).sort((a, b) => a.r - b.r);
    for (const { f } of order) if (this.signatureTower(ring, H, fam, [1, 1, 1], "", k, false, "", f.key, undefined, true)) return f.key;
    return null;
  }

  /** A rival's (or an undesigned) new tower: a landmark two times in five, if a form is free. Claims it unless only previewing. */
  private autoSignature(bbl: string, ring: P2[], H: number, fam: string, k: number, year: number, peek: boolean): SignatureKey | null {
    for (const [key, b] of this.sigClaims) if (b === bbl) return key;
    if (H < SIGNATURE_MIN_H || hash01(k ^ 0x5161, this.seed) > 0.4) return null;
    const key = this.chooseSignature(ring, H, fam, k, year);
    if (key && !peek) this.sigClaims.set(key, bbl);
    return key;
  }

  /**
   * A LANDMARK, BUILT. The form stands on the largest footprint-centred plan
   * the lot holds, squared to its longest side; every plan is checked to lie
   * inside the footprint before anything is drawn, and a form that does not
   * fit returns false and draws nothing (dry: check only). The whole height
   * is the form's: it takes no period crown on top. Looks only.
   */
  private signatureTower(ring0: P2[], H: number, fam0: string, t: number[], bbl: string, k: number, shop: boolean, cls: string,
    key: SignatureKey, ov?: VolumeOv, dry = false, stack?: StackTier[], capture?: (c: SigCapture) => void, clip?: number): boolean {
    const form = SIGNATURE_BY_KEY.get(key);
    if (!form || ring0.length < 3 || H < 20) return false;
    if (ringArea(ring0) < 0) ring0 = ring0.slice().reverse();
    // The AREA centroid for a non-convex site: a vertex average drifts toward
    // whichever side of an assembled site has the most corners.
    let cx = 0, cy = 0;
    {
      let a2 = 0;
      for (let i = 0; i < ring0.length; i++) {
        const [x0, y0] = ring0[i], [x1, y1] = ring0[(i + 1) % ring0.length];
        const c = x0 * y1 - x1 * y0;
        a2 += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
      }
      if (Math.abs(a2) > 1e-6) { cx /= 3 * a2; cy /= 3 * a2; } else { cx = 0; cy = 0; for (const [x, y] of ring0) { cx += x / ring0.length; cy += y / ring0.length; } }
    }
    if (!PolyGrid.inRing(ring0, cx, cy)) return false;
    // A NON-CONVEX SITE IS MEASURED ON ITS REAL EDGES (owner, Oct 2026: "choosing
    // a landmark tower doesn't work"). Reach used to be read off each edge's
    // infinite line, which is exact on a convex lot and wrong on an assembled
    // L or T: the line through an inside corner passes beside the centre, the
    // reach came out near nothing and every form was refused. Distances are to
    // the segments, and reach along an axis is a ray cast to the boundary.
    const segDist = (a: P2, b: P2) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
      const s = L2 > 0 ? Math.max(0, Math.min(1, ((cx - a[0]) * dx + (cy - a[1]) * dy) / L2)) : 0;
      return Math.hypot(cx - (a[0] + s * dx), cy - (a[1] + s * dy));
    };
    const ray = (ux: number, uy: number) => {
      let best = Infinity;
      for (let i = 0; i < ring0.length; i++) {
        const a = ring0[i], b = ring0[(i + 1) % ring0.length];
        const ex = b[0] - a[0], ey = b[1] - a[1];
        const den = ux * ey - uy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const qx = a[0] - cx, qy = a[1] - cy;
        const tt = (qx * ey - qy * ex) / den, s = (qx * uy - qy * ux) / den;
        if (tt > 1e-6 && s >= 0 && s <= 1) best = Math.min(best, tt);
      }
      return best;
    };
    const convex = (() => {
      let sgn = 0;
      for (let i = 0; i < ring0.length; i++) {
        const a = ring0[i], b = ring0[(i + 1) % ring0.length], c = ring0[(i + 2) % ring0.length];
        const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
        if (Math.abs(z) < 1e-6) continue;
        if (sgn === 0) sgn = Math.sign(z); else if (Math.sign(z) !== sgn) return false;
      }
      return true;
    })();
    // A convex lot keeps the centre it always had, so every tower already in town is drawn as before.
    if (convex) { cx = 0; cy = 0; for (const [x, y] of ring0) { cx += x / ring0.length; cy += y / ring0.length; } }
    let li = 0, ll = -1;
    for (let i = 0; i < ring0.length; i++) { const a = ring0[i], b = ring0[(i + 1) % ring0.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; li = i; } }
    let bear = Math.atan2(ring0[(li + 1) % ring0.length][1] - ring0[li][1], ring0[(li + 1) % ring0.length][0] - ring0[li][0]);
    let U = [Math.cos(bear), Math.sin(bear)], V = [-Math.sin(bear), Math.cos(bear)];
    // the footprint's reach from its centre along u and v, and the circle it holds
    let A = Infinity, B = Infinity, R = Infinity;
    for (let i = 0; i < ring0.length; i++) {
      const a = ring0[i], b = ring0[(i + 1) % ring0.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 0.5) continue;
      const n = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L];
      const d = (a[0] - cx) * n[0] + (a[1] - cy) * n[1];
      R = Math.min(R, d);
      const nu = Math.abs(n[0] * U[0] + n[1] * U[1]), nv = Math.abs(n[0] * V[0] + n[1] * V[1]);
      if (nu > 0.5) A = Math.min(A, d / nu);
      if (nv > 0.5) B = Math.min(B, d / nv);
    }
    if (!convex) {
      R = Infinity;
      for (let i = 0; i < ring0.length; i++) R = Math.min(R, segDist(ring0[i], ring0[(i + 1) % ring0.length]));
      A = Math.min(ray(U[0], U[1]), ray(-U[0], -U[1]));
      B = Math.min(ray(V[0], V[1]), ray(-V[0], -V[1]));
    }
    if (!isFinite(A)) A = R;
    if (!isFinite(B)) B = R;
    // u is the long way: a lot whose longest edge is a corner cut turns the frame
    if (A < B) { const s = A; A = B; B = s; bear += Math.PI / 2; U = [Math.cos(bear), Math.sin(bear)]; V = [-Math.sin(bear), Math.cos(bear)]; }
    if (!(R >= 4.5)) return false;
    if (form.long && A < form.long * B) return false;
    // an irregular lot does not hold its full reach at every corner: the
    // form is tried at its full size, then smaller, until it stands inside
    const A0 = A, B0 = B, R0 = R;
    for (const M of [0.95, 0.86, 0.77, 0.68]) {
      A = A0 * M; B = B0 * M; R = R0 * M;
      if (R < 3) return false;
      const W = (r: P2[]) => r.map(([u, v]) => [cx + U[0] * u + V[0] * v, cy + U[1] * u + V[1] * v] as P2);
      // the family: the building's own where the form wears it (or the player chose it), else the form's
      const fam = ov?.variant || form.fams.includes(fam0) ? fam0 : form.fams[Math.floor(hash01(k ^ 0x51c, this.seed) * form.fams.length)];
      if (!this.families[fam]) return false;
      const fh = this.families[fam].floorH;
      const zL = Math.max(6, Math.min(9, fh * 2));
      const h = (n: number) => hash01(k ^ n, this.seed);
      type Sec = { r: P2[]; z: number };
      type Op = { t: "vol"; r: P2[]; z0: number; z1: number; fam: string; crown: boolean; plant: boolean }
        | { t: "loft"; secs: Sec[]; fam: string; cap: boolean; log: boolean; col?: number[]; soffit?: boolean }
        | { t: "inst"; kind: string; u: number; v: number; z: number; s: number; r: number; sz?: number; col?: number[] };
      const ops: Op[] = [];
      const vol = (r: P2[], z0: number, z1: number, crown = false, plant = false, f = fam) => { if (z1 - z0 > 0.3) ops.push({ t: "vol", r, z0, z1, fam: f, crown, plant }); };
      const loft = (secs: Sec[], cap = true, f = fam, col?: number[]) => ops.push({ t: "loft", secs, fam: f, cap, log: true, col });
      const inst = (kind: string, u: number, v: number, z: number, s: number, r = 0, sz?: number, col?: number[]) => ops.push({ t: "inst", kind, u, v, z, s, r, sz, col });
      /** a mast of len metres (the mast prop is 28 m at scale 1) */
      const mast = (z: number, len: number, s = 0.7, u = 0, v = 0) => inst("mast", u, v, z, s, 0, len / (28 * s));
      /** a tapering spire of n sides, in steel (or copper) */
      const spire = (z0: number, z1: number, r0: number, n = 8, col = SIG_STEEL) =>
        ops.push({ t: "loft", secs: [{ r: ellipse(n, r0, r0, Math.PI / n), z: z0 }, { r: ellipse(n, 0.04, 0.04, Math.PI / n), z: z1 }], fam, cap: false, log: true, col });
      const sq = Math.min(A, B);
      const turnDir = h(0x7f2) < 0.5 ? -1 : 1;

      switch (key) {
        case "cathedral": {
          // a full-lot base, a slimmer shaft with pinnacles at every corner, a
          // lantern, and a steep copper pyramid: the 1913 cathedral of commerce
          const a = Math.min(A, B * 1.5), b = B, s = Math.min(a, b) * 0.62;
          const z1 = H * 0.58, z2 = H * 0.84, z3 = H * 0.89;
          vol(rect(a, b), 0, z1, true);
          vol(rect(s, s), z1, z2, true);
          for (const [u, v] of rect(a * 0.96, b * 0.96)) inst("pinnacle", u, v, z1, 1.5);
          for (const [u, v] of rect(s * 0.94, s * 0.94)) inst("pinnacle", u, v, z2, 1.3);
          const lan = chamfered(s * 0.8, s * 0.8, s * 0.3);
          vol(lan, z2, z3, true);
          loft([{ r: lan, z: z3 }, { r: turn(lan, 0, 0.02), z: H }], false, fam, SIG_COPPER);
          mast(H, 6, 0.3);
          break;
        }
        case "sunburst": {
          // setbacks, then a crown of narrowing rings each set with pinnacles,
          // then a needle of stainless steel: the deco crown of 1930
          const a = Math.min(A, B * 1.4), b = B, s = Math.min(a, b) * 0.62;
          vol(rect(a, b), 0, H * 0.5, true);
          vol(chamfered(a * 0.8, b * 0.8, 2), H * 0.5, H * 0.64, true);
          vol(chamfered(s, s, s * 0.25), H * 0.64, H * 0.76, true);
          const n = 5, dz = (H * 0.1) / n;
          let prev = chamfered(s, s, s * 0.25);
          for (let j = 0; j < n; j++) {
            const r = s * (0.86 - 0.13 * j), z = H * 0.76 + j * dz;
            const ring = chamfered(r, r, r * 0.4);
            vol(ring, z, z + dz, true);
            if (j % 2 === 0) for (const [u, v] of prev) inst("pinnacle", u * 0.94, v * 0.94, z, 0.55);
            prev = ring;
          }
          spire(H * 0.86, H, s * 0.26, 8);
          break;
        }
        case "halo": {
          // a drum of glass, a lantern on it, and a ring of blades standing
          // round the rim like a crown
          const z1 = H * 0.9, r = R;
          vol(ellipse(36, r, r), 0, z1);
          vol(ellipse(36, r * 0.62, r * 0.62), z1, H, true, false, "silverglass");
          const n = Math.max(12, Math.round((2 * Math.PI * r) / 2.4)), fhgt = H * 0.1 + 5;
          for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; inst("fin", Math.cos(a) * r * 0.985, Math.sin(a) * r * 0.985, z1, 1, a + Math.PI / 2, fhgt); }
          break;
        }
        case "prisms": {
          // a square cut corner to corner into four triangular shafts, each
          // stopping at its own height under a slope that rises to the centre
          const s = sq, c = rect(s, s);
          vol(rect(s, s), 0, zL);
          const fr = [1, 0.84, 0.68, 0.52];
          const off = Math.floor(h(0x9b1) * 4);
          for (let q = 0; q < 4; q++) {
            const hq = H * fr[(q + off) % 4], slope = Math.min(hq * 0.22, s * 0.9);
            const tri: P2[] = [[0, 0], c[q], c[(q + 1) % 4]];
            vol(tri, zL, hq - slope);
            loft([{ r: tri, z: hq - slope }, { r: [[0, 0], [0, 0], [0, 0]], z: hq }], false);
          }
          mast(H, Math.max(10, H * 0.08), 0.5, s * 0.08, s * 0.08);
          mast(H, Math.max(10, H * 0.08), 0.5, -s * 0.08, -s * 0.08);
          break;
        }
        case "crystal": {
          // a hexagon whose corners turn alternately as it rises, so every face
          // folds into two facets; it closes in a crystal leaning to one side
          const n = 6, m = 7, z1 = H * 0.84, base = ellipse(n, R, R);
          vol(base, 0, zL);
          const secs: Sec[] = [];
          for (let i = 0; i <= m; i++) {
            const tt = i / m;
            secs.push({ z: zL + (z1 - zL) * tt, r: base.map((_, j) => { const a = (j / n) * Math.PI * 2 + (j % 2 ? 0.2 : -0.2) * tt, rr = R * (1 - 0.28 * tt); return [Math.cos(a) * rr, Math.sin(a) * rr] as P2; }) });
          }
          const ax: P2 = [R * 0.22 * turnDir, 0];
          secs.push({ z: H, r: base.map(() => ax) });
          loft(secs, false);
          break;
        }
        case "gate": {
          // two slabs, and across their tops a bridge of sky lobbies: the
          // tower as a gateway
          const a = A, b = B * 0.92, sw = a * 0.34, zt = H * 0.8;
          vol(rect(sw, b, -(a - sw)), 0, zt);
          vol(rect(sw, b, a - sw), 0, zt);
          vol(rect(a / 2, b, -a / 2), zt, H, true, true);
          vol(rect(a / 2, b, a / 2), zt, H, true, true);
          ops.push({ t: "loft", secs: [{ r: rect(a - 2 * sw, b, 0), z: zt }, { r: rect(a - 2 * sw, b, 0), z: zt + 0.01 }], fam, cap: false, log: false, soffit: true });
          break;
        }
        case "petronas": {
          // two star-plan towers, each stepping in four times to a pinnacle
          // and a mast, and a two-storey skybridge between them
          const rT = Math.min(B, A / 2) * 0.98, c = A - rT;
          const tiers: [number, number, number][] = [[0, 0.6, 1], [0.6, 0.7, 0.9], [0.7, 0.78, 0.8], [0.78, 0.84, 0.7], [0.84, 0.88, 0.58]];
          for (const sgn of [-1, 1]) {
            for (const [a0, a1, f] of tiers) vol(turn(star8(rT * f), Math.PI / 8, 1, sgn * c, 0), H * a0, H * a1, true);
            ops.push({ t: "loft", secs: [{ r: turn(ellipse(12, rT * 0.4, rT * 0.4), 0, 1, sgn * c, 0), z: H * 0.88 }, { r: turn(ellipse(12, rT * 0.08, rT * 0.08), 0, 1, sgn * c, 0), z: H * 0.95 }], fam, cap: false, log: true, col: SIG_STEEL });
            mast(H * 0.95, H * 0.05, 0.6, sgn * c, 0);
          }
          const zb = H * 0.42, gap = 2 * c - 2 * rT * 0.82;
          if (gap > 2) {
            const br = rect(gap / 2 + 0.5, 2.6);
            ops.push({ t: "loft", secs: [{ r: br, z: zb }, { r: br, z: zb + fh * 2 }], fam, cap: true, log: false, soffit: true });
          }
          break;
        }
        case "bullet": {
          // round, swelling to its widest a third of the way up, then closing
          // in an unbroken curve to a point: the diagrid bullet of 2004
          const prof = (tt: number) => tt < 0.36 ? 0.8 + 0.2 * Math.sin((tt / 0.36) * Math.PI / 2) : Math.sqrt(Math.max(0, 1 - ((tt - 0.36) / 0.64) ** 2));
          const c = (r: number) => ellipse(32, r, r);
          vol(c(R * 0.8), 0, zL);
          const secs: Sec[] = [{ r: c(R * 0.8), z: zL }];
          for (const tt of [0.14, 0.22, 0.3, 0.38, 0.48, 0.58, 0.67, 0.75, 0.82, 0.88, 0.93, 0.97, 1]) if (tt * H > zL + 1) secs.push({ r: c(R * Math.max(0.03, prof(tt))), z: tt * H });
          loft(secs, false);
          break;
        }
        case "torso": {
          // blocks of six floors, each turned on the one below, a quarter-turn
          // top to bottom, with a dark recessed floor between them
          const a = R * 0.6;
          const plan: P2[] = [[-a, -a], [a, -a], [a * 1.3, 0], [a, a], [-a, a]];
          const n = Math.max(6, Math.min(10, Math.round(H / (6 * fh)))), segH = H / n;
          for (let i = 0; i < n; i++) {
            const ang = (turnDir * (Math.PI / 2) * i) / (n - 1);
            const z0 = i * segH, z1 = (i + 1) * segH - (i < n - 1 ? fh * 0.8 : 0);
            vol(turn(plan, ang), z0, z1, true, i === n - 1);
            if (i < n - 1) vol(turn(plan, ang, 0.78), z1, (i + 1) * segH, false, false, "blackglass");
          }
          break;
        }
        case "shard": {
          // eight glass facets, each leaning in at its own rate, so the top
          // splinters open; blades of glass stand on the broken top
          const a = Math.min(A, B * 1.3), b = B;
          const base: P2[] = [[-a, -b], [0, -b], [a, -b], [a, 0], [a, b], [0, b], [-a, b], [-a, 0]];
          const e = base.map((_, j) => 0.06 + 0.2 * h(0x5a0 + j));
          const zT = H * 0.95;
          vol(base, 0, zL);
          const secs: Sec[] = [];
          for (const tt of [0, 0.25, 0.5, 0.7, 0.85, 1]) {
            const z = zL + (zT - zL) * tt;
            secs.push({ z, r: base.map(([u, v], j) => { const f = 1 - (1 - e[j]) * Math.pow(tt, 0.9 + 0.25 * h(0x5b0 + j)); return [u * f, v * f] as P2; }) });
          }
          loft(secs, true);
          const top = secs[secs.length - 1].r;
          top.forEach(([u, v], j) => { if (j % 2 === 0 || h(0x5c0 + j) < 0.5) inst("fin", u * 0.9, v * 0.9, zT, 1.4, Math.atan2(v, u) + Math.PI / 2, (H - zT) / 1.4 + 4 + 10 * h(0x5d0 + j)); });
          break;
        }
        case "helix": {
          // a rounded triangle turned a third of a turn on its way up and
          // tapering as it goes; a glass lantern on top
          const P = roundTri(36, R), m = 14, total = turnDir * (1.6 + 0.5 * h(0x7f1));
          vol(P, 0, zL);
          const secs: Sec[] = [];
          for (let i = 0; i <= m; i++) { const tt = i / m; secs.push({ z: zL + (H - zL) * tt, r: turn(P, total * tt, 1 - 0.36 * tt) }); }
          loft(secs, true);
          vol(turn(P, total, 0.4), H, H + fh * 1.5, true, false, "silverglass");
          break;
        }
        case "walkie": {
          // the long faces lean OUT as it rises — more floor up where the rent
          // is — and the roof is a glass sky garden
          const a = A * 0.92, b0 = B * 0.6, b1 = B, m = 10;
          vol(rect(a, b0), 0, zL);
          const secs: Sec[] = [];
          for (let i = 0; i <= m; i++) { const tt = i / m; secs.push({ z: zL + (H - zL) * tt, r: rect(a, b0 + (b1 - b0) * Math.pow(tt, 1.6)) }); }
          loft(secs, true);
          vol(rect(a * 0.9, b1 * 0.82), H, H + fh * 2, true, false, "silverglass");
          break;
        }
        case "jenga": {
          // a plain shaft for a third of its height, then boxes of four floors
          // each pushed off the one below, cantilevered over the street
          const a = A * 0.82, b = B * 0.82, zS = H * 0.3, bh = fh * 4;
          vol(rect(a, b), 0, zS, true);
          let z = zS, i = 0;
          while (z < H - 0.5) {
            const z1 = H - z < bh * 1.5 ? H : z + bh;
            const sc = 0.9 + 0.1 * h(0x3e0 + i);
            vol(rect(a * sc, b * sc, (h(0x3a0 + i) - 0.5) * 0.3 * A, (h(0x3c0 + i) - 0.5) * 0.3 * B), z, z1, true, z1 >= H);
            z = z1; i++;
          }
          break;
        }
        case "pencil": {
          // as slender as the lot and the engineers allow, with an open plant
          // floor every dozen storeys for the wind to pass through
          const s = Math.min(sq, Math.max(H / 24, 9)), segH = 12 * fh;
          let z = 0;
          while (z < H - 0.5) {
            const z1 = H - z < segH * 1.4 ? H : z + segH;
            vol(rect(s, s), z, z1, true, z1 >= H);
            if (z1 >= H) break;
            vol(rect(s * 0.9, s * 0.9), z1, z1 + fh, false, false, "blackglass");
            z = z1 + fh;
          }
          break;
        }
        default: {
          // a later form (signature-more-*.ts), described in the same kit
          MORE_FORMS.get(key)?.build({
            A, B, R, sq, H, zL, fh, turnDir, fam, h, vol,
            loft: (secs, cap = true, f = fam, col) => loft(secs, cap, f, col),
            bridge: (r, z0, z1) => ops.push({ t: "loft", secs: [{ r, z: z0 }, { r, z: z1 }], fam, cap: true, log: false, soffit: true }),
            inst: (kind, u, v, z, s, r = 0, sz, col) => inst(kind, u, v, z, s, r, sz, col),
            mast,
            spire: (z0, z1, r0, n = 8, col = SIG_STEEL, u = 0, v = 0) =>
              ops.push({ t: "loft", secs: [{ r: turn(ellipse(n, r0, r0, Math.PI / n), 0, 1, u, v), z: z0 }, { r: turn(ellipse(n, 0.04, 0.04, Math.PI / n), 0, 1, u, v), z: z1 }], fam, cap: false, log: true, col }),
            STEEL: SIG_STEEL, COPPER: SIG_COPPER, GOLD: SIG_GOLD, BRONZE: SIG_BRONZE, WHITE: SIG_WHITE,
          });
        }
      }
      if (!ops.length) return false;
      // nothing may stand outside its own footprint
      const lot = ring0.map(([x, y]) => [cx + (x - cx) * 1.03, cy + (y - cy) * 1.03] as P2);
      const inside = (r: P2[]) => W(r).every(([x, y]) => PolyGrid.inRing(lot, x, y));
      const outside = (list: Op[]) => list.some((o) => o.t === "vol" ? !inside(o.r) : o.t === "loft" && o.log && !o.secs.every((s) => inside(s.r)));
      // A LANDMARK TAKES THE SHAPE OF ITS LOT (owner, 2026-12-08: "a lot of
      // the signature buildings look weird on a lot of parcels, they get
      // skinny and odd looking"; then "the base takes up a lot more than the
      // building"). Most forms are drawn on a square of the lot's narrow
      // reach or the circle it holds, so on a long or odd lot the tower was a
      // thin square in the middle of a podium. The plan is now warped out
      // from the centre toward the lot's own edge in every direction: along
      // each bearing the plan's widest reach goes to the lot's, so the ground
      // floor follows the deed's real outline and every tier above keeps its
      // proportion to the one below. A round
      // plan takes less of the warp so a drum still reads as a drum. Where
      // the warp will not stand inside the lot, the plan is stretched along
      // the lot's two axes instead.
      let mu = 0, mv = 0;
      const extent = () => {
        mu = 0; mv = 0;
        for (const o of ops) {
          const rs = o.t === "vol" ? [o.r] : o.t === "loft" && o.log ? o.secs.map((x) => x.r) : [];
          for (const r of rs) for (const [u, v] of r) { mu = Math.max(mu, Math.abs(u)); mv = Math.max(mv, Math.abs(v)); }
        }
      };
      extent();
      const local = ring0.map(([x, y]) => [(x - cx) * U[0] + (y - cy) * U[1], (x - cx) * V[0] + (y - cy) * V[1]] as P2);
      /** distance from the centre along (dx, dy) to ring r's edge: the nearest crossing, or the farthest */
      const hit = (r: P2[], dx: number, dy: number, far: boolean) => {
        let best = far ? -Infinity : Infinity;
        for (let i = 0; i < r.length; i++) {
          const a = r[i], b = r[(i + 1) % r.length];
          const ex = b[0] - a[0], ey = b[1] - a[1];
          const den = dx * ey - dy * ex;
          if (Math.abs(den) < 1e-9) continue;
          const tt = (a[0] * ey - a[1] * ex) / den, s = (a[0] * dy - a[1] * dx) / den;
          if (tt > 1e-6 && s >= -1e-9 && s <= 1 + 1e-9) best = far ? Math.max(best, tt) : Math.min(best, tt);
        }
        return best;
      };
      const grounds: P2[][] = [];
      for (const o of ops) {
        if (o.t === "vol" && o.z0 < 0.5) grounds.push(o.r);
        else if (o.t === "loft" && o.log && o.secs[0].z < 0.5) grounds.push(o.secs[0].r);
      }
      // the reach is read off the hull of the whole plan at every height, so
      // a cluster (twin towers, a ring of drums, a crescent) spreads out over
      // the lot as one group, and a plan that swells above its foot (a
      // bullet, a twist) swells only to the lot line
      const hull = (() => {
        const pts = ops.flatMap((o) => o.t === "vol" ? o.r : o.t === "loft" && o.log ? o.secs.flatMap((x) => x.r) : []).slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        if (pts.length < 3) return [] as P2[];
        const cr = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
        const lo: P2[] = [], up: P2[] = [];
        for (const q of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
        for (let i = pts.length - 1; i >= 0; i--) { const q = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
        return lo.slice(0, -1).concat(up.slice(0, -1));
      })();
      let warped = false;
      if (mu > 0.5 && mv > 0.5 && hull.length >= 3 && PolyGrid.inRing(hull, 0, 0)) {
        const nv = Math.max(...grounds.map((g) => g.length));
        const round = nv >= 14;
        // THE WARP IS LINEAR IN EACH SECTOR, so every wall stays straight and
        // nothing hung on a wall (a balcony, a planter, a pinnacle) ends up
        // inside it. The sectors are bounded by rays from the centre through
        // the lot's corners, the feet of its edges, the plan's own corners,
        // and fill-ins so none is wider than 45 degrees; along each ray the
        // plan's reach goes to the lot's, and between two rays the map is
        // the one linear map that does both. Every edge is cut where it
        // crosses a ray, so it can bend there with the lot.
        const TAU = Math.PI * 2;
        const angs: number[] = [];
        const ang = (u: number, v: number) => { const t = Math.atan2(v, u); return t < 0 ? t + TAU : t; };
        for (let i = 0; i < local.length; i++) {
          const a = local[i], b = local[(i + 1) % local.length];
          angs.push(ang(a[0], a[1]));
          const ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey;
          if (L2 > 1) { const t = -(a[0] * ex + a[1] * ey) / L2; if (t > 0.05 && t < 0.95) angs.push(ang(a[0] + t * ex, a[1] + t * ey)); }
        }
        for (let i = 0; i < hull.length; i++) {
          const p0 = hull[(i + hull.length - 1) % hull.length], p1 = hull[i], p2 = hull[(i + 1) % hull.length];
          const t1 = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]), t2 = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]);
          let dt = Math.abs(t2 - t1); if (dt > Math.PI) dt = TAU - dt;
          if (dt > 0.2) angs.push(ang(p1[0], p1[1]));
        }
        angs.sort((x, y) => x - y);
        const rays: number[] = [];
        for (const t of angs) if (!rays.length || t - rays[rays.length - 1] > 0.035) rays.push(t);
        if (rays.length && rays[0] + TAU - rays[rays.length - 1] < 0.035) rays.pop();
        if (!rays.length) rays.push(0);
        for (let i = 0; i < rays.length; i++) {
          const t0 = rays[i], t1 = i + 1 < rays.length ? rays[i + 1] : rays[0] + TAU;
          const n = Math.ceil((t1 - t0) / (Math.PI / 4));
          for (let j = 1; j < n; j++) rays.push((t0 + ((t1 - t0) * j) / n) % TAU);
        }
        rays.sort((x, y) => x - y);
        const dirs = rays.map((t) => [Math.cos(t), Math.sin(t)] as P2);
        const ratio = dirs.map(([dx, dy]) => {
          const fr = hit(hull, dx, dy, true), lr = hit(local, dx, dy, false);
          return fr > 0.5 && isFinite(lr) ? Math.max(0.6, Math.min(2.5, (0.97 * lr) / fr)) : 1;
        });
        const sector = (u: number, v: number) => {
          const t = ang(u, v);
          let i = rays.length - 1;
          for (let j = 0; j < rays.length; j++) if (rays[j] <= t) i = j;
          return i;
        };
        /** the cuts: where the rays cross an edge */
        const cuts = (a: P2, b: P2) => {
          const out: number[] = [];
          const ex = b[0] - a[0], ey = b[1] - a[1];
          if (Math.hypot(ex, ey) < 1.5) return out;
          for (const [wx, wy] of dirs) {
            const den = wx * ey - wy * ex;
            if (Math.abs(den) < 1e-9) continue;
            const tt = (a[0] * ey - a[1] * ex) / den, s = (a[0] * wy - a[1] * wx) / den;
            if (tt > 0 && s > 0.03 && s < 0.97) out.push(s);
          }
          return out.sort((x, y) => x - y);
        };
        const lerp = (a: P2, b: P2, s: number): P2 => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
        const dense = (r: P2[]) => {
          const out: P2[] = [];
          for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; out.push(a); for (const s of cuts(a, b)) out.push(lerp(a, b, s)); }
          return out;
        };
        /** a loft's sections cut at the same places, read off its foot, so every ring keeps one count */
        const denseSecs = (secs: Sec[]) => {
          const f = secs[0].r, per = f.map((a, i) => cuts(a, f[(i + 1) % f.length]));
          return secs.map((x) => {
            const out: P2[] = [];
            for (let i = 0; i < x.r.length; i++) { const a = x.r[i], b = x.r[(i + 1) % x.r.length]; out.push(a); for (const s of per[i] ?? []) out.push(lerp(a, b, s)); }
            return { r: out, z: x.z };
          });
        };
        /** p in its sector as a*d0 + b*d1, each ray scaled by its ratio (blended by al) */
        const map = (u: number, v: number, al: number): P2 => {
          if (Math.hypot(u, v) < 1e-6) return [u, v];
          const i = sector(u, v), j = (i + 1) % rays.length;
          const d0 = dirs[i], d1 = dirs[j];
          const det = d0[0] * d1[1] - d0[1] * d1[0];
          if (Math.abs(det) < 1e-9) { const g = 1 + (ratio[i] - 1) * al; return [u * g, v * g]; }
          const a = (u * d1[1] - v * d1[0]) / det, b = (d0[0] * v - d0[1] * u) / det;
          const g0 = 1 + (ratio[i] - 1) * al, g1 = 1 + (ratio[j] - 1) * al;
          return [a * g0 * d0[0] + b * g1 * d1[0], a * g0 * d0[1] + b * g1 * d1[1]];
        };
        const base: Op[] = ops.map((o) => o.t === "vol" ? { ...o, r: dense(o.r) } : o.t === "loft" ? { ...o, secs: denseSecs(o.secs) } : o);
        for (const al of round ? [0.85, 0.7, 0.55, 0.4, 0.25] : [1, 0.85, 0.7, 0.55, 0.4, 0.25]) {
          const wp = (r: P2[]) => r.map(([u, v]) => map(u, v, al));
          const wide: Op[] = base.map((o) => {
            if (o.t === "vol") return { ...o, r: wp(o.r) };
            if (o.t === "loft") return { ...o, secs: o.secs.map((x) => ({ r: wp(x.r), z: x.z })) };
            const [u, v] = map(o.u, o.v, al);
            return { ...o, u, v };
          });
          if (!outside(wide)) { ops.length = 0; ops.push(...wide); warped = true; break; }
        }
      }
      if (!warped && mu > 0.5 && mv > 0.5) {
        const su0 = Math.max(1, Math.min(2, (A * 0.97) / mu)), sv0 = Math.max(1, Math.min(2, (B * 0.97) / mv));
        // the most stretch that stands inside: a square form's corners leave a
        // cut-cornered lot before its sides reach the lot's reach
        for (const f of [1, 0.75, 0.5, 0.25]) {
          const su = 1 + (su0 - 1) * f, sv = 1 + (sv0 - 1) * f;
          if (su < 1.02 && sv < 1.02) break;
          const st = (r: P2[]) => r.map(([u, v]) => [u * su, v * sv] as P2);
          const wide: Op[] = ops.map((o) => o.t === "vol" ? { ...o, r: st(o.r) }
            : o.t === "loft" ? { ...o, secs: o.secs.map((x) => ({ r: st(x.r), z: x.z })) }
            : { ...o, u: o.u * su, v: o.v * sv });
          if (!outside(wide)) { ops.length = 0; ops.push(...wide); break; }
        }
      }
      extent();
      // NO PENCILS: a landmark more than nine times as tall as it is wide is
      // the super-slender class (CTBUH: 1:10 and over), an engineering
      // exception and not a shape a lot this size takes. Refused, so the
      // desk greys it and the city picks another form.
      if (H / (2 * Math.min(mu, mv)) > 9) return false;
      // THE PLAYER'S OWN STEPS ON A LANDMARK (BuildingDesign.stack; owner,
      // 2026-12-08: "make sure this works with the applicable signature
      // buildings"). Every volume is cut where a step falls and each piece
      // moved in by the setback of its band; a taper gets two sections at
      // each step line, so the step is a ledge in its skin; a pinnacle or a
      // mast comes in with its floor. A step that would leave a usable floor
      // smaller than a core (STACK_MIN_SF) is refused, and so is the form
      // with it: the desk greys the landmark for these steps.
      if (stack && stack.length > 1) {
        const bands = stackBands(H, stack);
        const bandAt = (z: number) => bands.find((b) => z < b.z1 - 1e-6) ?? bands[bands.length - 1];
        const sfm = (r: P2[]) => Math.abs(ringArea(r)) / 0.092903;
        // a plate keeps its point count; a small or decorative ring shrinks toward its centre instead
        const shrink = (r: P2[], d: number) => {
          let qx = 0, qy = 0;
          for (const [x, y] of r) { qx += x / r.length; qy += y / r.length; }
          return r.map(([x, y]) => { const l = Math.hypot(x - qx, y - qy); const kk = l > 1e-6 ? Math.max(0.1, 1 - d / l) : 1; return [qx + (x - qx) * kk, qy + (y - qy) * kk] as P2; });
        };
        const pull = (r: P2[], d: number, plate: boolean): P2[] | null => {
          if (d <= 0.01) return r;
          if (!plate) return shrink(r, d);
          const q = miterIn(r, d);
          const big = sfm(r) >= STACK_MIN_SF;
          if (q && (!big || sfm(q) >= STACK_MIN_SF)) return q;
          return big ? null : shrink(r, d);
        };
        const lerpR = (a: P2[], b: P2[], f: number) => a.map((p, i) => [p[0] + (b[i][0] - p[0]) * f, p[1] + (b[i][1] - p[1]) * f] as P2);
        const out: Op[] = [];
        let ok = true;
        for (const o of ops) {
          if (!ok) break;
          if (o.t === "vol") {
            for (const b of bands) {
              const z0 = Math.max(o.z0, b.z0), z1 = Math.min(o.z1, b.z1);
              if (z1 - z0 < 0.05) continue;
              const r = pull(o.r, b.d, true);
              if (!r) { ok = false; break; }
              const last = z1 >= o.z1 - 1e-6;
              out.push({ ...o, r, z0: o.z0 >= z0 - 1e-6 ? o.z0 : z0, z1, crown: o.crown && last, plant: o.plant && last });
            }
          } else if (o.t === "loft") {
            const plate = o.log && !o.col;
            const secs: Sec[] = [];
            const n = o.secs.length;
            for (let i = 0; i < n; i++) {
              const A = o.secs[i];
              const bA = bandAt(i === n - 1 ? A.z - 1e-3 : A.z + 1e-3);
              const rA = pull(A.r, bA.d, plate);
              if (!rA) { ok = false; break; }
              secs.push({ r: rA, z: A.z });
              if (i === n - 1) break;
              const B = o.secs[i + 1];
              for (const b of bands) {
                if (b.z1 <= A.z + 1e-3 || b.z1 >= B.z - 1e-3) continue;
                // the step line inside this span: the lower band's ring, then the upper's
                const mid = lerpR(A.r, B.r, (b.z1 - A.z) / (B.z - A.z));
                const up = bandAt(b.z1 + 1e-3);
                const lo = pull(mid, b.d, plate), hi = pull(mid, up.d, plate);
                if (!lo || !hi) { ok = false; break; }
                secs.push({ r: lo, z: b.z1 }, { r: hi, z: b.z1 });
              }
              if (!ok) break;
            }
            if (ok) out.push({ ...o, secs });
          } else {
            const d = bandAt(o.z).d, l = Math.hypot(o.u, o.v), kk = l > 1e-6 ? Math.max(0.1, 1 - d / l) : 1;
            out.push({ ...o, u: o.u * kk, v: o.v * kk });
          }
        }
        if (!ok) return false;
        ops.length = 0; ops.push(...out);
      }
      if (outside(ops)) continue;
      if (dry) return true;
      // A LANDMARK STANDS ON ITS LOT, NOT IN THE MIDDLE OF IT (owner,
      // 2026-12-04: "almost all signature towers take up a tiny portion of the
      // land"). A round, star or Y plan is cut to the circle the lot holds, so
      // on a long lot it covered a third of the ground and the rest was bare
      // paving. The deed's floor area is the engine's, and its ground floor
      // covers what the engine says it covers (the footprint handed in here):
      // the real towers of these shapes stand on a base built out to the
      // street wall. Where the form's own foot leaves more than a fifth of the
      // footprint open, the footprint is built as a base of a few storeys and
      // the form rises out of it.
      {
        let foot = 0;
        for (const o of ops) {
          if (o.t === "vol" && o.z0 < 0.5) foot += Math.abs(ringArea(o.r));
          else if (o.t === "loft" && o.log && o.secs[0].z < 0.5) foot += Math.abs(ringArea(o.secs[0].r));
        }
        if (foot < 0.8 * Math.abs(ringArea(ring0))) {
          const zPod = Math.min(H * 0.15, Math.max(zL, fh * 3));
          ops.unshift({ t: "vol", r: local, z0: 0, z1: zPod, fam, crown: true, plant: false });
          if (!capture && clip === undefined) this.feat("sig-base", bbl);
        }
      }
      if (capture) {
        // the desk's measure (stackOn): the plan at any height, in the lot's own frame
        const ringsAt = (z: number): P2[][] => {
          const rs: P2[][] = [];
          for (const o of ops) {
            if (o.t === "vol") { if ((o.z0 < 0.5 ? 0 : o.z0) <= z && z < o.z1) rs.push(o.r); }
            else if (o.t === "loft" && o.log && !o.col) {
              for (let i = 0; i + 1 < o.secs.length; i++) {
                const A = o.secs[i], B = o.secs[i + 1];
                if (A.z <= z && z < B.z && B.z - A.z > 1e-6) { const f = (z - A.z) / (B.z - A.z); rs.push(A.r.map((p, j) => [p[0] + (B.r[j][0] - p[0]) * f, p[1] + (B.r[j][1] - p[1]) * f] as P2)); break; }
              }
            }
          }
          return rs;
        };
        capture({ local: ring0.map(([x, y]) => [(x - cx) * U[0] + (y - cy) * U[1], (x - cx) * V[0] + (y - cy) * V[1]] as P2), ringsAt, world: W });
        return true;
      }
      // PROTOTYPE (Godot shell): hand the finished form's parts over instead of drawing them
      if (this.opsSink && clip === undefined) { this.opsSink(ops, W, bear, fam); return true; }
      // CLIPPED: the form going up (buildSite). Only its skin to height
      // `clip` is drawn: each volume and each lofted shaft cut there, open on
      // top, and a crown, a spire, a pinnacle or a mast only once the skin
      // has passed it. Nothing is claimed or recorded for the deed.
      let top = clip === undefined ? H : 0;
      const C = clip ?? Infinity;
      for (const o of ops) {
        if (o.t === "vol") {
          const z0 = o.z0 < 0.5 ? 0 : o.z0;
          if (z0 >= C - 0.05) continue;
          const z1 = Math.min(o.z1, C), whole = z1 >= o.z1 - 0.01;
          this.addVolume(W(o.r), z0, z1, o.fam, o.fam === fam ? t : [1, 1, 1], bbl, o.crown && whole, o.plant && clip === undefined, k, z0 < 0.5 && shop, false, z0 < 0.5 || o.plant ? cls : "", 0, o.fam === fam ? ov : undefined);
          top = Math.max(top, z1);
        } else if (o.t === "loft") {
          let secs = o.secs, cap = o.cap;
          if (secs[secs.length - 1].z > C + 0.01) {
            // a spire, a metal crown or a piece of trim waits for the skin to pass its top
            if (o.col || !o.log || secs[0].z >= C - 0.05) continue;
            const i = secs.findIndex((x, j) => j + 1 < secs.length && x.z < C && secs[j + 1].z >= C);
            if (i < 0) continue;
            const A = secs[i], B = secs[i + 1], f = (C - A.z) / Math.max(1e-6, B.z - A.z);
            secs = [...secs.slice(0, i + 1), { r: A.r.map((p, j) => [p[0] + (B.r[j][0] - p[0]) * f, p[1] + (B.r[j][1] - p[1]) * f] as P2), z: C }];
            cap = false;
          }
          this.loft(secs.map((x) => ({ r: W(x.r), z: x.z })), o.fam, o.fam === fam ? t : [1, 1, 1], bbl, k, o.fam === fam ? ov : undefined, cap, o.log, o.col, o.soffit);
          top = Math.max(top, secs[secs.length - 1].z);
        } else if (o.z > C + 0.01) {
          continue;
        } else {
          const [x, y] = W([[o.u, o.v]])[0];
          this.putInst(o.kind, x, y, o.z, o.s, o.r + bear, bbl, o.col, o.sz);
          if (o.kind === "mast") top = Math.max(top, o.z + 28 * o.s * (o.sz ?? 1));
        }
      }
      const d = this.deedOf(bbl);
      d.height = Math.max(d.height, top);
      if (bbl && !this.sandbox && clip === undefined) {
        this.lookSig.set(bbl, `${ov?.variant ?? this.variantOf(fam, k)}|sig:${key}`);
        this.feat("sig:" + key, bbl);
      }
      return true;
    }
    return false;
  }

  /**
   * WALLS BETWEEN RINGS. Faces that lean — a taper, a twist, a swell, a
   * point — as one skin from section to section (every ring the same number
   * of points, counter-clockwise), in a family's elevation with whole bays
   * per side measured at the foot, so the windows narrow as the faces lean
   * in. With col, the skin is plain metal (the trim material) instead.
   * cap: a roof on the last ring; soffit: a ceiling under the first.
   */
  private loft(secs: { r: P2[]; z: number }[], fk0: string, tint: number[], bbl: string, k: number, ov: VolumeOv | undefined,
    cap: boolean, log: boolean, col?: number[], soffit = false) {
    if (secs.length < 2) return;
    const n = secs[0].r.length;
    if (log && bbl && !this.sandbox) {
      let l = this.volLog.get(bbl); if (!l) this.volLog.set(bbl, (l = []));
      for (let s = 0; s + 1 < secs.length; s++) l.push({ r: secs[s].r, z0: secs[s].z, z1: secs[s + 1].z });
    }
    const fk = col ? "" : ov?.variant ?? this.variantOf(fk0, k);
    const f = col ? null : this.families[fk];
    const name = f ? "w:" + fk : "trim";
    const Wb = this.buf(name); const w0 = Wb.count;
    const us = [0];
    for (let i = 0; i < n; i++) {
      const a = secs[0].r[i], b = secs[0].r[(i + 1) % n];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      us.push(us[i] + (f ? (L < 0.05 ? 0 : Math.max(1, Math.round(L / f.bayW))) : L / 4));
    }
    const fh = f ? f.floorH : 4;
    Wb.painted(f && !ov?.paint ? liveryFor(fk0, k) : null, () => {
      for (let s = 0; s + 1 < secs.length; s++) {
        const A = secs[s], Bs = secs[s + 1], dz = Bs.z - A.z;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const p0 = A.r[i], p1 = A.r[j], q0 = Bs.r[i], q1 = Bs.r[j];
          let e1 = [p1[0] - p0[0], p1[1] - p0[1], 0];
          if (Math.hypot(e1[0], e1[1]) < 1e-4) e1 = [q1[0] - q0[0], q1[1] - q0[1], 0];
          const e2 = [(q0[0] + q1[0] - p0[0] - p1[0]) / 2, (q0[1] + q1[1] - p0[1] - p1[1]) / 2, dz];
          let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
          const nl = Math.hypot(nx, ny, nz);
          if (nl < 1e-6) continue;
          nx /= nl; ny /= nl; nz /= nl;
          Wb.quad([p0[0], p0[1], A.z], [p1[0], p1[1], A.z], [q1[0], q1[1], Bs.z], [q0[0], q0[1], Bs.z], [nx, ny, nz],
            [[us[i], A.z / fh], [us[i + 1], A.z / fh], [us[i + 1], Bs.z / fh], [us[i], Bs.z / fh]], col ?? tint);
        }
      }
    });
    this.note(bbl, name, w0);
    const flat = (r: P2[], z: number, down: boolean) => {
      if (Math.abs(ringArea(r)) < 0.5) return;
      let tris: number[][] = [];
      try { tris = THREE.ShapeUtils.triangulateShape(r.map(([x, y]) => new THREE.Vector2(x, y)), []); } catch { return; }
      const R = this.buf(down ? "trim" : "roof"); const r0 = R.count;
      const c = down ? [0.7, 0.7, 0.72] : col ?? roofTone(fk0, "", false, k);
      for (const t of tris) {
        const a = [r[t[0]][0], r[t[0]][1], z], b = [r[t[1]][0], r[t[1]][1], z], cc = [r[t[2]][0], r[t[2]][1], z];
        if (down) R.tri(a, cc, b, [0, 0, -1], c); else R.tri(a, b, cc, [0, 0, 1], c);
      }
      this.note(bbl, down ? "trim" : "roof", r0);
    };
    if (cap) flat(secs[secs.length - 1].r, secs[secs.length - 1].z, false);
    if (soffit) flat(secs[0].r, secs[0].z, true);
  }

  /**
   * A BUILDING SITE, BY STAGE (site.ts). The job is the building that was
   * designed, going up: its own footprint, its own tiers, its own skin.
   *
   *  - THE DIG: a real hole, walled with piles and lagging, a ramp down one
   *    side, an excavator loading a tipper; then the pour, with the pump's
   *    boom out over a concrete mat and a mixer waiting behind it.
   *  - THE FRAME, by how the building is framed (structureOf): a concrete
   *    tower's slabs with the core climbing ahead, formwork and rebar on the
   *    top deck and a screen round the top floors; a steel frame's primed
   *    columns, edge beams and decks, its top floor still open beams; a low
   *    timber building's subfloors and stud walls, house wrap on the floor
   *    below them.
   *  - THE SKIN: the building's own facade, following the frame up, on each
   *    tier of its form.
   *  - THE SITE: a fence round the lot in the site's paint, a shed over the
   *    sidewalk, a hoist on the face, the site office, toilets, a skip and
   *    stock in the yard, crews on the deck. A tower crane (two on a big
   *    plate) climbing a couple of floors clear of the top, or a truck crane
   *    on a low job. A tree and a flag the month it tops out.
   *  - WORK STOPPED: no crane and no hoist, the steel rusting, the screen
   *    gone in places, a blue tarp on the deck, a grey fence.
   *
   * Returns the height that stands, for picking.
   */
  private buildSite(ring: P2[], lot: P2[], it: PlayerItem, k: number, cx: number, cy: number,
    look: { fam: string; tint: number[]; ov?: VolumeOv; shop: boolean; tiers: { ring: P2[]; base: number; top: number }[] | null;
      /** a landmark: its plan at any height, and its skin drawn to a height */
      sig?: { plansAt: (z: number) => P2[][]; skin: (zc: number) => void } },
    craneAt: CraneAt[]): number {
    const n = Math.max(1, Math.round(it.floors));
    const full = it.prog !== undefined ? Math.max(3, it.heightM) : n * 3.55;
    const FL = full / n;
    const t = it.prog ?? Math.min(1, it.heightM / full);
    const st = siteStage(t, n, it.stopped);
    const kind = structureOf(it.cls, n);
    const bbl = it.bbl, stopped = !!it.stopped;
    const rnd = (s: number) => hash01(k, 900 + s);
    const ccw = (r: P2[]) => (ringArea(r) < 0 ? r.slice().reverse() : r);
    ring = ccw(ring); lot = ccw(lot);
    const T = this.buf("trim");
    // ---- the site's own paint ----
    const fenceCol = stopped ? [0.5, 0.5, 0.48] : FENCE_COLOURS[Math.floor(rnd(1) * FENCE_COLOURS.length)];
    const craneCol = CRANE_COLOURS[Math.floor(rnd(2) * CRANE_COLOURS.length)];
    const SCREENS = [[0.93, 0.74, 0.16], [0.16, 0.34, 0.6], [0.92, 0.92, 0.9], [0.85, 0.36, 0.12]];
    const screenCol = SCREENS[Math.floor(rnd(3) * SCREENS.length)];
    const CONC = [0.74, 0.74, 0.72], FORM = [0.78, 0.58, 0.36], TIMBER = [0.86, 0.72, 0.5], WRAP = [0.94, 0.95, 0.96];
    const STEEL = stopped ? [0.48, 0.27, 0.17] : rnd(4) < 0.5 ? [0.62, 0.22, 0.16] : [0.45, 0.48, 0.5];
    const RUST = [0.55, 0.3, 0.18], DECK = [0.6, 0.62, 0.63], EARTH = [0.5, 0.38, 0.27];
    const HIVIS = [[1, 0.55, 0.1], [0.85, 0.95, 0.2], [1, 0.55, 0.1]];
    // ---- drawing helpers, all into one buffer ----
    const t0 = T.count;
    const flat = (r: P2[], z: number, col: number[], up = true) => {
      let tris: number[][] = [];
      try { tris = THREE.ShapeUtils.triangulateShape(r.map(([x, y]) => new THREE.Vector2(x, y)), []); } catch { return; }
      for (const tr of tris) {
        const a = [r[tr[0]][0], r[tr[0]][1], z], b = [r[tr[1]][0], r[tr[1]][1], z], c = [r[tr[2]][0], r[tr[2]][1], z];
        if (up) T.tri(a, b, c, [0, 0, 1], col); else T.tri(a, c, b, [0, 0, -1], col);
      }
    };
    // a band of wall round a ring, `out` metres outside it; facing out, in, or both
    const band = (r: P2[], z0: number, z1: number, col: number[], out = 0, faces: "out" | "in" | "both" = "out", skip?: (i: number) => boolean) => {
      if (z1 - z0 < 0.02) return;
      for (let i = 0; i < r.length; i++) {
        if (skip?.(i)) continue;
        const a = r[i], b = r[(i + 1) % r.length];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.05) continue;
        const nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L;
        const A = [a[0] + nx * out, a[1] + ny * out], B = [b[0] + nx * out, b[1] + ny * out];
        const uv = [[0, z0 / 4], [L / 4, z0 / 4], [L / 4, z1 / 4], [0, z1 / 4]];
        if (faces !== "in") T.quad([A[0], A[1], z0], [B[0], B[1], z0], [B[0], B[1], z1], [A[0], A[1], z1], [nx, ny, 0], uv, col);
        if (faces !== "out") T.quad([A[0], A[1], z1], [B[0], B[1], z1], [B[0], B[1], z0], [A[0], A[1], z0], [-nx, -ny, 0], uv, col);
      }
    };
    // a slab with a visible edge
    const slab = (r: P2[], z: number, col: number[], th = 0.3) => { flat(r, z, col); band(r, z - th, z, [col[0] * 0.92, col[1] * 0.92, col[2] * 0.92]); };
    // a beam from p to q, its top at z
    const beam = (p: P2, q: P2, z: number, w: number, d: number, col: number[]) => {
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L < 0.3) return;
      const ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L, ox = -uy * w / 2, oy = ux * w / 2;
      const P = (s: P2, o: number, zz: number) => [s[0] + ox * o, s[1] + oy * o, zz];
      T.quad(P(p, -1, z), P(q, -1, z), P(q, 1, z), P(p, 1, z), [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], col);
      T.face([P(p, 1, z - d), P(q, 1, z - d), P(q, 1, z), P(p, 1, z)], [-uy, ux, 0], col);
      T.face([P(p, -1, z - d), P(q, -1, z - d), P(q, -1, z), P(p, -1, z)], [uy, -ux, 0], col);
    };
    const randIn = (r: P2[], s: number): P2 | null => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of r) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      for (let i = 0; i < 12; i++) {
        const x = x0 + (x1 - x0) * rnd(s * 31 + i), y = y0 + (y1 - y0) * rnd(s * 37 + i + 500);
        if (inRing(x, y, r) && distToRing(x, y, r) > 1.5) return [x, y];
      }
      return null;
    };
    const worker = (x: number, y: number, z: number, s: number) => this.putInst("person", x, y, z, 1, rnd(s) * 6.28, bbl, HIVIS[s % HIVIS.length]);

    // ---- which sides face the street (the frontage) ----
    const front = lot.map((a, i) => {
      const b = lot[(i + 1) % lot.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 4) return false;
      const nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L;
      const g = this.groundAt((a[0] + b[0]) / 2 + nx * 4, (a[1] + b[1]) / 2 + ny * 4);
      return g === "walk" || g === "road";
    });
    if (!front.some(Boolean)) {
      // no street found beside the lot: call its longest side the front
      let li = 0, lm = 0;
      lot.forEach((a, i) => { const b = lot[(i + 1) % lot.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > lm) { lm = L; li = i; } });
      front[li] = true;
    }
    const lotEdge = (i: number) => {
      const a = lot[i], b = lot[(i + 1) % lot.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return { a, b, L, ux: (b[0] - a[0]) / L, uy: (b[1] - a[1]) / L, nx: (b[1] - a[1]) / L, ny: -(b[0] - a[0]) / L };
    };
    // the footprint's side nearest the longest frontage: the hoist and the ramp go there
    let fi = front.findIndex(Boolean), fl = 0;
    front.forEach((f, i) => { if (f) { const L = lotEdge(i).L; if (L > fl) { fl = L; fi = i; } } });
    const fe = lotEdge(fi);
    const fmx = (fe.a[0] + fe.b[0]) / 2, fmy = (fe.a[1] + fe.b[1]) / 2;
    let ri = 0, rd = Infinity;
    ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]; const d = Math.hypot((a[0] + b[0]) / 2 - fmx, (a[1] + b[1]) / 2 - fmy); if (d < rd) { rd = d; ri = i; } });

    // ---- the fence round the lot, and the shed over the sidewalk ----
    if (st.fence) {
      for (let i = 0; i < lot.length; i++) {
        const e = lotEdge(i);
        if (e.L < 2) continue;
        for (let s = 1.22; s < e.L; s += 2.44) {
          // a stopped job's fence leans and has gaps in it
          if (stopped && rnd(1000 + i * 97 + s) < 0.12) continue;
          const lean = stopped ? (rnd(2000 + i * 97 + s) - 0.5) * 0.25 : 0;
          this.putInst("hoard", e.a[0] + e.ux * s + e.nx * 0.4, e.a[1] + e.uy * s + e.ny * 0.4, 0.02, 1, Math.atan2(e.uy, e.ux) + lean, bbl, fenceCol);
        }
        if (st.shed && front[i] && n >= 4) {
          const shedCol = rnd(5) < 0.6 ? [0.2, 0.33, 0.24] : [0.22, 0.3, 0.45];
          for (let s = 1.5; s + 1.4 < e.L; s += 3.0) this.putInst("shed", e.a[0] + e.ux * s + e.nx * 0.5, e.a[1] + e.uy * s + e.ny * 0.5, 0, 1, Math.atan2(e.uy, e.ux), bbl, shedCol);
        }
      }
    }
    // ---- the yard: site office, toilets, skip, stock ----
    const yard = yardSpots(lot, ring);
    if (t < 0.95) {
      const kinds: [string, number[]][] = [["trailer", rnd(6) < 0.5 ? [0.93, 0.93, 0.9] : [0.25, 0.38, 0.6]], ["toilet", rnd(7) < 0.5 ? [0.2, 0.42, 0.75] : [0.25, 0.55, 0.3]], ["skip", rnd(8) < 0.5 ? [0.85, 0.42, 0.12] : [0.25, 0.4, 0.3]], ["pallets", [0.72, 0.68, 0.6]]];
      yard.slice(0, kinds.length).forEach((p, i) => {
        if (stopped && i > 1) return;
        const [kd, col] = kinds[i];
        this.putInst(kd, p.x, p.y, 0.02, 1, p.r, bbl, col);
        if (i === 0 && !stopped) worker(p.x + Math.cos(p.r) * 5.5, p.y + Math.sin(p.r) * 5.5, 0.02, 1);
      });
      if (stopped) for (let i = 0; i < 6; i++) { const p = randIn(lot, 60 + i); if (p && !inRing(p[0], p[1], ring)) this.putInst("bush", p[0], p[1], 0, 0.7 + rnd(70 + i) * 0.6, rnd(80 + i) * 6.28, bbl, [0.34, 0.45, 0.22], 0.6); }
    }

    // ---- THE DIG ----
    if (st.dig) {
      const depth = st.pour ? 6 : Math.max(1.5, 6 * Math.min(1, t / (DIG_END * 0.85)));
      const z = -depth;
      // the ground round the hole hides what lies under it: a skirt that writes
      // depth and no colour, so the pit reads as a hole and not as an x-ray
      const M = this.buf("mask"), m0 = M.count;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length], c = ring[(i + 2) % ring.length];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
        const nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L, W = 40;
        M.quad([a[0], a[1], -0.03], [b[0], b[1], -0.03], [b[0] + nx * W, b[1] + ny * W, -0.03], [a[0] + nx * W, a[1] + ny * W, -0.03], [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1]);
        const L2 = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1, mx = (c[1] - b[1]) / L2, my = -(c[0] - b[0]) / L2;
        M.face([[b[0], b[1], -0.03], [b[0] + nx * W, b[1] + ny * W, -0.03], [b[0] + mx * W, b[1] + my * W, -0.03]], [0, 0, 1], [1, 1, 1]);
      }
      this.note(bbl, "mask", m0);
      // the walls of the hole (soldier piles and lagging), its floor, a guard rail
      band(ring, z, 0.05, [0.42, 0.36, 0.3], 0, "in");
      band(ring, 0.05, 1.1, [0.92, 0.82, 0.2], 0.4, "both", (i) => rnd(3000 + i) < 0.15);
      if (st.pour) {
        // the mat, poured from the far end toward the ramp; rebar where it is not yet poured
        flat(ring, z + 0.02, [0.55, 0.38, 0.26]);
        const share = Math.min(1, (t - DIG_END) / (POUR_END - DIG_END));
        const shrink = (f: number) => ring.map(([x, y]) => [cx + (x - cx) * f, cy + (y - cy) * f] as P2);
        flat(shrink(Math.sqrt(Math.max(0.05, share))), z + 0.35, [0.72, 0.72, 0.7]);
        const pe = lotEdge(fi), px = fmx + pe.nx * 4.5, py = fmy + pe.ny * 4.5;
        // the pump at the curb, its boom out over the work, a mixer behind it
        if (!stopped) {
          this.putInst("pumptruck", px, py, 0.02, 1, Math.atan2(-pe.ny, -pe.nx), bbl, [0.92, 0.92, 0.9]);
          this.putInst("mixer", px + pe.ux * 12, py + pe.uy * 12, 0.02, 1, Math.atan2(pe.uy, pe.ux), bbl, [0.95, 0.95, 0.93]);
          for (let i = 0; i < 4; i++) { const p = randIn(ring, 40 + i); if (p) worker(p[0], p[1], z + 0.35, i); }
        }
      } else {
        flat(ring, z + 0.02, EARTH);
        // the ramp down, along the side nearest the street
        const a = ring[ri], b = ring[(ri + 1) % ring.length];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L > 14) {
          const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, ix = -uy, iy = ux;   // inward for counter-clockwise
          const len = Math.min(L * 0.7, depth * 6), s0 = L * 0.12;
          const P = (s: number, o: number, zz: number) => [a[0] + ux * s + ix * o, a[1] + uy * s + iy * o, zz];
          T.face([P(s0, 0.2, 0.02), P(s0, 5.2, 0.02), P(s0 + len, 5.2, z + 0.03), P(s0 + len, 0.2, z + 0.03)], [0, 0, 1], [0.58, 0.45, 0.32]);
          T.face([P(s0, 5.2, 0.02), P(s0 + len, 5.2, z + 0.03), P(s0, 5.2, z + 0.03)], [ix, iy, 0], [0.46, 0.36, 0.27]);
          if (!stopped) this.putInst("dumptruck", ...P(s0 + len + 6, 3.0, z + 0.03) as [number, number, number], 1, Math.atan2(uy, ux), bbl, [0.92, 0.72, 0.16]);
        }
        // the excavator, and a spoil heap
        if (!stopped) {
          this.putInst("digger", cx, cy, z + 0.03, 1, rnd(9) * 6.28, bbl);
          for (let i = 0; i < 2; i++) { const p = randIn(ring, 50 + i); if (p) worker(p[0], p[1], z + 0.03, i); }
        }
      }
      this.note(bbl, "trim", t0);
      this.siteCrane(ring, cx, cy, -depth, 30, n, craneCol, st.crane, k, bbl, craneAt, yard);
      return 1;
    }

    // ---- THE FRAME AND THE SKIN, tier by tier ----
    const zFrame = st.frame * FL, zClad = st.clad >= n ? full : st.clad * FL;
    // A landmark's plan changes with height (it tapers, twists, steps, splits
    // into twins): its frame is laid storey by storey on the plan at that
    // storey, and its skin is the form itself, cut at the skin's height.
    let segs: { ring: P2[]; base: number; top: number }[];
    if (look.sig) {
      segs = [];
      for (let f = 1; f <= n; f++) {
        if (f * FL <= zClad + 0.01 || f > st.frame) continue;
        for (const r of look.sig.plansAt((f - 0.5) * FL)) if (r.length >= 3 && Math.abs(ringArea(r)) > 4) segs.push({ ring: ccw(r), base: (f - 1) * FL, top: f * FL });
      }
      if (zClad > 0.5) look.sig.skin(zClad);
    } else segs = (look.tiers?.length ? look.tiers : [{ ring, base: 0, top: full }]).map((s) => ({ ring: ccw(s.ring), base: s.base, top: s.top }));
    let top = look.sig ? Math.min(zFrame, full) : 0;
    /** the plans at the top deck: the screen, the crews, the core and the hoist go there */
    const tops: P2[][] = [];
    // the ground floor slab: the mat poured at the bottom of the dig is now the floor
    for (const sg of segs) {
      const zc = Math.min(sg.top, zClad), zf = Math.min(sg.top, zFrame);
      if (zf <= sg.base + 0.05) continue;
      top = Math.max(top, zf);
      // this part reaches the top of the frame (a podium below a rising tower does not)
      const atTop = zf >= zFrame - 0.01;
      if (atTop) tops.push(sg.ring);
      const groundShop = look.shop && sg.base < 0.5;
      if (zc > sg.base + 0.5 && !look.sig) {
        const closed = zc >= sg.top - 0.01;
        this.addVolume(sg.ring, sg.base, zc, look.fam, look.tint, bbl, closed, false, k, groundShop, false, sg.base < 0.5 ? it.cls : "", 0, look.ov);
      }
      if (zf <= Math.max(zc, sg.base) + 0.05) continue;
      const z0 = Math.max(zc, sg.base);
      let rcx = 0, rcy = 0;
      for (const [x, y] of sg.ring) { rcx += x / sg.ring.length; rcy += y / sg.ring.length; }
      const topLevel = Math.round(zf / FL);
      // the levels of this tier above the skin
      const levels: number[] = [];
      for (let f = Math.floor(z0 / FL + 0.01) + 1; f <= topLevel; f++) levels.push(f * FL);
      // columns round the edge, a metre in, every 6 m
      const posts: P2[] = [];
      sg.ring.forEach((a, i) => {
        const b = sg.ring[(i + 1) % sg.ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 1) return;
        const m = Math.max(1, Math.round(L / 6));
        for (let j = 0; j < m; j++) {
          const x = a[0] + (b[0] - a[0]) * (j / m), y = a[1] + (b[1] - a[1]) * (j / m);
          posts.push([x + (rcx - x) * 0.04, y + (rcy - y) * 0.04]);
        }
      });
      const zTopDeck = levels.length ? levels[levels.length - 1] : zf;
      if (kind === "wood") {
        // house wrap on the storey above the skin, stud walls above that
        const zw = Math.min(zf, z0 + FL);
        band(sg.ring, z0, zw, WRAP, 0.02);
        for (const z of levels) flat(sg.ring, z, TIMBER);
        for (let lv = zw; lv < zf - 0.1; lv += FL) {
          sg.ring.forEach((a, i) => {
            const b = sg.ring[(i + 1) % sg.ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
            const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
            for (let s = 1.22; s < L - 0.5; s += 2.44) this.putInst("studs", a[0] + ux * s - uy * 0.1, a[1] + uy * s + ux * 0.1, lv, 1, Math.atan2(uy, ux), bbl, TIMBER, FL - 0.05);
          });
        }
      } else if (kind === "steel") {
        // primed columns the full open height; an edge beam at every level,
        // a metal deck on all but the top one, which is still open beams
        for (const p of posts) this.putInst("steel", p[0], p[1], z0, 1, 0, bbl, STEEL, (zf - z0) / 3.55);
        for (const z of levels) band(sg.ring, z - 0.45, z, STEEL, 0, "both");
        for (const z of levels) if (z < zFrame - 0.01 || st.toppedOut) slab(sg.ring, z - 0.1, DECK, 0.15);
        let li = 0, lm = 0;
        sg.ring.forEach((a, i) => { const b = sg.ring[(i + 1) % sg.ring.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > lm) { lm = L; li = i; } });
        const a = sg.ring[li], b = sg.ring[(li + 1) % sg.ring.length], ux = (b[0] - a[0]) / lm, uy = (b[1] - a[1]) / lm;
        if (!st.toppedOut && atTop) {
          for (const [p, q] of chords(sg.ring, ux, uy, 6)) beam(p, q, zTopDeck, 0.35, 0.5, STEEL);
          for (const [p, q] of chords(sg.ring, -uy, ux, 3)) beam(p, q, zTopDeck - 0.5, 0.2, 0.3, STEEL);
        }
      } else {
        // concrete: slabs with their edges, columns up the open floors
        for (const p of posts) this.putInst("steel", p[0], p[1], z0, 1, 0, bbl, stopped ? [0.62, 0.6, 0.57] : CONC, (zf - z0) / 3.55);
        for (const z of levels) slab(sg.ring, z, !st.toppedOut && z >= zFrame - 0.01 ? FORM : CONC);
        // rebar waiting on the column heads for the next lift
        if (!st.toppedOut && atTop) for (const p of posts) this.putInst("rebar", p[0], p[1], zTopDeck, 1, 0, bbl, RUST);
      }
      // a blue tarp left on a stopped job's top deck
      if (stopped && levels.length && atTop) {
        const f = 0.45 + rnd(11) * 0.2;
        flat(sg.ring.map(([x, y]) => [cx + (x - cx) * f + (rnd(12) - 0.5) * 4, cy + (y - cy) * f + (rnd(13) - 0.5) * 4] as P2), zTopDeck + 0.04, [0.2, 0.36, 0.7]);
      }
      // crews on the top deck
      if (!stopped && atTop) for (let i = 0; i < (n > 10 ? 5 : 3); i++) { const p = randIn(sg.ring, 20 + i + Math.round(sg.base)); if (p) worker(p[0], p[1], zTopDeck, i); }
      // the climbing screen round the top floors of a tower, while it rises
      if (kind !== "wood" && n >= 8 && !st.toppedOut && zf > zFrame - 1.8 * FL) {
        band(sg.ring, Math.max(z0, zFrame - 1.8 * FL), atTop ? zf + 1.2 : zf, screenCol, 0.7, "both", stopped ? (i) => rnd(4000 + i) < 0.45 : undefined);
      }
    }
    // ---- the core, climbing ahead of a tower's slabs ----
    if (!tops.length && look.sig && top > 0) tops.push(...look.sig.plansAt(Math.max(0.5, top - FL / 2)).filter((r) => r.length >= 3 && Math.abs(ringArea(r)) > 4).map(ccw));
    let coreTop = top;
    // the top plan: the biggest of the plans at the top deck (the footprint
    // until the frame is up), so a slim tower over a base keeps its core,
    // hoist and crews on the tower and not out over the base
    let topRing = ring, topArea = 0;
    for (const r of tops) { const a = Math.abs(ringArea(r)); if (a > topArea) { topArea = a; topRing = r; } }
    if (kind !== "wood" && n >= 8) {
      const ring = topRing;
      let cx = 0, cy = 0;
      for (const [x, y] of ring) { cx += x / ring.length; cy += y / ring.length; }
      let li = 0, lm = 0;
      ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > lm) { lm = L; li = i; } });
      const a = ring[li], b = ring[(li + 1) % ring.length], ux = (b[0] - a[0]) / lm, uy = (b[1] - a[1]) / lm;
      let s0 = Infinity, s1 = -Infinity, o0 = Infinity, o1 = -Infinity;
      for (const [x, y] of ring) { const s = (x - cx) * ux + (y - cy) * uy, o = -(x - cx) * uy + (y - cy) * ux; s0 = Math.min(s0, s); s1 = Math.max(s1, s); o0 = Math.min(o0, o); o1 = Math.max(o1, o); }
      const hs = Math.min(9, (s1 - s0) * 0.16), ho = Math.min(6, (o1 - o0) * 0.17);
      const C = (s: number, o: number): P2 => [cx + ux * s - uy * o, cy + uy * s + ux * o];
      const core = ccw([C(-hs, -ho), C(hs, -ho), C(hs, ho), C(-hs, ho)]);
      coreTop = st.toppedOut ? top + 3.2 : top + (kind === "concrete" ? 2 * FL : 0.5);
      if (st.clad < n) { band(core, Math.max(0, zClad - FL), coreTop, [0.68, 0.68, 0.66]); flat(core, coreTop, [0.64, 0.64, 0.62]); }
    }
    // ---- the hoist up the street face ----
    if (st.hoist) {
      let hi = ri;
      if (topRing !== ring) {
        let hd = Infinity;
        topRing.forEach((a, i) => { const b = topRing[(i + 1) % topRing.length]; const d = Math.hypot((a[0] + b[0]) / 2 - fmx, (a[1] + b[1]) / 2 - fmy); if (d < hd) { hd = d; hi = i; } });
      }
      const hr = topRing, a = hr[hi], b = hr[(hi + 1) % hr.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L, s = 0.3 + rnd(14) * 0.4;
      const hx = a[0] + (b[0] - a[0]) * s + nx * 1.2, hy = a[1] + (b[1] - a[1]) * s + ny * 1.2;
      this.putInst("hoistmast", hx, hy, 0, 1, 0, bbl, undefined, top + 2.5);
      this.putInst("hoistcar", hx - nx * 0.6, hy - ny * 0.6, top * rnd(15), 1, Math.atan2(b[1] - a[1], b[0] - a[0]), bbl, [0.92, 0.6, 0.12]);
    }
    // ---- topping out: a tree and a flag on the top ----
    if (st.toppingOut) {
      let tr = ring, ta = 0;
      for (const r of tops) { const a = Math.abs(ringArea(r)); if (a > ta) { ta = a; tr = r; } }
      const p = randIn(tr, 90) ?? [cx, cy];
      this.putInst("pine", p[0], p[1], top, 0.4, 0, bbl);
      this.putInst("flag", p[0] + 2.5, p[1], top, 1, rnd(16) * 6.28, bbl, rnd(17) < 0.5 ? [0.8, 0.15, 0.15] : [0.15, 0.3, 0.7]);
    }
    this.note(bbl, "trim", t0);
    this.siteCrane(ring, cx, cy, 0, Math.max(top, coreTop) + Math.max(9, 2.5 * FL), n, craneCol, st.crane, k, bbl, craneAt, yard);
    return Math.max(1, top);
  }

  /**
   * THE CRANE. A tower crane climbs with the building, its jib kept a couple
   * of floors clear of the highest work, so it is never swallowed by the
   * frame it is lifting; a low job (three floors or fewer) gets a truck crane
   * in the yard instead.
   */
  private siteCrane(ring: P2[], cx: number, cy: number, z0: number, zTop: number, n: number, col: number[], on: boolean, k: number, bbl: string, craneAt: CraneAt[], yard: { x: number; y: number; r: number }[]) {
    if (!on) return;
    if (n <= 3) {
      const p = yard[yard.length - 1];
      if (p) this.putInst("mobilecrane", p.x, p.y, 0.02, 1, hash01(k, 33) * 6.28, bbl, col);
      return;
    }
    const zz = Math.max(z0 + 22, zTop);
    cranePlaces(ring, cx, cy).forEach((c, i) => {
      this.putInst("cmast", c.x, c.y, z0, 1, 0, bbl, col, zz - z0);
      craneAt.push({ x: c.x, y: c.y, z: zz, r: hash01(k, 31 + i) * 6.28, sx: c.reach / 27, col });
    });
  }

  /**
   * THE WORKING HARBOUR. The quay was a grey line on the map. Every ~80 m
   * along it a timber pier now runs out into the water on pilings, boats
   * moored down both sides; on a long quay the pier nearest its middle ends
   * in a ferry terminal with a ferry alongside. Which side is water is read
   * off the land ring. Railings along the seawalls and benches on the
   * promenades are the generator's own (rails, benches), drawn at last.
   */
  private buildWaterfront() {
    const c = this.ctx;
    const landLL = c.land;
    const land = landLL && landLL.length >= 4 ? landLL.map((q) => this.project(q)) : null;
    const onLand = (x: number, y: number) => {
      if (!land) return true;
      let ins = false;
      for (let i = 0, j = land.length - 1; i < land.length; j = i++) { const xi = land[i][0], yi = land[i][1], xj = land[j][0], yj = land[j][1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-15) + xi) ins = !ins; }
      return ins;
    };
    let s = (this.seed * 6007) % 2147483646 + 1;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const deck = this.buf("pier"); const DZ = 1.1;
    const HULL = [[0.92, 0.92, 0.9], [0.86, 0.85, 0.8], [0.16, 0.22, 0.34], [0.2, 0.32, 0.26], [0.52, 0.2, 0.17], [0.3, 0.3, 0.31]];
    for (const line of c.quays ?? []) {
      const pts = line.map((q) => this.project(q));
      let total = 0; const segs: { a: P2; b: P2; L: number; s0: number }[] = [];
      for (let i = 0; i + 1 < pts.length; i++) { const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); segs.push({ a: pts[i], b: pts[i + 1], L, s0: total }); total += L; }
      const piers: { x: number; y: number; ox: number; oy: number; ux: number; uy: number; d: number }[] = [];
      for (let d = 40; d < total - 30; d += 70 + rnd() * 30) {
        const sg = segs.find((g) => d >= g.s0 && d < g.s0 + g.L);
        if (!sg || sg.L < 1) continue;
        const ux = (sg.b[0] - sg.a[0]) / sg.L, uy = (sg.b[1] - sg.a[1]) / sg.L;
        const t = d - sg.s0, x = sg.a[0] + ux * t, y = sg.a[1] + uy * t;
        // The quay line closes on itself, and its closing leg (and any jump
        // between two runs of seawall) is a chord across open water: a pier
        // there stood out in the harbour joined to nothing. Only where the
        // line actually runs along the shore.
        if (land && shoreGap(land, x, y) > 6) continue;
        // the water side
        let ox = -uy, oy = ux;
        if (onLand(x + ox * 25, y + oy * 25)) { ox = -ox; oy = -oy; }
        if (onLand(x + ox * 25, y + oy * 25)) continue;
        piers.push({ x, y, ox, oy, ux, uy, d });
      }
      const mid = total / 2;
      const term = total > 400 && piers.length ? piers.reduce((p, q) => Math.abs(q.d - mid) < Math.abs(p.d - mid) ? q : p) : null;
      for (const p of piers) {
        const len = 30 + rnd() * 14, w = 7;
        const corner = (along: number, across: number, z: number) => [p.x + p.ox * along + p.ux * across, p.y + p.oy * along + p.uy * across, z];
        const A = corner(0, -w / 2, DZ), B = corner(0, w / 2, DZ), C = corner(len, w / 2, DZ), D = corner(len, -w / 2, DZ);
        const d0 = deck.count;
        // wound whichever way the pier points; the boards run across it
        deck.face([A, B, C, D], [0, 0, 1], [1, 1, 1], (q) => [(q[0] * p.ux + q[1] * p.uy) / 3, (q[0] * p.ox + q[1] * p.oy) / 3]);
        const mx = (A[0] + C[0]) / 2, my = (A[1] + C[1]) / 2;
        for (const [P, Q] of [[B, C], [C, D], [D, A]] as number[][][]) {
          // the fascia faces away from the deck's middle
          const n = [(P[0] + Q[0]) / 2 - mx, (P[1] + Q[1]) / 2 - my, 0];
          deck.face([P, Q, [Q[0], Q[1], DZ - 0.45], [P[0], P[1], DZ - 0.45]], n, [0.75, 0.75, 0.75]);
        }
        void d0;
        for (let a = 2; a < len; a += 4) for (const side of [-1, 1]) {
          const q = corner(a, side * (w / 2 - 0.3), 0);
          this.putInst("pile", q[0], q[1], -1.6, 1, 0);
        }
        // boats along both sides
        for (let a = 6; a < len - 4; a += 9) for (const side of [-1, 1]) {
          if (rnd() < 0.45) continue;
          const q = corner(a, side * (w / 2 + 2.6), 0);
          this.putInst("hull", q[0], q[1], 0.05, 1.2 + rnd() * 0.7, Math.atan2(p.oy, p.ox), "", HULL[(rnd() * HULL.length) | 0]);
        }
        if (p === term) {
          // the ferry terminal at the pier head, and a ferry alongside
          const h0 = corner(len - 2, -6, 0), h1 = corner(len - 2, 6, 0), h2 = corner(len + 9, 6, 0), h3 = corner(len + 9, -6, 0);
          const ring: P2[] = [[h0[0], h0[1]], [h1[0], h1[1]], [h2[0], h2[1]], [h3[0], h3[1]]];
          const ccw = ringArea(ring) > 0 ? ring : ring.slice().reverse();
          this.addVolume(ccw, DZ, DZ + 6.5, "clapboard", [0.9, 0.92, 0.95], "", true, false, keyOf("ferry-terminal"), false, true, "", 1905);
          const f = corner(len + 4, 13, 0);
          this.putInst("ferry", f[0], f[1], 0.05, 1, Math.atan2(p.uy, p.ux));
        }
      }
    }
    // railings and benches, as the generator laid them out
    for (const r of c.rails ?? []) {
      const [x, y] = this.project(r.p);
      this.putInst("railing", x, y, 0.15, 1, (r.r * Math.PI) / 180);
    }
    for (const b of c.benches ?? []) {
      const [x, y] = this.project(b.p);
      this.putInst("bench", x, y, 0.15, 1, (b.r * Math.PI) / 180);
    }
  }

  /**
   * SHOPFRONTS BY TRADE. Every street-facing ground-floor bay of a shop
   * storey gets a canopy and a fascia sign in the colours of what trades
   * there — a cafe, a grocer, a bank, a pharmacy — and a plywood hoarding
   * for when it is empty. Which bays are boarded is read live from the
   * building's let share of retail (setRetail), the same number that papers
   * over the glass; which trade a bay belongs to is looks only (the market's
   * buildings carry no tenant roll), drawn by hash so it is stable, with
   * downtown stone and glass leaning to banks and boutiques and the brick
   * streets to grocers, cafes and hardware.
   */
  private shopBays(ring: P2[], bbl: string, seedK: number, shopH: number, famKey: string) {
    const BAY = 5.5;
    const uptown = famKey === "stone" || famKey === "modern" || famKey === "deco" || famKey === "castiron" || famKey === "terracotta" || famKey === "newstone" || GLASSY.has(famKey);
    const trades = uptown ? SHOP_TRADES_UPTOWN : SHOP_TRADES_STREET;
    const sz = shopH / 4.4;
    // THE SHOPFRONT'S OWN FRAME (SKYLINE_LOOK_PLAN round 21): a pier between
    // every bay and a fascia under a projecting cornice the length of the
    // frontage, painted as one; the brick streets in a shopkeeper's dark
    // green, black, oxblood or cream, uptown in bronze or dark aluminium
    const FRAME = uptown ? [[0.16, 0.13, 0.1], [0.19, 0.2, 0.21], [0.12, 0.12, 0.13]] : [[0.1, 0.2, 0.14], [0.08, 0.08, 0.09], [0.32, 0.1, 0.09], [0.7, 0.64, 0.52], [0.14, 0.17, 0.26]];
    const frame = FRAME[Math.floor(hash01(seedK ^ 0x5f3a, 11) * FRAME.length)];
    let bayN = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < BAY) continue;
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      const nx = uy, ny = -ux;                          // outward, counter-clockwise ring
      // only a wall that fronts a street: six metres out is nobody's lot
      const mx = (a[0] + b[0]) / 2 + nx * 6, my = (a[1] + b[1]) / 2 + ny * 6;
      if (this.lotAt2D(mx, my)) continue;
      const n = Math.floor(L / BAY), r = Math.atan2(uy, ux);
      for (let k = 0; k <= n; k++) {
        const t = Math.min(L - 0.3, Math.max(0.3, k * (L / n)));
        this.putInst("shoppier", a[0] + ux * t, a[1] + uy * t, 0, 1, r, bbl, frame, sz);
      }
      for (let t = 1.4; t < L - 0.2; t += 2.7) {
        const tt = Math.min(t, L - 1.4);
        this.putInst("shopcorn", a[0] + ux * tt, a[1] + uy * tt, 0, 1, r, bbl, frame, sz);
      }
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) * (L / n);
        const x = a[0] + ux * t, y = a[1] + uy * t;
        // a canopy hangs over a forecourt or the footway, not into a
        // neighbour's wall and not out over the carriageway
        const under = this.groundAt(x + nx * 1.5, y + ny * 1.5);
        if (under === "bld" || under === "road") continue;
        const tr = trades[Math.floor(hash01(seedK ^ (bayN * 0x9e37 + 0x51), 13) * trades.length)];
        this.putInst("awning", x, y, 0, 1, r, bbl, tr.awn, sz);
        this.putInst("shopsign", x, y, 0, 1, r, bbl, tr.sign, sz);
        this.putInst("boards", x, y, 0, 1, r, bbl, undefined, sz);
        // A CAFE TERRACE: where a cafe, diner or bakery fronts a footway wide
        // enough to keep a walking path past the tables (4.5 m and more)
        if ((tr === CAFE || tr === DINER || tr === BAKERY) && [2.4, 3.4, 4.5].every((o) => this.groundAt(x + nx * o, y + ny * o) === "walk"))
          this.putInst("cafe", x, y, 0.15, 1, r, bbl, tr.awn);
        bayN++;
      }
    }
  }
  /**
   * BALCONIES, AS THE BUILDING WOULD HAVE THEM (SKYLINE_LOOK_PLAN round 22).
   * They were one grey box, on modern families only, on the longest wall
   * only, and built toward the inside of the wall, so most stood hidden in
   * their own building. Now by type and era, on every street front, centred
   * on the windows of the building's own floor grid:
   *  - a post-war apartment slab (and a modern family over five storeys):
   *    stacks of projecting slabs, in alternate bays, in pairs or in every
   *    bay; a solid concrete parapet before about 1985, a steel rail, or a
   *    glass rail after;
   *  - a glass apartment tower after 1990: glass-railed stacks all the way up;
   *  - a pre-war classical stone apartment house: a balustraded stone balcony
   *    the length of the floor over the base and the floor under the cornice;
   *  - a lower classical or Victorian front: iron Juliet rails at the
   *    principal floors on some.
   * The walk-ups keep their fire escapes.
   */
  private balconies(ring: P2[], famKey: string, style: ArchStyle, year: number, lo: number, vOff: number, zw: number, seedK: number, bbl: string, force = false) {
    const f = this.families[famKey];
    if (!f) return;
    const fh = f.floorH, wc = (f.win.x0 + f.win.x1) / 2;
    const roll = hash01(seedK ^ 0xba1c, 7), roll2 = hash01(seedK ^ 0xba1d, 7);
    // the storeys whose floor is above the ground floor and below the roof
    const levels: number[] = [];
    for (let m = 1; vOff + m * fh < zw - fh * 0.6; m++) if (vOff + m * fh >= lo + 0.5 && vOff + m * fh > 2.5) levels.push(vOff + m * fh);
    if (!levels.length) return;
    const edges = this.streetEdges(ring, 8).sort((a, b) => b.L - a.L).slice(0, 3);
    if (!edges.length) return;
    const lay = (kind: string, want: (k: number, bays: number) => boolean, zs: number[], col?: number[]) => {
      for (const e of edges) {
        const bays = Math.max(1, Math.round(e.L / f.bayW)), bw = e.L / bays;
        if (bays < 3) continue;
        for (let k = 1; k < bays - 1; k++) {
          if (!want(k, bays)) continue;
          const t = (k + wc) * bw, x = e.a[0] + e.ux * t, y = e.a[1] + e.uy * t;
          for (const z of zs) this.putInst(kind, x, y, z, Math.min(1.15, bw / 2.9), e.r, bbl, col);
        }
      }
    };
    const base = baseOf(famKey);
    if (force) {
      // the player's: on a brick or stone front, black steel balconies on
      // every other bay (the 2010s infill block); on a panel or glass front,
      // glass on every bay
      if (f.masonry) lay("balcsteel", (k) => k % 2 === 1, levels);
      else lay("balcglass", () => true, levels);
      return;
    }
    if (GLASSY.has(famKey)) {
      if (year >= 1990 && zw >= 30 && roll < 0.55) lay("balcglass", (k) => k % 3 === 1, levels);
      return;
    }
    if (BALC_FAMS.has(base) || (TOWER_FAMS.has(famKey) && !f.masonry && year >= 1950)) {
      if (year < 1950 || zw > 90 || roll > 0.8) return;
      const pat = Math.floor(roll2 * 3);
      const want = pat === 0 ? (k: number) => k % 2 === 1 : pat === 1 ? (k: number) => k % 3 !== 0 : () => true;
      const r3 = hash01(seedK ^ 0xba1e, 7);
      const kind = year < 1985 ? (r3 < 0.6 ? "balcslab" : "balcrail") : (r3 < 0.6 ? "balcglass" : "balcrail");
      lay(kind, want, levels);
      return;
    }
    if (style === "classical" && f.masonry && zw >= 15 && zw <= 80 && roll < 0.6) {
      const zs = [levels[Math.min(levels.length - 1, levels.length >= 6 ? 1 : 0)]];
      if (levels.length >= 7) zs.push(levels[levels.length - 1]);
      lay("balcstone", () => true, zs);
      return;
    }
    if ((style === "classical" || style === "victorian") && zw < 30 && roll < 0.35) {
      lay("juliet", (k) => k % 2 === 0 || roll2 < 0.5, levels.slice(0, 2));
    }
  }

  /** The walls of a ring that front a street: six metres out is nobody's lot. */
  private streetEdges(ring: P2[], minL: number) {
    const out: { a: P2; ux: number; uy: number; L: number; r: number }[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < minL) continue;
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      if (this.lotAt2D((a[0] + b[0]) / 2 + uy * 6, (a[1] + b[1]) / 2 - ux * 6)) continue;
      out.push({ a, ux, uy, L, r: Math.atan2(uy, ux) });
    }
    return out;
  }
  /**
   * WHAT THE STREET FRONT SAYS. The brownstone and brick rows climb to their
   * doors up a stoop, one to a house; the works quarter's sheds face the road
   * with loading docks. Read off the building's own family and use.
   */
  private streetDress(ring: P2[], bbl: string, famKey: string, cls: string, seedK: number, z1: number) {
    // A STOOP IS A ROW HOUSE'S. Only a low brownstone or brick walk-up, and
    // only on a front that stands at the footway — a stoop out in a forecourt
    // is a staircase to nowhere. It comes up in the house's own stone.
    if (cls === "multifamily" && z1 <= 16 && (famKey === "brownstone" || famKey === "brick" || famKey === "georgian" || famKey === "gothic" || famKey === "romanesque")) {
      if (famKey !== "brownstone" && hash01(seedK ^ 0x570f, 9) < 0.5) return;
      for (const e of this.streetEdges(ring, 5)) {
        const nx = e.uy, ny = -e.ux;
        const n = Math.max(1, Math.floor(e.L / 6.2));
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) * (e.L / n);
          const x = e.a[0] + e.ux * t, y = e.a[1] + e.uy * t;
          const foot = this.groundAt(x + nx * 2.9, y + ny * 2.9), beyond = this.groundAt(x + nx * 4.5, y + ny * 4.5);
          const step = this.groundAt(x + nx * 1.5, y + ny * 1.5);
          if (step === "bld" || foot === "bld" || foot === "road" || (beyond !== "walk" && beyond !== "road")) continue;
          this.putInst("stoop", x, y, 0, 1, e.r, bbl, famKey === "brownstone" ? [0.36, 0.24, 0.19] : [0.42, 0.38, 0.35]);
        }
      }
    } else if (cls === "industrial") {
      for (const e of this.streetEdges(ring, 10)) {
        const n = Math.min(4, Math.floor(e.L / 12));
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) * (e.L / n);
          const x = e.a[0] + e.ux * t, y = e.a[1] + e.uy * t;
          // the apron and canopy need open yard or road in front of them
          const f = this.groundAt(x + e.uy * 2.6, y - e.ux * 2.6);
          if (f === "bld" || f === "walk") continue;
          this.putInst("dock", x, y, 0, 1, e.r, bbl);
        }
      }
    }
  }
  // ---- the styles' pieces (see styleOf) ----------------------------------

  /**
   * ONE BUILDING IN ITS STYLE'S SHAPE. Most styles stand as their footprint
   * extruded; three do not. Brutalism turns the ziggurat upside down — a
   * recessed base under floors that cantilever out over it. The contemporary
   * block sets its top floor back behind a terrace and pushes boxes of a
   * second cladding out of its face. Streamline Moderne rounds its corners.
   * Same height and footprint as the deed's; only the shape changes.
   */
  private styledVolume(ring: P2[], z0: number, z1: number, fam: string, t: number[], bbl: string, k: number, shop: boolean, cls: string, year: number, ov?: VolumeOv, pitched = false) {
    if (ringArea(ring) < 0) ring = ring.slice().reverse();
    const style = styleOf(fam, year, z1);
    let rad = Infinity;
    for (let i = 0; i < ring.length; i++) rad = Math.min(rad, Math.hypot(ring[(i + 1) % ring.length][0] - ring[i][0], ring[(i + 1) % ring.length][1] - ring[i][1]));
    const simple = ring.length <= 8 && rad > 6;
    const h = (n: number) => hash01(k ^ n, this.seed);
    const fh = this.families[fam]?.floorH ?? 3.4;
    // the boxes the street pushes out of a contemporary front stand only on a
    // front with nothing else on it: a front the player dressed (Flat, Frames,
    // Balconies, Pop-out bays...) or the street gave balconies or bands is
    // drawn as chosen, not with a stray box clipped through it
    const bare = !(ov?.depth ?? streetDepth(fam, cls, year, k)) && !ov?.depthAdd?.length;
    const ok = (r: P2[] | null): r is P2[] => !!r && r.length === ring.length && ringArea(r) > 0.3 * ringArea(ring) && r.every(([x, y]) => PolyGrid.inRing(ring, x, y));
    // the style's own shape stands under whatever the player named; their
    // look rides on its parts, a roof they named on the top part only
    const ovLow = partOv(ov);
    const vsig = ov?.variant ?? this.variantOf(fam, k);
    // THE PLAYER'S CORNERS ride on every part of the style's shape (owner,
    // 2026-12-11: "why do the corner settings only affect certain styles"):
    // each part's own outline is cut or rounded, and a pitched roof is laid
    // over the cut corners from the uncut outline (addVolume's quad)
    const pc = ov?.corner;
    const C = (r: P2[]) => pc === "chamfer" || pc === "round" ? this.cornered(r, pc) : r;
    const Q = (r: P2[]) => r.length === 4 && C(r) !== r ? r : undefined;
    if (simple && z0 < 0.5) {
      if (style === "brutalist" && z1 > 12 && h(0xb701) < 0.7) {
        const base = insetRing(ring, 2.4 + 1.6 * h(0xb702));
        if (ok(base)) {
          const b1 = z0 + Math.max(4.6, (z1 - z0) * (0.18 + 0.12 * h(0xb703)));
          this.addVolume(C(base), z0, b1, fam, t, bbl, false, false, k, false, false, cls, year, ovLow);
          // a second step out on the taller ones
          const mid = z1 > 30 && h(0xb704) < 0.5 ? insetRing(ring, 1.1) : null;
          if (ok(mid)) {
            const b2 = b1 + (z1 - b1) * 0.3;
            this.addVolume(C(mid), b1, b2, fam, t, bbl, false, false, k, false, false, "", year, ovLow);
            this.soffit(C(mid), C(base), b1, bbl, [0.62, 0.61, 0.58]);
            this.addVolume(C(ring), b2, z1, fam, t, bbl, true, true, k, false, pitched, cls, year, ov, false, Q(ring));
            this.soffit(C(ring), C(mid), b2, bbl, [0.62, 0.61, 0.58]);
          } else {
            this.addVolume(C(ring), b1, z1, fam, t, bbl, true, true, k, false, pitched, cls, year, ov, false, Q(ring));
            this.soffit(C(ring), C(base), b1, bbl, [0.62, 0.61, 0.58]);
          }
          if (pc === "tower") this.cornerTurret(ring, z0, z1, fam, t, bbl, k, shop, year, ov);
          this.lookSig.set(bbl, `${vsig}|cantilever`); this.feat("cantilever", bbl);
          return C(ring);
        }
      }
      if (style === "contemporary" && z1 > 10 && h(0xc701) < 0.6) {
        const top = insetRing(ring, 2.2 + 1.2 * h(0xc702));
        if (ok(top)) {
          const zt = z1 - fh;
          this.addVolume(C(ring), z0, zt, fam, t, bbl, true, false, k, shop, false, cls, year, ov ? { ...ov, roof: undefined } : undefined);
          this.addVolume(C(top), zt, z1, fam, t, bbl, true, true, k, false, pitched, cls, year, ov ? { ...ovLow, roof: ov.roof } : undefined, false, Q(top));
          if (bare) this.popOuts(ring, fam, k, zt, bbl);
          if (pc === "tower") this.cornerTurret(ring, z0, zt, fam, t, bbl, k, shop, year, ov);
          this.lookSig.set(bbl, `${vsig}|setback`); this.feat("setback", bbl);
          return C(top);
        }
      }
      // a Moderne front rounds its corners, unless the player named theirs
      if (style === "moderne" && !pc && h(0x30d1) < 0.75) { ring = chamferRing(ring, 0.24, 5.5, true); this.feat("rounded", bbl); }
    }
    // THE CORNERS (BuildingDesign.corner): the player's, or the street's own
    // (streetCorner); a Moderne front that already rounded keeps its curve;
    // "square" is the player's square corner, the street's own put aside
    const corner = pc ?? (z0 < 0.5 && simple && style !== "moderne" ? streetCorner(fam, cls, year, z1, k) : undefined);
    let quad: P2[] | undefined;
    if (corner === "chamfer" || corner === "round") {
      const r = this.cornered(ring, corner);
      if (r !== ring) { quad = ring.length === 4 ? ring : undefined; ring = r; this.feat(corner === "round" ? "rounded" : "chamfered", bbl); }
    }
    this.addVolume(ring, z0, z1, fam, t, bbl, true, true, k, shop, pitched, cls, year, ov, false, quad);
    if (corner === "tower") this.cornerTurret(ring, z0, z1, fam, t, bbl, k, shop, year, ov);
    if (style === "contemporary" && bare && z0 < 0.5 && z1 > 7) this.popOuts(ring, fam, k, z1, bbl);
    return ring;
  }

  /** A ring with its convex corners cut ("chamfer") or rounded, where that keeps most of the floor; the ring itself otherwise. */
  private cornered(ring: P2[], corner: "chamfer" | "round", only?: (i: number) => boolean): P2[] {
    const r0 = ringArea(ring) < 0 ? ring.slice().reverse() : ring;
    const r = chamferRing(r0, corner === "round" ? 0.22 : 0.14, corner === "round" ? 6 : 4, corner === "round", only);
    if (r.length === r0.length || !(ringArea(r) > 0.6 * ringArea(r0))) return ring;
    return r;
  }

  /**
   * A CORNER TOWER at the best right-angled corner of the ring, from z0 to a
   * storey or so over z1: in the second material where the front has one; a
   * period masonry tower wears a pyramid, anything else a parapet.
   */
  private cornerTurret(ring: P2[], z0: number, z1: number, fam: string, t: number[], bbl: string, k: number, shop: boolean, year: number, ov?: VolumeOv) {
    const fh = this.families[fam]?.floorH ?? 3.4;
    const turret = z1 - z0 >= 3 * fh ? turretRing(ringArea(ring) < 0 ? ring.slice().reverse() : ring) : null;
    if (!turret) return;
    const sec = ov?.second && this.families[ov.second.facade] ? ov.second.facade : null;
    const tf = sec ? baseOf(sec) : fam;
    const hipT = !sec && TURRET_HIP.has(baseOf(fam));
    const zA = z0 + (shop ? Math.min(4.6, fh * 1.3) : 0), zT = z1 + fh * (hipT ? 1.25 : 1 + 0.4 * hash01(k ^ 0x70e1, this.seed));
    const tov: VolumeOv | undefined = ov ? { ...ov, variant: sec ?? ov.variant, second: undefined, roof: undefined, corner: undefined } : undefined;
    this.addVolume(turret, zA, zT, tf, sec ? [1, 1, 1] : t, bbl, true, false, k, false, hipT, "", year, tov, hipT);
    this.feat("turret", bbl);
  }

  /**
   * Boxes pushed out of a contemporary front: one or two on the main street
   * wall, a storey up, two or three floors tall, 0.9 m proud, clad in a
   * second material — the move every 2010s apartment block makes.
   */
  private popOuts(ring: P2[], fam: string, k: number, zTop: number, bbl: string, force = false) {
    const h = (n: number) => hash01(k ^ n, this.seed);
    if (!force && h(0x9091) > 0.65) return;
    const edges = this.streetEdges(ring, 12);
    if (!edges.length) return;
    const e = edges.reduce((x, y) => (y.L > x.L ? y : x));
    // a second material that reads as part of the same building: dark or
    // pale metal, or fibre-cement (the orange timber box read as a crate
    // stuck to the front, owner 2026-12-08)
    const alt = pick(h(0x9092), fam === "metalpanel" ? [["fibercement#3", 0.4], ["metalpanel", 0.3], ["metalpanel#2", 0.3]]
      : fam === "timber" ? [["metalpanel#1", 0.6], ["metalpanel", 0.4]] : [["metalpanel#1", 0.35], ["metalpanel#3", 0.25], ["metalpanel", 0.2], ["metalpanel#2", 0.2]]);
    const f = this.families[alt]; if (!f) return;
    const fh = this.families[fam]?.floorH ?? 3.3;
    const W = this.buf("w:" + alt), R = this.buf("roof"), T = this.buf("trim");
    const w0 = W.count, r0 = R.count, t0 = T.count;
    const nx = e.uy, ny = -e.ux, D = 0.9, q = [[0, 0], [1, 0], [1, 1], [0, 1]];
    // the player's bays run the front at a rhythm, a storey up to a storey short of the top
    const nBox = force ? Math.max(1, Math.min(5, Math.floor(e.L / 11))) : e.L > 30 && h(0x9093) < 0.6 ? 2 : 1;
    const g = this.groundIndex();
    for (let b = 0; b < nBox; b++) {
      const wd = Math.min(7, Math.max(3.5, e.L * 0.18));
      const tc = force ? e.L * (b + 0.5) / nBox : e.L * (nBox === 1 ? 0.3 + 0.4 * h(0x9094) : b === 0 ? 0.25 : 0.72);
      const floors = force ? Math.max(2, Math.floor(zTop / fh) - 2) : 2 + Math.floor(h(0x9095 + b) * 2);
      const za = force ? fh : fh * (1 + Math.floor(h(0x9097 + b) * 2)), zb = Math.min(zTop - (force ? fh * 0.6 : 0.3), za + floors * fh);
      if (zb - za < fh * 1.5 || tc - wd / 2 < 0.5 || tc + wd / 2 > e.L - 0.5) continue;
      const P = (t: number, o: number): P2 => [e.a[0] + e.ux * t + nx * o, e.a[1] + e.uy * t + ny * o];
      const A = P(tc - wd / 2, 0), B = P(tc - wd / 2, D), C = P(tc + wd / 2, D), Dd = P(tc + wd / 2, 0);
      // The front carries whole windows, one storey of the cladding's
      // texture to each of the building's storeys, so its windows stand level
      // with the floors behind it. The cheeks are cut from the solid strip on
      // a bay line, not from a window.
      const bays = Math.max(1, Math.round(wd / f.bayW)), va = za / fh, vb = zb / fh;
      const sx = Math.max(0.02, Math.min(f.win.x0, 1 - f.win.x1) - 0.01);
      const faces: [P2, P2, number, number, number][] = [[A, B, D, 1 - sx, 1 + sx], [B, C, wd, 0, bays], [C, Dd, D, 1 - sx, 1 + sx]];
      for (const [a, c, L, u0, u1] of faces) {
        const nn = [(c[1] - a[1]) / L, -(c[0] - a[0]) / L, 0];
        W.quad([a[0], a[1], za], [c[0], c[1], za], [c[0], c[1], zb], [a[0], a[1], zb], nn, [[u0, va], [u1, va], [u1, vb], [u0, vb]], [1, 1, 1]);
      }
      R.face([[A[0], A[1], zb], [B[0], B[1], zb], [C[0], C[1], zb], [Dd[0], Dd[1], zb]], [0, 0, 1], [0.9, 0.9, 0.9]);
      T.quad([A[0], A[1], za], [Dd[0], Dd[1], za], [C[0], C[1], za], [B[0], B[1], za], [0, 0, -1], q, [0.6, 0.6, 0.6]);
      if (!this.sandbox) g.bld.add([A, B, C, Dd]); this.feat("popout", bbl);
    }
    this.note(bbl, "w:" + alt, w0); this.note(bbl, "roof", r0); this.note(bbl, "trim", t0);
  }

  /** The underside between an outer outline and an inner one at height z (a soffit over a recessed base). */
  private soffit(outer: P2[], inner: P2[], z: number, bbl: string, col: number[]) {
    const T = this.buf("trim"); const t0 = T.count;
    const q = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let i = 0; i < outer.length && i < inner.length; i++) {
      const a = outer[i], b = outer[(i + 1) % outer.length], bi = inner[(i + 1) % inner.length], ai = inner[i];
      T.quad([a[0], a[1], z], [ai[0], ai[1], z], [bi[0], bi[1], z], [b[0], b[1], z], [0, 0, -1], q, col);
    }
    this.note(bbl, "trim", t0);
  }

  /** Columns round an outline, `inset` in from it, one at each corner and every `spacing` metres between. */
  private colonnade(ring: P2[], inset: number, spacing: number, h: number, kind: string, bbl: string) {
    const r = insetRing(ringArea(ring) < 0 ? ring.slice().reverse() : ring, inset);
    if (!r) return;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.round(L / spacing));
      for (let j = 0; j < n; j++) this.putInst(kind, a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n, 0, 1, 0, bbl, undefined, h);
    }
  }

  /** An outline pushed out by d (a counter-clockwise ring), mitred, the mitre capped. */
  private outset(ring: P2[], d: number): P2[] {
    const n = ring.length, out: P2[] = [];
    for (let i = 0; i < n; i++) {
      const p = ring[(i + n - 1) % n], c = ring[i], q = ring[(i + 1) % n];
      const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]) || 1, l2 = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1;
      const n1 = [(c[1] - p[1]) / l1, -(c[0] - p[0]) / l1], n2 = [(q[1] - c[1]) / l2, -(q[0] - c[0]) / l2];
      const mx = n1[0] + n2[0], my = n1[1] + n2[1], ml = Math.hypot(mx, my);
      const k = ml < 1e-6 ? d : Math.min(d * 2.5, (d * 2) / ml);
      out.push(ml < 1e-6 ? [c[0] + n2[0] * d, c[1] + n2[1] * d] : [c[0] + (mx / ml) * k, c[1] + (my / ml) * k]);
    }
    return out;
  }

  /** The mid-century roof: a thin slab run out past the walls, a white edge, a shaded soffit. */
  private roofSlab(ring: P2[], z: number, over: number, bbl: string, rc: number[]) {
    const o = this.outset(ring, over), th = 0.38;
    const R = this.buf("roof"), T = this.buf("trim"); const r0 = R.count, t0 = T.count;
    let tris: number[][] = [];
    try { tris = THREE.ShapeUtils.triangulateShape(o.map(([x, y]) => new THREE.Vector2(x, y)), []); } catch { tris = []; }
    for (const t of tris) R.tri([o[t[0]][0], o[t[0]][1], z + th], [o[t[1]][0], o[t[1]][1], z + th], [o[t[2]][0], o[t[2]][1], z + th], [0, 0, 1], rc);
    const q = [[0, 0], [1, 0], [1, 1], [0, 1]], edge = [1.18, 1.18, 1.16];
    for (let i = 0; i < o.length; i++) {
      const a = o[i], b = o[(i + 1) % o.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      T.quad([a[0], a[1], z], [b[0], b[1], z], [b[0], b[1], z + th], [a[0], a[1], z + th], [(b[1] - a[1]) / L, -(b[0] - a[0]) / L, 0], q, edge);
    }
    this.soffit(o, ring, z, bbl, [0.8, 0.8, 0.78]);
    this.note(bbl, "roof", r0); this.note(bbl, "trim", t0);
  }

  /** A balustrade round a flat roof: plinth, balusters every 0.32 m, posts every bay or so, a rail. */
  private balustrade(ring: P2[], z: number, col: number[], bbl: string) {
    const T = this.buf("trim"); const t0 = T.count;
    const q = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 0.8) continue;
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, nx = uy, ny = -ux;
      const P = (t: number, o: number, zz: number) => [a[0] + ux * t + nx * o, a[1] + uy * t + ny * o, zz];
      const box = (t0b: number, t1b: number, o0: number, o1: number, za: number, zb: number) => {
        T.quad(P(t0b, o1, za), P(t1b, o1, za), P(t1b, o1, zb), P(t0b, o1, zb), [nx, ny, 0], q, col);
        T.quad(P(t1b, o0, za), P(t0b, o0, za), P(t0b, o0, zb), P(t1b, o0, zb), [-nx, -ny, 0], q, [col[0] * 0.85, col[1] * 0.85, col[2] * 0.85]);
        T.quad(P(t0b, o0, zb), P(t0b, o1, zb), P(t1b, o1, zb), P(t1b, o0, zb), [0, 0, 1], q, col);
      };
      box(0, L, -0.1, 0.12, z, z + 0.22);                     // plinth
      box(0, L, -0.12, 0.14, z + 0.86, z + 1.02);             // rail
      for (let t = 0.25; t < L - 0.1; t += 0.32) box(t - 0.05, t + 0.05, -0.04, 0.06, z + 0.22, z + 0.86);
      const np = Math.max(1, Math.round(L / 2.8));
      for (let j = 0; j <= np; j++) { const t = Math.min(L - 0.2, Math.max(0.2, (L * j) / np)); box(t - 0.18, t + 0.18, -0.14, 0.16, z, z + 1.12); }
    }
    this.note(bbl, "trim", t0);
  }

  /** The temple front: a giant order of engaged columns, an architrave and a pediment, on the main street front. */
  private templeFront(ring: P2[], baseH: number, zw: number, col: number[], bbl: string) {
    const edges = this.streetEdges(ring, 14);
    if (!edges.length) return;
    const e = edges.reduce((x, y) => (y.L > x.L ? y : x));
    const nx = e.uy, ny = -e.ux;
    const span = Math.min(e.L * 0.62, 26);
    const n = Math.max(4, Math.min(8, Math.round(span / 3.4) + 1));
    const sp = span / (n - 1), t0 = e.L / 2 - span / 2;
    const r = Math.max(0.3, Math.min(0.55, sp * 0.13)), off = 0.42 + r;
    const g1 = this.groundAt(e.a[0] + e.ux * (e.L / 2) + nx * (off + 0.8), e.a[1] + e.uy * (e.L / 2) + ny * (off + 0.8));
    if (g1 === "road" || g1 === "bld") return;
    const T = this.buf("trim"); const tt = T.count;
    const q = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const P = (t: number, o: number, zz: number) => [e.a[0] + e.ux * t + nx * o, e.a[1] + e.uy * t + ny * o, zz];
    const block = (ta: number, tb: number, oa: number, ob: number, za: number, zb: number, c: number[]) => {
      T.quad(P(ta, ob, za), P(tb, ob, za), P(tb, ob, zb), P(ta, ob, zb), [nx, ny, 0], q, c);
      T.quad(P(ta, oa, za), P(ta, ob, za), P(ta, ob, zb), P(ta, oa, zb), [-e.ux, -e.uy, 0], q, c);
      T.quad(P(tb, ob, za), P(tb, oa, za), P(tb, oa, zb), P(tb, ob, zb), [e.ux, e.uy, 0], q, c);
      T.quad(P(ta, oa, zb), P(ta, ob, zb), P(tb, ob, zb), P(tb, oa, zb), [0, 0, 1], q, c);
      T.quad(P(ta, oa, za), P(tb, oa, za), P(tb, ob, za), P(ta, ob, za), [0, 0, -1], q, c);
    };
    const zc0 = baseH, zc1 = zw - 1.85;
    if (zc1 - zc0 < 5) return;
    for (let i = 0; i < n; i++) {
      const tc = t0 + i * sp;
      // an octagonal shaft, a square base and capital
      for (let k = 0; k < 8; k++) {
        const a0 = (k / 8) * 6.2832, a1 = ((k + 1) / 8) * 6.2832;
        const p0 = [Math.cos(a0) * r, Math.sin(a0) * r], p1 = [Math.cos(a1) * r, Math.sin(a1) * r];
        const A = P(tc + p0[0], off + p0[1], zc0 + 0.45), B = P(tc + p1[0], off + p1[1], zc0 + 0.45);
        const C = P(tc + p1[0], off + p1[1], zc1 - 0.5), D = P(tc + p0[0], off + p0[1], zc1 - 0.5);
        const am = (a0 + a1) / 2, nn = [e.ux * Math.cos(am) + nx * Math.sin(am), e.uy * Math.cos(am) + ny * Math.sin(am), 0];
        T.quad(A, B, C, D, nn, q, col);
      }
      block(tc - r * 1.4, tc + r * 1.4, off - r * 1.4, off + r * 1.4, zc0, zc0 + 0.45, col);
      block(tc - r * 1.5, tc + r * 1.5, off - r * 1.5, off + r * 1.5, zc1 - 0.5, zc1, col);
    }
    const ta = t0 - r * 2, tb = t0 + span + r * 2, fo = off + r * 1.5;
    block(ta, tb, 0, fo, zc1, zw - 0.95, col);                                        // architrave and frieze
    block(ta - 0.2, tb + 0.2, 0, fo + 0.25, zw - 0.95, zw - 0.6, col);                // cornice
    // the pediment: a low triangle over the cornice, front and back faces and its raking tops
    const rise = (tb - ta) * 0.15, zp = zw - 0.6, mid = (ta + tb) / 2;
    const F1 = P(ta - 0.2, fo + 0.25, zp), F2 = P(tb + 0.2, fo + 0.25, zp), FA = P(mid, fo + 0.25, zp + rise);
    const B1 = P(ta - 0.2, -1.2, zp), B2 = P(tb + 0.2, -1.2, zp), BA = P(mid, -1.2, zp + rise);
    T.face([F1, F2, FA], [nx, ny, 0], [col[0] * 0.92, col[1] * 0.92, col[2] * 0.92]);
    T.face([B2, B1, BA], [-nx, -ny, 0], col);
    T.face([F1, FA, BA, B1], [-e.ux, -e.uy, 1], col);
    T.face([FA, F2, B2, BA], [e.ux, e.uy, 1], col);
    this.note(bbl, "trim", tt);
  }

  /** The deco parapet: the middle of the longest front raised in two steps. */
  private stepParapet(ring: P2[], z: number, col: number[], bbl: string) {
    let li = 0, ll = -1;
    for (let i = 0; i < ring.length; i++) { const L = Math.hypot(ring[(i + 1) % ring.length][0] - ring[i][0], ring[(i + 1) % ring.length][1] - ring[i][1]); if (L > ll) { ll = L; li = i; } }
    if (ll < 10) return;
    const a = ring[li], b = ring[(li + 1) % ring.length];
    const ux = (b[0] - a[0]) / ll, uy = (b[1] - a[1]) / ll, nx = uy, ny = -ux;
    const T = this.buf("trim"); const t0 = T.count;
    const q = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const P = (t: number, o: number, zz: number) => [a[0] + ux * t + nx * o, a[1] + uy * t + ny * o, zz];
    for (const [w, h] of [[0.5, 1.9], [0.26, 3.6]]) {
      const ta = ll * (0.5 - w / 2), tb = ll * (0.5 + w / 2), oa = -0.5, ob = 0.12;
      T.quad(P(ta, ob, z), P(tb, ob, z), P(tb, ob, z + h), P(ta, ob, z + h), [nx, ny, 0], q, col);
      T.quad(P(tb, oa, z), P(ta, oa, z), P(ta, oa, z + h), P(tb, oa, z + h), [-nx, -ny, 0], q, col);
      T.quad(P(ta, oa, z + h), P(ta, ob, z + h), P(tb, ob, z + h), P(tb, oa, z + h), [0, 0, 1], q, col);
      T.quad(P(ta, oa, z), P(ta, ob, z), P(ta, ob, z + h), P(ta, oa, z + h), [-ux, -uy, 0], q, col);
      T.quad(P(tb, ob, z), P(tb, oa, z), P(tb, oa, z + h), P(tb, ob, z + h), [ux, uy, 0], q, col);
    }
    this.note(bbl, "trim", t0);
  }

  /** Where a corner turret stands: a convex corner with a street on both sides; an octagon of radius r over it. */
  private turretAt(ring: P2[], r: number): { c: P2; ring: P2[] } | null {
    const n = ring.length;
    const street = (a: P2, b: P2) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return L >= 5 && !this.lotAt2D((a[0] + b[0]) / 2 + ((b[1] - a[1]) / L) * 6, (a[1] + b[1]) / 2 - ((b[0] - a[0]) / L) * 6);
    };
    for (let i = 0; i < n; i++) {
      const p = ring[(i + n - 1) % n], c = ring[i], q = ring[(i + 1) % n];
      if (!street(p, c) || !street(c, q)) continue;
      const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(q[0] - c[0], q[1] - c[1]);
      const d1 = [(c[0] - p[0]) / l1, (c[1] - p[1]) / l1], d2 = [(q[0] - c[0]) / l2, (q[1] - c[1]) / l2];
      if (d1[0] * d2[1] - d1[1] * d2[0] <= 0.5) continue;               // a real corner, turning left
      const inw = [d2[0] - d1[0], d2[1] - d1[1]], il = Math.hypot(inw[0], inw[1]) || 1;
      const cc: P2 = [c[0] + (inw[0] / il) * r * 0.6, c[1] + (inw[1] / il) * r * 0.6];
      const outer: P2 = [cc[0] - (inw[0] / il) * r, cc[1] - (inw[1] / il) * r];
      const g = this.groundAt(outer[0], outer[1]);
      if (g === "road" || g === "bld") continue;
      const a0 = Math.atan2(-inw[1], -inw[0]);
      const oct: P2[] = Array.from({ length: 8 }, (_, k) => [cc[0] + Math.cos(a0 + (k / 8) * 6.2832 + 0.3927) * r, cc[1] + Math.sin(a0 + (k / 8) * 6.2832 + 0.3927) * r] as P2);
      return { c: cc, ring: oct };
    }
    return null;
  }

  /**
   * A HIPPED ROOF on a four-sided top, built on its own outline: every side a
   * slope at `pitch` (rise over run), up to a flat crest where the slopes
   * would meet, so a square top is a truncated pyramid with a deck rather than
   * a spike, and nothing can overhang. Dormers on the slopes if asked. Returns
   * the rise.
   */
  private hipRoof(r: P2[], z: number, col: number[], bbl: string, pitch: number, dormers: boolean): number {
    if (ringArea(r) < 0) r = r.slice().reverse();
    let short = Infinity;
    for (let i = 0; i < r.length; i++) short = Math.min(short, Math.hypot(r[(i + 1) % r.length][0] - r[i][0], r[(i + 1) % r.length][1] - r[i][1]));
    const d = Math.min(short * 0.5 * 0.72, 9);
    const top = insetRing(r, d);
    if (!top || top.length !== r.length || ringArea(top) <= 0) return 0;
    const rise = d * pitch;
    const R = this.buf("roof"); const r0 = R.count;
    let cx = 0, cy = 0; for (const [x, y] of r) { cx += x / r.length; cy += y / r.length; }
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length], ta = top[i], tb = top[(i + 1) % r.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      R.face([[a[0], a[1], z], [b[0], b[1], z], [tb[0], tb[1], z + rise], [ta[0], ta[1], z + rise]], [(b[1] - a[1]) / L, -(b[0] - a[0]) / L, 0.6], col);
      if (dormers && rise > 2.5) {
        const n = Math.floor(L / 5.5), rot = Math.atan2(b[1] - a[1], b[0] - a[0]);
        for (let j = 0; j < n; j++) {
          const t = (j + 0.5) / n;
          const ex = a[0] + (b[0] - a[0]) * t, ey = a[1] + (b[1] - a[1]) * t;
          const ix = ta[0] + (tb[0] - ta[0]) * t, iy = ta[1] + (tb[1] - ta[1]) * t;
          this.putInst("dormer", ex + (ix - ex) * 0.3, ey + (iy - ey) * 0.3, z + rise * 0.3 - 0.6, 1.5, rot, bbl);
        }
      }
    }
    let tris: number[][] = [];
    try { tris = THREE.ShapeUtils.triangulateShape(top.map(([x, y]) => new THREE.Vector2(x, y)), []); } catch { tris = []; }
    for (const t of tris) R.tri([top[t[0]][0], top[t[0]][1], z + rise], [top[t[1]][0], top[t[1]][1], z + rise], [top[t[2]][0], top[t[2]][1], z + rise], [0, 0, 1], col);
    this.note(bbl, "roof", r0);
    return rise;
  }

  /** A wedge top: the slope rising from edge AB at z to edge DC at z + rise, clad in the tower's own elevation. */
  private prismTop(A: P2, B: P2, C: P2, D: P2, z: number, rise: number, fam: string, tint: number[], bbl: string, k: number, ov?: VolumeOv) {
    const fk = ov?.variant ?? this.variantOf(fam, k);
    const f = this.families[fk];
    const W = this.buf("w:" + fk); const w0 = W.count;
    const out = (a: P2, b: P2) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / L, -(b[0] - a[0]) / L, 0]; };
    const uvW = (p: number[]) => [(p[0] + p[1]) / f.bayW * 0.7, p[2] / f.floorH];
    const L1 = Math.hypot(B[0] - A[0], B[1] - A[1]), slope = Math.hypot(Math.hypot(D[0] - A[0], D[1] - A[1]), rise);
    W.painted(ov?.paint ? null : liveryFor(fam, k), () => {
      W.quad([C[0], C[1], z], [D[0], D[1], z], [D[0], D[1], z + rise], [C[0], C[1], z + rise], out(C, D), [[0, z / f.floorH], [L1 / f.bayW, z / f.floorH], [L1 / f.bayW, (z + rise) / f.floorH], [0, (z + rise) / f.floorH]], tint);
      W.face([[B[0], B[1], z], [C[0], C[1], z], [C[0], C[1], z + rise]], out(B, C), tint, uvW);
      W.face([[D[0], D[1], z], [A[0], A[1], z], [D[0], D[1], z + rise]], out(D, A), tint, uvW);
      const n = out(A, B), sl = [n[0] * rise / slope, n[1] * rise / slope, Math.hypot(D[0] - A[0], D[1] - A[1]) / slope];
      W.quad([A[0], A[1], z], [B[0], B[1], z], [C[0], C[1], z + rise], [D[0], D[1], z + rise], sl, [[0, 0], [L1 / f.bayW, 0], [L1 / f.bayW, slope / f.floorH], [0, slope / f.floorH]], tint);
    });
    this.note(bbl, "w:" + fk, w0);
  }

  /**
   * A canted bay per house front on the street walls of a row: a wide front
   * light and two narrow cheeks, in the house's own elevation and paint, from
   * the area to the cornice, with its own little cornice and lead-flat top.
   * Beside the stoop where there is one, and only where it projects over the
   * house's own area or the footway, never the carriageway or a neighbour.
   */
  private bayWindows(ring: P2[], bbl: string, famKey: string, seedK: number, zw: number, tint: number[], livery: Livery | null, ov?: VolumeOv) {
    const fk = ov?.variant ?? this.variantOf(famKey, seedK);
    const f = this.families[fk];
    const W = this.buf("w:" + fk), R = this.buf("roof"), T = this.buf("trim");
    const w0 = W.count, r0 = R.count, t0 = T.count;
    const D = 0.75, FW = 0.9, BW = 1.45;            // depth, half front, half back (m)
    const q = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const cap = livery && livery.trim[0] >= 0 ? livery.trim.map((c, i) => c / TRIM_LIN[i]) : [1, 1, 1];
    const side = hash01(seedK ^ 0xba2, 3) < 0.5 ? -1 : 1;
    const g = this.groundIndex();
    for (const e of this.streetEdges(ring, 5.5)) {
      const nx = e.uy, ny = -e.ux;
      const n = Math.max(1, Math.floor(e.L / 6.2));
      for (let k = 0; k < n; k++) {
        const tc = (k + 0.5) * (e.L / n) + side * 1.65;
        if (tc - BW < 0.4 || tc + BW > e.L - 0.4) continue;
        const P = (t: number, o: number): P2 => [e.a[0] + e.ux * t + nx * o, e.a[1] + e.uy * t + ny * o];
        const BL = P(tc - BW, 0), FL = P(tc - FW, D), FR = P(tc + FW, D), BR = P(tc + BW, 0);
        const out = this.groundAt(...P(tc, D + 0.6));
        if (out === "bld" || out === "road" || this.groundAt(...FL) === "bld" || this.groundAt(...FR) === "bld") continue;
        // the three faces: a narrow cheek, the front light, a narrow cheek
        const faces: [P2, P2, number, number][] = [[BL, FL, 0.17, 0.83], [FL, FR, 0, 1], [FR, BR, 0.17, 0.83]];
        W.painted(livery, () => {
          for (const [a, b, u0, u1] of faces) {
            const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
            const nn = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L, 0];
            W.quad([a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], zw], [a[0], a[1], zw], nn, [[u0, 0], [u1, 0], [u1, zw / f.floorH], [u0, zw / f.floorH]], tint);
          }
        });
        // its top, and a small cornice round its three faces
        R.face([[BL[0], BL[1], zw], [FL[0], FL[1], zw], [FR[0], FR[1], zw], [BR[0], BR[1], zw]], [0, 0, 1], [0.5, 0.48, 0.46]);
        for (const [a, b] of faces) {
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const ox = (b[1] - a[1]) / L * 0.22, oy = -(b[0] - a[0]) / L * 0.22;
          T.quad([a[0] + ox, a[1] + oy, zw - 0.45], [b[0] + ox, b[1] + oy, zw - 0.45], [b[0] + ox, b[1] + oy, zw + 0.05], [a[0] + ox, a[1] + oy, zw + 0.05], [ox, oy, 0], q, cap);
          T.quad([a[0], a[1], zw + 0.05], [a[0] + ox, a[1] + oy, zw + 0.05], [b[0] + ox, b[1] + oy, zw + 0.05], [b[0], b[1], zw + 0.05], [0, 0, 1], q, cap);
        }
        // a tree or a parked car must not stand in it
        if (!this.sandbox) g.bld.add([BL, FL, FR, BR]);
      }
    }
    this.note(bbl, "w:" + fk, w0); this.note(bbl, "roof", r0); this.note(bbl, "trim", t0);
  }

  /**
   * THE FRONT DOOR. An apartment house or an office building has an entrance
   * on its main street front: a door in a stone surround, and above it on
   * an apartment house of six floors or more a fabric marquee (the dark
   * green, burgundy, navy or black of the city's canopies); on a tower a
   * steel-and-glass canopy over the lobby doors. One per building, on its
   * longest street-facing wall. Row houses keep their stoops instead.
   */
  private entrance(ring: P2[], bbl: string, famKey: string, cls: string, seedK: number, z1: number, tower: boolean) {
    if (cls !== "multifamily" && cls !== "office" && cls !== "mixed") return;
    if (famKey === "industrial" || famKey === "plain" || famKey === "clapboard" || famKey === "brownstone") return;
    if (z1 < 9) return;
    const edges = this.streetEdges(ring, 8);
    if (!edges.length) return;
    const e = edges.reduce((a, b) => (b.L > a.L ? b : a));
    const t = e.L * (0.35 + 0.3 * hash01(seedK ^ 0xd00, 5));
    const x = e.a[0] + e.ux * t, y = e.a[1] + e.uy * t;
    const nx = e.uy, ny = -e.ux;
    // the doorstep must open on a footway or a forecourt, not a neighbour's wall or the road
    const front = this.groundAt(x + nx * 1.5, y + ny * 1.5);
    if (front === "bld" || front === "road") return;
    this.putInst("door", x, y, 0.15, 1, e.r, bbl);
    if (tower) this.putInst("entcanopy", x, y, 0, 1, e.r, bbl);
    else if (cls === "multifamily" && z1 >= 18) {
      const MC = [[0.16, 0.26, 0.2], [0.36, 0.12, 0.14], [0.14, 0.17, 0.28], [0.1, 0.1, 0.11]];
      this.putInst("marquee", x, y, 0, 1, e.r, bbl, MC[Math.floor(hash01(seedK ^ 0xd01, 5) * MC.length)]);
    }
  }
  private lotAt2D(x: number, y: number): boolean {
    const grid = this.pickIndex(), C = RealCityLayer.PICK_CELL;
    const cell = grid.get(Math.floor(x / C) * 100003 + Math.floor(y / C));
    if (!cell) return false;
    for (const e of cell) {
      if (x < e.x0 || x > e.x1 || y < e.y0 || y > e.y1) continue;
      const r = e.ring;
      let inside = false;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, yi] = r[i], [xj, yj] = r[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) return true;
    }
    return false;
  }
  /** Shop bays per deed: canopy, sign and hoarding, by instanced mesh and index. */
  private bays = new Map<string, { awn: [THREE.InstancedMesh, number]; sign: [THREE.InstancedMesh, number]; board: [THREE.InstancedMesh, number]; m: THREE.Matrix4[]; o: number; st: boolean }[]>();
  private registerBays(meshes: Map<string, THREE.InstancedMesh>, items: Map<string, { bbl: string }[]>, st: boolean) {
    const by = new Map<string, Record<string, number[]>>();
    for (const kind of ["awning", "shopsign", "boards"]) {
      (items.get(kind) ?? []).forEach((it, i) => {
        if (!it.bbl) return;
        let r = by.get(it.bbl); if (!r) by.set(it.bbl, (r = { awning: [], shopsign: [], boards: [] }));
        r[kind].push(i);
      });
    }
    const A = meshes.get("awning"), S = meshes.get("shopsign"), B = meshes.get("boards");
    if (!A || !S || !B) return;
    for (const [bbl, r] of by) {
      const list = r.awning.map((ai, k) => {
        const m = [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()];
        A.getMatrixAt(ai, m[0]); S.getMatrixAt(r.shopsign[k], m[1]); B.getMatrixAt(r.boards[k], m[2]);
        return { awn: [A, ai] as [THREE.InstancedMesh, number], sign: [S, r.shopsign[k]] as [THREE.InstancedMesh, number], board: [B, r.boards[k]] as [THREE.InstancedMesh, number], m, o: hash01(k * 7919 + bbl.length, 5), st };
      });
      // a building's empties fall on a stable set of bays: lowest draw first
      list.sort((p, q) => p.o - q.o);
      this.bays.set(bbl, list);
    }
  }
  /** Board up as many bays as the building's retail is empty; open the rest. */
  private applyBays(bbl: string) {
    const list = this.bays.get(bbl);
    if (!list) return;
    const flat = list[0]?.st && this.flattened.has(bbl);
    const rt = this.ret.get(bbl);
    const dead = rt === undefined ? 0 : Math.round((1 - Math.max(0, Math.min(1, rt))) * list.length);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    list.forEach((b, i) => {
      const shut = i < dead;
      b.awn[0].setMatrixAt(b.awn[1], flat || shut ? zero : b.m[0]);
      b.sign[0].setMatrixAt(b.sign[1], flat || shut ? zero : b.m[1]);
      b.board[0].setMatrixAt(b.board[1], flat || !shut ? zero : b.m[2]);
      b.awn[0].instanceMatrix.needsUpdate = b.sign[0].instanceMatrix.needsUpdate = b.board[0].instanceMatrix.needsUpdate = true;
    });
  }

  // ---- ambient shade ---------------------------------------------------------
  // HOW DEEP A STREET IS. Mean building height on a 60 m grid, from the
  // volumes themselves; the shade at the foot of a wall climbs about a third
  // of the way up its neighbours (an avenue of walk-ups: ~4 m; a canyon of
  // towers: ~25 m). Calibrated by eye against street photographs, not a
  // measured constant.
  private canyonGrid: Map<number, number> | null = null;
  private canyonAt(x: number, y: number): number {
    if (!this.canyonGrid) {
      const sum = new Map<number, number>(), n = new Map<number, number>(), C = 60;
      for (const v of this.volumes) {
        if (v.d || v.k || !v.b || v.z0 > 0.5) continue;
        const [px, py] = this.project(v.r[0]);
        const key = Math.floor(px / C) * 100003 + Math.floor(py / C);
        sum.set(key, (sum.get(key) ?? 0) + v.z1); n.set(key, (n.get(key) ?? 0) + 1);
      }
      this.canyonGrid = new Map();
      for (const [k2, sm] of sum) this.canyonGrid.set(k2, sm / (n.get(k2) ?? 1));
    }
    const C = 60, cx = Math.floor(x / C), cy = Math.floor(y / C);
    let acc = 0, cnt = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const h = this.canyonGrid.get((cx + i) * 100003 + (cy + j));
      if (h !== undefined) { acc += h; cnt++; }
    }
    const mean = cnt ? acc / cnt : 10;
    return Math.min(26, Math.max(3.5, mean * 0.35));
  }
  /** 1 for a wall that looks out on open ground; darker the closer another building stands in front of it. */
  private facing(a: P2, b: P2, n: number[]): number {
    const g = this.groundIndex();
    let k = 1;
    for (const f of [0.3, 0.7]) {
      const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
      if (g.bld.hit(x + n[0] * 3, y + n[1] * 3)) k = Math.min(k, 0.72);
      else if (g.bld.hit(x + n[0] * 7, y + n[1] * 7)) k = Math.min(k, 0.84);
      else if (g.bld.hit(x + n[0] * 12, y + n[1] * 12)) k = Math.min(k, 0.93);
    }
    return k;
  }
  /**
   * WHERE A BUILDING MEETS THE GROUND. A soft dark band on the ground round
   * every footprint, darkest at the wall, gone two to four metres out (wider
   * for a taller building): the contact shade sky light leaves at the foot of
   * any wall, which is what seats a building on its street instead of
   * pasting it on. Drawn just above the footway slab, never casting.
   */
  private contactShadow(ring0: P2[], bbl: string, z1: number) {
    const ring = ringArea(ring0) < 0 ? ring0.slice().reverse() : ring0;
    const B = this.buf("contact"), c0 = B.count;
    const w = Math.min(4, 1.8 + z1 * 0.025), Z = 0.17, A = 0.36;
    const n = ring.length;
    const nOf = (i: number) => { const a = ring[i], b = ring[(i + 1) % n]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / L, -(b[0] - a[0]) / L]; };
    for (let i = 0; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.2) continue;
      const [nx, ny] = nOf(i);
      B.quad([a[0], a[1], Z], [b[0], b[1], Z], [b[0] + nx * w, b[1] + ny * w, Z], [a[0] + nx * w, a[1] + ny * w, Z], [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], [A, 0, 0]);
      // fix the far edge to transparent: the quad's last two vertices carry alpha 0
      const end = B.col.length;
      for (const vi of [2, 4, 5]) B.col.put(end - (6 - vi) * 3, 0);
      // the convex corner after this edge: a fan between the two bands
      const [mx, my] = nOf((i + 1) % n);
      const cr = nx * my - ny * mx;
      if (cr > 0.01) {   // convex: the outward normal turns counter-clockwise
        for (let s2 = 0; s2 < 3; s2++) {
          const t1 = s2 / 3, t2 = (s2 + 1) / 3;
          const d1 = [nx + (mx - nx) * t1, ny + (my - ny) * t1], d2 = [nx + (mx - nx) * t2, ny + (my - ny) * t2];
          const l1 = Math.hypot(d1[0], d1[1]) || 1, l2 = Math.hypot(d2[0], d2[1]) || 1;
          B.tri([b[0], b[1], Z], [b[0] + (d1[0] / l1) * w, b[1] + (d1[1] / l1) * w, Z], [b[0] + (d2[0] / l2) * w, b[1] + (d2[1] / l2) * w, Z], [0, 0, 1], [A, 0, 0]);
          const e2 = B.col.length;
          B.col.put(e2 - 6, 0); B.col.put(e2 - 3, 0);
        }
      }
    }
    this.note(bbl, "contact", c0);
  }
  private vehMat: THREE.MeshStandardMaterial | null = null;
  private vehicleMat() {
    if (!this.vehMat) {
      const m = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.35, roughness: 0.38, vertexColors: true, envMapIntensity: 0.9 });
      // BRAKE LIGHTS: the tail lamps glow red as a moving car slows or
      // stands in a queue (aBrake, per instance, from the traffic; a parked
      // car has none and stays dark)
      m.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", "#include <common>\nattribute float lamp;\nattribute float aBrake;\nvarying float vTail;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvTail = lamp * aBrake;");
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", "#include <common>\nvarying float vTail;")
          .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.9, 0.03, 0.02) * vTail * 1.3;");
      };
      m.customProgramCacheKey = () => "bw-vehicle";
      this.vehMat = m;
    }
    return this.vehMat;
  }
  private contactMat = (() => {
    const m = new THREE.MeshBasicMaterial({ color: 0x0c0f14, transparent: true, depthWrite: false, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    // the vertex colour's red channel is the shade's opacity
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", "diffuseColor.a *= vColor.r;");
    };
    m.customProgramCacheKey = () => "bw-contact";
    return m;
  })();

  /**
   * The neighbourhood's own number: a few streets (a ~380 m cell) that were
   * laid out and built together, so a revival quarter is a quarter and not a
   * scatter (familyFor's nb). Stable per town.
   */
  private nbOf(ring: P2[]): number {
    let cx = 0, cy = 0;
    for (const [x, y] of ring) { cx += x / ring.length; cy += y / ring.length; }
    return hash01((Math.floor(cx / 380) * 7919) ^ (Math.floor(cy / 380) * 104729) ^ 0x6e62, this.seed);
  }

  /** Which of the family's elevations this deed wears (stable per deed). */
  private variantOf(fk: string, seedK: number): string {
    const n = Math.floor(hash01(seedK ^ 0x7a11, 3) * (1 + (VARIANTS[fk.split("#")[0]]?.length ?? 3)));
    const key = n ? `${fk}#${n}` : fk;
    return this.families[key] ? key : fk;
  }

  /** One volume: walls in its family, a roof, and its trim. */
  private addVolume(ring: P2[], z0: number, z1: number, famKey: string, tint: number[], bbl: string, crown: boolean, plant: boolean, seedK: number, shop = false, pitched = false, cls = "", year = 0, ov?: VolumeOv, hip = false, quad?: P2[]) {
    const fam = this.families[famKey];
    if (bbl && !this.sandbox) { let l = this.volLog.get(bbl); if (!l) this.volLog.set(bbl, (l = [])); l.push({ r: ring, z0, z1 }); }
    if (ringArea(ring) < 0) ring = ring.slice().reverse();     // counter-clockwise: outward normals
    // THE MANSARD. A Second Empire walk-up finishes its top storey as a steep
    // slate roof with dormers rather than a wall — the "French flat" of the
    // 1860s-1900s. The walls stop a storey short and the cornice sits there.
    let ringC = [0, 0];
    for (const [x, y] of ring) { ringC[0] += x / ring.length; ringC[1] += y / ring.length; }
    let rad = 0; for (const [x, y] of ring) rad += Math.hypot(x - ringC[0], y - ringC[1]) / ring.length;
    // the player's mansard is slate over masonry (the desk offers it on
    // nothing else; an old design that asked for it on glass draws flat)
    const mans = ov?.roof ? ov.roof === "mansard" && fam.masonry && crown && rad > 4 && z1 - z0 > 6
      : crown && plant && !pitched && year > 1855 && year < 1915 && rad > 5
      && (famKey === "brick" || famKey === "buff" || famKey === "brownstone" || famKey === "stone" || famKey === "castiron")
      && z1 - z0 > 9 && z1 < 34 && hash01(seedK ^ 0x3a5, 7) < 0.4;
    const zw = mans ? z1 - fam.floorH * 0.95 : z1;            // where the walls stop
    const style: ArchStyle = styleOf(famKey, year, z1);
    // THE FRONT'S DEPTH: the player's choice, or what a building of the new
    // century on this street does (streetDepth); undefined keeps the period's
    const depth = ov?.depth ?? streetDepth(famKey, cls, year, seedK);
    // and what the player added on top of it (BuildingDesign.depthAdd)
    const adds = ov?.depthAdd ?? [];
    // THE SECOND MATERIAL (BuildingDesign.second): the player's, or what a
    // building of the new century on this street does (streetSecond)
    const second0 = ov?.noSecond ? undefined : ov?.second ?? (ov?.paint ? undefined : streetSecond(famKey, cls, year, seedK, depth));
    const second = second0 && this.families[second0.facade] && !fam.glass && baseOf(second0.facade) !== baseOf(famKey)
      && (second0.at !== "top" || (zw - z0) / fam.floorH >= 4) ? second0 : undefined;
    // the owner's paint: a scheme per deed, only on the building's own
    // elevation (a shop storey and a lobby keep theirs), and never over a
    // design the player chose from a swatch
    const livery = ov?.paint ? null : liveryFor(famKey, seedK);
    if (bbl && z0 < 0.5 && !this.sandbox) this.looks.set(bbl, `${ov?.variant ?? this.variantOf(famKey, seedK)}|${tint.join(",")}|${livery?.key ?? "-"}`);
    // THE WINDOWS' OWN STONE (SKYLINE_LOOK_PLAN round 21): every punched
    // window gets a real sill under it, and on a masonry front a lintel or a
    // hood over it, standing proud of the wall where the texture paints the
    // opening, so each storey throws a row of little shadows. Collected while
    // the walls are laid and drawn with the trim once its paint is chosen.
    const relief: { a: P2; u: P2; n: P2; t0: number; t1: number; z: number; h: number; out: number; v?: boolean; col?: number[] }[] = [];
    // THE BASE COURSE. Where a wall meets the pavement it stands on a course
    // of something harder than itself: granite or limestone under a masonry
    // front, a concrete upstand under a panel or a frame house. A darker or
    // paler band a few centimetres proud, the run's whole length, so the
    // building sits on the street instead of growing out of it.
    const baseCol = (() => {
      const r = hash01(seedK ^ 0xba5e, 3);
      const lin = famKey === "brownstone" ? [0.2, 0.12, 0.09] : fam.masonry ? (r < 0.55 ? [0.3, 0.3, 0.29] : [0.58, 0.54, 0.47]) : [0.46, 0.45, 0.42];
      return lin.map((c, i) => c / TRIM_LIN[i]);
    })();
        const walls = (fk0: string, za: number, zb: number, vOff: number, tn: number[], rr: P2[] = ring) => {
      const fk = fk0.includes("#") || fk0.includes("@") ? fk0 : fk0 === famKey && ov?.variant ? ov.variant : this.variantOf(fk0, seedK);
      const own = fk0 === famKey || fk0.split("#")[0].split("@")[0] === famKey;
      // the player's chosen depth replaces the period's relief on the building's own walls
      const f0 = own && depth ? withDepth(this.families[fk], depth) : this.families[fk];
      const f = own && adds.includes("bands") ? { ...f0, bands: true } : f0;
      const wallName = "w:" + fk;
      const W = this.buf(wallName);
      // the derived top wears the building's own paint
      // the second material carries on up through the building's own top
      // storey (an attic or a plant screen), so a stripe or a corner runs to the cornice
      W.painted(own ? livery : null, () => wallsOf(wallName, f, W, za, zb, vOff, tn, rr, own ? second : undefined));
    };
    // THE BODY AND ITS TOP (topSpec). From lo to the wall head, ending in an
    // attic storey on a masonry front of four floors or more, or a louvred
    // plant screen on a curtain wall or modern slab over 30 m. The top
    // storey keeps the body's floor grid, so its windows stand over the
    // windows below.
    let mainV = { lo: 0, vOff: 0 };
    const mainWalls = (lo: number, vOff = lo, rr: P2[] = ring) => {
      if (rr === ring) mainV = { lo, vOff };
      const n = Math.round((zw - vOff) / fh);
      const glassTop = fam.glass || style === "modernist" || style === "futurist" || style === "brutalist";
      const zt = vOff + (n - 1) * fh;
      const top = !crown || pitched || mans || n < 4 || zt - lo < 3 * fh || zw - zt < 0.6 * fh ? null
        : glassTop ? (zw > 30 ? "screen" : null)
        : fam.masonry && (style === "classical" || style === "chicago" || style === "deco" || style === "victorian" || style === "vernacular") ? "attic" : null;
      const main = ov?.variant ?? this.variantOf(famKey, seedK);
      // MECHANICAL FLOORS. A post-war tower is not one shaft of identical
      // storeys: every 15-25 floors the air handlers, water tanks and
      // elevator machinery take a whole storey (two on a supertall), and the
      // curtain wall there turns to louvres — the dark bands that divide a
      // Midtown slab into stacked blocks. Modern and glass towers over 100 m
      // only; a masonry tower hid its plant in the setbacks and the crown.
      // The band keeps the body's floor grid, so the windows above it stand
      // over the windows below. (Spacing per the usual service zoning of a
      // high-rise core: one plant floor serves 15-25 floors.)
      const head = top ? zt : zw;
      const bands: number[] = [];
      if (glassTop && crown && !pitched && zw > 100 && n >= 28) {
        const every = 16 + Math.floor(hash01(seedK ^ 0x5eed, 11) * 9);   // 16-24 storeys
        const tall = zw > 220 ? 2 : 1;
        for (let m = every; vOff + (m + tall + 6) * fh <= head; m += every + tall) {
          if (vOff + m * fh - lo < 4 * fh) continue;
          bands.push(m);
        }
        if (bands.length) {
          let z = lo;
          for (const m of bands) {
            const zb = vOff + m * fh, ze = zb + tall * fh;
            walls(famKey, z, zb, vOff, tint, rr);
            walls(`${main}@screen`, zb, ze, vOff, tint, rr);
            z = ze;
          }
          walls(famKey, z, head, vOff, tint, rr);
          this.feat("mechband", bbl);
        }
      }
      if (!bands.length) walls(famKey, lo, head, vOff, tint, rr);
      if (!top) return;
      walls(`${main}@${top}`, zt, zw, vOff, tint, rr);
      this.feat(top, bbl);
    };
    const wallsOf = (wallName: string, f: Family, W: Buf, za: number, zb: number, vOff: number, tn: number[], rr: P2[], sec?: BuildingDesign["second"]) => {
      const w0 = W.count;
      let uRun = 0;
      const canyon = this.canyonAt(ringC[0], ringC[1]);
      // THE SECOND MATERIAL: which bays of which run wear it. Whole bays, so
      // its windows keep the main front's rhythm; a vertical section stands
      // SEC_OUT proud of the wall with its own cheeks, a top section is flush
      // from a floor line up.
      const SEC_OUT = 0.22;
      const W2 = sec ? this.buf("w:" + sec.facade) : null, w2 = W2 ? W2.count : 0;
      const tops = sec?.at === "top";
      const nFl = Math.round((zw - vOff) / f.floorH);
      const zS = tops ? vOff + (nFl - (nFl >= 8 ? 2 : 1)) * f.floorH : Infinity;
      // one colour per material, the same on every building (it was drawn
      // per lot, so the same choice came out a different shade on each)
      const tAlt = TINTS[baseOf(sec?.facade ?? "")]?.[0] ?? [1, 1, 1];
      const baysOf = (i: number) => { const a = rr[i], b = rr[(i + 1) % rr.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return L < 0.05 ? 0 : Math.max(1, Math.round(L / f.bayW)); };
      // THE BAYS IT TAKES (owner, 2026-12-11: "often it will just not look
      // right"). Every rule is symmetric about the front's middle and leaves
      // the main material at both ends: a front under three bays keeps one
      // material (a corner rule used to turn it whole, so a narrow lot came
      // out all glass); stripes mirror from both ends (they ran off one end
      // on an even count); the centre is about a third, centred, with at
      // least a bay of the main wall each side.
      const altBay = (bays: number, k: number): boolean => {
        if (!sec || tops || k < 0 || k >= bays || bays < 3) return false;
        if (sec.at === "corners") return k === 0 || k === bays - 1;
        if (sec.at === "stripes") return Math.min(k, bays - 1 - k) % 2 === 1;
        let c = Math.max(1, Math.round(bays / 3));
        if ((bays - c) % 2) c = c > 1 && (c + 1) / bays > 0.45 ? c - 1 : c + 1;
        const k0 = (bays - c) / 2;
        return k >= k0 && k < k0 + c;
      };
      for (let i = 0; i < rr.length; i++) {
        const a = rr[i], b = rr[(i + 1) % rr.length];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const L = Math.hypot(dx, dy);
        if (L < 0.05) continue;
        const n = [dy / L, -dx / L, 0];
        // A WALL THAT FACES A WALL is in shade all day: a light well, an
        // alley, a courtyard. Probe out from the middle of the wall.
        const close = bbl ? this.facing(a, b, n) : 1;
        const tE = close < 1 ? [tn[0] * close, tn[1] * close, tn[2] * close] : tn;
        W.aoH = za < 0.5 ? canyon * (close < 1 ? 1.4 : 1) : 3.5;
        // whole bays per run, so every corner falls between two windows
        const bays = Math.max(1, Math.round(L / f.bayW));
        const u0 = uRun, u1 = uRun + bays;
        uRun = u1;
        const v0 = (za - vOff) / f.floorH, v1 = (zb - vOff) / f.floorH;
        const bwR = L / bays, ux0 = dx / L, uy0 = dy / L;
        const isAlt = (k: number) => altBay(bays, k);
        // the main wall stops where a top section starts
        const zm = Math.min(zb, zS), vm = (zm - vOff) / f.floorH;
        // LOGGIAS: alternate inner bays open, from the first upper floor to a
        // storey below the top, as rooms of open air set into the wall
        const fh0 = f.floorH;
        const mA = Math.max(za < 0.5 ? 1 : 0, Math.ceil((za - vOff) / fh0 - 1e-6)), mB = Math.floor((zm - vOff) / fh0 + 1e-6) - 2;
        // a loggia is a room wide: on a front of narrow bays it takes two or three
        const G = bwR >= 2.4 ? 1 : bwR >= 1.2 ? 2 : 3;
        const logRun = !!f.loggia && zw <= 80 && bays >= 3 * G && mB >= mA;
        // solid and open spans of G bays in turn, solid at both ends
        const logAt = (k: number) => { const j = Math.floor(k / G); return logRun && j % 2 === 1 && (j + 2) * G <= bays ? j * G : -1; };
        const isLog = (k: number) => { const s0 = logAt(k); if (s0 < 0) return false; for (let q = s0; q < s0 + G; q++) if (isAlt(q)) return false; return true; };
        if ((!sec || tops) && !logRun) {
          if (zm > za + 0.01) W.quad([a[0], a[1], za], [b[0], b[1], za], [b[0], b[1], zm], [a[0], a[1], zm], n,
            [[u0, v0], [u1, v0], [u1, vm], [u0, vm]], tE);
        }
        const altT = W2 ? [tAlt[0] * (tE[0] / (tn[0] || 1)), tAlt[1] * (tE[1] / (tn[1] || 1)), tAlt[2] * (tE[2] / (tn[2] || 1))] : tE;
        if (W2) W2.aoH = W.aoH;
        if (W2 && tops && zb > zS + 0.01) {
          const zc = Math.max(za, zS), vc = (zc - vOff) / f.floorH;
          W2.quad([a[0], a[1], zc], [b[0], b[1], zc], [b[0], b[1], zb], [a[0], a[1], zb], n, [[u0, vc], [u1, vc], [u1, v1], [u0, v1]], altT);
        }
        if (W2 && !tops) {
          const P = (t: number, o: number, z: number) => [a[0] + ux0 * t + n[0] * o, a[1] + uy0 * t + n[1] * o, z];
          const prevAlt = altBay(baysOf((i - 1 + rr.length) % rr.length), baysOf((i - 1 + rr.length) % rr.length) - 1);
          const nextAlt = altBay(baysOf((i + 1) % rr.length), 0);
          for (let k0 = 0; k0 < bays;) {
            const alt = isAlt(k0);
            let k1 = k0 + 1; while (k1 < bays && isAlt(k1) === alt) k1++;
            const tA = k0 * bwR, tB = k1 * bwR, ua = u0 + k0, ub = u0 + k1;
            if (!alt) {
              if (!logRun) W.quad(P(tA, 0, za), P(tB, 0, za), P(tB, 0, zb), P(tA, 0, zb), n, [[ua, v0], [ub, v0], [ub, v1], [ua, v1]], tE);
            } else {
              const o = SEC_OUT, dU = o / bwR;
              // at a corner where the next front's section turns too, run
              // out to meet it; anywhere else close the side with a cheek
              const meetA = k0 === 0 && prevAlt, meetB = k1 === bays && nextAlt;
              const sA = meetA ? tA - o : tA, sB = meetB ? tB + o : tB;
              const va = meetA ? ua - dU : ua, vb = meetB ? ub + dU : ub;
              W2.quad(P(sA, o, za), P(sB, o, za), P(sB, o, zb), P(sA, o, zb), n, [[va, v0], [vb, v0], [vb, v1], [va, v1]], altT);
              if (!meetA) W2.quad(P(tA, 0, za), P(tA, o, za), P(tA, o, zb), P(tA, 0, zb), [-ux0, -uy0, 0], [[ua - dU, v0], [ua, v0], [ua, v1], [ua - dU, v1]], altT);
              if (!meetB) W2.quad(P(tB, o, za), P(tB, 0, za), P(tB, 0, zb), P(tB, o, zb), [ux0, uy0, 0], [[ub, v0], [ub + dU, v0], [ub + dU, v1], [ub, v1]], altT);
              const dV = o / f.floorH;
              W2.quad(P(sA, o, zb), P(sB, o, zb), P(sB, 0, zb), P(sA, 0, zb), [0, 0, 1], [[va, v1 - dV], [vb, v1 - dV], [vb, v1], [va, v1]], altT);
              if (za > 0.3) W2.quad(P(sA, 0, za), P(sB, 0, za), P(sB, o, za), P(sA, o, za), [0, 0, -1], [[va, v0], [vb, v0], [vb, v0 + dV], [va, v0 + dV]], altT);
            }
            k0 = k1;
          }
        }
        if (logRun) {
          const P = (t: number, o: number, z: number) => [a[0] + ux0 * t + n[0] * o, a[1] + uy0 * t + n[1] * o, z];
          const V = (z: number) => (z - vOff) / fh0;
          const zL0 = vOff + mA * fh0, zL1 = vOff + (mB + 1) * fh0;
          const D = Math.min(1.6, 0.45 * bwR), RAIL = 1.05, BEAM = 0.3;
          const pw = Math.max(0.06, Math.min(0.12, f.win.x0 * 0.8));
          const sh = (k: number) => [tE[0] * k, tE[1] * k, tE[2] * k];
          const tBack = sh(0.46), tCheek = sh(0.56), tFloor = sh(0.72), tCeil = sh(0.4);
          // the plain wall between one storey's windows and the next's (the
          // texture's spandrel band), for the parts of a loggia that have no window
          const band = (m: number): [number, number] => [m - f.win.y0 + 0.02, m + 1 - f.win.y1 - 0.02];
          const plain = (tA: number, tB: number, zA: number, zB: number, m: number, uA: number, uB: number) => {
            const [b0, b1] = band(m), s0 = zA - (vOff + m * fh0 - BEAM), s1 = zB - (vOff + m * fh0 - BEAM), span = RAIL + BEAM;
            const vA = b0 + (b1 - b0) * s0 / span, vB = b0 + (b1 - b0) * s1 / span;
            W.quad(P(tA, 0, zA), P(tB, 0, zA), P(tB, 0, zB), P(tA, 0, zB), n, [[uA, vA], [uB, vA], [uB, vB], [uA, vB]], tE);
          };
          for (let k0 = 0; k0 < bays;) {
            if (isAlt(k0)) { k0++; continue; }
            if (!isLog(k0)) {
              let k1 = k0 + 1; while (k1 < bays && !isAlt(k1) && !isLog(k1)) k1++;
              const tA = k0 * bwR, tB = k1 * bwR;
              W.quad(P(tA, 0, za), P(tB, 0, za), P(tB, 0, zm), P(tA, 0, zm), n, [[u0 + k0, v0], [u0 + k1, v0], [u0 + k1, vm], [u0 + k0, vm]], tE);
              k0 = k1; continue;
            }
            const k = k0, uk = u0 + k, tA = k * bwR, tB = (k + G) * bwR, tI = (k + pw) * bwR, tJ = (k + G - pw) * bwR;
            const quadAt = (z0: number, z1: number, ta: number, tb: number, ua: number, ub: number) =>
              W.quad(P(ta, 0, z0), P(tb, 0, z0), P(tb, 0, z1), P(ta, 0, z1), n, [[ua, V(z0)], [ub, V(z0)], [ub, V(z1)], [ua, V(z1)]], tE);
            // the wall under and over the open storeys, and the slim piers each side
            if (zL0 > za + 0.01) quadAt(za, zL0, tA, tB, uk, uk + G);
            if (zm > zL1 + 0.01) quadAt(zL1, zm, tA, tB, uk, uk + G);
            quadAt(zL0, zL1, tA, tI, uk, uk + pw);
            quadAt(zL0, zL1, tJ, tB, uk + G - pw, uk + G);
            // the room's own surfaces: a sliver of plain wall under the
            // window's sill and over the storey's band course, nearly one colour
            const pA = uk + 0.3, pB = uk + 0.7, plainLo = 1 - f.win.y1 - 0.12 > 0.04;
            for (let m = mA; m <= mB + 1; m++) {
              const zf = vOff + m * fh0;
              // the parapet under the opening and the beam over the one below
              const zA = Math.max(zL0, zf - BEAM), zB = Math.min(zL1, zf + RAIL);
              if (zB > zA + 0.01) plain(tI, tJ, zA, zB, m, uk + pw, uk + G - pw);
              if (m > mB) break;
              const zo = zf + RAIL, zc = zf + fh0 - BEAM;
              const p0 = plainLo ? m + 0.08 : m + 1 - f.win.y0 + 0.02, p1 = plainLo ? m + 1 - f.win.y1 - 0.04 : m + 1 - f.win.y0 + 0.05;
              // the room's back wall, with its window, in the shade of the loggia
              W.quad(P(tI, -D, zf), P(tJ, -D, zf), P(tJ, -D, zc), P(tI, -D, zc), n, [[uk + pw, V(zf)], [uk + G - pw, V(zf)], [uk + G - pw, V(zc)], [uk + pw, V(zc)]], tBack);
              // its sides
              W.quad(P(tI, 0, zf), P(tI, -D, zf), P(tI, -D, zc), P(tI, 0, zc), [ux0, uy0, 0], [[pA, p0], [pB, p0], [pB, p1], [pA, p1]], tCheek);
              W.quad(P(tJ, -D, zf), P(tJ, 0, zf), P(tJ, 0, zc), P(tJ, -D, zc), [-ux0, -uy0, 0], [[pA, p0], [pB, p0], [pB, p1], [pA, p1]], tCheek);
              // the floor behind the parapet, the parapet's coping, the ceiling
              W.quad(P(tI, -0.15, zf + 0.02), P(tJ, -0.15, zf + 0.02), P(tJ, -D, zf + 0.02), P(tI, -D, zf + 0.02), [0, 0, 1], [[pA, p0], [pB, p0], [pB, p1], [pA, p1]], tFloor);
              W.quad(P(tI, 0, zo), P(tJ, 0, zo), P(tJ, -0.15, zo), P(tI, -0.15, zo), [0, 0, 1], [[pA, p0], [pB, p0], [pB, p1], [pA, p1]], tE);
              W.quad(P(tI, -D, zc), P(tJ, -D, zc), P(tJ, 0, zc), P(tI, 0, zc), [0, 0, -1], [[pA, p0], [pB, p0], [pB, p1], [pA, p1]], tCeil);
              // the parapet's inner face, seen from above
              W.quad(P(tJ, -0.15, zf), P(tI, -0.15, zf), P(tI, -0.15, zo), P(tJ, -0.15, zo), [-n[0], -n[1], 0], [[pA, p0], [pB, p0], [pB, p1], [pA, p1]], tCheek);
            }
            k0 += G;
          }
        }
        // PIERS THAT STAND OUT (graphics pass, Dec 2026: "more 3d depth on
        // their facade"). A deco tower, a stripped-classical courthouse, a
        // Sullivan front: the pier between the bays is a real thing a foot
        // proud of the spandrels, so the wall shades in vertical stripes as
        // the sun comes round and its edge breaks the silhouette. Laid on the
        // inner bay lines of the run (a corner keeps its own edge) for the run's
        // whole height: the painted pier as the front face, two sides and a
        // cap, four quads a bay whatever the height — cheap where the windows
        // would not be.
        // THE FLOOR LINE AS A LEDGE. The stone band or corbelled brick
        // course facadeDetail paints at the foot of every storey stands out
        // as a real ledge, the painted band its front, with a lit top: a
        // horizontal shadow line every floor as the sun climbs. Run a little
        // past each end, so two walls' ledges meet round a corner.
        if (f.belt) {
          const [b0, b1, out] = f.belt, ux = dx / L, uy = dy / L;
          const P = (t: number, o: number, z: number) => [a[0] + ux * t + n[0] * o, a[1] + uy * t + n[1] * o, z];
          for (let k0 = 0; k0 < bays;) {
            if (isAlt(k0)) { k0++; continue; }
            let k1 = k0 + 1; while (k1 < bays && !isAlt(k1)) k1++;
            const t0 = k0 === 0 ? -out : k0 * bwR, t1 = k1 === bays ? L + out : k1 * bwR, ua = u0 + t0 / bwR, ub = u0 + t1 / bwR;
            for (let m = Math.ceil(v0 - b0); m + b1 <= v1; m++) {
              const z0 = vOff + (m + b0) * f.floorH, z1 = vOff + (m + b1) * f.floorH;
              if (z0 < za + 0.3 || z1 > zS) continue;
              const va = m + b0, vb = m + b1;
              W.quad(P(t0, out, z0), P(t1, out, z0), P(t1, out, z1), P(t0, out, z1), n, [[ua, va], [ub, va], [ub, vb], [ua, vb]], tE);
              W.quad(P(t0, out, z1), P(t1, out, z1), P(t1, 0, z1), P(t0, 0, z1), [0, 0, 1], [[ua, vb - 0.01], [ub, vb - 0.01], [ub, vb], [ua, vb]], tE);
            }
            k0 = k1;
          }
        }
        if (f.pier && bays >= 2 && Math.min(zb, zS) - za > 1) {
          const [hw, out] = f.pier, bw = L / bays, ux = dx / L, uy = dy / L;
          const P = (t: number, o: number, z: number) => [a[0] + ux * t + n[0] * o, a[1] + uy * t + n[1] * o, z];
          const dU = Math.min(hw, out / bw) * 0.5, dV = out / f.floorH;
          const zb = Math.min(zm, zS), v1 = (zb - vOff) / f.floorH;
          for (let k = 1; k < bays; k++) {
            if (isAlt(k - 1) || isAlt(k)) continue;
            const tL = (k - hw) * bw, tR = (k + hw) * bw, uL = u0 + k - hw, uR = u0 + k + hw;
            W.quad(P(tL, out, za), P(tR, out, za), P(tR, out, zb), P(tL, out, zb), n, [[uL, v0], [uR, v0], [uR, v1], [uL, v1]], tE);
            W.quad(P(tL, 0, za), P(tL, out, za), P(tL, out, zb), P(tL, 0, zb), [-ux, -uy, 0], [[uL, v0], [uL + dU, v0], [uL + dU, v1], [uL, v1]], tE);
            W.quad(P(tR, out, za), P(tR, 0, za), P(tR, 0, zb), P(tR, out, zb), [ux, uy, 0], [[uR - dU, v0], [uR, v0], [uR, v1], [uR - dU, v1]], tE);
            W.quad(P(tL, out, zb), P(tR, out, zb), P(tR, 0, zb), P(tL, 0, zb), [0, 0, 1], [[uL, v1 - dV], [uR, v1 - dV], [uR, v1], [uL, v1]], tE);
          }
        }
        if (za < 0.5 && bbl && !f.glass && !NO_BASE.has(f.key.split(/[#@]/)[0]) && zb - za > 2) {
          const out = f.masonry ? 0.06 : 0.04, u: P2 = [dx / L, dy / L];
          // no higher than the ground storey's sills
          const sill = vOff + (Math.floor(v0) + 1 - f.win.y1) * f.floorH - za - 0.06;
          const h = Math.min(f.masonry ? 0.8 : 0.45, sill);
          if (h > 0.2) relief.push({ a, u, n: [n[0], n[1]], t0: -out, t1: L + out, z: za, h, out, col: baseCol });
        }
        // FLOOR BANDS (BuildingDesign.depth): the slab edge run out past the
        // wall as a white ledge at every floor, the 2010s apartment block's
        // stripes. Drawn with the sills, in the trim.
        if (f.bands && L >= 1.5) {
          const u: P2 = [dx / L, dy / L];
          for (let m = Math.ceil(v0); vOff + m * f.floorH < zb - 0.5; m++) {
            const z = vOff + m * f.floorH - 0.18;
            if (z < za + 0.5) continue;
            // over a proud second-material section the ledge steps out with it
            for (let k0 = 0; k0 < bays;) {
              const alt = isAlt(k0);
              let k1 = k0 + 1; while (k1 < bays && isAlt(k1) === alt) k1++;
              const out = alt ? 0.22 + SEC_OUT : 0.22;
              relief.push({ a, u, n: [n[0], n[1]], t0: k0 === 0 ? -out : k0 * bwR, t1: k1 === bays ? L + out : k1 * bwR, z, h: 0.36, out });
              k0 = k1;
            }
          }
        }
        // THE SUNSHADE. A streamline eyebrow or a 1950s brise-soleil: a thin
        // ledge just over each storey's windows, the run's whole length,
        // throwing a band of shade down the glass under it. Drawn with the
        // sills (front and top), so it takes the trim's paint.
        if (f.brow && zw <= 60 && L >= 1.5 && hash01(seedK ^ 0xb40e, 3) < f.brow[0]) {
          const u: P2 = [dx / L, dy / L];
          for (let m = Math.floor(v0); m < v1; m++) {
            const zt = vOff + (m + 1 - f.win.y0) * f.floorH + 0.04;
            if (zt < za + 0.5 || zt + 0.12 > zb - 0.05) continue;
            relief.push({ a, u, n: [n[0], n[1]], t0: 0, t1: L, z: zt, h: 0.12, out: f.brow[1] });
          }
        }
        // THE POP-OUT FRAME. A 2010s panel front hangs a box frame round some
        // of its windows, a foot or more proud: head, sill and two cheeks,
        // following the stagger the texture paints the windows with. One
        // colour a building: the frame's dark metal, white, or weathering
        // steel.
        if (f.pop && zw <= 60 && L >= 1.5) {
          const [share, out] = f.pop, bw = L / bays, u: P2 = [dx / L, dy / L];
          const pc = hash01(seedK ^ 0x90b, 5);
          const lin = pc < 0.55 ? new THREE.Color(f.frameCol) : pc < 0.8 ? new THREE.Color(0.86, 0.86, 0.84) : new THREE.Color(0.34, 0.15, 0.07);
          const col = [lin.r / TRIM_LIN[0], lin.g / TRIM_LIN[1], lin.b / TRIM_LIN[2]];
          const th = 0.09;
          for (let m = Math.floor(v0); m < v1; m++) {
            const zs = vOff + (m + 1 - f.win.y1) * f.floorH, zt = vOff + (m + 1 - f.win.y0) * f.floorH;
            if (zs < za + 0.3 || zt + th > zb - 0.05 || zt > zS) continue;
            const by = ((m % 2) + 2) % 2;
            for (let k = 0; k < bays; k++) {
              if (isAlt(k) || isLog(k)) continue;
              if (hash01((seedK ^ 0x90c) + (u0 + k) * 131 + m * 7919, 3) >= share) continue;
              const bx = ((u0 + k) % 2 + 2) % 2;
              const j = Math.max(-f.win.x0 + 0.03, Math.min(1 - f.win.x1 - 0.03, [-1, 0.6, 0.3, -0.8][bx + 2 * by] * f.jit));
              const tA = (k + f.win.x0 + j) * bw - th, tB = (k + f.win.x1 + j) * bw + th;
              relief.push({ a, u, n: [n[0], n[1]], t0: tA, t1: tB, z: zt, h: th, out, col });
              relief.push({ a, u, n: [n[0], n[1]], t0: tA, t1: tB, z: zs - th, h: th, out, col });
              relief.push({ a, u, n: [n[0], n[1]], t0: tA, t1: tA + th, z: zs, h: zt - zs, out, col, v: true });
              relief.push({ a, u, n: [n[0], n[1]], t0: tB - th, t1: tB, z: zs, h: zt - zs, out, col, v: true });
            }
          }
        }
        // the sills and lintels of this run, a storey at a time, only for
        // whole windows inside it; up to 60 m, past which they are too small
        // to see from any camera the game uses
        if (f.punched && zw <= 60 && L >= 1.5) {
          const bw = L / bays, ww = (f.win.x1 - f.win.x0) * bw;
          const u: P2 = [dx / L, dy / L];
          const arch = f.winStyle === "arch" || f.winStyle === "segment" || f.winStyle === "pointed";
          const lin = f.masonry && !arch && f.lintel !== "none" && f.lintel !== undefined;
          const hood = f.lintel === "hood" || f.lintel === "pediment";
          for (let m = Math.floor(v0); m < v1; m++) {
            const zs = vOff + (m + 1 - f.win.y1) * f.floorH, zt = vOff + (m + 1 - f.win.y0) * f.floorH;
            if (zs < za + 0.2 || zt > zb - 0.1 || zt > zS) continue;
            for (let k = 0; k < bays; k++) {
              if (isAlt(k) || isLog(k)) continue;
              const tc = (k + (f.win.x0 + f.win.x1) / 2) * bw;
              relief.push({ a, u, n: [n[0], n[1]], t0: tc - ww / 2 - 0.12, t1: tc + ww / 2 + 0.12, z: zs - 0.09, h: 0.09, out: f.masonry ? 0.11 : 0.07 });
              if (lin) relief.push({ a, u, n: [n[0], n[1]], t0: tc - ww / 2 - (hood ? 0.2 : 0.1), t1: tc + ww / 2 + (hood ? 0.2 : 0.1), z: zt, h: hood ? 0.24 : 0.18, out: hood ? 0.15 : 0.07 });
            }
          }
        }
      }
      W.aoH = 3.5;
      this.note(bbl, wallName, w0);
      if (W2) { W2.aoH = 3.5; this.note(bbl, "w:" + sec!.facade, w2); }
    };
    // ---- what hangs on the street front ------------------------------------
    // Fire escapes zig-zag down the old brick walk-ups, on the longest wall,
    // which is the street front far more often than not. (Balconies are laid
    // with the trim, once the floor grid is known: this.balconies.)
    if (cls === "multifamily" && z0 < 0.5 && plant) {
      let li = 0, ll = -1;
      for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; li = i; } }
      const A = ring[li], B = ring[(li + 1) % ring.length];
      const ux = (B[0] - A[0]) / ll, uy = (B[1] - A[1]) / ll, nx = uy, ny = -ux;
      const rot = Math.atan2(uy, ux);
      const f = this.families[famKey];
      const floors = Math.floor((z1 - z0) / f.floorH);
      const roll = (seedK % 1000) / 1000;
      if (WALKUP.has(famKey) && z1 > 8 && z1 < 34 && ll > 7 && roll < 0.6) {
        const t = ll * (0.3 + 0.4 * ((seedK >> 3) % 100) / 100);
        for (let fl = 1; fl < floors; fl++) {
          this.putInst("fesc", A[0] + ux * t + nx * 0.6, A[1] + uy * t + ny * 0.6, z0 + fl * f.floorH + 0.05, 1, rot + (fl % 2 ? Math.PI : 0), bbl, undefined, f.floorH / 3.2);
        }
      }
    }
    if (z0 < 0.5 && bbl) this.contactShadow(ring, bbl, z1);
    const fh = fam.floorH;
    let baseH = 0;                                           // a rusticated base storey's height, if it has one
    // A trading ground floor is its own storey: display glass under awnings,
    // the upper floors' windows starting above it.
    const shopH = this.families.shop.floorH;
    // THE MODERNIST GROUND FLOOR. The International Style lifted its slab
    // off the street on columns — pilotis — and set the lobby glass back
    // behind them, so the tower floats over a shaded colonnade.
    // THE PLAYER'S BASE (BuildingDesign.base) takes the place of the period's
    // choice below; a trading ground floor keeps its shops whatever is asked,
    // except behind an arcade, and a base needs the storeys to stand under.
    const want = z0 < 0.5 && !(shop && ov?.base !== "arcade") ? ov?.base : undefined;
    const pil = z0 < 0.5 && ring.length <= 12 && !shop && (want === "columns" ? zw > 8
      : !want && style === "modernist" && zw > 14 && hash01(seedK ^ 0x9111, 3) < (zw > 36 ? 0.5 : 0.3)) ? insetRing(ring, 2.6) : null;
    if (pil && Math.abs(ringArea(pil)) > 0.35 * Math.abs(ringArea(ring)) && pil.every(([x, y]) => PolyGrid.inRing(ring, x, y))) {
      const lh = zw > 36 ? this.families.lobby.floorH : Math.min(6, fam.floorH * 1.5);
      walls("lobby", z0, lh, 0, [1, 1, 1], pil);
      mainWalls(lh);
      this.soffit(ring, pil, lh, bbl, [0.86, 0.86, 0.84]); this.feat("pilotis", bbl);
      this.colonnade(ring, 0.55, 6.5, lh, "piloti", bbl);
    } else if (want === "arcade" ? zw > 7.5 : !want && style === "spanish" && shop && z0 < 0.5 && zw > 7.5) {
      // the Spanish Revival shop row trades behind an arcade
      const ah = this.families.arcade.floorH;
      walls("arcade", z0, ah, 0, [1, 1, 1]); this.feat("arcade", bbl);
      mainWalls(ah);
    } else if (!want && shop && z0 < 0.5 && zw > shopH + 2.5) {
      walls("shop", z0, shopH, 0, [1, 1, 1]);
      mainWalls(shopH);
      if (bbl) this.shopBays(ring, bbl, seedK, shopH, famKey);
    } else if (want === "lobby" ? zw > this.families.lobby.floorH + 2.5 : !want && TOWER_FAMS.has(famKey) && z0 < 0.5 && zw > 36) {
      // a tower stands on a double-height glass lobby
      const lh = this.families.lobby.floorH;
      walls("lobby", z0, lh, 0, [1, 1, 1]);
      mainWalls(lh);
      if (bbl) this.entrance(ring, bbl, famKey, cls, seedK, z1, true);
    } else if (want === "stone" ? zw > this.families.rustic.floorH + 2.5 : !want && z0 < 0.5 && zw > 16 && hash01(seedK ^ 0x5b5, 3) < (RUSTIC_BASE[famKey] ?? 0)) {
      // A STONE FRONT STANDS ON A RUSTICATED BASE: the ground storey in long
      // channelled blocks with round-headed openings, the string course over
      // it, the elevation proper above — Beaux-Arts, Romanesque, deco.
      // a base the player asked for is plain dressed stone, not a random batch
      const fb = baseOf(famKey);
      const rv = fb === "romanesque" ? "rustic#2" : fb === "deco" || fb === "decobrick" ? "rustic#1" : want === "stone" ? "rustic" : this.variantOf("rustic", seedK);
      baseH = this.families.rustic.floorH;
      walls(rv, z0, baseH, 0, tint);
      mainWalls(baseH);
      if (bbl) this.entrance(ring, bbl, famKey, cls, seedK, z1, false);
    } else {
      mainWalls(z0, 0);
      if (bbl && z0 < 0.5) this.streetDress(ring, bbl, famKey, cls, seedK, z1);
      if (bbl && z0 < 0.5) this.entrance(ring, bbl, famKey, cls, seedK, z1, false);
      // BAY WINDOWS. A row house's front is not a flat wall: the brownstone
      // and the Victorian brick row push a canted bay out over the area,
      // one to a house beside the stoop, ground to cornice.
      if (bbl && z0 < 0.5 && plant && !mans && cls === "multifamily" && zw > 6 && zw <= 22 && hash01(seedK ^ 0xba1, 3) < (BAY_P[famKey] ?? 0)) {
        this.bayWindows(ring, bbl, famKey, seedK, zw, tint, livery, ov);
      }
    }

    // roof
    const R = this.buf("roof");
    const r0 = R.count;
    // a mansard the player named is slate, now and then copper gone green
    // (it took a pitched roof's tone, which is as often terracotta tile)
    const rc = mans && ov?.roof === "mansard" ? (() => { const r = hash01(seedK ^ 0x3a6, 7); return r < 0.7 ? [0.42, 0.43, 0.47] : r < 0.88 ? [0.33, 0.34, 0.37] : [0.5, 0.68, 0.6]; })()
      : roofTone(famKey, cls, pitched || mans, seedK);
    // the long side of a four-sided footprint, for the gable, hip and sawtooth
    const longSide = () => {
      let li = 0, ll = -1;
      for (let i = 0; i < 4; i++) { const a = ring[i], b = ring[(i + 1) % 4]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; li = i; } }
      return { A: ring[li], B: ring[(li + 1) % 4], C: ring[(li + 2) % 4], D: ring[(li + 3) % 4], ll };
    };
    // a SAWTOOTH: a factory roof of north lights, a pitch of sheet and a
    // vertical strip of glass, repeated down the long side. Rectangles only.
    let saw = false;
    if (crown && plant && ring.length === 4 && (ov?.roof === "sawtooth" ? Math.abs(ringArea(ring)) > 120
      : !ov?.roof && famKey === "industrial" && z1 < 18 && Math.abs(ringArea(ring)) > 450 && hash01(seedK ^ 0x5a3, 11) < 0.55)) {
      const { A, B, C, D, ll } = longSide();
      const ad = [D[0] - A[0], D[1] - A[1]], bc = [C[0] - B[0], C[1] - B[1]];
      saw = Math.hypot(ad[0] - bc[0], ad[1] - bc[1]) < 1.0 && ll > (ov?.roof === "sawtooth" ? 8 : 16);
      if (saw) {
        const ux = (B[0] - A[0]) / ll, uy = (B[1] - A[1]) / ll;
        const P = (t: number, sv: number, z: number) => [A[0] + ux * t + ad[0] * sv, A[1] + uy * t + ad[1] * sv, z];
        const pitch = 7.5, hgt = 2.6;
        const Dk = this.buf("dark"); const d0 = Dk.count;
        for (let t0 = 0; t0 < ll - 0.5; t0 += pitch) {
          const t1 = Math.min(ll, t0 + pitch);
          R.face([P(t0, 0, z1), P(t0, 1, z1), P(t1, 1, z1 + hgt), P(t1, 0, z1 + hgt)], [-ux * 0.5, -uy * 0.5, 1], rc);
          Dk.face([P(t1, 0, z1), P(t1, 1, z1), P(t1, 1, z1 + hgt), P(t1, 0, z1 + hgt)], [ux, uy, 0], [0.8, 0.9, 1.0]);
          R.face([P(t0, 0, z1), P(t1, 0, z1), P(t1, 0, z1 + hgt)], [ad[1], -ad[0], 0], rc);
          R.face([P(t0, 1, z1), P(t1, 1, z1), P(t1, 1, z1 + hgt)], [-ad[1], ad[0], 0], rc);
        }
        this.note(bbl, "dark", d0);
      }
    }
    if (saw) {
      // drawn above
    } else if (mans) {
      // the mansard: steep slate from the cornice to an inset deck, dormers on it
      const k = Math.max(0.55, 1 - 1.4 / rad);
      const inner = ring.map(([x, y]) => [ringC[0] + (x - ringC[0]) * k, ringC[1] + (y - ringC[1]) * k] as P2);
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length], ai = inner[i], bi = inner[(i + 1) % ring.length];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.3) continue;
        R.face([[a[0], a[1], zw], [b[0], b[1], zw], [bi[0], bi[1], z1], [ai[0], ai[1], z1]], [(b[1] - a[1]) / L, -(b[0] - a[0]) / L, 0.35], rc);
        const n = Math.floor(L / 3.4);
        for (let j = 0; j < n; j++) {
          const t = (j + 0.5) / n;
          const ex = a[0] + (b[0] - a[0]) * t, ey = a[1] + (b[1] - a[1]) * t;
          const ix = ai[0] + (bi[0] - ai[0]) * t, iy = ai[1] + (bi[1] - ai[1]) * t;
          this.putInst("dormer", ex + (ix - ex) * 0.45, ey + (iy - ey) * 0.45, zw + 0.35, 1, Math.atan2(b[1] - a[1], b[0] - a[0]), bbl);
        }
      }
      let tris: number[][] = [];
      try { tris = THREE.ShapeUtils.triangulateShape(inner.map(([x, y]) => new THREE.Vector2(x, y)), []); } catch { tris = []; }
      for (const t of tris) R.tri([inner[t[0]][0], inner[t[0]][1], z1], [inner[t[1]][0], inner[t[1]][1], z1], [inner[t[2]][0], inner[t[2]][1], z1], [0, 0, 1], rc);
    } else if (pitched && ring.length === 4 && (hip || ov?.roof ? hip || ov!.roof === "hip"
      : famKey === "clapboard" ? hash01(seedK ^ 0x41b, 5) < 0.5 : hash01(seedK ^ 0x41b, 5) < 0.3)) {
      // A HIP: the same ridge, pulled in from both ends, every side a slope
      const { A, B, C, D, ll } = longSide();
      const short = Math.min(Math.hypot(C[0] - B[0], C[1] - B[1]), Math.hypot(A[0] - D[0], A[1] - D[1]));
      const rise = Math.min(4.0, short * 0.38);
      const M1 = [(B[0] + C[0]) / 2, (B[1] + C[1]) / 2], M2 = [(D[0] + A[0]) / 2, (D[1] + A[1]) / 2];
      const t = Math.min(0.45, (short / 2) / Math.max(ll, 1));
      const H1 = [M1[0] + (M2[0] - M1[0]) * t, M1[1] + (M2[1] - M1[1]) * t, z1 + rise];
      const H2 = [M2[0] + (M1[0] - M2[0]) * t, M2[1] + (M1[1] - M2[1]) * t, z1 + rise];
      R.face([[A[0], A[1], z1], [B[0], B[1], z1], H1, H2], [B[1] - A[1], -(B[0] - A[0]), 0.6], rc);
      R.face([[C[0], C[1], z1], [D[0], D[1], z1], H2, H1], [D[1] - C[1], -(D[0] - C[0]), 0.6], rc);
      R.face([[B[0], B[1], z1], [C[0], C[1], z1], H1], [C[1] - B[1], -(C[0] - B[0]), 0.6], rc);
      R.face([[D[0], D[1], z1], [A[0], A[1], z1], H2], [A[1] - D[1], -(A[0] - D[0]), 0.6], rc);
    } else if (pitched && ring.length === 4) {
      // A GABLE. The ridge runs the long way, a rafter's rise above the eaves;
      // the two gable ends are wall, in the building's own brick.
      let li = 0, ll = -1;
      for (let i = 0; i < 4; i++) { const a = ring[i], b = ring[(i + 1) % 4]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; li = i; } }
      const A = ring[li], B = ring[(li + 1) % 4], C = ring[(li + 2) % 4], D = ring[(li + 3) % 4];
      const short = Math.min(Math.hypot(C[0] - B[0], C[1] - B[1]), Math.hypot(A[0] - D[0], A[1] - D[1]));
      const out1 = [B[1] - A[1], -(B[0] - A[0]), 0.6], out2 = [D[1] - C[1], -(D[0] - C[0]), 0.6];
      const vk = ov?.variant ?? this.variantOf(famKey, seedK);
      const Wg = this.buf("w:" + vk);
      const g0 = Wg.count;
      const uvG = (p: number[]) => [(p[0] + p[1]) / fam.bayW * 0.7, p[2] / fam.floorH];
      const at = (p: P2, q: P2, f: number, z: number) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, z];
      if (ov?.roof === "gambrel") {
        // THE GAMBREL: two pitches a side, a steep lower one from the eaves
        // to a knee a fifth of the way in, then a shallow one to the ridge;
        // the barn's and the Dutch Colonial's roof, which buys a full upper
        // storey under it. The ends are wall, five-sided.
        const rise = Math.min(6.5, short * 0.55), knee = rise * 0.68;
        const Kb = at(B, C, 0.2, z1 + knee), M1 = at(B, C, 0.5, z1 + rise), Kc = at(B, C, 0.8, z1 + knee);
        const Kd = at(D, A, 0.2, z1 + knee), M2 = at(D, A, 0.5, z1 + rise), Ka = at(D, A, 0.8, z1 + knee);
        R.face([[A[0], A[1], z1], [B[0], B[1], z1], Kb, Ka], [out1[0], out1[1], 0.25], rc);
        R.face([Ka, Kb, M1, M2], [out1[0], out1[1], 1.6], rc);
        R.face([[C[0], C[1], z1], [D[0], D[1], z1], Kd, Kc], [out2[0], out2[1], 0.25], rc);
        R.face([Kc, Kd, M2, M1], [out2[0], out2[1], 1.6], rc);
        Wg.painted(livery, () => {
          Wg.face([[B[0], B[1], z1], [C[0], C[1], z1], Kc, M1, Kb], [C[1] - B[1], -(C[0] - B[0]), 0], tint, uvG);
          Wg.face([[D[0], D[1], z1], [A[0], A[1], z1], Ka, M2, Kd], [A[1] - D[1], -(A[0] - D[0]), 0], tint, uvG);
        });
      } else if (ov?.roof === "shed") {
        // THE SHED: one slope across the short way, high over the back wall
        // and low over the front; the walls run up under it
        // about ten degrees, the pitch a membrane or standing-seam shed is laid at
        const rise = Math.min(6.5, short * 0.18);
        const Cu = [C[0], C[1], z1 + rise], Du = [D[0], D[1], z1 + rise];
        R.face([[A[0], A[1], z1], [B[0], B[1], z1], Cu, Du], [out1[0] * 0.35, out1[1] * 0.35, 1], rc);
        Wg.painted(livery, () => {
          Wg.face([[C[0], C[1], z1], [D[0], D[1], z1], Du, Cu], [D[1] - C[1], -(D[0] - C[0]), 0], tint, uvG);
          Wg.face([[B[0], B[1], z1], [C[0], C[1], z1], Cu], [C[1] - B[1], -(C[0] - B[0]), 0], tint, uvG);
          Wg.face([[D[0], D[1], z1], [A[0], A[1], z1], Du], [A[1] - D[1], -(A[0] - D[0]), 0], tint, uvG);
        });
      } else {
        const rise = Math.min(4.5, short * 0.42);
        const M1 = [(B[0] + C[0]) / 2, (B[1] + C[1]) / 2, z1 + rise], M2 = [(D[0] + A[0]) / 2, (D[1] + A[1]) / 2, z1 + rise];
        R.face([[A[0], A[1], z1], [B[0], B[1], z1], M1, M2], out1, rc);
        R.face([[C[0], C[1], z1], [D[0], D[1], z1], M2, M1], out2, rc);
        Wg.painted(livery, () => {
          Wg.face([[B[0], B[1], z1], [C[0], C[1], z1], M1], [C[1] - B[1], -(C[0] - B[0]), 0], tint, uvG);
          Wg.face([[D[0], D[1], z1], [A[0], A[1], z1], M2], [A[1] - D[1], -(A[0] - D[0]), 0], tint, uvG);
        });
      }
      this.note(bbl, "w:" + vk, g0);
    } else if (pitched && quad && quad.length === 4 && ring.length > 4) {
      // A PITCHED ROOF OVER CUT OR ROUNDED CORNERS. The ridge is the uncut
      // outline's (a gable's the full length, a hip's pulled in); every wall
      // of the cut outline runs up from its eave to the nearest point of the
      // ridge, so the slopes close over the cut corners. A face that stands
      // upright is a gable end, in the building's own wall.
      const Q = ringArea(quad) < 0 ? quad.slice().reverse() : quad;
      let li = 0, ll = -1;
      for (let i = 0; i < 4; i++) { const a = Q[i], b = Q[(i + 1) % 4]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; li = i; } }
      const A = Q[li], B = Q[(li + 1) % 4], C = Q[(li + 2) % 4], D = Q[(li + 3) % 4];
      const short = Math.min(Math.hypot(C[0] - B[0], C[1] - B[1]), Math.hypot(A[0] - D[0], A[1] - D[1]));
      const isHip = hip || ov?.roof === "hip";
      const rise = isHip ? Math.min(4.0, short * 0.38) : Math.min(4.5, short * 0.42);
      const M1 = [(B[0] + C[0]) / 2, (B[1] + C[1]) / 2], M2 = [(D[0] + A[0]) / 2, (D[1] + A[1]) / 2];
      const tt = isHip ? Math.min(0.45, (short / 2) / Math.max(ll, 1)) : 0;
      const H1 = [M1[0] + (M2[0] - M1[0]) * tt, M1[1] + (M2[1] - M1[1]) * tt], H2 = [M2[0] + (M1[0] - M2[0]) * tt, M2[1] + (M1[1] - M2[1]) * tt];
      const rx = H1[0] - H2[0], ry = H1[1] - H2[1], r2 = Math.max(1e-6, rx * rx + ry * ry);
      const proj = (p: P2) => { const u = Math.max(0, Math.min(1, ((p[0] - H2[0]) * rx + (p[1] - H2[1]) * ry) / r2)); return [H2[0] + rx * u, H2[1] + ry * u, z1 + rise]; };
      const vk = ov?.variant ?? this.variantOf(famKey, seedK);
      const Wg = this.buf("w:" + vk), g0 = Wg.count;
      const uvG = (p: number[]) => [(p[0] + p[1]) / fam.bayW * 0.7, p[2] / fam.floorH];
      const ends: { pts: number[][]; n: number[] }[] = [];
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.05) continue;
        const pa = proj(a), pb = proj(b), nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L;
        const same = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) < 0.02;
        const pts = same ? [[a[0], a[1], z1], [b[0], b[1], z1], pb] : [[a[0], a[1], z1], [b[0], b[1], z1], pb, pa];
        // upright: the ridge point stands over the eave line itself
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        const off = (pb[0] - mx) * nx + (pb[1] - my) * ny;
        if (same && !isHip && Math.abs(off) < 0.25) ends.push({ pts, n: [nx, ny, 0] });
        else R.face(pts, [nx, ny, 0.6], rc);
      }
      Wg.painted(livery, () => { for (const e of ends) Wg.face(e.pts, e.n, tint, uvG); });
      this.note(bbl, "w:" + vk, g0);
    } else {
      let tris: number[][] = [];
      try { tris = THREE.ShapeUtils.triangulateShape(ring.map(([x, y]) => new THREE.Vector2(x, y)), []); } catch { tris = []; }
      // the deck in its own roofing's texture (the membrane's is "roof")
      const kind = roofKind(famKey, cls, false, seedK), dn = kind === "membrane" ? "roof" : "roof:" + kind;
      const RD = this.buf(dn), d0 = RD.count;
      for (const t of tris) {
        const p = t.map((i) => [ring[i][0], ring[i][1], z1]);
        RD.tri(p[0], p[1], p[2], [0, 0, 1], rc);
      }
      if (dn !== "roof") this.note(bbl, dn, d0);
    }
    this.note(bbl, "roof", r0);

    // trim: a cornice on masonry crowns, a string course over the shopfronts,
    // a parapet cap and a dark lobby on the curtain walls
    const T = this.buf(fam.glass ? "dark" : "trim");
    const t0 = T.count;
    const band = (z: number, h: number, out: number, col: number[]) => {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const L = Math.hypot(dx, dy);
        if (L < 0.3) continue;
        const nx = dy / L, ny = -dx / L;
        const A = [a[0] + nx * out, a[1] + ny * out], B = [b[0] + nx * out, b[1] + ny * out];
        T.quad([A[0], A[1], z], [B[0], B[1], z], [B[0], B[1], z + h], [A[0], A[1], z + h], [nx, ny, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], col);
        T.quad([a[0], a[1], z + h], [A[0], A[1], z + h], [B[0], B[1], z + h], [b[0], b[1], z + h], [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], col);
        T.quad([b[0], b[1], z], [B[0], B[1], z], [A[0], A[1], z], [a[0], a[1], z], [0, 0, -1], [[0, 0], [1, 0], [1, 1], [0, 1]], col);
      }
    };
    // THE TRIM IS PAINTED, AND NOT ALL THE SAME. Stone-coloured on most, but
    // a walk-up's cornice was as often galvanised iron painted dark green,
    // black or a terracotta red; and the cornice itself is deep and bracketed,
    // a modest band, a double course, or long since stripped off.
    const TRIM = [TRIM_PAINTS[0].rgb, ...TRIM_PAINTS.map((p) => p.rgb)];   // stone twice as likely
    // a repainted trim carries up to the cornice, so a house is one scheme
    // (vertex colours multiply the trim material's own cream: divide it out)
    const liv = livery && livery.trim[0] >= 0 && (fam.masonry || famKey === "clapboard") ? livery.trim.map((c, i) => c / TRIM_LIN[i]) : null;
    const white = ov?.trim !== undefined ? TRIM_PAINTS[ov.trim]?.rgb ?? [1, 1, 1]
      : liv ?? (fam.masonry || famKey === "clapboard" ? TRIM[Math.floor(hash01(seedK ^ 0x71a, 5) * TRIM.length)] : [1, 1, 1]);
    // the Chicago school always crowns its block with a deep projecting
    // cornice; the rest draw one of four
    const corn = style === "chicago" ? 1 : Math.floor(hash01(seedK ^ 0xc0e, 9) * 4);   // 0 standard, 1 deep, 2 stripped, 3 double
    // the sills and lintels gathered from the walls (round 21): a front and
    // a top each. The camera always looks down on the city, so an underside
    // is never seen, and an end is ten centimetres square; the back sits on
    // the wall. Two quads a window keeps a city of them affordable.
    {
      const q = [[0, 0], [1, 0], [1, 1], [0, 1]];
      // their own mesh, so Low can leave them out (setQuality)
      const RB = this.buf("relief"), r0 = RB.count;
      const col = fam.masonry || famKey === "clapboard" ? white : [0.92, 0.92, 0.92];
      for (const r of relief) {
        const P = (t: number, o: number, z: number) => [r.a[0] + r.u[0] * t + r.n[0] * o, r.a[1] + r.u[1] * t + r.n[1] * o, z];
        const z0r = r.z, z1r = r.z + r.h, o = r.out;
        const c = r.col ?? col;
        RB.quad(P(r.t0, o, z0r), P(r.t1, o, z0r), P(r.t1, o, z1r), P(r.t0, o, z1r), [r.n[0], r.n[1], 0], q, c);
        if (r.v) {
          // an upright (a pop-out frame's cheek): its two sides instead of a top
          RB.quad(P(r.t0, 0, z0r), P(r.t0, o, z0r), P(r.t0, o, z1r), P(r.t0, 0, z1r), [-r.u[0], -r.u[1], 0], q, c);
          RB.quad(P(r.t1, o, z0r), P(r.t1, 0, z0r), P(r.t1, 0, z1r), P(r.t1, o, z1r), [r.u[0], r.u[1], 0], q, c);
        } else RB.quad(P(r.t0, o, z1r), P(r.t1, o, z1r), P(r.t1, 0, z1r), P(r.t0, 0, z1r), [0, 0, 1], q, c);
      }
      this.note(bbl, "relief", r0);
    }
    // the player's depth takes the place of the period's balconies: theirs on every bay, or none
    if (depth || adds.length) { if ((depth === "balconies" || adds.includes("balconies")) && z0 < 0.5 && plant && bbl) this.balconies(ring, famKey, style, year, mainV.lo, mainV.vOff, zw, seedK, bbl, true); }
    else if (cls === "multifamily" && z0 < 0.5 && plant && bbl && !(WALKUP.has(famKey) && z1 < 34)) this.balconies(ring, famKey, style, year, mainV.lo, mainV.vOff, zw, seedK, bbl);
    if ((depth === "bays" || adds.includes("bays")) && z0 < 0.5 && plant && bbl && zw > 7) this.popOuts(ring, famKey, seedK, zw, bbl, true);
    if (fam.masonry) {
      if (crown && zw - z0 > 4 && !pitched) {
        if (corn === 1 || mans) {
          band(zw - 1.1, 0.95, style === "chicago" ? 1.3 : 0.85, white);            // a deep bracketed cornice
          band(zw - 1.45, 0.35, 0.3, white);
        } else if (corn === 2) {
          band(zw - 0.45, 0.4, 0.12, white);            // stripped back to a coping
        } else {
          band(zw - 0.75, 0.6, 0.55, white);            // the cornice
          band(zw - 1.05, 0.3, 0.22, white);            // its bed moulding
          if (corn === 3 && zw - z0 > fh * 3) band(zw - fh - 0.4, 0.3, 0.25, white);   // a second course a floor down
        }
      }
      if (z0 < 0.5 && z1 > fh * 1.6) band((baseH || fh) + 0.05, baseH ? 0.45 : 0.28, baseH ? 0.22 : 0.14, white);   // string course
      // MODILLIONS. A deep cornice is carried on brackets — a row of small
      // scrolled blocks under the soffit, about a metre apart.
      if (crown && !pitched && zw - z0 > 4 && (corn === 1 || mans)) {
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], b = ring[(i + 1) % ring.length];
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (L < 1.5) continue;
          const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, nx = uy, ny = -ux;
          const n = Math.floor(L / 0.95), zb = zw - 1.1, zt = zb, zl = zb - 0.42;
          for (let j = 0; j < n; j++) {
            const t = (j + 0.5) * (L / n), x = a[0] + ux * t, y = a[1] + uy * t, hw = 0.09, d = 0.7;
            const p = (s0: number, o: number, z: number) => [x + ux * s0 * hw + nx * o, y + uy * s0 * hw + ny * o, z];
            const q = [[0, 0], [1, 0], [1, 1], [0, 1]];
            T.quad(p(-1, d, zl), p(1, d, zl), p(1, d * 0.6, zt), p(-1, d * 0.6, zt), [nx, ny, -0.4], q, white);
            T.quad(p(-1, 0, zl), p(-1, d, zl), p(-1, d, zt), p(-1, 0, zt), [-ux, -uy, 0], q, white);
            T.quad(p(1, d, zl), p(1, 0, zl), p(1, 0, zt), p(1, d, zt), [ux, uy, 0], q, white);
            T.quad(p(-1, 0, zl), p(1, 0, zl), p(1, d, zl), p(-1, d, zl), [0, 0, -1], q, white);
          }
        }
      }
      // QUOINS. The corners of a Georgian or Beaux-Arts front are dressed in
      // alternating long and short blocks, proud of the wall.
      if (z0 < 0.5 && zw - z0 > 5 && hash01(seedK ^ 0x9017, 3) < (QUOIN_P[famKey] ?? 0)) {
        const qz0 = baseH || 0, qh = 0.62;
        for (let i = 0; i < ring.length; i++) {
          const pv = ring[(i + ring.length - 1) % ring.length], c = ring[i], nx0 = ring[(i + 1) % ring.length];
          const l1 = Math.hypot(c[0] - pv[0], c[1] - pv[1]), l2 = Math.hypot(nx0[0] - c[0], nx0[1] - c[1]);
          if (l1 < 3 || l2 < 3) continue;
          const d1 = [(c[0] - pv[0]) / l1, (c[1] - pv[1]) / l1], d2 = [(nx0[0] - c[0]) / l2, (nx0[1] - c[1]) / l2];
          // a convex corner of a counter-clockwise ring turns left, and not too gently
          if (d1[0] * d2[1] - d1[1] * d2[0] <= 0.35) continue;
          const n1 = [d1[1], -d1[0]], n2 = [d2[1], -d2[0]], o = 0.07, q = [[0, 0], [1, 0], [1, 1], [0, 1]];
          for (let z = qz0 + 0.1, k = 0; z + qh < zw - 1.2; z += qh + 0.04, k++) {
            const w1 = k % 2 ? 0.55 : 0.95, w2 = k % 2 ? 0.95 : 0.55;
            // face one: back along the incoming wall; face two: on along the outgoing
            const A = [c[0] - d1[0] * w1 + n1[0] * o, c[1] - d1[1] * w1 + n1[1] * o], B = [c[0] + n1[0] * o, c[1] + n1[1] * o];
            T.quad([A[0], A[1], z], [B[0], B[1], z], [B[0], B[1], z + qh], [A[0], A[1], z + qh], [n1[0], n1[1], 0], q, white);
            const C = [c[0] + n2[0] * o, c[1] + n2[1] * o], D = [c[0] + d2[0] * w2 + n2[0] * o, c[1] + d2[1] * w2 + n2[1] * o];
            T.quad([C[0], C[1], z], [D[0], D[1], z], [D[0], D[1], z + qh], [C[0], C[1], z + qh], [n2[0], n2[1], 0], q, white);
            T.quad([A[0], A[1], z + qh], [B[0], B[1], z + qh], [c[0], c[1], z + qh], [c[0] - d1[0] * w1, c[1] - d1[1] * w1, z + qh], [0, 0, 1], q, white);
          }
        }
      }
    } else if (fam.glass) {
      if (crown) band(z1 - 0.5, 0.5, 0.08, white);      // parapet cap
      if (z0 < 0.5 && z1 > 20) band(0, 5.2, 0.35, white); // lobby
    } else if (crown) {
      band(z1 - 0.35, 0.35, 0.12, white);               // coping
    }
    // A FLAT ROOF IS FENCED BY ITS PARAPET: a knee-high wall standing above
    // the deck, its inside face toward the roof so the far side reads from
    // above, and a coping on top. A masonry parapet sits behind its cornice.
    // THE MID-CENTURY ROOF is a thin slab run out past the walls on every
    // side, its edge a crisp white line and its soffit in shade.
    const slab = crown && !pitched && !mans && style === "midcentury" && zw - z0 <= 18 && hash01(seedK ^ 0x51ab2, 3) < 0.7;
    if (slab) { this.roofSlab(ring, z1, 1.3, bbl, roofTone(famKey, cls, false, seedK)); this.feat("slab", bbl); }
    // A CLASSICAL ROOF IS FENCED BY A BALUSTRADE: posts at the bays and turned
    // balusters between, on a plinth, under a rail.
    const balus = crown && !pitched && !mans && !slab && style === "classical" && fam.masonry && zw - z0 > 6 && hash01(seedK ^ 0xba7, 3) < 0.6;
    if (balus) { this.balustrade(ring, z1, white, bbl); this.feat("balustrade", bbl); }
    if (crown && !pitched && !mans && !saw && !slab && !balus && z1 - z0 > 3.5) {
      const ph = fam.masonry ? 1.0 : fam.glass ? 0.5 : 0.75;
      const po = fam.masonry ? 0.18 : 0.1;
      const q = [[0, 0], [1, 0], [1, 1], [0, 1]], zt = z1 + ph;
      // THE PARAPET IS THE WALL GOING ON UP. Its outside face was the trim's
      // cream, so every roof wore the same thick pale rim and the city read as
      // a card model. A brick front's parapet is brick, a panel front's is
      // panel: the outside face is the wall's own material, cut from the plain
      // band between one storey's heads and the next one's sills (squeezed into
      // it where the parapet is taller). Only the coping on top keeps the trim,
      // and the inside face is the roofing turned up it. Curtain walls keep
      // their dark cap.
      const own = !fam.glass;
      const fkP = ov?.variant ?? this.variantOf(famKey, seedK), fP = this.families[fkP];
      const WP = own ? this.buf("w:" + fkP) : null, w0P = WP ? WP.count : 0;
      const R3 = this.buf("roof"), r0P = R3.count;
      const vA = 1 - fP.win.y0 + 0.08, span = Math.max(0.05, fP.win.y0 + 1 - fP.win.y1 - 0.14);
      const vB = vA + Math.min(span, ph / fP.floorH);
      let uRunP = 0;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const L = Math.hypot(dx, dy);
        if (L < 0.3) continue;
        const nx = dy / L, ny = -dx / L;
        const A = [a[0] + nx * po, a[1] + ny * po], B = [b[0] + nx * po, b[1] + ny * po];
        // outside, coping, inside — its underside sits on the wall and is never seen
        if (WP) {
          const bays = Math.max(1, Math.round(L / fP.bayW)), u0 = uRunP; uRunP += bays;
          WP.aoH = 3.5;
          WP.painted(livery, () => WP.quad([A[0], A[1], z1], [B[0], B[1], z1], [B[0], B[1], zt], [A[0], A[1], zt], [nx, ny, 0],
            [[u0, vA], [u0 + bays, vA], [u0 + bays, vB], [u0, vB]], tint));
        } else T.quad([A[0], A[1], z1], [B[0], B[1], z1], [B[0], B[1], zt], [A[0], A[1], zt], [nx, ny, 0], q, white);
        T.quad([a[0], a[1], zt], [A[0], A[1], zt], [B[0], B[1], zt], [b[0], b[1], zt], [0, 0, 1], q, white);
        if (own) R3.quad([b[0], b[1], z1], [a[0], a[1], z1], [a[0], a[1], zt], [b[0], b[1], zt], [-nx, -ny, 0],
          [[0, 0], [L * 0.25, 0], [L * 0.25, ph * 0.25], [0, ph * 0.25]], rc.map((c) => c * 0.9));
        else T.quad([b[0], b[1], z1], [a[0], a[1], z1], [a[0], a[1], zt], [b[0], b[1], zt], [-nx, -ny, 0], q, [0.82, 0.82, 0.82]);
      }
      if (WP) this.note(bbl, "w:" + fkP, w0P);
      this.note(bbl, "roof", r0P);
    }
    this.note(bbl, fam.glass ? "dark" : "trim", t0);
    if (bbl && z0 < 0.5 && crown && !pitched && !mans) {
      // THE TEMPLE FRONT: a giant order of engaged columns across the middle
      // of the main street front, base to cornice, and a pediment over them.
      if (style === "classical" && zw <= 45 && zw - (baseH || 0) > 8 && hash01(seedK ^ 0x7e3, 3) < (famKey === "georgian" ? 0.25 : 0.4)) { this.templeFront(ring, baseH, zw, white, bbl); this.feat("temple", bbl); }
      // THE DECO PARAPET steps up in the middle of the front, twice.
      if (style === "deco" && zw - z0 > 10 && zw < 90) { this.stepParapet(ring, zw + (fam.masonry ? 1 : 0.6), white, bbl); this.feat("decoparapet", bbl); }
    }
    // THE QUEEN ANNE TURRET: a round-ish tower on the street corner, a
    // storey taller than the eaves, under its own steep roof.
    if (bbl && z0 < 0.5 && crown && style === "victorian" && zw > 6 && zw <= 18 && (cls === "multifamily" || cls === "retail") && hash01(seedK ^ 0x7a1, 3) < 0.3) {
      const t = this.turretAt(ring, 2.2);
      if (t) {
        const zt = zw + fam.floorH * 0.9; this.feat("turret", bbl);
        walls(famKey, z0, zt, 0, tint, t.ring);
        const rr = t.ring.map(([x, y]: P2) => [t.c[0] + (x - t.c[0]) * 1.08, t.c[1] + (y - t.c[1]) * 1.08] as P2);
        const R2 = this.buf("roof"); const q0 = R2.count;
        const rise = 2.2 * 2.3, top = [t.c[0], t.c[1], zt + rise];
        const rc2 = roofLin(hash01(seedK ^ 0x7a2, 3) < 0.6 ? "#4e5056" : hash01(seedK ^ 0x7a3, 3) < 0.5 ? "#7a4a3a" : "#6f9f8a");
        for (let i = 0; i < rr.length; i++) {
          const a = rr[i], b = rr[(i + 1) % rr.length];
          R2.face([[a[0], a[1], zt], [b[0], b[1], zt], top], [(a[0] + b[0]) / 2 - t.c[0], (a[1] + b[1]) / 2 - t.c[1], 0.5], rc2);
        }
        this.note(bbl, "roof", q0);
        this.putInst("pinnacle", t.c[0], t.c[1], zt + rise - 1.2, 0.3, 0, bbl, [0.3, 0.3, 0.32]);
      }
    }

    // ROOF PLANT on the building's top volume, by what the building is. A
    // pre-war walk-up or loft over six storeys needs a wooden water tank on
    // legs — city mains only lift water about that high — beside the stair
    // bulkhead; a modern block carries condensers; a shed, rows of skylights.
    if (plant && crown && !pitched && !mans && !saw) {
      let cx = 0, cy = 0;
      for (const [x, y] of ring) { cx += x; cy += y; }
      cx /= ring.length; cy /= ring.length;
      const area = Math.abs(ringArea(ring));
      let rs = (seedK * 7919) % 2147483646 + 1;
      const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
      const inside = (x: number, y: number) => { let ins = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-15) + xi) ins = !ins; } return ins; };
      // a spot on the deck: from the middle toward a corner, kept a margin in
      const spot = (lo: number, hi: number): P2 | null => {
        for (let k = 0; k < 6; k++) {
          const v = ring[(rnd() * ring.length) | 0], f = lo + rnd() * (hi - lo);
          const x = cx + (v[0] - cx) * f, y = cy + (v[1] - cy) * f;
          if (inside(x, y) && inside(x + 2, y) && inside(x - 2, y) && inside(x, y + 2) && inside(x, y - 2)) return [x, y];
        }
        return null;
      };
      const oldWalk = TANK_FAMS.has(famKey);
      // A FLAT ROOF IS A PATCHWORK. Seen from the street-view camera the deck
      // is the biggest thing on a low building, and one flat tone made every
      // block a sheet of grey card. A roof is re-covered a section at a time,
      // so its membrane is lighter here and darker there; walkway pads and
      // ballast lie in strips along the long side; and a new building is as
      // likely as not to plant part of its roof (the green roofs of the 2000s
      // codes). Patches sit a hand above the deck so they hold at a distance.
      if (area > 220 && !GLASSY.has(famKey)) {
        let li = 0, ll = -1;
        for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; li = i; } }
        const ux = (ring[(li + 1) % ring.length][0] - ring[li][0]) / ll, uy = (ring[(li + 1) % ring.length][1] - ring[li][1]) / ll;
        const p0 = R.count;
        // Two patches at one height where they overlap is z-fighting: the
        // GPU flips between them pixel by pixel, a jagged stair-step edge on
        // the roof. So a patch never overlaps another (all lie square to the
        // long wall, so the test is in its own axes), and each lies a
        // centimetre over the last for any edge they share.
        const laid: number[][] = [];
        const patch = (q: P2, a: number, b: number, col: number[]) => {
          const pu = (q[0] - cx) * ux + (q[1] - cy) * uy, pv = -(q[0] - cx) * uy + (q[1] - cy) * ux;
          if (laid.some(([u, v, A, B]) => Math.abs(u - pu) < A + a + 0.3 && Math.abs(v - pv) < B + b + 0.3)) return false;
          const zp = z1 + 0.12 + 0.01 * laid.length;
          const c = [[-a, -b], [a, -b], [a, b], [-a, b]].map(([u, v]) => [q[0] + ux * u - uy * v, q[1] + uy * u + ux * v, zp]);
          if (!c.every(([x, y]) => inside(x, y))) return false;
          laid.push([pu, pv, a, b]);
          R.quad(c[0], c[1], c[2], c[3], [0, 0, 1], c.map((p) => [p[0] * 0.25, p[1] * 0.25]), col);
          return true;
        };
        const green = !oldWalk && cls !== "industrial" && year >= 2006 && z1 < 70 && rnd() < 0.3;
        if (green) {
          // most of the deck planted, in two or three beds with paths between
          const beds = 2 + (rnd() < 0.5 ? 1 : 0);
          for (let i = 0; i < beds; i++) for (let t = 0; t < 3; t++) { const q = spot(0.05, 0.45); if (q && patch(q, 3 + rnd() * Math.min(10, ll * 0.22), 2.5 + rnd() * 5, [0.5 + rnd() * 0.12, 0.72 + rnd() * 0.12, 0.38])) break; }
          this.feat("greenroof", bbl);
        }
        // re-covered sections, dark tar or pale new membrane, big enough to
        // read from the street-view camera; walkway pads in pale strips
        const n = Math.min(6, 2 + Math.floor(area / 450));
        for (let i = 0; i < n; i++) for (let t = 0; t < 3; t++) {
          const q = spot(0.05, 0.7), j = rnd() < 0.5 ? 0.62 + rnd() * 0.14 : 1.18 + rnd() * 0.16;
          if (q && patch(q, 3 + rnd() * Math.min(14, ll * 0.32), 2.5 + rnd() * 7, [rc[0] * j, rc[1] * j, rc[2] * j])) break;
        }
        for (let i = 0; i < 2; i++) for (let t = 0; t < 3; t++) { const q = spot(0.1, 0.55); if (q && patch(q, Math.min(ll * 0.35, 12), 0.5, [rc[0] * 1.35, rc[1] * 1.35, rc[2] * 1.32])) break; }
        this.note(bbl, "roof", p0);
      }
      // the stair bulkhead is built of what the building is: a soft brick on
      // a brick front, pale render on a modern one, grey on glass (a tint on
      // a pale concrete body; no field of identical tan or orange boxes)
      const bulkCol = fam.glass ? [0.95, 0.98, 1.04] : fam.masonry ? (rnd() < 0.6 ? [1.45, 0.82, 0.66] : [1.25, 1.12, 0.98]) : [1.3, 1.29, 1.27];
      // THE ROOF KIT (SKYLINE_LOOK_PLAN round 19). Roof plant used to be
      // dropped at random spots, each at the building's random angle, so
      // every roof was a scatter of boxes askew to its own walls. A real roof
      // is laid out: the stair bulkhead (and on a lift building the lift
      // overrun beside it) near the middle, the condensers in a row on one
      // side, exhaust fans in a row on the other, vents between, everything
      // square to the building's long wall, a clear margin to the parapet,
      // and nothing standing on anything else.
      {
        let li = 0, ll = -1;
        for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; li = i; } }
        const ux = (ring[(li + 1) % ring.length][0] - ring[li][0]) / ll, uy = (ring[(li + 1) % ring.length][1] - ring[li][1]) / ll;
        const ang = Math.atan2(uy, ux);
        // the deck in the building's own frame: a along the long wall, b across
        let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
        for (const [x, y] of ring) { const a = (x - cx) * ux + (y - cy) * uy, b = -(x - cx) * uy + (y - cy) * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
        const W = (a: number, b: number): P2 => [cx + ux * a - uy * b, cy + uy * a + ux * b];
        const taken: number[][] = [];
        /** room for a footprint ha x hb (half sizes) at (a, b): on the deck, a metre clear of the parapet and of everything else */
        const fits = (a: number, b: number, ha: number, hb: number, m = 1.1) => {
          for (const [da, db] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
            const [x, y] = W(a + da * (ha + m), b + db * (hb + m));
            if (!inside(x, y)) return false;
          }
          for (const t of taken) if (Math.abs(a - t[0]) < ha + t[2] + 0.6 && Math.abs(b - t[1]) < hb + t[3] + 0.6) return false;
          return true;
        };
        /** put a kind at the first spot that fits, nearest the wanted one */
        const place = (kind: string, a: number, b: number, ha: number, hb: number, s = 1, flip = false, col?: number[], sz?: number) => {
          for (const [da, db] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [4, 0], [-4, 0], [2, 2], [-2, -2], [6, 0], [-6, 0], [0, 4], [0, -4]]) {
            const A = a + da, B = b + db;
            if (!fits(A, B, ha * s, hb * s)) continue;
            taken.push([A, B, ha * s, hb * s]);
            const [x, y] = W(A, B);
            this.putInst(kind, x, y, z1, s, ang + (flip ? Math.PI : 0), bbl, col, sz);
            return true;
          }
          return false;
        };
        const span = a1 - a0, depth = b1 - b0, ac = (a0 + a1) / 2, bc = (b0 + b1) / 2;
        const office = cls === "office" || TOWER_FAMS.has(famKey);
        // the core: a big office or tower floor plate carries a louvred plant
        // room; anything else of a size the stair bulkhead, and a lift overrun
        // beside it from about six storeys up
        const flipDoor = rnd() < 0.5;
        if (office && z1 > 30 && area > 700) {
          const s = Math.max(0.85, Math.min(1.5, Math.sqrt(area) / 34));
          place("plantroom", ac - span * 0.08, bc, 4.6, 3.4, s, flipDoor);
        } else if (area > 160) {
          const ok = place("bulk", ac - span * 0.12, bc, 1.6, 2.4, 1, flipDoor, bulkCol);
          if (ok && z1 > 19 && area > 260) place("lift", ac - span * 0.12 + 3.4, bc, 1.5, 1.5, 1, flipDoor, bulkCol);
          // a big floor plate needs a second way out: another stair at the far end
          if (area > 700) place("bulk", ac + span * 0.3, bc, 1.6, 2.4, 1, !flipDoor, bulkCol);
        } else if (area > 60) {
          place("hatch", ac, bc, 0.6, 0.6);
        }
        // the water tank stands at the far end, on its steel
        if (oldWalk && z1 > 17 && z1 < 95 && area > 120 && rnd() < 0.62) {
          place("tank", ac + span * 0.24, bc, 1.7, 1.7, 0.9 + rnd() * 0.25, false);
          if (area > 900 && rnd() < 0.5) place("tank", ac + span * 0.24 + 4.5, bc, 1.7, 1.7, 0.9 + rnd() * 0.2, false);
        }
        // condensers in a row along one side, on anything post-war or
        // commercial with a flat roof of size
        const side = rnd() < 0.5 ? 1 : -1;
        if ((TOWER_FAMS.has(famKey) || famKey === "plain" || cls === "retail" || cls === "office" || (year >= 1950 && area > 300)) && area > 200) {
          const n = Math.min(7, 1 + Math.floor(area / 600));
          const bRow = bc + side * Math.max(0, depth / 2 - 3.2);
          for (let i = 0, a = ac - ((n - 1) * 5.4) / 2; i < n; i++, a += 5.4) place("hvac", a, bRow, 2.3, 1.25, 1, rnd() < 0.5);
        }
        // exhaust fans and vent stacks: kitchens, bathrooms, the boiler
        if (area > 140) {
          const nf = Math.min(5, 1 + Math.floor(area / 500));
          const bRow = bc - side * Math.max(0, depth / 2 - 2.2);
          for (let i = 0, a = ac - ((nf - 1) * 3.2) / 2; i < nf; i++, a += 3.2) place("exfan", a, bRow, 0.7, 0.7);
          const nv = 1 + Math.floor(rnd() * 3);
          for (let i = 0; i < nv; i++) place("vent", ac + (rnd() - 0.5) * span * 0.6, bc + (rnd() - 0.5) * depth * 0.5, 0.3, 0.3);
        }
        // SPLIT CONDENSERS: the retrofit air conditioning of a walk-up or a
        // mid-century block, small units in a row along the parapet, facing in
        if (area > 220 && !office && (year >= 1950 || rnd() < 0.45) && rnd() < 0.7) {
          const n = Math.min(6, 2 + Math.floor(area / 350));
          const edge = rnd() < 0.5 ? 1 : -1, bRow = bc + edge * (depth / 2 - 1.6);
          const aStart = ac + (rnd() - 0.5) * span * 0.3 - ((n - 1) * 1.3) / 2;
          for (let i = 0; i < n; i++) place("split", aStart + i * 1.3, bRow, 0.48, 0.22, 1, edge > 0);
        }
        // WHAT ELSE IS ON A ROOF. A deck of boards with planters on an
        // apartment block (a third of those under 60 m); solar panels in
        // rows on a newer low building; the odd satellite dish on a walk-up.
        if (cls === "multifamily" && z1 < 60 && area > 220 && famKey !== "industrial" && rnd() < 0.33) {
          place("roofdeck", ac + span * 0.18, bc - side * depth * 0.12, 3.6, 2.4, 1, rnd() < 0.5);
        }
        if (year >= 1990 && z1 < 26 && area > 300 && (TOWER_FAMS.has(famKey) || cls === "retail" || cls === "industrial") && rnd() < 0.4) {
          const n = Math.min(8, 2 + Math.floor(area / 400));
          for (let i = 0, a = ac + span * 0.1; i < n; i++, a += 2.4) place("solar", a, bc + side * depth * 0.05, 1.05, 0.6);
        }
        // CHIMNEY STACKS on a pre-war masonry building: the flues of the
        // fireplaces and the boiler, gathered into stacks on the party walls
        // at each end of the long run
        if (fam.masonry && year < 1950 && z1 < 60 && area > 90) {
          const nb = depth > 14 && rnd() < 0.6 ? 2 : 1;
          for (const ea of [a0 + 1.6, a1 - 1.6]) for (let k = 0; k < nb; k++) {
            const bb = nb === 1 ? bc + (rnd() - 0.5) * depth * 0.3 : bc + (k ? 1 : -1) * depth * 0.26;
            if (rnd() < 0.8) place("chimney", ea, bb, 0.45, 0.7, 0.9 + rnd() * 0.3, false, undefined, 0.8 + rnd() * 0.6);
          }
        }
        if (oldWalk && cls === "multifamily" && z1 < 30 && rnd() < 0.18) place("dish", ac - span * 0.3, bc + side * depth * 0.25, 0.5, 0.5, 1);
      }
      if ((famKey === "industrial" || famKey === "plain") && z1 < 20 && area > 500) {
        // skylights in rows along the long side
        let li = 0, ll = -1;
        for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; li = i; } }
        const A = ring[li], B = ring[(li + 1) % ring.length];
        const ux = (B[0] - A[0]) / ll, uy = (B[1] - A[1]) / ll;
        const ang = Math.atan2(uy, ux);
        let made = 0;
        for (let row = 4; row < 80 && made < 60; row += 7) for (let t = 4; t < ll - 4 && made < 60; t += 6) {
          const x = A[0] + ux * t - uy * row, y = A[1] + uy * t + ux * row;
          if (!inside(x, y) || !inside(x + ux * 2.5, y + uy * 2.5) || !inside(x - ux * 2.5, y - uy * 2.5)) continue;
          this.putInst("skyl", x, y, z1, 1, ang, bbl); made++;
        }
      }
    }
  }

  private instItems = new Map<string, { x: number; y: number; z: number; s: number; r: number; bbl: string; col?: number[]; sz?: number }[]>();
  private putInst(kind: string, x: number, y: number, z: number, s: number, r: number, bbl = "", col?: number[], sz?: number) {
    let l = this.instItems.get(kind);
    if (!l) { l = []; this.instItems.set(kind, l); }
    l.push({ x, y, z, s, r, bbl, col, sz });
  }

  /**
   * AN EMPTY LOT IN TOWN (SKYLINE_LOOK_PLAN round 20). It was MapLibre's
   * lawn and nothing else: a flat green card the size of the lot. A city lot
   * left empty grows scrub along its edges, where the mower does not reach,
   * and a self-seeded tree or two. Hung on the deed, so it clears on building.
   */
  /**
   * A SURFACE CAR PARK, LAID OUT AS ONE IS. The lots were a flat grey sheet
   * with a stripe tiled on a five-metre world grid and cars set down in a
   * band along one side: every vacant lot downtown the same lot. A real one
   * is designed: 2.6 m bays 5 m deep either side of a 6.6 m aisle (90°), or
   * herringbone bays off one-way aisles (60°), squared to the street it is
   * entered from; planted islands at the row ends and lamp standards down
   * the aisles on the better-kept ones; and it fills from the entrance back,
   * more fully where the street is busier. Each lot rolls its own layout,
   * paint and fill from its deed, so the same lot looks the same every load.
   *  - "asphalt" / "concrete": painted white bays, islands and lamps on some;
   *  - "gravel": a temporary lot on crushed stone, no paint, parked by eye;
   *  - "old": the paint all but gone, and only a car or two left in it.
   */
  private designLot(ring: P2[], k: number, ds: number, kind: "asphalt" | "concrete" | "gravel" | "old", paint: Buf) {
    let rs = (Math.imul(k ^ 0x2c1b3c6d, 2246822519) >>> 0) % 2147483646 + 1;
    const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
    const inP = (x: number, y: number) => { let ins = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-15) + xi) ins = !ins; } return ins; };
    // squared to the longest side (the street front, near enough)
    let li = 0, ll = -1;
    for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; li = i; } }
    if (ll < 12) return;
    const O = ring[li], b0 = ring[(li + 1) % ring.length];
    const ux = (b0[0] - O[0]) / ll, uy = (b0[1] - O[1]) / ll, nx = -uy, ny = ux;   // n points into a CCW ring
    let t0 = Infinity, t1 = -Infinity, r1 = 0;
    for (const [x, y] of ring) { const t = (x - O[0]) * ux + (y - O[1]) * uy, r = (x - O[0]) * nx + (y - O[1]) * ny; t0 = Math.min(t0, t); t1 = Math.max(t1, t); r1 = Math.max(r1, r); }
    const P = (t: number, r: number): P2 => [O[0] + ux * t + nx * r, O[1] + uy * t + ny * r];
    const okBox = (t: number, r: number, hw: number, hd: number) => {
      for (const [dt, dr] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd], [0, 0]]) { const [x, y] = P(t + dt, r + dr); if (!inP(x, y)) return false; }
      const [x, y] = P(t, r);
      return this.clearOfBuildings(x, y, Math.max(hw, hd) + 0.4);
    };
    // the paint: white on asphalt, yellow on some, a ghost of either on an old lot
    const old = kind === "old";
    const yellow = !old && rnd() < 0.25;
    const pc = old ? [0.66, 0.65, 0.6] : yellow ? [0.86, 0.72, 0.22] : kind === "concrete" ? [0.98, 0.98, 0.96] : [0.9, 0.9, 0.88];
    const stripe = (ta: number, ra: number, tb: number, rb: number, w = 0.11) => {
      if (kind === "gravel") return;
      // an old lot's paint survives in pieces
      if (old && rnd() < 0.45) return;
      const dx = tb - ta, dr = rb - ra, L = Math.hypot(dx, dr) || 1;
      const px = (-dr / L) * w / 2, pr = (dx / L) * w / 2;
      const q = [P(ta + px, ra + pr), P(tb + px, rb + pr), P(tb - px, rb - pr), P(ta - px, ra - pr)];
      const z = 0.034;
      for (const i of [0, 1, 2, 0, 2, 3]) { paint.pos.push(q[i][0], q[i][1], z); paint.nrm.push(0, 0, 1); paint.uv.push(0, 0); paint.col.push(pc[0], pc[1], pc[2]); }
    };
    // THE LAYOUT. Herringbone on about a third of them; perimeter-only on a
    // lot too shallow for a double row
    const angled = !old && kind !== "gravel" && rnd() < 0.33;
    const W = 2.6, D = angled ? 5.4 : 5.0, AISLE = angled ? 4.4 : 6.6;
    const sinA = Math.sin(Math.PI / 3), cosA = Math.cos(Math.PI / 3);
    const pitch = angled ? W / sinA : W;
    // how full: busier streets fill it, and a fifth of lots are near empty whatever the street
    const base = old ? (rnd() < 0.5 ? 0 : rnd() * 0.05) : Math.max(0.12, Math.min(0.95, 0.3 + (ds - 55) / 45 * 0.5 + (rnd() - 0.5) * 0.35));
    const fill = !old && rnd() < 0.18 ? base * 0.3 : base;
    const depth = Math.max(10, r1);
    // car colours as they run on a real street: white, black, grey and silver most of all
    const COLS: [number, number[]][] = [[0.24, [0.92, 0.92, 0.91]], [0.2, [0.07, 0.075, 0.08]], [0.17, [0.42, 0.43, 0.45]], [0.14, [0.7, 0.71, 0.73]], [0.09, [0.12, 0.2, 0.42]], [0.08, [0.55, 0.08, 0.07]], [0.04, [0.3, 0.33, 0.27]], [0.04, [0.52, 0.45, 0.36]]];
    const colour = () => { let r = rnd(); for (const [p, c] of COLS) { r -= p; if (r <= 0) return c; } return COLS[0][1]; };
    const dull = (c: number[]) => old ? c.map((v) => v * 0.7 + 0.12) : c;
    const kindOf = () => { const r = rnd(); return r < 0.52 ? "lotcar" : r < 0.86 ? "lotsuv" : r < 0.94 ? "lotpickup" : "van"; };
    const islands = !old && kind !== "gravel" && rnd() < 0.55;
    const lamps = !old && kind !== "gravel" && rnd() < 0.7;
    // rows: [bay][aisle][bay], repeated back from the front, a metre in from the line
    const rows: { r: number; face: 1 | -1 }[] = [];
    const rowAisles: number[] = [];
    for (let r = 1.0; r + D <= depth - 0.6; ) {
      rows.push({ r: r + D / 2, face: 1 });            // face: the way from the row's centre to its aisle (+n here)
      if (r + D + AISLE + D > depth - 0.6) break;
      rowAisles.push(r + D + AISLE / 2);
      rows.push({ r: r + D + AISLE + D / 2, face: -1 });
      r += 2 * D + AISLE + (kind === "gravel" ? 0.4 : 0);
    }
    if (!rows.length) return;
    for (let ri = 0; ri < rows.length; ri++) {
      const row = rows[ri];
      // herringbone: both rows of an aisle lean the way the aisle runs; the next aisle runs back
      const lean = angled ? ((Math.floor(ri / 2) % 2) ? -1 : 1) : 0;
      let first = Infinity, last = -Infinity;
      for (let t = t0 + 1.2 + pitch / 2; t + pitch / 2 < t1 - 1.2; t += pitch) {
        const tt = kind === "gravel" ? t + (rnd() - 0.5) * 0.6 : t;
        if (!okBox(tt, row.r, pitch / 2 + 0.1, D / 2)) continue;
        first = Math.min(first, tt); last = Math.max(last, tt);
        // the bay's lines: a divider each side (angled, its line follows the car)
        const backR = row.r - row.face * (D / 2), aisleR = row.r + row.face * (D / 2);
        const sk = angled ? lean * D * cosA / sinA / 2 : 0;
        // back to aisle, leaning +lean·u: the line the car's axis follows (h below)
        stripe(tt - pitch / 2 - sk, backR, tt - pitch / 2 + sk, aisleR);
        // fill: thicker toward the front of the lot (the way in), thinner at the back
        const front = 1.35 - 0.7 * Math.min(1, row.r / Math.max(12, depth));
        if (rnd() < fill * front) {
          const [x, y] = P(tt + (rnd() - 0.5) * 0.25, row.r + (rnd() - 0.5) * 0.3);
          // nose in (toward the back of the bay, away from the aisle), mostly; one in eight backed in
          let h = Math.atan2(-ny * row.face, -nx * row.face);
          // the bay's divider runs along face·n + lean·cot60·u; turning face·n
          // toward +lean·u is a clockwise turn when lean·face > 0 (n is u turned
          // a quarter CCW), so the car turns the same way as its lines
          if (angled) h -= lean * row.face * (Math.PI / 2 - Math.PI / 3);
          if (rnd() < 0.12) h += Math.PI;
          this.putInst(kindOf(), x, y, 0.04, 1, h + (rnd() - 0.5) * 0.06, "", dull(colour()));
        }
      }
      if (first === Infinity) continue;
      {
        const sk = angled ? lean * D * cosA / sinA / 2 : 0;
        const backR = row.r - row.face * (D / 2), aisleR = row.r + row.face * (D / 2);
        stripe(last + pitch / 2 - sk, backR, last + pitch / 2 + sk, aisleR);
        // the head line along the back of the bays: the front row's against the
        // street, then one where two rows meet back to back (drawn once, by the
        // second of the pair), and the last row's if it has no partner behind it
        if (row.face === 1 || ri === rows.length - 1) stripe(first - pitch / 2, backR, last + pitch / 2, backR, 0.1);
      }
      // A PLANTED ISLAND at each end of a row: a kerbed bed and a tree in it
      if (islands) for (const te of [first - pitch / 2 - 1.4, last + pitch / 2 + 1.4]) {
        if (!okBox(te, row.r, 1.1, D / 2 - 0.4)) continue;
        const [x, y] = P(te, row.r);
        this.putInst("bush", x, y, 0.04, 0.7 + rnd() * 0.4, rnd() * 6.28, "", [0.27, 0.42, 0.18], 0.7);
        if (rnd() < 0.7 && this.clearOfBuildings(x, y, 3)) { const sz = 0.6 + rnd() * 0.3; this.putInst("trunk", x, y, 0.04, sz, rnd() * 6.28); this.putInst("crown", x, y, 0.04, sz, rnd() * 6.28, "", [0.25 + rnd() * 0.06, 0.42 + rnd() * 0.08, 0.14]); }
      }
    }
    // the aisles: lamp standards down the middle on the kept lots, and an
    // arrow painted on a one-way aisle
    for (let ai = 0; ai < rowAisles.length; ai++) {
      const r = rowAisles[ai];
      if (lamps) for (let t = t0 + 14; t < t1 - 8; t += 26 + rnd() * 6) {
        if (!okBox(t, r, 0.4, 0.4)) continue;
        const [x, y] = P(t, r);
        this.putInst("lamp", x, y, 0.04, 1.25, Math.atan2(uy, ux));
      }
      if (angled) {
        // traffic runs the way the bays open: a car drives on and turns less
        // than a right angle into its bay, nose first
        const dir = ai % 2 ? 1 : -1, t = (t0 + t1) / 2;
        if (okBox(t, r, 2, 1)) { stripe(t - 1.6 * dir, r, t + 0.6 * dir, r, 0.18); stripe(t + 0.6 * dir, r, t - 0.1 * dir, r + 0.6, 0.16); stripe(t + 0.6 * dir, r, t - 0.1 * dir, r - 0.6, 0.16); }
      }
    }
  }

  /**
   * THE EDGE OF TOWN, DRESSED (round 29). An old parking lot: weeds pushing
   * through, an abandoned car or two, a broken fence, the odd young tree at a
   * corner. `scruff` (0 at demand 60, 1 by 15) thickens all of it. (The
   * overgrown field that shared this function is emptyLot now.)
   */
  private dressEdge(ring0: P2[], k: number, bbl: string, scruff: number) {
    const ring = ringArea(ring0) < 0 ? ring0.slice().reverse() : ring0;
    const area = Math.abs(ringArea(ring));
    if (area < 60) return;
    let rs = (k * 1597334677) % 2147483646 + 1;
    const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
    let cx = 0, cy = 0; for (const [x, y] of ring) { cx += x; cy += y; } cx /= ring.length; cy /= ring.length;
    const R = Math.sqrt(area);
    const inP = (x: number, y: number) => PolyGrid.inRing(ring, x, y);
    // the broken fence along the edges: runs with gaps, now and then leaning (a twist)
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 4 || rnd() < 0.45) continue;
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      for (let t = 1.5; t < L - 1.5; t += 3) {
        if (rnd() < 0.3 + 0.2 * scruff) continue;
        this.putInst("fence", a[0] + ux * t - uy * 0.8, a[1] + uy * t + ux * 0.8, 0.03, 1, Math.atan2(uy, ux) + (rnd() - 0.5) * 0.25 * scruff, bbl);
      }
    }
    const green: number[] = [0.3, 0.45, 0.2];
    // weeds through the cracks, a few cars left to rot, a young tree in a corner
    const nw = Math.min(40, Math.floor(area / (160 - 80 * scruff)));
    for (let i = 0; i < nw; i++) {
      const x = cx + (rnd() - 0.5) * R, y = cy + (rnd() - 0.5) * R;
      if (inP(x, y)) this.putInst("bush", x, y, 0.03, 0.35 + rnd() * 0.35, rnd() * 6.28, bbl, green, 0.5 + rnd() * 0.4);
    }
    const DULL = [[0.42, 0.4, 0.37], [0.35, 0.3, 0.26], [0.5, 0.46, 0.4], [0.3, 0.32, 0.33]];
    const nc = rnd() < 0.6 ? 1 + Math.floor(rnd() * 3) : 0;
    for (let i = 0; i < nc; i++) {
      const x = cx + (rnd() - 0.5) * R * 0.7, y = cy + (rnd() - 0.5) * R * 0.7;
      if (inP(x, y) && this.clearOfBuildings(x, y, 2.6)) this.putInst("lotcar", x, y, 0.03, 1, rnd() * 6.28, bbl, DULL[(rnd() * DULL.length) | 0]);
    }
    if (rnd() < 0.5 + 0.4 * scruff) {
      const r = ring[(rnd() * ring.length) | 0], x = cx + (r[0] - cx) * 0.8, y = cy + (r[1] - cy) * 0.8, sz = 0.5 + rnd() * 0.4;
      if (inP(x, y) && this.clearOfBuildings(x, y, 2)) { this.putInst("trunk", x, y, 0, sz, rnd() * 6.28, bbl); this.putInst("crown", x, y, 0, sz, rnd() * 6.28, bbl, green); }
    }
  }

  /**
   * AN EMPTY LOT THAT IS NOT DOWNTOWN (the ground model, 2026-12-11; owner:
   * "Do the empty lots at the edge of town next"). In town a residential lot
   * was MapLibre's flat fill and nothing else, and past the fringe line a
   * field was one card of rough grass: an unbuilt quarter read as a golf
   * course, block after block of one green. Measured on a Young town, that
   * flat fill was over half of all the empty land.
   *
   * Empty land has an owner, a history and neighbours, and shows them:
   *  - WHAT IT IS, by how long it has waited (`scruff`, from the lot's demand)
   *    and where: long grass (most of them); gone to trees, more often the
   *    thinner the demand; kept mown, among houses where land is wanted; a
   *    neighbourhood garden on a small house lot.
   *  - ITS LINES: scrub and self-seeded trees grow up along the side and back
   *    lines, where no mower ever went, so a block of empty lots is a block of
   *    lots and not one field. A kept lot is fenced.
   *  - THE STREET SIDE: in town the frontage is cut a mower's width or two
   *    back from the footway; past the fringe the grass stands to the kerb.
   *  - WHO CROSSES IT: a path worn to bare earth across a lot with two street
   *    sides, where people cut the corner.
   * [K] the shares and spacings are judged from photographs of unbuilt plats
   * and cleared blocks, not measured. Looks only; all of it hangs on the deed
   * and clears the day somebody builds.
   */
  private emptyLot(ring: P2[], k: number, bbl: string, ds: number, resi: boolean) {
    const area = Math.abs(ringArea(ring));
    let rs = (k * 2654435761) % 2147483646 + 1;
    const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
    let cx = 0, cy = 0;
    for (const [x, y] of ring) { cx += x; cy += y; }
    cx /= ring.length; cy /= ring.length;
    const inP = (x: number, y: number) => PolyGrid.inRing(ring, x, y);
    // inside the lot with r to spare on every side
    const inR = (x: number, y: number, r: number) => inP(x, y) && inP(x + r, y) && inP(x - r, y) && inP(x, y + r) && inP(x, y - r);
    // how far gone: tidy at demand 60, rough below 30 (the old lots' own scale)
    const scruff = Math.max(0, Math.min(1, (60 - ds) / 45));
    const u = hash01(k ^ 0x7c31, this.seed);
    const pWood = area < 150 ? 0 : 0.06 + 0.3 * scruff;
    const pGarden = resi && ds >= 38 && area >= 200 && area <= 900 ? 0.08 : 0;
    const pMown = ds >= 38 ? (resi ? 0.35 - 0.4 * scruff : 0.1) : 0;
    const state = u < pWood ? "wood" : u < pWood + pGarden ? "garden" : u < pWood + pGarden + pMown ? "mown" : "meadow";
    const kept = state === "mown" || state === "garden";
    const NAMES = ["lot:meadow", "lot:lawn", "lot:earth"] as const;
    const starts = NAMES.map((nm) => this.buf(nm).count);
    const MEADOW = this.buf("lot:meadow"), LAWN = this.buf("lot:lawn"), EARTH = this.buf("lot:earth");
    const j = 0.92 + 0.16 * hash01(k ^ 0x6f1, 3);
    const tone = LAWN_TONES[Math.floor(hash01(k ^ 0x1a3d, 5) * LAWN_TONES.length)];
    const lawn = [tone[0] * (0.98 + (j - 1) * 0.3), tone[1] * (0.98 + (j - 1) * 0.3), tone[2] * (0.98 + (j - 1) * 0.3)];
    const SCRUB = [0.22, 0.36, 0.15];
    const tree = (x: number, y: number, sz: number) => {
      this.putInst("trunk", x, y, 0, sz, rnd() * 6.28, bbl);
      this.putInst("crown", x, y, 0, sz, rnd() * 6.28, bbl, [0.26 + rnd() * 0.07, 0.42 + rnd() * 0.07, 0.17 + rnd() * 0.05]);
    };

    // ---- the ground --------------------------------------------------------
    if (kept) this.layFlat(LAWN, ring, 0.03, lawn);
    else {
      // long grass in seed is tawnier than a cut lawn, and yellows as it is
      // left; under trees it is shaded and thin
      const d = (state === "wood" ? 0.7 : 0.92) * j;
      this.layFlat(MEADOW, ring, 0.03, [(1.1 + 0.12 * scruff) * d, (1.03 + 0.03 * scruff) * d, (0.86 - 0.14 * scruff) * d]);
    }
    if (area < 60) { if (bbl) NAMES.forEach((nm, i) => this.note(bbl, nm, starts[i])); return; }

    // ---- the street side ---------------------------------------------------
    const streets = this.streetEdges(ring, 4);
    if (state === "meadow" && ds >= 38) {
      const w = 2.4;
      for (const e of streets) {
        const ix = -e.uy, iy = e.ux;
        const A: P2 = [e.a[0], e.a[1]], B: P2 = [e.a[0] + e.ux * e.L, e.a[1] + e.uy * e.L];
        if (!inP((A[0] + B[0]) / 2 + ix * w, (A[1] + B[1]) / 2 + iy * w)) continue;
        this.layFlat(LAWN, [A, B, [B[0] + ix * w, B[1] + iy * w], [A[0] + ix * w, A[1] + iy * w]], 0.034, lawn);
      }
    }
    // ---- the path people have worn across it -------------------------------
    if (state !== "wood" && state !== "garden" && streets.length >= 2 && area >= 300 && hash01(k ^ 0x33d7, this.seed) < 0.55) {
      const [e1, e2] = streets.slice().sort((a, b) => b.L - a.L);
      const t1 = 0.3 + rnd() * 0.4, t2 = 0.3 + rnd() * 0.4;
      const p1: P2 = [e1.a[0] + e1.ux * e1.L * t1, e1.a[1] + e1.uy * e1.L * t1], p2: P2 = [e2.a[0] + e2.ux * e2.L * t2, e2.a[1] + e2.uy * e2.L * t2];
      // bowed a little, the way a walked line never runs straight
      const bow = (rnd() - 0.5) * 0.3 * Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const dx = p2[0] - p1[0], dy = p2[1] - p1[1], dl = Math.hypot(dx, dy) || 1;
      const c: P2 = [(p1[0] + p2[0]) / 2 - (dy / dl) * bow, (p1[1] + p2[1]) / 2 + (dx / dl) * bow];
      const N = 10, pts: P2[] = [];
      for (let i = 0; i <= N; i++) { const t = i / N, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), cc = t * t; pts.push([a * p1[0] + b * c[0] + cc * p2[0], a * p1[1] + b * c[1] + cc * p2[1]]); }
      if (dl > 8 && pts.slice(1, N).every(([x, y]) => inP(x, y))) {
        const w = 0.45, e = 0.34 * j;
        for (let i = 0; i < N; i++) {
          const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L * w, ny = (b[0] - a[0]) / L * w;
          // (each piece runs a hand past its end so the bends close)
          const ex = (b[0] - a[0]) / L * 0.12, ey = (b[1] - a[1]) / L * 0.12;
          this.layFlat(EARTH, [[a[0] - nx - ex, a[1] - ny - ey], [b[0] - nx + ex, b[1] - ny + ey], [b[0] + nx + ex, b[1] + ny + ey], [a[0] + nx - ex, a[1] + ny - ey]], 0.037, [e * 1.25, e, e * 0.72]);
        }
      }
    }

    // ---- the lot lines -----------------------------------------------------
    const fenced = kept && hash01(k ^ 0x4e17, 11) < 0.6;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], Ln = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (Ln < 4) continue;
      const ux = (b[0] - a[0]) / Ln, uy = (b[1] - a[1]) / Ln, ix = -uy, iy = ux;
      if (!this.lotAt2D((a[0] + b[0]) / 2 - ix * 6, (a[1] + b[1]) / 2 - iy * 6)) continue;   // a street side
      if (fenced) {
        for (let t = 1.5; t < Ln - 1.4; t += 3) { const x = a[0] + ux * t + ix * 0.2, y = a[1] + uy * t + iy * 0.2; if (inP(x + ix * 0.3, y + iy * 0.3)) this.putInst("fence", x, y, 0.03, 1, Math.atan2(uy, ux), bbl); }
        continue;
      }
      // a hedgerow nobody planted: clumps with gaps, a tree where one took
      for (let t = 1.5 + rnd() * 3; t < Ln - 1.5; t += 3 + rnd() * 3.5) {
        if (rnd() > (kept ? 0.25 : 0.5 + 0.4 * scruff)) continue;
        const off = 0.9 + rnd() * 1.2, x = a[0] + ux * t + ix * off, y = a[1] + uy * t + iy * off;
        if (!inP(x, y) || !this.clearOfBuildings(x, y, 1.2)) continue;
        const sz = 0.7 + rnd() * 0.45;
        if (rnd() < 0.3 + 0.2 * scruff && this.clearOfBuildings(x, y, 2.6 * sz)) { tree(x, y, sz + 0.25); continue; }
        this.putInst("bush", x, y, 0, 1.2 + rnd() * 1.2, rnd() * 6.28, bbl, SCRUB, 0.8 + rnd() * 0.6);
      }
    }

    // ---- what stands on it -------------------------------------------------
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const pick = (): P2 => [x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0)];
    if (state === "wood") {
      // GONE TO TREES: a stand of young growth with scrub under it, thick enough
      // to close over, a few metres back from the footway
      const placed: number[][] = [];
      const nt = Math.max(3, Math.min(10, Math.round(area / 80)));
      for (let i = 0, tries = 0; i < nt && tries < nt * 25; tries++) {
        const [x, y] = pick();
        const oak = area > 500 && rnd() < 0.2, sz = oak ? 0.6 + rnd() * 0.25 : 0.85 + rnd() * 0.6, r = oak ? 5.3 * sz : 2.6 * sz;
        if (!inR(x, y, 2) || !this.clearOfBuildings(x, y, Math.min(r, 3.4))) continue;
        if (placed.some((q) => Math.hypot(q[0] - x, q[1] - y) < (q[2] + r) * 0.55)) continue;
        if (oak) { this.putInst("oaktrunk", x, y, 0, sz, rnd() * 6.28, bbl); this.putInst("oakcrown", x, y, 0, sz, rnd() * 6.28, bbl, [0.3, 0.46, 0.2]); }
        else tree(x, y, sz);
        placed.push([x, y, r]);
        i++;
      }
      const nb = Math.max(3, Math.min(10, Math.round(area / 80)));
      for (let i = 0; i < nb; i++) {
        const [x, y] = pick();
        if (inR(x, y, 1) && this.clearOfBuildings(x, y, 1.2)) this.putInst("bush", x, y, 0, 1.1 + rnd() * 1.1, rnd() * 6.28, bbl, SCRUB, 0.9 + rnd() * 0.6);
      }
    } else if (state === "garden") {
      // A NEIGHBOURHOOD GARDEN: beds a spade wide in rows across the lot, a
      // shed and a water butt by the gate. The rows run along the long side.
      let ld: P2 = [1, 0], ll = -1;
      for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; ld = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; } }
      const nx = -ld[1], ny = ld[0], R = Math.sqrt(area);
      const at = (s: number, t: number): P2 => [cx + ld[0] * s + nx * t, cy + ld[1] * s + ny * t];
      for (let t = -R; t < R; t += 2.1) for (let s = -R; s < R; s += 6.6) {
        const q: P2[] = [at(s, t), at(s + 5.6, t), at(s + 5.6, t + 1.3), at(s, t + 1.3)];
        if (!q.every(([x, y]) => inR(x, y, 1.6))) continue;
        const e = 0.2 + rnd() * 0.08;
        this.layFlat(EARTH, q, 0.036, [e * 1.2, e, e * 0.74]);
        // what is growing in it: a row of greens, or canes, or nothing yet
        const crop = rnd();
        if (crop < 0.7) for (let g = 0.6; g < 5.4; g += 0.95) { const [x, y] = at(s + g, t + 0.65); this.putInst("bush", x, y, 0.03, 0.28 + rnd() * 0.18, rnd() * 6.28, bbl, crop < 0.4 ? [0.28, 0.5, 0.2] : [0.36, 0.5, 0.16], crop < 0.4 ? 0.7 : 1.6); }
      }
      const g = streets[0];
      if (g) {
        const ix = -g.uy, iy = g.ux, x = g.a[0] + g.ux * Math.min(4, g.L / 2) + ix * 2.2, y = g.a[1] + g.uy * Math.min(4, g.L / 2) + iy * 2.2;
        if (inR(x, y, 1.5) && this.clearOfBuildings(x, y, 1.6)) this.putInst("shed", x, y, 0, 1, g.r, bbl, [0.5 + rnd() * 0.2, 0.42 + rnd() * 0.15, 0.3 + rnd() * 0.12]);
      }
    } else {
      // long grass, or a kept lot: clumps of scrub out in it, the odd tree
      const nb = kept ? 0 : Math.min(6, Math.floor(area / (300 - 150 * scruff)));
      for (let i = 0; i < nb; i++) {
        const [x, y] = pick();
        if (inR(x, y, 1) && this.clearOfBuildings(x, y, 1.2)) this.putInst("bush", x, y, 0, 0.8 + rnd() * 0.9, rnd() * 6.28, bbl, SCRUB, 0.8 + rnd() * 0.6);
      }
      const nt = area > 900 ? 1 + (rnd() < 0.4 + 0.4 * scruff ? 1 : 0) : area > 300 ? (rnd() < 0.5 ? 1 : 0) : 0;
      for (let i = 0, tries = 0; i < nt && tries < 14; tries++) {
        const [x, y] = pick(), sz = 0.75 + rnd() * 0.6;
        if (!inR(x, y, 2.5) || !this.clearOfBuildings(x, y, 2.6 * sz)) continue;
        tree(x, y, sz);
        i++;
      }
    }
    if (bbl) NAMES.forEach((nm, i) => this.note(bbl, nm, starts[i]));
  }

  /**
   * WHAT IS ON THE GROUND ROUND A BUILDING (SKYLINE_LOOK_PLAN round 25; the
   * ground model of 2026-12-11).
   *
   * About a quarter of every built lot is open. It was one lawn, lot line to
   * lot line, behind every office, shop and apartment house in town, with a
   * strip of the use's paving along the street (owner, 2026-12-11: "right now
   * it is often grass, and looks off"). The open part of a real lot is a few
   * places, each there for a reason, and downtown almost none of it is lawn:
   *
   *  - THE YARD ITSELF, by use, age and district (the lot's demand score,
   *    the one the vacant lots already read: 62 and up is downtown, under 38
   *    the edge of town). Industry: an asphalt work yard. Offices and shops:
   *    a concrete service court or an asphalt lot, never grass. Housing:
   *    paved yards downtown, lawns and gardens at the edge, a mix between.
   *  - THE FRONT, between the street and the building: a plaza in stone flags
   *    for an office or a shop, concrete areaways before 1940, and after it
   *    whatever the yard is, with a walk to the door across a lawn.
   *  - A LAWN HAS EDGES: a paved apron along the building, and a hedge or a
   *    fence on its lot lines, so two lawns never run into one field. A paved
   *    yard shows a kerb on its lot lines for the same reason.
   *  - A COURT, where the building faces itself across open ground: paved in
   *    flags with planters and a tree, or a garden court with a path down the
   *    middle. Never cars.
   *  - BEHIND AND BESIDE (the old backLot): fenced gardens behind a pre-war
   *    walk-up on a lawn, trees in pits and sheds in its paved yard; a service
   *    yard behind an office or a shop; trailers and pallets behind industry.
   *  - CARS ONLY WHERE A CAR CAN GET. A parking court is laid only where an
   *    aisle 3.2 m wide runs clear from it to a street, and the drive is laid
   *    with it. With no way in, the yard is a yard.
   *
   * One function for the stock that came with the city and for a building put
   * up during the game (buildItem), which used to stand on nothing: the block
   * fill showed, lawn green all summer. Hung on the deed, collapsed away when
   * the building is demolished. Looks only.
   */
  private async lotGrounds() {
    const L = (this.ctx as { lots?: Record<string, P2[]> }).lots ?? {};
    const base = new Map<string, BuildingVolume>(), top = new Map<string, number>();
    for (const v of this.volumes) {
      if (!v.b || v.k || v.d) continue;
      if (!base.has(v.b) || v.z0 < base.get(v.b)!.z0) base.set(v.b, v);
      top.set(v.b, Math.max(top.get(v.b) ?? 0, v.z1));
    }
    // each building's ground-floor outlines, projected
    const outlines = new Map<string, P2[][]>();
    for (const v of this.volumes) {
      if (!v.b || v.k || v.d || v.z0 > 0.5) continue;
      const r = v.r.map((q) => this.project(q));
      const l = outlines.get(v.b); if (l) l.push(r); else outlines.set(v.b, [r]);
    }
    let n = 0;
    for (const [bbl, v] of base) {
      if (++n % 60 === 0) await this.breathe();
      const ll = L[bbl];
      if (!ll || ll.length < 3) continue;
      this.lotGround(bbl, ll.map((q) => this.project(q)), outlines.get(bbl) ?? [], v.c, v.y || 1950, top.get(bbl) ?? v.z1, false);
    }
    // the surfaces' textures, made once. tri() lays uv at one unit per four
    // metres, so a repeat of 4 / m makes a texture one tile per m metres
    if (!this.lotPlazaMat.map) {
      const tex = (t: THREE.Texture, m: number) => { t.repeat.set(4 / m, 4 / m); return t; };
      this.lotPlazaMat.map = tex(this.plazaTex(), 6);
      this.lotPaveMat.map = tex(this.pavingTex(), 1.5); this.lotWorkMat.map = tex(this.parkingTex(), 5);
    }
  }

  /** A flat polygon into a ground buffer at height z, wound to face up; uv follows the ground (Buf.tri). */
  private layFlat(B: Buf, ring: P2[], z: number, col: number[]) {
    if (ring.length === 4) {
      const q = ringArea(ring) >= 0 ? ring : ring.slice().reverse();
      for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]]) B.tri([q[a][0], q[a][1], z], [q[b][0], q[b][1], z], [q[c][0], q[c][1], z], [0, 0, 1], col);
      return;
    }
    let tris: number[][] = [];
    try { tris = THREE.ShapeUtils.triangulateShape(ring.map(([x, y]) => new THREE.Vector2(x, y)), []); } catch { return; }
    for (const t of tris) {
      const p = t.map((i) => ring[i]);
      const cr = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]);
      const q = cr >= 0 ? p : [p[0], p[2], p[1]];
      B.tri([q[0][0], q[0][1], z], [q[1][0], q[1][1], z], [q[2][0], q[2][1], z], [0, 0, 1], col);
    }
  }

  /** The open ground of one built lot (see lotGrounds). `dyn`: a building put up during the game, laid over whatever the lot was. */
  private lotGround(bbl: string, ring0: P2[], outlines0: P2[][], cls0: string, yr: number, h: number, dyn: boolean) {
    if (ring0.length < 3) return;
    const ring = ringArea(ring0) < 0 ? ring0.slice().reverse() : ring0;
    const area = Math.abs(ringArea(ring));
    if (area < 40) return;
    const outlines = outlines0.filter((r) => r.length >= 3).map((r) => (ringArea(r) < 0 ? r.slice().reverse() : r));
    // a mixed building trades at the street like a shop; anything else unlisted is commercial
    const cls = cls0 === "multifamily" || cls0 === "office" || cls0 === "retail" || cls0 === "industrial" ? cls0 : cls0 === "mixed" ? "retail" : "office";
    const k = keyOf(bbl), zb = dyn ? 0.02 : 0;
    const j = 0.94 + 0.12 * hash01(k ^ 0x6f1, 3);
    let cx = 0, cy = 0;
    for (const [x, y] of ring) { cx += x; cy += y; }
    cx /= ring.length; cy /= ring.length;
    let rs = (k * 7919) % 2147483646 + 1;
    const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
    const inLot = (x: number, y: number) => PolyGrid.inRing(ring, x, y);
    const inBld = (x: number, y: number) => { for (const o of outlines) if (PolyGrid.inRing(o, x, y)) return true; return false; };
    // clear of this lot's own building by r, and (for the city's stock) of every other
    const free = (x: number, y: number, r: number) => {
      if (!inLot(x, y) || inBld(x, y)) return false;
      for (let a = 0; a < 6; a++) if (inBld(x + Math.cos(a * 1.0472) * r, y + Math.sin(a * 1.0472) * r)) return false;
      return dyn || this.clearOfBuildings(x, y, r);
    };
    const tree = (x: number, y: number, z: number, sz: number) => {
      this.putInst("trunk", x, y, z, sz, rnd() * 6.28, bbl);
      this.putInst("crown", x, y, z, sz, rnd() * 6.28, bbl, [0.3, 0.45, 0.2]);
    };
    const NAMES = ["lot:lawn", "lot:plaza", "lot:pave", "lot:work"] as const;
    const starts = NAMES.map((nm) => this.buf(nm).count);
    const hard: P2[][] = [];          // car parks and drives: nothing is planted on them
    const LAWN = this.buf("lot:lawn"), PLAZA = this.buf("lot:plaza"), PAVE = this.buf("lot:pave"), WORK = this.buf("lot:work");

    // ---- the yard itself ---------------------------------------------------
    // Where in town: the lot's own demand score (the vacant lots' `ds`).
    const dm = this.demand[bbl] ?? this.demandAt(cx, cy) * 100;
    const centre = dm >= 62, fringe = dm < 38;
    const housing = cls === "multifamily", works = cls === "industrial";
    const u = hash01(k ^ 0x9d31, 7);
    const base: "lawn" | "pave" | "work" = works ? "work"
      : !housing ? (centre ? (u < 0.7 ? "pave" : "work") : fringe ? "work" : u < 0.45 ? "pave" : "work")
      : yr < 1940 ? (centre ? "pave" : fringe ? "lawn" : u < 0.5 ? "pave" : "lawn")
      : centre ? "pave" : fringe ? "lawn" : u < 0.3 ? "pave" : "lawn";
    const kind = works ? "work" : !housing ? "plaza" : yr < 1940 ? "pave" : base;
    if (base === "lawn") {
      // NO TWO LAWNS ALIKE (round 28): each lot its own grass, a shade off
      // its neighbour's (the grass shader carries the rest)
      const tone = LAWN_TONES[Math.floor(hash01(k ^ 0x1a3d, 5) * LAWN_TONES.length)], jl = 0.98 + (j - 1) * 0.3;
      this.layFlat(LAWN, ring, 0.022 + zb, [tone[0] * jl, tone[1] * jl, tone[2] * jl]);
    } else {
      // a private yard's concrete is a step darker than the public footway's
      const s = base === "pave" ? j * 0.9 : j;
      this.layFlat(base === "pave" ? PAVE : WORK, ring, 0.02 + zb, [s, s, s]);
    }

    // ---- the front ---------------------------------------------------------
    if (kind !== base) {
      // a strip along every street front, as deep as the building stands back (capped)
      const FB = this.buf("lot:" + kind);
      for (const e of this.streetEdges(ring, 3)) {
        const ix = -e.uy, iy = e.ux;
        const mx = e.a[0] + e.ux * e.L / 2, my = e.a[1] + e.uy * e.L / 2;
        let d = 0.5;
        while (d < 14 && !inBld(mx + ix * d, my + iy * d)) d += 0.5;
        d = Math.min(d + 0.3, kind === "pave" ? 4 : 14);
        const A: P2 = [e.a[0], e.a[1]], Bp: P2 = [e.a[0] + e.ux * e.L, e.a[1] + e.uy * e.L];
        const C: P2 = [Bp[0] + ix * d, Bp[1] + iy * d], D: P2 = [A[0] + ix * d, A[1] + iy * d];
        if (!inLot((C[0] + D[0]) / 2, (C[1] + D[1]) / 2)) continue;
        this.layFlat(FB, [A, Bp, C, D], 0.024 + zb, [j, j, j]);
      }
    }
    // the street front: the longest wall that faces a street
    const front = this.streetEdges(ring, 6).sort((a, b) => b.L - a.L)[0];
    if (base === "lawn" && kind === "lawn" && front) {
      // a paved walk from the middle of the street front to the building
      const mx = front.a[0] + front.ux * front.L / 2, my = front.a[1] + front.uy * front.L / 2;
      const ix = -front.uy, iy = front.ux;            // into the lot (counter-clockwise ring)
      let d = 0.5;
      while (d < 40 && !inBld(mx + ix * d, my + iy * d) && inLot(mx + ix * d, my + iy * d)) d += 0.5;
      if (d > 1.5 && d < 40 && inBld(mx + ix * d, my + iy * d)) {
        const w = h > 15 ? 1.6 : 0.7;
        const q = (t: number, o: number): P2 => [mx + ix * t + front.ux * o, my + iy * t + front.uy * o];
        this.layFlat(PAVE, [q(0, -w), q(0, w), q(d + 0.5, w), q(d + 0.5, -w)], 0.026 + zb, [j, j, j]);
      }
    } else if (kind === "plaza" && front) {
      // trees in grates, or planters, along the front where the plaza is deep enough
      const ix = -front.uy, iy = front.ux;
      for (let t = 5; t < front.L - 4; t += 9) {
        const x = front.a[0] + front.ux * t + ix * 2.2, y = front.a[1] + front.uy * t + iy * 2.2;
        if (!free(x, y, 2.4)) continue;
        if (rnd() < 0.6) { this.putInst("grate", x, y, 0.02 + zb, 1, front.r, bbl); tree(x, y, 0.02 + zb, 0.85 + rnd() * 0.3); }
        else this.putInst("planter", x, y, 0.02 + zb, 1, front.r, bbl);
      }
    }

    // ---- the lot lines -----------------------------------------------------
    // A lawn is hedged or fenced where it meets the next lot (three lots in
    // four); a paved yard shows a kerb. A side on a street is the front's.
    const bound = hash01(k ^ 0x4e17, 11);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], Ln = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (Ln < 3) continue;
      const ux = (b[0] - a[0]) / Ln, uy = (b[1] - a[1]) / Ln, ix = -uy, iy = ux;
      if (!this.lotAt2D((a[0] + b[0]) / 2 - ix * 6, (a[1] + b[1]) / 2 - iy * 6)) continue;
      if (base !== "lawn") {
        const s = j * 1.12;
        this.layFlat(PAVE, [a, b, [b[0] + ix * 0.3, b[1] + iy * 0.3], [a[0] + ix * 0.3, a[1] + iy * 0.3]], 0.027 + zb, [s, s, s]);
        continue;
      }
      if (bound >= 0.75) continue;
      const hedge = bound < 0.45, step = hedge ? 2.2 : 3, off = hedge ? 0.6 : 0.2;
      for (let t = step / 2; t < Ln - step / 2 + 0.01; t += step) {
        const x = a[0] + ux * t + ix * off, y = a[1] + uy * t + iy * off;
        if (!inLot(x + ix * 0.3, y + iy * 0.3) || inBld(x, y) || inBld(x + ix * 0.9, y + iy * 0.9)) continue;
        if (hedge) this.putInst("hedge", x, y, zb, 0.8, Math.atan2(uy, ux), bbl);
        else this.putInst("fence", x, y, zb, 1, Math.atan2(uy, ux), bbl);
      }
    }

    // ---- round the building ------------------------------------------------
    const walkup = housing && yr < 1940, postwar = housing && yr >= 1940;
    const CARC = [[0.9, 0.9, 0.89], [0.62, 0.64, 0.67], [0.16, 0.18, 0.21], [0.16, 0.26, 0.45], [0.58, 0.16, 0.14], [0.36, 0.40, 0.34]];
    const apronW = h > 15 ? 1.8 : 1.2;
    for (const o of outlines) for (let i = 0; i < o.length; i++) {
      const A = o[i], B = o[(i + 1) % o.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      if (L < 2) continue;
      const ux = (B[0] - A[0]) / L, uy = (B[1] - A[1]) / L, nx = uy, ny = -ux;   // n points out of a counter-clockwise outline
      const mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2;
      const at = (t: number, o2: number): P2 => [A[0] + ux * t + nx * o2, A[1] + uy * t + ny * o2];
      const open = (t: number, o2: number) => { const [x, y] = at(t, o2); return inLot(x, y) && !inBld(x, y); };
      // NO LAWN AGAINST A WALL: a paved apron along the building, turned round its corners
      if (base === "lawn" && open(L / 2, apronW / 2)) {
        const e0 = open(-apronW / 2, apronW / 2) ? apronW : 0, e1 = open(L + apronW / 2, apronW / 2) ? apronW : 0;
        this.layFlat(PAVE, [at(-e0, 0), at(L + e1, 0), at(L + e1, apronW), at(-e0, apronW)], 0.025 + zb, [j, j, j]);
      }
      if (L < 6) continue;
      // what lies out from this wall: the street, the lot line, or the building again (a court)
      let D = 0.5, end: "lot" | "street" | "court" = "lot";
      for (; D < 46; D += 0.5) {
        const x = mx + nx * D, y = my + ny * D;
        if (inBld(x, y)) { end = "court"; break; }
        if (!inLot(x, y)) { end = this.lotAt2D(x + nx * 1.5, y + ny * 1.5) ? "lot" : "street"; break; }
      }
      if (end === "street" || D < 4) continue;
      const along = Math.atan2(uy, ux);
      if (end === "court") {
        // A COURT. Each of the two walls that face across it lays its own half.
        const half = D / 2;
        if (base === "lawn") {
          // a garden court: a path down the middle, a tree, a bench beside the path
          if (D >= 7 && L >= 8) {
            this.layFlat(PAVE, [at(1, half - 0.9), at(L - 1, half - 0.9), at(L - 1, half), at(1, half)], 0.026 + zb, [j, j, j]);
            for (let t = 4 + rnd() * 3; t < L - 3; t += 10 + rnd() * 4) {
              const [x, y] = at(t, half * 0.5), sz = 0.7 + rnd() * 0.3;
              if (half * 0.5 > 2.4 * sz && free(x, y, 2.2 * sz)) tree(x, y, zb, sz);
              const [bx, by] = at(t + 3, half - 1.6); if (free(bx, by, 1)) this.putInst("bench", bx, by, zb, 1, along + Math.PI, bbl);
            }
          }
        } else {
          // a paved court in flags, planters and a tree in a grate down its middle
          this.layFlat(PLAZA, [at(0.3, 0.3), at(L - 0.3, 0.3), at(L - 0.3, half), at(0.3, half)], 0.026 + zb, [j, j, j]);
          if (D >= 8) for (let t = 4 + rnd() * 3; t < L - 3; t += 8 + rnd() * 4) {
            const [x, y] = at(t, half - 1.3);
            if (!free(x, y, 1.6)) continue;
            if (rnd() < 0.5 && half > 4) { this.putInst("grate", x, y, 0.03 + zb, 1, along, bbl); tree(x, y, 0.03 + zb, 0.75 + rnd() * 0.25); }
            else this.putInst("planter", x, y, 0.03 + zb, 1, along, bbl);
          }
        }
        continue;
      }
      if (walkup && base === "lawn") {
        // gardens a house wide (6-7.5 m), fenced from each other and at the bottom
        const w = 6 + rnd() * 1.5, n = Math.max(1, Math.floor(L / w)), ww = L / n, depth = Math.min(D - 0.6, 14);
        for (let g = 0; g <= n; g++) {
          // the party fences, running out from the wall
          for (let o2 = 1.5; o2 < depth - 1; o2 += 3) { const [x, y] = at(g * ww, o2 + 1.5); if (inLot(x, y)) this.putInst("fence", x, y, zb, 1, along + Math.PI / 2, bbl); }
        }
        for (let g = 0; g < n; g++) {
          // the back fence
          for (let t = g * ww + 1.5; t < (g + 1) * ww - 1; t += 3) { const [x, y] = at(t, depth); if (inLot(x, y)) this.putInst("fence", x, y, zb, 1, along, bbl); }
          const tc = (g + 0.5) * ww;
          // the patio by the back door
          { const [x, y] = at(tc, 1.4); if (inLot(x, y)) this.putInst("patio", x, y, 0.03 + zb, 1, along, bbl, [0.46 + rnd() * 0.1, 0.43 + rnd() * 0.08, 0.38 + rnd() * 0.06]); }
          const r = rnd();
          if (r < 0.55 && depth > 6) { const [x, y] = at(tc + (rnd() - 0.5) * ww * 0.4, depth * (0.55 + rnd() * 0.25)); const sz = 0.65 + rnd() * 0.4; if (free(x, y, 2 * sz)) tree(x, y, zb, sz); }
          else for (let b = 0; b < 2; b++) { const [x, y] = at(g * ww + 1 + rnd() * (ww - 2), depth - 1); if (free(x, y, 0.8)) this.putInst("bush", x, y, zb, 0.6 + rnd() * 0.4, rnd() * 6.28, bbl, [0.3, 0.45, 0.2], 0.8); }
          if (rnd() < 0.5) { const [x, y] = at(tc + (rnd() < 0.5 ? -1 : 1) * ww * 0.25, depth * 0.5); if (free(x, y, 1)) this.putInst("flowerbed", x, y, zb, 0.55, 0, bbl, [0.85, 0.45 + rnd() * 0.3, 0.5]); }
          if (rnd() < 0.3 && depth > 7) { const [x, y] = at(g * ww + 1.6, depth - 1.6); if (free(x, y, 1.4)) this.putInst("shed", x, y, zb, 1, along, bbl, [0.55 + rnd() * 0.3, 0.5 + rnd() * 0.25, 0.4 + rnd() * 0.2]); }
        }
      } else if (walkup) {
        // a paved yard behind an old tenement: a tree in a pit, a shed against the back line
        const depth = Math.min(D - 0.6, 14);
        for (let t = 3 + rnd() * 3; t < L - 2; t += 8 + rnd() * 4) {
          const r = rnd();
          if (r < 0.45 && depth > 5) { const [x, y] = at(t, depth * (0.5 + rnd() * 0.25)); const sz = 0.6 + rnd() * 0.3; if (free(x, y, 2 * sz)) { this.putInst("grate", x, y, 0.03 + zb, 1, along, bbl); tree(x, y, 0.03 + zb, sz); } }
          else if (r < 0.7 && depth > 6) { const [x, y] = at(t, depth - 1.4); if (free(x, y, 1.4)) this.putInst("shed", x, y, zb, 1, along, bbl, [0.55 + rnd() * 0.3, 0.5 + rnd() * 0.25, 0.4 + rnd() * 0.2]); }
        }
      } else if (postwar || cls === "office" || cls === "retail") {
        const service = !postwar;
        // A PARKING COURT where the depth takes a row of bays (5 m) and an
        // aisle, and a car can reach it: the aisle's own line is followed out
        // past either end of the wall, 3.2 m wide, clear of the building, to
        // a lot line with a street beyond it.
        let parked = false;
        if (D >= (service ? 9 : 12) && L >= 12 && (service || rnd() < 0.7)) {
          const dd = Math.min(D - 0.5, service ? 14 : 20), oa = Math.max(2.1, (dd - 5.2) / 2 + 0.3);
          const drive = (dir: 1 | -1): number => {
            const t0 = dir > 0 ? L - 0.5 : 0.5;
            for (let s = 0; s < 70; s++) {
              const t = t0 + dir * s;
              const [x, y] = at(t, oa), [xa, ya] = at(t, oa - 1.6), [xb, yb] = at(t, oa + 1.6);
              if (inBld(x, y) || inBld(xa, ya) || inBld(xb, yb)) return -1;
              if (!inLot(x, y)) { const g = this.groundAt(...at(t + dir * 1.5, oa)); return g === "walk" || g === "road" ? s : -1; }
              if (!inLot(xa, ya) || !inLot(xb, yb)) return -1;
            }
            return -1;
          };
          const s1 = drive(1), s0 = s1 < 0 ? drive(-1) : -1;
          if (s1 >= 0 || s0 >= 0) {
            parked = true;
            if (base !== "work") {
              hard.push([at(0.5, 0.5), at(L - 0.5, 0.5), at(L - 0.5, dd), at(0.5, dd)]);
              this.layFlat(WORK, hard[hard.length - 1], 0.028 + zb, [j, j, j]);
              // the drive, from the court's end to the street
              const ta = s1 >= 0 ? L - 0.5 : 0.5 - s0, tb = s1 >= 0 ? L - 0.5 + s1 : 0.5;
              if (tb - ta > 0.5) { hard.push([at(ta, oa - 1.6), at(tb, oa - 1.6), at(tb, oa + 1.6), at(ta, oa + 1.6)]); this.layFlat(WORK, hard[hard.length - 1], 0.028 + zb, [j, j, j]); }
            }
            // a row of bays at the far side, cars nose-in, a painted line between them
            for (let t = 2; t < L - 2; t += 2.6) {
              const [lx, ly] = at(t - 1.3, dd - 2.7);
              if (inLot(lx, ly) && !inBld(lx, ly)) this.layFlat(PLAZA, [at(t - 1.36, dd - 5.2), at(t - 1.24, dd - 5.2), at(t - 1.24, dd - 0.3), at(t - 1.36, dd - 0.3)], 0.031 + zb, [1.4, 1.4, 1.36]);
              if (rnd() < (service ? 0.6 : 0.3)) continue;
              const [x, y] = at(t, dd - 2.7);
              if (free(x, y, 1.3)) this.putInst(rnd() < 0.62 ? "lotcar" : "lotsuv", x, y, 0.03 + zb, 1, along + Math.PI / 2, bbl, CARC[(rnd() * CARC.length) | 0]);
            }
          }
        }
        if (!parked && postwar && base === "lawn") {
          // a lawn with benches under trees
          for (let t = 4; t < L - 3; t += 9 + rnd() * 4) {
            const [x, y] = at(t, Math.min(D * 0.5, 6)), sz = 0.8 + rnd() * 0.4;
            if (free(x, y, 2.4 * sz)) tree(x, y, zb, sz);
            const [bx, by] = at(t + 2.5, 1.6 + apronW); if (free(bx, by, 1)) this.putInst("bench", bx, by, zb, 1, along + Math.PI, bbl);
          }
        } else if (!parked && postwar) {
          // a paved yard behind a newer apartment house: trees in pits, a planter by the door
          for (let t = 4 + rnd() * 3; t < L - 3; t += 9 + rnd() * 4) {
            const [x, y] = at(t, Math.min(D * 0.5, 6)), sz = 0.7 + rnd() * 0.3;
            if (rnd() < 0.6) { if (free(x, y, 2.2 * sz)) { this.putInst("grate", x, y, 0.03 + zb, 1, along, bbl); tree(x, y, 0.03 + zb, sz); } }
            else { const [px, py] = at(t, 1.5); if (free(px, py, 1.2)) this.putInst("planter", px, py, 0.03 + zb, 1, along, bbl); }
          }
        }
        if (service) {
          // dumpsters by the back door, condensers on pads
          const t0 = 1.5 + rnd() * Math.max(0, L - 6);
          for (let d = 0; d < 1 + (rnd() < 0.5 ? 1 : 0); d++) { const [x, y] = at(t0 + d * 2.3, 1.3); if (free(x, y, 1)) this.putInst("dumpster", x, y, 0.02 + zb, 1, along, bbl, rnd() < 0.5 ? [0.18, 0.32, 0.2] : [0.2, 0.26, 0.42]); }
          if (rnd() < 0.6) { const [x, y] = at(Math.min(L - 2, t0 + 6), 1.5); if (free(x, y, 1.2)) this.putInst("hvac", x, y, 0.02 + zb, 0.55, along, bbl); }
        }
      } else if (works && D >= 8) {
        // trailers against the wall and stacked pallets
        for (let t = 3; t < L - 3; t += 4.5) {
          if (rnd() < 0.45) continue;
          const [x, y] = at(t, 7.5);
          if (free(x, y, 1.6)) this.putInst("trailer", x, y, 0.02 + zb, 1, along + Math.PI / 2, bbl, rnd() < 0.5 ? [0.85, 0.85, 0.83] : [0.6, 0.2, 0.15]);
        }
        for (let p = 0; p < 3; p++) { const [x, y] = at(1 + rnd() * (L - 2), 1.6 + rnd()); if (free(x, y, 0.8)) this.putInst("pallets", x, y, 0.02 + zb, 1, along + rnd() * 0.3, bbl); }
      }
    }
    // GROUNDS, NOT A FIELD. The lawn of a post-war apartment house is planted:
    // a tree to every 260 m2 or so of open ground: a mature oak or plane (8-11 m
    // across) where there is room for its crown, a smaller tree where there
    // is not, none on the car park, and each clear of the next. [K] the spacing is
    // judged from garden-apartment estates, not measured.
    if (base === "lawn" && postwar) {
      let built = 0; for (const o of outlines) built += Math.abs(ringArea(o));
      const nt = Math.min(16, Math.round((area - built) / 260));
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const placed: number[][] = [];
      const onHard = (x: number, y: number, r: number) => hard.some((q) => PolyGrid.inRing(q, x, y) || PolyGrid.inRing(q, x + r, y) || PolyGrid.inRing(q, x - r, y) || PolyGrid.inRing(q, x, y + r) || PolyGrid.inRing(q, x, y - r));
      for (let i = 0, tries = 0; i < nt && tries < nt * 30; tries++) {
        const x = x0 + rnd() * (x1 - x0), y = y0 + rnd() * (y1 - y0);
        // the trunk stands 2.4 m off any wall; the big tree goes where its
        // crown has 4.2 m, the small one anywhere else
        if (!free(x, y, 2.4) || onHard(x, y, 2)) continue;
        const big = free(x, y, 4.2) && rnd() < 0.75, sc = big ? 0.75 + rnd() * 0.3 : 0.9 + rnd() * 0.35, r = big ? 5.3 * sc : 2.6 * sc;
        if (placed.some((q) => Math.hypot(q[0] - x, q[1] - y) < (q[2] + r) * 0.8)) continue;
        if (big) {
          this.putInst("oaktrunk", x, y, zb, sc, rnd() * 6.28, bbl);
          this.putInst("oakcrown", x, y, zb, sc, rnd() * 6.28, bbl, [0.3, 0.46, 0.2]);
        } else tree(x, y, zb, sc);
        placed.push([x, y, r]);
        i++;
      }
    }
    NAMES.forEach((nm, i) => this.note(bbl, nm, starts[i]));
  }

  private async buildCity() {
    // the top volume per deed takes the cornice and the plant
    const topZ = new Map<string, number>();
    for (const v of this.volumes) if (v.b && !v.k) topZ.set(v.b, Math.max(topZ.get(v.b) ?? 0, v.z1));
    // the skyline's landmarks, chosen before anything is drawn (planSignatures)
    const sigOf = this.planSignatures(topZ);
    // VACANT LOTS. Downtown a hole in the street wall is a surface car park;
    // elsewhere it is an old lot or open ground (emptyLot).
    const lotPark = new Buf(), lotGravel = new Buf(), lotCrop = new Buf(), lotOld = new Buf(), lotPaint = new Buf();
    for (const v of this.volumes) {
      await this.breathe();
      if (!v.k) continue;
      let ring = v.r.map((p) => this.project(p));
      if (ring.length < 3) continue;
      if (ringArea(ring) < 0) ring = ring.slice().reverse();
      // THREE KINDS OF EMPTY. Downtown a hole in the street wall is a surface
      // car park; in the working middle a gravel yard; out past where the town
      // has reached, land nobody has built on yet is rough grass.
      const downtown = (v.ds ?? 50) >= 62;
      const outskirts = (v.ds ?? 50) < 38;   // the classic map's fringe line
      // THE COUNTRY PAST THE TOWN. Out on the fringe an empty lot is not a
      // lawn: it is a market garden in rows, a hedged pasture, or a fenced
      // scrub lot, and the bigger holdings carry a farmhouse and a barn and a
      // track in from the road. All of it hangs on the lot's deed, so it is
      // cleared the day somebody builds there.
      const kk = keyOf(v.b || `${v.r[0][0]},${v.r[0][1]}`);
      const roll = hash01(kk ^ 0xfa12, this.seed);
      // THE EDGE OF TOWN (round 29). Out where demand is thin an empty lot is
      // not a farm: it is an overgrown field, or a parking lot nobody has
      // resurfaced in decades. The poorer the ground, the more of the lots
      // are the old asphalt, and the rougher the grass.
      const ds = v.ds ?? 50;
      // (and in the working middle of town, where an empty lot used to be a
      // bare gravel yard, it is a surface lot as often as a field)
      // (among houses in town an old car park is the exception: one lot in twelve)
      const edge = downtown ? "" : roll < (ds < 22 ? 0.4 : outskirts ? 0.2 : v.zn === 1 ? 0.08 : 0.45) ? "old" : "field";
      // every other empty lot is open ground of some kind (emptyLot)
      if (edge === "field") { this.emptyLot(ring, kk, v.b || "", ds, v.zn === 1); continue; }
      const farmKind = "" as string;   // (the farms went with round 29; dressFarm is kept for the fringe it may come back to)
      // how far gone it is: tidy at demand 60, rough below 30, derelict below 22
      const scruff = Math.max(0, Math.min(1, (60 - ds) / 45));
      // A DOWNTOWN LOT IS NOT ONE LOT. Most are asphalt, sealed black or worn
      // to grey; a few are poured concrete; and a cheap temporary lot on a
      // site waiting for its building is crushed stone with no paint at all
      const surf = hash01(kk ^ 0x51ab, this.seed);
      const gravelLot = downtown && surf < 0.14;
      const lotTint = !downtown ? null : surf < 0.14 ? [1, 1, 1] : surf < 0.42 ? [0.78, 0.78, 0.8] : surf < 0.82 ? [1.18, 1.17, 1.15] : [2.05, 2.0, 1.92];
      const B = gravelLot ? lotGravel : downtown ? lotPark : lotOld;
      let tris: number[][] = [];
      try { tris = THREE.ShapeUtils.triangulateShape(ring.map(([x, y]) => new THREE.Vector2(x, y)), []); } catch { continue; }
      // crops run in rows along the lot's long side
      let ld = [1, 0];
      {
        let ll = -1;
        for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; ld = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; } }
      }
      for (const t of tris) {
        for (const i of t) {
          const [x, y] = ring[i];
          // asphalt tiles every 11 m (the old 5 m tile read as a grid of squares from above)
          const uv = farmKind === "crop" ? [(x * ld[0] + y * ld[1]) / 16, (-x * ld[1] + y * ld[0]) / 3.2] : B === lotPark || B === lotOld ? [x / 11, y / 11] : [x / 5, y / 5];
          const fc = lotTint && B === lotPark ? lotTint : [1, 1, 1];
          B.pos.push(x, y, 0.03); B.nrm.push(0, 0, 1); B.uv.push(uv[0] + (kk % 97) * 0.13, uv[1] + (kk % 89) * 0.17); B.col.push(fc[0], fc[1], fc[2]);
        }
      }
      if (farmKind) this.dressFarm(ring, farmKind, kk, v.b || "", lotGravel);
      if (edge) this.dressEdge(ring, kk, v.b || "", scruff);
      // THE CAR PARK, LAID OUT: bays and aisles, painted, filled as the
      // demand round it fills them (designLot). An old lot keeps its faded
      // lines and a car or two; a gravel lot is parked by eye.
      if (downtown) this.designLot(ring, kk, v.ds ?? 50, gravelLot ? "gravel" : surf > 0.82 ? "concrete" : "asphalt", lotPaint);
      else if (edge === "old") this.designLot(ring, kk, v.ds ?? 50, "old", lotPaint);
    }
    if (lotPark.count) {
      const m = new THREE.Mesh(lotPark.geometry(), new THREE.MeshStandardMaterial({ map: this.parkingTex(), roughness: 0.9, envMapIntensity: 0.2, vertexColors: true }));
      m.receiveShadow = true; this.scene.add(m);
    }
    if (lotPaint.count) {
      // road paint lies on the asphalt: pulled toward the eye so it never fights the surface under it
      const m = new THREE.Mesh(lotPaint.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, envMapIntensity: 0.2, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      m.receiveShadow = true; this.scene.add(m);
    }
    if (lotOld.count) {
      const m = new THREE.Mesh(lotOld.geometry(), new THREE.MeshStandardMaterial({ map: this.oldLotTex(), roughness: 0.95, envMapIntensity: 0.12, vertexColors: true }));
      m.receiveShadow = true; this.scene.add(m);
    }
    if (lotCrop.count) {
      this.cropMat.map = this.cropTex();
      const m = new THREE.Mesh(lotCrop.geometry(), this.cropMat);
      m.receiveShadow = true; this.scene.add(m);
    }
    if (lotGravel.count) {
      this.gravelMat = snowsOver(new THREE.MeshStandardMaterial({ map: this.gravelTex(), roughness: 1, envMapIntensity: 0.15 }), 0.75);
      const m = new THREE.Mesh(lotGravel.geometry(), this.gravelMat);
      m.receiveShadow = true; this.scene.add(m);
    }
    await this.lotGrounds();
    for (const v of this.volumes) {
      await this.breathe();
      if (v.k) continue;                                   // vacant lots: dressed above
      const ring = v.r.map((p) => this.project(p));
      if (ring.length < 3) continue;
      const k = keyOf(v.b || `${v.r[0][0]},${v.r[0][1]}`);
      if (v.d) {
        // ships, cranes and sheds: plain painted steel
        this.addVolume(ring, v.z0, v.z1, "plain", [1, 1, 1], "", true, false, k);
        continue;
      }
      const top = topZ.get(v.b) ?? v.z1;
      const fam = familyFor(v.c, v.y || 1950, top, hash01(k ^ 0x3c1f, this.seed), v.t ?? 4, this.nbOf(ring));
      if (v.z1 >= top - 0.01 && v.b) this.famOf.set(v.b, `${fam}|${Math.round(top)}|${v.y || 0}|${v.c}`);
      const tints = TINTS[fam];
      // a district's buildings mostly share a batch of the same brick or paint
      const tr = hash01(k, this.seed);
      const t = tints[tr < 0.55 ? ((v.t ?? 0) * 3 + 1) % tints.length : Math.floor(((tr - 0.55) / 0.45) * tints.length)];
      // a trading ground floor, by what the building is: the iron front
      // always; the old walk-up often; the new mixed-use block as a rule
      const fb = baseOf(fam);
      const shopP = ({ castiron: 1, brick: 0.5, gothic: 0.3, georgian: 0.2, romanesque: 0.3, buff: 0.3, stone: 0.3, terracotta: 0.4, modern: 0.35, whitebrick: 0.2,
        stucco: 0.25, moderne: 0.4, midcentury: 0.3, fibercement: 0.5, metalpanel: 0.45, stackbrick: 0.5, rainscreen: 0.4, timber: 0.4 } as Record<string, number>)[fb] ?? 0;
      const shop = v.c === "retail" || (v.c !== "industrial" && hash01(k ^ 0x51ab, this.seed) < shopP);
      // A LANDMARK stands on its base footprint alone: its tiers, taper and
      // top are the form's own (signatureTower), so the deed's other volumes
      // are not drawn
      const sig = v.b ? sigOf.get(v.b) : undefined;
      if (sig) {
        if (sig.base === v) {
          this.famOf.set(v.b, `${fam}|${Math.round(top)}|${v.y || 0}|${v.c}`);
          if (!this.signatureTower(ring, top, fam, t, v.b, k, shop, v.c, sig.key)) this.addVolume(ring, 0, top, fam, t, v.b, true, true, k, shop, false, v.c, v.y || 0);
          const d = this.deedOf(v.b);
          d.height = Math.max(d.height, top);
          d.ring = ring;
        }
        continue;
      }
      // old low brick houses keep a pitched roof: a row of 1890s three-storey
      // walk-ups is a run of gables, not a run of flat decks
      const isTop = v.z1 >= top - 0.01 || v.x === 1;
      const pitched = isTop && !FLAT_ROOFED.has(fam) && (fb === "brick" || fb === "clapboard" || fb === "georgian" || fb === "tudor" || fb === "stucco" || fb === "gothic") && (v.y || 1950) < 1950 && v.z1 <= 16 && v.r.length === 4
        && Math.abs(ringArea(ring)) < 450 && hash01(k ^ 0x9177, this.seed) < 0.8;
      // THE WEDDING CAKE. Under the 1916 zoning resolution a tower could rise
      // straight only so far before it had to step back from the street, and
      // the pre-war skyline is those setbacks: a full-lot base, one or two
      // terraces, a slimmer shaft. Three in four of the pre-war masonry
      // towers step back; the tiers keep the volume's own height and wear
      // cornices on their terraces.
      const preWarTower = isTop && v.z0 < 0.5 && top > 70 && (v.y || 1950) < 1946
        && (fb === "deco" || fb === "decobrick" || fb === "stone" || fb === "terracotta") && hash01(k ^ 0x1916, this.seed) < 0.75
        // the 2000s limestone apartment tower revived the setback on purpose
        || isTop && v.z0 < 0.5 && top > 60 && fb === "newstone" && hash01(k ^ 0x1916, this.seed) < 0.7
        // THE 1916 RESOLUTION'S WHOLE REACH (SKYLINE_LOOK_PLAN round 23). It
        // was not only the towers: anything built from 1916 until the 1961
        // code that rose past the height its street allowed (about one and a
        // half to two and a half times the street's width: 40 m here) had to
        // step back, so the mid-rise masonry of the 1920s and the white-brick
        // apartment houses of the 1950s step too. Built before 1916, nothing did.
        || isTop && v.z0 < 0.5 && top > 70 && (v.y || 0) >= 1946 && (v.y || 0) < 1962 && fb === "whitebrick" && hash01(k ^ 0x1916, this.seed) < 0.75;
      // one step back for the mid-rise of the same years (40-70 m)
      const zoned = !preWarTower && isTop && v.z0 < 0.5 && top > 40 && top <= 70 && (v.y || 0) >= 1916 && (v.y || 0) < 1962
        && (fb === "deco" || fb === "decobrick" || fb === "stone" || fb === "terracotta" || fb === "whitebrick" || fb === "brick" || fb === "buff")
        && v.r.length <= 12 && hash01(k ^ 0x1916, this.seed) < 0.6;
      let topRing = ring;
      let rowDone = false;
      if (preWarTower) {
        let cx = 0, cy = 0;
        for (const [x, y] of ring) { cx += x; cy += y; }
        cx /= ring.length; cy /= ring.length;
        const at = (f: number) => ring.map(([x, y]) => [cx + (x - cx) * f, cy + (y - cy) * f] as P2);
        const h1 = v.z1 * (0.5 + 0.15 * hash01(k ^ 0x51, this.seed)), h2 = v.z1 * 0.82;
        this.addVolume(ring, v.z0, h1, fam, t, v.b, true, false, k, shop, false, v.c);
        this.addVolume(at(0.84), h1, h2, fam, t, v.b, true, false, k);
        topRing = at(0.68);
        this.addVolume(topRing, h2, v.z1, fam, t, v.b, true, true, k);
      } else if (zoned) {
        // a full-lot base to the street's height, a terrace with its own
        // cornice, then the upper floors set three to five metres back
        let cx = 0, cy = 0;
        for (const [x, y] of ring) { cx += x; cy += y; }
        cx /= ring.length; cy /= ring.length;
        let rad = Infinity;
        for (const [x, y] of ring) rad = Math.min(rad, Math.hypot(x - cx, y - cy));
        const back = Math.min(3 + 2 * hash01(k ^ 0x1917, this.seed), rad * 0.3);
        const ins = insetRing(ring, back);
        const upper = ins && ringArea(ins) > 0 && ins.every(([x, y]) => PolyGrid.inRing(ring, x, y)) ? ins : ring.map(([x, y]) => [cx + (x - cx) * 0.8, cy + (y - cy) * 0.8] as P2);
        const fhz = this.families[fam]?.floorH ?? 3.2;
        const h1 = Math.max(fhz * 4, Math.round((v.z1 * (0.62 + 0.13 * hash01(k ^ 0x1918, this.seed))) / fhz) * fhz);
        this.addVolume(ring, v.z0, h1, fam, t, v.b, true, false, k, shop, false, v.c, v.y || 0);
        topRing = upper;
        this.addVolume(upper, h1, v.z1, fam, t, v.b, true, true, k, false, false, v.c, v.y || 0);
        this.feat("zoned", v.b);
      } else if (isTop && v.z0 < 0.5 && fb !== "industrial" && fb !== "daylight" && fb !== "plain" && (top < 40 ? !TOWER_FAMS.has(fam) : true) && this.rowOf(ring, v, fam, k, shop, top >= 40)) {
        // drawn as a row of houses (rowOf), each with its own top: the
        // building-wide crown below would float a footprint-long penthouse
        // over the row at the original height
        rowDone = true;
      } else if (isTop && v.z0 < 0.5 && !pitched && fb !== "brutalist" && ((top >= 24 && TOWER_FAMS.has(fam)) || (top > 30 && (v.y || 0) >= 1945 && (fb === "brick" || fb === "buff")))) {
        topRing = this.massing(ring, v.z0, v.z1, fam, t, v.b, k, shop, v.c, v.y || 0);
      } else if (isTop && v.z0 < 0.5 && !pitched) {
        topRing = this.styledVolume(ring, v.z0, v.z1, fam, t, v.b, k, shop, v.c, v.y || 0);
      } else {
        this.addVolume(ring, v.z0, v.z1, fam, t, v.b, isTop, true, k, shop, pitched, v.c, v.y || 0);
      }
      // A TOWER ENDS IN SOMETHING. A deco tower steps back twice and finishes
      // in a spire; a glass tower carries a recessed mechanical crown and a
      // mast; a stone office takes one setback. Only on the building's own top.
      if (isTop && !rowDone) this.towerTop(topRing.length ? topRing : ring, v.z1, top, fam, t, v.b, k, "auto");
      const d = this.deedOf(v.b);
      d.height = Math.max(d.height, v.z1);
      if (!d.ring) d.ring = ring;
    }
    this.buildWaterfront();
    await this.flushBufs();
    await this.breathe(true);
    this.flushInst();
    await this.breathe(true);
    // a shadow catcher over MapLibre's ground: transparent except where a
    // building or a tree stands between it and the sun
    const catcher = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), this.catcherMat);
    // THE FLICKER. The catcher stood at 4 cm, a centimetre over the lot
    // grounds and yards (2-3 cm) and UNDER the park turf (4.6 cm). From a few
    // hundred metres the depth buffer cannot part surfaces a centimetre
    // apart, so pixel by pixel and frame by frame the catcher won or lost
    // against the ground under it, and the ground's shadows came and went as
    // the camera moved (the owner found it with ?noshadows, which hides the
    // catcher). It now floats 20 cm up, clear of every flat ground surface
    // (kerbs are 15 cm), and is drawn a little forward in the depth test, so
    // it wins over the ground outright and still loses to anything standing
    // on it.
    catcher.position.z = 0.2; catcher.receiveShadow = true; catcher.renderOrder = -1;
    catcher.visible = this.quality !== "low" && !NO_SHADOWS;
    this.catcher = catcher;
    this.scene.add(catcher);
    // THE HARBOUR. MapLibre paints the water flat; over it, the land cut out,
    // goes a sea with a bottom, a surf and a wind (seaMaterial), drawn nearly
    // opaque out on the open water and clearing at the waterline so the wet
    // sand of the shore bands shows through.
    const landLL = (this.ctx as { land?: P2[] }).land;
    if (landLL && landLL.length >= 4) {
      const land = landLL.map((q) => this.project(q));
      const outer = new THREE.Shape([new THREE.Vector2(-30000, -30000), new THREE.Vector2(30000, -30000), new THREE.Vector2(30000, 30000), new THREE.Vector2(-30000, 30000)]);
      const holePts = (ringArea(land) > 0 ? land.slice().reverse() : land).map(([x, y]) => new THREE.Vector2(x, y));
      outer.holes.push(new THREE.Path(holePts));
      const dry = ((this.ctx as { shore?: { ring: P2[]; kind: string }[] }).shore ?? [])
        .map((d) => ({ ring: d.ring.map((q) => this.project(q)), hard: d.kind === "seawall" || d.kind === "pier" || d.kind === "breakwater" }));
      const field = shoreField(land, dry);
      await this.breathe(true);
      const sea = new THREE.Mesh(new THREE.ShapeGeometry(outer), seaMaterial(field, this.waves[0]?.tex ?? rippleNormal(), this.skyEnv));
      await this.breathe(true);
      sea.position.z = 0.02; sea.receiveShadow = true; sea.renderOrder = -3;
      this.scene.add(sea);
      // the park ponds take the same glossy, rippled skin
      const ponds = (this.ctx as { ponds?: P2[][] }).ponds ?? [];
      const shapes: THREE.Shape[] = [];
      for (const pr of ponds) {
        const r = pr.map((q) => this.project(q));
        if (r.length >= 3) shapes.push(new THREE.Shape(r.map(([x, y]) => new THREE.Vector2(x, y))));
      }
      if (shapes.length) {
        const pm = new THREE.Mesh(new THREE.ShapeGeometry(shapes), addMirror(new THREE.MeshStandardMaterial({
          color: 0x14425e, roughness: 0.1, metalness: 0.0, transparent: true, opacity: 0.4, envMapIntensity: 1.5, depthWrite: false,
          normalMap: this.waveTex(1), normalScale: new THREE.Vector2(0.7, 0.7), envMap: this.skyEnv,
        }), true));
        pm.position.z = 0.025; pm.receiveShadow = true; pm.renderOrder = -3;
        this.scene.add(pm);
      }
    }
  }

  private async flushBufs() {
    for (const [name, b] of this.bufs) {
      if (!b.count) continue;
      await this.breathe();
      const mat = name.startsWith("w:") ? this.families[name.slice(2)].mat
        : isRoof(name) ? this.roofMatOf(name) : name === "dark" ? this.darkMat : name === "pier" ? this.pierMat() : name === "contact" ? this.contactMat : this.lotMat(name) ?? this.trimMat;
      const old = this.meshes.get(name);
      if (old) { this.scene.remove(old); old.geometry.dispose(); }
      const geo = await paceSteps(b.geometrySteps(), () => this.breathe());
      // THE GPU KEEPS ITS OWN COPY. Position and colour are rewritten
      // after the build (a demolition flattens, a tint repaints); nothing reads the rest again, so their arrays are let
      // go once uploaded instead of sitting in the heap for the whole session.
      // (the walls keep `aoh` too: it carries each building's vacancy, which moves; paintOcc)
      for (const k of ["normal", "uv", "aoh", "paint", "trimc", "accent"]) {
        if (k === "aoh" && name.startsWith("w:")) continue;
        (geo.getAttribute(k) as THREE.BufferAttribute).onUpload(function (this: THREE.BufferAttribute) {
          this.array = new Float32Array(0);
        });
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = name !== "contact"; mesh.receiveShadow = name !== "contact"; mesh.frustumCulled = false;
      if (name === "contact") { mesh.renderOrder = 2; mesh.visible = this.quality !== "low"; }
      if (name === "relief") mesh.visible = this.quality !== "low";
      this.scene.add(mesh); this.meshes.set(name, mesh);
    }
    // the buffers are spent (Buf.geometry); a later build starts on fresh ones
    this.bufs = new Map();
    await paceSteps(this.bindRangesSteps(this.deeds, this.meshes), () => this.breathe());
  }

  /** Point each deed's ranges at the mesh they live in, and keep their base colours so state tints can be undone. */
  private bindRanges(deeds: Map<string, Deed>, meshes: Map<string, THREE.Mesh>) { runSteps(this.bindRangesSteps(deeds, meshes)); }
  private *bindRangesSteps(deeds: Map<string, Deed>, meshes: Map<string, THREE.Mesh>): Generator<void, void> {
    // one float32 copy of each mesh's colours, and every range a window on it:
    // a copied number[] per range was 24 bytes a vertex across the whole city
    const bases = new Map<THREE.Mesh, Float32Array>();
    let n = 0;
    for (const [, d] of deeds) {
      if (++n % 2048 === 0) yield;
      for (const r of d.ranges) {
        r.mesh = meshes.get(r.buf);
        if (!r.mesh) continue;
        let all = bases.get(r.mesh);
        if (!all) { bases.set(r.mesh, (all = ((r.mesh.geometry.getAttribute("color") as THREE.BufferAttribute).array as Float32Array).slice())); yield; }
        r.base = all.subarray(r.start * 3, (r.start + r.count) * 3);
      }
    }
  }

  private geomFor(kind: string): { g: THREE.BufferGeometry; mat: THREE.Material; colored?: boolean } {
    const merge = (parts: THREE.BufferGeometry[]) => {
      const pos: number[] = [], nrm: number[] = [];
      for (const p of parts) {
        const q = p.index ? p.toNonIndexed() : p;
        pos.push(...(q.getAttribute("position").array as Float32Array));
        nrm.push(...(q.getAttribute("normal").array as Float32Array));
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
      return g;
    };
    const box = (w: number, d: number, h: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, d, h).translate(x, y, z + h / 2);
    const cyl = (r: number, h: number, z = 0, seg = 10) => new THREE.CylinderGeometry(r, r, h, seg).rotateX(Math.PI / 2).translate(0, 0, z + h / 2);
    switch (kind) {
      // a shopfront pier, and a length of its fascia and cornice (round 21)
      case "shoppier": return { g: merge([box(0.5, 0.22, 4.1, 0, -0.11, 0), box(0.62, 0.3, 0.2, 0, -0.15, 0)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }), colored: true };
      case "shopcorn": return { g: merge([box(2.8, 0.1, 0.8, 0, -0.05, 3.35), box(2.8, 0.36, 0.22, 0, -0.18, 4.15)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }), colored: true };
      // the shop bay, facing local -y (out of a counter-clockwise wall)
      case "awning": {
        const canopy = new THREE.BoxGeometry(4.6, 1.5, 0.07).rotateX(0.42).translate(0, -0.72, 3.05);
        return { g: merge([canopy, box(4.6, 0.05, 0.32, 0, -1.42, 2.42)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), colored: true };
      }
      // a stoop: three flights of brownstone up to a dark door, facing local -y
      case "stoop": return { g: merge([box(1.9, 2.6, 0.45, 0, -1.3, 0), box(1.9, 1.75, 0.45, 0, -0.88, 0.45), box(1.9, 0.9, 0.45, 0, -0.45, 0.9),
        box(0.14, 2.6, 0.95, -1.0, -1.3, 0.35), box(0.14, 2.6, 0.95, 1.0, -1.3, 0.35)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), colored: true };
      // a loading dock: a raised apron, a roll-up door, a canopy over it
      case "dock": return { g: merge([box(4.2, 1.4, 1.15, 0, -0.7, 0), box(3.6, 0.07, 3.6, 0, -0.04, 1.15), box(4.8, 2.0, 0.12, 0, -1.0, 5.0),
        box(0.25, 0.25, 0.5, -1.6, -1.45, 0.45), box(0.25, 0.25, 0.5, 1.6, -1.45, 0.45)]), mat: new THREE.MeshStandardMaterial({ color: 0x6a6c6c, roughness: 0.75, metalness: 0.2 }) };
      // a crown fin: a slim blade carried up past the roof, height via sz
      // a Gothic pinnacle: a shaft, a gabled cap and a crocketed spirelet, ~6 m
      case "pinnacle": return { g: merge([box(0.9, 0.9, 2.6), box(1.1, 1.1, 0.3, 0, 0, 2.6), new THREE.ConeGeometry(0.62, 3.2, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4).translate(0, 0, 4.5), cyl(0.06, 0.8, 6.1, 4)]),
        mat: new THREE.MeshStandardMaterial({ color: 0xd8d0be, roughness: 0.75 }), colored: true };
      // a stone pier carried past the roof, height via sz: the deco crown's frame
      // a round concrete column under a lifted slab, height via sz
      case "piloti": return { g: merge([cyl(0.38, 1, 0, 12)]), mat: new THREE.MeshStandardMaterial({ color: 0xc9c6bf, roughness: 0.8 }) };
      case "crownpier": return { g: merge([box(0.9, 0.75, 1, 0, -0.1, 0)]), mat: new THREE.MeshStandardMaterial({ color: 0xcfc6b4, roughness: 0.8 }) };
      case "fin": return { g: merge([box(0.35, 0.9, 1, 0, -0.2, 0)]), mat: new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.4, metalness: 0.6 }) };
      case "helipad": return { g: merge([cyl(8, 0.25, 0, 20), box(1.0, 6, 0.06, -2, 0, 0.25), box(1.0, 6, 0.06, 2, 0, 0.25), box(3, 1.0, 0.06, 0, 0, 0.25)]), mat: new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.8 }) };
      // street hardware, at real sizes; local +x points over the road
      case "signal": return { g: mergeColored([[cyl(0.1, 6.0, 0, 8), [0.2, 0.22, 0.22]], [box(4.6, 0.14, 0.16, 2.3, 0, 5.6), [0.2, 0.22, 0.22]],
        [box(0.32, 0.34, 1.0, 3.2, 0, 4.7), [0.1, 0.1, 0.08]], [box(0.32, 0.34, 1.0, 4.4, 0, 4.7), [0.1, 0.1, 0.08]], [box(0.26, 0.3, 0.6, 0.2, 0, 2.6), [0.1, 0.1, 0.08]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.4, vertexColors: true }) };
      case "sigpost": return { g: mergeColored([[cyl(0.08, 3.2, 0, 8), [0.2, 0.22, 0.22]], [box(0.3, 0.32, 0.9, 0.18, 0, 2.3), [0.1, 0.1, 0.08]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.4, vertexColors: true }) };
      // an iron manhole cover in a worn ring, and a kerb drain's grate
      case "manhole": return { g: mergeColored([[cyl(0.42, 0.012, 0, 16), [0.42, 0.41, 0.39]], [cyl(0.34, 0.02, 0, 16), [0.2, 0.19, 0.18]]]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.5, vertexColors: true }) };
      case "drain": return { g: mergeColored([[box(1.0, 0.46, 0.012), [0.46, 0.45, 0.43]], [box(0.86, 0.34, 0.02), [0.1, 0.1, 0.1]],
        ...[-0.3, -0.15, 0, 0.15, 0.3].map((x) => [box(0.05, 0.34, 0.026, x), [0.3, 0.29, 0.28]] as [THREE.BufferGeometry, number[]])]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.45, vertexColors: true }) };
      // a street tree's pit: dark mulch in a granite-edged square, flush with the flags
      case "treepit": return { g: mergeColored([[box(1.5, 1.5, 0.012), [0.62, 0.6, 0.56]], [box(1.3, 1.3, 0.02), [0.2, 0.15, 0.11]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, vertexColors: true }) };
      // two cafe tables out on the footway, two chairs each, under umbrellas
      // in the house colour; local -y is out from the shopfront
      case "cafe": {
        const parts: [THREE.BufferGeometry, number[]][] = [];
        const B = (w: number, d: number, h: number, x: number, y: number, z: number, c: number[]) => parts.push([new THREE.BoxGeometry(w, d, h).translate(x, y, z + h / 2), c]);
        const WOOD = [0.18, 0.15, 0.13], METAL = [0.12, 0.12, 0.13], CANVAS = [1, 1, 1];
        for (const tx of [-1.25, 1.25]) {
          const ty = -2.35;
          B(0.75, 0.75, 0.04, tx, ty, 0.72, WOOD);
          B(0.06, 0.06, 0.72, tx, ty, 0, METAL);
          for (const cx of [-0.62, 0.62]) { B(0.42, 0.42, 0.04, tx + cx, ty, 0.44, METAL); B(0.04, 0.42, 0.42, tx + cx * 1.38, ty, 0.46, METAL); }
          B(0.04, 0.04, 2.1, tx, ty, 0.76, METAL);
          parts.push([new THREE.ConeGeometry(1.15, 0.45, 8).rotateX(Math.PI / 2).translate(tx, ty, 2.55), CANVAS]);
        }
        return { g: mergeColored(parts), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, vertexColors: true }), colored: true };
      }
      // a row of three Sheffield hoops with two bikes locked to them, across the footway
      case "bikerack": {
        const parts: [THREE.BufferGeometry, number[]][] = [];
        const STEEL = [0.32, 0.33, 0.35], TYRE2 = [0.06, 0.06, 0.07];
        for (const x of [-0.9, 0, 0.9]) {
          parts.push([box(0.05, 0.05, 0.8, x, -0.3, 0), STEEL], [box(0.05, 0.05, 0.8, x, 0.3, 0), STEEL], [box(0.05, 0.65, 0.05, x, 0, 0.78), STEEL]);
        }
        for (const [x, c] of [[-0.45, [0.62, 0.12, 0.1]], [0.45, [0.14, 0.28, 0.5]]] as [number, number[]][]) {
          for (const y of [-0.55, 0.55]) parts.push([new THREE.TorusGeometry(0.33, 0.035, 5, 12).rotateY(Math.PI / 2).rotateZ(Math.PI / 2).translate(x, y, 0.35), TYRE2]);
          parts.push([box(0.05, 1.0, 0.05, x, 0, 0.62), c], [box(0.05, 0.05, 0.5, x, -0.15, 0.35), c], [box(0.22, 0.08, 0.05, x, -0.3, 0.9), [0.1, 0.1, 0.1]]);
        }
        return { g: mergeColored(parts), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.3, vertexColors: true }) };
      }
      // a utility trench in the parking lane: spoil and dark earth in a sawn
      // edge of fresh asphalt; traffic cones; a striped barrier on two feet
      case "roadpatch": return { g: mergeColored([[box(9.2, 2.3, 0.012), [0.22, 0.22, 0.23]], [box(7.6, 1.5, 0.02), [0.3, 0.22, 0.16]], [box(2.2, 1.0, 0.25, -1.8, 0.2, 0), [0.42, 0.34, 0.26]], [box(0.8, 0.6, 0.35, 2.4, -0.1, 0), [0.5, 0.48, 0.44]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, vertexColors: true }) };
      case "cone": return { g: mergeColored([[box(0.38, 0.38, 0.04), [0.08, 0.08, 0.08]], [new THREE.ConeGeometry(0.15, 0.68, 10).rotateX(Math.PI / 2).translate(0, 0, 0.38), [0.98, 0.38, 0.06]], [new THREE.CylinderGeometry(0.085, 0.105, 0.1, 10).rotateX(Math.PI / 2).translate(0, 0, 0.42), [0.95, 0.95, 0.93]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, vertexColors: true }) };
      case "barrier": {
        const parts: [THREE.BufferGeometry, number[]][] = [[box(0.08, 0.5, 0.06, -1.1, 0, 0), [0.1, 0.1, 0.1]], [box(0.08, 0.5, 0.06, 1.1, 0, 0), [0.1, 0.1, 0.1]], [box(0.06, 0.06, 1.0, -1.1, 0, 0), [0.9, 0.9, 0.88]], [box(0.06, 0.06, 1.0, 1.1, 0, 0), [0.9, 0.9, 0.88]]];
        for (let k = 0; k < 6; k++) parts.push([box(0.4, 0.06, 0.28, -1.0 + k * 0.4, 0, 0.62), k % 2 ? [0.95, 0.95, 0.93] : [0.85, 0.12, 0.1]]);
        return { g: mergeColored(parts), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, vertexColors: true }) };
      }
      // tactile paving: a buff pad of blister bumps, flush with the flags
      case "tactile": {
        const parts: [THREE.BufferGeometry, number[]][] = [[box(0.8, 2.4, 0.012), [0.86, 0.72, 0.4]]];
        for (let i = 0; i < 3; i++) for (let j = 0; j < 8; j++) parts.push([box(0.12, 0.12, 0.02, -0.26 + i * 0.26, -1.05 + j * 0.3, 0.012), [0.9, 0.77, 0.45]]);
        return { g: mergeColored(parts), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, vertexColors: true }) };
      }
      // a street-name sign: a grey post and two green blades at right angles
      case "streetsign": return { g: mergeColored([[cyl(0.04, 2.9, 0, 8), [0.35, 0.36, 0.37]], [box(0.9, 0.03, 0.2, 0.3, 0, 2.62), [0.1, 0.38, 0.2]], [box(0.03, 0.9, 0.2, 0, 0.3, 2.38), [0.1, 0.38, 0.2]], [box(0.7, 0.035, 0.05, 0.3, 0, 2.7), [0.92, 0.92, 0.9]], [box(0.035, 0.7, 0.05, 0, 0.3, 2.46), [0.92, 0.92, 0.9]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.3, vertexColors: true }) };
      case "meter": return { g: mergeColored([[cyl(0.035, 1.1, 0, 6), [0.3, 0.31, 0.33]], [box(0.2, 0.16, 0.32, 0, 0, 1.08), [0.16, 0.2, 0.26]], [box(0.14, 0.17, 0.1, 0, 0, 1.28), [0.7, 0.75, 0.75]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.4, vertexColors: true }) };
      case "hydrant": return { g: merge([cyl(0.14, 0.55, 0, 10), cyl(0.18, 0.1, 0.5, 10), cyl(0.1, 0.12, 0.6, 8), box(0.4, 0.09, 0.09, 0, 0, 0.36)]), mat: new THREE.MeshStandardMaterial({ color: 0xa8392c, roughness: 0.55 }) };
      case "bin": return { g: merge([cyl(0.28, 0.95, 0, 10)]), mat: new THREE.MeshStandardMaterial({ color: 0x2e4034, roughness: 0.7, metalness: 0.2 }) };
      case "shelter": return { g: mergeColored([[box(3.8, 1.5, 0.08, 0, 0, 2.45), [0.3, 0.32, 0.34]], [box(3.8, 0.04, 2.2, 0, 0.7, 0.25), [0.55, 0.65, 0.7]],
        [box(0.04, 1.4, 2.2, -1.88, 0, 0.25), [0.55, 0.65, 0.7]], [box(0.04, 1.4, 2.2, 1.88, 0, 0.25), [0.55, 0.65, 0.7]],
        [box(0.08, 0.08, 2.45, -1.86, 0.72, 0), [0.25, 0.27, 0.28]], [box(0.08, 0.08, 2.45, 1.86, 0.72, 0), [0.25, 0.27, 0.28]], [box(2.6, 0.4, 0.08, 0, 0.45, 0.48), [0.35, 0.3, 0.26]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.3, vertexColors: true, transparent: true, opacity: 0.92 }) };
      // a front door in a stone surround, facing local -y (out of the wall)
      case "door": return { g: mergeColored([[box(2.4, 0.18, 3.1, 0, -0.06, 0), [0.78, 0.74, 0.66]], [box(1.7, 0.08, 2.6, 0, -0.16, 0.05), [0.16, 0.12, 0.1]], [box(1.6, 0.4, 0.15, 0, -0.35, 0), [0.6, 0.58, 0.55]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, vertexColors: true }) };
      // the apartment marquee: a fabric box over the door, 2.4 m out
      case "marquee": return { g: merge([box(2.2, 2.4, 0.5, 0, -1.2, 3.2)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), colored: true };
      // a tower's entrance canopy: a thin steel-edged glass plate on two rods
      case "entcanopy": return { g: mergeColored([[box(6.0, 2.6, 0.18, 0, -1.3, 4.4), [0.62, 0.66, 0.7]], [box(6.1, 0.06, 0.3, 0, -2.6, 4.3), [0.3, 0.32, 0.34]],
        [new THREE.CylinderGeometry(0.03, 0.03, 2.9, 4).rotateX(1.1).translate(-2.4, -1.3, 5.6), [0.3, 0.32, 0.34]], [new THREE.CylinderGeometry(0.03, 0.03, 2.9, 4).rotateX(1.1).translate(2.4, -1.3, 5.6), [0.3, 0.32, 0.34]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.5, vertexColors: true }) };
      // a roof deck: boards, a rail of planters along one side, two chairs
      case "roofdeck": return { g: mergeColored([[box(7, 4.5, 0.14, 0, 0, 0.05), [0.4, 0.29, 0.2]], [box(7, 0.6, 0.55, 0, 2.0, 0.19), [0.4, 0.34, 0.3]],
        [box(6.6, 0.45, 0.35, 0, 2.0, 0.74), [0.26, 0.42, 0.2]], [box(0.6, 0.6, 0.45, -2.5, -1.2, 0.19), [0.3, 0.3, 0.32]], [box(0.6, 0.6, 0.45, -1.6, -1.2, 0.19), [0.3, 0.3, 0.32]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, vertexColors: true }) };
      // a solar panel, 2 x 1 m, tilted 25 degrees on a low frame
      case "solar": return { g: mergeColored([[new THREE.BoxGeometry(2.0, 1.05, 0.05).rotateX(0.44).translate(0, 0, 0.55), [0.12, 0.16, 0.26]], [box(1.9, 0.08, 0.5, 0, 0.35, 0), [0.6, 0.62, 0.64]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.5, vertexColors: true }) };
      case "dish": return { g: merge([cyl(0.04, 0.8, 0, 5), new THREE.SphereGeometry(0.42, 10, 6, 0, Math.PI * 2, 0, 0.9).rotateX(-1.2).translate(0, 0.1, 0.9)]), mat: new THREE.MeshStandardMaterial({ color: 0xd4d6d8, roughness: 0.5 }) };
      case "shopsign": return { g: merge([box(4.3, 0.1, 0.6, 0, -0.06, 3.62)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), colored: true };
      case "boards": return { g: merge([box(4.5, 0.06, 2.9, 0, -0.05, 0.12), box(4.5, 0.08, 0.1, 0, -0.09, 1.5)]), mat: new THREE.MeshStandardMaterial({ color: 0xb59a72, roughness: 0.95 }) };
      // THE ROOF KIT (SKYLINE_LOOK_PLAN round 19), at real sizes; local +x
      // runs along the building's long wall, a door faces local -y.
      // The stair bulkhead: a pale body (tinted per building), a coping that
      // overhangs it, a steel door under a little hood, a vent stack.
      case "bulk": return { g: mergeColored([
        [box(3.0, 4.4, 2.7), [0.27, 0.26, 0.25]], [box(3.3, 4.7, 0.2, 0, 0, 2.7), [0.42, 0.41, 0.4]], [box(2.9, 4.3, 0.06, 0, 0, 2.9), [0.07, 0.07, 0.075]],
        [box(1.0, 0.08, 2.05, 0.3, -2.22, 0.05), [0.16, 0.17, 0.19]], [box(1.4, 0.55, 0.08, 0.3, -2.45, 2.2), [0.3, 0.31, 0.33]],
        [cyl(0.11, 0.9, 2.9, 6).translate(-0.8, 1.4, 0), [0.22, 0.22, 0.23]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, vertexColors: true }), colored: true };
      // the lift overrun beside it: taller, a louvred vent band near the top
      case "lift": return { g: mergeColored([
        [box(2.8, 2.8, 4.0), [0.27, 0.26, 0.25]], [box(3.05, 3.05, 0.2, 0, 0, 4.0), [0.42, 0.41, 0.4]], [box(2.65, 2.65, 0.06, 0, 0, 4.2), [0.07, 0.07, 0.075]],
        [box(1.8, 0.06, 0.55, 0, -1.42, 3.1), [0.14, 0.15, 0.16]], [box(1.8, 0.06, 0.55, 0, 1.42, 3.1), [0.14, 0.15, 0.16]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, vertexColors: true }), colored: true };
      // an office tower's mechanical penthouse: a long box wrapped in a band
      // of grey louvres, a darker coping, a door
      case "plantroom": {
        const parts: [THREE.BufferGeometry, number[]][] = [[box(9.0, 6.6, 4.4), [0.46, 0.46, 0.45]], [box(9.3, 6.9, 0.25, 0, 0, 4.4), [0.3, 0.31, 0.32]], [box(8.8, 6.4, 0.06, 0, 0, 4.65), [0.08, 0.08, 0.085]]];
        // louvre slats on all four faces
        for (let k = 0; k < 6; k++) {
          const z = 1.4 + k * 0.42;
          parts.push([box(8.0, 0.1, 0.12, 0, -3.33, z), [0.2, 0.21, 0.22]], [box(8.0, 0.1, 0.12, 0, 3.33, z), [0.2, 0.21, 0.22]]);
          parts.push([box(0.1, 5.6, 0.12, -4.53, 0, z), [0.2, 0.21, 0.22]], [box(0.1, 5.6, 0.12, 4.53, 0, z), [0.2, 0.21, 0.22]]);
        }
        parts.push([box(1.0, 0.08, 2.1, -3.6, -3.34, 0.05), [0.16, 0.17, 0.19]]);
        return { g: mergeColored(parts), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0.15, vertexColors: true }) };
      }
      // a brick chimney stack: two or three flues under a stone cap, the
      // terracotta pots standing proud of it
      case "chimney": return { g: mergeColored([[box(0.8, 1.3, 1.5), [0.3, 0.13, 0.09]], [box(0.95, 1.45, 0.14, 0, 0, 1.5), [0.42, 0.4, 0.37]],
        [cyl(0.13, 0.4, 1.64, 6).translate(0, -0.35, 0), [0.42, 0.18, 0.1]], [cyl(0.13, 0.4, 1.64, 6).translate(0, 0.35, 0), [0.42, 0.18, 0.1]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: true }) };
      // a roof hatch on a small building with no stair to the roof
      case "hatch": return { g: mergeColored([[box(1.1, 1.1, 0.45), [0.42, 0.41, 0.39]], [box(1.2, 1.2, 0.08, 0, 0, 0.45), [0.3, 0.31, 0.32]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, vertexColors: true }) };
      // a split-system condenser: a small cabinet, its fan grille on the front
      case "split": return { g: mergeColored([[box(0.95, 0.38, 0.72, 0, 0, 0.12), [0.58, 0.59, 0.58]], [box(0.8, 0.3, 0.12), [0.2, 0.2, 0.21]],
        [new THREE.CylinderGeometry(0.25, 0.25, 0.04, 12).translate(-0.12, -0.2, 0.48), [0.12, 0.12, 0.13]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.25, vertexColors: true }) };
      // a mushroom exhaust fan on a short curb
      case "exfan": return { g: mergeColored([[box(0.95, 0.95, 0.3), [0.36, 0.36, 0.36]], [cyl(0.32, 0.35, 0.3, 10), [0.55, 0.56, 0.57]],
        [new THREE.CylinderGeometry(0.15, 0.62, 0.3, 12).rotateX(Math.PI / 2).translate(0, 0, 0.8), [0.44, 0.45, 0.46]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.5, vertexColors: true }) };
      // a vent stack with a rain cap
      case "vent": return { g: mergeColored([[cyl(0.1, 1.0, 0, 6), [0.25, 0.25, 0.26]], [cyl(0.2, 0.08, 1.05, 8), [0.3, 0.3, 0.31]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.4, vertexColors: true }) };
      case "pile": return { g: merge([cyl(0.28, 2.8, 0, 8)]), mat: new THREE.MeshStandardMaterial({ color: 0x4a3c30, roughness: 0.95 }) };
      case "railing": return { g: merge([box(0.08, 0.08, 1.05, -1.6, 0, 0), box(3.3, 0.06, 0.06, 0, 0, 1.0), box(3.3, 0.04, 0.04, 0, 0, 0.55)]), mat: new THREE.MeshStandardMaterial({ color: 0x2c3236, roughness: 0.5, metalness: 0.6 }) };
      case "bench": return { g: merge([box(1.8, 0.5, 0.08, 0, 0, 0.42), box(1.8, 0.06, 0.45, 0, 0.24, 0.5), box(0.08, 0.45, 0.42, -0.8, 0, 0), box(0.08, 0.45, 0.42, 0.8, 0, 0)]), mat: new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.8 }) };
      // ---- THE JOB SITE (buildSite; site.ts) -------------------------------
      // a column of the frame, 3.55 m and stretched to the height it stands
      // (painted by the instance: concrete, primed steel, or rust on a stopped job)
      case "steel": return { g: merge([box(0.45, 0.45, 3.55, 0, 0, 0)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0.15 }), colored: true };
      case "hoard": return { g: merge([box(2.42, 0.06, 2.4, 0, 0, 0)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), colored: true };
      // rebar dowels left standing out of a column head for the next lift
      case "rebar": return { g: merge([-0.14, 0.14].flatMap((x) => [-0.14, 0.14].map((y) => box(0.05, 0.05, 1.3, x, y, 0)))), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.4 }), colored: true };
      // a stud wall panel, 2.44 m wide and 1 m tall (stretched to the storey): plates and studs at 16 in
      case "studs": return { g: merge([box(2.44, 0.14, 0.06, 0, 0, 0), box(2.44, 0.14, 0.06, 0, 0, 0.94), ...[0, 1, 2, 3, 4, 5, 6].map((i) => box(0.05, 0.14, 1, -1.2 + i * 0.4, 0, 0))]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), colored: true };
      // a 3 m bay of sidewalk shed: a deck on posts over the footway, a plywood parapet (outward is -y)
      case "shed": return { g: merge([box(3.0, 2.9, 0.3, 0, -1.45, 2.9), box(3.0, 0.06, 0.9, 0, -2.9, 3.2), box(0.16, 0.16, 2.9, -1.4, -2.8, 0), box(0.16, 0.16, 2.9, 1.4, -2.8, 0), box(0.16, 0.16, 2.9, -1.4, -0.1, 0), box(0.16, 0.16, 2.9, 1.4, -0.1, 0)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), colored: true };
      // a tower crane's mast: four chords, 1 m and stretched to its height (a lattice from any distance)
      case "cmast": return { g: merge([-0.7, 0.7].flatMap((x) => [-0.7, 0.7].map((y) => box(0.22, 0.22, 1, x, y, 0)))), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.3 }), colored: true };
      // its head, which slews: the slewing unit and cab, the tower top, a
      // lattice jib 27 m long (stretched to the reach), the counter-jib and its
      // ballast, the tie from the tower top, and the trolley with a load on the hook
      case "chead": {
        const parts = [box(2.2, 2.2, 2.0, 0, 0, 0), box(1.7, 1.5, 1.9, 1.4, 1.45, 0.1), box(0.9, 0.9, 5, 0, 0, 2.0),
          box(27, 0.18, 0.18, 14.5, -0.55, 2.0), box(27, 0.18, 0.18, 14.5, 0.55, 2.0), box(27, 0.18, 0.18, 14.5, 0, 3.15),
          box(10, 1.4, 0.4, -5.5, 0, 2.0), box(2.6, 2.2, 2.4, -9.2, 0, 0.6),
          box(1.2, 1.3, 0.5, 18, 0, 1.4), box(0.07, 0.07, 13, 18, 0, -11.6), box(0.6, 0.6, 0.6, 18, 0, -12.2), box(3.0, 1.2, 0.6, 18, 0, -13.0)];
        // the jib's web: a diagonal every 1.5 m between the bottom chords and the top one
        for (let x = 1.5; x < 28; x += 1.5) parts.push(new THREE.BoxGeometry(0.12, 0.12, 1.6).rotateY((x / 1.5) % 2 ? 0.75 : -0.75).translate(x, 0, 2.6));
        // the tie, tower top to the jib two thirds out, and back to the ballast
        const tie = (x0: number, z0: number, x1: number, z1: number) => { const L = Math.hypot(x1 - x0, z1 - z0); parts.push(new THREE.BoxGeometry(L, 0.08, 0.08).rotateY(-Math.atan2(z1 - z0, x1 - x0)).translate((x0 + x1) / 2, 0, (z0 + z1) / 2)); };
        tie(0, 7, 19, 3.3); tie(0, 7, -9, 3.0);
        return { g: merge(parts), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.3 }), colored: true };
      }
      // a truck-mounted crane for a low job: chassis, cab and a raised telescopic boom
      case "mobilecrane": return { g: merge([box(9, 2.5, 1.2, 0, 0, 0.6), box(2.2, 2.4, 1.8, 4.0, 0, 1.6), box(3.0, 2.2, 1.2, -1.5, 0, 1.8),
        new THREE.BoxGeometry(18, 0.7, 0.7).rotateY(-0.95).translate(-1.5 + 9 * Math.cos(0.95), 0, 3.0 + 9 * Math.sin(0.95))]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.2 }), colored: true };
      // the construction hoist: its mast (1 m, stretched) and its car
      case "hoistmast": return { g: merge([box(0.9, 0.9, 1, 0, 0, 0)]), mat: new THREE.MeshStandardMaterial({ color: 0x9a9c9e, roughness: 0.6, metalness: 0.4 }) };
      case "hoistcar": return { g: merge([box(2.4, 1.9, 2.6, 0, -1.4, 0), box(2.5, 2.0, 0.2, 0, -1.4, 2.6)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), colored: true };
      // the site office: a stacked pair of cabins' worth on skids
      case "trailer": return { g: merge([box(9.0, 2.6, 2.7, 0, 0, 0.5), box(9.1, 2.7, 0.15, 0, 0, 3.2), box(9.0, 0.3, 0.5, 0, -1.0, 0), box(9.0, 0.3, 0.5, 0, 1.0, 0), box(1.2, 0.9, 0.5, 2.5, -1.7, 0)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }), colored: true };
      case "toilet": return { g: merge([box(1.15, 1.15, 2.2, 0, 0, 0), box(1.25, 1.25, 0.12, 0, 0, 2.2), box(1.15, 1.15, 2.2, 1.3, 0, 0), box(1.25, 1.25, 0.12, 1.3, 0, 2.2)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), colored: true };
      // a roll-off skip, its sides raked
      case "skip": return { g: merge([box(5.0, 2.3, 1.5, 0, 0, 0.1), box(5.2, 0.12, 0.25, 0, -1.15, 1.6), box(5.2, 0.12, 0.25, 0, 1.15, 1.6)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 }), colored: true };
      // stock on pallets: block, board and drywall
      case "pallets": return { g: merge([box(1.2, 1.0, 1.1, 0, 0, 0), box(1.2, 1.0, 0.8, 1.4, 0, 0), box(1.2, 1.0, 1.4, 0, 1.2, 0), box(2.6, 1.2, 0.6, 0.7, 2.6, 0), box(4.5, 0.6, 0.5, 4.2, 1.0, 0)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), colored: true };
      // trucks: tipper, concrete mixer, and the pump with its boom out over the work
      case "dumptruck": return { g: merge([box(8.0, 2.3, 0.7, 0, 0, 0.45), box(2.2, 2.4, 2.1, 3.0, 0, 1.0), box(5.2, 2.5, 1.7, -1.0, 0, 1.15), ...[-2.8, -1.4, 3.0].flatMap((x) => [-1.0, 1.0].map((y) => new THREE.CylinderGeometry(0.55, 0.55, 0.45, 10).translate(x, y, 0.55)))]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), colored: true };
      case "mixer": return { g: merge([box(8.0, 2.3, 0.7, 0, 0, 0.45), box(2.2, 2.4, 2.1, 3.0, 0, 1.0), new THREE.CylinderGeometry(1.25, 0.8, 4.6, 12).rotateZ(Math.PI / 2 - 0.2).translate(-1.0, 0, 2.5), ...[-2.8, -1.4, 3.0].flatMap((x) => [-1.0, 1.0].map((y) => new THREE.CylinderGeometry(0.55, 0.55, 0.45, 10).translate(x, y, 0.55)))]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }), colored: true };
      case "pumptruck": {
        const seg = (x0: number, z0: number, x1: number, z1: number) => { const L = Math.hypot(x1 - x0, z1 - z0); return new THREE.BoxGeometry(L, 0.55, 0.55).rotateY(-Math.atan2(z1 - z0, x1 - x0)).translate((x0 + x1) / 2, 0, (z0 + z1) / 2); };
        return { g: merge([box(10, 2.4, 0.8, 0, 0, 0.45), box(2.2, 2.4, 2.1, 4.2, 0, 1.0), box(2.0, 2.0, 1.4, -1.5, 0, 1.25), seg(-1.5, 2.6, 4, 14), seg(4, 14, 14, 15), seg(14, 15, 21, 6), seg(21, 6, 22, 2), box(4.0, 0.3, 0.3, 0, 1.6, 0.8), box(4.0, 0.3, 0.3, 0, -1.6, 0.8)]),
          mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }), colored: true };
      }
      // the topping-out flag on its pole
      case "flag": return { g: merge([box(0.1, 0.1, 4.2, 0, 0, 0), box(1.8, 0.04, 1.1, 0.9, 0, 2.9)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }), colored: true };
      case "digger": {
        // an excavator: tracks, cab, boom
        const g = merge([box(3.2, 2.6, 0.9, 0, 0, 0), box(2.2, 2.2, 1.6, 0, 0, 0.9), box(3.6, 0.5, 0.5, 2.4, 0, 2.2), box(0.5, 0.5, 2.2, 4.0, 0, 0.3)]);
        return { g, mat: new THREE.MeshStandardMaterial({ color: 0xe0a21a, roughness: 0.6 }) };
      }
      case "pine": {
        // a conifer: a short trunk and three tiers of needles
        const cone = (r: number, h: number, z: number) => new THREE.ConeGeometry(r, h, 8).rotateX(Math.PI / 2).translate(0, 0, z + h / 2);
        return { g: merge([cyl(0.22, 1.6, 0, 6), cone(2.3, 3.4, 1.4), cone(1.8, 3.0, 3.3), cone(1.15, 2.6, 5.1)]), mat: this.pineMat };
      }
      // a clipped box hedge with a rounded top, not a green brick
      case "parkhedge": return { g: merge([box(2.6, 0.8, 0.6, 0, 0, 0), new THREE.CylinderGeometry(0.4, 0.4, 2.6, 8).rotateZ(Math.PI / 2).scale(1, 1, 0.7).translate(0, 0, 0.6)]), mat: new THREE.MeshStandardMaterial({ color: 0x41603a, roughness: 0.95 }) };
      case "flowerbed": {
        // A BED IN FLOWER: a low mound of leaf with clumps of bloom standing
        // out of it, so it catches the light like planting, not a painted disc
        const parts: THREE.BufferGeometry[] = [new THREE.SphereGeometry(1.55, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1, 0.17)];
        let bs = 53; const br = () => (bs = (bs * 16807) % 2147483647) / 2147483647;
        for (let k = 0; k < 22; k++) {
          const a = br() * 6.28, d = Math.sqrt(br()) * 1.3;
          parts.push(new THREE.IcosahedronGeometry(0.2 + br() * 0.1, 0).translate(Math.cos(a) * d, Math.sin(a) * d, 0.2 + (1.3 - d) * 0.12));
        }
        return { g: merge(parts), mat: this.bedMat, colored: true };
      }
      case "hedge": return { g: merge([box(2.7, 1.1, 1.3, 0, 0, 0), box(2.3, 0.8, 0.35, 0, 0, 1.3)]), mat: new THREE.MeshStandardMaterial({ color: 0x3f5a32, roughness: 0.95, flatShading: true }) };
      case "fence": return { g: merge([box(0.14, 0.14, 1.25, -1.45, 0, 0), box(3.0, 0.07, 0.1, 0, 0, 0.55), box(3.0, 0.07, 0.1, 0, 0, 1.05)]), mat: new THREE.MeshStandardMaterial({ color: 0x8c7a62, roughness: 0.9 }) };
      case "dormer": {
        // a slate-cheeked dormer: a small box with its own little gable
        const g = merge([box(1.3, 0.9, 1.5, 0, 0, 0), new THREE.ConeGeometry(0.95, 0.7, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4).translate(0, 0, 1.85)]);
        return { g, mat: new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.8 }) };
      }
      case "skyl": return { g: merge([box(4.2, 1.6, 0.25), new THREE.BoxGeometry(3.9, 1.3, 0.5).translate(0, 0, 0.45)]), mat: new THREE.MeshStandardMaterial({ color: 0x5d6d78, metalness: 0.3, roughness: 0.25, envMapIntensity: 1.1 }) };
      // the New York water tank: cedar staves bound with steel hoops, a
      // conical cap, on a steel deck over four legs braced at mid-height
      case "tank": {
        const STEEL = [0.12, 0.12, 0.13], WOOD = [0.36, 0.25, 0.16];
        const parts: [THREE.BufferGeometry, number[]][] = [[cyl(1.5, 2.6, 2.45, 16), WOOD],
          [new THREE.ConeGeometry(1.62, 0.95, 16).rotateX(Math.PI / 2).translate(0, 0, 5.52), [0.24, 0.22, 0.2]],
          [cyl(0.08, 0.35, 5.95, 5), STEEL], [box(3.4, 3.4, 0.14, 0, 0, 2.3), STEEL]];
        for (const z of [2.75, 3.55, 4.35]) parts.push([cyl(1.53, 0.09, z, 16), STEEL]);
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) parts.push([box(0.16, 0.16, 2.3, a * 1.35, b * 1.35), STEEL]);
        parts.push([box(2.86, 0.08, 0.1, 0, -1.35, 1.1), STEEL], [box(2.86, 0.08, 0.1, 0, 1.35, 1.1), STEEL], [box(0.08, 2.86, 0.1, -1.35, 0, 1.1), STEEL], [box(0.08, 2.86, 0.1, 1.35, 0, 1.1), STEEL]);
        return { g: mergeColored(parts), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: true }) };
      }
      // a packaged rooftop unit: a pale cabinet on a dark curb, louvred
      // coil panels down both long sides, two fan grilles let into the top
      case "hvac": {
        const CAB = [0.62, 0.64, 0.64], DARK = [0.16, 0.17, 0.18], LOUV = [0.3, 0.32, 0.33];
        const parts: [THREE.BufferGeometry, number[]][] = [[box(4.4, 2.4, 0.22), [0.24, 0.24, 0.25]], [box(4.2, 2.2, 1.3, 0, 0, 0.22), CAB]];
        for (const y of [-1.115, 1.115]) parts.push([box(2.3, 0.04, 0.85, 0.75, y, 0.42), LOUV]);
        for (const x of [0.15, 1.45]) parts.push([cyl(0.56, 0.05, 1.52, 14).translate(x, 0, 0), DARK], [cyl(0.12, 0.07, 1.53, 6).translate(x, 0, 0), [0.4, 0.4, 0.4]]);
        parts.push([box(1.2, 0.04, 0.9, -1.4, -1.115, 0.38), [0.5, 0.52, 0.52]]);
        return { g: mergeColored(parts), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.3, vertexColors: true }) };
      }
      // THE OAK'S FRAME: a short, thick bole that splits at 3.6 m into five
      // scaffold limbs leaning out into the crown, a leader up the middle,
      // and a pair of lesser branches off each limb. Out of leaf this is the
      // tree: a bare crown reads as its branches, not as a stick.
      case "oaktrunk": {
        const limb = (a: number[], b: number[], r0: number, r1: number) => {
          const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length();
          const g = new THREE.CylinderGeometry(r1, r0, L, 6, 1);
          g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
          return g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
        };
        const parts: THREE.BufferGeometry[] = [limb([0, 0, 0], [0, 0, 3.8], 0.5, 0.4), limb([0, 0, 3.6], [0.2, -0.1, 9.6], 0.28, 0.08)];
        for (let k = 0; k < 5; k++) {
          const a = k * 1.2566 + 0.3, rr = 3.3 + (k % 2) * 0.6, top = 6.6 + (k % 3) * 0.5;
          const end = [Math.cos(a) * rr, Math.sin(a) * rr, top];
          parts.push(limb([0, 0, 3.4], end, 0.27, 0.1));
          // two lesser branches off the limb, out and up toward the rim
          for (const [f, da, dz] of [[0.55, 0.5, 1.6], [0.7, -0.45, 1.2]]) {
            const o = [end[0] * f, end[1] * f, 3.4 + (top - 3.4) * f];
            const a2 = a + da, r2 = rr * 0.55;
            parts.push(limb(o, [o[0] + Math.cos(a2) * r2, o[1] + Math.sin(a2) * r2, o[2] + dz], 0.09, 0.035));
          }
        }
        return { g: merge(parts), mat: this.barkMat };
      }
      // the trunk forks below the crown: two limbs leaning out
      case "trunk": return { g: merge([cyl(0.22, 3.4, 0, 6),
        new THREE.CylinderGeometry(0.07, 0.12, 1.8, 5).rotateX(Math.PI / 2).rotateY(0.55).translate(0.45, 0.1, 3.7),
        new THREE.CylinderGeometry(0.07, 0.12, 1.6, 5).rotateX(Math.PI / 2).rotateY(-0.6).rotateZ(1.9).translate(-0.35, 0.3, 3.6)]), mat: this.barkMat };
      // BEHIND THE BUILDING (round 27): a back garden's patio of flags, a
      // garden shed, a dumpster, a box trailer, stacked pallets
      case "patio": return { g: merge([box(3.4, 2.6, 0.05)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), colored: true };
      case "shed": return { g: mergeColored([[box(2.2, 1.8, 2.0), [0.62, 0.55, 0.45]],
        [new THREE.ConeGeometry(1.75, 0.7, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4).scale(1.0, 0.82, 1).translate(0, 0, 2.35), [0.32, 0.3, 0.3]],
        [box(0.8, 0.05, 1.7, 0, -0.92, 0), [0.3, 0.24, 0.18]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: true }), colored: true };
      case "dumpster": return { g: mergeColored([[box(1.9, 1.2, 1.15), [0.6, 0.6, 0.6]], [box(2.0, 1.35, 0.08, 0, 0, 1.15), [0.15, 0.15, 0.15]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.3, vertexColors: true }), colored: true };
      case "trailer": return { g: mergeColored([[box(13.5, 2.55, 2.7, 0, 0, 1.2), [1, 1, 1]], [box(12, 2.3, 0.3, 0.6, 0, 0.9), [0.1, 0.1, 0.1]],
        [new THREE.CylinderGeometry(0.5, 0.5, 2.4, 8).translate(-4.6, 0, 0.5), [0.05, 0.05, 0.05]], [new THREE.CylinderGeometry(0.5, 0.5, 2.4, 8).translate(-5.8, 0, 0.5), [0.05, 0.05, 0.05]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.2, vertexColors: true }), colored: true };
      case "pallets": return { g: mergeColored([[box(1.2, 1.0, 0.15), [0.55, 0.42, 0.28]], [box(1.2, 1.0, 0.15, 0, 0, 0.2), [0.55, 0.42, 0.28]], [box(1.1, 0.9, 0.7, 0, 0, 0.35), [0.68, 0.6, 0.45]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: true }) };
      // a tree pit in a plaza: a square iron grate in a granite kerb (round 25)
      case "grate": return { g: mergeColored([[box(1.6, 1.6, 0.06), [0.42, 0.41, 0.39]], [box(1.2, 1.2, 0.02, 0, 0, 0.06), [0.12, 0.12, 0.12]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, vertexColors: true }) };
      // a granite planter with a clipped shrub
      case "planter": return { g: mergeColored([[box(2.2, 1.1, 0.55), [0.58, 0.56, 0.52]], [box(1.95, 0.85, 0.5, 0, 0, 0.5), [0.24, 0.36, 0.18]]]),
        mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: true }) };
      case "bush":
      case "oakcrown":
      case "crown": {
        // two lumps at one subdivision: 160 triangles a tree, which is the
        // budget a city of twenty thousand of them can afford
        // Shaded as soft lumps, not facets: each vertex's normal leans out from
        // its lump's centre, and the foliage darkens toward the underside where
        // the canopy shades itself — what turns crumpled paper into a tree.
        const pos: number[] = [], nrm: number[] = [], col: number[] = [], uvs: number[] = [];
        // A CANOPY OF CLUSTERS. Two big masses and five smaller clusters set
        // round and above them, so the crown has a broken, leafy outline with
        // sky through it rather than one blob; each vertex carries a little
        // dapple of light and shade, and the crown's top a warmer, lighter
        // green where the sun comes through. ~260 triangles.
        let dap = 0;
        // a bush: the same foliage in three low clusters sitting on the ground
        // A MATURE PARK TREE (an oak, a plane, an elm): a broad dome wider
        // than it is tall, 10.6 m across and 4-11.5 m up at scale 1, from
        // four big masses and seven smaller clusters round the rim and top
        // (~460 triangles). Scaled 0.95-1.5 in the parks: 10-16 m crowns.
        const OAK = [[3.0, 1, 0, 0, 7.6], [2.4, 1, 2.6, 0.8, 7.0], [2.4, 1, -2.5, -0.9, 6.9], [2.2, 1, 0.6, 2.6, 7.2],
          [2.2, 0, -0.8, -2.7, 7.3], [1.9, 0, 1.6, -2.2, 8.6], [1.9, 0, -1.9, 1.8, 8.4], [1.8, 0, 3.6, -1.4, 6.2],
          [1.7, 0, -3.7, 1.2, 6.3], [1.6, 0, 0.3, 0.2, 9.8], [1.5, 0, -0.9, 3.6, 6.4]];
        const CL = kind === "bush" ? [[0.85, 1, 0, 0, 0.55], [0.65, 0, 0.6, 0.35, 0.75], [0.6, 0, -0.55, -0.3, 0.6]]
          : kind === "oakcrown" ? OAK
          : [[2.2, 1, 0, 0, 4.6], [1.7, 1, 0.7, 0.5, 5.9], [1.15, 0, -1.5, -0.4, 4.9], [1.05, 0, 1.6, -0.7, 4.5], [1.0, 0, -0.6, 1.5, 5.0], [0.95, 0, 0.3, -1.6, 5.6], [0.9, 0, -0.9, -0.9, 6.3]];
        for (const [r, det, cx, cy, cz] of CL as number[][]) {
          const g = new THREE.IcosahedronGeometry(r, det);   // already one vertex per corner
          // each cluster its own light: one dapple per cluster, so the surface stays smooth
          const d = 0.86 + 0.28 * (((Math.sin(++dap * 12.9898) * 43758.5453) % 1 + 1) % 1);
          const P = g.getAttribute("position").array as Float32Array;
          for (let i = 0; i < P.length; i += 3) {
            // a little lumpiness so no two vertices sit on one perfect sphere
            const w = 1 + 0.12 * Math.sin(P[i] * 3.1 + P[i + 1] * 2.3 + P[i + 2] * 1.7);
            const x = P[i] * w, y = P[i + 1] * w, z = P[i + 2] * w;
            const l = Math.hypot(x, y, z) || 1;
            pos.push(x + cx, y + cy, z + cz);
            nrm.push(x / l, y / l, z / l);
            // for the winter twig mask: wrapped round each cluster, twice
            uvs.push((Math.atan2(y, x) / (2 * Math.PI) + 0.5) * 2 + dap * 0.37, (Math.acos(Math.max(-1, Math.min(1, z / l))) / Math.PI) * 2);
            const up = Math.max(0, Math.min(1, (z / r + 1) / 2));   // 0 underneath, 1 on top
            const k = (0.46 + 0.54 * up) * d;
            // the sunlit top runs a touch warmer and lighter
            col.push(k * (1 + 0.08 * up), k * (1 + 0.04 * up), k * 0.94);
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
        g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
        g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
        return { g, mat: this.leafMat, colored: true };
      }
      // REAL CARS. A shaped body (bonnet, windscreen, roof, boot) in the
      // instance's paint, dark glass, black tyres, light lenses: the paint is
      // the instance colour and every other part a fixed vertex colour that the
      // paint multiplies, so the glass stays glass. Sizes are real: a sedan
      // 4.6 x 1.8 m, an SUV 4.8 x 1.9 x 1.75, a van 5.2 x 2.0 x 2.3, a city bus
      // 12 x 2.55 x 3.1.
      case "lotcar":
      case "car": return { g: vehicle("sedan"), mat: this.vehicleMat(), colored: true };
      case "lotsuv":
      case "suv": return { g: vehicle("suv"), mat: this.vehicleMat(), colored: true };
      case "van": return { g: vehicle("van"), mat: this.vehicleMat(), colored: true };
      case "taxi": return { g: vehicle("taxi"), mat: this.vehicleMat(), colored: true };
      case "bus": return { g: vehicle("bus"), mat: this.vehicleMat(), colored: true };
      case "truck": return { g: vehicle("truck"), mat: this.vehicleMat(), colored: true };
      case "lotpickup":
      case "pickup": return { g: vehicle("pickup"), mat: this.vehicleMat(), colored: true };
      // A CYCLIST: wheels, frame, a rider in the instance colour, helmeted
      case "bike": {
        const DARK = [0.08, 0.08, 0.09], SKIN = [0.62, 0.48, 0.4], LEG = [0.25, 0.26, 0.3];
        const b = (w: number, d: number, h: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, d, h).translate(x, y, z + h / 2);
        const wheel = (x: number) => new THREE.TorusGeometry(0.33, 0.035, 5, 14).rotateX(Math.PI / 2).translate(x, 0, 0.35);
        return { g: mergeColored([
          [wheel(0.55), DARK], [wheel(-0.55), DARK],
          [b(1.0, 0.05, 0.05, 0, 0, 0.62).rotateY(-0.12), DARK], [b(0.05, 0.05, 0.5, -0.2, 0, 0.35), DARK], [b(0.05, 0.05, 0.55, 0.45, 0, 0.4), DARK],
          [b(0.14, 0.12, 0.62, -0.18, -0.1, 0.55), LEG], [b(0.14, 0.12, 0.62, -0.08, 0.1, 0.45), LEG],
          [b(0.42, 0.36, 0.55, -0.05, 0, 1.12).rotateY(0.45).translate(0.25, 0, -0.05), PAINT],
          [b(0.4, 0.08, 0.08, 0.3, -0.18, 1.2), PAINT], [b(0.4, 0.08, 0.08, 0.3, 0.18, 1.2), PAINT],
          [new THREE.SphereGeometry(0.11, 8, 6).translate(0.38, 0, 1.58), SKIN],
          [new THREE.SphereGeometry(0.13, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.5).translate(0.38, 0, 1.6), DARK],
        ]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, vertexColors: true }), colored: true };
      }
      // A PERSON: legs, coat, arms, head with hair — coat in the instance
      // colour, trousers and hair darker. 1.75 m.
      case "person": return { g: person(), mat: personMat(false), colored: true };
      case "fountain": return { g: merge([cyl(5.2, 0.55, 0, 24), cyl(1.1, 1.6, 0.55, 12), cyl(2.4, 0.3, 2.1, 16), cyl(0.5, 1.1, 2.4, 10)]), mat: new THREE.MeshStandardMaterial({ color: 0xc8c0b0, roughness: 0.7 }) };
      case "basin": return { g: merge([cyl(4.6, 0.08, 0.5, 24), cyl(2.1, 0.06, 2.38, 16)]), mat: new THREE.MeshStandardMaterial({ color: 0x3b6f82, roughness: 0.08, metalness: 0.1, envMapIntensity: 1.3 }) };
      case "column": return { g: merge([box(7, 7, 1.2), box(4.4, 4.4, 2.4, 0, 0, 1.2), cyl(0.95, 14, 3.6, 16), box(2.4, 2.4, 0.8, 0, 0, 17.6), cyl(0.5, 2.2, 18.4, 10)]), mat: new THREE.MeshStandardMaterial({ color: 0xbdb5a5, roughness: 0.65 }) };
      case "hull": return { g: merge([box(5.0, 1.9, 0.6, -0.3, 0, -0.25), box(1.3, 1.25, 0.55, 2.75, 0, -0.2), box(1.7, 1.35, 0.85, -0.9, 0, 0.35)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 }), colored: true };
      case "ferry": return { g: merge([box(16, 5, 1.6, 0, 0, -0.6), box(4, 3.6, 1.4, 6.8, 0, -0.5), box(9, 4.2, 2.4, -1, 0, 1.0), box(6, 3.6, 1.6, -1.5, 0, 3.4), box(1.2, 1.2, 2.2, -3.5, 0, 5.0)]), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }), colored: true };
      case "spire": return { g: merge([box(3.0, 3.0, 4.0), box(1.8, 1.8, 4.0, 0, 0, 4.0), new THREE.ConeGeometry(0.9, 12, 8).rotateX(Math.PI / 2).translate(0, 0, 14)]),
        mat: new THREE.MeshStandardMaterial({ color: 0xbfc4c6, roughness: 0.3, metalness: 0.8 }) };
      case "mast": return { g: merge([cyl(0.35, 18, 0, 8), cyl(0.12, 10, 18, 6)]), mat: new THREE.MeshStandardMaterial({ color: 0x9a9fa3, roughness: 0.4, metalness: 0.7 }) };
      case "fesc": {
        // one flight of a fire escape: a grated landing, its railing, and the
        // stair down to the landing below (local x along the wall, +y out)
        const stair = new THREE.BoxGeometry(3.6, 0.7, 0.08).rotateY(-Math.atan2(3.2, 3.0)).translate(0, 0.45, -1.6);
        return { g: merge([box(3.4, 1.0, 0.08, 0, 0.5, 0), box(3.4, 0.05, 0.9, 0, 1.0, 0.08), box(0.05, 1.0, 0.9, -1.7, 0.5, 0.08), box(0.05, 1.0, 0.9, 1.7, 0.5, 0.08), stair]),
          mat: new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.6, metalness: 0.5 }) };
      }
      // BALCONIES (round 22): local +x along the wall, out toward local -y,
      // standing on the floor level; one bay wide (scaled to the bay)
      case "balcslab": {
        const C = [0.56, 0.55, 0.52];
        return { g: mergeColored([[box(2.6, 1.4, 0.2, 0, -0.7, -0.2), C], [box(2.6, 0.12, 1.0, 0, -1.34, 0), C],
          [box(0.12, 1.28, 1.0, -1.24, -0.64, 0), C], [box(0.12, 1.28, 1.0, 1.24, -0.64, 0), C], [box(2.64, 0.16, 0.06, 0, -1.34, 1.0), [0.66, 0.65, 0.62]]]),
          mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, vertexColors: true }) };
      }
      case "balcrail": {
        const C = [0.56, 0.55, 0.52], M = [0.09, 0.09, 0.1];
        const parts: [THREE.BufferGeometry, number[]][] = [[box(2.6, 1.4, 0.2, 0, -0.7, -0.2), C],
          [box(2.6, 0.05, 0.05, 0, -1.37, 1.0), M], [box(2.6, 0.03, 0.03, 0, -1.37, 0.12), M],
          [box(0.05, 1.4, 0.05, -1.27, -0.7, 1.0), M], [box(0.05, 1.4, 0.05, 1.27, -0.7, 1.0), M]];
        for (const x of [-1.27, -0.42, 0.42, 1.27]) parts.push([box(0.04, 0.04, 1.0, x, -1.37, 0), M]);
        // the pickets read as a grey screen at any distance the game is seen from
        parts.push([box(2.5, 0.01, 0.85, 0, -1.37, 0.14), [0.2, 0.2, 0.21]]);
        return { g: mergeColored(parts), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.2, vertexColors: true }) };
      }
      case "balcsteel": {
        // a black steel balcony hung on a brick or stone front (the 2010s
        // infill block): a thin plate deck on brackets, a flat-bar rail and
        // close pickets, all one dark finish
        const D = [0.05, 0.05, 0.055];
        const parts: [THREE.BufferGeometry, number[]][] = [[box(2.4, 1.2, 0.1, 0, -0.6, -0.1), D], [box(2.4, 0.04, 0.16, 0, -1.2, -0.16), D],
          [box(2.4, 0.06, 0.04, 0, -1.18, 1.0), D], [box(0.06, 1.18, 0.04, -1.18, -0.6, 1.0), D], [box(0.06, 1.18, 0.04, 1.18, -0.6, 1.0), D],
          [box(0.08, 0.5, 0.08, -1.0, -0.25, -0.3), D], [box(0.08, 0.5, 0.08, 1.0, -0.25, -0.3), D]];
        // real pickets, front and cheeks, so the wall shows between them (a
        // solid screen read as a grey tub)
        for (let x = -1.0; x <= 1.01; x += 0.2) parts.push([box(0.025, 0.025, 1.0, x, -1.18, 0), D]);
        for (const y of [-0.3, -0.6, -0.9]) parts.push([box(0.025, 0.025, 1.0, -1.18, y, 0), D], [box(0.025, 0.025, 1.0, 1.18, y, 0), D]);
        return { g: mergeColored(parts), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0.15, vertexColors: true, envMapIntensity: 0.4 }) };
      }
      case "balcglass": {
        // a white slab edge and pale laminated glass: the opaque blue-grey
        // pane read from above as a blue tray stuck to the wall (owner,
        // 2026-12-08, "those balconies look terrible")
        const C = [0.8, 0.79, 0.76], G = [0.74, 0.8, 0.82], M = [0.62, 0.64, 0.66];
        return { g: mergeColored([[box(2.6, 1.4, 0.18, 0, -0.7, -0.18), C], [box(2.6, 0.03, 1.0, 0, -1.37, 0), G],
          [box(0.03, 1.36, 1.0, -1.28, -0.68, 0), G], [box(0.03, 1.36, 1.0, 1.28, -0.68, 0), G], [box(2.62, 0.06, 0.05, 0, -1.37, 1.0), M]]),
          mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.1, vertexColors: true, envMapIntensity: 0.8 }) };
      }
      case "balcstone": {
        // a stone balcony: a moulded slab, a plinth, turned balusters, a rail
        const S = [0.62, 0.58, 0.5];
        const parts: [THREE.BufferGeometry, number[]][] = [[box(3.0, 1.05, 0.3, 0, -0.52, -0.3), S], [box(3.0, 0.14, 0.12, 0, -1.0, -0.42), [0.5, 0.47, 0.41]],
          [box(3.0, 0.22, 0.12, 0, -0.95, 0), S], [box(3.0, 0.26, 0.12, 0, -0.95, 0.78), S],
          [box(0.24, 0.24, 0.9, -1.38, -0.95, 0), S], [box(0.24, 0.24, 0.9, 1.38, -0.95, 0), S]];
        for (let x = -1.1; x <= 1.11; x += 0.31) parts.push([cyl(0.06, 0.66, 0.12, 5).translate(x, -0.95, 0), S]);
        return { g: mergeColored(parts), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, vertexColors: true }) };
      }
      case "juliet": {
        // a Juliet balcony: a shallow stone ledge and an iron rail across the opening
        const S = [0.6, 0.57, 0.5], M = [0.06, 0.06, 0.07];
        const parts: [THREE.BufferGeometry, number[]][] = [[box(1.6, 0.4, 0.12, 0, -0.2, -0.12), S],
          [box(1.6, 0.04, 0.04, 0, -0.38, 0.95), M], [box(1.6, 0.03, 0.03, 0, -0.38, 0.1), M]];
        for (let x = -0.78; x <= 0.79; x += 0.26) parts.push([box(0.025, 0.025, 0.95, x, -0.38, 0), M]);
        parts.push([box(0.03, 0.4, 0.04, -0.79, -0.2, 0.95), M], [box(0.03, 0.4, 0.04, 0.79, -0.2, 0.95), M]);
        return { g: mergeColored(parts), mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.3, vertexColors: true }) };
      }
      case "balc": return { g: merge([box(2.2, 1.3, 0.16, 0, 0.65, 0), box(2.2, 0.04, 1.0, 0, 1.28, 0.16), box(0.04, 1.3, 1.0, -1.1, 0.65, 0.16), box(0.04, 1.3, 1.0, 1.1, 0.65, 0.16)]),
        mat: new THREE.MeshStandardMaterial({ color: 0xc9c6bf, roughness: 0.6, metalness: 0.1 }) };
      default: {
        if (kind === "bandsman" || kind === "skater" || kind === "child") return this.geomFor("person");
        const pg = parkGeom(kind === "lawnsitter" || kind === "rower" ? "sitter" : kind);
        if (pg) return { g: pg.g, mat: pg.mat === "lamp" ? this.lampMat : pg.mat === "water" ? this.sprayMat : pg.mat === "leaf" ? this.leafMat : this.parkVcMat, colored: pg.colored };
        return { g: box(1, 1, 1), mat: this.trimMat };
      }
    }
  }

  /**
   * The props placed since the last flush, drawn: one instanced mesh a kind.
   *
   * THE CITY IS BUILT IN TWO FLUSHES (the lots and buildings, then the streets
   * and parks), and a kind placed in both used to keep only its second batch:
   * the first mesh was thrown away and the new one held the new items alone.
   * Wherever the parks planted a `bush` or a `crown`, every bush and tree on
   * every lot in town went with it, and each deed was left pointing at
   * instance numbers that now belonged to something else (found 2026-12-11:
   * a deed's instance index past the end of its mesh). A later flush now ADDS
   * to the kind: the earlier items keep their places, so a deed's numbers
   * stay true.
   */
  private instDone = new Map<string, { x: number; y: number; z: number; s: number; r: number; bbl: string; col?: number[]; sz?: number }[]>();
  private flushInst() {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    for (const [kind, fresh] of this.instItems) {
      if (!fresh.length) continue;
      const prev = this.instDone.get(kind), n0 = prev?.length ?? 0;
      const items = prev ? prev.concat(fresh) : fresh;
      this.instDone.set(kind, items);
      const old = this.inst.get(kind);
      if (old) { this.scene.remove(old); old.dispose(); }
      const { g, mat, colored } = this.geomFor(kind);
      const mesh = new THREE.InstancedMesh(g, mat, items.length);
      items.forEach((it, i) => {
        q.setFromEuler(e.set(0, 0, it.r));
        mesh.setMatrixAt(i, m4.compose(p.set(it.x, it.y, it.z), q, sc.set(it.s, it.s, it.s * (it.sz ?? 1))));
        if (colored) mesh.setColorAt(i, new THREE.Color(...(it.col ?? [1, 1, 1]) as [number, number, number]));
        if (i >= n0 && it.bbl) this.deedOf(it.bbl).inst.push({ mesh: kind, i });
      });
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.scene.add(mesh); this.inst.set(kind, mesh);
    }
    this.registerBays(this.inst, this.instItems, true);
    for (const b of this.bays.keys()) this.applyBays(b);
    this.instItems.clear();
  }

  // ---- the ground: raised footways, kerbs, zebra crossings ----------------
  // MapLibre still paints the asphalt and the yards. On top of it the
  // footway is a real slab fifteen centimetres up, paved in flags, with a
  // granite kerb face along the street edge, and every gridded corner gets
  // painted zebra bars standing on the carriageway.
  private async buildGround() {
    const c = this.ctx as {
      sidewalks?: { ring: P2[]; holes: P2[][] }[]; kerbs?: P2[][]; zebras?: P2[][];
    };
    const H = 0.15;
    const pave = new Buf(), kerb = new Buf();
    const white = [1, 1, 1];
    for (const sw of c.sidewalks ?? []) {
      await this.breathe();
      const ring = sw.ring.map((q) => this.project(q));
      const holes = sw.holes.map((h) => h.map((q) => this.project(q)));
      if (ring.length < 3) continue;
      let tris: number[][] = [];
      try {
        tris = THREE.ShapeUtils.triangulateShape(
          ring.map(([x, y]) => new THREE.Vector2(x, y)),
          holes.map((h) => h.map(([x, y]) => new THREE.Vector2(x, y))),
        );
      } catch { continue; }
      const all = [...ring, ...holes.flat()];
      for (const t of tris) {
        const p = t.map((i) => [all[i][0], all[i][1], H]);
        // wound upward whichever way earcut returned it
        const cr = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]);
        const q = cr >= 0 ? p : [p[0], p[2], p[1]];
        for (const v of q) { pave.pos.push(v[0], v[1], v[2]); pave.nrm.push(0, 0, 1); pave.uv.push(v[0] / 1.5, v[1] / 1.5); pave.col.push(1, 1, 1); }
      }
    }
    // EVERY PARK HAS AN EDGE. Blocks stand on raised footways with a kerb; a
    // park's lawn met the frontage road with nothing between them, a green
    // field pasted on the asphalt. The same 15 cm footway, 2.6 m wide, runs
    // round the inside of every park outline, with its kerb on the road side.
    const parkKerbs: P2[][] = [];
    for (const pk of (this.ctx.parks ?? []) as ({ ring: P2[] } | P2[])[]) {
      await this.breathe();
      const ringLL = Array.isArray(pk) ? pk : pk.ring;
      if (!ringLL || ringLL.length < 3) continue;
      let ring = ringLL.map((q) => this.project(q));
      if (ringArea(ring) < 0) ring = ring.slice().reverse();
      if (Math.abs(ringArea(ring)) < 120) continue;
      const inner = insetRing(ring, 2.6);
      if (!inner) continue;
      let tris: number[][] = [];
      try {
        tris = THREE.ShapeUtils.triangulateShape(ring.map(([x, y]) => new THREE.Vector2(x, y)), [inner.map(([x, y]) => new THREE.Vector2(x, y))]);
      } catch { continue; }
      const all = [...ring, ...inner];
      for (const t of tris) {
        const p = t.map((i) => [all[i][0], all[i][1], H]);
        const cr = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]);
        const q = cr >= 0 ? p : [p[0], p[2], p[1]];
        for (const v of q) { pave.pos.push(v[0], v[1], v[2]); pave.nrm.push(0, 0, 1); pave.uv.push(v[0] / 1.5, v[1] / 1.5); pave.col.push(1, 1, 1); }
      }
      parkKerbs.push([...ring, ring[0]]);
    }
    for (const pts of parkKerbs) {
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.05) continue;
        const n = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L, 0];
        kerb.quad([a[0], a[1], -0.02], [b[0], b[1], -0.02], [b[0], b[1], H + 0.005], [a[0], a[1], H + 0.005], n, [[0, 0], [L, 0], [L, 1], [0, 1]], white);
      }
    }
    for (const line of c.kerbs ?? []) {
      await this.breathe();
      const pts = line.map((q) => this.project(q));
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.05) continue;
        const n = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L, 0];
        kerb.quad([a[0], a[1], -0.02], [b[0], b[1], -0.02], [b[0], b[1], H + 0.005], [a[0], a[1], H + 0.005], n, [[0, 0], [L, 0], [L, 1], [0, 1]], white);
      }
    }
    // A PARK'S OWN PAVEMENT. The lawn ran straight to the asphalt; a city
    // park is ringed by a footway like any other block. A 3 m band of the
    // same flags inside every park edge that fronts a street, with a kerb,
    // stopping short of the hedge line the park already plants 3.6 m in.
    for (const ring of this.parkRings()) {
      await this.breathe();
      const inner = insetRing(ring, PARK_WALK);
      if (!inner) continue;
      const n = ring.length, front: boolean[] = [];
      for (let i = 0; i < n; i++) {
        const a = ring[i], b = ring[(i + 1) % n];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.5) { front.push(false); continue; }
        const ox = (b[1] - a[1]) / L, oy = -(b[0] - a[0]) / L;   // outward of a counter-clockwise ring
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        front.push(this.groundAt(mx + ox * 1.5, my + oy * 1.5) === "road");
      }
      this.parkFront.push({ ring, front });
      for (let i = 0; i < n; i++) {
        if (!front[i]) continue;
        const j = (i + 1) % n, a = ring[i], b = ring[j], ia = inner[i], ib = inner[j];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (const v of [[a, 0], [b, L], [ib, L], [a, 0], [ib, L], [ia, 0]] as [P2, number][]) {
          pave.pos.push(v[0][0], v[0][1], H); pave.nrm.push(0, 0, 1); pave.uv.push(v[0][0] / 1.5, v[0][1] / 1.5); pave.col.push(1, 1, 1);
        }
        const nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L;
        kerb.quad([a[0], a[1], -0.02], [b[0], b[1], -0.02], [b[0], b[1], H + 0.005], [a[0], a[1], H + 0.005], [nx, ny, 0], [[0, 0], [L, 0], [L, 1], [0, 1]], white);
      }
    }
    if (pave.count) {
      // the footway: shovelled to a path, banked at the kerb
      this.paveMat = snowsOver(new THREE.MeshStandardMaterial({ map: this.pavingTex(), roughness: 0.86, envMapIntensity: 0.25 }), 0.3);
      const m = new THREE.Mesh(pave.geometry(), this.paveMat);
      m.receiveShadow = true;
      this.scene.add(m);
    }
    if (kerb.count) {
      // (the plough throws its bank up against the kerb)
      const m = new THREE.Mesh(kerb.geometry(), snowsOver(new THREE.MeshStandardMaterial({ color: 0x9a968f, roughness: 0.75, side: THREE.DoubleSide, envMapIntensity: 0.25 }), 0.7));
      m.receiveShadow = true;
      this.scene.add(m);
    }
    // zebras: bars 0.5 m wide every 1.1 m along the crossing, each 3 m long
    // in the direction the traffic runs
    const bars: { x: number; y: number; r: number }[] = [];
    for (const line of this.zebraLines()) {
      await this.breathe();
      if (line.length < 2) continue;
      const A = this.project(line[0]), B = this.project(line[line.length - 1]);
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      if (L < 1.5) continue;
      const ux = (B[0] - A[0]) / L, uy = (B[1] - A[1]) / L;
      const r = Math.atan2(uy, ux);
      // TRAFFIC SIGNALS where a crossing meets the kerb: a mast arm reaching
      // over a wide street from one side, a plain post with a head on the
      // other (and on a narrow street, posts both sides). On the footway only.
      for (const [P, d, arm] of [[A, -1, L > 9], [B, 1, false]] as [P2, number, boolean][]) {
        const x = P[0] + ux * d * 1.1, y = P[1] + uy * d * 1.1;
        if (this.groundAt(x, y) !== "walk") continue;
        this.putInst(arm ? "signal" : "sigpost", x, y, 0.15, 1, d < 0 ? r : r + Math.PI);
      }
      // THE DROPPED KERB at each end: a pad of buff tactile paving across
      // the crossing's width, and at one corner in two a street-name sign
      for (const [P, d] of [[A, -1], [B, 1]] as [P2, number][]) {
        const x = P[0] + ux * d * 0.75, y = P[1] + uy * d * 0.75;
        if (this.groundAt(x, y) !== "walk") continue;
        this.putInst("tactile", x, y, 0.15, 1, r);
        const h = hash01(Math.round(P[0] * 7) ^ Math.round(P[1] * 13), this.seed + 11);
        if (h < 0.5) {
          const sx = P[0] + ux * d * 1.4 - uy * 2.1, sy = P[1] + uy * d * 1.4 + ux * 2.1;
          if (this.groundAt(sx, sy) === "walk" && this.clearOfBuildings(sx, sy, 0.6)) this.putInst("streetsign", sx, sy, 0.15, 1, r + (h < 0.25 ? 0 : Math.PI / 2));
        }
      }
      for (let t = 0.45; t < L - 0.2; t += 1.1) bars.push({ x: A[0] + ux * t, y: A[1] + uy * t, r });
    }
    if (bars.length) {
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 3.0, 0.02), new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.55 }), bars.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
      bars.forEach((b, i) => { q.setFromEuler(e.set(0, 0, b.r)); mesh.setMatrixAt(i, m4.compose(new THREE.Vector3(b.x, b.y, 0.035), q, new THREE.Vector3(1, 1, 1))); });
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
  }

  // ---- road markings (SKYLINE_LOOK_PLAN round 18) --------------------------
  // The carriageway was bare asphalt: MapLibre's painted centre lines are ten
  // centimetres wide, under a pixel from any camera the game uses, and most
  // streets carried none. A city-builder's streets read as streets because of
  // their paint. US practice, by the carriageway measured kerb to kerb on the
  // ground polygons at each street's middle (citygen's own width includes
  // the footways):
  //  - under 8 m: a lane, unmarked
  //  - 8 to 15 m: a dashed yellow centre line (3 m dash, 6 m gap)
  //  - 15 m and over: a double yellow, and white lane lines (3 m dash, 9 m
  //    gap; 10 ft on 30 ft) between 3.3 m lanes outside a 2.4 m parking lane
  // and a white stop bar before every crossing at a junction. All of it is
  // pulled back clear of the junction (behind the zebra where there is one),
  // and a dash is only laid where both its ends are on the carriageway, so
  // no paint crosses a mall, a footway or a park.
  // Widths are drawn a little over real (28 cm against 10-15 cm) so a line
  // still reads at street-view distance; looks only, nothing reads them.
  private async buildMarkings() {
    const c = this.ctx as CityCtx;
    const lines = (c.centerlines ?? []).filter((l) => l.pts.length >= 2);
    if (!lines.length) return;
    const segs = lines.map((l) => ({ a: this.project(l.pts[0]), b: this.project(l.pts[l.pts.length - 1]), w: l.w }));
    // the junctions: centre lines meet at the same projected corner
    const key = (p: P2) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;
    const nodes = new Map<string, number[]>();
    segs.forEach((sg, i) => { for (const p of [sg.a, sg.b]) { const k = key(p); const l = nodes.get(k); if (l) l.push(i); else nodes.set(k, [i]); } });
    // the crossings, as midpoint and direction
    const zeb = (c.zebras ?? []).filter((z) => z.length >= 2).map((z) => {
      const A = this.project(z[0]), B = this.project(z[z.length - 1]);
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
      return { m: [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2] as P2, d: [(B[0] - A[0]) / L, (B[1] - A[1]) / L] as P2 };
    });
    const zgrid = new Map<string, number[]>();
    const zk = (x: number, y: number) => `${Math.floor(x / 40)},${Math.floor(y / 40)}`;
    zeb.forEach((z, i) => { const k = zk(z.m[0], z.m[1]); const l = zgrid.get(k); if (l) l.push(i); else zgrid.set(k, [i]); });
    const zebNear = (x: number, y: number) => {
      const out: number[] = [], gx = Math.floor(x / 40), gy = Math.floor(y / 40);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(zgrid.get(`${gx + i},${gy + j}`) ?? []));
      return out;
    };
    const paint = new Buf();
    const col = (hex: number) => { const k = new THREE.Color(hex); return [k.r, k.g, k.b]; };
    const YELLOW = col(0xf2c440), WHITE = col(0xf6f4ec);
    // above the shadow catcher (0.04), level with the zebra bars
    const Z = 0.046, up = [0, 0, 1];
    const onRoad = (x: number, y: number) => this.groundAt(x, y) === "road";
    let inBox = (_x: number, _y: number) => false;
    // THE MOUTH OF A SIDE STREET: road still under foot four metres past
    // either kerb of the street being painted, so this is a junction however
    // the generator's corners fell
    let curN: P2 = [0, 0], curHalf = 0;
    const mouth = (x: number, y: number) => {
      const d = curHalf + 4;
      return onRoad(x + curN[0] * d, y + curN[1] * d) || onRoad(x - curN[0] * d, y - curN[1] * d);
    };
    /** a strip along the line from t0 to t1 at lateral offset o, width wd */
    const strip = (o: P2, u: P2, n: P2, t0: number, t1: number, off: number, wd: number, cl: number[]) => {
      const p = (t: number, l: number) => [o[0] + u[0] * t + n[0] * l, o[1] + u[1] * t + n[1] * l, Z];
      const A = p(t0, off), B = p(t1, off);
      if (!onRoad(A[0], A[1]) || !onRoad(B[0], B[1]) || inBox(A[0], A[1]) || inBox(B[0], B[1])) return;
      if (mouth(o[0] + u[0] * t0, o[1] + u[1] * t0) || mouth(o[0] + u[0] * t1, o[1] + u[1] * t1)) return;
      paint.quad(p(t0, off - wd / 2), p(t1, off - wd / 2), p(t1, off + wd / 2), p(t0, off + wd / 2), up, [[0, 0], [1, 0], [1, 1], [0, 1]], cl);
    };
    /** the carriageway either side of the line, measured on the ground polygons (m) */
    const reach = (o: P2, n: P2) => {
      let d = 0;
      while (d < 24 && onRoad(o[0] + n[0] * (d + 0.5), o[1] + n[1] * (d + 0.5))) d += 0.5;
      return d;
    };
    const med = (xs: number[]) => xs.slice().sort((p, q) => p - q)[xs.length >> 1];
    // first pass: every street's measured carriageway
    const geo: ({ L: number; u: P2; nr: P2; mid: P2; cw: number } | null)[] = [];
    let n0 = 0;
    for (const sg of segs) {
      if (++n0 % 100 === 0) await this.breathe();
      const L = Math.hypot(sg.b[0] - sg.a[0], sg.b[1] - sg.a[1]);
      if (L < 12) { geo.push(null); continue; }
      const u: P2 = [(sg.b[0] - sg.a[0]) / L, (sg.b[1] - sg.a[1]) / L];
      const nr: P2 = [u[1], -u[0]];          // the right of travel toward b
      const nl: P2 = [-nr[0], -nr[1]];
      const R: number[] = [], Lf: number[] = [];
      for (const f of [0.3, 0.5, 0.7]) {
        const o: P2 = [sg.a[0] + u[0] * L * f, sg.a[1] + u[1] * L * f];
        if (!onRoad(o[0], o[1])) continue;
        R.push(reach(o, nr)); Lf.push(reach(o, nl));
      }
      if (!R.length) { geo.push(null); continue; }
      const hr = med(R), hl = med(Lf), cw = hr + hl;
      // the true middle of the carriageway, off the generator's line
      geo.push({ L, u, nr, cw, mid: [sg.a[0] + nr[0] * (hr - hl) / 2, sg.a[1] + nr[1] * (hr - hl) / 2] });
    }
    // the same measured streets carry the moving traffic (buildTraffic)
    this.netRaw = { segs, geo, nodes: [...nodes.values()] };
    // THE JUNCTION BOX. No paint inside a disc round every junction as wide
    // as the widest street crossing there (half its carriageway and a metre),
    // whichever line it belongs to: lines from an edge that runs past a
    // T-junction, or from a corner a few metres off, otherwise ran through it.
    const halfOf = (j: number) => geo[j] ? geo[j]!.cw / 2 : segs[j].w * 0.3;
    const junc: { P: P2; segs: number[] }[] = [];
    for (const [k, list] of nodes) {
      if (list.length < 3) continue;
      const [x, y] = k.split(",").map((v) => Number(v) / 2);
      junc.push({ P: [x, y], segs: list });
    }
    const jgrid = new Map<string, number[]>();
    junc.forEach((jn, i) => { const k = zk(jn.P[0], jn.P[1]); const l = jgrid.get(k); if (l) l.push(i); else jgrid.set(k, [i]); });
    // ONE STREET, ONE LINE OF PAINT. The generator gives a street once for
    // each block along it, in pieces that start and stop at different
    // corners, a few metres apart sideways (1090 overlapping parallel pairs
    // among 854 lines on seed 424242). Painted piece by piece, each centring
    // its own dashes, a street carried two and three rows of dashes out of
    // step. So the pieces are gathered into STREETS first — same direction
    // (within 2°), measured middles within 2.5 m of each other, runs that
    // touch — and each street gets one line, one width, and one dash
    // pattern counted from a fixed origin along it: two pieces of one street
    // lay the very same dashes, and a dash is painted only once.
    const clOf = new Int32Array(segs.length).fill(-1);
    type Street = { u: P2; n: P2; rho: number; cw: number; ph: number };
    const streets: Street[] = [];
    {
      const items: { i: number; u: P2; n: P2; ang: number; rho: number; t0: number; t1: number; L: number }[] = [];
      for (let i = 0; i < segs.length; i++) {
        const g = geo[i];
        if (!g) continue;
        // a canonical direction: pointing into the right half-plane
        let u: P2 = [g.u[0], g.u[1]];
        if (u[0] < -1e-9 || (Math.abs(u[0]) <= 1e-9 && u[1] < 0)) u = [-u[0], -u[1]];
        const n: P2 = [-u[1], u[0]];
        const ta = segs[i].a[0] * u[0] + segs[i].a[1] * u[1], tb = segs[i].b[0] * u[0] + segs[i].b[1] * u[1];
        items.push({ i, u, n, ang: Math.atan2(u[1], u[0]), rho: g.mid[0] * n[0] + g.mid[1] * n[1], t0: Math.min(ta, tb), t1: Math.max(ta, tb), L: g.L });
      }
      const par = items.map((_, k) => k);
      const find = (k: number): number => { while (par[k] !== k) { par[k] = par[par[k]]; k = par[k]; } return k; };
      // candidates by a coarse grid on (angle, rho): neighbours only
      const cell = new Map<string, number[]>();
      const ck = (a: number, r: number) => `${Math.round(a / 0.035)},${Math.round(r / 2.5)}`;
      items.forEach((it, k) => { const key2 = ck(it.ang, it.rho); const l = cell.get(key2); if (l) l.push(k); else cell.set(key2, [k]); });
      items.forEach((A, k) => {
        const ai = Math.round(A.ang / 0.035), ri = Math.round(A.rho / 2.5);
        for (let da = -1; da <= 1; da++) for (let dr = -1; dr <= 1; dr++) for (const j of cell.get(`${ai + da},${ri + dr}`) ?? []) {
          if (j <= k) continue;
          const B = items[j];
          if (Math.abs(A.ang - B.ang) > 0.035) continue;
          // B's line read in A's frame (the directions are within 2°)
          const rB = B.rho, tB0 = B.t0, tB1 = B.t1;
          if (Math.abs(rB - A.rho) > 2.5) continue;
          if (tB0 > A.t1 + 2 || A.t0 > tB1 + 2) continue;
          par[find(j)] = find(k);
        }
      });
      const groups = new Map<number, number[]>();
      items.forEach((_, k) => { const r = find(k); const l = groups.get(r); if (l) l.push(k); else groups.set(r, [k]); });
      for (const ks of groups.values()) {
        // the street's line: length-weighted, its width the median measured
        let ux = 0, uy = 0, rs = 0, wsum = 0;
        for (const k of ks) { const it = items[k]; ux += it.u[0] * it.L; uy += it.u[1] * it.L; rs += it.rho * it.L; wsum += it.L; }
        const ul = Math.hypot(ux, uy) || 1;
        const u: P2 = [ux / ul, uy / ul], n: P2 = [-u[1], u[0]];
        const cws = ks.map((k) => geo[items[k].i]!.cw);
        const id = streets.length;
        streets.push({ u, n, rho: rs / wsum, cw: med(cws), ph: hash01(Math.round(rs / wsum * 3) ^ Math.round(Math.atan2(u[1], u[0]) * 400), this.seed + 3) });
        for (const k of ks) clOf[items[k].i] = id;
      }
    }
    const laid = new Set<string>();
    let cur = -1, curU: P2 = [1, 0];
    const dirOf = (j: number): P2 => { const g = segs[j]; const l = Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]) || 1; return [(g.b[0] - g.a[0]) / l, (g.b[1] - g.a[1]) / l]; };
    inBox = (x: number, y: number) => {
      const gx = Math.floor(x / 40), gy = Math.floor(y / 40);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const ji of jgrid.get(`${gx + i},${gy + j}`) ?? []) {
        const jn = junc[ji];
        // only the streets that cross this one: not its own pieces, and not
        // anything running parallel to it
        let r = 0;
        for (const s2 of jn.segs) if (s2 !== cur && (clOf[s2] < 0 || clOf[s2] !== clOf[cur]) && Math.abs(dirOf(s2)[0] * curU[0] + dirOf(s2)[1] * curU[1]) < 0.9) r = Math.max(r, halfOf(s2));
        if (r === 0) continue;
        r = Math.min(r, 14) + 1;
        if ((x - jn.P[0]) ** 2 + (y - jn.P[1]) ** 2 < r * r) return true;
      }
      return false;
    };
    /** a line along street `st` from T0 to T1 (its own coordinate), dashes
     *  counted from the street's origin so every piece of it agrees */
    const along = (sid: number, st: Street, T0: number, T1: number, off: number, dash: number, gap: number, cl: number[], wd = 0.28) => {
      const per = dash + gap, o: P2 = [st.n[0] * st.rho, st.n[1] * st.rho];
      const ph = st.ph * per;
      for (let k = Math.ceil((T0 - ph) / per); ph + k * per + dash <= T1; k++) {
        const t = ph + k * per;
        const key2 = `${sid}|${off}|${per}|${k}`;
        if (laid.has(key2)) continue;
        const before = paint.count;
        strip(o, st.u, st.n, t, t + dash, off, wd, cl);
        if (paint.count > before) laid.add(key2);
      }
    };
    for (let si = 0; si < segs.length; si++) {
      const sg = segs[si], gg = geo[si], sid = clOf[si];
      if (!gg || sid < 0) continue;
      const st = streets[sid];
      if (st.cw < 8 || st.cw > 40) continue;
      cur = si;
      const { L } = gg;
      const cw = st.cw, half = cw / 2;
      // the piece's own direction, snapped to its street's line
      const sgn = gg.u[0] * st.u[0] + gg.u[1] * st.u[1] >= 0 ? 1 : -1;
      const u: P2 = [st.u[0] * sgn, st.u[1] * sgn];
      const nr: P2 = [u[1], -u[0]];
      const ta = sg.a[0] * st.u[0] + sg.a[1] * st.u[1];
      const mid: P2 = [st.u[0] * ta + st.n[0] * st.rho, st.u[1] * ta + st.n[1] * st.rho];
      curN = nr; curHalf = half; curU = u;
      // how far back from each end the paint stops: behind the crossing
      const ends: number[] = [];
      const stops: (number | null)[] = [];
      for (const [P, dir] of [[sg.a, 1], [sg.b, -1]] as [P2, number][]) {
        const deg = nodes.get(key(P))?.length ?? 1;
        if (deg < 3) { ends.push(deg === 1 ? 2 : 0); stops.push(null); continue; }
        // the zebra across this street nearest the junction
        let zAt = -1;
        for (const i of zebNear(P[0], P[1])) {
          const z = zeb[i];
          if (Math.abs(z.d[0] * u[0] + z.d[1] * u[1]) > 0.45) continue;      // runs along, not across
          const dx = z.m[0] - P[0], dy = z.m[1] - P[1];
          const al = (dx * u[0] + dy * u[1]) * dir, lat = Math.abs(dx * nr[0] + dy * nr[1]);
          if (al < 0 || al > 30 || lat > half + 3) continue;
          zAt = Math.max(zAt, al);
        }
        // the widest street crossing here (not this street's own pieces)
        let cross = 0;
        for (const j of nodes.get(key(P)) ?? []) if (j !== si && clOf[j] !== sid) cross = Math.max(cross, segs[j].w / 2);
        const stop = zAt >= 0 ? zAt + 1.5 + 1.0 : (cross || 6) + 1.5;
        ends.push(stop + 0.6);
        stops.push(stop);
      }
      const t0 = ends[0], t1 = L - ends[1];
      if (t1 - t0 < 6) continue;
      // the run in the street's own coordinate
      const T0 = Math.min(ta + sgn * t0, ta + sgn * t1), T1 = Math.max(ta + sgn * t0, ta + sgn * t1);
      if (cw >= 15) {
        // solid lines in two-metre pieces, each checked on the ground
        along(sid, st, T0, T1, 0.2, 2, 0, YELLOW, 0.2);
        along(sid, st, T0, T1, -0.2, 2, 0, YELLOW, 0.2);
        const lanes = Math.floor((half - 2.4) / 3.3);
        for (let k = 1; k < lanes; k++) for (const sd of [1, -1]) along(sid, st, T0, T1, sd * 3.3 * k, 3, 9, WHITE);
      } else {
        along(sid, st, T0, T1, 0, 3, 6, YELLOW);
      }
      // the stop bars, across the lanes coming in to each junction
      stops.forEach((stp, e) => {
        if (stp === null || stp + 0.5 >= L / 2) return;
        const t = e === 0 ? stp : L - stp;
        // coming in to a, traffic runs toward a: its right is the left of u
        const sd = e === 0 ? -1 : 1;
        // one bar per approach, however many pieces of the street end here
        const bk = `bar|${sid}|${Math.round((ta + sgn * t) / 3)}|${sd * sgn}`;
        if (laid.has(bk)) return;
        const lo = cw >= 15 ? 0.4 : 0.25, hi = Math.min(half - 0.3, 11);
        if (hi - lo < 2) return;
        const p = (tt: number, l: number) => [mid[0] + u[0] * tt + nr[0] * l * sd, mid[1] + u[1] * tt + nr[1] * l * sd, Z];
        const A = p(t, lo), B = p(t, hi - 0.2);
        if (!onRoad(A[0], A[1]) || !onRoad(B[0], B[1]) || inBox(A[0], A[1]) || inBox(B[0], B[1])) return;
        // the bar stands on plain street, the mouth just ahead of it
        const back = e === 0 ? t + 3 : t - 3;
        if (mouth(mid[0] + u[0] * t, mid[1] + u[1] * t) || mouth(mid[0] + u[0] * back, mid[1] + u[1] * back)) return;
        laid.add(bk);
        paint.quad(p(t - 0.25, lo), p(t + 0.25, lo), p(t + 0.25, hi), p(t - 0.25, hi), up, [[0, 0], [1, 0], [1, 1], [0, 1]], WHITE);
        // LANE ARROWS on an avenue's approach, 7 m behind the bar: straight
        // on in every lane, the inside lane turning left as well
        if (cw < 15) return;
        const nl = Math.max(1, Math.floor((half - 2.4) / 3.3));
        const back2 = e === 0 ? 1 : -1;                    // away from the junction, along u
        const fwd: P2 = [-u[0] * back2, -u[1] * back2];    // the way the traffic runs
        const rgt: P2 = [nr[0] * sd, nr[1] * sd];
        for (let k = 0; k < nl; k++) {
          const c0 = p(t + back2 * 7.5, 1.65 + 3.3 * k);
          if (!onRoad(c0[0], c0[1]) || inBox(c0[0], c0[1])) continue;
          const at2 = (al: number, la: number) => [c0[0] + fwd[0] * al + rgt[0] * la, c0[1] + fwd[1] * al + rgt[1] * la, Z];
          const shaft = (a0: number, a1: number) => paint.quad(at2(a0, -0.09), at2(a1, -0.09), at2(a1, 0.09), at2(a0, 0.09), up, [[0, 0], [1, 0], [1, 1], [0, 1]], WHITE);
          shaft(-2.6, 1.1);
          paint.tri(at2(1.1, -0.45), at2(2.6, 0), at2(1.1, 0.45), up, WHITE);
          if (k === 0) {
            // the left limb: off the shaft, out to the left, its own head
            paint.quad(at2(-0.4, 0), at2(0.1, 0), at2(0.1, -1.0), at2(-0.4, -1.0), up, [[0, 0], [1, 0], [1, 1], [0, 1]], WHITE);
            paint.tri(at2(0.35, -1.0), at2(-0.15, -1.75), at2(-0.65, -1.0), up, WHITE);
          }
        }
      });
    }
    if (!paint.count) return;
    const m = new THREE.Mesh(paint.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide, envMapIntensity: 0.3 }));
    m.receiveShadow = true;
    this.scene.add(m);
  }

  /** Asphalt with white bay lines every 2.6 m (5 m tile). */
  private parkingTex(): THREE.CanvasTexture {
    const { c, g } = makeCanvas(128, 128);
    let s = 17; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    g.fillStyle = "#45474b"; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 1500; i++) { const v = 55 + rnd() * 35 | 0; g.fillStyle = `rgba(${v},${v},${v + 3},0.5)`; g.fillRect(rnd() * 128, rnd() * 128, 2, 2); }
    // oil drips down the middle of the bays and tyre-darkened patches (the bays themselves are painted by designLot)
    for (let i = 0; i < 30; i++) { const x = rnd() * 128, y = rnd() * 128, r = 3 + rnd() * 7; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, "rgba(20,20,22,0.28)"); gr.addColorStop(1, "rgba(20,20,22,0)"); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(${40 + rnd() * 30 | 0},${40 + rnd() * 30 | 0},${44 + rnd() * 30 | 0},0.35)`; g.fillRect(rnd() * 128, rnd() * 128, 14 + rnd() * 30, 10 + rnd() * 24); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  }
  /** Patchy gravel with weeds coming through. */
  private gravelTex(): THREE.CanvasTexture {
    const { c, g } = makeCanvas(128, 128);
    let s = 29; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    g.fillStyle = "#8f8676"; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 2500; i++) { const v = 110 + rnd() * 60 | 0; g.fillStyle = `rgba(${v},${v - 6},${v - 18},0.6)`; g.fillRect(rnd() * 128, rnd() * 128, 2, 2); }
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${90 + rnd() * 30 | 0},${110 + rnd() * 30 | 0},${60},0.45)`; g.beginPath(); g.arc(rnd() * 128, rnd() * 128, 3 + rnd() * 8, 0, 6.28); g.fill(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  }

  /** Hedges or fences round a fringe lot, and on the big ones a farmhouse, a barn and a track. */
  private dressFarm(ring: P2[], kind: string, k: number, bbl: string, track: Buf) {
    let rs = (k * 2246822519) % 2147483646 + 1;
    const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
    const area = Math.abs(ringArea(ring));
    let cx = 0, cy = 0;
    for (const [x, y] of ring) { cx += x; cy += y; }
    cx /= ring.length; cy /= ring.length;
    // the boundary: a hedgerow round pasture and gardens, a post-and-rail
    // fence round the scrub lots, gaps where the gate is
    const item = kind === "scrub" ? "fence" : "hedge";
    const step = item === "hedge" ? 2.5 : 3;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 4) continue;
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      const nx = -uy, ny = ux;   // inward for a counter-clockwise ring
      const gate = rnd() * L;
      for (let t = step / 2; t < L - step / 2; t += step) {
        if (Math.abs(t - gate) < 3.5 || rnd() < (item === "hedge" ? 0.08 : 0.04)) continue;
        this.putInst(item, a[0] + ux * t + nx * 0.9, a[1] + uy * t + ny * 0.9, 0.03, item === "hedge" ? 0.85 + rnd() * 0.35 : 1, Math.atan2(uy, ux), bbl);
      }
    }
    if (kind === "scrub" || area < 1200 || hash01(k ^ 0xba12, this.seed) > 0.6) return;
    // a farmstead near the road side: the house facing the street, the barn behind
    let li = 0, ll = -1;
    for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; li = i; } }
    const A = ring[li], Bp = ring[(li + 1) % ring.length];
    const ux = (Bp[0] - A[0]) / ll, uy = (Bp[1] - A[1]) / ll, nx = -uy, ny = ux;
    const inside = (x: number, y: number) => { let ins = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-15) + xi) ins = !ins; } return ins; };
    const rect = (t: number, d: number, w: number, h: number): P2[] => {
      const ox = A[0] + ux * t + nx * d, oy = A[1] + uy * t + ny * d;
      return [[ox, oy], [ox + ux * w, oy + uy * w], [ox + ux * w + nx * h, oy + uy * w + ny * h], [ox + nx * h, oy + ny * h]];
    };
    const fits = (r: P2[]) => r.every(([x, y]) => inside(x, y));
    const t0 = ll * (0.25 + rnd() * 0.3);
    const house = rect(t0, 6, 10, 8);
    if (!fits(house)) return;
    const HOUSE = [[1, 1, 1], [1.0, 0.95, 0.84], [0.78, 0.86, 0.74], [0.7, 0.8, 0.9]];
    this.addVolume(house, 0, 6.2, "clapboard", HOUSE[(rnd() * HOUSE.length) | 0], bbl, true, false, k, false, true, "", 1890);
    const barn = rect(t0 + 14, 14, 16, 11);
    if (fits(barn)) this.addVolume(barn, 0, 7.5, "clapboard", [0.72, 0.36, 0.3], bbl, true, false, k ^ 0x5, false, true, "", 1890);
    // the track in from the road to the yard
    const tx = A[0] + ux * (t0 + 5) , ty = A[1] + uy * (t0 + 5);
    const q = [[tx - ux * 1.6, ty - uy * 1.6], [tx + ux * 1.6, ty + uy * 1.6], [tx + ux * 1.6 + nx * 6, ty + uy * 1.6 + ny * 6], [tx - ux * 1.6 + nx * 6, ty - uy * 1.6 + ny * 6]];
    for (const tri of [[0, 1, 2], [0, 2, 3]]) for (const i of tri) { track.pos.push(q[i][0], q[i][1], 0.045); track.nrm.push(0, 0, 1); track.uv.push(q[i][0] / 5, q[i][1] / 5); track.col.push(1, 1, 1); }
    void cx; void cy;
  }

  private cropMat = new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.1 });
  private paveMat: THREE.MeshStandardMaterial | null = null;
  private zebraKeep: [number, number][][] | null = null;
  /**
   * The crossings worth painting. At a skewed corner the generator can lay
   * two zebras across each other, which paints a grid of bars no city has;
   * of any two that cross, the shorter goes.
   */
  private zebraLines(): [number, number][][] {
    if (this.zebraKeep) return this.zebraKeep;
    const all = ((this.ctx as CityCtx).zebras ?? []).filter((z) => z.length >= 2);
    const seg = all.map((z) => { const A = this.project(z[0]), B = this.project(z[z.length - 1]); return { A, B, L: Math.hypot(B[0] - A[0], B[1] - A[1]) }; });
    const grid = new Map<string, number[]>();
    seg.forEach((g, i) => { const k = `${Math.floor((g.A[0] + g.B[0]) / 80)},${Math.floor((g.A[1] + g.B[1]) / 80)}`; const l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); });
    const cross = (p: P2, q: P2, r: P2, t: P2) => {
      const o = (a: P2, b: P2, c: P2) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
      return o(p, q, r) * o(p, q, t) < 0 && o(r, t, p) * o(r, t, q) < 0;
    };
    const drop = new Set<number>();
    seg.forEach((g, i) => {
      const gx = Math.floor((g.A[0] + g.B[0]) / 80), gy = Math.floor((g.A[1] + g.B[1]) / 80);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of grid.get(`${gx + a},${gy + b}`) ?? []) {
        if (j <= i || drop.has(i) || drop.has(j)) continue;
        const h = seg[j];
        // the bars are 3 m long: two crossings at an angle whose centre
        // lines come within 3 m of each other paint over one another
        const par = Math.abs(((g.B[0] - g.A[0]) * (h.B[0] - h.A[0]) + (g.B[1] - g.A[1]) * (h.B[1] - h.A[1])) / ((g.L * h.L) || 1)) > 0.8;
        if (cross(g.A, g.B, h.A, h.B) || (!par && segGap(g.A, g.B, h.A, h.B) < 3)) drop.add(g.L < h.L ? i : j);
      }
    });
    this.zebraKeep = all.filter((_, i) => !drop.has(i));
    return this.zebraKeep;
  }
  /** each park's ring (counter-clockwise, metres) and which of its edges front a street */
  private parkFront: { ring: P2[]; front: boolean[] }[] = [];
  /** The parks that get a street footway, projected and counter-clockwise. */
  private parkRings(): P2[][] {
    const out: P2[][] = [];
    for (const pk of (this.ctx as { parks?: ({ ring: P2[]; flavour?: string } | P2[])[] }).parks ?? []) {
      const ringLL = Array.isArray(pk) ? pk : pk.ring ?? [];
      const fl = Array.isArray(pk) ? "park" : pk.flavour ?? "park";
      if (fl === "cemetery" || fl === "battery" || fl === "market" || ringLL.length < 3) continue;
      let r = ringLL.map((q) => this.project(q));
      if (ringArea(r) < 0) r = r.slice().reverse();
      if (Math.abs(ringArea(r)) < 900) continue;
      out.push(r);
    }
    return out;
  }
  private catcherMat = new THREE.ShadowMaterial({ opacity: 0.42, color: 0x1c2433, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  private wetMat = addMirror(new THREE.MeshStandardMaterial({ color: 0x1e2329, roughness: 0.12, metalness: 0, transparent: true, opacity: 0, depthWrite: false }), true);
  private wetSheet: THREE.Mesh | null = null;
  private precip: THREE.LineSegments | null = null;
  private precipKind: "" | "rain" = "";
  private wet = 0;
  /**
   * WEATHER YOU CAN SEE. The sky and the sun already followed it; now the
   * ground does. Overcast: shadows soften to a smudge. Rain: the streets and
   * footways go dark and glossy (a sheet of wet sheen over the ground,
   * reflecting the sky) and rain streaks fall round the view. Snow is shown
   * lying, not falling: the footways, fields and rough grass whiten with the
   * yards and lawns MapLibre paints (MapView), every up-facing surface above
   * the street takes it (SNOW_GLSL) — the carriageways stay dark.
   */
  private applyWeather() {
    const oc = this.overcast;
    this.catcherMat.opacity = 0.42 * (1 - oc * 0.72);
    const snowG = this.snowGround;
    if (this.paveMat) {
      this.paveMat.roughness = 0.86 - this.wet * 0.55;
      const k = 1 - this.wet * 0.28;
      // (snow on the footway is the shader's: SNOW_GLSL, BW_SNOW_GROUND)
      this.paveMat.color.setRGB(k, k, k);
    }
    this.wetMat.opacity = this.wet * 0.18;
    if (this.wetMat.opacity > 0 && !this.wetSheet) {
      this.wetMat.envMap = this.skyEnv;
      this.wetSheet = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), this.wetMat);
      this.wetSheet.position.z = 0.032; this.wetSheet.renderOrder = -2; this.wetSheet.receiveShadow = true;
      this.scene.add(this.wetSheet);
    }
    if (this.wetSheet) this.wetSheet.visible = this.wetMat.opacity > 0.001;
    // the falling stuff
    // rain falls; snow is shown lying, not falling (owner, 2026-12-11)
    const want = this.wet > 0 ? "rain" : "";
    if (want !== this.precipKind) {
      if (this.precip) { this.scene.remove(this.precip); this.precip.geometry.dispose(); this.precip = null; }
      this.precipKind = want;
      if (want) {
        const N = 5000, B = 1, H = 2;
        const pos = new Float32Array(N * 6);
        let s2 = 12345; const rnd = () => (s2 = (s2 * 16807) % 2147483647) / 2147483647;
        const len = 0.012;
        for (let i = 0; i < N; i++) {
          const x = (rnd() * 2 - 1) * B, y = (rnd() * 2 - 1) * B, z = rnd() * H;
          pos.set([x, y, z, x + len * 0.15, y, z + len], i * 6);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        const mat = new THREE.LineBasicMaterial({ color: 0xbfc8d2, transparent: true, opacity: 0.45, depthWrite: false });
        this.precip = new THREE.LineSegments(g, mat);
        this.precip.frustumCulled = false;
        this.precip.visible = this.quality !== "low";
        this.scene.add(this.precip);
      }
    }
    // the fields and rough grass under snow, which buries their variety too
    GRASS_U.uSnow.value = snowG;
    this.meadowMat.color.lerp(new THREE.Color(1.15, 1.17, 1.2), snowG * 0.85);
    this.lotLawnMat.color.lerp(new THREE.Color(1.15, 1.17, 1.2), snowG * 0.85);
    this.turfMat.color.lerp(new THREE.Color(1.15, 1.17, 1.2), snowG * 0.85);
    this.meadowParkMat.color.lerp(new THREE.Color(1.1, 1.12, 1.15), snowG * 0.75);
    for (const m of [this.walkMat, this.parkPlazaMat, this.settsMat]) m.roughness = 0.9 - this.wet * 0.5;
    this.cropMat.color.lerp(new THREE.Color(1.15, 1.17, 1.2), snowG * 0.85);
    // (the lots round the buildings, the footways, plazas and kerbs take the
    // snow in the shader, each at its own share: SNOW_GLSL, BW_SNOW_GROUND)
    this.map?.triggerRepaint();
  }
  private snowGround = 0;
  /** Each frame: the precipitation box follows the view and falls. */
  private stepPrecip(fx: number, fy: number, distM: number, t: number) {
    if (!this.precip) return;
    const B = Math.max(160, Math.min(900, distM * 0.7)), H = Math.max(120, Math.min(600, distM * 0.45));
    const spd = 14;
    const off = (t * spd) % H;
    this.precip.scale.set(B, B, H);
    this.precip.position.set(fx, fy, -off);
  }
  private pierMatC: THREE.MeshStandardMaterial | null = null;
  /** Weathered timber decking, boards across the pier. */
  private pierMat(): THREE.MeshStandardMaterial {
    if (this.pierMatC) return this.pierMatC;
    const { c, g } = makeCanvas(64, 64);
    let s = 31; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let y = 0; y < 64; y += 8) { const v = 0.85 + rnd() * 0.2; g.fillStyle = `rgb(${128 * v | 0},${108 * v | 0},${84 * v | 0})`; g.fillRect(0, y, 64, 7); g.fillStyle = "rgba(40,30,20,0.6)"; g.fillRect(0, y + 7, 64, 1); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
    this.pierMatC = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, vertexColors: true, envMapIntensity: 0.2 });
    return this.pierMatC;
  }
  /** A market garden: rows of plants on furrowed soil, 16 m along by 3.2 m across a tile. */
  private cropTex(): THREE.CanvasTexture {
    const { c, g } = makeCanvas(256, 64);
    let s = 997; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    g.fillStyle = "#8a7356"; g.fillRect(0, 0, 256, 64);
    for (let i = 0; i < 900; i++) { const v = rnd(); g.fillStyle = `rgba(${110 + v * 40 | 0},${88 + v * 30 | 0},${62 + v * 20 | 0},0.5)`; g.fillRect(rnd() * 256, rnd() * 64, 2, 1.5); }
    for (const row of [16, 48]) {
      for (let x = 0; x < 256; x += 3) {
        const v = rnd();
        g.fillStyle = `rgb(${96 + v * 30 | 0},${132 + v * 30 | 0},${62 + v * 18 | 0})`;
        g.beginPath(); g.arc(x + rnd() * 2, row + (rnd() - 0.5) * 4, 5 + rnd() * 3, 0, 6.28); g.fill();
      }
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  }

  /** A parking lot gone to seed (round 29): faded, patched asphalt, cracks, weeds in them, ghost bay lines (5 m tile). */
  private oldLotTex(): THREE.CanvasTexture {
    const N = 256;
    const { c, g } = makeCanvas(N, N);
    let s = 9173; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    g.fillStyle = "#6e6c68"; g.fillRect(0, 0, N, N);
    for (let i = 0; i < 18; i++) { const v = 90 + rnd() * 40 | 0; g.fillStyle = `rgba(${v},${v - 2},${v - 6},0.5)`; g.fillRect(rnd() * N, rnd() * N, 20 + rnd() * 60, 15 + rnd() * 40); }
    for (let i = 0; i < 4000; i++) { const v = 70 + rnd() * 80 | 0; g.fillStyle = `rgba(${v},${v},${v - 4},0.35)`; g.fillRect(rnd() * N, rnd() * N, 1.5, 1.5); }
    // (the ghost bay lines are painted on the lot itself, squared to it: designLot)
    // cracks, and weeds along them
    for (let i = 0; i < 22; i++) {
      let x = rnd() * N, y = rnd() * N; g.strokeStyle = "rgba(35,33,30,0.7)"; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 8; k++) { x += (rnd() - 0.5) * 22; y += (rnd() - 0.5) * 22; g.lineTo(x, y); if (rnd() < 0.5) { g.fillStyle = "rgba(95,120,55,0.75)"; g.fillRect(x - 1.5, y - 1.5, 3 + rnd() * 3, 3 + rnd() * 3); } }
      g.stroke();
    }
    for (let i = 0; i < 14; i++) { const x = rnd() * N, y = rnd() * N; g.fillStyle = "rgba(100,125,60,0.55)"; g.beginPath(); g.arc(x, y, 3 + rnd() * 7, 0, 6.28); g.fill(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  }

  /** A winter crown's mask: branching twigs, white on black (the alpha is the green channel). */
  private twigTexC: THREE.CanvasTexture | null = null;
  private twigTex(): THREE.CanvasTexture {
    if (this.twigTexC) return this.twigTexC;
    const N = 256;
    const { c, g } = makeCanvas(N, N);
    let s = 4111; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    g.fillStyle = "#000"; g.fillRect(0, 0, N, N);
    g.strokeStyle = "#fff"; g.lineCap = "round";
    // limbs that fork and thin as they go, drawn three times across the
    // wrap so a branch leaving one edge comes back on the other
    const limb = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
      if (depth === 0 || len < 3) return;
      const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
      g.lineWidth = w;
      for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) { g.beginPath(); g.moveTo(x + dx, y + dy); g.lineTo(x2 + dx, y2 + dy); g.stroke(); }
      const n = rnd() < 0.7 ? 2 : 3;
      for (let i = 0; i < n; i++) limb(x2, y2, a + (rnd() - 0.5) * 1.3, len * (0.62 + rnd() * 0.18), Math.max(1, w * 0.7), depth - 1);
    };
    for (let i = 0; i < 26; i++) limb(rnd() * N, rnd() * N, rnd() * 6.28, 22 + rnd() * 18, 3.2, 5);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    this.twigTexC = t;
    return t;
  }

  /** Plaza paving: large pale granite flags, 1.5 m by 3 m, in running bond (6 m tile). */
  private plazaTex(): THREE.CanvasTexture {
    const { c, g } = makeCanvas(128, 128);
    let s = 3301; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    g.fillStyle = "#8e8a82"; g.fillRect(0, 0, 128, 128);
    for (let r = 0; r < 4; r++) for (let k = 0; k < 3; k++) {
      const x = (k * 64 + (r % 2) * 32), v = 182 + rnd() * 26 | 0;
      g.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
      g.fillRect(x % 128 + 1, r * 32 + 1, 62, 30);
      if (x % 128 + 64 > 128) g.fillRect(x % 128 - 127, r * 32 + 1, 62, 30);
    }
    for (let i = 0; i < 600; i++) { const v = rnd() * 60 | 0; g.fillStyle = `rgba(${120 + v},${118 + v},${112 + v},0.25)`; g.fillRect(rnd() * 128, rnd() * 128, 1, 1); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  }

  /** Concrete flags with a joint every 1.5 m and a little staining. */
  private pavingTex(): THREE.CanvasTexture {
    const { c, g } = makeCanvas(128, 128);
    let s = 91;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    // weathered concrete, a step darker and cooler than new: a footway that
    // outshines the buildings beside it pulls the eye to the gaps between them
    g.fillStyle = "#a6a39c"; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 900; i++) { const v = 135 + rnd() * 60 | 0; g.fillStyle = `rgba(${v},${v - 2},${v - 6},0.35)`; g.fillRect(rnd() * 128, rnd() * 128, 2, 2); }
    for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(60,58,54,${0.05 + rnd() * 0.08})`; g.beginPath(); g.arc(rnd() * 128, rnd() * 128, 4 + rnd() * 14, 0, 6.28); g.fill(); }
    g.fillStyle = "rgba(70,66,60,0.55)"; g.fillRect(0, 0, 128, 2); g.fillRect(0, 0, 2, 128);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  }

  // ---- creeks and canals in a channel ------------------------------------
  // The water lies 1.2 m below the street between banks: dressed stone for a
  // canal, a rougher rubble face for a creek. MapLibre's ground is not in
  // this layer's depth buffer, so the near bank would let the water show
  // through it; every bank wall is drawn twice — once depth-only from behind,
  // ahead of the water, to stand in for the ground at the lip — and once in
  // colour facing the water. Harbour slips stay at sea level.
  private buildChannels() {
    const streams = ((this.ctx as { streams?: { ring: P2[]; water: string }[] }).streams ?? []).filter((s) => s.water !== "slip");
    if (!streams.length) return;
    const Z = RealCityLayer.WATER_Z, BED = Z - 0.4, TOP = 0.1;
    const water = new Buf(), stone = new Buf(), rubble = new Buf();
    const one = [1, 1, 1];
    // every piece of water a bank must not wall off: the other streams, the
    // flooded bridge gaps and the slips
    const wet: P2[][] = [
      ...((this.ctx as { streams?: { ring: P2[] }[] }).streams ?? []).map((x) => x.ring.map((q) => this.project(q))),
      ...((this.ctx as { bridges?: { ring: P2[] }[] }).bridges ?? []).map((x) => x.ring.map((q) => this.project(q))),
    ];
    const inPoly = (x: number, y: number, P: P2[]) => {
      let ins = false;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const xi = P[i][0], yi = P[i][1], xj = P[j][0], yj = P[j][1];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-15) + xi) ins = !ins;
      }
      return ins;
    };
    for (const st of streams) {
      let r = st.ring.map((q) => this.project(q));
      if (r.length < 3) continue;
      if (ringArea(r) < 0) r = r.slice().reverse();
      let tris: number[][] = [];
      try { tris = THREE.ShapeUtils.triangulateShape(r.map(([x, y]) => new THREE.Vector2(x, y)), []); } catch { continue; }
      for (const t of tris) for (const i of t) { water.pos.push(r[i][0], r[i][1], Z); water.nrm.push(0, 0, 1); water.uv.push(r[i][0] / 6, r[i][1] / 6); water.col.push(1, 1, 1); }
      const B = st.water === "canal" ? stone : rubble;
      for (let i = 0; i < r.length; i++) {
        const a = r[i], b = r[(i + 1) % r.length];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.05) continue;
        // ring is counter-clockwise: the water is on the left, so the face looks inward
        const nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
        const mx = (a[0] + b[0]) / 2 - nx * 0.6, my = (a[1] + b[1]) / 2 - ny * 0.6;
        if (wet.some((P) => P.length >= 3 && inPoly(mx, my, P))) continue;   // water on both sides
        B.quad([b[0], b[1], BED], [a[0], a[1], BED], [a[0], a[1], TOP], [b[0], b[1], TOP], [nx, ny, 0], [[L, 0], [0, 0], [0, 1.7], [L, 1.7]], one);
      }
    }
    const wm = new THREE.Mesh(water.geometry(), addMirror(new THREE.MeshStandardMaterial({ color: CANAL_WATER, roughness: 0.16, metalness: 0.05, envMapIntensity: 0.75, normalMap: this.waveTex(0.25), normalScale: new THREE.Vector2(0.3, 0.3), envMap: this.skyEnv }), true));
    wm.receiveShadow = true; wm.renderOrder = -4;
    this.scene.add(wm);
    for (const [buf, col, rough] of [[stone, 0xa69d8b, 0.75], [rubble, 0x7d776c, 0.95]] as [Buf, number, number][]) {
      if (!buf.count) continue;
      const g = buf.geometry();
      const depth = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.BackSide }));
      depth.renderOrder = -5;
      const face = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: col, roughness: rough, side: THREE.FrontSide, envMapIntensity: 0.25 }));
      face.receiveShadow = true; face.renderOrder = -4;
      this.scene.add(depth, face);
    }
  }
  static readonly WATER_Z = -1.2;

  // ---- bridges ------------------------------------------------------------
  // The generator lays each creek crossing as a dry gap in the water. Flood
  // the gap, then span it: a stone deck a metre up with parapets along the
  // two sides that run with the bridge's axis.
  private buildBridges() {
    const list = (this.ctx as { bridges?: { ring: P2[]; deg: number }[] }).bridges ?? [];
    if (!list.length) return;
    const water = new Buf(), stone = new Buf();
    const wc = [1, 1, 1], sc = [1, 1, 1];
    for (const br of list) {
      let r = br.ring.map((q) => this.project(q));
      if (r.length < 3) continue;
      if (ringArea(r) < 0) r = r.slice().reverse();
      let tris: number[][] = [];
      try { tris = THREE.ShapeUtils.triangulateShape(r.map(([x, y]) => new THREE.Vector2(x, y)), []); } catch { continue; }
      const WZ = RealCityLayer.WATER_Z;
      for (const t of tris) water.tri([r[t[0]][0], r[t[0]][1], WZ], [r[t[1]][0], r[t[1]][1], WZ], [r[t[2]][0], r[t[2]][1], WZ], [0, 0, 1], wc);
      const deck0 = 0.55, deck1 = 1.05, par = 1.9;
      for (const t of tris) {
        stone.tri([r[t[0]][0], r[t[0]][1], deck1], [r[t[1]][0], r[t[1]][1], deck1], [r[t[2]][0], r[t[2]][1], deck1], [0, 0, 1], sc);
        stone.tri([r[t[0]][0], r[t[0]][1], deck0], [r[t[2]][0], r[t[2]][1], deck0], [r[t[1]][0], r[t[1]][1], deck0], [0, 0, -1], sc);
      }
      // deg is the creek's flow (maths convention); the deck and its
      // parapets run ACROSS the flow
      const ft = (br.deg * Math.PI) / 180;
      const ax = -Math.sin(ft), ay = Math.cos(ft);
      for (let i = 0; i < r.length; i++) {
        const a = r[i], b = r[(i + 1) % r.length];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const L = Math.hypot(dx, dy);
        if (L < 0.2) continue;
        const nx = dy / L, ny = -dx / L;
        // the deck's edge face, all the way round
        stone.quad([a[0], a[1], deck0], [b[0], b[1], deck0], [b[0], b[1], deck1], [a[0], a[1], deck1], [nx, ny, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], sc);
        // a parapet only where the edge runs along the bridge
        if (Math.abs((dx * ax + dy * ay) / L) > 0.7) {
          const ix = -nx * 0.35, iy = -ny * 0.35;
          stone.quad([a[0], a[1], deck1], [b[0], b[1], deck1], [b[0], b[1], par], [a[0], a[1], par], [nx, ny, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], sc);
          stone.quad([b[0] + ix, b[1] + iy, deck1], [a[0] + ix, a[1] + iy, deck1], [a[0] + ix, a[1] + iy, par], [b[0] + ix, b[1] + iy, par], [-nx, -ny, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], sc);
          stone.quad([a[0], a[1], par], [b[0], b[1], par], [b[0] + ix, b[1] + iy, par], [a[0] + ix, a[1] + iy, par], [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], sc);
        }
      }
    }
    const wm = new THREE.Mesh(water.geometry(), addMirror(new THREE.MeshStandardMaterial({ color: CANAL_WATER, roughness: 0.16, metalness: 0.05, vertexColors: true, envMapIntensity: 0.75, normalMap: this.waveTex(0.25), normalScale: new THREE.Vector2(0.3, 0.3), envMap: this.skyEnv }), true));
    wm.receiveShadow = true; wm.renderOrder = -4;
    const sm = new THREE.Mesh(stone.geometry(), new THREE.MeshStandardMaterial({ color: 0xb5ab98, roughness: 0.8, vertexColors: true, envMapIntensity: 0.3 }));
    sm.castShadow = sm.receiveShadow = true;
    this.scene.add(wm, sm);
  }

  /**
   * THE STREET GOES OVER THE WATER. Where a street meets a creek or canal
   * the generator records the crossing (citygen.mjs STREETS THAT MEET THE
   * WATER CROSS IT), and nothing drew it: the asphalt ran to the bank, the
   * water ran under where the road should be, and the asphalt carried on from
   * the far bank. Each crossing is a deck the street's width, flush with the
   * roadway, its asphalt carrying straight on, with a dressed stone fascia
   * over the water, a footway strip each side and a stone parapet along both
   * edges, ending a few metres onto each bank as an abutment would.
   */
  private buildCrossings() {
    const list = (this.ctx as { crossings?: { line: P2[]; w: number }[] }).crossings ?? [];
    if (!list.length) return;
    const road = new Buf(), stone = new Buf(), walk = new Buf();
    const one = [1, 1, 1];
    const TOP = 0.07, FOOT = 0.2, SOFFIT = -0.75, PAR = 1.15;
    // a box from a to b, `w` wide, between z0 and z1, offset `o` across
    const slab = (B: Buf, A: P2, C: P2, o: number, w: number, z0: number, z1: number, sides = true) => {
      const L = Math.hypot(C[0] - A[0], C[1] - A[1]); if (L < 0.1) return;
      const ux = (C[0] - A[0]) / L, uy = (C[1] - A[1]) / L, nx = -uy, ny = ux;
      const p = (t: number, s: number, z: number) => [A[0] + ux * t + nx * (o + s), A[1] + uy * t + ny * (o + s), z];
      const h = w / 2;
      B.quad(p(0, -h, z1), p(L, -h, z1), p(L, h, z1), p(0, h, z1), [0, 0, 1], [[0, 0], [L, 0], [L, w], [0, w]], one);
      if (!sides) return;
      B.quad(p(L, -h, z0), p(0, -h, z0), p(0, -h, z1), p(L, -h, z1), [-nx, -ny, 0], [[L, 0], [0, 0], [0, z1 - z0], [L, z1 - z0]], one);
      B.quad(p(0, h, z0), p(L, h, z0), p(L, h, z1), p(0, h, z1), [nx, ny, 0], [[0, 0], [L, 0], [L, z1 - z0], [0, z1 - z0]], one);
      B.quad(p(0, -h, z0), p(0, h, z0), p(0, h, z1), p(0, -h, z1), [-ux, -uy, 0], [[0, 0], [w, 0], [w, z1 - z0], [0, z1 - z0]], one);
      B.quad(p(L, h, z0), p(L, -h, z0), p(L, -h, z1), p(L, h, z1), [ux, uy, 0], [[0, 0], [w, 0], [w, z1 - z0], [0, z1 - z0]], one);
      B.quad(p(0, h, z0), p(0, -h, z0), p(L, -h, z0), p(L, h, z0), [0, 0, -1], [[0, 0], [w, 0], [w, L], [0, L]], one);
    };
    for (const cr of list) {
      if (cr.line.length < 2) continue;
      const A = this.project(cr.line[0]), C = this.project(cr.line[cr.line.length - 1]);
      const W = Math.max(7, cr.w);
      const fw = Math.min(2.4, W * 0.18);        // the footway each side
      const cw = W - 2 * fw;                     // the carriageway
      // the deck: stone fascia all round, asphalt carriageway flush with the street
      slab(stone, A, C, 0, W + 0.6, SOFFIT, TOP - 0.02);
      slab(road, A, C, 0, cw, TOP - 0.02, TOP, false);
      // the footways, a kerb up, and a parapet on the outer edge of each
      for (const sd of [-1, 1]) {
        slab(walk, A, C, sd * (cw / 2 + fw / 2), fw, TOP - 0.02, FOOT);
        slab(stone, A, C, sd * (W / 2 + 0.05), 0.4, FOOT, PAR);
        slab(stone, A, C, sd * (W / 2 + 0.05), 0.55, PAR, PAR + 0.12);
      }
    }
    const add = (b: Buf, mat: THREE.Material) => { if (!b.count) return; const m = new THREE.Mesh(b.geometry(), mat); m.castShadow = true; m.receiveShadow = true; this.scene.add(m); };
    add(road, new THREE.MeshStandardMaterial({ color: 0x3e3f42, roughness: 0.9, envMapIntensity: 0.2 }));
    add(walk, this.paveMat ?? new THREE.MeshStandardMaterial({ color: 0xa6a39c, roughness: 0.86 }));
    add(stone, new THREE.MeshStandardMaterial({ color: 0xb2a690, roughness: 0.8, envMapIntensity: 0.3 }));
  }

  /**
   * THE FOOTWAY'S FURNITURE, FROM THE FOOTWAY. Street trees, lamps, the
   * people walking and the cars parked at the kerb are laid along the drawn
   * footway's own kerb edge, not offset from a street's centre line, so they
   * stand where the pavement and the carriageway actually are. Each one is
   * then checked against the ground (groundAt): a tree must stand on the
   * footway with its crown clear of every wall, a lamp on the footway, a
   * parked car wholly on the carriageway with a running lane beside it.
   */
  private async dressFootways(rnd: () => number, leafCol: () => number[], CAR: number[][], COAT: number[][]) {
    const c = this.ctx as { sidewalks?: { ring: P2[]; holes: P2[][] }[] };
    for (const sw of c.sidewalks ?? []) {
      await this.breathe();
      let ring = sw.ring.map((q) => this.project(q));
      if (ring.length < 3) continue;
      if (ringArea(ring) < 0) ring = ring.slice().reverse();   // counter-clockwise: the band is on the left
      const wEdge: number[] = new Array(ring.length).fill(-1);
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 14) continue;
        const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
        const ix = -uy, iy = ux;                   // into the footway
        const rot = Math.atan2(uy, ux);
        // how wide the footway is here, probed at the edge's middle
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        let w = 0;
        while (w < 8 && this.groundAt(mx + ix * (w + 0.25), my + iy * (w + 0.25)) === "walk") w += 0.5;
        wEdge[i] = w;
        if (w < 1) continue;                       // a sliver, or the band is on the other side
        const at = (t: number, off: number): P2 => [a[0] + ux * t + ix * off, a[1] + uy * t + iy * off];
        // street trees in the kerb strip, every 8-9 m (a city that plants
        // its streets: SKYLINE_LOOK_PLAN step 3); a narrow footway takes a
        // smaller tree, one under a metre and a half none
        if (w >= 1.5) {
          const off = Math.min(1.1, w * 0.3);
          // mature street trees are 10-15 m: a wide footway grows a big one
          const big = w >= 3 ? 1.4 : w >= 2 ? 1.12 : 0.85;
          // ONE PLANTING A BLOCK. A city plants a street with one species,
          // all of an age, at an even spacing: the block face draws its
          // species, its leaf, its size and its rhythm once, and each tree
          // varies only a little from its neighbours
          const col = rnd() < 0.33;
          const leaf0 = leafCol();
          const sz0 = big * (0.78 + rnd() * 0.32);
          const step = 7.5 + rnd() * 2;
          const n = Math.floor((L - 10) / step);
          const t0 = (L - n * step) / 2;
          for (let k = 0; k <= n; k++) {
            const [x, y] = at(t0 + k * step, off);
            const sz = sz0 * (0.93 + rnd() * 0.14);
            if (this.groundAt(x, y) !== "walk" || !this.clearOfBuildings(x, y, (col ? 1.9 : 2.7) * sz)) continue;
            const lc = leaf0.map((v) => v * (0.95 + rnd() * 0.1));
            this.putInst("treepit", x, y, 0.15, 1, rot);
            this.putInst("trunk", x, y, 0.15, sz, rnd() * 6.28);
            this.putInst("crown", x, y, 0.15, col ? sz * 0.75 : sz, rnd() * 6.28, "", lc, col ? 1.55 : 1);
          }
        }
        // THE KERB'S HARDWARE: a hydrant every ~77 m, a litter bin by the
        // corner, and on a long busy avenue with a wide footway a bus shelter
        // at the back of the pavement. Each between the trees, on the footway.
        for (let t = 23.5; t < L - 6; t += 77) {
          const [x, y] = at(t, 0.55);
          if (this.groundAt(x, y) === "walk") this.putInst("hydrant", x, y, 0.15, 1, rot);
        }
        if (L > 30) {
          const [x, y] = at(4, 0.6);
          if (this.groundAt(x, y) === "walk" && this.clearOfBuildings(x, y, 0.6)) this.putInst("bin", x, y, 0.15, 1, rot);
        }
        if (L > 100 && w >= 3.0) {
          const [x, y] = at(L / 2, w - 1.0);
          if (this.demandAt(x, y) > 0.4 && this.footprintOn(x, y, rot, 1.5, 3.8, ["walk"]) && this.clearOfBuildings(x, y, 2.2)) this.putInst("shelter", x, y, 0.15, 1, rot);
        }
        // lamps at the kerb, between the trees
        for (let t = 12; t < L - 6; t += 27) {
          const [x, y] = at(t, 0.45);
          if (this.groundAt(x, y) === "walk") this.putInst("lamp", x, y, 0.15, 1, rot + Math.PI / 2);
        }
        // STREET FURNITURE at the back of a wide, busy footway: benches facing
        // the street, planters, a bike rack with a couple of bikes locked up
        if (w >= 3.5 && L > 30 && this.demandAt(mx, my) > 0.4) {
          for (let t = 14 + rnd() * 6; t < L - 12; t += 20 + rnd() * 14) {
            const [x, y] = at(t, w - 0.85);
            if (this.groundAt(x, y) !== "walk" || !this.clearOfBuildings(x, y, 1.0)) continue;
            const k = rnd();
            this.putInst(k < 0.45 ? "bench" : k < 0.8 ? "planter" : "bikerack", x, y, 0.15, k >= 0.45 && k < 0.8 ? 0.8 : 1, rot);
          }
        }
        // ROAD WORKS, now and then: a trench in the parking lane fenced with
        // cones and a barrier, a man in hi-vis standing over it
        let works = -100;
        if (L > 45 && rnd() < 0.05 && this.demandAt(mx, my) > 0.25) {
          const t0 = L / 2, [px, py] = at(t0, -1.4);
          if (this.footprintOn(px, py, rot, 2.4, 9.5, ["road"]) && this.groundAt(...at(t0, -5.2)) === "road") {
            works = t0;
            this.putInst("roadpatch", px, py, 0.045, 1, rot);
            for (const [dt, off] of [[-5, -0.35], [5, -0.35], [-5, -2.55], [5, -2.55], [-2.5, -2.7], [2.5, -2.7]]) {
              const [cx, cy] = at(t0 + dt, off);
              this.putInst("cone", cx, cy, 0.05, 1, rnd() * 6.28);
            }
            const [bx, by] = at(t0, -2.75);
            this.putInst("barrier", bx, by, 0.05, 1, rot);
            const [wx, wy] = at(t0 + 1.5, -1.0);
            this.putInst("person", wx, wy, 0.05, PERSON_S, rot + Math.PI / 2 + rnd(), "", [0.98, 0.55, 0.08]);
          }
        }
        // KERBSIDE PARKING where the demand is, wholly on the carriageway, and
        // only where a running lane is left beside it
        for (let t = 9; t < L - 9; t += 6.5) {
          if (Math.abs(t - works) < 8) continue;
          const [x, y] = at(t, -1.25);
          if (rnd() >= 0.62 * Math.min(1, 0.15 + 1.1 * this.demandAt(x, y))) continue;
          const [lx, ly] = at(t, -5.2);
          if (!this.footprintOn(x, y, rot, 2.2, 5.2, ["road"]) || this.groundAt(lx, ly) !== "road" || this.waterAt(x, y)) continue;
          // facing the way the traffic beside it runs, and clear of every
          // running lane: a car that is not is stalled in the road, not parked
          const hd = this.kerbNet ? this.kerbNet.kerbPark(x, y) : rot + Math.PI;
          if (hd === null) continue;
          const vk = rnd(), dt = this.demandAt(x, y);
          const kind = vk < 0.5 ? "car" : vk < 0.78 ? "suv" : vk < 0.87 ? "van" : vk < 0.93 ? "pickup" : dt > 0.55 ? "taxi" : "car";
          // nobody parks dead square: a few centimetres off the kerb and a degree or two askew
          const [jx, jy] = at(t + (rnd() - 0.5) * 0.8, -1.2 - rnd() * 0.25);
          this.putInst(kind, jx, jy, 0.05, 1, hd + (rnd() - 0.5) * 0.05, "", kind === "taxi" ? TAXI : CAR[(rnd() * CAR.length) | 0]);
          // a meter to pay at, where parking is worth charging for
          if (dt > 0.5) { const [px, py] = at(t + 2.2, 0.35); if (this.groundAt(px, py) === "walk") this.putInst("meter", px, py, 0.15, 1, rot); }
        }
      }
      this.ringWalkers(ring, wEdge, rnd, COAT);
    }
    // and round the parks, on their street footway
    for (const { ring, front } of this.parkFront) {
      if (front.filter(Boolean).length < front.length * 0.7) continue;
      this.ringWalkers(ring, front.map((f) => (f ? PARK_WALK : -1)), rnd, COAT, "park");
    }
  }

  /**
   * THE CARRIAGEWAY'S WEAR. Asphalt is not one flat grey: every lane carries
   * two polished, darker wheel paths, and an oily stripe down its middle
   * where engines stand waiting at the light — darkest in the last 25 m
   * before the stop line. Iron manhole covers sit on the crown of the road
   * every forty-odd metres, and a kerb drain grates the gutter just short of
   * every corner. Laid from the same lanes the traffic drives (traffic.ts).
   */
  private dressCarriageway(tr: Traffic, rnd: () => number) {
    const wear = new Buf(), polish = new Buf();
    const Z = 0.042;
    for (const sg of tr.segs) {
      const at = (d: number, off: number, dir: 0 | 1): number[] => {
        const along = dir === 0 ? d : sg.L - d, sgn = dir === 0 ? 1 : -1;
        return [sg.a[0] + sg.u[0] * along + sg.nr[0] * off * sgn, sg.a[1] + sg.u[1] * along + sg.nr[1] * off * sgn, Z];
      };
      // a strip from d0 to d1 at offset off, width w, the shade's opacity a:
      // feathered to nothing across its edges and over a couple of metres at
      // each end, so it reads as wear and not as paint
      const strip = (dir: 0 | 1, d0: number, d1: number, off: number, w: number, a: number, into = wear) => {
        if (d1 - d0 < 1) return;
        const fe = Math.min(2.5, (d1 - d0) / 3);
        const ds = [d0, d0 + fe, d1 - fe, d1], os = [off + w / 2, off + w / 4, off - w / 4, off - w / 2];
        const al = (i: number, j: number) => (i === 0 || i === 3 || j === 0 || j === 3 ? 0 : a);
        const v = (i: number, j: number) => {
          const p = at(ds[i], os[j], dir);
          into.pos.push(p[0], p[1], p[2]); into.nrm.push(0, 0, 1); into.uv.push(0, 0); into.col.push(al(i, j), 0, 0);
        };
        // wound counter-clockwise from above (the right of travel is clockwise)
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { v(i, j); v(i + 1, j); v(i + 1, j + 1); v(i, j); v(i + 1, j + 1); v(i, j + 1); }
      };
      for (const dir of [0, 1] as const) {
        const s0 = sg.s0[dir], s1 = sg.s1[dir];
        for (const off of sg.lanes[dir]) {
          // the wheel paths, in pieces so the polish is patchy
          for (let d = s0; d < s1 - 2; d += 7) {
            const e = Math.min(s1, d + 4 + rnd() * 3);
            const a = 0.05 + rnd() * 0.06;
            strip(dir, d, e, off - 0.78, 0.8, a, polish);
            strip(dir, d, e, off + 0.78, 0.8, a, polish);
          }
          // the oil line, heaviest where the queue stands
          strip(dir, s0, s1 - 18, off, 1.0, 0.1);
          strip(dir, Math.max(s0, s1 - 30), s1 - 0.5, off, 1.2, 0.2);
        }
        // a kerb drain each side, a few metres short of the corner
        if (sg.lanes[dir].length && s1 - s0 > 20) {
          const p = at(s1 - 4.5, sg.half - 0.3, dir);
          if (this.groundAt(p[0], p[1]) === "road") this.putInst("drain", p[0], p[1], 0.03, 1, Math.atan2(sg.u[1], sg.u[0]));
        }
      }
      // manholes on the crown of the road, between the lanes
      const span0 = Math.max(sg.s0[0], 4), span1 = Math.min(sg.s1[0], sg.L - 4);
      for (let d = span0 + 8 + rnd() * 20; d < span1 - 6; d += 32 + rnd() * 30) {
        const off = sg.lanes[0].length && sg.lanes[1].length ? (rnd() < 0.5 ? 0 : sg.lanes[0][0]) : (rnd() - 0.5) * 1.6;
        const p = at(d, off, 0);
        if (this.groundAt(p[0], p[1]) === "road") this.putInst("manhole", p[0], p[1], 0.03, 1, rnd() * 6.28);
      }
    }
    if (wear.count) {
      const m = new THREE.Mesh(wear.geometry(), this.contactMat);
      m.renderOrder = -1; m.frustumCulled = false;
      this.scene.add(m);
    }
    // the polished wheel paths are paler than the asphalt either side
    if (polish.count) {
      const mat = this.contactMat.clone();
      mat.color.set(0xb4b1aa);
      mat.onBeforeCompile = this.contactMat.onBeforeCompile;
      mat.customProgramCacheKey = this.contactMat.customProgramCacheKey;
      const m = new THREE.Mesh(polish.geometry(), mat);
      m.renderOrder = -1; m.frustumCulled = false;
      this.scene.add(m);
    }
  }

  /**
   * PEOPLE WALK ROUND THE BLOCK. A walker used to pace one block face and
   * jump back to its start; now each walks the whole footway ring — a closed
   * loop, so nobody pops in or out at a corner — on one of three paths
   * across the pavement (kerb side, middle, shop side), either way round.
   * About one person every 11 m of footway before the crowd thins them.
   */
  private ringWalkers(ring: P2[], wEdge: number[], rnd: () => number, COAT: number[][], ground: "walk" | "park" = "walk") {
    const known = wEdge.filter((w) => w >= 0);
    if (!known.length) return;
    const wMed = known.slice().sort((a, b) => a - b)[known.length >> 1];
    if (wMed < 1.5) return;
    const n = ring.length;
    let per0 = 0;
    for (let i = 0; i < n; i++) per0 += Math.hypot(ring[(i + 1) % n][0] - ring[i][0], ring[(i + 1) % n][1] - ring[i][1]);
    if (per0 < 30) return;
    const paths: WalkPath[] = [];
    for (const f of [0.28, 0.5, 0.72]) {
      const off = Math.min(wMed * f, 4.5);
      // the ring pushed inward by `off`, mitred at each corner (capped)
      const pts: number[] = [];
      for (let i = 0; i < n; i++) {
        const p = ring[(i + n - 1) % n], c = ring[i], q = ring[(i + 1) % n];
        const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]) || 1, l2 = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1;
        const n1x = -(c[1] - p[1]) / l1, n1y = (c[0] - p[0]) / l1, n2x = -(q[1] - c[1]) / l2, n2y = (q[0] - c[0]) / l2;
        let mx = n1x + n2x, my = n1y + n2y;
        const ml = Math.hypot(mx, my);
        if (ml < 1e-3) { mx = n2x; my = n2y; } else { mx /= ml; my /= ml; }
        const k = Math.min(2.5, 1 / Math.max(0.4, mx * n2x + my * n2y));
        pts.push(c[0] + mx * off * k, c[1] + my * off * k);
      }
      // keep the path only if it stays on the footway nearly all the way
      let ok = 0, tot = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        for (const t of [0.25, 0.5, 0.75]) {
          tot++;
          if (this.groundAt(pts[i * 2] + (pts[j * 2] - pts[i * 2]) * t, pts[i * 2 + 1] + (pts[j * 2 + 1] - pts[i * 2 + 1]) * t) === ground) ok++;
        }
      }
      if (ok < tot * 0.85) continue;
      const cum = new Float32Array(n + 1);
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; cum[i + 1] = cum[i] + Math.hypot(pts[j * 2] - pts[i * 2], pts[j * 2 + 1] - pts[i * 2 + 1]); }
      paths.push({ pts: new Float32Array(pts), cum });
    }
    if (!paths.length) return;
    // busier where the street is wanted: one every ~5 m of footway downtown,
    // one every ~13 m on a quiet street (the crowd then thins with the hour)
    let cx = 0, cy = 0;
    for (const [x, y] of ring) { cx += x / n; cy += y / n; }
    const dem = this.demandAt(cx, cy);
    const count = Math.max(1, Math.round(per0 / (13 - 8 * Math.min(1, dem * 1.3))));
    for (let k = 0; k < count; k++) {
      const path = paths[(rnd() * paths.length) | 0];
      const per = path.cum[path.cum.length - 1];
      this.walkers.push({
        x: path.pts[0], y: path.pts[1], ux: 0, uy: 0, len: per, ph: rnd() * per,
        spd: (1.05 + rnd() * 0.45) * (rnd() < 0.5 ? 1 : -1),
        col: COAT[(rnd() * COAT.length) | 0], draw: rnd(), path,
      });
    }
  }

  // ---- street life --------------------------------------------------------
  // ---- the parks (park revamp) --------------------------------------------
  // A park was a flat MapLibre fill with hairline walks over it. Now the turf
  // is a lit mesh with the mower's stripes in it, the walks are gravel ribbons
  // with stone edging, the walks meet on a paved round, and the furniture —
  // lamps, benches, beds, a bandstand, a playground, the headstones of a
  // burying ground, the stalls of a market — is placed by what the park is.
  private parkInfoC: ParkInfo[] | null = null;
  private parkReserves: { x: number; y: number; r: number }[] = [];
  /** Every park, projected and counter-clockwise, with its walks, ponds and long axis. */
  private parkInfo(): ParkInfo[] {
    if (this.parkInfoC) return this.parkInfoC;
    const out: ParkInfo[] = [];
    const segs: [P2, P2][] = [];
    for (const l of (this.ctx as { paths?: P2[][] }).paths ?? []) {
      const q = l.map((v) => this.project(v));
      for (let i = 0; i + 1 < q.length; i++) if (Math.hypot(q[i + 1][0] - q[i][0], q[i + 1][1] - q[i][1]) > 0.5) segs.push([q[i], q[i + 1]]);
    }
    const ponds = ((this.ctx as { ponds?: P2[][] }).ponds ?? []).map((r) => r.map((q) => this.project(q))).filter((r) => r.length >= 3);
    const streamsP = ((this.ctx as { streams?: { ring: P2[] }[] }).streams ?? []).map((st) => st.ring.map((q) => this.project(q))).filter((r) => r.length >= 3);
    for (const pk of (this.ctx.parks ?? []) as ({ ring: P2[]; holes?: P2[][]; flavour?: string } | P2[])[]) {
      const ringLL = Array.isArray(pk) ? pk : pk.ring;
      if (!ringLL || ringLL.length < 3) continue;
      let ring = ringLL.map((q) => this.project(q));
      if (ringArea(ring) < 0) ring = ring.slice().reverse();
      const area = Math.abs(ringArea(ring));
      if (area < 120) continue;
      // the same footway buildGround lays round the inside of the outline
      const inner = insetRing(ring, PARK_WALK);
      if (!inner) continue;
      let a2 = 0, cx = 0, cy = 0;
      for (let i = 0; i < ring.length; i++) { const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length]; const cr = x1 * y2 - x2 * y1; a2 += cr; cx += (x1 + x2) * cr; cy += (y1 + y2) * cr; }
      cx /= 3 * a2; cy /= 3 * a2;
      let ux = 1, uy = 0, ll = -1;
      for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; ux = (b[0] - a[0]) / L; uy = (b[1] - a[1]) / L; } }
      const flavour = Array.isArray(pk) ? "park" : pk.flavour ?? "park";
      const holes = Array.isArray(pk) ? [] : (pk.holes ?? []).map((h) => h.map((q) => this.project(q)));
      const walks = segs.filter(([a, b]) => inRingPk((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, ring));
      const pds = ponds.filter((r) => { let x = 0, y = 0; for (const v of r) { x += v[0]; y += v[1]; } return inRingPk(x / r.length, y / r.length, ring); })
        .map((r) => (ringArea(r) < 0 ? r.slice().reverse() : r));
      // THE GATES. The generator's walks stop at the promenade, six metres
      // in from the kerb, so a park had no way in from its own street. Four
      // entrance walks, spaced round the edge, run from the nearest walk out
      // to the footway, with a stone pier either side.
      const entrances: { at: P2; tx: number; ty: number }[] = [];
      if (flavour !== "market" && walks.length) {
        let per = 0; const lens: number[] = [];
        for (let i = 0; i < inner.length; i++) { const a = inner[i], b = inner[(i + 1) % inner.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); lens.push(L); per += L; }
        const nE = per > 220 ? 4 : per > 90 ? 2 : 0;
        for (let k = 0; k < nE; k++) {
          let want = ((k / nE) + 1 / (2 * nE)) * per, i = 0;
          while (i < inner.length - 1 && want > lens[i]) { want -= lens[i]; i++; }
          const a = inner[i], b = inner[(i + 1) % inner.length], L = lens[i] || 1;
          const tx = (b[0] - a[0]) / L, ty = (b[1] - a[1]) / L;
          const E: P2 = [a[0] + tx * want, a[1] + ty * want];
          let best = Infinity, N: P2 = E;
          for (const [s0, s1] of walks) {
            const vx = s1[0] - s0[0], vy = s1[1] - s0[1], l2 = vx * vx + vy * vy || 1;
            const t = Math.max(0, Math.min(1, ((E[0] - s0[0]) * vx + (E[1] - s0[1]) * vy) / l2));
            const q: P2 = [s0[0] + vx * t, s0[1] + vy * t], d = Math.hypot(q[0] - E[0], q[1] - E[1]);
            if (d < best) { best = d; N = q; }
          }
          if (best < 2.5 || best > 32) continue;
          // out to the footway: the inner edge pushed back across the footway band (outward normal of a CCW ring)
          const out: P2 = [E[0] + ty * (PARK_WALK - 0.4), E[1] - tx * (PARK_WALK - 0.4)];
          const mid: P2 = [(N[0] + E[0]) / 2, (N[1] + E[1]) / 2];
          if ([...pds, ...streamsP].some((pd) => inRingPk(mid[0], mid[1], pd) || inRingPk(E[0], E[1], pd) || inRingPk(N[0], N[1], pd))) continue;
          walks.push([N, out]);
          entrances.push({ at: E, tx, ty });
        }
      }
      // the paved round where the walks meet: under the column of a big park, the fountain of a square
      const plazaR = flavour === "park" ? (area > 9000 ? 10 : area > 1800 ? 8 : 0) : 0;
      // A CREEK THROUGH THE PARK. The generator lets a stream run through an
      // ordinary park (and culverts it under a paved square); the turf, the
      // walks' furniture and the trees all have to keep out of its channel
      let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      for (const [x, y] of ring) { bx0 = Math.min(bx0, x); by0 = Math.min(by0, y); bx1 = Math.max(bx1, x); by1 = Math.max(by1, y); }
      const wet = streamsP.filter((r) => r.some(([x, y]) => x > bx0 && x < bx1 && y > by0 && y < by1) && r.some(([x, y]) => inRingPk(x, y, ring)));
      out.push({ ring, inner, holes, flavour, area, cx, cy, ux, uy, walks, ponds: pds, plazaR, features: [], entrances, wet });
    }
    return (this.parkInfoC = out);
  }
  /** Whether a point falls on ground a park has set aside: a feature, the paved round, a pond. */
  private parkReserved(x: number, y: number, pad: number): boolean {
    for (const r of this.parkReserves) if (Math.hypot(x - r.x, y - r.y) < r.r + pad) return true;
    for (const p of this.parkInfoC ?? []) for (const pd of p.ponds) if (inRingPk(x, y, pd)) return true;
    for (const p of this.parkInfoC ?? []) if (p.wet.length && this.nearWet(p, x, y, pad)) return true;
    return false;
  }

  /** Whether a point is in (or within d metres of) a stream running through the park. */
  private nearWet(p: ParkInfo, x: number, y: number, d: number): boolean {
    for (const r of p.wet) {
      if (inRingPk(x, y, r)) return true;
      for (let i = 0; i < r.length; i++) if (segDist(x, y, r[i], r[(i + 1) % r.length]) < d) return true;
    }
    return false;
  }
  /** The ground of the parks: turf (or a market's setts), the gravel walks and their edging, the paved round. */
  private async buildParkGround() {
    const turf = new FlatBuf(), walks = new FlatBuf(), plaza = new FlatBuf(), setts = new FlatBuf();
    // per flavour, the grass: a kept lawn, a burying ground's longer and bluer
    // grass, the parade of a battery worn dry by feet
    const TINT: Record<string, number[]> = { park: [1, 1, 1], cemetery: [0.86, 0.92, 0.9], battery: [1.1, 0.98, 0.78] };
    for (const p of this.parkInfo()) {
      await this.breathe();
      const nx = -p.uy, ny = p.ux;
      if (p.flavour === "market") {
        setts.poly(p.inner, p.holes, 0.06, [1, 1, 1], (v) => [v[0] / 2, v[1] / 2]);
        // the aisles between the stalls, laid in big flags
        for (const [a, b] of p.walks) plaza.ribbon(a, b, 3.4, 0.068, [0.96, 0.95, 0.93], 6);
        continue;
      }
      const tint = TINT[p.flavour] ?? TINT.park;
      const uvOf = (v: P2): [number, number] => [v[0] / 12, v[1] / 12];
      const stOf = p.flavour === "park" ? (v: P2) => v[0] * nx + v[1] * ny : () => 2;
      // The generator's holes are whole stream rings that cross the park's
      // edge — not a polygon the triangulator can cut. Streams come out of
      // the turf through the water mask (TURF_U.uWet) instead; ponds, which
      // sit wholly inside, stay holes.
      if (!turf.poly(p.inner, p.ponds, 0.05, tint, uvOf, stOf)) {
        // a pond touching the edge defeats the triangulator; the pond is drawn over the turf instead
        turf.poly(p.inner, [], 0.05, tint, uvOf, stOf);
        p.pondOver = true;
      }
      const w = p.flavour === "cemetery" ? 2.4 : p.flavour === "battery" ? 3.6 : 3.2;
      const edge = [0.6, 0.58, 0.55], grit = p.flavour === "cemetery" ? [0.9, 0.9, 0.9] : [1, 1, 1];
      for (const [a, b] of p.walks) walks.ribbon(a, b, w + 0.6, 0.062, edge, 4);
      for (const [a, b] of p.walks) walks.ribbon(a, b, w, 0.074, grit, 4);
      if (p.plazaR) {
        const R = p.plazaR, circ: P2[] = [];
        for (let k = 0; k < 40; k++) circ.push([p.cx + Math.cos((k / 40) * Math.PI * 2) * R, p.cy + Math.sin((k / 40) * Math.PI * 2) * R]);
        plaza.poly(circ, [], 0.086, [1, 1, 1], (v) => [v[0] / 6, v[1] / 6]);
        walks.annulus([p.cx, p.cy], R, R + 0.5, 0.088, [0.66, 0.64, 0.6], 4, 40);
      }
    }
    this.buildWetMask();
    if (!this.walkMat.map) {
      this.walkMat.map = walkTex();
      const pt = this.plazaTex(); this.parkPlazaMat.map = pt;
      this.settsMat.map = settsTex();
    }
    for (const [b, mat, st] of [[turf, this.turfMat, true], [walks, this.walkMat, false], [plaza, this.parkPlazaMat, false], [setts, this.settsMat, false]] as [FlatBuf, THREE.Material, boolean][]) {
      if (!b.count) continue;
      const m = new THREE.Mesh(b.geometry(st), mat);
      m.receiveShadow = true;
      this.scene.add(m);
    }
    // a pond the turf could not be cut round is laid again over it
    // A POND IS DEEP AND STILL: its own darker, greener water with the sky in
    // it, rather than the pale map fill showing through the turf's hole
    const over = this.parkInfo().flatMap((p) => p.ponds);
    if (over.length) {
      const pm = new THREE.Mesh(new THREE.ShapeGeometry(over.map((r) => new THREE.Shape(r.map(([x, y]) => new THREE.Vector2(x, y))))), this.pondMat = addMirror(new THREE.MeshStandardMaterial({
        color: 0x30524d, roughness: 0.22, envMapIntensity: 0.6, normalMap: this.waveTex(1), normalScale: new THREE.Vector2(0.18, 0.18), envMap: this.skyEnv,
      }), true));
      pm.position.z = 0.055; pm.receiveShadow = true;
      this.scene.add(pm);
    }
  }

  /**
   * THE WATER MASK. Every stream that runs through a park, painted into one
   * world-space texture (about a metre a pixel, a little proud of the bank so
   * no blade of turf overhangs the wall), which the turf shader discards
   * against. Cheaper and sturdier than clipping a lawn polygon by a creek
   * that enters on one side and leaves by another.
   */
  private buildWetMask() {
    const wet = this.parkInfo().flatMap((p) => p.wet);
    if (!wet.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of wet) for (const [x, y] of r) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    x0 -= 4; y0 -= 4; x1 += 4; y1 += 4;
    const N = Math.min(4096, Math.max(256, 2 ** Math.ceil(Math.log2(Math.max(x1 - x0, y1 - y0)))));
    const { c, g } = makeCanvas(N, N);
    const sx = N / (x1 - x0), sy = N / (y1 - y0);
    g.fillStyle = "#000"; g.fillRect(0, 0, N, N);
    g.fillStyle = "#fff"; g.strokeStyle = "#fff"; g.lineWidth = Math.max(1, 0.8 * sx); g.lineJoin = "round";
    for (const r of wet) {
      g.beginPath();
      r.forEach(([x, y], i) => { const px = (x - x0) * sx, py = (y - y0) * sy; if (i) g.lineTo(px, py); else g.moveTo(px, py); });
      g.closePath(); g.fill(); g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.flipY = false; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
    TURF_U.uWet.value = t;
    TURF_U.uWetBox.value.set(x0, y0, x1 - x0, y1 - y0);
  }

  /**
   * A PARK PLANTED BY DESIGN. The trees were a sprinkle: a clump every
   * 700 m² wherever the dice fell, of small round trees the size of a street
   * tree, so a park read as a field of lollipops (and in January, when every
   * game opens, of sticks). A town park is laid out by a gardener in the
   * English landscape manner (Olmsted, Repton): a belt of big trees just
   * inside the railings, a few groves massed toward the edges, the odd great
   * specimen standing alone, and the middle kept open as lawn.
   *  - the BELT: mature oaks and planes about every 13 m down the inside of the promenade;
   *  - the GROVES: one per 3500 m², set toward the edge, 12-20 m across, most
   *    broadleaf with an understorey, one in four a stand of conifers;
   *  - SPECIMENS: one per 4500 m², a broad old tree on its own on the lawn.
   * Sizes are real: a mature oak or London plane 10-16 m across the crown and
   * 11-17 m tall; a park conifer 8-14 m. Crowns keep a gap between them (no
   * two trees in one spot), trunks keep off the walks, ponds and streams.
   */
  private plantPark(p: ParkInfo, rnd: () => number) {
    const placed: { x: number; y: number; r: number }[] = [];
    const R = Math.sqrt(p.area);
    const onWalk = (x: number, y: number, d: number) => p.walks.some(([a, b]) => segDist(x, y, a, b) < d);
    const wet = (x: number, y: number, d: number) => p.ponds.some((pd) => inRingPk(x, y, pd) || ringDist(x, y, pd) < d) || (p.wet.length > 0 && this.nearWet(p, x, y, d));
    const ok = (x: number, y: number, r: number, gap: number) => {
      if (!inRingPk(x, y, p.inner) || ringDist(x, y, p.inner) < Math.min(3, r * 0.35)) return false;
      if (onWalk(x, y, 2.6) || wet(x, y, 3) || this.parkReserved(x, y, r * 0.55)) return false;
      if (this.groundAt(x, y) === "road" || !this.clearOfBuildings(x, y, r * 0.8)) return false;
      for (const t of placed) if (Math.hypot(t.x - x, t.y - y) < (t.r + r) * gap) return false;
      return true;
    };
    const oak = (x: number, y: number, sc: number) => {
      this.putInst("oaktrunk", x, y, 0, sc, rnd() * 6.28);
      this.putInst("oakcrown", x, y, 0, sc, rnd() * 6.28, "", [0.3, 0.46, 0.2]);
      placed.push({ x, y, r: 5.3 * sc });
    };
    const round = (x: number, y: number, sc: number) => {
      this.putInst("trunk", x, y, 0, sc, rnd() * 6.28);
      this.putInst("crown", x, y, 0, sc, rnd() * 6.28, "", [0.3, 0.46, 0.2]);
      placed.push({ x, y, r: 2.7 * sc });
    };
    const conifer = (x: number, y: number, sc: number) => {
      this.putInst("pine", x, y, 0, sc, rnd() * 6.28, "", undefined, 1.15 + rnd() * 0.35);
      placed.push({ x, y, r: 2.3 * sc });
    };
    // THE BELT: an avenue down the inside of the promenade (which runs
    // about 6 m in from the railings), so the walk round the park is shaded
    const belt = insetRing(p.inner, 8.5);
    if (belt && p.area > 2500) {
      for (let i = 0; i < belt.length; i++) {
        const a = belt[i], b = belt[(i + 1) % belt.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let t = 4 + rnd() * 5; t < L - 3; t += 12 + rnd() * 3) {
          const x = a[0] + (b[0] - a[0]) * t / L, y = a[1] + (b[1] - a[1]) * t / L;
          const sc = 0.95 + rnd() * 0.3;
          if (ok(x, y, 5.3 * sc, 0.62)) oak(x, y, sc);
        }
      }
    }
    // THE GROVES, toward the edges, leaving the middle open
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of p.inner) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const groves: P2[] = [];
    const ng = Math.max(1, Math.round(p.area / 3500));
    for (let g = 0, tries = 0; g < ng && tries < 80 * ng; tries++) {
      const cx = x0 + rnd() * (x1 - x0), cy = y0 + rnd() * (y1 - y0);
      if (!inRingPk(cx, cy, p.inner) || wet(cx, cy, 6) || onWalk(cx, cy, 5)) continue;
      if (p.area > 6000 && Math.hypot(cx - p.cx, cy - p.cy) < 0.3 * R) continue;
      if (groves.some((q) => Math.hypot(q[0] - cx, q[1] - cy) < 30)) continue;
      groves.push([cx, cy]); g++;
      const gr = 12 + rnd() * 8, pines = rnd() < 0.25;
      for (let k = 0; k < 70; k++) {
        const a = rnd() * 6.28, d = Math.sqrt(rnd()) * gr, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
        const pick = rnd();
        if (pines) { const sc = 1.3 + rnd() * 0.8; if (ok(x, y, 2.3 * sc, 0.8)) conifer(x, y, sc); }
        else if (pick < 0.6) { const sc = 0.95 + rnd() * 0.45; if (ok(x, y, 5.3 * sc, 0.6)) oak(x, y, sc); }
        else if (pick < 0.85) { const sc = 1.3 + rnd() * 0.6; if (ok(x, y, 2.7 * sc, 0.75)) round(x, y, sc); }
        else { const sc = 1.3 + rnd() * 0.6; if (ok(x, y, 2.3 * sc, 0.8)) conifer(x, y, sc); }
      }
      // an understorey of shrubs round the grove's skirt
      if (!pines) for (let k = 0; k < 10; k++) {
        const a = rnd() * 6.28, d = gr * (0.75 + rnd() * 0.4), x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
        if (inRingPk(x, y, p.inner) && !onWalk(x, y, 2.4) && !wet(x, y, 2) && !this.parkReserved(x, y, 1.5) && !placed.some((t) => Math.hypot(t.x - x, t.y - y) < 1.6))
          this.putInst("bush", x, y, 0.05, 1.1 + rnd() * 0.7, rnd() * 6.28, "", [0.27, 0.42, 0.18], 0.9 + rnd() * 0.4);
      }
    }
    // SPECIMENS on the open lawn, each with room round it
    const ns = Math.floor(p.area / 4500);
    for (let k = 0, tries = 0; k < ns && tries < 60 * Math.max(1, ns); tries++) {
      const x = x0 + rnd() * (x1 - x0), y = y0 + rnd() * (y1 - y0), sc = 1.25 + rnd() * 0.25;
      if (ok(x, y, 5.3 * sc, 1.15)) { oak(x, y, sc); k++; }
    }
  }

  /** Before the trees go in: where each park's bandstand, playground and kiosk will stand, so no tree is planted through them. */
  private async planParks(rnd: () => number) {
    this.parkReserves = [];
    const biggest = this.parkInfo().filter((q) => q.flavour === "park").reduce<ParkInfo | null>((b, q) => (!b || q.area > b.area ? q : b), null);
    for (const p of this.parkInfo()) {
      await this.breathe();
      if (p.plazaR) this.parkReserves.push({ x: p.cx, y: p.cy, r: p.plazaR + 1 });
      if (p.flavour !== "park") continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of p.inner) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const place = (kind: string, r: number, hw = 0, hl = 0) => {
        for (let t = 0; t < (hw ? 400 : 160); t++) {
          const x = x0 + rnd() * (x1 - x0), y = y0 + rnd() * (y1 - y0);
          if (Math.hypot(x - p.cx, y - p.cy) < p.plazaR + r + 4) continue;
          let ok = true;
          for (let k = 0; k < 8 && ok; k++) {
            const rr = hw ? hw + 1 : r + 2;
            const qx = x + Math.cos(k * 0.785) * rr, qy = y + Math.sin(k * 0.785) * rr;
            if (!inRingPk(qx, qy, p.inner) || p.ponds.some((pd) => inRingPk(qx, qy, pd)) || (p.wet.length && this.nearWet(p, qx, qy, 2))) ok = false;
          }
          if (!ok || p.walks.some(([a, b]) => segDist(x, y, a, b) < (hw ? hw + 2.4 : r + 2.4))) continue;
          if (this.parkReserves.some((q) => Math.hypot(q.x - x, q.y - y) < q.r + r + 3)) continue;
          // face the nearest walk
          let best = Infinity, fx = 0, fy = -1;
          for (const [a, b] of p.walks) {
            const vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy || 1;
            const s = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / l2));
            const qx = a[0] + vx * s - x, qy = a[1] + vy * s - y, d = Math.hypot(qx, qy);
            if (d < best) { best = d; fx = qx / d; fy = qy / d; }
          }
          // squared to the park: a court, a playground or a kiosk set at
          // whatever angle the nearest curve of walk happened to run read as
          // dropped, not laid out — it faces the walk to the nearest quarter
          // turn of the park's own long axis
          const a0 = Math.atan2(p.uy, p.ux), face = Math.atan2(fx, -fy);
          let rot = a0 + Math.round((face - a0) / (Math.PI / 2)) * (Math.PI / 2);
          if (hw) {
            // a court lies along the walk beside it; every point of its fence must be clear
            rot += Math.PI / 2;
            const c = Math.cos(rot), sn = Math.sin(rot);
            let clear = true;
            for (let u = -hw; u <= hw + 0.01 && clear; u += hw / 4) for (let v = -hl; v <= hl + 0.01 && clear; v += hl / 8) {
              const qx = x + u * c - v * sn, qy = y + u * sn + v * c;
              if (!inRingPk(qx, qy, p.inner) || p.ponds.some((pd) => inRingPk(qx, qy, pd)) || p.walks.some(([a, b]) => segDist(qx, qy, a, b) < 2.6)) clear = false;
            }
            if (!clear) continue;
          }
          p.features.push({ kind, x, y, rot });
          this.parkReserves.push({ x, y, r });
          return;
        }
      };
      if (p.area > 11000) place("tennis", 19, 8.9, 17.9);
      // an open bandstand on the principal green and on any big common
      if (p === biggest || p.area > 14000) place("bandstand", 7.5);
      if (p.area > 6000) place("playset", 9);
      if (p.area > 9000) place("kiosk", 3.5);
      // (no parterre: a formal knot garden dropped on an open lawn, away from
      // any walk or building, was the most out-of-place thing in the park)
      // one statue on the lawn by a walk, a memorial to somebody the town once thought mattered
      if (p.area > 9000) place("statue", 2.6);
      // (no unmown drifts: a blob of long grass on the open lawn read as a
      // stain, beige all winter; the groves carry the park's wilder planting)
    }
  }

  /** The furniture and the life of the parks, after the trees. */
  private async dressParks(rnd: () => number, COAT: number[][], BED: number[][]) {
    // the trees already planted, so a headstone or a shrub is not set inside a trunk
    const trees: P2[] = [...(this.instItems.get("trunk") ?? []), ...(this.instItems.get("oaktrunk") ?? []), ...(this.instItems.get("pine") ?? [])].map((t) => [t.x, t.y]);
    const tg = new Map<string, P2[]>();
    for (const t of trees) { const k = `${Math.floor(t[0] / 10)},${Math.floor(t[1] / 10)}`; (tg.get(k) ?? tg.set(k, []).get(k)!).push(t); }
    const nearTree = (x: number, y: number, d: number) => {
      const gx = Math.floor(x / 10), gy = Math.floor(y / 10);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const t of tg.get(`${gx + i},${gy + j}`) ?? []) if (Math.hypot(t[0] - x, t[1] - y) < d) return true;
      return false;
    };
    const GREENS = [[0.26, 0.42, 0.2], [0.3, 0.46, 0.18], [0.22, 0.38, 0.22], [0.34, 0.44, 0.24]];
    const STONES = [[0.72, 0.71, 0.68], [0.82, 0.81, 0.78], [0.55, 0.55, 0.54], [0.62, 0.6, 0.56], [0.4, 0.41, 0.42], [0.88, 0.87, 0.84]];
    const STRIPES = [[0.72, 0.16, 0.14], [0.16, 0.42, 0.24], [0.14, 0.28, 0.55], [0.86, 0.62, 0.14]];
    const RUN = [[0.85, 0.22, 0.2], [0.15, 0.45, 0.75], [0.95, 0.85, 0.2], [0.92, 0.92, 0.9]];
    const DOG = [[0.85, 0.7, 0.45], [0.2, 0.17, 0.15], [0.55, 0.36, 0.2], [0.92, 0.9, 0.86]];
    for (const p of this.parkInfo()) {
      await this.breathe();
      const w = p.flavour === "cemetery" ? 2.4 : p.flavour === "battery" ? 3.6 : 3.2;
      const onWalk = (x: number, y: number, pad: number) => p.walks.some(([a, b]) => segDist(x, y, a, b) < w / 2 + pad);
      const inPond = (x: number, y: number) => p.ponds.some((pd) => inRingPk(x, y, pd)) || (p.wet.length > 0 && this.nearWet(p, x, y, 1.2));
      const free = (x: number, y: number, r: number) => inRingPk(x, y, p.inner) && !onWalk(x, y, r) && !inPond(x, y) && !this.parkReserved(x, y, r);
      // ALONG THE WALKS: benches facing the walk, a lamp every 26 m on the
      // other side, a bin by every third bench, people sitting, people walking
      const ends: P2[] = p.walks.flatMap(([a, b]) => [a, b]);
      const nearEnd = (x: number, y: number, d: number) => ends.some((e) => Math.hypot(e[0] - x, e[1] - y) < d);
      let nb = 0;
      for (const [a, b] of p.walks) {
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 6) continue;
        const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, nx = -uy, ny = ux;
        if (p.flavour !== "market") {
          for (let t = 5 + rnd() * 4, k = 0; t < L - 4; t += p.flavour === "cemetery" ? 22 : 13, k++) {
            const side = k % 2 ? 1 : -1, off = w / 2 + 0.75;
            const x = a[0] + ux * t + nx * off * side, y = a[1] + uy * t + ny * off * side;
            if (nearEnd(x, y, 4.5) || !free(x, y, 0.45) || nearTree(x, y, 1.4)) continue;
            // local -y (the way a bench faces) toward the walk
            const r = Math.atan2(-nx * side, ny * side);
            this.putInst("pbench", x, y, 0.05, 1, r);
            if (rnd() < 0.32) this.putInst("sitter", x + ux * (rnd() - 0.5) * 1.1, y + uy * (rnd() - 0.5) * 1.1, 0.05, PERSON_S, r, "", COAT[(rnd() * COAT.length) | 0]);
            if (++nb % 3 === 0 && free(x + ux * 1.4, y + uy * 1.4, 0.3)) this.putInst("bin", x + ux * 1.4, y + uy * 1.4, 0.05, 0.85, 0);
          }
        }
        for (let t = 8 + rnd() * 6, k = 0; t < L - 3; t += 26, k++) {
          const side = k % 2 ? -1 : 1, off = w / 2 + 0.45;
          const x = a[0] + ux * t + nx * off * side, y = a[1] + uy * t + ny * off * side;
          if (nearEnd(x, y, 2) || inPond(x, y) || !inRingPk(x, y, p.inner)) continue;
          this.putInst("plpost", x, y, 0.05, 1, Math.atan2(uy, ux)); this.putInst("plhead", x, y, 0.05, 1, 0);
        }
        // strollers: a few per walk, slower than the street's commuters
        const n = Math.floor(L / 30) + (rnd() < 0.5 ? 1 : 0);
        for (let j = 0; j < n; j++) {
          const fwd = rnd() < 0.5, lane = (rnd() - 0.5) * w * 0.6;
          // most stroll; one in six is out running, one in five has a dog
          const jog = rnd() < 0.16, draw = rnd(), ph = rnd() * L, spd = jog ? 2.6 + rnd() * 0.6 : 0.8 + rnd() * 0.5;
          const m: Mover = { x: (fwd ? a[0] : b[0]) + nx * lane, y: (fwd ? a[1] : b[1]) + ny * lane, ux: fwd ? ux : -ux, uy: fwd ? uy : -uy, len: L, ph, spd, col: jog ? RUN[(rnd() * RUN.length) | 0] : COAT[(rnd() * COAT.length) | 0], draw, dem: 0.75 };
          this.walkers.push(m);
          if (!jog && rnd() < 0.2 && L > 4) this.dogs.push({ ...m, x: m.x + (fwd ? -ny : ny) * 0.5, y: m.y + (fwd ? nx : -nx) * 0.5, ph: ph + 1.3, col: DOG[(rnd() * DOG.length) | 0] });
        }
      }
      // THE PONDS: a stone coping round the water, reeds in the shallows,
      // lily pads, the odd boulder
      for (const pd of p.ponds) {
        let px = 0, py = 0; for (const v of pd) { px += v[0]; py += v[1]; } px /= pd.length; py /= pd.length;
        for (let i = 0; i < pd.length; i++) {
          const a = pd[i], b = pd[(i + 1) % pd.length];
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (L < 0.3) continue;
          const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
          // outward normal of a counter-clockwise ring
          const ox = uy, oy = -ux;
          for (let t = 0.5; t < L; t += 1.0) this.putInst("coping", a[0] + ux * t + ox * 0.2, a[1] + uy * t + oy * 0.2, 0.06, 1, Math.atan2(uy, ux));
          for (let t = 1.5; t < L; t += 3.5) {
            const r = rnd();
            if (r < 0.32) this.putInst("reeds", a[0] + ux * t - ox * 0.9, a[1] + uy * t - oy * 0.9, 0.03, 0.8 + rnd() * 0.6, rnd() * 6.28);
            else if (r < 0.37) this.putInst("rock", a[0] + ux * t + ox * 0.7, a[1] + uy * t + oy * 0.7, 0.05, 0.6 + rnd() * 0.6, rnd() * 6.28, "", [0.95 + rnd() * 0.1, 0.95, 0.92]);
          }
        }
        // a weeping willow or two leaning over the bank
        for (let j = 0, nw = 1 + Math.floor(rnd() * 3), tries = 0; j < nw && tries < 30; tries++) {
          const i = Math.floor(rnd() * pd.length), a = pd[i], b = pd[(i + 1) % pd.length];
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1) continue;
          const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
          const x = (a[0] + b[0]) / 2 + uy * 3.2, y = (a[1] + b[1]) / 2 - ux * 3.2;
          if (!free(x, y, 1) || nearTree(x, y, 5)) continue;
          const sc = 0.85 + rnd() * 0.35;
          this.putInst("trunk", x, y, 0.05, sc * 1.1, rnd() * 6.28);
          this.putInst("willow", x, y, 0.05, sc, rnd() * 6.28, "", [0.42, 0.58, 0.24]);
          j++;
        }
        // rowing boats for hire on a pond big enough to row on, and a jet in the middle of a big one
        const pa = Math.abs(ringArea(pd));
        if (pa > 1400) for (let j = 0, nb2 = Math.min(3, Math.floor(pa / 1400)); j < nb2; j++) {
          const v = pd[Math.floor(rnd() * pd.length)], f = 0.35 + rnd() * 0.4;
          const x = v[0] + (px - v[0]) * f, y = v[1] + (py - v[1]) * f, r = rnd() * 6.28;
          if (!inRingPk(x, y, pd)) continue;
          this.putInst("rowboat", x, y, 0.04, 1, r, "", [[0.9, 0.9, 0.88], [0.2, 0.36, 0.55], [0.62, 0.18, 0.14]][j % 3]);
          this.putInst("rower", x, y, -0.02, PERSON_S * 0.92, r + Math.PI / 2, "", COAT[(rnd() * COAT.length) | 0]);
        }
        if (pa > 2600 && inRingPk(px, py, pd)) this.putInst("pondjet", px, py, 0.05, 1, 0);
        // and in a hard winter, skaters on the ice
        for (let j = 0, nk = Math.min(10, 2 + Math.floor(pa / 500)); j < nk; j++) {
          const v = pd[Math.floor(rnd() * pd.length)], f = 0.2 + rnd() * 0.7;
          const x = v[0] + (px - v[0]) * f, y = v[1] + (py - v[1]) * f;
          if (inRingPk(x, y, pd)) this.putInst("skater", x, y, 0.06, PERSON_S, rnd() * 6.28, "", COAT[(rnd() * COAT.length) | 0]);
        }
        // ducks dabbling about the water
        for (let j = 0, nd = 3 + Math.floor(rnd() * 5); j < nd; j++) {
          const v = pd[Math.floor(rnd() * pd.length)], f = 0.2 + rnd() * 0.6;
          const x = v[0] + (px - v[0]) * f, y = v[1] + (py - v[1]) * f;
          if (inRingPk(x, y, pd)) this.putInst("duck", x, y, 0.055, 1, rnd() * 6.28, "", rnd() < 0.5 ? [0.55, 0.45, 0.32] : [0.75, 0.74, 0.72]);
        }
        const nl = 2 + Math.floor(rnd() * 3);
        for (let j = 0; j < nl; j++) {
          const v = pd[Math.floor(rnd() * pd.length)], f = 0.12 + rnd() * 0.18;
          const x = v[0] + (px - v[0]) * f, y = v[1] + (py - v[1]) * f;
          if (inRingPk(x, y, pd)) this.putInst("lily", x, y, 0.06, 0.9 + rnd() * 0.4, rnd() * 6.28);
        }
      }
      for (const f of p.features) {
        this.putInst(f.kind, f.x, f.y, 0.05, 1, f.rot);
        const c = Math.cos(f.rot), sn = Math.sin(f.rot);
        if (f.kind === "parterre") {
          // the roses in the four beds, one colour to a bed
          const rose = BED[(rnd() * BED.length) | 0];
          for (const qx of [-1, 1]) for (const qy of [-1, 1]) this.putInst("flowerbed", f.x + (qx * c - qy * sn) * 4.6, f.y + (qx * sn + qy * c) * 4.6, 0.1, 1.2, f.rot, "", rnd() < 0.5 ? rose : BED[(rnd() * BED.length) | 0]);
        }
        const L = (u: number, v: number): P2 => [f.x + u * c - v * sn, f.y + u * sn + v * c];
        if (f.kind === "playset") {
          // children on the swings, the slide, in the sandpit and up the frame
          for (const [u, v, z] of [[2.3, 2.0, 0.2], [4.1, 2.0, 0.2], [-0.5, -2.5, 1.62], [-3.2, 1.6, 0.17], [-4.0, 2.4, 0.17], [-4.8, -2.7, 0.65], [1.6, -2.4, 0.6]] as [number, number, number][]) {
            if (rnd() < 0.3) continue;
            const [x, y] = L(u, v);
            this.putInst("child", x, y, 0.05 + z, PERSON_S * 0.7, rnd() * 6.28, "", RUN[(rnd() * RUN.length) | 0]);
          }
          // and the parents on a pair of benches watching
          for (const u of [-3, 3]) {
            const [x, y] = L(u, 6.6);
            // inside the playground's own reserve, so only the lawn and the walks are checked
            if (!inRingPk(x, y, p.inner) || onWalk(x, y, 0.4) || inPond(x, y)) continue;
            this.putInst("pbench", x, y, 0.05, 1, f.rot);
            if (rnd() < 0.7) this.putInst("sitter", x, y, 0.05, PERSON_S, f.rot, "", COAT[(rnd() * COAT.length) | 0]);
          }
        }
        if (f.kind === "kiosk") { const [x, y] = L(3.6, 0.6); if (free(x, y, 0.5)) this.putInst("bikerack", x, y, 0.05, 1, f.rot + Math.PI / 2); }
        if (f.kind === "bandstand") {
          // lanterns hung under the eaves
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
            this.putInst("plhead", f.x + Math.cos(a) * 5.1, f.y + Math.sin(a) * 5.1, -0.2, 1, 0);
          }
          // a brass band on the deck on a summer afternoon, and people on the grass to hear it
          for (let k = 0; k < 7; k++) {
            const a = (k / 7) * Math.PI * 1.6 + 0.8 + f.rot, R = 2.6 + (k % 2) * 1.0;
            this.putInst("bandsman", f.x + Math.cos(a) * R, f.y + Math.sin(a) * R, 1.07, PERSON_S, a + Math.PI / 2, "", [0.14, 0.18, 0.32]);
          }
        }
      }
      for (const e of p.entrances) {
        // the notice board just inside, beside the walk, facing the gate
        const sx = e.at[0] + e.tx * (w / 2 + 1.6) - e.ty * 2.2, sy = e.at[1] + e.ty * (w / 2 + 1.6) + e.tx * 2.2;
        if (free(sx, sy, 0.4)) this.putInst("parksign", sx, sy, 0.05, 1, Math.atan2(e.ty, e.tx));
      }
      for (const e of p.entrances) for (const sd of [-1, 1]) this.putInst("gatepier", e.at[0] + e.tx * sd * (w / 2 + 0.7), e.at[1] + e.ty * sd * (w / 2 + 0.7), 0.05, 1, Math.atan2(e.ty, e.tx));
      if (p.flavour === "park") {
        // benches round the paved round, facing what the walks converge on
        if (p.plazaR) {
          for (let k = 0; k < 10; k++) {
            const a = (k / 10) * Math.PI * 2 + 0.31, R = p.plazaR - 1.1;
            const x = p.cx + Math.cos(a) * R, y = p.cy + Math.sin(a) * R;
            if (onWalk(x, y, 0.6)) continue;
            // local -y toward the centre
            this.putInst("pbench", x, y, 0.086, 1, Math.atan2(-Math.cos(a), Math.sin(a)));
            if (rnd() < 0.35) this.putInst("sitter", x, y, 0.086, PERSON_S, Math.atan2(-Math.cos(a), Math.sin(a)), "", COAT[(rnd() * COAT.length) | 0]);
          }
        }
        // a drinking fountain at the edge of the paved round
        if (p.plazaR) {
          for (let t = 0; t < 12; t++) {
            const a = rnd() * 6.28, x = p.cx + Math.cos(a) * (p.plazaR - 1), y = p.cy + Math.sin(a) * (p.plazaR - 1);
            if (!onWalk(x, y, 0.2)) { this.putInst("drinking", x, y, 0.086, 1, 0); break; }
          }
        }
        // SHRUBS: low clumps of evergreen and flowering shrub, at the foot of
        // the trees and in drifts behind the boundary hedge
        const ns = Math.min(260, Math.floor(p.area / 220));
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const [x, y] of p.inner) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
        for (let c = 0; c < ns; c++) {
          const x = x0 + rnd() * (x1 - x0), y = y0 + rnd() * (y1 - y0);
          if (!free(x, y, 1.5)) continue;
          const nearT = nearTree(x, y, 7), edge = !inRingPk(x, y, insetRing(p.inner, 9) ?? p.inner);
          if (!nearT && !edge && rnd() < 0.8) continue;
          const g = GREENS[(rnd() * GREENS.length) | 0];
          for (let j = 0; j < 2 + Math.floor(rnd() * 4); j++) {
            const bx = x + (rnd() - 0.5) * 3.2, by = y + (rnd() - 0.5) * 3.2;
            if (!free(bx, by, 1) || nearTree(bx, by, 0.9)) continue;
            this.putInst("bush", bx, by, 0.05, 0.6 + rnd() * 0.6, rnd() * 6.28, "", g, 0.6 + rnd() * 0.5);
          }
        }
        // a few picnics on the open lawn in summer
        const np = Math.min(8, Math.floor(p.area / 2500));
        for (let c = 0, made = 0; c < 60 && made < np; c++) {
          const x = x0 + rnd() * (x1 - x0), y = y0 + rnd() * (y1 - y0);
          if (!free(x, y, 3) || nearTree(x, y, 3)) continue;
          const r = rnd() * 6.28;
          this.putInst("blanket", x, y, 0.055, 1, r, "", BED[(rnd() * BED.length) | 0].map((v) => v * 0.9));
          for (let k = 0; k < 1 + Math.floor(rnd() * 3); k++) {
            const a = r + (k - 1) * 1.6 + Math.PI / 2;
            this.putInst("lawnsitter", x + Math.cos(a) * 1.1, y + Math.sin(a) * 1.1, -0.5, PERSON_S, a + Math.PI / 2, "", COAT[(rnd() * COAT.length) | 0]);
          }
          made++;
        }
      }
      if (p.flavour === "cemetery") {
        // THE BURYING GROUND: rows of headstones squared to its long side,
        // with gaps where a family plot is empty, the odd obelisk, the
        // chapel's ground left clear
        const nx = -p.uy, ny = p.ux, rot = Math.atan2(p.uy, p.ux);
        let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
        for (const [x, y] of p.inner) { const u = x * p.ux + y * p.uy, v = x * nx + y * ny; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
        const deep = insetRing(p.inner, 5) ?? p.inner;
        for (let v = v0 + 2; v < v1; v += 3.1) {
          if (rnd() < 0.08) continue;
          for (let u = u0 + 1; u < u1; u += 1.7 + rnd() * 0.4) {
            const x = u * p.ux + v * nx, y = u * p.uy + v * ny;
            if (!inRingPk(x, y, deep) || onWalk(x, y, 1.0) || Math.hypot(x - p.cx, y - p.cy) < 11 || nearTree(x, y, 1.1) || rnd() < 0.14) continue;
            const kind = rnd();
            if (kind < 0.025) this.putInst("obelisk", x, y, 0.05, 0.8 + rnd() * 0.4, rot, "", STONES[(rnd() * STONES.length) | 0]);
            else if (kind < 0.14) this.putInst("gcross", x, y, 0.05, 0.85 + rnd() * 0.3, rot, "", STONES[(rnd() * STONES.length) | 0]);
            else if (kind < 0.24) this.putInst("ledger", x, y - 0.0, 0.05, 0.9, rot + Math.PI / 2, "", STONES[(rnd() * STONES.length) | 0]);
            else this.putInst("headstone", x + (rnd() - 0.5) * 0.15, y + (rnd() - 0.5) * 0.15, 0.05, 0.85 + rnd() * 0.4, rot + (rnd() - 0.5) * 0.12, "", STONES[(rnd() * STONES.length) | 0], 0.8 + rnd() * 0.6);
          }
        }
      }
      if (p.flavour === "cemetery") {
        // clipped yews standing in pairs along the burying ground's walks
        for (const [a, b] of p.walks) {
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 10) continue;
          const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
          for (let t = 6; t < L - 4; t += 11) for (const sd of [-1, 1]) {
            const x = a[0] + ux * t - uy * sd * (w / 2 + 1.1), y = a[1] + uy * t + ux * sd * (w / 2 + 1.1);
            if (free(x, y, 0.6) && !nearTree(x, y, 2)) this.putInst("pine", x, y, 0.05, 0.42, rnd() * 6.28, "", undefined, 0.8);
          }
        }
      }
      if (p.flavour === "market") {
        // MARKET DAY: stalls in rows clear of the halls, a striped canopy over each, people at them
        const nx = -p.uy, ny = p.ux, rot = Math.atan2(p.uy, p.ux);
        let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
        for (const [x, y] of p.inner) { const u = x * p.ux + y * p.uy, v = x * nx + y * ny; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
        const deep = insetRing(p.inner, 3) ?? p.inner;
        for (let v = v0 + 4; v < v1 - 2; v += 7) for (let u = u0 + 3; u < u1 - 2; u += 4.2) {
          const x = u * p.ux + v * nx, y = u * p.uy + v * ny;
          const dc = Math.hypot(x - p.cx, y - p.cy);
          if (!inRingPk(x, y, deep) || (dc > 9 && dc < 22) || onWalk(x, y, 1.6) || nearTree(x, y, 2.5) || !this.clearOfBuildings(x, y, 2.4)) continue;
          // busiest by the halls, thinning toward the edge
          if (rnd() > 0.85 - Math.min(0.55, Math.max(0, dc - 22) / 60)) continue;
          const face = rot + (Math.round(v / 7) % 2 ? Math.PI : 0);
          this.putInst("stall", x, y, 0.06, 1, face);
          this.putInst("stallstripe", x, y, 0.06, 1, face, "", STRIPES[(rnd() * STRIPES.length) | 0]);
          for (let k = 0; k < Math.floor(rnd() * 3); k++) {
            const fx = Math.sin(face), fy = -Math.cos(face);
            this.putInst("person", x + fx * (1.6 + rnd()) + Math.cos(face) * (rnd() - 0.5) * 2.4, y + fy * (1.6 + rnd()) + Math.sin(face) * (rnd() - 0.5) * 2.4, 0.06, PERSON_S, face + Math.PI / 2 + (rnd() - 0.5), "", COAT[(rnd() * COAT.length) | 0]);
          }
        }
      }
      if (p.flavour === "battery") {
        // THE BATTERY: its guns in a ring round the flagstaff, muzzles out
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2 + 0.2, R = 11;
          const x = p.cx + Math.cos(a) * R, y = p.cy + Math.sin(a) * R;
          if (!free(x, y, 1.2)) continue;
          this.putInst("cannon", x, y, 0.05, 1, a);
        }
      }
    }
  }

  private async buildStreetLife() {
    let s = (this.seed * 7919) % 2147483646 + 1;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const CAR = [[0.9, 0.9, 0.89], [0.62, 0.64, 0.67], [0.16, 0.18, 0.21], [0.16, 0.26, 0.45], [0.58, 0.16, 0.14], [0.36, 0.40, 0.34], [0.78, 0.72, 0.56], [0.75, 0.76, 0.78]];
    // a street tree is a deeper, cleaner green than the grey-olive it was
    const leafCol = () => [0.24 + rnd() * 0.08, 0.42 + rnd() * 0.1, 0.13 + rnd() * 0.05];
    const COAT = CROWD_COAT;
    // THE MOVING TRAFFIC drives the measured street network (traffic.ts):
    // about one car every 30 m of lane, a bus now and then on the long runs.
    // The network is measured first, so the cars parked at the kerb can face
    // the way the street runs and keep out of its running lanes.
    const tr0 = this.netRaw ? new Traffic(this.netRaw, (x, y) => this.groundAt(x, y) === "road" && !this.waterAt(x, y), rnd) : null;
    this.kerbNet = tr0;
    await this.dressFootways(rnd, leafCol, CAR, COAT);
    if (tr0) {
      const tr = tr0;
      tr.populate(40, rnd, (c) => {
        const vk = rnd(), long = tr.segs[c.seg].L > 160;
        const kind = long && vk < 0.04 ? "bus" : vk < 0.45 ? "car" : vk < 0.7 ? "suv" : vk < 0.76 ? "van" : vk < 0.8 ? "pickup" : vk < 0.85 ? "truck" : vk < 0.95 ? "taxi" : "bike";
        const lc = c as LiveCar;
        lc.kind = kind;
        lc.col = kind === "taxi" ? TAXI : kind === "bus" ? BUS : kind === "bike" ? CROWD_COAT[(rnd() * CROWD_COAT.length) | 0] : CAR[(rnd() * CAR.length) | 0];
        c.bus = kind === "bus";
        lc.draw = rnd();
        // 25-40 km/h in town; the bus a little under
        c.vmax = kind === "bike" ? 4.2 + rnd() * 1.5 : (kind === "bus" || kind === "truck" ? 7 : 8) + rnd() * 3;
        c.len = kind === "bus" ? 12 : kind === "truck" ? 7.4 : kind === "van" || kind === "pickup" ? 5.4 : kind === "bike" ? 2 : 4.8;
      });
      this.traffic = tr;
      this.carList = tr.cars as LiveCar[];
      this.dressCarriageway(tr, rnd);
      // PEOPLE CROSSING at the zebras, in step with the junction's lights:
      // a few more where the street is busy
      for (const z of this.zebraLines()) {
        if (z.length < 2) continue;
        const A = this.project(z[0]), B = this.project(z[z.length - 1]);
        const dem = this.demandAt((A[0] + B[0]) / 2, (A[1] + B[1]) / 2);
        tr.addCrossing(A, B, Math.floor(rnd() * (1 + 5 * dem)), rnd);
      }
      for (const c of tr.crossers) { const l = c as unknown as Lively; l.col = COAT[(rnd() * COAT.length) | 0]; l.draw = rnd(); }
    }
    // what the park walks converge on: a fountain — a broad one on a big
    // green's plaza, a smaller one in the squares. (It was an 18 m column,
    // which stood over the pond and the lawns like a smokestack.)
    const decoRings = this.volumes.filter((v) => v.d === 1 && v.dk && v.z0 < 1).map((v) => v.r.map((q) => this.project(q)));
    for (const pk of (this.ctx as { parks?: { ring: P2[]; flavour?: string }[] }).parks ?? []) {
      await this.breathe();
      if (!pk.ring || pk.ring.length < 3) continue;
      if (pk.flavour === "cemetery" || pk.flavour === "market" || pk.flavour === "battery") continue;
      const r = pk.ring.map((q) => this.project(q));
      let a2 = 0, cx = 0, cy = 0;
      for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; const cr = x1 * y2 - x2 * y1; a2 += cr; cx += (x1 + x2) * cr; cy += (y1 + y2) * cr; }
      if (Math.abs(a2) < 1e-6) continue;
      const area = Math.abs(a2) / 2;
      cx /= 3 * a2; cy /= 3 * a2;
      // never through a building the generator stood on the green
      if (decoRings.some((dr) => ringDist(cx, cy, dr) < 6 || inRingPk(cx, cy, dr))) continue;
      if (area > 1800) {
        const fs = area > 9000 ? 1.25 : 1;
        this.putInst("fountain", cx, cy, 0.07, fs, 0); this.putInst("basin", cx, cy, 0.07, fs, 0); this.putInst("spray", cx, cy, 0.07, fs, 0);
      }
    }
    // launches tied up along canal and slip walls, every ~14 m with gaps
    const HULL = [[0.92, 0.92, 0.9], [0.86, 0.85, 0.8], [0.16, 0.22, 0.34], [0.2, 0.32, 0.26], [0.52, 0.2, 0.17], [0.3, 0.3, 0.31]];
    for (const st of (this.ctx as { streams?: { ring: P2[]; water: string }[] }).streams ?? []) {
      if (st.water !== "slip" && st.water !== "canal") continue;
      const r = st.ring.map((q) => this.project(q));
      const ccw = ringArea(r) > 0;
      for (let i = 0; i < r.length; i++) {
        const a = r[i], b = r[(i + 1) % r.length];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 12) continue;
        const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
        // inward normal of the water ring
        const nx = ccw ? -uy : uy, ny = ccw ? ux : -ux;
        for (let t = 6; t < L - 6; t += 14) {
          if (rnd() < 0.45) continue;
          const off = st.water === "slip" ? 2.4 : 1.8;
          const s = st.water === "slip" ? 1.3 + rnd() * 0.5 : 0.9 + rnd() * 0.3;
          this.putInst("hull", a[0] + ux * t + nx * off, a[1] + uy * t + ny * off, st.water === "slip" ? 0.05 : RealCityLayer.WATER_Z + 0.1, s, Math.atan2(uy, ux) + (rnd() < 0.5 ? Math.PI : 0), "", HULL[(rnd() * HULL.length) | 0]);
        }
      }
    }
    // the harbour traffic: launches and a ferry or two running parallel to
    // the shore a couple of hundred metres out
    const landLL2 = (this.ctx as { land?: P2[] }).land;
    if (landLL2 && landLL2.length >= 4) {
      const land = landLL2.map((q) => this.project(q));
      const ccw = ringArea(land) > 0;
      for (let i = 0; i < land.length; i++) {
        const a = land[i], b = land[(i + 1) % land.length];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 220 || rnd() < 0.4) continue;
        const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
        const ox = ccw ? uy : -uy, oy = ccw ? -ux : ux;        // outward, into the water
        const off = 140 + rnd() * 260;
        const fwd = rnd() < 0.5;
        this.boats.push({
          x: (fwd ? a[0] : b[0]) + ox * off, y: (fwd ? a[1] : b[1]) + oy * off,
          ux: fwd ? ux : -ux, uy: fwd ? uy : -uy, len: L, ph: rnd() * L, spd: 4 + rnd() * 4,
          col: HULL[(rnd() * HULL.length) | 0],
        });
      }
    }
    // THE PARKS AND THE OPEN GROUND: big round canopies of every size, and
    // evergreens — a fifth of the trees in the parks, half in the cemeteries
    const parksP = ((this.ctx as { parks?: ({ ring: P2[]; flavour?: string } | P2[])[] }).parks ?? [])
      .map((pk) => Array.isArray(pk) ? { ring: pk.map((q) => this.project(q)), flavour: "park" } : { ring: (pk.ring ?? []).map((q) => this.project(q)), flavour: pk.flavour ?? "park" })
      .filter((pk) => pk.ring.length >= 3);
    const pathsP = ((this.ctx as { paths?: P2[][] }).paths ?? []).map((l) => l.map((q) => this.project(q)));
    const nearPathP = (x: number, y: number, d: number) => pathsP.some((l) => {
      for (let i = 0; i + 1 < l.length; i++) {
        const a = l[i], b = l[i + 1], vx = b[0] - a[0], vy = b[1] - a[1], ll = vx * vx + vy * vy || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / ll));
        if (Math.hypot(a[0] + vx * t - x, a[1] + vy * t - y) < d) return true;
      }
      return false;
    });
    const inRingP = (x: number, y: number, ring: P2[]) => { let ins = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-15) + xi) ins = !ins; } return ins; };
    await this.planParks(rnd);
    for (const p of (this.ctx as { trees?: P2[] }).trees ?? []) {
      await this.breathe();
      const [x, y] = this.project(p);
      if (this.parkReserved(x, y, 1.5)) continue;
      const pk = parksP.find((q) => inRingP(x, y, q.ring));
      // an ordinary park is planted by design below (plantPark)
      if (pk?.flavour === "park") continue;
      const pineP = pk?.flavour === "cemetery" ? 0.5 : pk ? 0.2 : 0.08;
      const sz = 0.8 + rnd() * 1.0;
      // a tree stands on a lawn, a yard or a footway — never in the
      // carriageway, and never with its crown through a wall
      if (this.groundAt(x, y) === "road" || !this.clearOfBuildings(x, y, 2.2 * sz)) continue;
      if (rnd() < pineP) {
        this.putInst("pine", x, y, 0, sz * 0.9, rnd() * 6.28, "", undefined, 1 + rnd() * 0.4);
      } else {
        this.putInst("trunk", x, y, 0, sz, rnd() * 6.28);
        this.putInst("crown", x, y, 0, sz, rnd() * 6.28, "", leafCol());
      }
    }
    // A PARK IS A WOOD WITH LAWNS IN IT. The generator's trees were a sprinkle;
    // every park gets canopy to about a tree per 140 m², in clumps (a seed
    // tree, three or four round it), kept off its walks.
    for (const p of this.parkInfo()) if (p.flavour === "park") { await this.breathe(); this.plantPark(p, rnd); }
    for (const pk of parksP) {
      if (pk.flavour === "park") continue;
      if (pk.flavour === "cemetery" && rnd() < 0.5) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of pk.ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const area = Math.abs(ringArea(pk.ring));
      const clumps = Math.min(220, Math.floor(area / 700));
      for (let c = 0; c < clumps; c++) {
        await this.breathe();
        const cx = x0 + rnd() * (x1 - x0), cy = y0 + rnd() * (y1 - y0);
        if (!inRingP(cx, cy, pk.ring)) continue;
        const n = 3 + Math.floor(rnd() * 3);
        for (let j = 0; j < n; j++) {
          const a = rnd() * 6.28, d = j ? 4 + rnd() * 5 : 0;
          const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
          const sz = 0.8 + rnd() * 1.0;
          if (!inRingP(x, y, pk.ring) || this.groundAt(x, y) === "road" || !this.clearOfBuildings(x, y, 2.2 * sz) || nearPathP(x, y, 2.5) || this.parkReserved(x, y, 2 * sz)) continue;
          if (rnd() < (pk.flavour === "cemetery" ? 0.5 : 0.18)) this.putInst("pine", x, y, 0, sz * 0.9, rnd() * 6.28, "", undefined, 1 + rnd() * 0.4);
          else { this.putInst("trunk", x, y, 0, sz, rnd() * 6.28); this.putInst("crown", x, y, 0, sz, rnd() * 6.28, "", leafCol()); }
        }
      }
    }
    // A PARK HAS BEDS AND BORDERS: a clipped low hedge just inside its edge,
    // open where a walk comes in, and flower beds round its fountain or column
    const paths = ((this.ctx as { paths?: P2[][] }).paths ?? []).map((l) => l.map((q) => this.project(q)));
    const nearPath = (x: number, y: number, d: number) => paths.some((l) => {
      for (let i = 0; i + 1 < l.length; i++) {
        const a = l[i], b = l[i + 1], vx = b[0] - a[0], vy = b[1] - a[1];
        const L2 = vx * vx + vy * vy || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / L2));
        if (Math.hypot(x - a[0] - vx * t, y - a[1] - vy * t) < d) return true;
      }
      return false;
    });
    const BED = [[0.86, 0.22, 0.2], [0.95, 0.78, 0.2], [0.62, 0.36, 0.72], [0.95, 0.92, 0.88], [0.95, 0.5, 0.62]];
    for (const pk of parksP) {
      if (pk.flavour === "market" || pk.flavour === "battery") continue;
      let ring = pk.ring;
      if (ringArea(ring) < 0) ring = ring.slice().reverse();
      if (Math.abs(ringArea(ring)) < 900) continue;
      const inner = insetRing(ring, 3.6);
      if (!inner) continue;
      // A GARDEN SQUARE IS RAILED: spear-topped iron on a stone kerb just
      // inside the footway; a bigger park keeps its clipped hedge
      const square = Math.abs(ringArea(ring)) < 9000 && pk.flavour === "park";
      const edge = square ? insetRing(ring, PARK_WALK + 0.25) ?? inner : inner;
      for (let i = 0; i < edge.length; i++) {
        const a = edge[i], b = edge[(i + 1) % edge.length];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 3) continue;
        const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
        for (let t = 1.3; t < L - 1.2; t += 2.5) {
          const x = a[0] + ux * t, y = a[1] + uy * t;
          if (nearPath(x, y, 3.2) || this.parkInfo().some((q) => q.entrances.some((e) => Math.hypot(e.at[0] - x, e.at[1] - y) < 3.4))) continue;
          if (square) { this.putInst("parkrail", x, y, 0.05, 1, Math.atan2(uy, ux)); continue; }
          this.putInst("parkhedge", x, y, 0.03, 0.75, Math.atan2(uy, ux));
        }
      }
      let a2 = 0, cx = 0, cy = 0;
      for (let i = 0; i < ring.length; i++) { const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length]; const cr = x1 * y2 - x2 * y1; a2 += cr; cx += (x1 + x2) * cr; cy += (y1 + y2) * cr; }
      if (Math.abs(a2) < 1e-6) continue;
      cx /= 3 * a2; cy /= 3 * a2;
      const n = Math.abs(a2) / 2 > 9000 ? 8 : 6;
      const info = this.parkInfo().find((q) => inRingPk(cx, cy, q.ring));
      const R = (info?.plazaR ?? 6) + 3.4;
      for (let j = 0; j < n; j++) {
        const t = (j / n) * Math.PI * 2 + 0.3;
        const x = cx + Math.cos(t) * R, y = cy + Math.sin(t) * R;
        if (nearPath(x, y, 2.4)) continue;
        this.putInst("bedsoil", x, y, 0.05, 1, t);
        this.putInst("flowerbed", x, y, 0.12, 1, t, "", BED[(rnd() * BED.length) | 0]);
      }
    }
    await this.dressParks(rnd, COAT, BED);
    this.flushInst();
    this.instDone.clear();   // the last flush of the build: the lists are in the meshes now
    const fleet = (kind: string, list: Lively[], z: number, car = false) => {
      if (!list.length) return;
      const { g, mat: mat0 } = this.geomFor(kind);
      // the people on the move walk (personMat), and each is dressed by their own number (aLook)
      const mat = kind === "person" ? personMat(true) : mat0;
      if (kind === "person") {
        g.setAttribute("aLook", new THREE.InstancedBufferAttribute(new Float32Array(list.map((m) => 0.001 + 0.998 * lookOf(m))), 1));
        g.setAttribute("aGait", new THREE.InstancedBufferAttribute(new Float32Array(list.length * 2), 2));
      }
      const mesh = new THREE.InstancedMesh(g, mat, list.length);
      list.forEach((m, i) => mesh.setColorAt(i, new THREE.Color(m.col[0], m.col[1], m.col[2])));
      mesh.receiveShadow = true; mesh.frustumCulled = false;
      if (car) g.setAttribute("aBrake", new THREE.InstancedBufferAttribute(new Float32Array(list.length), 1));
      this.scene.add(mesh); this.fleets.push({ mesh, list, z, car });
    };
    for (const kind of ["car", "suv", "van", "pickup", "truck", "taxi", "bus", "bike"]) fleet(kind, this.carList.filter((m) => (m.kind ?? "car") === kind), 0.05, true);
    fleet("person", this.walkers, 0.15);
    fleet("dog", this.dogs, 0.08);
    if (this.traffic) fleet("person", this.traffic.crossers as unknown as Lively[], 0.05, true);
    fleet("ferry", this.boats, 0.05);
    this.applyCrowd();
    this.applyMonth();
  }

  /** Move every car and walker to where it is at time t (seconds): a patrol along its own block face that wraps. */
  private stepTraffic(t: number) {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), craneScale = new THREE.Vector3();
    const big = new THREE.Vector3(PERSON_S, PERSON_S, PERSON_S);
    this.gait.value = t % 3600;
    PERSON_GAIT.value = this.gait.value;
    // the cars drive on simulated time: a frame's step, capped so a tab left
    // in the background does not throw them a minute down the road
    if (this.traffic) {
      const dt = this.lastStep ? Math.min(0.1, Math.max(0, t - this.lastStep)) : 0;
      this.lastStep = t;
      this.traffic.step(dt, (c) => (c as LiveCar).on !== false);
    }
    for (const f of this.fleets) {
      if (f.car) {
        const peds = f.list === (this.traffic?.crossers as unknown);
        const brk = f.mesh.geometry.getAttribute("aBrake") as THREE.InstancedBufferAttribute | undefined;
        const sc = peds ? big : one;
        const gaitA = f.mesh.geometry.getAttribute("aGait") as THREE.InstancedBufferAttribute | undefined;
        f.list.forEach((m, i) => {
          if (i >= f.mesh.count) return;
          const c = m as LiveCar;
          if (gaitA) {
            // the stride from the ground covered on this crossing; standing still on the kerb, none
            const cr = m as unknown as Crosser;
            gaitA.array[i * 2] = ((cr.to === 1 ? cr.s : 1 - cr.s) * cr.len / STRIDE) * Math.PI * 2;
            gaitA.array[i * 2 + 1] = cr.walking ? 1 : 0;
          }
          // a pedestrian waits up on the kerb and crosses down on the road
          p.set(c.x, c.y, peds && !(m as unknown as Crosser).walking ? 0.15 : f.z);
          q.setFromEuler(e.set(0, 0, c.h));
          f.mesh.setMatrixAt(i, m4.compose(p, q, sc));
          if (brk) brk.array[i] = c.brake ?? 0;
        });
        if (brk) brk.needsUpdate = true;
        if (gaitA) gaitA.needsUpdate = true;
        f.mesh.instanceMatrix.needsUpdate = true;
        continue;
      }
      const gait = f.mesh.geometry.getAttribute("aGait") as THREE.InstancedBufferAttribute | undefined;
      // the stride is the ground covered (spd may run backward round the ring: the walker turns, the stride does not)
      (f.list as Mover[]).forEach((m, i) => {
        if (gait) { gait.array[i * 2] = (Math.abs(m.ph + t * m.spd) / STRIDE) * Math.PI * 2; gait.array[i * 2 + 1] = 1; }
        if (i >= f.mesh.count) return;
        if (m.path) {
          // round the block: find the leg by the distance walked
          const { pts, cum } = m.path;
          const per = m.len;
          const d = (((m.ph + t * m.spd) % per) + per) % per;
          let lo = 0, hi = cum.length - 2;
          while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cum[mid] <= d) lo = mid; else hi = mid - 1; }
          const j = (lo + 1) % (cum.length - 1);
          const seg = cum[lo + 1] - cum[lo] || 1, u = (d - cum[lo]) / seg;
          const dx = pts[j * 2] - pts[lo * 2], dy = pts[j * 2 + 1] - pts[lo * 2 + 1];
          // (the step's rise and fall is in the walk cycle itself: personMat)
          p.set(pts[lo * 2] + dx * u, pts[lo * 2 + 1] + dy * u, f.z);
          q.setFromEuler(e.set(0, 0, Math.atan2(dy, dx) + (m.spd < 0 ? Math.PI : 0)));
          f.mesh.setMatrixAt(i, m4.compose(p, q, big));
          return;
        }
        const d = (m.ph + t * m.spd) % m.len;
        p.set(m.x + m.ux * d, m.y + m.uy * d, f.z);
        q.setFromEuler(e.set(0, 0, Math.atan2(m.uy, m.ux)));
        // the park's strollers are drawn at the street's person scale
        f.mesh.setMatrixAt(i, m4.compose(p, q, f.list === this.walkers ? big : one));
      });
      if (gait) gait.needsUpdate = true;
      f.mesh.instanceMatrix.needsUpdate = true;
    }
    // a crane driver works a load: sweep, hesitate, reverse
    if (this.cranes) {
      this.cranes.at.forEach((c, i) => {
        const r = c.r + 1.1 * Math.sin(t * 0.11 + c.r * 3) + 0.45 * Math.sin(t * 0.29 + c.r);
        q.setFromEuler(e.set(0, 0, r));
        this.cranes!.mesh.setMatrixAt(i, m4.compose(p.set(c.x, c.y, c.z), q, craneScale.set(c.sx, 1, 1)));
      });
      this.cranes.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  private cranes: { mesh: THREE.InstancedMesh; at: CraneAt[] } | null = null;
  private walkers: Mover[] = [];
  /** dogs out with the park strollers, a lead's length ahead of them */
  private dogs: Mover[] = [];
  private boats: Mover[] = [];
  private fleets: { mesh: THREE.InstancedMesh; list: Lively[]; z: number; car: boolean }[] = [];
  private netRaw: NetRaw | null = null;
  /** seconds, for the walkers' gait (see buildStreetLife) */
  private gait = { value: 0 };
  private traffic: Traffic | null = null;
  /** the measured street network, for laying the parked cars (buildStreetLife) */
  private kerbNet: Traffic | null = null;
  private carList: LiveCar[] = [];
  private lastStep = 0;
  private paused = false;
  private lastTick = 0;

  // ---- state on the buildings ---------------------------------------------
  private refreshDeed(bbl: string, roofsOnly = false) {
    for (const d of [this.deeds.get(bbl), this.dynDeeds.get(bbl)]) if (d) this.paintDeed(bbl, d, roofsOnly);
  }
  /** Colour attributes a bulk repaint wrote to, and the span it wrote (floats), uploaded once it is done (repaint). */
  private bulk: Map<THREE.BufferAttribute, [number, number]> | null = null;
  /**
   * REPAINT MANY DEEDS AS ONE UPLOAD. Each deed marked its own slice of the
   * colour buffers, and three.js sends every unmerged slice as its own
   * bufferSubData: a lens switch repaints every building, thousands of calls,
   * and the map froze for seconds on each click of the bottom bar (owner, Oct
   * 2026). Past a handful of deeds, each buffer sends the one span written, once.
   */
  private repaint(bbls: Iterable<string>, roofsOnly = false) {
    const list = Array.isArray(bbls) ? bbls : [...bbls];
    if (list.length < 64) { for (const b of list) this.refreshDeed(b, roofsOnly); return; }
    this.bulk = new Map();
    try { for (const b of list) this.refreshDeed(b, roofsOnly); }
    finally {
      for (const [a, [lo, hi]] of this.bulk) { a.clearUpdateRanges(); a.addUpdateRange(lo, hi - lo); a.needsUpdate = true; }
      this.bulk = null;
    }
  }

  /** roofsOnly: a lens change, which colours the roofs and nothing else, leaves the walls' buffers alone. */
  private paintDeed(bbl: string, d: Deed, roofsOnly = false) {
    if (!roofsOnly) this.paintOcc(bbl, d);
    const own = this.owned.has(bbl), sel = this.selected.has(bbl), hov = this.hover === bbl;
    const lv = this.lens?.get(bbl);
    const tint = this.tints.get(bbl);
    for (const r of d.ranges) {
      if (!r.mesh || !r.base || r.buf === "contact") continue;
      if (roofsOnly && !isRoof(r.buf)) continue;
      const col = r.mesh.geometry.getAttribute("color") as THREE.BufferAttribute;
      const arr = col.array as Float32Array;
      const base = r.base;
      const roof = isRoof(r.buf);
      if (this.lens && roof) {
        // the lens lives on the roofs, in the same ramp as the ground. Like the
        // gold roofs, the target is the ramp's own colour, divided by the
        // roof material's: the material is dark tar (0.21) and multiplies
        // whatever is written here, so a flat x1.6 left every lens colour at a
        // third of itself, a muddy maroon-to-navy that read as dirty roofs
        // (owner, 2026-12-12: "doesnt show up well ... in general").
        // LENS_GAIN: the sun and fill push a lit flat roof past its albedo,
        // so the ramp is laid a touch under itself to come out as itself (by eye).
        const LENS_GAIN = 0.82;
        const c = lv === undefined ? new THREE.Color(0.8, 0.79, 0.76) : this.rampAt(lv);
        const rc = this.roofMatOf(r.buf).color;
        const v0 = LENS_GAIN * c.r / Math.max(rc.r, 0.05), v1 = LENS_GAIN * c.g / Math.max(rc.g, 0.05), v2 = LENS_GAIN * c.b / Math.max(rc.b, 0.05);
        for (let i = 0; i < r.count; i++) { arr[(r.start + i) * 3] = v0; arr[(r.start + i) * 3 + 1] = v1; arr[(r.start + i) * 3 + 2] = v2; }
      } else {
        let k = tint ? [tint[0], tint[1], tint[2]] : [1, 1, 1];
        if (!roof) {
          const cn = this.cond.get(bbl);
          if (cn !== undefined) {
            const worn = 1 - smooth(0.28, 0.62, cn), fresh = smooth(0.74, 0.94, cn);
            const dk = (1 - worn * 0.34) * (1 + fresh * 0.08);
            // and greyer: pull the three channels toward their mean
            const mean = (k[0] + k[1] + k[2]) / 3;
            const g2 = worn * 0.45;
            k = [(k[0] + (mean - k[0]) * g2) * dk * (1 - worn * 0.06), (k[1] + (mean - k[1]) * g2) * dk, (k[2] + (mean - k[2]) * g2) * dk * (1 + worn * 0.04)];
          }
          // the selected building glows warm all over; yours are warmed a touch
          if (own) k = [k[0] * 1.08, k[1], k[2] * 0.86];
          if (sel) k = [k[0] * 1.3, k[1] * 1.18, k[2] * 0.82];
          else if (hov) k = [k[0] * 1.12, k[1] * 1.12, k[2] * 1.12];
          if (r.buf.startsWith("w:shop")) {
            // kraft paper behind unlit glass: duller and browner the emptier
            const rt = this.ret.get(bbl);
            if (rt !== undefined) {
              const dead = 1 - Math.max(0, Math.min(1, rt));
              k = [k[0] * (1 - dead * 0.18), k[1] * (1 - dead * 0.24), k[2] * (1 - dead * 0.36)];
            }
          }
          for (let i = 0; i < r.count * 3; i++) arr[r.start * 3 + i] = base[i] * k[i % 3];
        } else if (own || sel) {
          // YOURS WEAR A GOLD ROOF, whatever the roof or the weather: the
          // target is an absolute gilt, divided by the roof material's own
          // colour because the material multiplies whatever is written here
          const rc = this.roofMat.color;
          const g = sel ? [1.0, 0.80, 0.30] : [0.86, 0.64, 0.20];
          const v = [g[0] / Math.max(rc.r, 0.05), g[1] / Math.max(rc.g, 0.05), g[2] / Math.max(rc.b, 0.05)];
          for (let i = 0; i < r.count * 3; i++) arr[r.start * 3 + i] = v[i % 3];
        } else {
          const h = hov ? 1.15 : 1;
          for (let i = 0; i < r.count * 3; i++) arr[r.start * 3 + i] = base[i] * k[i % 3] * h;
        }
      }
      if (this.bulk) {
        const sp = this.bulk.get(col), lo = r.start * 3, hi = (r.start + r.count) * 3;
        if (sp) { sp[0] = Math.min(sp[0], lo); sp[1] = Math.max(sp[1], hi); } else this.bulk.set(col, [lo, hi]);
      }
      else { col.addUpdateRange(r.start * 3, r.count * 3); col.needsUpdate = true; }
    }
  }

  private rampAt(t: number): THREE.Color {
    const n = this.lensRamp.length;
    if (!n) return new THREE.Color(0.8, 0.8, 0.8);
    const x = Math.max(0, Math.min(1, t)) * (n - 1);
    const i = Math.min(n - 2, Math.floor(x));
    return this.lensRamp[i].clone().lerp(this.lensRamp[i + 1] ?? this.lensRamp[i], x - i);
  }

  setOwned(owned: Set<string>, _status?: Map<string, { listed?: boolean; distress?: 0 | 1 | 2 }>) {
    if (this.defer("setOwned", () => this.setOwned(owned, _status))) return;
    const touched = new Set<string>([...this.owned, ...owned]);
    this.owned = new Set(owned);
    this.repaint(touched);
    this.map?.triggerRepaint();
  }
  setHighlight(selected: string[], hover: string | null) {
    if (this.defer("setHighlight", () => this.setHighlight(selected, hover))) return;
    const touched = new Set<string>([...this.selected, ...selected]);
    if (this.hover) touched.add(this.hover);
    if (hover) touched.add(hover);
    this.selected = new Set(selected);
    this.hover = hover;
    this.repaint(touched);
    this.map?.triggerRepaint();
  }
  setLens(values: Map<string, number> | null, ramp: string[] = []) {
    if (this.defer("setLens", () => this.setLens(values, ramp))) return;
    const had = this.lens;
    this.lens = values ? new Map(values) : null;
    SNOW_U.bwRoofBare.value = values ? 1 : 0;
    this.lensRamp = ramp.map((h) => new THREE.Color(h));
    const touched = new Set<string>([...(had?.keys() ?? []), ...(values?.keys() ?? [])]);
    if (!!had !== !!values) for (const b of this.deeds.keys()) touched.add(b);
    this.repaint(touched, true);
    this.map?.triggerRepaint();
  }
  setTints(tints: Map<string, [number, number, number]>) {
    if (this.defer("setTints", () => this.setTints(tints))) return;
    const touched = new Set<string>([...this.tints.keys(), ...tints.keys()]);
    this.tints = new Map(tints);
    this.repaint(touched);
    this.map?.triggerRepaint();
  }

  // ---- the game building and demolishing ------------------------------------
  private lotRing(bbl: string): P2[] | null {
    const ll = this.lotRingLL[bbl];
    if (ll && ll.length >= 3) return ll.map((p) => this.project(p));
    return this.deeds.get(bbl)?.ring ?? null;
  }

  // ---- assembled sites --------------------------------------------------------
  // AN ASSEMBLAGE IS ONE LOT ON SEVERAL DEEDS (engine/actions.assembleLots).
  // The building on it stands on the whole site: one footprint dissolved from
  // every deed's outline (siteRing.ts), not a copy of the tower on each lot.
  private siteKids = new Map<string, string[]>();
  private siteParent = new Map<string, string>();
  private siteRingCache = new Map<string, P2[] | null>();
  private sitesSig = "";

  /** The game's child -> parent map. Rebuilds the new stock when the sites changed. */
  setSites(merged: Record<string, string>) {
    if (this.defer("setSites", () => this.setSites(merged))) return;
    const sig = Object.entries(merged).sort(([a], [b]) => (a < b ? -1 : 1)).map(([c, p]) => c + ">" + p).join("|");
    if (sig === this.sitesSig) return;
    this.sitesSig = sig;
    this.siteKids = new Map();
    this.siteParent = new Map(Object.entries(merged));
    for (const [child, parent] of Object.entries(merged)) {
      const arr = this.siteKids.get(parent);
      if (arr) arr.push(child); else this.siteKids.set(parent, [child]);
    }
    for (const arr of this.siteKids.values()) arr.sort();
    this.siteRingCache.clear();
    this.pickGrid = null;
    this.setPlayerBuildings(this.lastItems, true);
  }

  /** Every deed a building on `bbl` stands on: the lot itself, plus its children if it is a site. */
  private siteOf(bbl: string): string[] {
    return [bbl, ...(this.siteKids.get(bbl) ?? [])];
  }

  /** The footprint a building on `bbl` gets: the lot, or the whole site's dissolved outline. */
  private siteRing(bbl: string, fallback: Map<string, Deed>): P2[] | null {
    const kids = this.siteKids.get(bbl);
    if (!kids?.length) return this.lotRing(bbl) ?? fallback.get(bbl)?.ring ?? null;
    if (this.siteRingCache.has(bbl)) return this.siteRingCache.get(bbl)!;
    const rings = this.siteOf(bbl)
      .map((b) => this.lotRing(b) ?? fallback.get(b)?.ring ?? null)
      .filter((r): r is P2[] => !!r && r.length >= 3);
    const ring = siteOutline(rings) ?? rings[0] ?? null;
    this.siteRingCache.set(bbl, ring);
    return ring;
  }

  /**
   * WHAT A FLATTENED BUILDING LOOKED LIKE, so it can stand again. Flattening
   * collapses the street's own geometry in place, and it used to be one-way:
   * load a save from before a demolition (or before a delivery, or rewind) and
   * the game had the building back while the map still showed dirt. Nothing
   * else ever un-flattens, so the original vertices and instance matrices are
   * kept here and put back by `unflatten` when no new stock covers the lot.
   */
  private flatSaved = new Map<string, { ranges: { pa: THREE.BufferAttribute; start: number; data: Float32Array }[]; inst: { mesh: THREE.InstancedMesh; i: number; m: THREE.Matrix4 }[] }>();

  private flatten(bbl: string) {
    if (this.flattened.has(bbl)) return;
    this.flattened.add(bbl);
    const d = this.deeds.get(bbl);
    if (!d) return;
    const saved: { ranges: { pa: THREE.BufferAttribute; start: number; data: Float32Array }[]; inst: { mesh: THREE.InstancedMesh; i: number; m: THREE.Matrix4 }[] } = { ranges: [], inst: [] };
    this.flatSaved.set(bbl, saved);
    for (const r of d.ranges) {
      const pa = r.mesh?.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
      if (!pa) continue;
      const arr = pa.array as Float32Array;
      saved.ranges.push({ pa, start: r.start, data: arr.slice(r.start * 3, (r.start + r.count) * 3) });
      // a demolished building's ground shade goes with it: collapse the band to a point
      if (r.buf === "contact" || r.buf.startsWith("lot:")) { for (let i = r.start; i < r.start + r.count; i++) { arr[i * 3] = arr[r.start * 3]; arr[i * 3 + 1] = arr[r.start * 3 + 1]; } }
      for (let i = r.start; i < r.start + r.count; i++) arr[i * 3 + 2] = Math.min(arr[i * 3 + 2], 0.01);
      pa.addUpdateRange(r.start * 3, r.count * 3); pa.needsUpdate = true;
    }
    const m4 = new THREE.Matrix4();
    for (const it of d.inst) {
      const mesh = this.inst.get(it.mesh);
      if (!mesh) continue;
      mesh.getMatrixAt(it.i, m4); saved.inst.push({ mesh, i: it.i, m: m4.clone() });
      m4.scale(new THREE.Vector3(0, 0, 0)); mesh.setMatrixAt(it.i, m4);
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.renderer && (this.renderer.shadowMap.needsUpdate = true);
    this.skyDue = true;
  }

  /** Put a flattened street building back exactly as it was. */
  private unflatten(bbl: string) {
    if (!this.flattened.delete(bbl)) return;
    const saved = this.flatSaved.get(bbl);
    this.flatSaved.delete(bbl);
    if (saved) {
      for (const r of saved.ranges) {
        (r.pa.array as Float32Array).set(r.data, r.start * 3);
        r.pa.addUpdateRange(r.start * 3, r.data.length); r.pa.needsUpdate = true;
      }
      for (const it of saved.inst) { it.mesh.setMatrixAt(it.i, it.m); it.mesh.instanceMatrix.needsUpdate = true; }
    }
    this.applyBays(bbl);
    this.refreshDeed(bbl);
    this.renderer && (this.renderer.shadowMap.needsUpdate = true);
    this.skyDue = true;
  }

  /** Building into a sandbox (schemeModel): no audit logs, no props pushed off the footprint, no variety counts. */
  private sandbox = false;
  private geomCache = new Map<string, { g: THREE.BufferGeometry; mat: THREE.Material; colored?: boolean }>();
  /**
   * ONE GEOMETRY AND MATERIAL PER PROP KIND, for everything rebuilt while the
   * game runs. geomFor builds a fresh pair on every call; the new stock's
   * layers (buildDyn) are rebuilt most months, and each rebuild used to call it
   * for every kind and never free the old pair — measured, about fifteen
   * geometries a month left on the GPU (340 at the start, 884 three years in,
   * with the drawn scene the same size), so the graphics memory grew with the
   * age of the campaign. Shared and kept: nothing disposes an entry.
   */
  private sharedGeom(kind: string) {
    let gm = this.geomCache.get(kind);
    if (!gm) { gm = this.geomFor(kind); this.geomCache.set(kind, gm); }
    return gm;
  }

  /**
   * THE SCHEME AS A MODEL. The building the Build desk is designing, built by
   * the very code that will draw it on the map when it delivers (buildItem —
   * same elevation, paint, style, crown, roof plant and street dress), into
   * its own group centred on the lot, with the lot outline and its standing
   * neighbours for scale, and the city's sun and sky of the month. The desk's
   * viewer renders it; nothing on the map changes.
   */
  schemeModel(it: PlayerItem): SchemeModel | null {
    if (this.queue) return null;   // still building
    const lot = this.siteRing(it.bbl, this.deeds);
    if (!lot || !(it.heightM > 0)) return null;
    let cx = 0, cy = 0;
    for (const [x, y] of lot) { cx += x / lot.length; cy += y / lot.length; }
    if (this.siteKids.has(it.bbl)) [cx, cy] = ringCentroid(lot);
    const saveBufs = this.bufs, saveDeeds = this.deeds, saveInst = this.instItems, saveDyn = new Map(this.dynHeight);
    this.bufs = new Map(); this.deeds = new Map(); this.instItems = new Map(); this.sandbox = true;
    const group = new THREE.Group();
    let height = it.heightM;
    try {
      this.buildItem({ ...it, construction: false, fresh: false }, saveDeeds, []);
      height = Math.max(height, this.deeds.get(it.bbl)?.height ?? 0);
      for (const [name, b] of this.bufs) {
        if (!b.count) continue;
        const mat = name.startsWith("w:") ? this.families[name.slice(2)].mat
          : isRoof(name) ? this.roofMatOf(name) : name === "dark" ? this.darkMat : name === "pier" ? this.pierMat() : name === "contact" ? this.contactMat : this.lotMat(name) ?? this.trimMat;
        const mesh = new THREE.Mesh(b.geometry(), mat);
        mesh.castShadow = mesh.receiveShadow = name !== "contact";
        if (name === "contact") mesh.renderOrder = 2;
        mesh.userData.buf = name;
        group.add(mesh);
      }
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pv = new THREE.Vector3();
      for (const [kind, list] of this.instItems) {
        if (!list.length) continue;
        const gm = this.sharedGeom(kind);
        const im = new THREE.InstancedMesh(gm.g, gm.mat, list.length);
        list.forEach((p, i) => {
          q.setFromEuler(e.set(0, 0, p.r)); im.setMatrixAt(i, m4.compose(pv.set(p.x, p.y, p.z), q, sc.set(p.s, p.s, p.s * (p.sz ?? 1))));
          if (gm!.colored) im.setColorAt(i, new THREE.Color(...(p.col ?? [1, 1, 1]) as [number, number, number]));
        });
        im.castShadow = im.receiveShadow = true;
        group.add(im);
      }
    } finally {
      this.bufs = saveBufs; this.deeds = saveDeeds; this.instItems = saveInst; this.dynHeight = saveDyn; this.sandbox = false;
    }
    group.position.set(-cx, -cy, 0);
    // the street around it, for scale: standing neighbours as plain masses
    const reach = Math.max(90, height * 0.9);
    const neighbours: { ring: P2[]; h: number }[] = [];
    for (const [b, d] of this.deeds) {
      if (this.siteOf(it.bbl).includes(b) || !d.ring || this.flattened.has(b)) continue;
      let nx = 0, ny = 0; for (const [x, y] of d.ring) { nx += x / d.ring.length; ny += y / d.ring.length; }
      if (Math.hypot(nx - cx, ny - cy) > reach) continue;
      neighbours.push({ ring: d.ring.map(([x, y]) => [x - cx, y - cy] as P2), h: this.dynHeight.get(b) ?? d.height });
    }
    return {
      group, height, lot: lot.map(([x, y]) => [x - cx, y - cy] as P2), neighbours,
      sun: { dir: this.sunDir.clone(), color: this.sun.color.clone(), intensity: this.sun.intensity },
      sky: { sky: this.hemi.color.clone(), ground: this.hemi.groundColor.clone(), intensity: this.hemi.intensity },
    };
  }

  /**
   * A STANDING BUILDING AS A MODEL (the property file's viewer). Not a
   * likeness of it: the building's own vertices, lifted out of the city's
   * merged buffers by the ranges its deed keeps (every wall, roof, cornice
   * and crown the map draws for it), with its own plant, awnings and signs,
   * centred on its lot. So it has the shape the map shows, whatever that
   * shape is. The game's own stock is built again by the code that drew it
   * (schemeModel). Wear and dark shopfronts read as on the map; the
   * highlight of a selected or owned building does not. Nothing on the map
   * changes. `wallTop` is where the walls stop (crowns and plant rise above).
   */
  /** Is the city still being stood up? (A model asked for now would come back empty; ask again.) */
  get raising(): boolean { return !!this.queue; }

  standingModel(bbl: string): (SchemeModel & { wallTop: number }) | null {
    if (this.queue) return null;   // still building
    const mine = this.lastItems.find((i) => i.bbl === bbl && !i.construction);
    if (mine) {
      const m = this.schemeModel(mine);
      return m ? { ...m, wallTop: Math.max(3, mine.heightM) } : null;
    }
    const lot = this.siteRing(bbl, this.deeds);
    if (!lot) return null;
    let cx = 0, cy = 0;
    for (const [x, y] of lot) { cx += x / lot.length; cy += y / lot.length; }
    if (this.siteKids.has(bbl)) [cx, cy] = ringCentroid(lot);
    const site = this.siteOf(bbl);
    const by = new Map<THREE.Mesh, Range[]>();
    let height = 0;
    for (const b of site) {
      const d = this.deeds.get(b);
      if (!d || this.flattened.has(b)) continue;
      height = Math.max(height, d.height);
      for (const r of d.ranges) {
        if (!r.mesh || !r.count || r.mesh.geometry.index) continue;
        const list = by.get(r.mesh);
        if (list) list.push(r); else by.set(r.mesh, [r]);
      }
    }
    if (!by.size) return null;
    const group = new THREE.Group();
    let wallTop = 0;
    for (const [mesh, ranges] of by) {
      const src = mesh.geometry;
      const n = ranges.reduce((a, r) => a + r.count, 0);
      const g = new THREE.BufferGeometry();
      for (const name of Object.keys(src.attributes)) {
        const a = src.getAttribute(name) as THREE.BufferAttribute;
        const size = a.itemSize;
        const arr = a.array as Float32Array;
        const out = new (arr.constructor as Float32ArrayConstructor)(n * size);
        let o = 0;
        for (const r of ranges) {
          if (name === "color" && r.base && size === 3) {
            const k = this.wearOf(r.buf.startsWith("lot:") ? "" : this.bblOfRange(site, r), r.buf);
            for (let i = 0; i < r.count * 3; i++) out[o + i] = r.base[i] * k[i % 3];
          } else out.set(arr.subarray(r.start * size, (r.start + r.count) * size), o);
          o += r.count * size;
        }
        g.setAttribute(name, new THREE.BufferAttribute(out, size, a.normalized));
      }
      g.computeBoundingBox(); g.computeBoundingSphere();
      const buf = ranges[0].buf;
      const m = new THREE.Mesh(g, mesh.material);
      m.castShadow = m.receiveShadow = buf !== "contact";
      if (buf === "contact") m.renderOrder = 2;
      m.userData.buf = buf;
      if (buf.startsWith("w:")) wallTop = Math.max(wallTop, g.boundingBox!.max.z);
      group.add(m);
    }
    // its own props, where they stand now (a shut shop's awning is already folded away)
    const props = new Map<THREE.InstancedMesh, { m: THREE.Matrix4; c: THREE.Color | null }[]>();
    for (const b of site) {
      if (this.flattened.has(b)) continue;
      for (const it of this.deeds.get(b)?.inst ?? []) {
        const im = this.inst.get(it.mesh);
        if (!im || it.i >= im.count) continue;
        const m4 = new THREE.Matrix4();
        im.getMatrixAt(it.i, m4);
        if (Math.abs(m4.determinant()) < 1e-9) continue;
        let c: THREE.Color | null = null;
        if (im.instanceColor) { c = new THREE.Color(); im.getColorAt(it.i, c); }
        const list = props.get(im);
        if (list) list.push({ m: m4, c }); else props.set(im, [{ m: m4, c }]);
      }
    }
    for (const [im, list] of props) {
      const copy = new THREE.InstancedMesh(im.geometry, im.material, list.length);
      list.forEach((p, i) => { copy.setMatrixAt(i, p.m); if (p.c) copy.setColorAt(i, p.c); });
      copy.castShadow = copy.receiveShadow = true;
      group.add(copy);
    }
    group.position.set(-cx, -cy, 0);
    const reach = Math.max(90, height * 0.9);
    const neighbours: { ring: P2[]; h: number }[] = [];
    for (const [b, d] of this.deeds) {
      if (site.includes(b) || !d.ring) continue;
      const h = this.dynHeight.get(b) ?? (this.flattened.has(b) ? 0 : d.height);
      if (!(h > 0)) continue;
      let nx = 0, ny = 0; for (const [x, y] of d.ring) { nx += x / d.ring.length; ny += y / d.ring.length; }
      if (Math.hypot(nx - cx, ny - cy) > reach) continue;
      neighbours.push({ ring: d.ring.map(([x, y]) => [x - cx, y - cy] as P2), h });
    }
    return {
      group, height: Math.max(height, wallTop), wallTop: wallTop > 0 ? wallTop : height,
      lot: lot.map(([x, y]) => [x - cx, y - cy] as P2), neighbours,
      sun: { dir: this.sunDir.clone(), color: this.sun.color.clone(), intensity: this.sun.intensity },
      sky: { sky: this.hemi.color.clone(), ground: this.hemi.groundColor.clone(), intensity: this.hemi.intensity },
    };
  }

  /** Which of a site's deeds a range was noted on. */
  private bblOfRange(site: string[], r: Range): string {
    for (const b of site) if (this.deeds.get(b)?.ranges.includes(r)) return b;
    return site[0];
  }

  /**
   * What a building's state does to its colours, without the highlight: the
   * map's own reading (paintDeed) of its tint, its wear and its dark
   * shopfronts. Kept beside paintDeed's so the two stay one reading.
   */
  private wearOf(bbl: string, buf: string): number[] {
    const tint = this.tints.get(bbl);
    let k = tint ? [tint[0], tint[1], tint[2]] : [1, 1, 1];
    if (isRoof(buf) || buf === "contact") return k;
    const cn = this.cond.get(bbl);
    if (cn !== undefined) {
      const worn = 1 - smooth(0.28, 0.62, cn), fresh = smooth(0.74, 0.94, cn);
      const dk = (1 - worn * 0.34) * (1 + fresh * 0.08);
      const mean = (k[0] + k[1] + k[2]) / 3;
      const g2 = worn * 0.45;
      k = [(k[0] + (mean - k[0]) * g2) * dk * (1 - worn * 0.06), (k[1] + (mean - k[1]) * g2) * dk, (k[2] + (mean - k[2]) * g2) * dk * (1 + worn * 0.04)];
    }
    if (buf.startsWith("w:shop")) {
      const rt = this.ret.get(bbl);
      if (rt !== undefined) {
        const dead = 1 - Math.max(0, Math.min(1, rt));
        k = [k[0] * (1 - dead * 0.18), k[1] * (1 - dead * 0.24), k[2] * (1 - dead * 0.36)];
      }
    }
    return k;
  }

  /**
   * THE SCHEME ON THE DESK, STANDING ON ITS LOT. While the player designs a
   * building it is drawn finished, in its chosen look, where it will stand —
   * among its real neighbours, at its real height — and redrawn on every
   * change. Cleared when the desk closes or the ground breaks.
   */
  /**
   * A FACADE, AS A PICTURE, for the Build desk's cards and colourways: the
   * elevation's own painted tile (two bays by two floors, stored upside down
   * for the GPU) turned the right way up and laid four bays wide at the
   * family's real bay and floor proportions. Made once per elevation; looks
   * only. Empty when the elevation has no painted tile.
   */
  private thumbs = new Map<string, string>();
  facadeThumb(key: string): string | null {
    const hit = this.thumbs.get(key);
    if (hit !== undefined) return hit || null;
    let url = "";
    try {
      const f = this.families[key];
      const img = f?.mat.map?.image as HTMLCanvasElement | undefined;
      if (f && img && img.width > 0) {
        const W = 128, bay = W / 4, floor = bay * (f.floorH / Math.max(0.5, f.bayW));
        const c = document.createElement("canvas");
        c.width = W; c.height = Math.round(Math.min(150, Math.max(56, floor * 3)));
        const g = c.getContext("2d");
        if (g) {
          g.translate(0, c.height); g.scale(1, -1);
          for (let y = 0; y < c.height; y += floor * 2) for (let x = 0; x < W; x += bay * 2) g.drawImage(img, x, y, bay * 2, floor * 2);
          url = c.toDataURL("image/png");
        }
      }
    } catch { url = ""; }
    this.thumbs.set(key, url);
    return url || null;
  }

  /** The forms this lot takes at this height, measured against the plain block (the Build desk's Form row in the browser). */
  formsOn(bbl: string, floors: number, cov: number, cls: string, year: number): { key: string; name: string; blurb: string; retained: number; skin: number; plan: number[][][]; foot: number[][] }[] {
    const lot = this.siteRing(bbl, this.deeds);
    if (!lot) return [];
    let cx = 0, cy = 0;
    for (const [x, y] of lot) { cx += x; cy += y; }
    cx /= lot.length; cy /= lot.length;
    if (this.siteKids.has(bbl)) [cx, cy] = ringCentroid(lot);
    const footprint = schemeFootprint(lot, cov, [cx, cy]) as P2[];
    const hM = Math.max(3, floors * 3.55);
    // THE PLAN FROM ABOVE, for the studio's form cards (DESIGN_PANEL_PLAN D5):
    // every tier standing at six tenths of the height, so a court, an L or two
    // towers read as what they are; a side view draws them as the block
    const r2 = (r: P2[]) => r.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
    type T = { ring: P2[]; base: number; top: number };
    return formsFor({ bbl, footprint, lotRing: lot, hM, year, klass: cls, floors })
      .map((f: { key: string; name: string; blurb: string; retained: number; skin: number; tiers: T[] }) => {
        const z = hM * 0.6;
        let at = f.tiers.filter((t) => t.base <= z && t.top > z);
        if (!at.length) at = f.tiers.slice(-1);
        return { key: f.key, name: f.name, blurb: f.blurb, retained: f.retained, skin: f.skin, plan: at.map((t) => r2(t.ring)), foot: r2(footprint) };
      });
  }

  /**
   * THE BUILDING AS THE BUILD DESK DRAWS IT (StackEditor.tsx), with the
   * player's own steps on whatever it is: the plain block, a form, or a
   * landmark. Floor by floor its width, depth and plate; the first step that
   * leaves no floor (bad, -1 for none); and where it stands, the floor area
   * kept and the facade per sf for the pro forma — measured on the same
   * footprint and tiers the map draws (buildItem). A form's and the block's
   * are against the plain block; a landmark's against the same landmark
   * without steps, since a landmark is priced as the block (BuildingDesign).
   */
  stackOn(bbl: string, floors: number, cov: number, stack: StackTier[], o: { form?: string; signature?: string; year?: number; cls?: string } = {}) {
    const lot = this.siteRing(bbl, this.deeds);
    if (!lot) return null;
    let cx = 0, cy = 0;
    for (const [x, y] of lot) { cx += x; cy += y; }
    cx /= lot.length; cy /= lot.length;
    if (this.siteKids.has(bbl)) [cx, cy] = ringCentroid(lot);
    const footprint = schemeFootprint(lot, cov, [cx, cy]) as P2[];
    const hM = Math.max(3, floors * 3.55);
    const per = (r: P2[]) => r.reduce((t, p, i) => t + Math.hypot(r[(i + 1) % r.length][0] - p[0], r[(i + 1) % r.length][1] - p[1]), 0);
    const head = (fp: P2[], spans: ReturnType<typeof floorSpans>) => {
      const base = floorSpans(fp, [{ ring: fp, base: 0, top: hM }], hM, 1)[0];
      return { wFt: base.wFt, dFt: base.dFt, sf: base.sf, hFt: hM / 0.3048, floors: spans };
    };
    const sig = o.signature ? SIGNATURE_BY_KEY.get(o.signature as SignatureKey) : undefined;
    if (sig) {
      // the landmark drawn dry twice, with the steps and without, and read floor by floor
      const fam = sig.fams[0];
      const take = (st?: StackTier[]) => {
        let got: SigCapture | null = null;
        const ok = this.signatureTower(footprint, hM, fam, [1, 1, 1], "", keyOf(bbl), false, "", sig.key, undefined, false, st, (c) => { got = c; });
        return ok ? got as SigCapture | null : null;
      };
      const plain = take(), steps = stack.length > 1 ? take(stack) : plain;
      const c = steps ?? plain;
      if (!c) return null;
      const spans = floorSpans(c.local, c.ringsAt, hM, floors);
      let metrics: { retained: number; skin: number } | null = null;
      if (steps && plain) {
        let a0 = 0, p0 = 0, a1 = 0, p1 = 0;
        for (let f = 0; f < floors; f++) {
          const z = ((f + 0.5) * hM) / floors;
          for (const r of plain.ringsAt(z)) { a0 += Math.abs(ringArea(r)); p0 += per(r); }
          for (const r of steps.ringsAt(z)) { a1 += Math.abs(ringArea(r)); p1 += per(r); }
        }
        metrics = a0 > 0 && a1 > 0 ? { retained: a1 / a0, skin: (p1 / a1) / (p0 / a0) } : null;
      }
      return { ...head(c.local, spans), bad: steps ? -1 : 0, metrics };
    }
    let base: { ring: P2[]; base: number; top: number }[] = [{ ring: footprint, base: 0, top: hM }];
    if (o.form && o.form !== CUSTOM_FORM) {
      const t = formTiers({ bbl, footprint, lotRing: lot, hM, year: o.year ?? 2000, klass: o.cls ?? "office", form: o.form }) as typeof base | null;
      if (!t) return null;
      base = t;
    }
    const r = stack.length > 1 ? applyStack(base, hM, stack) : { tiers: base, bad: -1 };
    const spans = floorSpans(footprint, r.tiers ?? base, hM, floors);
    const metrics = r.tiers ? formMetrics(footprint, r.tiers, hM) : null;
    return { ...head(footprint, spans), bad: r.bad, metrics };
  }

  setPreview(item: PlayerItem | null) {
    if (this.defer("setPreview", () => this.setPreview(item))) return;
    const sig = item ? JSON.stringify(item) : "";
    if (sig === this.previewSig) return;
    this.previewSig = sig;
    this.preview = item;
    this.setPlayerBuildings(this.lastItems, true);
  }
  private preview: PlayerItem | null = null;
  private previewSig = "";
  /** Told which landmark forms the previewed lot can hold, each time the preview is drawn. */
  onPreviewFits: ((keys: string[]) => void) | null = null;
  private lastItems: PlayerItem[] = [];

  /** One player or rival building into the current buffers: a job site by stage, or the finished building in its design. */
  private buildItem(it: PlayerItem, saveDeeds: Map<string, Deed>, craneAt: CraneAt[]) {
    if (!(it.heightM > 0) || it.cls === "land") return;
    const lot = this.siteRing(it.bbl, saveDeeds);
    if (!lot) return;
    let cx = 0, cy = 0;
    for (const [x, y] of lot) { cx += x; cy += y; }
    cx /= lot.length; cy /= lot.length;
    // a site's outline has more corners down one side than the other; inset
    // it toward its true centre, not the average corner
    if (this.siteKids.has(it.bbl)) [cx, cy] = ringCentroid(lot);
    const ring = schemeFootprint(lot, it.cov ?? 0, [cx, cy]) as P2[];
    const h = Math.max(3, it.heightM);
    let fam = familyFor(it.cls, it.year && it.year > 1800 ? it.year : 2000, h, hash01(keyOf(it.bbl) ^ 0x3c1f, this.seed));
    const k = keyOf(it.bbl);
    // the developer's own design, where there is one (BuildingDesign); a job
    // site wears it too, going up (buildSite)
    const d = it.design;
    // A design measured before every form stood on the footprint (2026-12-08)
    // can carry a base drawn to the lot line: floor area kept above 1, which
    // the pro forma priced as the plain block (proforma.ts). It stands as the
    // block it was priced as.
    const formKey = d?.form && !((d.formRetained ?? 1) > 1) ? d.form : undefined;
    let variant: string | undefined;
    if (d?.facade) {
      const base = d.facade.split("#")[0];
      if (this.families[base]) { fam = base; variant = this.families[d.facade] ? d.facade : base; }
    }
    // a design counts as the player's only where they chose something, and
    // only in what they chose (VolumeOv): a roof, a crown or a corner keeps
    // the street's massing, style shape, layout, paint and base; only a
    // facade or a trim repaints, and only a form reshapes
    const ov: VolumeOv | undefined = d && (d.facade || d.trim !== undefined || d.roof || d.base || d.depth || d.depthAdd?.length || d.second || d.corner) ? { variant, trim: d.trim, roof: d.roof, base: d.base, depth: d.depth, depthAdd: d.depthAdd?.length ? d.depthAdd : undefined, second: d.second, corner: d.corner, paint: !!(d.facade || d.trim !== undefined) } : undefined;
    const pitched = !!d && (d.roof === "gable" || d.roof === "hip" || d.roof === "gambrel" || d.roof === "shed") && ring.length === 4;
    const tints = TINTS[fam];
    const tint = d?.facade ? [1, 1, 1] : tints[Math.floor(hash01(k, this.seed) * tints.length)];
    const shop = it.shops ?? (it.cls === "retail" || it.cls === "mixed");
    let topRing = ring;
    if (it.construction) {
      // A JOB SITE GOES UP AS THE BUILDING THAT WAS DESIGNED (buildSite): its
      // form's tiers and its own skin, the frame rising ahead of the skin. A
      // crane is hired by the month: a site where work has stopped has none
      // (owner, 2026-12-02).
      // A LANDMARK RISES IN ITS OWN SHAPE (owner, 2026-12-11): the form the
      // developer named, or the one the street would give the finished tower
      // (the same choice as below). A job only looks at the form: it claims
      // nothing, so which tower in town gets which landmark is decided when
      // it opens, exactly as before; two jobs rising at once do not show the
      // same street form (siteSigs).
      const yr = it.year && it.year > 1800 ? it.year : 2000;
      const named = d?.signature ? SIGNATURE_BY_KEY.get(d.signature as SignatureKey) : undefined;
      let sigKey: SignatureKey | null = named && formFits(named, h) ? named.key
        : !formKey && !d?.signature && TOWER_FAMS.has(fam) && fam !== "brutalist" ? this.autoSignature(it.bbl, ring, h, fam, k, yr, true) : null;
      if (sigKey && !named) { if (this.siteSigs.has(sigKey)) sigKey = null; else this.siteSigs.add(sigKey); }
      let sig: { plansAt: (z: number) => P2[][]; skin: (zc: number) => void } | undefined;
      if (sigKey) {
        const key = sigKey, stack = named ? d?.stack : undefined;
        let cap = null as SigCapture | null;
        if (this.signatureTower(ring, h, fam, tint, it.bbl, k, shop, it.cls, key, ov, false, stack, (c) => { cap = c; }) && cap) {
          const c: SigCapture = cap;
          sig = {
            plansAt: (z) => c.ringsAt(z).map((r) => c.world(r)),
            skin: (zc) => { this.signatureTower(ring, h, fam, tint, it.bbl, k, shop, it.cls, key, ov, false, stack, undefined, zc); },
          };
        }
      }
      const tiers = !sig && formKey && !d?.signature ? formTiers({ bbl: it.bbl, footprint: ring, lotRing: lot, hM: h, year: yr, klass: it.cls, form: formKey, stack: d?.stack }) as { ring: P2[]; base: number; top: number }[] | null : null;
      const stands = this.buildSite(ring, lot, it, k, cx, cy, { fam: variant ?? this.variantOf(fam, k), tint, ov, shop, tiers, sig }, craneAt);
      for (const b of this.siteOf(it.bbl)) this.dynHeight.set(b, stands);
      return;
    }
    // the open part of its lot, by the same rules as the city's own stock (lotGround)
    this.lotGround(it.bbl, lot, [ring], it.cls, it.year && it.year > 1800 ? it.year : 2000, h, true);
    // A LANDMARK: the form the developer named, or, on a tower nobody
    // designed, one the city does not have yet (autoSignature). A preview or
    // the desk's model only looks; it never claims a form.
    // THE DESK ASKS WHICH LANDMARKS THIS LOT HOLDS (owner, Oct 2026: "choosing
    // a landmark tower doesn't work"). A form the footprint cannot hold drew
    // nothing and the tower stood in its ordinary massing while the picker
    // still showed the form as chosen. The preview now runs every form dry on
    // the lot as drawn and tells the desk which fit, so it can say so.
    const named = d?.signature ? SIGNATURE_BY_KEY.get(d.signature as SignatureKey) : undefined;
    const sigKey = named && formFits(named, h) ? named.key
      : !formKey && !d?.signature && TOWER_FAMS.has(fam) && fam !== "brutalist"
        ? this.autoSignature(it.bbl, ring, h, fam, k, it.year && it.year > 1800 ? it.year : 2000, this.sandbox || it.bbl === this.preview?.bbl) : null;
    // what the desk is told, once the building is drawn (the layout it took is known then)
    let previewFits: string[] | null = null;
    if (this.preview && it.bbl === this.preview.bbl && this.onPreviewFits) {
      const fitsNow = SIGNATURE_FORMS.filter((f) => formFits(f, h) && this.signatureTower(ring, h, fam, tint, it.bbl, k, shop, it.cls, f.key, ov, true, d?.stack)).map((f) => f.key);
      // ...and whether it can carry a pitched roof: the gable and hip are cut
      // on a four-cornered footprint and anything else is drawn flat.
      // On a form, that is its top tier's outline.
      const topNow = formKey ? (formTiers({ bbl: it.bbl, footprint: ring, lotRing: lot, hM: h, year: it.year && it.year > 1800 ? it.year : 2000, klass: it.cls, form: formKey, stack: d?.stack }) as { ring: P2[] }[] | null)?.at(-1)?.ring ?? ring : ring;
      if (topNow.length === 4) fitsNow.push("roof:gable", "roof:hip", "roof:gambrel", "roof:shed", "roof:sawtooth");
      // ...and the front it is drawn in, so the desk offers the second
      // materials this family pairs with, or says why there are none
      fitsNow.push(`fam:${fam}`);
      // a second material by the bay needs a front three bays wide (addVolume's altBay)
      const bw = this.families[fam]?.bayW ?? 3;
      if (ring.some((p, i) => { const q = ring[(i + 1) % ring.length]; return Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / bw) >= 3; })) fitsNow.push("second:bays");
      if (this.families[fam]?.glass) fitsNow.push("front:glass");
      // a tower the street gives a landmark form keeps it, top and all
      if (sigKey && !named && fitsNow.includes(sigKey)) fitsNow.push("street:landmark");
      if (this.families[fam]?.masonry) fitsNow.push("front:masonry");
      // a corner tower needs a square corner with two long enough fronts
      if (turretRing(ringArea(ring) < 0 ? ring.slice().reverse() : ring)) fitsNow.push("corner:tower");
      previewFits = fitsNow;
    }
    if (sigKey && this.signatureTower(ring, h, fam, tint, it.bbl, k, shop, it.cls, sigKey, ov, false, named ? d?.stack : undefined)) {
      this.dynHeight.set(it.bbl, h);
      if (previewFits) this.onPreviewFits?.(previewFits);
      return;
    }
    // THE PLAYER'S FORM (citygen/forms.mjs): a setback, a court, a tower on a
    // base — the same tiers the desk measured for the pro forma.
    const tiers = formKey && !named ? formTiers({ bbl: it.bbl, footprint: ring, lotRing: lot, hM: h, year: it.year && it.year > 1800 ? it.year : 2000, klass: it.cls, form: formKey, stack: d?.stack }) as { ring: P2[]; base: number; top: number }[] | null : null;
    let topZ = h;
    // THE CROWN THE PLAYER NAMED STANDS INSIDE THE PRICED HEIGHT (owner,
    // 2026-12-11: "some roof and crown settings affect the building shape").
    // A setback or a spire used to be laid on top of the full building as
    // extra windowed storeys (a spire was three) that no floor count held;
    // now its tiers are the top floors themselves, set back. A mast's plant
    // box is not a storey: it is louvred, not windowed, on the roof.
    const crownKind = d?.roof ? "none" : d?.crown && crownFits(d.crown, it.floors) ? d.crown as NonNullable<BuildingDesign["crown"]> : "auto";
    const storey = h / Math.max(1, it.floors);
    const crownFl = crownKind === "setback" ? (it.floors >= 20 ? 2 : 1) : crownKind === "spire" ? (it.floors >= 30 ? 5 : 3) : 0;
    let take = crownFl * storey;
    let layout: "row" | "court" | null = null;
    if (tiers) {
      // THE TOP is the tallest tier, not the last one listed: an L-plan's end
      // wing or a Y-plan's third wing is drawn last and stands lower, and a
      // crown laid at the building's height on its footprint hung in the air
      let ti = tiers.length - 1;
      tiers.forEach((tr, i) => { if (tr.top > tiers[ti].top + 0.01) ti = i; });
      // the body, for the second material: the tier with the most wall
      let bi = 0;
      tiers.forEach((tr, i) => { if (tr.top - tr.base > tiers[bi].top - tiers[bi].base + 0.01) bi = i; });
      // the crown's floors come off the top tier, where it has them to give
      if (take > 0 && tiers[ti].top - tiers[ti].base >= take + 2 * storey) tiers[ti] = { ...tiers[ti], top: tiers[ti].top - take };
      else take = 0;
      // the player's corners on every tier's own outline; a corner tower at
      // the foot of the tallest-standing ground tier
      const pc = d?.corner;
      const C = (r: P2[]) => pc === "chamfer" || pc === "round" ? this.cornered(r, pc) : r;
      tiers.forEach((tr, i) => {
        const last = i === ti;
        // a pitched roof the player chose goes on the top tier (it was
        // dropped on every form, so a gable or a hip drew flat)
        const pitchTop = last && tr.ring.length === 4 && (d?.roof === "gable" || d?.roof === "hip" || d?.roof === "gambrel" || d?.roof === "shed");
        const r = C(tr.ring);
        this.addVolume(r, tr.base, tr.top, fam, tint, it.bbl, true, last, k, tr.base < 0.5 && shop, pitchTop, tr.base < 0.5 || last ? it.cls : "", 0, !ov ? ov : { ...(i === bi ? ov : partOv(ov)), roof: last ? ov.roof : undefined }, false, r !== tr.ring ? tr.ring : undefined);
      });
      if (pc === "tower") {
        let gi = -1;
        tiers.forEach((tr, i) => { if (tr.base < 0.5 && (gi < 0 || tr.top > tiers[gi].top)) gi = i; });
        if (gi >= 0) this.cornerTurret(tiers[gi].ring, 0, tiers[gi].top, fam, tint, it.bbl, k, shop, it.year && it.year > 1800 ? it.year : 2000, ov);
      }
      topRing = C(tiers[ti].ring);
      topZ = tiers[ti].top + take;
    } else if ((layout = this.lotMassing(ring, h, fam, tint, it, k, shop, pitched, ov, !!d?.facade))) {
      // a low building on a wide lot: a row of houses or a block round a
      // court has no one top to crown (the desk says so)
      take = -1;
    } else {
      const yr = it.year && it.year > 1800 ? it.year : 2000;
      // a tower nobody designed takes its period's massing, as the
      // generator's towers do; a designed one keeps the player's shape
      // massing or the style's own shape stands whatever else the player
      // named (a roof or a crown used to drop both, so one click reshaped it)
      if (take >= h - 2 * storey) take = 0;
      if (h >= 40 && TOWER_FAMS.has(fam) && fam !== "brutalist") topRing = this.massing(ring, 0, h - take, fam, tint, it.bbl, k, shop, it.cls, yr, ov);
      else topRing = this.styledVolume(ring, 0, h - take, fam, tint, it.bbl, k, shop, it.cls, yr, ov, pitched);
    }
    if (!it.construction) {
      // a crown the player named; otherwise the period's own. A roof the
      // player named IS the top: the period's crown is not drawn over it
      // (it was, so "Flat" on a tower still grew a stepped crown, and a
      // gable or a mansard was laid on each step of it).
      if (take < 0) { if (crownKind === "auto") this.towerTop(topRing, topZ, topZ, fam, tint, it.bbl, k, "auto", ov); }
      else if (crownKind === "setback" || crownKind === "spire" || crownKind === "mast") this.playerCrown(topRing, topZ - take, topZ, fam, tint, it.bbl, k, crownKind, ov);
      else this.towerTop(topRing, topZ, topZ, fam, tint, it.bbl, k, crownKind, ov);
    }
    if (previewFits) this.onPreviewFits?.(layout ? [...previewFits, `layout:${layout}`] : previewFits);
    // every deed of the site carries the building's height, so a pointer on
    // any part of it picks the building (pickAt) and nothing is drawn as an
    // empty lot under it
    for (const b of this.siteOf(it.bbl)) this.dynHeight.set(b, h);
  }

  /**
   * A LOW BUILDING ON A WIDE LOT IS NOT ONE BOX. Seven storeys of walk-up
   * across a 60 m frontage were never built as one slab under one roof: a
   * street style goes up as a ROW of houses, each its own frontage, paint
   * and roofline; a big apartment or office block as a PERIMETER BLOCK, four
   * wings round a light court. Four-sided footprints only; returns the
   * layout drawn, or null where the building stays one volume.
   */
  private lotMassing(ring: P2[], h: number, fam: string, tint: number[], it: PlayerItem, k: number, shop: boolean, pitched: boolean, ov: VolumeOv | undefined, chose: boolean): "row" | "court" | null {
    if (ring.length !== 4 || h > 26) return null;
    if (ringArea(ring) < 0) ring = ring.slice().reverse();
    const yr = it.year && it.year > 1800 ? it.year : 2000;
    // edge i of the four, wrapping: li + 3 runs past the end of the ring
    const len = (i: number) => { const a = ring[i % 4], b = ring[(i + 1) % 4]; return Math.hypot(b[0] - a[0], b[1] - a[1]); };
    const li = len(0) + len(2) >= len(1) + len(3) ? 0 : 1;
    const L = (len(li) + len(li + 2)) / 2, S = (len(li + 1) + len(li + 3)) / 2;
    const style = styleOf(fam, yr, h);
    const housing = it.cls === "multifamily" || it.cls === "retail" || it.cls === "mixed";
    const rowStyle = (style === "victorian" || style === "vernacular" || style === "tudor" || style === "spanish") && !GLASSY.has(fam) && !TOWER_FAMS.has(fam) && h <= 19;
    const lerp = (a: P2, b: P2, t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const pc = ov?.corner === "chamfer" || ov?.corner === "round" ? ov.corner : undefined;
    if (rowStyle && housing && L > 24 && S < 40) {
      // the row: frontages of 6-9 m along the long side (a brownstone is 6,
      // a walk-up 7.5, a two-flat 9), each house its own deed-seed, so its
      // elevation, paint and roofline are its own unless the player chose one
      const A = ring[li], B = ring[(li + 1) % 4], C = ring[(li + 2) % 4], D = ring[(li + 3) % 4];
      const want = 6 + 3 * hash01(k ^ 0x40e1, this.seed);
      const n = Math.max(2, Math.min(12, Math.round(L / want)));
      for (let j = 0; j < n; j++) {
        const t0 = j / n, t1 = (j + 1) / n, kj = (k * 31 + j * 7919) >>> 0;
        const r: P2[] = [lerp(A, B, t0), lerp(A, B, t1), lerp(D, C, t1), lerp(D, C, t0)];
        const tn = chose ? tint : (TINTS[fam] ?? [[1, 1, 1]])[Math.floor(hash01(kj, this.seed) * (TINTS[fam]?.length ?? 1))];
        // the player's corners are the row's own: the outer corners of the
        // end houses, not every party wall
        const rc = pc && (j === 0 || j === n - 1) ? this.cornered(r, pc, (i) => j === 0 && (i === 0 || i === 3) || j === n - 1 && (i === 1 || i === 2)) : r;
        this.addVolume(rc, 0, h, fam, tn, it.bbl, true, true, kj, shop, pitched, it.cls, yr, ov, false, rc !== r ? r : undefined);
      }
      if (ov?.corner === "tower") this.cornerTurret(ring, 0, h, fam, tint, it.bbl, k, shop, yr, ov);
      this.feat("row", it.bbl);
      return "row";
    }
    if (S > 34 && L > 34 && it.cls !== "industrial" && it.cls !== "retail") {
      // the perimeter block: wings 11-14 m deep, the depth a floor can be
      // lit from both faces, round an open court
      const dw = Math.min(14, Math.max(11, S * 0.26));
      const inner = insetRing(ring, dw);
      if (!inner || inner.length !== 4 || ringArea(inner) < 0.12 * ringArea(ring)) return null;
      // the player's corners on the block's outer corners: each corner's cut
      // (or curve) is split at its middle between the two wings that meet there
      const cut = pc ? this.cornered(ring, pc) : ring;
      const m = cut.length / 4;
      const per = cut !== ring && Number.isInteger(m) ? [0, 1, 2, 3].map((i) => cut.slice(i * m, i * m + m)) : null;
      const half = (pts: P2[], first: boolean): P2[] => {
        if (pts.length % 2) { const c = (pts.length - 1) / 2; return first ? pts.slice(0, c + 1) : pts.slice(c); }
        const mid: P2 = [(pts[0][0] + pts[pts.length - 1][0]) / 2, (pts[0][1] + pts[pts.length - 1][1]) / 2];
        return first ? [...pts.slice(0, pts.length / 2), mid] : [mid, ...pts.slice(pts.length / 2)];
      };
      for (let i = 0; i < 4; i++) {
        const r: P2[] = [ring[i], ring[(i + 1) % 4], inner[(i + 1) % 4], inner[i]];
        const rc: P2[] = per ? [...half(per[i], false), ...half(per[(i + 1) % 4], true), inner[(i + 1) % 4], inner[i]] : r;
        this.addVolume(rc, 0, h, fam, tint, it.bbl, true, i === li, k, shop && (i === li || i === (li + 2) % 4), pitched, it.cls, yr, ov, false, per ? r : undefined);
      }
      if (ov?.corner === "tower") this.cornerTurret(ring, 0, h, fam, tint, it.bbl, k, shop, yr, ov);
      this.feat("court", it.bbl);
      return "court";
    }
    return null;
  }

  setPlayerBuildings(items0: PlayerItem[], force = false) {
    if (this.defer("setPlayerBuildings", () => this.setPlayerBuildings(items0, force))) return;
    this.lastItems = items0;
    const pv = this.preview;
    const items = pv ? [...items0.filter((i) => i.bbl !== pv.bbl), pv] : items0;
    const site = items.filter((i) => i.construction || i === pv);
    const done = items.filter((i) => !(i.construction || i === pv));
    const rebuilt = [this.buildDyn(this.dynDone, done, force), this.buildDyn(this.dynSite, site, force)].filter((l): l is DynLayer => !!l);
    if (!rebuilt.length) return;
    // A lot that no new stock stands on any more — a save loaded from before
    // it was cleared or built on — gets the street's own building back.
    const covered = new Set(items.flatMap((i) => this.siteOf(i.bbl)));
    for (const b of [...this.flattened]) if (!covered.has(b)) this.unflatten(b);
    this.dynDeeds = new Map([...this.dynDone.deeds, ...this.dynSite.deeds]);
    this.dynHeight = new Map([...this.dynDone.heights, ...this.dynSite.heights]);
    this.cranes = this.dynSite.cranes ?? this.dynDone.cranes;
    this.pickGrid = null;
    this.repaint(rebuilt.flatMap((l) => [...l.deeds.keys()]));
    if (this.renderer) this.renderer.shadowMap.needsUpdate = true;
    this.skyDue = true;
    this.map?.triggerRepaint();
  }

  /** Rebuild one layer of the new stock if its items changed; the layer, or null when nothing did. */
  private buildDyn(layer: DynLayer, items: PlayerItem[], force: boolean): DynLayer | null {
    const sig = items.map((i) => `${i.bbl}:${i.cls}:${i.heightM}:${i.prog ?? ""}:${i.floors}:${i.construction ? 1 : 0}${i.stopped ? "s" : ""}:${i.cov ?? 0}:${i.year ?? 0}:${i.shops ?? ""}:${i.design ? JSON.stringify(i.design) : ""}`).join("|");
    if (sig === layer.sig && !force) return null;
    layer.sig = sig;
    // A merged mesh owns its geometry; an instanced one owns only its instance
    // buffers (its prop geometry is the shared geomCache entry, kept).
    for (const c of [...layer.group.children]) {
      layer.group.remove(c);
      if ((c as THREE.InstancedMesh).isInstancedMesh) (c as THREE.InstancedMesh).dispose();
      else (c as THREE.Mesh).geometry?.dispose();
    }
    // the new stock is built into its own small set of buffers
    const saveBufs = this.bufs, saveDeeds = this.deeds, saveInst = this.instItems, saveHeight = this.dynHeight;
    this.bufs = new Map(); this.deeds = new Map(); this.instItems = new Map();
    this.dynHeight = layer.heights = new Map();
    const craneAt: CraneAt[] = [];
    layer.cranes = null;
    this.siteSigs.clear();
    for (const it of items) {
      for (const b of this.siteOf(it.bbl)) this.flattenStatic(saveDeeds, b);
      this.buildItem(it, saveDeeds, craneAt);
    }
    const dynMeshes = new Map<string, THREE.Mesh>();
    for (const [name, b] of this.bufs) {
      if (!b.count) continue;
      const mat = name.startsWith("w:") ? this.families[name.slice(2)].mat
        : isRoof(name) ? this.roofMatOf(name) : name === "dark" ? this.darkMat : name === "pier" ? this.pierMat() : name === "contact" ? this.contactMat : name === "mask" ? this.maskMat : this.lotMat(name) ?? this.trimMat;
      const mesh = new THREE.Mesh(b.geometry(), mat);
      mesh.castShadow = mesh.receiveShadow = name !== "contact" && name !== "mask";
      if (name === "contact") mesh.renderOrder = 2;
      // the ground round a dug hole: drawn first, depth only (buildSite)
      if (name === "mask") mesh.renderOrder = -1;
      layer.group.add(mesh); dynMeshes.set(name, mesh);
    }
    if (craneAt.length) {
      // the heads slew (animate); their masts are plain instances (buildSite)
      const { g, mat } = this.sharedGeom("chead");
      const cm = new THREE.InstancedMesh(g, mat, craneAt.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
      craneAt.forEach((c, i) => {
        q.setFromEuler(e.set(0, 0, c.r)); cm.setMatrixAt(i, m4.compose(new THREE.Vector3(c.x, c.y, c.z), q, new THREE.Vector3(c.sx, 1, 1)));
        cm.setColorAt(i, new THREE.Color(c.col[0], c.col[1], c.col[2]));
      });
      cm.castShadow = cm.receiveShadow = true;
      layer.group.add(cm);
      layer.cranes = { mesh: cm, at: craneAt };
    }
    // the new buildings' own plant, fire escapes and balconies
    {
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pv = new THREE.Vector3();
      const dynInst = new Map<string, THREE.InstancedMesh>();
      for (const [kind, list] of this.instItems) {
        if (!list.length) continue;
        const { g, mat, colored } = this.sharedGeom(kind);
        const im = new THREE.InstancedMesh(g, mat, list.length);
        list.forEach((it, i) => {
          q.setFromEuler(e.set(0, 0, it.r)); im.setMatrixAt(i, m4.compose(pv.set(it.x, it.y, it.z), q, sc.set(it.s, it.s, it.s * (it.sz ?? 1))));
          if (colored) im.setColorAt(i, new THREE.Color(...(it.col ?? [1, 1, 1]) as [number, number, number]));
        });
        im.castShadow = im.receiveShadow = true;
        layer.group.add(im); dynInst.set(kind, im);
      }
      for (const b of layer.bays) this.bays.delete(b);
      const before = new Set(this.bays.keys());
      this.registerBays(dynInst, this.instItems, false);
      layer.bays = [...this.bays.keys()].filter((b) => !before.has(b));
      // the new bays, and the street's own on any lot this layer just flattened
      for (const b of new Set([...layer.bays, ...items.flatMap((i) => this.siteOf(i.bbl))])) this.applyBays(b);
    }
    this.bindRanges(this.deeds, dynMeshes);
    layer.deeds = this.deeds;
    this.bufs = saveBufs; this.deeds = saveDeeds; this.instItems = saveInst; this.dynHeight = saveHeight;
    return layer;
  }

  private flattenStatic(deeds: Map<string, Deed>, bbl: string) {
    const keep = this.deeds; this.deeds = deeds;
    this.flatten(bbl);
    this.deeds = keep;
  }

  // ---- what ground is this? -----------------------------------------------
  // THE GROUND TRUTH every prop is checked against. A tree belongs on a
  // footway, a lawn or a yard, never in a carriageway or inside a wall; a
  // parked car belongs on the carriageway or in a car park, never on the
  // footway. The street furniture used to be placed by offset from a street's
  // centre line, which is right on a straight block and wrong at every
  // junction, bend and odd-width street. Now each placement is tested against
  // the polygons themselves: building footprints, footways (with their
  // holes), parks and lots. Anything else is road.
  private groundIx: {
    bld: PolyGrid; walk: PolyGrid; park: PolyGrid; open: PolyGrid;
  } | null = null;
  private groundIndex() {
    if (this.groundIx) return this.groundIx;
    const bld = new PolyGrid(30), walk = new PolyGrid(40), park = new PolyGrid(60), open = new PolyGrid(60);
    for (const pg of (this.ctx as { opens?: P2[][][] }).opens ?? []) {
      if (pg[0]?.length >= 3) open.add(pg[0].map((q) => this.project(q)), pg.slice(1).map((h) => h.map((q) => this.project(q))));
    }
    for (const v of this.volumes) {
      if (v.d || v.k || !v.b || v.z0 > 0.5) continue;
      bld.add(v.r.map((q) => this.project(q)));
    }
    const c = this.ctx as { sidewalks?: { ring: P2[]; holes: P2[][] }[]; parks?: ({ ring: P2[] } | P2[])[] };
    for (const sw of c.sidewalks ?? []) walk.add(sw.ring.map((q) => this.project(q)), sw.holes.map((h) => h.map((q) => this.project(q))));
    for (const pk of c.parks ?? []) {
      const r = Array.isArray(pk) ? pk : pk.ring;
      if (r && r.length >= 3) park.add(r.map((q) => this.project(q)));
    }
    this.groundIx = { bld, walk, park, open };
    return this.groundIx;
  }
  private waterIx: { water: PolyGrid; deck: PolyGrid } | null = null;
  /**
   * Is (x, y) on a creek, canal or pond, and not on a bridge over it?
   * groundAt calls everything it does not know "road", water included, so
   * the traffic and the parked cars ask this as well.
   */
  waterAt(x: number, y: number): boolean {
    if (!this.waterIx) {
      const water = new PolyGrid(60), deck = new PolyGrid(40);
      const c = this.ctx as CityCtx;
      for (const st of c.streams ?? []) if (st.ring.length >= 3) water.add(st.ring.map((q) => this.project(q)));
      for (const pd of c.ponds ?? []) if (pd.length >= 3) water.add(pd.map((q) => this.project(q)));
      for (const b of c.bridges ?? []) if (b.ring.length >= 3) deck.add(b.ring.map((q) => this.project(q)));
      this.waterIx = { water, deck };
    }
    return this.waterIx.water.hit(x, y) && !this.waterIx.deck.hit(x, y);
  }
  /** building | walk | park | open | lot | road */
  groundAt(x: number, y: number): "bld" | "walk" | "park" | "open" | "lot" | "road" {
    const g = this.groundIndex();
    if (g.bld.hit(x, y)) return "bld";
    if (g.walk.hit(x, y)) return "walk";
    if (g.park.hit(x, y)) return "park";
    if (g.open.hit(x, y)) return "open";
    if (this.lotAt2D(x, y)) return "lot";
    return "road";
  }
  /** Is a circle of radius r at (x, y) clear of every building? (centre and eight points on the rim) */
  private clearOfBuildings(x: number, y: number, r: number) {
    const g = this.groundIndex();
    if (g.bld.hit(x, y)) return false;
    for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4; if (g.bld.hit(x + Math.cos(a) * r, y + Math.sin(a) * r)) return false; }
    return true;
  }
  /** Every corner of a w x l footprint at (x, y), bearing r, on one of the allowed grounds. */
  private footprintOn(x: number, y: number, r: number, w: number, l: number, ok: string[]) {
    const ux = Math.cos(r), uy = Math.sin(r);
    for (const [a, b] of [[0, 0], [l / 2, w / 2], [l / 2, -w / 2], [-l / 2, w / 2], [-l / 2, -w / 2]]) {
      if (!ok.includes(this.groundAt(x + ux * a - uy * b, y + uy * a + ux * b))) return false;
    }
    return true;
  }
  /** Every volume drawn, by deed — for the floating-geometry audit. */
  private volLog = new Map<string, { r: P2[]; z0: number; z1: number }[]>();
  /**
   * NOTHING FLOATS. Every raised volume (a tier, a crown, a penthouse) must
   * stand on a lower volume of the same deed: its centre inside a footprint
   * whose top reaches its base. Returns the deeds that break that, so the
   * harness can fail on a floating penthouse before a player sees one.
   */
  auditFloating(): { volumes: number; floating: number; deeds: string[] } {
    let volumes = 0, floating = 0; const deeds: string[] = [];
    for (const [bbl, list] of this.volLog) {
      for (const v of list) {
        volumes++;
        if (v.z0 < 0.6) continue;
        let cx = 0, cy = 0; for (const [x, y] of v.r) { cx += x / v.r.length; cy += y / v.r.length; }
        const ok = list.some((u) => u !== v && u.z0 < v.z0 && u.z1 >= v.z0 - 0.6 && PolyGrid.inRing(u.r, cx, cy));
        if (!ok) { floating++; if (deeds.length < 20 && !deeds.includes(bbl)) deeds.push(bbl); }
      }
    }
    return { volumes, floating, deeds };
  }
  /** For the harness: where each placed prop actually stands, by kind. */
  auditGround(kinds = ["trunk", "oaktrunk", "pine", "car", "suv", "van", "taxi", "lotcar", "lotsuv", "lamp", "hydrant", "bin", "shelter", "signal", "sigpost", "door", "stoop", "dock", "awning", "bench", "railing", "hedge", "fence", "parkhedge", "flowerbed", "pile"]) {
    const out: Record<string, Record<string, number>> = {};
    const e = new THREE.Matrix4();
    for (const k of kinds) {
      const m = this.inst.get(k);
      if (!m) continue;
      const row: Record<string, number> = {};
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, e);
        const el = e.elements;
        if (el[0] === 0 && el[1] === 0 && el[5] === 0) continue;   // hidden
        // wall-mounted kinds: where they stand is a pace out from the wall
        let px = el[12], py = el[13];
        if (k === "stoop" || k === "dock" || k === "awning" || k === "door") { const l = Math.hypot(el[4], el[5]) || 1; px -= (el[4] / l) * 1.5; py -= (el[5] / l) * 1.5; }
        const gk = this.groundAt(px, py);
        row[gk] = (row[gk] ?? 0) + 1;
      }
      out[k] = row;
    }
    return out;
  }

  // ---- picking -------------------------------------------------------------
  // WHAT IS UNDER THE POINTER, IN 3D. The flat parcel layer answers with the
  // lot whose FOOTPRINT is under the cursor, which from a pitched camera is
  // the street behind a tower, not the tower you are pointing at. This walks
  // the pointer's ray down from the eye and stops at the first lot whose
  // building stands taller than the ray at that spot — or, failing that, the
  // lot the ray lands on.
  private pickGrid: Map<number, { bbl: string; ring: P2[]; x0: number; y0: number; x1: number; y1: number }[]> | null = null;
  private static PICK_CELL = 60;
  private pickMax = 0;
  private pickTop() { return this.pickMax; }
  private pickIndex() {
    if (this.pickGrid) return this.pickGrid;
    const g = new Map<number, { bbl: string; ring: P2[]; x0: number; y0: number; x1: number; y1: number }[]>();
    const C = RealCityLayer.PICK_CELL;
    const bbls = new Set<string>([...Object.keys(this.lotRingLL), ...this.deeds.keys(), ...this.dynDeeds.keys()]);
    for (const bbl of bbls) {
      const ring = this.lotRing(bbl);
      if (!ring || ring.length < 3) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const e = { bbl, ring, x0, y0, x1, y1 };
      for (let cx = Math.floor(x0 / C); cx <= Math.floor(x1 / C); cx++)
        for (let cy = Math.floor(y0 / C); cy <= Math.floor(y1 / C); cy++) {
          const k = cx * 100003 + cy;
          let a = g.get(k); if (!a) g.set(k, (a = [])); a.push(e);
        }
    }
    let m = 0;
    for (const d of this.deeds.values()) m = Math.max(m, d.height);
    for (const v of this.dynHeight.values()) m = Math.max(m, v);
    this.pickMax = m + 1;
    this.pickGrid = g;
    return g;
  }
  /** The lot under a pointer at (px, py) CSS pixels in the map container, building first. */
  pickAt(px: number, py: number): string | null {
    if (this.queue) return null;   // still building
    const el = this.map?.getContainer();
    if (!el) return null;
    const w = el.clientWidth || 1, h = el.clientHeight || 1;
    const nx = (px / w) * 2 - 1, ny = 1 - (py / h) * 2;
    const toWorld = (z: number) => new THREE.Vector3(nx, ny, z).applyMatrix4(this.camera.projectionMatrixInverse).applyMatrix4(this.camera.matrix);
    const a = toWorld(-1), b = toWorld(1);
    if (![a.x, a.y, a.z, b.x, b.y, b.z].every(Number.isFinite)) return null;
    const dir = b.clone().sub(a);
    const len = dir.length();
    if (len <= 0) return null;
    dir.divideScalar(len);
    // start at the eye, not the near plane
    const o = new THREE.Vector3().setFromMatrixPosition(this.camera.matrix);
    if (dir.z >= 0) return null;   // pointing at the sky
    const grid = this.pickIndex(), C = RealCityLayer.PICK_CELL;
    const inRing = (r: P2[], x: number, y: number) => {
      let inside = false;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, yi] = r[i], [xj, yj] = r[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    };
    const lotAt = (x: number, y: number, z: number | null) => {
      const cell = grid.get(Math.floor(x / C) * 100003 + Math.floor(y / C));
      if (!cell) return null;
      for (const e of cell) {
        if (x < e.x0 || x > e.x1 || y < e.y0 || y > e.y1) continue;
        if (z !== null) {
          const ht = this.dynHeight.get(e.bbl) ?? (this.flattened.has(e.bbl) ? 0 : this.deeds.get(e.bbl)?.height ?? 0);
          if (ht < z) continue;
        }
        if (inRing(e.ring, x, y)) return e.bbl;
      }
      return null;
    };
    // walk until the ray reaches the ground; finer near the eye
    const tGround = -o.z / dir.z;
    const p = new THREE.Vector3();
    for (let t = 0, n = 0; t < tGround && n < 4000; n++) {
      p.copy(o).addScaledVector(dir, t);
      if (p.z < this.pickTop()) { const hit = lotAt(p.x, p.y, p.z); if (hit) return hit; }
      t += Math.max(1.5, t * 0.003);
    }
    p.copy(o).addScaledVector(dir, tGround);
    return lotAt(p.x, p.y, null);
  }

  buildingFrame(bbl: string): { radius: number; height: number } | null {
    if (this.queue) return null;   // still building
    const ring = this.siteRing(this.siteParent.get(bbl) ?? bbl, this.deeds);
    if (!ring || ring.length < 3) return null;
    let cx = 0, cy = 0;
    for (const [x, y] of ring) { cx += x; cy += y; }
    cx /= ring.length; cy /= ring.length;
    let radius = 0;
    for (const [x, y] of ring) radius = Math.max(radius, Math.hypot(x - cx, y - cy));
    const height = this.dynHeight.get(bbl) ?? (this.flattened.has(bbl) ? 0 : this.deeds.get(bbl)?.height ?? 0);
    return { radius, height };
  }

  /**
   * THE TALLEST ROOF NEAR A POINT, in metres: the highest building on any lot
   * whose bounding box comes within r metres of (lon, lat). The camera clamp
   * in MapView asks this for the spot under the eye, so a wheel zoom stops
   * above the roofs instead of flying into a tower (playtest O9). Lot boxes
   * are wider than the buildings on them, so it errs high, never low.
   */
  roofNear(lon: number, lat: number, r: number): number {
    if (this.queue) return 0;   // still building: nothing on screen to fly into yet
    const [x, y] = this.project([lon, lat]);
    const grid = this.pickIndex(), C = RealCityLayer.PICK_CELL;
    let top = 0;
    for (let cx = Math.floor((x - r) / C); cx <= Math.floor((x + r) / C); cx++)
      for (let cy = Math.floor((y - r) / C); cy <= Math.floor((y + r) / C); cy++) {
        for (const e of grid.get(cx * 100003 + cy) ?? []) {
          if (x + r < e.x0 || x - r > e.x1 || y + r < e.y0 || y - r > e.y1) continue;
          const ht = this.dynHeight.get(e.bbl) ?? (this.flattened.has(e.bbl) ? 0 : this.deeds.get(e.bbl)?.height ?? 0);
          if (ht > top) top = ht;
        }
      }
    return top;
  }

  // ---- sun, season, hour, weather -----------------------------------------
  setMonth(m: number) {
    if (this.defer("setMonth", () => this.setMonth(m))) return;
    if (!Number.isFinite(m)) return;
    this.month = ((Math.floor(m) % 12) + 12) % 12;
    this.applyMonth();
  }

  private applyMonth() {
    const w2 = Math.cos((2 * Math.PI * (this.month - 6)) / 12);     // 1 in June, -1 in December
    // a city-builder's afternoon: the sun a few degrees lower than noon would
    // put it, so every block throws a shadow long enough to model it
    const el = ((30 + 10 * w2) * Math.PI) / 180;
    const az = ((200 - 12 * w2) * Math.PI) / 180;
    // the vector points from the ground toward the sun (x east, y north)
    this.sunDir.set(Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)).normalize();
    CLOUD.cloudSun.value.copy(this.sunDir);
    this.shadowSpan = 0;   // force a refit
    // the rough grass on unbuilt land: straw in winter, green by June
    const vig = [0, 0, 0.12, 0.55, 0.9, 1, 1, 0.96, 0.82, 0.52, 0.16, 0.02][this.month];
    // the gardens: bare soil in winter, green rows through summer, gold at harvest
    const ripe = [0, 0, 0, 0, 0, 0, 0.1, 0.45, 0.85, 0.3, 0, 0][this.month];
    this.cropMat.color.setRGB(0.9 + vig * 0.1 + ripe * 0.35, 0.82 + vig * 0.18 + ripe * 0.15, 0.78 + vig * 0.05 - ripe * 0.3);
    // overgrown grass: straw-brown in winter, a rough green in summer
    // (the grass colours below are the albedo itself now; the grass shader varies it)
    // (dormant grass is buff, not wheat: it covers every empty lot outside
    // downtown now, and a January town stood in fields of gold)
    this.meadowMat.color.setRGB(0.34 - vig * 0.19, 0.31 - vig * 0.11, 0.21 - vig * 0.135);
    // a mown lawn: dormant straw-green in winter, full green in summer
    // (lit by the sun, unlike the flat park fill, so it is set darker to read a step below a park)
    this.lotLawnMat.color.setRGB(0.25 - vig * 0.085, 0.235 - vig * 0.01, 0.15 - vig * 0.065);
    // the park turf: kept and watered, so a step greener than a yard all season,
    // and a dull winter green rather than straw when it rests
    this.turfMat.color.setRGB(0.22 - vig * 0.075, 0.235 + vig * 0.01, 0.14 - vig * 0.065);
    for (const m of [this.walkMat, this.parkPlazaMat, this.settsMat]) m.color.setRGB(1, 1, 1);
    // long grass: straw in winter, a deep summer green, seeding gold in August
    const seed = [0, 0, 0, 0, 0, 0, 0.2, 0.55, 0.4, 0.1, 0, 0][this.month];
    this.meadowParkMat.color.setRGB(0.36 - vig * 0.2 + seed * 0.1, 0.3 - vig * 0.06 + seed * 0.04, 0.19 - vig * 0.09);
    // fallen leaves lie on the lawns October and November, and are raked by December
    TURF_U.uLeaves.value = [0, 0, 0, 0, 0, 0, 0, 0, 0.15, 0.6, 0.85, 0.25][this.month];
    // the fountains are drained over the winter
    for (const k of ["spray", "pondjet"]) { const m = this.inst.get(k); if (m) m.visible = this.month >= 3 && this.month <= 10; }
    // THE PONDS FREEZE December to February: pale, matt ice with skaters on
    // it; the boats are laid up, the ducks and the lilies gone
    const frozen = this.month === 11 || this.month <= 1;
    if (this.pondMat) {
      this.pondMat.color.set(frozen ? 0xc9d8de : 0x30524d);
      this.pondMat.roughness = frozen ? 0.45 : 0.22;
      this.pondMat.normalScale.set(frozen ? 0.02 : 0.18, frozen ? 0.02 : 0.18);
    }
    for (const k of ["rowboat", "rower", "duck", "lily"]) { const m = this.inst.get(k); if (m) m.visible = !frozen; }
    { const m = this.inst.get("skater"); if (m) m.visible = frozen; }
    // the canopy: green in summer, turning in autumn, bare grey in winter
    for (const leaf of [this.inst.get("crown"), this.inst.get("oakcrown"), this.inst.get("bush"), this.inst.get("willow")]) {
    if (leaf) {
      const turn = [0, 0, 0, 0, 0, 0, 0, 0.05, 0.3, 0.85, 0.9, 0.2][this.month];
      const bare = [1, 1, 0.85, 0.4, 0.02, 0, 0, 0, 0, 0.1, 0.6, 0.95][this.month];
      const blossom = [0, 0, 0.3, 0.9, 0.35, 0, 0, 0, 0, 0, 0, 0][this.month];
      const shrubs = leaf === this.inst.get("bush"), bloomS = [0, 0, 0, 0, 0.9, 0.6, 0.1, 0, 0, 0, 0, 0][this.month];
      this.leafMat.color.setRGB(1, 1, 1);
      const autumn = [[1.9, 0.62, 0.3], [1.8, 1.05, 0.36], [1.55, 1.25, 0.4], [0.9, 1.0, 0.8]];
      // five greens and the odd copper beech, by tree
      const PAL = [[0.30, 0.47, 0.20], [0.38, 0.53, 0.19], [0.22, 0.40, 0.22], [0.27, 0.42, 0.29], [0.34, 0.50, 0.24], [0.42, 0.26, 0.24]];
      for (let i = 0; i < leaf.count; i++) {
        const h = hash01(i, 77);
        const pc = PAL[h < 0.04 ? 5 : Math.floor(hash01(i, 91) * 5)];
        let c = new THREE.Color(pc[0] * (0.92 + h * 0.16), pc[1] * (0.92 + h * 0.16), pc[2]);
        if (turn > 0) { const a = autumn[Math.floor(h * 4)]; c.lerp(new THREE.Color(c.r * a[0], c.g * a[1], c.b * a[2]), turn); }
        // bark and twigs: a dark grey-brown, a little different tree to tree
        if (bare > 0) c = c.lerp(new THREE.Color(0.15 + h * 0.05, 0.12 + h * 0.04, 0.1 + h * 0.03), bare * 0.95);
        // snow caught along the twigs: a bare crown under cover reads frosted
        // (lightly: bare branches stand dark against snow, and a crown frosted
        // to the snow's own white vanished into it from above)
        if (bare > 0.5 && this.snow > 0) c = c.lerp(new THREE.Color(0.86, 0.88, 0.92), this.snow * 0.22);
        // SPRING BLOSSOM: about one tree in eleven is an ornamental cherry,
        // crab apple or magnolia, in flower before it is in leaf
        const hb = hash01(i, 13);
        if (blossom > 0 && hb < 0.09 && leaf !== this.inst.get("oakcrown")) c = c.lerp(hb < 0.05 ? new THREE.Color(1.0, 0.68, 0.78) : new THREE.Color(0.98, 0.95, 0.92), blossom);
        // the shrubberies flower in May and June: rhododendron, azalea, a white viburnum
        if (shrubs && bloomS > 0) { const hs = hash01(i, 29); if (hs < 0.3) c = c.lerp(hs < 0.12 ? new THREE.Color(0.85, 0.22, 0.52) : hs < 0.22 ? new THREE.Color(0.62, 0.36, 0.78) : new THREE.Color(0.96, 0.95, 0.9), bloomS * 0.85); }
        leaf.setColorAt(i, c);
      }
      if (leaf.instanceColor) leaf.instanceColor.needsUpdate = true;
      leaf.scale.set(1, 1, 1);
      // BARE BRANCHES. A deciduous tree out of leaf was a full summer crown
      // painted grey: a field of khaki blobs down every street from November
      // to March, the months the game opens in. Out of leaf the crown is cut
      // to a lattice of twigs (an alpha mask), so the sky and the street show
      // through and the shadow on the pavement is a tracery, not a disc.
      const twig = bare >= 0.5;
      if (twig !== !!this.leafMat.alphaMap) {
        this.leafMat.alphaMap = twig ? this.twigTex() : null;
        this.leafMat.alphaTest = twig ? 0.5 : 0;
        this.leafMat.side = twig ? THREE.DoubleSide : THREE.FrontSide;
        this.leafMat.needsUpdate = true;
      }
    }
    }
    // the beds are bare earth November to March
    const beds = this.inst.get("flowerbed");
    if (beds) beds.visible = this.month >= 3 && this.month <= 9;
    // nobody picnics in the snow
    for (const k of ["blanket", "lawnsitter", "bandsman"]) { const m = this.inst.get(k); if (m) m.visible = this.month >= 4 && this.month <= 8 && this.snowGround === 0; }
    const cafe = this.inst.get("cafe");
    if (cafe) cafe.visible = this.month >= 3 && this.month <= 9;
    // evergreens keep their needles; a dusting of snow lightens them
    this.pineMat.color.setRGB(0.1 + this.snow * 0.16, 0.2 + this.snow * 0.12, 0.12 + this.snow * 0.18);
    // the harbour goes cold through the winter, snow or not
    SEA.seaWinter.value = [1, 1, 0.65, 0.25, 0, 0, 0, 0, 0, 0.1, 0.45, 0.85][this.month];
    this.applyLight();
    this.applyWeather();
  }

  /**
   * The month's weather, and the snow lying on the ground (`cover`, the
   * snowpack: cityVisuals snowCoverAt). Flakes fall only in a snowing month;
   * the roofs, yards and trees carry whatever cover there is.
   */
  setWeather(kind: "clear" | "overcast" | "rain" | "snow", precipitation: number, overcast: number, cover?: number) {
    if (this.defer("setWeather", () => this.setWeather(kind, precipitation, overcast, cover))) return;
    const lying = cover ?? (kind === "snow" ? 0.35 + Math.max(0, Math.min(1, precipitation)) * 0.55 : 0);
    this.snow = Math.max(0, Math.min(1, lying));
    SNOW_U.bwSnow.value = this.snow;
    this.overcast = Math.max(0, Math.min(1, overcast || 0));
    const pr = Math.max(0, Math.min(1, precipitation || 0));
    this.wet = kind === "rain" ? 0.5 + pr * 0.5 : 0;
    this.snowGround = this.snow;
    this.applyLight();
    this.applyMonth();   // which re-applies the weather on top of the season
  }
  private overcast = 0;
  /** The cloud shade the weather allows, before the camera's distance trims it. */
  private cloudK0 = 0.45;

  // ALWAYS AFTERNOON. The game has no night (the owner: "absolutely no
  // nighttime in this game"): one calibrated hour, the month owning only the
  // sun's angle and the season.
  /** The diorama look (setLook): a brighter, softer, bluer fill and a lighter pastel haze. */
  private toy = true;
  setLook(diorama: boolean) {
    if (this.defer("setLook", () => this.setLook(diorama))) return;
    this.toy = diorama;
    this.post.toy = diorama ? 1 : 0;
    this.applyLight();
  }
  private applyLight() {
    const sunK = 1 - this.overcast * 0.6;
    // SKYLINE_LOOK_PLAN step 2. A warm sun and a shadow side filled by the
    // blue of the open sky rather than left grey: what makes a sunny city
    // read as sunny. The ground bounce is warm (pavement and brick).
    // THE SUN'S COLOUR FOLLOWS ITS HEIGHT. Through more air the low winter
    // sun is a deeper gold and a little weaker; the high June sun whiter.
    // Between ~20 and ~40 degrees (applyMonth), so always an afternoon light.
    const hi = Math.max(0, Math.min(1, (this.sunDir.z - 0.34) / 0.3));
    this.sun.intensity = (3.05 + 0.4 * hi) * sunK;
    this.sun.color.setRGB(1, 0.85 + 0.06 * hi, 0.66 + 0.1 * hi);
    // the toy city: shadows filled bright and blue, as a model under a soft lamp
    this.hemi.intensity = (this.toy ? 0.98 : 0.74) + this.overcast * 0.25;
    this.hemi.color.setRGB(this.toy ? 0.62 : 0.66, this.toy ? 0.77 : 0.78, this.toy ? 1.0 : 0.98);
    this.hemi.groundColor.setRGB(0.6, 0.5, 0.38);
    // snow on the ground throws back a bright, cool light into every shadow
    // (albedo ~0.85 against pavement's ~0.2): the undersides and the shade go
    // lighter and bluer
    this.hemi.groundColor.lerp(new THREE.Color(0.78, 0.83, 0.9), this.snow * 0.45);
    this.post.winter = this.frame.winter = this.snow;
    this.scene.environmentIntensity = 0.5;
    // snow lies on the roofs
    // tar and gravel is dark (albedo ~0.2); snow lifts it toward white
    // a dusting, not a blanket: January opens every campaign
    // snow lies on the flat roofs: tar and gravel is dark (albedo ~0.2) and
    // settled snow ~0.75, a touch blue; a thin cover lets the roof show through
    // (the snow itself is laid by the shader on every up-facing surface:
    // SNOW_GLSL; the tar and gravel under it keeps its own colour)
    this.roofMat.color.setRGB(0.21, 0.205, 0.20);
    for (const m of this.roofMats.values()) m.color.copy(this.roofMat.color);
    for (const b of [...this.owned, ...this.selected]) this.refreshDeed(b);
    if (this.renderer) this.renderer.toneMappingExposure = this.toy ? 0.9 : 0.82;
    // the haze: sky blue, greyer under overcast (the diorama's is a paler pastel)
    const oc = this.overcast;
    HAZE.hazeCol.value.setRGB(0.742 + (0.643 - 0.742) * oc, 0.818 + (0.694 - 0.818) * oc, 0.9 + (0.722 - 0.9) * oc);
    if (this.toy) HAZE.hazeCol.value.lerp(new THREE.Color(0.86, 0.9, 0.97), 0.45);
    HAZE.hazeCap.value = 0.48 + oc * 0.25;
    // fair weather: a scatter of cumulus; as the sky fills in, more of it;
    // under a full overcast there is no direct sun left for a cloud to take
    CLOUD.cloudCover.value = 0.22 + 0.3 * smooth(0.0, 0.6, oc);
    this.cloudK0 = this.quality === "low" || NO_CLOUDS ? 0 : 0.45 * (1 - smooth(0.45, 0.95, oc));
    this.map?.triggerRepaint();
  }

  sunBackBearing(): number {
    return (Math.atan2(-this.sunDir.x, -this.sunDir.y) * 180) / Math.PI;
  }

  // ---- calls this renderer accepts and has nothing to draw for (yet) -------
  /**
   * The engine's own condition index (read, never written): a neglected
   * building is the same building under decades of soot — greyer and darker
   * on every wall; a refit is a touch cleaner.
   */
  setCondition(c: Map<string, number>) {
    if (this.defer("setCondition", () => this.setCondition(c))) return;
    const touched = RealCityLayer.settle(this.cond, c, (a, b) => Math.abs(a - b) > COND_EPS);
    this.repaint(touched);
    if (touched.length) this.map?.triggerRepaint();
  }
  /**
   * ONLY WHAT MOVED IS REPAINTED. Condition ages every building a hair every
   * month, so writing the whole map back each month rewrote every vertex
   * colour in the city and re-uploaded it — the largest single stall at the
   * month turn. `held` keeps the value each building was last PAINTED at; a
   * building is touched only when the new reading has moved past `moved` from
   * that, so slow drift still lands (it accumulates against the painted value)
   * and nothing is ever more than a shade behind the engine.
   */
  private static settle(held: Map<string, number>, next: Map<string, number>, moved: (was: number, now: number, bbl: string) => boolean): string[] {
    const touched: string[] = [];
    for (const [b, v] of next) {
      const was = held.get(b);
      if (was === undefined || moved(was, v, b)) { held.set(b, v); touched.push(b); }
    }
    for (const b of [...held.keys()]) if (!next.has(b)) { held.delete(b); touched.push(b); }
    return touched;
  }
  private cond = new Map<string, number>();
  /**
   * Let share of each building's space above the shops (read only). The
   * walls carry it as a code beside their street-shade height (the `aoh`
   * attribute: height + 1000 x code), where code is the vacant share in
   * fifteenths plus 16 x a number of the building's own, so two buildings
   * equally empty do not clear the same floors. The facade shader empties
   * that share of the floors (WINDOW_VARIATION).
   */
  setOccupancy(o: Map<string, number>) {
    if (this.defer("setOccupancy", () => this.setOccupancy(o))) return;
    const tier = (v: number) => Math.round((1 - Math.max(0, Math.min(1, v))) * 15);
    const touched = RealCityLayer.settle(this.occ, o, (a, b) => tier(a) !== tier(b));
    this.repaint(touched);
    if (touched.length) this.map?.triggerRepaint();
  }
  private occ = new Map<string, number>();
  private paintOcc(bbl: string, d: Deed) {
    const v = this.occ.get(bbl);
    const code = (v === undefined ? 0 : Math.round((1 - Math.max(0, Math.min(1, v))) * 15)) + 16 * (keyOf(bbl) % 16);
    for (const r of d.ranges) {
      if (!r.mesh || !r.buf.startsWith("w:") || !r.count) continue;
      const at = r.mesh.geometry.getAttribute("aoh") as THREE.BufferAttribute | undefined;
      if (!at) continue;
      const arr = at.array as Float32Array;
      // a mesh whose arrays were let go after upload cannot be rewritten
      if (arr.length < r.start + r.count || Math.floor(arr[r.start] / 1000) === code) continue;
      for (let i = r.start; i < r.start + r.count; i++) arr[i] = (arr[i] % 1000) + 1000 * code;
      at.addUpdateRange(r.start, r.count); at.needsUpdate = true;
    }
  }
  /** Let share of each building's shopfronts (read only): a dead frontage is papered over and dark. */
  setRetail(r: Map<string, number>) {
    if (this.defer("setRetail", () => this.setRetail(r))) return;
    // a bay boards up or opens the month the count of empty bays changes,
    // however small the move that tipped it
    const dead = (v: number, b: string) => Math.round((1 - Math.max(0, Math.min(1, v))) * (this.bays.get(b)?.length ?? 0));
    const touched = RealCityLayer.settle(this.ret, r, (a, v, b) => Math.abs(a - v) > OCC_EPS || dead(a, b) !== dead(v, b));
    for (const b of touched) { this.refreshDeed(b); this.applyBays(b); }
    if (touched.length) this.map?.triggerRepaint();
  }
  private ret = new Map<string, number>();
  setNotices(_b: string[]) { /* badges carry notices */ }
  setForSale(_m: string[], _o: string[]) { /* badges carry listings */ }
  setCivicWorks(_w: unknown) { /* civic works: classic renderer */ }
  /**
   * CROWDS FOLLOW THE ECONOMY. Every person and car on the street carries a
   * draw and the demand of the ground under it; it is on the street when
   * draw < activity x (0.3 + 0.9 x local demand). A thriving downtown
   * throngs, a district losing its tenants empties out, and the whole town
   * thins in a slump (cityVisuals' activity, 0.38-1.05).
   */
  setActivity(a: number) {
    if (this.defer("setActivity", () => this.setActivity(a))) return;
    this.activity = Math.max(0.2, Math.min(1.1, a));
    this.applyCrowd();
  }
  private activity = 0.8;
  setDemandMap(m: Record<string, number>) { if (this.defer("setDemandMap", () => this.setDemandMap(m))) return; this.demand = m; this.demandGrid = null; }
  private demand: Record<string, number> = {};
  private demandGrid: Map<string, number> | null = null;
  /** Demand (0-1) near a point, from the lots' scores averaged on an 80 m grid. */
  private demandAt(x: number, y: number): number {
    if (!this.demandGrid) {
      const sum = new Map<string, [number, number]>();
      for (const [bbl, ringLL] of Object.entries(this.lotRingLL)) {
        const sc = this.demand[bbl];
        if (sc === undefined || !ringLL.length) continue;
        let cx = 0, cy = 0;
        for (const q of ringLL) { const [px, py] = this.project(q); cx += px; cy += py; }
        cx /= ringLL.length; cy /= ringLL.length;
        const key = `${Math.floor(cx / 80)},${Math.floor(cy / 80)}`;
        const r = sum.get(key) ?? [0, 0]; r[0] += sc; r[1]++; sum.set(key, r);
      }
      this.demandGrid = new Map([...sum].map(([k, [a, n]]) => [k, a / n / 100]));
    }
    const gx = Math.floor(x / 80), gy = Math.floor(y / 80);
    let acc = 0, n = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const v = this.demandGrid.get(`${gx + i},${gy + j}`); if (v !== undefined) { acc += v; n++; } }
    return n ? acc / n : 0.5;
  }
  private applyCrowd() {
    for (const f of this.fleets) {
      if (f.list === this.boats) continue;
      for (const m of f.list) if (m.dem === undefined) m.dem = this.demandAt(m.x, m.y);
      const on = (m: Lively) => (m.draw ?? 0) < this.activity * (0.3 + 0.9 * (m.dem ?? 0.5)) * this.crowdK;
      for (const m of f.list) m.on = on(m);
      // the walkers on the street first, so the mesh can simply draw a prefix
      f.list.sort((p, q) => Number(q.on) - Number(p.on));
      f.list.forEach((m, i) => f.mesh.setColorAt(i, new THREE.Color(m.col[0], m.col[1], m.col[2])));
      if (f.mesh.instanceColor) f.mesh.instanceColor.needsUpdate = true;
      const look = f.mesh.geometry.getAttribute("aLook") as THREE.InstancedBufferAttribute | undefined;
      if (look) { f.list.forEach((m, i) => { look.array[i] = 0.001 + 0.998 * lookOf(m); }); look.needsUpdate = true; }
      f.mesh.count = f.list.filter(on).length;
    }
    this.stepTraffic(performance.now() / 1000);
    this.map?.triggerRepaint();
  }
  setPreferFps(on: boolean) {
    if (this.defer("setPreferFps", () => this.setPreferFps(on))) return;
    this.preferFps = on;
    const sz = on ? 2048 : this.maxQ ? 8192 : 4096;
    if (this.sun.shadow.mapSize.x !== sz) {
      this.sun.shadow.mapSize.set(sz, sz);
      this.sun.shadow.map?.dispose();
      (this.sun.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
      this.shadowSpan = 0;
    }
  }
  /**
   * Graphics quality. High is everything; Medium halves the shadow map, thins
   * the crowds and stops drawing street furniture sooner; Low also drops cast
   * shadows and the falling rain and snow. Looks only — nothing here reads the
   * game state, and the city underneath is the same city.
   */
  setQuality(q0: "low" | "medium" | "high" | "max" | "extreme" | "ultra") {
    if (this.defer("setQuality", () => this.setQuality(q0))) return;
    const q = q0 === "max" || q0 === "extreme" || q0 === "ultra" ? "high" : q0;
    const wasMax = this.maxQ, wasExtreme = this.extremeQ;
    this.maxQ = q0 === "max" || q0 === "extreme" || q0 === "ultra";
    this.extremeQ = q0 === "extreme" || q0 === "ultra";
    this.ultraQ = q0 === "ultra";
    GLASS_U.gFar.value = this.ultraQ ? 2 : 1;
    if (wasExtreme !== this.extremeQ) this.applyAnisotropy();
    this.quality = q;
    this.setPreferFps(q !== "high");
    this.crowdK = q === "high" ? 1 : q === "medium" ? 0.6 : 0.3;
    this.cullM = this.extremeQ ? 6000 : this.maxQ ? 4200 : q === "high" ? 2600 : q === "medium" ? 1800 : 1100;
    this.sun.castShadow = q !== "low" && !NO_SHADOWS;
    {
      const want = this.ultraQ && NEAR_SHADOW_OK && this.sun.castShadow;
      if (want !== this.near.on) { this.near.on = want; this.placeNear(); }
    }
    // the finishing pass: all of it on High, the grade alone on Medium, none on Low
    this.post.level = q === "high" ? "full" : q === "medium" ? "grade" : "off";
    this.post.liveAO = this.maxQ;
    if (q === "high" && this.live && (!this.reflEnv || wasMax !== this.maxQ || wasExtreme !== this.extremeQ)) this.probeDue = true;
    if (this.catcher) this.catcher.visible = q !== "low" && !NO_SHADOWS;
    // the ground contact shade is transparent overdraw under every building
    const cm = this.meshes.get("contact"); if (cm) cm.visible = q !== "low";
    // the window sills and lintels (round 21): High and Medium
    const rm = this.meshes.get("relief"); if (rm) rm.visible = q !== "low";
    if (this.precip) this.precip.visible = q !== "low";
    if (this.fleets.length) this.applyCrowd();
    this.applyLight();   // the cloud shadows ride the catcher: off on Low
  }
  /**
   * TEXTURE FILTERING. Every texture is made at 4-8x anisotropy; Extreme raises
   * them all to what the card allows (16x on any discrete GPU), which is what
   * keeps streets, plazas and facades sharp at a shallow camera angle. Each
   * texture remembers its own level, so leaving Extreme puts it back.
   */
  private applyAnisotropy() {
    if (!this.renderer) return;
    const top = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    const seen = new Set<THREE.Texture>();
    this.scene.traverse((o) => {
      const mats = (o as THREE.Mesh).material;
      for (const m of (Array.isArray(mats) ? mats : mats ? [mats] : []) as unknown as Record<string, unknown>[]) {
        for (const v of Object.values(m)) {
          const t = v as THREE.Texture;
          if (!t || !(t as { isTexture?: boolean }).isTexture || seen.has(t)) continue;
          seen.add(t);
          const base = (t.userData.aniso0 ??= t.anisotropy) as number;
          const want = this.extremeQ ? Math.max(base, top) : base;
          if (t.anisotropy !== want) { t.anisotropy = want; t.needsUpdate = true; }
        }
      }
    });
    this.map?.triggerRepaint();
  }
  setPaused(on: boolean) { this.paused = on; if (!on) this.map?.triggerRepaint(); }
  setOpacity(o: number) {
    if (this.defer("setOpacity", () => this.setOpacity(o))) return;
    this.visibleOn = o > 0.01;
    this.map?.triggerRepaint();
  }
}
